// Microsoft Entra ID нэвтрэлт: OpenID Connect Authorization Code Flow + PKCE (confidential client).
// 1) start — state, nonce, PKCE verifier-ийг DB-д (hash-аар түлхүүрлэж) 10 минут хадгалж, browser-ийг
//    HttpOnly cookie-оор холбоод Microsoft руу явуулна.
// 2) callback — гүйлгээг нэг удаа (atomic) авч, cookie-г тулгаж, кодыг токеноор сольж, claim-уудыг
//    шалгаад урьдчилан холбосон (oid+tid) ажилтныг олно. Frontend руу JWT биш, 60 секундын нэг удаагийн
//    солих код (#fragment-д) өгнө.
// 3) exchange — frontend тэр кодоор одоогийн JWT session-оо авна.
// Ажилтныг хэзээ ч шинээр үүсгэхгүй, имэйлээр автоматаар холбохгүй, админ эрхийг claim-аас өгөхгүй.
import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { CryptoProvider } from '@azure/msal-node';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { Model } from 'mongoose';
import { AuthTransactionEntity, UserEntity } from '../db/schemas';
import { AuthService } from './auth.service';
import type { UserLoginResult } from './auth.types';
import { checkIdTokenClaims, type MicrosoftError } from './microsoft-claims';
import { MICROSOFT_SCOPES, type MicrosoftConfig } from './microsoft-config';

export const MICROSOFT_CONFIG = 'MICROSOFT_CONFIG';
export const MSAL_CLIENT = 'MSAL_CLIENT';

/** ConfidentialClientApplication-ийн энд хэрэглэх хэсэг (тестэд дуурайлгана) */
export interface MsalClient {
  getAuthCodeUrl(request: {
    scopes: string[];
    redirectUri: string;
    state: string;
    nonce: string;
    codeChallenge: string;
    codeChallengeMethod: string;
    responseMode: 'query';
    prompt: string;
  }): Promise<string>;
  acquireTokenByCode(request: {
    code: string;
    scopes: string[];
    redirectUri: string;
    codeVerifier: string;
    nonce: string;
    state: string;
  }): Promise<{ idTokenClaims: object } | null>;
}

export const LOGIN_TX_MS = 10 * 60 * 1000;
export const EXCHANGE_TX_MS = 60 * 1000;

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const token = () => randomBytes(32).toString('base64url');

