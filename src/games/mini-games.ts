// Mini games (GAMES_SPEC §8). Each game is a pure module; MiniGameService runs the
// shared flow: how-to-play → start (server timer) → moves or one submit → points.
import {
  boatMove,
  boatView,
  generateBoat,
  startProgress as boatStart,
  type BoatProgress,
  type BoatSolution,
} from './boat';
import type { GameType } from './config/schedule';
import {
  connectionsMove,
  connectionsView,
  startProgress,
  type ConnectionsProgress,
} from './connections';
import type { ConnectionsGroup } from './content';
import {
  buildMemory,
  memoryMove,
  memoryView,
  startProgress as memoryStart,
  type MemoryProgress,
} from './memory';
import {
  generateSnowRun,
  snowRunMove,
  snowRunView,
  startProgress as snowRunStart,
  type SnowRunData,
  type SnowRunProgress,
} from './snowrun';
import {
  checkUnblock,
  generateUnblock,
  unblockBonus,
  type UnblockPuzzle,
} from './unblock';
import {
  generateWhack,
  startProgress as whackStart,
  whackMove,
  whackView,
  type WhackData,
  type WhackProgress,
} from './whack';

export const FINISH_POINTS = 600;

export type CheckResult = {
  ok: boolean;
  reason?: string;
  failing?: number[];
  /** Move-scored games: the moves the server counted */
  moves?: number;
};
export type MoveResult = {
  /** invalid / repeat moves change nothing and cost nothing */
  outcome: string;
  progress: unknown;
  /** Boat race: a gate reached sooner than the boat can row; try again after this */
  waitMs?: number;
  /**
   * activeMs: the time that counts as the run's time (boat race: rowing only, not
   * paused or in the background); otherwise the time since the start
   */
  finished?: { score: number; solved: boolean; activeMs?: number };
  /** Points so far, kept on the attempt between moves (snow run: the best run yet) */
  score?: number;
};

type Data = Record<string, unknown>;

export type MiniGame = {
  /** Faster than this is treated as scripted and rejected (§8) */
  minMs: number;
  /** Generated games build the day's puzzle; content games come from seed:content */
  build?: (day: string) => { data: object; solution: Record<string, unknown> };
  /**
   * Each player's own solution from a seed with their id, so no two players get the
   * same questions. Its data must match what build gives (the browser gets build's).
   */
  solutionFor?: (day: string, userId: string) => Record<string, unknown>;
  /** One-shot games: the whole solution is sent once */
  check?: (data: Data, submission: unknown) => CheckResult;
  bonus?: (durationMs: number, check: CheckResult, data: Data) => number;
  /** Move games: each move is checked here; progress lives on the attempt */
  startProgress?: () => unknown;
  move?: (
    data: Data,
    solution: Data,
    progress: unknown,
    move: unknown,
    /** Since the server timer started */
    atMs: number,
  ) => MoveResult;
  /** What the browser may see of the progress (done: the game is over) */
  view?: (
    solution: Data,
    progress: unknown,
    done: boolean,
    atMs: number,
    /** The puzzle as the browser has it */
    data: Data,
  ) => unknown;
};

export const MINI_GAMES: Partial<Record<GameType, MiniGame>> = {
  // Цасан гүйлт (§8.1): one move per run; the server replays each run's inputs
  snowrun: {
    // Three runs, each at least a few seconds to the first obstacle
    minMs: 6_000,
    build: (day) => generateSnowRun(`snowrun:${day}`),
    startProgress: snowRunStart,
    move: (data, _solution, progress, move, atMs) =>
      snowRunMove(
        data as SnowRunData,
        progress as SnowRunProgress | undefined,
        move,
        atMs,
      ),
    view: (_solution, progress) =>
      snowRunView(progress as SnowRunProgress | undefined),
  },
  unblock: {
    // 12+ moves can't honestly be dragged in under 10 s
    minMs: 10_000,
    build: (day) => {
      const { data, solution } = generateUnblock(`unblock:${day}`);
      return { data, solution: { path: solution } };
    },
    check: (data, submission) =>
      checkUnblock(data as UnblockPuzzle, submission),
    bonus: (_ms, check, data) =>
      unblockBonus(check.moves ?? Infinity, (data as UnblockPuzzle).shortest),
  },
  connections: {
    minMs: 5_000,
    startProgress,
    move: (data, solution, progress, guess) =>
      connectionsMove(
        data.words as string[],
        solution.groups as ConnectionsGroup[],
        progress as ConnectionsProgress | undefined,
        guess,
      ),
    view: (solution, progress, done) =>
      connectionsView(
        solution.groups as ConnectionsGroup[],
        progress as ConnectionsProgress | undefined,
        done,
      ),
  },
};

// Цасан хүн цохих (§8.3): {begin}, then the round's taps; the server replays them
MINI_GAMES.whack = {
  // The 30 s round is checked by the game itself; a reload mid-round (which ends it)
  // comes after two 3 s countdowns at the least
  minMs: 5_000,
  build: (day) => generateWhack(`whack:${day}`),
  startProgress: whackStart,
  move: (data, _solution, progress, move, atMs) =>
    whackMove(
      data as WhackData,
      progress as WhackProgress | undefined,
      move,
      atMs,
    ),
  view: (_solution, progress, _done, _atMs, data) =>
    whackView(data as WhackData, progress as WhackProgress | undefined),
};

// Завь ба бодлого (§8.4): one move per gate; the server times every gate
MINI_GAMES.boat = {
  // The first question gate can't be reached before ~6.4 s (3 s countdown + rowing)
  minMs: 6_000,
  build: (day) => generateBoat(`boat:${day}`),
  solutionFor: (day, userId) => generateBoat(`boat:${day}:${userId}`).solution,
  startProgress: boatStart,
  move: (_data, solution, progress, move, atMs) =>
    boatMove(
      solution as BoatSolution,
      progress as BoatProgress | undefined,
      move,
      atMs,
    ),
  view: (solution, progress, done) =>
    boatView(
      solution as BoatSolution,
      progress as BoatProgress | undefined,
      done,
    ),
};

// Christmas Pairs (§8.6): one move per flipped card; the layout stays on the server
MINI_GAMES.memory = {
  minMs: 5_000,
  build: (day) => buildMemory(day),
  solutionFor: (day, userId) => buildMemory(day, userId).solution,
  startProgress: memoryStart,
  move: (_data, solution, progress, card) =>
    memoryMove(
      solution.layout as string[],
      progress as MemoryProgress | undefined,
      card,
    ),
  view: (solution, progress, done) =>
    memoryView(
      solution.layout as string[],
      progress as MemoryProgress | undefined,
      done,
    ),
};

export const isMiniGame = (game: GameType | null): game is GameType =>
  !!game && game in MINI_GAMES;
