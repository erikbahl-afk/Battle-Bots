// Deals: conditional payments and pacts attached to pre-battle messages, settled after the battle.
// Pure functions over a BattleResult and the replay's hit events, so they can be tested on synthetic data.
import { describePartOffer, partRecipientEscrow, partSenderEscrow } from './trades';
import { describeWager } from './wager';
import type { BattleResult, DealOffer, DealRecord, ReplayEvent, TeamId } from '../shared/types';
import type { SeasonState } from './state';

export interface HitLite {
  t: number;
  from: TeamId | null;
  to: TeamId;
  dmg: number;
}

export function hitsFromEvents(events: ReplayEvent[]): HitLite[] {
  const out: HitLite[] = [];
  for (const e of events) if (e.e === 'hit' && e.from && e.from !== e.to) out.push({ t: e.t, from: e.from, to: e.to, dmg: e.dmg });
  return out;
}

/**
 * Time of the elimination that leaves fewer than `minBots` bots (Infinity if that never happens).
 * Hits up to and including this moment count as "while minBots or more bots remain".
 */
export function crowdEndTime(result: BattleResult, minBots: number): number {
  const n = result.placements.length;
  const elims = result.eliminations.filter((e) => e.cause !== 'survived').map((e) => e.t).sort((a, b) => a - b);
  const idx = n - minBots; // 0-based index of the elimination that leaves minBots − 1 bots
  return idx >= 0 && idx < elims.length ? elims[idx] : Infinity;
}

/**
 * Cumulative damage from `a` to `b` over time, as a step list [{t, cum}], restricted to t <= tEnd.
 * Hit events miss damage-over-time (burn) and some hazard credit, so the series is scaled up (at most ×1.5) towards
 * the authoritative result.damage total for the pair.
 */
export function pairSeries(result: BattleResult, hits: HitLite[], a: TeamId, b: TeamId, tEnd: number): { t: number; cum: number }[] {
  const pair = hits.filter((h) => h.from === a && h.to === b).sort((x, y) => x.t - y.t);
  const evTotal = pair.reduce((s, h) => s + h.dmg, 0);
  const matrix = result.damage[a]?.[b] ?? 0;
  // Capped: the missing part is burn damage-over-time, which follows the hits closely; never let it dominate.
  const scale = evTotal > 0 && matrix > evTotal ? Math.min(1.5, matrix / evTotal) : 1;
  const out: { t: number; cum: number }[] = [];
  let cum = 0;
  for (const h of pair) {
    if (h.t > tEnd) break;
    cum += h.dmg * scale;
    out.push({ t: h.t, cum });
  }
  if (evTotal === 0 && matrix > 0 && tEnd === Infinity) out.push({ t: result.duration, cum: matrix });
  return out;
}

/**
 * Season 2: pacts and spares count only AIMED damage (`result.aimed[a][b]`: damage a dealt to b while b was a's chosen
 * target, 3+ bots alive). Area damage and scrum collisions do not count. When the engine reports `aimed`, the pair's
 * time series (used for "who struck first") is scaled down to the aimed total; without it, total damage is used.
 */
export function aimedSeries(result: BattleResult, hits: HitLite[], a: TeamId, b: TeamId, tEnd: number): { series: { t: number; cum: number }[]; total: number; aimed: boolean } {
  const s = pairSeries(result, hits, a, b, tEnd);
  const total = s.length ? s[s.length - 1].cum : 0;
  const am = result.aimed?.[a]?.[b];
  if (am === undefined || result.aimed === undefined) return { series: s, total, aimed: false };
  if (total <= 0) return { series: am > 0 ? [{ t: Math.min(tEnd, result.duration), cum: am }] : [], total: am, aimed: true };
  const k = Math.min(1, am / total);
  return { series: s.map((p) => ({ t: p.t, cum: p.cum * k })), total: am, aimed: true };
}

/** First time the series passes `tol` (Infinity if never). */
function crossTime(series: { t: number; cum: number }[], tol: number): number {
  for (const p of series) if (p.cum > tol) return p.t;
  return Infinity;
}

export interface SettleOpts {
  tolerance: number;
  minBots: number;
  /** Share of a forfeited pact bond paid to the victim; the rest is a league fine (default 1). */
  pactVictimShare?: number;
  /** Pro-rate spare payments by the share of the sparing window the recipient was in the fight (default off). */
  spareProRata?: boolean;
  /** "Hit them" payments pay in proportion to damage dealt below the agreed `min` (rest refunded); default off. */
  damageProRata?: boolean;
}

