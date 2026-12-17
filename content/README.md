# Game content

Organisers put the real files here (GAMES_SPEC §13). `sample/` holds placeholder content
for local testing; it never overwrites a day that has real content.

| File | Format |
|---|---|
| `trivia.json` | Array of `{ day, position (1–3), question, options[4], answer_index (0–3) }`, 3 per trivia day |
| `connections.json` | `{ day, groups: [{ title, words[4], level (1–4) }] × 4 }` |

Days must match `src/games/config/schedule.ts` (Connections is off the schedule now, so its file is skipped). Цасан гүйлт (snow run), Цасан хүн цохих,
Unblock the car, the boat race and Christmas Pairs need no file: the server generates them from the day's seed.

```
npm run seed:content -- --check    # validate only, writes nothing
npm run seed:content               # load the real files into MongoDB
npm run seed:content:sample        # load sample/ (skips days with real content)
```

Running the seed again updates the content in place, with no duplicates.
