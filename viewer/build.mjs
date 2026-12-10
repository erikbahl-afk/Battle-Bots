#!/usr/bin/env node
// Bundles the viewer into viewer/dist and puts a season's data next to it.
//   node viewer/build.mjs                         app only; keeps dist/season (falls back to seasons/_fixture)
//   node viewer/build.mjs --season seasons/<id>   copy show.json + replays/ into dist/season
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
  rmSync(dataDir, { recursive: true, force: true });
  mkdirSync(path.join(dataDir, 'replays'), { recursive: true });
}

function copySeason(dir) {
  const show = path.join(dir, 'show.json');
  if (!existsSync(show)) throw new Error(`viewer build: no show.json in ${dir}`);
  freshData();
  copyFileSync(show, path.join(dataDir, 'show.json'));
  const replays = path.join(dir, 'replays');
  if (existsSync(replays)) cpSync(replays, path.join(dataDir, 'replays'), { recursive: true });
  return dir;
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

const season = values('--season')[0];
const replays = values('--replay');
let data = 'kept existing dist/season';
if (season) data = `season ${copySeason(locate(season))}`;
else if (replays.length) { wrapReplays(replays); data = `${replays.length} wrapped replay(s)`; }
else if (!existsSync(path.join(dataDir, 'show.json'))) {
  const fixture = path.join(root, 'seasons/_fixture');
  if (existsSync(path.join(fixture, 'show.json'))) data = `fixture season ${copySeason(fixture)}`;
  else data = 'NO DATA — pass --season seasons/<id> or --replay <file>';
}
console.log(`viewer built → ${path.relative(process.cwd(), dist) || '.'} (${data})`);
