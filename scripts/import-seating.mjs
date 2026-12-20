// python3 scripts/read-seating.py <xlsx> | node --env-file=.env scripts/import-seating.mjs [--apply]
// Insert once. Never overwrite a reviewed plan or modify users.
import mongoose from 'mongoose';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const tables = JSON.parse(readFileSync(0, 'utf8'));
assert.equal(tables.length, 19);
const guests = tables.flatMap((t) => t.guests);
assert.equal(guests.length, 188);
const norm = (s) => s.normalize('NFC').trim().toLowerCase();
try {
  await mongoose.connect(process.env.MONGODB_URI, {
    dbName: process.env.MONGODB_DB ?? 'new-year',
  });
  const db = mongoose.connection;
  const users = await db
    .collection('users')
    .find({}, { projection: { id: 1, firstName: 1, lastName: 1, company: 1 } })
    .toArray();
  const used = new Set();
  for (const guest of guests) {
    const [, first, initial] =
      norm(guest.name).match(/^(.+?)\s*\((.)\.?\)$/) ?? [];
    const candidates = initial
      ? users.filter(
          (u) =>
            norm(u.company) === norm(guest.company) &&
            norm(u.firstName ?? '') === first,
        )
      : [];
    const matches = candidates.filter((u) =>
      norm(u.lastName ?? '').startsWith(initial),
    );
    // If the roster lacks a surname, require a unique first name on BOTH sides within the company.
    if (
      candidates.length === 1 &&
      !candidates[0].lastName &&
      guests.filter(
        (g) =>
          norm(g.company) === norm(guest.company) &&
          norm(g.name).split(' (')[0] === first,
      ).length === 1
    )
      matches.push(candidates[0]);
    if (matches.length === 1) {
      guest.userId = matches[0].id;
      assert(!used.has(guest.userId));
      used.add(guest.userId);
    }
  }
  console.log({
    tables: tables.length,
    guests: guests.length,
    matched: used.size,
    unmatched: guests.filter((g) => !g.userId).map((g) => g.company),
  });
  if (process.argv.includes('--apply')) {
    const plans = db.collection('seatingPlans');
    const plan = { _id: '2026', published: false, tables };
    assert.equal(used.size, 186);
    assert(guests.every((g) => g.userId || g.company === 'USS'));
    await plans.updateOne(
      { _id: plan._id },
      { $setOnInsert: plan },
      { upsert: true },
    );
    const stored = await plans.findOne({ _id: plan._id });
    assert.ok(
      JSON.stringify(stored.tables) === JSON.stringify(tables),
      'Stored plan differs',
    );
    assert.ok(
      await plans.findOne({ _id: plan._id, published: false }),
      'Check publication status',
    );
    console.log('Verified private plan');
  }
} finally {
  await mongoose.disconnect();
}
