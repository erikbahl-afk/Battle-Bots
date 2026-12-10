// Economy sims: many scripted seasons without replays, one JSON line per season; then aggregate per economy mode.
//   season.ts sim --n 20 --from 1 --mode merit --raw tmp/merit-a.jsonl
//   season.ts sim --agg tmp/merit-a.jsonl,tmp/merit-b.jsonl,tmp/catchup-a.jsonl
import { appendFileSync, readFileSync } from 'node:fs';
import { CATALOG } from '../data/catalog';
import { TEAM_IDS } from '../shared/types';
import type { TeamId } from '../shared/types';
import type { SeasonConfig } from './config';
import { scriptedDecide } from './managers/scripted';
import { runSeason, slotIds } from './phases';
import { newState, standings } from './state';
import type { SeasonState } from './state';
import { topBuildCost } from './text';

export interface SimRecord {
  seed: number;
  mode: string;
  rounds: number;
  battles: number;
  upkeep: number;
  lotFraction: number;
  final: Record<string, number>;
  /** Ranks after each round. */
  ranks: Record<string, number>[];
  /** Funds after each round's payout. */
  funds: Record<string, number>[];
  income: Record<string, number>;
  partsSpend: Record<string, number>;
  upgradeSpend: Record<string, number>;
  /** Number of teams owning each tier-3 part at season end (parts owned by nobody omitted). */
  t3owners: Record<string, number>;
  deals: { offered: number; accepted: number; paid: number; broken: number; honored: number; volume: number; match?: number; matchMaxTeamBattle?: number };
  fallbacks: number;
  topKit: number;
  ms: number;
  /** Season totals per team from round payouts (newer records only). */
  pay?: { prize: Record<string, number>; clause: Record<string, number>; challenge: Record<string, number> };
  /** Sponsor clause hits per clause id, and battles × teams holding that clause. */
  clauseHits?: Record<string, { hits: number; chances: number }>;
  /** Team that hoarded (sim --hoarder). */
  hoarder?: string;
  /** Championship purse points per team. */
  purse?: Record<string, number>;
  /** Idle cash after each workshop from round 3 ÷ that round's income. */
  idle?: number[];
  /** Last-placed team's final bot list value ÷ the field's average round-1 bot. */
  lastBot?: number;
}

export function simulate(seed: number, cfg: SeasonConfig, topKit: number, hoarder?: TeamId): SimRecord {
  const t0 = Date.now();
  const state = newState(`sim${seed}`, seed, cfg, 'scripted');
  state.replays = false;
  const ranks: Record<string, number>[] = [];
  const funds: Record<string, number>[] = [];
  // --hoarder: one team buys nothing (the league issues its cheapest legal bot) and offers no deals, to test the purse.
  const decide = (st: SeasonState, t: TeamId): unknown => {
    const d = scriptedDecide(st, t) as Record<string, unknown> | undefined;
    if (t !== hoarder || !d) return d;
    if (st.cursor.phase === 'workshop') return { buy: [], sell: [], upgrades: [], statement: '', notes: '' };
    if (st.cursor.phase === 'pit') return { ...d, message: null };
    return d;
  };
  runSeason(state, decide, {
    log: (k) => {
      if (k.endsWith('-results')) {
        const st = standings(state);
        ranks.push(Object.fromEntries(st.map((r) => [r.team, r.rank])));
        funds.push(Object.fromEntries(TEAM_IDS.map((t) => [t, Math.round(state.teams[t].funds)])));
      }
    },
  });
  const rec = record(state, seed, ranks, funds, topKit, Date.now() - t0);
  if (hoarder) rec.hoarder = hoarder;
  rec.purse = Object.fromEntries((state.purse ?? []).map((p) => [p.team, p.points]));
  rec.idle = idleShares(state);
  rec.lastBot = lastBotValue(state);
  return rec;
}

/** Per round from 3: total cash left after the workshop ÷ that round's total income (all teams). */
function idleShares(state: SeasonState): number[] {
  const out: number[] = [];
  const ws = state.scenes.filter((s) => s.type === 'workshop') as Extract<SeasonState['scenes'][number], { type: 'workshop' }>[];
  const rr = state.scenes.filter((s) => s.type === 'round_results') as Extract<SeasonState['scenes'][number], { type: 'round_results' }>[];
  for (const w of ws) {
    if (w.round < 3) continue;
    const r = rr.find((x) => x.round === w.round);
    if (!r) continue;
    const idle = w.cards.reduce((a, c) => a + Math.max(0, c.fundsAfter), 0);
    const inc = TEAM_IDS.reduce((a, t) => a + Math.max(0, r.payouts[t].total - (r.payouts[t].deals ?? 0)), 0);
    out.push(inc > 0 ? idle / inc : 0);
  }
  return out;
}

