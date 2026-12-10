# Season layer — working notes

## Status
- **Stage 1 (core + scripted season + show): done.** `npx tsx src/cli/season.ts run --id dry1 --seed 7 --rounds 2 --battles 2`
  produces `seasons/dry1/{state.json,show.json,replays/}`. A full 6×3 season runs in ~8 s.
- Stage 2 (external loop, briefings, rulebook): in progress.
- Stage 3 (tests, economy sims): not started.
- Stage 4 (sim_lab, showboat, commentary): showboat payouts and templated commentary exist; sim_lab not implemented (upgrade disabled in config).

## Files
- `config.ts` every tunable number; `state.ts` serializable state + standings; `market.ts` prices/stock/offers/auctions;
  `deals.ts` pure deal settlement; `pit.ts` swaps/repairs/carry-over + build diff; `decisions.ts` schemas + validation;
  `phases.ts` state machine; `showbits.ts` challenges/awards/news/commentary; `io.ts` files + show assembly;
  `managers/scripted.ts` six scripted principals; `external.ts` file-based loop; `sim.ts` economy sims.

## Verified (how)
- dry1 (2×2) and dry6 (6×3) seasons complete with scripted managers; inspected show.json scene list, workshop cards, auctions,
  deals (paid/refunded), pit cards (changes, repairs), payouts (python dump of the scenes).

## Known problems / notes
- Replay `hit` events miss damage-over-time (burn); deal settlement scales each pair's hit series up to the
  `result.damage` total (see `pairSeries`).
- Scripted managers hoard money when their next rung needs a tier-3 part that is not auctioned; they buy upgrades when rich.
- Engine: a KO'd bot ends with hull 0; season adds a `pit.hullFloor` (25%) minimum starting hull.
