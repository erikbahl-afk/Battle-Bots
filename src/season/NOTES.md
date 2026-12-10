# Season layer — working notes

## Status
- **Stage 1 (core + scripted season + show): done.** `npx tsx src/cli/season.ts run --id dry1 --seed 7 --rounds 2 --battles 2`
  → `seasons/dry1/{state.json,show.json,replays/}`. Full 6×3 season (`dry6`, seed 11) in ~11 s.
- **Stage 2 (external loop, briefings, rulebook): done.** `init/step/status/validate`; `init --external USA` makes the
  other five teams scripted. Dogfooded USA in `seasons/ext1` (R1 workshop, R1B1 pit + diplomacy, R1B2 pit written by
  hand from the briefing text; the rest forced). Fixes made from dogfooding: hardpoint/payload legend, hull/core floor
  shown in the condition table, compact example JSON, "standings arbitrary before battle 1", current bot in workshop.
- **Stage 3 (tests, sims): done.** `tests/season.test.ts` (13 tests). `season.ts sim` / `--agg`.
- **Stage 4:** sim_lab implemented (`simlab.ts`, enabled); md_showboat payouts (`RoundPayout.showboat`); templated
  commentary (`battle_results.commentary`).
- **Round 2 (after the LLM rehearsal):** sponsor draft (`sponsors.ts`, `draft.ts`; phases `draft-1…N`, one team per
  phase), 4 private offers at −20% dealt so teams differ (`market.ts allocateOffers`), three contrasting style examples
  (`examples.ts`), "what the field bought" table, deal ideas + incoming-offer do/earn/risk text (`dealtext.ts`),
  commentator hook (`report.ts`: `report`, `commentary`), `Show.meta.deals`, deal credit line, sponsor clauses,
  championship purse, Word Is Bond at-risk rule, machine-shop text, sealed-information audit sentence.

## Files
`config.ts` tunables · `state.ts` state/standings/phase RNG · `market.ts` prices/stock/offers/auctions · `deals.ts` pure
settlement · `pit.ts` swaps/repairs/floors/build diff · `decisions.ts` schemas+validation · `phases.ts` state machine ·
`showbits.ts` challenges/awards/news/commentary · `io.ts` files+show assembly · `briefing.ts` briefings+rulebook ·
`text.ts` part/build text · `external.ts` file loop · `simlab.ts` · `sim.ts` economy sims · `managers/scripted.ts` ·
`sponsors.ts` families/packages/clauses · `draft.ts` sponsor draft phases+briefing · `examples.ts` style examples ·
`dealtext.ts` deal briefing text · `report.ts` commentator hook · `guards.ts`/`safetext.ts` (red team).

## Verified (how)
- `npx tsx --test tests/season.test.ts` → 32/32 pass (incl. red-team tests; new: sponsor draft, old season without
  draft, offers spread, clauses, deal credit collusion, deal credit in the final round, purse, Word Is Bond at-risk,
  commentator hook).
- `node viewer/check-show.cjs seasons/{dry1,dry6,ext1}` → OK. `node viewer/build.mjs --season seasons/dry1` builds.
- `npx tsc --noEmit -p .` → no errors in season files.

## Economy sims
30 scripted seasons per row, seeds 100–129, 6 rounds × 3 battles, after the core-floor fix and auction bidding.
`npx tsx src/cli/season.ts sim --n 30 --from 100 --mode <m> [--prize P --stipend S --max-owners N --upkeep U] --raw f.jsonl`,
then `sim --agg f.jsonl`. Top kit ≈ 8600 cr. Targets: spend 55–65% of top kit; tier-3 max owners ≤2; merit income
leader/last ≤1.8.

