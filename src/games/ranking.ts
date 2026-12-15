import { PRIZE_PLACES, prizeFor } from './config/prizes';

// Leaderboard ordering and prize places (GAMES_SPEC §6 ties, §9 organisers).
// Pure so it can be unit-tested; the service feeds it from MongoDB.

export type PlayerTotals = {
  id: string;
  name: string;
  /** Roster-оос ирсэн нэр (овоггүй) — утсан дээр самбарт зөвхөн үүнийг харуулна */
  firstName?: string | null;
  department: string | null;
  /** Компанийн товчилсон нэр (TPG, MCST…) — нийтийн самбарт хэлтсийн оронд */
  company?: string | null;
  isOrganizer: boolean;
  points: number;
  /** Sum of durationMs over finished games */
  durationMs: number;
  /** finishedAt of the player's last game, null if none */
  lastFinishedAt: Date | null;
};

export type RankedPlayer = PlayerTotals & {
  /** null for organisers: shown without a place */
  rank: number | null;
  prize: number | null;
};

const byName = new Intl.Collator('mn');

/** More points first; then less total time; then whoever finished their last game earlier. */
export function compareTotals(a: PlayerTotals, b: PlayerTotals): number {
  return (
    b.points - a.points ||
    a.durationMs - b.durationMs ||
    (a.lastFinishedAt?.getTime() ?? Infinity) -
      (b.lastFinishedAt?.getTime() ?? Infinity) ||
    byName.compare(a.name, b.name) ||
    a.id.localeCompare(b.id)
  );
}

export function rankPlayers(players: readonly PlayerTotals[]): RankedPlayer[] {
  let place = 0;
  return [...players].sort(compareTotals).map((p) => {
    if (p.isOrganizer) return { ...p, rank: null, prize: null };
    place += 1;
    return { ...p, rank: place, prize: prizeFor(place) };
  });
}

/**
 * Where a player would stand without appearing on the board
 * (test accounts see their own would-be place).
 */
export function wouldBeRank(
  ranked: readonly RankedPlayer[],
  me: PlayerTotals,
): number {
  return (
    ranked.filter((p) => p.rank !== null && compareTotals(p, me) < 0).length + 1
  );
}

/** Points still needed to pass the last prize place (0 when already inside). */
export function pointsToPrize(
  ranked: readonly RankedPlayer[],
  myRank: number | null,
  myPoints: number,
): number {
  if (myRank !== null && myRank <= PRIZE_PLACES) return 0;
  const last = ranked.find((p) => p.rank === PRIZE_PLACES);
  // Fewer than 50 players: any place is a prize place
  if (!last) return 0;
  return Math.max(0, last.points - myPoints + 1);
}

/** The public board shows this many places (the prize places), plus the player's own row. */
export const BOARD_PLACES = 50;

/**
 * The board's rows for one player: everyone down to place BOARD_PLACES (organisers between
 * them included), then the player's own row if they are further down.
 */
export function boardRows(
  ranked: readonly RankedPlayer[],
  userId: string,
): RankedPlayer[] {
  const cut = ranked.findIndex((p) => p.rank !== null && p.rank > BOARD_PLACES);
  if (cut < 0) return [...ranked];
  const top = ranked.slice(0, cut);
  const mine = ranked.slice(cut).find((p) => p.id === userId);
  return mine ? [...top, mine] : top;
}

/**
 * Accounts kept off the public board, e.g. the people who built the app: the
 * BOARD_HIDDEN_EMAILS setting, comma-separated (kept out of git, set per server).
 */
export function boardHiddenEmails(
  env: Record<string, string | undefined> = process.env,
): Set<string> {
  return new Set(
    (env.BOARD_HIDDEN_EMAILS ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}
