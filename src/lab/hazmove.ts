// Which movement rules actually put rivals into hazards? Two test bots running one rule set against four ordinary
// fighters, in the venues that have damaging hazards. Reports hazard damage the test bots were credited with.
//   npx tsx src/lab/hazmove.ts [--n 40] [--from 7000] [--base wedge] [--set K=V,...]
import { generateArena } from '../arena/generator';
import { C } from '../engine/constants';
import { DEFAULT_RULES, runBattle } from '../engine/index';
import { TEAM_IDS } from '../shared/types';
import type { Entrant, Tactics } from '../shared/types';
import { ARCH } from './archetypes';

function arg(name: string, dflt?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : dflt;
}
for (const kv of (arg('set') ?? '').split(',').filter(Boolean)) {
  const [k, v] = kv.split('=');
  (C as any)[k] = v === 'true' ? true : v === 'false' ? false : Number(v);
}

const HAZ = new Set(['flame vent', 'crusher', 'floor saws', 'shock plate', 'spike wall', 'wall pin', 'wall slam']);
const RULESETS: Record<string, Tactics['rules']> = {
  'shove nearest → hazard': [{ if: 'true', do: { move: 'shove', target: 'nearest', to: 'hazard' } }],
  'shove edge → hazard': [{ if: 'has(edge)', do: { move: 'shove', target: 'edge', to: 'hazard' } }, { if: 'true', do: { move: 'charge', target: 'nearest' } }],
  'shove edge → hazard if close': [{ if: 'has(edge) && hazard_dist(edge) < 4', do: { move: 'shove', target: 'edge', to: 'hazard' } }, { if: 'true', do: { move: 'charge', target: 'nearest' } }],
  'shove nearest → wall': [{ if: 'true', do: { move: 'shove', target: 'nearest', to: 'wall' } }],
  'charge nearest (control)': [{ if: 'true', do: { move: 'charge', target: 'nearest' } }],
};
const n = parseInt(arg('n', '40')!, 10);
const from = parseInt(arg('from', '7000')!, 10);
const base = ARCH[arg('base', 'wedge')!];
const fighters = ['hammer', 'prodder', 'nailer', 'bruiser'];
const venues = (arg('venues') ?? 'foundry,assembly_line,power_station,scrapyard,colosseum,refinery').split(',');

for (const [name, rules] of Object.entries(RULESETS)) {
  const by: Record<string, number> = {};
  let dealt = 0;
  let pitKills = 0;
  for (let s = from; s < from + n; s++) {
    const theme = venues[s % venues.length];
    const ids = [base.id, base.id, ...fighters];
    const entrants: Entrant[] = ids.map((id, i) => ({
      team: TEAM_IDS[i], build: i < 2 ? base.build : ARCH[id].build,
      tactics: i < 2 ? { name, rules: [...rules] } : ARCH[id].tactics,
    }));
    const arena = generateArena({ theme, seed: s, entrants: 6, round: 1 });
    const { result } = runBattle({ id: `hm-${s}`, seed: s, arena, entrants, rules: DEFAULT_RULES, record: false });
    for (const t of TEAM_IDS.slice(0, 2)) {
      const st = result.stats[t];
      dealt += st.damageDealt;
      pitKills += st.pitKills;
      for (const [k, v] of Object.entries(st.bySource)) if (HAZ.has(k)) by[k] = (by[k] ?? 0) + v;
    }
  }
  const hz = Object.values(by).reduce((a, b) => a + b, 0);
  console.log(`${name.padEnd(30)} dealt/bot ${(dealt / n / 2).toFixed(0).padStart(4)}  scenery ${(100 * hz / Math.max(1, dealt)).toFixed(0).padStart(3)}%  pit kills/bot ${(pitKills / n / 2).toFixed(2)}  ${Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${(v / n / 2).toFixed(0)}`).join(', ')}`);
}
