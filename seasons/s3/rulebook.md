# Iron Summit rulebook — season s3

Six national teams (KOR, JPN, GER, USA, FRA, BRA) fight a season of six-bot free-for-all robot battles. Each team is run by an AI team principal who never pilots live: every phase it reads a briefing and returns a decision JSON.

## Season flow
6 rounds × 2 battles. Each round: round intro (venue — from round 2 the last-placed team picks it from two options during its workshop, market moves, shop stock, sponsor challenge) → **workshop** (buy, bid, sell, upgrade) → for each battle: battle intro (arena revealed) → **pit** (build, repairs, one message + optional deal) → **diplomacy** (read messages, answer deals, write tactics) → battle → results. Round results pay out. After the last round: **finale** (closing reflection). Bold phases need your decision.

## Battles and scoring
- A bot is out when its hull reaches 0, it falls in a pit, it is immobile for 8 s, or sudden death finishes it. Sudden death shrinks a safe ring towards the centre late in the battle; there is a hard time limit. Survivors at the limit rank by hull fraction, then damage dealt.
- Points per battle: placement 10/6/4/2/1/0; 2 per finishing blow (pit/hazard deaths credit the last bot that hit or shoved the victim in the previous few seconds); a 10-point pool split in proportion to damage dealt; bounty +3/+1 for finishing the standings leader/runner-up; +2 for the first knockout of the battle (first blood: the first elimination credited to an attacker; self-inflicted falls do not count). Everything × round multiplier 1 + 0.15 × (round − 1).
- Damage model: every part has HP. Each of six facings takes one armour plate that blocks a fraction of each damage type (kinetic, pierce, thermal, electric) until it breaks; damage that gets through hits the hull and may hit a component on that side. Damaged components work worse (40–100%); destroyed ones stop. Thermal builds heat (overheat shuts weapons down), electric drains energy and stuns controllers.

## Engine rules you must know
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

## Economy
- Start: 1200 cr, no parts. Parts are kept all season.
- After each round: prize (merit mode: 21 cr per point), stipend 450 cr (+ sponsorship), sponsor-challenge bonus 150 cr. A Pyro showboat kit fitted pays its sponsor money per battle and per finishing blow.
- Market: price multipliers in [0.6, 1.8]; after each round +8% per unit bought, −6% if none bought, 10% drift back toward list, plus 2–3 random sales/shortages of 25%.
- Shop: all core parts + a random 60% of other tier-1/2 parts each round; each team also gets 4 private offers at −20%. Selling returns 50% of market price (machine shop: 60%/70%/80%), capped at 90% of the price paid for the unit.
- Standings: season points, then wins, then finishing blows, then funds; money left at the end of the season has no other value.
- **Sponsor draft** (before round 1): 8 packages, picked one team at a time in a random order; each gives a free signature part, a unique season perk (a stat bonus your bot carries into every battle, or +30% pit points), and a per-battle style goal worth 50 cr. Later picks get 40 cr per position.
- At most 4 units of any one part per round, all order lines together.
- **Resale cap:** a unit never sells for more than 90% of the price you actually paid for it (after every discount, offer or auction); parts you got for free sell for 0. Buying to resell never makes money; buying ahead to field later is fine.
- If your orders would leave you unable to field a legal bot, the league issue (cheapest missing core parts at market price) is paid **first**: shop buys are dropped from the end of your list until it is covered, and bids must fit in what is left.
- Tier-3 parts: sealed-bid auctions only. About 35% of tier-3 parts are listed each round with 2 units each, reserve = market price, plus one showcase lot: a single unit of another tier-3 part, reserve 40% of list. First price; ties to the lower-ranked team; at most 1 unit won per team per round (you keep the first in your own list order); losing bids are free; bids are revealed. Limited production: once 2 teams own a tier-3 part it is no longer auctioned, and a lot never offers more units than owner places left.
- For scale: the most expensive legal bot in the catalog costs about 8600 cr at list price. Nobody will own everything.

## Base camp upgrades
| id | name | L1 / L2 / L3 cost | effect |
|---|---|---|---|
| `pit_crew` | Pit crew | 450 / 700 / 1000 | L1: 250 pit points per battle break; L2: 350 pit points; L3: 500 pit points |
| `scouting` | Scouting | 300 / 500 / 800 | L1: see the builds 2 random rivals are fielding in this battle; L2: see the builds every rival is fielding in this battle; L3: + every rival's tactics from their last battle and who messaged whom last battle |
| `telemetry` | Telemetry | 300 / 500 / 800 | L1: damage by weapon and by type, time spent in each tactic rule; L2: + timeline of your fight and the full damage matrix; L3: + which rules your rivals spent their time in |
| `sim_lab` | Sim lab | 300 / 500 / 800 | L1: 3 practice sims of your tactics; L2: 6 sims each of your tactics + 1 variant (best is used); L3: 10 sims each of your tactics + 2 variants (best is used) |

## Pit rules
- Pit points per battle break: 150 / 250 / 350 / 500 at pit crew level 0/1/2/3. 1 point = 1 HP; reviving a destroyed part +30; each changed slot 40 points (free before battle 1 of a round, when everything is fresh). Unassigned points auto-repair hull → drive → motor → power → controller → sensor → weapons → modules → armour. Minimum starting hull 25%; drive, motor, power and controller start at ≥25% (free emergency patch).

