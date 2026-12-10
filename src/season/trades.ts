// Part trades and loans between teams, offered as the deal of the pit message, answered in diplomacy and settled
// right after that battle (parts usable from the next pit). Guards: ownership checked at offer, acceptance and
// settlement; at most `trades.maxPartsOut` units out per team per round; both sides must still be able to field a
// legal bot; borrowed parts cannot be sold, traded or lent on; sponsor signature parts can be lent, not traded; the
// resale cost basis never grows through a trade (gifts carry no resale value); no league match.
import { CATALOG } from '../data/catalog';
import { slotList, starterBuild, validateBuild } from '../engine/index';
import { TEAMS } from '../shared/teams';
import { FACINGS, MOUNT_FACINGS, TEAM_IDS } from '../shared/types';
import type { BotBuild, DealOffer, DealRecord, TeamId } from '../shared/types';
import { isAuctionPart, isPart, marketPrice, sellPrice, shopPrice } from './market';
import { standings } from './state';
import { sponsorOf } from './sponsors';
import type { SeasonState } from './state';

export interface LoanRecord {
  id: string;
  lender: TeamId;
  borrower: TeamId;
  part: string;
  /** Battle key after which the part goes back (e.g. "R2B1"). */
  returnsAfter: string;
}

declare module './state' {
  interface TeamState {
    /** Units currently on loan TO this team (they are in `inventory` but cannot be sold, traded or lent). */
    borrowed?: Record<string, number>;
    /** Part units this team sent out (trades + loans) in round `round`. */
    partsOut?: { round: number; n: number };
  }
  interface SeasonState {
    /** Loans in progress (seasons with `trades.enabled`). */
    loans?: LoanRecord[];
  }
}

export function tradesOn(state: SeasonState): boolean {
  return !!state.config.trades?.enabled;
}

/** Units of `id` the team owns outright (borrowed units excluded). */
export function ownFree(state: SeasonState, team: TeamId, id: string): number {
  const s = state.teams[team];
  return Math.max(0, (s.inventory[id] ?? 0) - (s.borrowed?.[id] ?? 0));
}

/** The team's own inventory (borrowed units removed). */
export function ownInventory(state: SeasonState, team: TeamId): Record<string, number> {
  const s = state.teams[team];
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(s.inventory)) { const k = n - (s.borrowed?.[id] ?? 0); if (k > 0) out[id] = k; }
  return out;
}

export function partsOutLeft(state: SeasonState, team: TeamId): number {
  const max = state.config.trades?.maxPartsOut ?? 0;
  const po = state.teams[team].partsOut;
  return Math.max(0, max - (po && po.round === state.cursor.round ? po.n : 0));
}

function countIds(ids: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of ids) out[id] = (out[id] ?? 0) + 1;
  return out;
}

/** Battle key of the battle after the current one, or null after the season's last battle. */
export function nextBattleKey(state: SeasonState): string | null {
  const { round, battle } = state.cursor;
  const cfg = state.config;
  if (battle < cfg.battlesPerRound) return `R${round}B${battle + 1}`;
  if (round < cfg.rounds) return `R${round + 1}B1`;
  return null;
}

/**
 * Can `team` give away the units `ids` now? Returns an error text or null. Checks outright ownership, the per-round
 * cap, sponsor signature parts (trades only), the tier-3 production cap (trades only) and that the team can still
 * field a legal bot from what it keeps.
 */
export function giveProblem(state: SeasonState, team: TeamId, to: TeamId, ids: string[], trade: boolean, extraIn: string[] = []): string | null {
  const need = countIds(ids);
  for (const [id, n] of Object.entries(need)) {
    if (ownFree(state, team, id) < n) return `${team} does not own ${n} × "${id}" outright (borrowed or lent parts do not count)`;
  }
  if (ids.length > partsOutLeft(state, team)) return `${team} may send out only ${partsOutLeft(state, team)} more part(s) this round (league limit ${state.config.trades?.maxPartsOut} per round, trades and loans together)`;
  if (trade) {
    const sig = sponsorOf(state, team)?.part;
    if (sig && need[sig]) return `"${sig}" is ${team}'s sponsor signature part: it can be lent but not traded`;
    const maxOwners = state.config.auction.maxOwners;
    for (const id of Object.keys(need)) {
      if (!isAuctionPart(id) || maxOwners <= 0) continue;
      const owners = TEAM_IDS.filter((t) => ownFree(state, t, id) > 0);
      const after = new Set(owners);
      if (ownFree(state, team, id) - need[id] <= 0) after.delete(team);
      after.add(to);
      if (after.size > maxOwners && !owners.includes(to)) return `"${id}" is a limited-production tier-3 part: no more than ${maxOwners} teams may own one`;
    }
  }
  const keep = ownInventory(state, team);
  for (const [id, n] of Object.entries(need)) { keep[id] -= n; if (keep[id] <= 0) delete keep[id]; }
  for (const id of extraIn) keep[id] = (keep[id] ?? 0) + 1;
  if (!starterBuild(keep)) return `${team} could no longer field a legal bot from the parts it keeps`;
  return null;
}

