#!/usr/bin/env node
// Bundles the viewer into viewer/dist and puts a season's data next to it.
//   node viewer/build.mjs                         app only; keeps dist/season (falls back to seasons/_fixture)
//   node viewer/build.mjs --season seasons/<id>   copy show.json + replays/ into dist/seasons/<id>/
//   --season a --season b                         one page offering several seasons (the last one given is the
//                                                 latest and the default); dist/seasons/index.json lists them
//   node viewer/build.mjs --replay tmp/r.json     wrap raw engine replays (repeatable) in a minimal show
//   --dev                                         unminified bundle with an inline source map
import { build } from 'esbuild';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dist = path.join(here, 'dist');
const dataDir = path.join(dist, 'season');
const argv = process.argv.slice(2);
const values = (flag) => argv.flatMap((a, i) => (a === flag && argv[i + 1] ? [argv[i + 1]] : []));
const locate = (p) => {
  if (path.isAbsolute(p)) return p;
  const fromCwd = path.resolve(process.cwd(), p);
  return existsSync(fromCwd) ? fromCwd : path.resolve(root, p);
};
const dev = argv.includes('--dev');

mkdirSync(dist, { recursive: true });
await build({
  entryPoints: [path.join(here, 'src/main.ts')],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  outfile: path.join(dist, 'app.js'),
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  logLevel: 'warning',
});
copyFileSync(path.join(here, 'index.html'), path.join(dist, 'index.html'));
copyFileSync(path.join(here, 'src/app.css'), path.join(dist, 'app.css'));

function freshData() {
  rmSync(path.join(dist, 'seasons'), { recursive: true, force: true });
  rmSync(dataDir, { recursive: true, force: true });
  mkdirSync(path.join(dataDir, 'replays'), { recursive: true });
}

/** A minimal show around raw replays, so an engine replay can be watched before a season exists. */
function wrapReplays(files) {
  freshData();
  const scenes = [];
  files.forEach((file, i) => {
    const replay = JSON.parse(readFileSync(locate(file), 'utf8'));
    const name = `B${i + 1}.json`;
    writeFileSync(path.join(dataDir, 'replays', name), JSON.stringify(replay));
    const where = { round: 1, battle: i + 1 };
    scenes.push({ type: 'battle_intro', ...where, arena: replay.arena, lineup: replay.bots.map((b) => ({ team: b.team, bot: b.name, health: 1 })) });
    scenes.push({ type: 'battle', ...where, title: `Battle ${i + 1} — ${replay.arena.name}`, replay: `replays/${name}` });
    scenes.push({ type: 'battle_results', ...where, result: replay.result, awards: [], deals: [], standings: [] });
  });
  const show = { version: 1, season: 'replays', title: 'Replay check', meta: { rounds: 1, battlesPerRound: files.length, economy: 'n/a', managers: 'archetypes', seed: 0 }, teams: [], parts: {}, basecamp: {}, scenes };
  writeFileSync(path.join(dataDir, 'show.json'), JSON.stringify(show));
}

