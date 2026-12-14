import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { connect, disconnect } from 'mongoose';
import {
  allowedDomains,
  domainAllowed,
  normalizeEmail,
} from '../src/auth/email';
import { McstEmployee, type RosterCompany, zodiacFor } from '../src/db/mcst';
import { importMcstUsers } from './mcst-user-import';

function validDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}

async function main() {
  const [path, ...flags] = process.argv.slice(2);
  const companyFlags = {
    '--tpg': 'TPG',
    '--tpi': 'TPI',
    '--em': 'EM',
    '--eschool': 'ESCHOOL',
    '--aa': 'AA',
  } as const;
  const companyOptions = flags.filter(
    (flag): flag is keyof typeof companyFlags =>
      Object.hasOwn(companyFlags, flag),
  );
  const company: RosterCompany = companyOptions.length
    ? companyFlags[companyOptions[0]]
    : 'MCST';
  const apply = flags.includes('--apply');
  if (
    !path ||
    companyOptions.length > 1 ||
    flags.some(
      (flag) => flag !== '--apply' && !Object.hasOwn(companyFlags, flag),
    )
  ) {
    throw new Error(
      'Usage: npm run import:mcst -- <workbook.xlsx> [--tpg|--tpi|--em|--eschool|--aa] [--apply]',
    );
  }
  const trustedDomains = {
    MCST: [],
    TPG: ['techpack.mn', 'mcst.mn'],
    TPI: ['powerintel.mn'],
    EM: ['emconsulting.mn'],
    ESCHOOL: ['eschool.mn'],
    AA: ['artiors.mn'],
  }[company];
  const strict = company === 'MCST';
  const combinedRoster = company === 'TPI' || company === 'EM';
  const employees = JSON.parse(
    // Excel-ийн sheet нэр нь хуучнаараа "TPPI"
    execFileSync(
      'python3',
      [
        join(__dirname, 'read-mcst.py'),
        path,
        company === 'TPI' ? 'TPPI' : company,
      ],
      {
        encoding: 'utf8',
      },
    ),
  ) as McstEmployee[];
  if (!employees.length) throw new Error('Roster has no employees');

  const emailCounts = new Map<string, number>();
  if (!strict) {
    for (const employee of employees) {
      const email = normalizeEmail(employee.email);
      if (email) emailCounts.set(email, (emailCounts.get(email) ?? 0) + 1);
    }
  }
  const ids = new Set<number>();
  const emails = new Set<string>();
  for (const employee of employees) {
    const { employeeNo, birthDay, hiredOn } = employee;
    const normalized = normalizeEmail(employee.email);
    const confirmedEmail =
      normalized &&
      emailCounts.get(normalized) === 1 &&
      domainAllowed(normalized, trustedDomains);
    const email = strict || confirmedEmail ? normalized : null;
    if (
      !Number.isSafeInteger(employeeNo) ||
      ids.has(employeeNo) ||
      (birthDay == null ? strict : !validDate(birthDay)) ||
      (hiredOn == null ? !combinedRoster : !validDate(hiredOn)) ||
      (strict && employee.email && !email) ||
      (email && emails.has(email))
    ) {
      throw new Error(`Invalid or duplicate data for employee #${employeeNo}`);
    }
    if (email && !domainAllowed(email, allowedDomains())) {
      throw new Error(`Domain is disabled for employee #${employeeNo}`);
    }
    ids.add(employeeNo);
    if (email) emails.add(email);
    employee.email = email;
    employee.birthDay = birthDay?.slice(5) ?? null;
    employee.zodiac = employee.birthDay ? zodiacFor(employee.birthDay) : null;
  }

  const summary = {
    employees: ids.size,
    withEmail: emails.size,
    withoutEmail: ids.size - emails.size,
  };
  if (!apply) {
    console.log(`Validated ${company} roster`, summary);
    return;
  }

  const mongo = await connect(process.env.MONGODB_URI!, {
    dbName: process.env.MONGODB_DB ?? 'new-year',
    serverSelectionTimeoutMS: 8000,
    autoCreate: false,
    autoIndex: false,
  });
  await importMcstUsers(mongo.connection, employees, true, company);
}

main()
  .catch((error: Error & { code?: string }) => {
    // Database errors may include connection details or roster values.
    console.error(
      error.code ?? error.name,
      error.name === 'Error' && !error.code ? error.message : '',
    );
    process.exitCode = 1;
  })
  .finally(() => disconnect());