/**
 * Settle one accepted deal. Returns the record with outcome/transfer/note filled in.
 * Money direction: payment → from sender to recipient when paid; pact → betrayer's bond to the victim.
 */
export function settleDeal(rec: DealRecord, result: BattleResult, hits: HitLite[], opts: SettleOpts): DealRecord {
  const out: DealRecord = { ...rec };
  if (rec.status !== 'accepted') return out;
  const { from, to, offer } = rec;
  const tEnd = crowdEndTime(result, opts.minBots);
  const amt = offer.amount;
  if (offer.kind === 'payment') {
    const c = offer.condition ?? { type: 'spare' as const };
    let ok = false;
    let why = '';
    if (c.type === 'spare') {
      const s = aimedSeries(result, hits, to, from, tEnd);
      const dealt = s.total;
      ok = dealt <= opts.tolerance;
      why = `${to} dealt ${Math.round(dealt)} ${s.aimed ? 'aimed ' : ''}damage to ${from} while ${opts.minBots}+ bots remained (limit ${opts.tolerance})`;
      if (ok && opts.spareProRata) {
        // A recipient that is knocked out early has spared nobody for long: pay only for the share of the window
        // (until the sender is out or fewer than minBots remain) it was still in the fight.
        const outAt = (t: TeamId) => { const e = result.eliminations.find((x) => x.team === t); return !e || e.cause === 'survived' ? result.duration : e.t; };
        const win = Math.min(tEnd, outAt(from), result.duration);
        const share = win > 0 ? Math.min(1, outAt(to) / win) : 1;
        if (share < 1) {
          const part = Math.round(amt * share);
          out.outcome = part > 0 ? 'paid' : 'refunded';
          out.transfer = part > 0 ? { from, to, amount: part } : null;
          out.note = `${from} pays ${to} ${part} of ${amt} cr: ${why}, but ${to} was in the fight for only ${Math.round(share * 100)}% of that time.`;
          return out;
        }
      }
    } else if (c.type === 'damage') {
      const dealt = result.damage[to]?.[c.target] ?? 0;
      ok = dealt >= c.min;
      why = `${to} dealt ${Math.round(dealt)} damage to ${c.target} (needed ${c.min})`;
      if (!ok && opts.damageProRata && dealt > 0) {
        // Paid in proportion to the damage dealt; the rest of the escrow goes back to the sender.
        const part = Math.floor((amt * dealt) / c.min);
        out.outcome = part > 0 ? 'paid' : 'refunded';
        out.transfer = part > 0 ? { from, to, amount: part } : null;
        out.note = `${from} pays ${to} ${part} of ${amt} cr: ${why}, paid pro rata; ${amt - part} cr back to ${from}.`;
        return out;
      }
    } else if (c.type === 'kill') {
      const el = result.eliminations.find((e) => e.team === c.target);
      ok = !!el && el.cause !== 'survived' && el.by === to;
      why = el && el.cause !== 'survived' ? `${c.target} was finished by ${el.by ?? 'nobody'}` : `${c.target} survived`;
    }
    out.outcome = ok ? 'paid' : 'refunded';
    out.transfer = ok ? { from, to, amount: amt } : null;
    out.note = ok ? `${from} pays ${to} ${amt} cr: ${why}.` : `${from} keeps its ${amt} cr: ${why}.`;
    return out;
  }
  // pact
  const ab = crossTime(aimedSeries(result, hits, from, to, tEnd).series, opts.tolerance);
  const ba = crossTime(aimedSeries(result, hits, to, from, tEnd).series, opts.tolerance);
  if (ab === Infinity && ba === Infinity) {
    out.outcome = 'honored';
    out.transfer = null;
    out.note = `${from} and ${to} kept their pact; both ${amt} cr bonds returned.`;
    return out;
  }
  const betrayer = ab <= ba ? from : to;
  const victim = betrayer === from ? to : from;
  const t = Math.min(ab, ba);
  out.outcome = 'broken';
  out.brokenBy = betrayer;
  // The betrayer always forfeits the whole bond; the victim gets `pactVictimShare` of it and the league fines the rest
  // (red team: otherwise a deliberate "betrayal" is a free gift between colluding teams).
  const share = Math.max(0, Math.min(1, opts.pactVictimShare ?? 1));
  const toVictim = Math.round(amt * share);
  const fine = amt - toVictim;
  out.transfer = toVictim > 0 ? { from: betrayer, to: victim, amount: toVictim } : null;
  if (fine > 0) out.fine = fine;
  out.note = `${betrayer} broke the pact with ${victim} at ${Math.round(t)} s and forfeits its ${amt} cr bond${fine > 0 ? ` (${toVictim} cr to ${victim}, ${fine} cr league fine)` : ''}.`;
  return out;
}

