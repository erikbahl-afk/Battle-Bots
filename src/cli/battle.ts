// Run a single battle between archetype bots and print a summary.
//   npm run battle -- --seed 7 --theme foundry --bots rammer,wedge,flail,nailer,hammer,flamer --out tmp/replay.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { VENUES, generateArena } from '../arena/generator';
import { DEFAULT_RULES, buildStats, runBattle, validateBuild, validateTactics } from '../engine/index';
import { ARCH, ARCHETYPES } from '../lab/archetypes';
import { TEAM_IDS } from '../shared/types';
import type { Entrant } from '../shared/types';

function arg(name: string, dflt?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : dflt;
}

const seed = parseInt(arg('seed', '1')!, 10);
const theme = arg('theme') ?? VENUES[seed % VENUES.length].key;
const ids = (arg('bots') ?? ARCHETYPES.slice(0, 6).map((a) => a.id).join(',')).split(',');
const out = arg('out');
const quiet = process.argv.includes('--quiet');

const entrants: Entrant[] = ids.map((id, i) => {
  const a = ARCH[id];
  if (!a) throw new Error(`unknown archetype "${id}" (have: ${Object.keys(ARCH).join(', ')})`);
  const errs = [...validateBuild(a.build), ...validateTactics(a.tactics, a.build).errors];
  if (errs.length) throw new Error(`${id}: ${errs.join('; ')}`);
  return { team: TEAM_IDS[i], build: a.build, tactics: a.tactics, rank: i + 1 };
});

const arena = generateArena({ theme, seed, entrants: entrants.length, round: parseInt(arg('round', '1')!, 10) });
const t0 = performance.now();
const { result, replay } = runBattle({ id: `cli-${seed}`, seed, arena, entrants, rules: DEFAULT_RULES, record: !!out });
const ms = performance.now() - t0;

if (!quiet) {
  console.log(`\n${arena.name} [${arena.theme}] ${arena.width}×${arena.height} m — seed ${seed} — ${result.duration}s simulated in ${ms.toFixed(0)} ms`);
  for (const n of arena.notes) console.log(`  · ${n}`);
  console.log('');
  result.placements.forEach((t, i) => {
    const e = entrants.find((x) => x.team === t)!;
    const p = result.points[t];
    const s = result.stats[t];
    const el = result.eliminations.find((x) => x.team === t)!;
    const st = buildStats(e.build);
    console.log(
      `${i + 1}. ${t} ${e.build.name.padEnd(18)} ${String(p.total).padStart(5)} pts (place ${p.placement}, kills ${p.kills}, dmg ${p.damage}, bounty ${p.bounty})  ` +
      `dealt ${String(s.damageDealt).padStart(6)} took ${String(s.damageTaken).padStart(6)}  ${el.cause}${el.by ? ' by ' + el.by : ''} @${el.t}s  cost ${st.cost}`,
    );
  });
  console.log('');
  for (const h of result.highlights) console.log(`  ${String(h.t).padStart(6)}s  ${h.text}`);
  if (result.pacts.length) console.log('\npacts:', JSON.stringify(result.pacts));
}
if (out && replay) {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(replay));
  console.log(`\nreplay → ${out} (${(JSON.stringify(replay).length / 1024).toFixed(0)} KB, ${replay.frames.length} frames, ${replay.events.length} events)`);
}
