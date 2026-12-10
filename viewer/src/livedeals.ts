// Live deal tracking for the battle view: which agreements each team is under, progress measured from hit events,
// and the lower-third moments when a deal is fulfilled, voided or a pact is broken.
// Uses the season layer's own helpers (src/season/deals.ts) so the timing agrees with the settlement.
import { DEFAULT_CONFIG } from '../../src/season/config';
import { crowdEndTime, hitsFromEvents, pairSeries } from '../../src/season/deals';
import type { BattleResult, DealRecord, ReplayEvent, TeamId } from '../../src/shared/types';
import { esc } from './util';
import { icon } from './icons';

export interface DealRules { tolerance: number; minBots: number }
export const DEFAULT_DEAL_RULES: DealRules = { tolerance: DEFAULT_CONFIG.deals.tolerance, minBots: DEFAULT_CONFIG.deals.minBots };

export interface DealCallout { t: number; dur: number; kick: string; text: string; col: string }
type State = 'live' | 'done' | 'failed' | 'closed';

interface Tracked {
  rec: DealRecord;
  /** Cumulative series that drives the progress number (per side for pacts). */
  series: { t: number; cum: number }[];
  series2?: { t: number; cum: number }[];
  /** Moment the deal resolves (Infinity = only at the end), and how. */
  tRes: number;
  res: State;
  /** For pacts / spare deals: when the "3+ bots" window closes. */
  tEnd: number;
  target?: TeamId;
  goal?: number;
  betrayer?: TeamId;
}

const at = (s: { t: number; cum: number }[], t: number) => {
  let v = 0;
  for (const p of s) { if (p.t > t) break; v = p.cum; }
  return v;
};
const firstOver = (s: { t: number; cum: number }[], v: number, strict = true) => {
  for (const p of s) if (strict ? p.cum > v : p.cum >= v) return p.t;
  return Infinity;
};

export class DealTracker {
  readonly deals: Tracked[] = [];
  readonly callouts: DealCallout[] = [];
  /** Pairs under a deal pact (engine truce callouts for them are redundant). */
  readonly pactPairs = new Set<string>();
  /** Pact damage counts attacks aimed at the partner (when the season's records say so). */
  aimed = false;

