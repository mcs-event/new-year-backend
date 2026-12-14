import { JwtService } from '@nestjs/jwt';
import { createHash } from 'crypto';
import type { Model } from 'mongoose';
import type {
  AuthTransactionEntity,
  OtpEntity,
  UserEntity,
} from '../db/schemas';
import { AuthService } from './auth.service';
import { fakeModel, type Doc } from './fake-model.testing';
import type { MailerService } from './mailer';
import { checkIdTokenClaims } from './microsoft-claims';
import {
  MicrosoftConfigError,
  PERSONAL_ACCOUNTS_TENANT,
  microsoftConfig,
  type MicrosoftConfig,
} from './microsoft-config';
import { directoryRows, planMicrosoftMapping } from './microsoft-mapping';
import { MicrosoftAuthService, type MsalClient } from './microsoft.service';

const TID = '11111111-2222-3333-4444-555555555555';
const CID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const OID = '99999999-8888-7777-6666-555555555555';
const FRONT = 'https://app.example.test';

const config: MicrosoftConfig = {
  enabled: true,
  clientId: CID,
  tenantId: TID,
  clientSecret: 'secret',
  redirectUri: 'https://api.example.test/api/auth/microsoft/callback',
  frontendUrl: FRONT,
  secure: true,
};

const nowS = () => Math.floor(Date.now() / 1000);
const claimsFor = (over: Doc = {}): Doc => ({
  iss: `https://login.microsoftonline.com/${TID}/v2.0`,
  aud: CID,
  tid: TID,
  oid: OID,
  exp: nowS() + 3600,
  nbf: nowS() - 10,
  iat: nowS() - 10,
  ...over,
});

