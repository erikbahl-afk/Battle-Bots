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

## Engine/behaviour changes after priority 1 (in order, each measured)
1. **Plate fit wear** (`PLATE_FIT_WEAR`): a plate wore by exactly the amount it blocked, so every plate absorbed its
   HP whatever the damage type and "counter armour" only changed crit odds (prodder vs rubber fronts: −3%, flamer vs
   ceramic: −3%). Now wear per blocked point = clamp(2·(1−resist), 0.3, 2): a matched plate soaks far more of its
   type. Result: prodder vs rubber −20%, flamer vs ceramic −13%; budget length unchanged (53 s).
2. **Pit guard** (brain): a bot that would coast over a pit edge within its stopping distance brakes. Self-inflicted
   pit deaths (no credit) were 19 of 106 nailer entries (kiting backwards into pits) → 4. Budget pit fates 14% → 10%.
   Orbit now follows the nav path (turret was orbiting into pits).
3. **Flipped counts toward count-out; unaided self-right takes 4.5 s × U(0.6, 2.4)** — the classic flipper win.
   A flipped bot without srimech/invertible chassis is counted out ~1/3 of the time. Counter: srimech (90 cr),
   invertible chassis, gyro. Flipper bot also rebuilt (4WD instead of foam wheels it lost in 42/89 battles,
   brushless motor, side steel, ammo rack instead of a srimech that an invertible doorstop cannot use).
   Flipper 4.5 → 11.0 pts in the mid pool; counter test below.
4. Tesla coil arcs to every hostile in reach (its description already said so), drain 14 → 28/s, stutter 0.2 → 0.4/s.
   Niche: crowd control and stalling energy-fed weapons (spinners idle on energy, lasers, shields). 4.0 → 5.0 pts.
5. Twin turret 7 → 11 pierce per round: it did less damage per second than the 120 cr nail gun at 2.5× the price;
   the 360° traverse is its identity, not lower output. 4.3 → 7.7 pts.
6. Ram bots back off until they have a 3 m run-up (max 2 s) instead of a fixed 1.2 s reverse (`RAM_RUNUP`,
   `RAM_BACKOFF`). bruiser 7.5 → 8.9 pts; the wasp rammer stays at 3.3.
Archetype fixes (instruments, not parts): harpoon rebuilt on a brawler with the harpoon on TOP (it was on the rear
mount, firing backwards while it charged forwards) 1.7 → 6.2–6.7 pts; shell given front AR500 (lost its controller
in 36/81 battles) 4.3 → 5.5–6.6; emp side plates faraday → AR500 (drive killed through 0.15-kinetic mesh, 52/150
count-outs); sniper 2WD → 4WD; trapper gets an ammo rack.

## Counter matrix (fixed six-bot fields, 150 battles per cell, target's avg points)
| family (target) | counter applied to all 5 rivals | without | with | swing |
|---|---|---|---|---|
| top attack (hammer) | top steel plate (50 cr) | 7.1 | 5.3 | −25% |
| flipper (flipper) | srimech | 7.9 | 4.6 | −42% (before the flip rule the flipper was dead either way: 3.1 / 2.6) |
| electric contact (prodder) | rubber front | 7.5 | 6.0 | −20% (−3% before plate fit wear) |
| flamer (flamer) | ceramic front | 6.2 | 5.4 | −13% (−3% before) |
| ram (bruiser) | spiked rear | 5.2 | 4.2 | −19% |
| clamp (crusher) | spiked front | 8.2 | 6.9 | −16% |
| spinner (disc) | reactive front | 7.6 / 7.0 | 6.4 / 7.0 | −16% then 0% (noise) — weak |
| beam (laser) | mirror front | 8.0 | 9.3 | +16%: mirror replaced AR500 on the rivals and the reflection lands on the laser's own buckler |
| kiter (sniper) | mirror front | 4.6 | 4.7 | none |
| traps (trapper) | lidar sensor | 4.2 | 4.1 | none (trapper too weak to measure) |
| EMP (emp) | milspec controllers | 4.1 | 4.2 | none (emp dead at the time; re-test after its rebuild) |

## Next
2. Counter matrix (fixed fields). 3. Revive dead archetypes. 4. turtle/runner. 5. spot checks.

## Open problems
- bar dominates the high pool (53% wins).
