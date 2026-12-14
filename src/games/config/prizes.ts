// Prize places (GAMES_SPEC §9): 50 winners, 1,000,000₮ in total.
// Organisers are skipped when counting places, so these always go to non-organisers.

export type PrizeTier = { from: number; to: number; amount: number };

export const PRIZE_TIERS: readonly PrizeTier[] = [
  { from: 1, to: 1, amount: 100_000 },
  { from: 2, to: 2, amount: 90_000 },
  { from: 3, to: 3, amount: 70_000 },
  { from: 4, to: 5, amount: 45_000 },
  { from: 6, to: 10, amount: 30_000 },
  { from: 11, to: 20, amount: 20_000 },
  { from: 21, to: 50, amount: 10_000 },
];

export const PRIZE_PLACES = PRIZE_TIERS[PRIZE_TIERS.length - 1].to;

export function prizeFor(rank: number): number | null {
  return (
    PRIZE_TIERS.find((t) => rank >= t.from && rank <= t.to)?.amount ?? null
  );
}

/** Points for the first visit of each game day. 0 = өдөр бүрийн нэвтрэлтэд оноо өгөхгүй (2026-12-14-нөөс). */
export const DAILY_LOGIN_POINTS = 0;
