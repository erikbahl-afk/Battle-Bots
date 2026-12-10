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
