// Decision schemas and validation. Forgiving line by line (bad order lines are dropped with a warning,
// long texts truncated), strict on builds and tactics (errors → the team must retry or gets the fallback).
import { CATALOG } from '../data/catalog';
import { validateBuild, validateTactics } from '../engine/index';
import { TEAM_IDS } from '../shared/types';
import type { BotBuild, DealCondition, DealOffer, Tactics, TeamId } from '../shared/types';
import type { UpgradeId } from './config';
import { describeOffer, pactCap as pactCapOf, recipientEscrow, senderEscrow } from './deals';
import { checkDraft } from './draft';
import type { DraftDecision } from './draft';
import { dropPaid, isAuctionPart, isPart, sellPrice, shopPrice } from './market';
import { leagueIssueNeed } from './pit';
import { checkVote, checkVoteCondition, councilOn } from './council';
import { checkPartOffer, isPartDeal, ownInventory, tradesOn } from './trades';
import { checkWagerOn } from './wager';
import { checkBoost } from './boosts';
import { cleanLine, limitText } from './safetext';
import { auctionPhaseOn, boardOn, checkAuction, checkBoardOrders, checkListingLine, feat, hasDiplomacy } from './base';
import type { BoardOrders } from './base';
import { planPit } from './pit';
import type { PitPlan } from './pit';
import { available, dealBudget, dealCredit, venueFull } from './state';
import type { SeasonState } from './state';

// ───────────── schemas ─────────────

export interface WorkshopDecision {
  /** Shop lines, auction bids (classic seasons) and board purchases `{ listing }` (seasons with the board), in priority order. */
  buy: { part?: string; qty?: number; bid?: number; listing?: string }[];
  /** For-sale board orders (seasons with `features.board`). */
  board?: unknown;
  sell: string[];
  upgrades: UpgradeId[];
  venue?: string;
  statement: string;
  /** Public lesson from last round (round 2+), ≤25 words. */
  lesson?: string;
  /** League council vote (rounds with a ballot); missing = abstain. */
  council?: 'A' | 'B';
  notes: string;
}

export interface PitDecision {
  build: BotBuild;
  /** Seasons without a diplomacy phase: the battle plan is written in the pit and is final. */
  tactics?: Tactics;
  variants?: Tactics[];
  repairs?: { slot: string; points: number }[];
  message?: { to: TeamId; text: string; deal?: DealOffer | null } | null;
  /** Second offer slot (trades and loans only), to the same or another rival. */
  partDeal?: { to: TeamId; deal: DealOffer; note?: string } | null;
  /** One-battle pit boost id (seasons with `boosts.enabled`). */
  boost?: string | null;
  statement: string;
  /** Public lesson from the last battle (from the team's second battle on), ≤25 words. */
  lesson?: string;
  notes: string;
}

export interface DiplomacyDecision {
  tactics: Tactics;
  variants?: Tactics[];
  /** `part: true` answers the sender's part deal (trade/loan), otherwise its message deal; may be omitted when that sender made one offer. */
  deals?: { from: TeamId; accept: boolean; part?: boolean }[];
  reactions: { about: TeamId; stance: 'accept' | 'ignore' | 'reject' | 'deceive'; comment: string }[];
  notes: string;
}

export interface FinaleDecision {
  reflection: string;
}

export type AnyDecision = WorkshopDecision | PitDecision | DiplomacyDecision | FinaleDecision | DraftDecision;

export interface Checked<T> {
  ok: boolean;
  errors: string[];
  warnings: string[];
  /** Cleaned decision (only meaningful when ok). */
  decision: T;
}

// ───────────── text helpers ─────────────

export function words(s: string): string[] {
  return s.trim().split(/\s+/).filter(Boolean);
}

// Public texts are cleaned to one plain line; words are runs of letters/digits ("a-b-c" = 3 words) and there is a
// character budget (red team: no paragraphs smuggled through hyphens, punctuation, invisible characters or newlines).
let charsPerWord = 12;
function clipWords(s: unknown, max: number, field: string, warnings: string[]): string {
  if (s === undefined || s === null) return '';
  if (typeof s !== 'string') { warnings.push(`${field} must be a string; ignored`); return ''; }
  const { text, notes } = limitText(s, max, charsPerWord);
  for (const n of notes) warnings.push(`${field}: ${n}`);
  return text;
}

export const LESSON_WORDS = 25;

