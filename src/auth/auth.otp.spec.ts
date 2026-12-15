import { JwtService } from '@nestjs/jwt';
import type { Model } from 'mongoose';
import type { OtpEntity, UserEntity } from '../db/schemas';
import { AuthService } from './auth.service';
import type { MailerService } from './mailer';
import { OTP_MAX_ATTEMPTS } from './otp';

// Mongoose-ийн энд ашигладаг хэдэн үйлдлийг санах ойд дуурайлгасан жижиг загвар
type Doc = Record<string, unknown>;

function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([key, cond]) => {
    const value = doc[key];
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      const c = cond as { $exists?: boolean; $gt?: Date; $lt?: number };
      if (c.$exists !== undefined && (value !== undefined) !== c.$exists)
        return false;
      if (c.$gt !== undefined && !((value as Date) > c.$gt)) return false;
      if (c.$lt !== undefined && !((value as number) < c.$lt)) return false;
      return true;
    }
    return value === cond;
  });
}

function apply(doc: Doc, update: Doc, inserted: boolean) {
  const u = update as {
    $set?: Doc;
    $unset?: Doc;
    $inc?: Record<string, number>;
    $setOnInsert?: Doc;
  };
  Object.assign(doc, u.$set ?? {});
  if (inserted) Object.assign(doc, u.$setOnInsert ?? {});
  for (const key of Object.keys(u.$unset ?? {})) delete doc[key];
  for (const [key, n] of Object.entries(u.$inc ?? {}))
    doc[key] = ((doc[key] as number) ?? 0) + n;
}

function fakeModel(docs: Doc[]) {
  const lean = <T>(value: T) => {
    const query = {
      lean: () => Promise.resolve(value),
      select: () => query,
    };
    return query;
  };
  return {
    findOne: (filter: Doc) =>
      lean(docs.find((d) => matches(d, filter)) ?? null),
    exists: (filter: Doc) =>
      Promise.resolve(docs.some((d) => matches(d, filter)) ? {} : null),
    updateOne(filter: Doc, update: Doc, opts?: { upsert?: boolean }) {
      let doc = docs.find((d) => matches(d, filter));
      let inserted = false;
      if (!doc && opts?.upsert) {
        doc = { ...filter };
        docs.push(doc);
        inserted = true;
      }
      if (doc) apply(doc, update, inserted);
      return Promise.resolve({
        matchedCount: doc ? 1 : 0,
        modifiedCount: doc ? 1 : 0,
      });
    },
    findOneAndUpdate(filter: Doc, update: Doc) {
      const doc = docs.find((d) => matches(d, filter));
      if (doc) apply(doc, update, false);
      return lean(doc ? { ...doc } : null);
    },
  };
}

