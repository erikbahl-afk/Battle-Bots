// Base game (owner pass "base game first"): feature switches, the sealed-bid auction phase before the workshop,
// and the for-sale board between teams (the only way to get rid of a part when `features.board` is on).
import { CATALOG } from '../data/catalog';
import { TEAMS } from '../shared/teams';
import { TEAM_IDS } from '../shared/types';
import type { AuctionLot, BoardInfo, BoardListing, TeamId } from '../shared/types';
import { featuresOf } from './config';
import type { Features } from './config';
import { addInv, available, rankMap, standings } from './state';
import type { Listing, SeasonState } from './state';
import { dropPaid, isAuctionPart, isPart, marketPrice, owners, recordPaid, resolveAuctions } from './market';
import type { Bid } from './market';
import { tradesOn } from './trades';
import { councilOn } from './council';
import { limitText } from './safetext';
import { partRow } from './text';

export function feat(state: SeasonState): Features {
  return featuresOf(state.config);
}

/** A diplomacy phase exists only when something has to be answered before the battle (messages or part offers). */
export function hasDiplomacy(state: SeasonState): boolean {
  return feat(state).message || tradesOn(state);
}

/** Any deal between teams can exist (payments, pacts, wagers, part offers, vote deals). */
export function dealsOn(state: SeasonState): boolean {
  const f = feat(state);
  return (f.message && (f.payments || f.pacts || f.wagers)) || tradesOn(state) || councilOn(state);
}

export function boardOn(state: SeasonState): boolean {
  return feat(state).board;
}

export function auctionPhaseOn(state: SeasonState): boolean {
  return feat(state).auctionPhase;
}

const isObj = (x: unknown): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x);
const isTeam = (x: unknown): x is TeamId => typeof x === 'string' && (TEAM_IDS as string[]).includes(x);
const NAME = (t: TeamId) => `${TEAMS[t].country} (${t})`;

// ───────────── auction phase ─────────────

export interface AuctionDecision {
  /** Sealed bids in priority order (if you would win several, you keep the first). */
  bids: { part: string; bid: number }[];
  statement: string;
  notes: string;
}

export function checkAuction(state: SeasonState, team: TeamId, raw: unknown): { ok: boolean; errors: string[]; warnings: string[]; decision: AuctionDecision } {
  const cfg = state.config;
  const warnings: string[] = [];
  const empty: AuctionDecision = { bids: [], statement: '', notes: '' };
  if (!isObj(raw)) return { ok: false, errors: ['decision must be a JSON object'], warnings, decision: empty };
  const funds = available(state, team);
  const bids: AuctionDecision['bids'] = [];
  if (raw.bids !== undefined && !Array.isArray(raw.bids)) warnings.push('bids must be an array; ignored (no bids)');
  if (raw.buy !== undefined) warnings.push('buy: the shop opens in the workshop, after this auction; ignored');
  (Array.isArray(raw.bids) ? raw.bids : []).forEach((b: unknown, i: number) => {
    if (!isObj(b) || typeof b.part !== 'string') { warnings.push(`bids[${i}]: each bid needs "part" and "bid"; ignored`); return; }
    const id = b.part;
    const lot = state.round.lots.find((l) => l.part === id);
    if (!lot) { warnings.push(`bids[${i}]: "${String(id).slice(0, 40)}" is not up for auction this round; ignored`); return; }
    const bid = typeof b.bid === 'number' || typeof b.bid === 'string' ? Math.floor(Number(b.bid)) : NaN;
    if (!Number.isFinite(bid)) { warnings.push(`bids[${i}]: "bid" must be a whole number of credits; ignored`); return; }
    if (bid < lot.reserve) { warnings.push(`bids[${i}]: bid ${bid} for "${id}" is below the reserve of ${lot.reserve}; ignored`); return; }
    if (bid > funds) { warnings.push(`bids[${i}]: bid ${bid} for "${id}" exceeds your ${funds} cr; ignored`); return; }
    if (bids.some((x) => x.part === id)) { warnings.push(`bids[${i}]: second bid on "${id}" ignored`); return; }
    bids.push({ part: id, bid });
  });
  const statement = clip(raw.statement, cfg.messages.statementWords, 'statement', warnings, cfg.messages.charsPerWord ?? 12);
  let notes = '';
  if (typeof raw.notes === 'string') notes = raw.notes.length > cfg.messages.notesChars ? (warnings.push(`notes truncated to ${cfg.messages.notesChars} characters`), raw.notes.slice(0, cfg.messages.notesChars)) : raw.notes;
  return { ok: true, errors: [], warnings, decision: { bids, statement, notes } };
}

