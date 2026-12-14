// Ажилтнуудад Microsoft Entra-ийн Object ID-г урьдчилан холбоно (MICROSOFT_AUTH_SETUP.md, алхам 14).
//   pnpm map:microsoft users.csv            — зөвхөн тайлан (dry-run, DB-д юу ч бичихгүй)
//   pnpm map:microsoft users.csv --apply    — холбоно
// Tenant: MICROSOFT_TENANT_ID (.env). Давтан ажиллуулахад аюулгүй: холбосныг алгасна, өөр oid-оор
// дарж бичихгүй, ажилтан үүсгэхгүй, өөр мэдээлэл өөрчлөхгүй.
import 'dotenv/config';
import { readFileSync } from 'fs';
import { connect, disconnect, model } from 'mongoose';
import {
  directoryRows,
  planMicrosoftMapping,
} from '../src/auth/microsoft-mapping';
import { UserSchema } from '../src/db/schemas';

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--'));
  const apply = args.includes('--apply');
  const tenantId = process.env.MICROSOFT_TENANT_ID?.trim().toLowerCase();
  if (!file)
    throw new Error('CSV файлын замыг өгнө үү: pnpm map:microsoft users.csv');
  if (!tenantId) throw new Error('MICROSOFT_TENANT_ID тохируулаагүй байна');

  const rows = directoryRows(readFileSync(file, 'utf8'));
  await connect(process.env.MONGODB_URI!, {
    dbName: process.env.MONGODB_DB ?? 'new-year',
  });
  const User = model('UserEntity', UserSchema);
  const employees = await User.find(
    {},
    { _id: 0, id: 1, email: 1, microsoftId: 1, microsoftTenantId: 1 },
  ).lean();
  const plan = planMicrosoftMapping(rows, employees, tenantId);

  console.log(`CSV мөр: ${rows.length}, ажилтан: ${employees.length}`);
  console.log(
    `Холбох: ${plan.link.length}, аль хэдийн холбогдсон: ${plan.unchanged.length}, алгасах: ${plan.problems.length}`,
  );
  for (const p of plan.problems) console.log(`  ! мөр ${p.line}: ${p.reason}`);
  for (const l of plan.link) console.log(`  + ${l.email} ← ${l.oid}`);

  if (!apply) {
    console.log(
      '\nDry-run: DB өөрчлөгдсөнгүй. Холбохын тулд --apply нэмж ажиллуулна.',
    );
    return;
  }
  let linked = 0;
  for (const l of plan.link) {
    // Зөвхөн холбоогүй ажилтанд (зэрэг ажиллуулсан ч дарж бичихгүй)
    const r = await User.updateOne(
      { id: l.userId, microsoftId: { $exists: false } },
      { $set: { microsoftId: l.oid, microsoftTenantId: tenantId } },
    );
    linked += r.modifiedCount;
  }
  console.log(`\nХолбосон: ${linked}/${plan.link.length}`);
}

main()
  .catch((err: Error) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => disconnect());
