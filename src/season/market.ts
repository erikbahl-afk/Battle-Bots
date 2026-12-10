// Market prices, shop stock, private offers and sealed-bid auctions.
import { CATALOG, PARTS } from '../data/catalog';
import type { Rng } from '../shared/rng';
import { TEAM_IDS } from '../shared/types';
import type { AuctionLot, MarketNote, TeamId } from '../shared/types';
import type { SeasonState } from './state';
import { familyOf, sponsorDiscount } from './sponsors';

/** Current market price of a part before any team discount. */
export function marketPrice(state: SeasonState, id: string): number {
  const def = CATALOG[id];
  if (!def) return 0;
  return Math.round(def.cost * (state.market[id] ?? 1));
}

/**
 * What a team pays in the shop (machine shop discount; then the larger of the private-offer discount and the
 * team's sponsor family discount: they do not stack).
 */
export function shopPrice(state: SeasonState, team: TeamId, id: string, offer = false): number {
  const cfg = state.config;
  const lvl = state.teams[team].basecamp.machine_shop ?? 0;
  let p = marketPrice(state, id) * (1 - cfg.machineShopDiscount * lvl);
  p *= 1 - Math.max(offer ? cfg.shop.offerDiscount : 0, sponsorDiscount(state, team, id));
  return Math.max(1, Math.round(p));
}

/** Resale price before the cost-basis cap: a share of the current market price. */
export function marketSellPrice(state: SeasonState, team: TeamId, id: string): number {
  const cfg = state.config;
  const lvl = state.teams[team].basecamp.machine_shop ?? 0;
  const rate = lvl > 0 ? cfg.machineShopResale[lvl] : cfg.economy.sellRate;
  return Math.round(marketPrice(state, id) * rate);
}

/**
 * What one unit of `id` sells for. With `economy.resaleCapOfPaid` set (new seasons), a unit never sells for more
 * than that share of the price actually paid for it (discounts, offers, auctions and free parts included), so buying
 * to resell can never print money. `inv`/`paid` let a plan simulate several sells in a row.
 */
export function sellPrice(state: SeasonState, team: TeamId, id: string, paid?: Record<string, number[]>, inv?: Record<string, number>): number {
  // Season 3: chassis trade-in — a chassis sells back for exactly what was paid for that unit (free units: nothing).
  if (state.config.economy.chassisTradeIn && CATALOG[id]?.category === 'chassis') return Math.floor(unitBasis(state, team, id, paid, inv));
  const base = marketSellPrice(state, team, id);
  const cap = state.config.economy.resaleCapOfPaid;
  if (cap === undefined) return base;
  return Math.min(base, Math.floor(unitBasis(state, team, id, paid, inv) * cap));
}

/** True if `id` is a real catalog part (own property: "constructor", "__proto__" etc. are not parts). */
export function isPart(id: unknown): id is string {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(CATALOG, id);
}

/**
 * Highest price paid among the owned units of `id`. Units without a recorded price (gifts, sponsor parts, or
 * inventory from before cost tracking) count as free once the recorded ones are used up.
 */
export function unitBasis(state: SeasonState, team: TeamId, id: string, paid?: Record<string, number[]>, inv?: Record<string, number>): number {
  const s = state.teams[team];
  const list = (paid ?? s.paid ?? {})[id] ?? [];
  const have = (inv ?? s.inventory)[id] ?? 0;
  if (have <= 0) return 0;
  return list.length ? Math.max(...list) : 0;
}

/** Record the price paid for one unit (new seasons track cost basis for the resale cap). */
export function recordPaid(state: SeasonState, team: TeamId, id: string, price: number): void {
  if (state.config.economy.resaleCapOfPaid === undefined) return;
  const s = state.teams[team];
  s.paid ??= {};
  (s.paid[id] ??= []).push(Math.max(0, Math.round(price)));
}

/** Remove the basis of one sold unit (the highest, matching sellPrice). Mutates `paid`. */
export function dropPaid(paid: Record<string, number[]>, id: string): void {
  const list = paid[id];
  if (!list?.length) return;
  let i = 0;
  list.forEach((x, k) => { if (x > list[i]) i = k; });
  list.splice(i, 1);
  if (!list.length) delete paid[id];
}

export function isAuctionPart(id: string): boolean {
  return CATALOG[id]?.tier === 3;
}

/** Teams owning at least one unit of a part. */
export function owners(state: SeasonState, id: string): TeamId[] {
  // Borrowed units (part loans) do not make a team an owner.
  return TEAM_IDS.filter((t) => (state.teams[t].inventory[id] ?? 0) - (state.teams[t].borrowed?.[id] ?? 0) > 0);
}

