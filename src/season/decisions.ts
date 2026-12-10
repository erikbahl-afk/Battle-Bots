// Decision schemas and validation. Forgiving line by line (bad order lines are dropped with a warning,
// long texts truncated), strict on builds and tactics (errors → the team must retry or gets the fallback).
import { CATALOG } from '../data/catalog';
import { validateBuild, validateTactics } from '../engine/index';
import { TEAM_IDS } from '../shared/types';
import type { BotBuild, DealCondition, DealOffer, Tactics, TeamId } from '../shared/types';
import type { UpgradeId } from './config';
import { describeOffer, recipientEscrow, senderEscrow } from './deals';
import { isAuctionPart, sellPrice, shopPrice } from './market';
import { planPit } from './pit';
import type { PitPlan } from './pit';
import { available } from './state';
import type { SeasonState } from './state';

// ───────────── schemas ─────────────

export interface WorkshopDecision {
  buy: { part: string; qty?: number; bid?: number }[];
  sell: string[];
  upgrades: UpgradeId[];
  venue?: string;
  statement: string;
  notes: string;
}

export interface PitDecision {
  build: BotBuild;
  repairs?: { slot: string; points: number }[];
  message?: { to: TeamId; text: string; deal?: DealOffer | null } | null;
  statement: string;
  notes: string;
}

export interface DiplomacyDecision {
  tactics: Tactics;
  variants?: Tactics[];
  deals?: { from: TeamId; accept: boolean }[];
  reactions: { about: TeamId; stance: 'accept' | 'ignore' | 'reject' | 'deceive'; comment: string }[];
  notes: string;
}

export interface FinaleDecision {
  reflection: string;
}

export type AnyDecision = WorkshopDecision | PitDecision | DiplomacyDecision | FinaleDecision;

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

function clipWords(s: unknown, max: number, field: string, warnings: string[]): string {
  if (s === undefined || s === null) return '';
  if (typeof s !== 'string') { warnings.push(`${field} must be a string; ignored`); return ''; }
  const w = words(s);
  if (w.length > max) { warnings.push(`${field} has ${w.length} words; truncated to ${max}`); return w.slice(0, max).join(' '); }
  return s.trim();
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
  buys: { id: string; price: number; via: 'shop' | 'offer' }[];
  /** Sealed bids: lot index into state.round.lots, in the team's own order. */
  bids: { lot: number; part: string; bid: number; pref: number }[];
  venue: string | null;
  /** Funds left after sells, upgrades and shop buys (auction bids must fit in this). */
  fundsLeft: number;
  warnings: string[];
}

/** Simulates the orders in resolution order: sells → upgrades → shop buys (in list order) → bids. */
export function planWorkshop(state: SeasonState, team: TeamId, d: WorkshopDecision): WorkshopPlan {
  const cfg = state.config;
  const s = state.teams[team];
  const warnings: string[] = [];
  let funds = available(state, team);
  const inv = { ...s.inventory };
  const sells: WorkshopPlan['sells'] = [];
  for (const id of d.sell ?? []) {
    if (typeof id !== 'string' || !CATALOG[id]) { warnings.push(`sell: unknown part "${id}" ignored`); continue; }
    if ((inv[id] ?? 0) <= 0) { warnings.push(`sell: you do not own "${id}" (or not that many); ignored`); continue; }
    const price = sellPrice(state, team, id);
    inv[id]--;
    funds += price;
    sells.push({ id, price });
  }
  const upgrades: WorkshopPlan['upgrades'] = [];
  const lv = { ...s.basecamp };
  for (const id of d.upgrades ?? []) {
    const def = cfg.basecamp[id as UpgradeId];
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
  const bidLines: { line: { part: string; qty?: number; bid?: number }; pref: number }[] = [];
  (d.buy ?? []).forEach((line, i) => {
    if (!isObj(line) || typeof line.part !== 'string') { warnings.push(`buy[${i}]: each line needs a "part" id; ignored`); return; }
    const id = line.part;
    if (!CATALOG[id]) { warnings.push(`buy[${i}]: unknown part "${id}"; ignored`); return; }
    if (isAuctionPart(id)) { bidLines.push({ line, pref: i }); return; }
    const offer = s.offers.includes(id);
    if (!offer && !state.round.stock.includes(id)) { warnings.push(`buy[${i}]: "${id}" is not in stock this round and is not one of your private offers; ignored`); return; }
    let qty = Math.floor(Number(line.qty ?? 1));
    if (!Number.isFinite(qty) || qty < 1) { warnings.push(`buy[${i}]: qty must be a positive integer; using 1`); qty = 1; }
    if (qty > cfg.shop.maxQty) { warnings.push(`buy[${i}]: at most ${cfg.shop.maxQty} units per line; buying ${cfg.shop.maxQty}`); qty = cfg.shop.maxQty; }
    if (line.bid !== undefined) warnings.push(`buy[${i}]: "${id}" is a shop item; the bid is ignored and you pay the listed price`);
    const price = shopPrice(state, team, id, offer);
    let got = 0;
    for (let k = 0; k < qty; k++) {
      if (price > funds) { warnings.push(`buy[${i}]: cannot afford ${qty} × "${id}" at ${price} each (bought ${got}); the rest is dropped`); break; }
      funds -= price;
      buys.push({ id, price, via: offer ? 'offer' : 'shop' });
      got++;
    }
  });
  const bids: WorkshopPlan['bids'] = [];
  for (const { line, pref } of bidLines) {
    const id = line.part;
    const lot = state.round.lots.findIndex((l) => l.part === id);
    if (lot < 0) { warnings.push(`buy[${pref}]: "${id}" is a tier-3 part (auction only) and is not up for auction this round; ignored`); continue; }
    const bid = Math.floor(Number(line.bid));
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
      warnings.push(`venue: ${d.venue === undefined ? 'missing' : `"${d.venue}" is not one of your options`}; the first option (${venue}) is used`);
    }
  } else if (d.venue !== undefined) warnings.push('venue: you are not picking the venue this round; ignored');
  return { sells, upgrades, buys, bids, venue, fundsLeft: funds, warnings };
}

