import type { Request } from 'express';
import type { UserRequest } from '../auth/user.guard';

// e2e тестийн серверт л (prod биш + E2E_GAME_OVERRIDES=true): кодгүй нууц үг үүсгэх зэрэг
export function gameTestOverridesEnabled(): boolean {
  return (
    process.env.NODE_ENV !== 'production' &&
    process.env.E2E_GAME_OVERRIDES === 'true'
  );
}

// Developer tools (GAMES_SPEC §11): only for signed-in admins (isAdmin).
// The `dev` flag is set in the token at sign-in (isAdmin only), so changing
// someone's rights takes effect at their next sign-in.
export function isDevMode(req: Request): boolean {
  return !!(req as Partial<UserRequest>).portalUser?.dev;
}

/** Header the DEV panel sends to override the clock for this browser session. */
export const DEV_NOW_HEADER = 'x-dev-now';

/** Current time, or the DEV panel's override for admins and test accounts. */
export function requestNow(req: Request): Date {
  if (isDevMode(req)) {
    const raw = req.headers[DEV_NOW_HEADER];
    const value = Array.isArray(raw) ? raw[0] : raw;
    const t = value ? Date.parse(value) : NaN;
    if (Number.isFinite(t)) return new Date(t);
  }
  return new Date();
}

/** Header the DEV panel sends to see the agenda and table screens before their reveal date. */
export const DEV_PREVIEW_REVEAL_HEADER = 'x-dev-preview-reveal';

export const previewReveal = (req: Request): boolean =>
  isDevMode(req) && req.headers[DEV_PREVIEW_REVEAL_HEADER] === '1';
