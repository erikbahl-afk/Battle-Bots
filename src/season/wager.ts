// Grudge wager: a money-slot deal `{"kind": "wager", "amount": N, "on": "outlast" | "damage"}`. Both sides escrow N
// when it is accepted; after the battle the team that outlasted the other (eliminated later, or survived) or dealt
// more damage to the other takes both stakes; a tie refunds both. Zero-sum between the pair; no league match.
import { TEAMS } from '../shared/teams';
import type { BattleResult, DealOffer, DealRecord, TeamId } from '../shared/types';
import type { SeasonState } from './state';

export function isWager(d: { offer: DealOffer }): boolean {
  return d.offer.kind === 'wager';
}

/** Validate the wager fields (amount bounds and budget are checked by the caller like a payment). */
export function checkWagerOn(raw: Record<string, unknown>, warnings: string[]): 'outlast' | 'damage' | null {
  if (raw.on === 'outlast' || raw.on === 'damage') return raw.on;
  warnings.push('message.deal.on must be "outlast" or "damage" for a wager; deal dropped');
  return null;
}

/** Out time of a team in a battle (Infinity = survived; null = not in the battle). */
function outTime(res: BattleResult, t: TeamId): number | null {
  if (!res.placements.includes(t)) return null;
  const e = res.eliminations.find((x) => x.team === t);
  return e && e.cause !== 'survived' ? e.t : Infinity;
}

/** Settle an accepted wager after the battle: both escrows released, winner takes the loser's stake, tie refunds. */
export function settleWager(state: SeasonState, d: DealRecord, res: BattleResult): DealRecord {
  const n = Math.max(0, Math.round(d.offer.amount));
  const A = state.teams[d.from];
  const B = state.teams[d.to];
  A.reserved = Math.max(0, A.reserved - n);
  B.reserved = Math.max(0, B.reserved - n);
  const name = (t: TeamId) => TEAMS[t].country;
  let winner: TeamId | null = null;
  let why = '';
  if (d.offer.on === 'damage') {
    const a = res.damage[d.from]?.[d.to] ?? 0;
    const b = res.damage[d.to]?.[d.from] ?? 0;
    if (Math.round(a) !== Math.round(b)) winner = a > b ? d.from : d.to;
    why = `${name(d.from)} dealt ${Math.round(a)} damage to ${name(d.to)}, ${name(d.to)} dealt ${Math.round(b)} back`;
  } else {
    const a = outTime(res, d.from);
    const b = outTime(res, d.to);
    if (a !== null && b !== null && a !== b) winner = a > b ? d.from : d.to;
    const say = (t: TeamId, x: number | null) => (x === null ? `${name(t)} did not fight` : x === Infinity ? `${name(t)} survived` : `${name(t)} was out at ${Math.round(x)} s`);
    why = `${say(d.from, a)}, ${say(d.to, b)}`;
  }
  const out: DealRecord = { ...d };
  if (!winner || n === 0) {
    out.outcome = 'refunded';
    out.transfer = null;
    out.note = `Wager (${d.offer.on}) between ${name(d.from)} and ${name(d.to)} is a tie: ${why}. Both stakes of ${n} cr go back.`;
    return out;
  }
  const loser = winner === d.from ? d.to : d.from;
  state.teams[loser].funds -= n; state.teams[loser].ledger.deals -= n;
  state.teams[winner].funds += n; state.teams[winner].ledger.deals += n;
  out.outcome = 'paid';
  out.transfer = { from: loser, to: winner, amount: n };
  out.note = `${name(winner)} wins the ${d.offer.on} wager against ${name(loser)} and takes ${n} cr: ${why}.`;
  return out;
}

export function describeWager(o: DealOffer): string {
  return o.on === 'damage'
    ? `grudge wager, ${o.amount} cr each: whoever deals more damage to the other takes both stakes`
    : `grudge wager, ${o.amount} cr each: whoever outlasts the other takes both stakes`;
}

/** Diplomacy text for an incoming wager. */
export function explainWager(d: DealRecord): string {
  return `WAGER — ${d.from} bets ${d.offer.amount} cr against your ${d.offer.amount} cr that it will ${d.offer.on === 'damage' ? 'deal more damage to you than you deal to it' : 'outlast you (be eliminated later, or survive)'} in this battle. Accepting escrows your ${d.offer.amount} cr; the winner takes both stakes, a tie refunds both. No league match. Accept only if you expect to beat ${d.from} head to head.`;
}

export function wagerBriefing(): string[] {
  return [
    '- **Grudge wager** (money slot): `{"kind": "wager", "amount": 100, "on": "outlast"}` or `"on": "damage"`. Both sides escrow the stake when accepted; the team that outlasts the other (or deals it more damage) takes both, a tie refunds both, no league match. It pays when you think you beat one specific rival head to head.',
  ];
}
