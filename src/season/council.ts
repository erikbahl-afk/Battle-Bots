// League council: each round r < rounds the league tables two motions (rule changes for round r+1's battles). Teams
// lobby during round r (messages, `vote` payments), vote `council: "A" | "B"` in the round r+1 workshop, majority wins,
// ties go to the lowest-ranked team that voted. The winning motion is in force for every battle of round r+1.
// Motions change how a round is played for everybody; none names a team or hands it points or money.
import { CATALOG } from '../data/catalog';
import { TEAMS } from '../shared/teams';
import { TEAM_IDS } from '../shared/types';
import type { ArenaDef, BattleRules, CouncilMotion, CouncilRules, CouncilVote, DealCondition, DealRecord, TeamId } from '../shared/types';
import { phaseRng, rankMap } from './state';
import type { SeasonState } from './state';

export type Side = 'A' | 'B';

export interface MotionDef extends CouncilMotion {
  /** Battle scoring change (BattleRules). */
  rules?: (r: BattleRules) => BattleRules;
  /** Engine overrides (BattleConfig.council, see src/engine/CONTRACT.md). */
  engine?: (arena: ArenaDef | null) => CouncilRules;
  /** Season effects. */
  pitMult?: number;
  swapFree?: boolean;
  /** Paid with the round payout to the two lowest-ranked teams at round start (config council.solidarity). */
  solidarity?: boolean;
}

/**
 * Ballots are opposed pairs: two rule changes that favour different styles or table positions, so the vote splits.
 * Lean pit (worse for everyone) stays in MOTIONS for seasons that already tabled it but is not drawn.
 */
export const PAIRS: [string, string][] = [
  ['headhunter', 'grinder'], ['hazard_surge', 'no_camping'], ['early_overtime', 'soft_plates'], ['bounty_hunt', 'solidarity'], ['first_blood', 'open_garage'],
  ['assist_split', 'opening_bell'],
];

export const MOTIONS: MotionDef[] = [
  { id: 'bounty_hunt', title: 'Bounty hunt', scope: 'battle', text: 'The bounty for finishing the standings leader is tripled, which helps the teams chasing the leader.', engine: () => ({ leaderBounty: 3 }) },
  { id: 'hazard_surge', title: 'Hazard surge', scope: 'battle', text: 'Arena hazards (pits aside) deal double damage, which favours heavy, pushing bots over light ones.', engine: () => ({ hazardScale: 2 }) },
  {
    id: 'early_overtime', title: 'Early overtime', scope: 'battle', text: 'Sudden death starts 20 seconds earlier, which favours durable bots with a big hull.',
    engine: (a) => ({ suddenDeathStart: Math.max(40, (a?.suddenDeath.start ?? 75) - 20) }),
  },
  { id: 'first_blood', title: 'First blood premium', scope: 'battle', text: 'The first knockout of each battle is worth 4 bonus points instead of 2, which favours fast knockout bots.', engine: () => ({ firstBlood: 4 }) },
  { id: 'soft_plates', title: 'Soft plates', scope: 'battle', text: 'Armour plates wear twice as fast, which favours hard hitters over heavily armoured bots.', engine: () => ({ plateWear: 2 }) },
  { id: 'no_camping', title: 'No camping', scope: 'battle', text: 'The passivity clock starts after 8 seconds without dealing damage instead of 15, which punishes bots that hang back.', engine: () => ({ passiveGrace: 8 }) },
  { id: 'headhunter', title: 'Headhunter', scope: 'battle', text: 'Every finishing blow is worth double points, which favours teams that score knockouts over teams that spread damage.', rules: (r) => ({ ...r, killPoints: r.killPoints * 2 }) },
  { id: 'grinder', title: 'Grinder', scope: 'battle', text: 'The damage pool is doubled, which favours teams that deal steady damage over teams that land knockouts.', rules: (r) => ({ ...r, damagePool: r.damagePool * 2 }) },
  { id: 'assist_split', title: 'Assist split', scope: 'battle', text: 'Knockout points are split: half to the finisher, half to the bot that dealt the victim the most damage, which rewards the teams doing the work over late finishers.', engine: () => ({ assistSplit: 1 }) },
  { id: 'opening_bell', title: 'Opening bell', scope: 'battle', text: 'A 9-point opening-bell pool is split by damage dealt in the first 20 seconds, which rewards bots that fight from the start.', engine: () => ({ openingPool: 3 }) },
  { id: 'lean_pit', title: 'Lean pit', scope: 'season', text: 'Pit points per battle break are halved.', pitMult: 0.5 },
  { id: 'open_garage', title: 'Open garage', scope: 'season', text: 'Changing parts between battles costs no pit points, which favours teams with spare parts on the bench.', swapFree: true },
  { id: 'solidarity', title: 'Solidarity fund', scope: 'season', text: 'The two lowest-ranked teams at the start of the round each get a stipend bonus with the round payout, which helps the bottom of the table.', solidarity: true },
];

