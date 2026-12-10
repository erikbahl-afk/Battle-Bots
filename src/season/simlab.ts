// Sim lab (base camp upgrade): practice sims of a team's submitted tactics (and variants) on the upcoming arena
// against rivals' last known bots. The best-scoring tactics are used; the report goes into the next briefing.
import { DEFAULT_RULES, runBattle } from '../engine/index';
import { ARCHETYPES } from '../lab/archetypes';
import { TEAM_IDS } from '../shared/types';
import type { Entrant, Tactics, TeamId } from '../shared/types';
import { buildStats } from '../engine/index';
import { phaseKey, phaseSeed } from './state';
import type { SeasonState } from './state';

export interface SimLabReport {
  key: string;
  sims: number;
  results: { name: string; avgPoints: number; avgPlace: number; wins: number; chosen: boolean }[];
}

/** Returns the index of the best candidate and a report. Deterministic (seeds from the phase key). */
export function runSimLab(state: SeasonState, team: TeamId, candidates: Tactics[]): { best: number; report: SimLabReport } {
  const s = state.teams[team];
  const lvl = s.basecamp.sim_lab ?? 0;
  const sims = state.config.simLab.sims[lvl] ?? 0;
  const key = phaseKey(state.cursor);
  const budget = ARCHETYPES.filter((a) => buildStats(a.build).cost <= state.config.economy.startFunds);
  const rivals: Entrant[] = TEAM_IDS.filter((t) => t !== team).map((t, i) => {
    const r = state.teams[t];
    if (r.lastBuild && r.lastTactics) return { team: t, build: r.lastBuild, tactics: r.lastTactics };
    const a = budget[(i + phaseSeed(state, `${key}-${team}-lab`)) % budget.length];
    return { team: t, build: a.build, tactics: a.tactics };
  });
  const results = candidates.map((tac, ci) => {
    let pts = 0;
    let place = 0;
    let wins = 0;
    for (let k = 0; k < sims; k++) {
      const me: Entrant = { team, build: s.build!, tactics: tac, condition: s.battleCondition ?? undefined };
      const entrants = [me, ...rivals];
      const seed = phaseSeed(state, `${key}-${team}-lab-${k}`);
      const { result } = runBattle({ id: `lab-${key}-${team}-${ci}-${k}`, seed, arena: state.battle.arena!, entrants, rules: DEFAULT_RULES, record: false });
      pts += result.points[team].total;
      const p = result.placements.indexOf(team) + 1;
      place += p;
      if (p === 1) wins++;
    }
    return { name: tac.name ?? `Plan ${ci + 1}`, avgPoints: Math.round((pts / Math.max(1, sims)) * 100) / 100, avgPlace: Math.round((place / Math.max(1, sims)) * 10) / 10, wins, chosen: false };
  });
  let best = 0;
  results.forEach((r, i) => { if (r.avgPoints > results[best].avgPoints) best = i; });
  results[best].chosen = true;
  return { best, report: { key, sims, results } };
}
