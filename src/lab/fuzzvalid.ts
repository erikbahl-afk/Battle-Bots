// Validator garbage fuzzing: validateBuild / validateTactics (and the season decision checks) must return
// error lists for any input and never throw. Also: input that PASSES validation must be safe to fight with.
//   npx tsx src/lab/fuzzvalid.ts --n 20000 --from 1 [--battles 30]
import { pathToFileURL } from 'node:url';
import { checkDecision, checkDiplomacy, checkFinale, checkPit, checkWorkshop } from '../season/decisions';
import { makeConfig } from '../season/config';
import { resolveAgent, runSystem } from '../season/phases';
import { scriptedDecide } from '../season/managers/scripted';
import { newState } from '../season/state';
import type { SeasonState } from '../season/state';
import { validateBuild, validateTactics } from '../engine/index';
import { Rng } from '../shared/rng';
import { TEAM_IDS } from '../shared/types';
import type { BotBuild, Tactics } from '../shared/types';
import { slotList, runBattle } from '../engine/index';
import { checkBattle, configForSeed } from './fuzz';
import { extremeTactics, randomBuild, randomTactics } from './randgen';

const JUNK_STR = ['', ' ', 'x', 'constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', 'prototype', 'true', 'null', 'undefined',
  'ch_brawler', 'wp_ram', 'front', 'nearest', 'charge', 'KOR', 'team:XXX', 'ally:', 'm.', 'armor.', '\u0000', '😀', '<script>', '../../etc/passwd', 'a'.repeat(5000)];
const JUNK_NUM = [0, -0, -1, 1, 0.5, 1e-300, 1e21, 1e308, -1e308, Number.MAX_SAFE_INTEGER, NaN, Infinity, -Infinity, 2 ** 31, 2 ** 32, -(2 ** 31)];

/** Any JSON-ish junk value (plus NaN/Infinity/undefined which only in-process callers can send). */
export function junk(rng: Rng, depth = 0): unknown {
  const r = rng.next();
  if (r < 0.1) return null;
  if (r < 0.15) return undefined;
  if (r < 0.2) return rng.chance(0.5);
  if (r < 0.35) return rng.pick(JUNK_NUM);
  if (r < 0.55) return rng.pick(JUNK_STR);
  if (depth > 4) return rng.pick(JUNK_STR);
  if (r < 0.75) { const n = rng.int(0, 4); return Array.from({ length: n }, () => junk(rng, depth + 1)); }
  const o: Record<string, unknown> = {};
  const keys = ['name', 'chassis', 'drive', 'rules', 'if', 'do', 'move', 'target', 'to', 'set', 'truces', 'with', 'until', 'modules', 'front', 'top', 'armor', 'mounts', 'bays', '__proto__', 'constructor', 'length', 'x'];
  // defineProperty so '__proto__' is an own key, as JSON.parse would make it (never a prototype swap)
  for (let i = rng.int(0, 4); i > 0; i--) Object.defineProperty(o, rng.pick(keys), { value: junk(rng, depth + 1), enumerable: true, writable: true, configurable: true });
  return o;
}

function clone<T>(x: T): T { const s = JSON.stringify(x); return s === undefined ? x : JSON.parse(s); }

/** Replace / delete / duplicate / swap a random node somewhere inside `root` (a JSON-able tree). */
export function mutate<T>(rng: Rng, root: T, times = 1): T {
  let cur: any = clone(root);
  for (let k = 0; k < times; k++) {
    const paths: (string | number)[][] = [];
    const walk = (v: any, p: (string | number)[]) => {
      paths.push(p);
      if (v && typeof v === 'object') for (const key of Object.keys(v)) walk(v[key], [...p, Array.isArray(v) ? Number(key) : key]);
    };
    walk(cur, []);
    const p = rng.pick(paths);
    if (p.length === 0) { cur = junk(rng); continue; }
    let parent = cur;
    for (let i = 0; i < p.length - 1; i++) parent = parent[p[i]];
    const key = p[p.length - 1];
    const op = rng.next();
    if (op < 0.5) parent[key] = junk(rng);
    else if (op < 0.65) { if (Array.isArray(parent)) parent.splice(key as number, 1); else delete parent[key]; }
    else if (op < 0.75 && Array.isArray(parent)) parent.push(clone(parent[key as number]));
    else if (op < 0.85) parent[key] = typeof parent[key] === 'string' ? corruptString(rng, parent[key]) : junk(rng);
    else if (op < 0.92) parent[key] = [parent[key]];
    else parent[key] = { v: parent[key] };
  }
  return cur;
}

