import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import request from 'supertest';
import { AuthTransactionEntity, OtpEntity, UserEntity } from '../db/schemas';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { fakeModel, type Doc } from './fake-model.testing';
import { MailerService } from './mailer';
import type { MicrosoftConfig } from './microsoft-config';
import { MicrosoftAuthController } from './microsoft.controller';
import {
  MICROSOFT_CONFIG,
  MSAL_CLIENT,
  MicrosoftAuthService,
  type MsalClient,
} from './microsoft.service';

const TID = '11111111-2222-3333-4444-555555555555';
const CID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const OID = '99999999-8888-7777-6666-555555555555';

async function boot(config: MicrosoftConfig, users: Doc[]) {
  const now = Math.floor(Date.now() / 1000);
  const msal: MsalClient = {
    getAuthCodeUrl: (r) =>
      Promise.resolve(`https://login.microsoftonline.com/x?state=${r.state}`),
    acquireTokenByCode: () =>
      Promise.resolve({
        idTokenClaims: {
          iss: `https://login.microsoftonline.com/${TID}/v2.0`,
          aud: CID,
          tid: TID,
          oid: OID,
          exp: now + 600,
        },
      }),
  };
  const mod = await Test.createTestingModule({
    controllers: [AuthController, MicrosoftAuthController],
    providers: [
      AuthService,
      MicrosoftAuthService,
      { provide: JwtService, useValue: new JwtService({ secret: 't' }) },
      { provide: MailerService, useValue: {} },
      { provide: MICROSOFT_CONFIG, useValue: config },
      { provide: MSAL_CLIENT, useValue: config.enabled ? msal : null },
      { provide: getModelToken(UserEntity.name), useValue: fakeModel(users) },
      { provide: getModelToken(OtpEntity.name), useValue: fakeModel([]) },
      {
        provide: getModelToken(AuthTransactionEntity.name),
        useValue: fakeModel([]),
      },
    ],
  }).compile();
  const app = mod.createNestApplication();
  app.setGlobalPrefix('api');
  await app.init();
  return app;
}

describe('Microsoft HTTP урсгал', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('missing configuration: Microsoft is off (503), password routes still work, no registration', async () => {
    app = await boot({ enabled: false }, []);
    const http = request(app.getHttpServer() as Parameters<typeof request>[0]);
    await http.get('/api/auth/providers').expect(200, {
      microsoft: false,
      microsoftPasswordReset: 'https://passwordreset.microsoftonline.com/',
    });
    await http.get('/api/auth/microsoft').expect(503);
    await http.get('/api/auth/microsoft/callback?state=x').expect(503);
    await http
      .post('/api/auth/login')
      .send({ email: 'x@techpack.mn', password: 'nope' })
      .expect(401);
    await http
      .post('/api/auth/register')
      .send({ email: 'x@techpack.mn', password: 'abcd' })
      .expect(404);
    // Хуучин frontend-ийн нийцтэй байдал: үргэлж "login", бүртгэлтэй эсэхийг задлахгүй
    await http
      .post('/api/auth/check')
      .send({ email: 'x@techpack.mn' })
      .expect(200, { next: 'login' });
  });

  it('full redirect flow with a browser-bound HttpOnly cookie', async () => {
    const users: Doc[] = [
      {
        id: 'u-1',
        email: 'bat@techpack.mn',
        name: 'Бат',
        microsoftId: OID,
        microsoftTenantId: TID,
      },
    ];
    app = await boot(
      {
        enabled: true,
        clientId: CID,
        tenantId: TID,
        clientSecret: 's',
        redirectUri: 'https://api.example.test/api/auth/microsoft/callback',
        frontendUrl: 'https://app.example.test',
        secure: true,
      },
      users,
    );
    const http = request(app.getHttpServer() as Parameters<typeof request>[0]);
    const start = await http.get('/api/auth/microsoft').expect(302);
    const cookie = String(start.headers['set-cookie']);
    expect(cookie).toMatch(
      /ms_auth_tx=[^;]+; Max-Age=600; Path=\/api\/auth\/microsoft; .*HttpOnly; Secure; SameSite=Lax/,
    );
    expect(start.headers['cache-control']).toBe('no-store');
    const state = new URL(start.headers.location).searchParams.get('state');

    // Cookie-гүй (өөр browser) → татгалзана
    const foreign = await http
      .get(`/api/auth/microsoft/callback?code=c&state=${state}`)
      .expect(302);
    expect(foreign.headers.location).toBe(
      'https://app.example.test/login#ms_error=invalid',
    );

    const start2 = await http.get('/api/auth/microsoft').expect(302);
    const state2 = new URL(start2.headers.location).searchParams.get('state');
    const back = await http
      .get(`/api/auth/microsoft/callback?code=c&state=${state2}`)
      .set('Cookie', String(start2.headers['set-cookie']).split(';')[0])
      .expect(302);
    const location = back.headers.location;
    expect(location).toMatch(
      /^https:\/\/app\.example\.test\/login#ms_code=[A-Za-z0-9_-]{43}$/,
    );

    const code = location.split('ms_code=')[1];
    const session = await http
      .post('/api/auth/microsoft/exchange')
      .send({ code })
      .expect(200);
    expect((session.body as { user: { id: string } }).user.id).toBe('u-1');
    await http.post('/api/auth/microsoft/exchange').send({ code }).expect(400);
  });
});