  constructor(recs: DealRecord[], result: BattleResult, events: ReplayEvent[], private rules: DealRules, private color: (t: string) => string) {
    const hits = hitsFromEvents(events);
    const tEnd = crowdEndTime(result, rules.minBots);
    const dur = result.duration;
    const endT = (x: number) => (Number.isFinite(x) ? Math.min(x + 1.8, dur - 4) : dur - 4);
    const tol = rules.tolerance;
    this.aimed = recs.some((r) => /aimed/i.test(r.note ?? ''));
    for (const rec of recs) {
      if (rec.status !== 'accepted') continue;
      // trades, loans and vote-buying settle outside the battle: nothing to track live
      if (rec.offer.kind === 'trade' || rec.offer.kind === 'loan' || rec.offer.condition?.type === 'vote') continue;
      const { from, to, offer } = rec;
      const amt = offer.amount;
      if ((offer.kind as string) === 'wager') {
        // Wager (read by name): a stake on who outlasts whom, or who deals more damage; settles at the end or when one goes out.
        const on = (offer as unknown as { on?: string }).on === 'damage' ? 'damage' : 'outlast';
        const outAt = (x: TeamId) => { const e = result.eliminations.find((q) => q.team === x && q.cause !== 'survived'); return e ? e.t : Infinity; };
        const others = (x: TeamId) => result.placements.filter((y) => y !== x);
        const sumSeries = (x: TeamId) => {
          const parts = others(x).map((y) => pairSeries(result, hits, x, y, Infinity));
          const ts = [...new Set(parts.flatMap((s) => s.map((p) => p.t)))].sort((a, b) => a - b);
          return ts.map((t) => ({ t, cum: parts.reduce((acc, s) => acc + at(s, t), 0) }));
        };
        const tRes = on === 'outlast' ? Math.min(outAt(from), outAt(to)) : Infinity;
        const tr: Tracked = { rec, series: on === 'damage' ? sumSeries(from) : [], series2: on === 'damage' ? sumSeries(to) : [], tEnd: Infinity, tRes: Number.isFinite(tRes) ? tRes : endT(Infinity), res: 'done' };
        this.deals.push(tr);
        const win = rec.transfer?.to, lose = rec.transfer?.from;
        if (win && lose) this.callouts.push({ t: tr.tRes + 0.1, dur: 4, kick: 'WAGER WON', text: `${win} ${on === 'outlast' ? 'outlasts' : 'out-damages'} ${lose}: ${rec.transfer!.amount} cr`, col: '#f5b301' });
        continue;
      }
      if (offer.kind === 'pact') {
        this.pactPairs.add([from, to].sort().join('|'));
        const ab = pairSeries(result, hits, from, to, tEnd), ba = pairSeries(result, hits, to, from, tEnd);
        const tab = firstOver(ab, tol), tba = firstOver(ba, tol);
        let betrayer: TeamId | undefined = rec.outcome === 'broken' ? rec.brokenBy : rec.outcome === 'honored' ? undefined : Number.isFinite(Math.min(tab, tba)) ? (tab <= tba ? from : to) : undefined;
        const tb = betrayer === from ? tab : betrayer === to ? tba : Infinity;
        const tr: Tracked = { rec, series: ab, series2: ba, tEnd, tRes: betrayer ? tb : endT(tEnd), res: betrayer ? 'failed' : 'done', betrayer };
        this.deals.push(tr);
        if (betrayer && Number.isFinite(tb)) {
          const victim = betrayer === from ? to : from;
          this.callouts.push({ t: tb, dur: 4.6, kick: 'PACT BROKEN', text: `${betrayer} breaks its pact with ${victim} and forfeits its ${amt} cr bond`, col: '#ff3b30' });
        } else if (!betrayer) {
          this.callouts.push({ t: tr.tRes, dur: 4, kick: 'PACT KEPT', text: `${from} and ${to} kept the peace: both ${amt} cr bonds go back`, col: '#35d07f' });
        }
        continue;
      }
      const c = offer.condition ?? { type: 'spare' as const };
      if (c.type === 'spare') {
        const s = pairSeries(result, hits, to, from, tEnd);
        const tx = firstOver(s, tol);
        const ok = rec.outcome ? rec.outcome === 'paid' : !Number.isFinite(tx);
        const tr: Tracked = { rec, series: s, tEnd, tRes: ok ? endT(tEnd) : tx, res: ok ? 'done' : 'failed' };
        this.deals.push(tr);
        if (!ok && Number.isFinite(tx)) this.callouts.push({ t: tx, dur: 4.4, kick: 'PAYMENT OFF', text: `${to} hits ${from} despite being paid to spare it: ${from} keeps its ${amt} cr`, col: '#ff7a45' });
        else if (ok) this.callouts.push({ t: tr.tRes, dur: 4, kick: 'PAYMENT EARNED', text: `${to} spared ${from}: ${from} owes ${to} ${amt} cr`, col: '#35d07f' });
      } else if (c.type === 'damage') {
        const s = pairSeries(result, hits, to, c.target, Infinity);
        const total = result.damage?.[to]?.[c.target] ?? 0;
        const ok = rec.outcome ? rec.outcome === 'paid' : total >= c.min;
        let tx = firstOver(s, c.min, false);
        if (ok && !Number.isFinite(tx)) tx = dur - 4;
        const tr: Tracked = { rec, series: s, tEnd: Infinity, tRes: ok ? tx : Infinity, res: ok ? 'done' : 'failed', target: c.target, goal: c.min };
        this.deals.push(tr);
        if (ok) this.callouts.push({ t: tx, dur: 4.4, kick: 'PAYMENT EARNED', text: `${to} has dealt ${c.min} to ${c.target}: ${from} owes ${amt} cr`, col: '#35d07f' });
      } else if (c.type === 'kill') {
        const ko = events.find((e): e is Extract<ReplayEvent, { e: 'ko' }> => e.e === 'ko' && e.team === c.target);
        const ok = rec.outcome ? rec.outcome === 'paid' : !!ko && ko.by === to;
        const tr: Tracked = { rec, series: [], tEnd: Infinity, tRes: ko ? ko.t : Infinity, res: ok ? 'done' : 'failed', target: c.target };
        this.deals.push(tr);
        if (ko && ok) this.callouts.push({ t: ko.t + 0.05, dur: 4.4, kick: 'PAYMENT EARNED', text: `${to} finished ${c.target}: ${from} owes ${amt} cr`, col: '#35d07f' });
        else if (ko) this.callouts.push({ t: ko.t + 0.05, dur: 4.4, kick: 'PAYMENT VOID', text: `${c.target} fell to ${ko.by ?? 'the arena'}, not ${to}: ${from} keeps its ${amt} cr`, col: '#c9d1da' });
      }
    }
  }