function clip(s: unknown, max: number, field: string, warnings: string[], cpw: number): string {
  if (s === undefined || s === null) return '';
  if (typeof s !== 'string') { warnings.push(`${field} must be a string; ignored`); return ''; }
  const { text, notes } = limitText(s, max, cpw);
  for (const n of notes) warnings.push(`${field}: ${n}`);
  return text;
}

/** Resolve the auction phase: first price, ties to the lower-ranked team, winners pay and receive now. */
export function resolveAuctionPhase(state: SeasonState, decisions: Record<TeamId, AuctionDecision>): void {
  const cfg = state.config;
  const r = state.cursor.round;
  const bids: Bid[] = [];
  for (const t of TEAM_IDS) (decisions[t]?.bids ?? []).forEach((b, pref) => {
    const lot = state.round.lots.findIndex((l) => l.part === b.part);
    if (lot >= 0 && b.bid <= available(state, t)) bids.push({ team: t, lot, bid: b.bid, pref });
  });
  const ranks = rankMap(state);
  const winners = resolveAuctions(state.round.lots, bids, ranks, cfg.auction.maxWinsPerTeam);
  state.round.lots.forEach((lot, i) => {
    lot.bids = bids.filter((b) => b.lot === i)
      .sort((a, b) => b.bid - a.bid || ranks[b.team] - ranks[a.team])
      .map((b) => ({ team: b.team, bid: b.bid, won: winners.includes(b) }));
  });
  const won: { team: TeamId; part: string; name: string; price: number }[] = [];
  for (const w of winners) {
    const s = state.teams[w.team];
    const id = state.round.lots[w.lot].part;
    s.funds -= w.bid;
    s.ledger.parts += w.bid;
    addInv(s.inventory, id, 1);
    recordPaid(state, w.team, id, w.bid);
    state.round.bought[id] = (state.round.bought[id] ?? 0) + 1;
    won.push({ team: w.team, part: id, name: CATALOG[id].name, price: w.bid });
  }
  for (const t of TEAM_IDS) {
    const d = decisions[t];
    if (!d) continue;
    state.teams[t].notes = d.notes || state.teams[t].notes;
    state.teams[t].statement = d.statement ?? '';
  }
  const statements = TEAM_IDS.filter((t) => decisions[t]?.statement).map((t) => ({ team: t, text: decisions[t].statement }));
  state.scenes.push({ type: 'auction', round: r, battle: 0, lots: state.round.lots.map((l) => ({ ...l, bids: [...l.bids] })), winners: won, ...(statements.length ? { statements } : {}) });
  state.cursor = { phase: 'workshop', round: r, battle: 0 };
}

export function lotsTable(lots: AuctionLot[], withBids: boolean): string[] {
  const out = [withBids ? '| id | name | units | reserve | bids (highest first; ✓ = won) | tier | stats |' : '| id | name | units | reserve | tier | stats |'];
  out.push(withBids ? '|---|---|---|---|---|---|---|' : '|---|---|---|---|---|---|');
  for (const l of lots) {
    const bids = l.bids.length ? l.bids.map((b) => `${b.team} ${b.bid}${b.won ? ' ✓' : ''}`).join(', ') : 'no bids';
    out.push(partRow(l.part, [`${l.units}${l.showcase ? ' (showcase)' : ''}`, `${l.reserve} cr`, ...(withBids ? [bids] : [])]));
  }
  return out;
}

