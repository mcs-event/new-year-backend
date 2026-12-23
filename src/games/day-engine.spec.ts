import {
  FINAL_BOARD,
  calendar,
  getGameDay,
  hoursFor,
  playableUntil,
  startRefusal,
  stillPlayable,
} from './day-engine';
import { isDevMode, requestNow } from './dev-mode';
import type { Request } from 'express';

const at = (iso: string) => getGameDay(new Date(iso));

describe('getGameDay', () => {
  it('is "before" until 15 Dec 00:00 Ulaanbaatar', () => {
    const d = at('2026-12-14T23:59:00+08:00');
    expect(d).toMatchObject({ state: 'before', day: '2026-12-14', game: null });
  });

  it('uses the Ulaanbaatar date, not UTC', () => {
    // 16:30 UTC on the 15th is already 00:30 on the 16th in Ulaanbaatar
    const d = at('2026-12-15T16:30:00Z');
    expect(d).toMatchObject({
      state: 'active',
      day: '2026-12-16',
      time: '00:30',
      game: 'snowrun',
    });
  });

  it('runs the schedule from 15 to 24 Dec', () => {
    expect(at('2026-12-15T00:00:00+08:00').game).toBe('trivia');
    expect(at('2026-12-18T12:00:00+08:00').game).toBe('unblock');
    expect(at('2026-12-22T12:00:00+08:00').game).toBe('boat');
    expect(at('2026-12-23T23:59:00+08:00').game).toBe('trivia');
    expect(at('2026-12-24T16:59:00+08:00')).toMatchObject({
      state: 'active',
      game: 'memory',
    });
  });

  it('closes at 24 Dec 17:00 and stays closed', () => {
    expect(at('2026-12-24T17:00:00+08:00')).toMatchObject({
      state: 'closed',
      game: null,
    });
    expect(at('2026-12-25T10:00:00+08:00').state).toBe('closed');
  });
});

describe('calendar', () => {
  it('marks played, missed, today and locked days', () => {
    const strip = calendar(
      at('2026-12-18T09:00:00+08:00'),
      new Set(['2026-12-15', '2026-12-17']),
    );
    expect(strip).toHaveLength(10);
    expect(strip.slice(0, 5).map((d) => d.status)).toEqual([
      'played',
      'missed',
      'played',
      'today',
      'locked',
    ]);
  });

  it('never marks a day after today as played (a test attempt from a later DEV date)', () => {
    const strip = calendar(
      at('2026-12-18T09:00:00+08:00'),
      new Set(['2026-12-15', '2026-12-18', '2026-12-22', '2026-12-23']),
    );
    const byDay = new Map(strip.map((d) => [d.day, d.status]));
    expect(byDay.get('2026-12-15')).toBe('played');
    expect(byDay.get('2026-12-18')).toBe('played');
    expect(byDay.get('2026-12-22')).toBe('locked');
    expect(byDay.get('2026-12-23')).toBe('locked');
    const before = calendar(
      at('2026-12-10T09:00:00+08:00'),
      new Set(['2026-12-15']),
    );
    expect(before.every((d) => d.status === 'locked')).toBe(true);
  });

  it('shows everything locked before the start and nothing playable after the close', () => {
    const before = calendar(at('2026-12-10T09:00:00+08:00'), new Set());
    expect(before.every((d) => d.status === 'locked')).toBe(true);
    const after = calendar(at('2026-12-24T18:00:00+08:00'), new Set());
    expect(after.every((d) => d.status === 'missed')).toBe(true);
  });
});

