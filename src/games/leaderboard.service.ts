import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  distinctUntilChanged,
  filter,
  interval,
  map,
  share,
  startWith,
  switchMap,
  type Observable,
} from 'rxjs';
import { AppStateEntity, UserEntity } from '../db/schemas';
import { DAILY_LOGIN_POINTS, PRIZE_TIERS } from './config/prizes';
import { FINAL_CLOSE, PLAY_LIMIT_MS } from './config/schedule';
import { FINAL_BOARD, getGameDay } from './day-engine';
import { AttemptEntity, DailyLoginEntity } from './game.schemas';
import {
  boardHiddenEmails,
  pointsToPrize,
  rankPlayers,
  wouldBeRank,
  type PlayerTotals,
} from './ranking';

const VERSION_KEY = 'games.leaderboard.version';
/** How often the live stream checks for new points, per API instance. */
const POLL_MS = 3000;

@Injectable()
export class LeaderboardService {
  constructor(
    @InjectModel(DailyLoginEntity.name)
    private readonly logins: Model<DailyLoginEntity>,
    @InjectModel(AttemptEntity.name)
    private readonly attempts: Model<AttemptEntity>,
    @InjectModel(UserEntity.name) private readonly users: Model<UserEntity>,
    @InjectModel(AppStateEntity.name)
    private readonly state: Model<AppStateEntity>,
  ) {}

  /** DAILY_LOGIN_POINTS for the first visit of each game day, until 24 Dec 17:00 (0 = off). */
  async checkin(userId: string, now: Date): Promise<boolean> {
    if (DAILY_LOGIN_POINTS <= 0) return false;
    const { state, day } = getGameDay(now);
    if (state !== 'active') return false;
    try {
      await this.logins.create({ userId, day, points: DAILY_LOGIN_POINTS });
    } catch (err) {
      if ((err as { code?: number }).code === 11000) return false; // already today
      throw err;
    }
    await this.bump();
    return true;
  }

  /** Mark the board as changed; every open stream refetches within POLL_MS. */
  async bump() {
    await this.state.updateOne(
      { key: VERSION_KEY },
      { $set: { value: String(Date.now()) } },
      { upsert: true },
    );
  }

  /**
   * Totals per player. No game starts after 24 Dec 17:00, and one started before can
   * still finish until 17:10 (FINAL_BOARD): then the board is frozen.
   */
  private async totals() {
    const [logins, games] = await Promise.all([
      this.logins.aggregate<{ _id: string; points: number }>([
        { $match: { createdAt: { $lt: FINAL_CLOSE } } },
        { $group: { _id: '$userId', points: { $sum: '$points' } } },
      ]),
      this.attempts.aggregate<{
        _id: string;
        score: number;
        durationMs: number;
        last: Date;
      }>([
        {
          // Finished games, plus points already earned in a game still in progress
          $match: {
            $or: [
              {
                status: { $in: ['finished', 'expired'] },
                finishedAt: { $lt: FINAL_BOARD },
              },
              { status: 'started', startedAt: { $lt: FINAL_CLOSE } },
            ],
          },
        },
        {
          $group: {
            _id: '$userId',
            score: { $sum: '$score' },
            durationMs: {
              $sum: {
                $cond: [
                  { $eq: ['$status', 'finished'] },
                  { $ifNull: ['$durationMs', 0] },
                  // Out of time in Christmas Pairs counts as the whole minute,
                  // so it never wins a tie against somebody who finished
                  {
                    $cond: [
                      { $eq: ['$gameType', 'memory'] },
                      PLAY_LIMIT_MS.memory,
                      0,
                    ],
                  },
                ],
              },
            },
            last: { $max: '$finishedAt' },
          },
        },
      ]),
    ]);
    const ids = [...new Set([...logins, ...games].map((r) => r._id))];
    const people = await this.users
      .find(
        { id: { $in: ids } },
        {
          _id: 0,
          id: 1,
          email: 1,
          name: 1,
          firstName: 1,
          lastName: 1,
          department: 1,
          company: 1,
          isOrganizer: 1,
          isTest: 1,
          isAdmin: 1,
          disqualified: 1,
        },
      )
      .lean();
    const loginBy = new Map(logins.map((l) => [l._id, l.points]));
    const gameBy = new Map(games.map((g) => [g._id, g]));
    const offBoard = boardHiddenEmails();
    return people.map((u) => {
      const g = gameBy.get(u.id);
      const totals: PlayerTotals = {
        id: u.id,
        name: u.name,
        firstName: u.firstName || null,
        lastName: u.lastName || null,
        department: u.department ?? null,
        company: u.company ?? null,
        isOrganizer: !!u.isOrganizer,
        points: (loginBy.get(u.id) ?? 0) + (g?.score ?? 0),
        durationMs: g?.durationMs ?? 0,
        lastFinishedAt: g?.last ?? null,
      };
      // Admin, test, хасагдсан, нууцалсан имэйл нийтийн самбарт гарахгүй, байр/шагнал авахгүй
      const hidden =
        !!u.isAdmin ||
        !!u.isTest ||
        !!u.disqualified ||
        offBoard.has((u.email ?? '').toLowerCase());
      return { totals, hidden };
    });
  }

