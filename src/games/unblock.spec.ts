import {
  EXIT_ROW,
  MAX_BUSES,
  MAX_SHORTEST,
  MIN_BLOCKERS,
  MIN_BUSES,
  MIN_SHORTEST,
  SIZE,
  checkUnblock,
  generateUnblock,
  shortestSolution,
  unblockBonus,
  type UnblockMove,
  type UnblockPuzzle,
} from './unblock';

const seeds = [
  'unblock:2026-12-17',
  ...Array.from({ length: 20 }, (_, i) => `unblock-spec:${i}`),
];
const built = new Map(seeds.map((s) => [s, generateUnblock(s)]));
const today = built.get('unblock:2026-12-17')!;

/** Cells each vehicle covers, for overlap checks */
function cells(p: UnblockPuzzle) {
  return p.vehicles.flatMap((v, i) =>
    Array.from({ length: v.len }, (_, k) => [
      i,
      v.dir === 'h' ? v.row * SIZE + v.col + k : (v.row + k) * SIZE + v.col,
    ]),
  );
}

describe('unblock generator', () => {
  it('builds the same puzzle from the same seed', () => {
    expect(generateUnblock('unblock:2026-12-17')).toEqual(today);
  });

  it.each(seeds)(
    'is a legal, crowded board whose shortest solution is 15 and stored (%s)',
    (seed) => {
      const { data, solution } = built.get(seed)!;
      const red = data.vehicles[0];
      expect(red).toMatchObject({ row: EXIT_ROW, len: 2, dir: 'h' });
      expect(red.col).toBeLessThan(SIZE - 2);
      // On the board, no overlaps, only the red car drives along the exit row
      const covered = cells(data).map(([, c]) => c);
      expect(new Set(covered).size).toBe(covered.length);
      expect(covered.every((c) => c >= 0 && c < SIZE * SIZE)).toBe(true);
      for (const v of data.vehicles.slice(1)) {
        expect(v.dir === 'h' && v.row === EXIT_ROW).toBe(false);
      }
      // Hard to get out: a few buses, and the red car's way is blocked several times
      const buses = data.vehicles.filter((v) => v.len === 3);
      expect(buses.length).toBeGreaterThanOrEqual(MIN_BUSES);
      expect(buses.length).toBeLessThanOrEqual(MAX_BUSES);
      const inTheWay = new Set(
        cells(data)
          .filter(
            ([i, c]) =>
              i !== 0 &&
              Math.floor(c / SIZE) === EXIT_ROW &&
              c % SIZE > red.col + 1,
          )
          .map(([i]) => i),
      );
      expect(inTheWay.size).toBeGreaterThanOrEqual(MIN_BLOCKERS);
      // A separate forward search agrees with the generator's distance
      expect(data.shortest).toBeGreaterThanOrEqual(MIN_SHORTEST);
      expect(data.shortest).toBeLessThanOrEqual(MAX_SHORTEST);
      expect(shortestSolution(data)).toBe(data.shortest);
      expect(solution).toHaveLength(data.shortest);
      expect(checkUnblock(data, solution)).toEqual({
        ok: true,
        failing: [],
        moves: data.shortest,
      });
    },
  );

  it('is quick enough to build on the first request', () => {
    const t = Date.now();
    for (let i = 0; i < 10; i++) generateUnblock(`unblock-speed:${i}`);
    expect((Date.now() - t) / 10).toBeLessThan(1500);
  });
});

