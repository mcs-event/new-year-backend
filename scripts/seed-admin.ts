// Админ данс үүсгэх/шинэчлэх. Нууц үгийг кодонд бичихгүй — орчны хувьсагчаар өгнө:
//   ADMIN_EMAIL=admin@event.mn ADMIN_PASSWORD='...' pnpm seed:admin
// Дахин ажиллуулбал нууц үгийг шинэчилнэ (admin эрх хэвээр).
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { connect, disconnect, model } from 'mongoose';
import { initialsOf, normalizeEmail, passwordProblem } from '../src/auth/email';
import { hashPassword } from '../src/auth/password';
import { UserSchema } from '../src/db/schemas';

async function main() {
  const email = normalizeEmail(process.env.ADMIN_EMAIL);
  const password = process.env.ADMIN_PASSWORD ?? '';
  const name = process.env.ADMIN_NAME?.trim() || 'Админ';
  if (!email) throw new Error('ADMIN_EMAIL зөв имэйл байх ёстой');
  const problem = passwordProblem(password);
  if (problem) throw new Error(`ADMIN_PASSWORD: ${problem}`);

  await connect(process.env.MONGODB_URI!, {
    dbName: process.env.MONGODB_DB ?? 'new-year',
  });
  const User = model('UserEntity', UserSchema);
  const r = await User.updateOne(
    { email },
    {
      $set: {
        isAdmin: true,
        // Админ нууц үгээр нэвтрэх эрхтэй (Microsoft-оос үл хамаарна)
        authProvider: 'local',
        passwordHash: hashPassword(password),
        failedLogins: 0,
      },
      $unset: { lockedUntil: '' },
      $setOnInsert: {
        id: `admin-${randomUUID()}`,
        name,
        email,
        company: 'TechPack',
        initials: initialsOf(name),
        color: '#1d3570',
        createdAt: new Date(),
      },
    },
    { upsert: true },
  );
  console.log(`admin ${email}: ${r.upsertedCount ? 'created' : 'updated'}`);
}

main()
  .catch((err: Error) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => disconnect());