| config | spread | lead/last score | lead chg | R2 leader wins | Spearman | Gini R1→R6 | spend % | t3 max owners (>2/season) | income lead/last |
|---|---|---|---|---|---|---|---|---|---|
| merit prize 20 stipend 350 (old default) | 220 | 3.71 | 1.87 | 13% | 0.79 | .19→.26 | 54.4 | 2.57 (0.70) | 2.14 |
| merit + upkeep 0.08 | 218 | 3.43 | 1.60 | 33% | 0.80 | .21→.27 | 50.7 | 2.40 (0.53) | 2.14 |
| catchup | 145 | 2.12 | 2.17 | 27% | 0.66 | .13→.17 | 55.0 | 2.50 (0.60) | 0.74 |
| hybrid | 225 | 3.77 | 1.83 | 37% | 0.76 | .07→.14 | 55.3 | 2.73 (0.80) | 1.18 |
| hybrid stipend 450 | 171 | 2.62 | 1.80 | 20% | 0.74 | .06→.12 | 57.6 | 2.73 (0.80) | 1.09 |
| merit prize 12 stipend 550 | 190 | 3.02 | 2.23 | 23% | 0.71 | .12→.17 | 54.3 | 2.60 (0.77) | 1.53 |
| **merit prize 12 stipend 550 maxOwners 2 (new default)** | 180 | 2.87 | 2.27 | 27% | 0.70 | .12→.17 | 53.5 | 1.97 (0.00) | 1.53 |
| hybrid maxOwners 2 | 181 | 2.99 | 1.80 | 30% | 0.75 | .07→.13 | 55.1 | 1.97 (0.00) | 1.11 |

Conclusions: old merit misses the income target (2.14); prize 12 / stipend 550 meets it (1.53) and also cuts the score
spread and the rank lock-in. Upkeep 0.08 is a pure sink that hurts spending without helping balance: keep it off.
Tier-3 spread only meets target with the production cap (`maxOwners 2`, lots capped to places left). Spending sits at
53–55%, just under the 55% target, in every config; the scripted managers hoard (they save for unlisted tier-3 parts),
so real agents probably spend more. If they do not, raise `startFunds` 1200 → 1400 rather than the stipend.

## Sponsor clauses, purse, round challenge (sims, 20 seeds 100–119, 6×3, defaults)
- Clauses (50 cr per battle, condition per discount family): per team-season prize 2256 cr, clauses 266 cr (best team
  490), round challenge 131 cr. Hit rates: family damage ≥250 35%, top two 36%, first KO 18%, 4+ rivals 19%,
  pit/count-out finish 11%, survive ≥35% hull 8%. Income leader/last 1.58 (≤1.8). First version (most damage in the
  family, ≥40) paid 41% and fed the leader (income ratio 1.76): changed to fixed thresholds.
- Round challenge bonus 250 → 150: scripted managers do not chase it, so the sim cannot measure convergence; the
  rehearsal showed all six chasing it, so the asymmetric clause is now the larger lever (up to 900 cr/season vs 150 per
  round shared).
- Championship purse 100 cr = 1 pt, max 10: hoarding test (`sim --hoarder KOR`: KOR buys nothing, the league issues its
  cheapest bot, no deals): KOR final score 241 → 32, rank 2.6 → 6.0. Hoarding is far from the best line. Caveat: the
  scripted teams end with ~3000 cr, so nearly everyone hits the 10-point cap (mean 9.9); LLM teams spent down to
  16–190 cr in the rehearsal, so for them the purse stays marginal and linear.