const BY_ID: Record<string, MotionDef> = Object.fromEntries(MOTIONS.map((m) => [m.id, m]));

export interface CouncilState {
  /** Motions tabled this round, voted in round `forRound`'s workshop. */
  tabled?: { forRound: number; A: string; B: string } | null;
  /** Motion in force for `round` (set at the count). */
  active?: { round: number; motion: string } | null;
  votes: CouncilVote[];
  /** Accepted `vote` payments waiting for the count (sender's escrow stays reserved). */
  pending: DealRecord[];
  /** Ballot of this round's workshop (last round's tabled motions). */
  votingOn?: { forRound: number; A: string; B: string } | null;
}

export function councilOn(state: SeasonState): boolean {
  return !!state.config.council?.enabled;
}

function cs(state: SeasonState): CouncilState {
  state.council ??= { tabled: null, active: null, votes: [], pending: [] };
  return state.council;
}

export function motionInfo(id: string): CouncilMotion {
  const m = BY_ID[id] ?? MOTIONS[0];
  return { id: m.id, title: m.title, text: textOf(m), scope: m.scope };
}

let solidarityCr = 200;
function sync(state: SeasonState): void { solidarityCr = state.config.council?.solidarity ?? solidarityCr; }
function textOf(m: MotionDef): string {
  return m.solidarity ? m.text.replace('a stipend bonus', `a ${solidarityCr} cr stipend bonus`) : m.text;
}

/** Round intro hook: table two motions for the next round (rounds 1..rounds−1). */
export function tableMotions(state: SeasonState): void {
  if (!councilOn(state)) return;
  const c = cs(state);
  solidarityCr = state.config.council!.solidarity;
  const r = state.cursor.round;
  c.tabled = null;
  if (r >= state.config.rounds) return;
  const allowed = state.config.council!.pool ?? MOTIONS.map((m) => m.id);
  const last = [c.votingOn?.A, c.votingOn?.B, ...(c.votes.slice(-1)[0] ? [c.votes.slice(-1)[0].motions.A.id, c.votes.slice(-1)[0].motions.B.id] : [])];
  let pairs = PAIRS.filter(([x, y]) => allowed.includes(x) && allowed.includes(y));
  if (pairs.length > 1) pairs = pairs.filter(([x, y]) => !last.includes(x) && !last.includes(y));
  const rng = phaseRng(state, `R${r}-council`);
  if (!pairs.length) return;
  const pair = [...rng.pick(pairs)];
  rng.shuffle(pair);
  c.tabled = { forRound: r + 1, A: pair[0], B: pair[1] };
}

/** Motions to vote on in this round's workshop (tabled last round), or null. */
export function ballot(state: SeasonState): { forRound: number; A: CouncilMotion; B: CouncilMotion } | null {
  sync(state);
  const v = state.council?.votingOn;
  if (!v || v.forRound !== state.cursor.round) return null;
  return { forRound: v.forRound, A: motionInfo(v.A), B: motionInfo(v.B) };
}

/** Motions being lobbied this round (voted next round), or null. */
export function lobbying(state: SeasonState): { forRound: number; A: CouncilMotion; B: CouncilMotion } | null {
  sync(state);
  const t = state.council?.tabled;
  if (!t || t.forRound !== state.cursor.round + 1) return null;
  return { forRound: t.forRound, A: motionInfo(t.A), B: motionInfo(t.B) };
}

/** Called at round intro before tabling: last round's tabled motions become this round's ballot. */
export function openBallot(state: SeasonState): void {
  if (!councilOn(state)) return;
  const c = cs(state);
  c.votingOn = c.tabled && c.tabled.forRound === state.cursor.round ? c.tabled : null;
  if (c.active && c.active.round !== state.cursor.round) c.active = null;
}

/** The motion in force for the current round, if any. */
export function activeMotion(state: SeasonState): MotionDef | null {
  const a = state.council?.active;
  if (!a || a.round !== state.cursor.round) return null;
  return BY_ID[a.motion] ?? null;
}