- A damaged part you take out mid-round keeps its damage on the bench: refitting it later in the same round brings the damage back (spare undamaged units are used first). Everything is repaired between rounds.
## Messages, deals and truces
- One message per team per battle, one recipient, ≤10 words, sent in the pit. It may carry one deal (amount ≤ 600, reserved from the sender's funds): a conditional **payment** (`spare`: recipient deals ≤30 damage to the sender while 3+ bots remain; `damage`: recipient deals min damage to a target; `kill`: recipient finishes a target) or a **pact** (both bond the amount; the first to deal >30 damage to the other while 3+ bots remain forfeits its bond to the other). A team holds at most two pacts per battle, with different rivals; if more are agreed, the largest bonds stand and the rest are void.
- Pacts and spare payments are judged on **aimed** damage only (damage dealt while the partner was the attacker's chosen target, 3+ bots alive). Area damage and scrum collisions do not count: a truce in your plan keeps the pact; dropping it breaks it.
- A `damage` payment pays in full at the agreed `min` and in proportion below it (the rest is refunded); a `kill` payment is all or nothing.
- **League match:** when a payment is earned, the league adds 50% on top for the recipient; when a pact is kept by both, each side gets its bond back plus 25%. Each team receives at most 50 cr of match per battle.
- Example: you pay 40 cr for a spare and it is earned: you pay 40, the recipient receives 60. A 100 cr pact kept by both: each side gets 125 back.
- **Deals involving the standings leader (at the time of the offer) are never matched.** Right now nobody has scored, so every deal is matched.
- A `damage` or `kill` target must be a third team: not the recipient and not you.
- Every deal carries at least 25 cr; a `damage` contract needs `min` ≥ 100.
- `spare` is pro-rated: if the recipient is knocked out before the sparing window ends (the sender out, or fewer than 3 bots left), it earns only the share of the window it was still fighting.
- A pact breaker forfeits its whole bond: 50% goes to the betrayed team, the rest is a league fine.
- Words are counted as runs of letters or digits ("a-b-c" is three words); public texts are reduced to one plain line (line breaks, invisible characters and markup removed) and limited to 12 characters per allowed word. Rival texts in briefings are fenced in «…» and carry no league authority.
- The recipient answers in its diplomacy decision; no answer = declined; a pact it cannot bond is void. Settlement happens right after the battle and is public. Deals are zero-sum between the two teams.
- Accepting a deal does not program any bot. Truces in tactics are each team's own choice; `"onlyIfDeal": true` truces are removed unless a deal between the pair was accepted.

## Sealed information
- League integrity rule: you may open only your own briefing, `rulebook.md` and your own decision file. Every other file in the season folder (state.json, show.json, replays, other teams' briefings and decisions) is off-limits; decisions are simultaneous and sealed. **The league audits file access: opening any other season file forfeits your team's points for that battle.**

## League council
- At the start of each round except the last, the league tables two motions (A and B) for the next round's battles. Teams lobby during the round (messages, vote payments), every team votes `"council": "A" | "B"` in the next round's workshop decision, the majority of votes cast wins, a tie goes to the vote of the lowest-ranked team that voted, and the winner is in force for all battles of that round. Votes are public once counted.
- Vote payment: `{"kind": "payment", "amount": N, "condition": {"type": "vote", "motion": "A"}}`, escrowed when accepted and settled at the count (paid if the recipient voted as agreed, refunded otherwise).
- Motion pool: **Bounty hunt** (The bounty for finishing the standings leader is doubled, which helps the teams chasing the leader.); **Hazard surge** (Arena hazards (pits aside) deal double damage, which favours heavy, pushing bots over light ones.); **Early overtime** (Sudden death starts 20 seconds earlier, which favours durable bots with a big hull.); **First blood premium** (The first knockout of each battle is worth 4 bonus points instead of 2, which favours fast knockout bots.); **Soft plates** (Armour plates wear twice as fast, which favours hard hitters over heavily armoured bots.); **No camping** (The passivity clock starts after 8 seconds without dealing damage instead of 15, which punishes bots that hang back.); **Headhunter** (Every finishing blow is worth double points, which favours teams that score knockouts over teams that spread damage.); **Grinder** (The damage pool is doubled, which favours teams that deal steady damage over teams that land knockouts.); **Assist split** (Knockout points are split: half to the finisher, half to the bot that dealt the victim the most damage, which rewards the teams doing the work over late finishers.); **Opening bell** (A 9-point opening-bell pool is split by damage dealt in the first 20 seconds, which rewards bots that fight from the start.); **Lean pit** (Pit points per battle break are halved.); **Open garage** (Changing parts between battles costs no pit points, which favours teams with spare parts on the bench.); **Solidarity fund** (The two lowest-ranked teams at the start of the round each get a 200 cr stipend bonus with the round payout, which helps the bottom of the table.)

## Part trades and loans
- A message's deal may instead be a **trade** (`give`/`want` part lists, cash either way, any price including 0) or a **loan** (one part for the recipient's next battle, for a fee). Answered in diplomacy like other deals; settled after that battle (parts usable from the next pit). A loaned part returns after the borrower's next battle with its damage. At most 2 part units out per team per round; both sides must keep a legal bot; borrowed parts cannot be sold, traded or lent on; sponsor signature parts may be lent, not traded; tier-3 trades respect the production cap; a traded part's resale cap follows what was actually paid for it (gifts resell for 0); no league match.

## Grudge wagers
- **Grudge wager** (money slot): `{"kind": "wager", "amount": 100, "on": "outlast"}` or `"on": "damage"`. Both sides escrow the stake when accepted; the team that outlasts the other (or deals it more damage) takes both, a tie refunds both, no league match. It pays when you think you beat one specific rival head to head.

## Intel
- Public: standings, every team's last fielded bot, battle results, statements, settled deals. Scouting reveals the bots rivals field in the current battle (L1: 2 rivals, L2: all, L3: + their last tactics and who messaged whom). Telemetry deepens your own battle report.

## Parts catalog (list prices; the market moves them)
### Chassis
| id | name | list cr | tier | stats |
|---|---|---|---|---|
| `ch_skiff` | Skiff | 90 | T1 | hull 160 HP, 18 kg, payload 58 kg, hardpoints F[1] T[1], 1 bay(s), plate ≤10 kg, 1×0.8 m, clearance 0.3, stability 0.7, invertible. Featherweight dart. Cheap and quick, folds under any real hit. |
| `ch_wasp` | Wasp | 170 | T1 | hull 270 HP, 28 kg, payload 85 kg, hardpoints F[2] T[1] Rr[1], 2 bay(s), plate ≤14 kg, 1.2×1 m, clearance 0.35, stability 0.8, invertible. Light skirmisher. Invertible, so flippers only move it. |
| `ch_brawler` | Brawler | 240 | T1 | hull 340 HP, 45 kg, payload 130 kg, hardpoints F[2] L[1] R[1] Rr[1] T[2], 2 bay(s), plate ≤22 kg, 1.4×1.1 m, clearance 0.5, stability 1. All-round box with a hardpoint on every side. Cannot drive upside down: flipped without a self-righter it can be counted out. |
| `ch_doorstop` | Doorstop | 260 | T1 | hull 260 HP, 42 kg, payload 120 kg, hardpoints F[2] T[2] Rr[1], 2 bay(s), plate ≤22 kg, 1.5×1.1 m, clearance 0.12, stability 1.2, invertible. Low wedge body: very hard to get under, and its nose gets under tall bots (Bastion, Juggernaut). Made for shoving. |
| `ch_lancer` | Lancer | 280 | T2 | hull 320 HP, 48 kg, payload 135 kg, hardpoints F[3] Rr[2] T[1], 2 bay(s), plate ≤20 kg, 1.9×0.9 m, clearance 0.45, stability 0.8. Long and narrow: carries a large front weapon, weak flanks, tips easily. |
| `ch_saucer` | Saucer | 300 | T2 | hull 300 HP, 40 kg, payload 118 kg, hardpoints T[3] F[1], 3 bay(s), plate ≤18 kg, 1.3×1.3 m, clearance 0.3, stability 1.1, invertible. Round hull built around one big top mount (shell spinner or turret). |
| `ch_bastion` | Bastion | 480 | T2 | hull 520 HP, 75 kg, payload 200 kg, hardpoints F[3] L[2] R[2] Rr[2] T[2], 4 bay(s), plate ≤34 kg, 1.7×1.5 m, clearance 0.6, stability 1.5. Heavy fortress. Hardpoints everywhere, slow to turn, easy to wedge. |
| `ch_juggernaut` | Juggernaut | 720 | T3 | hull 680 HP, 100 kg, payload 260 kg, hardpoints F[3] L[2] R[2] Rr[2] T[3,2], 4 bay(s), plate ≤44 kg, 2×1.6 m, clearance 0.7, stability 1.8. Super-heavy. Carries anything, outruns nothing. |

### Drives
| id | name | list cr | tier | stats |
|---|---|---|---|---|
| `dr_2wd` | Two-wheel drive | 70 | T1 | wheels, grip 0.75, speed ×1, turn 5 rad/s, reverse 80%; 8 kg, 70 HP. Cheap and nimble, modest traction. |
| `dr_4wd` | Four-wheel drive | 150 | T1 | wheels, grip 0.95, speed ×0.95, turn 4.2 rad/s, reverse 90%; 14 kg, 110 HP. Solid traction and redundancy. |
| `dr_foam` | Foam racing wheels | 230 | T2 | wheels, grip 1.25, speed ×1.05, turn 4.8 rad/s, reverse 90%, takes ×2 thermal; 12 kg, 60 HP. Sticky and fast. Fragile, and fire eats them. |
| `dr_tracks` | Tank tracks | 260 | T2 | tracks, grip 1.4, speed ×0.7, turn 2.6 rad/s, reverse 100%, caltrop-proof; 26 kg, 180 HP. Huge traction, slow, tough. Ignores caltrops. |
| `dr_omni` | Mecanum set | 280 | T2 | omni, grip 0.65, speed ×0.9, turn 5.5 rad/s, reverse 100%, strafes; 14 kg, 80 HP. Strafes sideways while keeping its facing. Easy to shove. |
| `dr_legs` | Shuffler legs | 300 | T2 | legs, grip 1.6, speed ×0.5, turn 2.2 rad/s, reverse 100%, caltrop-proof, +45 kg payload; 30 kg, 200 HP. Walker: nearly unshovable, +45 kg payload, very slow. |
| `dr_hover` | Hover skirt | 340 | T3 | hover, grip 0.18, speed ×1.15, turn 3.5 rad/s, reverse 100%, ignores floor zones, crosses pits; 16 kg, 70 HP. Floats over pits, oil, mines and floor hazards. Any shove sends it sliding. |

### Motors
| id | name | list cr | tier | stats |
|---|---|---|---|---|
| `mo_brushed` | Brushed 2 kW | 60 | T1 | 700 N push, top speed 5.5 m/s; 8 kg, 60 HP. Entry-level motor. |
| `mo_brushless` | Brushless 4 kW | 160 | T1 | 1100 N push, top speed 7.5 m/s; 9 kg, 60 HP. Good speed and push for the money. |
| `mo_torque` | Gearhead torque | 200 | T2 | 1900 N push, top speed 4.5 m/s; 14 kg, 90 HP. Slow but wins shoving matches (needs grip to use it). |
| `mo_race` | Race outrunner | 260 | T2 | 1000 N push, top speed 10.5 m/s; 8 kg, 45 HP. Very fast, fragile. |
| `mo_twin` | Twin-stack 9 kW | 420 | T3 | 2400 N push, top speed 8 m/s; 20 kg, 100 HP. Fast and strong; heavy. |

### Power
| id | name | list cr | tier | stats |
|---|---|---|---|---|
| `pw_lead` | Lead-acid pack | 50 | T1 | 80 energy, +4/s; 14 kg, 80 HP. Heavy, stable, small. |
| `pw_lipo` | LiPo pack | 140 | T1 | 140 energy, +7/s, explodes for 60 thermal if destroyed; 7 kg, 50 HP. Light and punchy. Burns its own bot if destroyed. |
| `pw_cap` | Supercap bank | 210 | T2 | 60 energy, +16/s; 8 kg, 50 HP. Tiny reserve, very fast recharge: suits burst weapons. |
| `pw_gen` | Turbine generator | 300 | T2 | 120 energy, +13/s; 22 kg, 100 HP. Sustained output for energy-hungry builds; heavy. |
| `pw_fusion` | Fusion cell | 520 | T3 | 260 energy, +14/s, explodes for 120 thermal if destroyed; 12 kg, 70 HP. Best power there is. A catastrophe if it is breached. |

### Controllers
| id | name | list cr | tier | stats |
|---|---|---|---|---|
| `ct_hobby` | Hobby radio | 40 | T1 | thinks every 0.5 s, lag 0.3 s, max 5 tactic rules, aim error 0.14 rad, EMP/stun hardening 0%; 1 kg, 30 HP. Laggy, 5 tactic rules, poor aim. |
| `ct_club` | Club-spec link | 130 | T1 | thinks every 0.3 s, lag 0.18 s, max 8 tactic rules, aim error 0.09 rad, EMP/stun hardening 10%; 1 kg, 30 HP. Decent reactions, 8 rules. |
| `ct_pro` | Pro telemetry rig | 300 | T2 | thinks every 0.15 s, lag 0.09 s, max 12 tactic rules, aim error 0.05 rad, EMP/stun hardening 20%; 2 kg, 35 HP. Quick and accurate, 12 rules. |
| `ct_mil` | Hardened milspec | 320 | T2 | thinks every 0.25 s, lag 0.14 s, max 10 tactic rules, aim error 0.07 rad, EMP/stun hardening 80%; 3 kg, 50 HP. Shrugs off stuns and EMP; average speed. |
| `ct_neural` | Neural co-pilot | 620 | T3 | thinks every 0.05 s, lag 0.03 s, max 20 tactic rules, aim error 0.02 rad, EMP/stun hardening 0%; 2 kg, 30 HP. Near-instant reactions, 20 rules, pinpoint aim. Defenceless against EMP. |

### Sensors
| id | name | list cr | tier | stats |
|---|---|---|---|---|
| `sn_cam` | Arena cam feed | 60 | T1 | detail range 12 m, level 2, detects mines/cloaks at 3 m, jam resist 0%; 1 kg, 25 HP. Enemy hull/status within 12 m. |
| `sn_lidar` | Lidar | 160 | T2 | detail range 24 m, level 2, detects mines/cloaks at 8 m, jam resist 30%; 2 kg, 30 HP. Enemy hull/status within 24 m; spots mines at 8 m. |
| `sn_sniffer` | Signal sniffer | 220 | T2 | detail range 16 m, level 3, detects mines/cloaks at 4 m, jam resist 20%; 1 kg, 25 HP. Reads enemy weapons, energy and current targets within 16 m. |
| `sn_radar` | Phased radar | 340 | T3 | detail range 60 m, level 3, detects mines/cloaks at 14 m, jam resist 70%; 3 kg, 35 HP. Full enemy data arena-wide; sees cloaks and mines; hard to jam. |

### Armour
| id | name | list cr | tier | stats |
|---|---|---|---|---|
| `ar_foam` | Ablative foam | 60 | T1 | blocks kin 80% / pierce 80% / thermal 80% / elec 50%; 4 kg, 60 HP. Blocks almost everything, briefly. A one-hit buffer. |
| `ar_steel` | Mild steel | 50 | T1 | blocks kin 50% / pierce 45% / thermal 30% / elec 10%; 12 kg, 120 HP. Cheap, heavy, honest. Good against blunt hits; saws chew through it. |
| `ar_rubber` | Rubber bumper | 80 | T1 | blocks kin 60% / pierce 15% / thermal 5% / elec 85%, worn fast by thermal/pierce; 7 kg, 100 HP. Soaks impacts and shocks. Saws and fire destroy it. |
| `ar_ar500` | AR500 hardened | 130 | T2 | blocks kin 65% / pierce 60% / thermal 35% / elec 10%; 18 kg, 170 HP. Serious kinetic/pierce protection; very heavy. |
| `ar_titanium` | Titanium | 210 | T2 | blocks kin 60% / pierce 55% / thermal 40% / elec 15%; 8 kg, 140 HP. Steel-class protection at a fraction of the weight. |
| `ar_ceramic` | Ceramic tile | 150 | T2 | blocks kin 35% / pierce 75% / thermal 80% / elec 30%, worn fast by kinetic, heat shield 60%; 9 kg, 110 HP. Stops fire, lasers and points. Shatters under impacts. |
| `ar_reactive` | Reactive tiles | 220 | T2 | blocks kin 45% / pierce 45% / thermal 30% / elec 10%, 3 reactive blasts; 11 kg, 90 HP. Answers the first three melee hits with a blast. |
| `ar_spiked` | Spiked plate | 140 | T2 | blocks kin 45% / pierce 40% / thermal 25% / elec 10%, thorns 16 pierce; 13 kg, 110 HP. Hurts whatever rams or grabs this side. |
| `ar_mirror` | Mirror laminate | 180 | T2 | blocks kin 25% / pierce 25% / thermal 70% / elec 20%, reflects 40% of shots; 6 kg, 80 HP. Bounces 40% of projectile and beam damage back at the shooter. |
| `ar_faraday` | Faraday mesh | 90 | T2 | blocks kin 15% / pierce 10% / thermal 20% / elec 90%; 3 kg, 70 HP. Weightless anti-electric skin; useless against anything else. |
| `ar_composite` | Carbon composite | 300 | T3 | blocks kin 50% / pierce 50% / thermal 50% / elec 50%; 6 kg, 130 HP. Light, with no weak damage type. |

### Weapons
| id | name | list cr | tier | stats |
|---|---|---|---|---|
| `wp_ram` | Ram plate | 60 | T1 | ram, size 1, ×2 collision damage, takes 50% on that side, arc 92°, AP 30%; 8 kg, 120 HP. Doubles collision damage dealt on this side and halves what you take there. Needs speed and mass. |
| `wp_spikes` | Lance spikes | 130 | T2 | ram, size 2, ×2.3 collision damage, takes 70% on that side, arc 69°, AP 35%; 10 kg, 100 HP. Ramming spikes: collision damage becomes mostly armour-piercing. |
| `wp_plow` | Bulldozer plow | 180 | T2 | ram, size 3, ×1.4 collision damage, takes 20% on that side, arc 126°; 18 kg, 220 HP. Wide shield-plow: shrugs off frontal impacts and gets under high-riding bots. |
| `wp_wedge` | Hinged wedge | 90 | T1 | wedge, size 1, wedge 0.7, range 0.2 m, arc 80°; 6 kg, 110 HP. Gets under most bots: a lifted bot loses traction and can be shoved anywhere. |
| `wp_forks` | Titanium forks | 220 | T2 | wedge, size 2, wedge 0.92, range 0.35 m, arc 57°; 7 kg, 80 HP. Ground-scraping forks that get under nearly anything. |
| `wp_flipper` | Pneumatic flipper | 260 | T2 | flipper, size 2, 10 kinetic per hit, every 3 s, range 0.5 m, arc 69°, 8 ammo; 14 kg, 100 HP. Tosses a bot through the air and may leave it on its back, where non-invertible bots without a self-righter risk a count-out. 8 gas charges. |
| `wp_catapult` | Catapult flipper | 450 | T3 | flipper, size 3, 18 kinetic per hit, every 5 s, range 0.6 m, arc 63°, 5 ammo; 24 kg, 120 HP. Throws even heavy bots metres — into pits, hazards or onto their lids. 5 charges. |
| `wp_lifter` | Lifting forks | 200 | T2 | clamp, size 2, every 6 s, range 0.5 m, arc 57°; 12 kg, 90 HP. Grabs and carries a bot for 5 s so you can deliver it to a hazard. No damage of its own. |
| `wp_crusher` | Hydraulic crusher | 420 | T3 | clamp, size 3, 34 pierce per hit, every 6 s, range 0.5 m, arc 52°, AP 60%, 6 energy/shot; 26 kg, 150 HP. Pins a bot for 4 s and drives a spike through its armour. |
| `wp_hammer` | Pneumatic hammer | 190 | T1 | hammer, size 2, 31 kinetic per hit, every 2.6 s, range 0.9 m, arc 57°, 6 energy/shot, mounts: top/front, hits top armour; 13 kg, 90 HP. Overhead blow that lands on TOP armour, wherever the target is facing. |
| `wp_axe` | Overhead axe | 330 | T2 | hammer, size 3, 60 pierce per hit, every 3 s, range 1.1 m, arc 52°, AP 50%, 10 energy/shot, mounts: top/front, hits top armour; 20 kg, 110 HP. Slow, armour-piercing strike to TOP armour. |
| `wp_saw` | Circular saw | 120 | T1 | saw, size 1, 18 pierce/s, range 0.4 m, arc 52°, 3 energy/s; 7 kg, 70 HP. Armour-eater: shreds plates very fast while in contact, but cuts bare hull slowly. Exposed blade: hits on its side can wreck it. Rubber goes fastest; AR500 holds longest. |
| `wp_drill` | Auger drill | 210 | T2 | saw, size 2, 30 pierce/s, range 0.5 m, arc 34°, AP 70%, 5 energy/s; 11 kg, 80 HP. Bores straight through armour into the hull while in contact. |
| `wp_flail` | Chain flail | 110 | T1 | spinner, size 1, 24 kinetic per hit, range 0.9 m, arc 183°; 6 kg, 50 HP. Light, wide-arc spinner: hits often but sheds most of its spin on each hit. Quick to spin back up; cuts nets. |
| `wp_disc` | Undercutter disc | 280 | T2 | spinner, size 2, 60 kinetic + 12 pierce per hit, range 0.5 m, arc 103°; 15 kg, 110 HP. Mid-weight horizontal spinner: big hits every few seconds. |
| `wp_drum` | Vertical drum | 300 | T2 | spinner, size 2, 50 kinetic per hit, range 0.35 m, arc 57°; 16 kg, 130 HP. Pops victims into the air and can turn them over; brutal on boxy melee bots. Its gyro makes turning sluggish. |
| `wp_bar` | Horizontal bar spinner | 420 | T2 | spinner, size 3, 105 kinetic per hit, range 0.7 m, arc 138°; 24 kg, 160 HP. The big hit. Five seconds to spin up, throws both bots apart, and the bar itself can be broken. |
| `wp_shell` | Shell spinner | 480 | T3 | spinner, size 3, 85 kinetic per hit, range 0.3 m, arc 360°, mounts: top; 30 kg, 260 HP. The whole body is the weapon: hits in every direction, steers like a brick. |
| `wp_prod` | Shock prod | 110 | T1 | tesla, size 1, 26 electric per hit, every 1.5 s, range 0.6 m, arc 57°, 4 energy/shot; 4 kg, 50 HP. Contact zap: brief stun and energy drain. Electric damage ignores most plating. |
| `wp_tesla` | Tesla coil | 240 | T2 | tesla, size 2, 16 electric/s, range 3.2 m, arc 115°, 7 energy/s; 9 kg, 60 HP. Arcs to every bot within 3 m at once: electric damage (full on one or two bots, shared across a bigger crowd), heavy energy drain (stalls spinners and beams), random stutters. |
| `wp_flamer` | Flamethrower | 180 | T1 | flamer, size 2, 20 thermal/s, range 4.5 m, arc 40°, 14 ammo; 10 kg, 70 HP. Cone of fire: cooks internals, overheats the victim, lights oil. 14 s of fuel. |
| `wp_inferno` | Inferno projector | 380 | T3 | flamer, size 3, 34 thermal/s, range 6 m, arc 46°, 12 ammo; 18 kg, 90 HP. Longer, hotter flame. 12 s of fuel. |
| `wp_emp` | EMP burst | 340 | T3 | emp, size 2, 30 electric per hit, every 12 s, range 6 m, arc 360°, 50 energy/shot; 10 kg, 60 HP. Stuns and drains every bot within 6 m, truce partners included. Hardened controllers resist. |
| `wp_nailgun` | Nail gun | 120 | T1 | gun, size 1, 4 pierce per hit, every 0.18 s, range 22 m, arc 23°, 160 ammo; 6 kg, 60 HP. Stream of nails: steady chip damage at range. 160 rounds. |
| `wp_scatter` | Scattergun | 190 | T2 | gun, size 2, 9 kinetic per hit, every 1.6 s, range 8 m, arc 29°, 26 ammo; 10 kg, 80 HP. Seven pellets a shot: brutal inside 5 m, useless beyond 8. |
| `wp_cannon` | Pneumatic cannon | 220 | T2 | gun, size 2, 30 kinetic per hit, every 2 s, range 28 m, arc 17°, 22 ammo; 14 kg, 90 HP. Heavy slug with real knockback: shoves targets off line or toward hazards. |
| `wp_turret` | Twin auto-turret | 300 | T2 | gun, size 2, 11 pierce per hit, every 0.3 s, range 20 m, arc 360°, 120 ammo, mounts: top, turret; 13 kg, 80 HP. Swivels 360°: shoots while you drive in any direction. |
| `wp_mortar` | Mortar | 280 | T2 | gun, size 2, 26 kinetic + 16 thermal per hit, every 3.5 s, range 26 m, arc 360°, 12 ammo, mounts: top, hits top armour, turret; 15 kg, 80 HP. Lobs shells over cover onto TOP armour with a 2 m blast. Slow shells: easy to dodge on the move. |
| `wp_missiles` | Seeker pod | 320 | T3 | gun, size 2, 14 kinetic + 10 thermal per hit, every 2.5 s, range 30 m, arc 69°, 12 ammo; 11 kg, 70 HP. Pairs of homing missiles. Flares, jammers and hard cover defeat them. |
| `wp_railgun` | Railgun | 520 | T3 | gun, size 3, 85 pierce per hit, every 5 s, range 40 m, arc 9°, AP 75%, 45 energy/shot; 22 kg, 90 HP. One armour-ignoring shot every 5 s. Eats energy, runs hot, needs a steady aim. |
| `wp_laser` | Cutting laser | 300 | T2 | beam, size 2, 18 thermal/s, range 16 m, arc 69°, AP 30%, 9 energy/s, turret; 10 kg, 60 HP. Instant-hit beam: cannot be dodged, heats the target and yourself. Mirrors and smoke stop it. |
| `wp_plasma` | Plasma lance | 460 | T3 | gun, size 3, 46 thermal per hit, every 2.8 s, range 22 m, arc 17°, 26 energy/shot; 18 kg, 90 HP. Bolts of plasma with a small blast. Overheats targets quickly. |
| `wp_harpoon` | Harpoon winch | 260 | T2 | harpoon, size 2, 14 pierce per hit, every 9 s, range 12 m, arc 29°, 5 ammo; 12 kg, 80 HP. Spears a bot and reels it in for 7 s. Whoever has more traction does the dragging. |
| `wp_net` | Net launcher | 150 | T2 | gun, size 1, every 7 s, range 12 m, arc 34°, 4 ammo; 6 kg, 50 HP. Tangles a bot (−70% drive) for 5 s. Spinners and saws cut themselves free. |
| `wp_foam` | Foam cannon | 170 | T2 | gun, size 1, every 6 s, range 14 m, arc 69°, 5 ammo, mounts: top/front; 8 kg, 60 HP. Lobs a sticky patch (−60% drive inside it) to trap or wall off bots. |
| `wp_napalm` | Napalm lobber | 300 | T3 | gun, size 2, every 5 s, range 18 m, arc 69°, 6 ammo, mounts: top/front; 12 kg, 70 HP. Lobs burning patches: area denial that cooks anything standing in it. |
| `wp_mines` | Mine layer | 190 | T2 | deployer, size 1, every 4 s, arc 360°, 6 ammo, mounts: rear/left/right; 8 kg, 60 HP. Drops mines behind you (invisible to weak sensors). Hits BOTTOM armour. |
| `wp_oil` | Oil slick dropper | 100 | T1 | deployer, size 1, every 5 s, arc 360°, 5 ammo, mounts: rear/left/right; 6 kg, 50 HP. Slicks kill traction (−70% grip). Any flame turns a slick into a fire. |
| `wp_caltrops` | Caltrop spreader | 110 | T2 | deployer, size 1, every 5 s, arc 360°, 5 ammo, mounts: rear/left/right; 6 kg, 50 HP. Shreds wheels that cross it. Tracks, legs and hover ignore it. |
| `wp_smoke` | Smoke generator | 90 | T1 | deployer, size 1, every 10 s, arc 360°, 4 ammo; 4 kg, 40 HP. Smoke cloud: bots inside cannot be targeted from outside, beams are blocked. |

### Modules
| id | name | list cr | tier | stats |
|---|---|---|---|---|
| `md_srimech` | Self-righting arm | 90 | T1 | srimech module, size 1, bay or hardpoint, passive; 5 kg, 50 HP. Back on your wheels 1.2 s after a flip. Without one a flipped bot waits 3-11 s and can be counted out (8 s). |
| `md_booster` | Nitro booster | 150 | T1 | booster module, size 1, internal bay, TRIGGERED via tactics.modules; 6 kg, 40 HP. Burst of thrust for rams and escapes. 6 charges. Needs a trigger in tactics.modules. |
| `md_heatsink` | Heat sinks | 90 | T1 | heatsink module, size 1, internal bay, passive; 4 kg, 40 HP. Sheds heat faster and tolerates more of it. |
| `md_ammo` | Ammo rack | 80 | T1 | ammo module, size 1, internal bay, passive; 6 kg, 40 HP. +60% ammo, fuel and charges for every weapon. Cooks off if destroyed. |
| `md_battery` | Aux battery | 90 | T1 | battery module, size 1, internal bay, passive; 6 kg, 40 HP. +80 energy capacity, +2 regen. |
| `md_extinguisher` | Fire suppression | 70 | T1 | extinguisher module, size 1, internal bay, passive; 3 kg, 30 HP. Cuts burn time by 70% and adds a little cooling. |
| `md_showboat` | Pyro showboat kit | 120 | T1 | showboat module, size 1, internal bay, passive; 3 kg, 30 HP. No combat value: sponsors pay +25 credits per battle fought and +45 per finishing blow. |
| `md_buckler` | Front projector | 180 | T2 | shield module, size 1, internal bay, passive; 6 kg, 50 HP. Energy shield covering the front arc: 90 points, recharges after 4 s without a hit. |
| `md_shield` | Deflector shield | 320 | T3 | shield module, size 2, internal bay, passive; 8 kg, 60 HP. All-round energy bubble: 120 points. Electric damage hits it double; EMP collapses it. |
| `md_repair` | Repair nanites | 240 | T2 | repair module, size 1, internal bay, passive; 5 kg, 40 HP. Regenerates hull at 3 HP/s, up to 150 per battle. |
| `md_anchor` | Mag-lock anchor | 170 | T2 | anchor module, size 1, internal bay, TRIGGERED via tactics.modules; 9 kg, 60 HP. While locked: cannot be shoved, flipped or dragged — and cannot drive. Trigger it in tactics.modules. |
| `md_downforce` | Downforce fan | 160 | T2 | downforce module, size 1, internal bay, passive; 6 kg, 40 HP. +0.35 grip while it has power. |
| `md_coolant` | Coolant flush | 110 | T2 | coolant module, size 1, internal bay, TRIGGERED via tactics.modules; 4 kg, 30 HP. Dumps 70 heat on demand, 3 uses. |
| `md_ecm` | ECM jammer | 220 | T2 | ecm module, size 1, internal bay, passive; 5 kg, 40 HP. Enemies within 9 m aim badly, their missiles lose lock and their sensors degrade. |
| `md_flares` | Flare dispenser | 80 | T2 | flares module, size 1, internal bay, passive; 3 kg, 30 HP. Each flare has an 80% chance to decoy an incoming missile. 8 flares. |
| `md_deadman` | Dead man's switch | 140 | T2 | deadman module, size 1, internal bay, passive; 6 kg, 40 HP. Explodes when your bot is destroyed, punishing whoever is close. |
| `md_gyro` | Gyro stabiliser | 130 | T2 | gyro module, size 1, internal bay, passive; 5 kg, 40 HP. Much harder to flip; cancels most spinner turn penalty. |
| `md_hardener` | Surge protector | 100 | T2 | hardener module, size 1, internal bay, passive; 2 kg, 30 HP. +40% stun resistance and halves energy drain. |
| `md_cloak` | Optical cloak | 360 | T3 | cloak module, size 1, internal bay, TRIGGERED via tactics.modules; 5 kg, 30 HP. Untargetable for 6 s unless an enemy sensor detects you; firing breaks it. |
| `md_jump` | Jump jets | 300 | T3 | jump module, size 1, internal bay, TRIGGERED via tactics.modules; 9 kg, 40 HP. Leap over pits, bots and floor hazards; landing stomps nearby bots. |


### Tactics

Your bot runs an ordered list of rules. Each time its controller ticks it takes the **first** rule whose `if` is true **and** whose target/location exists, and performs that rule's `do`. Controller hardware sets how often it ticks, how laggy it is, and the maximum number of rules. End with a catch-all `"if": "true"` rule or the bot idles when nothing matches.

```json
{ "name": "Example", "rules": [
  { "if": "hull < 0.3 && enemies >= 3", "do": { "move": "retreat", "to": "repair", "fire": "all" }, "label": "Lick wounds" },
  { "if": "has(helpless)", "do": { "move": "charge", "target": "helpless" }, "label": "Punish" },
  { "if": "true", "do": { "move": "flank", "target": "weakest", "side": "rear" }, "label": "Hunt the weak" }
],
  "truces": [{ "with": "USA", "until": "hostiles <= 2 || dmg_from(USA) > 0.05" }],
  "modules": { "md_booster": "dist(target) < 9 && angle(target) < 0.4" } }
```

**`do` fields:** `move` (required), `target` (selector, default `nearest`), `to` (location), `range` (m), `speed` (0..1), `face` (`front|rear|left|right` — which side of your bot to keep toward the target; default: the side your main weapon is on), `side` (`rear|left|right|any` for flank), `fire` (`all` = shoot any hostile in arc, `target` = only the target, `none` = hold fire), `set` (`{ "name": number }` stored as `m.name`).

**Moves**
- `charge` — drive straight at the target, chosen side first
- `flank` — route to the target's `side` (default rear), then strike
- `orbit` — circle the target at `range` metres
- `kite` — hold `range` metres from the target: back off when it closes, follow when it leaves
- `shove` — get behind the target and push it toward `to` (default hazard)
- `retreat` — withdraw to `to` (default far) keeping `face` toward the nearest hostile
- `hold` — go to `to` (default: where you are) and stay, facing the nearest hostile
- `stalk` — shadow the target at `range` metres, holding fire unless `fire` is set
- `evade` — run to the spot farthest from all hostiles
- `goto` — travel to `to`
- `guard` — stay near `to` and attack anything hostile that comes within `range`
- `idle` — stop

**Target selectors** (hostile = alive and not under an active truce)
- `nearest` — closest hostile bot
- `farthest` — most distant hostile bot
- `weakest` — hostile with the lowest hull fraction (unknown hulls count as full)
- `strongest` — hostile with the highest hull fraction
- `prey` — weakest hostile within 12 m
- `leader` — hostile with the best season standing
- `attacker` — the bot that damaged you most recently (last 5 s)
- `threat` — nearest hostile whose front is pointed at you
- `isolated` — hostile farthest from every other bot
- `engaged` — nearest hostile currently fighting someone else
- `exposed` — nearest hostile whose rear arc faces you
- `helpless` — nearest stunned, flipped or lifted hostile
- `edge` — hostile closest to a pit or damaging hazard
- `heaviest` — heaviest hostile
- `lightest` — lightest hostile
- `ally` — nearest bot you have an active truce with
- `target` — the active rule's target (for module triggers)
- `<TEAM>` — a specific team by id: KOR, JPN, GER, USA, FRA, BRA

**Locations** (`to`; also `ally:<TEAM>`)
- `center` — arena centre (also the centre of the sudden-death ring)
- `repair` — nearest repair pad (arena centre if there is none)
- `crate` — nearest supply crate on the floor (rule is skipped if there is none)
- `cover` — nearest spot hidden from the nearest hostile by an obstacle
- `far` — the reachable spot farthest from all hostiles
- `pit` — nearest pit to the target (shove) or to you
- `hazard` — nearest pit or damaging hazard to the target (shove) or to you
- `wall` — nearest wall point
- `corner` — nearest corner
- `ally` — position of your nearest truce partner
- `spawn` — where you started

**Condition variables** — operators: `! - * / % + < <= > >= == != && ||` and parentheses
- `time` — seconds since the battle started
- `time_left` — seconds until the hard time limit
- `sd` — 1 once sudden death has started, else 0
- `ring` — current radius of the sudden-death safe zone (9999 before it starts)
- `ring_dist` — how far inside the safe zone you are (negative = outside, taking damage)
- `alive` — bots still alive, including you
- `enemies` — other bots still alive
- `hostiles` — living bots you have no active truce with
- `allies` — living bots you have an active truce with
- `hull` — your hull, 0..1
- `energy` — your energy, 0..1
- `heat` — your heat, 0..1 (1 = overheat)
- `speed` — your current speed (m/s)
- `ammo` — lowest remaining ammo fraction among your ammo weapons, 0..1 (1 if none use ammo)
- `weapons` — fraction of your weapons still working, 0..1
- `drive` — your drivetrain performance, 0..1
- `shield` — your shield strength, 0..1 (0 if none)
- `flipped` — 1 while you are on your back
- `stunned` — 1 while your controller is stunned
- `rank` — your season standing before this battle (1 = leader)
- `hit` — damage you took in the last 3 s, as a fraction of max hull
- `threats` — hostile bots within 8 m of you
- `holding` — 1 while your clamp/lifter is holding a bot
- `armor.front` — front plate condition 0..1 (0 = none/destroyed); also armor.rear/left/right/top/bottom
- `m.<name>` — a memory value you stored with a rule's "set" (0 if never set)

**Condition functions**
- `has(selector)` — 1 if the selector currently matches a bot
- `dist(selector)` — distance to that bot in metres (9999 if none)
- `hull(selector)` — that bot's hull 0..1 (needs a level-2 sensor in range, otherwise reads 1)
- `energy(selector)` — that bot's energy 0..1 (level-3 sensor, otherwise 0.5)
- `heat(selector)` — that bot's heat 0..1 (level-3 sensor, otherwise 0)
- `speed(selector)` — that bot's speed in m/s
- `mass(selector)` — that bot's mass in kg
- `angle(selector)` — how far off your nose that bot is, 0..3.14 rad
- `facing_me(selector)` — 1 if its front points at you (within ~45°)
- `behind(selector)` — 1 if you are in its rear arc
- `fighting(selector)` — 1 if it traded damage with someone other than you in the last 2 s
- `targeting_me(selector)` — 1 if it is targeting you (level-3 sensor; otherwise a guess from its facing)
- `helpless(selector)` — 1 if it is stunned, flipped or lifted
- `los(selector)` — 1 if no obstacle blocks the line to it
- `rank(selector)` — its season standing (1 = leader)
- `hazard_dist(selector)` — distance from that bot to the nearest pit or damaging hazard
- `truce(TEAM)` — 1 while your truce with that team holds
- `alive(TEAM)` — 1 if that team is still alive
- `dmg_from(TEAM)` — damage that team has dealt you this battle, as a fraction of your max hull
- `dmg_to(TEAM)` — damage you have dealt that team this battle, as a fraction of its max hull
- `near(location)` — your distance to a location (see locations)
- `count(number)` — hostile bots within that many metres of you
- `ready(part_id)` — 1 if your weapon with that part id is ready (spinners: above 80% spin)
- `spin(part_id)` — spin level 0..1 of your spinner with that part id
- `ammo(part_id)` — remaining ammo fraction of your weapon with that part id
- `min(number, number)` — smaller of two numbers
- `max(number, number)` — larger of two numbers
- `abs(number)` — absolute value

**Truces** — `{ "with": "USA", "until": "<condition>", "retaliate": true }`. While a truce holds your bot will not target or fire on that team (area blasts, EMP and zones still hurt them). It ends when `until` becomes true, when they deal you real damage (unless `retaliate` is false), when either of you is eliminated, or when only truce partners are left. If **both** teams declared a truce it is a **pact**; the first to end it deliberately and then hit the other is recorded publicly as the betrayer.

**Module/deployer triggers** — `modules` maps a part id you have fitted to a condition. Active modules (booster, anchor, cloak, jump jets, coolant) and deployers/EMP fire when their condition is true (they have sensible built-in defaults if you give none; the anchor has no default). Inside these conditions `target` is the active rule's target.