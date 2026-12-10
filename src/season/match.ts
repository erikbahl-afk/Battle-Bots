// League match on deals (round 3): money spent on a deal is worth more than it costs, but only between teams that are
// not leading the standings, and at most `capPerBattle` credits of match per team per battle.
import type { DealRecord, TeamId } from '../shared/types';
import type { SeasonState } from './state';
import { TEAM_IDS } from '../shared/types';

/** Teams leading the standings right now (all teams tied on the top score); none before anybody has scored. */
export function standingsLeaders(state: SeasonState): TeamId[] {
  const top = Math.max(...TEAM_IDS.map((t) => state.teams[t].score));
  if (!(top > 0)) return [];
  return TEAM_IDS.filter((t) => state.teams[t].score === top);
}

/** Match a settled deal would earn per team (before the per-battle cap), given the leaders at the time of the offer. */
export function rawMatch(state: SeasonState, rec: DealRecord, leaders: TeamId[]): Partial<Record<TeamId, number>> {
  const m = state.config.deals.match;
  if (!m || rec.status !== 'accepted') return {};
  if (leaders.includes(rec.from) || leaders.includes(rec.to)) return {};
  if (rec.offer.kind === 'payment') {
    if (rec.outcome !== 'paid' || !rec.transfer) return {};
    return { [rec.transfer.to]: Math.floor(rec.transfer.amount * m.payment) };
  }
  if (rec.outcome !== 'honored') return {};
  const each = Math.floor(rec.offer.amount * m.pact);
  return { [rec.from]: each, [rec.to]: each };
}

/**
 * Apply the league match to one settled deal: credits funds, fills `match`/`matchTo` and extends the note.
 * `used` tracks match already received per team in this battle (for the cap).
 */
export function applyMatch(state: SeasonState, rec: DealRecord, leaders: TeamId[], used: Partial<Record<TeamId, number>>): DealRecord {
  const m = state.config.deals.match;
  if (!m) return rec;
  const raw = rawMatch(state, rec, leaders);
  const matchTo: Partial<Record<TeamId, number>> = {};
  let total = 0;
  for (const t of Object.keys(raw) as TeamId[]) {
    const give = Math.max(0, Math.min(raw[t] ?? 0, m.capPerBattle - (used[t] ?? 0)));
    if (give <= 0) continue;
    used[t] = (used[t] ?? 0) + give;
    matchTo[t] = give;
    total += give;
    state.teams[t].funds += give;
    state.teams[t].ledger.deals += give;
  }
  if (!total) return rec;
  const who = (Object.keys(matchTo) as TeamId[]).map((t) => `${t} +${matchTo[t]}`).join(', ');
  return { ...rec, match: total, matchTo, note: `${rec.note ?? ''} League match: ${who} cr.`.trim() };
}
