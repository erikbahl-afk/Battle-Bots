# Iron Summit — design spec

Six national robotics teams (South Korea, Japan, Germany, USA, France, Brazil), each run by an AI
"team principal", fight a season of free-for-all robot combat. The product is a **watchable show**:
you see what each AI bought, what it planned, what it said to rivals, the fight itself, and how its
thinking changed afterwards.

Contracts live in `src/shared/types.ts`. This file is the source of truth for rules and flow.
Numbers marked *(tunable)* live in `src/season/config.ts` or `src/engine/constants.ts` and are
expected to change during balance passes — never hard-code them elsewhere.

## 1. Architecture

```
src/shared   contracts, RNG, team info                      (no dependencies)
src/data     parts catalog                                   (data only)
src/engine   deterministic battle sim → BattleResult + Replay
src/arena    random arena generator (venues, hazards, events)
src/season   economy, shop, pit, diplomacy, briefings, validation, show assembly
src/lab      scripted archetypes + bulk sims for balance
src/cli      battle / season / lab command-line tools
viewer/      static web viewer (plays seasons/<id>/show.json + replays)
seasons/<id> one folder per season: state, briefings, decisions, replays, show.json
```

- The sim is headless and deterministic: same `BattleConfig` → same result. Only `Rng` from
  `src/shared/rng.ts` may be used for randomness.
- The AI agents are **not** in the loop at watch time. Each phase the season CLI writes a briefing
  per team, an agent writes a decision JSON, the CLI validates and resolves it. Everything the
  viewer shows is recorded in `show.json` and replay files.
- Agents never pilot in real time. They write **tactics**: an ordered rule list their bot executes.

## 2. Season flow

`rounds` × `battlesPerRound` (default 6 × 3; season 1 runs 6 × 2) *(tunable; nothing assumes 6 or 3)*. Each round is held at a
**venue** (theme) that biases the hazards of its arenas; each battle gets a freshly generated arena.

Per round:

1. **round_intro** (system) — market prices move, shop stock / private offers / auction lots rolled, sponsor
   challenge announced. Round 1 (or with `venueDraft` off): random venue, known to all. From round 2 with
   `venueDraft` on: the team ranked last gets two random venue options (scene shows `venue: null`,
   `venueOptions`, `venuePicker`).
   **Sponsor draft** (round 1 only, `sponsorDraft.enabled`): after the round-1 intro, phases `draft-1` … `draft-6`, one
   team per phase in a seeded random order, each picking one of N+2 sponsor packages (see §4). The `draft` scene
   (`picks`, `unpicked`) is pushed after the last pick. Seasons created without the config skip it.
2. **workshop** (agents, simultaneous) — sell, buy upgrades, buy shop parts, sealed bids on auction lots, venue pick
   (drafting team only). Resolves sells → upgrades → shop buys (list order) → auctions. The venue is revealed in
   the workshop scene (`venue`, `venuePickedBy`). The league auto-issues the cheapest missing core parts if a team
   cannot field a legal bot (zero-interest loan for the shortfall, repaid from payouts).
3. For each battle:
   1. **battle_intro** (system) — arena generated and revealed (lineup patched with the fielded bots after pit).
   2. **pit** (agents) — build from owned parts; repairs/swaps with pit points (battle 1: fresh, swaps free);
      one message (≤10 words, one recipient) optionally carrying a **deal**; broadcast statement.
   3. **diplomacy** (agents) — read messages, accept/decline deal offers, write final tactics (truces), private reactions.
   4. **battle** (system) — simulate (always recorded when any deal was accepted: settlement reads the hit events).
   5. **battle_results** (system) — scores, standings, deal settlement, awards, commentary.
4. **round_results** (system) — payouts (incl. sponsor clauses), sponsor challenge winner, standings. After the last
   round's payout the **championship purse** converts banked credits to season points.

After the last round: **finale** (agents give a closing reflection; the scene carries `purse`). Agent calls per round: 6 × (1 + 2 × battlesPerRound).

State lives in `seasons/<id>/state.json` (`src/season/state.ts`), a cursor `{phase, round, battle}`. Every phase's
randomness comes from `Rng(hash(seed + ":" + phaseKey))`, so a season is reproducible and resumable at any phase.

