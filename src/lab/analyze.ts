// Deeper reads of lab raw files (written by run.ts --raw).
//   npx tsx src/lab/analyze.ts a.jsonl,b.jsonl --who flipper      fates, killers, parts lost, damage sources
//   npx tsx src/lab/analyze.ts a.jsonl,b.jsonl --matrix          A's points with B in the field minus without
//   npx tsx src/lab/analyze.ts a.jsonl,b.jsonl --len             duration histogram and survivors at the limit
import { readFileSync } from 'node:fs';

interface Row { id: string; place: number; pts: number; dealt: number; taken: number; cause: string; alive: number; kills: number; by?: string | null; lost?: string[]; src?: Record<string, number> }
interface Rec { seed: number; theme: string; dur: number; rows: Row[] }

const files = process.argv[2].split(',');
const recs: Rec[] = files.flatMap((f) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };

const who = arg('who');
if (who) {
  const rows = recs.flatMap((r) => r.rows.filter((x) => x.id === who).map((x) => ({ ...x, dur: r.dur, theme: r.theme })));
  console.log(`${who}: ${rows.length} entries, ${avg(rows.map((r) => r.pts)).toFixed(1)} pts, win ${(100 * rows.filter((r) => r.place === 1).length / rows.length).toFixed(0)}%`);
  const tally = (f: (r: typeof rows[number]) => string[]) => {
    const m: Record<string, number> = {};
    for (const r of rows) for (const k of f(r)) m[k] = (m[k] ?? 0) + 1;
    return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(' ');
  };
  console.log('fates   ', tally((r) => [r.cause]));
  console.log('killed by', tally((r) => (r.cause !== 'survived' ? [`${r.cause}/${r.by ?? 'env'}`] : [])));
  console.log('lost (count-outs)', tally((r) => (r.cause === 'countout' ? r.lost ?? [] : [])));
  console.log('lost (all)', tally((r) => r.lost ?? []));
  const src: Record<string, number> = {};
  for (const r of rows) for (const [k, v] of Object.entries(r.src ?? {})) src[k] = (src[k] ?? 0) + v / rows.length;
  console.log('dealt by source', Object.entries(src).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', '));
  const byTheme: Record<string, number[]> = {};
  for (const r of rows) (byTheme[r.theme] ??= []).push(r.pts);
  console.log('pts by venue', Object.entries(byTheme).map(([k, v]) => `${k} ${avg(v).toFixed(1)}(${v.length})`).join(', '));
  console.log('alive at death', avg(rows.filter((r) => r.cause !== 'survived').map((r) => r.alive)).toFixed(0), 's');
}

if (process.argv.includes('--matrix')) {
  const ids = [...new Set(recs.flatMap((r) => r.rows.map((x) => x.id)))].sort();
  console.log('row = archetype, col = rival in field; cell = row pts with rival present minus absent (n present)');
  console.log(''.padEnd(10) + ids.map((i) => i.slice(0, 8).padStart(9)).join(''));
  for (const a of ids) {
    let line = a.padEnd(10);
    for (const b of ids) {
      if (a === b) { line += '        -'; continue; }
      const w: number[] = [];
      const wo: number[] = [];
      for (const r of recs) {
        const mine = r.rows.filter((x) => x.id === a);
        if (!mine.length) continue;
        const has = r.rows.some((x) => x.id === b);
        for (const m of mine) (has ? w : wo).push(m.pts);
      }
      const d = avg(w) - avg(wo);
      line += `${(d >= 0 ? '+' : '') + d.toFixed(1)}(${w.length})`.padStart(9);
    }
    console.log(line);
  }
}

if (process.argv.includes('--len')) {
  const durs = recs.map((r) => r.dur).sort((a, b) => a - b);
  const lim = recs.filter((r) => r.dur >= 129.9);
  console.log(`n ${recs.length}, median ${durs[Math.floor(durs.length / 2)]}s, at limit ${lim.length} (${(100 * lim.length / recs.length).toFixed(0)}%)`);
  const surv = lim.map((r) => r.rows.filter((x) => x.cause === 'survived').length);
  console.log('survivors at limit:', JSON.stringify(Object.entries(surv.reduce((m: Record<number, number>, s) => { m[s] = (m[s] ?? 0) + 1; return m; }, {}))));
  const bins = [30, 45, 60, 75, 90, 105, 120, 131];
  let lo = 0;
  for (const b of bins) { console.log(`${String(lo).padStart(3)}-${b}s ${'#'.repeat(durs.filter((d) => d >= lo && d < b).length)}`); lo = b; }
}
