// Serializable season state (seasons/<id>/state.json) and small helpers over it.
import { CATALOG } from '../data/catalog';
import { Rng, hashStr } from '../shared/rng';
import { TEAM_IDS } from '../shared/types';
import type {
  ArenaDef, AuctionLot, BattleResult, BotBuild, BotCondition, DealRecord, DiploMessage, DiploReaction, MarketNote,
  PactOutcome, Scene, SponsorChallenge, StandingRow, Tactics, TeamId,
} from '../shared/types';
import type { SeasonConfig, UpgradeId } from './config';

export type PhaseKind =
  | 'round_intro' | 'draft' | 'auction' | 'workshop' | 'battle_intro' | 'pit' | 'diplomacy' | 'battle' | 'round_results' | 'finale' | 'done';

/** Agent phases. `draft` (sponsor draft) has one waiting team per pick; the others wait for every team. */
export const AGENT_PHASES: PhaseKind[] = ['draft', 'auction', 'workshop', 'pit', 'diplomacy', 'finale'];

export interface Cursor {
  phase: PhaseKind;
  round: number;
  /** 0 outside battles; the pick number (1..N) in the sponsor draft. */
  battle: number;
}

/** One line of a team's own results history. */
export interface ResultLine {
  key: string;
  round: number;
  battle: number;
  place: number;
  points: number;
  kills: number;
  dealt: number;
  taken: number;
  cause: string;
  by: TeamId | null;
  bot: string;
}

export interface Ledger {
  /** Lifetime credits spent on parts (shop, offers, auctions, league auto-buys). */
  parts: number;
  upgrades: number;
  sales: number;
  /** Prize + stipend + sponsor bonus + showboat. */
  income: number;
  /** Net credits from deals. */
  deals: number;
  upkeep: number;
  /** League loans taken (repaid automatically from payouts). */
  loans: number;
  repaid: number;
}

export interface TeamState {
  id: TeamId;
  funds: number;
  /** Credits escrowed for open deals (part of funds, not spendable). */
  reserved: number;
  /** Outstanding zero-interest league loan. */
  loan: number;
  inventory: Record<string, number>;
  basecamp: Record<UpgradeId, number>;
  score: number;
  wins: number;
  kills: number;
  history: number[];
  roundScores: number[];
  /** Bot fielded in the team's most recent battle. */
  lastBuild: BotBuild | null;
  lastTactics: Tactics | null;
  /** Bot chosen for the current battle (set in pit). */
  build: BotBuild | null;
  /** End-of-battle condition carried into the next battle of the same round (null = fresh). */
  condition: BotCondition | null;
  /** Condition after this battle's repairs (set in pit). */
  battleCondition: BotCondition | null;
  /** Tactics chosen for the current battle (set in diplomacy). */
  tactics: Tactics | null;
  notes: string;
  /** Private offers this round (part ids). */
  offers: string[];
  ledger: Ledger;
  results: ResultLine[];
  /** Last statement given (broadcast). */
  statement: string;
  /** Decision log of fallbacks applied (for status). */
  fallbacks: string[];
  /** Last sim lab report (shown in the next briefing). */
  simLab?: import('./simlab').SimLabReport | null;
  /** Sponsor package id picked in the sponsor draft (seasons with a draft only). */
  sponsor?: string;
  /** Red team: price paid per owned unit, per part id (resale cap; seasons with `economy.resaleCapOfPaid`). */
  paid?: Record<string, number[]>;
  /** Red team: HP of damaged parts benched mid-round, per part id (cleared at round start; `pit.benchKeepsDamage`). */
  benched?: Record<string, number[]>;
}

export interface RoundState {
  venue: string | null;
  venueOptions: string[];
  venuePicker: TeamId | null;
  /** General shop stock (tier 1–2 part ids). */
  stock: string[];
  lots: AuctionLot[];
  challenge: SponsorChallenge | null;
  challengeKey: string | null;
  marketNotes: MarketNote[];
  /** Ranks at round start (for challenges). */
  startRanks: Partial<Record<TeamId, number>>;
  /** Battle results of this round. */
  results: BattleResult[];
  /** Deals settled this round. */
  deals: DealRecord[];
  /** Units bought per part this round (drives next round's market). */
  bought: Record<string, number>;
  /** Showboat sponsor money earned this round, per team. */
  showboat: Record<string, number>;
  /** League auto-buys / loans this round, per team (shown on the workshop card). */
  autoBuys: Record<string, string[]>;
  /** Sponsor clause money earned this round, per team (paid with the round payout). */
  clauses?: Record<string, number>;
  /** Units bought per part in the previous round (the "what the field bought" table; rounds 2+). */
  lastBought?: Record<string, number>;
}

export interface BattleState {
  arena: ArenaDef | null;
  messages: DiploMessage[];
  /** Offers made in pit; status filled in diplomacy. */
  deals: DealRecord[];
  reactions: DiploReaction[];
}

