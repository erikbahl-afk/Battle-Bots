// Season-to-season continuity (Season 2): `init --id s2 --seed N --carry s1`.
// Reads the previous season's final state once at init and stores what the new season needs on `state.previous`.
import { TEAMS } from '../shared/teams';
import { TEAM_IDS } from '../shared/types';
import type { TeamId } from '../shared/types';
import { standings } from './state';
import { chassisResults } from './chassisstats';
import type { PreviousSeason, SeasonState } from './state';

export const CARRY_NOTES_CHARS = 1200;

function trim(s: string, n: number): string {
  const t = (s ?? '').trim();
  return t.length <= n ? t : `${t.slice(0, n - 1).trimEnd()}…`;
}

/** Summary of a finished season for carrying into the next one. */
export function summarizeSeason(prev: SeasonState): PreviousSeason {
  const table = standings(prev).map((r) => ({ team: r.team, score: r.score }));
  const fin = prev.scenes.find((s) => s.type === 'season_finale');
  const reflections: Partial<Record<TeamId, string>> = {};
  if (fin && fin.type === 'season_finale') for (const r of fin.reflections) reflections[r.team] = r.text;
  const notes: Partial<Record<TeamId, string>> = {};
  for (const t of TEAM_IDS) notes[t] = trim(prev.teams[t]?.notes ?? '', CARRY_NOTES_CHARS);
  return { id: prev.id, champion: table[0].team, table, reflections, notes, finished: prev.cursor.phase === 'done', chassis: chassisResults(prev.scenes) };
}

/** Sponsor-draft order for a carried season: reverse of last season's standings (last place picks first). */
export function carriedDraftOrder(state: SeasonState): TeamId[] | null {
  const p = state.previous;
  if (!p) return null;
  const order = [...p.table].reverse().map((r) => r.team).filter((t) => TEAM_IDS.includes(t));
  return order.length === TEAM_IDS.length ? order : null;
}

/** "Last season" block for a team's first briefing of the new season (empty when nothing was carried). */
export function lastSeasonBlock(state: SeasonState, team: TeamId): string[] {
  const p = state.previous;
  if (!p) return [];
  const out = [`## Last season (${p.id})${p.finished ? '' : ' — unfinished'}`];
  out.push(`- Defending champion: **${TEAMS[p.champion].country} (${p.champion})**${p.champion === team ? ' — that is you.' : '.'}`);
  out.push(`- Final table: ${p.table.map((r, i) => `${i + 1}. ${r.team} ${r.score}`).join(' · ')}`);
  const rank = p.table.findIndex((r) => r.team === team) + 1;
  if (rank) out.push(`- You finished ${rank} of ${p.table.length}.${state.config.sponsorDraft?.enabled ? ' Sponsor draft order this season is the reverse of last season\'s table: last place picks first.' : ''}`);
  if (p.reflections[team]) out.push(`- Your closing reflection: "${p.reflections[team]}"`);
  if (p.notes[team]) out.push('- Your final private notes (trimmed):', '```text', p.notes[team]!, '```');
  out.push('');
  return out;
}
