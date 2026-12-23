// Christmas Pairs (GAMES_SPEC §8.6): 20 cards, 10 pairs. The layout comes from the day's
// seed and stays on the server; each flip is a move that reveals one card only.
import { PLAY_LIMIT_MS } from './config/schedule';
import { seededShuffle } from './content';

/** Card faces; the browser draws each id as a voxel icon */
export const MEMORY_ICONS = [
  'tower',
  'tree',
  'cup',
  'laptop',
  'gift',
  'snowflake',
  'mic',
  'cake',
  'trophy',
  'snowman',
] as const;
// Wide rather than tall: the whole board shows on a phone without scrolling
export const ROWS = 4;
export const COLS = 5;
const CARDS = MEMORY_ICONS.length * 2;
const FINISH = 600;
/** Each pair found counts, also when the minute runs out before the last one */
const PAIR_POINTS = FINISH / MEMORY_ICONS.length;
const PERFECT_MOVES = MEMORY_ICONS.length;
const ZERO_MOVES = 40;

/** A move is one pair turned over: 10 (perfect) = 400, falling to 0 at 40. */
export function memoryBonus(moves: number): number {
  if (moves <= PERFECT_MOVES) return 400;
  if (moves >= ZERO_MOVES) return 0;
  return Math.round(
    (400 * (ZERO_MOVES - moves)) / (ZERO_MOVES - PERFECT_MOVES),
  );
}

/** With userId: that player's own layout (MINI_GAMES.memory.solutionFor) */
export function buildMemory(day: string, userId?: string) {
  const layout = seededShuffle(
    MEMORY_ICONS.flatMap((icon) => [icon, icon]),
    userId ? `memory:${day}:${userId}` : `memory:${day}`,
  );
  return { data: { rows: ROWS, cols: COLS }, solution: { layout } };
}

export type MemoryProgress = {
  matched: number[];
  /** First card of the pair being turned over */
  open: number | null;
  moves: number;
  /** The last pair that did not match, so the player sees it before it turns back */
  last: [number, number] | null;
};
export type MemoryOutcome = 'open' | 'match' | 'miss' | 'invalid';

export const startProgress = (): MemoryProgress => ({
  matched: [],
  open: null,
  moves: 0,
  last: null,
});

export function memoryMove(
  layout: string[],
  before: MemoryProgress | undefined,
  input: unknown,
): {
  outcome: MemoryOutcome;
  progress: MemoryProgress;
  /** Points so far, kept on the attempt in case the time runs out */
  score?: number;
  finished?: { score: number; solved: boolean };
} {
  const p = before ?? startProgress();
  const card = input;
  if (
    typeof card !== 'number' ||
    !Number.isInteger(card) ||
    card < 0 ||
    card >= CARDS ||
    card === p.open ||
    p.matched.includes(card)
  ) {
    return { outcome: 'invalid', progress: p };
  }
  if (p.open === null) {
    return { outcome: 'open', progress: { ...p, open: card, last: null } };
  }
  const moves = p.moves + 1;
  if (layout[p.open] !== layout[card]) {
    return {
      outcome: 'miss',
      progress: { ...p, open: null, moves, last: [p.open, card] },
    };
  }
  const matched = [...p.matched, p.open, card];
  const done = matched.length === CARDS;
  return {
    outcome: 'match',
    progress: { matched, open: null, moves, last: null },
    score: (matched.length / 2) * PAIR_POINTS,
    finished: done
      ? { score: FINISH + memoryBonus(moves), solved: true }
      : undefined,
  };
}

/** What the browser may see: faces of matched cards, the open card and the last miss. */
export function memoryView(
  layout: string[],
  progress: MemoryProgress | undefined,
  done: boolean,
) {
  const p = progress ?? startProgress();
  const shown = done
    ? layout.map((_, i) => i)
    : [...p.matched, ...(p.open === null ? [] : [p.open]), ...(p.last ?? [])];
  const faces: Record<number, string> = {};
  for (const i of shown) faces[i] = layout[i];
  return {
    faces,
    matched: p.matched,
    open: p.open,
    last: p.last,
    moves: p.moves,
    pairs: CARDS / 2,
    limitMs: PLAY_LIMIT_MS.memory!,
  };
}
