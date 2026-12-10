import type { BattleRules, Elimination, PointsBreakdown, TeamId } from '../shared/types';
import { C } from './constants';

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Points for one battle.
 * placements: winner first. damage[attacker][victim]. ranks: season standing before the battle (1 = leader).
 */
export function scoreBattle(
  rules: BattleRules,
  placements: TeamId[],
  eliminations: Elimination[],
  damage: Record<string, Record<string, number>>,
  ranks: Partial<Record<TeamId, number>>,
  firstBlood: TeamId | null = null,
  council: { firstBlood?: number; leaderBounty?: number } = {},
): Record<TeamId, PointsBreakdown> {
  const out = {} as Record<TeamId, PointsBreakdown>;
  for (const t of placements) out[t] = { placement: 0, kills: 0, damage: 0, bounty: 0, first: 0, total: 0 };
  if (firstBlood && out[firstBlood]) out[firstBlood].first = council.firstBlood ?? C.FIRST_BLOOD;
  placements.forEach((t, i) => { out[t].placement = rules.placement[i] ?? 0; });
  for (const e of eliminations) {
    if (e.cause === 'survived' || !e.by || e.by === e.team || !out[e.by]) continue;
    const rank = ranks[e.team];
    const prize = rules.killPoints;
    const bounty = (rank && rules.bounty[rank - 1] ? rules.bounty[rank - 1] : 0) * (rank === 1 ? council.leaderBounty ?? 1 : 1);
    // take-out credit: the finisher gets KILL_FINISHER_SHARE, the rest is split by damage dealt to the victim
    let hurt = 0;
    for (const a of placements) if (a !== e.team) hurt += damage[a]?.[e.team] ?? 0;
    const fin = C.KILL_SPLIT && hurt > 0 ? C.KILL_FINISHER_SHARE : 1;
    out[e.by].kills += prize * fin;
    out[e.by].bounty += bounty * fin;
    if (fin < 1) for (const a of placements) {
      if (a === e.team) continue;
      const w = (1 - fin) * (damage[a]?.[e.team] ?? 0) / hurt;
      out[a].kills += prize * w;
      out[a].bounty += bounty * w;
    }
  }
  const dealt: Record<string, number> = {};
  let total = 0;
  for (const a of placements) {
    let s = 0;
    for (const v of placements) if (v !== a) s += damage[a]?.[v] ?? 0;
    dealt[a] = s;
    total += s;
  }
  if (total > 0) for (const a of placements) out[a].damage = (rules.damagePool * dealt[a]) / total;
  // activity gate: full placement points only for a bot that did its share of the fighting
  if (C.PLACE_GATE > 0 && total > 0) for (const a of placements) out[a].placement *= Math.min(1, dealt[a] / total / C.PLACE_GATE);
  for (const t of placements) {
    const p = out[t];
    p.placement = r2(p.placement * rules.multiplier);
    p.kills = r2(p.kills * rules.multiplier);
    p.damage = r2(p.damage * rules.multiplier);
    p.bounty = r2(p.bounty * rules.multiplier);
    p.first = r2((p.first ?? 0) * rules.multiplier);
    p.total = r2(p.placement + p.kills + p.damage + p.bounty + p.first);
  }
  return out;
}
