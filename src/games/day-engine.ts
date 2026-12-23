import {
  FINAL_CLOSE,
  FIRST_DAY,
  GAME_TIMEZONE,
  LAST_DAY,
  PLAY_LIMIT_MS,
  SCHEDULE,
  gameForDay,
  opensAtFor,
  type GameType,
} from './config/schedule';

// The only place that decides which game day it is (GAMES_SPEC §10).
// The browser never decides the day; it asks the API.

export type GameState = 'before' | 'active' | 'closed';

export type GameDay = {
  /** Server time used for the decision (dev override included) */
  now: string;
  /** Ulaanbaatar date, YYYY-MM-DD */
  day: string;
  /** Ulaanbaatar time, HH:mm */
  time: string;
  state: GameState;
  /** Today's game while active, otherwise null */
  game: GameType | null;
  /** First game day starts (for the "Удахгүй" countdown) */
  startsAt: string;
  /** No more points after this */
  closesAt: string;
  /** Today's playing hours (Ulaanbaatar): 12:00 until midnight, on 24 Dec 10:00 until 17:00 */
  hours: { opensAt: string; closesAt: string; open: boolean } | null;
};

const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone: GAME_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function ubDateTime(now: Date) {
  const p = Object.fromEntries(
    parts.formatToParts(now).map(({ type, value }) => [type, value]),
  );
  return {
    day: `${p.year}-${p.month}-${p.day}`,
    time: `${p.hour}:${p.minute}`,
  };
}

export const STARTS_AT = new Date(`${FIRST_DAY}T00:00:00+08:00`);

/**
 * A game started before closing can still be finished: actions are accepted up to
 * 10 minutes after the start, even past midnight (or 24 Dec 17:00).
 */
export const MAX_PLAY_MS = 10 * 60_000;

/** The board takes no more points after this: the last game started by 17:00 has ended. */
export const FINAL_BOARD = new Date(FINAL_CLOSE.getTime() + MAX_PLAY_MS);

const DAY_MS = 24 * 60 * 60_000;

/** When a game day's game can be started: [opensAt, closesAt) */
export function hoursFor(day: string) {
  const midnight = new Date(`${day}T00:00:00+08:00`).getTime();
  return {
    opensAt: new Date(`${day}T${opensAtFor(day)}:00+08:00`),
    closesAt: day === LAST_DAY ? FINAL_CLOSE : new Date(midnight + DAY_MS),
  };
}

type Started = { day: string; startedAt: Date; gameType?: GameType };
const limitOf = (attempt: Started) =>
  attempt.gameType && PLAY_LIMIT_MS[attempt.gameType];
/** A last move made in time may reach the server a little late */
const LIMIT_SLACK_MS = 1_500;

/** Until when a started attempt still takes answers and moves */
export function playableUntil(attempt: Started) {
  const limit = limitOf(attempt);
  if (limit) return new Date(attempt.startedAt.getTime() + limit);
  return new Date(
    Math.max(
      hoursFor(attempt.day).closesAt.getTime(),
      attempt.startedAt.getTime() + MAX_PLAY_MS,
    ),
  );
}

/** Started (a DEV clock set back can't revive a later day's game) and not past its limit */
export const stillPlayable = (attempt: Started, now: Date) =>
  attempt.startedAt <= now &&
  now.getTime() <
    playableUntil(attempt).getTime() + (limitOf(attempt) ? LIMIT_SLACK_MS : 0);

export function getGameDay(now: Date): GameDay {
  const { day, time } = ubDateTime(now);
  const state: GameState =
    now < STARTS_AT ? 'before' : now >= FINAL_CLOSE ? 'closed' : 'active';
  const window = state === 'active' && gameForDay(day) ? hoursFor(day) : null;
  return {
    now: now.toISOString(),
    day,
    time,
    state,
    game: state === 'active' ? gameForDay(day) : null,
    startsAt: STARTS_AT.toISOString(),
    closesAt: FINAL_CLOSE.toISOString(),
    hours: window && {
      opensAt: window.opensAt.toISOString(),
      closesAt: window.closesAt.toISOString(),
      open: now >= window.opensAt && now < window.closesAt,
    },
  };
}

/** Why a new game can't be started now, or null when it can */
export function startRefusal(gameDay: GameDay): string | null {
  if (gameDay.state === 'closed')
    return 'Тоглоом дууссан. Эцсийн дүнг онооны самбараас харна уу';
  if (!gameDay.hours) return 'Өнөөдрийн тоглоом нээлттэй биш байна';
  if (gameDay.hours.open) return null;
  return new Date(gameDay.now) < new Date(gameDay.hours.opensAt)
    ? `Тоглоом ${opensAtFor(gameDay.day)}-д нээгдэнэ`
    : 'Өнөөдрийн тоглоом хаагдсан';
}

export type CalendarStatus = 'played' | 'missed' | 'today' | 'locked';

/**
 * The 11-day strip: played / missed / today / locked for one player. A day after
 * today (the DEV clock's today in developer mode) is always locked, even if a test
 * attempt was saved for it. With `scores`, a played day also carries its points.
 */
export function calendar(
  gameDay: GameDay,
  playedDays: ReadonlySet<string>,
  scores?: ReadonlyMap<string, number>,
) {
  return SCHEDULE.map(({ day, game }) => {
    let status: CalendarStatus;
    if (gameDay.state !== 'closed' && day > gameDay.day) status = 'locked';
    else if (playedDays.has(day)) status = 'played';
    else if (gameDay.state === 'active' && day === gameDay.day)
      status = 'today';
    else if (gameDay.state === 'closed' || day < gameDay.day) status = 'missed';
    else status = 'locked';
    return status === 'played' && scores
      ? { day, game, status, points: scores.get(day) ?? 0 }
      : { day, game, status };
  });
}