  /** HUD lines for one team at time t. PAYMENT = money escrowed by the league for a condition; PACT = both sides post a bond. */
  lines(team: TeamId, t: number): string {
    const out: string[] = [];
    const tol = this.rules.tolerance;
    const col = (x: string) => `<b style="color:${esc(this.color(x))}">${esc(x)}</b>`;
    for (const d of this.deals) {
      const { from, to, offer } = d.rec;
      if (team !== from && team !== to) continue;
      const state: State = t >= d.tRes ? d.res : 'live';
      const amt = `${offer.amount} cr`;
      let txt = '', words = '', short = '', frac = -1, risk = false;
      const aimed = /aim/i.test(d.rec.note ?? '') || this.aimed;
      if ((offer.kind as string) === 'wager') {
        const other = team === from ? to : from;
        const on = (offer as unknown as { on?: string }).on === 'damage' ? 'damage' : 'outlast';
        txt = `${icon('wager', 'Wager')}${col(other)} · ${amt} · ${on === 'damage' ? icon('dmg', 'more damage') : icon('clock', 'outlast')}`;
        if (state === 'live') {
          if (on === 'damage') { const me = Math.round(at(team === from ? d.series : d.series2!, t)), them = Math.round(at(team === from ? d.series2! : d.series, t)); short = me > them ? 'AHEAD' : me < them ? 'BEHIND' : 'LEVEL'; words = `${me} vs ${them} dmg`; }
          else short = 'LIVE';
        } else {
          const w = d.rec.transfer?.to;
          short = !w ? 'PUSH' : w === team ? 'WON' : 'LOST';
          words = !w ? 'tie: stakes back' : w === team ? `+${d.rec.transfer!.amount} cr` : `−${d.rec.transfer!.amount} cr`;
        }
        const cls = state === 'live' ? '' : short === 'WON' ? 'ok' : short === 'LOST' ? 'bad' : '';
        out.push(`<div class="tp-deal wager ${cls}"><span class="dl-t">${txt}</span><em class="dl-n">BET ${short}</em>${words ? `<span class="dl-p">${words}</span>` : ''}</div>`);
        continue;
      }
      if (offer.kind === 'pact') {
        const other = team === from ? to : from;
        const mine = team === from ? d.series : d.series2!;
        const dealt = Math.round(at(mine, Math.min(t, d.tEnd)));
        txt = `${icon('handshake', 'Pact: both bonds held by the league')}${col(other)} · ${amt} bond`;
        if (state === 'failed') { short = d.betrayer === team ? 'BROKE IT' : 'BETRAYED'; words = d.betrayer === team ? `broke the pact: bond forfeited` : `${col(other)} broke the pact`; }
        else if (state === 'done' || t > d.tEnd) { short = 'kept'; words = 'kept: bonds go back'; }
        else { short = `${dealt}/${tol}`; words = aimed ? `aimed ${dealt} of ${tol} allowed at ${col(other)}` : `hit ${col(other)} ${dealt} of ${tol} allowed`; frac = dealt / tol; risk = true; }
      } else {
        const c = offer.condition ?? { type: 'spare' as const };
        if (c.type === 'spare') {
          const dealt = Math.round(at(d.series, Math.min(t, d.tEnd)));
          txt = `${icon('coin', 'Payment held by the league')}${team === from ? `→${col(to)}` : `←${col(from)}`} ${amt} · spare`;
          if (state === 'failed') { short = 'off'; words = `${col(to)} hit ${col(from)}: no payment`; }
          else if (state === 'done' || t > d.tEnd) { short = 'kept'; words = `${col(to)} kept off: paid`; }
          else { short = `${dealt}/${tol}`; words = `${col(to)} hit ${col(from)} ${dealt} of ${tol} allowed`; frac = dealt / tol; risk = true; }
        } else if (c.type === 'damage') {
          const dealt = Math.min(Math.round(at(d.series, t)), c.min);
          txt = `${icon('coin', 'Payment held by the league')}${team === to ? `←${col(from)}` : `→${col(to)}`} ${amt} · hit ${col(c.target)}`;
          if (state === 'done') { short = 'done'; words = `${col(to)} dealt the ${c.min}: paid`; }
          else { short = `${dealt}/${c.min}`; words = `${dealt} of ${c.min} dealt`; frac = dealt / c.min; }
        } else if (c.type === 'kill') {
          txt = `${icon('coin', 'Payment held by the league')}${team === to ? `←${col(from)}` : `→${col(to)}`} ${amt} · ${icon('skull', 'finish')}${col(c.target)}`;
          short = state === 'done' ? 'done' : state === 'failed' ? 'void' : '';
          words = state === 'done' ? `${col(to)} finished ${col(c.target)}: paid` : state === 'failed' ? `${col(c.target)} fell to someone else: no payment` : '';
        }
      }
      const cls = state === 'live' ? (risk && frac >= 0.5 ? 'warn' : '') : state === 'done' ? 'ok' : 'bad';
      const bar = frac >= 0 && state === 'live' ? `<i class="dl-bar"><i style="width:${Math.min(100, frac * 100).toFixed(0)}%"></i></i>` : '';
      out.push(`<div class="tp-deal ${offer.kind} ${cls}"><span class="dl-t">${txt}</span>${short ? `<em class="dl-n">${offer.kind === 'pact' ? 'PACT' : 'PAY'} ${short}</em>` : ''}${words ? `<span class="dl-p">${words}</span>` : ''}${bar}</div>`);
    }
    return out.join('');
  }
}
