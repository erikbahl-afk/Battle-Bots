// Broadcast flavour: sponsor challenges, awards, round news and templated commentary.
import { CATALOG } from '../data/catalog';
import { buildStats } from '../engine/index';
import type { Rng } from '../shared/rng';
import { TEAMS } from '../shared/teams';
import { TEAM_IDS } from '../shared/types';
import type { BattleResult, DealRecord, SponsorChallenge, TeamId } from '../shared/types';
import { describeOffer } from './deals';
import { standings } from './state';
import type { RoundState, SeasonState } from './state';

const name = (t: TeamId) => TEAMS[t].country;

// ───────────── sponsor challenges ─────────────

interface ChallengeDef {
  key: string;
  title: string;
  desc: string;
  /** Needs meaningful standings (not offered in round 1). */
  needsRanks?: boolean;
  /** Metric per team for the round; highest wins; ties → lower-ranked team; null/≤0 → no winner. */
  metric: (state: SeasonState) => Partial<Record<TeamId, number>>;
}

const sumOver = (state: SeasonState, f: (res: BattleResult, t: TeamId) => number) => {
  const out: Partial<Record<TeamId, number>> = {};
  for (const t of TEAM_IDS) out[t] = state.round.results.reduce((a, r) => a + f(r, t), 0);
  return out;
};
const killsOf = (res: BattleResult, t: TeamId) => res.eliminations.filter((e) => e.by === t && e.team !== t && e.cause !== 'survived').length;

export const CHALLENGES: ChallengeDef[] = [
  { key: 'most_damage', title: 'Demolition Derby', desc: 'Most damage dealt across the round.', metric: (s) => sumOver(s, (r, t) => r.stats[t].damageDealt) },
  { key: 'most_kills', title: 'Headhunter', desc: 'Most finishing blows across the round.', metric: (s) => sumOver(s, killsOf) },
  {
    key: 'first_blood', title: 'First Blood', desc: 'Land the first finishing blow of the round.', metric: (s) => {
      for (const r of s.round.results) {
        const first = r.eliminations.filter((e) => e.cause !== 'survived' && e.by).sort((a, b) => a.t - b.t)[0];
        if (first?.by) return { [first.by]: 1 } as Partial<Record<TeamId, number>>;
      }
      return {};
    },
  },
  { key: 'pit_kills', title: 'Into the Abyss', desc: 'Most bots sent into pits or hazards across the round.', metric: (s) => sumOver(s, (r, t) => r.stats[t].pitKills) },
  {
    key: 'giant_killer', title: 'Giant Killer', desc: 'Most finishing blows on teams ranked above you at the start of the round.', needsRanks: true,
    metric: (s) => sumOver(s, (r, t) => r.eliminations.filter((e) => e.by === t && e.cause !== 'survived' && (s.round.startRanks[e.team] ?? 9) < (s.round.startRanks[t] ?? 0)).length),
  },
  {
    key: 'underdog', title: 'Underdog Purse', desc: 'Best round score among the three lowest-ranked teams at the start of the round.', needsRanks: true,
    metric: (s) => {
      const out: Partial<Record<TeamId, number>> = {};
      for (const t of TEAM_IDS) if ((s.round.startRanks[t] ?? 0) > TEAM_IDS.length - 3) out[t] = s.round.results.reduce((a, r) => a + r.points[t].total, 0);
      return out;
    },
  },
  {
    key: 'word_is_bond', title: 'Word Is Bond', desc: 'Most different partners whose deal you honoured this round (pacts kept, payments earned), counting only deals put to the test: both bots in the fight with 3+ bots left for at least 15 s.', metric: (s) => {
      // Distinct partners and "at risk" only, so two teams cannot farm it by swapping token pacts.
      const partners: Partial<Record<TeamId, Set<TeamId>>> = {};
      const add = (t: TeamId, p: TeamId) => { (partners[t] ??= new Set()).add(p); };
      for (const d of s.round.deals) {
        if (d.outcome !== 'honored' && d.outcome !== 'paid') continue;
        const res = s.round.results.find((r) => d.id.startsWith(`${r.id}-`));
        if (!res || atRiskSeconds(res, d.from, d.to, s.config.deals.minBots) < 15) continue;
        if (d.outcome === 'honored') { add(d.from, d.to); add(d.to, d.from); }
        else add(d.to, d.from);
      }
      return Object.fromEntries(Object.entries(partners).map(([t, set]) => [t, set!.size])) as Partial<Record<TeamId, number>>;
    },
  },
  { key: 'survivor', title: 'Still Standing', desc: 'Most total time alive across the round.', metric: (s) => sumOver(s, (r, t) => r.stats[t].timeAlive) },
  {
    key: 'moneyball', title: 'Moneyball', desc: 'Most round points per 1000 cr of bot value (parts at list price).', metric: (s) => {
      const out: Partial<Record<TeamId, number>> = {};
      for (const t of TEAM_IDS) {
        const b = s.teams[t].lastBuild;
        if (!b) continue;
        const cost = buildStats(b).cost;
        out[t] = (s.round.results.reduce((a, r) => a + r.points[t].total, 0) * 1000) / Math.max(200, cost);
      }
      return out;
    },
  },
];

