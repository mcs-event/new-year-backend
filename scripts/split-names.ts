import 'dotenv/config';
import { connect, disconnect } from 'mongoose';
import { splitName } from '../src/db/names';
import { UserEntity, UserSchema } from '../src/db/schemas';

// users.name ("Овог Нэр")-ийг lastName, firstName болгож салгана.
// Анхдагчаар зөвхөн харуулна; --apply өгвөл бичнэ. Дахин ажиллуулахад аюулгүй.
async function main() {
  const args = process.argv.slice(2);
  const apply = args[0] === '--apply';
  if (args.length && (!apply || args.length !== 1)) {
    throw new Error('Usage: npm run split:names -- [--apply]');
  }
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is required');

  const mongo = await connect(uri, {
    dbName: process.env.MONGODB_DB ?? 'new-year',
    serverSelectionTimeoutMS: 8000,
    autoCreate: false,
    autoIndex: false,
  });
  const users = mongo.connection.model(UserEntity.name, UserSchema);
  const people = await users
    .find({}, { _id: 1, name: 1, lastName: 1, firstName: 1 })
    .lean();

  const changes = people
    .map((user) => ({ user, parts: splitName(user.name) }))
    .filter(
      ({ user, parts }) =>
        (user.lastName ?? null) !== parts.lastName ||
        user.firstName !== parts.firstName,
    );
  // Овоггүй эсвэл 2-оос олон үгтэй нэрийг шалгахад харуулна
  const unusual = changes.filter(
    ({ parts }) => !parts.lastName || parts.firstName.includes(' '),
  );

  console.log(`db: ${mongo.connection.db?.databaseName}`);
  console.log({ users: people.length, toUpdate: changes.length });
  for (const { user, parts } of [...changes.slice(0, 5), ...unusual]) {
    console.log(
      `  "${user.name}" → lastName: ${parts.lastName}, firstName: ${parts.firstName}`,
    );
  }

  if (!apply || !changes.length) return;
  const result = await users.bulkWrite(
    changes.map(({ user, parts }) => ({
      updateOne: { filter: { _id: user._id }, update: { $set: parts } },
    })),
  );
  console.log('applied', { modified: result.modifiedCount });
}

main()
  .catch((error: Error) => {
    console.error(error.name === 'Error' ? error.message : error.name);
    process.exitCode = 1;
  })
  .finally(() => disconnect());
