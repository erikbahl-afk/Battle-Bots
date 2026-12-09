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
src/data     parts catalog, base camp upgrades               (data only)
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

`rounds` × `battlesPerRound` (default 6 × 3) *(tunable)*. Each round is held at a random **venue**
(theme) that biases the hazards of its arenas; each battle gets a freshly generated arena.

Per round:

1. **round_intro** (system) — venue announced, market prices move, shop stock rolled, sponsor
   challenge announced.
2. **workshop** (agents, simultaneous) — orders: buy parts, bid on limited stock, sell parts,
   buy base camp upgrades. Then orders resolve.
3. For each battle:
   1. **battle_intro** (system) — arena generated and revealed.
   2. **pit** (agents, simultaneous) — choose the build from owned parts; spend pit points on
      repairs and part swaps (battle 1 of a round: everything is fresh and swaps are free);
      send **one** diplomatic message; give a broadcast statement.
   3. **diplomacy** (agents, simultaneous) — read messages received, write final tactics
      (including truces), privately react to each message.
   4. **battle** (system) — simulate, record replay.
   5. **battle_results** (system).
4. **round_results** (system) — round score → payouts, standings.

After the last round: **season_finale** (agents give a closing reflection).

Agent calls per round: 6 × (1 + 2 × battlesPerRound).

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

## 4. Economy *(all tunable)*

- Start: 1200 credits each, no parts.
- **Parts persist** all season. Everything is restored to full between rounds; within a round
  damage carries over from battle to battle.
- **Payout after each round**: `prize = roundScore × 20` + `stipend` (350 + sponsorship) +
  sponsor-challenge bonus. `economy.mode` switches the prize rule: `merit` (above),
  `catchup` (same pool, split inversely to round rank), `hybrid` (half each). Default `merit`.
- **Selling**: 50% of the current market price (more with a machine shop).
- **Market**: every part has a price multiplier in [0.6, 1.8]. After each round it rises 8% per
  unit bought that round, falls 6% if nobody bought it, drifts 10% back toward 1.0, and 2–3
  random parts get a shock (sale −25% / shortage +25%). Dominant gear gets expensive; ignored
  gear gets cheap.
- **Shop stock per round**: all `core` parts + a random ~60% of the rest. Each team also gets
  2 **private offers** (not in general stock) at −15%. Tier-3 parts have **limited stock (2)**:
  orders carry a sealed bid ≥ price; highest bids win, ties go to the lower-ranked team.
- **Sponsor challenge**: one random objective per round with a cash bonus (most damage,
  first blood, most pit kills, giant killer, best bottom-three finish, honoured pact, …).

### Base camp upgrades (levels 1–3, cost 300 / 500 / 800)

| id | effect per level |
|---|---|
| `pit_crew` | pit points per battle break: 150 base → 250 / 350 / 500 |
| `scouting` | L1: current builds of 2 random rivals; L2: all rivals' builds; L3: + rivals' last tactics and who messaged whom |
| `sim_lab` | practice sims on the upcoming arena vs rivals' last known bots: L1 3 sims of your tactics; L2 6 sims and 2 tactic variants (best one is used); L3 10 sims and 3 variants |
| `telemetry` | battle report detail: L0 result only; L1 damage by source/type and rule usage; L2 + timeline and per-enemy matrix; L3 + rivals' rule usage |
| `machine_shop` | part prices −8% per level; resale 50% → 60 / 70 / 80% |
| `sponsorship` | stipend +80 / +160 / +260 per round |

### Pit rules

Pit points per battle break come from `pit_crew`. 1 point restores 1 HP on any slot; reviving a
destroyed part costs +30. Swapping a fitted part for another owned part costs 40 points
(free before battle 1 of a round). Unspecified points are auto-spent hull → drive → weapons → armour.

## 5. Agent decisions

Each phase the CLI writes `seasons/<id>/briefings/<phase-key>-<TEAM>.md` and expects
`seasons/<id>/decisions/<phase-key>-<TEAM>.json`. Phase keys: `R1-workshop`, `R1B1-pit`,
`R1B1-diplomacy`, …, `finale`. Agents may read only their own briefing and the rulebook.

```jsonc
// workshop
{ "buy": [{ "part": "wpn_spinner_bar", "qty": 1, "bid": 620 }],   // bid only for limited stock
  "sell": ["arm_steel"],                                           // part ids, one unit each
  "upgrades": ["pit_crew"],                                        // buys the next level of each
  "statement": "≤40 words for the broadcast",
  "notes": "private notebook, ≤3000 chars, returned verbatim in the next briefing" }

// pit
{ "build": { /* BotBuild */ },
  "repairs": [{ "slot": "hull", "points": 120 }],                  // optional; rest auto-spent
  "message": { "to": "USA", "text": "ten words max", "gift": 0 },  // or null
  "statement": "≤40 words: what we learned / what we changed",
  "notes": "…" }

// diplomacy
{ "tactics": { /* Tactics */ },
  "variants": [ /* extra Tactics, if sim_lab allows */ ],
  "reactions": [{ "about": "USA", "stance": "accept|ignore|reject|deceive", "comment": "≤25 words" }],
  "notes": "…" }

// finale
{ "reflection": "≤60 words" }
```

Invalid decisions are rejected with a list of errors (`season validate`). If a team has no valid
decision when the phase resolves, the CLI falls back to: no orders / previous build (or a
generated starter build) / previous tactics (or a default "attack nearest").

Briefings contain: the situation (round, battle, venue/arena summary, standings, funds, owned
parts, bot condition), what is publicly known about rivals (last fielded builds, pact ledger,
scores), private intel earned by upgrades, the last battle report (detail by telemetry level),
messages received (diplomacy phase), the team's own notes, the rule excerpt relevant to the
phase, and the exact JSON schema to return.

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
- **Workshop / pit**: one "base camp" card per team: bot blueprint drawing, what was bought/sold,
  funds, base camp levels, repairs, the team's statement.
- **Diplomacy**: messages shown as intercepted transmissions (sender → recipient, text, gift),
  then each recipient's private reaction — the viewer knows who intends to betray whom.
- **Results**: placements with points breakdown, damage matrix, awards, pact ledger; round
  results with payouts and a standings chart over time.
- Look: live sports broadcast in an industrial arena — dark steel, painted hazard stripes,
  team-colour lighting, condensed scoreboard type, lower-thirds. Not a generic dashboard.
- Constraints: static files only (index.html + bundled JS/CSS + JSON loaded by relative path);
  no network calls to other hosts; no query-string or path routing (plain `#name` hashes only);
  localStorage may be unavailable (wrap in try/catch); audio/fullscreen only from a click.
  Flag emoji do not render on Windows — draw flags as inline SVG.
