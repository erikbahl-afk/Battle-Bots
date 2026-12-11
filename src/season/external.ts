// External (LLM) manager loop over briefing/decision files.
//   init → step (writes briefings, waits) → agents write decisions/<phase>-<TEAM>.json → step (validates, advances) …
import { applyLeague, checkCarryLeague, hasDiplomacy, leagueFromArgs } from './base';
import { summarizeSeason } from './carry';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { TEAM_IDS } from '../shared/types';
import type { TeamId } from '../shared/types';
import { briefingFor, rulebook } from './briefing';
import type { SeasonConfig } from './config';
import { checkDecision } from './decisions';
import { loadState, saveShow, saveState, seasonDir, writeReplay, writeText } from './io';
import { scriptedDecide } from './managers/scripted';
import { isAgentPhase, resolveAgent, runSystem } from './phases';
import { waitingTeams } from './draft';
import type { DecisionMap } from './phases';
import { newState, phaseKey, standings } from './state';
import type { SeasonState } from './state';

export interface StepOutput {
  phase: string;
  waiting: { team: TeamId; briefing: string; decision: string }[];
  invalid: { team: TeamId; errors: string[] }[];
  /** Warnings on accepted decisions (lines dropped, texts truncated), per team. */
  warnings?: { team: TeamId; warnings: string[] }[];
  /** Teams that got the fallback decision in the phase just resolved (with --force). */
  fallbacks?: TeamId[];
  /** Phase resolved by this step, if any. */
  resolved?: string;
  done: boolean;
}

function rel(state: SeasonState, kind: 'briefings' | 'decisions', team: TeamId): string {
  const key = phaseKey(state.cursor);
  return relative(process.cwd(), join(seasonDir(state.id), kind, `${key}-${team}.${kind === 'briefings' ? 'md' : 'json'}`));
}

function decisionPath(state: SeasonState, team: TeamId): string {
  return join(seasonDir(state.id), 'decisions', `${phaseKey(state.cursor)}-${team}.json`);
}

/** Teams run by external agents (the rest are scripted and decide automatically). */
function externals(state: SeasonState): TeamId[] {
  const m = /^external(?::(.+))?$/.exec(state.managers);
  if (!m) return [];
  return m[1] ? (m[1].split(',') as TeamId[]) : [...TEAM_IDS];
}

function readDecision(state: SeasonState, team: TeamId): { raw?: unknown; parseError?: string } {
  const p = decisionPath(state, team);
  if (!existsSync(p)) return {};
  try {
    return { raw: JSON.parse(readFileSync(p, 'utf8')) };
  } catch (e) {
    return { parseError: `decision file is not valid JSON: ${(e as Error).message}` };
  }
}

/** Run system phases, then write briefings for the agent phase reached (scripted teams decide immediately). */
function advanceSystem(state: SeasonState): void {
  runSystem(state, { onReplay: (key, r) => writeReplay(state.id, key, r) });
  if (state.cursor.phase === 'done') return;
  const ext = externals(state);
  for (const t of waitingTeams(state)) {
    writeText(state.id, join('briefings', `${phaseKey(state.cursor)}-${t}.md`), briefingFor(state, t));
    if (!ext.includes(t)) writeText(state.id, join('decisions', `${phaseKey(state.cursor)}-${t}.json`), JSON.stringify(scriptedDecide(state, t), null, 1));
  }
}

const isDone = (s: SeasonState): boolean => s.cursor.phase === 'done';

export function stepSeason(state: SeasonState, force: boolean): StepOutput {
  if (state.cursor.phase === 'done') return { phase: 'done', waiting: [], invalid: [], done: true };
  if (!isAgentPhase(state)) advanceSystem(state);
  const out: StepOutput = { phase: phaseKey(state.cursor), waiting: [], invalid: [], done: false };
  if (isDone(state)) return { ...out, phase: 'done', done: true };
  const decisions: DecisionMap = {};
  const warnings: StepOutput['warnings'] = [];
  const need = waitingTeams(state);
  for (const t of need) {
    const { raw, parseError } = readDecision(state, t);
    if (parseError) { out.invalid.push({ team: t, errors: [parseError] }); continue; }
    if (raw === undefined) continue;
    const chk = checkDecision(state, t, raw);
    if (!chk.ok) { out.invalid.push({ team: t, errors: chk.errors }); continue; }
    decisions[t] = raw;
    if (chk.warnings.length) warnings.push({ team: t, warnings: chk.warnings });
  }
  const ready = need.every((t) => decisions[t] !== undefined);
  if (!ready && !force) {
    out.waiting = need.filter((t) => decisions[t] === undefined).map((t) => ({ team: t, briefing: rel(state, 'briefings', t), decision: rel(state, 'decisions', t) }));
    if (warnings.length) out.warnings = warnings;
    return out;
  }
  const resolved = phaseKey(state.cursor);
  const reports = resolveAgent(state, decisions, { onReplay: (key, r) => writeReplay(state.id, key, r) });
  advanceSystem(state);
  const fallbacks = reports.filter((r) => r.fallback).map((r) => r.team);
  // Sponsor draft: picks by scripted teams need no outside input, so run straight on to the next external pick.
  if (state.cursor.phase === 'draft' && !waitingTeams(state).some((t) => externals(state).includes(t))) {
    const more = stepSeason(state, false);
    return { ...more, resolved: `${resolved}${more.resolved ? `, ${more.resolved}` : ''}`, ...(fallbacks.length || more.fallbacks?.length ? { fallbacks: [...fallbacks, ...(more.fallbacks ?? [])] } : {}) };
  }
  const next = phaseKey(state.cursor);
  void next;
  const done = isDone(state);
  return {
    phase: done ? 'done' : next, resolved,
    waiting: done ? [] : waitingTeams(state).filter((t) => readDecision(state, t).raw === undefined && !existsSync(decisionPath(state, t))).map((t) => ({ team: t, briefing: rel(state, 'briefings', t), decision: rel(state, 'decisions', t) })),
    invalid: [], ...(warnings.length ? { warnings } : {}), ...(fallbacks.length ? { fallbacks } : {}), done,
  };
}