export function activeInfo(state: SeasonState): CouncilMotion | undefined {
  const m = activeMotion(state);
  if (!m) return undefined;
  solidarityCr = state.config.council?.solidarity ?? solidarityCr;
  return motionInfo(m.id);
}

/** Validate a workshop `council` vote; returns the vote or undefined (abstain), with warnings. */
export function checkVote(state: SeasonState, raw: unknown, warnings: string[]): Side | undefined {
  const b = ballot(state);
  if (!b) { if (raw !== undefined && raw !== null) warnings.push('council: there is no council vote this round; ignored'); return undefined; }
  if (raw === undefined || raw === null) { warnings.push('council: no vote cast (you abstain; "A" or "B" counts)'); return undefined; }
  if (raw === 'A' || raw === 'B') return raw;
  warnings.push(`council: vote must be "A" or "B"; you abstain`);
  return undefined;
}

/** Count the votes (workshop resolution) and settle vote payments. Returns the vote record (or null). */
export function countVotes(state: SeasonState, votes: Partial<Record<TeamId, Side>>): CouncilVote | null {
  const b = ballot(state);
  if (!b) return null;
  const c = cs(state);
  const tally = { A: 0, B: 0 };
  const cast: Partial<Record<TeamId, Side>> = {};
  for (const t of TEAM_IDS) { const v = votes[t]; if (v === 'A' || v === 'B') { cast[t] = v; tally[v]++; } }
  let result: Side = 'A';
  let how: CouncilVote['how'] = 'default';
  let tieBreaker: TeamId | undefined;
  if (tally.A !== tally.B) { result = tally.A > tally.B ? 'A' : 'B'; how = 'majority'; }
  else {
    const ranks = rankMap(state);
    const order = [...TEAM_IDS].sort((x, y) => ranks[y] - ranks[x]); // last place first
    const tb = order.find((t) => cast[t]);
    if (tb) { result = cast[tb]!; how = 'tiebreak'; tieBreaker = tb; }
  }
  c.active = { round: b.forRound, motion: result === 'A' ? c.votingOn!.A : c.votingOn!.B };
  const deals = settleVoteDeals(state, cast);
  const rec: CouncilVote = { round: b.forRound, motions: { A: b.A, B: b.B }, votes: cast, tally, result, how, ...(tieBreaker ? { tieBreaker } : {}), ...(deals.length ? { deals } : {}) };
  c.votes.push(rec);
  c.votingOn = null;
  return rec;
}

/** Settle the pending `vote` payments against the counted votes (escrow released; paid if the recipient voted as agreed). */
function settleVoteDeals(state: SeasonState, cast: Partial<Record<TeamId, Side>>): DealRecord[] {
  const c = cs(state);
  const out: DealRecord[] = [];
  for (const d of c.pending) {
    const cond = d.offer.condition as Extract<DealCondition, { type: 'vote' }>;
    const from = state.teams[d.from];
    const to = state.teams[d.to];
    from.reserved = Math.max(0, from.reserved - d.offer.amount);
    const ok = cast[d.to] === cond.motion;
    const rec: DealRecord = { ...d, outcome: ok ? 'paid' : 'refunded', transfer: ok ? { from: d.from, to: d.to, amount: d.offer.amount } : null };
    if (ok) {
      from.funds -= d.offer.amount; from.ledger.deals -= d.offer.amount;
      to.funds += d.offer.amount; to.ledger.deals += d.offer.amount;
    }
    rec.note = ok
      ? `${d.from} pays ${d.to} ${d.offer.amount} cr: ${d.to} voted ${cond.motion} at the council.`
      : `${d.from} keeps its ${d.offer.amount} cr: ${d.to} ${cast[d.to] ? `voted ${cast[d.to]}` : 'abstained'}, not ${cond.motion}.`;
    out.push(rec);
    state.dealLog.push(rec);
  }
  c.pending = [];
  return out;
}

/** Validate a `vote` payment condition (only while motions are being lobbied for next round). */
export function checkVoteCondition(state: SeasonState, c: Record<string, unknown>, warnings: string[]): DealCondition | null {
  if (!lobbying(state)) { warnings.push('message.deal.condition "vote": no council motions are being lobbied this round; deal dropped'); return null; }
  if (c.motion !== 'A' && c.motion !== 'B') { warnings.push('message.deal.condition.motion must be "A" or "B"; deal dropped'); return null; }
  return { type: 'vote', motion: c.motion };
}