/**
 * Where `id` would go on `team`'s bot as last fielded (free hardpoint of the right side and size, free plate facing,
 * free bay, or replacing a core part), with payload and every other build rule checked; null if it cannot be fitted
 * (or the team already fields that exact part in that slot), undefined if the team has not fielded a bot yet.
 */
export function fitOn(state: SeasonState, team: TeamId, id: string): string | null | undefined {
  const s = state.teams[team];
  const b = s.lastBuild;
  const def = CATALOG[id];
  if (!b || !def) return undefined;
  const inv = { ...s.inventory, [id]: (s.inventory[id] ?? 0) + 1 };
  const ok = (nb: BotBuild) => validateBuild(nb, inv).length === 0;
  const clone = (): BotBuild => JSON.parse(JSON.stringify(b));
  const ch = CATALOG[b.chassis] as unknown as { mounts?: Record<string, number[]>; bays?: number };
  const cat = def.category;
  if (cat === 'weapon' || cat === 'module') {
    for (const f of MOUNT_FACINGS) {
      const points = ch.mounts?.[f] ?? [];
      for (let i = 0; i < points.length; i++) {
        if (b.mounts?.[f]?.[i]) continue;
        const nb = clone();
        const arr = [...(nb.mounts[f] ?? [])];
        while (arr.length < i) arr.push(null);
        arr[i] = id;
        nb.mounts = { ...nb.mounts, [f]: arr };
        if (ok(nb)) return `${f} hardpoint`;
      }
    }
    if (cat === 'module' && (b.bays ?? []).length < (ch.bays ?? 0)) { const nb = clone(); nb.bays = [...(nb.bays ?? []), id]; if (ok(nb)) return 'free bay'; }
    return null;
  }
  if (cat === 'armor') {
    for (const f of FACINGS) { if (b.armor?.[f]) continue; const nb = clone(); nb.armor = { ...nb.armor, [f]: id }; if (ok(nb)) return `${f} plate`; }
    return null;
  }
  if (cat === 'sensor' || cat === 'drive' || cat === 'motor' || cat === 'power' || cat === 'controller') {
    const old = (b as unknown as Record<string, string | null | undefined>)[cat];
    if (old === id) return null;
    const nb = clone();
    (nb as unknown as Record<string, string>)[cat] = id;
    return ok(nb) ? (old ? `replaces ${nm(old)}` : `${cat} slot`) : null;
  }
  return null; // a chassis is a different bot
}

/** Shop availability of a part this round (in the shop, auction lot, or not on sale). */
export function availability(state: SeasonState, id: string): string {
  if (state.round.stock.includes(id)) return 'in the shop';
  if (isAuctionPart(id)) return state.round.lots.some((l) => l.part === id) ? 'auction lot this round' : 'auction-only, no lot this round';
  return 'not in the shop this round';
}

/** Advisory warnings for an offer that the recipient is likely to refuse (the offer still goes out). */
function offerAdvice(state: SeasonState, team: TeamId, to: TeamId, o: DealOffer, warnings: string[]): void {
  const pre = 'message.deal (advice, offer still sent):';
  const incoming = o.kind === 'loan' ? (o.borrow ? [] : [o.part!]) : (o.give ?? []);
  for (const id of new Set(incoming)) {
    const f = fitOn(state, to, id);
    if (f === null) warnings.push(`${pre} ${to} cannot mount ${nm(id)} \`${id}\` on its bot as fielded (no free slot of the right side and size, or no payload headroom); it will likely refuse`);
    if (benchOf(state, to)[id]) warnings.push(`${pre} ${to} already owns an unfitted ${nm(id)}; it will likely refuse`);
  }
  if (o.kind === 'trade' && o.amount > 0) {
    const bought = (o.payer === 'recipient' ? o.give : o.want) ?? [];
    const buyer = o.payer === 'recipient' ? to : team;
    const shop = bought.reduce((a, id) => a + shopPrice(state, buyer, id), 0);
    if (bought.length && o.amount > shop) warnings.push(`${pre} the price ${o.amount} cr is above the shop price (${shop} cr) of the part(s) bought${o.payer === 'recipient' ? `; ${to} can buy new for less if it is in the shop` : ''}`);
  }
  if (o.kind === 'loan' && o.amount > shopPrice(state, o.borrow ? team : to, o.part!)) warnings.push(`${pre} a ${o.amount} cr fee is above the part's shop price`);
}

