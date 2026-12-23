import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { PLAY_LIMIT_MS, type GameType } from './config/schedule';
import {
  getGameDay,
  playableUntil,
  startRefusal,
  stillPlayable,
} from './day-engine';
import { AttemptEntity, PuzzleEntity, type AttemptDoc } from './game.schemas';
import { LeaderboardService } from './leaderboard.service';
import { FINISH_POINTS, MINI_GAMES, isMiniGame } from './mini-games';

// Shared mini-game flow (GAMES_SPEC §8). The browser gets the puzzle but never the
// solution (except the DEV "show answer" toggle); the server checks and times.

type Details = Record<string, unknown>;
const TOO_FAST = 'Хэтэрхий хурдан илгээгдлээ. Дахин оролдоно уу.';

@Injectable()
export class MiniGameService {
  constructor(
    @InjectModel(AttemptEntity.name)
    private readonly attempts: Model<AttemptEntity>,
    @InjectModel(PuzzleEntity.name)
    private readonly puzzles: Model<PuzzleEntity>,
    private readonly leaderboard: LeaderboardService,
  ) {}

  /**
   * Today's puzzle. Generated games build it from the day's seed the first time
   * anyone asks; content games return null until seed:content has loaded it.
   */
  private async puzzle(day: string, game: GameType) {
    let found = await this.puzzles.findOne({ day }).select('+solution').lean();
    if (found && found.gameType !== game) {
      // The schedule moved another game off this day: its puzzle no longer belongs here
      await this.puzzles.deleteOne({
        _id: found._id,
        gameType: found.gameType,
      });
      found = null;
    }
    const build = MINI_GAMES[game]?.build;
    if (found || !build) return found;
    const { data, solution } = build(day);
    try {
      await this.puzzles.create({
        day,
        gameType: game,
        seed: `${game}:${day}`,
        data,
        solution,
        source: 'generated',
      });
    } catch (err) {
      // Two players asked at once: the other one's copy is the same puzzle
      if ((err as { code?: number }).code !== 11000) throw err;
    }
    return this.puzzles.findOne({ day }).select('+solution').lean();
  }

  /** Today's mini game, if a new one can be started now (12:00 until closing). */
  private today(now: Date) {
    const today = getGameDay(now);
    const refusal = startRefusal(today);
    if (refusal || today.state !== 'active' || !isMiniGame(today.game)) {
      throw new ConflictException(
        refusal ?? 'Өнөөдрийн тоглоом нээлттэй биш байна',
      );
    }
    return { day: today.day, game: today.game, rules: MINI_GAMES[today.game]! };
  }

  /**
   * The player's mini game in progress, if it still takes moves: its day's hours, or up to
   * 10 minutes after the start (a game started at 23:58 can be finished after midnight);
   * a game against the clock only until its time is up (PLAY_LIMIT_MS).
   * One past that is closed as expired.
   */
  private async live(userId: string, now: Date) {
    const started = await this.attempts
      .find({
        userId,
        status: 'started',
        gameType: { $in: Object.keys(MINI_GAMES) as GameType[] },
        // A DEV clock set back leaves a later day's game alone
        startedAt: { $lte: now },
      })
      .sort({ startedAt: -1 });
    let live: AttemptDoc | null = null;
    for (const attempt of started) {
      if (!live && stillPlayable(attempt, now)) live = attempt;
      else await this.expire(attempt);
    }
    return live;
  }

  private async expire(attempt: AttemptDoc) {
    const until = playableUntil(attempt);
    const done = await this.attempts.updateOne(
      { _id: attempt._id, status: 'started' },
      {
        $set: {
          status: 'expired',
          finishedAt: until,
          durationMs: until.getTime() - attempt.startedAt.getTime(),
        },
      },
    );
    if (done.modifiedCount) await this.leaderboard.bump();
  }

