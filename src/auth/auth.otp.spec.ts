import { JwtService } from '@nestjs/jwt';
import type { Model } from 'mongoose';
import type { OtpEntity, UserEntity } from '../db/schemas';
import { AuthService } from './auth.service';
import { fakeModel, type Doc } from './fake-model.testing';
import { MailNotConfiguredError, type MailerService } from './mailer';
import { OTP_MAX_ATTEMPTS } from './otp';
import { hashPassword } from './password';

describe('AuthService — нууц үг сэргээх OTP ба нууц үгээр нэвтрэх', () => {
  const email = 'bat@techpack.mn';
  let users: Doc[];
  let otps: Doc[];
  let sent: { to: string; code: string }[];
  let mailFails: Error | null;
  let service: AuthService;

  const employee = (extra: Doc = {}): Doc => ({
    id: 'u-1',
    email,
    name: 'Бат',
    passwordHash: hashPassword('old1'),
    tokenVersion: 0,
    ...extra,
  });

  beforeEach(() => {
    process.env.ALLOWED_EMAIL_DOMAINS = 'techpack.mn';
    users = [employee()];
    otps = [];
    sent = [];
    mailFails = null;
    const mailer = {
      sendOtp: (to: string, code: string) => {
        if (mailFails) return Promise.reject(mailFails);
        sent.push({ to, code });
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

  const code = () => sent[sent.length - 1].code;
  const wait61s = () => {
    otps[0].sentAt = new Date(Date.now() - 61_000);
  };

  it('valid recovery: emails a 6-digit code, stores only its hash, resets the password', async () => {
    const res = await service.requestOtp(email);
    expect(res).toEqual({ sent: true, resendAfter: 60, expiresIn: 300 });
    expect(code()).toMatch(/^\d{6}$/);
    expect(JSON.stringify(otps)).not.toContain(`"${code()}"`);

    await expect(service.verifyOtp(email, code(), 'new1')).resolves.toEqual({
      ok: true,
    });
    await expect(service.login(email, 'new1')).resolves.toMatchObject({
      user: { email },
    });
    await expect(service.login(email, 'old1')).rejects.toMatchObject({
      status: 401,
    });
  });

  it('invalid code counts down the attempts', async () => {
    await service.requestOtp(email);
    const wrong = code() === '000000' ? '111111' : '000000';
    await expect(service.verifyOtp(email, wrong, 'new1')).rejects.toMatchObject(
      {
        status: 400,
        message: expect.stringContaining('4 оролдлого') as string,
      },
    );
  });

  it('expired code is rejected', async () => {
    await service.requestOtp(email);
    otps[0].expiresAt = new Date(Date.now() - 1);
    await expect(
      service.verifyOtp(email, code(), 'new1'),
    ).rejects.toMatchObject({ status: 400 });
    await expect(service.login(email, 'old1')).resolves.toBeTruthy();
  });

  it('a code works only once', async () => {
    await service.requestOtp(email);
    const c = code();
    await service.verifyOtp(email, c, 'new1');
    await expect(service.verifyOtp(email, c, 'new2')).rejects.toMatchObject({
      status: 400,
    });
    await expect(service.login(email, 'new1')).resolves.toBeTruthy();
  });

  it('a new code replaces the previous one', async () => {
    await service.requestOtp(email);
    const first = code();
    wait61s();
    await service.requestOtp(email);
    if (first !== code()) {
      await expect(
        service.verifyOtp(email, first, 'new1'),
      ).rejects.toMatchObject({ status: 400 });
    }
    await expect(service.verifyOtp(email, code(), 'new1')).resolves.toEqual({
      ok: true,
    });
  });

  it('refuses another code within 60 seconds', async () => {
    await service.requestOtp(email);
    await expect(service.requestOtp(email)).rejects.toMatchObject({
      status: 429,
    });
  });

  it('burns the code after too many wrong tries', async () => {
    await service.requestOtp(email);
    const wrong = code() === '000000' ? '111111' : '000000';
    for (let i = 0; i < OTP_MAX_ATTEMPTS; i++) {
      await expect(
        service.verifyOtp(email, wrong, 'new1'),
      ).rejects.toMatchObject({ status: 400 });
    }
    await expect(
      service.verifyOtp(email, code(), 'new1'),
    ).rejects.toMatchObject({ status: 400 });
    await expect(service.login(email, 'old1')).resolves.toBeTruthy();
  });

  it('concurrent verification with the right code succeeds exactly once', async () => {
    await service.requestOtp(email);
    const c = code();
    const results = await Promise.allSettled([
      service.verifyOtp(email, c, 'aaa1'),
      service.verifyOtp(email, c, 'bbb2'),
      service.verifyOtp(email, c, 'ccc3'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(users[0].tokenVersion).toBe(1);
  });

  it('unknown employee: same answer, no code, no account', async () => {
    const other = 'nobody@techpack.mn';
    await expect(service.requestOtp(other)).resolves.toEqual({
      sent: true,
      resendAfter: 60,
      expiresIn: 300,
    });
    expect(sent).toHaveLength(0);
    expect(otps.find((o) => o.email === other)?.codeHash).toBeUndefined();
    // Хязгаар нь бүртгэлтэй хүнийхтэй ижил
    await expect(service.requestOtp(other)).rejects.toMatchObject({
      status: 429,
    });
    expect(users).toHaveLength(1);
  });

  it('employee without a password cannot create one through recovery', async () => {
    delete users[0].passwordHash;
    await service.requestOtp(email);
    expect(sent).toHaveLength(0);
    await expect(
      service.verifyOtp(email, '123456', 'new1'),
    ).rejects.toMatchObject({ status: 400 });
    expect(users[0].passwordHash).toBeUndefined();
  });

  it('Microsoft-only account: no recovery code and no password sign-in', async () => {
    users[0].authProvider = 'microsoft';
    await service.requestOtp(email);
    expect(sent).toHaveLength(0);
    await expect(service.login(email, 'old1')).rejects.toMatchObject({
      status: 401,
    });
  });

  it('a reset logs out sessions issued before it', async () => {
    const before = await service.login(email, 'old1');
    expect(await service.verifyUser(before.token)).not.toBeNull();
    await service.requestOtp(email);
    await service.verifyOtp(email, code(), 'new1');
    expect(await service.verifyUser(before.token)).toBeNull();
    const after = await service.login(email, 'new1');
    expect(await service.verifyUser(after.token)).not.toBeNull();
  });

  it('mail delivery failure is reported and the limit is given back', async () => {
    mailFails = new Error('smtp down');
    await expect(service.requestOtp(email)).rejects.toMatchObject({
      status: 503,
    });
    expect(otps[0].codeHash).toBeUndefined();
    mailFails = new MailNotConfiguredError('no smtp');
    await expect(service.requestOtp(email)).rejects.toMatchObject({
      status: 503,
    });
    mailFails = null;
    await expect(service.requestOtp(email)).resolves.toMatchObject({
      sent: true,
    });
  });

  it('rejects other domains', async () => {
    await expect(service.requestOtp('x@gmail.com')).rejects.toMatchObject({
      status: 403,
    });
  });

  it('admin (local) login still works and records lastLoginAt', async () => {
    users.push({
      id: 'admin-1',
      email: 'admin@event.mn',
      name: 'Админ',
      isAdmin: true,
      authProvider: 'local',
      passwordHash: hashPassword('adm1'),
    });
    const session = await service.login('admin@event.mn', 'adm1');
    expect(session.user.dev).toBe(true);
    expect(users[1].lastLoginAt).toBeInstanceOf(Date);
  });

  it('records a reset request only for accounts that have a password', async () => {
    expect(await service.requestReset(email)).toEqual({ ok: true });
    expect(users[0].resetRequestedAt).toBeInstanceOf(Date);
    expect(await service.requestReset('nobody@techpack.mn')).toEqual({
      ok: true,
    });
    expect(users).toHaveLength(1);
  });

  it('there is no public registration', () => {
    expect(
      (service as unknown as Record<string, unknown>).register,
    ).toBeUndefined();
    expect(
      (service as unknown as Record<string, unknown>).check,
    ).toBeUndefined();
  });
});
