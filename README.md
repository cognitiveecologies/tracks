# Tracks

A private evening journal for noticing how your mind works across the month. You name
three "magics", the distinct ways your mind is at its best (seeing structure, reading
people, finding a route through something unclear, or whatever yours are). Each
evening you talk or type through your day. Claude turns that into a timeline of what
you did, a 0–10 reading of how available each magic felt, and the moments one of
them was clearly at work. You check it, fix it and save it. Over weeks, Tracks lines
those readings up against your menstrual cycle, so you can see whether your
strengths have a weather of their own.

It runs locally: an Express server with a SQLite file on your computer, and a React
client. Nothing is shared or synced anywhere.

![Trailhead: where you are in the cycle, tonight's talk-through, and the last week of readings](docs/screenshots/trailhead.png)

## Features

- **The Fire.** The evening talk-through. Type it, or dictate it with an optional
  Deepgram key. Claude proposes the day's blocks of time, a reading per magic and
  any skill sightings, each with the words they came from. Nothing is saved until
  you've reviewed it.
- **Trail.** Every day you've recorded, newest first, with its readings and time.
- **Magic Weather.** Each magic plotted by cycle day, averaged across cycles, with
  the spread between cycles and an optional overlay of textbook hormone curves for
  orientation. Switch between how strong it felt and how much time you spent using it.
- **Field Guide.** The skills under each magic. A new one starts as *proposed* and
  you confirm it once it keeps turning up, or fold it into one it duplicates.
- **Domains.** After a week of saved days, Claude suggests grouping your activity labels
  ("Report writing", "Walk", "Client calls") into life domains, which you edit and apply.
- **Cycle starts** added by hand, or imported from a CSV that an iPhone Shortcut can
  export from Apple Health (with automatic pick-up from a folder if you want it).
- **Daily backups** of the database, kept for 30 days.

| Magic Weather | Field Guide |
|---|---|
| ![Magic Weather: three lines across the cycle with phase bands](docs/screenshots/weather.png) | ![Field Guide: each magic with its confirmed skills and the quotes that showed them](docs/screenshots/field-guide.png) |

![Trail: recent days with a bar per magic](docs/screenshots/trail.png)

## How it works

- **Claude reads, you decide.** `server/analysis.ts` builds the prompt from your
  magics, the skills found so far and your domains, and asks for strict JSON. It is
  told not to interpret your cycle or hormones, and it never sees which phase you're
  in, so a reading can't be nudged by what it expects. A reading is `null` when you
  said nothing that bears on that magic, because a made-up number would distort the chart.
- **Plain calendar days.** `shared/dates.ts` works in local `YYYY-MM-DD` days, never
  UTC instants, because an evening talk-through can happen after UTC midnight.
- **Cycle placement.** `shared/cycle.ts` places each day in its cycle from the
  recorded period starts and stretches cycles to your average length so they can be
  averaged on one chart.
- **Storage.** Node's built-in `node:sqlite` (no native build step), WAL mode and full
  sync, so a saved day is on disk before the request returns. A saved day replaces
  that day's blocks, readings and sightings in one transaction; skills persist.
- **Cycle import** (`server/store/healthImport.ts`). One line per bleeding day
  (`2026-10-28,Medium`). Runs of days become period starts; a start you entered by hand
  always wins over an imported one. Folder watching is off unless `TRACKS_HEALTH_DIR` is set.

## Run it

Needs Node 24 or newer.

```bash
npm install
cp .env.example .env    # optional; every setting has a default
npm run seed            # about eleven weeks of invented days in ./data
npm run dev
```

Then open http://localhost:6473. `npm run dev` runs the API (port 6478) and the Vite
client (port 6473) together. `npm start` builds the client and serves everything from
the API port.

The journal lives in `./data/tracks.db` unless `TRACKS_HOME` says otherwise. The seed
refuses to touch a database that already has magics; to start fresh, delete `./data`
and open the app, which walks you through naming your three magics.

## Claude

Reading a day and suggesting domains use the
[Claude Agent SDK](https://docs.claude.com/en/api/agent-sdk/overview), which needs
**Claude Code installed and signed in** on the same computer: run `claude` once and
sign in. The app deliberately strips `ANTHROPIC_API_KEY` from the Claude subprocess
so it always uses that subscription and never bills per token. Settings shows the
result of the last call. Everything else (the charts, the trail, the field guide,
cycle import) works without Claude.

Dictation is separate and optional: set `DEEPGRAM_API_KEY` in `.env`. The browser
gets a short-lived token and streams audio to Deepgram directly.

## Tests

```bash
npm run typecheck
npm test
```

Vitest covers cycle placement, the weather averaging, the review shape, the day
store and its transactions, domains, the palette, backups, the cycle import and the
folder watcher (including a stuck permission prompt and the off state).

## License

MIT. See [LICENSE](LICENSE).
