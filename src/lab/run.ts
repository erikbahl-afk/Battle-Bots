// Balance lab: run many battles between reference archetypes and report who wins, how, and how long it takes.
//   npm run lab -- --n 200 --pool budget            run and print a report
//   npm run lab -- --n 200 --from 1000 --raw out.jsonl   write one JSON line per battle
//   npm run lab -- --agg a.jsonl,b.jsonl             aggregate raw files
//   npx tsx src/lab/run.ts --from 5145 --pool high --replay tmp/r.json   re-run one lab battle with a replay
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { VENUES, generateArena } from '../arena/generator';
import { DEFAULT_RULES, buildStats, runBattle, validateBuild, validateTactics } from '../engine/index';
import { Rng } from '../shared/rng';
import { TEAM_IDS } from '../shared/types';
import type { Entrant } from '../shared/types';
import { ARCH, ARCHETYPES } from './archetypes';
import { C } from '../engine/constants';
import { CATALOG } from '../data/catalog';
import { combinePerks } from '../data/perks';

interface Row { id: string; place: number; pts: number; dealt: number; taken: number; cause: string; alive: number; kills: number; by?: string | null; lost?: string[]; src?: Record<string, number> }
interface Rec { seed: number; theme: string; dur: number; rows: Row[]; ms: number; hz?: Record<string, number> }

function arg(name: string, dflt?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : dflt;
}

// Lab-only overrides for A/B tests without editing files:
//   --set KEY=value,KEY=value          engine constants (numbers, true/false)
//   --cat part.field=value,part.a.b=v  catalog numbers (e.g. ar_steel.cost=70, wp_saw.dmg.pierce=20)
const num = (v: string) => (v === 'true' ? true : v === 'false' ? false : Number(v));
for (const kv of (arg('set') ?? '').split(',').filter(Boolean)) {
  const [k, v] = kv.split('=');
  if (!(k in C)) throw new Error(`--set: unknown constant ${k}`);
  (C as any)[k] = num(v);
}
for (const kv of (arg('cat') ?? '').split(',').filter(Boolean)) {
  const [path, v] = kv.split('=');
  const [id, ...keys] = path.split('.');
  let o: any = CATALOG[id];
  if (!o) throw new Error(`--cat: unknown part ${id}`);
  for (const k of keys.slice(0, -1)) o = o[k] ??= {};
  o[keys[keys.length - 1]] = num(v);
}

const COST: Record<string, number> = new Proxy(Object.fromEntries(ARCHETYPES.map((a) => [a.id, buildStats(a.build).cost])), {
  get(t, k: string) { if (!(k in t) && typeof k === 'string') t[k] = buildStats(ARCH[k].build).cost; return t[k]; },
});

export function poolIds(pool: string): string[] {
  if (pool === 'all') return ARCHETYPES.map((a) => a.id);
  if (pool === 'budget') return ARCHETYPES.filter((a) => COST[a.id] <= 1000).map((a) => a.id);
  if (pool === 'mid') return ARCHETYPES.filter((a) => COST[a.id] > 1000 && COST[a.id] <= 2200).map((a) => a.id);
  if (pool === 'high') return ARCHETYPES.filter((a) => COST[a.id] > 2200).map((a) => a.id);
  const ids = pool.split(',');
  for (const id of ids) {
    const errs = [...validateBuild(ARCH[id].build), ...validateTactics(ARCH[id].tactics, ARCH[id].build).errors];
    if (errs.length) throw new Error(`${id}: ${errs.join('; ')}`);
  }
  return ids;
}

export function runOne(seed: number, ids: string[], theme?: string, round = 1, replayOut?: string): Rec {
  const rng = new Rng(seed * 7919 + 13);
  const picks = rng.shuffle([...ids]).slice(0, 6);
  while (picks.length < 6) picks.push(rng.pick(ids));
  const th = theme ?? VENUES[rng.int(0, VENUES.length - 1)].key;
  const entrants: Entrant[] = picks.map((id, i) => ({ team: TEAM_IDS[i], build: ARCH[id].build, tactics: ARCH[id].tactics }));
  // --perk id[+id]: the bot in slot 0 carries these sponsor perks (paired A/B against a run without)
  const perk = arg('perk');
  if (perk) entrants[0].mods = combinePerks(perk.split('+'));
  const arena = generateArena({ theme: th, seed, entrants: 6, round });
  const t0 = performance.now();
  const haz = process.argv.includes('--haz');
  const { result, replay } = runBattle({ id: `lab-${seed}`, seed, arena, entrants, rules: DEFAULT_RULES, record: !!replayOut || haz });
  // --haz: all damage by source from the replay hit events, environment (uncredited) included
  let hz: Record<string, number> | undefined;
  if (haz && replay) { hz = {}; for (const e of replay.events as any[]) if (e.e === 'hit') hz[e.src] = Math.round(((hz[e.src] ?? 0) + e.dmg) * 10) / 10; }
  if (replayOut && replay) { writeFileSync(replayOut, JSON.stringify(replay)); console.log(`replay of seed ${seed} [${th}] ${picks.join(',')} → ${replayOut}`); }
  const rows: Row[] = picks.map((id, i) => {
    const t = TEAM_IDS[i];
    const el = result.eliminations.find((e) => e.team === t)!;
    return {
      id, place: result.placements.indexOf(t) + 1, pts: result.points[t].total, dealt: result.stats[t].damageDealt, taken: result.stats[t].damageTaken,
      cause: el.cause, alive: result.stats[t].timeAlive, kills: result.eliminations.filter((e) => e.by === t).length,
      by: el.by ? picks[TEAM_IDS.indexOf(el.by)] : null, lost: result.stats[t].partsLost, src: result.stats[t].bySource,
    };
  });
  return { seed, theme: th, dur: result.duration, rows, ms: performance.now() - t0, ...(hz ? { hz } : {}) };
}

