import {
  OTP_HOURLY_MAX,
  OTP_WINDOW_MS,
  newOtpCode,
  nextSendWindow,
  normalizeOtpCode,
} from './otp';

describe('newOtpCode', () => {
  it('is always 6 digits', () => {
    for (let i = 0; i < 200; i++) expect(newOtpCode()).toMatch(/^\d{6}$/);
  });
});

describe('normalizeOtpCode', () => {
  it('accepts 6 digits with spaces or dashes', () => {
    expect(normalizeOtpCode('012345')).toBe('012345');
    expect(normalizeOtpCode(' 123 456 ')).toBe('123456');
    expect(normalizeOtpCode('123-456')).toBe('123456');
  });

  it('rejects anything else', () => {
    expect(normalizeOtpCode('12345')).toBeNull();
    expect(normalizeOtpCode('1234567')).toBeNull();
    expect(normalizeOtpCode('12a456')).toBeNull();
    expect(normalizeOtpCode(123456)).toBeNull();
    expect(normalizeOtpCode(undefined)).toBeNull();
  });
});

describe('nextSendWindow', () => {
  const now = Date.parse('2026-12-13T10:00:00Z');

  it('starts a new window the first time', () => {
    expect(nextSendWindow(now, null)).toEqual({
      windowStart: new Date(now),
      sentInWindow: 1,
    });
  });

  it('counts sends inside the hour and stops at the limit', () => {
    const windowStart = new Date(now - 10 * 60 * 1000);
    expect(nextSendWindow(now, { windowStart, sentInWindow: 2 })).toEqual({
      windowStart,
      sentInWindow: 3,
    });
    expect(
      nextSendWindow(now, { windowStart, sentInWindow: OTP_HOURLY_MAX }),
    ).toBeNull();
  });

  it('opens a fresh window after an hour', () => {
    const windowStart = new Date(now - OTP_WINDOW_MS);
    expect(
      nextSendWindow(now, { windowStart, sentInWindow: OTP_HOURLY_MAX }),
    ).toEqual({ windowStart: new Date(now), sentInWindow: 1 });
  });
});
