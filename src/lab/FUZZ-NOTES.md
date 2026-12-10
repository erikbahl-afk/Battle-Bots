# Fuzz / soak notes

## Tools
- `src/lab/randgen.ts` — `randomBuild(rng, opts?)` (legal, drawn from the whole catalog, asserts `validateBuild`), `randomTactics(rng, build)`
  (valid, whole language, asserts `validateTactics`), `extremeTactics(build, self)` (accepted-but-nasty: NaN/Infinity memory,
  boundary ranges/speeds, Infinity literals, self/ally truces, every move x selector x location).
- `src/lab/fuzz.ts` — soak runner: `npx tsx src/lab/fuzz.ts --n 500 --from 1 [--theme key] [--record-all] [--det-all] [--slow 10]`.
  Seed -> six bots (20% archetypes), venue, round, ranks, multiplier, carried-over condition. Records every 4th seed, replays
  determinism on every 8th. A hung battle is reported with its seed after 120 s (battles run in a worker thread).
  Reproduce any failure with `npx tsx src/lab/fuzz.ts --n 1 --from <seed>`.
- `src/lab/fuzzvalid.ts` — validator garbage fuzz: `npx tsx src/lab/fuzzvalid.ts --n 20000 --from 1 [--battles 40]`
  (validateBuild, validateTactics, season decision checks, and accepted-garbage battles).
- `tests/fuzz.test.ts` — fast slice (~36 battles + validator garbage), `npx tsx --test tests/fuzz.test.ts`.

## Status
See the bottom section; updated as runs complete.

## Results (end of window)
- Soak: 1,800 six-bot battles clean (seeds 1-400, 1001-1400, 2001-2500, 3001-3500) + 120 with record+determinism on every
  battle (5001-5120) + 80 accepted-garbage battles (`fuzzvalid --battles 80`). 0 crashes, 0 non-finite, 0 invariant breaks,
  0 slow (>10 s) battles; mean ~0.65-0.9 s, max 3.4 s (CPU shared with other work).
- Validator fuzz (20,000 mutations/probes + hand cases + season decision checks): 31 problems in 13 classes found before the
  fixes, 0 after. Fixed in `src/engine/build.ts`, `src/engine/brain/lang.ts`, `src/engine/brain/validate.ts`,
  `src/engine/brain/brain.ts` (see final report).