describe('checkUnblock', () => {
  const { data, solution } = today;
  const red = data.vehicles[0];
  /** Each vehicle's position before solution[i] */
  const replayTo = (i: number) => {
    const pos = data.vehicles.map((v) => (v.dir === 'h' ? v.col : v.row));
    for (const m of solution.slice(0, i)) pos[m.v] = m.to;
    return pos;
  };

  it('rejects malformed submissions', () => {
    for (const bad of [
      null,
      {},
      'moves',
      [],
      new Array(401).fill(solution[0]),
    ]) {
      expect(checkUnblock(data, bad)).toMatchObject({
        ok: false,
        reason: 'shape',
      });
    }
    for (const move of [
      null,
      { v: -1, to: 0 },
      { v: data.vehicles.length, to: 0 },
      { v: 0.5, to: 1 },
      { v: 0, to: '4' },
    ]) {
      expect(checkUnblock(data, [move])).toMatchObject({
        ok: false,
        reason: 'move',
        failing: [0],
      });
    }
  });

  it('rejects a slide off the board or one that goes nowhere', () => {
    expect(checkUnblock(data, [{ v: 0, to: -1 }]).reason).toBe('move');
    expect(checkUnblock(data, [{ v: 0, to: SIZE - 1 }]).reason).toBe('move');
    expect(checkUnblock(data, [{ v: 0, to: red.col }]).reason).toBe('move');
  });

  it('rejects driving through another vehicle', () => {
    // The day's puzzle needs 15 moves, so the red car can't reach the exit straight away
    expect(checkUnblock(data, [{ v: 0, to: SIZE - 2 }])).toMatchObject({
      ok: false,
      reason: 'move',
    });
    // Each vehicle: a jump to the far end of its axis past a blocker is refused
    for (const [i, v] of data.vehicles.entries()) {
      const at = v.dir === 'h' ? v.col : v.row;
      for (const to of [0, SIZE - v.len]) {
        if (to === at) continue;
        const r = checkUnblock(data, [{ v: i, to }]);
        const path = new Set(
          Array.from({ length: Math.abs(to - at) }, (_, k) =>
            to < at ? to + k : at + v.len + k,
          ).map((a) => (v.dir === 'h' ? v.row * SIZE + a : a * SIZE + v.col)),
        );
        const blocked = cells(data).some(([j, c]) => j !== i && path.has(c));
        if (blocked) expect([i, to, r.reason]).toEqual([i, to, 'move']);
      }
    }
  });

  it('rejects a correct start that stops before the red car is out', () => {
    expect(checkUnblock(data, solution.slice(0, -1))).toMatchObject({
      ok: false,
      reason: 'unsolved',
    });
  });

  it('rejects moves after the red car is out', () => {
    const extra: UnblockMove = solution[0];
    expect(checkUnblock(data, [...solution, extra])).toMatchObject({
      ok: false,
      reason: 'move',
      failing: [solution.length],
    });
  });

  it('counts every slide, also two in a row of the same vehicle', () => {
    // Split the first slide into a back-and-forth of the same vehicle
    // Any slide of 2+ cells can be dragged in two goes
    const k = solution.findIndex(
      (m, i) => Math.abs(m.to - replayTo(i)[m.v]) >= 2,
    );
    expect(k).toBeGreaterThanOrEqual(0);
    const m = solution[k];
    const before = replayTo(k)[m.v];
    const half = { v: m.v, to: before + Math.sign(m.to - before) };
    const split = [...solution.slice(0, k), half, m, ...solution.slice(k + 1)];
    expect(checkUnblock(data, split)).toMatchObject({
      ok: true,
      moves: data.shortest + 1,
    });
  });
});

describe('unblockBonus', () => {
  it('is 400 at or under the shortest, 5 less for each extra move, never below 0', () => {
    expect(unblockBonus(10, 15)).toBe(400);
    expect(unblockBonus(15, 15)).toBe(400);
    expect(unblockBonus(16, 15)).toBe(395);
    expect(unblockBonus(25, 15)).toBe(350);
    expect(unblockBonus(94, 15)).toBe(5);
    expect(unblockBonus(95, 15)).toBe(0);
    expect(unblockBonus(200, 15)).toBe(0);
    expect(unblockBonus(Infinity, 15)).toBe(0);
    // The same price per move whatever the puzzle's length
    expect(unblockBonus(21, 20)).toBe(395);
  });
});
