# Season 1 analysis

Source: `seasons/s1/show.json`, 6 rounds x 2 battles, 6 teams. Scripts: `/tmp/claude-0/s/327155664304/scratchpad/analysis/`. Battle points in the file already include the round multiplier, so they sum to the final scores.

**Summary**
1. FRA won (161.8) over USA (154.6), GER (148.8), BRA (125.5), KOR (125.4), JPN (114.3). The lead shrank from 22.9 points after R3 to 7.2 at the end.
2. The meta was "wait, then finish the wounded": FRA took the first knockout in 7 of 12 battles and 14 of the 50 finishing blows. Four of six teams ran the Doorstop chassis in every round (48 of 72 bot-fights).
3. Paid damage contracts became the diplomacy: 32 accepted, 2,797 cr paid, 24 of 38 offers aimed at the leader FRA. Pacts (7 of 9 broken, median 15 s) and part deals (2 of 27 completed) were close to dead.
4. Money was not a constraint after R2: the flat 550 cr stipend (3,300 per team over the season) outweighed prizes (2,057 to 2,913); 9,087 cr was unspent at the end and 3,528 cr sat idle after the R5 workshop.
5. The council split every time (3-3 three times, 4-2 twice); only Solidarity and Grinder left an obvious trace.

## 1. Team stories

**KOR** (125.4, 5th). Lancer with plow and flail (167 kg) in R1; Bastion (R3, twin motor won at auction for 505) with a tesla coil and extinguisher in R4; Juggernaut (R5, auction 470) with axe, then a second coil, flamer, lidar and Pro rig in R6 (325 kg). Plan moved from "charge at the bell" to "hold, then shove into pits" to "first twenty seconds" damage. Placements 1,5,5,4,6,6,5,3,2,6,2,4; R6 alone scored 57 points. Lesson: pure armour only absorbed punishment; "commit to damage from Round 1". It spent most on parts (5,418 cr, 33 parts) and ended with the most cash (2,502).

**JPN** (114.3, 6th). Wasp with caltrops, harpoon and nailgun (R1); cannon replaced the harpoon in R2; Saucer with a 360-degree turret in R4; hover skirt (auction 480) in R6. Plan: kite at range, orbit widening from 8 m to 13 m. Won R4B1 (85.8 s) and R6B2, but only 4 finishing blows. Lessons: harpoon dragged it into heavies; worn wheels, then floor hazards, caused the losses; "should have committed in round one".

**GER** (148.8, 3rd). Doorstop with drill and hammer through R4, laser plus caltrops in R5; sim lab L3 and pit crew L3. Plan: "patient" opener, waiting until two bots fall, then laser from cover. Three wins (most), 11 finishing blows, sponsor goal paid 250 cr. Lesson: breaking the R1 pact "was our worst invoice"; range plus patience.

**USA** (154.6, 2nd). Doorstop with disc; wedge, lidar and neural co-pilot (auction 336) in R2; forks, oil and titanium from R4. Plan moved from head-on trades to pinning wounded bots against walls and pits (12 to 17 rules). Best mean placement (2.67) but only 2 wins and 6 finishing blows; the sponsor pit-kill goal never paid. Best deal income (+783 cr). Lesson: "walls won it, not weapons".

**FRA** (161.8, 1st). Doorstop with tesla and prod; drill added in R2; titanium, nanites and camera. Barely changed after R3. Plan: stop diving into scrums, stalk and finish wounded bots. 14 finishing blows, first knockout in 7 of 12 battles, but two 6th places (R5B1, R6B2). Lesson: a leader becomes everyone's bounty; "bank funds, buy allies".

**BRA** (125.5, 4th). Doorstop with hammer, mines, wedge on tracks; foam-wheeled forks from R2, twin motor (auction 545) in R3, hammer swapped for a disc in R5, caltrops for mines in R6. Plan: dodge the opening scrum, then lift or push into pits. Wins in R2B1 and R3B2 (40 s and 42 s). Lesson: "honour keeps the crowd but money keeps the bot alive".

R1 workshop and pit cards carry no `lesson` (all six null); lessons exist from R1B2 on.

## 2. Sameness

Parts bought by 4+ teams (of 59 distinct parts bought, 77 in catalogue):

| Part | Teams | Units |
|---|---|---|
| Club-spec link, Ablative foam, Repair nanites, AR500 | 6 | 6, 15, 6, 8 |
| Four-wheel drive, Brushless 4 kW, Mild steel, LiPo pack, Titanium | 5 | 5, 5, 9, 5, 11 |
| Rubber bumper, Doorstop, Pro telemetry rig | 4 | 4, 4, 4 |