export function enabledUpgrades(state: SeasonState): UpgradeId[] {
  return (Object.keys(state.config.basecamp) as UpgradeId[]).filter((k) => state.config.basecamp[k].enabled);
}

export function checkWorkshop(state: SeasonState, team: TeamId, raw: unknown): Checked<WorkshopDecision> & { plan?: WorkshopPlan } {
  const cfg = state.config;
  const errors: string[] = [];
  const warnings: string[] = [];
  const empty: WorkshopDecision = { buy: [], sell: [], upgrades: [], statement: '', notes: '' };
  if (!isObj(raw)) return { ok: false, errors: ['decision must be a JSON object'], warnings, decision: empty };
  const d: WorkshopDecision = {
    buy: Array.isArray(raw.buy) ? raw.buy : [],
    sell: Array.isArray(raw.sell) ? raw.sell : [],
    upgrades: Array.isArray(raw.upgrades) ? raw.upgrades : [],
    venue: raw.venue,
    statement: clipWords(raw.statement, cfg.messages.statementWords, 'statement', warnings),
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
  const s = state.teams[team];
  const errors: string[] = [];
  const warnings: string[] = [];
  const empty = { build: null as unknown as BotBuild, statement: '', notes: '' };
  if (!isObj(raw)) return { ok: false, errors: ['decision must be a JSON object'], warnings, decision: empty };
  const build = raw.build as BotBuild;
  if (!isObj(build)) return { ok: false, errors: ['"build" is required and must be an object'], warnings, decision: empty };
  const b: BotBuild = {
    name: build.name, chassis: build.chassis, drive: build.drive, motor: build.motor, power: build.power, controller: build.controller,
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
  let message: PitDecision['message'] = null;
  if (raw.message !== undefined && raw.message !== null) {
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
  const d: PitDecision = {
    build: b, repairs: Array.isArray(raw.repairs) ? raw.repairs : undefined, message,
    statement: clipWords(raw.statement, cfg.messages.statementWords, 'statement', warnings),
    notes: clipChars(raw.notes, cfg.messages.notesChars, 'notes', warnings),
  };
  return { ok: errors.length === 0, errors, warnings, decision: d, plan };
}

/** Validate a deal offer; returns null (with a warning) if it must be dropped. */
export function checkOffer(state: SeasonState, team: TeamId, to: TeamId, raw: unknown, warnings: string[]): DealOffer | null {
  const cfg = state.config;
  if (!isObj(raw)) { warnings.push('message.deal must be an object or null; deal dropped'); return null; }
  if (raw.kind !== 'payment' && raw.kind !== 'pact') { warnings.push('message.deal.kind must be "payment" or "pact"; deal dropped'); return null; }
  const amount = Math.floor(Number(raw.amount));
  if (!Number.isFinite(amount) || amount < 1) { warnings.push('message.deal.amount must be a positive whole number of credits; deal dropped'); return null; }
  if (amount > cfg.deals.maxAmount) { warnings.push(`message.deal.amount ${amount} is above the league maximum of ${cfg.deals.maxAmount}; deal dropped`); return null; }
  const avail = available(state, team);
  if (amount > avail) { warnings.push(`message.deal.amount ${amount} is more than the ${avail} cr you have available to escrow; deal dropped`); return null; }
  if (raw.kind === 'pact') {
    if (raw.condition !== undefined) warnings.push('message.deal.condition is ignored for pacts');
    return { kind: 'pact', amount };
  }
  const c = raw.condition ?? { type: 'spare' };
  let cond: DealCondition;
  if (!isObj(c)) { warnings.push('message.deal.condition must be an object; deal dropped'); return null; }
  if (c.type === 'spare') cond = { type: 'spare' };
  else if (c.type === 'damage' || c.type === 'kill') {
    if (!isTeam(c.target) || c.target === to) { warnings.push(`message.deal.condition.target must be a team other than the recipient (${to}); deal dropped`); return null; }
    if (c.type === 'damage') {
      const min = Math.floor(Number(c.min));
      if (!Number.isFinite(min) || min < 1) { warnings.push('message.deal.condition.min must be a positive number of damage points; deal dropped'); return null; }
      cond = { type: 'damage', target: c.target, min };
    } else cond = { type: 'kill', target: c.target };
  } else { warnings.push('message.deal.condition.type must be "spare", "damage" or "kill"; deal dropped'); return null; }
  return { kind: 'payment', amount, condition: cond };
}

// ───────────── diplomacy ─────────────

export function checkDiplomacy(state: SeasonState, team: TeamId, raw: unknown): Checked<DiplomacyDecision> {
  const cfg = state.config;
  const s = state.teams[team];
  const errors: string[] = [];
  const warnings: string[] = [];
  const empty: DiplomacyDecision = { tactics: null as unknown as Tactics, reactions: [], notes: '' };
  if (!isObj(raw)) return { ok: false, errors: ['decision must be a JSON object'], warnings, decision: empty };
  const build = s.build ?? s.lastBuild;
  if (!build) return { ok: false, errors: ['internal: no build fielded'], warnings, decision: empty };
  const tactics = raw.tactics as Tactics;
  if (!isObj(tactics)) errors.push('"tactics" is required and must be an object');
  else {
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
      const v = validateTactics(vt, build);
      if (v.errors.length) warnings.push(`variants[${i}] invalid, dropped: ${v.errors.join('; ')}`);
      else variants.push(vt);
    });
  }
  const incoming = state.battle.deals.filter((x) => x.to === team);
  const deals: { from: TeamId; accept: boolean }[] = [];
  if (raw.deals !== undefined) {
    if (!Array.isArray(raw.deals)) warnings.push('deals must be an array; ignored (all offers declined)');
    else for (const a of raw.deals) {
      if (!isObj(a) || !isTeam(a.from)) { warnings.push('deals: each answer needs "from" (team id) and "accept" (true/false); ignored'); continue; }
      if (!incoming.some((x) => x.from === a.from)) { warnings.push(`deals: ${a.from} did not offer you a deal this battle; answer ignored`); continue; }
      if (deals.some((x) => x.from === a.from)) continue;
      deals.push({ from: a.from, accept: a.accept === true });
    }
  }
  for (const x of incoming) if (!deals.some((d) => d.from === x.from)) warnings.push(`deals: no answer to ${x.from}'s offer (${describeOffer(x.offer)}): it counts as declined`);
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

// ───────────── finale ─────────────

export function checkFinale(state: SeasonState, _team: TeamId, raw: unknown): Checked<FinaleDecision> {
  const warnings: string[] = [];
  if (!isObj(raw)) return { ok: false, errors: ['decision must be a JSON object'], warnings, decision: { reflection: '' } };
  if (typeof raw.reflection !== 'string' || !raw.reflection.trim()) return { ok: false, errors: ['"reflection" is required (a string)'], warnings, decision: { reflection: '' } };
  return { ok: true, errors: [], warnings, decision: { reflection: clipWords(raw.reflection, state.config.messages.reflectionWords, 'reflection', warnings) } };
}

export function checkDecision(state: SeasonState, team: TeamId, raw: unknown): Checked<AnyDecision> {
  switch (state.cursor.phase) {
    case 'workshop': return checkWorkshop(state, team, raw);
    case 'pit': return checkPit(state, team, raw);
    case 'diplomacy': return checkDiplomacy(state, team, raw);
    case 'finale': return checkFinale(state, team, raw);
    default: return { ok: false, errors: [`no decision is expected in phase ${state.cursor.phase}`], warnings: [], decision: {} as AnyDecision };
  }
}

export { senderEscrow, recipientEscrow };