/** What everybody knows about past battles (compact). */
/** What a new season carries from the previous one. */
export interface PreviousSeason {
  id: string;
  champion: TeamId;
  table: { team: TeamId; score: number }[];
  /** Finale reflection per team. */
  reflections: Partial<Record<TeamId, string>>;
  /** Final private notes per team, trimmed (about 1,200 characters). */
  notes: Partial<Record<TeamId, string>>;
  finished: boolean;
  /** Season 3: per-chassis results of the previous season (absent in older carry records). */
  chassis?: { id: string; entries: number; wins: number; avg: number }[];
}

export interface PublicBattle {
  key: string;
  round: number;
  battle: number;
  venue: string;
  placements: TeamId[];
  points: Record<string, number>;
  eliminations: { team: TeamId; t: number; cause: string; by: TeamId | null }[];
  damage: Record<string, Record<string, number>>;
  bots: Record<string, string>;
  pacts: PactOutcome[];
  /** Who messaged whom (scouting L3 only). */
  messages: { from: TeamId; to: TeamId }[];
}

export interface SeasonState {
  version: 1;
  id: string;
  title: string;
  seed: number;
  config: SeasonConfig;
  /** "scripted", "external", or a mix description. */
  managers: string;
  cursor: Cursor;
  teams: Record<TeamId, TeamState>;
  /** Deterministic tiebreak order for equal standings (earlier = ranked higher). */
  tiebreak: TeamId[];
  /** Price multiplier per part id. */
  market: Record<string, number>;
  round: RoundState;
  battle: BattleState;
  /** Every deal ever made (public ledger once settled). */
  dealLog: DealRecord[];
  publicBattles: PublicBattle[];
  /** Latest full result (telemetry / battle report). */
  lastResult: BattleResult | null;
  scenes: Scene[];
  /** Record replays for every battle (off for economy sims; battles with accepted deals are always recorded internally). */
  replays: boolean;
  /** Phase keys already resolved, in order. */
  log: string[];
  /** Championship purse (removed in round 3; kept so older saved states still load). */
  purse?: { team: TeamId; credits: number; points: number }[];
  /** Sponsor draft (seasons created with `sponsorDraft.enabled`; absent in older seasons). */
  draft?: DraftState;
  /** Season 2: summary of the previous season (`init --carry <id>`). */
  previous?: PreviousSeason;
  /** Season 2: measured effect of the council motion in force last round (shown in the next briefings). */
  councilEffect?: { round: number; title: string; text: string } | null;
  /** For-sale board between teams (seasons with `features.board`). A listed unit is held here, out of the seller's inventory. */
  board?: { next: number; listings: Listing[] };
  /** League the season belongs to (`--league`); absent = the default league (Seasons 1 and 2). */
  league?: { id: string; name: string };
  /** Model label per team: display only (show.json), never in briefings or the rulebook. */
  brains?: Partial<Record<TeamId, string>>;
  /** Last round's auction lots with their revealed bids (auction briefing). */
  lastLots?: import('../shared/types').AuctionLot[];
}

export interface Listing {
  id: string;
  seller: TeamId;
  part: string;
  price: number;
  notTo: TeamId[];
  /** Round listed: buyable from the next round's workshop. */
  round: number;
  status: 'open' | 'sold' | 'unlisted';
  buyer?: TeamId;
  closedRound?: number;
  /** Price the seller paid for this unit (restored to its records if unlisted). */
  basis?: number;
}

export interface DraftState {
  sponsors: import('../shared/types').SponsorInfo[];
  /** Pick order (first = picks first). */
  order: TeamId[];
  picks: import('../shared/types').DraftPick[];
}

export const TEAMS_ORDER: TeamId[] = TEAM_IDS;

export function phaseKey(c: Cursor): string {
  if (c.phase === 'finale') return 'finale';
  if (c.phase === 'done') return 'done';
  if (c.phase === 'round_intro') return `R${c.round}-intro`;
  if (c.phase === 'draft') return `draft-${c.battle}`;
  if (c.phase === 'workshop') return `R${c.round}-workshop`;
  if (c.phase === 'auction') return `R${c.round}-auction`;
  if (c.phase === 'round_results') return `R${c.round}-results`;
  return `R${c.round}B${c.battle}-${c.phase === 'battle_intro' ? 'intro' : c.phase}`;
}

/** RNG for one phase, derived from the season seed and the phase key: a season is reproducible and resumable. */
export function phaseRng(state: SeasonState, key: string): Rng {
  return new Rng(hashStr(`${state.seed}:${key}`));
}

export function phaseSeed(state: SeasonState, key: string): number {
  return hashStr(`${state.seed}:${key}`) & 0x7fffffff;
}

export function emptyLedger(): Ledger {
  return { parts: 0, upgrades: 0, sales: 0, income: 0, deals: 0, upkeep: 0, loans: 0, repaid: 0 };
}

