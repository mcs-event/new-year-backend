import {
  ACTIVE_GRACE_MS,
  BOAT_QUESTIONS,
  FINISH_BONUS,
  LANES,
  MAX_AIM_BONUS,
  MAX_PER_LANE,
  TIMING_SLACK_MS,
  aimBonus,
  boatMove,
  boatView,
  generateBoat,
  minGapMs,
  type BoatProgress,
  type BoatSolution,
} from './boat';
import { MINI_GAMES } from './mini-games';

const DAY = 'boat:2026-12-21';
const { solution } = generateBoat(DAY);

/** An honest player: every gate exactly as soon as the boat gets there. */
function race(
  sol: BoatSolution,
  lanes: (i: number) => number,
  offset = 0,
  upTo = BOAT_QUESTIONS,
) {
  let progress: BoatProgress | undefined;
  let at = 0;
  let last: ReturnType<typeof boatMove> | undefined;
  for (let i = 0; i < upTo; i++) {
    at += minGapMs('q', i);
    last = boatMove(sol, progress, { gate: 'q', i }, at);
    expect(last.outcome).toBe('revealed');
    progress = last.progress;
    at += minGapMs('a', i);
    last = boatMove(
      sol,
      progress,
      { gate: 'a', i, lane: lanes(i), offset },
      at,
    );
    progress = last.progress;
    if (last.finished) break;
  }
  return { progress: progress!, last: last!, at };
}

const wrongLane = (i: number) => (solution.lanes[i] + 1) % LANES;

describe('boat race questions', () => {
  it('the same seed gives the same 7 questions in the same order', () => {
    const again = generateBoat(DAY).solution;
    expect(again).toEqual(solution);
    expect(solution.questions).toHaveLength(BOAT_QUESTIONS);
  });

  it('another day gives other questions', () => {
    expect(generateBoat('boat:2026-12-22').solution.questions).not.toEqual(
      solution.questions,
    );
  });

  it('each question has 4 different answers and the correct one is a true sum', () => {
    for (const [i, { q, answers }] of solution.questions.entries()) {
      expect(new Set(answers).size).toBe(LANES);
      const expr = q
        .replace(' = ?', '')
        .replace(/−/g, '-')
        .replace(/×/g, '*')
        .replace(/÷/g, '/')
        .replace(/(\d+) \* (\d+)%/, '$1 * $2 / 100');
      // Test-only arithmetic check on our own generated text
      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      const evaluate = Function(`return (${expr})`) as () => number;
      const value = evaluate();
      expect(answers[solution.lanes[i]]).toBe(String(value));
    }
  });

  it('each lane is correct about 25% of the time, and never more than 3 of 7 in a day', () => {
    const DAYS = 4000;
    const count = new Array<number>(LANES).fill(0);
    for (let d = 0; d < DAYS; d++) {
      const { lanes } = generateBoat(`boat:test-${d}`).solution;
      const today = new Array<number>(LANES).fill(0);
      for (const lane of lanes) {
        count[lane]++;
        today[lane]++;
      }
      expect(Math.max(...today)).toBeLessThanOrEqual(MAX_PER_LANE);
    }
    for (const c of count) {
      expect(c / (DAYS * BOAT_QUESTIONS)).toBeGreaterThan(0.23);
      expect(c / (DAYS * BOAT_QUESTIONS)).toBeLessThan(0.27);
    }
  });

  it('the 12 game days are balanced too', () => {
    for (let day = 14; day <= 24; day++) {
      const { lanes } = generateBoat(`boat:2026-12-${day}`).solution;
      const today = new Array<number>(LANES).fill(0);
      for (const lane of lanes) today[lane]++;
      expect(Math.max(...today)).toBeLessThanOrEqual(MAX_PER_LANE);
    }
  });

  it('the browser data holds no questions or lanes', () => {
    const { data } = generateBoat(DAY);
    expect(JSON.stringify(data)).not.toContain(solution.questions[0].q);
    expect(data).not.toHaveProperty('lanes');
  });
});