describe('Microsoft нэвтрэлт', () => {
  let users: Doc[];
  let txs: Doc[];
  let claims: Doc;
  let tokenError: Error | null;
  let urlRequests: Parameters<MsalClient['getAuthCodeUrl']>[0][];
  let codeRequests: Parameters<MsalClient['acquireTokenByCode']>[0][];
  let auth: AuthService;
  let ms: MicrosoftAuthService;

  const make = (cfg: MicrosoftConfig = config) => {
    const msal: MsalClient = {
      getAuthCodeUrl: (r) => {
        urlRequests.push(r);
        return Promise.resolve(
          `https://login.microsoftonline.com/${TID}/oauth2/v2.0/authorize?state=${r.state}`,
        );
      },
      acquireTokenByCode: (r) => {
        codeRequests.push(r);
        if (tokenError) return Promise.reject(tokenError);
        return Promise.resolve({ idTokenClaims: claims });
      },
    };
    return new MicrosoftAuthService(
      cfg,
      cfg.enabled ? msal : null,
      fakeModel(users) as unknown as Model<UserEntity>,
      fakeModel(txs) as unknown as Model<AuthTransactionEntity>,
      auth,
    );
  };

  beforeEach(() => {
    users = [];
    txs = [];
    claims = claimsFor();
    tokenError = null;
    urlRequests = [];
    codeRequests = [];
    auth = new AuthService(
      new JwtService({ secret: 'test-secret' }),
      fakeModel(users) as unknown as Model<UserEntity>,
      fakeModel([]) as unknown as Model<OtpEntity>,
      {} as MailerService,
    );
    ms = make();
  });

  const employee = (extra: Doc = {}): Doc => ({
    id: 'u-1',
    email: 'bat@techpack.mn',
    name: 'Бат',
    company: 'TechPack',
    tableNo: 7,
    tokenVersion: 0,
    microsoftId: OID,
    microsoftTenantId: TID,
    ...extra,
  });

  /** start → Microsoft → callback; frontend руу буцах URL */
  async function signIn(query: Doc = {}, binding?: string) {
    const started = await ms.start();
    const state = urlRequests[urlRequests.length - 1].state;
    return ms.callback(
      { code: 'auth-code', state, ...query },
      binding ?? started.binding,
    );
  }
  const hash = (url: string) => new URLSearchParams(url.split('#')[1]);

  it('existing linked employee signs in and gets the usual JWT session', async () => {
    users.push(employee({ microsoftLinkedAt: new Date(0) }));
    const back = await signIn();
    expect(back.startsWith(`${FRONT}/login#ms_code=`)).toBe(true);
    expect(back).not.toMatch(/eyJ/); // JWT URL-д байхгүй

    const session = await ms.exchange(hash(back).get('ms_code')!);
    expect(session.user).toMatchObject({
      id: 'u-1',
      email: 'bat@techpack.mn',
      dev: false,
    });
    expect(await auth.verifyUser(session.token)).toMatchObject({ sub: 'u-1' });
    expect(users[0].lastLoginAt).toBeInstanceOf(Date);
    expect(users[0].microsoftLinkedAt).toEqual(new Date(0));
  });

  it('first sign-in of a pre-provisioned employee records the link and keeps their data', async () => {
    users.push(employee());
    const before = { ...users[0] };
    const back = await signIn();
    expect(hash(back).get('ms_code')).toBeTruthy();
    const { lastLoginAt, microsoftLinkedAt, ...rest } = users[0];
    expect(microsoftLinkedAt).toBeInstanceOf(Date);
    expect(lastLoginAt).toBeInstanceOf(Date);
    expect(rest).toEqual(before);
  });

  it('uses PKCE (S256) and sends the same nonce/verifier to the token exchange', async () => {
    users.push(employee());
    await signIn();
    const [u] = urlRequests;
    const [c] = codeRequests;
    expect(u.codeChallengeMethod).toBe('S256');
    expect(u.scopes).toEqual(['openid', 'profile', 'email']);
    expect(
      createHash('sha256').update(c.codeVerifier).digest('base64url'),
    ).toBe(u.codeChallenge);
    expect(c.nonce).toBe(u.nonce);
    // DB-д state-ийн өөрийг хадгалахгүй
    expect(JSON.stringify(txs)).not.toContain(u.state);
  });

  it('unknown employee is rejected and nobody is created or linked by email', async () => {
    users.push(
      employee({ microsoftId: undefined, microsoftTenantId: undefined }),
    );
    claims = claimsFor({
      email: 'bat@techpack.mn',
      preferred_username: 'bat@techpack.mn',
    });
    expect(hash(await signIn()).get('ms_error')).toBe('not_employee');
    expect(users).toHaveLength(1);
    expect(users[0].microsoftId).toBeUndefined();
  });

  it.each([
    [
      'wrong tenant',
      { tid: 'ffffffff-2222-3333-4444-555555555555' },
      'wrong_tenant',
    ],
    ['personal account', { tid: PERSONAL_ACCOUNTS_TENANT }, 'personal_account'],
    ['guest account', { idp: 'https://sts.windows.net/other/' }, 'guest'],
    ['expired token', { exp: nowS() - 3600 }, 'expired'],
    ['wrong audience', { aud: 'someone-else' }, 'invalid'],
    ['wrong issuer', { iss: 'https://evil.example/v2.0' }, 'invalid'],
  ])('%s is rejected', async (_name, over, error) => {
    users.push(employee());
    claims = claimsFor(over);
    expect(hash(await signIn()).get('ms_error')).toBe(error);
    expect(txs.filter((t) => t.kind === 'ms_exchange')).toHaveLength(0);
  });

  it('duplicate Microsoft identity on two employees is a conflict', async () => {
    users.push(employee(), employee({ id: 'u-2', email: 'dup@techpack.mn' }));
    expect(hash(await signIn()).get('ms_error')).toBe('conflict');
  });

  it('invalid or replayed state is rejected', async () => {
    users.push(employee());
    expect(
      hash(await ms.callback({ code: 'x', state: 'forged' }, 'b')).get(
        'ms_error',
      ),
    ).toBe('expired');
    expect(hash(await ms.callback({ code: 'x' }, 'b')).get('ms_error')).toBe(
      'invalid',
    );

    const { binding } = await ms.start();
    const state = urlRequests[0].state;
    expect(
      hash(await ms.callback({ code: 'c', state }, binding)).get('ms_code'),
    ).toBeTruthy();
    expect(
      hash(await ms.callback({ code: 'c', state }, binding)).get('ms_error'),
    ).toBe('expired');
  });

  it('callback from another browser (no/wrong binding cookie) is rejected', async () => {
    users.push(employee());
    expect(hash(await signIn({}, 'attacker-cookie')).get('ms_error')).toBe(
      'invalid',
    );
    expect(codeRequests).toHaveLength(0);
  });

  it('expired authentication session is rejected', async () => {
    users.push(employee());
    await ms.start();
    txs[0].expiresAt = new Date(Date.now() - 1);
    const back = await ms.callback(
      { code: 'c', state: urlRequests[0].state },
      'x',
    );
    expect(hash(back).get('ms_error')).toBe('expired');
  });

  it('nonce mismatch reported by MSAL fails closed', async () => {
    users.push(employee());
    tokenError = Object.assign(new Error('nonce mismatch'), {
      errorCode: 'nonce_mismatch',
    });
    expect(hash(await signIn()).get('ms_error')).toBe('failed');
  });

  it('user cancelling at Microsoft returns "cancelled"', async () => {
    const back = await signIn({ code: undefined, error: 'access_denied' });
    expect(hash(back).get('ms_error')).toBe('cancelled');
  });

  it('exchange code is single-use and short-lived', async () => {
    users.push(employee());
    const code = hash(await signIn()).get('ms_code')!;
    await expect(ms.exchange(code)).resolves.toBeTruthy();
    await expect(ms.exchange(code)).rejects.toThrow();

    const code2 = hash(await signIn()).get('ms_code')!;
    txs.find((t) => t.kind === 'ms_exchange')!.expiresAt = new Date(
      Date.now() - 1,
    );
    await expect(ms.exchange(code2)).rejects.toThrow();
  });

  it('admin rights come only from the database, never from Microsoft claims', async () => {
    users.push(employee());
    claims = claimsFor({ roles: ['Admin'], groups: ['admins'] });
    const session = await ms.exchange(hash(await signIn()).get('ms_code')!);
    expect(session.user.dev).toBe(false);
  });

  it('disabled configuration fails closed', async () => {
    ms = make({ enabled: false });
    expect(ms.enabled).toBe(false);
    await expect(ms.start()).rejects.toThrow();
  });
});

