# Iron Summit — Sponsor draft, pick 3 of 6 — Team Brazil (BRA)

You are the team principal of **Team Brazil**. Phase key: `draft-3`.
Write your decision as one JSON object to `decisions/draft-3-BRA.json` (inside the season folder). Check it with
`npx tsx src/cli/season.ts validate --id s2 --team BRA`. The full rulebook (`rulebook.md`) has the complete catalog.
League integrity rule: you may open only your own briefing, `rulebook.md` and your own decision file. Every other file in the season folder (state.json, show.json, replays, other teams' briefings and decisions) is off-limits; decisions are simultaneous and sealed. **The league audits file access: opening any other season file forfeits your team's points for that battle.**

## Last season (s1)
- Defending champion: **France (FRA)**.
- Final table: 1. FRA 161.84 · 2. USA 154.56 · 3. GER 148.77 · 4. BRA 125.54 · 5. KOR 125.43 · 6. JPN 114.28
- You finished 4 of 6. Sponsor draft order this season is the reverse of last season's table: last place picks first.
- Your closing reflection: "Ginga worked when we danced: plow-and-shove into pits gave us two wins and twelve goals. What failed: we stood still while Germany and Korea marked us tight, and paid contracts outbid our goodwill. Next time, buy allies early and press, don't wait. We learned that honour keeps the crowd but money keeps the bot alive. Obrigado!"
- Your final private notes (trimmed):
```text
IDENTITY: Team Brazil = 'Ginga' pit-pushers. Voice: joyful, swaggering football flair (dribble, studs, goal = pit/vent/crusher/saw). Clean team: we honour every deal.

SPONSOR: Lumen Engineering. Perk Bulldozer +40% shove. Free Mine layer (sells 0, lend-only). Goal: 50 cr per battle for FIRST knockout (+2 pts first blood).

KEY RULES: hazard deaths credit last shover. WALL PIN 45 dmg/s. Forks wedge 0.92 -> shove edge->hazard = pit-kill recipe. ECM passive 9 m. Passivity 15 s. Damage carries within round (swaps cost 40 pit pts; pit_crew L3 = 500 pts). Leader's deals get no match. Doorstop payload 120 kg. ct_mil 10 rules. Tactics written in diplomacy phase. Council R6: Grinder (damage pool doubled). Sim lab L2: 1 variant. Money worthless at season end except tie-break -> spend it on deals.

HISTORY: R1 6.49, R2 26.81, R3 41.67, R4 11.03, R5 30.28. R6B1: 5th, 3.6 pts (countout by KOR at 36 s; USA paid KOR 300 to hit us, KOR dealt 421). Before R6B2: FRA 158.1, GER 138.2, USA 134.7, BRA 119.9, KOR 99.3, JPN 77.1. GER killed us 5 times, FRA R1B1/R2B2/R5B2, KOR R5B1/R6B1.

R6B2 (final battle, Assembly Line): Carrinho VI unchanged, fully repaired. Offered KOR 250 cr spare (truce KOR onlyI…
```

## What this is
Before the first workshop each team signs **one season sponsor**. 8 packages are on the table for 6 teams. Teams pick one at a time in a random order; you see what is already taken. Each package gives:
- a free **signature part** (yours from now on, usable from battle 1; free parts have no resale value),
- a **unique perk** for the whole season: a stat bonus your bot carries into every battle (faster, tougher plates, quicker reloads…), or extra pit points. No two packages share a perk.
- a **style goal**: the sponsor pays 50 cr (with the round payout) for every battle in which you meet it. Goals reward aggression and moving around the board, never a particular part; no two packages share a goal.
Later picks get a cash sweetener of 40 cr per position (pick 1: 0 cr, pick 6: 200 cr). **You pick 3rd: +80 cr.**
Sponsors are public: every briefing shows every team's sponsor. Six teams reading the same shop tend to build the same bot, and identical bots split the same points: a sponsor that pushes you away from the crowd is worth more than its list price.

## Pick order
1. Japan (JPN)  2. South Korea (KOR)  3. Brazil (BRA) **(you)**  4. Germany (GER)  5. USA (USA)  6. France (FRA)

## Packages
| id | sponsor | signature part (free) | list | perk | style goal | status |
|---|---|---|---|---|---|---|
| `sp_juniper` | Juniper Energy | Repair nanites (`md_repair`) | 240 cr | **Overdrive**: Your bot is 20% faster and accelerates 20% harder. | 50 cr each battle you deal the most damage of all bots in the first 20 seconds | taken by JPN (rival words): «The wind must be swift. Juniper's Overdrive carries Kaze from the first breath; we strike early, strike often, and keep our word.» |
| `sp_oxbow` | Oxbow Industrial | Pneumatic cannon (`wp_cannon`) | 220 cr | **Iron Frame**: Your bot's hull has 12% more HP. | 50 cr each battle you deal the most damage in the battle | **available** |
| `sp_umber` | Umber Energy | Undercutter disc (`wp_disc`) | 280 cr | **Pit Crew Contract**: You get 30% more pit points before every battle (repairs and part swaps). | 50 cr each battle you deal at least 25 damage to each of 4 or more different rivals | **available** |
| `sp_zephyr` | Zephyr Foundry | Pneumatic hammer (`wp_hammer`) | 190 cr | **Plateworks**: Every armour plate on your bot has 50% more HP. | 50 cr each battle you finish a rival ranked above you in the standings | **available** |
| `sp_wrenfield` | Wrenfield Freight | Tesla coil (`wp_tesla`) | 240 cr | **Bulldozer**: Your bot pushes 40% harder in shoving matches. | 50 cr each battle you land two or more finishing blows | taken by KOR (rival words): «The Iron Wall now pushes back. Wrenfield's Bulldozer and a free tesla: we shove rivals into the spikes and finish them. Calm, disciplined, relentless.» |
| `sp_vantage` | Vantage Labs | Mine layer (`wp_mines`) | 190 cr | **Hazard Insurance**: Arena hazards deal half damage to your bot. | 50 cr each battle you land the first knockout of the battle | **available** |
| `sp_saltmarsh` | Saltmarsh Dynamics | Pneumatic flipper (`wp_flipper`) | 260 cr | **Gyro Rig**: Your bot rights itself in half the time after being flipped. | 50 cr each battle you drive the furthest of all bots that dealt at least 10% of the battle's damage | **available** |
| `sp_quarry` | Quarry Industrial | Flamethrower (`wp_flamer`) | 180 cr | **Deep Cells**: Your bot's battery holds 50% more energy and its hull has 6% more HP. | 50 cr each battle you finish in the top two | **available** |

- Juniper Energy: free Repair nanites; Overdrive — Your bot is 20% faster and accelerates 20% harder. Pays 50 cr for each battle in which you deal the most damage of all bots in the first 20 seconds.
- Oxbow Industrial: free Pneumatic cannon; Iron Frame — Your bot's hull has 12% more HP. Pays 50 cr for each battle in which you deal the most damage in the battle.
- Umber Energy: free Undercutter disc; Pit Crew Contract — You get 30% more pit points before every battle (repairs and part swaps). Pays 50 cr for each battle in which you deal at least 25 damage to each of 4 or more different rivals.
- Zephyr Foundry: free Pneumatic hammer; Plateworks — Every armour plate on your bot has 50% more HP. Pays 50 cr for each battle in which you finish a rival ranked above you in the standings.
- Wrenfield Freight: free Tesla coil; Bulldozer — Your bot pushes 40% harder in shoving matches. Pays 50 cr for each battle in which you land two or more finishing blows.
- Vantage Labs: free Mine layer; Hazard Insurance — Arena hazards deal half damage to your bot. Pays 50 cr for each battle in which you land the first knockout of the battle.
- Saltmarsh Dynamics: free Pneumatic flipper; Gyro Rig — Your bot rights itself in half the time after being flipped. Pays 50 cr for each battle in which you drive the furthest of all bots that dealt at least 10% of the battle's damage.
- Quarry Industrial: free Flamethrower; Deep Cells — Your bot's battery holds 50% more energy and its hull has 6% more HP. Pays 50 cr for each battle in which you finish in the top two.

### Signature parts
| id | name | list | tier | stats |
|---|---|---|---|---|
| `md_repair` | Repair nanites | 240 cr | T2 | repair module, size 1, internal bay, passive; 5 kg, 40 HP. Regenerates hull at 3 HP/s, up to 150 per battle. |
| `wp_cannon` | Pneumatic cannon | 220 cr | T2 | gun, size 2, 30 kinetic per hit, every 2 s, range 28 m, arc 17°, 22 ammo; 14 kg, 90 HP. Heavy slug with real knockback: shoves targets off line or toward hazards. |
| `wp_disc` | Undercutter disc | 280 cr | T2 | spinner, size 2, 60 kinetic + 12 pierce per hit, range 0.5 m, arc 103°; 15 kg, 110 HP. Mid-weight horizontal spinner: big hits every few seconds. |
| `wp_hammer` | Pneumatic hammer | 190 cr | T1 | hammer, size 2, 31 kinetic per hit, every 2.6 s, range 0.9 m, arc 57°, 6 energy/shot, mounts: top/front, hits top armour; 13 kg, 90 HP. Overhead blow that lands on TOP armour, wherever the target is facing. |
| `wp_tesla` | Tesla coil | 240 cr | T2 | tesla, size 2, 16 electric/s, range 3.2 m, arc 115°, 7 energy/s; 9 kg, 60 HP. Arcs to every bot within 3 m at once: electric damage (full on one or two bots, shared across a bigger crowd), heavy energy drain (stalls spinners and beams), random stutters. |
| `wp_mines` | Mine layer | 190 cr | T2 | deployer, size 1, every 4 s, arc 360°, 6 ammo, mounts: rear/left/right; 8 kg, 60 HP. Drops mines behind you (invisible to weak sensors). Hits BOTTOM armour. |
| `wp_flipper` | Pneumatic flipper | 260 cr | T2 | flipper, size 2, 10 kinetic per hit, every 3 s, range 0.5 m, arc 69°, 8 ammo; 14 kg, 100 HP. Tosses a bot through the air and may leave it on its back, where non-invertible bots without a self-righter risk a count-out. 8 gas charges. |
| `wp_flamer` | Flamethrower | 180 cr | T1 | flamer, size 2, 20 thermal/s, range 4.5 m, arc 40°, 14 ammo; 10 kg, 70 HP. Cone of fire: cooks internals, overheats the victim, lights oil. 14 s of fuel. |

## Round 1
- Venue: **Colosseum** — An open gladiator pit with clear sight lines, a ring of pits around the lone repair pad at the centre, and spiked walls. Typical hazards: spike_wall, flame_vent, saw_slot.
- You start with 1200 cr and no parts (plus your signature part and sweetener after this pick).
- Round-1 shop preview (list prices):
| id | name | price |
|---|---|---|
| `ch_skiff` | Skiff | 90 cr |
| `ch_wasp` | Wasp | 170 cr |
| `ch_brawler` | Brawler | 300 cr |
| `ch_doorstop` | Doorstop | 260 cr |
| `ch_saucer` | Saucer | 300 cr |
| `ch_bastion` | Bastion | 480 cr |
| `dr_2wd` | Two-wheel drive | 70 cr |
| `dr_4wd` | Four-wheel drive | 150 cr |
| `dr_legs` | Shuffler legs | 300 cr |
| `mo_brushed` | Brushed 2 kW | 60 cr |
| `mo_brushless` | Brushless 4 kW | 160 cr |
| `pw_lead` | Lead-acid pack | 50 cr |
| `pw_lipo` | LiPo pack | 140 cr |
| `pw_cap` | Supercap bank | 210 cr |
| `ct_hobby` | Hobby radio | 40 cr |
| `ct_club` | Club-spec link | 130 cr |
| `ct_pro` | Pro telemetry rig | 225 cr |
| `sn_cam` | Arena cam feed | 60 cr |
| `sn_lidar` | Lidar | 160 cr |
| `sn_sniffer` | Signal sniffer | 220 cr |
| `ar_foam` | Ablative foam | 60 cr |
| `ar_steel` | Mild steel | 50 cr |
| `ar_rubber` | Rubber bumper | 80 cr |
| `ar_ar500` | AR500 hardened | 130 cr |
| `ar_titanium` | Titanium | 210 cr |
| `ar_ceramic` | Ceramic tile | 150 cr |
| `ar_reactive` | Reactive tiles | 220 cr |
| `ar_faraday` | Faraday mesh | 90 cr |
| `wp_ram` | Ram plate | 60 cr |
| `wp_spikes` | Lance spikes | 130 cr |
| `wp_plow` | Bulldozer plow | 180 cr |
| `wp_wedge` | Hinged wedge | 90 cr |
| `wp_flipper` | Pneumatic flipper | 260 cr |
| `wp_hammer` | Pneumatic hammer | 190 cr |
| `wp_saw` | Circular saw | 120 cr |
| `wp_drill` | Auger drill | 210 cr |
| `wp_flail` | Chain flail | 110 cr |
| `wp_drum` | Vertical drum | 300 cr |
| `wp_bar` | Horizontal bar spinner | 420 cr |
| `wp_prod` | Shock prod | 110 cr |
| `wp_tesla` | Tesla coil | 240 cr |
| `wp_flamer` | Flamethrower | 180 cr |
| `wp_nailgun` | Nail gun | 120 cr |
| `wp_scatter` | Scattergun | 190 cr |
| `wp_cannon` | Pneumatic cannon | 220 cr |
| `wp_laser` | Cutting laser | 300 cr |
| `wp_net` | Net launcher | 150 cr |
| `wp_foam` | Foam cannon | 170 cr |
| `wp_mines` | Mine layer | 190 cr |
| `wp_oil` | Oil slick dropper | 100 cr |
| `wp_caltrops` | Caltrop spreader | 110 cr |
| `wp_smoke` | Smoke generator | 90 cr |
| `md_srimech` | Self-righting arm | 90 cr |
| `md_booster` | Nitro booster | 150 cr |
| `md_heatsink` | Heat sinks | 90 cr |
| `md_ammo` | Ammo rack | 80 cr |
| `md_battery` | Aux battery | 90 cr |
| `md_extinguisher` | Fire suppression | 70 cr |
| `md_showboat` | Pyro showboat kit | 120 cr |
| `md_anchor` | Mag-lock anchor | 170 cr |
| `md_downforce` | Downforce fan | 160 cr |
| `md_ecm` | ECM jammer | 220 cr |
| `md_flares` | Flare dispenser | 80 cr |
| `md_deadman` | Dead man's switch | 140 cr |
| `md_hardener` | Surge protector | 100 cr |
Private offers (4 discounted parts only you can buy) and tier-3 auctions are revealed in the workshop briefing.

## Decision schema
```jsonc
{
  "pick": "<sponsor id>",          // one of: sp_oxbow | sp_umber | sp_zephyr | sp_vantage | sp_saltmarsh | sp_quarry
  "comment": "≤25 words for the broadcast: why this sponsor",
  "notes": "private notebook, ≤3000 chars, returned verbatim in your next briefing"
}
```
Missing or invalid → you get the first package still available.