export function newState(id: string, seed: number, config: SeasonConfig, managers: string): SeasonState {
  const rng = new Rng(hashStr(`${seed}:tiebreak`));
  const teams = {} as Record<TeamId, TeamState>;
  for (const t of TEAM_IDS) {
    teams[t] = {
      id: t, funds: config.economy.startFunds, reserved: 0, loan: 0, inventory: {},
      basecamp: { pit_crew: 0, scouting: 0, telemetry: 0, machine_shop: 0, sponsorship: 0, sim_lab: 0 },
      score: 0, wins: 0, kills: 0, history: [], roundScores: [], lastBuild: null, lastTactics: null, build: null,
      condition: null, battleCondition: null, tactics: null, notes: '', offers: [], ledger: emptyLedger(), results: [],
      statement: '', fallbacks: [],
    };
  }
  const market: Record<string, number> = {};
  for (const id of Object.keys(CATALOG)) market[id] = 1;
  return {
    version: 1, id, title: `Iron Summit — ${/^s\d+$/.test(id) ? `Season ${id.slice(1)}` : id}`, seed, config, managers,
    cursor: { phase: 'round_intro', round: 1, battle: 0 },
    teams, tiebreak: rng.shuffle([...TEAM_IDS]), market,
    round: emptyRound(), battle: emptyBattle(), dealLog: [], publicBattles: [], lastResult: null, scenes: [], replays: true, log: [],
  };
}

export function emptyRound(): RoundState {
  return {
    venue: null, venueOptions: [], venuePicker: null, stock: [], lots: [], challenge: null, challengeKey: null,
    marketNotes: [], startRanks: {}, results: [], deals: [], bought: {}, showboat: {}, autoBuys: {},
  };
}

export function emptyBattle(): BattleState {
  return { arena: null, messages: [], deals: [], reactions: [] };
}

// ───────────── standings ─────────────

export function standings(state: SeasonState): StandingRow[] {
  const tb = state.tiebreak;
  const rows = TEAM_IDS.map((t) => {
    const s = state.teams[t];
    return { team: t, rank: 0, score: r2(s.score), funds: Math.round(s.funds), wins: s.wins, kills: s.kills, history: [...s.history] };
  });
  rows.sort((a, b) => b.score - a.score || b.wins - a.wins || b.kills - a.kills || b.funds - a.funds || tb.indexOf(a.team) - tb.indexOf(b.team));
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

export function rankMap(state: SeasonState): Record<TeamId, number> {
  const out = {} as Record<TeamId, number>;
  for (const r of standings(state)) out[r.team] = r.rank;
  return out;
}

/** Ranks for the engine's bounty scoring: none until somebody has scored. */
export function battleRanks(state: SeasonState): Partial<Record<TeamId, number>> {
  if (TEAM_IDS.every((t) => state.teams[t].score === 0)) return {};
  return rankMap(state);
}

// ───────────── money helpers ─────────────

export function available(state: SeasonState, team: TeamId): number {
  const s = state.teams[team];
  return Math.max(0, s.funds - s.reserved);
}

/**
 * League deal credit still open to a team: deal escrow may go beyond cash by up to `deals.creditPerBattle` × the
 * battle number of the round (capped at the stipend so the round payout always covers it). Credit backs escrow only:
 * it never adds to `available` (parts), and a deal lost on credit leaves the team's funds negative until the payout.
 */
export function dealCredit(state: SeasonState, team: TeamId): number {
  const per = state.config.deals.creditPerBattle ?? 0;
  if (per <= 0 || state.cursor.battle < 1 || state.cursor.phase === 'draft') return 0;
  const s = state.teams[team];
  const limit = Math.min(per * state.cursor.battle, state.config.economy.stipend);
  const outstanding = Math.max(0, s.reserved - s.funds);
  return Math.max(0, Math.round(limit - outstanding));
}

/** What a team can put into deal escrow right now: spendable cash + open deal credit. */
export function dealBudget(state: SeasonState, team: TeamId): number {
  return available(state, team) + dealCredit(state, team);
}

export function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function addInv(inv: Record<string, number>, id: string, n: number): void {
  inv[id] = (inv[id] ?? 0) + n;
  if (inv[id] <= 0) delete inv[id];
}

export function isLastBattle(state: SeasonState, battle: number): boolean {
  return battle >= state.config.battlesPerRound;
}

/** Rounds each venue has hosted so far this season (from the battles already fought). */
export function venueRounds(state: SeasonState): Record<string, number> {
  const seen = new Set<string>();
  const out: Record<string, number> = {};
  for (const b of state.publicBattles) {
    const k = `${b.round}|${b.venue}`;
    if (!b.venue || seen.has(k)) continue;
    seen.add(k);
    out[b.venue] = (out[b.venue] ?? 0) + 1;
  }
  return out;
}

/** True if the venue already hosted the season's limit of rounds. */
export function venueFull(state: SeasonState, key: string): boolean {
  const max = state.config.venueMaxRounds;
  return max !== undefined && max > 0 && (venueRounds(state)[key] ?? 0) >= max;
}
