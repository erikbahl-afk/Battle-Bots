// Council motions (Season 2): the expected effect of each motion on the ballot (workshop briefing), and the measured
// effect of the motion that was in force, computed from the round's battle results (round_results.councilEffect).
import type { BattleResult, Scene, TeamId } from '../shared/types';
import { TEAM_IDS } from '../shared/types';
import { activeMotion, ballot } from './council';
import type { SeasonState } from './state';

/** One plain line per motion: what it is expected to change. */
export const EXPECTED: Record<string, string> = {
  bounty_hunt: 'more points for finishing the leader; expect the field to target the leader.',
  hazard_surge: 'hazards hurt twice as much; expect more pit and hazard knockouts, good for pushers.',
  early_overtime: 'sudden death 20 s earlier; expect shorter battles and fewer survivors at the limit.',
  first_blood: 'first knockout worth 4 instead of 2 (× multiplier); expect early aggression.',
  soft_plates: 'plates wear twice as fast; expect more hull damage and earlier knockouts.',
  no_camping: 'passivity clock after 8 s; expect more passivity warnings for bots that hang back.',
  headhunter: 'finishing blows worth double; expect knockout specialists to gain.',
  grinder: 'damage pool doubled; expect steady damage dealers to gain over finishers.',
  open_garage: 'free part swaps between battles; expect more mid-round rebuilds.',
  solidarity: 'stipend bonus to the two lowest-ranked teams; money, not points, for the bottom.',
  assist_split: 'half of each knockout\'s points go to the top damage dealer on the victim; expect late finishers to lose points.',
  opening_bell: 'a 9-point pool for damage in the first 20 s; expect fights from the opening bell.',
  lean_pit: 'pit points halved; expect damage to carry over between battles.',
};

export function expectedLines(state: SeasonState): string[] {
  const b = ballot(state);
  if (!b) return [];
  return [
    '### Expected effect of each motion',
    `- A, ${b.A.title}: ${EXPECTED[b.A.id] ?? 'see the motion text.'}`,
    `- B, ${b.B.title}: ${EXPECTED[b.B.id] ?? 'see the motion text.'}`,
    '',
  ];
}

const sum = (xs: number[]) => xs.reduce((a, x) => a + x, 0);
const r1 = (x: number) => Math.round(x * 10) / 10;
const fmtTeams = (ts: TeamId[]) => (ts.length ? [...new Set(ts)].join(' and ') : 'nobody');

function prevRoundResults(state: SeasonState, round: number): BattleResult[] {
  return (state.scenes.filter((s) => s.type === 'battle_results' && s.round === round - 1) as Extract<Scene, { type: 'battle_results' }>[]).map((s) => s.result);
}

function pointsOf(rs: BattleResult[], key: 'first' | 'kills' | 'damage' | 'bounty' | 'opening'): { total: number; to: TeamId[] } {
  const to: TeamId[] = [];
  let total = 0;
  for (const r of rs) for (const t of TEAM_IDS) { const v = r.points[t]?.[key] ?? 0; if (v > 0) { total += v; to.push(t); } }
  return { total, to };
}

/** Measured effect of the motion in force this round (null when none). */
export function measureCouncil(state: SeasonState): { title: string; text: string } | null {
  const m = activeMotion(state);
  if (!m) return null;
  const rs = state.round.results;
  if (!rs.length) return null;
  const prev = prevRoundResults(state, state.cursor.round);
  const n = rs.length;
  let text: string;
  switch (m.id) {
    case 'first_blood': { const p = pointsOf(rs, 'first'); text = p.to.length ? `first knockouts paid ${r1(p.total / p.to.length)} points each, to ${fmtTeams(p.to)}.` : 'no credited first knockout this round.'; break; }
    case 'headhunter': { const p = pointsOf(rs, 'kills'); text = `${r1(p.total)} knockout points in ${n} battles (${r1(p.total / n)} per battle), to ${fmtTeams(p.to)}.`; break; }
    case 'grinder': { const p = pointsOf(rs, 'damage'); text = `damage-pool points ${r1(p.total / n)} per battle.`; break; }
    case 'bounty_hunt': { const p = pointsOf(rs, 'bounty'); text = p.total ? `${r1(p.total)} bounty points paid, to ${fmtTeams(p.to)}.` : 'nobody collected a bounty.'; break; }
    case 'opening_bell': { const p = pointsOf(rs, 'opening'); text = p.total ? `${r1(p.total)} opening-bell points, ${r1(p.total / n)} per battle; most to ${fmtTeams(p.to.slice(0, 2))}.` : 'no opening-bell points recorded.'; break; }
    case 'assist_split': {
      let moved = 0; const to: TeamId[] = [];
      for (const r of rs) for (const t of TEAM_IDS) {
        const fin = r.eliminations.filter((e) => e.by === t && e.team !== t && e.cause !== 'survived').length;
        if (fin === 0 && (r.points[t]?.kills ?? 0) > 0) { moved += r.points[t].kills; to.push(t); }
      }
      text = moved ? `${r1(moved)} knockout points went to teams that did the damage but not the finish: ${fmtTeams(to)}.` : 'every knockout\'s points stayed with the finisher (finisher was also the top damage dealer).';
      break;
    }
    case 'hazard_surge': {
      const k = sum(rs.map((r) => r.eliminations.filter((e) => e.cause === 'pit' || e.cause === 'countout').length));
      const kp = sum(prev.map((r) => r.eliminations.filter((e) => e.cause === 'pit' || e.cause === 'countout').length));
      text = `${k} pit/count-out knockouts in ${n} battles${prev.length ? ` (previous round: ${kp})` : ''}.`;
      break;
    }
    case 'early_overtime': case 'soft_plates': {
      const d = r1(sum(rs.map((r) => r.duration)) / n);
      const dp = prev.length ? r1(sum(prev.map((r) => r.duration)) / prev.length) : null;
      text = `battles lasted ${d} s on average${dp !== null ? ` (previous round: ${dp} s)` : ''}.`;
      break;
    }
    case 'no_camping': {
      const w = sum(rs.map((r) => r.highlights.filter((h) => /passivity|camping/i.test(h.text)).length));
      const wp = sum(prev.map((r) => r.highlights.filter((h) => /passivity|camping/i.test(h.text)).length));
      text = `${w} passivity/camping warnings in ${n} battles${prev.length ? ` (previous round: ${wp})` : ''}.`;
      break;
    }
    default: text = 'in force this round; its effect is not measured from battle results.';
  }
  return { title: m.title, text: `${m.title}: ${text}` };
}