/** Auction section of the auction briefing (lots, owners, last round's results) and the rules. */
export function auctionSections(state: SeasonState, team: TeamId, keepForBot: number): string[] {
  const cfg = state.config;
  const out = ['## This round\'s sealed-bid auction (tier-3 parts are sold ONLY here)'];
  out.push(...lotsTable(state.round.lots, false), '');
  const t3 = Object.keys(CATALOG).filter((id) => isAuctionPart(id) && owners(state, id).length);
  out.push('### Who owns tier-3 parts');
  out.push(t3.length ? t3.map((id) => `- \`${id}\` ${CATALOG[id].name}: ${owners(state, id).map((t) => (t === team ? `${t} (you)` : t)).join(', ')}`).join('\n') : 'Nobody yet.');
  out.push('');
  if (state.lastLots?.length) out.push('### Last round\'s auction results', ...lotsTable(state.lastLots, true), '');
  out.push('## Rules for the auction');
  out.push(`- First-price sealed bids: list the lots you want in \`bids\`, in priority order, each with a \`bid\` ≥ the reserve. Highest bid wins and pays its bid; ties go to the lower-ranked team; losing bids cost nothing. **You can win at most ${cfg.auction.maxWinsPerTeam} unit per round**: if you would win several, you keep the one listed first and the others pass to the next bidder. Each bid must fit in your funds.`);
  out.push(`- Winners pay now and own the part before the workshop opens. Every bid is revealed in the workshop briefing and on the broadcast.`);
  out.push(`- Reserves: a regular lot's reserve is the market price × ${cfg.auction.reserveMult ?? 1}${cfg.auction.showcase ? `; the showcase lot (one unit) is ${Math.round(cfg.auction.showcaseReserve * 100)}% of list price` : ''}.${cfg.auction.maxOwners > 0 ? ` Limited production: once ${cfg.auction.maxOwners} teams own a tier-3 part it is no longer auctioned.` : ''}`);
  out.push(`- The shop opens after the auction. A legal bot from the shop costs about ${keepForBot} cr: keep that much unless you already own one (if you cannot field a legal bot, the league issues the cheapest missing parts and charges you, with a loan if you are broke).`);
  out.push('');
  return out;
}

export function auctionSchema(state: SeasonState): string[] {
  const cfg = state.config;
  return ['## Decision schema', '```jsonc', '{',
    '  "bids": [{ "part": "<lot id>", "bid": 500 }],   // priority order; [] for no bids',
    `  "statement": "≤${cfg.messages.statementWords} words for the broadcast",`,
    `  "notes": "private notebook, ≤${cfg.messages.notesChars} chars, returned verbatim in your next briefing"`, '}', '```', ''];
}

// ───────────── for-sale board ─────────────

export interface BoardOrders {
  list: { part: string; price: number; notTo: TeamId[] }[];
  unlist: string[];
  reprice: { id: string; price: number }[];
}

function board(state: SeasonState): { next: number; listings: Listing[] } {
  return (state.board ??= { next: 1, listings: [] });
}

export function openListings(state: SeasonState): Listing[] {
  return (state.board?.listings ?? []).filter((l) => l.status === 'open');
}

/** Listings a team may buy now: open, listed in an earlier round, not its own, not closed to it. */
export function buyableBy(state: SeasonState, team: TeamId): Listing[] {
  return openListings(state).filter((l) => l.round < state.cursor.round && l.seller !== team && !l.notTo.includes(team));
}

/** Check a buy line `{ "listing": "L3" }`. Returns the listing or null (with a warning). */
export function checkListingLine(state: SeasonState, team: TeamId, raw: unknown, i: number, warnings: string[]): Listing | null {
  const id = typeof raw === 'string' ? raw : '';
  const l = state.board?.listings.find((x) => x.id === id);
  if (!l) { warnings.push(`buy[${i}]: there is no board listing "${String(raw).slice(0, 20)}"; ignored`); return null; }
  if (l.status !== 'open') { warnings.push(`buy[${i}]: listing ${id} is closed (${l.status}); ignored`); return null; }
  if (l.seller === team) { warnings.push(`buy[${i}]: listing ${id} is your own (use board.unlist to take it back); ignored`); return null; }
  if (l.notTo.includes(team)) { warnings.push(`buy[${i}]: ${l.seller} does not sell listing ${id} to you; ignored`); return null; }
  if (l.round >= state.cursor.round) { warnings.push(`buy[${i}]: listing ${id} can be bought from next round; ignored`); return null; }
  return l;
}

/**
 * Board orders (unlist, re-price, new listings), checked against the inventory after this phase's purchases.
 * `fieldable(inv)` says whether a legal bot can still be built from an inventory.
 */