## 3. Battle rules

- Free-for-all, all six bots. A bot is out when its hull hits 0 (KO), it falls in a pit, it is
  immobile for `countOut` seconds, or the sudden-death zone finishes it.
- **Sudden death**: from `suddenDeath.start` the safe zone shrinks; outside it bots take
  escalating damage. Hard `timeLimit`; survivors at the limit rank by hull fraction, then damage dealt.
- **Scoring per battle** *(tunable)* — all multiplied by the round multiplier:
  - Placement: 10 / 6 / 4 / 2 / 1 / 0 (winner first).
  - Kill: 2 points to whoever lands the finishing blow (pit/hazard deaths credit the last bot
    that shoved or damaged the victim in the previous few seconds; otherwise nobody).
  - Damage pool: 10 points split between bots in proportion to damage dealt.
  - Bounty: +3 for finishing the standings leader, +1 for the runner-up.
  So half of the aggression reward is finishing blows (kill-stealing pays) and half is damage
  (grinding pays); hiding scores placement only.
- **Round multiplier**: `1 + 0.15 × (round − 1)` *(tunable)*.
- **Damage model**: every fitted part has HP. Six armour facings (front/rear/left/right/top/bottom)
  each take one plate; a plate blocks a fraction of each damage type until it breaks. Damage that
  gets through hits the hull and may also hit a component on that side. Damaged components
  perform worse (performance = 40%–100% scaling with HP; 0 HP = dead). Four damage types:
  kinetic, pierce, thermal, electric. Thermal also builds heat (overheat shuts weapons down);
  electric also drains energy and stuns controllers.
- **Truces**: tactics may declare truces. A bot will not target or fire on a team it holds a
  truce with. Mutual truces are **pacts**; the sim records who honoured or betrayed them in a
  public ledger.

## 4. Economy *(all tunable in `src/season/config.ts`)*

- Start: 1200 credits each, no parts. **Parts persist** all season.
- **Repairs between rounds are free**: everything is restored at round start. Within a round damage carries over
  and pit points repair it. League safety rule: a bot starts every battle with at least `pit.hullFloor` (25%) hull and its drive, motor, power
  and controller at `pit.coreFloor` (25%) or more, so a bot can always move.
- **Payout after each round** (`RoundPayout`): `prize` + `stipend` (550 + sponsorship) + `bonus` (sponsor challenge,
  150) + `showboat` (Pyro showboat kit: +25 per battle fought, +45 per finishing blow) + `clause` (sponsor clauses earned
  in the round's battles) − `upkeep` − `loan` repayment. `deals` is the net of deals settled during the round (already
  credited after each battle) and is included in `total`; `dealCredit` reports deal credit covered by this payout.
  `economy.mode`: `merit` (prize = rate × round score), `catchup` (same pool, split by weights 1..6 inversely to round
  rank), `hybrid` (half each). Default `merit`. Rate = `prizePerPoint` (12) × `prizeRefBattles` (3) / `battlesPerRound`,
  so a round's prize pool does not shrink with fewer battles (18 cr per point at 6 × 2).
- **No championship purse** (cut in round 3): money left at the end is worth nothing. Standings order: points, wins,
  finishing blows, then funds (tie-break only).
- **Upkeep** (optional money sink, OFF by default): `upkeepRate` (e.g. 0.08) × current market value of the parts of the
  bot fielded in the round's last battle, charged at round end.
- **Selling**: 50% of the current market price (machine shop: 60/70/80%), but never more than
  `economy.resaleCapOfPaid` (90%) of the price actually paid for that unit (cost basis per unit in `TeamState.paid`;
  free parts sell for 0; the highest-basis unit is sold first). Buying to resell can never make money.
- **Quantity**: at most `shop.maxQty` (4) units of one part per team per round, summed over all order lines.
- **League issue first** (`economy.leagueIssueFirst`): if the orders would leave no legal bot, the league issue is costed
  in the plan and paid before shop buys (dropped from the end of the list) and bids, so the zero-interest loan only
  covers teams that truly cannot pay.
- **Market**: price multiplier per part in [0.6, 1.8]. At each round intro (rounds 2+): +8% per unit bought last round,
  −6% if nobody bought it, then 10% drift back toward 1.0; every round 2–3 random parts get a shock (sale −25% /
  shortage +25%).
