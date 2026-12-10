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
  Deals are settled with the season layer's own `settleDeal` (tolerance 30, only while 3+ bots remain). FRA's R1 bot
  carries a saw on the LEFT mount only (left/right check).
- `node viewer/check-show.cjs seasons/<id>` → structural check of a show.json against the Show contract.
- Typecheck: `npx tsc --noEmit -p viewer` (covers viewer/src, viewer/fixtures, src/shared).

## Code map (viewer/src)
- `main.ts` — boot + Player: scene navigation, autoplay (reading time from word count + staged reveals; battles run
  to the end, then 2.5 s; a yellow seconds countdown on the Next button while autoplaying), speed 0.5/1/2/4× (stored in localStorage, wrapped), keyboard (space, ←, →, Esc),
  `#scene-N` hashes (1-based), running-order drawer, progress dots, auto-scroll of long scenes while autoplaying,
  prefetch of the next replay.
- `scenes.ts` — one renderer per Scene type (season intro with a five-tile format explainer, round intro + venue
  draft, workshop + auctions, battle intro with arena preview, pit, diplomacy, battle, battle results, round
  results, finale). Principals' statements / reflections lead their cards (`leadQuote`, type steps down for long
  text). Pit: six cards on one 1280×720 screen (no scene header; the top bar names it): quote, blueprint, key
  stats, +/− change chips parsed from `changes`, wear (damaged parts only, worst first, 3 rows), lineage strip of
  earlier distinct builds from earlier pit scenes (`lineage()`; reused as each team's evolution in the finale).
  `dealsFor()` hands the battle its accepted deals (diplomacy scene) with settled copies (results scene).
- `battle.ts` — canvas battle renderer + HUD. Camera: eases towards the live bots' bounding box, then a hard
  containment step keeps every live bot in frame (2.2 m margin); only KOs (strong) and hits ≥ 45 (light, ≤ 1 per
  8 s) push in briefly. 3·2·1·FIGHT count-in when play starts at 0:00. Team panels list live deals.
- `livedeals.ts` — `DealTracker`: per-team HUD lines (pact + bond, paid to hit X with damage progress, paying X to
  be spared with hits-vs-tolerance, bounties) and lower-thirds (BETRAYAL, DEAL DONE, DEAL OFF, DEAL KEPT, PACT KEPT,
  CONTRACT FULFILLED/VOID). Uses `src/season/deals.ts` (`hitsFromEvents`, `crowdEndTime`, `pairSeries`) and
  `DEFAULT_CONFIG.deals` (tolerance 30, minBots 3); the settled outcome, when present, decides which moment fires.
  Engine truce callouts are suppressed for pairs that have a deal pact (the money callout replaces them).
- `blueprint.ts` — SVG blueprint of a BotBuild (geometry from `src/data/catalog.ts`; engine convention: left =
  local −y, drawn on the left with front up). New parts glow/pulse yellow with a yellow "+ name" callout; damage
  shades are red/pink so they never read as "new". Callouts are laid out in two columns beside the drawing
  (sorted, pushed apart, wrapped to ≤ 3 lines) and squeezed after layout if a fallback font runs wide.
- `charts.ts` — standings-over-time line chart. `flags.ts` — SVG flags. `util.ts` — helpers. `app.css` — all styles.

## Stage status
1. Battle playback on real replays — DONE.
2. Real fixture season — DONE (fake sim and its catalog deleted).
3. App shell / scene player — DONE for every scene type; verified on `_fixture`, `seasons/dry1`, `seasons/dry6`.
4. Polish — done for a first pass: broadcast look (steel, hazard stripes, team-colour panels, lower-thirds),
   telegraphed hazard warnings (pulsing striped outline + warning sign), broadcast camera, phone landscape
   (844×390) checked for battle, pit, results, diplomacy, season intro. No webfont needed (Google Fonts link removed).

5. Round 2 (coordinator items 0–6) — left/right re-verified, quotes lead, pit fits one screen with chips and
   lineage, live deals in the HUD with lower-thirds, camera containment, intro explainer, autoplay countdown,
   count-in card. Not done: sound effects (optional item).

## Verified (how)
- Round 2: fixture FRA bot with a saw on the left mount only: battle frame (heading −2.19 rad, zoomed on FRA)
  shows the saw on the bot's left; the pit blueprint shows it on the left. Pit fit measured with Playwright
  (stage scrollHeight == clientHeight at 1280×720) for every pit scene of `_fixture`, `vw2` and `dry6`.
  Camera: played `vw2` R2B1 at 2× and sampled 128 frames: 0 frames with a live bot off-canvas outside a KO/big-hit
  push-in (16 during KO push-ins). Deal moments printed for every battle (scratch script) agree with the settled
  notes (e.g. fixture R1B1 betrayal 15.1 s vs "at 15 s"; dry6 R6B3 two betrayals). All scenes of `_fixture` (28),
  `vw2` (41), `dry6` (110), `reh1` (5) visited with no console errors.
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
- Left/right: fixed at the source (engine 'left' = local −y). Replays recorded before that change (dry1, dry6 and
  any season older than the fix) still carry the old geometry, so their left/right mounts appear mirrored in battle.
- Live deal rules come from `DEFAULT_CONFIG.deals`; a season run with other values would need them in the show.
- Pit blueprint labels are small at 1280×720 (six cards per screen); the chips carry the change list at full size.
  Phone landscape scrolls the pit (two columns).
- Replay weapon `aux` is the aim relative to the bot (all weapons), not "beam length" as the type comment says.
- Season layer (dry1/dry6): `round_intro.challenge.winner` is already filled in (a spoiler; the viewer ignores it
  there); workshop `basecamp` has a `sim_lab` key missing from `Show.basecamp` (shown only when level > 0).
- Blueprint geometry/kind come from the bundled catalog (fallback: show.parts); a renamed chassis id would draw as
  a generic box.
- Battle frames: frame 0 is at t≈0.017 and the rest at multiples of dt; the renderer locates frames by timestamp.
- `seasons/_fixture/` is gitignored (regenerate with make-fixture); `viewer/dist/` is gitignored.
- Next ideas: sound (after a click, behind a mute toggle defaulting off), a per-team spotlight mode for the pit;
  battle-intro notes are briefing-style text (first 3 shown).