/** Validate a trade or loan offer from `team` to `to` (pit message). Returns the cleaned offer or null with a warning. */
export function checkPartOffer(state: SeasonState, team: TeamId, to: TeamId, raw: Record<string, any>, warnings: string[], budget: number): DealOffer | null {
  const cfg = state.config;
  if (!tradesOn(state)) { warnings.push('message.deal: trades and loans are not part of this season; deal dropped'); return null; }
  const amount = raw.amount === undefined ? 0 : Math.floor(Number(raw.amount));
  if (!Number.isFinite(amount) || amount < 0 || amount > cfg.deals.maxAmount) { warnings.push(`message.deal.amount must be a whole number of credits from 0 to ${cfg.deals.maxAmount}; deal dropped`); return null; }
  const ids = (x: unknown): string[] | null => (x === undefined ? [] : Array.isArray(x) && x.every((v) => isPart(v)) ? (x as string[]) : null);
  if (raw.kind === 'loan') {
    if (!isPart(raw.part)) { warnings.push('message.deal.part must be the id of the part you lend; deal dropped'); return null; }
    if (!nextBattleKey(state)) { warnings.push('message.deal: no battle is left after this one, so nothing can be lent; deal dropped'); return null; }
    const borrow = raw.borrow === true;
    if (borrow && amount > budget) { warnings.push(`message.deal.amount ${amount} is more than the ${budget} cr you can escrow for the fee; deal dropped`); return null; }
    const p = borrow ? giveProblem(state, to, team, [raw.part], false) : giveProblem(state, team, to, [raw.part], false);
    if (p) { warnings.push(`message.deal: ${p}${borrow ? ' (the lender could not lend it)' : ''}; deal dropped`); return null; }
    const lo: DealOffer = borrow ? { kind: 'loan', amount, part: raw.part, borrow: true } : { kind: 'loan', amount, part: raw.part };
    offerAdvice(state, team, to, lo, warnings);
    return lo;
  }
  const give = ids(raw.give);
  const want = ids(raw.want);
  if (!give || !want) { warnings.push('message.deal.give / want must be arrays of part ids (one entry per unit); deal dropped'); return null; }
  if (!give.length && !want.length) { warnings.push('message.deal: a trade must move at least one part (cash alone is not a trade); deal dropped'); return null; }
  if (give.length + want.length > 4) { warnings.push('message.deal: at most 4 part units per trade; deal dropped'); return null; }
  const payer = raw.payer === 'recipient' ? 'recipient' : 'sender';
  if (raw.payer !== undefined && raw.payer !== 'sender' && raw.payer !== 'recipient') warnings.push('message.deal.payer must be "sender" or "recipient"; using "sender"');
  if (payer === 'sender' && amount > budget) { warnings.push(`message.deal.amount ${amount} is more than the ${budget} cr you can escrow; deal dropped`); return null; }
  if (give.length) {
    const p = giveProblem(state, team, to, give, true, want);
    if (p) { warnings.push(`message.deal: ${p}; deal dropped`); return null; }
  }
  if (want.length) {
    const p = giveProblem(state, to, team, want, true, give);
    if (p) { warnings.push(`message.deal: ${p} (the recipient could not give it); deal dropped`); return null; }
  }
  const tr: DealOffer = { kind: 'trade', amount, give, want, payer };
  offerAdvice(state, team, to, tr, warnings);
  return tr;
}

export function isPartDeal(d: { offer: DealOffer }): boolean {
  return d.offer.kind === 'trade' || d.offer.kind === 'loan';
}

/** Lender and borrower of a loan deal (a borrow request is sent by the borrower). */
export function loanSides(d: { from: TeamId; to: TeamId; offer: DealOffer }): { lender: TeamId; borrower: TeamId } {
  return d.offer.borrow ? { lender: d.to, borrower: d.from } : { lender: d.from, borrower: d.to };
}

export function partSenderEscrow(o: DealOffer): number {
  if (o.kind === 'loan' && o.borrow) return Math.max(0, Math.round(o.amount));
  return o.kind === 'trade' && (o.payer ?? 'sender') === 'sender' ? Math.max(0, Math.round(o.amount)) : 0;
}

export function partRecipientEscrow(o: DealOffer): number {
  if (o.kind === 'loan') return o.borrow ? 0 : Math.max(0, Math.round(o.amount));
  return o.kind === 'trade' && o.payer === 'recipient' ? Math.max(0, Math.round(o.amount)) : 0;
}

