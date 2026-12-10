# Balance lab notes (window 3)

Spec: balance through counters, cost and timing; never pull stats toward the mean. A part passes if it is a top-2
pick for its cost in at least one realistic situation.

## Tools added this window
- `src/lab/shard.sh <tag> <pool> <n> [run.ts args]` — 3 parallel shards (seeds 5000+), prints the aggregate table.
- `run.ts` rows now carry `by` (killer archetype), `lost` (parts lost), `src` (damage by source).
  `run.ts --from SEED --pool P --replay tmp/r.json` re-runs one lab battle with a replay.
- `analyze.ts files --who ID | --matrix | --len` — fates/killers/parts lost/sources; pairwise presence matrix; duration histogram.
- `trace.ts replay.json [--step 10]` — per-window hull, rule, nearest-foe distance, damage by source, KOs, stuns, parts lost.

## Baseline at the start of window 3 (150 battles per pool, seeds 5000–5149)
- budget: median 53 s, p90 85 s. hammer 10.9 pts / flail 9.8 / nailer 9.0 / prodder 8.3 / flamer 7.8 / bruiser 7.7 / wedge 3.9 / saw 3.9 / rammer 2.9.
- mid: median 77 s, p90 122 s. drum 12.2 / crusher 11.9 / disc 10.3 / laser 9.8 / trapper 6.3 / sniper 5.9 / turret 5.8 / shell 5.6 / flipper 4.5 / tesla 4.0 / harpoon 1.8.
- high (10 archetypes after adding catapult, inferno, lancer, forklift, reaper): median 106 s, **35% at the 130 s limit** (40 of 52 with two survivors).

## 1. Decisive late fights — DONE
Change: **Overtime** (`constants.ts`): from the moment sudden death starts, all damage that goes through `Sim.damage`
(weapons, collisions, wall slams, hazards) is multiplied by `1 + OT_RAMP·(t − sdStart)`, capped at `OT_MAX`
(0.2/s, cap 8 → ×3 after 10 s, ×5 after 20 s). Plus `SD_NO_RECHARGE`: during sudden death repair nanites, repair
pads, repair zones and shield regeneration stop ("nothing heals"). Sudden-death event text says so.
Behaviour fix: a bot with no weapon able to fire (all dead / out of ammo) now backs off and re-runs like a rammer
instead of leaning on its target at zero closing speed (it was dealing no damage at all).

Why this rule: the 130 s draws were (a) two armoured survivors trading ~6 dps each, (b) an out-of-ammo artillery
evading with a regenerating deflector shield on a repair pad while a slow plasma walker missed it. Both are fixed by
"damage climbs, nothing heals", which viewers can read off the ring.
The arena test pins the sudden-death schedule (start 70–80 s) so the ring timing itself could not move.

| high pool (150) | median | at limit |
|---|---|---|
| before | 106 s | 35% |
| OT 0.05/s, cap 4 | 101 s | 17% |
| OT 0.12/s, cap 6 | 97 s | 8% (11 of 12 involve a dry, shielded artillery) |
| + nothing heals, dry bots re-run | 94 s | 2% |
| **OT 0.2/s, cap 8 (kept)** | **89 s** | **2%** |
Round 6 arenas: same (95 s at 0.12). Budget median 53 → 52 s (p90 85 → 76), mid 77 → 76 s (p90 122 → 104).

## Current tables (after priority 1; 150 battles each)
- budget: unchanged from baseline within noise.
- mid: drum 12.2 / crusher 11.9 / disc 10.3 / laser 9.7 / trapper 6.4 / sniper 6.1 / turret 5.8 / shell 5.5 / flipper 4.5 / tesla 3.9 / harpoon 2.0.
- high: bar 11.6 (53% wins) / plasma 8.5 / inferno 8.2 / railgun 7.7 / forklift 7.5 / artillery 6.5 / emp 6.5 / catapult 5.4 / reaper 4.6 / lancer 4.5.
  Count-outs in high are drive kills (4WD/foam wheels destroyed), not stuck bots.

## Counter matrix (in progress)
(see below as experiments finish)

## Next
2. Counter matrix (fixed fields). 3. Revive dead archetypes. 4. turtle/runner. 5. spot checks.

## Open problems
- bar dominates the high pool (53% wins).
