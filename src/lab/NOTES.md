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

## Tables right after priority 1 (historical; see "Current tables" below)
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

More changes (measured):
7. **Reactive tiles stall the attacker's weapon** (`REACTIVE_STALL` 0.15 of spin kept, `REACTIVE_JAM` 2 s cooldown for
   hammers/flippers): the anti-spinner counter was a 3-charge 35-dmg blast and barely moved spinners. disc vs reactive
   fronts 6.0 → 5.2 (−13%), bar vs reactive fronts (high) 9.7 → 8.8 (−9%). Still a mild counter.
8. **Passivity clock** (`PASSIVE_GRACE` 15 s, `PASSIVE_RAMP` 0.08/s, cap ×3): a bot that has dealt no damage for 15 s
   takes progressively more damage until it lands a hit (highlight: "warned for passivity"). Weaponless turtle
   (all-steel brawler with a ram plate) 37% wins / 8.3 pts → 24% / 6.6; runner 6.9 → 6.1–6.5 pts.
   Armour fatigue in sudden death was tried (resists −4%/s) and removed: turtle 47% → 45% wins, no effect.
9. **Wall pin** (`PIN_DPS` 45): a bot lifted by a wedge/lifter and pressed against a wall or block is ground against
   it (credited to the lifter). The wedge's niche: it alone can hold a bot up and drive it into the scenery. Wedge
   archetype now pins to the nearest wall when no hazard is close (club radio, side steel). Wedge 3.5 → 7.0 pts.
10. Replay `hit` events now cover all credited damage (burn, overheating, caltrops, ring burn credit), aggregated per
   attacker/victim/source/facing every `HIT_FLUSH` 0.5 s; amounts below 0.5 carry over instead of being dropped;
   test 7 checks per-pair event sums against `result.damage` (season/viewer request).

11. **Round-1 saw-brawler scrum** (reh1 request). New archetypes `sawflail`, `sawhammer`, `sawnailer` (the
   rehearsal builds: brawler/4WD/brushless/lead/club, front steel, top foam, front saw + top flail/hammer/nailgun;
   1070–1150 cr, so they land in the mid pool). Fixed field of six (the three plus heatsink/extinguisher/srimech
   copies), 150 battles each:
   | change | median | p10 / p90 |
   |---|---|---|
   | baseline | 25 s | ? / 32 s |
   | saw 28 → 18 pierce/s, shred 2.5 → 4 (armour-eater, slow on bare hull) | 29 s | |
   | + flail retain 0.6 → 0.3, nailgun 5 → 4 pierce | 36.5 s | 28 / 46 |
   | + saw heat 6 → 12 (tried, saw damage unchanged, reverted) | 38 s | |
   | **+ saw `exposed: 0.4` (front hits can wreck the blade; blades clash) — kept** | **41.3 s** | **32 / 53** |
   | saw exposed 0.7 (not kept, saturates) | 41.8 s | |
   | flail retain 0.45 instead of 0.3 (not kept: scrum back to 36.5 s; budget flail 6.6 instead of 5.4) | 36.5 s | |
   | brawler hull 340 → 420 (measured, NOT applied: makes the most-picked chassis better still and feeds turtle) | 45.6 s | 35 / 54 |
   No 20 s wipes any more (p10 ≥ 30 s); target 45–70 s not reached without a hull buff.
   Counters at round-1 money (1200 cr), one candidate in a field of five saw brawlers, 150 battles, avg pts (field
   average ≈ 7): **cheap flipper (doorstop, lead, front steel, 1140 cr) 12.4 pts / 55% wins**, **cheap drum (1230 cr)
   13.5 / 48%**, sawflail with AR500 front 9.1 / 31%. Every budget archetype loses: prodder 6.2, wedge 5.8, nailer 4.8,
   flamer 4.7, bruiser 4.0, hammer 3.3. Armour shuffles inside the mirror (side steel, top steel, rubber/foam front)
   move ±1 pt (noise). So the brawler-saw crowd's counter is *flip it* (non-invertible, no srimech → count-out) —
   flipper/drum are tier 2 and only in stock some rounds; srimech (core, 90 cr) is the answer to that answer.
   Descriptions changed so principals can read this: brawler ("cannot drive upside down… can be counted out"),
   flipper, drum, srimech ("waits 3–11 s and can be counted out (8 s)"), saw (exposed blade), flail (sheds spin per
   hit), steel ("saws chew through it").

