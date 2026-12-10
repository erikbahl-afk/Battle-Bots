// Summarise a replay for balance tracing.
//   npx tsx src/lab/trace.ts tmp/r.json [--step 10] [--hits]
// Prints, per time window: each bot's hull, active rule, distance to the nearest living foe,
// damage dealt in the window by source, and statuses / KOs as they happen.
import { readFileSync } from 'node:fs';
import type { Replay } from '../shared/types';

const file = process.argv[2];
const stepArg = process.argv.indexOf('--step');
const step = stepArg > 0 ? parseFloat(process.argv[stepArg + 1]) : 10;
const showHits = process.argv.includes('--hits');
const r: Replay = JSON.parse(readFileSync(file, 'utf8'));
const teams = r.bots.map((b) => b.team);
const name = (t: string | null) => (t ? `${t}:${r.bots.find((b) => b.team === t)!.name}` : 'env');

console.log(r.bots.map((b, i) => `${i} ${b.team} ${b.name} hull ${b.maxHull} mass ${b.mass} rules: ${b.rules.map((x) => x.label).join(' | ')}`).join('\n'));
const dur = r.result.duration;
for (let t0 = 0; t0 < dur; t0 += step) {
  const t1 = t0 + step;
  const fr = r.frames.find((f) => f.t >= t1 - 0.001) ?? r.frames[r.frames.length - 1];
  const alive = fr.b.map((row) => (row[7] & 1) === 1);
  const line: string[] = [];
  fr.b.forEach((row, i) => {
    if (!alive[i]) return;
    let nd = Infinity;
    fr.b.forEach((o, j) => { if (j !== i && alive[j]) nd = Math.min(nd, Math.hypot(o[0] - row[0], o[1] - row[1]) / 100); });
    const rule = row[8] >= 0 ? r.bots[i].rules[row[8]]?.label ?? row[8] : 'idle';
    line.push(`${teams[i]} hp${row[4]} e${row[5]} h${row[6]} nd${nd.toFixed(1)} [${rule}]`);
  });
  const dealt: Record<string, number> = {};
  for (const e of r.events) {
    if (e.t < t0 || e.t >= t1) continue;
    if (e.e === 'hit') { const k = `${e.from ?? 'env'}>${e.to} ${e.src}`; dealt[k] = (dealt[k] ?? 0) + e.dmg; }
  }
  console.log(`\n── ${t0}-${t1}s  ${line.join('  ')}`);
  const top = Object.entries(dealt).sort((a, b) => b[1] - a[1]).slice(0, showHits ? 40 : 10);
  console.log('   dmg: ' + top.map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', '));
  for (const e of r.events) {
    if (e.t < t0 || e.t >= t1) continue;
    if (e.e === 'ko') console.log(`   ${e.t.toFixed(1)} KO ${name(e.team)} cause ${e.cause} by ${e.by ?? '-'}`);
    if (e.e === 'status' && (e.kind === 'stun' && e.dur >= 1 || e.kind === 'flipped')) console.log(`   ${e.t.toFixed(1)} ${e.kind} ${e.team} ${e.dur}s by ${e.by ?? '-'}`);
    if (e.e === 'part' && e.state === 'destroyed') console.log(`   ${e.t.toFixed(1)} ${e.team} loses ${e.name} (${e.slot})`);
    if (e.e === 'arena') console.log(`   ${e.t.toFixed(1)} ARENA ${e.text}`);
  }
}
console.log('\nresult:', r.result.placements.map((t) => `${name(t)} ${r.result.points[t].total}`).join(', '));
