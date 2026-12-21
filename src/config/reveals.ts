// When each locked screen opens, in Ulaanbaatar time (UTC+8). Until then the server
// sends nothing of its content, only this date, so the browser has nothing to peek at.
// Change a date here; the app picks it up on the next request.
export const REVEALS = {
  /** Хөтөлбөр (Run of Show) */
  agenda: '2026-12-22T12:00:00+08:00',
  /** Ширээ (Your Table): нэг ширээнд суух хүмүүс */
  table: '2026-12-21T12:00:00+08:00',
} as const;

export type RevealId = keyof typeof REVEALS;

export const isRevealId = (id: string): id is RevealId =>
  Object.hasOwn(REVEALS, id);
