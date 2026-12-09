import type { BattleRules, Elimination, PointsBreakdown, TeamId } from '../shared/types';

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
): Record<TeamId, PointsBreakdown> {
  const out = {} as Record<TeamId, PointsBreakdown>;
  for (const t of placements) out[t] = { placement: 0, kills: 0, damage: 0, bounty: 0, total: 0 };
  placements.forEach((t, i) => { out[t].placement = rules.placement[i] ?? 0; });
  for (const e of eliminations) {
    if (e.cause === 'survived' || !e.by || e.by === e.team || !out[e.by]) continue;
    out[e.by].kills += rules.killPoints;
    const rank = ranks[e.team];
    if (rank && rules.bounty[rank - 1]) out[e.by].bounty += rules.bounty[rank - 1];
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
  for (const t of placements) {
    const p = out[t];
    p.placement = r2(p.placement * rules.multiplier);
    p.kills = r2(p.kills * rules.multiplier);
    p.damage = r2(p.damage * rules.multiplier);
    p.bounty = r2(p.bounty * rules.multiplier);
    p.total = r2(p.placement + p.kills + p.damage + p.bounty);
  }
  return out;
}
