// Deal explanations for briefings: what a deal can do for a team (pit) and what an incoming offer asks (diplomacy).
import { TEAMS } from '../shared/teams';
import { TEAM_IDS } from '../shared/types';
import type { DealOffer, TeamId } from '../shared/types';
import { available, dealBudget, dealCredit, standings } from './state';
import type { SeasonState } from './state';

const NAME = (t: TeamId) => `${TEAMS[t].country} (${t})`;

function limits(state: SeasonState) {
  const d = state.config.deals;
  return {
    min: Math.max(1, d.minAmount ?? 1),
    max: d.maxAmount,
    minDamage: Math.max(1, d.minDamage ?? 1),
    victimShare: Math.max(0, Math.min(1, d.pactVictimShare ?? 1)),
    proRata: !!d.spareProRata,
    tol: d.tolerance,
    minBots: d.minBots,
  };
}

const round10 = (x: number) => Math.round(x / 10) * 10;

/** Pit briefing block: three concrete deals priced against the team's free funds. */
export function dealIdeas(state: SeasonState, team: TeamId): string[] {
  const L = limits(state);
  const free = dealBudget(state, team);
  const st = standings(state);
  const me = st.find((r) => r.team === team)!;
  const leader = st.find((r) => r.team !== team)!.team;
  const neighbour = (st.find((r) => r.rank === me.rank + 1) ?? st.find((r) => r.rank === me.rank - 1))!.team;
  const last = state.lastResult;
  const hitter = last
    ? TEAM_IDS.filter((t) => t !== team).sort((a, b) => (last.damage[b]?.[team] ?? 0) - (last.damage[a]?.[team] ?? 0))[0]
    : st[st.length - 1].team === team ? st[st.length - 2].team : st[st.length - 1].team;
  const victim = TEAM_IDS.filter((t) => t !== team && t !== hitter && t !== leader)[0] ?? leader;
  const price = (f: number) => Math.min(L.max, Math.max(L.min, round10(free * f)));
  const out = ['### What a deal can do for you'];
  out.push(`**Deal budget this battle: cash ${available(state, team)} + league credit ${dealCredit(state, team)} = ${free} cr.**${dealCredit(state, team) ? ' The credit backs deal escrow only (never parts); if a deal you funded on credit pays out, the amount is taken from your round payout.' : ''} Deals carry ${L.min}–${L.max} cr${L.minDamage > 1 ? `; a damage contract needs \`min\` ≥ ${L.minDamage}` : ''}. The amount is escrowed now and **comes back to you if the condition fails** (or if the offer is declined), so an offer costs nothing unless it buys what you asked for.`);
  if (free < L.min) {
    out.push(`- Right now you cannot fund a deal (minimum ${L.min} cr). You can still send a plain message, or accept offers made to you: payments cost the recipient nothing.`, '');
    return out;
  }
  const a1 = price(0.15);
  const a2 = price(0.25);
  const a3 = price(0.12);
  out.push(`- **Buy safety** — \`{"kind": "payment", "amount": ${a1}, "condition": {"type": "spare"}}\` to ${NAME(hitter)}${last ? ' (who hit you hardest last battle)' : ''}: they collect ${a1} cr only if they deal you ≤ ${L.tol} damage while ${L.minBots}+ bots remain${L.proRata ? ', pro-rated if they are knocked out early' : ''}.`);
  out.push(`- **Hire a hitter** — \`{"kind": "payment", "amount": ${a2}, "condition": {"type": "damage", "target": "${leader}", "min": ${Math.max(L.minDamage, 150)}}}\` to ${NAME(victim)}: they collect ${a2} cr only if they deal ≥ ${Math.max(L.minDamage, 150)} damage to ${state.publicBattles.length ? `the leader-board rival ${leader}` : `a rival (${leader} here)`}. A \`kill\` condition pays only for the finishing blow.`);
  out.push(`- **Bond a pact** — \`{"kind": "pact", "amount": ${a3}}\` with ${NAME(neighbour)} (your standings neighbour): both escrow ${a3} cr; whoever first deals > ${L.tol} damage to the other while ${L.minBots}+ bots remain forfeits its bond${L.victimShare < 1 ? ` (${Math.round(L.victimShare * 100)}% to the victim, the rest is a league fine)` : ' to the victim'}; otherwise both come back.`);
  out.push('Pair any deal with a truce in your diplomacy tactics (`"onlyIfDeal": true` keeps it only if the deal is accepted). Money you spend to the last credit in the workshop cannot back a deal.', '');
  return out;
}

/** Diplomacy briefing: what an incoming offer asks of the team, what it earns and what it risks. */
export function incomingOffer(state: SeasonState, offer: DealOffer, from: TeamId, team: TeamId): string {
  const L = limits(state);
  const free = dealBudget(state, team);
  if (offer.kind === 'pact') {
    const toMe = Math.round(offer.amount * L.victimShare);
    const cant = offer.amount > free ? ` **Your deal budget is only ${free} cr (cash + league credit): accepting will be void.**` : '';
    return `PACT, ${offer.amount} cr bond each. **You must:** deal at most ${L.tol} damage to ${from} while ${L.minBots}+ bots remain (declare a truce with ${from} in your tactics). **You earn:** ${toMe} cr of ${from}'s bond if ${from} strikes first; otherwise your bond simply comes back. **You risk:** your ${offer.amount} cr bond (escrowed now from your deal budget: cash ${available(state, team)} + credit ${dealCredit(state, team)}) if you strike first, and the damage points you give up on ${from}.${cant}`;
  }
  const c = offer.condition ?? { type: 'spare' as const };
  if (c.type === 'spare') return `PAYMENT ${offer.amount} cr. **You must:** deal at most ${L.tol} damage to ${from} while ${L.minBots}+ bots remain. **You earn:** ${offer.amount} cr${L.proRata ? ' (pro-rated if you are knocked out early)' : ''}. **You risk:** no money (nothing is escrowed from you); only the damage points you give up on ${from}.`;
  if (c.type === 'damage') return `PAYMENT ${offer.amount} cr. **You must:** deal at least ${c.min} damage to ${c.target}. **You earn:** ${offer.amount} cr if you do. **You risk:** no money; ${c.target} may hit back, and ${from} gains from it.`;
  return `PAYMENT ${offer.amount} cr. **You must:** land the finishing blow on ${c.target}. **You earn:** ${offer.amount} cr if you do (plus the normal kill points). **You risk:** no money; chasing one target can cost you position.`;
}
