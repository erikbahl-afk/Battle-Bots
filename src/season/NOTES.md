# Season layer — working notes

## Status
- **Stage 1 (core + scripted season + show): done.** `npx tsx src/cli/season.ts run --id dry1 --seed 7 --rounds 2 --battles 2`
  → `seasons/dry1/{state.json,show.json,replays/}`. Full 6×3 season (`dry6`, seed 11) in ~11 s.
- **Stage 2 (external loop, briefings, rulebook): done.** `init/step/status/validate`; `init --external USA` makes the
  other five teams scripted. Dogfooded USA in `seasons/ext1` (R1 workshop, R1B1 pit + diplomacy, R1B2 pit written by
  hand from the briefing text; the rest forced). Fixes made from dogfooding: hardpoint/payload legend, hull/core floor
  shown in the condition table, compact example JSON, "standings arbitrary before battle 1", current bot in workshop.
- **Stage 3 (tests, sims): done.** `tests/season.test.ts` (12 tests). `season.ts sim` / `--agg`.
- **Stage 4:** sim_lab implemented (`simlab.ts`, enabled); md_showboat payouts (`RoundPayout.showboat`); templated
  commentary (`battle_results.commentary`).

## Files
`config.ts` tunables · `state.ts` state/standings/phase RNG · `market.ts` prices/stock/offers/auctions · `deals.ts` pure
settlement · `pit.ts` swaps/repairs/floors/build diff · `decisions.ts` schemas+validation · `phases.ts` state machine ·
`showbits.ts` challenges/awards/news/commentary · `io.ts` files+show assembly · `briefing.ts` briefings+rulebook ·
`text.ts` part/build text · `external.ts` file loop · `simlab.ts` · `sim.ts` economy sims · `managers/scripted.ts`.

## Verified (how)
- `npx tsx --test tests/season.test.ts` → 12/12 pass (season completes, determinism, money conservation, auctions,
  every deal condition on synthetic results, validation, external loop + --force, invalid listing, sim lab).
- `node viewer/check-show.cjs seasons/{dry1,dry6,ext1}` → OK. `node viewer/build.mjs --season seasons/dry1` builds.
- `npx tsc --noEmit -p .` → no errors in season files.

## Economy sims
See the final report / the "Economy" numbers below (30 seasons per configuration, seeds 100–129, 6×3).

## Known problems / notes
- Replay `hit` events miss damage-over-time (burn): deal settlement scales each pair's hit series toward
  `result.damage` (≤ ×1.5).
- Engine: a KO'd bot ends with hull 0 and often dead drive/motor; without help it is counted out at 8 s in the next
  battle. Season layer applies `pit.hullFloor` and `pit.coreFloor` (25%) as free league patches.
- Scripted managers hoard money when their next rung needs an unlisted tier-3 part, so sims understate spending.
- Bounty uses ranks only once somebody has scored (no ranks in R1B1).
