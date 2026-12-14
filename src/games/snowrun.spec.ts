import { SnowRunBot } from './snowrun-bot';
import {
  DUCK,
  FINISH_MM,
  JUMP,
  JUMP_UP,
  RunSim,
  replay,
  runPoints,
  speedAt,
  type InputEvent,
} from './snowrun-sim';
import {
  generateCourse,
  generateSnowRun,
  snowRunMove,
  snowRunView,
  startProgress,
  type SnowRunData,
} from './snowrun';

const day = (d = '2026-12-15') => generateSnowRun(`snowrun:${d}`).data;

describe('Цасан гүйлт: course', () => {
  it('is the same for everyone on a day, and different the next day', () => {
    expect(generateCourse('snowrun:2026-12-15')).toEqual(
      generateCourse('snowrun:2026-12-15'),
    );
    expect(generateCourse('snowrun:2026-12-15')).not.toEqual(
      generateCourse('snowrun:2026-12-16'),
    );
  });

  it('only adds fir trees and ice after 100 m, and never drones (no duck)', () => {
    const course = day().course;
    for (const o of course) {
      if (o.kind === 'tree' || o.kind === 'ice')
        expect(o.x).toBeGreaterThanOrEqual(100_000);
    }
    expect(course.some((o) => o.kind.startsWith('drone'))).toBe(false);
  });

  it('speeds up: +1 every 6 m until 100 m, then +1 every 3 m', () => {
    expect(speedAt(0) * 60).toBe(7_200);
    expect(speedAt(100_000) * 60).toBe(8_160);
    expect(speedAt(FINISH_MM) * 60).toBe(16_140);
  });

  it('is harder after 100 m: tighter gaps, and every course can still be run to the finish', () => {
    for (let d = 0; d < 40; d++) {
      const course = generateCourse(`snowrun:test-${d}`);
      const early = course.filter((o) => o.x < 100_000);
      const late = course.filter((o) => o.x >= 100_000);
      expect(
        early.every((o) => o.kind === 'gift' || o.kind === 'snowman'),
      ).toBe(true);
      expect(late.some((o) => o.kind === 'tree' || o.kind === 'ice')).toBe(
        true,
      );
      const run = new SnowRunBot(course).play();
      expect(run.mm).toBe(FINISH_MM);
    }
  });

  it('scores 2 points per metre, at most 1000: 100 m = 200, 500 m = 1000', () => {
    expect(runPoints(0)).toBe(0);
    expect(runPoints(100_999)).toBe(200);
    expect(runPoints(500_000)).toBe(1000);
    expect(runPoints(2_000_000)).toBe(1000);
  });

  it('can be run to the finish (500 m = 1000 points)', () => {
    const { course } = day();
    const run = new SnowRunBot(course).play();
    expect(run.mm).toBe(FINISH_MM);
    expect(replay(course, run.events)).toEqual({
      frames: run.frames,
      mm: FINISH_MM,
      crashed: false,
    });
    expect(runPoints(run.mm)).toBe(1000);
  });
});

describe('Цасан гүйлт: replay', () => {
  it('a recorded run replays to exactly the same frame and distance', () => {
    const { course } = day();
    // A live run with inputs given as they happen, like the browser does
    const sim = new RunSim(course);
    const events: InputEvent[] = [];
    const bot = new SnowRunBot(course, 200_000);
    while (!sim.over) {
      for (const code of bot.decide(sim)) {
        events.push([sim.frame, code]);
        sim.input(code);
      }
      sim.step();
    }
    expect(sim.mm).toBeGreaterThan(150_000);
    expect(replay(course, events)).toEqual(sim.result());
  });

  it('with no inputs, the first obstacle ends the run', () => {
    const { course } = day();
    const r = replay(course, []);
    expect(r.crashed).toBe(true);
    expect(r.mm).toBeGreaterThanOrEqual(course[0].x - 600);
    expect(r.mm).toBeLessThan(course[0].x + 2_000);
  });

  it('holding the jump goes higher than a tap', () => {
    const peak = (events: InputEvent[]) => {
      const sim = new RunSim([]);
      let top = 0;
      let e = 0;
      for (let f = 0; f < 80; f++) {
        while (e < events.length && events[e][0] <= sim.frame)
          sim.input(events[e++][1]);
        sim.step();
        top = Math.max(top, sim.y);
      }
      return top;
    };
    const tap = peak([
      [0, JUMP],
      [1, JUMP_UP],
    ]);
    const hold = peak([[0, JUMP]]);
    expect(tap).toBeGreaterThan(900);
    expect(hold).toBeGreaterThan(tap + 800);
  });

  it('ducking on the ground makes the runner lower', () => {
    const sim = new RunSim([]);
    sim.input(DUCK);
    sim.step();
    expect(sim.height).toBe(800);
  });
});