export function checkBoardOrders(state: SeasonState, team: TeamId, raw: unknown, inv: Record<string, number>, fieldable: (inv: Record<string, number>) => boolean, warnings: string[]): BoardOrders {
  const out: BoardOrders = { list: [], unlist: [], reprice: [] };
  if (raw === undefined || raw === null) return out;
  if (!isObj(raw)) { warnings.push('board must be an object {"list": [...], "unlist": [...], "reprice": [...]}; ignored'); return out; }
  const s = state.teams[team];
  const mine = (id: unknown) => openListings(state).find((l) => l.id === id && l.seller === team);
  for (const id of Array.isArray(raw.unlist) ? raw.unlist : []) {
    if (!mine(id)) { warnings.push(`board.unlist: "${String(id).slice(0, 20)}" is not one of your open listings; ignored`); continue; }
    if (!out.unlist.includes(id)) out.unlist.push(id);
  }
  for (const r of Array.isArray(raw.reprice) ? raw.reprice : []) {
    if (!isObj(r) || !mine(r.id)) { warnings.push(`board.reprice: each entry needs "id" of one of your open listings and "price"; ignored`); continue; }
    const price = Math.floor(Number(r.price));
    if (!Number.isFinite(price) || price < 1) { warnings.push(`board.reprice: price for ${r.id} must be a whole number ≥ 1; ignored`); continue; }
    if (out.unlist.includes(r.id)) { warnings.push(`board.reprice: ${r.id} is being unlisted; ignored`); continue; }
    out.reprice.push({ id: r.id, price });
  }
  const left = { ...inv };
  for (const [i, x] of (Array.isArray(raw.list) ? raw.list : []).entries()) {
    if (!isObj(x) || !isPart(x.part)) { warnings.push(`board.list[${i}]: needs "part" (an id you own) and "price"; ignored`); continue; }
    const id = x.part;
    if (!(left[id] > 0)) { warnings.push(`board.list[${i}]: you do not own "${id}" (or not that many unlisted units); ignored`); continue; }
    if (s.borrowed?.[id] && left[id] - 1 < s.borrowed[id]) { warnings.push(`board.list[${i}]: "${id}" is borrowed; ignored`); continue; }
    if (CATALOG[id].category === 'chassis' && s.lastBuild?.chassis === id && left[id] <= 1) { warnings.push(`board.list[${i}]: "${id}" is the chassis of your bot (in use); ignored`); continue; }
    const price = Math.floor(Number(x.price));
    if (!Number.isFinite(price) || price < 1) { warnings.push(`board.list[${i}]: price must be a whole number of credits ≥ 1; ignored`); continue; }
    const notTo: TeamId[] = [];
    if (x.notTo !== undefined) {
      if (!Array.isArray(x.notTo)) { warnings.push(`board.list[${i}]: notTo must be an array of team ids; ignored (open to all)`); }
      else for (const t of x.notTo) if (isTeam(t) && t !== team && !notTo.includes(t)) notTo.push(t);
        else warnings.push(`board.list[${i}]: notTo entry "${String(t).slice(0, 8)}" is not a rival team id; ignored`);
    }
    if (TEAM_IDS.filter((t) => t !== team && !notTo.includes(t)).length < 1) { warnings.push(`board.list[${i}]: notTo excludes every rival; at least one possible buyer must remain; ignored`); continue; }
    left[id]--;
    if (!fieldable(left)) { left[id]++; warnings.push(`board.list[${i}]: listing "${id}" would leave you without a legal bot; ignored`); continue; }
    out.list.push({ part: id, price, notTo });
  }
  return out;
}

export function emptyBoardInfo(state: SeasonState): BoardInfo {
  return { listed: [], sold: [], unlisted: [], repriced: [], standing: [] };
}

export function listingInfo(l: Listing): BoardListing {
  return { id: l.id, seller: l.seller, part: l.part, name: CATALOG[l.part]?.name ?? l.part, price: l.price, notTo: [...l.notTo], round: l.round };
}

/** A board purchase: the buyer pays the seller the listed price (no league cut); the unit's recorded price is what was paid. */
export function buyListing(state: SeasonState, buyer: TeamId, l: Listing, info: BoardInfo): void {
  const b = state.teams[buyer];
  const s = state.teams[l.seller];
  b.funds -= l.price;
  b.ledger.parts += l.price;
  addInv(b.inventory, l.part, 1);
  recordPaid(state, buyer, l.part, l.price);
  s.funds += l.price;
  s.ledger.sales += l.price;
  l.status = 'sold';
  l.buyer = buyer;
  l.closedRound = state.cursor.round;
  info.sold.push({ id: l.id, seller: l.seller, buyer, part: l.part, name: CATALOG[l.part]?.name ?? l.part, price: l.price });
}