/** Diplomacy hook: can the recipient accept now? (It must still own what is wanted or borrowed from it.) Error text or null. */
export function acceptProblem(state: SeasonState, d: DealRecord): string | null {
  const o = d.offer;
  if (o.kind === 'trade' && o.want?.length) return giveProblem(state, d.to, d.from, o.want, true, o.give ?? []);
  if (o.kind === 'loan' && o.borrow) return giveProblem(state, d.to, d.from, [o.part!], false);
  return null;
}

function settleCheck(state: SeasonState, d: DealRecord): string | null {
  const o = d.offer;
  if (o.kind === 'loan') { const { lender, borrower } = loanSides(d); return giveProblem(state, lender, borrower, [o.part!], false) ?? (nextBattleKey(state) ? null : 'no battle is left'); }
  if (o.give?.length) { const p = giveProblem(state, d.from, d.to, o.give, true, o.want ?? []); if (p) return p; }
  if (o.want?.length) { const p = giveProblem(state, d.to, d.from, o.want, true, o.give ?? []); if (p) return p; }
  return null;
}

/**
 * Move one unit of `id` from `from` to `to`. Cost basis: the received unit's basis is min(value paid for it, its
 * basis at the giver), so the pair's total basis never grows (a gift resells for nothing). Mid-round, the unit's
 * damage travels with it (it lands on the receiver's bench).
 */
function moveUnit(state: SeasonState, from: TeamId, to: TeamId, id: string, valuePaid: number | null, borrowed: boolean): void {
  const a = state.teams[from];
  const b = state.teams[to];
  const hp = unitHp(state, from, id);
  a.inventory[id] = (a.inventory[id] ?? 0) - 1;
  if (a.inventory[id] <= 0) delete a.inventory[id];
  if (a.borrowed?.[id]) { a.borrowed[id]--; if (!a.borrowed[id]) delete a.borrowed[id]; }
  b.inventory[id] = (b.inventory[id] ?? 0) + 1;
  if (borrowed) { b.borrowed ??= {}; b.borrowed[id] = (b.borrowed[id] ?? 0) + 1; }
  // Basis (only when cost tracking is on and this is a change of ownership).
  if (valuePaid !== null && state.config.economy.resaleCapOfPaid !== undefined) {
    const list = a.paid?.[id] ?? [];
    const own = (a.inventory[id] ?? 0) + 1;
    let basis = 0;
    if (list.length >= own && list.length) { // every unit had a price: give the cheapest
      let i = 0;
      list.forEach((x, k) => { if (x < list[i]) i = k; });
      basis = list[i];
      list.splice(i, 1);
      if (!list.length) delete a.paid![id];
    }
    const nb = Math.max(0, Math.min(Math.round(valuePaid ?? 0), basis));
    if (nb > 0) { b.paid ??= {}; (b.paid[id] ??= []).push(nb); }
  }
  // Damage travels mid-round.
  const midRound = state.cursor.battle < state.config.battlesPerRound;
  if (midRound && state.config.pit.benchKeepsDamage && hp !== null && hp < (CATALOG[id]?.hp ?? 0)) { b.benched ??= {}; (b.benched[id] ??= []).push(hp); }
}

/** HP of the unit a team would hand over (null = an undamaged unit): spare undamaged units first, then its most damaged. */
function unitHp(state: SeasonState, team: TeamId, id: string): number | null {
  const s = state.teams[team];
  if (!s.condition || !s.lastBuild) return null;
  const inBuild = slotList(s.lastBuild).filter((x) => x.partId === id);
  const bench = s.benched?.[id] ?? [];
  const fresh = (s.inventory[id] ?? 0) - inBuild.length - bench.length;
  if (fresh > 0) return null;
  if (bench.length) {
    let i = 0;
    bench.forEach((x, k) => { if (x < bench[i]) i = k; });
    const hp = bench[i];
    bench.splice(i, 1);
    if (!bench.length) delete s.benched![id];
    return hp;
  }
  const hps = inBuild.map((x) => s.condition![x.key] ?? x.def.hp);
  return hps.length ? Math.min(...hps) : null;
}

function bumpOut(state: SeasonState, team: TeamId, n: number): void {
  const s = state.teams[team];
  const r = state.cursor.round;
  if (!s.partsOut || s.partsOut.round !== r) s.partsOut = { round: r, n: 0 };
  s.partsOut.n += n;
}

function cashMove(state: SeasonState, from: TeamId, to: TeamId, amount: number): void {
  if (amount <= 0) return;
  state.teams[from].funds -= amount; state.teams[from].ledger.deals -= amount;
  state.teams[to].funds += amount; state.teams[to].ledger.deals += amount;
}