/** Market value of the last-placed team's final bot ÷ the cheapest legal bot (≈1 = starter level). */
function lastBotValue(state: SeasonState): number {
  const st = standings(state);
  const last = state.teams[st[st.length - 1].team];
  const b = last.lastBuild;
  if (!b) return 0;
  const val = slotIds(b).reduce((a, id) => a + (CATALOG[id]?.cost ?? 0), 0);
  // baseline: the average round-1 bot of the field
  const pit = state.scenes.find((x) => x.type === 'pit') as Extract<SeasonState['scenes'][number], { type: 'pit' }> | undefined;
  const r1 = (pit?.cards ?? []).map((c) => (c.build ? slotIds(c.build).reduce((a, id) => a + (CATALOG[id]?.cost ?? 0), 0) : 0)).filter((x) => x > 0);
  const base = r1.length ? r1.reduce((a, x) => a + x, 0) / r1.length : 0;
  return base > 0 ? val / base : 0;
}

function record(state: SeasonState, seed: number, ranks: Record<string, number>[], funds: Record<string, number>[], topKit: number, ms: number): SimRecord {
  const by = <T>(f: (t: TeamId) => T) => Object.fromEntries(TEAM_IDS.map((t) => [t, f(t)])) as Record<string, T>;
  const t3owners: Record<string, number> = {};
  for (const id of Object.keys(CATALOG)) {
    if (CATALOG[id].tier !== 3) continue;
    const n = TEAM_IDS.filter((t) => (state.teams[t].inventory[id] ?? 0) > 0).length;
    if (n) t3owners[id] = n;
  }
  const d = state.dealLog;
  return {
    seed, mode: state.config.economy.mode, rounds: state.config.rounds, battles: state.config.battlesPerRound, upkeep: state.config.upkeepRate,
    lotFraction: state.config.auction.lotFraction,
    final: by((t) => state.teams[t].score), ranks, funds,
    income: by((t) => state.teams[t].ledger.income), partsSpend: by((t) => state.teams[t].ledger.parts), upgradeSpend: by((t) => state.teams[t].ledger.upgrades),
    t3owners,
    deals: {
      offered: d.length, accepted: d.filter((x) => x.status === 'accepted').length, paid: d.filter((x) => x.outcome === 'paid').length,
      broken: d.filter((x) => x.outcome === 'broken').length, honored: d.filter((x) => x.outcome === 'honored').length,
      volume: d.reduce((a, x) => a + (x.transfer?.amount ?? 0), 0),
      match: d.reduce((a, x) => a + (x.match ?? 0), 0),
      matchMaxTeamBattle: (() => { const per: Record<string, number> = {}; for (const x of d) for (const [t, v] of Object.entries(x.matchTo ?? {})) { const k = `${x.id.split('-')[0]}|${t}`; per[k] = (per[k] ?? 0) + (v ?? 0); } return Math.max(0, ...Object.values(per)); })(),
    },
    fallbacks: TEAM_IDS.reduce((a, t) => a + state.teams[t].fallbacks.length, 0), topKit, ms,
    pay: payTotals(state),
    clauseHits: clauseStats(state),
  };
}

function payTotals(state: SeasonState): NonNullable<SimRecord['pay']> {
  const z = () => Object.fromEntries(TEAM_IDS.map((t) => [t, 0])) as Record<string, number>;
  const out = { prize: z(), clause: z(), challenge: z() };
  for (const sc of state.scenes) {
    if (sc.type !== 'round_results') continue;
    for (const t of TEAM_IDS) {
      out.prize[t] += sc.payouts[t].prize;
      out.clause[t] += sc.payouts[t].clause ?? 0;
      out.challenge[t] += sc.payouts[t].bonus;
    }
  }
  return out;
}

function clauseStats(state: SeasonState): NonNullable<SimRecord['clauseHits']> {
  const out: Record<string, { hits: number; chances: number }> = {};
  const battles = state.scenes.filter((s) => s.type === 'battle_results');
  for (const p of state.draft?.picks ?? []) {
    const id = p.sponsor.clause?.id;
    if (!id) continue;
    out[id] ??= { hits: 0, chances: 0 };
    out[id].chances += battles.length;
    for (const b of battles) if (b.type === 'battle_results' && b.clauses?.some((c) => c.team === p.team)) out[id].hits++;
  }
  return out;
}

