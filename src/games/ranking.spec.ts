import { PRIZE_TIERS, prizeFor } from './config/prizes';
import {
  boardHiddenEmails,
  pointsToPrize,
  rankPlayers,
  wouldBeRank,
  type PlayerTotals,
} from './ranking';

const player = (
  id: string,
  points: number,
  over: Partial<PlayerTotals> = {},
): PlayerTotals => ({
  id,
  name: id,
  department: null,
  isOrganizer: false,
  points,
  durationMs: 60_000,
  lastFinishedAt: new Date('2026-12-20T10:00:00+08:00'),
  ...over,
});

describe('prizes', () => {
  it('pays 50 places, 1,000,000₮ in total', () => {
    const places = PRIZE_TIERS.reduce((n, t) => n + t.to - t.from + 1, 0);
    const total = PRIZE_TIERS.reduce(
      (s, t) => s + (t.to - t.from + 1) * t.amount,
      0,
    );
    expect(places).toBe(50);
    expect(total).toBe(1_000_000);
    expect([1, 2, 3, 5, 10, 20, 50, 51].map(prizeFor)).toEqual([
      100_000,
      90_000,
      70_000,
      45_000,
      30_000,
      20_000,
      10_000,
      null,
    ]);
  });
});

describe('rankPlayers', () => {
  it('orders by points, then less total time, then earlier last finish', () => {
    const ranked = rankPlayers([
      player('slow', 900, { durationMs: 90_000 }),
      player('fast', 900, { durationMs: 30_000 }),
      player('late', 900, {
        durationMs: 30_000,
        lastFinishedAt: new Date('2026-12-21T10:00:00+08:00'),
      }),
      player('top', 1000),
    ]);
    expect(ranked.map((p) => [p.id, p.rank])).toEqual([
      ['top', 1],
      ['fast', 2],
      ['late', 3],
      ['slow', 4],
    ]);
  });

  it('players without a finished game lose a full tie', () => {
    const ranked = rankPlayers([
      player('none', 10, { durationMs: 0, lastFinishedAt: null }),
      player('some', 10, { durationMs: 0 }),
    ]);
    expect(ranked.map((p) => p.id)).toEqual(['some', 'none']);
  });

  it('skips organisers when counting places, so 50 prizes go to non-organisers', () => {
    const players = Array.from({ length: 60 }, (_, i) =>
      player(`p${String(i).padStart(2, '0')}`, 1000 - i),
    );
    // Organisers at 1st, 3rd, 30th and 55th by points
    for (const i of [0, 2, 29, 54]) players[i].isOrganizer = true;
    const ranked = rankPlayers(players);

    const organisers = ranked.filter((p) => p.isOrganizer);
    expect(organisers.every((p) => p.rank === null && p.prize === null)).toBe(
      true,
    );
    const winners = ranked.filter((p) => p.prize !== null);
    expect(winners).toHaveLength(50);
    expect(winners.every((p) => !p.isOrganizer)).toBe(true);
    expect(ranked[1]).toMatchObject({ id: 'p01', rank: 1, prize: 100_000 });
    expect(winners.reduce((s, p) => s + (p.prize ?? 0), 0)).toBe(1_000_000);
  });
});

describe('own row', () => {
  const ranked = rankPlayers(
    Array.from({ length: 60 }, (_, i) => player(`p${i}`, 600 - i * 10)),
  );

  it('counts points needed to pass rank 50', () => {
    // Rank 50 has 600 - 49*10 = 110 points
    expect(pointsToPrize(ranked, 55, 60)).toBe(51);
    expect(pointsToPrize(ranked, 12, 490)).toBe(0);
    expect(pointsToPrize(rankPlayers([player('a', 5)]), null, 0)).toBe(0);
  });

  it('gives a hidden test account its would-be place', () => {
    expect(wouldBeRank(ranked, player('me', 505))).toBe(11);
    expect(wouldBeRank(ranked, player('me', 0))).toBe(61);
  });
});

describe('the public board', () => {
  it('reads the hidden emails, trimmed and lower-cased', () => {
    const off = boardHiddenEmails({ BOARD_HIDDEN_EMAILS: ' A@x.mn, b@Y.mn ,' });
    expect([...off]).toEqual(['a@x.mn', 'b@y.mn']);
    expect(boardHiddenEmails({}).size).toBe(0);
  });
});
