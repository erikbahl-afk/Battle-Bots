// Iron Summit season CLI.
//   run      --id dry1 --seed 7 [--rounds N --battles N --mode merit|catchup|hybrid --upkeep 0.08 --no-draft]
//            full season with scripted managers → seasons/<id>/{state.json, show.json, replays/}
//   init     --id s1 --seed N [same options]       start a season for external managers
//            league/labels: --league <slug> --league-name "Name" --brains "USA=label,KOR=label" (show.json only; --carry stays within a league)
//            --classic: every feature on (deals, council, part offers, boosts, workshop auctions, league selling)
//   step     --id s1 [--force]                       advance; prints {phase, waiting, invalid, done}
//   status   --id s1
//   validate --id s1 --team USA [--file path]      check a decision file (exit 1 on errors)
//   sim      --n N --from S --mode M --raw out.jsonl  economy sims (no replays), one JSON line per season
//   sim      --agg a.jsonl,b.jsonl                   aggregate raw sim files
//   report     --id s1 --battle R1B1                 factual digest of a finished battle (for an external commentator)
//   commentary --id s1 --battle R1B1 --file l.json   replace that battle's commentary (≤6 lines, ≤30 words each)
import { buildStats } from '../engine/index';
import { TEAM_IDS } from '../shared/types';
import type { TeamId } from '../shared/types';
import { makeConfig } from '../season/config';
import type { DeepPartial, EconomyMode, SeasonConfig } from '../season/config';
import { loadState, saveShow, saveState, writeReplay } from '../season/io';
import { scriptedDecide } from '../season/managers/scripted';
import { runSeason } from '../season/phases';
import { newState, standings } from '../season/state';
import type { SeasonState } from '../season/state';
import { cmdInit, cmdStatus, cmdStep, cmdValidate } from '../season/external';
import { cmdSim } from '../season/sim';
import { summarizeSeason } from '../season/carry';
import { cmdCommentary, cmdReport } from '../season/report';
import { applyLeague, checkCarryLeague, leagueFromArgs } from '../season/base';

function arg(name: string, dflt?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

export function configFromArgs(): SeasonConfig {
  const over: DeepPartial<SeasonConfig> = {};
  if (arg('rounds')) over.rounds = parseInt(arg('rounds')!, 10);
  if (arg('battles')) over.battlesPerRound = parseInt(arg('battles')!, 10);
  if (arg('mode')) over.economy = { mode: arg('mode') as EconomyMode };
  if (arg('upkeep')) over.upkeepRate = parseFloat(arg('upkeep')!);
  if (flag('no-draft')) over.venueDraft = false;
  if (arg('lots')) over.auction = { lotFraction: parseFloat(arg('lots')!) };
  if (arg('max-owners')) over.auction = { ...(over.auction ?? {}), maxOwners: parseInt(arg('max-owners')!, 10) };
  if (arg('prize')) over.economy = { ...(over.economy ?? {}), prizePerPoint: parseFloat(arg('prize')!) };
  if (arg('stipend')) over.economy = { ...(over.economy ?? {}), stipend: parseFloat(arg('stipend')!) };
  const cfg = makeConfig(over, flag('classic') ? 'classic' : 'base');
  if (!['merit', 'catchup', 'hybrid'].includes(cfg.economy.mode)) throw new Error(`--mode must be merit, catchup or hybrid`);
  if (!(cfg.rounds >= 1) || !(cfg.battlesPerRound >= 1)) throw new Error('--rounds and --battles must be positive integers');
  return cfg;
}

export function roundTable(state: SeasonState, round: number): string {
  const lines = [`Round ${round}/${state.config.rounds}  (venue ${state.round.venue})`];
  lines.push('  team   rank   score  round    funds  bot cost  bot');
  for (const row of standings(state)) {
    const s = state.teams[row.team];
    const cost = s.lastBuild ? buildStats(s.lastBuild).cost : 0;
    const rs = s.roundScores[round - 1] ?? 0;
    lines.push(`  ${row.team}   ${String(row.rank).padStart(4)}  ${row.score.toFixed(1).padStart(6)}  ${rs.toFixed(1).padStart(5)}  ${String(Math.round(s.funds)).padStart(7)}  ${String(cost).padStart(8)}  ${s.lastBuild?.name ?? '-'}`);
  }
  return lines.join('\n');
}

function cmdRun(): void {
  const id = arg('id') ?? 'dry1';
  const seed = parseInt(arg('seed', '7')!, 10);
  const cfg = configFromArgs();
  const state = newState(id, seed, cfg, 'scripted');
  state.title = `Iron Summit — dry run ${id}`;
  const lg = leagueFromArgs(process.argv);
  applyLeague(state, lg.league, lg.brains);
  const carry = arg('carry');
  if (carry) { const prev = loadState(carry); checkCarryLeague(prev, state); state.previous = summarizeSeason(prev); }
  const t0 = Date.now();
  let lastRound = 0;
  runSeason(state, scriptedDecide, {
    onReplay: (key, replay) => writeReplay(id, key, replay),
    log: (line) => {
      if (line.includes('fallback')) console.log(line);
      if (line.endsWith('-results')) {
        const r = parseInt(line.slice(1), 10);
        if (r !== lastRound) { lastRound = r; console.log(roundTable(state, r) + '\n'); }
      }
    },
  });
  saveState(state);
  saveShow(state);
  const st = standings(state);
  console.log(`Champion: ${st[0].team} (${st[0].score} pts). ${state.scenes.length} scenes, ${Math.round((Date.now() - t0) / 1000)} s. → seasons/${id}/show.json`);
  const fb = TEAM_IDS.map((t) => [t, state.teams[t].fallbacks.length] as [TeamId, number]).filter(([, n]) => n > 0);
  if (fb.length) console.log(`fallbacks applied: ${fb.map(([t, n]) => `${t}×${n}`).join(', ')}`);
}

const cmd = process.argv[2];
try {
  if (cmd === 'run') cmdRun();
  else if (cmd === 'init') cmdInit(arg('id') ?? 's1', parseInt(arg('seed', '1')!, 10), configFromArgs());
  else if (cmd === 'step') cmdStep(arg('id') ?? 's1', flag('force'));
  else if (cmd === 'status') cmdStatus(arg('id') ?? 's1');
  else if (cmd === 'validate') process.exitCode = cmdValidate(arg('id') ?? 's1', (arg('team') ?? '') as TeamId, arg('file'));
  else if (cmd === 'report') process.exitCode = cmdReport(arg('id') ?? 's1', arg('battle') ?? '');
  else if (cmd === 'commentary') process.exitCode = cmdCommentary(arg('id') ?? 's1', arg('battle') ?? '', arg('file'));
  else if (cmd === 'sim') cmdSim({ n: parseInt(arg('n', '10')!, 10), from: parseInt(arg('from', '1')!, 10), raw: arg('raw'), agg: arg('agg'), cfg: configFromArgs(), hoarder: arg('hoarder') as TeamId | undefined });
  else {
    console.log('usage: season.ts run|init|step|status|validate|report|commentary|sim [options] (see the header of src/cli/season.ts)');
    process.exitCode = cmd ? 1 : 0;
  }
} catch (e) {
  console.error(`error: ${(e as Error).message}`);
  process.exitCode = 1;
}
void loadState;
