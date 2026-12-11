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
- Sponsor draft (`draft` scene): picks revealed one at a time in pick order (1.2 s, then 3 s per pick at 1× on
  autoplay; Next / → reveals the next pick and only leaves the scene after the last — via the generic
  `SceneView.step()` hook in main.ts). Card: pick number, flag, sponsor name, tagline (blurb minus the name and the
  "Free …" sentence, which the card shows itself), free part with a glyph (`partGlyphSvg`), "−20% on <family> all
  season", comment, cash sweetener. Unpicked packages greyed as "Left on the table" once the board is full.
- Sponsors after the draft (`Show.sponsors`): tag on workshop cards, on the pit blueprint (bottom-left), and in the
  finale standings. Workshop purchases are marked "−20% SPONSOR" when bought from the shop or a private offer and
  `familyOf(part)` (src/season/sponsors.ts) equals the sponsor family: the rule the season layer applies (not
  auctions), not a price comparison.
- Diplomacy: transmissions on the left, six compact plans on the right (name, truce tags, first 3 rules; click a
  plan for every rule with its condition). Autoplay dwell = 6 + 4.5 s per message + 2 s per deal + 2.5 s per
  reaction (10–60 s at 1×), at least the staged reveal time + 4 s.
- Battle results: `commentary` is a "FROM THE BOOTH" strip right under the headline (19 px); more than 4 lines or
  ~330 characters clamps to 3 lines with "read all".
- Deal rules for the live tracker: `Show.meta.deals` when present, else `DEFAULT_CONFIG.deals`.
- `battle.ts` — canvas battle renderer + HUD. Damage numbers: one per victim, hits within ~0.4 s merge, a fresh
  number every 1.6 s in a long scrum, bounded rise; laid out after the bots so they stay inside the arena frame and
  on screen and do not overlap each other or the name tags. Camera: eases towards the live bots' bounding box, then a hard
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
6. Round 3 — sponsor draft scene, sponsor tags + discount marks, meta.deals, pit names no longer truncated (badge
   moved onto the blueprint; long names shrink then wrap to two lines), damage numbers, compact diplomacy plans and
   dwell, commentary strip.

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

- Round 3: `vw3` (`season.ts run --id vw3 --seed 31 --rounds 2 --battles 2`, has a real draft scene) and `reh1`:
  tsc, check-show (now knows `draft` and checks `Show.sponsors` against the picks), every scene visited with no
  console errors (also vw2, dry6, _fixture). Draft fits 1280×720 with six picks + two unpicked (measured); autoplay
  at 4×: one pick per 0.75 s, scene left 1.7 s after the last pick; the 7th Next leaves the scene. Every pit of reh1,
  vw3, vw2, dry6 and _fixture fits 1280×720; reh1 diplomacy plans fit (scene with 5 messages: the transmission
  column runs ~20 px past the fold, auto-scrolled on autoplay). reh1 R2B1 0:12 re-checked: the "-525" was KOR's
  number merging every hit of a long scrum with an unbounded rise, so it drifted up and away; now fixed.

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

## Round 4 (CRITIQUE.md) — status at the wrap-up

Done:
- **A. Phones.** Portrait block (`max-width:700px and min-height:501px`): the arena spans the full width, six compact panels go in two rows under it, the scrub bar runs full width, the "Play battle" button fits, and the topbar shows the crumb. Speed buttons and the scene counter stay in the controls. Results tables drop Bot/Fate and switch to short headers so PTS stays. Pit, workshop and draft cards stack, and the booth is stacked. The battle-intro map uses a 3:2 aspect. Landscape uses the existing max-height block.
- **B. Vocabulary.**
  - PROMISE / TRUCE / PAYMENT / PACT appear in the diplomacy subtitle, on each message ("PROMISE · words only" plus a "PLANS:" line saying what the battle plans actually do), on the plan truce tags (→ one-way, ⇄ mutual), in the results ledger ("Truces (battle plans)", plus "Payments & pacts (league escrow)" with `fine`) and in the arena.
  - Arena truces come from `result.pacts`, falling back to plan truces: canvas tags under the names, a dashed tether for mutual truces, and a panel line.
  - Callouts read "TRUCE ENDED / TRUCE BROKEN: X hit Y".
  - Deal HUD lines use words ("has hit BRA for 12 of 30 allowed").