## Current tables (end of window 3; 150–165 battles each)
- budget (with turtle/runner, after item 11): median 81 s. turtle 11.9 (62% wins) / prodder 10.3 / hammer 10.2 /
  wedge 8.3 / nailer 7.0 / bruiser 6.6 / flamer 6.6 / runner 6.2 / flail 5.4 / rammer 3.1 / saw 2.5.
  Before item 11: flail 8.2, nailer 8.5 (the flail and nailgun cuts cost them ~1.5–2.8 pts here).
  Without turtle/runner (before item 11): median 56 s; nailer 9.9 / hammer 9.3 / flail 9.2 / prodder 8.0 / wedge 7.9 /
  flamer 6.4 / bruiser 6.2 / saw 3.3 / rammer 3.2.
- mid (now includes the three saw brawlers): median 59 s. drum 12.6 / turret 9.3 / flipper 9.0 / laser 8.9 /
  disc 7.5 / crusher 6.9 / shell 6.9 / sniper 6.6 / sawnailer 6.1 / trapper 5.8 / harpoon 5.4 / sawhammer 5.1 /
  tesla 4.9 / sawflail 4.4.
- high: median 89 s, p90 113 s, 2% at limit. bar 10.3 (44% wins) / catapult 9.5 / artillery 7.7 / emp 7.5 /
  plasma 7.5 / inferno 6.5 / railgun 6.1 / forklift 5.5 / lancer 5.2 / reaper 5.1.

## Degenerate strategies (priority 4)
- `turtle` (brawler, steel on all six faces, a saw, holds a corner, bites what touches it): **dominant in the budget
  pool, 61–67% wins, 12–14 pts**, also 45–47% wins in a field of its supposed counters (two nailers, flamer, hammer,
  prodder). Same bot without the five extra plates: 28% wins / 8.5 pts. So the driver is cheap plate stacking
  (5 × 50 cr steel = +600 HP), plus vulture behaviour (archetypes charge the nearest bot, the cornered turtle is
  rarely nearest, it finishes the weakened survivors). NOT FIXED. Candidates: steel price (it is the best HP per
  credit in the game), a budget-tier armour-piercing option, the shop's +8%/unit (6 plates bought by one team) may
  already correct it in a season.
- `runner` (race-motor wasp, always evades): 6.1–6.9 pts, below every real fighter except the dead ones; wins 12–22%
  of battles by outlasting. Acceptable on points.
- Stalling with repair modules/pads/shields: closed by "nothing heals in sudden death" (priority 1).

## Priority 5 spot check (hazards; from the current-table raw files)
Share of credited damage that is not a weapon: budget collision 15% / wall slam 12% / wall pin 4% / burning 2% /
spike wall 1.6% / flame vent 0.5% / crusher 0.4% / shock plate, floor saws 0.1%. Mid: collision 10 / wall slam 9 /
hard landing 5 / mine 1.5. High: collision 9 / wall slam 8 / fire 6 / wall pin 4 / hard landing 3.5.
Pits end 8–9% of bots in every pool. Arena hazards other than pits are scenery (< 2% each) — untouched (arena
numbers only, and the arena test pins geometry). Drives/modules/deployers not spot-checked this window.

## Open problems
- saw now `exposed: 0.4`: the dead wasp `saw` archetype dropped 2.8 → 2.5. The part is still strong on a brawler.
- Rehearsal scrum median 41 s (target 45–70). Next lever if wanted: tier-1 hull HP (measured +4 s for brawler
  340 → 420) — but that rewards the chassis everyone already picks and the turtle.
- Arena hazards (spike wall, flame vent, crusher press, floor saws, shock plate) deal < 2% each.
- bar still leads the high pool; its counter (reactive tiles) is mild.
- rammer (light wasp ram) and saw (wasp) stay dead: light bodies deal little collision damage and die fast. The
  same saw on a sturdy chassis is the strongest budget bot (turtle), so the saw part is fine; the archetype is bad.
- lancer / reaper / forklift (new high archetypes) weak; forklift and others now get flipped and counted out by the
  catapult (no srimech).

# Window 4 (in progress — stopped for the usage limit)
Lab: `shard.sh` now defaults to 2 shards (`SHARDS=` to change). `run.ts --set K=V,..` overrides engine constants,
`--cat part.field=V` catalog numbers (lab only, for A/B without edits); `--haz` adds all damage by source incl.
uncredited environment damage (from replay hit events). `hazmove.ts` tests which shove rules produce hazard damage.
Budget pool runs use the explicit id list in tmp/lab/budget_ids.txt (same order as `--pool budget`).