const NAME = (t: TeamId) => TEAMS[t].country;
const nm = (id: string) => CATALOG[id]?.name ?? id;

/** Settle an accepted trade or loan after the battle: escrows released, parts and cash moved, or refunded with a reason. */
export function settlePartDeal(state: SeasonState, d: DealRecord): DealRecord {
  const o = d.offer;
  const out: DealRecord = { ...d };
  state.teams[d.from].reserved = Math.max(0, state.teams[d.from].reserved - partSenderEscrow(o));
  state.teams[d.to].reserved = Math.max(0, state.teams[d.to].reserved - partRecipientEscrow(o));
  const why = settleCheck(state, d);
  if (why) {
    out.outcome = 'refunded';
    out.transfer = null;
    out.note = `${o.kind === 'loan' ? 'Loan' : 'Trade'} ${d.from} → ${d.to} called off: ${why}. Nothing moves.`;
    return out;
  }
  const parts: NonNullable<DealRecord['parts']> = [];
  if (o.kind === 'loan') {
    const key = nextBattleKey(state)!;
    const { lender, borrower } = loanSides(d);
    moveUnit(state, lender, borrower, o.part!, null, true);
    bumpOut(state, lender, 1);
    cashMove(state, borrower, lender, o.amount);
    (state.loans ??= []).push({ id: d.id, lender, borrower, part: o.part!, returnsAfter: key });
    parts.push({ id: o.part!, from: lender, to: borrower });
    out.outcome = 'paid';
    out.transfer = o.amount > 0 ? { from: borrower, to: lender, amount: o.amount } : null;
    out.returnsAfter = key;
    out.parts = parts;
    out.note = `${NAME(lender)} lends ${NAME(borrower)} its ${nm(o.part!)} for ${key}${o.amount ? ` for ${o.amount} cr` : ''}; it comes back after that battle.`;
    return out;
  }
  const give = o.give ?? [];
  const want = o.want ?? [];
  const payer = o.payer === 'recipient' ? d.to : d.from;
  const payee = payer === d.from ? d.to : d.from;
  // Value each side pays = its cash + the basis of the units it gives; spread over what it receives by market price.
  const basisOf = (team: TeamId, ids: string[]) => ids.reduce((a, id) => a + cheapestBasis(state, team, id), 0);
  const valFrom = (payer === d.from ? o.amount : 0) + basisOf(d.from, give);
  const valTo = (payer === d.to ? o.amount : 0) + basisOf(d.to, want);
  const spread = (ids: string[], v: number) => {
    const tot = ids.reduce((a, id) => a + Math.max(1, marketPrice(state, id)), 0);
    return ids.map((id) => (v * Math.max(1, marketPrice(state, id))) / tot);
  };
  const toRecipient = spread(give, valTo);
  const toSender = spread(want, valFrom);
  give.forEach((id, i) => { moveUnit(state, d.from, d.to, id, toRecipient[i], false); parts.push({ id, from: d.from, to: d.to }); });
  want.forEach((id, i) => { moveUnit(state, d.to, d.from, id, toSender[i], false); parts.push({ id, from: d.to, to: d.from }); });
  bumpOut(state, d.from, give.length);
  bumpOut(state, d.to, want.length);
  cashMove(state, payer, payee, o.amount);
  out.outcome = 'paid';
  out.transfer = o.amount > 0 ? { from: payer, to: payee, amount: o.amount } : null;
  out.parts = parts;
  const list = (ids: string[]) => ids.map(nm).join(', ') || 'nothing';
  out.note = `Trade done: ${NAME(d.from)} gives ${list(give)}, ${NAME(d.to)} gives ${list(want)}${o.amount ? `; ${NAME(payer)} pays ${o.amount} cr` : ''}. The parts can be fitted from the next pit.`;
  return out;
}

/** Lowest recorded price among the team's units of `id` (0 if any unit is unpriced). */
function cheapestBasis(state: SeasonState, team: TeamId, id: string): number {
  const s = state.teams[team];
  const list = s.paid?.[id] ?? [];
  if (list.length < (s.inventory[id] ?? 0) - (s.borrowed?.[id] ?? 0) || !list.length) return 0;
  return Math.min(...list);
}