  /** Organiser admin: every player with points, hidden ones included, and their public place. */
  async standings() {
    const all = await this.totals();
    const ranked = new Map(
      rankPlayers(all.filter((p) => !p.hidden).map((p) => p.totals)).map(
        (r) => [r.id, r],
      ),
    );
    return all.map(({ totals, hidden }) => ({
      ...totals,
      hidden,
      rank: ranked.get(totals.id)?.rank ?? null,
      prize: ranked.get(totals.id)?.prize ?? null,
    }));
  }

  /**
   * Public board: names, companies, points, places, prizes. Never emails. Every ranked
   * player, so those below the prize line can see their place too.
   */
  async board(userId: string, now: Date) {
    const all = await this.totals();
    const ranked = rankPlayers(
      all.filter((p) => !p.hidden).map((p) => p.totals),
    );
    const mine = all.find((p) => p.totals.id === userId);
    const row = ranked.find((p) => p.id === userId);
    const points = mine?.totals.points ?? 0;
    const organizer = !!mine?.totals.isOrganizer;
    let rank: number | null = row?.rank ?? null;
    if (!row && mine && !organizer) rank = wouldBeRank(ranked, mine.totals);

    return {
      // Players see "Эцсийн дүн" from 17:00; a game started before then can add points until 17:10
      final: now >= FINAL_CLOSE,
      /** From 17:10 no place can change any more */
      settled: now >= FINAL_BOARD,
      prizes: PRIZE_TIERS,
      rows: ranked.map((p) => ({
        rank: p.rank,
        name: p.name,
        firstName: p.firstName ?? null,
        lastName: p.lastName ?? null,
        // Хэлтэс зарим хүнд хоосон тул нийтийн самбарт компанийн товчилсон нэрийг харуулна
        company: p.company ?? null,
        points: p.points,
        prize: p.prize,
        organizer: p.isOrganizer,
        me: p.id === userId || undefined,
      })),
      me: {
        rank,
        points,
        organizer,
        /** Admin, test, disqualified or BOARD_HIDDEN_EMAILS accounts are not on the public board */
        hidden: !!mine?.hidden,
        toPrize: organizer ? null : pointsToPrize(ranked, rank, points),
      },
    };
  }

  /**
   * Emits whenever the board changes. One shared poll per API instance, running
   * only while someone is watching, so it works with any number of replicas.
   */
  readonly changes$: Observable<string> = interval(POLL_MS).pipe(
    startWith(0),
    switchMap(() => this.state.findOne({ key: VERSION_KEY }).lean()),
    map((doc) => doc?.value ?? '0'),
    distinctUntilChanged(),
    filter(Boolean),
    share(),
  );
}
