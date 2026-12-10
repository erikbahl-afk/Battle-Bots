// Season 3: "Chassis results" table for the workshop briefing — entries, wins and average points per battle by chassis,
// this season (from round 2) and last season (from the carried summary, when it has them).
import { CATALOG } from '../data/catalog';
import type { Scene, TeamId } from '../shared/types';
import type { SeasonState } from './state';

export interface ChassisRow { id: string; entries: number; wins: number; avg: number }

/** Per-chassis results from a season's scenes (pit cards give the chassis, battle results the place and points). */
export function chassisResults(scenes: Scene[]): ChassisRow[] {
  const acc: Record<string, { entries: number; wins: number; pts: number }> = {};
  for (const br of scenes) {
    if (br.type !== 'battle_results') continue;
    const pit = scenes.find((s) => s.type === 'pit' && s.round === br.round && s.battle === br.battle) as Extract<Scene, { type: 'pit' }> | undefined;
    if (!pit) continue;
    for (const c of pit.cards) {
      const id = c.build?.chassis;
      if (!id) continue;
      const a = (acc[id] ??= { entries: 0, wins: 0, pts: 0 });
      a.entries++;
      if (br.result.placements[0] === (c.team as TeamId)) a.wins++;
      a.pts += br.result.points[c.team]?.total ?? 0;
    }
  }
  return Object.entries(acc).map(([id, a]) => ({ id, entries: a.entries, wins: a.wins, avg: Math.round((a.pts / a.entries) * 10) / 10 }))
    .sort((x, y) => y.entries - x.entries || x.id.localeCompare(y.id));
}

const cell = (r?: ChassisRow) => (r ? `${r.entries} / ${r.wins} / ${r.avg}` : '—');

/** At most ten lines; empty when there is nothing to show. */
export function chassisTable(state: SeasonState): string[] {
  const cur = state.cursor.round >= 2 ? chassisResults(state.scenes) : null;
  const prev = state.previous?.chassis ?? null;
  if (!cur?.length && !prev?.length) return [];
  const ids = [...new Set([...(cur ?? []).map((r) => r.id), ...(prev ?? []).map((r) => r.id)])].slice(0, 6);
  const cols = [...(cur ? ['this season'] : []), ...(prev ? [`last season (${state.previous!.id})`] : [])];
  const out = ['### Chassis results (entries / wins / average points per battle)', `| chassis | ${cols.join(' | ')} |`, `|---|${cols.map(() => '---').join('|')}|`];
  for (const id of ids) {
    const cells = [...(cur ? [cell(cur.find((r) => r.id === id))] : []), ...(prev ? [cell(prev.find((r) => r.id === id))] : [])];
    out.push(`| ${CATALOG[id]?.name ?? id} | ${cells.join(' | ')} |`);
  }
  out.push('');
  return out;
}