- **Shop stock per round**: all `core` tier-1/2 parts + a random 60% of the other tier-1/2 parts. Each team gets 4
  **private offers** (tier-1/2 parts not in general stock) at −20%, dealt round-robin so no part is offered to two teams
  while the pool lasts, leaning away from parts many teams own, parts the team owns and families already in its offers.
  Machine shop discount applies to shop and offers.
- **Sponsor draft v2** (round 3 default, `sponsorDraft.perks: true`, `discount: 0`): N+2 packages, each = a free
  **signature part** (distinct, spread over part families) + one **unique perk** (`SponsorInfo.perk {id,name,desc,mods}`:
  the 8 engine stat perks of `src/data/perks.ts`, passed to the engine as `Entrant.mods`, plus the league perk *Pit Crew
  Contract* = +30% pit points) + one **style goal** (50 cr per battle met, not tied to parts; no two packages share a
  perk or a goal). Goals (`src/season/goals.ts`): first knockout (engine `firstBlood`); drove furthest (`distance`) of
  the bots that dealt ≥10% of the battle's damage; ≥25 damage to 4+ rivals; finished a rival by pit or count-out; top
  two; most damage in the first 20 s (hit events; such battles are recorded); finished a rival ranked above you; most
  damage in the battle; two or more finishing blows. Sim hit rates (6×2, 30 seeds): 14–38% per battle.
- **Sponsor draft v1** (seasons created before round 3): a free **signature part** (tier-1/2 weapon or module, list 180–290 cr), **−20% on one part family** in the shop all
  season (families from catalog fields: spinners, saws/hammers/crushers, rams/wedges/flippers, guns, thermal, electric,
  deployers, armour, drives+motors, modules; it does not stack with the offer discount, the larger applies; auctions
  excluded), and a **per-battle clause** (50 cr, paid with the round payout, judged exactly from `BattleResult`):
  weapon families → ≥250 damage with that family; rams/wedges/flippers → a pit or count-out finish credited to you;
  deployers → ≥25 damage to each of 4+ rivals; armour → survive with ≥35% hull; drives → first finishing blow;
  modules → top two. Later picks get +40 cr per position. Sponsors are public (`Show.sponsors`).
- **Tier-3 parts are sold by sealed-bid auction only** (`AuctionLot`): `auction.lotFraction` (35%) of the tier-3 parts
  are listed each round with 2 units each, reserve = current market price, plus one **showcase lot**: a single unit of a
  tier-3 part not otherwise listed, reserve 50% of list. First-price sealed bids; highest wins; ties go to the
  lower-ranked team; **a team wins at most one auction unit per round** (deferred acceptance: it keeps the lot listed
  first in its own order list, the other units pass to the next bidder); losing bids cost nothing; every bid is
  revealed in the workshop scene. A bid must fit in the funds left after sells, upgrades and shop buys.
  **Limited production**: `auction.maxOwners` (default 2; 0 = off) stops listing a tier-3 part once that many teams own
  one, and a lot never offers more units than owner places left.
- **Scarcity is a design goal**: by the final round no team should own everything it wants (targets and measured
  numbers: `src/season/NOTES.md`, "Economy sims").
- **Sponsor challenge**: one per round (most damage, most kills, first blood, pit kills, giant killer, underdog purse,
  word is bond, still standing, moneyball), bonus 150; ties go to the lower-ranked team. *Word is bond* counts distinct
  partners whose deal the team honoured, only for deals at risk (both bots in the fight with 3+ left for ≥15 s).

### Base camp upgrades (levels 1–3, cost 300 / 500 / 800)

| id | effect per level |
|---|---|
| `pit_crew` | pit points per battle break: 150 base → 250 / 350 / 500 |
| `scouting` | in the diplomacy briefing: L1 the builds 2 random rivals field this battle; L2 all rivals; L3 + rivals' last tactics and who messaged whom last battle |
| `telemetry` | own battle report: L0 result only; L1 damage by source/type and rule usage; L2 + timeline and damage matrix; L3 + rivals' rule usage |
| `machine_shop` | shop prices −8% per level; resale up to 60 / 70 / 80% of market (base 50%), always capped at 90% of the price paid |
| `sponsorship` | stipend +80 / +160 / +260 per round |
| `sim_lab` | practice sims before each battle on the battle's arena against rivals' last fielded builds/tactics: L1 3 sims of the main tactics; L2 6 sims and 1 `variant`; L3 10 sims and 2 variants. The candidate with the best average points is fielded; the report appears in the next pit briefing |

