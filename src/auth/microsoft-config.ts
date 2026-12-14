// Microsoft Entra ID нэвтрэлтийн тохиргоо (.env). Идэвхтэй үед бүх утгыг эхлэхэд шалгана —
// дутуу бол сервер асахгүй (fail closed). Идэвхгүй бол Microsoft нэвтрэлт 503, бусад нь хэвийн.

const GUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Хувийн Microsoft бүртгэлийн (outlook.com, hotmail г.м.) tenant */
export const PERSONAL_ACCOUNTS_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

export const MICROSOFT_SCOPES = ['openid', 'profile', 'email'];

export type MicrosoftConfig =
  | { enabled: false }
  | {
      enabled: true;
      clientId: string;
      tenantId: string;
      clientSecret: string;
      redirectUri: string;
      /** Frontend-ийн origin — callback зөвхөн `${frontendUrl}/login` руу буцаана */
      frontendUrl: string;
      /** Cookie-д Secure тавих эсэх (https redirect URI) */
      secure: boolean;
    };

export class MicrosoftConfigError extends Error {}

function origin(raw: string, name: string, production: boolean): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new MicrosoftConfigError(`${name} буруу URL байна`);
  }
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new MicrosoftConfigError(
      `${name} https байх ёстой (localhost-оос бусад)`,
    );
  }
  if (production && local) {
    throw new MicrosoftConfigError(
      `${name} production дээр localhost байж болохгүй`,
    );
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new MicrosoftConfigError(
      `${name}-д нэвтрэх мэдээлэл, query, # байж болохгүй`,
    );
  }
  return url;
}

export function microsoftConfig(env = process.env): MicrosoftConfig {
  if (env.MICROSOFT_AUTH_ENABLED !== 'true') return { enabled: false };
  const production = env.NODE_ENV === 'production';
  const missing = [
    'MICROSOFT_CLIENT_ID',
    'MICROSOFT_TENANT_ID',
    'MICROSOFT_CLIENT_SECRET',
    'FRONTEND_URL',
  ].filter((k) => !env[k]?.trim());
  if (!env.MICROSOFT_REDIRECT_URI?.trim() && !env.BACKEND_URL?.trim()) {
    missing.push('MICROSOFT_REDIRECT_URI (эсвэл BACKEND_URL)');
  }
  if (missing.length) {
    throw new MicrosoftConfigError(
      `MICROSOFT_AUTH_ENABLED=true боловч дутуу: ${missing.join(', ')}`,
    );
  }
  const clientId = env.MICROSOFT_CLIENT_ID!.trim();
  const tenantId = env.MICROSOFT_TENANT_ID!.trim().toLowerCase();
  if (!GUID_RE.test(clientId)) {
    throw new MicrosoftConfigError('MICROSOFT_CLIENT_ID GUID байх ёстой');
  }
  // common / organizations / consumers биш — зөвхөн нэг байгууллагын tenant
  if (!GUID_RE.test(tenantId) || tenantId === PERSONAL_ACCOUNTS_TENANT) {
    throw new MicrosoftConfigError(
      'MICROSOFT_TENANT_ID байгууллагын Directory (tenant) ID (GUID) байх ёстой',
    );
  }
  const redirect = origin(
    env.MICROSOFT_REDIRECT_URI?.trim() ||
      `${env.BACKEND_URL!.trim().replace(/\/+$/, '')}/api/auth/microsoft/callback`,
    'MICROSOFT_REDIRECT_URI',
    production,
  );
  if (!redirect.pathname.endsWith('/auth/microsoft/callback')) {
    throw new MicrosoftConfigError(
      'MICROSOFT_REDIRECT_URI .../api/auth/microsoft/callback байх ёстой',
    );
  }
  const frontend = origin(env.FRONTEND_URL!.trim(), 'FRONTEND_URL', production);
  return {
    enabled: true,
    clientId,
    tenantId,
    clientSecret: env.MICROSOFT_CLIENT_SECRET!,
    redirectUri: redirect.href,
    frontendUrl: frontend.origin,
    secure: redirect.protocol === 'https:',
  };
}
