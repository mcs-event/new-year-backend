// Цасан гүйлт (Snow run), Dec 15: an endless runner. The day's course comes from the
// server's seed; the browser records the jump/duck inputs of each run and the server
// replays them through the shared simulation (snowrun-sim.ts). The distance the
// browser claims is never trusted. one run only, 2 points per metre, at most 1000 (500 m).
import type { MoveResult } from './mini-games';
import {
  DAY_MM,
  FINISH_MM,
  FPS,
  HARD_MM,
  OBSTACLES,
  replay,
  runPoints,
  speedAt,
  type InputEvent,
  type Obstacle,
  type ObstacleKind,
} from './snowrun-sim';

export const RUNS = 1;
/** A run can't have more inputs than this (60 per second for 5 minutes) */
const MAX_EVENTS = 18_000;
/** Network and timer slack when checking a run against the server's clock */
const SLACK_MS = 2_000;

export type SnowRunData = {
  course: Obstacle[];
  finishMm: number;
  dayMm: number;
};

export type RunRecord = {
  /** Metres, from the server's replay */
  m: number;
  frames: number;
  crashed: boolean;
  /**
   * mismatch: the browser claimed another distance; too-fast: longer than real time;
   * abandoned: started but never sent (the page was closed or reloaded mid-run)
   */
  rejected?: 'mismatch' | 'too-fast' | 'abandoned';
};
export type SnowRunProgress = {
  runs: RunRecord[];
  /** Server time (ms since the start) of the last run's arrival: the next run starts after it */
  lastAt: number;
  /** The run the browser said it started, and when: a second start for it forfeits it */
  begun?: number;
  begunAt?: number;
};

/** FNV-1a: a seed string → 32-bit number */
function hash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** mulberry32: small, fast and the same everywhere */
function rng(seed: number) {
  let a = seed >>> 0;
  return (n: number) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

/**
 * The day's course. Gaps grow with the speed so there is always time to land and jump
 * again; after 100 m the gaps shrink and trees, ice and snowmen dominate. No drones: the game has no duck, only jumps.
 */
export function generateCourse(seed: string): Obstacle[] {
  const r = rng(hash(seed));
  const course: Obstacle[] = [];
  let x = 40_000;
  while (x < FINISH_MM - 20_000) {
    const hard = x >= HARD_MM;
    // After 100 m: fewer easy gifts, more snowmen, fir trees and ice
    const kinds: ObstacleKind[] = hard
      ? ['gift', 'snowman', 'tree', 'ice', 'snowman', 'tree']
      : ['gift', 'snowman', 'gift'];
    const kind = kinds[r(kinds.length)];
    course.push({ x, kind });
    const v = speedAt(x);
    // Two gifts side by side now and then: one longer jump
    if (kind === 'gift' && x >= HARD_MM && r(2) === 0) {
      course.push({ x: x + OBSTACLES.gift.w + 100, kind: 'gift' });
      x += OBSTACLES.gift.w + 100;
    }
    // Tighter gaps after 100 m: less time to land and jump again
    x += OBSTACLES[kind].w + (hard ? v * 38 + r(v * 30) : v * 50 + r(v * 55));
  }
  return course;
}

export function generateSnowRun(seed: string) {
  const data: SnowRunData = {
    course: generateCourse(seed),
    finishMm: FINISH_MM,
    dayMm: DAY_MM,
  };
  // Nothing to hide: the DEV "show answer" switch only lets a bot play (snowrun-bot.ts)
  return { data, solution: { autoplay: true } };
}

export const startProgress = (): SnowRunProgress => ({ runs: [], lastAt: 0 });

const bestOf = (runs: RunRecord[]) => Math.max(0, ...runs.map((r) => r.m));

/** Points so far: the best run */
export const snowRunScore = (p: SnowRunProgress) =>
  runPoints(bestOf(p.runs) * 1000);

type RunMove = { run: number; events: InputEvent[]; mm: number };
type BeginMove = { run: number; begin: true };

function parse(move: unknown): RunMove | BeginMove | null {
  const m = move as Partial<RunMove & BeginMove> | null;
  if (!m || !Number.isInteger(m.run)) return null;
  if (m.begin === true) return { run: m.run!, begin: true };
  if (!Number.isInteger(m.mm)) return null;
  if (!Array.isArray(m.events) || m.events.length > MAX_EVENTS) return null;
  let last = 0;
  for (const e of m.events as unknown[]) {
    if (!Array.isArray(e) || e.length !== 2) return null;
    const [frame, code] = e as unknown[];
    if (!Number.isInteger(frame) || !Number.isInteger(code)) return null;
    if (
      (frame as number) < last ||
      (code as number) < 0 ||
      (code as number) > 3
    )
      return null;
    last = frame as number;
  }
  return m as RunMove;
}

const done = (p: SnowRunProgress, outcome: string) => {
  const score = snowRunScore(p);
  return {
    outcome,
    progress: p,
    score,
    ...(p.runs.length === RUNS && { finished: { score, solved: true } }),
  };
};

/**
 * A run starting (sent as the first tap starts it, without waiting). Starting the same run
 * twice means the page was reloaded mid-run: that run is lost (0 m) and the new one is the
 * next, so a reload never buys an extra try.
 */
function begin(p: SnowRunProgress, run: number, atMs: number) {
  if (run !== p.runs.length || p.runs.length >= RUNS) return done(p, 'repeat');
  if (p.begun !== run) return done({ ...p, begun: run, begunAt: atMs }, 'ok');
  const lost: RunRecord = {
    m: 0,
    frames: 0,
    crashed: true,
    rejected: 'abandoned',
  };
  const runs = [...p.runs, lost];
  return done(
    { runs, lastAt: atMs, begun: runs.length, begunAt: atMs },
    'abandoned',
  );
}

/**
 * One finished run. The server replays its inputs on the day's course; that distance is
 * the one that counts. A claim that differs, or a run longer than the time since the last
 * one ended, is flagged and counted as the replay (or 0 m if faster than real time).
 */
export function snowRunMove(
  data: SnowRunData,
  progress: SnowRunProgress | undefined,
  move: unknown,
  atMs: number,
): MoveResult & { score: number } {
  const p = progress ?? startProgress();
  const run = parse(move);
  if (!run) return { outcome: 'invalid', progress: p, score: snowRunScore(p) };
  if ('begin' in run) return begin(p, run.run, atMs);
  if (run.run !== p.runs.length || p.runs.length >= RUNS)
    return { outcome: 'repeat', progress: p, score: snowRunScore(p) };

  const result = replay(data.course, run.events);
  const runMs = (result.frames * 1000) / FPS;
  let record: RunRecord = {
    m: Math.floor(result.mm / 1000),
    frames: result.frames,
    crashed: result.crashed,
  };
  let outcome = 'ok';
  // From the run's own start if the server heard it, else from the run before
  const since = p.begun === run.run ? (p.begunAt ?? p.lastAt) : p.lastAt;
  if (runMs > atMs - since + SLACK_MS) {
    record = { ...record, m: 0, rejected: 'too-fast' };
    outcome = 'too-fast';
  } else if (run.mm !== result.mm) {
    record = { ...record, rejected: 'mismatch' };
    outcome = 'mismatch';
  }
  return done({ runs: [...p.runs, record], lastAt: atMs }, outcome);
}

/** Nothing is secret in a run: the browser sees every run as the server counted it */
export function snowRunView(progress: SnowRunProgress | undefined) {
  const p = progress ?? startProgress();
  return {
    runs: p.runs,
    best: bestOf(p.runs),
    score: snowRunScore(p),
    left: RUNS - p.runs.length,
  };
}
