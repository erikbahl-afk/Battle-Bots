# Engine contract for Season 1 (additive fields; all types in `src/shared/types.ts`)

## Inputs
- `Entrant.mods?: BotMods` — stat multipliers per bot (sponsor perks). Fields, all optional numbers, clamped by the
  engine to `[C.MOD_MIN, C.MOD_MAX]` = [0.5, 1.5] (non-finite values ignored):
  `speed` (top speed), `accel` (motor force), `push` (traction in shoving contests), `armourHp` (plate max HP),
  `hull` (hull max HP), `energy` (battery capacity), `hazardDamage` (damage taken from arena hazards),
  `rightTime` (time to self-right, with or without srimech; <1 = faster), `weaponCooldown` (<1 = faster reload).
  Applied when the bot is created. No `mods` (or all 1) gives exactly the same battle as before.
  Combine several perks by multiplying their mods per key, then pass the product (the engine clamps it).
  Catalog of sponsor perks: `src/data/perks.ts` (`PERKS: PerkDef[]`, `PERK_BY_ID`, `combinePerks(ids)`).
- `BattleConfig.rules` (existing `BattleRules`) is unchanged.
- `BattleConfig.council?: CouncilRules` — league-council overrides for that battle only (per-battle, no global
  state; clamped; non-numbers dropped). Defaults and safe ranges (`COUNCIL_RANGES` in `src/engine/sim.ts`):
  `hazardScale` 1 [0–2] · `suddenDeathStart` arena's (~70–80 s) [40–100], ring keeps its closing duration ·
  `firstBlood` 2 [0–5] · `leaderBounty` 1 [0–3] (× bounty for finishing the standings leader) ·
  `plateWear` 1 [0.5–2] · `passiveGrace` 15 s [8–30] (passivity and camping clock) · `assistSplit` 0 [0–1]
  (≥0.5: knockout points half to the finisher, half to the top damage dealer on the victim) · `openingPool` 0
  [0–3] (opening bell: `C.OPENING_POOL` 3 × this, split by damage dealt in the first 20 s → `points[t].opening`).

## Outputs (`BattleResult`)
- `firstBlood?: TeamId | null` — team credited with the battle's first knockout that had a credited attacker
  (self-inflicted pit falls / uncredited count-outs are skipped; the next credited knockout counts). Always set
  by the engine (null if no credited knockout).
- `points[team].first?: number` — first-knockout bonus = `C.FIRST_BLOOD` (2, or council `firstBlood`) × `rules.multiplier` for that team,
  0 for others. Included in `points[team].total` (total = placement + kills + damage + bounty + first + opening; `opening` is 0 unless the council turns it on).
- `distance?: Record<TeamId, number>` — metres driven under the bot's own power while alive (counted only while
  its drive is pushing and it is not lifted, airborne, flipped or stunned; being shoved while driving still
  counts). `stats[team].distance` (all movement, shoves included) is unchanged.
- `aimed?: Record<TeamId, Record<TeamId, number>>` — `aimed[a][v]` = damage a dealt to v while v was a's selected
  target (its active rule's target), counted only while 3+ bots are alive (`C.AIMED_MIN_BOTS`; the hit that
  leaves 2 alive still counts, matching `crowdEndTime(result, 3)`). Area effects, collisions and hazards count
  only when v was a's target at that moment. Always ≤ `damage[a][v]`. Use it for pact/spare settlement.
- Highlight text: "`<TEAM>` draws first blood". Also: "`<TEAM>` shrugs off a stun…", "`<TEAM>` is warned for
  camping…", "`<TEAM>`'s tesla arc splits across n bots…".

## Replay header
- `Replay.bots[i].mods?: BotMods` — the mods that bot carried, after clamping; absent when none.
- `Replay.council?: CouncilRules` — the overrides in force after clamping; absent when none given.

## Follow-ups for other streams
- season: `briefing.ts:164`, `report.ts:41` list point components without `first`; scoring text in
  `briefing.ts:87/555`, `phases.ts:225` should mention first blood (+2 × multiplier).
- viewer: `battle.ts:659`, `scenes.ts:662` build point breakdowns without `first`.
