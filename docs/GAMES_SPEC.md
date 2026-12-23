# MCSTechNight Show · Season 5: Games feature spec

Build this feature **step by step** (section 12). Finish, test and show each step before starting the next. Use the `new-year-city-app` skill for all visual work: games must match the MCSTechNight Show look (midnight blue, walnut wood, lit-sign headings, curtain transitions).

If anything in this spec conflicts with the existing code, or a decision is unclear, ask before guessing.

---

## 1. Overview

- Runs **14–24 December 2026** for about **170 employees**.
- Each day has one game:
  - **Even days** (14, 16, 18, 20, 22, 24): trivia about the company.
  - **Odd days** (15, 17, 19, 21, 23): a mini game.
- Players earn points from **daily login** and from **that day's game**.
- One **public leaderboard**, always visible, updated live.
- **50 cash prizes** (1,000,000₮ total). 4 organisers are excluded from prizes.
- Timezone everywhere: **Asia/Ulaanbaatar (UTC+8)**. A "day" is 00:00–23:59 Ulaanbaatar time.
- **Opening hours: each day's game opens at 12:00 and closes at 23:59:59** (section 10). Daily login points still count from 00:00.
- **Final close: 24 December 2026, 17:00.** The last day is open 10:00–17:00; after that nobody can start a game. The leaderboard shows "Эцсийн дүн" (final results). The party starts 18:00.

### Schedule

| Date | Weekday | Game | Content source |
|---|---|---|---|
| 12-14 | Mon | Trivia | content/trivia.json |
| 12-15 | Tue | Цасан гүйлт (Snow run) | generated |
| 12-16 | Wed | Trivia | content/trivia.json |
| 12-17 | Thu | Машиныг гарга (Unblock the car) | generated |
| 12-18 | Fri | Trivia | content/trivia.json |
| 12-19 | Sat | Цасан хүн цохих (Whack a snowman) | generated |
| 12-20 | Sun | Trivia | content/trivia.json |
| 12-21 | Mon | Завь ба бодлого (Boat race) | generated |
| 12-22 | Tue | Trivia | content/trivia.json |
| 12-23 | Wed | Christmas Pairs (Memory match) | generated |
| 12-24 | Thu | Trivia finale (closes 17:00) | content/trivia.json |

Keep the schedule in one config file (`config/schedule.ts`; in this repo `new-year-backend/src/games/config/schedule.ts`) so mini games can be swapped between days after testing.

> Schedule change (Dec 2026): Memory match and Spot the difference were removed and replaced by Unblock the car (12-17) and Connect the lines (12-21). Connections moved to 12-23. Later, Connect the lines was replaced by the boat race on 12-21, renamed Завь ба бодлого. On 11 Dec, Snow Dominoes (12-15) was replaced by Цасан гүйлт and Word guess (12-19) by Цасан хүн цохих; their code, content and sections were removed. On 17 Dec, Connections was replaced by Christmas Pairs (Memory match); the Connections code stays, off the schedule. The live dates are in `schedule.ts` (15–24 Dec, Christmas Pairs on 24 Dec). This table overrides all earlier dates.

---

## 2. Language

- **All player-facing text is in Mongolian (Cyrillic)**: UI, buttons, rules, results, errors, leaderboard.
- Keep every UI string in one file (`locales/mn.ts`). No hard-coded strings in components.
- Every mini game has a **Mongolian how-to-play screen** before it starts (section 8), with a short animated example where useful.
- Code, comments and database names stay in English.
- Numbers: `1,000,000₮` format, points as `1,240 оноо`.

---

## 3. Tech and backend

The app currently has no backend. Add **Supabase** (Postgres + Auth + Realtime). Assume Next.js App Router (the app runs on localhost:3000). If the project is not Next.js, tell me and adapt.

