import {
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomInt } from 'node:crypto';
import { Model, Types } from 'mongoose';
import { daysFor } from './config/schedule';
import { getGameDay, startRefusal, stillPlayable } from './day-engine';
import { seededShuffle } from './content';
import {
  AttemptEntity,
  TriviaAnswerEntity,
  TriviaQuestionEntity,
  type AttemptDoc,
} from './game.schemas';
import { LeaderboardService } from './leaderboard.service';
import {
  ANSWER_GRACE_MS,
  QUESTION_MS,
  TRIVIA_QUESTIONS,
  answerInTime,
  triviaPoints,
} from './trivia-scoring';

// Trivia flow (GAMES_SPEC §7). The browser gets one question at a time, never the
// answer before it has answered; a question's timer runs on the server from the
// moment it is shown, so leaving or refreshing changes nothing.

type AnswerRow = TriviaAnswerEntity & { _id: Types.ObjectId };

@Injectable()
export class TriviaService {
  constructor(
    @InjectModel(AttemptEntity.name)
    private readonly attempts: Model<AttemptEntity>,
    @InjectModel(TriviaAnswerEntity.name)
    private readonly answers: Model<TriviaAnswerEntity>,
    @InjectModel(TriviaQuestionEntity.name)
    private readonly questions: Model<TriviaQuestionEntity>,
    private readonly leaderboard: LeaderboardService,
  ) {}

  /** Today must be a trivia day within its hours (12:00 until closing). */
  private today(now: Date) {
    const gameDay = getGameDay(now);
    const refusal = startRefusal(gameDay);
    if (gameDay.state === 'closed') throw new ConflictException(refusal);
    if (gameDay.state !== 'active' || gameDay.game !== 'trivia') {
      throw new ForbiddenException('Өнөөдөр асуултын өдөр биш');
    }
    if (refusal) throw new ConflictException(refusal);
    return gameDay.day;
  }

  /**
   * The trivia in progress (it may run past midnight: up to 10 minutes after the start),
   * otherwise today's attempt.
   */
  private async current(userId: string, now: Date) {
    const live = await this.attempts
      // startedAt ≤ now: a DEV clock set back leaves a later day's game alone
      .findOne({
        userId,
        gameType: 'trivia',
        status: 'started',
        startedAt: { $lte: now },
      })
      .sort({ startedAt: -1 });
    if (live && stillPlayable(live, now)) return live;
    if (live) await this.sync(live, now); // closes it as expired
    return this.attempts.findOne({ userId, day: getGameDay(now).day });
  }

  async state(userId: string, now: Date, showAnswer: boolean) {
    const gameDay = getGameDay(now);
    const playing = await this.current(userId, now);
    if (playing?.status === 'started') {
      const rows = await this.sync(playing, now);
      return this.view(playing, rows, now, showAnswer);
    }
    if (gameDay.state !== 'active' || gameDay.game !== 'trivia') {
      // Not a trivia day (the café can be opened any day): say when the next one is
      return {
        phase: 'off' as const,
        day: gameDay.day,
        total: TRIVIA_QUESTIONS,
        sample: false,
        nextDay: daysFor('trivia').find((d) => d > gameDay.day) ?? null,
        serverNow: now.toISOString(),
      };
    }
    const day = gameDay.day;
    const attempt = await this.attempts.findOne({ userId, day });
    if (!attempt) {
      const count = await this.questions.countDocuments({ day });
      const sample = await this.questions.exists({ day, source: 'sample' });
      return {
        phase: 'intro' as const,
        day,
        total: TRIVIA_QUESTIONS,
        ready: count >= TRIVIA_QUESTIONS,
        sample: !!sample,
        serverNow: now.toISOString(),
      };
    }
    const rows = await this.sync(attempt, now);
    return this.view(attempt, rows, now, showAnswer);
  }