  /**
   * The solution this attempt plays against: the player's own when it was started with
   * one (details.perPlayer), else the day's shared one (attempts started before that).
   */
  private solutionOf(
    attempt: Pick<AttemptEntity, 'userId' | 'day' | 'gameType' | 'details'>,
    puzzle: { solution?: Record<string, unknown> } | null,
  ): Details {
    const solutionFor = MINI_GAMES[attempt.gameType]?.solutionFor;
    if (attempt.details?.perPlayer && solutionFor) {
      return solutionFor(attempt.day, attempt.userId);
    }
    return puzzle?.solution ?? {};
  }

  /** The attempt a move or a submission is for: the live one, with its day's rules */
  private async playing(userId: string, now: Date) {
    const attempt = await this.live(userId, now);
    const rules = attempt && MINI_GAMES[attempt.gameType];
    if (!attempt || !rules) return null;
    return { attempt, day: attempt.day, game: attempt.gameType, rules };
  }

  async state(userId: string, now: Date, showAnswer: boolean) {
    const today = getGameDay(now);
    // A game in progress stays on screen until it ends, even past midnight
    const live = await this.live(userId, now);
    const day = live?.day ?? today.day;
    const game = live?.gameType ?? today.game;
    const base = {
      day,
      game,
      serverNow: now.toISOString(),
      hours: today.hours,
    };
    if (!live && (today.state !== 'active' || !isMiniGame(game))) {
      return { ...base, phase: 'off' as const };
    }
    const rules = MINI_GAMES[game!]!;
    const [attempt, puzzle] = await Promise.all([
      live ?? this.attempts.findOne({ userId, day }),
      this.puzzle(day, game!),
    ]);
    // Sample content is labelled in developer mode (§13)
    const sample = puzzle?.source === 'sample';
    if (!attempt) {
      return { ...base, phase: 'intro' as const, ready: !!puzzle, sample };
    }
    const details: Details = attempt.details ?? {};
    const solution = this.solutionOf(attempt, puzzle);
    if (attempt.status === 'started') {
      return {
        ...base,
        phase: 'playing' as const,
        sample,
        data: puzzle?.data,
        progress: rules.view?.(
          solution,
          details.progress,
          false,
          now.getTime() - attempt.startedAt.getTime(),
          puzzle?.data ?? {},
        ),
        startedAt: attempt.startedAt.toISOString(),
        // Developer mode "show answer" only
        devSolution: showAnswer ? solution : undefined,
      };
    }
    const { me } = await this.leaderboard.board(userId, now);
    return {
      ...base,
      phase: 'done' as const,
      sample,
      data: puzzle?.data,
      progress: rules.view?.(
        solution,
        details.progress,
        true,
        attempt.durationMs ?? 0,
        puzzle?.data ?? {},
      ),
      submission: details.submission,
      results: {
        score: attempt.score,
        bonus: Math.max(0, attempt.score - FINISH_POINTS),
        solved: details.solved !== false,
        durationMs: attempt.durationMs ?? null,
        rankBefore: (details.rankBefore as number | null) ?? null,
        rankAfter: me.organizer ? null : me.rank,
        expired: attempt.status === 'expired',
      },
    };
  }

  /** "Ойлголоо, эхлэх": the server timer starts now. */
  async start(userId: string, now: Date, showAnswer: boolean) {
    const { day, game, rules } = this.today(now);
    if (!(await this.puzzle(day, game))) {
      throw new ConflictException('Өнөөдрийн тоглоом бэлэн болоогүй байна');
    }
    const { me } = await this.leaderboard.board(userId, now);
    try {
      await this.attempts.create({
        userId,
        day,
        gameType: game,
        status: 'started',
        startedAt: now,
        score: 0,
        details: {
          rankBefore: me.organizer ? null : me.rank,
          tries: 0,
          moves: 0,
          progress: rules.startProgress?.(),
          // From now on this attempt plays its own solution (see solutionOf)
          ...(rules.solutionFor && { perPlayer: true }),
        },
      });
    } catch (err) {
      // Second tap or second tab: carry on with the attempt that exists
      if ((err as { code?: number }).code !== 11000) throw err;
    }
    return this.state(userId, now, showAnswer);
  }