- All game logic that decides points runs **on the server** (Next.js route handlers or server actions) using the Supabase service-role key, which must **never** reach the browser.
- The browser uses the anon key only for login, reading the leaderboard and Realtime.
- Environment variables in `.env.local` (never committed): Supabase URL, anon key, service-role key, Microsoft tenant ID, DEV_MODE.

---

## 4. Login: company Outlook (Microsoft Entra ID)

- Use Supabase Auth's **Azure (Microsoft) provider**, restricted to **our company tenant** (single-tenant URL), so only company Outlook accounts can sign in.
- On the server, also check the email domain against an allowed list (env `ALLOWED_EMAIL_DOMAINS`).
- On first login, create a `profiles` row from the Microsoft name and email. Players can't change their name (prevents impersonation on the leaderboard).
- Write `docs/entra-setup.md`: step-by-step instructions (in English) for our IT admin to register the app in Microsoft Entra (redirect URI, client ID, secret, tenant ID).
- Login screen in the show style: curtain, lit title "MCSTechNight Show · Season 5", button "Outlook-оор нэвтрэх".

---

## 5. Data model

```
profiles        id (auth uid), email, display_name, department (nullable),
                is_organizer bool default false, is_test bool default false,
                disqualified bool default false, created_at
daily_logins    user_id, day (date), points (10), created_at
                UNIQUE (user_id, day)
attempts        id, user_id, day, game_type, status (started|finished|expired),
                started_at, finished_at, score, duration_ms, details jsonb
                UNIQUE (user_id, day)   -- one attempt per day, enforced by DB
trivia_questions id, day, position (1–3), question, options jsonb (4), answer_index
trivia_answers  attempt_id, position, chosen_index, correct bool,
                shown_at, answered_at, points
puzzles         day, game_type, seed, data jsonb, solution jsonb  -- server only
```

- Row Level Security on every table. Players can read only their own rows. `trivia_questions` and `puzzles` are **never** readable from the browser.
- Leaderboard comes from a database view or RPC that returns only display_name, department, points, rank and prize. Never return emails.
- Seed script `scripts/seed-content.ts` loads `content/*.json` into the database. Running it again updates the content without duplicates.

---

## 6. Points

Every game day is worth up to **1,000 points**, so trivia days and mini-game days count equally.

| Source | Points |
|---|---|
| Daily login (first visit each day, until 24th 17:00) | 10 per day, max 110 |
| Trivia, per question (3 questions) | 200 if correct + up to 133 speed bonus (a perfect day = 999) |
| Mini game | 600 for finishing + up to 400 bonus (rules per game) |

- **Trivia speed bonus:** `133 × (seconds left ÷ 20)`, rounded. A wrong or timed-out answer gets 0. With only 3 questions, many players will tie on correct answers, so the speed bonus and the time tie-break matter more.
- **Ties:** lower total `duration_ms` across all finished games ranks higher. If still tied, the earlier `finished_at` of the last game ranks higher.
- Points and time are **calculated only on the server**, from server timestamps.

---

## 7. Trivia

- **3 questions per trivia day**, 4 options each, **20 seconds** per question.
- Flow:
  1. "Тоглож эхлэх" creates the attempt.
  2. The server sends **one question at a time**, without the answer.
  3. The player answers, or time runs out.
  4. The server checks the answer and returns whether it was correct and the right answer.
  5. Next question.
