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

## Files
`config.ts` tunables · `state.ts` state/standings/phase RNG · `market.ts` prices/stock/offers/auctions · `deals.ts` pure
settlement · `pit.ts` swaps/repairs/floors/build diff · `decisions.ts` schemas+validation · `phases.ts` state machine ·
`showbits.ts` challenges/awards/news/commentary · `io.ts` files+show assembly · `briefing.ts` briefings+rulebook ·
`text.ts` part/build text · `external.ts` file loop · `simlab.ts` · `sim.ts` economy sims · `managers/scripted.ts`.

## Verified (how)
- `npx tsx --test tests/season.test.ts` → 13/13 pass (season completes, determinism, money conservation, auctions,
  every deal condition on synthetic results, validation, external loop + --force, invalid listing, sim lab,
  production cap).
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

## Known problems / notes
- Replay `hit` events miss damage-over-time (burn): deal settlement scales each pair's hit series toward
  `result.damage` (≤ ×1.5).
- Engine: a KO'd bot ends with hull 0 and often dead drive/motor; without help it is counted out at 8 s in the next
  battle. Season layer applies `pit.hullFloor` and `pit.coreFloor` (25%) as free league patches.
- Scripted managers hoard money when their next rung needs an unlisted tier-3 part, so sims understate spending.
- Bounty uses ranks only once somebody has scored (no ranks in R1B1).
- Defaults changed after sims: prizePerPoint 20→12, stipend 350→550, auction.maxOwners 0→2. Seasons store their
  config, so `seasons/ext1` keeps the old values; dry1/dry6 were regenerated with the new ones.
- Bot names come from the lab archetypes; shared rungs get a team name via `Personality.names` (KOR bar = Tiger Sweep).