- **C. Why.**
  - `battleWhy()` sentence on battle results and on the winner card; `finaleWhy()` on the finale. reh1 gives the exact target sentence.
  - Score columns are named in words, with a legend and the round multiplier.
  - "BOUNTY / LEADER DOWN" banner in the arena (targets are rank 1–2 from the standings before the battle).
  - `clauses` show as a "sponsor bonus earned" line.
- **D. HUD.** Panels show points banked so far as "≥x" (adds the worst placement still possible for alive bots); the figure is exact once a bot is out. A one-time legend shows for the first 7 s, and a PAUSED badge appears after a pause or scrub.
- **E.** "Play battle" plays the battle only (no global autoplay). Winner card at the end (winner, bot, time, last KO, why). Under autoplay it holds 6 s. 3+ KOs within 6 s play at 0.45× with "SLOW-MO · n KOs IN s" on the clock.
- **H.** Workshop: a "standard kit" row (parts bought by at least half the teams), distinctive buys first ("ONLY THEM"), duplicates grouped, no scene header, auctions below the cards. Six cards fit at 1280×720 on reh1.
- **I.** Battle intro: numbered hazard markers keyed to a legend, AI notes dropped, a "Reading the battle" box, hold 16 s. Pit dwell is content-based (10–28 s); diplomacy dwell is trimmed (cap 45 s + 3 s per deal).
- **J.** Home / End / `?` overlay (also 1–4 for speed, L for the running order) and a `?` button in the controls.
- Smaller: the battle crumb drops its "Round N · Battle M —" prefix; the topbar season title drops the "Iron Summit —" prefix; sponsor `clause` on the draft card.

Partly done:
- **F. Camera.** The view is clamped inside the arena (punch-ins included, with a smaller focus pan), and damage numbers avoid the clock and kill feed. NOT done: decluttering the minor fight when there are two distant clusters.
- **G. Evolution.** The pit drawing has no text now; weapons are listed beside it at 13 px (location at 11 px). Plan diffs show NEW/CHANGED tags plus a dropped list on the diplomacy plans, and a summary line on the pit card. `lesson` shows on pit and workshop cards. Thumbnails are bigger (pit 34 px tall, finale 66 px). Still open: pits with lessons (dry6) overflow 1280×720 and scroll, and vw3 scene 19 is 6 px over.

Verified this round: tsc; reh1 build; no console errors on the screenshot runs. Playwright e2e on reh1 checked:
- Play battle leaves global autoplay off.
- Under autoplay the winner card is up 6.2 s before the cut.
- Home/End and `?`/Esc work.

Screenshots looked at: 1280×720, 390×844 and 844×390 for reh1 (all scene types); 1280×720 for vw3 and dry6 pits.
Not yet re-run: check-show, visitall on vw3/reh1, vw3 phone sizes.
Open question: one e2e check (winner card visible after a local 4× play, without autoplay) read false after 7 s and has not been looked into yet.

## Round 5 (owner: fewer words, symbols, simple results chart)