## Turtle (budget pool, 150 battles; turtle n=81 → ±5.5% on win%)
| candidate | turtle win% | turtle pts | notes |
|---|---|---|---|
| baseline (window 3 end) | 59 | 11.8 | saw-brawler field: 9% wins / 5.1 pts already (saws are its counter) |
| d. camping v1 (reset on leaving 2 m) | 51 | 10.9 | reset when it bites back, so it did little |
| **d. camping v2 — APPLIED** (`CAMP_ON`): last 15 s of positions all within 2 m, 3+ alive → passivity multiplier; drains 1/s once it moves | 48 | 10.9 | highlight "X is warned for camping" |
| a. placement gate 11% (`PLACE_GATE=0.11`, NOT applied, default 0) | 48 | 9.9 | points only; runner 6.2 → 3.0. 15 of 41 turtle wins came with <12% share |
| b. kill split 40/60 (`KILL_SPLIT`, NOT applied) | 48 | 10.6 | little effect |
| a+b | 48 | 9.5 | |
| c. steel price 70 | 48 | — | price does not change the sim; only matters for season money |
| c. steel hp 100 / 80 | 43 / 41 | 10.3 | plate HP is not the main driver |
| steel kinetic/pierce resist 0.3 | 37 | 9.5 | |
| c. plate stacking: −10% / −20% speed, push, turn per plated face beyond 3 (`PLATE_FACE_PEN`, NOT applied, 0) | 43 / 37 | 10.3 / 9.2 | |
| turtle without bottom / rear / both plates | 42 / 43 / 33 | | each plate ≈ −5% wins; the base saw brawler is ~28% |
Turtle vs five copies of one rival (fair share 17%): nailer 19%, hammer 31%, prodder 33%, wedge 43%, flamer 83%.
With hazards applied (current defaults): turtle 52% / 10.3 pts (t7a, budget median 76 s); + plate stacking 0.15:
42% / 9.8 (t7b). Not reached yet: ≤30%. Next: camping + plate stacking 0.2 + placement gate, and combinations.

## Hazards — APPLIED
- `HAZARD_SCALE` 1.0 (was the global 0.6): arena hazards now deal exactly what the arena briefing lists.
- `CRUSH_WHOLE_STROKE`: a crusher hits a bot that arrives during the down-stroke (once per stroke), not only one
  already under it when it starts.
- `NAV_FLOOR_HAZ_COST` 6 → 1.5: wheeled bots cut across floor saws / shock plates instead of always detouring.
- Shove fix: a bot pressed between bots facing away from its push line pushes with the touching end
  (`SHOVE_FLIP_ERR`) instead of spinning in place (seen: two wedges stuck 20 s on one hammer bot).
Share of all damage (incl. environment), budget pool by venue, before → after: foundry vent 3.3 / crusher 1.8 →
4.1 / 5.2; assembly crusher 2.0 → 5.4 (3.9 at n=60); power station shock 1.8 → 4.9 (with nav change);
colosseum spike wall 7.5 → 11.0; scrapyard spike wall 6.7 → 8.4–12.1; refinery vent 2.7 → 3.9; floor saws stay
≤1.7% (thin 0.6 m slots). Wall slams are 15–22% everywhere.
Which rules produce hazard damage (hazmove.ts, 48 battles, 2 test bots + hammer/prodder/nailer/bruiser):
wedge: `shove edge → hazard` gives the most hazard damage (crusher+spike+vent+saws+shock ≈ 64/bot) and pit kills
(0.19/bot vs 0.14 charging); `shove nearest → hazard` mostly turns into wall pins (128/bot); `shove nearest → wall`
gives the most wall-pin damage (192/bot); plain charging deals the most total damage. Without a wedge (saw brawler)
shoves produce wall slams, little hazard damage. Briefing advice: use `target: edge` with `to: hazard`.

## Dead counters — UNTESTED this window (mirror vs laser, lidar vs trapper, EMP vs milspec).

