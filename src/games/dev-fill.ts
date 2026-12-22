import { LAST_DAY, SCHEDULE } from './config/schedule';
import { seededRandom } from './content';

// DEV "fill leaderboard" (GAMES_SPEC §11): 170 fake players with Mongolian names,
// realistic scores, deliberate ties and 4 organisers. Deterministic per seed.

export const FAKE_PREFIX = 'dev-fake-';

const FIRST = [
  'Батбаяр',
  'Энхжаргал',
  'Түвшинбаяр',
  'Оюунчимэг',
  'Ганболд',
  'Сарангэрэл',
  'Мөнхбат',
  'Номин-Эрдэнэ',
  'Бат-Эрдэнэ',
  'Ариунаа',
  'Тэмүүлэн',
  'Анужин',
  'Билгүүн',
  'Хулан',
  'Төгөлдөр',
  'Солонго',
  'Эрдэнэбат',
  'Наранцэцэг',
  'Отгонбаяр',
  'Уянга',
  'Ганзориг',
  'Мишээл',
  'Даваасүрэн',
  'Цэлмэг',
  'Баясгалан',
  'Золзаяа',
  'Өсөхбаяр',
  'Үүрцайх',
  'Мандах',
  'Гэрэлмаа',
  'Чинбат',
  'Нандин',
  'Пүрэвдорж',
  'Ялалт',
  'Сүхбат',
  'Маралмаа',
];
const INITIAL = 'АБГДЖЗИЛМНОӨПРСТУҮХЦЧШЭЯ';
const DEPARTMENTS = [
  'Хөгжүүлэлт',
  'Дата',
  'Дизайн',
  'Борлуулалт',
  'Санхүү',
  'Хүний нөөц',
  'Маркетинг',
  'Дэмжлэг',
  'Чанар',
  'Үйл ажиллагаа',
];

export function fakeLeaderboard(upToDay: string, count = 170, seed = 'fill') {
  const rand = seededRandom(seed);
  const pick = <T>(list: readonly T[]) =>
    list[Math.floor(rand() * list.length)];
  const days = SCHEDULE.filter((d) => d.day <= upToDay);
  const users: Record<string, unknown>[] = [];
  const logins: Record<string, unknown>[] = [];
  const attempts: Record<string, unknown>[] = [];
  const skill = Array.from({ length: count }, () => 0.35 + rand() * 0.6);

  for (let i = 0; i < count; i++) {
    const id = `${FAKE_PREFIX}${String(i + 1).padStart(3, '0')}`;
    users.push({
      id,
      name: `${pick([...INITIAL])}. ${pick(FIRST)}`,
      email: `${id}@dev.local`,
      department: pick(DEPARTMENTS),
      // 4 organisers spread through the board
      isOrganizer: [7, 42, 99, 150].includes(i),
      isTest: false,
      company: 'TechPack',
      initials: 'ФА',
      color: '#3b4a6b',
      createdAt: new Date(),
    });

    // Players 160–169 copy 150–159 exactly: full ties on points and time
    const twin = i >= count - 10 ? i - 10 : null;
    for (const { day, game } of days) {
      const r = seededRandom(`${seed}:${twin ?? i}:${day}`);
      if (r() > 0.88) continue; // didn't visit that day
      logins.push({ userId: id, day, points: 10, createdAt: dayTime(day, r) });
      if (r() > 0.85) continue; // visited but didn't play
      const s = skill[twin ?? i];
      let score: number;
      if (game === 'trivia') {
        score = [0, 1, 2].reduce(
          (sum) => sum + (r() < s ? 200 + Math.round(133 * r()) : 0),
          0,
        );
      } else {
        score =
          r() < s ? 600 + Math.round(400 * r() * s) : Math.round(600 * r() * s);
      }
      const durationMs = Math.round(
        (game === 'trivia' ? 15 : 120) * 1000 * (0.5 + r() * 2),
      );
      const finishedAt = dayTime(day, r);
      attempts.push({
        userId: id,
        day,
        gameType: game,
        status: 'finished',
        startedAt: new Date(finishedAt.getTime() - durationMs),
        finishedAt,
        score,
        durationMs,
        details: { devFixture: true },
      });
    }
  }
  return { users, logins, attempts };
}

/** A time that day between 08:00 and 22:00 (before 17:00 on the last day). */
function dayTime(day: string, r: () => number) {
  const span = day === LAST_DAY ? 7 * 60 : 14 * 60;
  const minutes = 8 * 60 + Math.floor(r() * span);
  return new Date(Date.parse(`${day}T00:00:00+08:00`) + minutes * 60_000);
}
