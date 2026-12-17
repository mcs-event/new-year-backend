import { daysFor } from './config/schedule';

// Validation and normalisation for the organiser content files (GAMES_SPEC §7, §8.2, §8.3).
// Pure functions: the seed script and the unit tests both use them.

export type TriviaItem = {
  day: string;
  position: number;
  question: string;
  options: string[];
  answer_index: number;
};
export type ConnectionsGroup = {
  title: string;
  words: string[];
  level: number;
};
export type ConnectionsSet = { day: string; groups: ConnectionsGroup[] };

export type Checked<T> = {
  value: T | null;
  errors: string[];
  warnings: string[];
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Mongolian Cyrillic capitals, including Ө and Ү */

const isText = (v: unknown): v is string =>
  typeof v === 'string' && v.trim().length > 0;

export function checkTrivia(input: unknown): Checked<TriviaItem[]> {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!Array.isArray(input)) {
    return { value: null, errors: ['trivia.json must be an array'], warnings };
  }
  const triviaDays = daysFor('trivia');
  const seen = new Set<string>();
  const items: TriviaItem[] = [];

  input.forEach((raw: Record<string, unknown>, i) => {
    const at = `trivia[${i}]`;
    const day = raw?.day;
    const position = raw?.position;
    const options = raw?.options;
    const answer = raw?.answer_index;
    const before = errors.length;

    if (typeof day !== 'string' || !DAY.test(day)) {
      errors.push(`${at}: day must be YYYY-MM-DD`);
    } else if (!triviaDays.includes(day)) {
      errors.push(`${at}: ${day} is not a trivia day in config/schedule.ts`);
    }
    if (position !== 1 && position !== 2 && position !== 3) {
      errors.push(`${at}: position must be 1, 2 or 3`);
    }
    if (!isText(raw?.question)) errors.push(`${at}: question is empty`);
    if (
      !Array.isArray(options) ||
      options.length !== 4 ||
      !options.every(isText)
    ) {
      errors.push(`${at}: options must be 4 non-empty strings`);
    } else if (
      new Set(options.map((o: string) => o.trim().toLowerCase())).size !== 4
    ) {
      errors.push(`${at}: options must all be different`);
    }
    if (typeof answer !== 'number' || ![0, 1, 2, 3].includes(answer)) {
      errors.push(`${at}: answer_index must be 0–3`);
    }
    const key = `${String(day)}#${String(position)}`;
    if (seen.has(key)) errors.push(`${at}: duplicate ${key}`);
    seen.add(key);

    if (errors.length === before) {
      items.push({
        day: day as string,
        position: position as number,
        question: (raw.question as string).trim(),
        options: (options as string[]).map((o) => o.trim()),
        answer_index: answer as number,
      });
    }
  });

  for (const day of triviaDays) {
    const count = items.filter((q) => q.day === day).length;
    if (count < 3) warnings.push(`trivia ${day}: ${count}/3 questions`);
  }
  return { value: errors.length ? null : items, errors, warnings };
}

export function checkConnections(input: unknown): Checked<ConnectionsSet> {
  const errors: string[] = [];
  const raw = input as Record<string, unknown> | null;
  const day = raw?.day;
  const groups = raw?.groups;

  // Off the schedule there is no day to match: only the groups are checked
  const days = daysFor('connections');
  if (typeof day !== 'string' || (days.length > 0 && !days.includes(day))) {
    errors.push(
      `connections: day must be a Connections day (${days.join(', ')})`,
    );
  }
  if (!Array.isArray(groups) || groups.length !== 4) {
    errors.push('connections: groups must have exactly 4 entries');
    return { value: null, errors, warnings: [] };
  }
  const words = new Set<string>();
  const levels = new Set<number>();
  const clean: ConnectionsGroup[] = [];
  groups.forEach((g: Record<string, unknown>, i) => {
    const at = `connections.groups[${i}]`;
    if (!isText(g?.title)) errors.push(`${at}: title is empty`);
    if (
      !Array.isArray(g?.words) ||
      g.words.length !== 4 ||
      !g.words.every(isText)
    ) {
      errors.push(`${at}: words must be 4 non-empty strings`);
      return;
    }
    if (![1, 2, 3, 4].includes(g.level as number)) {
      errors.push(`${at}: level must be 1–4`);
    } else if (levels.has(g.level as number)) {
      errors.push(`${at}: level ${String(g.level)} is used twice`);
    }
    levels.add(g.level as number);
    for (const w of g.words) {
      const k = w.trim().toLowerCase();
      if (words.has(k)) errors.push(`${at}: word "${w}" appears twice`);
      words.add(k);
    }
    clean.push({
      title: String(g.title).trim(),
      words: g.words.map((w) => w.trim()),
      level: g.level as number,
    });
  });
  return {
    value: errors.length ? null : { day: day as string, groups: clean },
    errors,
    warnings: [],
  };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** content/organizers.json: the organisers' email addresses (§13), usually 4. */
export function checkOrganizers(input: unknown): Checked<string[]> {
  const warnings: string[] = [];
  if (!Array.isArray(input) || !input.length) {
    return {
      value: null,
      errors: ['organizers: must be a list of email addresses'],
      warnings,
    };
  }
  const errors: string[] = [];
  const emails = input.map((e) =>
    typeof e === 'string' ? e.trim().toLowerCase() : '',
  );
  emails.forEach((e, i) => {
    if (!EMAIL.test(e)) errors.push(`organizers[${i}]: not an email address`);
  });
  if (new Set(emails).size !== emails.length) {
    errors.push('organizers: the same email is listed twice');
  }
  if (emails.length !== 4) {
    warnings.push(`organizers: ${emails.length} listed, the spec expects 4`);
  }
  return { value: errors.length ? null : emails, errors, warnings };
}

/** Deterministic PRNG from a string seed (same puzzle for everyone that day). */
export function seededRandom(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  const out = [...items];
  const rand = seededRandom(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Puzzle documents: `data` may reach the browser, `solution` never does. */
export function connectionsPuzzle(set: ConnectionsSet) {
  const seed = `${set.day}:connections`;
  return {
    day: set.day,
    gameType: 'connections' as const,
    seed,
    data: {
      words: seededShuffle(
        set.groups.flatMap((g) => g.words),
        seed,
      ),
    },
    solution: { groups: set.groups },
  };
}
