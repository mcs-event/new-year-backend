import {
  BadRequestException,
  Body,
  Controller,
  Get,
  type MessageEvent,
  NotFoundException,
  Post,
  Req,
  Sse,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { interval, map, merge, type Observable } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { UserGuard, type UserRequest } from '../auth/user.guard';
import { UserEntity } from '../db/schemas';
import { SCHEDULE } from './config/schedule';
import {
  calendar,
  getGameDay,
  playableUntil,
  stillPlayable,
} from './day-engine';
import { FAKE_PREFIX, fakeLeaderboard } from './dev-fill';
import { isDevMode, requestNow } from './dev-mode';
import {
  AttemptEntity,
  DailyLoginEntity,
  TriviaAnswerEntity,
} from './game.schemas';
import { LeaderboardService } from './leaderboard.service';

@Controller('games')
export class GamesController {
  constructor(
    @InjectModel(AttemptEntity.name)
    private readonly attempts: Model<AttemptEntity>,
    @InjectModel(TriviaAnswerEntity.name)
    private readonly triviaAnswers: Model<TriviaAnswerEntity>,
    @InjectModel(DailyLoginEntity.name)
    private readonly logins: Model<DailyLoginEntity>,
    @InjectModel(UserEntity.name) private readonly users: Model<UserEntity>,
    private readonly auth: AuthService,
    private readonly leaderboard: LeaderboardService,
  ) {}

  /**
   * Called when the home screen opens: gives today's 10 login points (once a day)
   * and returns today's game, the 11-day strip and the player's points.
   */
  @Post('checkin')
  @UseGuards(UserGuard)
  async checkin(@Req() req: UserRequest) {
    const now = requestNow(req);
    const userId = req.portalUser.sub;
    const loginPoints = await this.leaderboard.checkin(userId, now);
    const gameDay = getGameDay(now);
    await this.expireStale(userId, now);
    const [attempts, board] = await Promise.all([
      this.attempts
        .find({ userId }, { day: 1, status: 1, score: 1, _id: 0 })
        .lean(),
      this.leaderboard.board(userId, now),
    ]);
    const played = attempts.filter((a) => a.status !== 'started');
    const todayAttempt = attempts.find((a) => a.day === gameDay.day);
    return {
      ...gameDay,
      calendar: calendar(
        gameDay,
        new Set(played.map((a) => a.day)),
        new Map(played.map((a) => [a.day, a.score ?? 0])),
      ),
      /** none | started (resume) | finished | expired */
      todayAttempt: todayAttempt?.status ?? 'none',
      loginPoints,
      me: board.me,
      devMode: isDevMode(req),
    };
  }

  /**
   * A game left open past its limit (closing time, or 10 minutes after a late start)
   * is closed as expired, so its day shows as played and nobody can go on with it.
   */
  private async expireStale(userId: string, now: Date) {
    const started = await this.attempts
      .find(
        { userId, status: 'started' },
        { day: 1, startedAt: 1, gameType: 1 },
      )
      .lean();
    const stale = started.filter(
      (a) => a.startedAt <= now && !stillPlayable(a, now),
    );
    if (!stale.length) return;
    await this.attempts.bulkWrite(
      stale.map((a) => {
        const until = playableUntil(a);
        return {
          updateOne: {
            filter: { _id: a._id, status: 'started' },
            update: {
              $set: {
                status: 'expired',
                finishedAt: until,
                durationMs: until.getTime() - a.startedAt.getTime(),
              },
            },
          },
        };
      }),
    );
    await this.leaderboard.bump();
  }

  /** "Онооны самбар": every player's place, points and prize. No emails. */
  @Get('leaderboard')
  @UseGuards(UserGuard)
  board(@Req() req: UserRequest) {
    return this.leaderboard.board(req.portalUser.sub, requestNow(req));
  }

  /** Live updates: a "changed" event, then clients refetch the board. */
  @Sse('leaderboard/stream')
  stream(): Observable<MessageEvent> {
    return merge(
      this.leaderboard.changes$.pipe(map((v) => ({ data: { v } }))),
      // Keeps proxies from closing an idle connection
      interval(25_000).pipe(map(() => ({ type: 'ping', data: '' }))),
    );
  }

  // ---- Developer mode only (404 otherwise) ----

  // Only admins and test accounts (token `dev`); 404 for everyone else
  private requireDev(req: UserRequest) {
    if (!isDevMode(req)) throw new NotFoundException();
  }

  @Get('dev/users')
  @UseGuards(UserGuard)
  async devUsers(@Req() req: UserRequest) {
    this.requireDev(req);
    return this.users
      .find({ isTest: true }, { _id: 0, id: 1, name: 1, email: 1 })
      .sort({ email: 1 })
      .lean();
  }

  /** The DEV day picker labels each date with that day's game. */
  @Get('dev/schedule')
  @UseGuards(UserGuard)
  devSchedule(@Req() req: UserRequest) {
    this.requireDev(req);
    return SCHEDULE;
  }

  /** Sign in as a seeded test account without a real login. */
  @Post('dev/login')
  @UseGuards(UserGuard)
  async devLogin(@Req() req: UserRequest, @Body() body: { email?: string }) {
    this.requireDev(req);
    const email = body?.email?.trim().toLowerCase() ?? '';
    const user = await this.users.exists({ email, isTest: true });
    if (!user) throw new UnauthorizedException('Not a test account');
    return this.auth.loginUser(email);
  }

  /** Delete the signed-in player's attempt for one day so it can be played again. */
  @Post('dev/reset')
  @UseGuards(UserGuard)
  async devReset(@Req() req: UserRequest, @Body() body: { day?: string }) {
    this.requireDev(req);
    const day = body?.day ?? getGameDay(requestNow(req)).day;
    if (!SCHEDULE.some((d) => d.day === day)) {
      throw new BadRequestException(`${day} is not a game day`);
    }
    const attempt = await this.attempts.findOneAndDelete({
      userId: req.portalUser.sub,
      day,
    });
    if (attempt)
      await this.triviaAnswers.deleteMany({ attemptId: attempt._id });
    await this.leaderboard.bump();
    return { day, reset: !!attempt };
  }

  /**
   * Delete every test account's attempts for days after today (the DEV clock's today
   * when one is set): left over from testing a later DEV date.
   */
  @Post('dev/clean-future')
  @UseGuards(UserGuard)
  async devCleanFuture(@Req() req: UserRequest) {
    this.requireDev(req);
    const today = getGameDay(requestNow(req)).day;
    const testIds = (
      await this.users.find({ isTest: true }, { id: 1, _id: 0 }).lean()
    ).map((u) => u.id);
    const future = { userId: { $in: testIds }, day: { $gt: today } };
    const gone = await this.attempts.find(future, { _id: 1 }).lean();
    await this.triviaAnswers.deleteMany({
      attemptId: { $in: gone.map((a) => a._id) },
    });
    const { deletedCount } = await this.attempts.deleteMany(future);
    await this.leaderboard.bump();
    return { after: today, removed: deletedCount };
  }

  /** Replace the fake players: 170 with scores for every game day up to "now". */
  @Post('dev/fill')
  @UseGuards(UserGuard)
  async devFill(@Req() req: UserRequest) {
    this.requireDev(req);
    await this.clearFake();
    const gameDay = getGameDay(requestNow(req));
    // Before the start there's nothing to show yet, so fill the whole event
    const upTo = gameDay.state === 'before' ? '2026-12-24' : gameDay.day;
    const fake = fakeLeaderboard(upTo);
    // Raw inserts keep the generated createdAt times
    await this.users.collection.insertMany(fake.users);
    if (fake.logins.length)
      await this.logins.collection.insertMany(fake.logins);
    if (fake.attempts.length)
      await this.attempts.collection.insertMany(fake.attempts);
    await this.leaderboard.bump();
    return {
      players: fake.users.length,
      logins: fake.logins.length,
      attempts: fake.attempts.length,
      upTo,
    };
  }

  @Post('dev/clear')
  @UseGuards(UserGuard)
  async devClear(@Req() req: UserRequest) {
    this.requireDev(req);
    const removed = await this.clearFake();
    await this.leaderboard.bump();
    return { removed };
  }

  private async clearFake() {
    const fake = { $regex: `^${FAKE_PREFIX}` };
    await Promise.all([
      this.logins.deleteMany({ userId: fake }),
      this.attempts.deleteMany({ userId: fake }),
    ]);
    return (await this.users.deleteMany({ id: fake })).deletedCount;
  }
}
