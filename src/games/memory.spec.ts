import {
  MEMORY_ICONS,
  buildMemory,
  memoryBonus,
  memoryMove,
  memoryView,
  startProgress,
  type MemoryProgress,
} from './memory';
import { MINI_GAMES } from './mini-games';

const { solution } = buildMemory('2026-12-24');
const layout = solution.layout;
/** Card indexes of each icon's pair */
const pairs = MEMORY_ICONS.map((icon) =>
  layout.flatMap((c, i) => (c === icon ? [i] : [])),
);

function play(flips: unknown[]) {
  let progress: MemoryProgress = startProgress();
  let last: ReturnType<typeof memoryMove> | undefined;
  for (const f of flips) {
    last = memoryMove(layout, progress, f);
    progress = last.progress;
  }
  return last!;
}

describe('memory layout', () => {
  it('is 20 cards, each icon twice, the same for everyone that day', () => {
    expect(layout).toHaveLength(20);
    expect(pairs.every((p) => p.length === 2)).toBe(true);
    expect(buildMemory('2026-12-24').solution.layout).toEqual(layout);
    expect(buildMemory('2026-12-25').solution.layout).not.toEqual(layout);
  });
});

describe('memoryBonus', () => {
  it('10 moves = 400, linear to 0 at 40', () => {
    expect([10, 11, 25, 39, 40, 55].map(memoryBonus)).toEqual([
      400, 387, 200, 13, 0, 0,
    ]);
  });
});

describe('memoryMove', () => {
  it('a perfect game is 10 moves and 1,000 points', () => {
    const r = play(pairs.flat());
    expect(r.outcome).toBe('match');
    expect(r.progress.moves).toBe(10);
    expect(r.finished).toEqual({ score: 1000, solved: true });
  });

  it('each pair found is 60 points so far, in case the time runs out', () => {
    expect(play(pairs[0]).score).toBe(60);
    expect(play(pairs.slice(0, 7).flat()).score).toBe(420);
    expect(play([...pairs[0], pairs[1][0], pairs[2][0]]).score).toBe(undefined);
  });

  it('a miss costs a move and turns both cards back', () => {
    const r = play([pairs[0][0], pairs[1][0]]);
    expect(r.outcome).toBe('miss');
    expect(r.progress).toMatchObject({
      open: null,
      moves: 1,
      last: [pairs[0][0], pairs[1][0]],
    });
  });

  it('rejects the open card, matched cards and nonsense, at no cost', () => {
    const afterMatch = [pairs[0][0], pairs[0][1]];
    for (const bad of [
      [pairs[1][0], pairs[1][0]],
      [...afterMatch, pairs[0][0]],
      [20],
      [-1],
      [1.5],
      ['3'],
    ]) {
      const r = play(bad);
      expect(r.outcome).toBe('invalid');
    }
  });
});

describe('memoryView', () => {
  it('shows only matched, open and just-missed cards while playing', () => {
    const p = play([
      pairs[0][0],
      pairs[0][1],
      pairs[1][0],
      pairs[2][0],
      pairs[3][0],
    ]).progress;
    const view = memoryView(layout, p, false);
    expect(
      Object.keys(view.faces)
        .map(Number)
        .sort((a, b) => a - b),
    ).toEqual([pairs[0][0], pairs[0][1], pairs[3][0]].sort((a, b) => a - b));
    expect(Object.keys(memoryView(layout, p, true).faces)).toHaveLength(20);
  });
});

describe('memory: each player their own layout', () => {
  const solutionFor = MINI_GAMES.memory!.solutionFor!;

  it('gives two players different layouts, and one player the same every time', () => {
    const first = solutionFor('2026-12-24', 'user-a');
    expect(first).not.toEqual(solutionFor('2026-12-24', 'user-b'));
    expect(solutionFor('2026-12-24', 'user-a')).toEqual(first);
    expect((first.layout as string[]).slice().sort()).toEqual(
      layout.slice().sort(),
    );
  });
});
