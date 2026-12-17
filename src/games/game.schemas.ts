import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types, type HydratedDocument } from 'mongoose';
import { GAME_TYPES, type GameType } from './config/schedule';

// Games data model (GAMES_SPEC §5), adapted from Postgres to MongoDB.
// The browser never talks to MongoDB: every read and write goes through the API,
// which plays the role of Row Level Security (see docs/games-data.md).
// Players are the existing `users` collection (spec: profiles).

export type ContentSource = 'content' | 'sample';
export type AttemptStatus = 'started' | 'finished' | 'expired';

/** First visit of each Ulaanbaatar day: 10 points. */
@Schema({
  collection: 'daily_logins',
  versionKey: false,
  timestamps: { createdAt: true, updatedAt: false },
})
export class DailyLoginEntity {
  @Prop({ required: true })
  userId: string;

  /** Ulaanbaatar date, YYYY-MM-DD */
  @Prop({ required: true })
  day: string;

  @Prop({ required: true, default: 10 })
  points: number;

  createdAt?: Date;
}
export type DailyLoginDoc = HydratedDocument<DailyLoginEntity>;
export const DailyLoginSchema = SchemaFactory.createForClass(DailyLoginEntity);
DailyLoginSchema.index({ userId: 1, day: 1 }, { unique: true });

/** One attempt per player per day, enforced by the unique index. */
@Schema({ collection: 'attempts', versionKey: false })
export class AttemptEntity {
  @Prop({ required: true })
  userId: string;

  @Prop({ required: true })
  day: string;

  @Prop({ required: true, enum: GAME_TYPES })
  gameType: GameType;

  @Prop({
    required: true,
    enum: ['started', 'finished', 'expired'],
    default: 'started',
  })
  status: AttemptStatus;

  /** Server time when the timer started */
  @Prop({ required: true })
  startedAt: Date;

  @Prop()
  finishedAt?: Date;

  @Prop({ required: true, default: 0 })
  score: number;

  /** Server-measured play time, used for tie-breaks */
  @Prop()
  durationMs?: number;

  /** Game-specific state (moves, mistakes, found differences…) */
  @Prop({ type: Object, default: {} })
  details: Record<string, unknown>;
}
export type AttemptDoc = HydratedDocument<AttemptEntity>;
export const AttemptSchema = SchemaFactory.createForClass(AttemptEntity);
AttemptSchema.index({ userId: 1, day: 1 }, { unique: true });
AttemptSchema.index({ day: 1, status: 1 });

/** Never sent to the browser as a whole; the answer is excluded by default. */
@Schema({ collection: 'trivia_questions', versionKey: false })
export class TriviaQuestionEntity {
  @Prop({ required: true })
  day: string;

  /** 1–3 */
  @Prop({ required: true, min: 1, max: 3 })
  position: number;

  @Prop({ required: true })
  question: string;

  @Prop({
    type: [String],
    required: true,
    validate: (v: string[]) => v.length === 4,
  })
  options: string[];

  /** Index into `options`. Only selected explicitly with +answerIndex. */
  @Prop({ required: true, min: 0, max: 3, select: false })
  answerIndex: number;

  @Prop({ required: true, enum: ['content', 'sample'] })
  source: ContentSource;
}
export type TriviaQuestionDoc = HydratedDocument<TriviaQuestionEntity>;
export const TriviaQuestionSchema =
  SchemaFactory.createForClass(TriviaQuestionEntity);
TriviaQuestionSchema.index({ day: 1, position: 1 }, { unique: true });

@Schema({ collection: 'trivia_answers', versionKey: false })
export class TriviaAnswerEntity {
  @Prop({ type: Types.ObjectId, required: true })
  attemptId: Types.ObjectId;

  @Prop({ required: true, min: 1, max: 3 })
  position: number;

  /** Per-player shuffle: optionOrder[i] = original index shown in slot i */
  @Prop({ type: [Number], required: true })
  optionOrder: number[];

  /** Original option index the player chose (null = timed out) */
  @Prop({ type: Number, default: null })
  chosenIndex: number | null;

  @Prop({ required: true, default: false })
  correct: boolean;

  @Prop({ required: true })
  shownAt: Date;

  @Prop()
  answeredAt?: Date;

  @Prop({ required: true, default: 0 })
  points: number;
}
export type TriviaAnswerDoc = HydratedDocument<TriviaAnswerEntity>;
export const TriviaAnswerSchema =
  SchemaFactory.createForClass(TriviaAnswerEntity);
TriviaAnswerSchema.index({ attemptId: 1, position: 1 }, { unique: true });

/** Mini-game puzzle for a day: the same for everyone. Server only. */
@Schema({ collection: 'puzzles', versionKey: false })
export class PuzzleEntity {
  @Prop({ required: true })
  day: string;

  @Prop({ required: true, enum: GAME_TYPES })
  gameType: GameType;

  /** Deterministic seed the puzzle was built from */
  @Prop({ required: true })
  seed: string;

  /** What the client may see (e.g. the 16 words, the hint) */
  @Prop({ type: Object, required: true })
  data: Record<string, unknown>;

  /** Never sent to the browser. Only selected explicitly with +solution. */
  @Prop({ type: Object, required: true, select: false })
  solution: Record<string, unknown>;

  /** generated: built by the server from the day's seed (snow run, unblock the car, boat race, memory) */
  @Prop({ required: true, enum: ['content', 'sample', 'generated'] })
  source: ContentSource | 'generated';
}
export type PuzzleDoc = HydratedDocument<PuzzleEntity>;
export const PuzzleSchema = SchemaFactory.createForClass(PuzzleEntity);
PuzzleSchema.index({ day: 1 }, { unique: true });

export const GAME_MODELS = [
  { name: DailyLoginEntity.name, schema: DailyLoginSchema },
  { name: AttemptEntity.name, schema: AttemptSchema },
  { name: TriviaQuestionEntity.name, schema: TriviaQuestionSchema },
  { name: TriviaAnswerEntity.name, schema: TriviaAnswerSchema },
  { name: PuzzleEntity.name, schema: PuzzleSchema },
];