// ───────────── aggregation ─────────────

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };

function gini(xs: number[]): number {
  const s = [...xs].map((x) => Math.max(0, x)).sort((a, b) => a - b);
  const n = s.length;
  const tot = s.reduce((a, b) => a + b, 0);
  if (!tot) return 0;
  let acc = 0;
  s.forEach((x, i) => { acc += (2 * (i + 1) - n - 1) * x; });
  return acc / (n * tot);
}

function spearman(a: Record<string, number>, b: Record<string, number>): number {
  const n = TEAM_IDS.length;
  let d2 = 0;
  for (const t of TEAM_IDS) d2 += (a[t] - b[t]) ** 2;
  return 1 - (6 * d2) / (n * (n * n - 1));
}

export function aggregate(recs: SimRecord[]): string {
  const groups = new Map<string, SimRecord[]>();
  for (const r of recs) {
    const k = `${r.mode} upkeep=${r.upkeep} lots=${r.lotFraction} ${r.rounds}x${r.battles}${r.hoarder ? ` hoarder=${r.hoarder}` : ''}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  const out: string[] = [];
  for (const [k, rs] of groups) {
    const leaderOf = (rk: Record<string, number>) => TEAM_IDS.find((t) => rk[t] === 1)!;
    const spread = rs.map((r) => { const v = Object.values(r.final); return Math.max(...v) - Math.min(...v); });
    const ratio = rs.map((r) => { const v = Object.values(r.final); return Math.max(...v) / Math.max(1, Math.min(...v)); });
    const leadChanges = rs.map((r) => r.ranks.slice(1).filter((rk, i) => leaderOf(rk) !== leaderOf(r.ranks[i])).length);
    const r2won = rs.filter((r) => r.ranks.length >= 2 && leaderOf(r.ranks[1]) === leaderOf(r.ranks[r.ranks.length - 1])).length / rs.length;
    const corr = mean(rs.flatMap((r) => r.ranks.slice(1).map((rk, i) => spearman(r.ranks[i], rk))));
    const nR = Math.max(...rs.map((r) => r.funds.length));
    const giniByRound = Array.from({ length: nR }, (_, i) => mean(rs.filter((r) => r.funds[i]).map((r) => gini(Object.values(r.funds[i])))));
    const medSpendShare = rs.map((r) => median(Object.values(r.partsSpend)) / r.topKit);
    const t3max = rs.map((r) => Math.max(0, ...Object.values(r.t3owners)));
    const t3over2 = rs.map((r) => Object.values(r.t3owners).filter((n) => n > 2).length);
    const incomeRatio = rs.map((r) => {
      const fr = r.ranks[r.ranks.length - 1];
      const lead = TEAM_IDS.find((t) => fr[t] === 1)!;
      const last = TEAM_IDS.find((t) => fr[t] === TEAM_IDS.length)!;
      return r.income[lead] / Math.max(1, r.income[last]);
    });
    const richest = rs.map((r) => Math.max(...Object.values(r.funds[r.funds.length - 1])));
    const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : 'n/a');
    out.push(`## ${k}  (${rs.length} seasons, top kit ≈ ${rs[0].topKit} cr)`);
    out.push(`- final score spread (max−min): mean ${f2(mean(spread))}, median ${f2(median(spread))}; leader/last ratio median ${f2(median(ratio))}`);
    out.push(`- lead changes between rounds: mean ${f2(mean(leadChanges))}; round-2 leader wins the season: ${(r2won * 100).toFixed(0)}%`);
    out.push(`- round-to-round rank correlation (Spearman): ${f2(corr)}`);
    out.push(`- funds Gini after each round: ${giniByRound.map(f2).join(' / ')}; richest team's final funds median ${f2(median(richest))}`);
    out.push(`- scarcity: median team's lifetime parts spending = ${f2(mean(medSpendShare) * 100)}% of the top kit (target 55–65%)`);
    out.push(`- tier-3: max teams owning one tier-3 part: mean ${f2(mean(t3max))} (target ≤2); parts owned by >2 teams per season: mean ${f2(mean(t3over2))}`);
    if (rs.some((r) => r.idle?.length)) {
      const nr = Math.max(...rs.map((r) => r.idle?.length ?? 0));
      out.push(`- idle cash after workshop ÷ round income, rounds 3+: ${Array.from({ length: nr }, (_, i) => `${(mean(rs.map((r) => r.idle?.[i] ?? 0)) * 100).toFixed(0)}%`).join(' / ')} (target <15%)`);
      out.push(`- last place's final bot value ÷ average round-1 bot: median ${f2(median(rs.map((r) => r.lastBot ?? 0)))}, min ${f2(Math.min(...rs.map((r) => r.lastBot ?? 0)))}`);
    }
    out.push(`- lifetime income, final leader ÷ last: median ${f2(median(incomeRatio))}, mean ${f2(mean(incomeRatio))} (target ≤1.8 in merit)`);
    out.push(`- deals per season: offered ${f2(mean(rs.map((r) => r.deals.offered)))}, accepted ${f2(mean(rs.map((r) => r.deals.accepted)))}, paid ${f2(mean(rs.map((r) => r.deals.paid)))}, pacts honoured ${f2(mean(rs.map((r) => r.deals.honored)))}, broken ${f2(mean(rs.map((r) => r.deals.broken)))}, volume ${f2(mean(rs.map((r) => r.deals.volume)))} cr; league match ${f2(mean(rs.map((r) => r.deals.match ?? 0)))} cr per season (${f2(mean(rs.map((r) => r.deals.match ?? 0)) / 6)} per team), most one team got in one battle ${Math.max(0, ...rs.map((r) => r.deals.matchMaxTeamBattle ?? 0))} cr`);
    const withPay = rs.filter((r) => r.pay);
    if (withPay.length) {
      const per = (f: (r: SimRecord) => Record<string, number>) => mean(withPay.flatMap((r) => Object.values(f(r))));
      const maxClause = mean(withPay.map((r) => Math.max(...Object.values(r.pay!.clause))));
      out.push(`- payouts per team-season: prize ${f2(per((r) => r.pay!.prize))} cr, sponsor clauses ${f2(per((r) => r.pay!.clause))} cr (best team ${f2(maxClause)}), round challenge ${f2(per((r) => r.pay!.challenge))} cr`);
      const hits: Record<string, { hits: number; chances: number }> = {};
      for (const r of withPay) for (const [k, v] of Object.entries(r.clauseHits ?? {})) { hits[k] ??= { hits: 0, chances: 0 }; hits[k].hits += v.hits; hits[k].chances += v.chances; }
      if (Object.keys(hits).length) out.push(`- clause hit rate per battle: ${Object.entries(hits).map(([k, v]) => `${k} ${((v.hits / Math.max(1, v.chances)) * 100).toFixed(0)}%`).join(', ')}`);
    }
    if (rs.some((r) => r.purse && Object.keys(r.purse).length)) {
      out.push(`- championship purse points per team: mean ${f2(mean(rs.flatMap((r) => Object.values(r.purse ?? {}))))}, max ${f2(Math.max(...rs.flatMap((r) => Object.values(r.purse ?? {}))))}`);
      for (const t of TEAM_IDS) {
        const fin = rs.map((r) => r.final[t]);
        const rk = rs.map((r) => 1 + TEAM_IDS.filter((u) => r.final[u] > r.final[t]).length);
        out.push(`  - ${t}${rs[0].hoarder === t ? ' (HOARDER)' : ''}: final score mean ${f2(mean(fin))} (purse ${f2(mean(rs.map((r) => r.purse?.[t] ?? 0)))}), final rank mean ${f2(mean(rk))}`);
      }
    }
    out.push(`- fallbacks per season ${f2(mean(rs.map((r) => r.fallbacks)))}; ${f2(mean(rs.map((r) => r.ms)) / 1000)} s per season`);
    out.push('');
  }
  return out.join('\n');
}

export function cmdSim(o: { n: number; from: number; raw?: string; agg?: string; cfg: SeasonConfig; hoarder?: TeamId }): void {
  if (o.agg) {
    const recs: SimRecord[] = [];
    for (const f of o.agg.split(',')) for (const line of readFileSync(f, 'utf8').split('\n')) if (line.trim()) recs.push(JSON.parse(line));
    console.log(aggregate(recs));
    return;
  }
  const top = topBuildCost().cost;
  const recs: SimRecord[] = [];
  for (let i = 0; i < o.n; i++) {
    const r = simulate(o.from + i, o.cfg, top, o.hoarder);
    recs.push(r);
    if (o.raw) appendFileSync(o.raw, JSON.stringify(r) + '\n');
    process.stderr.write(`seed ${r.seed} done in ${(r.ms / 1000).toFixed(1)} s\n`);
  }
  if (!o.raw) console.log(aggregate(recs));
}
