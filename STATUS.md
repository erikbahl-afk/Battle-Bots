# Iron Summit — build status

Working notes for resuming the build. Design spec: `docs/DESIGN.md`. Branch: `claude/iron-summit`.

## Work streams in progress (second session)

Three parallel streams, each keeping its own resume notes:

| Stream | Owns | Notes file |
|---|---|---|
| Season layer (economy, shop, auctions, deals, briefings, external-manager loop, show assembly) | `src/season/**`, `src/cli/season.ts`, `tests/season.test.ts`, `docs/DESIGN.md` | `src/season/NOTES.md` |
| Viewer (battle playback on real replays, scene player, polish) | `viewer/**`, `seasons/_fixture/**` | `viewer/NOTES.md` |
| Balance (counters, late-season fight length, dead parts, degenerate strategies) | `src/engine/**`, `src/data/catalog.ts`, `src/lab/**`, `tests/engine.test.ts` | `src/lab/NOTES.md` |

Published preview (private page): https://claude.ai/artifact/Fu9mzqd4WDqXu1ahc9fq9r — artifact slug
`78a8068b-956f-4706-b988-3cb982dd6c91`. Built with `node viewer/build.mjs --season seasons/<id>` and published from a copy of
`viewer/dist` (index.html, app.js, app.css, season/show.json, season/replays/*.json). To update: `get_artifact` for the live
version, then `publish_files` with `slug` + `base_version` (mode replace when the replay set changes).
Currently live: rehearsal season `reh1` (seed 5, 2 rounds × 2 battles, played by six AI team principals; old economy
defaults, no sponsor draft), viewer second pass. Published 2026-12-09 20:43 PST.

Rehearsal `reh1` findings (2026-12-09): the briefing → decision → validate loop ran 11 phases with every decision valid
first time (about 8 minutes). Problems it showed: all six teams bought nearly the same kit and wrote nearly the same
tactics; one battle ended in 20 s; no deals in round 1 because every team spent down to 16–190 cr; all six chased the
same round challenge. Responses in progress: pre-season sponsor draft (free signature part, family discount, per-battle
sponsor clause), four private shop offers, a deal credit line, contrasting example tactics in briefings.
Digest of any season: `python3 tools/digest.py seasons/<id> [first_round] [last_round]`.

Owner decisions since the first session:

- Contracts: escrowed conditional payments attached to the pre-battle message (`spare` / `damage` / `kill` conditions) and bonded pacts.
  Types: `DealOffer`, `DealRecord` in `src/shared/types.ts`. No unconditional gifts. Upkeep stays off unless economy sims show hoarding.
- Balance philosophy: counters, cost and timing, never flattening. Parts may become obsolete (flipper once self-righting is common);
  each part needs to be a viable pick some of the time and must keep its identity.
- Model usage: spread across models; the heavy building and the team principals do not run on the orchestrator's model.

## What exists and runs

| Area | State | Entry points |
|---|---|---|
| Contracts | done | `src/shared/types.ts`, `rng.ts`, `teams.ts` |
| Parts catalog (~100 parts) | done, first balance pass only | `src/data/catalog.ts` |
| Battle engine | runs end to end, deterministic per seed; typecheck clean | `src/engine/sim.ts`, `weapons.ts`, `bot.ts`, `battle.ts`, `index.ts` |
| Tactics language + brain | done (rules, selectors, locations, 12 moves, truces/pacts, module triggers, A* nav) | `src/engine/brain/{expr,lang,validate,nav,brain}.ts` |
| Arena generator (8 venues) | done by parallel work stream | `src/arena/generator.ts` → `generateArena({theme, seed, entrants, round})` |
| Reference archetypes (24) | done, all validate | `src/lab/archetypes.ts` |
| Single battle CLI | done | `npx tsx src/cli/battle.ts --seed 3 --bots rammer,hammer,... --out tmp/r.json` |
| Balance lab | done (sequential; run 4 processes with `--raw` then `--agg`) | `npx tsx src/lab/run.ts --n 60 --pool budget|mid|high|all` |
| Viewer | in progress (parallel work stream; see `viewer/STATUS.md` when present) | `viewer/` |
| Season layer | NOT started | planned: `src/season/**`, `src/cli/season.ts` |
| Tests | arena tests only; engine determinism/invariant tests NOT written | `tests/` |

## Balance findings so far (budget pool, 120 battles, 6 random archetypes each)

- Battle length after `DMG_SCALE 0.62`: p10 41 s / median 58 s / p90 96 s. Fates: KO 61%, survive 17%, pit 13%, count-out 6%, ring 3%.
- Too strong: `hammer` (42% wins — top attack ignores the armour most cheap bots carry), `nailer` (32% — kites and outlives).
- Too weak: `rammer` (5% wins, ~100 dmg/battle), `wedge` (2%), `saw` (4%).
  - Ram trace (rammer vs hammer duel): only one solid hit every ~4 s; front steel halves it; light chassis dies to return fire.
    Fixes tried: striker-share damage split (`RAM_STRIKER_MIN`), longer run-up, booster now a ×1.8 top-speed burst (was a 3500 N rocket that
    threw bots at 28 m/s). Still weak → next: raise `RAM_DMG_PER_DV`, give ram plates armour penetration vs. plates, make the charge
    manoeuvre loop wider run-ups, consider stagger (brief stun) on big hits.
  - Wedge deals no damage itself by design; needs hazards/walls. Consider: lifted bots take bonus damage, wall-slam credit is already wired.
  - Saw: fragile carrier + slow flank routing. Check `flank` actually reaches the rear before tuning numbers.
- Latest pass (ram stagger + 30% penetration, lifted bonus ×1.4, hammer 42→36): hammer 32% / nailer 33% / flail 22% / flamer 20% /
  prodder 18% wins; rammer 1%, wedge 3%, saw 3% — numbers did not move them, so the problem is behavioural (they are not landing
  hits in a six-bot melee). Trace `charge` for rammers and `flank` for the saw before touching numbers again.
- Six-bot trace of the rammer: the first hit lands at ~10 m/s closing speed and does ~160 effective damage in one blow, then it
  bounces into a wall, gets pinned and dies (230 HP wasp chassis). A pivot-jam escape was added (bots wedged against a wall while
  turning now creep free) but the rammer's numbers did not change: test the ram plate on a sturdier chassis (brawler/doorstop) and
  with hit-and-run tactics before changing weapon numbers again. Per-hit ram damage is, if anything, already high.
- `bruiser` (same ram plate on the 340 HP brawler chassis, targets exposed backs): 11% wins, 5.8 pts, 372 dmg, 0.54 kills —
  double the wasp rammer but still about half of hammer/flail/nailer on the same budget. So the ram part itself is under par,
  mainly on hit frequency and finishing. Next levers: shorter re-run cycle, ram damage vs. rear/side facings, cheaper price.
- Ram punt added (`RAM_PUNT`: ram hits throw the victim, feeding wall slams and pits): bruiser 7.1 pts / 439 dmg (mid-pack),
  wasp rammer still last (2.9). Hammer is now the clear top of the cheap pool (44% wins) and median length fell to 50 s:
  next pass lower `DMG_SCALE` to ~0.55 and trim the hammer (cooldown or energy), then look at wedge and saw.
- Mid pool (80 battles): `drum` dominates (47% wins, 16.6 pts, 1,278 dmg — spinner damage per hit needs a cut or spin-up a cost),
  `crusher` wins 44% by sheer bulk, `harpoon` build is useless (2.7 m/s, 1.7 pts), flipper / tesla / turret / shell / trapper all
  under 5.5 pts. High pool (80 battles, only 5 archetypes): median 109 s (heavy armour), `bar` 47% wins, EMP bots get counted out
  41% of the time (EMPs fry each other's controllers), railgun and plasma died to the ring a quarter of the time — fixed by a
  ring override in `drive()` (any bot within 2.5 m of the ring edge heads for the centre regardless of its rule).
- Anti-juggle (`RELAUNCH_GRACE` 0.9 s), `FLIP_TIME` 6→4.5, `LANDING_DMG` 4.5→3.2: drum still 41% wins / 1,115 dmg. Source split per
  battle: drum itself 609, wall slams 177, hard landings 133, collisions 103 (disc: 547 from the disc; hammer: 254 from the hammer).
  So spinners are simply the best damage per credit, not bugged — trim spinner base damage/retain ~20% and their knockback.
  Shell spinner bot loses its controller in 5 of 12 battles (no side armour) — archetype problem, not the part.
- Last pass of window 1: spinners trimmed ~15% (flail 24, disc 60/12, drum 50 + weaker launch, bar 105), hammer 31 dmg / 2.6 s,
  `DMG_SCALE` 0.6. Before the final hammer trim: budget pool median 57 s — hammer 47% wins (11.8 pts), flail/nailer/prodder ~8.6,
  bruiser 7.3, flamer 7.0, wedge 4.2, rammer 3.7, saw 3.1. Mid pool median 85 s with p90 at the 130 s limit — drum 13.5 pts,
  crusher 11.3, laser 10.2, disc 10.1, then a gap to sniper/turret ~6, trapper 5.7, tesla 5.1, shell 4.8, flipper 4.1, harpoon 1.4.
  Open: the hammer's edge is the unarmoured TOP facing (counter exists: top plate) — decide whether that is healthy counter-play or
  needs a rule change; mid-tier fights that reach the time limit; weak control weapons (flipper, tesla, harpoon, wedge, saw).
- Economy decisions agreed with the owner so far: repairs between rounds stay FREE (paid repairs punish whoever got beaten up, which
  deepens the snowball); if a money sink is needed use upkeep proportional to fitted bot value. Agent-to-agent contracts must give the
  payer a direct return: escrowed conditional offers attached to the pre-battle message, and bonded pacts (see chat log / DESIGN.md).
- Not yet examined: mid and high pools, economy modes, truce behaviour in mixed fields, hover/omni drives, clamp/harpoon, deployers.

## Viewer state (work stream stopped at the usage line, mid-build)

- On disk: `viewer/index.html`, `viewer/build.mjs`, `viewer/serve.mjs`, `viewer/src/flags.ts`, `viewer/src/battle.ts` (battle renderer,
  ~71 KB, unreviewed and never built), plus fixtures (`viewer/fixtures/fakesim.ts`, `make-fixture.ts`, `catalog.ts`) that fake a season.
- Not started: the app shell / scene player (season intro, workshop, pit, diplomacy, results, standings), autoplay + Next, styling.
- First step on resume: run `npm run viewer:build`, fix what breaks, open a real replay (`tmp/replayN.json` from the battle CLI).

## Known gaps / TODO (rough priority)

1. Season layer: economy (merit/catch-up/hybrid), shop with market prices and limited stock, base-camp upgrades, pit repairs,
   diplomacy (one ≤10-word message each before every battle), briefings for the LLM team principals, decision validation with
   fallbacks, show assembly for the viewer, scripted managers for dry runs.
2. Engine tests: determinism (same seed → same result), invariants (no NaN, bots inside the arena, damage ledger sums), validation.
3. Balance passes across all pools; then economy experiments.
4. Rulebook generation (catalog table + `tacticsReference()` + scoring/economy rules) for the agents.
5. LLM seasons: rehearsal (2 rounds), fix what breaks, then the full season; commentary snippets; publish viewer.
6. Viewer integration with real replays and the season `show.json`.

## Conventions

- Units m / kg / s / rad. Origin top-left, x right, y down. Angle 0 = +x, positive turns toward +y. Bot-local left = (−sin a, cos a).
- Tuning knobs live in `src/engine/constants.ts` and `src/data/catalog.ts` only.
- `tmp/` is git-ignored scratch (replays, lab output).

## State at the end of the second window (2026-12-09 21:47 PST)

- Second rehearsal `reh2` (seed 8, 2 rounds × 2 battles, four teams on one model tier and two on a smaller one, booth commentary on):
  17 phases, 94 agent runs, no repairs, 16 minutes. Six different sponsors and six different builds; 14 deals in 4 battles
  (bonded pacts kept, broken and fined); public lessons and commentary present. Published to the preview page.
  Problems it showed: the end-of-season purse was saturated (fixed: it now counts cash held when the last battle ends), an
  electric stun build took 5 knockouts in 33 s (stun immunity added; a coil arc split is the next engine change), the pit
  screen overflows at 1280×720 once cards carry lessons.
- Season runs use a frozen copy of the project (`/home/user/bb-run`, made with `git archive HEAD | tar -x`) so that engine
  work in the main tree cannot change rules mid-season. Workflow script: `tools/season-workflow.js` (args: id, root, models,
  defaultModel, clerkModel, commentatorModel, effort, maxPhases).
- Sealed information: `python3 tools/audit_access.py <workflow transcript dir> --season <id>` lists any principal that opened a
  file other than its own briefing/decision/rulebook. `reh1`: clean. `reh2`: clean apart from two harmless flags (a `mkdir` of
  the decisions folder, listings of a team's own files).
- Season 1 plan: 6 rounds × 2 battles, mixed league, after the coil fix; then analysis and a second season.
- Open balance items: armoured corner "turtle" still wins 52% of budget-pool battles (target 30%; candidates measured in
  `src/lab/NOTES.md`), mirror/lidar/EMP counters untested, floor saws negligible.
- Open viewer items: pit overflow with lessons, declutter of a second distant fight, winner card at 4× speed, purse line.

## Owner decisions, 2026-12-09 23:10 PST (the wake-up note calls these the "21:55" decisions)

- Viewer must be first-class on phone and desktop.
- Season 1: 6 rounds × 2 battles, all six teams on the strongest model tier. Work stays on branch `claude/iron-summit` (no PR).
- Scoring: bonus points for the first knockout of a battle (shown with a knife icon). Prefer carrots that reward aggression and
  moving around the board (for example sponsor goals such as most distance travelled) over penalties. No placement gate.
- Sponsor draft stays, but not the −20% part-family discount ("limits creativity"): each sponsor gives a unique perk instead
  (move speed, armour multiplier and similar) plus a style goal. Orchestrator's call, flagged to the owner: the free signature
  part stays because it is what produced six different builds; "most distance" only counts for bots that did ≥10% of the damage.
- End-of-season purse: cut. Final funds are a tie-break only.
- Deal credit line: owner unsure; kept for Season 1 pending their answer. Owner wants more forms of diplomacy explored:
  planned for Season 1 are public bounties and grudge matches; a league council vote on rule changes is planned for Season 2.
- Commentary: keep, and make it sound like real sports commentary (timed play-by-play during the replay plus a wrap).
- "What we learned": keep, but it must say how the team will change or keep its strategy, not restate what happened.
- Viewer: less information per screen. Results: no damage grid; a bar chart ordered by how long each bot lasted, bar = damage,
  knockout count, knife for first knockout. Use recognisable symbols instead of words where possible.

## Owner decisions, 2026-12-09 23:25 PST (later than the block above; these win where they differ)

- **Deal credit line: CUT.** Deals must cost real money. To make deals worth doing, the league adds a
  **match**: an earned payment gets +50% from the league (sender pays 40, recipient gets 60); a pact kept
  by both sides returns each bond plus a 25% dividend. The match applies only between two teams that are
  NOT leading the standings (catch-up tool; the leader's lead is untouched). Cap on match received per
  team per battle, about 50 cr. Numbers are mine, the owner may change them.
- **"Hit them" payments pay pro rata** to damage dealt to the named target (full amount at the agreed
  damage, remainder refunded). "Knock them out" stays all-or-nothing.
- **Part trading** (permanent, parts and/or cash either side, any price) **and part lending** (one battle,
  for a fee). Purpose in the owner's words: when one team is running away with it, the others can help one
  of them catch up without nullifying the leader's earned lead. Guards: no match on trades, cost basis
  follows the price paid, a team must still field a legal bot, about 2 parts out per team per round.
- **League council** (owner picked it with lending): two motions per round for next round's rules; every
  team votes in its workshop decision; majority wins, ties go to the last-placed team; votes can be bought.
- **Season 1 diplomacy set:** payments (spare / hit pro rata / knock out), pacts, council vote, lending,
  trading. Bounties and grudge matches wait for Season 2.
- Sponsor free signature part STAYS (it broke the sameness); the -20% family discount is replaced by a
  unique perk per sponsor (speed, armour, etc.). Championship purse cut. First-knockout bonus points and a
  "most distance" style goal that only counts for bots that dealt at least 10% of the battle's damage.

## Usage lesson (2026-12-09 23:17 PST)

An agent was launched at about 91% of the five-hour window without a fresh usage poll and ran the window
to 93-94%; the owner flagged it. Rule since then: poll `rate_limit_event` immediately before launching
anything, count the orchestrator's own long replies (a long reply plus a long tool input cost about 5% of
a window), stop at 88%, never pass the owner's hard limit of 95%.

## Season 1 complete (2026-12-10 02:46 PST) and published

- Run: id `s1`, seed 2026, 6 rounds x 2 battles, six principals on the top model tier at medium effort, a small-model clerk, a top-tier booth,
  frozen snapshot at commit 286b85c (`/home/user/bb-run`). Three workflow stages (12 + 15 + 10 phases), 244 agent
  runs, about 18.8M tokens, 0 errors, 0 repaired or forced decisions. Cost: about 44% of a five-hour window
  (about 1.45% per six-team phase, 2.4 minutes per phase).
- Final table: FRA 161.8, USA 154.6, GER 148.8, BRA 125.5, KOR 125.4, JPN 114.3. France led from round 2, was
  97.9 to 75.0 clear after round 3, and was reeled in to a 7-point win. Battle lengths 40 to 86 s.
- Checks: `check-show` OK (81 scenes); viewer sweep of all 81 scenes at 1280x720 and 390x844 with no console
  errors; audit of all three stages found no sealed-file reads and no source reads (every flagged line is a
  `mkdir -p` of the decisions folder or a `sed` on the team's own decision file; the 31 "listing" lines were not
  reviewed one by one).
- Published: artifact version `1796899674-6609` (16 files, 12 replays), same private link as before.
- What the new mechanics did: paid "hit them" contracts became the main diplomacy (the field paid USA to hit the
  leader; USA earned +500 and +343 cr from deals in rounds 3 and 4); pro-rata payouts and the league match both
  fired often; all five council votes split (three 3-3 ties decided by the last-placed team; KOR bought a USA
  vote); pacts were mostly broken by accident in the opening scrum (area weapons, rams) and fell out of use;
  27 part offers (17 sales, 10 loans) but only 2-3 completed, mostly because sellers asked at or above shop price.
- Rehearsal reh3 before it (mid-tier models, 2x2) found: no part offers and a 6-0 council vote; fixed with a separate
  part-deal slot, borrow and buy requests, a parts-market block in the pit briefing and opposed council ballots.

### Candidates for the next window (not started)
1. Part deals: few completions. Ideas: warn or block asking prices above shop price, show the incoming offer next
   to shop and buy-back price, let the league match part of a loan fee between non-leaders.
2. Pacts break by accident: count only damage from attacks aimed at the partner, or scale the tolerance with the
   number of bots alive, or void the pact (no forfeit) when the first breach is area damage.
3. Stacked "hit them" contracts: several payers pay the same hitter for the same damage. Works as a market; owner
   may want a cap.
4. Viewer: diplomacy scenes run long now (up to about 1100 px of scroll at 1280x720 with part-offer rows);
   collapse declined part offers; round intro and workshop also scroll. Critic pass on Season 1.
5. Season 2 with the same six teams carrying their Season 1 notes, plus bounties and grudge matches (deferred by
   the owner to Season 2), then README and final publish before 14:00 PST.

### Added by the Season 1 analysis (docs/SEASON1-ANALYSIS.md, about 2,300 words; numbers are the analyst's, not re-checked)
- Chassis sameness: four teams ran the Doorstop chassis every round (48 of 72 bot-fights). Weapons differed, the
  platform did not. Needs a balance look before Season 2 (why is the low invertible wedge the default?).
- The meta was "wait, then finish the wounded": FRA took the first knockout in 7 of 12 battles and 14 of 50
  finishing blows.
- Economy too loose after round 2: flat stipend 3,300 cr per team over the season against prizes of 2,057 to
  2,913; 9,087 cr left unspent at the end. Cash stopped constraining choices.
- Pacts: 7 of 9 broken, median 15 s. Part deals: 2 of 27 completed; 10 of 25 refusals were "no free mount";
  all 8 harpoon loans refused. Damage contracts: 32 accepted, 2,797 cr paid, 24 of 38 offers aimed at FRA;
  36% of accepted contract credits were refunded.
- Possible bug: the Dealmaker award says USA netted +858 cr from deals; payouts sum to +783. Not reconciled.

## Season 2 pass (2026-12-10, 05:30 window)

Built on top of the Season 1 analysis (docs/SEASON1-ANALYSIS.md) by the four builders, integrated at 00ada22.

- **Rules:** pacts and "spare us" payments now settle on aimed damage (`BattleResult.aimed`: damage dealt while the victim was the attacker's selected target, with three or more bots alive), so a stray hit no longer breaks a pact. New wager deal (`{kind:'wager', amount, on:'outlast'|'damage'}`). New council ballot "Assist split vs Opening bell". Council results show their measured effect on the round (`round_results.councilEffect`).
- **Economy:** stipend 450, 14 cr per point (21 at 6×2), pit crew 450/700/1000, machine shop and sponsorship off, 2 auction lots plus a showcase at 0.75× reserve. Unproven: the scripted-manager sims missed the idle-cash targets because scripted managers stop buying. Kept anyway; watch Season 2.
- **Chassis:** doorstop hull 300→260 and its wedge now lifts only tall bots; wasp hull 230→270. Loadout test: doorstop +40% → +6% over the field. Wasp is still about 37% below the field in the same test. Not fixed.
- **Carry-over:** `init --carry s1` gives each principal a "Last season" block (table, its own reflection, trimmed notes), reverses the draft order and puts last season's table on the season intro. `run --carry` ignores the flag (scripted dry runs only).
- **Viewer round 6:** several seasons on one page with a switcher (`node viewer/build.mjs --season seasons/s1 --season seasons/s2`, links `#s1/scene-7`), last-season card, shorter diplomacy and round intros, wager and council-effect displays.
- **Checks on the combined tree:** type checks clean, 97/97 tests, 300-battle soak with 0 failures, scripted 2×2 passes check-show, viewer sweep of all Season 1 scenes at 1280×720 and 390×844 without console errors.

### Bug found in Season 1 after publishing

Six payments that both sides had agreed were recorded as declined (R2B2 JPN→KOR and USA→KOR, R4B1 JPN→USA, R4B2 GER→USA, R5B1 JPN→GER, R6B1 BRA→USA). When one team sent a rival both a payment and a part offer, an answer with an explicit `"part": false` was normalised away and matched neither offer. Fixed in 00ada22 with a regression test that fails on the old code. Season 1 results stand as played; the viewer shows those six as DECLINED next to an ACCEPTS reaction. The analysis figure "36% of damage contracts refunded" and the deal counts in docs/SEASON1-ANALYSIS.md do not account for this.

The analysis also claims 10 of 60 eliminations paid nobody. That is wrong: all 4 pit falls and 5 of 6 count-outs paid; one count-out had no credited attacker.

### Rehearsal reh4 and the last changes before Season 2 (06:00–06:20 PST)

- reh4: mid-tier principals at low effort, 2×2, seed 77, `--carry s1`. 17 phases, 94 agents, 0 errors, 650 s, 6.58M tokens. Show data valid, access audit 0 violations. Draft order reversed from Season 1 and the teams quoted last season's lessons.
- Battles were short: 42, 20, 34 and 39 s (Season 1 averaged 60 s). The engine is not the cause: the same 150 lab battles have a 78 s median on the Season 1 engine and 79 s on the current one. The teams all rushed from the first second after reading last season's notes.
- Deals in reh4: 15 pacts, 12 kept, 2 broken on aimed damage, 1 declined. No payments, wagers or part offers, so those forms are still unproven with model-run teams (scripted managers exercise them).
- France held pacts with four of five rivals in round 2 and was left alone until the last two. New rule in 08fa48e: a team holds pacts with at most two different rivals per battle; the largest bonds stand and the rest are void with a reason.
- Two builders audited Season 1 for other silently lost decisions: 93 of 93 offers and 30 of 30 council votes arrived as written; the six lost payment acceptances were the only losses; no losses in orders, bids, builds, repairs or plans (137 buy lines, 72 builds, 159 repairs, 72 plans).
- My viewer sweep script had been opening the default season whatever season it was asked for, so earlier "no console errors" results for seasons other than Season 1 were not real. Fixed; reh4 and Season 1 now sweep clean (29 and 81 scenes).
- Season 2 (`s2`, seed 2027, 6×2, six principals on the top model tier at medium effort, a small-model clerk, a top-tier booth, snapshot 08fa48e) started 06:21 PST.

## Season 2 complete (2026-12-10 07:40 PST) and published

- Run: id `s2`, seed 2027, 6×2, `--carry s1`, snapshot 08fa48e. Two stages: 20 phases (116 agents, 2,221 s, 8.88M tokens) and 17 phases (127 agents, 2,666 s, 9.91M tokens). 0 errors, 0 repaired or forced decisions. About 45% of a five-hour window.
- Final table: **GER 162.8, KOR 156.6, USA 140.5, FRA 140.0, JPN 139.2, BRA 107.2.** Wins: GER 5, JPN 3, USA 2, KOR 1, FRA 1. First knockouts: KOR 6, USA 3, BRA 1, JPN 1, FRA 1.
- Battle lengths 29–86 s, mean 62.6 s (Season 1: 59.6 s). The rehearsal's 20–40 s battles did not repeat.
- Chassis: Doorstop 48 of 72 entries again (KOR, USA, FRA, BRA all season), Brawler 12 (GER), Wasp 12 (JPN). No team changed chassis. The two teams off the Doorstop won 8 of 12 battles.
- Deals: 36 payments offered, 29 accepted, 28 paid and 1 refunded (16 of the paid ones were for damage on USA, 6 on GER, 3 on KOR). 35 pacts offered, 22 accepted, 17 kept, 5 broken, 1 void (escrow). Part offers: 14 trades and 1 loan offered, 1 trade completed (FRA bought foam armour from JPN). Wagers: none offered.
- Council: Open garage 5–1, Grinder 4–2, Assist split 5–1, Open garage 4–2, Bounty hunt 5–1. No tie-breaks.
- Checks: show data valid (81 scenes); access audit over both stages found no reads of rivals' sealed files and no source reads (49 flagged calls were all `mkdir` or a team editing its own decision file; 39 directory listings or own-file globs); viewer sweep of all 81 scenes at 1280×720 without console errors; finale viewed.
- Published: artifact version 1796917584-62d5 with both seasons (30 files, new `seasons/<id>/` layout, Season 2 opens by default).

Open after Season 2: the Doorstop is still the default pick; part trading and loans barely happen (sellers refuse to part with gear they use); the wager was never used; no team changed chassis in twelve battles.

## Season 3 pass: work order (written 08:05 PST, to run when the 10:30 window opens)

Evidence is in docs/SEASON2-ANALYSIS.md. The leader numbers below are from my own check of show.json (points include the round multiplier).

**Problem 1: leading the table is a curse.** Season 2 leaders averaged 3.3 points per battle against a field average of 11.8 and placed 4,6,5,5,6,6,3,5,5,6,6. Season 1: 9.5 against 11.5, placing 5,6,6,1,2,4,4,6,3,4,6. Contract money aimed at the leader reached 900 and 1,300 cr per battle in rounds 5 and 6 (Season 1 peak: 650). The champion led after none of rounds 1 to 5. Changes:
- A1. A damage or kill contract is at most 150 cr, and at most two such contracts may target the same team in one battle; the largest stand, the rest are void with a reason. (Owner: council/trading builder.)
- A2. The "Bounty hunt" council motion doubles the leader bounty instead of tripling it.

**Problem 2: four of six teams sit on the Doorstop** although it scored least per battle (Brawler 9.9, Wasp 8.5, Doorstop 8.1, analyst's figures) and cannot mount size-3 weapons; only 3 of 18 auction lots drew bids and 9,399 cr was never spent. Changes:
- B1. Selling a chassis refunds what was paid for it, so switching costs nothing extra. (Owner: season builder.)
- B2. The workshop briefing shows results by chassis for this season so far and for last season.
- F. A venue hosts at most two rounds per season (Colosseum hosted 6 of 12 battles and 8 of 10 pit deaths).

**Problem 3: part offers fail** (14 of 15 refused: 6 asked for mounted parts, 7 offered something the buyer already owned). Change:
- C. The parts-market block lists only rivals' spare parts, marks what the reader already owns, and says mounted parts are rarely sold. (Owner: council/trading builder.)

**Problem 4: nobody noticed the wager** (the word appears in none of 192 decision files). Change:
- D. One wager example in the pit decision example and one line at the top of the deal rules. If Season 3 still has none, delete the wager.

**Also:** E. say in the briefing that "spare us" payments are paid in proportion to the time the payer stayed in the fight, and state the league-match cap. Viewer builder: shorten the workshop scene.

**Not doing:** a late money sink (one-battle boosts bought in the pit). It is the right next feature for the unspent cash, but it touches the same files as A to F and there is no time to test it before Season 3.

## Season 3 pass done, rehearsal reh5, Season 3 started (10:30–10:55 PST)

All items of the work order above are in, plus one that was listed under "Not doing":

- **A1/A2 (43d6ffb):** hit contracts at most 150 cr and two per target per battle; Bounty hunt doubles the leader bounty.
- **B1/B2/F (8c19e6c):** a sold chassis returns what was paid for it; the workshop briefing has a results-by-chassis table (this season and last); a venue hosts at most two rounds.
- **C/D/E (43d6ffb):** parts market lists only rivals' spares; a wager example opens the deal rules; spare-payment proration is stated.
- **Pit boosts (4e01388):** five one-battle upgrades bought in the pit (Nitro shot 140 cr, Fresh cells 110, Ablative wrap 160, Hazard boots 120, Quick loaders 180), at about a third to a half of a sponsor perk's strength, one per battle, no effect on the score. A sink for unspent cash. Their effect on battle outcomes was not measured in the lab.
- **Viewer round 7 (3df9d7e, 1b3d2cb):** workshop scene overflow down from +464…568 px to +197…291 px; void deals show their reason in diplomacy and results; boost chip on the pit card, boosts column in payouts, legend entries. Published to the artifact for Seasons 1 and 2 as version 1796929092-b497.
- **Balance lab, no change:** with the actual Season 2 builds, the ranged kiters' edge shrinks as more teams copy them (2 kiters: 8.2–8.7 points each; 4 kiters: 7.0–7.9) and a melee pusher becomes the best single entry (10.2). Battles get longer (median 66 → 80 → 86 s with 2, 4, 6 kiters) and more reach sudden death (38% → 63% → 81%), none hit the time limit. Counters such as mirror armour, ECM and smoke were not tested.
- **Checks:** type checks clean, 106/106 tests, scripted six-round season with `--carry s2` valid (boosts, wagers, trades and loans all occurred), viewer sweep of Seasons 1 and 2 and the scripted season at both sizes without console errors. No new soak: src/engine is unchanged since the last 300-battle soak.
- **reh5** (mid-tier principals at low effort, 2×2, seed 78, `--carry s2`): 17 phases, 94 agents, 0 errors, 622 s, 6.59M tokens. Show data valid; access audit found nothing. Battles 54, 80, 40, 52 s. Chassis entries: Brawler 12, Doorstop 8, Wasp 4. Five boosts bought. Deals: 12 pacts accepted (10 kept, 2 broken), no payments, wagers or part offers, so the contract cap and the wager are still untested with model-run teams. One team ran away with it (89 points to 43).
- **Season 3** (`s3`, seed 2028, 6×2, `--carry s2`, snapshot 4e01388, six principals on the top model tier at medium effort) started 10:54 PST.

## Pit boosts measured after the freeze: no detectable effect (11:05 PST)

Measured with the lab runner on the actual Season 2 builds (`npm run lab` field runner, `--mods`), 180 paired battles per boost, same seeds with and without the boost on one entry:

| Boost | Price | Change in points per battle (± standard error) |
|---|---|---|
| Nitro shot | 140 cr | −0.07 ± 0.38 |
| Fresh cells | 110 cr | +0.05 ± 0.11 |
| Ablative wrap | 160 cr | +0.22 ± 0.17 |
| Hazard boots | 120 cr | +0.10 ± 0.12 |
| Quick loaders | 180 cr | +0.34 ± 0.38 |

None is distinguishable from zero, and the best case returns about 0.06 cr of prize money per credit spent. For scale, the sponsor perk Iron Frame measured +0.63 points per battle in the same test. So as built the boosts are a money sink with a label, not a decision. Season 3 was already running on the frozen snapshot, so it plays with them as they are.

Not applied, for the next pass: either price them at 15–30 cr, or (better) replace the percentage boosts with one-battle items that change what a bot can do (a second flip charge, one smoke canister, a single hazard immunity), so the purchase is a read on the opponent and the venue instead of a small multiplier.