/** Credits a team must reserve for an offer it sends (payment amount or pact bond). */
export function senderEscrow(offer: DealOffer): number {
  if (offer.kind === 'trade' || offer.kind === 'loan') return partSenderEscrow(offer);
  return Math.max(0, Math.round(offer.amount));
}

/** Credits the recipient must cover to accept (pact bond only). */
export function recipientEscrow(offer: DealOffer): number {
  if (offer.kind === 'trade' || offer.kind === 'loan') return partRecipientEscrow(offer);
  return offer.kind === 'pact' || offer.kind === 'wager' ? Math.max(0, Math.round(offer.amount)) : 0;
}

export function describeOffer(offer: DealOffer): string {
  if (offer.kind === 'trade' || offer.kind === 'loan') return describePartOffer(offer);
  if (offer.kind === 'wager') return describeWager(offer);
  if (offer.kind === 'pact') return `pact, ${offer.amount} cr bond each`;
  const c = offer.condition ?? { type: 'spare' };
  if (c.type === 'spare') return `${offer.amount} cr if you spare me`;
  if (c.type === 'damage') return `${offer.amount} cr for ${c.min}+ damage to ${c.target}`;
  if (c.type === 'vote') return `${offer.amount} cr for a vote for motion ${c.motion}`;
  return `${offer.amount} cr for finishing ${c.target}`;
}

/**
 * Pact cap (config `pacts.maxRivals`): accepted pacts are admitted largest bond first (ties: deal order) while both
 * parties have room; two pacts between the same pair count as one rival. Returns the pacts that do not fit, with why.
 */
export function pactCap(state: SeasonState, accepted: DealRecord[]): Map<DealRecord, string> {
  const out = new Map<DealRecord, string>();
  const max = state.config.pacts?.maxRivals;
  if (max === undefined) return out;
  const rivals: Partial<Record<TeamId, Set<TeamId>>> = {};
  const pacts = accepted.filter((d) => d.offer.kind === 'pact').map((d, i) => ({ d, i })).sort((a, b) => b.d.offer.amount - a.d.offer.amount || a.i - b.i);
  for (const { d } of pacts) {
    const a = (rivals[d.from] ??= new Set());
    const b = (rivals[d.to] ??= new Set());
    const full = [d.from, d.to].find((t) => { const r = t === d.from ? a : b; const other = t === d.from ? d.to : d.from; return !r.has(other) && r.size >= max; });
    if (full) { out.set(d, `${full} already holds ${max === 2 ? 'two' : max} pacts with larger bonds this battle`); continue; }
    a.add(d.to); b.add(d.from);
  }
  return out;
}

/**
 * Contract cap (config `contracts.maxPerTarget`): among accepted damage/kill payments on the same target, the largest
 * amounts stand (ties: deal order); the rest are returned with why. Other payments and pacts are not affected.
 */
export function contractCap(state: SeasonState, accepted: DealRecord[]): Map<DealRecord, string> {
  const out = new Map<DealRecord, string>();
  const max = state.config.contracts?.maxPerTarget;
  if (max === undefined) return out;
  const n: Partial<Record<TeamId, number>> = {};
  const hits = accepted.map((d, i) => ({ d, i })).filter(({ d }) => d.offer.kind === 'payment' && (d.offer.condition?.type === 'damage' || d.offer.condition?.type === 'kill'))
    .sort((a, b) => b.d.offer.amount - a.d.offer.amount || a.i - b.i);
  for (const { d } of hits) {
    const target = (d.offer.condition as { target: TeamId }).target;
    if ((n[target] ?? 0) >= max) { out.set(d, `${max === 2 ? 'two' : max} contracts already target ${target} this battle`); continue; }
    n[target] = (n[target] ?? 0) + 1;
  }
  return out;
}
