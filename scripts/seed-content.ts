// Loads game content into MongoDB (GAMES_SPEC §5).
//   npm run seed:content              real files: content/*.json
//   npm run seed:content:sample       sample files: content/sample/*.json
//   add `-- --check` to validate without writing
// Safe to run again: questions upsert on (day, position), puzzles on day.
// Sample content never overwrites a day that already has real content.
import 'dotenv/config';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import {
  connect,
  disconnect,
  model,
  type AnyBulkWriteOperation,
} from 'mongoose';
import { UserSchema } from '../src/db/schemas';
import { SCHEDULE, daysFor } from '../src/games/config/schedule';
import {
  checkConnections,
  checkOrganizers,
  checkTrivia,
  connectionsPuzzle,
  type Checked,
} from '../src/games/content';
import {
  AttemptSchema,
  DailyLoginSchema,
  PuzzleSchema,
  TriviaAnswerSchema,
  TriviaQuestionSchema,
  type ContentSource,
} from '../src/games/game.schemas';

const sample = process.argv.includes('--sample');
const checkOnly = process.argv.includes('--check');
const source: ContentSource = sample ? 'sample' : 'content';
const dir = join(__dirname, '..', 'content', sample ? 'sample' : '');

function load<T>(file: string, check: (v: unknown) => Checked<T>) {
  const path = join(dir, file);
  if (!existsSync(path)) {
    console.log(`- ${file}: not found, skipped`);
    return null;
  }
  const result = check(JSON.parse(readFileSync(path, 'utf8')));
  result.warnings.forEach((w) => console.log(`  ! ${w}`));
  if (result.errors.length) {
    result.errors.forEach((e) => console.error(`  x ${e}`));
    throw new Error(`${file} is invalid, nothing was written`);
  }
  console.log(`- ${file}: ok`);
  return result.value;
}

/** Sample writes only touch days that have no real content. */
const sampleGuard = sample ? { source: { $ne: 'content' } } : {};

async function main() {
  console.log(`Content: ${dir}`);
  const trivia = load('trivia.json', checkTrivia);
  // Off the schedule its puzzle would take another game's day
  const connections = daysFor('connections').length
    ? load('connections.json', checkConnections)
    : null;
  // Real emails only: sample content never sets organisers
  const organizers = sample ? null : load('organizers.json', checkOrganizers);
  if (checkOnly) return console.log('Check only: nothing written.');

  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not set');
  await connect(uri, { dbName: process.env.MONGODB_DB ?? 'new-year' });

  const Question = model('TriviaQuestionEntity', TriviaQuestionSchema);
  const Puzzle = model('PuzzleEntity', PuzzleSchema);
  const others = [
    model('DailyLoginEntity', DailyLoginSchema),
    model('AttemptEntity', AttemptSchema),
    model('TriviaAnswerEntity', TriviaAnswerSchema),
  ];
  // Build the unique indexes even before the API has started once
  await Promise.all([Question, Puzzle, ...others].map((m) => m.init()));

  if (trivia) {
    const ops: AnyBulkWriteOperation[] = trivia.map((q) => ({
      updateOne: {
        filter: { day: q.day, position: q.position, ...sampleGuard },
        update: {
          $set: {
            question: q.question,
            options: q.options,
            answerIndex: q.answer_index,
            source,
          },
        },
        upsert: !sample,
      },
    }));
    // Sample: insert only where the (day, position) slot is still empty
    if (sample) {
      const taken = await Question.find({}, { day: 1, position: 1 }).lean();
      const has = new Set(taken.map((t) => `${t.day}#${t.position}`));
      trivia
        .filter((q) => !has.has(`${q.day}#${q.position}`))
        .forEach((q) =>
          ops.push({
            insertOne: {
              document: {
                day: q.day,
                position: q.position,
                question: q.question,
                options: q.options,
                answerIndex: q.answer_index,
                source,
              },
            },
          }),
        );
    }
    const r = await Question.bulkWrite(ops as never);
    console.log(
      `trivia_questions: ${r.upsertedCount + r.insertedCount} added, ${r.modifiedCount} updated`,
    );
  }

  // A game moved to another day leaves its old puzzle behind: drop it
  for (const { day, game } of SCHEDULE) {
    const r = await Puzzle.deleteMany({ day, gameType: { $ne: game } });
    if (r.deletedCount)
      console.log(`puzzles ${day}: removed a puzzle for another game`);
  }

  const puzzles = [connections && connectionsPuzzle(connections)].filter(
    (p) => p !== null,
  );
  for (const p of puzzles) {
    const existing = await Puzzle.findOne({ day: p.day }, { source: 1 }).lean();
    if (sample && existing?.source === 'content') {
      console.log(`puzzles ${p.day}: has real content, sample skipped`);
      continue;
    }
    await Puzzle.updateOne(
      { day: p.day },
      { $set: { ...p, source } },
      { upsert: true },
    );
    console.log(
      `puzzles ${p.day} (${p.gameType}): ${existing ? 'updated' : 'added'}`,
    );
  }

  if (organizers) {
    // Exactly this list: anyone dropped from it loses the flag
    const User = model('UserEntity', UserSchema);
    const on = await User.updateMany(
      { email: { $in: organizers } },
      { $set: { isOrganizer: true } },
    );
    const off = await User.updateMany(
      { email: { $nin: organizers }, isOrganizer: true, isTest: { $ne: true } },
      { $set: { isOrganizer: false } },
    );
    const found = await User.find(
      { email: { $in: organizers } },
      { email: 1 },
    ).lean();
    const missing = organizers.filter((e) => !found.some((u) => u.email === e));
    console.log(
      `organizers: ${on.matchedCount} set, ${off.modifiedCount} removed`,
    );
    missing.forEach((e) =>
      console.log(`  ! ${e} has no account yet: run again after they sign in`),
    );
  }
}

main()
  .catch((err: Error) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => disconnect());