  /** One-shot games: the server checks the whole solution and measures the time. */
  async submit(
    userId: string,
    now: Date,
    submission: unknown,
    showAnswer: boolean,
  ) {
    const playing = await this.playing(userId, now);
    if (!playing) {
      return { ...(await this.state(userId, now, showAnswer)), check: null };
    }
    const { attempt, day, game, rules } = playing;
    if (!rules.check || !rules.bonus) {
      throw new BadRequestException('Энэ тоглоомд нүүдлээр тоглоно');
    }
    const puzzle = await this.puzzle(day, game);
    if (!puzzle) {
      return { ...(await this.state(userId, now, showAnswer)), check: null };
    }
    const check = rules.check(puzzle.data, submission);
    await this.attempts.updateOne(
      { _id: attempt._id },
      { $inc: { 'details.tries': 1 } },
    );
    if (!check.ok) {
      return { ...(await this.state(userId, now, showAnswer)), check };
    }
    const durationMs = this.elapsed(attempt, now, rules.minMs);
    await this.finish(attempt, now, {
      durationMs,
      score: FINISH_POINTS + rules.bonus(durationMs, check, puzzle.data),
      ...(check.moves !== undefined && { 'details.moves': check.moves }),
      'details.submission': submission,
      'details.solved': true,
    });
    return { ...(await this.state(userId, now, showAnswer)), check };
  }

  /** Move games: each move is checked on the server; the result says only what it revealed. */
  async move(userId: string, now: Date, move: unknown, showAnswer: boolean) {
    const playing = await this.playing(userId, now);
    if (!playing) {
      return { ...(await this.state(userId, now, showAnswer)), move: null };
    }
    const { attempt, day, game, rules } = playing;
    if (!rules.move)
      throw new BadRequestException('Энэ тоглоомд нүүдэл байхгүй');
    const puzzle = await this.puzzle(day, game);
    if (!puzzle) {
      return { ...(await this.state(userId, now, showAnswer)), move: null };
    }
    const details: Details = attempt.details ?? {};
    const moves = (details.moves as number | undefined) ?? 0;
    const result = rules.move(
      puzzle.data,
      this.solutionOf(attempt, puzzle),
      details.progress,
      move,
      now.getTime() - attempt.startedAt.getTime(),
    );
    if (result.finished) {
      const wallMs = this.elapsed(attempt, now, rules.minMs);
      const durationMs = result.finished.activeMs ?? wallMs;
      await this.finish(
        attempt,
        now,
        {
          durationMs,
          score: result.finished.score,
          'details.progress': result.progress,
          'details.solved': result.finished.solved,
          'details.moves': moves + 1,
        },
        { 'details.moves': moves },
      );
    } else if (result.progress !== details.progress) {
      // Only if nobody moved in between (double tap, two tabs)
      await this.attempts.updateOne(
        { _id: attempt._id, status: 'started', 'details.moves': moves },
        {
          $set: {
            'details.progress': result.progress,
            'details.moves': moves + 1,
            // Points so far count even if the game is left unfinished (it expires)
            ...(result.score !== undefined && { score: result.score }),
          },
        },
      );
    }
    return {
      ...(await this.state(userId, now, showAnswer)),
      move: {
        outcome: result.outcome,
        ...(result.waitMs !== undefined && { waitMs: result.waitMs }),
      },
    };
  }

  private elapsed(attempt: AttemptDoc, now: Date, minMs: number) {
    const durationMs = now.getTime() - attempt.startedAt.getTime();
    if (durationMs < minMs) throw new BadRequestException(TOO_FAST);
    return Math.min(durationMs, PLAY_LIMIT_MS[attempt.gameType] ?? Infinity);
  }

  private async finish(
    attempt: AttemptDoc,
    now: Date,
    set: Record<string, unknown>,
    guard: Record<string, unknown> = {},
  ) {
    const done = await this.attempts.updateOne(
      { _id: attempt._id, status: 'started', ...guard },
      { $set: { status: 'finished', finishedAt: now, ...set } },
    );
    if (done.modifiedCount) await this.leaderboard.bump();
  }
}