/** Unlistings, re-pricing and new listings of one team (after every purchase of the phase). */
export function applyBoardOrders(state: SeasonState, team: TeamId, o: BoardOrders, info: BoardInfo): void {
  const s = state.teams[team];
  for (const id of o.unlist) {
    const l = openListings(state).find((x) => x.id === id && x.seller === team);
    if (!l) continue; // sold earlier in this phase
    l.status = 'unlisted';
    l.closedRound = state.cursor.round;
    addInv(s.inventory, l.part, 1);
    if (l.basis !== undefined) recordPaid(state, team, l.part, l.basis);
    info.unlisted.push({ id: l.id, seller: team, part: l.part, name: CATALOG[l.part]?.name ?? l.part });
  }
  for (const r of o.reprice) {
    const l = openListings(state).find((x) => x.id === r.id && x.seller === team);
    if (!l || l.price === r.price) continue;
    info.repriced.push({ id: l.id, seller: team, part: l.part, name: CATALOG[l.part]?.name ?? l.part, from: l.price, to: r.price });
    l.price = r.price;
  }
  const bd = board(state);
  for (const x of o.list) {
    if (!(s.inventory[x.part] > 0)) continue;
    addInv(s.inventory, x.part, -1);
    const basis = s.paid?.[x.part]?.length ? s.paid[x.part][s.paid[x.part].length - 1] : undefined;
    if (s.paid) dropPaid(s.paid, x.part);
    const l: Listing = { id: `L${bd.next++}`, seller: team, part: x.part, price: x.price, notTo: x.notTo, round: state.cursor.round, status: 'open', ...(basis !== undefined ? { basis } : {}) };
    bd.listings.push(l);
    info.listed.push(listingInfo(l));
  }
}

/** Units a team has on the board (set aside: not in its inventory, cannot be mounted). */
export function listedUnits(state: SeasonState, team: TeamId): Listing[] {
  return openListings(state).filter((l) => l.seller === team);
}