## Rulebook (current engine)
Scoring: placement 10/6/4/2/1/0, 2 per knockout credited to you, a 10-point pool split by damage dealt, bounty
+3/+1 for finishing the standings leader/runner-up, and +2 to the team that scores the battle's first credited
knockout ("first blood"; a self-inflicted fall does not count, the next credited knockout does); all × the round
multiplier. Sudden death: when the ring starts closing, all damage climbs by 20% per second up to ×8, and nothing
heals (repair modules, repair pads and shield regeneration stop). Passivity: a bot that has dealt no damage for
15 s takes rising extra damage (+8% per second, up to ×3) until it lands a hit; camping (staying within 2 m of one
spot for 15 s while three or more bots are alive) runs the same clock until the bot moves on. Count-out: a bot
that cannot move, or lies flipped, for 8 s is out; without a self-righter a flipped non-invertible bot takes
3–11 s to right itself. Wall pin: a bot lifted on a wedge and pressed into a wall or block takes 45 damage per
second, credited to the lifter. Hazards deal exactly the damage listed in the arena briefing; crushers hit
anything under them during the down-stroke. Stuns: a bot that has just recovered from a stun cannot be stunned
again for 2 s (prods, coils, rams and crushers alike). A tesla coil deals full damage to one or two bots in reach;
with more in reach the same total is shared equally among them. Sponsor perks change a bot's stats by fixed
multipliers (speed and acceleration, plate HP, hull HP, battery, self-righting time, hazard damage taken, reload
time, pushing power), each between ×0.5 and ×1.5. The league council may change, for a single battle, the hazard
damage scale, the sudden-death start, the first-blood bonus, the leader bounty, plate wear and the passivity clock
length; the battle's replay records any such change. Each bot's distance driven under its own power is recorded. Council motions may also split knockout points
(half to the finisher, half to the bot that did most damage to the victim) or add an opening-bell pool (3 points ×
the council's scale, split by damage dealt in the first 20 s). Pit falls and count-outs pay knockout points to the
last bot that hit or shoved the victim within the credit window. A Doorstop's wedge nose lifts only tall bots
(Bastion, Juggernaut); hinged wedge weapons still lift most bots.

## gridshock (reh rehearsal "The Grid": brawler, tesla top, two prods, rubber front, srimech + hardener)
150 battles each. Rehearsal-like field (`tmp/lab/grid_field.txt`: cheap flipper, sawflail, sawhammer, nailer,
bruiser): 51% wins, 14.9 pts, 60 of 77 wins under 45 s, field median 40 s. Mid pool: 39% wins, 13.2 pts (top).
- APPLIED stun immunity (`STUN_IMMUNE` 2 s after a stun ends; highlight "X shrugs off a stun"): field 47% /
  14.3 pts (51 of 71 wins under 45 s); mid 33% / 11.6 pts. Stun-lock was not the main cause.
- Tesla drain 28 → 14 (NOT applied): field 47% / 13.8, no change.
- Tesla damage 16 → 12 electric/s (NOT applied): field 37% / 12.7. The coil's damage on every bot in 3.2 m is
  the driver; cutting it would also hit the weak `tesla` archetype (3.7–5 pts) — decision pending.
- Rubber/Faraday counter not re-measured.
Rulebook addition: a bot that has just recovered from a stun cannot be stunned again for 2 s. Stuns from prods,
coils, rams and crushers all follow this rule.
- APPLIED tesla arc split (`TESLA_FULL_TARGETS` 2; per-target damage × min(1, 2/n); highlight "X's tesla arc
  splits across n bots"; desc updated): field 49% / 14.4 pts (53 of 73 wins under 45 s) — no measurable change,
  more than two bots are rarely inside 3.2 m at once. Mid: gridshock 30% / 11.1, tesla archetype 5.2 pts
  (one-on-one damage unchanged by construction). Target (≤35% in the field) NOT met; the damage 16 → 12 option
  measured 37%.
Rulebook addition: a tesla coil deals full damage to one or two bots in reach; with more in reach, the same total
is shared equally among them.

## Season 1 engine additions (see src/engine/CONTRACT.md)
- E1 `Entrant.mods` stat multipliers (clamped 0.5–1.5), recorded in `Replay.bots[i].mods`.
- E2 first knockout: `BattleResult.firstBlood`, `points[t].first` = `FIRST_BLOOD` 2 × multiplier, highlight
  "X draws first blood". Placement gate and kill split stay off (owner's ruling).
- E3 `BattleResult.distance`: metres driven under own power (not lifted/airborne/flipped/stunned).
- E6 `BattleConfig.council` per-battle overrides (hazardScale, suddenDeathStart, firstBlood, leaderBounty,
  plateWear, passiveGrace), clamped, recorded in `Replay.council`.
- Lab: `run.ts --perk id[+id]` puts sponsor perks on the slot-0 bot; paired comparison against the same seeds
  without (`slot0.mjs` in the scratchpad: Δ avg points of the slot-0 bot).

## Perks (E4, mid pool, slot-0 bot with vs without, same seeds)
First pass, 150 battles, provisional magnitudes (Δ avg points ± s.e.): overdrive 1.12 +0.11 ± 0.65,
plateworks 1.2 +0.06 ± 0.06, ironframe 1.12 +0.72 ± 0.29, deepcells 1.25 +0.03 ± 0.03, gyro 0.5 +0.07 ± 0.13,
insurance 0.5 +0.21 ± 0.21, quickdraw 0.88 +0.24 ± 0.51, bulldozer 1.25 +0.72 ± 0.61.
Small perks change a battle's whole trajectory (chaotic), so the paired error is large; perks that only act in
some situations (plates breaking, energy running dry, flips, hazards) leave most battles identical.
Second pass, 300 battles (paired vs `pk3_base`): overdrive 1.15 −0.11 ± 0.36; 1.25 −0.10 ± 0.39 ·
plateworks 1.4 +0.15 ± 0.09; 1.5 +0.16 ± 0.06 · ironframe 1.12 +0.63 ± 0.20 · deepcells 1.5 −0.00 ± 0.03 (energy
never binds in the mid pool); energy 1.5 + hull 1.06 +0.21 ± 0.19 · gyro 0.5 +0.23 ± 0.09 · insurance 0.5
+0.06 ± 0.14 (all venues; hazard venues only would be higher) · quickdraw 0.85 −0.06 ± 0.30; 0.75 −0.26 ± 0.27 ·
bulldozer 1.25 +0.19 ± 0.41; 1.4 +0.40 ± 0.43.
Provisional magnitudes in perks.ts: overdrive 1.2/1.2, plateworks 1.5, ironframe 1.12, deepcells energy 1.5 +
hull 1.06, gyro 0.5, insurance 0.5, quickdraw 0.8, bulldozer 1.4. Only ironframe is clearly measurable; speed and
reload perks show no measurable average gain for the scripted archetypes (their brains don't exploit speed), and
plates/gyro/insurance are situational (+0.15–0.23 overall). None is dominant; the +0.5–1.5 target is met only by
ironframe. Needs a better estimator (perk on every slot in turn, ≥600 battles) or archetype-specific tests.

Turtle with first-blood scoring (current engine, budget pool, 150, one shard): 49% wins / 10.6 pts (hammer 11.2,
prodder 9.2), median 72 s. Still above 35%; plate-stacking penalty (≤0.15/face) not applied — engine frozen for
Season 1. Mirror/lidar/EMP counters not worked on (note: beams already count as projectiles for the mirror).


# Season 2 engine pass
- `BattleResult.aimed[a][v]`: damage a dealt to v while v was a's selected target, 3+ bots alive (CONTRACT.md).
- Item 4: Season 1 replays (seasons/s1): 50 ko, 5 count-outs and 4 pit falls with a credited attacker, 1 count-out
  with none. All 9 credited pit/count-out finishes paid kill points (scoring pays any elimination with `by`); the
  analysis' "only ko earns points" is wrong — only the uncredited count-out paid nobody. No fix needed.
- Waiters (hold in cover until 18 s, then charge the weakest) vs the same builds opening (fixed field sawflail,
  sawwait, drum, drumwait, laser, disc; 150): drum 12.9 pts / 24% wins vs drumwait 9.8 / 40%; sawflail 4.4 / 3% vs
  sawwait 5.2 / 7%. Waiters together 15.0 pts vs openers 17.3 (−13%): they win more often but score less. Below the
  +15% trigger, so the opening-bell pool exists only as a council motion (`openingPool`, default 0). Passivity
  applies to a bot holding in cover (no damage for 15 s → clock runs; camping clock too).
- Chassis (same loadout: saw front, flail top, foam front, steel... `sawflail@chassis=X@front=ar_foam`, field of 6,
  150 battles, avg pts): before doorstop 10.5 / bastion 8.1 / brawler 7.7 / saucer 7.1 / lancer 7.1 / wasp 4.6
  (doorstop +40% over the mean). Wedge-nose lift 0.55 → 0.45 alone: doorstop 9.3 / lancer 8.9 / brawler 8.3 /
  bastion 7.8 / saucer 6.4 / wasp 4.2. APPLIED (+ doorstop hull 300 → 260, wasp hull 230 → 270): brawler 8.8 /
  bastion 8.5 / lancer 8.4 / doorstop 7.9 / saucer 6.6 / wasp 4.7 (mean 7.5: brawler +18%, doorstop +6%, wasp
  −37%; saucer is handicapped by a loadout that ignores its big top mount). Not measured at equal spend in
  budget/mid pools.