export function pickChallenge(state: SeasonState, rng: Rng): { key: string; challenge: SponsorChallenge } {
  const pool = CHALLENGES.filter((c) => !c.needsRanks || state.cursor.round > 1);
  const c = rng.pick(pool);
  return { key: c.key, challenge: { title: c.title, desc: c.desc, bonus: state.config.sponsor.bonus } };
}

export function judgeChallenge(state: SeasonState): TeamId | null {
  const def = CHALLENGES.find((c) => c.key === state.round.challengeKey);
  if (!def) return null;
  const m = def.metric(state);
  const ranks = state.round.startRanks;
  let best: TeamId | null = null;
  for (const t of TEAM_IDS) {
    const v = m[t];
    if (v === undefined || !(v > 0)) continue;
    if (!best || v > m[best]! + 1e-9 || (Math.abs(v - m[best]!) <= 1e-9 && (ranks[t] ?? 0) > (ranks[best] ?? 0))) best = t;
  }
  return best;
}

// ───────────── awards ─────────────

export type Award = { title: string; team: TeamId; text: string };

export function battleAwards(state: SeasonState, res: BattleResult, deals: DealRecord[]): Award[] {
  const out: Award[] = [];
  const win = res.placements[0];
  const survivors = res.eliminations.filter((e) => e.cause === 'survived');
  out.push({
    title: survivors.length === 1 ? 'Last Bot Standing' : 'Winner', team: win,
    text: survivors.length === 1 ? `${name(win)}'s ${state.teams[win].build?.name ?? 'bot'} outlasted everyone.` : `${name(win)} tops the table at the bell with the healthiest hull.`,
  });
  const by = (f: (t: TeamId) => number) => [...TEAM_IDS].sort((a, b) => f(b) - f(a))[0];
  const dmgTop = by((t) => res.stats[t].damageDealt);
  if (res.stats[dmgTop].damageDealt > 0) out.push({ title: 'Wrecking Crew', team: dmgTop, text: `Most damage dealt: ${Math.round(res.stats[dmgTop].damageDealt)}.` });
  const kills = (t: TeamId) => res.eliminations.filter((e) => e.by === t && e.team !== t && e.cause !== 'survived').length;
  const kTop = by(kills);
  if (kills(kTop) >= 2) out.push({ title: 'Executioner', team: kTop, text: `${kills(kTop)} finishing blows.` });
  for (const t of TEAM_IDS) if (res.stats[t].pitKills > 0) out.push({ title: 'Down the Hole', team: t, text: `Sent ${res.stats[t].pitKills} bot${res.stats[t].pitKills > 1 ? 's' : ''} into a pit or hazard.` });
  const ranks = res.eliminations.length ? state.round.startRanks : {};
  for (const e of res.eliminations) {
    if (!e.by || e.cause === 'survived') continue;
    const rv = ranks[e.team] ?? 0;
    const rk = ranks[e.by] ?? 0;
    if (rv && rk && rk - rv >= 3) out.push({ title: 'Giant Killer', team: e.by, text: `${name(e.by)} (rank ${rk}) finished ${name(e.team)} (rank ${rv}).` });
  }
  for (const d of deals) {
    if (d.outcome === 'broken' && d.brokenBy) out.push({ title: 'Backstab', team: d.brokenBy, text: d.note ?? `${name(d.brokenBy)} broke a pact.` });
    if (d.outcome === 'paid') out.push({ title: 'Cash on Delivery', team: d.to, text: d.note ?? `${name(d.to)} earned a payment.` });
  }
  for (const p of res.pacts) {
    if (p.outcome === 'betrayed' && p.by && !deals.some((d) => d.brokenBy === p.by)) out.push({ title: 'Truce Breaker', team: p.by, text: `${name(p.by)} struck first in its truce with ${name(p.by === p.a ? p.b : p.a)}.` });
  }
  const tank = by((t) => res.stats[t].damageTaken);
  if (res.eliminations.find((e) => e.team === tank)?.cause === 'survived') out.push({ title: 'Iron Will', team: tank, text: `Absorbed ${Math.round(res.stats[tank].damageTaken)} damage and still made the bell.` });
  const seen = new Set<string>();
  return out.filter((a) => { const k = `${a.title}:${a.team}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 8);
}

export function seasonAwards(state: SeasonState): Award[] {
  const st = standings(state);
  const out: Award[] = [{ title: 'Champions', team: st[0].team, text: `${name(st[0].team)} win Iron Summit with ${st[0].score} points.` }];
  const top = (f: (t: TeamId) => number) => [...TEAM_IDS].sort((a, b) => f(b) - f(a))[0];
  const k = top((t) => state.teams[t].kills);
  out.push({ title: 'Season Headhunter', team: k, text: `${state.teams[k].kills} finishing blows.` });
  const dealt = (t: TeamId) => state.teams[t].results.reduce((a, r) => a + r.dealt, 0);
  const d = top(dealt);
  out.push({ title: 'Season Wrecking Crew', team: d, text: `${Math.round(dealt(d))} damage dealt.` });
  const dl = top((t) => state.teams[t].ledger.deals);
  if (state.teams[dl].ledger.deals > 0) {
    // ledger.deals = every deal settlement (battle deals, league match, fines, plus deals settled outside battles such as
    // council vote payments and trades); the round payouts' `deals` field only carries the battle deals.
    const battle = state.scenes.reduce((a, sc) => a + (sc.type === 'round_results' ? sc.payouts[dl]?.deals ?? 0 : 0), 0);
    const total = Math.round(state.teams[dl].ledger.deals);
    const other = total - Math.round(battle);
    out.push({ title: 'Dealmaker', team: dl, text: `Net +${total} cr from deals${other ? ` (${Math.round(battle)} from battle deals, ${other > 0 ? '+' : ''}${other} from vote payments, trades and loans settled outside battles)` : ''}.` });
  }
  const rs = (t: TeamId) => state.teams[t].roundScores;
  if (rs(TEAM_IDS[0]).length >= 2) {
    const imp = top((t) => rs(t)[rs(t).length - 1] - rs(t)[0]);
    out.push({ title: 'Most Improved', team: imp, text: `From ${rs(imp)[0]} points in round 1 to ${rs(imp)[rs(imp).length - 1]} in the last round.` });
  }
  const betr = state.dealLog.filter((x) => x.outcome === 'broken' && x.brokenBy);
  if (betr.length) {
    const cnt: Partial<Record<TeamId, number>> = {};
    for (const x of betr) cnt[x.brokenBy!] = (cnt[x.brokenBy!] ?? 0) + 1;
    const b = top((t) => cnt[t] ?? 0);
    out.push({ title: 'Snake of the Season', team: b, text: `Broke ${cnt[b]} pact${cnt[b]! > 1 ? 's' : ''}.` });
  }
  return out;
}

// ───────────── news and commentary ─────────────

export function newsLines(state: SeasonState, prev: RoundState): string[] {
  const r = state.cursor.round;
  const out: string[] = [];
  const st = standings(state);
  if (r === 1) {
    out.push(`Six teams, ${state.config.economy.startFunds} credits each, empty garages. The first workshop opens now.`);
  } else {
    out.push(`${name(st[0].team)} lead on ${st[0].score} points; ${name(st[1].team)} trail by ${Math.round((st[0].score - st[1].score) * 10) / 10}.`);
    out.push(`${name(st[st.length - 1].team)} sit last on ${st[st.length - 1].score}.`);
    if (prev.challenge?.winner) out.push(`${name(prev.challenge.winner)} banked the ${prev.challenge.title} bonus last round.`);
    const broken = prev.deals.filter((d) => d.outcome === 'broken');
    for (const d of broken.slice(0, 2)) out.push(`Bad blood: ${name(d.brokenBy!)} broke a pact with ${name(d.brokenBy === d.from ? d.to : d.from)} and lost a ${d.offer.amount} cr bond.`);
    const paid = prev.deals.filter((d) => d.outcome === 'paid');
    if (paid.length) out.push(`${paid.length} paid contract${paid.length > 1 ? 's' : ''} last round, ${paid.reduce((a, d) => a + d.offer.amount, 0)} cr changed hands.`);
    const sold = prev.bought;
    const hot = Object.entries(sold).sort((a, b) => b[1] - a[1])[0];
    if (hot && hot[1] >= 2) out.push(`Hot item: ${CATALOG[hot[0]]?.name ?? hot[0]} (${hot[1]} sold last round); its price climbs.`);
  }
  for (const m of state.round.marketNotes.filter((n) => n.reason === 'flash sale' || n.reason === 'supply shortage').slice(0, 3)) {
    out.push(`${m.reason === 'flash sale' ? 'Flash sale' : 'Shortage'}: ${m.name} ${m.oldPrice} → ${m.newPrice} cr.`);
  }
  if (state.round.venuePicker) out.push(`Venue draft: last-placed ${name(state.round.venuePicker)} choose between ${state.round.venueOptions.join(' and ')}.`);
  const auction = state.round.lots.find((l) => l.showcase);
  if (auction) out.push(`Showcase auction: one ${auction.name}, reserve ${auction.reserve} cr.`);
  return out;
}

export function commentaryLines(state: SeasonState, res: BattleResult, deals: DealRecord[]): string[] {
  const out: string[] = [];
  const win = res.placements[0];
  const bot = (t: TeamId) => state.teams[t].build?.name ?? t;
  const first = res.eliminations.filter((e) => e.cause !== 'survived').sort((a, b) => a.t - b.t)[0];
  if (first) {
    const how: Record<string, string> = { ko: 'knocked out', pit: 'dropped into a pit', countout: 'counted out', sudden_death: 'swallowed by sudden death' };
    out.push(`First out: ${bot(first.team)} (${first.team}), ${how[first.cause] ?? first.cause} after ${Math.round(first.t)} s${first.by ? `, credit to ${first.by}` : ''}.`);
  }
  out.push(`${bot(win)} takes it for ${name(win)}${res.eliminations.find((e) => e.team === win)?.cause === 'survived' ? '' : ''} with ${res.points[win].total} points.`);
  for (const d of deals) if (d.note) out.push(d.note);
  for (const p of res.pacts.filter((x) => x.outcome === 'betrayed' && x.by).slice(0, 2)) out.push(`Truce broken: ${p.by} turned on ${p.by === p.a ? p.b : p.a} at ${Math.round(p.t ?? 0)} s.`);
  for (const t of TEAM_IDS) {
    const lost = res.stats[t].partsLost;
    if (lost.length >= 3) out.push(`${bot(t)} shed ${lost.length} parts: ${lost.slice(0, 3).join(', ')}${lost.length > 3 ? '…' : ''}.`);
  }
  void describeOffer;
  return out.slice(0, 8);
}

/** Seconds both teams were in the fight while minBots+ bots remained (how long a deal between them was at risk). */
export function atRiskSeconds(res: import('../shared/types').BattleResult, a: TeamId, b: TeamId, minBots: number): number {
  const outAt = (t: TeamId) => { const e = res.eliminations.find((x) => x.team === t); return !e || e.cause === 'survived' ? res.duration : e.t; };
  const order = res.eliminations.filter((e) => e.cause !== 'survived').sort((x, y) => x.t - y.t);
  const n = res.placements.length;
  const crowdIdx = n - minBots; // the elimination that leaves fewer than minBots
  const crowdEnd = crowdIdx >= 0 && order[crowdIdx] ? order[crowdIdx].t : res.duration;
  return Math.max(0, Math.min(crowdEnd, outAt(a), outAt(b)));
}