export function isVoteDeal(d: DealRecord): boolean {
  return d.offer.kind === 'payment' && d.offer.condition?.type === 'vote';
}

/** Fight hook: an accepted vote payment is held (escrow stays reserved) until the count. */
export function deferVoteDeal(state: SeasonState, d: DealRecord): void {
  cs(state).pending.push({ ...d });
}

/** Up to two teams most likely to gain from a motion, from simple public facts. */
export function likelyGainers(state: SeasonState, motion: string): TeamId[] {
  const ranks = rankMap(state);
  const byRank = [...TEAM_IDS].sort((x, y) => ranks[x] - ranks[y]);
  const tot = (t: TeamId, k: 'kills' | 'dealt') => state.teams[t].results.reduce((a, r) => a + (r[k] ?? 0), 0);
  const top = (f: (t: TeamId) => number) => [...TEAM_IDS].sort((x, y) => f(y) - f(x) || ranks[x] - ranks[y]).slice(0, 2);
  const hull = (t: TeamId) => { const b = state.teams[t].lastBuild; return b ? ((CATALOG[b.chassis] as { hp?: number })?.hp ?? 0) : 0; };
  const armour = (t: TeamId) => { const b = state.teams[t].lastBuild; return b ? Object.values(b.armor ?? {}).filter(Boolean).length : 0; };
  const bench = (t: TeamId) => Object.values(state.teams[t].inventory).reduce((a, n) => a + n, 0);
  const share = (t: TeamId) => tot(t, 'kills') * 100 / Math.max(1, tot(t, 'dealt'));
  switch (motion) {
    case 'bounty_hunt': return byRank.slice(1, 3);
    case 'solidarity': return byRank.slice(-2);
    case 'headhunter': return top(share);
    case 'grinder': return top((t) => tot(t, 'dealt') - tot(t, 'kills') * 50);
    case 'first_blood': return top((t) => tot(t, 'kills'));
    case 'no_camping': return top((t) => tot(t, 'dealt'));
    case 'hazard_surge': case 'early_overtime': return top(hull);
    case 'soft_plates': return top((t) => -armour(t));
    case 'open_garage': return top(bench);
    default: return [];
  }
}

// ───────────── effects ─────────────

export function councilRules(state: SeasonState, r: BattleRules): BattleRules {
  const m = activeMotion(state);
  return m?.rules ? m.rules(r) : r;
}

export function councilEngine(state: SeasonState): CouncilRules | undefined {
  const m = activeMotion(state);
  return m?.engine ? m.engine(state.battle.arena) : undefined;
}

export function councilPitMult(state: SeasonState): number {
  return activeMotion(state)?.pitMult ?? 1;
}

export function councilSwapFree(state: SeasonState): boolean {
  return !!activeMotion(state)?.swapFree;
}

/** Round payout hook: solidarity bonus for the two lowest-ranked teams at round start. */
export function councilStipend(state: SeasonState, team: TeamId): number {
  const m = activeMotion(state);
  if (!m?.solidarity) return 0;
  const ranks = Object.keys(state.round.startRanks).length ? state.round.startRanks as Record<TeamId, number> : rankMap(state);
  const bottom = [...TEAM_IDS].sort((a, b) => (ranks[b] ?? 0) - (ranks[a] ?? 0)).slice(0, 2);
  return bottom.includes(team) ? state.config.council!.solidarity : 0;
}

// ───────────── briefing text ─────────────

const NAME = (t: TeamId) => `${TEAMS[t].country} (${t})`;

