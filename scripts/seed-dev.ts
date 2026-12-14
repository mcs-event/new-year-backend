// Test accounts (GAMES_SPEC §11): 5 hidden test players that admins can switch to from the
// DEV panel. `npm run seed:dev` also loads the sample content. Safe to rerun (upserts).
import 'dotenv/config';
import { connect, disconnect, model } from 'mongoose';
import { passwordProblem } from '../src/auth/email';
import { hashPassword } from '../src/auth/password';
import { UserSchema } from '../src/db/schemas';

const TEST_USERS = [
  { n: 1, name: 'Тест Болд', color: '#e8b54a' },
  { n: 2, name: 'Тест Сарнай', color: '#c9773a' },
  { n: 3, name: 'Тест Тэмүүлэн', color: '#3b4a6b' },
  { n: 4, name: 'Тест Номин', color: '#a5582a' },
  { n: 5, name: 'Тест Ганаа', color: '#1d3570', organizer: true },
];

async function main() {
  await connect(process.env.MONGODB_URI!, {
    dbName: process.env.MONGODB_DB ?? 'new-year',
  });
  const User = model('UserEntity', UserSchema);
  for (const t of TEST_USERS) {
    const email = `test${t.n}@dev.local`;
    await User.updateOne(
      { email },
      {
        // test5 is an organiser, to try the admin screen locally
        $set: {
          name: t.name,
          isTest: true,
          department: 'Тест',
          isOrganizer: !!t.organizer,
        },
        $setOnInsert: {
          id: `test-${t.n}`,
          email,
          company: 'TechPack',
          initials: `Т${t.n}`,
          color: t.color,
          createdAt: new Date(),
        },
      },
      { upsert: true },
    );
  }
  // Нийтэд бүртгүүлэх боломжгүй тул e2e-ийн test бүртгэлд нууц үгийг энд тавина (кодонд default байхгүй):
  //   E2E_TEST_PASSWORD='...' pnpm seed:dev   — нууц үггүй test бүртгэлд л тавина
  const testPassword = process.env.E2E_TEST_PASSWORD;
  if (testPassword) {
    const problem = passwordProblem(testPassword);
    if (problem) throw new Error(`E2E_TEST_PASSWORD: ${problem}`);
    const r = await User.updateMany(
      { isTest: true, email: /@dev\.local$/, passwordHash: { $exists: false } },
      {
        $set: {
          passwordHash: hashPassword(testPassword),
          authProvider: 'local',
        },
      },
    );
    console.log(`test passwords set: ${r.modifiedCount}`);
  }
  console.log(
    `test users: ${TEST_USERS.length} (test1–5@dev.local; test5 is an organiser)`,
  );
}

main()
  .catch((err: Error) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => disconnect());
