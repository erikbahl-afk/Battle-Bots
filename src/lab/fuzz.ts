// Soak runner: random six-bot battles checked for crashes, NaNs, hangs, inconsistent scoring.
//   npx tsx src/lab/fuzz.ts --n 500 --from 1 [--theme foundry] [--record-all] [--det-all] [--slow 10]
// Each seed is fully derived from the seed number, so `--n 1 --from <seed>` reproduces a failure.
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { VENUES, generateArena } from '../arena/generator';
import { DEFAULT_RULES, runBattle, slotList, validateBuild, validateTactics } from '../engine/index';
import { C } from '../engine/constants';
import { ARCHETYPES } from './archetypes';
import { extremeTactics, randomBuild, randomTactics } from './randgen';
import { Rng } from '../shared/rng';
import { TEAM_IDS } from '../shared/types';
import type { BattleConfig, BattleResult, BotCondition, Entrant, Replay, TeamId } from '../shared/types';

export interface FuzzOpts { theme?: string; record?: boolean; det?: boolean }
export interface FuzzOutcome { seed: number; failures: string[]; ms: number; theme: string; duration: number; recorded: boolean; bots: string[] }

/** The battle config for a seed (deterministic). */
export function configForSeed(seed: number, opts: FuzzOpts = {}): { config: BattleConfig; bots: string[] } {
  const rng = new Rng(seed * 2654435761 + 12345);
  const theme = opts.theme ?? rng.pick(VENUES).key;
  const round = rng.int(1, 8);
  const ranks = rng.shuffle([1, 2, 3, 4, 5, 6]);
  const rules = { ...DEFAULT_RULES, multiplier: rng.pick([1, 1, 1, 1.5, 2, 0.5]) };
  const entrants: Entrant[] = [];
  const bots: string[] = [];
  TEAM_IDS.forEach((team, i) => {
    let build, tactics, label;
    if (rng.chance(0.2)) {
      const a = rng.pick(ARCHETYPES);
      build = a.build; tactics = a.tactics; label = `arch:${a.id}`;
    } else {
      build = randomBuild(rng);
      tactics = randomTactics(rng, build);
      label = `rand:${build.chassis}`;
      if (rng.chance(0.12)) {
        const ex = extremeTactics(build, team);
        if (ex.length) { tactics = rng.pick(ex); label += '+extreme'; }
      }
    }
    const e: Entrant = { team, build, tactics, rank: ranks[i] };
    if (rng.chance(0.2)) {
      const c: BotCondition = {};
      for (const s of slotList(build)) c[s.key] = Math.round(s.def.hp * rng.range(0, 1) * 10) / 10;
      e.condition = c;
    }
    entrants.push(e);
    bots.push(label);
  });
  const arena = generateArena({ theme, seed, entrants: 6, round });
  return { config: { id: `fuzz-${seed}`, seed, arena, entrants, rules, record: !!opts.record }, bots };
}

