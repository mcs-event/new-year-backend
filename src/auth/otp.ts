// Мэйлээр илгээх нэг удаагийн код (OTP): дүрэм ба цэвэр туслах функцүүд
import { randomInt } from 'crypto';

/** Код хүчинтэй хугацаа — 10 минут */
export const OTP_TTL_MS = 10 * 60 * 1000;
/** Нэг кодыг ийм олон удаа буруу оруулбал код хүчингүй болно */
export const OTP_MAX_ATTEMPTS = 5;
/** Нэг мэйл рүү дахин код илгээхийн өмнө хүлээх хугацаа — 60 секунд */
export const OTP_RESEND_MS = 60 * 1000;
/** Нэг мэйл рүү цагт илгээх кодын дээд тоо */
export const OTP_HOURLY_MAX = 5;
export const OTP_WINDOW_MS = 60 * 60 * 1000;

/** 6 оронтой код — криптографийн санамсаргүй тоо (Math.random биш) */
export function newOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

/** Хэрэглэгчийн оруулсан кодыг цэвэрлэнэ: зай, зураасыг хасна; 6 цифр биш бол null */
export function normalizeOtpCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.replace(/[\s-]/g, '');
  return /^\d{6}$/.test(code) ? code : null;
}

/**
 * Цагийн хязгаарын цонх: сүүлийн цонх 1 цагаас хуучин бол шинээр эхэлнэ.
 * Буцаах утга — энэ илгээлтийг тооцсоны дараах цонхны эхлэл ба тоо, эсвэл хязгаар хэтэрсэн бол null.
 */
export function nextSendWindow(
  now: number,
  last?: { windowStart?: Date | null; sentInWindow?: number | null } | null,
): { windowStart: Date; sentInWindow: number } | null {
  const start = last?.windowStart?.getTime();
  if (start === undefined || now - start >= OTP_WINDOW_MS) {
    return { windowStart: new Date(now), sentInWindow: 1 };
  }
  const sent = last?.sentInWindow ?? 0;
  if (sent >= OTP_HOURLY_MAX) return null;
  return { windowStart: new Date(start), sentInWindow: sent + 1 };
}
