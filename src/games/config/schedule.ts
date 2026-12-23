// Games schedule: 15–24 Dec 2026, one game per Ulaanbaatar day.
// Swap mini games between days here only; content and engine read from this file.

export const GAME_TIMEZONE = 'Asia/Ulaanbaatar';

export type GameType =
  | 'trivia'
  | 'snowrun'
  | 'connections'
  | 'whack'
  | 'unblock'
  | 'boat'
  | 'memory';

export const GAME_TYPES: readonly GameType[] = [
  'trivia',
  'snowrun',
  'connections',
  'whack',
  'unblock',
  'boat',
  'memory',
];

/** Where a game's daily content comes from. */
export const CONTENT_SOURCE: Record<GameType, 'content' | 'generated'> = {
  trivia: 'content',
  connections: 'content',
  whack: 'generated',
  snowrun: 'generated',
  unblock: 'generated',
  boat: 'generated',
  memory: 'generated',
};

export type ScheduleDay = { day: string; game: GameType };

export const SCHEDULE: readonly ScheduleDay[] = [
  { day: '2026-12-15', game: 'trivia' },
  { day: '2026-12-16', game: 'snowrun' },
  { day: '2026-12-17', game: 'trivia' },
  { day: '2026-12-18', game: 'unblock' },
  { day: '2026-12-19', game: 'trivia' },
  { day: '2026-12-20', game: 'whack' },
  { day: '2026-12-21', game: 'trivia' },
  { day: '2026-12-22', game: 'boat' },
  { day: '2026-12-23', game: 'trivia' },
  { day: '2026-12-24', game: 'memory' },
];

export const FIRST_DAY = SCHEDULE[0].day;
export const LAST_DAY = SCHEDULE[SCHEDULE.length - 1].day;

/** Each game day's game opens at this Ulaanbaatar time (and closes at midnight). */
export const OPENS_AT = '12:00';
/** The last day opens earlier, because it also closes early. */
export const LAST_DAY_OPENS_AT = '10:00';
export const opensAtFor = (day: string) =>
  day === LAST_DAY ? LAST_DAY_OPENS_AT : OPENS_AT;

/** Games against the clock: this long from the start, then the points so far count. */
export const PLAY_LIMIT_MS: Partial<Record<GameType, number>> = {
  memory: 60_000,
};

/** The last day closes early: no new games after 24 Dec 17:00 Ulaanbaatar. */
export const FINAL_CLOSE = new Date('2026-12-24T17:00:00+08:00');

export function gameForDay(day: string): GameType | null {
  return SCHEDULE.find((d) => d.day === day)?.game ?? null;
}

export function daysFor(game: GameType): string[] {
  return SCHEDULE.filter((d) => d.game === game).map((d) => d.day);
}