/** True when a lesson is asked for: workshop from round 2, pit from the team's second battle of the season. */
export function lessonDue(state: SeasonState, team: TeamId): boolean {
  if (state.cursor.phase === 'workshop') return state.cursor.round >= 2;
  if (state.cursor.phase === 'pit') return state.teams[team].results.length >= 1;
  return false;
}

/** Optional public lesson, cleaned like a statement; ignored (with a warning) before it is due. */
function lessonOf(state: SeasonState, team: TeamId, raw: unknown, warnings: string[]): { lesson?: string } {
  if (raw === undefined || raw === null || raw === '') return {};
  if (!lessonDue(state, team)) { warnings.push('lesson is only used from your second battle (pit) / from round 2 (workshop); ignored'); return {}; }
  const text = clipWords(raw, LESSON_WORDS, 'lesson', warnings);
  return text ? { lesson: text } : {};
}

function clipChars(s: unknown, max: number, field: string, warnings: string[]): string {
  if (s === undefined || s === null) return '';
  if (typeof s !== 'string') { warnings.push(`${field} must be a string; ignored`); return ''; }
  if (s.length > max) { warnings.push(`${field} has ${s.length} characters; truncated to ${max}`); return s.slice(0, max); }
  return s;
}

function isObj(x: unknown): x is Record<string, any> {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

const isTeam = (x: unknown): x is TeamId => typeof x === 'string' && (TEAM_IDS as string[]).includes(x);

// ───────────── workshop ─────────────

export interface WorkshopPlan {
  sells: { id: string; price: number }[];
  upgrades: { id: UpgradeId; level: number; price: number }[];
  buys: { id: string; price: number; via: 'shop' | 'offer' | 'board'; listing?: string }[];
  /** Board orders applied after every purchase of the phase (seasons with the board). */
  board?: BoardOrders;
  /** Sealed bids: lot index into state.round.lots, in the team's own order. */
  bids: { lot: number; part: string; bid: number; pref: number }[];
  venue: string | null;
  /** Funds left after sells, upgrades and shop buys (auction bids must fit in this). */
  fundsLeft: number;
  warnings: string[];
}

/** Simulates the orders in resolution order: sells → upgrades → shop buys (in list order) → bids. */
export function planWorkshop(state: SeasonState, team: TeamId, d: WorkshopDecision, boardWinners?: Record<string, TeamId>): WorkshopPlan {
  const cfg = state.config;
  const s = state.teams[team];
  const warnings: string[] = [];
  let funds = available(state, team);
  const inv: Record<string, number> = ownInventory(state, team); // borrowed parts cannot be sold
  const paid: Record<string, number[]> = Object.fromEntries(Object.entries(s.paid ?? {}).map(([k, v]) => [k, [...v]]));
  const sells: WorkshopPlan['sells'] = [];
  const onBoard = boardOn(state);
  if (onBoard && (d.sell ?? []).length) warnings.push('sell: the league buys no parts back this season; to get rid of a part, list it on the for-sale board ("board": {"list": [...]}); ignored');
  for (const id of onBoard ? [] : d.sell ?? []) {
    if (!isPart(id)) { warnings.push(`sell: unknown part "${String(id).slice(0, 40)}" ignored`); continue; }
    if (!Object.prototype.hasOwnProperty.call(inv, id) || !(inv[id] > 0)) { warnings.push(`sell: you do not own "${id}" (or not that many); ignored`); continue; }
    const price = sellPrice(state, team, id, paid, inv);
    inv[id]--;
    dropPaid(paid, id);
    funds += price;
    sells.push({ id, price });
  }
  const upgrades: WorkshopPlan['upgrades'] = [];
  const lv = { ...s.basecamp };
  for (const id of d.upgrades ?? []) {
    const def = typeof id === 'string' && Object.prototype.hasOwnProperty.call(cfg.basecamp, id) ? cfg.basecamp[id as UpgradeId] : undefined;
    if (!def) { warnings.push(`upgrades: unknown upgrade "${id}" ignored (valid: ${enabledUpgrades(state).join(', ')})`); continue; }
    if (!def.enabled) { warnings.push(`upgrades: "${id}" is not available this season; ignored`); continue; }
    const level = (lv[id as UpgradeId] ?? 0) + 1;
    if (level > def.cost.length) { warnings.push(`upgrades: "${id}" is already at max level; ignored`); continue; }
    const price = def.cost[level - 1];
    if (price > funds) { warnings.push(`upgrades: "${id}" level ${level} costs ${price} but you would have ${funds} left; ignored`); continue; }
    funds -= price;
    lv[id as UpgradeId] = level;
    upgrades.push({ id: id as UpgradeId, level, price });
  }
  const buys: WorkshopPlan['buys'] = [];
  const perPart: Record<string, number> = {};
  const bidLines: { line: { part: string; qty?: number; bid?: number }; pref: number }[] = [];
  (d.buy ?? []).forEach((line, i) => {
    if (onBoard && isObj(line) && line.listing !== undefined) {
      const l = checkListingLine(state, team, line.listing, i, warnings);
      if (!l) return;
      if (buys.some((b) => b.listing === l.id)) { warnings.push(`buy[${i}]: listing ${l.id} twice; ignored`); return; }
      if (boardWinners && boardWinners[l.id] && boardWinners[l.id] !== team) { warnings.push(`buy[${i}]: listing ${l.id} went to ${boardWinners[l.id]} (lower-ranked team wins a contested unit)`); return; }
      if (l.price > funds) { warnings.push(`buy[${i}]: listing ${l.id} costs ${l.price} but you would have ${funds} left; ignored`); return; }
      funds -= l.price;
      buys.push({ id: l.part, price: l.price, via: 'board', listing: l.id });
      inv[l.part] = (inv[l.part] ?? 0) + 1;
      return;
    }
    if (!isObj(line) || typeof line.part !== 'string') { warnings.push(`buy[${i}]: each line needs a "part" id${onBoard ? ' (or a "listing" id from the board)' : ''}; ignored`); return; }
    const id = line.part;
    if (!isPart(id)) { warnings.push(`buy[${i}]: unknown part "${String(id).slice(0, 40)}"; ignored`); return; }
    if (isAuctionPart(id) && auctionPhaseOn(state)) { warnings.push(`buy[${i}]: "${id}" is a tier-3 part: sold only in the auction phase (done for this round) or on the for-sale board; ignored`); return; }
    if (isAuctionPart(id)) { bidLines.push({ line: line as { part: string; qty?: number; bid?: number }, pref: i }); return; }
    const offer = s.offers.includes(id);
    if (!offer && !state.round.stock.includes(id)) { warnings.push(`buy[${i}]: "${id}" is not in stock this round and is not one of your private offers; ignored`); return; }
    let qty = line.qty === undefined ? 1 : typeof line.qty === 'number' || typeof line.qty === 'string' ? Number(line.qty) : NaN;
    if (!Number.isInteger(qty) || qty < 1) { warnings.push(`buy[${i}]: qty must be a positive whole number; line ignored`); return; }
    const room = cfg.shop.maxQty - (perPart[id] ?? 0);
    if (room <= 0) { warnings.push(`buy[${i}]: at most ${cfg.shop.maxQty} units of "${id}" per round (all lines together); line ignored`); return; }
    if (qty > room) { warnings.push(`buy[${i}]: at most ${cfg.shop.maxQty} units of "${id}" per round (all lines together); buying ${room}`); qty = room; }
    perPart[id] = (perPart[id] ?? 0) + qty;
    if (line.bid !== undefined) warnings.push(`buy[${i}]: "${id}" is a shop item; the bid is ignored and you pay the listed price`);
    const price = shopPrice(state, team, id, offer);
    let got = 0;
    for (let k = 0; k < qty; k++) {
      if (price > funds) { warnings.push(`buy[${i}]: cannot afford ${qty} × "${id}" at ${price} each (bought ${got}); the rest is dropped`); break; }
      funds -= price;
      buys.push({ id, price, via: offer ? 'offer' : 'shop' });
      inv[id] = (inv[id] ?? 0) + 1;
      got++;
    }
  });
  // League issue first (new seasons): if these orders leave no legal bot, the cheapest missing parts are paid before
  // the shop buys, which are dropped from the end of the list until the issue is covered (no free league loans).
  if (cfg.economy.leagueIssueFirst) {
    let need = leagueIssueNeed(state, inv);
    while (need > funds && buys.some((x) => x.via !== 'board')) {
      const k = buys.map((x) => x.via !== 'board').lastIndexOf(true);
      const b = buys.splice(k, 1)[0];
      funds += b.price;
      inv[b.id]--;
      warnings.push(`buy: "${b.id}" dropped — without it you could not pay for the core parts the league must issue so you can field a legal bot (${need} cr)`);
      need = leagueIssueNeed(state, inv);
    }
    if (need > 0) {
      warnings.push(`you cannot field a legal bot with these orders: the league will issue the cheapest missing parts for about ${need} cr, paid before any auction bid${need > funds ? ' (a loan covers the shortfall)' : ''}`);
      funds = Math.max(0, funds - need);
    }
  }
  const bids: WorkshopPlan['bids'] = [];
  for (const { line, pref } of bidLines) {
    const id = line.part;
    const lot = state.round.lots.findIndex((l) => l.part === id);
    if (!isPart(id)) continue;
    if (lot < 0) { warnings.push(`buy[${pref}]: "${id}" is a tier-3 part (auction only) and is not up for auction this round; ignored`); continue; }
    const bid = typeof line.bid === 'number' || typeof line.bid === 'string' ? Math.floor(Number(line.bid)) : NaN;
    if (line.bid === undefined || !Number.isFinite(bid)) { warnings.push(`buy[${pref}]: "${id}" is sold by sealed-bid auction only: add "bid" (≥ ${state.round.lots[lot].reserve}); ignored`); continue; }
    if (bid < state.round.lots[lot].reserve) { warnings.push(`buy[${pref}]: bid ${bid} for "${id}" is below the reserve of ${state.round.lots[lot].reserve}; ignored`); continue; }
    if (bid > funds) { warnings.push(`buy[${pref}]: bid ${bid} for "${id}" exceeds the ${funds} cr you would have left after your other orders; ignored`); continue; }
    if ((line.qty ?? 1) !== 1) warnings.push(`buy[${pref}]: auction bids are for one unit; qty ignored`);
    if (bids.some((b) => b.part === id)) { warnings.push(`buy[${pref}]: second bid on "${id}" ignored`); continue; }
    bids.push({ lot, part: id, bid, pref });
  }
  let venue: string | null = null;
  if (state.round.venuePicker === team) {
    if (typeof d.venue === 'string' && state.round.venueOptions.includes(d.venue)) venue = d.venue;
    else {
      venue = state.round.venueOptions[0] ?? null;
      const full = typeof d.venue === 'string' && venueFull(state, d.venue);
      warnings.push(`venue: ${d.venue === undefined ? 'missing' : full ? `"${d.venue}" already hosted ${state.config.venueMaxRounds} rounds this season (the limit), so it is not on offer` : `"${d.venue}" is not one of your options`}; the first option (${venue}) is used`);
    }
  } else if (d.venue !== undefined) warnings.push('venue: you are not picking the venue this round; ignored');
  const board = onBoard ? checkBoardOrders(state, team, d.board, inv, (x) => leagueIssueNeed(state, x) === 0, warnings) : undefined;
  if (!onBoard && d.board !== undefined) warnings.push('board: there is no for-sale board this season; ignored');
  return { sells, upgrades, buys, bids, venue, fundsLeft: funds, warnings, ...(board ? { board } : {}) };
}

export function enabledUpgrades(state: SeasonState): UpgradeId[] {
  return (Object.keys(state.config.basecamp) as UpgradeId[]).filter((k) => state.config.basecamp[k].enabled);
}

export function checkWorkshop(state: SeasonState, team: TeamId, raw: unknown): Checked<WorkshopDecision> & { plan?: WorkshopPlan } {
  const cfg = state.config;
  charsPerWord = cfg.messages.charsPerWord ?? 12;
  const errors: string[] = [];
  const warnings: string[] = [];
  const empty: WorkshopDecision = { buy: [], sell: [], upgrades: [], statement: '', notes: '' };
  if (!isObj(raw)) return { ok: false, errors: ['decision must be a JSON object'], warnings, decision: empty };
  const d: WorkshopDecision = {
    buy: Array.isArray(raw.buy) ? raw.buy : [],
    ...(raw.board !== undefined ? { board: raw.board } : {}),
    sell: Array.isArray(raw.sell) ? raw.sell : [],
    upgrades: Array.isArray(raw.upgrades) ? raw.upgrades : [],
    venue: raw.venue,
    statement: clipWords(raw.statement, cfg.messages.statementWords, 'statement', warnings),
    ...lessonOf(state, team, raw.lesson, warnings),
    ...(councilOn(state) ? { council: checkVote(state, raw.council, warnings) } : {}),
    notes: clipChars(raw.notes, cfg.messages.notesChars, 'notes', warnings),
  };
  for (const k of ['buy', 'sell', 'upgrades'] as const) if (raw[k] !== undefined && !Array.isArray(raw[k])) warnings.push(`${k} must be an array; ignored`);
  const plan = planWorkshop(state, team, d);
  warnings.push(...plan.warnings);
  return { ok: errors.length === 0, errors, warnings, decision: d, plan };
}

// ───────────── pit ─────────────

export function checkPit(state: SeasonState, team: TeamId, raw: unknown): Checked<PitDecision> & { plan?: PitPlan } {
  const cfg = state.config;
  charsPerWord = cfg.messages.charsPerWord ?? 12;
  const s = state.teams[team];
  const errors: string[] = [];
  const warnings: string[] = [];
  const empty = { build: null as unknown as BotBuild, statement: '', notes: '' };
  if (!isObj(raw)) return { ok: false, errors: ['decision must be a JSON object'], warnings, decision: empty };
  const build = raw.build as BotBuild;
  if (!isObj(build)) return { ok: false, errors: ['"build" is required and must be an object'], warnings, decision: empty };
  const b: BotBuild = {
    name: typeof build.name === 'string' ? cleanLine(build.name) : build.name, chassis: build.chassis, drive: build.drive, motor: build.motor, power: build.power, controller: build.controller,
    sensor: build.sensor ?? null, armor: isObj(build.armor) ? build.armor : {}, mounts: isObj(build.mounts) ? build.mounts : {},
    bays: Array.isArray(build.bays) ? build.bays : [],
  };
  if (build.armor !== undefined && !isObj(build.armor)) errors.push('build.armor must be an object like {"front": "ar_steel"}');
  if (build.mounts !== undefined && !isObj(build.mounts)) errors.push('build.mounts must be an object like {"front": ["wp_ram"]}');
  if (build.bays !== undefined && !Array.isArray(build.bays)) errors.push('build.bays must be an array of part ids');
  errors.push(...validateBuild(b, s.inventory));
  let plan: PitPlan | undefined;
  if (errors.length === 0) {
    const repairs = Array.isArray(raw.repairs) ? raw.repairs : [];
    if (raw.repairs !== undefined && !Array.isArray(raw.repairs)) warnings.push('repairs must be an array; ignored');
    plan = planPit(state, team, b, repairs);
    errors.push(...plan.errors);
    warnings.push(...plan.warnings);
  }
  let planned: { tactics?: Tactics; variants?: Tactics[] } = {};
  if (!hasDiplomacy(state)) {
    // No diplomacy phase: the battle plan is written here and is final.
    if (errors.length === 0) {
      const tv = checkTacticsFields(state, team, raw, b, errors, warnings);
      planned = { tactics: tv.tactics, ...(tv.variants.length ? { variants: tv.variants } : {}) };
    } else if (!isObj(raw.tactics)) errors.push('"tactics" is required and must be an object (your battle plan; it is final)');
  }
  let message: PitDecision['message'] = null;
  if (raw.message !== undefined && raw.message !== null && !feat(state).message) warnings.push('message: there is no pre-battle message this season; ignored');
  else if (raw.message !== undefined && raw.message !== null) {
    const m = raw.message;
    if (!isObj(m)) warnings.push('message must be an object or null; ignored');
    else if (!isTeam(m.to) || m.to === team) warnings.push(`message.to must be another team id (${TEAM_IDS.filter((t) => t !== team).join(', ')}); message dropped`);
    else if (typeof m.text !== 'string' || !m.text.trim()) warnings.push('message.text must be a non-empty string; message dropped');
    else {
      const text = clipWords(m.text, cfg.messages.maxWords, 'message.text', warnings);
      const deal = m.deal === undefined || m.deal === null ? null : checkOffer(state, team, m.to, m.deal, warnings);
      message = { to: m.to, text, deal };
    }
  }
  let partDeal: PitDecision['partDeal'] = null;
  if (raw.partDeal !== undefined && raw.partDeal !== null) {
    const pd = raw.partDeal;
    if (!isObj(pd)) warnings.push('partDeal must be an object or null; ignored');
    else if (!isTeam(pd.to) || pd.to === team) warnings.push(`partDeal.to must be another team id (${TEAM_IDS.filter((t) => t !== team).join(', ')}); part deal dropped`);
    else if (pd.kind !== 'trade' && pd.kind !== 'loan') warnings.push('partDeal.kind must be "trade" or "loan" (payments, pacts and wagers go in message.deal); part deal dropped');
    else {
      const w0 = warnings.length;
      const off = checkPartOffer(state, team, pd.to, pd, warnings, dealBudget(state, team) - (message?.deal ? senderEscrow(message.deal) : 0));
      for (let i = w0; i < warnings.length; i++) warnings[i] = warnings[i].replace(/^message\.deal/, 'partDeal');
      if (off) {
        const note = raw.partNote === undefined || raw.partNote === null || raw.partNote === '' ? undefined : clipWords(raw.partNote, cfg.messages.maxWords, 'partNote', warnings);
        partDeal = { to: pd.to, deal: off, ...(note ? { note } : {}) };
      }
    }
  }
  const escrowed = (message?.deal ? senderEscrow(message.deal) : 0) + (partDeal ? senderEscrow(partDeal.deal) : 0);
  const boost = checkBoost(state, raw.boost, Math.max(0, available(state, team) - escrowed), warnings);
  const d: PitDecision = {
    build: b, ...planned, repairs: Array.isArray(raw.repairs) ? raw.repairs : undefined, message, ...(partDeal ? { partDeal } : {}), ...(boost ? { boost } : {}),
    statement: clipWords(raw.statement, cfg.messages.statementWords, 'statement', warnings),
    ...lessonOf(state, team, raw.lesson, warnings),
    notes: clipChars(raw.notes, cfg.messages.notesChars, 'notes', warnings),
  };
  return { ok: errors.length === 0, errors, warnings, decision: d, plan };
}

/** Validate a deal offer; returns null (with a warning) if it must be dropped. */
export function checkOffer(state: SeasonState, team: TeamId, to: TeamId, raw: unknown, warnings: string[]): DealOffer | null {
  const cfg = state.config;
  if (!isObj(raw)) { warnings.push('message.deal must be an object or null; deal dropped'); return null; }
  if (raw.kind === 'trade' || raw.kind === 'loan') { warnings.push(`message.deal.kind "${raw.kind}" goes in the separate "partDeal" slot (top level of the pit decision: {"to": "<team>", "kind": "${raw.kind}", …}); message.deal is for payments and pacts; deal dropped`); return null; }
  if (raw.kind !== 'payment' && raw.kind !== 'pact' && raw.kind !== 'wager') { warnings.push('message.deal.kind must be "payment", "pact" or "wager" (trades and loans go in "partDeal"); deal dropped'); return null; }
  const f = feat(state);
  if ((raw.kind === 'payment' && !f.payments) || (raw.kind === 'pact' && !f.pacts) || (raw.kind === 'wager' && !f.wagers)) { warnings.push(`message.deal: ${raw.kind}s are not part of this season; deal dropped`); return null; }
  let amount = Math.floor(Number(raw.amount));
  const minAmount = cfg.deals.minAmount ?? 1;
  if (!Number.isFinite(amount) || amount < minAmount) { warnings.push(`message.deal.amount must be a whole number of credits, at least ${minAmount}; deal dropped`); return null; }
  if (amount > cfg.deals.maxAmount) { warnings.push(`message.deal.amount ${amount} is above the league maximum of ${cfg.deals.maxAmount}; deal dropped`); return null; }
  const hit = raw.kind === 'payment' && isObj(raw.condition) && (raw.condition.type === 'damage' || raw.condition.type === 'kill');
  if (hit && cfg.contracts && amount > cfg.contracts.maxAmount) {
    warnings.push(`message.deal.amount ${amount} is above the ${cfg.contracts.maxAmount} cr limit for a damage or kill contract; clamped to ${cfg.contracts.maxAmount}`);
    amount = cfg.contracts.maxAmount;
  }
  const avail = dealBudget(state, team);
  if (amount > avail) { warnings.push(`message.deal.amount ${amount} is more than your deal budget of ${avail} cr (spendable cash ${available(state, team)}${dealCredit(state, team) ? ` + league deal credit ${dealCredit(state, team)}` : ''}); deal dropped`); return null; }
  if (raw.kind === 'wager') {
    const on = checkWagerOn(raw, warnings);
    return on ? { kind: 'wager', amount, on } : null;
  }
  if (raw.kind === 'pact') {
    if (raw.condition !== undefined) warnings.push('message.deal.condition is ignored for pacts');
    return { kind: 'pact', amount };
  }
  const c = raw.condition ?? { type: 'spare' };
  let cond: DealCondition;
  if (!isObj(c)) { warnings.push('message.deal.condition must be an object; deal dropped'); return null; }
  if (c.type === 'spare') cond = { type: 'spare' };
  else if (c.type === 'damage' || c.type === 'kill') {
    if (!isTeam(c.target) || c.target === to || c.target === team) { warnings.push(`message.deal.condition.target must be a third team: neither the recipient (${to}) nor you (${team}); deal dropped`); return null; }
    if (c.type === 'damage') {
      const min = Math.floor(Number(c.min));
      const minDamage = cfg.deals.minDamage ?? 1;
      if (!Number.isFinite(min) || min < minDamage) { warnings.push(`message.deal.condition.min must be at least ${minDamage} damage points; deal dropped`); return null; }
      cond = { type: 'damage', target: c.target, min };
    } else cond = { type: 'kill', target: c.target };
  } else if (c.type === 'vote' && councilOn(state)) {
    const v = checkVoteCondition(state, c, warnings);
    if (!v) return null;
    cond = v;
  } else { warnings.push(`message.deal.condition.type must be "spare", "damage", "kill"${councilOn(state) ? ' or "vote"' : ''}; deal dropped`); return null; }
  return { kind: 'payment', amount, condition: cond };
}

/** Tactics (required) and sim-lab variants, validated against the build they will run on. */
function checkTacticsFields(state: SeasonState, team: TeamId, raw: Record<string, any>, build: BotBuild, errors: string[], warnings: string[]): { tactics: Tactics; variants: Tactics[] } {
  const cfg = state.config;
  const s = state.teams[team];
  const tactics = raw.tactics as Tactics;
  if (!isObj(tactics)) errors.push('"tactics" is required and must be an object');
  else {
    cleanTacticsText(tactics);
    const v = validateTactics(tactics, build);
    errors.push(...v.errors.map((e) => `tactics: ${e}`));
    warnings.push(...v.warnings.map((w) => `tactics: ${w}`));
    if (Array.isArray(tactics.truces)) tactics.truces.forEach((tr, i) => { if (tr && tr.with === team) errors.push(`tactics.truces[${i}]: a truce with yourself makes no sense`); });
  }
  const variants: Tactics[] = [];
  if (raw.variants !== undefined) {
    const lvl = s.basecamp.sim_lab ?? 0;
    const allowed = (cfg.simLab.variants[lvl] ?? 1) - 1;
    if (!Array.isArray(raw.variants)) warnings.push('variants must be an array; ignored');
    else if (allowed <= 0 && raw.variants.length) warnings.push('variants are only used with a sim_lab upgrade; ignored');
    else raw.variants.slice(0, allowed).forEach((vt: Tactics, i: number) => {
      if (isObj(vt)) cleanTacticsText(vt);
      const v = validateTactics(vt, build);
      if (v.errors.length) warnings.push(`variants[${i}] invalid, dropped: ${v.errors.join('; ')}`);
      else variants.push(vt);
    });
  }
  return { tactics, variants };
}

// ───────────── diplomacy ─────────────

export function checkDiplomacy(state: SeasonState, team: TeamId, raw: unknown): Checked<DiplomacyDecision> {
  const cfg = state.config;
  charsPerWord = cfg.messages.charsPerWord ?? 12;
  const s = state.teams[team];
  const errors: string[] = [];
  const warnings: string[] = [];
  const empty: DiplomacyDecision = { tactics: null as unknown as Tactics, reactions: [], notes: '' };
  if (!isObj(raw)) return { ok: false, errors: ['decision must be a JSON object'], warnings, decision: empty };
  const build = s.build ?? s.lastBuild;
  if (!build) return { ok: false, errors: ['internal: no build fielded'], warnings, decision: empty };
  const { tactics, variants } = checkTacticsFields(state, team, raw, build, errors, warnings);
  const incoming = state.battle.deals.filter((x) => x.to === team);
  const deals: { from: TeamId; accept: boolean; part?: boolean }[] = [];
  if (raw.deals !== undefined) {
    if (!Array.isArray(raw.deals)) warnings.push('deals must be an array; ignored (all offers declined)');
    else for (const a of raw.deals) {
      if (!isObj(a) || !isTeam(a.from)) { warnings.push('deals: each answer needs "from" (team id) and "accept" (true/false); ignored'); continue; }
      if (!incoming.some((x) => x.from === a.from)) { warnings.push(`deals: ${a.from} did not offer you a deal this battle; answer ignored`); continue; }
      const mine = incoming.filter((x) => x.from === a.from);
      const part = a.part === true ? true : a.part === false ? false : mine.length === 1 ? isPartDeal(mine[0]) : undefined;
      if (part === undefined) { warnings.push(`deals: ${a.from} sent you two offers; add "part": true to answer its part deal or "part": false for its other deal; answer ignored`); continue; }
      if (!mine.some((x) => isPartDeal(x) === part)) { warnings.push(`deals: ${a.from} sent you no ${part ? 'part deal' : 'payment/pact'} this battle; answer ignored`); continue; }
      if (deals.some((x) => x.from === a.from && !!x.part === part)) { warnings.push(`deals: a second answer to ${a.from}'s ${part ? 'part deal' : 'offer'} is ignored; the first one counts`); continue; }
      if (a.accept !== true && a.accept !== false) warnings.push(`deals: "accept" for ${a.from}'s offer must be true or false (got ${JSON.stringify(a.accept) ?? 'nothing'}); counted as declined`);
      deals.push({ from: a.from, accept: a.accept === true, part });
    }
  }
  const maxPacts = state.config.pacts?.maxRivals;
  if (maxPacts !== undefined) {
    const mine = [
      ...state.battle.deals.filter((x) => x.from === team && x.offer.kind === 'pact'),
      ...incoming.filter((x) => x.offer.kind === 'pact' && deals.some((d) => d.from === x.from && d.accept && !d.part)),
    ].sort((x, y) => state.battle.deals.indexOf(x) - state.battle.deals.indexOf(y));
    const rivals = new Set(mine.map((x) => (x.from === team ? x.to : x.from)));
    if (rivals.size > maxPacts) {
      const out = pactCapOf(state, mine);
      const stand = [...new Set(mine.filter((x) => !out.has(x)).map((x) => (x.from === team ? x.to : x.from)))];
      warnings.push(`deals: your pact offer and accepted pacts involve ${rivals.size} rivals (${[...rivals].join(', ')}), but a team holds at most ${maxPacts} pacts per battle; if all are accepted only the largest bonds stand (${stand.join(', ')}) and the rest are void`);
    }
  }
  for (const x of incoming) if (!deals.some((d) => d.from === x.from && !!d.part === isPartDeal(x))) warnings.push(`deals: no answer to ${x.from}'s offer (${describeOffer(x.offer)}): it counts as declined`);
  const reactions: DiplomacyDecision['reactions'] = [];
  if (Array.isArray(raw.reactions)) for (const r of raw.reactions) {
    if (!isObj(r) || !isTeam(r.about)) { warnings.push('reactions: each entry needs "about" (team id); ignored'); continue; }
    const stance = ['accept', 'ignore', 'reject', 'deceive'].includes(r.stance) ? r.stance : 'ignore';
    if (stance !== r.stance) warnings.push(`reactions: stance "${r.stance}" invalid; using "ignore"`);
    reactions.push({ about: r.about, stance, comment: clipWords(r.comment ?? '', cfg.messages.reactionWords, 'reactions.comment', warnings) });
  } else if (raw.reactions !== undefined) warnings.push('reactions must be an array; ignored');
  const d: DiplomacyDecision = {
    tactics, variants: variants.length ? variants : undefined, deals, reactions,
    notes: clipChars(raw.notes, cfg.messages.notesChars, 'notes', warnings),
  };
  return { ok: errors.length === 0, errors, warnings, decision: d };
}

/** Tactics names and rule labels are shown to rivals (scouting / telemetry) and viewers: one plain line each. */
function cleanTacticsText(t: Tactics): void {
  if (typeof t.name === 'string') t.name = cleanLine(t.name);
  if (Array.isArray(t.rules)) for (const r of t.rules) if (isObj(r) && typeof r.label === 'string') r.label = cleanLine(r.label);
}

// ───────────── finale ─────────────

export function checkFinale(state: SeasonState, _team: TeamId, raw: unknown): Checked<FinaleDecision> {
  const warnings: string[] = [];
  if (!isObj(raw)) return { ok: false, errors: ['decision must be a JSON object'], warnings, decision: { reflection: '' } };
  charsPerWord = state.config.messages.charsPerWord ?? 12;
  if (typeof raw.reflection !== 'string' || !raw.reflection.trim()) return { ok: false, errors: ['"reflection" is required (a string)'], warnings, decision: { reflection: '' } };
  return { ok: true, errors: [], warnings, decision: { reflection: clipWords(raw.reflection, state.config.messages.reflectionWords, 'reflection', warnings) } };
}

export function checkDecision(state: SeasonState, team: TeamId, raw: unknown): Checked<AnyDecision> {
  switch (state.cursor.phase) {
    case 'draft': return checkDraft(state, team, raw);
    case 'auction': return checkAuction(state, team, raw) as unknown as Checked<AnyDecision>;
    case 'workshop': return checkWorkshop(state, team, raw);
    case 'pit': return checkPit(state, team, raw);
    case 'diplomacy': return checkDiplomacy(state, team, raw);
    case 'finale': return checkFinale(state, team, raw);
    default: return { ok: false, errors: [`no decision is expected in phase ${state.cursor.phase}`], warnings: [], decision: {} as AnyDecision };
  }
}

export { senderEscrow, recipientEscrow };
