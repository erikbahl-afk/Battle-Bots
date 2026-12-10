// Fast deterministic slice of the soak/fuzz tooling: npx tsx --test tests/fuzz.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATALOG } from '../src/data/catalog';
import { validateBuild, validateTactics } from '../src/engine/index';
import { FUNCS, LOCATIONS, MOVES, SELECTORS, VARS } from '../src/engine/brain/lang';
import { fuzzSeed } from '../src/lab/fuzz';
import { fuzzAccepted, fuzzSeason, fuzzValidators } from '../src/lab/fuzzvalid';
import { CATALOG_IDS, partsOf, randomBuild, randomTactics } from '../src/lab/randgen';
import { Rng } from '../src/shared/rng';

test('randomBuild: always legal, and every catalog part shows up', () => {
  const rng = new Rng(2024);
  const seen = new Set<string>();
  for (let i = 0; i < 1200; i++) {
    const b = randomBuild(rng);
    assert.deepEqual(validateBuild(b), [], JSON.stringify(b));
    for (const p of partsOf(b)) seen.add(p);
  }
  const missing = CATALOG_IDS.filter((id) => !seen.has(id));
  assert.deepEqual(missing, [], `parts never generated: ${missing.join(', ')}`);
});

test('randomTactics: always valid, and exercises the whole language', () => {
  const rng = new Rng(77);
  const text: string[] = [];
  const moves = new Set<string>();
  let truces = 0, untils = 0, sets = 0, mods = 0;
  for (let i = 0; i < 600; i++) {
    const b = randomBuild(rng);
    const t = randomTactics(rng, b);
    assert.deepEqual(validateTactics(t, b).errors, [], JSON.stringify(t));
    for (const r of t.rules) { text.push(r.if, r.do.target ?? '', r.do.to ?? ''); moves.add(r.do.move); if (r.do.set) sets++; }
    for (const tr of t.truces ?? []) { truces++; if (tr.until) { untils++; text.push(tr.until); } }
    for (const c of Object.values(t.modules ?? {})) { mods++; text.push(c); }
  }
  const all = text.join(' ');
  assert.deepEqual(Object.keys(MOVES).filter((m) => !moves.has(m)), [], 'moves never used');
  assert.deepEqual(Object.keys(FUNCS).filter((f) => !new RegExp(`\\b${f}\\(`).test(all)), [], 'functions never used');
  assert.deepEqual(Object.keys(VARS).filter((v) => !v.includes('<') && !v.startsWith('armor.') && !new RegExp(`(^|[^\\w.])${v.replace('.', '\\.')}\\b`).test(all)), [], 'variables never used');
  assert.deepEqual(Object.keys(SELECTORS).filter((s) => !s.includes('<') && !new RegExp(`\\b${s}\\b`).test(all)), [], 'selectors never used');
  assert.deepEqual(Object.keys(LOCATIONS).filter((l) => !new RegExp(`\\b${l}\\b`).test(all)), [], 'locations never used');
  assert.ok(/\bm\.\w+/.test(all) && sets > 20 && truces > 50 && untils > 20 && mods > 20, `memory/truce/module coverage: sets ${sets} truces ${truces} untils ${untils} mods ${mods}`);
  assert.ok(/team:[A-Z]{3}/.test(all) && /ally:[A-Z]{3}/.test(all));
  void CATALOG;
});

test('soak slice: 36 random six-bot battles pass every invariant (4 determinism replays)', () => {
  const bad: string[] = [];
  for (let seed = 1; seed <= 36; seed++) {
    const o = fuzzSeed(seed, { record: seed % 3 === 0, det: seed % 9 === 0 });
    if (o.failures.length) bad.push(`seed ${seed}: ${o.failures.join(' / ')}  (npx tsx src/lab/fuzz.ts --n 1 --from ${seed})`);
    assert.ok(o.ms < 10_000, `seed ${seed} took ${o.ms.toFixed(0)} ms`);
  }
  assert.deepEqual(bad, []);
});

test('validators survive garbage: wrong types, junk ids, nesting, huge lists, broken expressions', () => {
  const found = fuzzValidators(1, 400);
  assert.deepEqual(found.map((f) => `${f.what}: ${f.problem} :: ${f.input}`), []);
});

test('season decision checks survive garbage', () => {
  const found = fuzzSeason(1, 40);
  assert.deepEqual(found.map((f) => `${f.what}: ${f.problem} :: ${f.input}`), []);
});

test('accepted-but-extreme tactics and mutated legal builds fight safely', () => {
  const found = fuzzAccepted(1, 4);
  assert.deepEqual(found.map((f) => `${f.what}: ${f.problem} :: ${f.input}`), []);
});