describe('microsoftConfig', () => {
  const base = {
    MICROSOFT_AUTH_ENABLED: 'true',
    MICROSOFT_CLIENT_ID: CID,
    MICROSOFT_TENANT_ID: TID,
    MICROSOFT_CLIENT_SECRET: 's',
    BACKEND_URL: 'http://localhost:4000',
    FRONTEND_URL: 'http://localhost:3000',
  };

  it('is off unless explicitly enabled', () => {
    expect(microsoftConfig({})).toEqual({ enabled: false });
  });

  it('builds the callback URL from BACKEND_URL', () => {
    expect(microsoftConfig(base)).toMatchObject({
      enabled: true,
      redirectUri: 'http://localhost:4000/api/auth/microsoft/callback',
      frontendUrl: 'http://localhost:3000',
      secure: false,
    });
  });

  it.each([
    ['missing secret', { MICROSOFT_CLIENT_SECRET: '' }],
    ['multi-tenant authority', { MICROSOFT_TENANT_ID: 'common' }],
    [
      'personal accounts tenant',
      { MICROSOFT_TENANT_ID: PERSONAL_ACCOUNTS_TENANT },
    ],
    [
      'non-https redirect',
      {
        MICROSOFT_REDIRECT_URI:
          'http://api.example.test/api/auth/microsoft/callback',
      },
    ],
    ['localhost in production', { NODE_ENV: 'production' }],
  ])('refuses to start with %s', (_name, over) => {
    expect(() => microsoftConfig({ ...base, ...over })).toThrow(
      MicrosoftConfigError,
    );
  });
});

describe('checkIdTokenClaims', () => {
  it('accepts a member of the tenant', () => {
    expect(
      checkIdTokenClaims(claimsFor(), { clientId: CID, tenantId: TID }),
    ).toEqual({
      ok: true,
      oid: OID,
      tid: TID,
    });
  });
  it('rejects missing claims', () => {
    expect(
      checkIdTokenClaims(undefined, { clientId: CID, tenantId: TID }),
    ).toEqual({
      ok: false,
      error: 'invalid',
    });
  });
});

describe('planMicrosoftMapping', () => {
  const employees = [
    { id: 'u-1', email: 'a@techpack.mn' },
    {
      id: 'u-2',
      email: 'b@techpack.mn',
      microsoftId: OID,
      microsoftTenantId: TID,
    },
    { id: 'u-3', email: 'c@techpack.mn' },
  ];
  const oid = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;

  it('links, skips unchanged and reports every problem without creating anyone', () => {
    const csv = [
      'id,displayName,userPrincipalName,mail,userType',
      `${oid(1)},A,a@techpack.onmicrosoft.com,a@techpack.mn,Member`,
      `${OID},B,b@techpack.mn,,Member`,
      `${oid(3)},X,x@techpack.mn,x@techpack.mn,Member`,
      `${oid(4)},G,g@techpack.mn,c@techpack.mn,Guest`,
      `not-a-guid,C,c@techpack.mn,,Member`,
      `${oid(5)},B2,b@techpack.mn,,Member`,
    ].join('\n');
    const plan = planMicrosoftMapping(directoryRows(csv), employees, TID);
    expect(plan.link).toEqual([
      { userId: 'u-1', email: 'a@techpack.mn', oid: oid(1), line: 2 },
    ]);
    expect(plan.unchanged).toEqual([]);
    const reasons = plan.problems
      .map((p) => `${p.line}:${p.reason}`)
      .join('\n');
    expect(reasons).toMatch(/4:.*олдсонгүй/);
    expect(reasons).toMatch(/5:.*Guest/);
    expect(reasons).toMatch(/6:.*Object ID буруу/);
    // b@ хоёр мөрөнд → аль алиныг нь алгасна
    expect(reasons).toMatch(/3:.*олон мөрөнд/);
    expect(reasons).toMatch(/7:.*олон мөрөнд/);
  });

  it('is idempotent and never overwrites an existing link', () => {
    const plan = planMicrosoftMapping(
      [
        { line: 2, oid: OID, emails: ['b@techpack.mn'] },
        { line: 3, oid: oid(7), emails: ['c@techpack.mn', 'a@techpack.mn'] },
      ],
      employees,
      TID,
    );
    expect(plan.unchanged).toHaveLength(1);
    expect(plan.problems[0].reason).toMatch(/Хоёрдмол/);

    const conflict = planMicrosoftMapping(
      [
        { line: 2, oid: oid(8), emails: ['b@techpack.mn'] },
        { line: 3, oid: OID, emails: ['c@techpack.mn'] },
      ],
      employees,
      TID,
    );
    expect(conflict.link).toHaveLength(0);
    expect(conflict.problems.map((p) => p.reason).join()).toMatch(
      /дарж бичихгүй.*аль хэдийн/s,
    );
  });
});