Done:
- **Icons** (`src/icons.ts`). Inline SVG with a 24-unit viewBox and a currentColor stroke: knife (first KO), skull (KO), out (circle-x), handshake (pact), broken (betrayal), coin (payment), swap (trade), hourglass (loan), tag (sponsor), ballot (council), flame, shield, wrench, bolt, trophy, clock, dmg, peace (truce), league, speech (promise), plan, mic (booth) and more. `iconLegend()` feeds a SYMBOLS list in the `?` overlay. Each icon has a `<title>`, so hovering or a long press gives the word.
- **Results v2.** The damage matrix and the wide placings table are gone. One chart has a row per team in order of how long it lasted: rank, team, fate icon + time, damage bar, skull + KO count, knife for first blood, and points. Tapping a row opens its points breakdown. The side column holds a short booth wrap (with "more"), sponsor bonuses, compact deals (icon · short text · stamp · transfer · "+N league" · fine) and truces. Awards and season standings sit in a `<details>`.
- **Play-by-play.** `battle_results.calls` (read by cast, since it is not in the types yet) shows as a lower-third caption (`.bt-call`, latest call within 4.5 s). It rises above the KO callout, hides behind the winner card, and works on phone. `commentary` remains the results wrap.
- **New data**, all optional and read by name:
  - Sponsor `perk` (cast) is the headline on draft cards, the unpicked strip and sponsor tags. The discount block shows only when a discount exists.
  - `firstBlood`, plus a `first` points component, gives a knife in the chart and HUD panel and a "FIRST KO" arena callout. Without it, the viewer falls back to the earliest credited KO.
  - DealRecord `match` gives a "+N league" tag.
  - Trade and loan deals render in diplomacy and the ledger (`dealShort`). DealTracker skips trade, loan and vote-condition deals.
  - Council: motions A/B in the round intro; the vote (team chips per motion, tally, result, how, vote deals) at the top of the workshop; a "Council" row in the battle intro; a ballot rule chip in the HUD.
- **Pit fit.** With a lesson, the lesson comes first with an inline label, the statement is clamped to 2 lines and the lineage is hidden. The plan line is icons (`+N ~N −N`), the no-damage note is gone and the weapon key is capped at 4. reh2 pits fit 1280×720, except scenes 11 and 24, which are about 9 px over (they scroll, with nothing cut off).
- **Camera.** On phone portrait the arena uses min(cover, contain×1.8) once the fight starts, so the empty band above the panels is gone mid-battle. The first 1.5 s still uses contain.
- **Declutter.** With two or more distant groups (9 m single linkage), the smaller group's tags are dimmed, its truce tags are hidden and only damage numbers of 15 or more show. Groups of equal size are left alone.
- **check-show** also checks perk, deal kinds/parts/loan/match/fine, firstBlood + `first`, that the points sum to the total, calls (≤10), clauses, and the council fields (round intro, workshop tally against votes, battle-intro rule).
- **Fixture.** `node viewer/fixtures/make-round5.mjs [seasons/reh2]` writes `seasons/_fixture/round5/`. It is hand-built from reh2 and adds perks, a council, firstBlood, calls, a match, and a trade and a loan. No scripted season with these fields existed when this was written.
- The winner card at 4× with autoplay off works. It appears about 13 s after play on reh2 B1: slow-mo stretches the run, so the earlier 7 s check was too short.

Verified: viewer tsc. check-show OK on reh2, vw3, reh1, _fixture and _fixture/round5. Every scene visited with battles seeked, with no console errors at 1280×720 and 390×844, on reh2, vw3 and round5. Screenshots looked at, both sizes: results, pit, draft, diplomacy and battle (reh2), plus round5 draft perks, council, trade/loan, league tag, calls captions and battle intro.
Assumed: the shapes of `perk` and `calls` (not in shared types yet), and that `result.council` (cast) carries CouncilRules.
Left: phone portrait still shows the band in the first 1.5 s. Two reh2 pits are 9 px over. Round intro, round results and finale were not cut down further with icons. The declutter has been seen only in passing.

## Round 6 (s1 is the main test season)
- **Several seasons on one page.** `node viewer/build.mjs --season seasons/s1 --season seasons/s2` writes `dist/seasons/<id>/` (show.json + replays/) for each season, plus `dist/seasons/index.json` (`{default, seasons:[{id,title,path}]}`). The last `--season` given is the latest and the default. With one `--season`, the build uses the same layout with a single entry. `--replay` still writes `dist/season/`, and the app falls back to it when there is no index.
  - Hashes are `#<id>/scene-N`. A bare `#scene-N` (old links) opens the default season. Changing the season in the hash reloads the page.
  - The switcher sits in the menu drawer and on the season intro (`seasonPicker`, shown only with 2+ seasons).