/** After each battle: loans due after this battle go back to their lenders (with the damage they took). */
export function returnLoans(state: SeasonState, key: string): string[] {
  const notes: string[] = [];
  const keep: LoanRecord[] = [];
  for (const l of state.loans ?? []) {
    if (l.returnsAfter !== key) { keep.push(l); continue; }
    if ((state.teams[l.borrower].borrowed?.[l.part] ?? 0) > 0 && (state.teams[l.borrower].inventory[l.part] ?? 0) > 0) {
      moveUnit(state, l.borrower, l.lender, l.part, null, false);
      notes.push(`${NAME(l.borrower)} returns ${NAME(l.lender)}'s ${nm(l.part)}.`);
    }
  }
  state.loans = keep;
  return notes;
}

/** One plain line (at most 10 words) describing a part offer, for the diplomacy scene's transmission list. */
export function partOfferLine(o: DealOffer): string {
  const short = (id: string) => (CATALOG[id]?.name ?? id).split(/\s+/).slice(0, 2).join(' ');
  const cr = o.amount ? `${o.amount} cr` : 'free';
  let t: string;
  if (o.kind === 'loan') t = o.borrow ? `Borrow request: your ${short(o.part!)}, ${cr}.` : `Loan offer: our ${short(o.part!)}, ${cr}.`;
  else {
    const g = (o.give ?? []).length; const w = (o.want ?? []).length;
    const gs = g === 1 ? short(o.give![0]) : `${g} parts`;
    const ws = w === 1 ? short(o.want![0]) : `${w} parts`;
    t = g && w ? `Trade: our ${gs} for your ${ws}${o.amount ? `, plus ${o.amount} cr` : ''}.` : g ? `For sale: our ${gs}, ${cr}.` : `We buy your ${ws}, ${cr}.`;
  }
  return t.split(/\s+/).slice(0, 10).join(' ');
}

// ───────────── briefing text ─────────────

export function describePartOffer(o: DealOffer): string {
  if (o.kind === 'loan' && o.borrow) return `asks to borrow your ${nm(o.part!)} for its next battle${o.amount ? `, paying ${o.amount} cr` : ', free'}`;
  if (o.kind === 'loan') return `loan of ${nm(o.part!)} for your next battle${o.amount ? `, fee ${o.amount} cr` : ', free'}`;
  const cash = o.amount ? `; ${o.payer === 'recipient' ? 'you pay' : 'they pay'} ${o.amount} cr` : '';
  return `trade: they give ${(o.give ?? []).map(nm).join(', ') || 'nothing'}, they want ${(o.want ?? []).map(nm).join(', ') || 'nothing'}${cash}`;
}