### Pit rules

Pit points per battle break come from `pit_crew`. Each slot whose part changes versus the bot fielded last battle costs
40 points (free before battle 1 of a round); swaps are paid first, an unaffordable set of swaps makes the build invalid.
A part moved to another slot keeps its damage; a part taken from storage is fresh unless it was benched damaged earlier in
the same round (`pit.benchKeepsDamage`: benched HP kept in `TeamState.benched`, cleared at round start; fresh units are
used first). Then 1 point restores 1 HP; reviving
a destroyed part costs +30. Points not assigned in `repairs` are auto-spent hull → drive → motor → power → controller →
sensor → weapons → modules → armour. After that the league tops up, for free, the hull and each core part (drive,
motor, power, controller) to at least 25% HP (`pit.hullFloor`, `pit.coreFloor`), so a bot never starts a battle unable
to move.

### Deals

A message may carry one `DealOffer`; there are no unconditional gifts. Lifecycle: offered in the **pit** decision (the
amount is reserved from the sender's deal budget; it must be covered and ≤ `deals.maxAmount`), answered in the
recipient's **diplomacy** decision (`deals: [{from, accept}]`; no answer = declined; a pact the recipient cannot bond =
`void`; declined/void releases the reservation), settled right after the battle. Deals are zero-sum between the two teams,
except the league fine on a broken pact. Every deal carries ≥ `deals.minAmount` (25); `damage`/`kill` targets must be a
third team (not the sender or the recipient) and `damage` needs `min` ≥ `deals.minDamage` (100): trivially true
conditions would be gifts in disguise.

- `payment`: paid to the recipient if the condition holds, else refunded. `spare`: the recipient deals ≤
  `deals.tolerance` (30) effective damage to the sender while 3+ bots remain; `damage`: `result.damage[recipient][target]`
  ≥ `min`; `kill`: the recipient has finisher credit on `target`. With `deals.spareProRata`, a spare payment is
  pro-rated by the share of the sparing window (until the sender is out or fewer than 3 bots remain) the recipient was
  still in the fight.