function sameHash(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export class MicrosoftExchangeError extends Error {}

@Injectable()
export class MicrosoftAuthService {
  private readonly logger = new Logger(MicrosoftAuthService.name);
  private readonly pkce = new CryptoProvider();

  constructor(
    @Inject(MICROSOFT_CONFIG) readonly config: MicrosoftConfig,
    @Inject(MSAL_CLIENT) private readonly msal: MsalClient | null,
    @InjectModel(UserEntity.name) private readonly users: Model<UserEntity>,
    @InjectModel(AuthTransactionEntity.name)
    private readonly txs: Model<AuthTransactionEntity>,
    private readonly auth: AuthService,
  ) {}

  get enabled() {
    return this.config.enabled && !!this.msal;
  }

  /** Cookie-ийн зам: redirect URI-ийн `/callback`-гүй хэсэг (жишээ нь /api/auth/microsoft) */
  get cookiePath() {
    if (!this.config.enabled) return '/';
    return new URL(this.config.redirectUri).pathname.replace(/\/callback$/, '');
  }

  /** Алхам 1: Microsoft руу явуулах URL ба browser-ийн cookie-д хадгалах холбоос утга */
  async start(): Promise<{ url: string; binding: string }> {
    if (!this.config.enabled || !this.msal) throw new Error('disabled');
    const state = token();
    const binding = token();
    const nonce = token();
    const { verifier, challenge } = await this.pkce.generatePkceCodes();
    await this.txs.create({
      kind: 'ms_login',
      key: sha256(state),
      bindingHash: sha256(binding),
      nonce,
      codeVerifier: verifier,
      expiresAt: new Date(Date.now() + LOGIN_TX_MS),
    });
    const url = await this.msal.getAuthCodeUrl({
      scopes: MICROSOFT_SCOPES,
      redirectUri: this.config.redirectUri,
      state,
      nonce,
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
      responseMode: 'query',
      prompt: 'select_account',
    });
    return { url, binding };
  }

  /** Алхам 2: Microsoft-ийн callback → frontend руу буцах URL (зөвхөн `${FRONTEND_URL}/login#...`) */
  async callback(
    query: Record<string, unknown>,
    binding: string | undefined,
  ): Promise<string> {
    if (!this.config.enabled || !this.msal)
      return this.back({ error: 'config' });
    const q = (k: string) => {
      const v = query[k];
      return typeof v === 'string' ? v : '';
    };
    const state = q('state');
    if (!state) return this.back({ error: 'invalid' });

    // Нэг удаагийн: олдвол тэр дор нь устгана (давтан ашиглах, зэрэг хүсэлтийг хаана)
    const tx = await this.txs
      .findOneAndDelete({
        kind: 'ms_login',
        key: sha256(state),
        expiresAt: { $gt: new Date() },
      })
      .lean();
    if (!tx?.nonce || !tx.codeVerifier || !tx.bindingHash) {
      return this.back({ error: 'expired' });
    }
    // Эхлүүлсэн browser мөн эсэх (login CSRF / session fixation)
    if (!binding || !sameHash(sha256(binding), tx.bindingHash)) {
      return this.back({ error: 'invalid' });
    }
    if (q('error')) {
      const cancelled =
        q('error') === 'access_denied' || q('error_subcode') === 'cancel';
      return this.back({ error: cancelled ? 'cancelled' : 'failed' });
    }
    const code = q('code');
    if (!code) return this.back({ error: 'invalid' });

    let claims: object | undefined;
    try {
      const result = await this.msal.acquireTokenByCode({
        code,
        scopes: MICROSOFT_SCOPES,
        redirectUri: this.config.redirectUri,
        codeVerifier: tx.codeVerifier,
        nonce: tx.nonce,
        state,
      });
      claims = result?.idTokenClaims;
    } catch (err) {
      const name = (err as { errorCode?: string }).errorCode ?? 'unknown';
      this.logger.warn(`Microsoft token exchange failed: ${name}`);
      return this.back({
        error: name === 'invalid_grant' ? 'expired' : 'failed',
      });
    }

    const check = checkIdTokenClaims(
      claims as Record<string, unknown>,
      this.config,
    );
    if (!check.ok) return this.back({ error: check.error });

    const matches = await this.users
      .find(
        { microsoftTenantId: check.tid, microsoftId: check.oid },
        { _id: 0, id: 1, microsoftLinkedAt: 1 },
      )
      .limit(2)
      .lean();
    if (matches.length > 1) return this.back({ error: 'conflict' });
    const user = matches[0];
    if (!user) return this.back({ error: 'not_employee' });

    const now = new Date();
    await this.users.updateOne({ id: user.id }, { $set: { lastLoginAt: now } });
    if (!user.microsoftLinkedAt) {
      await this.users.updateOne(
        { id: user.id, microsoftLinkedAt: { $exists: false } },
        { $set: { microsoftLinkedAt: now } },
      );
    }
    const exchange = token();
    await this.txs.create({
      kind: 'ms_exchange',
      key: sha256(exchange),
      userId: user.id,
      expiresAt: new Date(Date.now() + EXCHANGE_TX_MS),
    });
    return this.back({ code: exchange });
  }

  /** Алхам 3: нэг удаагийн солих код → одоогийн JWT session */
  async exchange(code: string): Promise<UserLoginResult> {
    const tx = await this.txs
      .findOneAndDelete({
        kind: 'ms_exchange',
        key: sha256(code),
        expiresAt: { $gt: new Date() },
      })
      .lean();
    if (!tx?.userId) throw new MicrosoftExchangeError('expired');
    const session = await this.auth.sessionForUserId(tx.userId);
    if (!session) throw new MicrosoftExchangeError('expired');
    return session;
  }

  /** Frontend руу: тогтмол нэг хаяг, утгууд нь #fragment-д (сервер, log, Referer-т очихгүй) */
  back(result: { code: string } | { error: MicrosoftError }): string {
    const base = this.config.enabled
      ? this.config.frontendUrl
      : (process.env.FRONTEND_URL ?? '').replace(/\/+$/, '');
    const hash =
      'code' in result ? `ms_code=${result.code}` : `ms_error=${result.error}`;
    return `${base}/login#${hash}`;
  }
}