describe('boat race scoring', () => {
  it('a perfect run is worth exactly 1,000', () => {
    const { last } = race(solution, (i) => solution.lanes[i], 0);
    expect(last.outcome).toBe('correct');
    expect(last.finished).toMatchObject({ score: 1000, solved: true });
    expect(BOAT_QUESTIONS * (100 + MAX_AIM_BONUS) + FINISH_BONUS).toBe(1000);
  });

  it('aim bonus is 40 at the centre and 0 at the lane edge', () => {
    expect(aimBonus(0)).toBe(40);
    expect(aimBonus(0.25)).toBe(20);
    expect(aimBonus(-0.5)).toBe(0);
  });

  it('a crash ends the run and keeps the points earned so far', () => {
    const lanes = (i: number) => (i < 3 ? solution.lanes[i] : wrongLane(i));
    const { last } = race(solution, lanes, 0.25);
    expect(last.outcome).toBe('wrong');
    expect(last.finished).toMatchObject({ score: 3 * 120, solved: false });
  });

  it('a wrong lane reported as correct still scores as wrong', () => {
    let { progress } = race(solution, (i) => solution.lanes[i], 0, 0);
    const at = minGapMs('q', 0);
    progress = boatMove(solution, progress, { gate: 'q', i: 0 }, at).progress;
    const r = boatMove(
      solution,
      progress,
      {
        gate: 'a',
        i: 0,
        lane: wrongLane(0),
        offset: 0,
        correct: true,
        points: 140,
      },
      at + minGapMs('a', 0),
    );
    expect(r.outcome).toBe('wrong');
    expect(r.finished).toMatchObject({ score: 0, solved: false });
  });

  it('a too-large aim offset or a bonus sent by the browser is rejected or ignored', () => {
    const at = minGapMs('q', 0);
    const shown = boatMove(
      solution,
      undefined,
      { gate: 'q', i: 0 },
      at,
    ).progress;
    const later = at + minGapMs('a', 0);
    for (const offset of [0.51, -3, Number.NaN, Infinity]) {
      const r = boatMove(
        solution,
        shown,
        { gate: 'a', i: 0, lane: solution.lanes[0], offset },
        later,
      );
      expect(r.outcome).toBe('invalid');
      expect(r.progress).toBe(shown);
    }
    const r = boatMove(
      solution,
      shown,
      { gate: 'a', i: 0, lane: solution.lanes[0], offset: 0.5, bonus: 40 },
      later,
    );
    expect(r.progress.score).toBe(100);
  });
});

describe('boat race fair play', () => {
  it('a gate sooner than the boat can row is early, and the progress is unchanged', () => {
    const tooSoon = minGapMs('q', 0) - TIMING_SLACK_MS - 1;
    const r = boatMove(solution, undefined, { gate: 'q', i: 0 }, tooSoon);
    expect(r.outcome).toBe('early');
    expect(r.waitMs).toBe(1);
    expect(r.progress.revealed).toBe(0);

    const at = minGapMs('q', 0);
    const shown = boatMove(
      solution,
      undefined,
      { gate: 'q', i: 0 },
      at,
    ).progress;
    const fast = boatMove(
      solution,
      shown,
      { gate: 'a', i: 0, lane: solution.lanes[0], offset: 0 },
      at + 1000,
    );
    expect(fast.outcome).toBe('early');
    expect(fast.progress).toBe(shown);
  });

  it('within the network slack still counts', () => {
    const r = boatMove(
      solution,
      undefined,
      { gate: 'q', i: 0 },
      minGapMs('q', 0) - TIMING_SLACK_MS,
    );
    expect(r.outcome).toBe('revealed');
  });

  it('the boat is faster after each correct gate, so later gaps are shorter', () => {
    expect(minGapMs('a', 6)).toBeLessThan(minGapMs('a', 0));
    expect(minGapMs('q', 0)).toBeGreaterThan(3000);
  });

  it('gates must come in order: no answer before its question, no skipping ahead', () => {
    const far = 999_999;
    expect(
      boatMove(
        solution,
        undefined,
        { gate: 'a', i: 0, lane: 0, offset: 0 },
        far,
      ).outcome,
    ).toBe('invalid');
    expect(
      boatMove(solution, undefined, { gate: 'q', i: 1 }, far).outcome,
    ).toBe('invalid');
    const shown = boatMove(
      solution,
      undefined,
      { gate: 'q', i: 0 },
      far,
    ).progress;
    expect(
      boatMove(solution, shown, { gate: 'q', i: 0 }, far * 2).outcome,
    ).toBe('invalid');
  });

  it('a reload after the question showed counts that gate as wrong', () => {
    const lanes = (i: number) => solution.lanes[i];
    let { progress, at } = race(solution, lanes, 0, 2);
    at += minGapMs('q', 2);
    progress = boatMove(solution, progress, { gate: 'q', i: 2 }, at).progress;
    const r = boatMove(solution, progress, { gate: 'skip', i: 2 }, at + 50);
    expect(r.outcome).toBe('skipped');
    expect(r.finished).toMatchObject({ score: 280, solved: false });
  });

  it('skip is refused when no question is showing', () => {
    expect(
      boatMove(solution, undefined, { gate: 'skip', i: 0 }, 9e5).outcome,
    ).toBe('invalid');
  });

  it('nothing is accepted after the run ended', () => {
    const { progress, at } = race(solution, wrongLane, 0);
    expect(
      boatMove(solution, progress, { gate: 'q', i: 1 }, at + 99_999).outcome,
    ).toBe('invalid');
  });
});