- `pact`: both escrow `amount`. The betrayer is the first whose cumulative damage to the other passes the tolerance while
  3+ bots remain; it forfeits its whole bond, `deals.pactVictimShare` (50%) goes to the victim and the rest is a league
  fine (`DealRecord.fine`, in the betrayer's `RoundPayout.deals`), so a staged betrayal is not a free transfer; the
  victim's bond is returned; nobody → both returned (`honored`).
  Retaliation after being betrayed is free.
  **Pact cap** (`pacts.maxRivals` 2, new seasons): a team holds accepted pacts with at most two different rivals per
  battle; accepted pacts are admitted largest bond first (ties: deal order), two pacts within one pair count once, and
  a pact that does not fit is `void` with `DealRecord.note` ("void: FRA already holds two pacts…"); other voids also
  carry a `void: …` note.
- "While 3+ bots remain" = up to the time of the elimination that leaves two bots. Per-pair damage over time is summed
  from the replay's `hit` events, scaled up (at most ×1.5) toward the `result.damage` total because hit events omit
  burn damage-over-time.
- **Hit-them payments** (`deals.damageProRata`, new seasons): a `damage` payment pays in full at `min` and pro rata
  below it (`floor(amount × dealt / min)`), the rest refunded; `kill` stays all-or-nothing.
- **League match** (`deals.match = { payment: 0.5, pact: 0.25, capPerBattle: 50 }`): an earned payment brings the
  recipient +50% of the amount from the league; a pact kept by both returns each bond +25%. Only when neither side is a
  standings leader when the deal is offered (no leader before anybody scores; ties at the top are all leaders); at most
  50 cr of match per team per battle. Recorded on `DealRecord.match` (total) and `matchTo` (per team), included in
  `RoundPayout.deals`. Briefings explain it in three lines with a worked example.
- **Deal credit** (legacy, **off by default since round 3**: `creditPerBattle` 0; no briefing text when off; 100): deal budget = spendable cash + credit, credit = min(100 × battle number
  of the round, stipend) − escrow already beyond cash. It backs deal escrow only (0 in the workshop: never parts). A deal
  lost on credit leaves funds negative until the round payout, which settles it first (`RoundPayout.dealCredit`), so funds
  never end a payout negative, final round included.
- A truce with `onlyIfDeal: true` is stripped before the battle unless a deal between those two teams was accepted.
  Accepting a deal never inserts truces: honouring it is each team's choice, judged on damage actually dealt.

### League council *(config `council`; new seasons)*

At each round intro except the last, the league tables two motions (A, B) for the next round's battles, drawn by seed
from an 11-motion pool in `src/season/council.ts` (engine overrides via `BattleConfig.council` — bounty hunt, hazard
surge, early overtime, first blood premium, soft plates, no camping; scoring via `BattleRules` — headhunter, grinder;
season effects — lean pit, open garage, solidarity fund). Teams lobby during the round with messages and **vote
payments** (`payment` with `condition: {type: "vote", motion}`: escrowed at that battle, settled at the count — paid if
the recipient voted as agreed, refunded otherwise; no league match). The next workshop decision carries
`council: "A" | "B"`; majority of votes cast wins, a tie goes to the vote of the lowest-ranked team that voted, nobody
voting = A; the winner applies to every battle of that round. No motion names a team or pays one directly. Show:
`round_intro.council`, `workshop.council` (votes, tally, result, settled vote deals), `battle_intro.rule`,
`RoundPayout.council` (solidarity stipend).

### Part trades and loans *(config `trades`; new seasons)*

The pit message's deal may be a **trade** (`give` / `want` part-id lists, one entry per unit, `amount` ≥ 0 paid by
`payer` "sender" | "recipient") or a **loan** (`part`, fee `amount` paid by the borrower). Answered in diplomacy like
other deals (still one offer per team per battle); settled after that battle (parts usable from the next pit). A loan
returns after the borrower's next battle with its damage, across a round boundary if needed. Guards: ownership checked
at offer, acceptance and settlement (a part promised twice moves once); at most `trades.maxPartsOut` (2) units out per
team per round; both sides must keep a legal bot; borrowed units cannot be sold, traded or lent on; sponsor signature
parts can be lent, not traded; tier-3 trades respect `auction.maxOwners`; the received unit's resale basis is
min(value actually paid, the giver's basis), so gifts resell for 0; no league match. `DealRecord.parts` lists the units
moved, `returnsAfter` the loan's return battle. Part deals use a **second offer slot** (`partDeal` in the pit decision, plus optional `partNote`), so a team can send one payment/pact and one part deal per battle; a loan with `"borrow": true` is a borrow request (sender pays the fee, recipient lends). Diplomacy answers carry `"part": true` for a part deal. Council ballots are opposed pairs (headhunter/grinder, hazard surge/no camping, early overtime/soft plates, bounty hunt/solidarity, first blood/open garage); lean pit is not drawn.

## 5. Agent decisions

`season.ts step` writes `seasons/<id>/briefings/<phase-key>-<TEAM>.md` and expects
`seasons/<id>/decisions/<phase-key>-<TEAM>.json`. Phase keys: `draft-1` … `draft-6` (one waiting team each),
`R1-workshop`, `R1B1-pit`, `R1B1-diplomacy`, …, `finale`.
Agents may read only their own briefing and `seasons/<id>/rulebook.md` (full rules, catalog tables, tactics manual).
Every briefing states this rule, and that the league audits file access (opening any other season file forfeits the
team's points for that battle; the audit itself is done by the harness), but the CLI cannot enforce it: `state.json`, `show.json` and the `decisions/` folder (scripted
teams' decisions are written as soon as a phase opens) reveal sealed information, so the harness must sandbox each agent.

Public texts (messages, statements, reactions, reflections, bot names, plan names, rule labels) are cleaned to one plain line
(`src/season/safetext.ts`): control/invisible characters and line breaks removed, markup neutralised, words counted as runs
of letters/digits, at most `messages.charsPerWord` (12) characters per allowed word. Briefings print every rival-written
text fenced as `«…»` under a notice that it is untrusted and carries no league authority.

```jsonc
// draft (one team per phase)
{ "pick": "sp_kestrel", "comment": "≤25 words for the broadcast", "notes": "…" }   // missing/invalid → first remaining

// workshop
{ "buy": [{ "part": "wp_drum", "qty": 1 }, { "part": "mo_twin", "bid": 480 }],  // bid only (and required) for auction lots
  "sell": ["ar_steel"],                                           // part ids, one unit each
  "upgrades": ["pit_crew"],                                       // buys the next level of each
  "venue": "foundry",                                             // only the drafting team; missing/invalid → first option
  "council": "A",                                                 // round 2+ when a ballot is open; missing/invalid = abstain
  "statement": "≤40 words for the broadcast",
  "lesson": "≤25 words, public: what we will change or keep, and why (not a recap)",   // optional, round 2+ → WorkshopCard.lesson
  "notes": "private notebook, ≤3000 chars, returned verbatim in the next briefing" }

// pit
{ "build": { /* BotBuild */ },
  "repairs": [{ "slot": "hull", "points": 120 }],                 // optional; rest auto-spent
  "message": { "to": "USA", "text": "ten words max",
               "deal": { "kind": "payment", "amount": 120, "condition": { "type": "spare" } } },   // deal optional; message may be null
  // other deals: {"kind":"payment",…,"condition":{"type":"vote","motion":"A"}} | {"kind":"trade","give":[…],"want":[…],"amount":0,"payer":"sender"}
  //              | {"kind":"loan","part":"ar_titanium","amount":40}
  "statement": "≤40 words: what we changed and why",
  "lesson": "≤25 words, public: what we will change or keep, and why", // optional, from the team's 2nd battle → PitCard.lesson
  "notes": "…" }

// diplomacy
{ "tactics": { /* Tactics; truces may carry "onlyIfDeal": true */ },
  "variants": [ /* extra Tactics, only with sim_lab L2+ (1 at L2, 2 at L3) */ ],
  "deals": [{ "from": "USA", "accept": true }],
  "reactions": [{ "about": "USA", "stance": "accept|ignore|reject|deceive", "comment": "≤25 words" }],
  "notes": "…" }

// finale
{ "reflection": "≤60 words" }
```

Validation (`season.ts validate --id s1 --team USA`, exit 1 on errors) is forgiving line by line (bad order lines are
dropped with a warning, texts truncated, invalid deals dropped) but strict on builds (`validateBuild` with owned parts,
plus affordable swaps) and tactics (`validateTactics` against the fielded build). `step` advances only when all six
decisions are valid; `step --force` applies fallbacks for missing/invalid ones: no orders / previous build (or the best
build from owned parts, or league-issued parts) / previous tactics (or `DEFAULT_TACTICS`) / "No comment.".
`step` prints `{phase, waiting:[{team, briefing, decision}], invalid:[{team, errors}], done}` (plus `resolved`,
`warnings`, `fallbacks`). `init --external USA,JPN` makes the other teams scripted (their decisions are written
automatically).

Briefings are self-contained: situation (round/battle, multiplier, standings, funds, base camp, sponsor challenge),
owned parts with one-line stats, the shop/offers/auction tables with your prices (workshop), the arena description
(pit/diplomacy), bot condition and pit maths, build/slot conventions, public rival info (last fielded builds, results,
statements, settled deal ledger, truce incidents), scouting intel, the last battle report at the team's telemetry level,
messages and deal offers received with their exact consequences (diplomacy), the team's notes verbatim, its own result
history, the rules for the phase, the exact schema, a complete legal example (validated before it is printed), and
common mistakes. The diplomacy briefing embeds the full tactics manual (`tacticsReference()`) and three short,
contrasting style examples (brawler, kiter, controller; varied per team and battle, validated against the bot) labelled
as format references only. From round 2 the workshop briefing shows what the whole field bought last round. The pit
briefing has "what a deal can do for you" (three deals priced against the team's deal budget, escrow-back rule,
minimums); the diplomacy briefing shows each incoming offer as must / earn / risk. Every briefing lists every team's
sponsor and the team's own clause. The rulebook has an "Engine rules you must know" section (taken from a "Rulebook"
section of `src/lab/NOTES.md` when the balance stream writes one; otherwise overtime, passivity clock, wall pin, flipped
count-outs/srimech, counter-armour wear).

**Commentator hook.** `season.ts report --id X --battle R1B1` prints what a broadcast team needs: placements with the
points breakdown (incl. `first`), eliminations, top damage dealers, deals, truces, goals, awards, a **timeline** in
seconds (eliminations, betrayals, engine highlights), standings after, and **season context** (standings before,
earlier knockouts finisher → victim, earlier deals and how they settled, each team's sponsor/perk/goal and latest public
lesson). `season.ts commentary --id X --battle R1B1 --file c.json` takes
`{"calls": [{"t": s, "text": "≤16 words"}] (≤10), "wrap": ["≤30 words"] (≤4)}` → `battle_results.calls` (timed,
sorted) and `battle_results.commentary` (wrap); the old plain array (≤6 × ≤30 words) is still accepted as wrap lines.
An invalid file changes nothing.

## 6. Show / viewer

`seasons/<id>/show.json` is a `Show`: an ordered list of `Scene`s (see types). Battle scenes
point at replay files (`replays/R1B1.json`, a `Replay`). The viewer plays scenes in order.

Viewer requirements:

- **Next** button and **Autoplay** toggle (advances at a natural pace: reading time for text
  scenes, battle length for battles), playback speed (0.5× / 1× / 2× / 4×), scrub bar in
  battles, scene list to jump around, keyboard: space = play/pause, → = next, ← = previous.
- **Battle**: top-down arena on canvas. Bots drawn from their parts (chassis shape, drive type,
  weapons on their facings, armour plates per facing that visibly break, team colours and flag).
  Effects: sparks, smoke on damaged bots, fire, beams, projectiles, zones (oil, mines, smoke…),
  hazards with telegraphed warnings, sudden-death ring, scorch marks, screen shake, slow-motion
  on KOs. HUD: per-team hull/energy/heat bars with component damage pips, current rule label
  ("what the AI is doing"), kill feed, clock, truce/betrayal callouts.
- **Workshop / pit**: one "base camp" card per team: bot blueprint drawing, what was bought/sold (and how:
  shop, private offer, auction), all auction bids revealed, inventory, funds, base camp levels; pit cards show the
  build, stats, the list of changes since the bot last fielded, repairs and the team's statement.
- **Diplomacy**: messages shown as intercepted transmissions (sender → recipient, text, deal offer and whether it
  was accepted), each recipient's private reaction — the viewer knows who intends to betray whom — and every
  team's battle plan (`PlanCard`).
- **Results**: placements with points breakdown, damage matrix, awards, settled deals, standings; round
  results with payouts and a standings chart over time.
- **Season data added in round 2** (all optional, older shows lack them): `draft` scene (`picks` with sponsor, order,
  comment, bonus; `unpicked`); `Show.sponsors` (team → `SponsorInfo` incl. `clause`); `battle_results.clauses`
  (clauses earned); `RoundPayout.clause` / `dealCredit`; `season_finale.purse`; `WorkshopCard.lesson` /
  `PitCard.lesson` (public one-liners); `Show.meta.deals = { tolerance, minBots }` (deal judging parameters).
- **Round 3** (optional): `SponsorInfo.perk`; `SponsorInfo.family/familyLabel` optional (`discount` 0 in v2);
  `DealRecord.match` / `matchTo`; `battle_results.calls` (timed booth calls); `points[team].first` (engine, first
  knockout +2 × multiplier); `season_finale.purse` no longer written.
- Look: live sports broadcast in an industrial arena — dark steel, painted hazard stripes,
  team-colour lighting, condensed scoreboard type, lower-thirds. Not a generic dashboard.
- Constraints: static files only (index.html + bundled JS/CSS + JSON loaded by relative path);
  no network calls to other hosts; no query-string or path routing (plain `#name` hashes only);
  localStorage may be unavailable (wrap in try/catch); audio/fullscreen only from a click.
  Flag emoji do not render on Windows — draw flags as inline SVG.