## Season 2 rules pass
- Economy defaults: stipend 450 (was 550), prizePerPoint 14 (was 12; 21 cr/pt at 6×2), pit crew 450/700/1000 (was
  300/500/800), machine shop and sponsorship disabled, auctions `lots` 2 general + showcase with `reserveMult` 0.75
  (showcase 0.4). Upkeep stays 0 (0.1 cut last place's bot to 0.75× of a round-1 bot).
- Sim metrics added: idle cash after each workshop (round 3+) ÷ that round's income; last place's final bot value ÷
  the field's average round-1 bot. Scripted managers stop buying once their ladder is complete, so idle cash rises
  in late rounds whatever the stipend/prize split: the <15% target needs LLM managers (or a sink) to judge.
- Pacts and spares settle on `BattleResult.aimed` (fallback: total damage). `aimedSeries` in deals.ts.
- `init --carry <id>` (`src/season/carry.ts`): `state.previous`, "Last season" block in draft / round-1 workshop
  briefings, draft order = reverse of last table, `season_intro.previous`.
- Council: expected-effect lines in the workshop briefing; `round_results.councilEffect` (`src/season/councileffect.ts`)
  shown in the next workshop briefing; motions `assist_split` vs `opening_bell` added as a pair.
- Dealmaker: `ledger.deals` (all settlements incl. council vote payments, trades, loans) vs payouts `deals` (battle
  deals only). s1 USA: 858 = 783 + 75 vote payment. The award now states the split.

## Round 3 (owner rulings, Season 1 = 6×2)
- **Purse cut** (points, text, finale data). Standings: points, wins, finishing blows, then funds (tie-break only).
- **Deal credit off** (`creditPerBattle` 0; text only appears when a season turns it on). Code kept for old seasons.
- **League match** (`deals.match`, `src/season/match.ts`): earned payment → recipient +50%; pact kept by both → each
  +25% of the bond; never when either side is a standings leader at offer time (leaders = top score, once >0);
  ≤50 cr of match per team per battle. Applied in `fight` after `settleDeal`; `DealRecord.match`/`matchTo`; counted in
  `RoundPayout.deals` and `ledger.deals`. Trivial deals stay blocked by `minAmount` 25 / `minDamage` 100. Colluding
  non-leaders can extract at most 50 cr each per battle (test). Sim 6×2: match 108 cr per season (18 per team), max
  one team-battle 50.
- **Hit-them pro rata** (`deals.damageProRata`): full at `min`, `floor(amount × dealt / min)` below, rest refunded;
  kill all-or-nothing.
- **Sponsors v2** (`sponsorDraft.perks`, `discount` 0, `src/season/goals.ts`): signature part + unique perk (8 engine
  perks from `src/data/perks.ts` → `Entrant.mods`, + league perk `pitcrew` +30% pit points) + unique style goal (50 cr).
  Goal hit rates (6×2, 30 seeds, picked goals only): first_ko 16%, roamer 15%, spread 18%, ring_out 24%, final_two 38%,
  fast_start 14%, giant_killer 21%, top_damage 19%, double_ko 16% (a second run with the engine changing under it gave
  top_damage 13%). fast_start needs hit events, so battles with that goal in play are recorded.
- **First knockout** (`points.first`, engine): in briefing scoring, rulebook, season intro, battle reports.
- **Lesson** ask rewritten: what we change or keep, and why; bad/good example in pit and workshop briefings.
- **Commentary v2**: report has a timeline and season context; commentary file `{calls, wrap}` (old array accepted);
  `battle_results.calls` added.
- 6×2 indicators (30 seeds): spend 55.0% of top kit, income leader/last 1.56, tier-3 max owners 1.97 (none >2),
  score leader/last 2.94, lead changes 2.03, Spearman 0.77, clauses 124 cr per team-season, challenge 134.

## Purse rework (after reh2: every team hit the 10-point cap) — superseded: purse cut in round 3
- Purse now counts credits held when the last battle ends + clause bonuses, excluding the final round's prize,
  stipend, challenge and showboat (they could never be spent), minus a loan the final payout cannot repay.
- 6×2, 30 seeds: purse points per team-season min 0.11, p10 1.5, p25 3.6, median 8.2, p75/p90 10; 42% at the cap
  (was ~100%). Scripted teams carry 1000+ cr out of the final workshop (they hoard for unlisted tier-3 rungs); LLM
  teams that spend down will sit well below the cap. Other 6×2 indicators unchanged: spend 54.1%, income
  leader/last 1.61 median, tier-3 max owners 1.93, score leader/last 2.91.
- Hoarder (6×3, KOR buys nothing, 20 seeds): KOR 35 points, rank 6.0, purse 10 (capped): hoarding still loses.

## Season length 6×2 (sims, 30 seeds 100–129, defaults)
- Prize rate scales with battles per round: `prizeRate = prizePerPoint × prizeRefBattles (3) / battlesPerRound`
  (18 cr/pt at 6×2), so a round's prize pool stays ~the same. Results: prize 2263 cr per team-season (6×3: 2256);
  parts spending 54.2% of the top kit (target 55–65; 6×3 54.6); income leader/last median 1.54, mean 1.58 (≤1.8);
  tier-3 max owners 1.93, none >2; score leader/last median 2.73, spread 130; lead changes 2.07; R2 leader wins 33%;
  Spearman 0.76; Gini .15→.21; clauses 187 cr (best 350), challenge 126 cr; purse mean 9.85 (cap binds again).
- Clause hit rates at 6×2: family damage 40%, top two 25%, first KO 18%, 4+ rivals 27%, pit/count-out 25%, hull 9%.

## Public lessons and rulebook engine rules
- `lesson` (≤25 words, `limitText` cleaned like statements, public) on workshop decisions from round 2 and pit
  decisions from the team's second battle; carried to `WorkshopCard.lesson` / `PitCard.lesson`. Too early → dropped
  with a warning. Notes stay private.
- `enginerules.ts`: the rulebook's "Engine rules you must know" section uses the first `src/lab/NOTES.md` section whose
  heading starts with "Rulebook", if the balance stream writes one; until then a 5-bullet fallback (overtime ramp,
  passivity clock, wall pin, flipped count-outs/srimech, counter-armour wear by fit).

## Known problems / notes
- Replay `hit` events used to miss damage-over-time (burn), so deal settlement scales each pair's hit series toward
  `result.damage` (≤ ×1.5). The lab notes say hit events now cover all credited damage, so the scaling is ~a no-op.
- Engine: a KO'd bot ends with hull 0 and often dead drive/motor; without help it is counted out at 8 s in the next
  battle. Season layer applies `pit.hullFloor` and `pit.coreFloor` (25%) as free league patches.
- Scripted managers hoard money when their next rung needs an unlisted tier-3 part, so sims understate spending.
- Bounty uses ranks only once somebody has scored (no ranks in R1B1).
- Defaults changed after sims: prizePerPoint 20→12, stipend 350→550, auction.maxOwners 0→2. Seasons store their
  config, so `seasons/ext1` keeps the old values; dry1/dry6 were regenerated with the new ones.
- Bot names come from the lab archetypes; shared rungs get a team name via `Personality.names` (KOR bar = Tiger Sweep).

## Deal credit line (rule — red team please audit)
New seasons (`deals.creditPerBattle` 100; undefined/0 = off):
- `dealCredit = min(creditPerBattle × battle number of the round, economy.stipend) − max(0, reserved − funds)`;
  `dealBudget = available + dealCredit`. Only deal escrow uses it (pit offers in `checkOffer`/`resolvePit`, pact
  acceptance in `resolveDiplomacy`). It is 0 outside battles (workshop, draft), so it can never buy parts, upgrades
  or bids; `available` (spendable cash) never includes it.
- Escrow beyond cash makes `reserved > funds`; a deal lost on credit leaves `funds` negative until the round payout.
  Total exposure in a round ≤ the guaranteed stipend, so the payout always covers it.
- `roundResults` settles the debt first (`RoundPayout.dealCredit` reports it; it was already deducted at settlement),
  then the league loan only out of what is left: funds after the payout are never negative, also in the final round.
- Collusion bound: a credit-backed payment from A to B is a gift of at most the credit line, paid out of A's own next
  payout — the same as a gift from A's cash after the payout, just earlier. Tests: `deal credit: a broke team…`,
  `deal credit in the final round…`.

## Red team (pre-LLM-season audit)
Rule changes that alter the economy are behind optional config fields that `DEFAULT_CONFIG` sets and older
`state.json` files lack (undefined = old behaviour), so `seasons/reh1` keeps its rules; pure bug fixes apply to every
season. Each finding has a `red team:` test in `tests/season.test.ts`.

1. **Prototype keys printed money (critical, all seasons).** `sell: ["constructor"]` passed `CATALOG[id]`/`inv[id]`
   checks via `Object.prototype`, sold for `NaN`, made funds `NaN`; every later `price > funds` test was false →
   unlimited buys/upgrades/bids (and `null` funds after JSON). Fix: `isPart()` (own-property) for every part id,
   own-property check for upgrades and inventory. Test: `"constructor"/"__proto__" part ids…`.
2. **Duplicate order lines bypassed `shop.maxQty` (all seasons).** The cap is now per part per round over all lines;
   a non-integer / non-positive qty drops the line instead of buying 1. Test: `per-part quantity limit…`.
3. **Buy-to-resell money pump (new seasons: `economy.resaleCapOfPaid` 0.9).** machine_shop L3 bought at 0.76 and resold
   at 0.80 of market; offers (−15/−20%), sponsor discounts, the showcase reserve (50% of list) and the +8%/unit demand
   bump (unbounded with duplicate lines) made it 50–90% per round, risk-free. Fix: per-unit cost basis
   (`TeamState.paid`), a unit sells for min(resale rate × market, 90% of what was paid); free parts sell for 0.
   Speculation for use (buy cheap now, field later; deny rivals) is untouched. Test: `buy-to-resell never returns…`,
   `free parts…`.
4. **Free league loans (new seasons: `economy.leagueIssueFirst`).** Spend everything on extras, own no core parts →
   the league issued core parts (even a Bastion when the extras were heavy) on a zero-interest loan, never repaid if
   done in the final round. Fix: the league issue is costed in the plan and paid first; shop buys are dropped from the
   end of the list until it is covered. Test: `spending everything on extras…`.
5. **Gift deals (target fix all seasons; floors new seasons).** `damage`/`kill` contracts could target the sender
   (pay me to hit me = gift); `min: 1` damage and 1-cr deals were trivially true (also farm *Word Is Bond*). Fix:
   target must be a third team; `deals.minDamage` 100, `deals.minAmount` 25. Test: `deals — no target equal…`.
6. **Pact betrayal as a free transfer (new seasons: `deals.pactVictimShare` 0.5).** Colluders could move a whole bond
   by a deliberate 31-damage "betrayal". Now the betrayer still forfeits the full bond but the victim gets half; the
   rest is a league fine (`DealRecord.fine`, counted in `RoundPayout.deals`). Test: `deliberate pact "betrayal"…`.
7. **Spare paid to a bot knocked out in seconds (new seasons: `deals.spareProRata`).** Payment is pro-rated by the
   share of the sparing window (until the sender is out or < minBots remain) the recipient was still in the fight.
   Same test as 6.
8. **Free mid-round heal by benching (new seasons: `pit.benchKeepsDamage`).** Condition was tracked only for the bot
   fielded last, so B2 swap drive A→B (40 pts) and B3 swap back gave A full HP. Benched damaged units are remembered
   (`TeamState.benched`, cleared at round start); storage hands out fresh units first. Test: `benching a damaged part…`.
9. **Prompt injection / smuggled paragraphs (all seasons).** Messages and statements kept newlines (fake `## Rules`
   sections in rivals' briefings), words were whitespace-split (`a-b-c-…` = 1 word), no char budget, invisible
   characters passed. Fix (`safetext.ts`): one clean line, words = letter/digit runs, budget `maxWords ×
   messages.charsPerWord` (12); bot names, plan names and rule labels cleaned too. Briefings print every rival text as
   `«…»` with a notice that it carries no league authority (also re-cleans text stored before the fix).
   Test: `rival texts cannot smuggle…`.
10. **Draft comment** (new `draft.ts`): was whitespace-word clipped with no char budget and printed raw inside a table
    cell of rivals' briefings (`|` broke the table). Now `limitText` + `«…»` fencing.
11. **Sealed information on disk (open, harness).** Every briefing now states the integrity rule (read only your
    briefing and `rulebook.md`), but `state.json`/`show.json` (pit scene = every rival's build during diplomacy, i.e.
    free scouting L2; tactics; notes; offers) and `decisions/` (scripted teams' decisions are written when the phase
    opens) are readable by any agent with folder access. The harness must give each agent only its own briefing,
    the rulebook and its own decision path.

Checked and sound (red team): auction funding (a bid must fit after sells/upgrades/buys and is re-checked at
resolution; losing bids cannot block lots because a team keeps only its first win and the rest pass on), escrow (one
deal per battle, pact acceptance checked in order against what is left), deal settlement conserves credits (except
the explicit fine), repairs capped at max HP and pit points, fitting more units than owned (engine `validateBuild`),
prototype keys in build/repairs/deals/reactions/truces (rejected or ignored, no crash), simultaneous phases (no
briefing reads a same-phase decision; scripted examples use only the team's own state), atomic state writes and
deterministic re-resolution after a crash. Economy sim after the fixes (10 seeds): spend 53.5% of top kit, income
leader/last 1.76, tier-3 owners 2.0, 0 fallbacks.

## League council, part trades and loans (round 4)
Files: `council.ts`, `trades.ts` (logic); small hooks in `phases.ts` (round intro tables, workshop counts, battle intro
shows the rule, fight passes `rules`/`council` to the engine, defers vote deals, settles part deals, returns loans),
`decisions.ts` (`council` vote, `trade`/`loan` offers, `vote` condition, borrowed units excluded from selling),
`pit.ts` (pit-point multiplier, free swaps, parts traded away are not benched), `market.ts` (borrowed units are not
"owned" for the tier-3 cap), `deals.ts` (escrow/description delegation), `briefing.ts`, `managers/scripted.ts`.
Config: `council: { enabled, solidarity, pool? }`, `trades: { enabled, maxPartsOut }`, both on in `DEFAULT_CONFIG`,
absent (= off) in seasons created earlier, so `seasons/reh1` is unchanged.

- **Council.** Round r < rounds: two motions drawn by seed (not the pair being voted this round). Lobbying in round r
  (messages, `payment` with `condition: {type: "vote", motion}`), vote `council: "A"|"B"` in round r+1's workshop;
  majority of votes cast; tie → the vote of the lowest-ranked team that voted; nobody votes → A. The motion applies to
  every battle of round r+1. Votes are public in the workshop scene (`council: CouncilVote`), the motions in the round
  intro (`council: {forRound, motions}`), the rule in force in each battle intro (`rule`). Pool (11): bounty hunt,
  hazard surge, early overtime, first blood premium, soft plates, no camping (engine `BattleConfig.council`), headhunter,
  grinder (`BattleRules`), lean pit, open garage, solidarity fund (season). None names a team; solidarity pays the two
  lowest-ranked teams at round start (`RoundPayout.council`), which is the only motion that moves money.
- **Vote payments** are escrowed at the round-r battle (sender's reservation stays through round results and round
  intro), settled at the count: paid if the recipient's counted vote matches, refunded otherwise
  (`CouncilVote.deals`, also in `dealLog`). No league match (the recipient's cost is its vote). Not offered in the last
  round (nothing lobbied).
- **Trades and loans** are the pit message's deal (`kind: "trade" | "loan"`), answered in diplomacy, settled after that
  battle in `fight()` (outcome `paid` = done, `refunded` = called off, so `viewer/check-show.cjs` accepts them). A loan
  returns after the borrower's next battle (`DealRecord.returnsAfter`, `SeasonState.loans`), across a round boundary if
  needed, with its damage (mid-round it lands on the lender's bench).

Exploits considered and how each is closed (each has a `trade:`/`council:` test):
1. *Promise a part you do not have / promise it twice:* ownership checked at offer, at acceptance (wanted parts) and at
   settlement; the second of two deals for one unit is called off and both escrows are released.
2. *Pump the resale cap through a gift chain:* the received unit's basis = min(value actually paid for it, the giver's
   basis for the unit it hands over; free units carry 0), so the pair's total basis never grows; a gift resells for 0.
3. *Strip a team / leave a team unable to fight:* each side's kept parts must still make `starterBuild`; after loans
   return, `ensureFieldable` runs for every team.
4. *Launder a borrowed part:* borrowed units are excluded from selling (`ownInventory`), from trade/loan offers
   (`ownFree`) and from the tier-3 owner count.
5. *Mass transfers / dumping:* at most `trades.maxPartsOut` (2) units out per team per round, ≤ 4 units per trade,
   amount ≤ `deals.maxAmount`; no league match on any part deal or vote deal.
6. *Sell a sponsor's free signature part:* trade refused, loan allowed. Tier-3 trades respect `auction.maxOwners`.
7. *Mint credits:* every settlement moves cash between the two teams only (escrows released first); tests check total
   funds and per-id part counts before and after.
8. *Rig the council:* a motion never hands points or money to a named team; ties favour the last-placed voter (the
   owner's catch-up intent); a vote deal pays only for a counted vote.

Open (owner): the price of a trade is free (owner's call), so an overpriced trade is a cash gift bounded by
`deals.maxAmount` per battle and the parts-out cap — same as an unconditional payment would be. The "extra showcase
lot" motion idea was replaced by season motions because lots are rolled at the round intro, before the count.
Sims (6 seeds, 6×3 defaults, scripted): 29 trade and 31 loan offers, 7 trades and 20 loans done; 13 vote deals
offered, 8 paid; 30 counts (15 majority, 15 tie-breaks); no escrow, loan or borrowed unit left at season end, no
negative funds.

### Follow-up after reh3 (no part deals, 6–0 vote)
- Second offer slot: pit `partDeal` `{to, kind: "trade"|"loan", …}` + optional `partNote` (≤10 words); `message.deal`
  rejects trade/loan (and `partDeal` rejects payment/pact) with a pointer to the other slot. The part offer is its own
  row in the diplomacy scene's `messages` (text = `partNote` or `partOfferLine`, ≤10 words). Diplomacy answers take
  `part: true|false`; required only when one sender made both kinds of offer. Deal id suffix `-part`.
- Borrow requests: `{"kind":"loan","part":id,"amount":fee,"borrow":true}` — sender borrows and escrows the fee, the
  recipient lends (its ownership, parts-out cap and legal-bot checks at offer, acceptance and settlement).
- Pit briefing "Parts market": own bench with shop vs buy-back price, rivals' benches, scarce parts with holder,
  catch-up line when the leader is >20% ahead of second, four worked JSON examples.
- Council ballots are opposed pairs (`PAIRS`); lean pit is no longer drawn; motion texts say who gains; the workshop
  briefing names likely gainers per side (`likelyGainers`). Scripted teams vote for the side they gain from.
- Sims (6 seeds, 6×2 scripted): 136 part offers, 58 done (23 trades, 35 loans); 30 counts, all 30 split.

### Season 2 diplomacy pass (after Season 1: 2 of 27 part offers done)
- Fit-aware parts market (`fitOn`, `availability`, `benchOf` in trades.ts): buyer side first (rival bench parts that fit
  your bot as fielded: free hardpoint of the right side/size, plate facing, bay, or core replacement, payload checked by
  `validateBuild`), then your bench with the rivals who can mount each part; buy/borrow examples before sell/lend.
- Advisory warnings (offer still sent) when the recipient cannot mount the part, already owns an unfitted one, or the
  price/fee is above shop price.
- Grudge wager (`wager.ts`): `{"kind":"wager","amount":N,"on":"outlast"|"damage"}` in `message.deal`; both escrow N; winner
  takes N from the loser (`paid`, transfer loser → winner), tie or a team not in the battle = `refunded`; no match.
- Scripted: offers aimed at teams that can mount the part, acceptance likelier when it fits, occasional wagers.
  Sim (6 seeds, 6×2): 139 part offers, 75 done (34 trades, 41 loans); 11 wagers offered, 3 accepted and settled.
- Pact cap (`pacts.maxRivals` 2; absent in older states = no cap): `pactCap` in deals.ts, applied in `resolveDiplomacy`
  before the answer loop; capped pacts end `void` with a note; budget and part voids now carry a `void: …` note too.
  The cap set is computed from accepted answers before budget checks, so a pact admitted by the cap that then fails its
  escrow does not free its slot for a smaller one (rare; noted, not handled).
- Season 3 pass: hit contracts (`contracts: {maxAmount 150, maxPerTarget 2}`; absent = no limit): damage/kill payment
  offers clamped with a warning; `contractCap` (deals.ts) voids accepted contracts beyond two per target, largest stand,
  note "void: two contracts already target X this battle". Bounty hunt now doubles the leader bounty (`leaderBounty` 2).
  Parts market lists rivals' spares only, marks parts the reader owns. Wager line and example in the pit briefing;
  spare pro-rata and contract limits stated with the payment rules (match cap was already stated in `matchLines`).
- Pit boosts (`boosts.ts`; config `boosts: {enabled, perBattle 1}`, absent = off): `"boost": "<id>"` in the pit decision,
  paid at pit resolution after deal escrows, armed for that battle only via `withBoost` (perk × boost, clamped 0.5–1.5),
  shown on `PitCard.boost`, in the booth digest and as `RoundPayout.boosts` (counted in `total`; spending also goes to
  `ledger.upgrades`, the ledger has no boost field). Items: nitro 140, cells 110, wrap 160, boots 120, loaders 180.