const PIECES = ['(', ')', '((', '))', '!', '&&', '||', '<', '>=', '==', ',', '.', ':', '+', '-', '*', '/', '%', ' ', 'x', 'nearest', 'time', '9', '1e5', '0.0.1', 'dist(', 'has(', 'true', 'constructor', 'constructor(nearest)', '__proto__', 'm.', 'armor.', 'ally:', '$', '"', '\n'];
export function corruptString(rng: Rng, s: string): string {
  const n = rng.int(1, 3);
  for (let i = 0; i < n; i++) {
    const at = rng.int(0, s.length);
    const r = rng.next();
    if (r < 0.4) s = s.slice(0, at) + rng.pick(PIECES) + s.slice(at);
    else if (r < 0.7) s = s.slice(0, at) + s.slice(at + rng.int(1, 4));
    else if (r < 0.85) s = s.slice(0, at);
    else s = s + s.slice(at);
  }
  return s;
}

/** Hand-written nasties: [label, build mutation or tactics] pairs. */
export function handCases(): { build: unknown[]; tactics: unknown[]; conds: string[] } {
  const base = randomBuild(new Rng(1), { chassis: 'ch_juggernaut' });
  const tac = (rule: unknown, extra: object = {}) => ({ name: 't', rules: [rule], ...extra });
  const doMove = (move: unknown, extra: object = {}) => ({ if: 'true', do: { move, ...extra } });
  const conds = [
    'constructor(1)', 'constructor', 'toString', '__proto__', 'hasOwnProperty(nearest)', 'has(constructor)', 'dist(__proto__)', 'ready(constructor)', 'near(toString)',
    'truce(constructor)', 'm.__proto__', 'm.constructor', 'armor.__proto__', '(' .repeat(300), ')'.repeat(300), '('.repeat(150) + '1' + ')'.repeat(150), '!'.repeat(390) + '1', '-'.repeat(390) + '1',
    '1' + '+1'.repeat(190), 'min(' .repeat(60) + '1' + ',1)'.repeat(60), '1'.repeat(399), '9'.repeat(399), '1/0', '0/0', '0%0', '1e5', '1..2', '.', '..', '1.2.3', 'a b', 'has()', 'has(nearest, nearest)', 'min(1)', 'abs(1,2)', 'dist(nearest', 'dist nearest)',
    '', '   ', 'true false', '&&', 'true &&', '|| true', '!', 'x', 'time <', '< 1', 'time = 1', 'time === 1', 'time and 1', '1 ? 2 : 3', 'time;', '"x"', "'x'", 'a.b.c', 'team:', 'team:XXX', 'dist(team:KOR)', 'dist(team:)', 'dist(ally:KOR)', 'near(ally:)', 'near(ally:KOR)', 'near(ally:XXX)', 'ready(wp_ram)', 'count(hull)', 'count(count(1))', 'count(1/0)', 'min(count(nearest), 1)', 'dist(nearest)(1)', '😀', 'time\u0000', '‮',
  ];
  const tactics: unknown[] = [
    null, undefined, 0, 'str', [], {}, { rules: [] }, { rules: null }, { rules: 'x' }, { rules: {} }, { rules: [null] }, { rules: [[]] }, { rules: [1, 'a'] }, { rules: [{}] }, { rules: [{ if: 'true' }] }, { rules: [{ if: 'true', do: null }] },
    { rules: [{ if: 'true', do: 'charge' }] }, { rules: [{ if: 'true', do: { move: 'charge' } }], truces: 'x' }, { rules: [{ if: 'true', do: { move: 'charge' } }], truces: [null] },
    { rules: [{ if: 'true', do: { move: 'charge' } }], truces: [{}] }, { rules: [{ if: 'true', do: { move: 'charge' } }], truces: [{ with: 'KOR', until: 5 }] },
    { rules: [{ if: 'true', do: { move: 'charge' } }], truces: [{ with: 'KOR', until: 'constructor(1)' }] }, { rules: [{ if: 'true', do: { move: 'charge' } }], truces: {} },
    { rules: [{ if: 'true', do: { move: 'charge' } }], modules: 'x' }, { rules: [{ if: 'true', do: { move: 'charge' } }], modules: [] }, { rules: [{ if: 'true', do: { move: 'charge' } }], modules: null },
    { rules: [{ if: 'true', do: { move: 'charge' } }], modules: { constructor: 'true', __proto__: 'true', toString: 'x', wp_ram: 5, md_booster: null } },
    JSON.parse('{"rules":[{"if":"true","do":{"move":"charge"}}],"modules":{"__proto__":"true","constructor":"time"}}'),
    JSON.parse('{"rules":[{"if":"true","do":{"move":"charge","set":{"__proto__":1,"constructor":2}}}]}'),
    { rules: Array.from({ length: 500 }, () => ({ if: 'true', do: { move: 'charge' } })) },
    { rules: Array.from({ length: 5000 }, (_, i) => ({ if: `time > ${i}`, do: { move: 'idle' }, label: 'x' })) },
    { rules: [{ if: 'true', do: { move: 'charge' }, label: 'x'.repeat(100000) }] },
    { name: 'n'.repeat(100000), rules: [{ if: 'true', do: { move: 'charge' } }] },
    { rules: [{ if: 'x'.repeat(100000), do: { move: 'charge' } }] },
    { rules: [{ if: 'true', do: { move: 'constructor' } }] }, { rules: [{ if: 'true', do: { move: '__proto__' } }] }, { rules: [{ if: 'true', do: { move: 'toString' } }] },
    { rules: [{ if: 'true', do: { move: ['charge'] } }] }, { rules: [{ if: 'true', do: { move: { toString: 1 } } }] },
    tac(doMove('charge', { target: 'constructor' })), tac(doMove('charge', { target: '__proto__' })), tac(doMove('goto', { to: 'constructor' })), tac(doMove('goto', { to: 'toString' })),
    tac(doMove('goto', { to: 'ally:' })), tac(doMove('goto', { to: ['center'] })), tac(doMove('charge', { target: ['nearest'] })), tac(doMove('charge', { target: 5 })), tac(doMove('charge', { target: null })),
    tac(doMove('orbit', { range: NaN })), tac(doMove('orbit', { range: Infinity })), tac(doMove('orbit', { range: -1 })), tac(doMove('orbit', { range: '5' })), tac(doMove('orbit', { range: 1e308 })),
    tac(doMove('orbit', { speed: 0 })), tac(doMove('orbit', { speed: NaN })), tac(doMove('orbit', { speed: 1e-300 })), tac(doMove('orbit', { speed: -0 })), tac(doMove('orbit', { speed: 1.0000001 })),
    tac(doMove('orbit', { face: 'top' })), tac(doMove('orbit', { face: 'constructor' })), tac(doMove('flank', { side: 'constructor' })), tac(doMove('flank', { fire: 'constructor' })),
    tac(doMove('orbit', { set: [] })), tac(doMove('orbit', { set: 'x' })), tac(doMove('orbit', { set: { a: NaN } })), tac(doMove('orbit', { set: { a: Infinity } })), tac(doMove('orbit', { set: { a: 1e308 } })), tac(doMove('orbit', { set: { '': 1 } })),
    tac(doMove('orbit', { set: { 'a b': 1 } })), tac(doMove('orbit', { set: { a: '1' } })), tac(doMove('orbit', { set: { a: null } })),
    tac(doMove('idle', { extra: 1, unknown: { deep: [1, 2, { x: null }] } })),
  ];
  const nest = (n: number): unknown => { let v: unknown = 'x'; for (let i = 0; i < n; i++) v = { a: v }; return v; };
  tactics.push({ rules: [{ if: 'true', do: { move: 'charge', target: nest(20000) } }] });
  tactics.push({ rules: nest(5000) });
  const bld = (o: object): unknown => ({ ...clone(base), ...o });
  const build: unknown[] = [
    null, undefined, 0, 'str', [], {}, true, { name: 'x' }, { chassis: 'ch_brawler' }, bld({ name: null }), bld({ name: 5 }), bld({ name: ['a'] }), bld({ name: 'x'.repeat(100000) }), bld({ name: '   ' }),
    bld({ chassis: 'constructor' }), bld({ chassis: '__proto__' }), bld({ chassis: ['ch_brawler'] }), bld({ chassis: { id: 'ch_brawler' } }), bld({ drive: 'ch_brawler' }), bld({ motor: 'toString' }), bld({ sensor: 'constructor' }), bld({ sensor: 5 }), bld({ sensor: [] }), bld({ sensor: {} }),
    bld({ armor: 'x' }), bld({ armor: [] }), bld({ armor: ['ar_steel'] }), bld({ armor: 5 }), bld({ armor: null }), bld({ armor: { front: 'constructor' } }), bld({ armor: { constructor: 'ar_steel' } }), bld({ armor: { front: ['ar_steel'] } }), bld({ armor: { front: 5 } }), bld({ armor: { front: {} } }),
    JSON.parse(JSON.stringify({ ...base }).replace(/^\{/, '{"__proto__":{"polluted":1},')),
    bld({ mounts: 'x' }), bld({ mounts: [] }), bld({ mounts: [['wp_ram']] }), bld({ mounts: null }), bld({ mounts: { front: 'wp_ram' } }), bld({ mounts: { front: { 0: 'wp_ram', length: 1 } } }), bld({ mounts: { front: [['wp_ram']] } }), bld({ mounts: { front: [5] } }), bld({ mounts: { front: [{}] } }), bld({ mounts: { front: [[]] } }),
    bld({ mounts: { front: ['constructor'] } }), bld({ mounts: { front: [null, null, null, null, null, null] } }), bld({ mounts: { front: Array(100000).fill('wp_ram') } }), bld({ mounts: { constructor: [] } }), bld({ mounts: { bottom: ['wp_ram'] } }),
    bld({ bays: 'x' }), bld({ bays: {} }), bld({ bays: null }), bld({ bays: [null] }), bld({ bays: [5] }), bld({ bays: [[]] }), bld({ bays: ['constructor'] }), bld({ bays: Array(100000).fill('md_booster') }), bld({ bays: [['md_booster']] }), bld({ bays: { 0: 'md_booster', length: 1 } }),
  ];
  return { build, tactics, conds };
}

export interface ValidFinding { what: string; input: string; problem: string }

function safeStr(x: unknown): string {
  try { const s = JSON.stringify(x); return s === undefined ? String(x) : s.length > 300 ? s.slice(0, 300) + '…' : s; } catch { return '<unserialisable>'; }
}

/** validateBuild must return string[] and never throw. */
export function probeBuild(b: unknown, owned?: unknown): string | null {
  try {
    const r = validateBuild(b as BotBuild, owned as Record<string, number>);
    if (!Array.isArray(r) || r.some((e) => typeof e !== 'string')) return 'did not return string[]';
    return null;
  } catch (e) { return `THROWS ${(e as Error)?.message?.slice(0, 120)}`; }
}

/** validateTactics must return { errors: string[], warnings: string[] } and never throw. */
export function probeTactics(t: unknown, b: BotBuild): string | null {
  try {
    const r = validateTactics(t as Tactics, b);
    if (!r || !Array.isArray(r.errors) || !Array.isArray(r.warnings)) return 'bad return shape';
    return null;
  } catch (e) { return `THROWS ${(e as Error)?.message?.slice(0, 120)}`; }
}

export function probeCall(fn: () => unknown): string | null {
  try { fn(); return null; } catch (e) { return `THROWS ${(e as Error)?.stack?.split('\n').slice(0, 2).join(' | ').slice(0, 220)}`; }
}

/** Run n randomised probes of both validators. Returns every problem found. */
export function fuzzValidators(seed: number, n: number): ValidFinding[] {
  const out: ValidFinding[] = [];
  const rng = new Rng(seed * 40503 + 7);
  const add = (what: string, input: unknown, problem: string | null) => { if (problem) out.push({ what, input: safeStr(input), problem }); };
  const h = handCases();
  const refBuild = randomBuild(new Rng(99), { chassis: 'ch_bastion' });
  for (const b of h.build) add('validateBuild/hand', b, probeBuild(b));
  for (const b of h.build) add('validateBuild/hand+owned', b, probeBuild(b, { wp_ram: 1 }));
  for (const t of h.tactics) add('validateTactics/hand', t, probeTactics(t, refBuild));
  for (const c of h.conds) {
    add('validateTactics/cond', c, probeTactics({ rules: [{ if: c, do: { move: 'charge' } }] }, refBuild));
    add('validateTactics/until', c, probeTactics({ rules: [{ if: 'true', do: { move: 'charge' } }], truces: [{ with: 'KOR', until: c }] }, refBuild));
    add('validateTactics/module', c, probeTactics({ rules: [{ if: 'true', do: { move: 'charge' } }], modules: { md_booster: c } }, refBuild));
  }
  for (const o of [null, undefined, 0, 'x', [], {}, { constructor: 5 }, { wp_ram: 'x' }, { wp_ram: NaN }, { wp_ram: -1 }]) add('validateBuild/owned', o, probeBuild(refBuild, o));
  // Garbage as the build when validating tactics (the build comes from validated state in the season, so only a soft check).
  for (const b of [refBuild, ...h.build.slice(0, 12)]) add('validateTactics/odd-build', b, probeTactics({ rules: [{ if: 'ready(wp_ram)', do: { move: 'charge' } }] }, b as BotBuild));
  for (let i = 0; i < n; i++) {
    const b = randomBuild(rng);
    const t = randomTactics(rng, b);
    add('validateBuild/mutate', 'seed ' + seed + ' i ' + i, (() => { const m = mutate(rng, b, rng.int(1, 3)); const p = probeBuild(m, rng.chance(0.3) ? junk(rng) : undefined); if (p) add('validateBuild/mutate-input', m, p); return null; })());
    const mt = mutate(rng, t, rng.int(1, 3));
    const p = probeTactics(mt, b);
    if (p) add('validateTactics/mutate', mt, p);
    // expression text corruption
    const rule = rng.pick(t.rules);
    const cond = corruptString(rng, rule.if);
    const p2 = probeTactics({ rules: [{ ...rule, if: cond }] }, b);
    if (p2) add('validateTactics/corrupt-cond', cond, p2);
    const pj = probeTactics(junk(rng), b);
    if (pj) add('validateTactics/junk', 'junk', pj);
    const pb = probeBuild(junk(rng));
    if (pb) add('validateBuild/junk', 'junk', pb);
  }
  return out;
}

// ───────────── season decision layer (read-only) ─────────────

function seasonStates(): { workshop: SeasonState; pit: SeasonState; diplomacy: SeasonState; finale: SeasonState } {
  const st = newState('fv', 2, makeConfig({ rounds: 2, battlesPerRound: 2 }), 'scripted');
  runSystem(st);
  const workshop = clone(st);
  const decide = (s: SeasonState) => { const d: Record<string, unknown> = {}; for (const t of TEAM_IDS) d[t] = scriptedDecide(s, t); resolveAgent(s, d as never); runSystem(s); };
  decide(st);
  const pit = clone(st);
  decide(st);
  const diplomacy = clone(st);
  return { workshop, pit, diplomacy, finale: diplomacy };
}

export function fuzzSeason(seed: number, n: number): ValidFinding[] {
  const out: ValidFinding[] = [];
  const rng = new Rng(seed * 7919 + 3);
  const add = (what: string, input: unknown, problem: string | null) => { if (problem) out.push({ what, input: safeStr(input), problem }); };
  let sts;
  try { sts = seasonStates(); } catch (e) { return [{ what: 'season/setup', input: '', problem: `could not set up a season state: ${(e as Error).message}` }]; }
  const { workshop, pit, diplomacy } = sts;
  const goodWork = scriptedDecide(workshop, 'USA');
  const goodPit = scriptedDecide(pit, 'USA');
  const goodDip = scriptedDecide(diplomacy, 'USA');
  const cases: [string, SeasonState, unknown, (s: SeasonState, raw: unknown) => unknown][] = [
    ['checkWorkshop', workshop, goodWork, (s, r) => checkWorkshop(s, 'USA', r)],
    ['checkPit', pit, goodPit, (s, r) => checkPit(s, 'USA', r)],
    ['checkDiplomacy', diplomacy, goodDip, (s, r) => checkDiplomacy(s, 'USA', r)],
    ['checkFinale', diplomacy, { reflection: 'we tried' }, (s, r) => checkFinale(s, 'USA', r)],
    ['checkDecision(workshop)', workshop, goodWork, (s, r) => checkDecision(s, 'GER', r)],
    ['checkDecision(pit)', pit, goodPit, (s, r) => checkDecision(s, 'GER', r)],
    ['checkDecision(diplomacy)', diplomacy, goodDip, (s, r) => checkDecision(s, 'GER', r)],
  ];
  for (const [label, st, good, fn] of cases) {
    for (const g of [null, undefined, 0, 'x', [], {}, true, NaN]) add(label, g, probeCall(() => fn(st, g)));
    add(label + '/good', good, probeCall(() => fn(st, good)));
    for (let i = 0; i < n; i++) {
      const m = rng.chance(0.15) ? junk(rng) : mutate(rng, good, rng.int(1, 4));
      add(label, m, probeCall(() => fn(st, m)));
    }
  }
  // Accepted-then-garbage: the checks must also cope with the parts of a decision they do not look inside.
  const nastyPit = clone(goodPit) as any;
  if (nastyPit?.build) {
    for (const extra of [{ repairs: 'x' }, { repairs: [null, 5, 'a', { slot: 5, points: 'x' }, { slot: 'hull', points: NaN }, { slot: 'hull', points: -5 }, { slot: 'hull', points: 1e308 }, { slot: '__proto__', points: 1 }, { slot: 'constructor', points: 1 }] }, { message: { to: 'GER', text: 5 } }, { message: { to: 'GER', text: 'x', deal: { kind: 'payment', amount: NaN } } }, { message: { to: 'GER', text: 'x', deal: { kind: 'payment', amount: '5', condition: { type: 'kill', target: 'constructor' } } } }, { message: { to: 'GER', text: 'x', deal: { kind: 'payment', amount: 1, condition: { type: 'damage', target: 'KOR', min: Infinity } } } }, { message: [] }, { statement: { a: 1 }, notes: 5 }]) {
      add('checkPit/nasty', extra, probeCall(() => checkPit(pit, 'USA', { ...nastyPit, ...extra })));
    }
  }
  for (const extra of [{ buy: 'x' }, { buy: [null, 5, 'x', { part: 5 }, { part: 'wp_ram', qty: NaN }, { part: 'wp_ram', qty: -1 }, { part: 'wp_ram', qty: 1e308 }, { part: 'wp_ram', qty: '3' }, { part: 'constructor' }, { part: '__proto__', bid: 5 }, { part: 'wp_ram', bid: Infinity }, { part: 'wp_ram', bid: NaN }] }, { sell: [null, 5, 'constructor', '__proto__', 'wp_ram', ['x']] }, { upgrades: [null, 5, 'constructor', '__proto__', 'pit_crew', 'pit_crew', 'pit_crew'] }, { venue: 5 }, { venue: 'constructor' }, { venue: ['foundry'] }]) {
    add('checkWorkshop/nasty', extra, probeCall(() => checkWorkshop(workshop, 'USA', { ...(goodWork as object), ...extra })));
  }
  for (const extra of [{ tactics: { rules: [{ if: 'true', do: { move: 'charge' } }], truces: [{ with: 'USA' }] } }, { variants: 'x' }, { variants: [null, 5, {}] }, { deals: 'x' }, { deals: [null, 5, { from: 'constructor' }, { from: 'GER', accept: 'yes' }] }, { reactions: [null, 5, { about: 'KOR', stance: 'constructor', comment: 5 }, { about: 'KOR', comment: 'x'.repeat(100000) }] }]) {
    add('checkDiplomacy/nasty', extra, probeCall(() => checkDiplomacy(diplomacy, 'USA', { ...(goodDip as object), ...extra })));
  }
  return out;
}


// ───────────── accepted-but-nasty input must be safe to fight with ─────────────

/** Fight with accepted weird tactics and mutated-but-still-legal builds. Returns problems as findings. */
export function fuzzAccepted(seed: number, n: number): ValidFinding[] {
  const out: ValidFinding[] = [];
  const rng = new Rng(seed * 31337 + 11);
  for (let i = 0; i < n; i++) {
    const bs = seed * 1000 + i;
    const { config } = configForSeed(bs, { record: i % 2 === 0 });
    const k = rng.int(0, 5);
    const e = config.entrants[k];
    const what = [];
    if (rng.chance(0.4)) {
      for (let tries = 0; tries < 40; tries++) {
        const m = mutate(rng, e.build, rng.int(1, 3));
        if (validateBuild(m).length === 0 && JSON.stringify(m) !== JSON.stringify(e.build)) {
          e.build = m; e.tactics = randomTactics(rng, m); what.push('mutated build'); break;
        }
      }
    }
    if (rng.chance(0.7)) {
      const ex = extremeTactics(e.build, e.team);
      if (ex.length) { e.tactics = rng.pick(ex); what.push('extreme tactics'); }
    } else {
      for (let tries = 0; tries < 60; tries++) {
        const m = mutate(rng, e.tactics, rng.int(1, 2));
        if (validateTactics(m, e.build).errors.length === 0 && JSON.stringify(m) !== JSON.stringify(e.tactics)) { e.tactics = m; what.push('mutated tactics'); break; }
      }
    }
    if (!what.length) continue;
    try {
      const r = runBattle(config);
      for (const p of checkBattle(config, r.result, r.replay)) out.push({ what: `accepted-input battle (${what.join(', ')})`, input: `team ${e.team} seed ${bs}: ${safeStr(e.tactics)}`, problem: p });
    } catch (err) {
      out.push({ what: `accepted-input battle (${what.join(', ')})`, input: `team ${e.team} seed ${bs}: ${safeStr({ build: e.build, tactics: e.tactics })}`, problem: `THROWS ${(err as Error)?.stack?.split('\n').slice(0, 3).join(' | ')}` });
    }
  }
  return out;
}

function arg(name: string, dflt: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : dflt;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const n = parseInt(arg('n', '5000'), 10);
  const from = parseInt(arg('from', '1'), 10);
  const t0 = Date.now();
  const nb = parseInt(arg('battles', '0'), 10);
  const all = [...fuzzValidators(from, n), ...fuzzSeason(from, Math.max(50, Math.floor(n / 10))), ...(nb ? fuzzAccepted(from, nb) : [])];
  const seen = new Map<string, ValidFinding & { count: number }>();
  for (const f of all) {
    const key = `${f.what} :: ${f.problem}`;
    const e = seen.get(key);
    if (e) e.count++; else seen.set(key, { ...f, count: 1 });
  }
  for (const f of seen.values()) console.log(`${f.what} x${f.count}: ${f.problem}\n    e.g. ${f.input}`);
  console.log(`\n${all.length} problems in ${seen.size} distinct classes (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  process.exit(all.length ? 1 : 0);
}