- **Diplomacy diet.**
  - Order: accepted deals, then declined money deals (quote cut to 1 line), then declined part offers as one `<details>` line ("X offered Y: …  DECLINED  reason"), then words-only messages in two lines (tap to expand).
  - Cards: the chips float into the quote, the truce truth sits on the deal row, the private reaction is one line, and tapping a card expands it.
  - Each message now gets its own deal record (two offers between the same pair used to share one).
  - s1 heights at 1280×720: 742–981 px, against 1001–1472 before.
- **Round intro:** the market shows 4 prices and the news shows 4 items, with the rest folded. The season chart moved under the standings. Height is about 830–875 px, against about 1330 before.
- **Workshop:** sold parts and upgrades are one line each; the statement is clamped to 2 lines when a lesson is shown; lots with no bids are folded; the council vote sits in two columns. Height is about 1110–1220 px, against about 1580 before. It is still the longest text scene.
- **New optional data**, read by name:
  - **Wager** (`kind:'wager'`, `on`, `amount`): shown in diplomacy ("X and Y: 80 cr on who outlasts whom"), as a live BET chip on both panels (LIVE / AHEAD / BEHIND / WON / LOST / PUSH) with a callout, and on results as "<team> WON" or "PUSH" with the transfer.
  - **`season_intro.previous`:** a "Last season" card with the table and the defending champion.
  - **`points.opening`:** a bell icon in the breakdown and a clause in the why sentence (`first` was added to the why sentence too).
  - **`round_results.councilEffect`:** one line under the heading.
  - **Pact wording:** live chips say "aimed n of 30 allowed at X" when a record note mentions "aimed". On results, a broken pact shows its note.
- **check-show** also checks: wager (`on`, stake, a paid wager has a loser→winner transfer, a refunded one moves no money), `previous`, that `points.opening` is a number (it is added to the sum check), and `councilEffect`.
- **Fixture:** `node viewer/fixtures/make-round6.mjs [seasons/s1]` writes `seasons/_fixture/round6`. It is hand-built.

## Round 7 (s2 is the test season)
- **Workshop diet.** s2 workshop heights at 1280×720 (scrollHeight against a 625 px stage), before → after: 17: 1110 → 865, 30: 1193 → 890, 43: 1148 → 916, 56: 1117 → 870, 69: 1089 → 822. That is +197 to +291 over the stage, against +464 to +568 before.
  - Where a part came from is a symbol (handshake = private offer, ballot = auction, none = shop), and a star means only this team bought it.
  - Lesson (2 lines) and public line (1 line) are clamped; tap to expand.
  - Base-camp levels moved onto the funds line. Upgrades are one line with a total, and per-item prices are in the tooltip.
  - Council motions show title, votes and count only; tap a motion for its text.
  - The venue is a slim card (blurb in the tooltip).
  - Auction lots show the winning bid as a bar and the outbid teams in one line; the lot description is in the tooltip.
- **Void deals:** a void money deal that lands in the compact one-line rows shows `note` as its reason (`.tx-void`). Results list void deals too, taken from the diplomacy scene when the results do not record them, with "Void: …" under the row.
- **Season switcher:** on phone the buttons stay on one line and scroll sideways if needed. Checked with three seasons (s1, s2, reh4).
- **Pit boosts (round 7b):** a `PitCard.boost` chip (boost icon, name, price; tooltip and tap show the effect and "this battle only") on the pit card header. A boost icon sits beside the bot in the battle-intro lineup. The round-results payouts table gets a Boosts column only when some team spent `boosts` that round; on phone the Stipend column is hidden there. The "?" legend now lists boost, star (only this team), handshake (private offer) and ballot (auction). Fixture: `node viewer/fixtures/make-boosts.mjs [seasons/s2]`. Real data: seasons/int4 (pit 45, results 54).

