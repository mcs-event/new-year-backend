// Нэвтрэлтийн туслах цэвэр функцүүд: имэйл шалгах, домэйн, нэр, нууц үгийн дүрэм

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Нууц үгийн урт — доод/дээд хязгаар */
export const PASSWORD_MIN = 4;
export const PASSWORD_MAX = 8;

/** Буруу нууц үг ийм олон удаа оруулбал данс түр түгжигдэнэ */
export const MAX_FAILED_LOGINS = 7;
/** Түгжигдэх хугацаа — 5 минут */
export const LOCK_MS = 5 * 60 * 1000;

/** Жижиг үсэгт оруулж, зайг цэвэрлэнэ; имэйл биш бол null */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && EMAIL_RE.test(email) ? email : null;
}

/**
 * ALLOWED_EMAIL_DOMAINS (таслалаар тусгаарласан) — хоосон бол хэнийг ч оруулахгүй.
 * `techpack.mn` — яг тэр домэйн; `.mn` (эсвэл `*.mn`) — `.mn`-ээр төгссөн бүх домэйн.
 */
export function allowedDomains(env = process.env): string[] {
  return (env.ALLOWED_EMAIL_DOMAINS ?? '')
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^@/, '').replace(/^\*\./, '.'))
    .filter((d) => d && d !== '.');
}

export function domainAllowed(email: string, domains: string[]): boolean {
  const domain = email.slice(email.lastIndexOf('@') + 1);
  if (domain === 'roster.invalid') return false;
  return domains.some((d) =>
    d.startsWith('.')
      ? domain.endsWith(d) && domain.length > d.length
      : domain === d,
  );
}

/**
 * Шинэ хэрэглэгчийн компани (товчилсон код) имэйлийн домэйнээс.
 * Кодууд нь roster import-ынхтой ижил (TPG, MCST, TPI, EM, ESCHOOL, AA, VH).
 */
const COMPANY_BY_DOMAIN: Record<string, string> = {
  'techpack.mn': 'TPG',
  'mcst.mn': 'MCST',
  'mcs.mn': 'MCST',
  'powerintel.mn': 'TPI',
  'emconsulting.mn': 'EM',
  'eschool.mn': 'ESCHOOL',
  'artiors.mn': 'AA',
  'verticalharvest.mn': 'VH',
};

/** Компанийн домэйнгүй хүмүүс (pickpack.mn, freshpack.mn, ppworldwide.mn …) — AA */
export function companyFromEmail(email: string): string {
  const domain = email.slice(email.lastIndexOf('@') + 1).toLowerCase();
  return COMPANY_BY_DOMAIN[domain] ?? 'AA';
}

/** Нууц үгийн дүрэм зөрчигдсөн бол тайлбар, зөв бол null */
/** Зөвхөн уртыг шалгана: 4–8 тэмдэгт, өөр шалгуургүй */
export function passwordProblem(password: unknown): string | null {
  if (
    typeof password !== 'string' ||
    password.length < PASSWORD_MIN ||
    password.length > PASSWORD_MAX
  )
    return `Нууц үг ${PASSWORD_MIN}–${PASSWORD_MAX} тэмдэгт байна`;
  return null;
}

/** Шинэ хэрэглэгчийн түр нэр имэйлээс: "bat-orgil.b@x.mn" → "Bat-Orgil B" */
export function nameFromEmail(email: string): string {
  const local = email.slice(0, email.indexOf('@'));
  const name = local
    .split(/[._+]+/)
    .filter(Boolean)
    .map((part) =>
      part
        .split('-')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join('-'),
    )
    .join(' ');
  return name || local;
}

export function initialsOf(name: string): string {
  return (
    name
      .split(/[\s-]+/)
      .map((w) => Array.from(w)[0] ?? '')
      .join('')
      .slice(0, 2)
      .toUpperCase() || '?'
  );
}
