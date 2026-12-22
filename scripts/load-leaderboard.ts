// Leaderboard load test (GAMES_SPEC §12 step 8): 170 players watching the live board.
//
//   npm run load:leaderboard            (backend running with DEV_MODE=true, seed:dev done)
//
// 1. Fills the board with 170 fake players (DEV "fill leaderboard").
// 2. Opens 170 live streams, like 170 phones on the "Онооны самбар" screen.
// 3. Everyone opens the board at the same moment (the 17:00 party).
// 4. For a while, points keep changing; each stream gets "changed" and its client refetches
//    after 400 ms, exactly as the app does. One burst of 10 changes inside a second, too.
// 5. Everyone opens the frozen final board at once (after 24 Dec 17:00).
// Fails (exit 1) on any error, a slow p95, or a change that doesn't reach every stream in time.
//
// Developer mode only: it uses /games/dev/* (404 in production). The 170 clients share the 5
// test accounts' tokens; the server does the same work for every request either way.

const API = process.env.API_URL ?? 'http://localhost:4000/api';
const PLAYERS = Number(process.env.PLAYERS ?? 170);
const LIVE_MS = Number(process.env.LIVE_MS ?? 45_000);
const CHANGE_EVERY_MS = 5_000;
const DURING = '2026-12-20T12:00:00+08:00';
const FINAL = '2026-12-24T17:00:01+08:00';
// The stream checks for changes every 3 s per API instance
const LIMITS = { p95Ms: 1_000, fanOutMs: 3_000 + 1_500 };

type Reply<T> = { ok: boolean; ms: number; body: T | null };
type Board = { final: boolean; rows: unknown[] };
type Options = {
  token?: string;
  now?: string;
  method?: string;
  body?: unknown;
};

const json = { 'Content-Type': 'application/json' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errors: string[] = [];

async function call<T = Board>(
  path: string,
  { token, now = DURING, method = 'GET', body }: Options = {},
): Promise<Reply<T>> {
  const t = performance.now();
  try {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: {
        ...json,
        'x-dev-now': now,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    const ms = performance.now() - t;
    if (!res.ok)
      errors.push(`${method} ${path} → ${res.status} ${text.slice(0, 120)}`);
    return {
      ok: res.ok,
      ms,
      body: res.ok && text ? (JSON.parse(text) as T) : null,
    };
  } catch (err) {
    errors.push(`${method} ${path} → ${(err as Error).message}`);
    return { ok: false, ms: performance.now() - t, body: null };
  }
}

/** One live stream; calls onChange(version) for every "changed" event. */
async function openStream(
  onChange: (version: string) => void,
  signal: AbortSignal,
) {
  const res = await fetch(`${API}/games/leaderboard/stream`, {
    signal,
    headers: { Accept: 'text/event-stream' },
  });
  if (!res.ok) throw new Error(`stream ${res.status}`);
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  void (async () => {
    let buf = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buf += value;
        let end: number;
        while ((end = buf.indexOf('\n\n')) >= 0) {
          const event = buf.slice(0, end);
          buf = buf.slice(end + 2);
          if (/^event: ping/m.test(event)) continue;
          const data = /^data: (.*)$/m.exec(event)?.[1];
          if (data) onChange((JSON.parse(data) as { v: string }).v);
        }
      }
    } catch (err) {
      if (!signal.aborted) errors.push(`stream → ${(err as Error).message}`);
    }
  })();
}

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length
    ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]
    : NaN;
};
const summary = (xs: number[]) =>
  `n=${xs.length}  p50=${pct(xs, 50).toFixed(0)}ms  p95=${pct(xs, 95).toFixed(0)}ms  p99=${pct(xs, 99).toFixed(0)}ms  max=${Math.max(...xs).toFixed(0)}ms`;