Distinct weapon/module ids on mounts per battle (both battles of a round are identical): R1 12, R2 12, R3 12, R4 11, R5 15, R6 14. 19 of 28 weapons were fielded in the season. Doorstop was 48 of 72 bot-fights (GER, USA, FRA, BRA all six rounds); Wasp and Saucer 6 each, Lancer, Bastion, Juggernaut 4 each.
Convergence: neither. Mean pairwise overlap (Jaccard) of full part lists was 0.25 in R1 and 0.22 in R6; of weapon sets 0.02 and 0.07. Builds stayed distinct in weapons and stable in chassis; the commonality is the cheap armour/electronics layer.

## 3. Balance

Points by source (multiplied, summed over 12 battles; the breakdown has no other keys):

| Team | Placement | Knockouts | Damage | First KO | Bounty | Total |
|---|---|---|---|---|---|---|
| FRA | 58.0 | 36.4 | 36.0 | 18.5 | 13.0 | 161.8 |
| USA | 89.2 | 19.5 | 35.8 | 0 | 10.1 | 154.6 |
| GER | 78.8 | 34.4 | 25.3 | 2.0 | 8.2 | 148.8 |
| BRA | 44.7 | 31.2 | 29.5 | 9.0 | 11.1 | 125.5 |
| KOR | 45.3 | 27.3 | 39.7 | 3.5 | 9.6 | 125.4 |
| JPN | 63.5 | 14.2 | 33.7 | 0 | 2.9 | 114.3 |
| All | 379.5 (46%) | 163.0 (20%) | 200.0 (24%) | 33.0 (4%) | 54.9 (7%) | 830.4 |

Eliminations (72): 50 ko, 6 countout, 4 pit, 12 survivors. Only "ko" earns finishing points, so 10 of 60 knockouts (17%) paid nobody. Finishing blows: FRA 14, GER 11, KOR 8, BRA 7, USA 6, JPN 4.

Winners' weapons (12 battles): drill 5 (GER 3, FRA 2), hammer 4, forks 4, tesla 2, nailgun+turret 2 (both JPN), disc 2, oil 2, mines 2; plow, flail, laser, prod, caltrops 1 each. Every winner carried a contact weapon except JPN's two. Wins: GER 3; BRA, FRA, JPN, USA 2; KOR 1. Damage dealt and battle points per battle correlate at r = 0.71.

Damage dealt per battle (all targets):

| Team | Mean | Max |
|---|---|---|
| FRA | 606 | 1,228 |
| KOR | 601 | 1,717 |
| USA | 569 | 1,009 |
| BRA | 532 | 1,403 |
| JPN | 492 | 1,270 |
| GER | 463 | 1,321 |

Durations: mean 59.6 s, range 40.1 (R2B1) to 85.8 (R4B1). By round: 55.9/63.0, 40.1/40.3, 68.5/42.4, 85.8/56.2, 81.3/75.8, 48.9/57.2. Total damage per battle rose from 2,116 (R1) to 4,265 (R6).

## 4. Diplomacy

93 offers in 99 messages (some messages carried none).

| Kind | Offered | Accepted | Outcome | Credits moved | League match |
|---|---|---|---|---|---|
| Payment: damage | 38 | 32 | 23 paid, 9 refunded | 2,797 of 4,359 accepted | 472 |
| Payment: spare | 10 | 5 | 3 paid, 2 refunded | 169 | 84 |
| Payment: vote | 2 | 2 | 2 paid | 75 | 0 |
| Payment: kill | 0 | 0 | not used | 0 | 0 |
| Pact | 16 | 9 | 2 honored, 7 broken | 122 forfeited, plus 118 fines | 26 |
| Trade | 17 | 1 | 1 done (40 cr) | 40 | 0 |
| Loan (lender offers) | 8 | 0 | none | 0 | 0 |
| Loan (borrow requests) | 2 | 1 | 1 done (60 cr) | 60 | 0 |

Total moved 3,263 cr, match 582 cr. Pacts were offered only in R1-R2 (10 of 16 in R1); breaks came at 2, 2, 10, 15, 21, 26, 27 s (median 15 s; the two pacts honoured were in R1B2). USA received 37 offers and accepted 21; FRA received 4.

Declined part offers (25 of 27; reactions are keyed by pair, so 7 pairs with two offers are approximate):
- No mount, slot or fit (10): eight JPN harpoon loans, one Wasp, one hammer ("no free mount").
- Already owned or not needed (6): club link, foam, motor, hammer.
- Price or better use of credits (4): "same motor, higher price", 240 cr for a 480 cr Bastion.
- Will not fund the leader (4): FRA's foam and shield offers to JPN and KOR.
- Other (1): borrow request for nanites refused.
Asks: all 4 offers above list price (foam, 65-80 vs 60 cr) were refused; 12 of 13 below-list offers were refused too.

## 5. Council