describe('Цасан гүйлт: runs on the server', () => {
  const data: SnowRunData = day();
  const honest = (stop: number) => new SnowRunBot(data.course, stop).play();

  it('counts the replayed distance; one run only', () => {
    const p = startProgress();
    const r = honest(400_000);
    const res = snowRunMove(
      data,
      p,
      { run: 0, events: r.events, mm: r.mm },
      r.frames * 17 + 3_000,
    );
    expect(res.outcome).toBe('ok');
    expect(res.finished).toEqual({ score: res.score, solved: true });
    const next = res.progress as typeof p;
    const best = next.runs[0].m;
    expect(best).toBeGreaterThan(150);
    expect(res.score).toBe(Math.min(1000, 2 * best));
    expect(snowRunView(next)).toMatchObject({ best, left: 0 });
    // a second run is refused
    const again = snowRunMove(
      data,
      next,
      { run: 1, begin: true },
      r.frames * 17 + 10_000,
    );
    expect(again.outcome).toBe('repeat');
  });

  it('rejects a faked distance and keeps the replayed one', () => {
    const r = honest(150_000);
    const res = snowRunMove(
      data,
      startProgress(),
      { run: 0, events: r.events, mm: r.mm + 500_000 },
      r.frames * 17 + 3_000,
    );
    expect(res.outcome).toBe('mismatch');
    const run = (res.progress as ReturnType<typeof startProgress>).runs[0];
    expect(run).toMatchObject({
      m: Math.floor(r.mm / 1000),
      rejected: 'mismatch',
    });
    expect(res.score).toBe(runPoints(r.mm));
  });

  it('refuses a run longer than the time since the last one (0 m)', () => {
    const r = honest(600_000);
    const res = snowRunMove(
      data,
      startProgress(),
      { run: 0, events: r.events, mm: r.mm },
      5_000, // a ~60 s run can't arrive 5 s after the start
    );
    expect(res.outcome).toBe('too-fast');
    expect(res.score).toBe(0);
  });

  it('ignores a repeat of the same run and garbage', () => {
    const r = honest(80_000);
    const first = snowRunMove(
      data,
      startProgress(),
      { run: 0, events: r.events, mm: r.mm },
      60_000,
    );
    const again = snowRunMove(
      data,
      first.progress as ReturnType<typeof startProgress>,
      { run: 0, events: r.events, mm: r.mm },
      70_000,
    );
    expect(again.outcome).toBe('repeat');
    expect(
      snowRunMove(
        data,
        startProgress(),
        {
          run: 0,
          events: [
            [5, 1],
            [2, 0],
          ],
          mm: 0,
        },
        1,
      ).outcome,
    ).toBe('invalid');
    expect(
      snowRunMove(data, startProgress(), { run: 0, events: [[0, 9]], mm: 0 }, 1)
        .outcome,
    ).toBe('invalid');
    expect(snowRunMove(data, startProgress(), null, 1).outcome).toBe('invalid');
  });
});

describe('Цасан гүйлт: a reload mid-run', () => {
  const data: SnowRunData = day();

  it('starting the same run twice forfeits it (0 m), so a reload is no extra try', () => {
    let p = startProgress();
    const began = snowRunMove(data, p, { run: 0, begin: true }, 1_000);
    expect(began.outcome).toBe('ok');
    p = began.progress as typeof p;
    const again = snowRunMove(data, p, { run: 0, begin: true }, 30_000);
    expect(again.outcome).toBe('abandoned');
    p = again.progress as typeof p;
    expect(p.runs).toEqual([
      { m: 0, frames: 0, crashed: true, rejected: 'abandoned' },
    ]);
    // the only run is spent: no further run is allowed
    expect(snowRunView(p).left).toBe(0);
    const r = new SnowRunBot(data.course, 120_000).play();
    const sent = snowRunMove(
      data,
      p,
      { run: 1, events: r.events, mm: r.mm },
      30_000 + r.frames * 17,
    );
    expect(sent.outcome).toBe('repeat');
  });

  it('times a run from its own start', () => {
    const r = new SnowRunBot(data.course, 300_000).play();
    const began = snowRunMove(
      data,
      startProgress(),
      { run: 0, begin: true },
      100_000,
    );
    // Sent sooner after its start than it takes to run: refused
    const res = snowRunMove(
      data,
      began.progress as ReturnType<typeof startProgress>,
      { run: 0, events: r.events, mm: r.mm },
      100_000 + (r.frames * 1000) / 60 - 5_000,
    );
    expect(res.outcome).toBe('too-fast');
  });
});
