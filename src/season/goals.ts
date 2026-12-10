// Sponsors v2 (round 3): each package = free signature part + one unique perk + one style goal.
// Perks come from src/data/perks.ts (engine stat mods, owned by the balance stream) plus league-level perks defined
// here. Goals reward aggression and moving around the board and are not tied to a part family.
import { PERKS } from '../data/perks';
import type { BattleResult, BotMods, TeamId } from '../shared/types';
import { TEAM_IDS } from '../shared/types';
import type { HitLite } from './deals';

export interface SponsorPerk {
  id: string;
  name: string;
  desc: string;
  mods: BotMods;
}

/** League-level perks (applied by the season layer, not the engine). */
export const SEASON_PERKS: SponsorPerk[] = [
  { id: 'pitcrew', name: 'Pit Crew Contract', desc: 'You get 30% more pit points before every battle (repairs and part swaps).', mods: {} },
];

/** Pit-point multiplier of the league-level perk. */
export const PITCREW_MULT = 1.3;

export function allPerks(): SponsorPerk[] {
  return [...PERKS.map((p) => ({ id: p.id, name: p.name, desc: p.desc, mods: { ...p.mods } })), ...SEASON_PERKS];
}

export interface GoalCtx {
  team: TeamId;
  result: BattleResult;
  /** Standings ranks before the battle (empty before anybody has scored). */
  ranksBefore: Partial<Record<TeamId, number>>;
  /** Hit events (empty when the battle was not recorded). */
  hits: HitLite[];
}

export interface GoalDef {
  id: string;
  /** Text after "… for each battle in which you …". */
  desc: string;
  /** Needs the replay's hit events. */
  needsHits?: boolean;
  met: (c: GoalCtx) => boolean;
}

const dealt = (r: BattleResult, t: TeamId) => r.stats[t]?.damageDealt ?? 0;
const finishes = (r: BattleResult, t: TeamId) => r.eliminations.filter((e) => e.by === t && e.team !== t && e.cause !== 'survived');

/** Credited first knockout: the engine's `firstBlood` when present, else the earliest credited elimination. */
export function firstKnockout(r: BattleResult): TeamId | null {
  if (r.firstBlood !== undefined) return r.firstBlood;
  const first = r.eliminations.filter((e) => e.cause !== 'survived' && e.by && e.by !== e.team).sort((a, b) => a.t - b.t)[0];
  return first?.by ?? null;
}

export const FAST_START_S = 20;
export const ROAMER_SHARE = 0.1;

export const GOALS: Record<string, GoalDef> = {
  first_ko: {
    id: 'first_ko', desc: 'land the first knockout of the battle',
    met: ({ team, result }) => firstKnockout(result) === team,
  },
  roamer: {
    id: 'roamer', desc: `drive the furthest of all bots that dealt at least ${Math.round(ROAMER_SHARE * 100)}% of the battle's damage`,
    met: ({ team, result }) => {
      const dist = result.distance;
      if (!dist) return false;
      const total = TEAM_IDS.reduce((a, t) => a + dealt(result, t), 0);
      const fighters = TEAM_IDS.filter((t) => total > 0 && dealt(result, t) >= ROAMER_SHARE * total);
      if (!fighters.includes(team)) return false;
      const best = Math.max(...fighters.map((t) => dist[t] ?? 0));
      return best > 0 && (dist[team] ?? 0) === best;
    },
  },
  spread: {
    id: 'spread', desc: 'deal at least 25 damage to each of 4 or more different rivals',
    met: ({ team, result }) => Object.entries(result.damage[team] ?? {}).filter(([t, v]) => t !== team && v >= 25).length >= 4,
  },
  ring_out: {
    id: 'ring_out', desc: 'finish a rival in a pit or by count-out',
    met: ({ team, result }) => finishes(result, team).some((e) => e.cause === 'pit' || e.cause === 'countout'),
  },
  final_two: {
    id: 'final_two', desc: 'finish in the top two',
    met: ({ team, result }) => { const i = result.placements.indexOf(team); return i >= 0 && i < 2; },
  },
  fast_start: {
    id: 'fast_start', desc: `deal the most damage of all bots in the first ${FAST_START_S} seconds`, needsHits: true,
    met: ({ team, hits }) => {
      const early: Partial<Record<TeamId, number>> = {};
      for (const h of hits) if (h.t <= FAST_START_S && h.from && h.from !== h.to) early[h.from] = (early[h.from] ?? 0) + h.dmg;
      const best = Math.max(0, ...Object.values(early).map((v) => v ?? 0));
      return best > 0 && (early[team] ?? 0) === best;
    },
  },
  giant_killer: {
    id: 'giant_killer', desc: 'finish a rival ranked above you in the standings',
    met: ({ team, result, ranksBefore }) => {
      const me = ranksBefore[team];
      return !!me && finishes(result, team).some((e) => (ranksBefore[e.team] ?? Infinity) < me);
    },
  },
  top_damage: {
    id: 'top_damage', desc: 'deal the most damage in the battle',
    met: ({ team, result }) => { const best = Math.max(...TEAM_IDS.map((t) => dealt(result, t))); return best > 0 && dealt(result, team) === best; },
  },
  double_ko: {
    id: 'double_ko', desc: 'land two or more finishing blows',
    met: ({ team, result }) => finishes(result, team).length >= 2,
  },
};