| For round | A vs B | Votes | Result | Visible effect |
|---|---|---|---|---|
| R2 | First blood vs Open garage | A: KOR, FRA, BRA; B: JPN, GER, USA | B, tie broken by last-placed JPN | 2 part swaps in R2 vs 0 in R1; effect on scores not derivable |
| R3 | Soft plates vs Early overtime | A: JPN, USA, BRA; B: KOR, GER, FRA | B, tie broken by KOR | R3 mean 55.5 s vs 40.2 s in R2; cause not derivable |
| R4 | Bounty hunt vs Solidarity | A: GER, BRA; B: KOR, JPN, USA, FRA | B, 4-2; KOR paid USA 75 cr for its B vote | KOR and JPN each +200 cr |
| R5 | No camping vs Hazard surge | A: JPN, GER, BRA; B: KOR, USA, FRA | B, tie broken by KOR | 2 pit knockouts in R5 vs 0 in R4 |
| R6 | Grinder vs Headhunter | A: KOR, JPN, USA, FRA; B: GER, BRA | A, 4-2 | Damage pool 20 points per battle vs 10 |

B won 4 of 5; ties were decided by the last-placed team three times.

## 6. Economy

Funds at end of round (after payouts):

| Team | R1 | R2 | R3 | R4 | R5 | R6 | Parts spent | Deal net | Sponsor goal |
|---|---|---|---|---|---|---|---|---|---|
| KOR | 977 | 864 | 740 | 1,316 | 1,374 | 2,502 | 5,418 | +618 | 150 |
| JPN | 746 | 1,183 | 1,013 | 1,312 | 1,254 | 1,526 | 4,000 | -371 | 150 |
| GER | 1,082 | 1,103 | 1,007 | 2,137 | 2,027 | 789 | 3,829 | -416 | 250 |
| USA | 1,118 | 837 | 1,541 | 1,804 | 2,107 | 2,200 | 3,213 | +783 | 0 |
| FRA | 946 | 1,398 | 2,019 | 2,077 | 1,494 | 900 | 3,561 | -55 | 150 |
| BRA | 703 | 1,187 | 1,359 | 1,126 | 1,698 | 1,170 | 3,928 | -95 | 150 |

Parts: 23,949 cr in 147 purchases (122 shop, 17 private offers, 8 auction); sold back 2,323 cr. Basecamp: 14,300 cr (pit crew 8,000, sim lab 4,300, scouting 1,100, telemetry 900; machine shop and sponsorship 0). Cash left at end 9,087 cr (FRA 900 to KOR 2,502); only 1,722 cr remained after the R6 workshop, so most of it is the last payout, which cannot be spent. Idle cash after shopping: R4 2,998, R5 3,528. Deal net matches the "deals" payout field; the Dealmaker award quotes +858 for USA, a gap I cannot reconcile. Sponsor goals paid 850 cr total; challenge bonus 150 cr to the winner of rounds 1-5 (none in R6).

## 7. Recommendations for Season 2

1. **Fix or drop pacts.** 16 offered, none after R2; 7 of 9 broken, median 15 s, mostly in the opening scrum. Count only aimed damage or void on area breach. Effect: pacts become usable, or the slot is freed.
2. **Make part deals fit.** 2 of 27 completed; 10 of 25 refusals were "no mount", all 8 harpoon loans refused. Show the buyer's free mounts and bench to the seller, warn on asks above list. Viewer: collapse declined part offers. Effect: more trades, shorter diplomacy scenes.
3. **Cap stacked leader contracts.** 24 of 38 damage offers targeted FRA, 36% of accepted credits (1,562 of 4,359) were refunded, R6 moved 1,618 cr. It narrowed the gap yet FRA still won. Cap payers per target; effect: less cash churn, steadier incentives.
4. **Make cash matter.** Flat stipend 3,300 vs prize 2,057-2,913; 3,528 idle after R5; 9,087 unspent. Cut the stipend, add upkeep, or raise the per-point prize. Effect: spending and risk-taking up; dominant "hoard, then buy" removed.
5. **Rebalance basecamp.** Pit crew bought 16 times (56% of spend), all six at L2+ by R6; machine shop and sponsorship never bought. Cheapen or remove dead options, price pit crew up. Effect: real choice.
6. **Reward or penalise camping.** FRA's first-KO share (7 of 12, 18.5 points) and five teams' "strike only the wounded" lessons point to a wait-and-finish meta. Add a passivity timer by default and reduce the first-KO value. Effect: earlier fights, fewer finisher-only wins.
7. **Open up tier-3 and chassis variety.** 42 of 48 auction lots drew no bids; 8 units sold in total; Doorstop was 67% of bots. Cut lots to 2-3 per round, lower reserves, nerf or reprice Doorstop. Effect: more varied bots.
8. **Rework the council.** All five ballots split, B won 4 of 5, the last-placed team broke three ties, and only Solidarity and Grinder were visible. Show each motion's expected effect in the briefing and report its measured effect afterwards. Effect: informed votes, evidence for each motion.

Dead mechanics: pacts, vote payments (2), kill payments (0), trades, loans, machine shop, sponsorship, sponsor clause for USA. Dominant: Doorstop chassis, pit crew, late-game stalking.