function nonFinite(v: unknown, path: string, out: string[]): void {
  if (out.length > 5) return;
  if (typeof v === 'number') { if (!Number.isFinite(v)) out.push(`${path}=${v}`); }
  else if (Array.isArray(v)) v.forEach((x, i) => nonFinite(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) nonFinite(x, `${path}.${k}`, out);
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Invariants over one finished battle. Returns problems (empty = fine). */
export function checkBattle(cfg: BattleConfig, result: BattleResult, replay: Replay | null): string[] {
  const f: string[] = [];
  const nf: string[] = [];
  nonFinite(result, 'result', nf);
  if (replay) { nonFinite(replay.frames, 'frames', nf); nonFinite(replay.events, 'events', nf); }
  if (nf.length) f.push(`non-finite: ${nf.join(', ')}`);
  const teams = cfg.entrants.map((e) => e.team);
  if ([...result.placements].sort().join() !== [...teams].sort().join()) f.push(`placements not a permutation: ${result.placements.join(',')}`);
  if (result.duration < 0 || result.duration > cfg.arena.timeLimit + 0.5) f.push(`duration ${result.duration} outside 0..${cfg.arena.timeLimit}`);
  // eliminations: one per team, times sane
  const el = new Map<TeamId, number>();
  for (const e of result.eliminations) {
    el.set(e.team, (el.get(e.team) ?? 0) + 1);
    if (!(e.t >= 0 && e.t <= result.duration + 0.01)) f.push(`elimination time ${e.team} ${e.t} outside 0..${result.duration}`);
    if (e.by && !teams.includes(e.by)) f.push(`elimination.by unknown team ${e.by}`);
  }
  for (const t of teams) if (el.get(t) !== 1) f.push(`team ${t} has ${el.get(t) ?? 0} elimination records`);
  const survivors = result.eliminations.filter((e) => e.cause === 'survived').map((e) => e.team);
  // scoring
  const rules = cfg.rules;
  const ranks: Partial<Record<TeamId, number>> = {};
  for (const e of cfg.entrants) if (e.rank) ranks[e.team] = e.rank;
  const kills: Record<string, number> = {}; const bounty: Record<string, number> = {};
  for (const e of result.eliminations) {
    if (e.cause === 'survived' || !e.by || e.by === e.team) continue;
    kills[e.by] = (kills[e.by] ?? 0) + rules.killPoints;
    const rk = ranks[e.team];
    if (rk && rules.bounty[rk - 1]) bounty[e.by] = (bounty[e.by] ?? 0) + rules.bounty[rk - 1];
  }
  // first blood: the earliest elimination with a credited attacker
  const fbElim = [...result.eliminations].filter((e) => e.cause !== 'survived' && e.by && e.by !== e.team).sort((x, y) => x.t - y.t)[0];
  const fb = fbElim?.by ?? null;
  if ((result.firstBlood ?? null) !== fb) f.push(`firstBlood ${result.firstBlood} expected ${fb}`);
  for (const t of teams) if (!(result.distance && Number.isFinite(result.distance[t]) && result.distance[t] >= 0)) f.push(`distance ${t} missing or invalid`);
  const dealt: Record<string, number> = {}; let tot = 0;
  for (const a of teams) {
    dealt[a] = 0;
    for (const v of teams) if (v !== a) dealt[a] += result.damage[a]?.[v] ?? 0;
    tot += dealt[a];
  }
  let dmgPts = 0;
  result.placements.forEach((t, i) => {
    const p = result.points[t];
    if (!p) { f.push(`no points for ${t}`); return; }
    const exp = {
      placement: r2((rules.placement[i] ?? 0) * rules.multiplier),
      kills: r2((kills[t] ?? 0) * rules.multiplier),
      damage: tot > 0 ? r2(((rules.damagePool * dealt[t]) / tot) * rules.multiplier) : 0,
      bounty: r2((bounty[t] ?? 0) * rules.multiplier),
      first: r2((t === fb ? C.FIRST_BLOOD : 0) * rules.multiplier),
    };
    for (const k of ['placement', 'kills', 'damage', 'bounty', 'first'] as const) {
      if (Math.abs((p[k] ?? 0) - exp[k]) > 0.011) f.push(`points ${t}.${k}=${p[k]} expected ${exp[k]}`);
    }
    if (Math.abs(p.total - (p.placement + p.kills + p.damage + p.bounty + (p.first ?? 0) + (p.opening ?? 0))) > 0.021) f.push(`points ${t}.total=${p.total} != sum of parts`);
    dmgPts += p.damage;
  });
  if (tot > 0 && Math.abs(dmgPts - rules.damagePool * rules.multiplier) > 0.05) f.push(`damage pool ${dmgPts} != ${rules.damagePool * rules.multiplier}`);
  // part condition
  for (const e of cfg.entrants) {
    const cond = result.condition[e.team];
    if (!cond) { f.push(`no condition for ${e.team}`); continue; }
    const slots = new Map(slotList(e.build).map((s) => [s.key, s.def.hp]));
    for (const [k, v] of Object.entries(cond)) {
      const max = slots.get(k);
      if (max === undefined) f.push(`condition ${e.team}.${k} is not a slot`);
      else if (!(v >= 0 && v <= max + 0.06)) f.push(`condition ${e.team}.${k}=${v} outside 0..${max}`);
    }
    for (const k of slots.keys()) if (!(k in cond)) f.push(`condition ${e.team} missing slot ${k}`);
  }
  // survivors inside the arena (needs a replay)
  if (replay && replay.frames.length) {
    const last = replay.frames[replay.frames.length - 1];
    const { width, height } = cfg.arena;
    cfg.entrants.forEach((e, i) => {
      if (!survivors.includes(e.team)) return;
      const b = last.b[i];
      if (!b) { f.push(`no last-frame row for ${e.team}`); return; }
      const x = b[0] / 100; const y = b[1] / 100;
      if (!(x >= -0.5 && x <= width + 0.5 && y >= -0.5 && y <= height + 0.5)) f.push(`survivor ${e.team} outside arena at (${x.toFixed(1)}, ${y.toFixed(1)}) in ${width}x${height}`);
    });
  }
  return f;
}

/** Run and check one seed. */
export function fuzzSeed(seed: number, opts: FuzzOpts = {}): FuzzOutcome {
  const failures: string[] = [];
  const record = opts.record ?? seed % 4 === 0;
  const det = opts.det ?? seed % 8 === 0;
  let theme = opts.theme ?? '?';
  let bots: string[] = [];
  let ms = 0; let duration = 0;
  try {
    const built = configForSeed(seed, { ...opts, record });
    const { config } = built;
    bots = built.bots;
    theme = config.arena.theme;
    for (const e of config.entrants) {
      const be = validateBuild(e.build); const te = validateTactics(e.tactics, e.build).errors;
      if (be.length || te.length) failures.push(`generator produced illegal input for ${e.team}: ${[...be, ...te].join('; ')}`);
    }
    const t0 = performance.now();
    const out = runBattle(config);
    ms = performance.now() - t0;
    duration = out.result.duration;
    failures.push(...checkBattle(config, out.result, out.replay));
    if (det) {
      const again = runBattle(config);
      if (JSON.stringify(again) !== JSON.stringify(out)) failures.push('non-deterministic: same config gave different output');
    }
  } catch (err) {
    failures.push(`exception: ${(err as Error)?.stack?.split('\n').slice(0, 4).join(' | ') ?? err}`);
  }
  return { seed, failures, ms, theme, duration, recorded: record, bots };
}

// ───────────────────────── CLI ─────────────────────────
function arg(name: string, dflt?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : dflt;
}

const HANG_MS = 120_000;

async function main(): Promise<void> {
  const n = parseInt(arg('n', '100')!, 10);
  const from = parseInt(arg('from', '1')!, 10);
  const theme = arg('theme');
  const slowMs = parseFloat(arg('slow', '10')!) * 1000;
  const opts: FuzzOpts = { theme };
  if (process.argv.includes('--record-all')) opts.record = true;
  if (process.argv.includes('--det-all')) opts.det = true;
  const cmd = (s: number) => `npx tsx src/lab/fuzz.ts --n 1 --from ${s}${theme ? ` --theme ${theme}` : ''}${opts.record ? ' --record-all' : ''}${opts.det ? ' --det-all' : ''}`;

  // Battles run in a worker so a hung battle can be reported with its seed.
  const worker = new Worker(new URL(import.meta.url), { workerData: { from, n, opts } });
  let current = from; let started = Date.now();
  let failed = 0; let done = 0; let slow = 0; let totalMs = 0; let maxMs = 0; let maxSeed = from;
  const wd = setInterval(() => {
    if (Date.now() - started > HANG_MS) {
      console.log(`HANG seed ${current}: no result after ${HANG_MS / 1000}s\n  repro: ${cmd(current)}`);
      console.log(`done ${done}, failed ${failed + 1} (hang)`);
      process.exit(2);
    }
  }, 2000);
  await new Promise<void>((resolve) => {
    worker.on('message', (m: { type: string; seed?: number; o?: FuzzOutcome }) => {
      if (m.type === 'start') { current = m.seed!; started = Date.now(); return; }
      const o = m.o!;
      done++; totalMs += o.ms; if (o.ms > maxMs) { maxMs = o.ms; maxSeed = o.seed; }
      if (o.ms > slowMs) { slow++; console.log(`SLOW seed ${o.seed} (${o.theme}): ${(o.ms / 1000).toFixed(1)}s\n  repro: ${cmd(o.seed)}`); }
      if (o.failures.length) {
        failed++;
        console.log(`FAIL seed ${o.seed} (${o.theme}; ${o.bots.join(' ')})`);
        for (const x of o.failures) console.log(`  - ${x}`);
        console.log(`  repro: ${cmd(o.seed)}`);
      }
      if (done % 100 === 0) console.log(`  ... ${done}/${n} done, ${failed} failed`);
    });
    worker.on('error', (e) => { console.log(`WORKER CRASH at seed ${current}: ${e.stack ?? e}\n  repro: ${cmd(current)}`); failed++; resolve(); });
    worker.on('exit', () => resolve());
  });
  clearInterval(wd);
  console.log(`\n${done} battles, ${failed} failed, ${slow} slow (> ${slowMs / 1000}s); mean ${(totalMs / Math.max(1, done)).toFixed(0)} ms, max ${maxMs.toFixed(0)} ms (seed ${maxSeed})`);
  process.exit(failed ? 1 : 0);
}

if (!isMainThread && workerData?.n) {
  const { from, n, opts } = workerData as { from: number; n: number; opts: FuzzOpts };
  for (let s = from; s < from + n; s++) {
    parentPort!.postMessage({ type: 'start', seed: s });
    parentPort!.postMessage({ type: 'done', o: fuzzSeed(s, opts) });
  }
} else if (isMainThread && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
