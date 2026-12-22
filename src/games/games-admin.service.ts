import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import type { UserJwtPayload } from '../auth/auth.types';
import { UserEntity, type ModerationEntry } from '../db/schemas';
import { FINAL_BOARD } from './day-engine';
import {
  AttemptEntity,
  DailyLoginEntity,
  TriviaAnswerEntity,
} from './game.schemas';
import { disqualifyProblem, winnersCsv, type Winner } from './games-admin';
import { LeaderboardService } from './leaderboard.service';

// Organiser admin (§12 step 7): every player and attempt, disqualify, winners export.
// Emails appear here only; the public board never has them.

const PLAYER_FIELDS = {
  _id: 0,
  id: 1,
  name: 1,
  email: 1,
  department: 1,
  isOrganizer: 1,
  isTest: 1,
  disqualified: 1,
} as const;

@Injectable()
export class GamesAdminService {
  constructor(
    @InjectModel(UserEntity.name) private readonly users: Model<UserEntity>,
    @InjectModel(AttemptEntity.name)
    private readonly attempts: Model<AttemptEntity>,
    @InjectModel(DailyLoginEntity.name)
    private readonly logins: Model<DailyLoginEntity>,
    @InjectModel(TriviaAnswerEntity.name)
    private readonly answers: Model<TriviaAnswerEntity>,
    private readonly leaderboard: LeaderboardService,
  ) {}

  /** Everyone, ranked players first, then organisers, then the rest by points. */
  async players() {
    const [people, standings, played] = await Promise.all([
      this.users.find({}, PLAYER_FIELDS).lean(),
      this.leaderboard.standings(),
      this.attempts.aggregate<{ _id: string; n: number }>([
        { $match: { status: { $in: ['finished', 'expired'] } } },
        { $group: { _id: '$userId', n: { $sum: 1 } } },
      ]),
    ]);
    const by = new Map(standings.map((s) => [s.id, s]));
    const games = new Map(played.map((p) => [p._id, p.n]));
    const rows = people.map((u) => {
      const s = by.get(u.id);
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        department: u.department ?? null,
        organizer: !!u.isOrganizer,
        test: !!u.isTest,
        disqualified: !!u.disqualified,
        rank: s?.rank ?? null,
        prize: s?.prize ?? null,
        points: s?.points ?? 0,
        durationMs: s?.durationMs ?? 0,
        played: games.get(u.id) ?? 0,
      };
    });
    const group = (r: (typeof rows)[number]) =>
      r.rank !== null ? 0 : r.organizer ? 1 : 2;
    return rows.sort(
      (a, b) =>
        group(a) - group(b) ||
        (a.rank ?? 0) - (b.rank ?? 0) ||
        b.points - a.points ||
        a.name.localeCompare(b.name, 'mn'),
    );
  }

  /** One player: every attempt (trivia with answer times), login days, moderation history. */
  async player(id: string) {
    const user = await this.users
      .findOne({ id }, { ...PLAYER_FIELDS, moderation: 1 })
      .lean();
    if (!user) throw new NotFoundException('Тоглогч олдсонгүй');
    const [attempts, logins, row] = await Promise.all([
      this.attempts.find({ userId: id }).sort({ day: 1 }).lean(),
      this.logins
        .find({ userId: id }, { day: 1, _id: 0 })
        .sort({ day: 1 })
        .lean(),
      this.players().then((all) => all.find((p) => p.id === id)),
    ]);
    const trivia = attempts.filter((a) => a.gameType === 'trivia');
    const answers = trivia.length
      ? await this.answers
          .find({ attemptId: { $in: trivia.map((a) => a._id) } })
          .sort({ position: 1 })
          .lean()
      : [];
    return {
      player: row,
      attempts: attempts.map((a) => {
        const d = a.details ?? {};
        return {
          day: a.day,
          game: a.gameType,
          status: a.status,
          score: a.score,
          durationMs: a.durationMs ?? null,
          startedAt: a.startedAt,
          finishedAt: a.finishedAt ?? null,
          solved: typeof d.solved === 'boolean' ? d.solved : null,
          moves: typeof d.moves === 'number' ? d.moves : null,
          answers:
            a.gameType === 'trivia'
              ? answers
                  .filter((x) => x.attemptId.equals(a._id))
                  .map((x) => ({
                    position: x.position,
                    correct: x.correct,
                    points: x.points,
                    ms: x.answeredAt
                      ? x.answeredAt.getTime() - x.shownAt.getTime()
                      : null,
                  }))
              : undefined,
        };
      }),
      loginDays: logins.map((l) => l.day),
      moderation: user.moderation ?? [],
    };
  }

  /** Disqualify (hidden from the board, no prize) or reinstate, with a reason on record. */
  async setDisqualified(
    organizer: UserJwtPayload,
    id: string,
    disqualify: unknown,
    reason: unknown,
  ) {
    const target = await this.users
      .findOne({ id }, { id: 1, isOrganizer: 1, disqualified: 1 })
      .lean();
    if (!target) throw new NotFoundException('Тоглогч олдсонгүй');
    const problem = disqualifyProblem({
      organizerId: organizer.sub,
      target,
      disqualify,
      reason,
    });
    if (problem) throw new BadRequestException(problem);
    const entry: ModerationEntry = {
      action: disqualify ? 'disqualify' : 'reinstate',
      reason: String(reason).trim(),
      byId: organizer.sub,
      byName: organizer.name,
      at: new Date(),
    };
    await this.users.updateOne(
      { id },
      { $set: { disqualified: !!disqualify }, $push: { moderation: entry } },
    );
    await this.leaderboard.bump();
    return this.player(id);
  }

  /** The 50 prize places with emails. Final only after 24 Dec 17:00. */
  async winners(now: Date) {
    const ranked = (await this.leaderboard.standings())
      .filter((s) => s.rank !== null && s.prize !== null)
      .sort((a, b) => a.rank! - b.rank!);
    const emails = new Map(
      (
        await this.users
          .find({ id: { $in: ranked.map((r) => r.id) } }, { id: 1, email: 1 })
          .lean()
      ).map((u) => [u.id, u.email]),
    );
    const rows: Winner[] = ranked.map((r) => ({
      rank: r.rank!,
      name: r.name,
      email: emails.get(r.id) ?? '',
      prize: r.prize!,
    }));
    return {
      // Winners are final once the last game started by 17:00 has ended
      final: now >= FINAL_BOARD,
      total: rows.reduce((sum, r) => sum + r.prize, 0),
      rows,
    };
  }

  async winnersFile(now: Date) {
    const { final, rows } = await this.winners(now);
    return {
      name: final ? 'winners-final.csv' : 'winners-preview.csv',
      body: winnersCsv(rows),
    };
  }
}