describe('AuthService OTP', () => {
  const email = 'bat@techpack.mn';
  let users: Doc[];
  let otps: Doc[];
  let sent: string[];
  let service: AuthService;

  beforeEach(() => {
    process.env.ALLOWED_EMAIL_DOMAINS = 'techpack.mn';
    // Нэвтрэх эрх зөвхөн database-д байгаа имэйлд (roster-оос импортолсон)
    users = [{ id: 'u-bat', name: 'Бат', email }];
    otps = [];
    sent = [];
    const mailer = {
      sendOtp: (_to: string, code: string) => {
        sent.push(code);
        return Promise.resolve();
      },
    } as unknown as MailerService;
    service = new AuthService(
      new JwtService({ secret: 'test-secret' }),
      fakeModel(users) as unknown as Model<UserEntity>,
      fakeModel(otps) as unknown as Model<OtpEntity>,
      mailer,
    );
  });

  it('emails a code and stores only its hash', async () => {
    const res = await service.requestOtp(email);
    expect(res).toEqual({ sent: true, resendAfter: 60, expiresIn: 600 });
    expect(sent[0]).toMatch(/^\d{6}$/);
    expect(JSON.stringify(otps)).not.toContain(`"${sent[0]}"`);
  });

  it('refuses another code within 60 seconds', async () => {
    await service.requestOtp(email);
    await expect(service.requestOtp(email)).rejects.toMatchObject({
      status: 429,
    });
  });

  it('rejects other domains', async () => {
    await expect(service.requestOtp('x@gmail.com')).rejects.toMatchObject({
      status: 403,
    });
  });

  it('refuses emails that are not in the database, and creates nobody', async () => {
    const stranger = 'nobody@techpack.mn';
    for (const attempt of [
      () => service.check(stranger),
      () => service.register(stranger, 'abcd1234'),
      () => service.requestOtp(stranger),
      () => service.verifyOtp(stranger, '123456', 'abcd1234'),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ status: 403 });
    }
    expect(sent).toHaveLength(0);
    expect(users).toHaveLength(1);
  });

  it('sets the password with the right code and the code works once', async () => {
    await service.requestOtp(email);
    const result = await service.verifyOtp(email, sent[0], 'abcd1234');
    expect(result.user.email).toBe(email);
    expect(await service.login(email, 'abcd1234')).toBeTruthy();
    await expect(
      service.verifyOtp(email, sent[0], 'other123'),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('burns the code after too many wrong tries', async () => {
    await service.requestOtp(email);
    const wrong = sent[0] === '000000' ? '111111' : '000000';
    for (let i = 0; i < OTP_MAX_ATTEMPTS; i++) {
      await expect(
        service.verifyOtp(email, wrong, 'abcd1234'),
      ).rejects.toMatchObject({ status: 400 });
    }
    await expect(
      service.verifyOtp(email, sent[0], 'abcd1234'),
    ).rejects.toMatchObject({ status: 400 });
    expect(users[0].passwordHash).toBeUndefined();
  });

  it('a reset logs out tokens issued before it', async () => {
    await service.requestOtp(email);
    const first = await service.verifyOtp(email, sent[0], 'abcd1234');
    expect(await service.verifyUser(first.token)).not.toBeNull();

    otps[0].sentAt = new Date(Date.now() - 61_000);
    await service.requestOtp(email);
    const second = await service.verifyOtp(email, sent[1], 'newpass1');
    expect(await service.verifyUser(first.token)).toBeNull();
    expect(await service.verifyUser(second.token)).not.toBeNull();
    await expect(service.login(email, 'abcd1234')).rejects.toMatchObject({
      status: 401,
    });
  });

  it('records a reset request only for accounts that have a password', async () => {
    await service.requestOtp(email);
    await service.verifyOtp(email, sent[0], 'abcd1234');
    expect(await service.requestReset(email)).toEqual({ ok: true });
    expect(users[0].resetRequestedAt).toBeInstanceOf(Date);

    // Unknown address: same answer, nothing created
    expect(await service.requestReset('nobody@techpack.mn')).toEqual({
      ok: true,
    });
    expect(users).toHaveLength(1);
  });

  it('logout revokes the token, and a new login works again', async () => {
    const first = await service.register(email, 'abcd1234');
    expect(await service.verifyUser(first.token)).not.toBeNull();
    await service.logout('u-bat');
    expect(await service.verifyUser(first.token)).toBeNull();
    const second = await service.login(email, 'abcd1234');
    expect(await service.verifyUser(second.token)).not.toBeNull();
  });

  it('accepts the full password when the old form cut it to 8 characters', async () => {
    // Хуучин талбар "password12"-ыг "password" болгож хадгалсан
    await service.register(email, 'password');
    await expect(service.login(email, 'password12')).resolves.toMatchObject({
      user: { email },
    });
    await expect(service.login(email, 'passwork12')).rejects.toMatchObject({
      status: 401,
    });
  });

  it('lets a registered user set a password straight away, once', async () => {
    const session = await service.register(email, 'abcd1234');
    expect(session.user.email).toBe(email);
    await expect(service.register(email, 'other')).rejects.toMatchObject({
      status: 409,
    });
    await expect(service.login(email, 'abcd1234')).resolves.toMatchObject({
      user: { email },
    });
  });
});