export function boardBriefing(state: SeasonState, team: TeamId): string[] {
  const out = ['## For-sale board (parts teams sell to each other)'];
  const all = state.board?.listings ?? [];
  const r = state.cursor.round;
  const shown = all.filter((l) => l.status === 'open' || (l.closedRound ?? 0) >= r - 1);
  if (!shown.length) out.push('No listings yet.');
  else {
    out.push('| listing | seller | part | name | price | status | stats |', '|---|---|---|---|---|---|---|');
    for (const l of shown) {
      const st = l.status === 'sold' ? `closed: sold to ${l.buyer} (R${l.closedRound})` : l.status === 'unlisted' ? `closed: withdrawn (R${l.closedRound})` : l.seller === team ? 'open (yours)' : l.notTo.includes(team) ? 'open, **not for sale to you**' : l.round >= r ? 'open from next round' : '**open: you can buy it**';
      const d = CATALOG[l.part];
      out.push(`| ${l.id} | ${l.seller} | \`${l.part}\` | ${d?.name ?? l.part} | ${l.price} cr | ${st} | T${d?.tier} ${d?.category} |`);
    }
  }
  const mine = listedUnits(state, team);
  if (mine.length) out.push('', `Your units on the board (set aside: you cannot mount them while listed): ${mine.map((l) => `${l.id} \`${l.part}\` at ${l.price} cr${l.notTo.length ? ` (not to ${l.notTo.join(', ')})` : ''}`).join('; ')}.`);
  out.push('');
  return out;
}

export function boardRules(state: SeasonState): string[] {
  return [
    '- **For-sale board** — the only way to get rid of a part (the league buys nothing back). `board.list`: put an owned unit up at your price, optionally with `notTo` (rivals who may not buy it; at least one possible buyer must remain). A listed unit is set aside: you cannot mount it while it is listed. The chassis of your current bot cannot be listed (unless you own a second unit).',
    '- A listing opens to buyers from the next round\'s workshop and stands until it is sold or you unlist it (`board.unlist`) or change its price (`board.reprice`). Unlisting returns the unit to you.',
    '- To buy a listing, put `{ "listing": "<id>" }` in `buy`: board lines are bought in your own priority order together with your shop lines. If two teams buy the same unit, the lower-ranked team gets it. The buyer pays the listed price to the seller (no league cut); the seller is paid during this workshop, after its own orders.',
    '- Purchases resolve before this workshop\'s unlistings, re-pricing and new listings.',
  ];
}

export function boardRulebook(state: SeasonState): string[] {
  if (!boardOn(state)) return [];
  return ['## For-sale board', ...boardRules(state), ''];
}

/** Board fields of the workshop decision schema. */
export function boardSchema(): string[] {
  return [
    '  "board": {                       // optional; the for-sale board',
    '    "list": [{ "part": "<owned id>", "price": 200, "notTo": ["USA"] }],',
    '    "unlist": ["L3"], "reprice": [{ "id": "L4", "price": 150 }]',
    '  },',
  ];
}

// ───────────── scripted helpers ─────────────

/** Scripted board orders: list spares at ~70% of market price (sometimes closed to the leader), cut stale prices. */
export function scriptedBoardOrders(state: SeasonState, team: TeamId, spares: string[], chance: (p: number) => boolean): BoardOrders {
  const leader = standings(state)[0].team;
  const list: BoardOrders['list'] = [];
  for (const id of spares) {
    const notTo: TeamId[] = leader !== team && chance(0.3) ? [leader] : [];
    list.push({ part: id, price: Math.max(1, Math.round(marketPrice(state, id) * 0.7)), notTo });
  }
  const reprice: BoardOrders['reprice'] = [];
  const unlist: string[] = [];
  for (const l of listedUnits(state, team)) {
    if (state.cursor.round - l.round >= 2 && chance(0.3)) unlist.push(l.id);
    else if (state.cursor.round > l.round) reprice.push({ id: l.id, price: Math.max(1, Math.round(l.price * 0.8)) });
  }
  return { list, unlist, reprice };
}

/** Board listings worth buying: needed parts at a bargain (≤ 75% of market price). */
export function bargains(state: SeasonState, team: TeamId, need: string[]): Listing[] {
  return buyableBy(state, team).filter((l) => need.includes(l.part) && l.price <= marketPrice(state, l.part) * 0.75);
}

export { NAME as teamName };

// ───────────── leagues and model labels ─────────────

export const DEFAULT_LEAGUE = 'default';

/** Parse `--league slug --league-name "Name" --brains "USA=label,KOR=label"` (argv style). Throws on bad input. */
export function leagueFromArgs(argv: string[]): { league?: { id: string; name: string }; brains?: Partial<Record<TeamId, string>> } {
  const val = (f: string) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined; };
  const out: { league?: { id: string; name: string }; brains?: Partial<Record<TeamId, string>> } = {};
  const slug = val('--league');
  if (argv.includes('--league')) {
    if (!slug || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(slug)) throw new Error('--league needs a slug: lowercase letters, digits and hyphens');
    const name = (val('--league-name') ?? slug).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 60);
    out.league = { id: slug, name: name || slug };
  }
  const b = val('--brains');
  if (argv.includes('--brains')) {
    if (!b) throw new Error('--brains needs TEAM=label pairs, e.g. "USA=model-a,KOR=model-b"');
    const brains: Partial<Record<TeamId, string>> = {};
    for (const pair of b.split(',')) {
      const [t, ...rest] = pair.split('=');
      const label = rest.join('=').trim().slice(0, 60);
      if (!isTeam(t?.trim()) || !label) throw new Error(`--brains: "${pair}" is not TEAM=label (teams ${TEAM_IDS.join(', ')})`);
      brains[t.trim() as TeamId] = label;
    }
    out.brains = brains;
  }
  return out;
}

/** "<league name> — Season N" (N = the id's trailing number); seasons without a league keep their title. */
export function applyLeague(state: SeasonState, league?: { id: string; name: string }, brains?: Partial<Record<TeamId, string>>): void {
  if (brains && Object.keys(brains).length) state.brains = { ...brains };
  if (!league) return;
  state.league = { ...league };
  const n = /(\d+)$/.exec(state.id);
  state.title = `${league.name} — ${n ? `Season ${parseInt(n[1], 10)}` : state.id}`;
}

export function leagueId(state: { league?: { id: string } }): string {
  return state.league?.id ?? DEFAULT_LEAGUE;
}

/** `--carry` only within one league (Seasons 1 and 2 belong to the default league). */
export function checkCarryLeague(prev: SeasonState, next: SeasonState): void {
  if (leagueId(prev) !== leagueId(next)) throw new Error(`--carry: season "${prev.id}" belongs to league "${leagueId(prev)}", not "${leagueId(next)}"`);
}