export function councilBriefing(state: SeasonState, team: TeamId, phase: 'workshop' | 'pit' | 'diplomacy'): string[] {
  if (!councilOn(state)) return [];
  const out: string[] = [];
  const b = phase === 'workshop' ? ballot(state) : null;
  const act = activeInfo(state);
  if (act && phase !== 'workshop') out.push('## League council', `In force for every battle of this round: **${act.title}** — ${act.text}`, '');
  if (b) {
    const ranks = rankMap(state);
    const last = [...TEAM_IDS].sort((x, y) => ranks[y] - ranks[x])[0];
    out.push('## League council vote (this workshop)', `Vote \`"council": "A"\` or \`"B"\`. The winning motion applies to **every battle of this round**. Majority of votes cast wins; a tie goes to the vote of the lowest-ranked team that voted (now ${NAME(last)}${last === team ? ', you' : ''}); nobody voting = A. Votes are revealed after the count; vote payments promised to you are paid only if you vote as agreed.`);
    out.push(`- **A — ${b.A.title}:** ${b.A.text}`, `- **B — ${b.B.title}:** ${b.B.text}`);
    out.push(`Likely to gain: A → ${likelyGainers(state, b.A.id).join(', ') || '—'}; B → ${likelyGainers(state, b.B.id).join(', ') || '—'} (from standings, knockouts and damage so far). Votes can be bought: a vote payment in a pit message is paid at the count only if the recipient voted as agreed.`, '');
  }
  const l = phase !== 'workshop' ? lobbying(state) : null;
  if (l) {
    out.push(phase === 'pit' ? '## League council: lobbying for next round' : '### League council: lobbying for next round');
    out.push(`Next round's workshop votes on one of these for round ${l.forRound}'s battles:`, `- **A — ${l.A.title}:** ${l.A.text}`, `- **B — ${l.B.title}:** ${l.B.text}`);
    if (phase === 'pit') out.push(`Lobby with your message, or buy a vote: \`{"kind": "payment", "amount": 150, "condition": {"type": "vote", "motion": "A"}}\` is escrowed now and paid when the votes are counted, only if the recipient voted A (refunded otherwise). Think about which motion hurts the leader's style or helps the teams chasing it.`);
    out.push('');
  }
  const past = state.council?.votes.slice(-1)[0];
  if (past && phase === 'workshop' && past.round === state.cursor.round - 1) {
    out.push(`Last council: ${past.motions[past.result].title} won ${past.tally.A}–${past.tally.B} (${Object.entries(past.votes).map(([t, v]) => `${t} ${v}`).join(', ') || 'no votes'}).`, '');
  }
  return out;
}

export function councilRulebook(state: SeasonState): string[] {
  if (!councilOn(state)) return [];
  solidarityCr = state.config.council!.solidarity;
  return [
    '## League council',
    `- At the start of each round except the last, the league tables two motions (A and B) for the next round's battles. Teams lobby during the round (messages, vote payments), every team votes \`"council": "A" | "B"\` in the next round's workshop decision, the majority of votes cast wins, a tie goes to the vote of the lowest-ranked team that voted, and the winner is in force for all battles of that round. Votes are public once counted.`,
    '- Vote payment: `{"kind": "payment", "amount": N, "condition": {"type": "vote", "motion": "A"}}`, escrowed when accepted and settled at the count (paid if the recipient voted as agreed, refunded otherwise).',
    '- Motion pool: ' + MOTIONS.map((m) => `**${m.title}** (${textOf(m)})`).join('; '),
    '',
  ];
}

export function describeVote(c: Extract<DealCondition, { type: 'vote' }>): string {
  return `for voting ${c.motion} at the next council`;
}

declare module './state' {
  interface SeasonState {
    /** League council (seasons with `council.enabled`). */
    council?: CouncilState;
  }
}

// ───────────── scripted managers ─────────────

const CATCH_UP = new Set(['bounty_hunt', 'solidarity', 'headhunter', 'first_blood', 'no_camping']);

/** A scripted team's preferred motion: teams chasing the leader prefer catch-up motions; the leader the others. */
export function scriptedPreference(state: SeasonState, team: TeamId, m: { A: CouncilMotion; B: CouncilMotion }): Side {
  const ga = likelyGainers(state, m.A.id).includes(team);
  const gb = likelyGainers(state, m.B.id).includes(team);
  if (ga !== gb) return ga ? 'A' : 'B';
  const leader = rankMap(state)[team] === 1;
  const score = (x: CouncilMotion) => (CATCH_UP.has(x.id) ? 1 : 0) * (leader ? -1 : 1);
  const a = score(m.A);
  const b = score(m.B);
  if (a !== b) return a > b ? 'A' : 'B';
  return (team.charCodeAt(0) + m.A.id.length + state.cursor.round) % 2 ? 'A' : 'B';
}

/** Scripted workshop vote: honour the biggest vote payment accepted, else vote the preference. */
export function scriptedVote(state: SeasonState, team: TeamId): Side | undefined {
  const b = ballot(state);
  if (!b) return undefined;
  const owed = (state.council?.pending ?? []).filter((d) => d.to === team);
  const by: Record<Side, number> = { A: 0, B: 0 };
  for (const d of owed) { const c = d.offer.condition as Extract<DealCondition, { type: 'vote' }>; by[c.motion] += d.offer.amount; }
  if (by.A || by.B) return by.A >= by.B ? 'A' : 'B';
  return scriptedPreference(state, team, b);
}