## Round 8: league history
- `build.mjs` writes a `summary` for each season into `dist/seasons/index.json`, computed from show.json only; a field is left out when its data is missing.
  - Champion and final table, battles, mean battle length (s) and knockouts.
  - Deals settled in battle results: payments paid, pacts kept/broken, trades and loans done, wagers settled.
  - Chassis mix (pit-card entries per chassis name), boosts bought, and council motions passed.
  - `leaderFate {places, avg}`: for every battle after the first, the place of the team that led the table going in.
- Season intro shows a LEAGUE HISTORY strip when the index has 2 or more seasons; it replaces the "Last season" card, which stays for a single season. One row per season in build order, with the current season highlighted; tap a row to switch season.
  - Row: name, champion (trophy, flag, points), six flags in finishing order, chassis stacked bar (colour key in the head; % in the tooltip).
  - Chips: clock = mean length, skull = KOs, coin = paid contracts, handshake/broken = pacts kept/broken, swap = part deals, dice = wagers, boost, and crown = leader's average place.
  - On phone each row stacks into three lines.

## Round 9 (first-time-viewer critique)
- **Battle:** the panel key shows only before play (paused at 0:00). After that a "?" chip at the bottom right opens it at the top left, clear of banners. The commentary caption is hidden while the pre-play key is up. Living bots stay in view through punch-ins (`liveBox` containment, applied after the arena clamp).
- **Battle results:** under the headline, "last bot standing", plus "★ X scored most (n)" when the top scorer is not the winner. The chart is captioned "Finish order · last bot standing on top · round N counts ×M", and the top scorer's row gets a star.
- **Season intro:** team cards come first, autoplay holds 9 s with no auto-scroll (`SceneView.noAutoScroll`).
- **Workshop:** quote and lesson clamp at 3 lines (4 on phone). Purchases fold into "⚙ N parts bought ★ total ▸".
- **Pit:** the plan counter reads "plan rules +n ~n −n"; tap or hover gives the words. On phone the diplomacy key row is hidden; the "?" legend has the symbols.
- **Results on phone:** each deal's money sits on its own line. The booth shows 4 lines before "more".
- Not done: round intro left column (item 8).

## Round 10: base-game seasons (no diplomacy, deals, council or boosts)
- **Auction scene** (`type:'auction'`): each Next press, or a paced timer under autoplay, reveals one lot. Bids turn over lowest to highest, then the winner and the price, or a plain "No bids. Back in the crate" / "No sale". Statements sit beside the lots (below them on phone). Hold time is the sum of the lot times. The workshop's own auction block is hidden when the round has an auction scene.
- **For-sale board** (`workshop.board`): sales (seller ▸ buyer, price), NEW listings with crossed-out flags for `notTo`, reprices (old price struck), withdrawals, and older standing listings folded. A sign icon on a card's "parts bought" summary marks parts bought from the board.
- **Model badge** (`show.brains`): shown on season-intro team cards, standings tables, round-results bars, the finale champion, and the battle panel header (hidden on phone). There is a legend line.
- **Leagues:** build.mjs copies `league {id,name}` into index.json. The picker groups seasons by league, the default "Iron Summit" first. The history strip shows only the current season's league.
- **Seasons without the old scenes:** the "?" legend drops deal, council, boost and wager symbols when the season does not use them. The intro drops the Deals card and the "who to talk to" wording. Pit scenes show `plans` with the plan cards from diplomacy (shared `planCard`/`wirePlans` helpers) when the battle has no diplomacy scene.
- Fixture: `node viewer/fixtures/make-board.mjs [seasons/vt1]` → seasons/_fixture/board (sale, notTo, reprice, withdrawal, card bought via board).