  /** "Тоглож эхлэх": creates today's only attempt and shows question 1. */
  async start(userId: string, now: Date, showAnswer: boolean) {
    const day = this.today(now);
    if ((await this.questions.countDocuments({ day })) < TRIVIA_QUESTIONS) {
      throw new ConflictException('Өнөөдрийн асуултууд бэлэн болоогүй байна');
    }
    const { me } = await this.leaderboard.board(userId, now);
    try {
      const attempt = await this.attempts.create({
        userId,
        day,
        gameType: 'trivia',
        status: 'started',
        startedAt: now,
        score: 0,
        details: { rankBefore: me.organizer ? null : me.rank },
      });
      await this.show(attempt._id, 1, now);
    } catch (err) {
      // Second tap or second tab: carry on with the attempt that exists
      if ((err as { code?: number }).code !== 11000) throw err;
    }
    return this.state(userId, now, showAnswer);
  }

  /** Show the next question when the player asks for it. */
  async next(userId: string, now: Date, showAnswer: boolean) {
    const attempt = await this.current(userId, now);
    if (!attempt) throw new ConflictException('Тоглоом эхлээгүй байна');
    const rows = await this.sync(attempt, now);
    const open = rows.some((r) => !r.answeredAt);
    if (
      attempt.status === 'started' &&
      !open &&
      rows.length < TRIVIA_QUESTIONS
    ) {
      await this.show(attempt._id, rows.length + 1, now);
    }
    return this.state(userId, now, showAnswer);
  }

  async answer(
    userId: string,
    now: Date,
    position: number,
    slot: number,
    showAnswer: boolean,
  ) {
    const attempt = await this.current(userId, now);
    if (!attempt) throw new ConflictException('Тоглоом эхлээгүй байна');
    const day = attempt.day;
    if (!Number.isInteger(slot) || slot < 0 || slot > 3) {
      throw new ConflictException('Хариултаа сонгоно уу');
    }
    await this.sync(attempt, now);
    const row = await this.answers
      .findOne({ attemptId: attempt._id, position, answeredAt: null })
      .lean<AnswerRow>();
    if (row && answerInTime(now.getTime() - row.shownAt.getTime())) {
      const q = await this.questions
        .findOne({ day, position })
        .select('+answerIndex')
        .lean();
      const chosenIndex = row.optionOrder[slot];
      const correct = chosenIndex === q?.answerIndex;
      const points = triviaPoints(
        correct,
        now.getTime() - row.shownAt.getTime(),
      );
      // Only the first answer counts (double taps, two tabs)
      const saved = await this.answers.updateOne(
        { _id: row._id, answeredAt: null },
        { $set: { chosenIndex, correct, points, answeredAt: now } },
      );
      if (saved.modifiedCount) {
        await this.attempts.updateOne(
          { _id: attempt._id },
          { $inc: { score: points } },
        );
        await this.leaderboard.bump();
      }
    }
    return this.state(userId, now, showAnswer);
  }

  private async show(attemptId: Types.ObjectId, position: number, now: Date) {
    // Per-player option order; the correct option is checked through it
    const order = seededShuffle(
      [0, 1, 2, 3],
      `${String(attemptId)}:${position}:${randomInt(1e9)}`,
    );
    try {
      await this.answers.create({
        attemptId,
        position,
        optionOrder: order,
        shownAt: now,
        correct: false,
        points: 0,
      });
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err;
    }
  }