describe('developer mode', () => {
  const req = (h: Record<string, string>, dev?: boolean) =>
    ({
      headers: h,
      ...(dev === undefined ? {} : { portalUser: { dev } }),
    }) as unknown as Request;
  const clock = { 'x-dev-now': '2026-12-20T10:00:00+08:00' };

  beforeEach(() => {
    jest.replaceProperty(process, 'env', {
      ...process.env,
      E2E_GAME_OVERRIDES: 'true',
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it('is on only for an authorized signed-in account', () => {
    expect(isDevMode(req({}))).toBe(false);
    expect(isDevMode(req({}, false))).toBe(false);
    expect(isDevMode(req({}, true))).toBe(true);
  });

  it('follows the admin token flag, not the server env', () => {
    delete process.env.E2E_GAME_OVERRIDES;
    expect(isDevMode(req({}, true))).toBe(true);
    expect(isDevMode(req({}, false))).toBe(false);
  });

  it('ignores the clock override for everyone else', () => {
    const now = requestNow(req(clock, false));
    expect(Math.abs(now.getTime() - Date.now())).toBeLessThan(1000);
  });

  it('uses the clock override for admins and test accounts', () => {
    expect(requestNow(req(clock, true)).toISOString()).toBe(
      '2026-12-20T02:00:00.000Z',
    );
  });
});

describe('opening hours (12:00 until midnight, 24 Dec 10:00 until 17:00)', () => {
  const ub = (s: string) => new Date(`${s}+08:00`);

  it('refuses a start at 11:59 and allows one at 12:00 and 23:59', () => {
    expect(startRefusal(at('2026-12-16T11:59:59+08:00'))).toBe(
      'Тоглоом 12:00-д нээгдэнэ',
    );
    expect(at('2026-12-16T11:59:59+08:00').hours?.open).toBe(false);
    expect(startRefusal(at('2026-12-16T12:00:00+08:00'))).toBeNull();
    expect(startRefusal(at('2026-12-16T23:59:59+08:00'))).toBeNull();
  });

  it('still gives login points from 00:00: the day is active before the game opens', () => {
    expect(at('2026-12-16T00:00:00+08:00')).toMatchObject({
      state: 'active',
      game: 'snowrun',
      hours: { open: false },
    });
  });

  it('opens 24 Dec at 10:00, the day before still at 12:00', () => {
    expect(startRefusal(at('2026-12-24T09:59:59+08:00'))).toBe(
      'Тоглоом 10:00-д нээгдэнэ',
    );
    expect(startRefusal(at('2026-12-24T10:00:00+08:00'))).toBeNull();
    expect(startRefusal(at('2026-12-23T11:59:59+08:00'))).toBe(
      'Тоглоом 12:00-д нээгдэнэ',
    );
  });

  it('closes 24 Dec at 17:00', () => {
    expect(startRefusal(at('2026-12-24T16:59:59+08:00'))).toBeNull();
    const after = at('2026-12-24T17:00:00+08:00');
    expect(after.state).toBe('closed');
    expect(startRefusal(after)).not.toBeNull();
    expect(hoursFor('2026-12-24').closesAt).toEqual(ub('2026-12-24T17:00:00'));
  });

  it('lets a late start finish within 10 minutes, but not later', () => {
    const late = { day: '2026-12-16', startedAt: ub('2026-12-16T23:58:00') };
    expect(playableUntil(late)).toEqual(ub('2026-12-17T00:08:00'));
    expect(stillPlayable(late, ub('2026-12-17T00:05:00'))).toBe(true);
    expect(stillPlayable(late, ub('2026-12-17T00:08:00'))).toBe(false);
    // An afternoon start is playable until midnight, not only 10 minutes
    const early = { day: '2026-12-16', startedAt: ub('2026-12-16T13:00:00') };
    expect(stillPlayable(early, ub('2026-12-16T23:59:00'))).toBe(true);
    expect(stillPlayable(early, ub('2026-12-17T00:00:00'))).toBe(false);
    // 24 Dec: started 16:59, playable until 17:09; the board freezes at 17:10
    const final = { day: '2026-12-24', startedAt: ub('2026-12-24T16:59:00') };
    expect(playableUntil(final)).toEqual(ub('2026-12-24T17:09:00'));
    expect(FINAL_BOARD).toEqual(ub('2026-12-24T17:10:00'));
  });

  it('Christmas Pairs ends a minute after its start', () => {
    const pairs = {
      day: '2026-12-24',
      gameType: 'memory' as const,
      startedAt: ub('2026-12-24T10:00:00'),
    };
    expect(playableUntil(pairs)).toEqual(ub('2026-12-24T10:01:00'));
    // A move made in the last second may arrive just after it
    expect(stillPlayable(pairs, ub('2026-12-24T10:01:01'))).toBe(true);
    expect(stillPlayable(pairs, ub('2026-12-24T10:01:02'))).toBe(false);
  });
});