/** Diplomacy: what accepting an incoming trade/loan means for `team` (the recipient). */
export function explainPartOffer(state: SeasonState, d: DealRecord, team: TeamId): string {
  const o = d.offer;
  if (o.kind === 'loan' && o.borrow) {
    const p = acceptProblem(state, d);
    return `BORROW REQUEST — ${d.from} asks to borrow your ${nm(o.part!)} (\`${o.part}\`) for its next battle (${nextBattleKey(state) ?? '—'})${o.amount ? `, paying you ${o.amount} cr (already escrowed)` : ' for free'}. If you accept, the part leaves after this battle and comes back after that battle with whatever damage it took; it counts toward your ${state.config.trades?.maxPartsOut} parts out this round.${p ? ` **You cannot accept now:** ${p}.` : ''}`;
  }
  if (o.kind === 'loan') {
    return `LOAN — ${d.from} lends you its ${nm(o.part!)} (\`${o.part}\`) for your next battle (${nextBattleKey(state) ?? '—'})${o.amount ? ` for a fee of ${o.amount} cr (escrowed when you accept, paid when the part arrives)` : ' for free'}. It arrives after this battle, can be fitted in your next pit, and goes back after that battle with whatever damage it took. You cannot sell, trade or lend it.`;
  }
  const p = acceptProblem(state, d);
  return `TRADE — ${d.from} gives you ${(o.give ?? []).map((id) => `${nm(id)} (\`${id}\`)`).join(', ') || 'nothing'} and wants ${(o.want ?? []).map((id) => `${nm(id)} (\`${id}\`)`).join(', ') || 'nothing'}${o.amount ? `; ${o.payer === 'recipient' ? `you pay ${o.amount} cr (escrowed when you accept)` : `${d.from} pays you ${o.amount} cr`}` : ''}. Parts change hands after this battle (usable from your next pit); if either side no longer owns them then, nothing moves.${p ? ` **You cannot accept now:** ${p}.` : ''}`;
  void team;
}

/** Units of each part a team owns outright but did not field in its last bot. */
export function benchOf(state: SeasonState, team: TeamId): Record<string, number> {
  const s = state.teams[team];
  const out = ownInventory(state, team);
  if (s.lastBuild) for (const x of slotList(s.lastBuild)) { if (out[x.partId]) { out[x.partId]--; if (!out[x.partId]) delete out[x.partId]; } }
  return out;
}

/** Pit briefing block: buyer side first (rivals' bench parts that fit your bot), then your bench and who can mount it. */
export function tradeBriefing(state: SeasonState, team: TeamId): string[] {
  if (!tradesOn(state)) return [];
  const left = partsOutLeft(state, team);
  const nk = nextBattleKey(state);
  const sig = sponsorOf(state, team)?.part;
  const out = ['### Parts market (second offer slot: `"partDeal"`, next to your message deal)'];
  // Buyer side: every part on a rival's bench, grouped by part, "could use" first.
  const holders: Record<string, TeamId[]> = {};
  for (const t of TEAM_IDS) if (t !== team) for (const id of Object.keys(benchOf(state, t))) (holders[id] ??= []).push(t);
  const ids = Object.keys(holders);
  const fits = Object.fromEntries(ids.map((id) => [id, fitOn(state, team, id)]));
  const myBench = benchOf(state, team);
  const use = ids.filter((id) => fits[id] && !myBench[id]);
  const rest = ids.filter((id) => !use.includes(id));
  const owned = (id: string) => ((state.teams[team].inventory[id] ?? 0) > 0 ? ' [you own one]' : '');
  const line = (id: string) => `${nm(id)} \`${id}\`${owned(id)} from ${holders[id].join('/')} (shop ${shopPrice(state, team, id)}, ${availability(state, id)})`;
  out.push('- Rivals\' **spares** only (owned but not on the bot they last fielded): mounted parts are rarely sold, so ask for a spare or offer one of yours.');
  if (!state.teams[team].lastBuild) out.push('- You have not fielded a bot yet, so fits are not computed this battle.');
  out.push(use.length
    ? `- **Spares you could use (fit your bot as fielded):** ${use.slice(0, 6).map((id) => `${line(id)} → ${fits[id]}`).join('; ')}.`
    : '- **Spares you could use:** no rival spare fits your bot as fielded right now.');
  if (rest.length) out.push(`- Other rival spares (no free fit, or you already have a spare): ${rest.slice(0, 8).map((id) => `${nm(id)}${owned(id)} (${holders[id].join('/')})`).join(', ')}.`);
  // Seller side.
  const mine = Object.keys(myBench).slice(0, 6);
  const mounters = (id: string) => TEAM_IDS.filter((t) => t !== team && fitOn(state, t, id) && !benchOf(state, t)[id]);
  out.push(mine.length
    ? `- **Your bench:** ${mine.map((id) => { const m = mounters(id); return `${nm(id)} \`${id}\` (shop ${shopPrice(state, team, id)}, league buys back ${sellPrice(state, team, id)}; can mount it now: ${m.join(', ') || 'nobody'})`; }).join('; ')}. Any price between shop and buy-back leaves both sides better off than dealing with the league.`
    : '- **Your bench:** empty (every part you own was in your last bot).');
  const st = standings(state);
  // Not shown to the leader itself (it is advice on catching the leader).
  if (st.length > 2 && st[0].team !== team && st[1].score > 0 && st[0].score > st[1].score * 1.2) {
    const chaser = st[1].team;
    const lead = TEAMS[st[0].team].country === st[0].team ? st[0].team : `${TEAMS[st[0].team].country} (${st[0].team})`;
    out.push(`- **Catch-up:** ${lead} leads ${st[0].score} to ${st[1].score}. Arming or lending to the team best placed to beat it (${chaser === team ? 'you' : chaser}) costs the giver little and is how a runaway lead gets caught.`);
  }
  const wantId = use[0] ?? ids[0] ?? 'ar_titanium';
  const from = holders[wantId]?.[0] ?? TEAM_IDS.find((t) => t !== team)!;
  const sellId = mine.find((id) => id !== sig && mounters(id).length) ?? mine.find((id) => id !== sig) ?? 'wp_drum';
  const buyer = mounters(sellId)[0] ?? TEAM_IDS.find((t) => t !== team && t !== from) ?? from;
  const price = Math.max(0, Math.round((shopPrice(state, team, sellId) + sellPrice(state, team, sellId)) / 20) * 10);
  out.push('- Examples (one per battle in `"partDeal"`; optional `"partNote"` ≤10 words replaces the plain description):');
  out.push(`  - ask to buy: \`{"to": "${from}", "kind": "trade", "give": [], "want": ["${wantId}"], "amount": ${Math.round(shopPrice(state, team, wantId) * 0.6 / 10) * 10}, "payer": "sender"}\``);
  out.push(`  - ask to borrow: \`{"to": "${from}", "kind": "loan", "part": "${wantId}", "amount": 40, "borrow": true}\` (for your next battle${nk ? `, ${nk}` : ''}; you pay the fee)`);
  out.push(`  - sell a bench part: \`{"to": "${buyer}", "kind": "trade", "give": ["${sellId}"], "want": [], "amount": ${price}, "payer": "recipient"}\``);
  out.push(`  - lend: \`{"to": "${buyer}", "kind": "loan", "part": "${sellId}", "amount": 40}\` (back after their next battle with its damage)`);
  out.push(`- Limits: ${state.config.trades!.maxPartsOut} part units out per team per round (you have ${left} left); both sides keep a legal bot; borrowed parts cannot be sold, traded or lent; ${sig ? `sponsor part \`${sig}\` lend-only; ` : ''}a traded part resells for at most what was paid in the trade; no league match. Offer only parts the other side can mount: validation warns you otherwise. Answer a part deal with \`{"from": "XXX", "accept": true, "part": true}\`.`);
  out.push('');
  return out;
}

