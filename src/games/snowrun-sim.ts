// Цасан гүйлт (Snow run) simulation, shared by the server and the browser.
// KEEP IN SYNC with new-year-user/src/components/games/snowrun/sim.ts: the server replays
// the player's jump/duck events through this exact code, so both must step identically.
// Integers only (mm, mm/frame, frames at 60 fps): no floats, no Math.sin, so every
// JavaScript engine gets the same result.

export const FPS = 60;
/** The run ends here: 500 m scores the most (1000 points) */
export const FINISH_MM = 500_000;
/** Day and night swap every 250 m (looks only) */
export const DAY_MM = 250_000;

/**
 * Speed in mm per frame: starts at 7.2 m/s, +1 every 6 m for the first 100 m,
 * then +1 every 3 m (twice as often)
 */
const V0 = 120;
const VMAX = 330;
const ACCEL_MM = 6_000;
/** From here on the run gets harder: faster speed-ups, tighter and tougher obstacles */
export const HARD_MM = 100_000;
const ACCEL_HARD_MM = 3_000;
export const speedAt = (mm: number) =>
  Math.min(
    VMAX,
    V0 +
      Math.floor(Math.min(mm, HARD_MM) / ACCEL_MM) +
      Math.floor(Math.max(0, mm - HARD_MM) / ACCEL_HARD_MM),
  );

/** Jump: a tap (about 1.2 m) clears gifts and ice; hold it (about 2.4 m) to clear snowmen and fir trees */
const JUMP_V = 190;
const GRAVITY = 14;
const GRAVITY_HOLD = 6;
const HOLD_FRAMES = 14;
/** Duck in the air: drop fast */
const GRAVITY_DROP = 40;
/** Duck this soon after taking off (a swipe down starts as a tap) cancels the jump */
const CANCEL_FRAMES = 5;
/** A jump pressed just before landing still happens on landing */
const JUMP_BUFFER = 6;

export const RUNNER = { w: 600, h: 1400, duckH: 800 };
/** Collision boxes are this much smaller on every side: near misses count as misses */
const MARGIN = 100;

export type ObstacleKind =
  'gift' | 'snowman' | 'tree' | 'ice' | 'droneHigh' | 'droneLow';

/** Width, height and height above the snow, in mm */
export const OBSTACLES: Record<
  ObstacleKind,
  { w: number; h: number; y: number }
> = {
  gift: { w: 600, h: 600, y: 0 },
  snowman: { w: 700, h: 1300, y: 0 },
  tree: { w: 1000, h: 1700, y: 0 },
  ice: { w: 1500, h: 400, y: 0 },
  droneHigh: { w: 900, h: 400, y: 1000 },
  droneLow: { w: 900, h: 400, y: 250 },
};

/** x: where the obstacle starts, mm from the start line */
export type Obstacle = { x: number; kind: ObstacleKind };

/** Input codes, recorded with the frame they happened before */
export const JUMP = 0;
export const JUMP_UP = 1;
export const DUCK = 2;
export const DUCK_UP = 3;
export type InputEvent = [frame: number, code: number];

export type RunResult = {
  frames: number;
  mm: number;
  /** Hit an obstacle (otherwise it reached the finish) */
  crashed: boolean;
};

export class RunSim {
  frame = 0;
  /** Distance run, mm */
  mm = 0;
  /** Height above the snow and vertical speed, mm and mm/frame */
  y = 0;
  vy = 0;
  jumpHeld = false;
  duckHeld = false;
  over = false;
  crashed = false;
  private held = 0;
  /** Frames since taking off */
  private air = 0;
  private buffered = -1;
  /** The first obstacle that may still be ahead */
  private next = 0;

  constructor(private readonly course: readonly Obstacle[]) {}

  get grounded() {
    return this.y === 0 && this.vy === 0;
  }
  get ducking() {
    return this.duckHeld && this.grounded;
  }
  get height() {
    return this.ducking ? RUNNER.duckH : RUNNER.h;
  }

  /** An input before the next step */
  input(code: number) {
    if (this.over) return;
    if (code === JUMP) {
      this.jumpHeld = true;
      if (this.grounded) this.jump();
      else this.buffered = this.frame;
    } else if (code === JUMP_UP) {
      this.jumpHeld = false;
      this.buffered = -1;
    } else if (code === DUCK) {
      this.duckHeld = true;
      if (!this.grounded && this.air <= CANCEL_FRAMES) {
        this.y = 0;
        this.vy = 0;
      }
    } else if (code === DUCK_UP) {
      this.duckHeld = false;
    }
  }

  private jump() {
    this.vy = JUMP_V;
    this.held = 0;
    this.air = 0;
    this.buffered = -1;
  }

  /** One frame (1/60 s) */
  step() {
    if (this.over) return;
    if (this.y > 0 || this.vy > 0) {
      this.air++;
      const lifting = this.jumpHeld && this.vy > 0 && this.held < HOLD_FRAMES;
      const g = this.duckHeld ? GRAVITY_DROP : lifting ? GRAVITY_HOLD : GRAVITY;
      if (lifting) this.held++;
      this.vy -= g;
      this.y += this.vy;
      if (this.y <= 0) {
        this.y = 0;
        this.vy = 0;
        if (
          this.buffered >= 0 &&
          this.frame - this.buffered <= JUMP_BUFFER &&
          this.jumpHeld
        )
          this.jump();
        this.buffered = -1;
      }
    }
    this.mm += speedAt(this.mm);
    this.frame++;
    if (this.hit()) {
      this.over = true;
      this.crashed = true;
    } else if (this.mm >= FINISH_MM) {
      this.mm = FINISH_MM;
      this.over = true;
    }
  }

  private hit() {
    const left = this.mm + MARGIN;
    const right = this.mm + RUNNER.w - MARGIN;
    const bottom = this.y + MARGIN;
    const top = this.y + this.height - MARGIN;
    while (
      this.next < this.course.length &&
      this.course[this.next].x + OBSTACLES[this.course[this.next].kind].w <=
        left
    )
      this.next++;
    for (let i = this.next; i < this.course.length; i++) {
      const o = this.course[i];
      if (o.x >= right) break;
      const s = OBSTACLES[o.kind];
      const oLeft = o.x + MARGIN;
      const oRight = o.x + s.w - MARGIN;
      const oBottom = s.y + MARGIN;
      const oTop = s.y + s.h - MARGIN;
      if (right > oLeft && left < oRight && top > oBottom && bottom < oTop)
        return true;
    }
    return false;
  }

  result(): RunResult {
    return { frames: this.frame, mm: this.mm, crashed: this.crashed };
  }
}

/** The most frames a run can take (the finish at top speed is far sooner) */
export const MAX_FRAMES = 20_000;

/** Replays recorded events: what the server trusts, whatever the browser claimed */
export function replay(
  course: readonly Obstacle[],
  events: readonly InputEvent[],
): RunResult {
  const sim = new RunSim(course);
  let e = 0;
  while (!sim.over && sim.frame < MAX_FRAMES) {
    while (e < events.length && events[e][0] <= sim.frame)
      sim.input(events[e++][1]);
    sim.step();
  }
  return sim.result();
}

/** Points for a run: 2 per metre, at most 1000 (the 500 m finish) */
export const runPoints = (mm: number) =>
  Math.min(1000, 2 * Math.floor(mm / 1000));