const seasonsDir = path.join(dist, 'seasons');
/** A small per-season summary for the league-history strip (from show.json only; missing data → field left out). */
function summarize(show) {
  const S = show.scenes ?? [];
  const out = {};
  const fin = S.find((s) => s.type === 'season_finale');
  if (fin?.standings?.length) { out.champion = fin.standings[0].team; out.table = fin.standings.map((r) => ({ team: r.team, score: Math.round(r.score * 10) / 10 })); }
  const res = S.filter((s) => s.type === 'battle_results' && s.result);
  if (res.length) {
    out.battles = res.length;
    out.meanLength = Math.round(res.reduce((a, s) => a + (s.result.duration ?? 0), 0) / res.length);
    out.knockouts = res.reduce((a, s) => a + (s.result.eliminations ?? []).filter((e) => e.cause !== 'survived').length, 0);
    const deals = res.flatMap((s) => s.deals ?? []);
    const k = (d) => d.offer?.kind;
    if (deals.length) out.deals = {
      paid: deals.filter((d) => k(d) === 'payment' && d.outcome === 'paid').length,
      pactsKept: deals.filter((d) => k(d) === 'pact' && d.outcome === 'honored').length,
      pactsBroken: deals.filter((d) => k(d) === 'pact' && d.outcome === 'broken').length,
      partDeals: deals.filter((d) => (k(d) === 'trade' || k(d) === 'loan') && d.outcome === 'paid').length,
      wagers: deals.filter((d) => k(d) === 'wager' && (d.outcome === 'paid' || d.outcome === 'refunded')).length,
    };
    // leader's fate: place of the team that led the table going into each battle after the first
    const places = [];
    res.forEach((s, i) => {
      if (!i) return;
      const lead = [...(res[i - 1].standings ?? [])].sort((a, b) => a.rank - b.rank)[0]?.team;
      const pl = (s.result.placements ?? []).indexOf(lead);
      if (lead && pl >= 0) places.push(pl + 1);
    });
    if (places.length) out.leaderFate = { places, avg: Math.round((places.reduce((a, b) => a + b, 0) / places.length) * 10) / 10 };
  }
  const pits = S.filter((s) => s.type === 'pit');
  if (pits.length) {
    const mix = {};
    for (const p of pits) for (const c of p.cards ?? []) { const id = c.build?.chassis; if (!id) continue; const nm = show.parts?.[id]?.name ?? id; mix[nm] = (mix[nm] ?? 0) + 1; }
    if (Object.keys(mix).length) out.chassis = mix;
    const boosts = pits.reduce((a, p) => a + (p.cards ?? []).filter((c) => c.boost).length, 0);
    if (boosts || pits.some((p) => (p.cards ?? []).some((c) => 'boost' in c))) out.boosts = boosts;
  }
  const votes = S.filter((s) => s.type === 'workshop' && s.council?.result && s.council.motions);
  if (votes.length) out.motions = votes.map((s) => s.council.motions[s.council.result]?.title).filter(Boolean);
  return Object.keys(out).length ? out : undefined;
}
/** Each season gets its own folder: dist/seasons/<id>/show.json + replays/, listed in dist/seasons/index.json. */
function copySeasons(dirs) {
  rmSync(seasonsDir, { recursive: true, force: true });
  rmSync(dataDir, { recursive: true, force: true });
  const list = [];
  for (const dir of dirs) {
    const showFile = path.join(dir, 'show.json');
    if (!existsSync(showFile)) throw new Error(`viewer build: no show.json in ${dir}`);
    let id = path.basename(dir).replace(/[^A-Za-z0-9_-]/g, '') || 'season';
    while (list.some((s) => s.id === id)) id += '_';
    const out = path.join(seasonsDir, id);
    mkdirSync(path.join(out, 'replays'), { recursive: true });
    copyFileSync(showFile, path.join(out, 'show.json'));
    const replays = path.join(dir, 'replays');
    if (existsSync(replays)) cpSync(replays, path.join(out, 'replays'), { recursive: true });
    let title = id, summary, league;
    try { const show = JSON.parse(readFileSync(showFile, 'utf8')); title = show.title ?? id; summary = summarize(show); if (show.league?.id) league = { id: show.league.id, name: show.league.name ?? show.league.id }; } catch { /* keep the id */ }
    list.push({ id, title, path: `seasons/${id}/`, ...(league ? { league } : {}), ...(summary ? { summary } : {}) });
  }
  writeFileSync(path.join(seasonsDir, 'index.json'), JSON.stringify({ default: list[list.length - 1].id, seasons: list }, null, 1));
  return list.map((s) => s.id).join(' + ');
}

const seasons = values('--season');
const replays = values('--replay');
let data = 'kept existing data';
if (seasons.length) data = `season ${copySeasons(seasons.map(locate))}`;
else if (replays.length) { wrapReplays(replays); data = `${replays.length} wrapped replay(s)`; }
else if (!existsSync(path.join(dataDir, 'show.json')) && !existsSync(path.join(seasonsDir, 'index.json'))) {
  const fixture = path.join(root, 'seasons/_fixture');
  if (existsSync(path.join(fixture, 'show.json'))) data = `fixture season ${copySeasons([fixture])}`;
  else data = 'NO DATA — pass --season seasons/<id> or --replay <file>';
}
console.log(`viewer built → ${path.relative(process.cwd(), dist) || '.'} (${data})`);