export function cmdInit(id: string, seed: number, cfg: SeasonConfig, managers = process.argv.includes('--external') ? `external:${argOf('--external')}` : 'external'): void {
  if (existsSync(join(seasonDir(id), 'state.json')) && !process.argv.includes('--overwrite')) throw new Error(`season "${id}" already exists (use --overwrite to replace it)`);
  const state = newState(id, seed, cfg, managers);
  const lg = leagueFromArgs(process.argv);
  applyLeague(state, lg.league, lg.brains);
  const carry = argOf('--carry');
  if (process.argv.includes('--carry')) {
    if (!carry || !existsSync(join(seasonDir(carry), 'state.json'))) throw new Error(`--carry: no season "${carry}"`);
    const prev = loadState(carry);
    checkCarryLeague(prev, state);
    state.previous = summarizeSeason(prev);
  }
  writeText(id, 'rulebook.md', rulebook(state));
  const out = stepSeason(state, false);
  saveState(state);
  saveShow(state);
  console.log(JSON.stringify(out, null, 1));
}

function argOf(flag: string): string {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] ?? '' : '';
}

export function cmdStep(id: string, force: boolean): void {
  const state = loadState(id);
  const out = stepSeason(state, force);
  saveState(state);
  saveShow(state);
  console.log(JSON.stringify(out, null, 1));
}

export function cmdStatus(id: string): void {
  const state = loadState(id);
  const key = phaseKey(state.cursor);
  console.log(`season ${state.id} (seed ${state.seed}, managers ${state.managers}, ${state.config.rounds}×${state.config.battlesPerRound}, ${state.config.economy.mode})${state.league ? ` — league ${state.league.id} "${state.league.name}"` : ''}`);
  console.log(`flow per round: ${state.config.features?.auctionPhase ? 'auction → ' : ''}workshop → per battle: pit → ${hasDiplomacy(state) ? 'diplomacy → ' : ''}battle`);
  console.log(`phase: ${key}${isAgentPhase(state) ? ' (waiting for decisions)' : ''}`);
  if (isAgentPhase(state)) {
    for (const t of waitingTeams(state)) {
      const { raw, parseError } = readDecision(state, t);
      const st = parseError ? `INVALID JSON` : raw === undefined ? 'missing' : checkDecision(state, t, raw).ok ? 'valid' : 'INVALID';
      console.log(`  ${t}: ${st}  ${rel(state, 'decisions', t)}`);
    }
  }
  console.log('standings:');
  for (const r of standings(state)) console.log(`  ${r.rank}. ${r.team} ${r.score} pts, ${r.funds} cr`);
}

export function cmdValidate(id: string, team: TeamId, file?: string): number {
  if (!(TEAM_IDS as string[]).includes(team)) { console.error(`--team must be one of ${TEAM_IDS.join(', ')}`); return 2; }
  const state = loadState(id);
  if (!isAgentPhase(state)) { console.error(`season ${id} is not waiting for decisions (phase ${phaseKey(state.cursor)})`); return 2; }
  const p = file ?? decisionPath(state, team);
  if (!existsSync(p)) { console.error(`no decision file at ${p}`); return 1; }
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(p, 'utf8')); } catch (e) { console.error(`INVALID: not valid JSON: ${(e as Error).message}`); return 1; }
  const chk = checkDecision(state, team, raw);
  if (chk.ok) console.log(`VALID decision for ${team} in ${phaseKey(state.cursor)}.`);
  else {
    console.log(`INVALID decision for ${team} in ${phaseKey(state.cursor)}:`);
    for (const e of chk.errors) console.log(`  error: ${e}`);
  }
  for (const w of chk.warnings) console.log(`  warning: ${w}`);
  return chk.ok ? 0 : 1;
}
