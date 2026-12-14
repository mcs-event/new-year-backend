// Microsoft-ийн ID token-ий claim-уудыг шалгах цэвэр функц.
// Token нь backend-ээс Microsoft-ийн token endpoint руу шууд (TLS) хийсэн хүсэлтээр ирдэг; MSAL nonce-г
// шалгана. Энд issuer, audience, хугацаа, tenant, хувийн/зочин бүртгэлийг нэмж шалгана.
import { PERSONAL_ACCOUNTS_TENANT } from './microsoft-config';

/** Frontend-д дамжуулах алдааны код (`/login#ms_error=<код>`) */
export type MicrosoftError =
  | 'cancelled'
  | 'expired'
  | 'invalid'
  | 'personal_account'
  | 'wrong_tenant'
  | 'guest'
  | 'not_employee'
  | 'conflict'
  | 'config'
  | 'failed';

export type IdTokenClaims = Record<string, unknown>;

export type ClaimCheck =
  { ok: true; oid: string; tid: string } | { ok: false; error: MicrosoftError };

/** Хугацааны зөрүүг (clock skew) зөвшөөрөх — 5 минут */
const SKEW_S = 300;

export function checkIdTokenClaims(
  claims: IdTokenClaims | undefined,
  expected: { clientId: string; tenantId: string },
  nowMs = Date.now(),
): ClaimCheck {
  if (!claims) return { ok: false, error: 'invalid' };
  const str = (k: string) => {
    const v = claims[k];
    return typeof v === 'string' ? v : '';
  };
  const num = (k: string) => {
    const v = claims[k];
    return typeof v === 'number' ? v : NaN;
  };
  const tid = str('tid').toLowerCase();
  const oid = str('oid').toLowerCase();
  const iss = str('iss');

  if (tid === PERSONAL_ACCOUNTS_TENANT) {
    return { ok: false, error: 'personal_account' };
  }
  if (!tid || tid !== expected.tenantId) {
    return { ok: false, error: 'wrong_tenant' };
  }
  if (iss !== `https://login.microsoftonline.com/${tid}/v2.0`) {
    return { ok: false, error: 'invalid' };
  }
  const aud = claims.aud;
  const audOk = Array.isArray(aud)
    ? aud.length === 1 && aud[0] === expected.clientId
    : aud === expected.clientId;
  if (!audOk) return { ok: false, error: 'invalid' };

  const now = nowMs / 1000;
  const exp = num('exp');
  if (!Number.isFinite(exp) || exp + SKEW_S < now) {
    return { ok: false, error: 'expired' };
  }
  const nbf = num('nbf');
  if (Number.isFinite(nbf) && nbf - SKEW_S > now) {
    return { ok: false, error: 'invalid' };
  }
  const iat = num('iat');
  if (Number.isFinite(iat) && iat - SKEW_S > now) {
    return { ok: false, error: 'invalid' };
  }
  if (!oid) return { ok: false, error: 'invalid' };

  // Зочин (B2B guest): өөр байгууллага/хувийн бүртгэлээр баталгаажсан — `idp` нь issuer-ээс өөр.
  // `acct` (optional claim) 1 бол зочин.
  const idp = str('idp');
  if ((idp && idp !== iss) || claims.acct === 1) {
    return { ok: false, error: 'guest' };
  }
  return { ok: true, oid, tid };
}
