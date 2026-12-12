import { randomUUID } from 'node:crypto';
import type { Connection } from 'mongoose';
import { initialsOf, normalizeEmail } from '../src/auth/email';
import {
  rosterNumberFields,
  type McstEmployee,
  type RosterCompany,
} from '../src/db/mcst';
import { splitName } from '../src/db/names';
import { UserEntity, UserSchema } from '../src/db/schemas';

export async function importMcstUsers(
  connection: Connection,
  roster: McstEmployee[],
  apply: boolean,
  company: RosterCompany = 'MCST',
) {
  const users = connection.model(UserEntity.name, UserSchema);
  const numberField = rosterNumberFields[company];
  const rosterFields = Object.values(rosterNumberFields);
  const otherNumberFields = rosterFields.filter(
    (field) => field !== numberField,
  );
  const emails = new Set<string>();
  const employeeNumbers = new Set<number>();
  let withoutEmail = 0;
  const existing = await users
    .find({
      $or: [
        {
          [numberField]: {
            $in: roster.map((employee) => employee.employeeNo),
          },
        },
        {
          email: {
            $in: roster
              .map((employee) => normalizeEmail(employee.email))
              .filter(Boolean),
          },
        },
      ],
    })
    .select(['email', ...rosterFields].join(' '))
    .lean();
  const byEmail = new Map(existing.map((user) => [user.email, user]));
  const byNumber = new Map(
    existing
      .filter((user) => user[numberField] != null)
      .map((user) => [user[numberField], user]),
  );
  let alreadyInUsers = 0;
  const operations = roster.map((employee) => {
    if (
      !Number.isSafeInteger(employee.employeeNo) ||
      employeeNumbers.has(employee.employeeNo)
    ) {
      throw new Error('Invalid or duplicate MCST employee number');
    }
    employeeNumbers.add(employee.employeeNo);
    const contactEmail = normalizeEmail(employee.email);
    if (!contactEmail) withoutEmail += 1;
    const numberedUser = byNumber.get(employee.employeeNo);
    const emailUser = contactEmail ? byEmail.get(contactEmail) : undefined;
    if (numberedUser && emailUser && !numberedUser._id.equals(emailUser._id)) {
      throw new Error(
        'MCST employee number and email match different accounts',
      );
    }
    if (
      emailUser?.[numberField] != null &&
      emailUser[numberField] !== employee.employeeNo
    ) {
      throw new Error('MCST email matches a different employee number');
    }
    if (otherNumberFields.some((field) => emailUser?.[field] != null)) {
      throw new Error('Roster email belongs to another company profile');
    }
    const user = numberedUser ?? emailUser;
    if (user) alreadyInUsers += 1;
    const email =
      contactEmail ??
      user?.email ??
      `${company.toLowerCase()}-${employee.employeeNo}@roster.invalid`;
    if (emails.has(email)) throw new Error('Duplicate email in MCST roster');
    emails.add(email);
    const name = employee.name.trim();
    if (!name) throw new Error('An MCST roster entry has no name');
    return {
      updateOne: {
        filter: user ? { _id: user._id } : { email },
        update: {
          $set: {
            email,
            name,
            [numberField]: employee.employeeNo,
            birthDay: employee.birthDay,
            zodiac: employee.zodiac,
            position: employee.position,
            initials: initialsOf(name),
            ...splitName(name),
            company,
            department: employee.department,
            hiredOn: employee.hiredOn,
          },
          $setOnInsert: {
            id: `u-${randomUUID()}`,
            color: '#2c7682',
            createdAt: new Date(),
          },
        },
        upsert: true,
      },
    };
  });
  const summary = {
    roster: roster.length,
    eligible: emails.size,
    withoutLoginEmail: withoutEmail,
    alreadyInUsers,
  };
  console.log(company + ' user import preview', summary);
  if (!apply || !operations.length) return;

  await users.createIndexes();
  const result = await users.bulkWrite(operations, { ordered: false });
  console.log(company + ' user import applied', {
    inserted: result.upsertedCount,
    updated: result.modifiedCount,
    verifiedInUsers: await users.countDocuments({
      [numberField]: { $in: [...employeeNumbers] },
    }),
  });
}