export function report(recs: Rec[]): string {
  const out: string[] = [];
  const by = new Map<string, Row[]>();
  const causes: Record<string, number> = {};
  for (const r of recs) for (const row of r.rows) {
    if (!by.has(row.id)) by.set(row.id, []);
    by.get(row.id)!.push(row);
    causes[row.cause] = (causes[row.cause] ?? 0) + 1;
  }
  const durs = recs.map((r) => r.dur).sort((a, b) => a - b);
  const q = (p: number) => durs[Math.min(durs.length - 1, Math.floor(p * durs.length))];
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  out.push(`${recs.length} battles — duration p10 ${q(0.1)}s / median ${q(0.5)}s / p90 ${q(0.9)}s — ${avg(recs.map((r) => r.ms)).toFixed(0)} ms each`);
  out.push(`fates: ${Object.entries(causes).map(([k, v]) => `${k} ${((100 * v) / (recs.length * 6)).toFixed(0)}%`).join(', ')}`);
  const themes = new Map<string, number[]>();
  for (const r of recs) { if (!themes.has(r.theme)) themes.set(r.theme, []); themes.get(r.theme)!.push(r.dur); }
  out.push(`by venue: ${[...themes].map(([k, v]) => `${k} ${avg(v).toFixed(0)}s`).join(', ')}`);
  out.push('');
  out.push('archetype     cost    n  win%  avgPlace  avgPts  dealt  taken  alive  kills  pts/1000cr  fates');
  const lines = [...by].map(([id, rows]) => {
    const fates: Record<string, number> = {};
    for (const r of rows) fates[r.cause] = (fates[r.cause] ?? 0) + 1;
    return {
      id, pts: avg(rows.map((r) => r.pts)),
      text: `${id.padEnd(12)} ${String(COST[id]).padStart(5)} ${String(rows.length).padStart(4)} ${((100 * rows.filter((r) => r.place === 1).length) / rows.length).toFixed(0).padStart(5)} ${avg(rows.map((r) => r.place)).toFixed(2).padStart(9)} ${avg(rows.map((r) => r.pts)).toFixed(1).padStart(7)} ${avg(rows.map((r) => r.dealt)).toFixed(0).padStart(6)} ${avg(rows.map((r) => r.taken)).toFixed(0).padStart(6)} ${avg(rows.map((r) => r.alive)).toFixed(0).padStart(6)} ${avg(rows.map((r) => r.kills)).toFixed(2).padStart(6)} ${((1000 * avg(rows.map((r) => r.pts))) / COST[id]).toFixed(1).padStart(11)}  ${Object.entries(fates).map(([k, v]) => `${k}:${v}`).join(' ')}`,
    };
  }).sort((a, b) => b.pts - a.pts);
  for (const l of lines) out.push(l.text);
  return out.join('\n');
}

if (process.argv[1] && process.argv[1].endsWith('run.ts')) {
  const agg = arg('agg');
  if (agg) {
    const recs: Rec[] = agg.split(',').flatMap((f) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
    console.log(report(recs));
  } else {
    const n = parseInt(arg('n', '60')!, 10);
    const from = parseInt(arg('from', '1')!, 10);
    const ids = poolIds(arg('pool', 'all')!);
    const raw = arg('raw');
    const theme = arg('theme');
    const round = parseInt(arg('round', '1')!, 10);
    const replayOut = arg('replay');
    if (replayOut) { runOne(from, ids, theme, round, replayOut); process.exit(0); }
    if (raw) writeFileSync(raw, '');
    const recs: Rec[] = [];
    for (let s = from; s < from + n; s++) {
      const r = runOne(s, ids, theme, round);
      recs.push(r);
      if (raw) appendFileSync(raw, JSON.stringify(r) + '\n');
    }
    if (!raw) console.log(report(recs));
  }
}