/**
 * Move the market for a new round (rounds 2+ use the previous round's purchases) and apply random shocks.
 * Returns the notable price moves for the round intro.
 */
export function moveMarket(state: SeasonState, rng: Rng, prevBought: Record<string, number> | null): MarketNote[] {
  const m = state.config.market;
  const before: Record<string, number> = {};
  for (const p of PARTS) before[p.id] = marketPrice(state, p.id);
  const reasons: Record<string, string> = {};
  if (prevBought) {
    for (const p of PARTS) {
      let x = state.market[p.id] ?? 1;
      const n = prevBought[p.id] ?? 0;
      if (n > 0) { x *= 1 + m.risePerUnit * n; reasons[p.id] = `demand: ${n} bought last round`; }
      else x *= 1 - m.fallIfUnsold;
      x += (1 - x) * m.drift;
      state.market[p.id] = clamp(x, m.minMult, m.maxMult);
    }
  }
  const nShocks = rng.int(m.shocks[0], m.shocks[1]);
  const pool = PARTS.map((p) => p.id);
  rng.shuffle(pool);
  for (const id of pool.slice(0, nShocks)) {
    const sale = rng.chance(0.5);
    state.market[id] = clamp((state.market[id] ?? 1) * (sale ? 1 - m.shockSize : 1 + m.shockSize), m.minMult, m.maxMult);
    reasons[id] = sale ? 'flash sale' : 'supply shortage';
  }
  for (const id of Object.keys(state.market)) state.market[id] = Math.round(state.market[id] * 1000) / 1000;

  const notes: MarketNote[] = [];
  for (const p of PARTS) {
    const oldPrice = before[p.id];
    const newPrice = marketPrice(state, p.id);
    const shock = reasons[p.id] === 'flash sale' || reasons[p.id] === 'supply shortage';
    if (shock || Math.abs(newPrice - oldPrice) / oldPrice >= 0.1) {
      notes.push({ id: p.id, name: p.name, oldPrice, newPrice, reason: reasons[p.id] ?? (newPrice < oldPrice ? 'nobody is buying' : 'price recovering') });
    }
  }
  notes.sort((a, b) => Number(isShock(b)) - Number(isShock(a)) || Math.abs(b.newPrice - b.oldPrice) / b.oldPrice - Math.abs(a.newPrice - a.oldPrice) / a.oldPrice);
  return notes.slice(0, 10);
}

function isShock(n: MarketNote): boolean {
  return n.reason === 'flash sale' || n.reason === 'supply shortage';
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}

/** Roll the round's general stock, private offers and auction lots. */
export function rollStock(state: SeasonState, rng: Rng): void {
  const cfg = state.config;
  const core = PARTS.filter((p) => p.core && p.tier < 3).map((p) => p.id);
  const rest = PARTS.filter((p) => !p.core && p.tier < 3).map((p) => p.id);
  rng.shuffle(rest);
  const nRest = Math.round(rest.length * cfg.shop.stockFraction);
  const stocked = rest.slice(0, nRest);
  const unstocked = rest.slice(nRest);
  state.round.stock = [...core, ...stocked].sort(byCatalogOrder);

  const offers = allocateOffers(state, unstocked, cfg.shop.privateOffers, rng);
  for (const t of TEAM_IDS) state.teams[t].offers = offers[t].sort(byCatalogOrder);

  let t3 = PARTS.filter((p) => p.tier === 3).map((p) => p.id);
  if (cfg.auction.maxOwners > 0) t3 = t3.filter((id) => owners(state, id).length < cfg.auction.maxOwners);
  rng.shuffle(t3);
  // Season 2: a fixed number of general lots (`auction.lots`) when set; otherwise a fraction of the tier-3 catalog.
  const nLots = Math.min(t3.length, cfg.auction.lots !== undefined ? Math.max(0, cfg.auction.lots) : Math.max(1, Math.round(PARTS.filter((p) => p.tier === 3).length * cfg.auction.lotFraction)));
  const general = t3.slice(0, nLots).sort(byCatalogOrder);
  // With a production cap, a lot never offers more units than there are owner places left.
  const unitsFor = (id: string, n: number) =>
    cfg.auction.maxOwners > 0 ? Math.min(n, cfg.auction.maxOwners - owners(state, id).length) : n;
  const lots: AuctionLot[] = general.map((id) => ({
    part: id, name: CATALOG[id].name, units: unitsFor(id, cfg.auction.unitsPerLot), reserve: Math.round(marketPrice(state, id) * (cfg.auction.reserveMult ?? 1)), bids: [],
  }));
  if (cfg.auction.showcase && t3.length > nLots) {
    const id = t3[nLots];
    lots.push({ part: id, name: CATALOG[id].name, units: 1, reserve: Math.round(CATALOG[id].cost * cfg.auction.showcaseReserve), showcase: true, bids: [] });
  }
  state.round.lots = lots;
}

