# Viewer notes (kept current at the end of every stage)

## Build / run
- `npm run viewer:build` → `viewer/dist/` (keeps an existing `dist/season/`, else copies `seasons/_fixture`).
- `node viewer/build.mjs --season seasons/<id>` → bundles and copies that season's `show.json` + `replays/` to
  `viewer/dist/season/`: `viewer/dist` is then a self-contained static site (index.html, app.js, app.css, season/).
- `node viewer/build.mjs --replay tmp/r.json [--replay …]` → wraps raw engine replays in a minimal show (battle check).
- `npm run viewer:serve` → http://localhost:4173/ (tiny static server for `viewer/dist`).
- `npx tsx viewer/fixtures/make-fixture.ts` → regenerates `seasons/_fixture/` from REAL battles (2 rounds × 2 battles,
  archetype bots, generated arenas) with fabricated season scenes: deals of every kind and outcome (paid, refunded,
  honoured, broken, declined, void), auctions with bids, a venue draft, a KOR→FRA pact that the engine really betrays.
- `node viewer/check-show.cjs seasons/<id>` → structural check of a show.json against the Show contract.
- Typecheck: `npx tsc --noEmit -p viewer` (covers viewer/src, viewer/fixtures, src/shared).

## Code map (viewer/src)
- `main.ts` — boot + Player: scene navigation, autoplay (reading time from word count + staged reveals; battles run
  to the end, then 2.5 s), speed 0.5/1/2/4× (stored in localStorage, wrapped), keyboard (space, ←, →, Esc),
  `#scene-N` hashes (1-based), running-order drawer, progress dots, auto-scroll of long scenes while autoplaying,
  prefetch of the next replay.
- `scenes.ts` — one renderer per Scene type (season intro, round intro + venue draft, workshop + auctions,
  battle intro with arena preview, pit with blueprints, diplomacy, battle, battle results, round results, finale).
- `battle.ts` — canvas battle renderer + HUD (camera that frames the live bots, KO slow-mo zoom, effects).
- `blueprint.ts` — SVG blueprint of a BotBuild (geometry from `src/data/catalog.ts`), new parts highlighted
  (diffed against the team's previous pit card in the show).
- `charts.ts` — standings-over-time line chart. `flags.ts` — SVG flags. `util.ts` — helpers. `app.css` — all styles.

## Stage status
1. Battle playback on real replays — DONE.
2. Real fixture season — DONE (fake sim and its catalog deleted).
3. App shell / scene player — DONE for every scene type; verified on `_fixture`, `seasons/dry1`, `seasons/dry6`.
4. Polish — done for a first pass: broadcast look (steel, hazard stripes, team-colour panels, lower-thirds),
   telegraphed hazard warnings (pulsing striped outline + warning sign), broadcast camera, phone landscape
   (844×390) checked for battle, pit, results, diplomacy, season intro. No webfont needed (Google Fonts link removed).

## Verified (how)
- Stage 1: 4 real replays (battle CLI seeds 3/11/7/5; assembly_line/refinery/power_station), Playwright screenshots
  at 1280×720 (deviceScaleFactor 1): bots/plates/weapons oriented with heading (hammer bot at 1.34 rad: front plate
  and hammer face +y), laser beam from the turret, tether, saw slots, conveyors, turntable, pits, crusher warn,
  shock plates, sudden-death ring + red outside + clock label, KO lower-third + kill feed + slow-mo zoom, team
  panels (hull/energy/heat/pips/rule label). No console errors.
- Stage 3: screenshots of every scene type on `_fixture` and `dry1`; Playwright interaction script: →/← keys,
  hash navigation + hashchange, speed persistence, space toggles autoplay, text scene auto-advances at 4×, battle
  auto-advances after its end (R1B2 at 4×: 10 s), drawer jump, progress-dot jump. Visiting all 110 scenes of
  `dry6` (every replay loaded) produced no console errors.

## Known problems / notes
- Engine convention: bot-local +y is called "left" but with y-down screen coords a +y mount appears on the bot's
  RIGHT as seen on screen. The battle view draws the true geometry; the pit blueprint (front up) puts "left" on
  the left, so a left weapon appears on opposite sides in the two views. Suggest the engine swap the labels.
- Replay weapon `aux` is the aim relative to the bot (all weapons), not "beam length" as the type comment says.
- Season layer (dry1/dry6): `round_intro.challenge.winner` is already filled in (a spoiler; the viewer ignores it
  there); workshop `basecamp` has a `sim_lab` key missing from `Show.basecamp` (shown only when level > 0).
- Blueprint geometry/kind come from the bundled catalog (fallback: show.parts); a renamed chassis id would draw as
  a generic box.
- Battle frames: frame 0 is at t≈0.017 and the rest at multiples of dt; the renderer locates frames by timestamp.
- `seasons/_fixture/` is gitignored (regenerate with make-fixture); `viewer/dist/` is gitignored.
- Next ideas: sound (after a click), truce indicators in the HUD panels, a pre-battle 3-2-1 card, a per-team
  spotlight mode for the pit; battle-intro notes are briefing-style text (first 3 shown).
