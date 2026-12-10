// Season 2 builds in fixed fields: how do ranged kiters change battles?
//   npx tsx src/lab/s2field.ts --field GER,JPN,FRA,BRA,KOR,USA --n 100 [--from 1] [--season seasons/s2]
// Field entries: a team id (its final Season build + tactics from state.json) or an archetype id ("a:wedge").
import { readFileSync } from 'node:fs';
import { VENUES, generateArena } from '../arena/generator';
import { DEFAULT_RULES, runBattle } from '../engine/index';
import { Rng } from '../shared/rng';
import { TEAM_IDS } from '../shared/types';
import type { Entrant } from '../shared/types';
import { ARCH } from './archetypes';

function arg(name: string, dflt?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : dflt;
}
const st = JSON.parse(readFileSync(`${arg('season', 'seasons/s2')}/state.json`, 'utf8'));
const field = arg('field', 'GER,JPN,FRA,BRA,KOR,USA')!.split(',');
const n = parseInt(arg('n', '100')!, 10);
const from = parseInt(arg('from', '1')!, 10);
const src = (id: string) => (id.startsWith('a:') ? { build: ARCH[id.slice(2)].build, tactics: ARCH[id.slice(2)].tactics } : { build: st.teams[id].build, tactics: st.teams[id].tactics });

const mods = arg('mods') ? JSON.parse(arg('mods')!) : null;
const raw: string[] = [];
const by: Record<string, { pts: number[]; win: number; dealt: number }> = {};
const durs: number[] = [];
let sd = 0;
let dmg = 0;
let time = 0;
for (let s = from; s < from + n; s++) {
  const rng = new Rng(s * 7919 + 5);
  const order = rng.shuffle(field.map((f, i) => i));
  const theme = VENUES[rng.int(0, VENUES.length - 1)].key;
  const entrants: Entrant[] = order.map((fi, slot) => ({ team: TEAM_IDS[slot], ...src(field[fi]) }));
  // --mods JSON: given to field entry (seed % field size), cycling through the field; paired with a run without
  const boosted = s % field.length;
  if (mods) entrants[order.indexOf(boosted)].mods = mods;
  const arena = generateArena({ theme, seed: s, entrants: 6, round: 3 });
  const { result } = runBattle({ id: `s2-${s}`, seed: s, arena, entrants, rules: DEFAULT_RULES });
  durs.push(result.duration);
  if (result.duration > arena.suddenDeath.start) sd++;
  time += result.duration;
  { const slot = order.indexOf(s % field.length); const t = TEAM_IDS[slot]; raw.push(JSON.stringify({ seed: s, who: field[s % field.length], pts: result.points[t].total, win: result.placements[0] === t })); }
  order.forEach((fi, slot) => {
    const t = TEAM_IDS[slot];
    const k = field[fi];
    const r = (by[k] ??= { pts: [], win: 0, dealt: 0 });
    r.pts.push(result.points[t].total);
    if (result.placements[0] === t) r.win++;
    r.dealt += result.stats[t].damageDealt;
    dmg += result.stats[t].damageDealt;
  });
}
durs.sort((a, b) => a - b);
console.log(`field ${field.join(',')}  n ${n}  median ${durs[n >> 1]} s  p90 ${durs[Math.floor(n * 0.9)]} s  reached sudden death ${((100 * sd) / n).toFixed(0)}%  dps(all bots) ${(dmg / time).toFixed(1)}`);
for (const [k, r] of Object.entries(by)) {
  const m = r.pts.length;
  console.log(`  ${k.padEnd(14)} n ${String(m).padStart(4)}  win ${((100 * r.win) / m).toFixed(0).padStart(3)}%  pts ${(r.pts.reduce((a, b) => a + b, 0) / m).toFixed(1).padStart(5)}  dealt ${(r.dealt / m).toFixed(0)}`);
}
if (arg('raw')) (await import('node:fs')).writeFileSync(arg('raw')!, raw.join('\n') + '\n');
