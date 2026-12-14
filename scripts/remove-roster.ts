// Removes one company's imported roster users (import:mcst) and everything they created.
//   npm run remove:roster -- --eschool            preview: counts only, nothing deleted
//   npm run remove:roster -- --eschool --apply    delete
// Users are matched by company AND that company's employee-number field, so only
// accounts written by import:mcst are touched. Safe for ESCHOOL and AA: every one of
// those accounts was created by the import (none existed before it).
import 'dotenv/config';
import { connect, disconnect } from 'mongoose';
import { rosterNumberFields, type RosterCompany } from '../src/db/mcst';

const companyFlags: Record<string, RosterCompany> = {
  '--eschool': 'ESCHOOL',
  '--aa': 'AA',
};

async function main() {
  const flags = process.argv.slice(2).filter((flag) => flag !== '--');
  const companies = flags.filter((flag) => flag in companyFlags);
  const apply = flags.includes('--apply');
  if (
    companies.length !== 1 ||
    flags.some((flag) => flag !== '--apply' && !(flag in companyFlags))
  ) {
    throw new Error(
      'Usage: npm run remove:roster -- <--eschool|--aa> [--apply]',
    );
  }
  const company = companyFlags[companies[0]];
  const numberField = rosterNumberFields[company];

  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not set');
  const mongo = await connect(uri, {
    dbName: process.env.MONGODB_DB ?? 'new-year',
    serverSelectionTimeoutMS: 8000,
  });
  const db = mongo.connection.db!;

  const users = await db
    .collection('users')
    .find(
      { company, [numberField]: { $exists: true } },
      { projection: { id: 1, email: 1 } },
    )
    .toArray();
  const ids = users.map((user) => user.id as string);
  const emails = users.map((user) => user.email as string);
  const attemptIds = (
    await db
      .collection('attempts')
      .find({ userId: { $in: ids } }, { projection: { _id: 1 } })
      .toArray()
  ).map((attempt) => attempt._id);

  const targets = [
    { name: 'trivia_answers', filter: { attemptId: { $in: attemptIds } } },
    { name: 'attempts', filter: { userId: { $in: ids } } },
    { name: 'daily_logins', filter: { userId: { $in: ids } } },
    {
      name: 'ornaments',
      filter: { $or: [{ ownerId: { $in: ids } }, { senderId: { $in: ids } }] },
    },
    { name: 'otps', filter: { email: { $in: emails } } },
    { name: 'users', filter: { id: { $in: ids } } },
  ];

  console.log(`${company}: ${users.length} users (${numberField})`);
  for (const { name, filter } of targets) {
    const collection = db.collection(name);
    if (!apply) {
      console.log(
        `  ${name}: ${await collection.countDocuments(filter)} to delete`,
      );
      continue;
    }
    const { deletedCount } = await collection.deleteMany(filter);
    console.log(`  ${name}: ${deletedCount} deleted`);
  }
  if (!apply) return console.log('Preview only: add --apply to delete.');

  // Same key as LeaderboardService.bump(): open boards refetch without the removed players
  await db
    .collection('appstate')
    .updateOne(
      { key: 'games.leaderboard.version' },
      { $set: { value: String(Date.now()) } },
      { upsert: true },
    );
}

main()
  .catch((error: Error) => {
    // Driver errors can contain connection details.
    console.error(error.name === 'Error' ? error.message : error.name);
    process.exitCode = 1;
  })
  .finally(() => disconnect());
