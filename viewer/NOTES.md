# Viewer notes (work in progress — kept current at the end of every stage)

## Build / run
- `npm run viewer:build` → `viewer/dist/` (keeps an existing `dist/season/`, else copies `seasons/_fixture`).
- `node viewer/build.mjs --season seasons/<id>` → copies that season's `show.json` + `replays/` to `viewer/dist/season/`.
- `node viewer/build.mjs --replay tmp/r.json [--replay …]` → wraps raw engine replays in a minimal show (battle check).
- `npm run viewer:serve` → http://localhost:4173/ (static server for `viewer/dist`).
- `npx tsx viewer/fixtures/make-fixture.ts` → regenerates `seasons/_fixture/` from REAL battles (2 rounds × 2 battles) with
  fabricated season scenes (deals of every kind/outcome, auctions, venue draft, a betrayed KOR→FRA pact).
- Typecheck: `npx tsc --noEmit -p viewer`.

## Stage status
1. Battle playback on real replays — DONE (see verification below).
2. Real fixture season — DONE (`viewer/fixtures/make-fixture.ts`; fake sim deleted).
3. App shell / scene player — in progress.
4. Polish — not started.

## Verified (how)
- Stage 1: 4 real replays (`src/cli/battle.ts`, seeds 3/11/7/5, venues assembly_line/refinery/power_station) wrapped with
  `--replay`, screenshots via Playwright (scratch script) at 1280×720: bots/plates/weapons oriented with the heading
  (hammer bot at angle 1.34 rad: front plate and hammer face +y), laser beam from the turret, tether beam, saw slots on,
  conveyors, turntable, pits with hazard stripes, crusher warn, sudden-death ring + red outside + clock label,
  KO lower-third + kill feed + slow-mo zoom, team panels with hull/energy/heat/pips/rule label. No console errors.

## Known problems / notes
- Engine convention: bot-local +y is called "left" but with y-down screen coords a +y mount appears on the bot's RIGHT
  as seen on screen. The battle view draws the true geometry; the pit blueprint labels by the engine names.
- Replay weapon `aux` is the weapon aim relative to the bot (all weapons), not "beam length" as the type comment says.
