import { readFileSync } from 'fs';
import { join } from 'path';
import { BOAT_QUESTIONS, FINISH_BONUS, GATE_POINTS, aimBonus } from './boat';
import { DAILY_LOGIN_POINTS, PRIZE_PLACES } from './config/prizes';
import { SCHEDULE, daysFor } from './config/schedule';
import { connectionsScore } from './connections';
import {
  checkConnections,
  connectionsPuzzle,
  type ConnectionsSet,
} from './content';
import { MEMORY_ICONS, buildMemory, memoryBonus } from './memory';
import { MINI_GAMES } from './mini-games';
import { rankPlayers, type PlayerTotals } from './ranking';
import { FINISH_MM, runPoints } from './snowrun-sim';
import { triviaPoints, TRIVIA_QUESTIONS } from './trivia-scoring';
import { MAX_SHORTEST, generateUnblock, unblockBonus } from './unblock';
import { whackPoints } from './whack-rules';

// Step 8 hardening (GAMES_SPEC §12): cross-game rules the per-game specs don't cover.

const sample = <T>(name: string): T =>
  JSON.parse(
    readFileSync(join(__dirname, '../../content/sample', name), 'utf8'),
  ) as T;

/** Best possible score for each game type, from each game's own scoring. */
const BEST: Record<string, number> = {
  trivia: TRIVIA_QUESTIONS * triviaPoints(true, 0),
  snowrun: runPoints(FINISH_MM),
  connections: connectionsScore(4, 0),
  whack: whackPoints(1, 1),
  unblock: 600 + unblockBonus(MAX_SHORTEST, MAX_SHORTEST),
  boat: BOAT_QUESTIONS * (GATE_POINTS + aimBonus(0)) + FINISH_BONUS,
  memory: 600 + memoryBonus(MEMORY_ICONS.length),
};

describe('points across the event (§6)', () => {
  it('every game day is worth up to 1,000 points, trivia days 999', () => {
    for (const { game } of SCHEDULE) {
      expect(BEST[game]).toBe(game === 'trivia' ? 999 : 1000);
    }
  });

  it('daily login gives no points', () => {
    expect(DAILY_LOGIN_POINTS).toBe(0);
  });

  it('every bonus stays within 0–400 and never grows with more time or moves', () => {
    const curves: [string, (n: number) => number, number[]][] = [
      ['unblock', (m) => unblockBonus(m, 14), range(0, 60, 1)],
      ['memory', memoryBonus, range(0, 60, 1)],
      ['trivia', (ms) => triviaPoints(true, ms) - 200, range(0, 20_000, 250)],
    ];
    for (const [name, bonus, xs] of curves) {
      const ys = xs.map(bonus);
      for (const [i, y] of ys.entries()) {
        expect([name, y >= 0 && y <= 400]).toEqual([name, true]);
        if (i) expect([name, y <= ys[i - 1]]).toEqual([name, true]);
      }
    }
  });

  it('every mini game day has a server game with at least a 5 s minimum time', () => {
    for (const { day, game } of SCHEDULE) {
      if (game === 'trivia') continue;
      expect([day, (MINI_GAMES[game]?.minMs ?? 0) >= 5_000]).toEqual([
        day,
        true,
      ]);
    }
  });
});

describe('puzzle uniqueness', () => {
  it('memory: every icon exactly twice, the same layout all day', () => {
    for (const day of daysFor('memory')) {
      const { layout } = buildMemory(day).solution;
      expect(layout).toHaveLength(MEMORY_ICONS.length * 2);
      for (const icon of MEMORY_ICONS) {
        expect(layout.filter((c) => c === icon)).toHaveLength(2);
      }
      expect(buildMemory(day)).toEqual(buildMemory(day));
    }
  });

  it('connections: 16 different words, each in exactly one group, all on the board', () => {
    const set = sample<ConnectionsSet>('connections.json');
    expect(checkConnections(set).errors).toEqual([]);
    const words = set.groups.flatMap((g) => g.words);
    expect(new Set(words).size).toBe(16);
    const board = connectionsPuzzle(set).data.words;
    expect([...board].sort()).toEqual([...words].sort());
  });

  it('unblock: the real day builds the same 12–20 move puzzle every time', () => {
    for (const day of daysFor('unblock')) {
      const a = generateUnblock(`unblock:${day}`);
      expect(generateUnblock(`unblock:${day}`)).toEqual(a);
      expect(a.data.shortest).toBeGreaterThanOrEqual(12);
      expect(a.data.shortest).toBeLessThanOrEqual(20);
    }
  });
});

describe('prize places with ties and organisers', () => {
  const at = (h: number) =>
    new Date(`2026-12-24T${String(h).padStart(2, '0')}:00:00+08:00`);
  const p = (
    id: string,
    points: number,
    over: Partial<PlayerTotals> = {},
  ): PlayerTotals => ({
    id,
    name: id,
    department: null,
    isOrganizer: false,
    points,
    durationMs: 100_000,
    lastFinishedAt: at(10),
    ...over,
  });

  it('gives the same order whatever order the players arrive in', () => {
    const players = Array.from({ length: 80 }, (_, i) =>
      p(`p${i}`, 1000 - Math.floor(i / 3) * 10, {
        durationMs: 100_000 + (i % 3) * 1_000,
        isOrganizer: i % 17 === 5,
      }),
    );
    const once = rankPlayers(players).map((r) => [r.id, r.rank]);
    for (let k = 0; k < 5; k++) {
      const shuffled = [...players].sort(() => Math.random() - 0.5);
      expect(rankPlayers(shuffled).map((r) => [r.id, r.rank])).toEqual(once);
    }
  });

  it('a tie on points at the prize line goes to the faster player, then the earlier finish', () => {
    const field = Array.from({ length: 49 }, (_, i) => p(`top${i}`, 2000 - i));
    const ranked = rankPlayers([
      ...field,
      p('slow', 500, { durationMs: 200_000 }),
      p('late', 500, { lastFinishedAt: at(12) }),
      p('early', 500, { lastFinishedAt: at(9) }),
    ]);
    const row = (id: string) => ranked.find((r) => r.id === id)!;
    expect(row('early')).toMatchObject({ rank: PRIZE_PLACES, prize: 10_000 });
    expect(row('late')).toMatchObject({ rank: 51, prize: null });
    expect(row('slow')).toMatchObject({ rank: 52, prize: null });
  });

  it('organisers between tied players do not take a place or shift the prizes', () => {
    const ranked = rankPlayers([
      p('a', 900, { durationMs: 1 }),
      p('org', 900, { durationMs: 2, isOrganizer: true }),
      p('b', 900, { durationMs: 3 }),
    ]);
    expect(ranked.map((r) => [r.id, r.rank, r.prize])).toEqual([
      ['a', 1, 100_000],
      ['org', null, null],
      ['b', 2, 90_000],
    ]);
  });
});

function range(from: number, to: number, step: number) {
  const out: number[] = [];
  for (let x = from; x <= to; x += step) out.push(x);
  return out;
}