  /**
   * Applies the clock: an unanswered question past 20 s (+ grace) is timed out,
   * and the attempt is finished after the 3rd answer or when its day is over.
   */
  private async sync(attempt: AttemptDoc, now: Date): Promise<AnswerRow[]> {
    const rows = await this.answers
      .find({ attemptId: attempt._id })
      .sort({ position: 1 })
      .lean<AnswerRow[]>();
    for (const r of rows) {
      const deadline = r.shownAt.getTime() + QUESTION_MS;
      if (!r.answeredAt && now.getTime() > deadline + ANSWER_GRACE_MS) {
        r.answeredAt = new Date(deadline);
        r.chosenIndex = null;
        await this.answers.updateOne(
          { _id: r._id, answeredAt: null },
          { $set: { answeredAt: r.answeredAt, chosenIndex: null, points: 0 } },
        );
      }
    }
    if (attempt.status !== 'started') return rows;

    const allAnswered =
      rows.length === TRIVIA_QUESTIONS && rows.every((r) => r.answeredAt);
    const dayOver = !stillPlayable(attempt, now);
    if (allAnswered || dayOver) {
      const answered = rows.filter((r) => r.answeredAt);
      const durationMs = answered.reduce(
        (s, r) => s + (r.answeredAt!.getTime() - r.shownAt.getTime()),
        0,
      );
      const last = answered.at(-1)?.answeredAt ?? attempt.startedAt;
      const done = await this.attempts.findOneAndUpdate(
        { _id: attempt._id, status: 'started' },
        {
          $set: {
            status: allAnswered ? 'finished' : 'expired',
            finishedAt: last,
            durationMs,
            score: answered.reduce((s, r) => s + r.points, 0),
          },
        },
        { new: true },
      );
      if (done) {
        attempt.set(done.toObject());
        await this.leaderboard.bump();
      }
    }
    return rows;
  }

  private async view(
    attempt: AttemptDoc,
    rows: AnswerRow[],
    now: Date,
    showAnswer: boolean,
  ) {
    const questions = await this.questions
      .find({ day: attempt.day })
      .select('+answerIndex')
      .lean();
    const byPos = new Map(questions.map((q) => [q.position, q]));
    const slotOf = (r: AnswerRow, index: number | null) =>
      index === null ? null : r.optionOrder.indexOf(index);

    // The right answer is revealed only when the player got it right;
    // wrong and timed-out answers never learn it, and the open one never does
    const answered = rows
      .filter((r) => r.answeredAt)
      .map((r) => ({
        position: r.position,
        correct: r.correct,
        timedOut: r.chosenIndex === null,
        chosenSlot: slotOf(r, r.chosenIndex),
        correctSlot: r.correct
          ? slotOf(r, byPos.get(r.position)?.answerIndex ?? null)
          : null,
        points: r.points,
        // Safe to send now that it's answered: lets the result screen show it
        text: byPos.get(r.position)?.question ?? '',
        options: r.optionOrder.map(
          (i) => byPos.get(r.position)?.options[i] ?? '',
        ),
      }));
    const open = rows.find((r) => !r.answeredAt);
    const q = open && byPos.get(open.position);
    const finished = attempt.status !== 'started';

    let results: Record<string, unknown> | undefined;
    if (finished) {
      const { me } = await this.leaderboard.board(attempt.userId, now);
      results = {
        correct: answered.filter((a) => a.correct).length,
        score: attempt.score,
        rankBefore: attempt.details?.rankBefore ?? null,
        rankAfter: me.organizer ? null : me.rank,
        expired: attempt.status === 'expired',
      };
    }

    return {
      phase: finished
        ? ('done' as const)
        : open
          ? ('question' as const)
          : ('answered' as const),
      day: attempt.day,
      total: TRIVIA_QUESTIONS,
      sample: questions.some((x) => x.source === 'sample'),
      score: attempt.score,
      answered,
      question:
        open && q
          ? {
              position: open.position,
              text: q.question,
              options: open.optionOrder.map((i) => q.options[i]),
              shownAt: open.shownAt.toISOString(),
              deadline: new Date(
                open.shownAt.getTime() + QUESTION_MS,
              ).toISOString(),
              // Developer mode "show answer" only
              devAnswerSlot: showAnswer
                ? open.optionOrder.indexOf(q.answerIndex)
                : undefined,
            }
          : undefined,
      results,
      serverNow: now.toISOString(),
    };
  }
}