- Leaving or refreshing doesn't reset anything. The current question's timer keeps running on the server; an unanswered question counts as timed out. The player can resume from the next question.
- Results screen: correct count (x/3), points, rank change, applause banner "Гайхалтай!" for 3/3 correct.
- Segment title: "Өнөөдрийн асуулт" (Tonight's Question).
- Content file format (`content/trivia.json`):

```json
[
  {
    "day": "2026-12-14",
    "position": 1,
    "question": "Манай компани хэдэн онд байгуулагдсан бэ?",
    "options": ["2019", "2020", "2021", "2022"],
    "answer_index": 2
  }
]
```

- Shuffle the option order per player on the server, still checking against the correct option.

---

## 8. Mini games

Every mini game needs:
- A Mongolian how-to-play screen ("Хэрхэн тоглох вэ?") with 3–4 short rules and a visual example.
- A "Ойлголоо, эхлэх" button. The timer starts on the server only when this is pressed.
- The same puzzle for everyone that day, built from that day's seed.
- A client that sends the player's moves or final solution. The **server verifies** that it's valid and measures the time.
- A server-side minimum plausible time (e.g. under 5 seconds = rejected) to block scripted submissions.
- Touch-friendly controls (44px+ targets) that work one-handed on a phone.

### 8.1 Цасан гүйлт (Snow run), Dec 15
- An endless runner in the spirit of the offline-browser dino game, with **original** pixel art: a kid in a red coat and blue hat runs across the snow. Obstacles: snowmen, gifts, fir trees, ice blocks; drones from 700 m (high ones to duck under, low ones to jump).
- Controls: tap the field or **▲** = jump, holding it jumps higher; **▼** or a swipe down = duck (in the air: drop fast). Keyboard: space/↑ and ↓.
- Speed rises from 7.2 to 19.8 m/s; day and night swap every 700 m (looks only). The run ends at the first hit, or at the 2000 m finish.
- **3 runs, the best counts.** Points = min(1000, round(1000 × √(metres ÷ 2000))): 500 m = 500, 1000 m = 707, the 2000 m finish = 1000. The curve makes a good run worth about as much as a good day in the other games (a straight 2 m = 1 point gave a strong 800 m run only 400). A tap jumps about 1.2 m, a held jump about 2.4 m. The best run so far is kept on the attempt after each run, so leaving early keeps it.
- **Server-authoritative:** the course comes from the server's daily seed (`snowrun:<day>`, same for everyone). The browser runs the shared simulation (`snowrun-sim.ts`, integer maths only, fixed 60 fps step) and records each jump/duck press and release with its frame. At the end of a run it sends the inputs and its distance; the server replays the inputs and counts **its own** distance. A different claimed distance is flagged (`mismatch`) and the replay counts; a run longer than the time since it started counts 0 m (`too-fast`).
- Each run's start is sent to the server; starting the same run twice (a reload mid-run) counts it as 0 m, so a reload is never an extra try.
- Pauses itself when the app goes to the background (inputs held are released).
- DEV "show answer": a bot plays (`snowrun-bot.ts`); tests can set per-run distances.

### 8.2 Машиныг гарга (Unblock the car), Dec 17
- 6×6 parking grid with an exit on the right side of row 3.
- Cars (2 long) and buses (3 long) slide only along their direction: horizontal ones left/right, vertical ones up/down. Drag to slide.
- Goal: slide the red car out through the exit. The red car is ours; every vehicle is drawn in our top-down voxel style (midnight-blue asphalt, walnut frame, gold-glow exit).
- A move is one vehicle let go in a different cell (one drag, any distance). Every move counts, also two in a row of the same vehicle, so the counter only ever goes up; the server counts the same way.
- On screen: a move counter with the shortest move count ("Хамгийн цөөн: N"), a timer, and a "Дахин эхлэх" (restart) button that resets the board and the counter but not the timer.
- The generator builds the day's puzzle from the seed with a known shortest solution of 15 moves (breadth-first search over every reachable board), 3–4 buses, and at least 3 vehicles between the red car and the exit. The server stores the shortest length (sent to the browser) and one shortest path (never sent, except the DEV "show answer" toggle).
- Every drag is local and instant: the browser keeps the move log and sends it once the red car is out; the server replays every move (direction, bounds, no driving through vehicles), checks the red car is out and counts the moves.
- Minimum plausible time: 10 seconds.
- Score: 600 for solving + bonus 400 if moves ≤ shortest, 5 less for each extra move (never below 0). Time only breaks ties.
- Mongolian rules: "Машинуудыг зөвхөн чиглэлийн дагуу гулсуулна. Улаан машиныг гарц руу гарга."

### 8.3 Цасан хүн цохих (Whack a snowman), Dec 19
- 3×3 snow mounds (each tap target at least 96 px); snowmen pop up from behind them for a **30 s** round. Original art: snowman, golden snowman, gift box.
- Snowman **+1**, golden snowman **+3** (1 in 12 pop-ups), gift box **−2** (gifts only from 10 s on). Pop-ups come faster and stay up shorter as the round goes on; from halfway two can come at once.
- Tapping an empty mound jams **that mound** for 0.3 s (taps on it don't count meanwhile); the other mounds still work.
- **One round a day.** Points = round(1000 × earned ÷ the most possible), never below 0; the most possible is every snowman and golden one, no gift.
- **Server-authoritative:** the pop-ups come from the server's daily seed (`whack:<day>`, same for everyone). The browser plays each tap at once with the shared rules (`whack-rules.ts`) and records it as [ms into the round, mound]. At 30 s it sends the taps and its count; the server replays the taps and counts **its own** score. A different claim is flagged (`mismatch`, the replay counts); a round sent sooner than 30 s after its start counts 0 (`too-fast`).
- Taps that don't count: under **80 ms** after a pop-up (no one reacts that fast), and past **12 taps in any second**.
- The round's start is sent to the server; a reload mid-round ends the round at 0 (`abandoned`), since there is only one.
- Pauses itself when the app goes to the background; a pause button too. The clock stops while paused.
- How-to (verbatim): "Цасан хүн гарч ирмэгц дарж цохино. 30 секунд." · "Алтан цасан хүн +3 оноо." · "Бэлгийн хайрцгийг бүү цохь, −2 оноо." · "Хоосон цасыг дарвал түр гацна. Зөвхөн цасан хүнийг онилоорой."
- DEV "show answer": a bot taps every snowman (scores 1000).

### 8.4 Завь ба бодлого (Boat race), Dec 21
- Single player, one run. A port of the organisers' big-screen boat game (`new-year-user/references/zavi_uraldaan.html`) at `/games/boat`: the snowy night lake, mountains, aurora, stars, falling snow, lane buoys, the boat with rowers, question and answer gates, splashes, confetti, fireworks and sounds.
- No avatar pick: one fixed rower, **Өвлийн өвгөн** (red coat, santa hat), rows from the centre seat with both oars; the player's display name is shown under the boat. The how-to's «Ойлголоо, эхлэх» starts the race directly.
- Controls: two big round buttons in the bottom corners (◀ / ▶, at least 96px, inside the safe area). Hold one to steer that way, hold both to go straight. Desktop keys: A / ← and L / →. Light haptics on Android for gate hits.
- 7 mental-math questions, harder each time (levels 0–6: addition, subtraction, multiplication, division, percent, a × b − c, (a + b) × c). They come from the day's seed, so everyone gets the same 7 in the same order.
- Answer positions: the lane of each correct answer is drawn from a seeded, shuffled deck holding 3 cards per lane, and the 3 wrong answers fill the other lanes in a seeded Fisher–Yates order. Over many days each lane is correct 25% of the time, and no lane holds more than 3 of a day's 7 correct answers.
- Passing a question gate shows the question and 4 answers (A–D, one per lane). Pass the answer gate in the correct lane. A wrong lane ends the run (crash animation, then the correct answer). The run also ends after all 7.
- Speed: "Дунд" (5.6 units/s), +0.5 after each correct gate.
- If the app goes to the background, the run pauses and shows "Үргэлжлүүлэх" when the player comes back. No other pause.
- Score: each correct gate 100 + up to 40 aim bonus (40 × (1 − |offset from lane centre| ÷ 0.5)); +20 for finishing all 7. Maximum 7 × 140 + 20 = 1,000. A crash keeps the points earned so far. Time only breaks ties.
- Time (the tie-breaker): active race time only, measured on the server between accepted gates. Each gap counts at most the time the boat needs to row it plus 1.5 s for the network, so a pause, time in the background or a reload adds nothing. The 6-second minimum is still checked on the wall clock.
- Fair play:
  - The browser never receives a correct lane before it has chosen. Puzzle data holds only the race physics; the questions are revealed one at a time when the server accepts the question gate.
  - At the answer gate the browser sends only `{ lane, offset }`. The server decides correct or wrong and the points; a claimed result or bonus is ignored. |offset| over 0.5, or a lane outside 0–3, is rejected.
  - The server times each gate against the boat speed (countdown 3 s; first question gate 21.4 units away; answer gate 39.4 units after its question gate; next question gate 25.4 units after a correct answer gate). A gate more than 400 ms sooner than the boat can row is answered `early` with a wait time and must be sent again.
  - One attempt per day. A reload between gates continues from the next question gate. A reload after a question has been shown counts that gate as wrong, which ends the run.
- Minimum plausible time: 6 seconds (the first question gate alone takes 6.8 s).
- Mongolian rules:
  1. "◀ ба ▶ товчийг дарж завиа жолоодно. Хоёуланг нь дарвал шулуун явна."
  2. "Асуултын хаалгыг өнгөрмөгц 4 хариулт гарч ирнэ."
  3. "Зөв хариултын хаалгаар гараарай. Буруу хаалга бол уралдаан дуусна."
  4. "Зөв хаалга бүр 100 оноо. Яг голоор нь гарвал +40 хүртэл бонус. 7 асуулт."

### 8.5 Холбоос (Connections), off the schedule
- 16 company-related words. Find 4 hidden groups of 4.
- Up to 4 mistakes. The 4th mistake ends the game: 600 × (groups found ÷ 4), no bonus.
- If solved: 600 + 100 per unused mistake (max 400).
- Content file `content/connections.json`:

```json
{
  "day": "2026-12-23",
  "groups": [
    { "title": "Манай хэлтсүүд", "words": ["...", "...", "...", "..."], "level": 1 }
  ]
}
```

### 8.6 Christmas Pairs (Memory match), last day
- 20 cards face down (5 columns × 4 rows), 10 pairs of voxel icons. The whole board shows on a phone without scrolling. Flip two: a pair stays open, a miss turns back after about a second.
- Each player gets their own layout, from a seed with the day and their id, so a screenshot of a finished board helps nobody else. It stays on the server; each flip is a move that reveals one card only.
- **One minute per player**, from the start (a reload doesn't stop the clock). When it runs out, the pairs found so far count: 60 points each.
- Two flipped cards = 1 move. Score: 600 for all pairs + bonus 400 at 10 moves, falling linearly to 0 at 40. Time only breaks ties; running out counts as the full minute.
- Minimum plausible time: 5 seconds.

---

## 9. Leaderboard ("Онооны самбар")

- Always visible to everyone, updated live with Supabase Realtime.
- Columns in Mongolian: **Байр, Нэр, Оноо, Шагнал**.
- The top 50 prize places are highlighted, with the prize amount per row:

| Байр | Ялагч | Нэг хүний шагнал |
|---|---|---|
| 1 | 1 | 100,000₮ |
| 2 | 1 | 90,000₮ |
| 3 | 1 | 70,000₮ |
| 4–5 | 2 | 45,000₮ |
| 6–10 | 5 | 30,000₮ |
| 11–20 | 10 | 20,000₮ |
| 21–50 | 30 | 10,000₮ |
| **Нийт** | **50** | **1,000,000₮** |

- Put prize amounts in `config/prizes.ts`, not inside components.
- Gold, silver and bronze styling for ranks 1–3, a lit-sign frame for the top 3 and a clear line after rank 50 ("Шагналын шугам").
- The player's own row is always pinned at the bottom, showing their rank, points and points needed to reach rank 50.
- **Organisers** (`is_organizer = true`, 4 people): shown on the leaderboard with a "Зохион байгуулагч" badge, with **no rank number and no prize**. They're skipped when counting prize ranks, so the 50 prizes always go to 50 non-organisers.
- `is_test` and `disqualified` users are hidden from the public leaderboard.
- After 24 Dec 17:00: the title changes to "Эцсийн дүн". A game started before 17:00 can still finish (up to 10 minutes), so the board takes its last points by 17:10 and is frozen from then on. The organiser winners list counts as final from 17:10.

---

## 10. Time and day engine

- One server function `getGameDay()` returns the current Ulaanbaatar date and state:
  - before 14 Dec: "Удахгүй" countdown
  - 14–24 Dec: active day
  - 24 Dec 17:00 and after: closed
- The browser never decides the day; it asks the server.
- **Opening hours, enforced on the server** (`hoursFor()` in `day-engine.ts`):
  - every game day: a game can be started from **12:00 to 23:59:59**; 24 Dec: **10:00 to 16:59:59**
  - before 12:00 the game card shows "12:00-д нээгдэнэ" with a countdown; at 12:00 it opens by itself
  - a game started before closing can be finished: answers and moves are accepted until **10 minutes after its start** (`MAX_PLAY_MS`), even past midnight; nobody can start one after closing
  - a game left open past that limit is closed as expired (its day counts as played)
  - daily login points are not affected: they count from 00:00
- Home screen shows today's game card, a 11-day calendar strip (played, missed, today, locked) and the player's points.

---

## 11. Developer mode (local testing)

Enabled only when `DEV_MODE=true` **and** the app is not running in production. It must be impossible to enable in production.

- A floating "DEV" panel with:
  - a **day picker** (13–25 Dec plus a time field) that overrides `getGameDay()` for the current session, to test every day, the 11:59 / 12:00 opening, 23:59, the 17:00 close and "before start"
  - **switch test user**: 5 seeded test accounts, so you can play without Microsoft login locally
  - **reset my attempt** for the selected day
  - **fill leaderboard**: 170 fake players with realistic Mongolian names and scores, to test ranks, ties and organiser badges
  - **show answer** toggle for trivia and puzzles, to check content quickly
- `npm run seed:dev` seeds test users and sample content: 3 sample Mongolian trivia questions per trivia day, a sample Connections set and a sample word.

---

## 12. Build order (one step at a time)

1. **Supabase setup:** schema, RLS, seed script, `.env.local.example`, `docs/entra-setup.md`.
2. **Microsoft login:** profiles, domain check, login screen.
3. **Day engine + developer mode:** day picker, test users.
4. **Daily login points + leaderboard:** realtime, prize table, organiser badges, pinned own row, final freeze.
5. **Trivia:** full server flow, results screen.
6. **Mini games**, one per step, each with its Mongolian how-to-play screen: 6a Цасан гүйлт · 6b Unblock the car · 6c Цасан хүн цохих · 6d Boat race · 6e Connections.
7. **Admin page** (organisers only): see all players and attempts, disqualify a player, export winners to CSV (rank, name, email, prize).
8. **Hardening:**
   - unit tests for scoring, tie-breaks, prize ranks with organisers skipped, and puzzle uniqueness
   - Playwright tests that play every day in developer mode
   - a 170-player load test of the leaderboard
   - a check that no answers or solutions appear in browser network responses before they're answered

After each step: screenshot the new screens at 390×844, check the console, run the tests, and list what changed.

---

## 13. Content the organisers will provide

- `content/trivia.json`: 18 questions (6 days × 3), in Mongolian
- `content/connections.json`: 4 groups × 4 words
- The organisers' 4 email addresses (to set `is_organizer`)

Until these exist, use the sample content from `seed:dev`, and label it clearly in the UI as sample content in developer mode.