async function main() {
  console.log(`Leaderboard load test: ${PLAYERS} players against ${API}`);

  const fill = await call<{ players: number; attempts: number }>(
    '/games/dev/fill',
    { method: 'POST' },
  );
  if (!fill.body)
    throw new Error(
      `DEV fill failed (DEV_MODE on? seed:dev done?): ${errors.at(-1)}`,
    );
  console.log(
    `  board filled: ${fill.body.players} fake players, ${fill.body.attempts} games`,
  );

  const tokens: string[] = [];
  for (let i = 1; i <= 5; i++) {
    const r = await call<{ token: string }>('/games/dev/login', {
      method: 'POST',
      body: { email: `test${i}@dev.local` },
    });
    if (!r.body) throw new Error(`dev login test${i} failed`);
    tokens.push(r.body.token);
  }
  const tokenOf = (i: number) => tokens[i % tokens.length];

  // ---- 170 live streams, each refetching 400 ms after a change (like the app) ----
  const controller = new AbortController();
  const live: number[] = [];
  // Per stream: version → when it arrived
  const received = Array.from(
    { length: PLAYERS },
    () => new Map<string, number>(),
  );
  // Change number → when it was made
  const changeAt = new Map<number, number>();
  const timers: NodeJS.Timeout[] = [];
  await Promise.all(
    Array.from({ length: PLAYERS }, (_, i) =>
      openStream((v) => {
        if (!received[i].has(v)) received[i].set(v, performance.now());
        clearTimeout(timers[i]);
        timers[i] = setTimeout(() => {
          void call('/games/leaderboard', { token: tokenOf(i) }).then((r) =>
            live.push(r.ms),
          );
        }, 400);
      }, controller.signal),
    ),
  );
  console.log(`  ${PLAYERS} live streams open`);
  await sleep(4_000); // let the first (current version) event settle

  // ---- Everyone opens the board at once ----
  const opening = await Promise.all(
    Array.from({ length: PLAYERS }, (_, i) =>
      call('/games/leaderboard', { token: tokenOf(i) }),
    ),
  );
  const rows = opening.find((r) => r.ok)?.body?.rows?.length ?? 0;
  console.log(
    `  all open at once:  ${summary(opening.map((r) => r.ms))}  (${rows} rows on the board)`,
  );

  // ---- Points keep changing ----
  const changeBy = tokens[3];
  async function change() {
    // DEV reset of test4's 24 Dec game: marks the board as changed, like a finished game
    return call('/games/dev/reset', {
      token: changeBy,
      method: 'POST',
      body: { day: '2026-12-24' },
    });
  }
  const versionsBefore = new Set(received.flatMap((m) => [...m.keys()]));
  const start = performance.now();
  let changes = 0;
  while (performance.now() - start < LIVE_MS) {
    const t = performance.now();
    await change();
    changes += 1;
    changeAt.set(changes, t);
    if (changes === 3) {
      // A burst: 10 changes within a second (many players finishing at once)
      for (let k = 0; k < 9; k++) {
        await sleep(100);
        await change();
      }
    }
    await sleep(CHANGE_EVERY_MS);
  }
  await sleep(LIMITS.fanOutMs + 1_000);

  // Each new version the server announced, and how long it took to reach each stream
  const newVersions = [
    ...new Set(received.flatMap((m) => [...m.keys()])),
  ].filter((v) => !versionsBefore.has(v));
  const fanOut: number[] = [];
  let missed = 0;
  for (const v of newVersions) {
    const first = Math.min(...received.map((m) => m.get(v) ?? Infinity));
    for (const m of received) {
      if (!m.has(v)) missed += 1;
      else fanOut.push(m.get(v)! - first);
    }
  }
  // Delay from a change being made to the first stream hearing of it (the 3 s check)
  const firstHeard = [...changeAt.values()].map((t) => {
    const after = received
      .flatMap((m) => [...m.values()])
      .filter((x) => x >= t);
    return after.length ? Math.min(...after) - t : Infinity;
  });

  console.log(
    `  live for ${(LIVE_MS / 1000).toFixed(0)} s: ${changes + 9} changes → ${newVersions.length} announced versions (bursts merge)`,
  );
  console.log(`  change → first stream:   ${summary(firstHeard)}`);
  console.log(
    `  first → every stream:    ${summary(fanOut)}  (missed: ${missed})`,
  );
  console.log(`  refetches after changes: ${summary(live)}`);

  // ---- Everyone opens the final board at once ----
  const final = await Promise.all(
    Array.from({ length: PLAYERS }, (_, i) =>
      call('/games/leaderboard', { token: tokenOf(i), now: FINAL }),
    ),
  );
  console.log(
    `  final board at once: ${summary(final.map((r) => r.ms))}  final=${final.find((r) => r.ok)?.body?.final}`,
  );

  controller.abort();

  const all = [...opening.map((r) => r.ms), ...live, ...final.map((r) => r.ms)];
  const failures = [
    errors.length &&
      `${errors.length} errors, e.g. ${errors.slice(0, 3).join(' | ')}`,
    pct(all, 95) > LIMITS.p95Ms &&
      `p95 ${pct(all, 95).toFixed(0)}ms > ${LIMITS.p95Ms}ms`,
    missed && `${missed} stream×change pairs never arrived`,
    Math.max(...firstHeard) + pct(fanOut, 100) > LIMITS.fanOutMs &&
      `a change took ${(Math.max(...firstHeard) + pct(fanOut, 100)).toFixed(0)}ms to reach every stream (> ${LIMITS.fanOutMs}ms)`,
    newVersions.length === 0 && 'no change reached the streams',
    final.find((r) => r.ok)?.body?.final !== true &&
      'the board after 24 Dec 17:00 is not final',
  ].filter(Boolean);

  console.log(
    `\n  ${all.length} board requests, ${errors.length} errors, overall ${summary(all)}`,
  );
  if (failures.length) {
    console.log(`FAIL\n  - ${failures.join('\n  - ')}`);
    process.exit(1);
  }
  console.log('PASS');
  process.exit(0);
}

main().catch((err: Error) => {
  console.error(`FAIL: ${err.message}`);
  process.exit(1);
});