export function tradeRulebook(state: SeasonState): string[] {
  if (!tradesOn(state)) return [];
  return [
    '## Part trades and loans',
    `- A message's deal may instead be a **trade** (\`give\`/\`want\` part lists, cash either way, any price including 0) or a **loan** (one part for the recipient's next battle, for a fee). Answered in diplomacy like other deals; settled after that battle (parts usable from the next pit). A loaned part returns after the borrower's next battle with its damage. At most ${state.config.trades!.maxPartsOut} part units out per team per round; both sides must keep a legal bot; borrowed parts cannot be sold, traded or lent on; sponsor signature parts may be lent, not traded; tier-3 trades respect the production cap; a traded part's resale cap follows what was actually paid for it (gifts resell for 0); no league match.`,
    '',
  ];
}

// ───────────── scripted managers ─────────────

/** A scripted trade or loan: a spare unit (owned, not in the last bot, not the sponsor part) lent or sold to a rival. */
export function scriptedPartOffer(state: SeasonState, team: TeamId, pick: <T>(xs: T[]) => T, chance: (p: number) => boolean, avail: number): { to: TeamId; deal: DealOffer } | null {
  if (!tradesOn(state)) return null;
  if (chance(0.4)) { // ask a rival: buy or borrow one of its spare parts
    const to = pick(TEAM_IDS.filter((t) => t !== team));
    const ts = state.teams[to];
    const used: Record<string, number> = {};
    if (ts.lastBuild) for (const x of slotList(ts.lastBuild)) used[x.partId] = (used[x.partId] ?? 0) + 1;
    const all = Object.keys(ownInventory(state, to)).filter((id) => ownFree(state, to, id) - (used[id] ?? 0) > 0 && CATALOG[id].category !== 'chassis');
    const fit = all.filter((id) => fitOn(state, team, id));
    const spare = fit.length || !chance(0.8) ? fit : all; // mostly ask for parts that fit our bot
    if (!spare.length) return null;
    const id = pick(spare);
    const raw = chance(0.5)
      ? { kind: 'loan', part: id, amount: Math.min(avail, chance(0.5) ? 30 : 60), borrow: true }
      : { kind: 'trade', give: [], want: [id], amount: Math.min(avail, Math.round(marketPrice(state, id) * 0.5 / 10) * 10), payer: 'sender' };
    const off = checkPartOffer(state, team, to, raw, [], avail);
    return off ? { to, deal: off } : null;
  }
  if (partsOutLeft(state, team) < 1) return null;
  const s = state.teams[team];
  const used: Record<string, number> = {};
  if (s.lastBuild) for (const x of slotList(s.lastBuild)) used[x.partId] = (used[x.partId] ?? 0) + 1;
  const sig = sponsorOf(state, team)?.part;
  const spare = Object.keys(ownInventory(state, team)).filter((id) => ownFree(state, team, id) - (used[id] ?? 0) > 0 && CATALOG[id].category !== 'chassis');
  if (!spare.length) return null;
  const id = pick(spare);
  const can = TEAM_IDS.filter((t) => t !== team && fitOn(state, t, id) && !benchOf(state, t)[id]);
  const to = pick(can.length && chance(0.85) ? can : TEAM_IDS.filter((t) => t !== team)); // mostly offer to a team that can mount it
  const raw = chance(0.5) || id === sig
    ? { kind: 'loan', part: id, amount: chance(0.5) ? 0 : 40 }
    : { kind: 'trade', give: [id], want: [], amount: Math.round(marketPrice(state, id) * 0.4 / 10) * 10, payer: 'recipient' };
  const off = checkPartOffer(state, team, to, raw, [], avail);
  return off ? { to, deal: off } : null;
}