/**
 * Private offers: dealt round-robin so the teams' offers differ (no part offered twice while the pool lasts), leaning
 * away from parts many teams already own, parts the team owns itself, and families already in the team's offers.
 */
function allocateOffers(state: SeasonState, pool: string[], n: number, rng: Rng): Record<TeamId, string[]> {
  const out = Object.fromEntries(TEAM_IDS.map((t) => [t, [] as string[]])) as Record<TeamId, string[]>;
  const noise: Record<string, number> = {};
  for (const id of pool) noise[id] = rng.next();
  const nOwners: Record<string, number> = {};
  for (const id of pool) nOwners[id] = owners(state, id).length;
  const given = new Map<string, number>();
  const order = rng.shuffle([...TEAM_IDS]);
  const fam = (id: string) => familyOf(id) ?? CATALOG[id]?.category ?? '';
  for (let k = 0; k < n; k++) {
    for (const t of order) {
      const mine = out[t];
      // Parts already offered to other teams rank last (each extra copy costs more), so offers differ while the pool lasts.
      const score = (id: string) => (given.get(id) ?? 0) * 10 + nOwners[id] + ((state.teams[t].inventory[id] ?? 0) > 0 ? 3 : 0) + (mine.some((x) => fam(x) === fam(id)) ? 1.5 : 0) + noise[id];
      const cands = pool.filter((id) => !mine.includes(id));
      if (!cands.length) continue;
      cands.sort((a, b) => score(a) - score(b) || byCatalogOrder(a, b));
      mine.push(cands[0]);
      given.set(cands[0], (given.get(cands[0]) ?? 0) + 1);
    }
  }
  return out;
}

const ORDER: Record<string, number> = Object.fromEntries(PARTS.map((p, i) => [p.id, i]));
export function byCatalogOrder(a: string, b: string): number {
  return (ORDER[a] ?? 999) - (ORDER[b] ?? 999);
}

export interface Bid {
  team: TeamId;
  /** Index of the lot in state.round.lots. */
  lot: number;
  bid: number;
  /** Position in the team's own order list (lower = preferred). */
  pref: number;
}

/**
 * First-price sealed-bid resolution with at most `maxWins` units per team.
 * Deferred acceptance: each team proposes to its lots in its own order; every lot keeps its best `units` bids
 * (higher bid first, ties to the lower-ranked team). A team therefore keeps the first lot in its own list it can win,
 * and the units it would also have won pass to the next bidder.
 * `rank`: current standings (1 = leader). Returns winning bids.
 */
export function resolveAuctions(lots: { units: number }[], bids: Bid[], rank: Record<string, number>, maxWins = 1): Bid[] {
  const better = (a: Bid, b: Bid) => b.bid - a.bid || (rank[b.team] ?? 0) - (rank[a.team] ?? 0) || a.team.localeCompare(b.team);
  const byTeam = new Map<TeamId, Bid[]>();
  for (const b of bids) {
    if (!byTeam.has(b.team)) byTeam.set(b.team, []);
    byTeam.get(b.team)!.push(b);
  }
  for (const list of byTeam.values()) list.sort((a, b) => a.pref - b.pref);
  const held: Bid[][] = lots.map(() => []);
  const next = new Map<TeamId, number>();
  const wins = new Map<TeamId, number>();
  for (const t of byTeam.keys()) { next.set(t, 0); wins.set(t, 0); }
  let changed = true;
  while (changed) {
    changed = false;
    for (const [t, list] of byTeam) {
      while ((wins.get(t) ?? 0) < maxWins && (next.get(t) ?? 0) < list.length) {
        const b = list[next.get(t)!];
        next.set(t, next.get(t)! + 1);
        const h = held[b.lot];
        if (h.some((x) => x.team === t)) continue;
        h.push(b);
        h.sort(better);
        wins.set(t, (wins.get(t) ?? 0) + 1);
        changed = true;
        if (h.length > lots[b.lot].units) {
          const out = h.pop()!;
          wins.set(out.team, (wins.get(out.team) ?? 1) - 1);
        }
      }
    }
  }
  return held.flat();
}