describe('boat race time (the tie-breaker)', () => {
  const rowing = (gates: number) => {
    let ms = 0;
    for (let i = 0; i < gates; i++)
      ms += Math.round(minGapMs('q', i)) + Math.round(minGapMs('a', i));
    return ms;
  };

  it('an honest run counts exactly the rowing time', () => {
    const { last } = race(solution, (i) => solution.lanes[i]);
    expect(last.finished?.activeMs).toBe(rowing(BOAT_QUESTIONS));
  });

  it('a pause or the background before a gate adds no more than the network allowance', () => {
    // Paused for 6½ minutes on the way to the first answer gate, then a crash there
    const q = boatMove(
      solution,
      undefined,
      { gate: 'q', i: 0 },
      minGapMs('q', 0),
    );
    const a = boatMove(
      solution,
      q.progress,
      { gate: 'a', i: 0, lane: wrongLane(0), offset: 0 },
      minGapMs('q', 0) + 400_000,
    );
    expect(a.outcome).toBe('wrong');
    expect(a.finished?.activeMs).toBe(rowing(1) + ACTIVE_GRACE_MS);
  });

  it('a long countdown pause before the first question is capped too', () => {
    const q = boatMove(solution, undefined, { gate: 'q', i: 0 }, 120_000);
    expect(q.progress.activeMs).toBe(
      Math.round(minGapMs('q', 0) + ACTIVE_GRACE_MS),
    );
  });

  it('a reload that skips a gate counts the rowing time, not the time away', () => {
    const { progress } = race(solution, (i) => solution.lanes[i], 0, 2);
    const q = boatMove(
      solution,
      progress,
      { gate: 'q', i: 2 },
      progress.lastAt + minGapMs('q', 2),
    );
    const skip = boatMove(
      solution,
      q.progress,
      { gate: 'skip', i: 2 },
      q.progress.lastAt + 3_600_000,
    );
    expect(skip.finished?.activeMs).toBe(rowing(3) + ACTIVE_GRACE_MS);
  });

  it('progress saved before this change (no activeMs) still adds up', () => {
    const q = boatMove(
      solution,
      undefined,
      { gate: 'q', i: 0 },
      minGapMs('q', 0),
    );
    const old = { ...q.progress } as Partial<BoatProgress>;
    delete old.activeMs;
    const a = boatMove(
      solution,
      old as BoatProgress,
      { gate: 'a', i: 0, lane: solution.lanes[0], offset: 0 },
      minGapMs('q', 0) + minGapMs('a', 0),
    );
    expect(a.progress.activeMs).toBe(Math.round(minGapMs('a', 0)));
  });
});

describe('boat race view', () => {
  it('shows only the questions reached, and a correct lane only after a miss', () => {
    const at = minGapMs('q', 0);
    const shown = boatMove(
      solution,
      undefined,
      { gate: 'q', i: 0 },
      at,
    ).progress;
    const view = boatView(solution, shown, false);
    expect(view.questions).toEqual([solution.questions[0]]);
    expect(JSON.stringify(view)).not.toContain('correctLane');

    const { progress } = race(solution, wrongLane, 0);
    const after = boatView(solution, progress, true);
    expect(after.gates[0]).toMatchObject({
      correct: false,
      correctLane: solution.lanes[0],
    });
    expect(after.questions).toHaveLength(1);
  });
});

describe('boat: each player their own questions', () => {
  const solutionFor = MINI_GAMES.boat!.solutionFor!;
  const day = '2026-12-22';

  it('gives two players different questions, and one player the same every time', () => {
    const anna = solutionFor(day, 'user-a') as BoatSolution;
    const bold = solutionFor(day, 'user-b') as BoatSolution;
    expect(anna.questions).not.toEqual(bold.questions);
    expect(solutionFor(day, 'user-a')).toEqual(anna);
    expect(anna.questions).toHaveLength(BOAT_QUESTIONS);
  });

  it("keeps the browser's data the same as the shared puzzle's", () => {
    const shared = MINI_GAMES.boat!.build!(day);
    expect(generateBoat(`boat:${day}:user-a`).data).toEqual(shared.data);
  });
});
