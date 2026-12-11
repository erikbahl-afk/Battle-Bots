// Scripted team principals: simple, distinct personalities built on the archetype ladders.
// They exist for dry runs, economy sims and as a fallback. Plausible beats clever.
import { lobbying, scriptedPreference, scriptedVote } from '../council';
import { acceptProblem, fitOn, partRecipientEscrow, partSenderEscrow, scriptedPartOffer } from '../trades';
import { boostItems, boostsOn } from '../boosts';
import { CATALOG } from '../../data/catalog';
import { DEFAULT_TACTICS, buildStats, slotList, validateBuild, validateTactics } from '../../engine/index';
import { ARCH } from '../../lab/archetypes';
import type { Archetype } from '../../lab/archetypes';
import { Rng, hashStr } from '../../shared/rng';
import { TEAMS } from '../../shared/teams';
import { TEAM_IDS } from '../../shared/types';
import type { BotBuild, ChassisDef, DealOffer, Facing, MountFacing, Tactics, TeamId } from '../../shared/types';
import type { UpgradeId } from '../config';
import type { DiplomacyDecision, FinaleDecision, PitDecision, WorkshopDecision } from '../decisions';
import { isAuctionPart, shopPrice } from '../market';
import { planPit } from '../pit';
import { fallbackBuild } from '../phases';
import { remainingSponsors } from '../draft';
import type { DraftDecision } from '../draft';
import { familyOf } from '../sponsors';
import { available, phaseKey, standings } from '../state';
import { auctionPhaseOn, bargains, boardOn, feat, hasDiplomacy, scriptedBoardOrders } from '../base';
import type { AuctionDecision } from '../base';
import type { SeasonState } from '../state';

export interface Personality {
  team: TeamId;
  style: string;
  /** Archetype ids, cheap → expensive. Missing ids (catalog/lab changes) are skipped. */
  ladder: string[];
  /** Team-specific bot names for rungs another team also uses (archetype id → name). */
  names?: Record<string, string>;
  upgrades: UpgradeId[];
  /** Chance per round to buy the next upgrade when it can afford it. */
  upgradeChance: number;
  /** Bid = reserve × (1 + aggro), capped by funds. */
  bidAggro: number;
  deal: 'payer' | 'pacter' | 'hirer' | 'trader' | 'talker';
  /** Chance to attach a deal to the message. */
  dealChance: number;
  acceptPayment: number;
  acceptPact: number;
  /** Chance to quietly break an accepted pact (truce that expires early). */
  betray: number;
  lines: { taunt: string[]; plea: string[]; pact: string[]; hire: string[]; statement: string[] };
}

export const PERSONALITIES: Record<TeamId, Personality> = {
  KOR: {
    team: 'KOR', style: 'spinner purist', ladder: ['flail', 'drum', 'shell', 'bar'], names: { bar: 'Tiger Sweep' }, upgrades: ['pit_crew', 'telemetry', 'pit_crew'],
    upgradeChance: 0.5, bidAggro: 0.25, deal: 'pacter', dealChance: 0.5, acceptPayment: 0.6, acceptPact: 0.7, betray: 0.1,
    lines: {
      taunt: ['Our blades are spinning. Yours?', 'Stay close. It will be quick.'],
      plea: ['Leave us alone and the money is yours.'],
      pact: ['Neighbours should not fight. Bond on it?', 'Let the others bleed first. Deal?'],
      hire: ['Hit the leader hard and get paid.'],
      statement: ['Energy is everything. We spin up, we hit, we repeat.', 'A heavier weapon, the same patience.', 'We trust the spinner. We always have.'],
    },
  },
  JPN: {
    team: 'JPN', style: 'precision gunnery', ladder: ['nailer', 'sniper', 'turret', 'railgun'], upgrades: ['telemetry', 'scouting', 'machine_shop'],
    upgradeChance: 0.55, bidAggro: 0.15, deal: 'trader', dealChance: 0.45, acceptPayment: 0.7, acceptPact: 0.5, betray: 0.05,
    lines: {
      taunt: ['We see you from across the arena.', 'Distance is a weapon. Keep yours.'],
      plea: ['A small fee for a quiet battle.'],
      pact: ['A clean alliance until the final two?'],
      hire: ['Damage the leader. We pay on delivery.'],
      statement: ['Range, patience, accuracy. The data says this works.', 'We measured last battle. We adjusted.', 'Every shot is a calculation.'],
    },
  },
  GER: {
    team: 'GER', style: 'heavy engineering', ladder: ['hammer', 'crusher', 'emp'], upgrades: ['machine_shop', 'pit_crew', 'machine_shop'],
    upgradeChance: 0.6, bidAggro: 0.35, deal: 'hirer', dealChance: 0.4, acceptPayment: 0.5, acceptPact: 0.4, betray: 0.15,
    lines: {
      taunt: ['Quality wins. Bring your best.', 'Our bot was built to last. Yours?'],
      plea: ['Avoid us. We pay for efficiency.'],
      pact: ['A sensible arrangement. Bonded, of course.'],
      hire: ['The leader is too comfortable. Fix that.'],
      statement: ['Robust parts, honest armour, no shortcuts.', 'Heavier, tougher, better.', 'The machine shop never sleeps.'],
    },
  },
  USA: {
    team: 'USA', style: 'big-hit showman', ladder: ['bruiser', 'disc', 'bar'], upgrades: ['sponsorship', 'pit_crew', 'sponsorship'],
    upgradeChance: 0.6, bidAggro: 0.5, deal: 'payer', dealChance: 0.5, acceptPayment: 0.8, acceptPact: 0.45, betray: 0.25,
    lines: {
      taunt: ['Hope your armour is insured.', 'We hit hardest. Ask anyone.'],
      plea: ['Skip us this time. Cash says thanks.'],
      pact: ['You and us against the world?'],
      hire: ['Wreck the leader. We pay big.'],
      statement: ['Bigger hits, bigger show.', 'We came to entertain and to win.', 'The crowd wants carnage. We deliver.'],
    },
  },
  FRA: {
    team: 'FRA', style: 'thermal tactician', ladder: ['flamer', 'laser', 'inferno', 'plasma'], upgrades: ['scouting', 'telemetry', 'scouting'],
    upgradeChance: 0.5, bidAggro: 0.3, deal: 'pacter', dealChance: 0.55, acceptPayment: 0.6, acceptPact: 0.65, betray: 0.35,
    lines: {
      taunt: ['It is getting warm in here.', 'Your weapons will overheat. Ours will not.'],
      plea: ['Look elsewhere today. You will be paid.'],
      pact: ['An alliance, bonded? Elegant, no?', 'Together until the end. Bond on it.'],
      hire: ['Make the leader burn. We pay.'],
      statement: ['Heat is patient. So are we.', 'We cook them slowly and keep our distance.', 'A little fire changes every fight.'],
    },
  },
  BRA: {
    team: 'BRA', style: 'scrappy opportunist', ladder: ['saw', 'tesla', 'harpoon', 'artillery'], upgrades: ['sponsorship', 'scouting', 'pit_crew'],
    upgradeChance: 0.5, bidAggro: 0.2, deal: 'hirer', dealChance: 0.5, acceptPayment: 0.85, acceptPact: 0.55, betray: 0.2,
    lines: {
      taunt: ['We bite from behind. Watch your back.', 'Small budget, sharp teeth.'],
      plea: ['Not us today, friend. Paid well.'],
      pact: ['Friends until the final two?'],
      hire: ['Go after the leader. We pay.'],
      statement: ['We fight smart because we must.', 'Every credit counts. Every hit too.', 'The underdog has teeth.'],
    },
  },
};

function rngFor(state: SeasonState, team: TeamId, salt = ''): Rng {
  return new Rng(hashStr(`${state.seed}:${phaseKey(state.cursor)}:${team}:mgr${salt}`));
}

const LADDERS = new Map<TeamId, Archetype[]>();
/** The team's archetype rungs (memoised, so rung identity is stable), renamed where the personality says so. */
function ladder(p: Personality): Archetype[] {
  let lad = LADDERS.get(p.team);
  if (!lad) {
    lad = p.ladder.map((id) => {
      const a = ARCH[id];
      const name = p.names?.[id];
      return a && name ? { ...a, build: { ...a.build, name } } : a;
    }).filter((a): a is Archetype => !!a);
    LADDERS.set(p.team, lad);
  }
  return lad;
}

function partsOf(b: BotBuild): string[] {
  return slotList(b).map((s) => s.partId);
}

function missing(b: BotBuild, inv: Record<string, number>): string[] {
  const left = { ...inv };
  const out: string[] = [];
  for (const id of partsOf(b)) {
    if ((left[id] ?? 0) > 0) left[id]--;
    else out.push(id);
  }
  return out;
}

const CAT_ORDER = ['chassis', 'drive', 'motor', 'power', 'controller', 'weapon', 'sensor', 'armor', 'module'];
const byImportance = (a: string, b: string) => CAT_ORDER.indexOf(CATALOG[a].category) - CAT_ORDER.indexOf(CATALOG[b].category);

/** First rung not fully owned (null if the whole ladder is owned). */
function targetRung(state: SeasonState, p: Personality): Archetype | null {
  const inv = state.teams[p.team].inventory;
  const lad = ladder(p);
  let best = -1;
  lad.forEach((a, i) => { if (missing(a.build, inv).length === 0) best = i; });
  return lad[best + 1] ?? null;
}

// ───────────── workshop ─────────────

export function scriptedWorkshop(state: SeasonState, team: TeamId): WorkshopDecision {
  const p = PERSONALITIES[team];
  const s = state.teams[team];
  const rng = rngFor(state, team);
  let funds = available(state, team);
  const buy: WorkshopDecision['buy'] = [];
  const sell: string[] = [];
  const upgrades: UpgradeId[] = [];
  const target = targetRung(state, p);
  const need = target ? missing(target.build, s.inventory).sort(byImportance) : [];
  // Pre-buy for the rung after the target too (its parts may not be in stock later).
  const lad0 = ladder(p);
  const after = target ? lad0[lad0.indexOf(target) + 1] : undefined;
  if (after) {
    const inv2 = { ...s.inventory };
    for (const id of partsOf(target!.build)) inv2[id] = (inv2[id] ?? 0) + 1;
    for (const id of missing(after.build, inv2).sort(byImportance)) need.push(id);
  }
  const shopNeed = need.filter((id) => !isAuctionPart(id));
  const shopCost = shopNeed.reduce((a, id) => a + (inStock(state, team, id) ? shopPrice(state, team, id, s.offers.includes(id)) : 0), 0);

  // Upgrades: from round 2, when there is money to spare.
  const nextUp = p.upgrades.find((u) => state.config.basecamp[u]?.enabled && (s.basecamp[u] ?? 0) < (p.upgrades.filter((x) => x === u).length));
  const rich = funds > 1800;
  if (state.cursor.round >= 2 && nextUp && (rich || rng.chance(p.upgradeChance))) {
    const lvl = (s.basecamp[nextUp] ?? 0) + 1;
    const cost = state.config.basecamp[nextUp].cost[lvl - 1];
    if (cost !== undefined && funds - cost >= Math.min(shopCost, 400)) { upgrades.push(nextUp); funds -= cost; }
  }
  if (funds > 2600) {
    // Money in the bank does not win battles: buy any other useful upgrade.
    for (const u of ['pit_crew', 'telemetry', 'scouting', 'machine_shop'] as UpgradeId[]) {
      const lvl = (s.basecamp[u] ?? 0) + (upgrades.includes(u) ? 1 : 0) + 1;
      const cost = state.config.basecamp[u]?.enabled ? state.config.basecamp[u].cost[lvl - 1] : undefined;
      if (cost !== undefined && funds - cost > 1800) { upgrades.push(u); funds -= cost; break; }
    }
  }
  // Sell parts that no rung at or above the best owned rung uses.
  const lad = ladder(p);
  const owned = lad.filter((a) => missing(a.build, s.inventory).length === 0);
  if (owned.length && rng.chance(0.6)) {
    const keepFrom = lad.indexOf(owned[owned.length - 1]);
    const keep: Record<string, number> = {};
    for (const a of lad.slice(keepFrom)) {
      const cnt: Record<string, number> = {};
      for (const id of partsOf(a.build)) cnt[id] = (cnt[id] ?? 0) + 1;
      for (const [id, n] of Object.entries(cnt)) keep[id] = Math.max(keep[id] ?? 0, n);
    }
    for (const [id, n] of Object.entries(s.inventory)) for (let k = keep[id] ?? 0; k < n; k++) sell.push(id);
  }
  // For-sale board (seasons with the board): spares are listed instead of sold; needed parts at a bargain are bought first.
  let board: ReturnType<typeof scriptedBoardOrders> | undefined;
  if (boardOn(state)) {
    board = scriptedBoardOrders(state, team, sell.splice(0), (x) => rng.chance(x));
    for (const l of bargains(state, team, need)) if (l.price <= funds) { buy.push({ listing: l.id }); funds -= l.price; need.splice(need.indexOf(l.part), 1); }
  }
  // Shop parts for the target rung first, then sealed bids, then pre-buys for the rung after (minus what the bids need).
  const nTarget = target ? missing(target.build, s.inventory).length : 0;
  const shopBuy = (ids: string[], budget: number) => {
    for (const id of ids) {
      if (!inStock(state, team, id)) continue;
      const price = shopPrice(state, team, id, s.offers.includes(id));
      if (price <= budget && price <= funds) { buy.push({ part: id, qty: 1 }); funds -= price; budget -= price; }
    }
  };
  shopBuy(need.slice(0, nTarget).filter((id) => !isAuctionPart(id)), Infinity);
  // Auctions: tier-3 parts the ladder needs (target rung first, then later rungs; showcase included).
  // Several bids are fine: the league keeps only the first one won, in list order.
  const wanted = need.filter((id) => isAuctionPart(id) && state.round.lots.some((l) => l.part === id));
  for (const a of lad) for (const id of partsOf(a.build)) if (isAuctionPart(id) && !wanted.includes(id) && !(s.inventory[id] > 0) && state.round.lots.some((l) => l.part === id)) wanted.push(id);
  const bids: WorkshopDecision['buy'] = [];
  for (const id of auctionPhaseOn(state) ? [] : wanted.slice(0, 3)) {
    const lot = state.round.lots.find((l) => l.part === id)!;
    let bid = Math.round(lot.reserve * (1 + p.bidAggro * rng.range(0.5, 1.5)));
    if (funds > 1500) bid = Math.max(bid, Math.round(Math.min(funds * 0.45, lot.reserve * 2.2)));
    bid = Math.min(funds, bid);
    if (bid >= lot.reserve) bids.push({ part: id, qty: 1, bid });
  }
  const keepForBids = Math.max(0, ...bids.map((b) => b.bid ?? 0));
  shopBuy(need.slice(nTarget).filter((id) => !isAuctionPart(id)), Math.max(0, funds - keepForBids));
  buy.push(...bids);
  const venue = state.round.venuePicker === team ? state.round.venueOptions[rng.int(0, state.round.venueOptions.length - 1)] : undefined;
  const statement = target
    ? `${rng.pick(p.lines.statement)} Next up: ${target.build.name}.`
    : rng.pick(p.lines.statement);
  const lesson = state.cursor.round >= 2 ? scriptedLesson(state, team) : undefined;
  const council = scriptedVote(state, team);
  return { buy, sell, ...(board ? { board } : {}), upgrades, ...(venue ? { venue } : {}), ...(council ? { council } : {}), statement, ...(lesson ? { lesson } : {}), notes: `Ladder target: ${target?.id ?? 'complete'}.` };
}

/** Auction phase (before the shop opens): bid on tier-3 lots the ladder needs, keeping money for the shop parts. */
export function scriptedAuction(state: SeasonState, team: TeamId): AuctionDecision {
  const p = PERSONALITIES[team];
  const s = state.teams[team];
  const rng = rngFor(state, team, 'auction');
  const lad = ladder(p);
  const target = targetRung(state, p);
  const shopNeed = target ? missing(target.build, s.inventory).filter((id) => !isAuctionPart(id)) : [];
  let funds = Math.max(0, available(state, team) - shopNeed.reduce((a, id) => a + (CATALOG[id]?.cost ?? 0), 0));
  const wanted: string[] = [];
  for (const a of lad) for (const id of partsOf(a.build)) if (isAuctionPart(id) && !wanted.includes(id) && !(s.inventory[id] > 0) && state.round.lots.some((l) => l.part === id)) wanted.push(id);
  const bids: AuctionDecision['bids'] = [];
  for (const id of wanted.slice(0, 3)) {
    const lot = state.round.lots.find((l) => l.part === id)!;
    let bid = Math.round(lot.reserve * (1 + p.bidAggro * rng.range(0.5, 1.5)));
    if (funds > 1500) bid = Math.max(bid, Math.round(Math.min(funds * 0.45, lot.reserve * 2.2)));
    bid = Math.min(funds, bid);
    if (bid >= lot.reserve) bids.push({ part: id, bid });
  }
  return { bids, statement: bids.length ? `We want the ${CATALOG[bids[0].part]?.name ?? bids[0].part}. ${rng.pick(p.lines.statement)}` : rng.pick(p.lines.statement), notes: s.notes };
}

function inStock(state: SeasonState, team: TeamId, id: string): boolean {
  return state.round.stock.includes(id) || state.teams[team].offers.includes(id);
}

// ───────────── pit ─────────────

/** Best build the team can field: the target rung with substitutes, or the best fully-owned rung, or a starter. */
export function bestBuild(state: SeasonState, team: TeamId): { build: BotBuild; arch: Archetype | null } | null {
  const p = PERSONALITIES[team];
  const inv = state.teams[team].inventory;
  const lad = ladder(p);
  const options: { build: BotBuild; arch: Archetype | null; cost: number }[] = [];
  const target = targetRung(state, p);
  for (const a of lad) {
    if (missing(a.build, inv).length === 0) options.push({ build: clone(a.build), arch: a, cost: buildStats(a.build).cost });
    else if (a === target) {
      // Only the next rung gets a prototype built from what is already in the garage.
      const h = hybrid(a.build, lad.slice(0, lad.indexOf(a)).map((x) => x.build), inv);
      if (h) {
        const proto = `${a.build.name} Proto`;
        h.name = proto.length <= 24 ? proto : a.build.name;
        options.push({ build: h, arch: a, cost: buildStats(h).cost });
      }
    }
  }
  options.sort((x, y) => y.cost - x.cost);
  return options[0] ?? null;
}

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x));
}

/** Target build with missing parts replaced by owned ones (or dropped when optional). */
function hybrid(target: BotBuild, lower: BotBuild[], inv: Record<string, number>): BotBuild | null {
  const left = { ...inv };
  const take = (id: string | null | undefined) => {
    if (!id) return false;
    if ((left[id] ?? 0) > 0) { left[id]--; return true; }
    return false;
  };
  const b: BotBuild = clone(target);
  const ownedOf = (cat: string) => Object.keys(left).filter((id) => left[id] > 0 && CATALOG[id]?.category === cat).sort((x, y) => CATALOG[y].cost - CATALOG[x].cost);
  for (const k of ['chassis', 'drive', 'motor', 'power', 'controller'] as const) {
    if (take(b[k])) continue;
    const alt = ownedOf(k)[0];
    if (!alt) return null;
    b[k] = alt;
    take(alt);
  }
  if (b.sensor && !take(b.sensor)) { const alt = ownedOf('sensor')[0]; b.sensor = alt ?? null; if (alt) take(alt); }
  for (const f of Object.keys(b.armor) as Facing[]) {
    if (take(b.armor[f])) continue;
    const alt = lower.map((l) => l.armor[f]).find((id) => id && (left[id] ?? 0) > 0) ?? ownedOf('armor')[0];
    b.armor[f] = alt ?? null;
    if (alt) take(alt);
  }
  for (const f of Object.keys(b.mounts) as MountFacing[]) {
    b.mounts[f] = (b.mounts[f] ?? []).map((id) => {
      if (take(id)) return id;
      const alt = lower.flatMap((l) => l.mounts[f] ?? []).find((x) => x && (left[x] ?? 0) > 0) ?? null;
      if (alt) take(alt);
      return alt;
    });
  }
  b.bays = b.bays.filter((id) => take(id));
  // Shed optional parts until it is legal.
  const drop: (() => void)[] = [
    () => { b.bays.pop(); },
    () => { const f = (Object.keys(b.armor) as Facing[]).reverse().find((x) => b.armor[x]); if (f) b.armor[f] = null; },
    () => { b.sensor = null; },
  ];
  for (let i = 0; i < 12 && validateBuild(b, inv).length; i++) drop[i % drop.length]();
  if (validateBuild(b, inv).length) return null;
  if (!slotList(b).some((s) => s.def.category === 'weapon')) {
    // No weapon carried over: put the priciest owned weapon on the first hardpoint that takes it.
    const ch = CATALOG[b.chassis] as ChassisDef;
    outer: for (const id of ownedOf('weapon')) {
      for (const f of Object.keys(ch.mounts) as MountFacing[]) {
        const pts = ch.mounts[f] ?? [];
        for (let i = 0; i < pts.length; i++) {
          if (b.mounts[f]?.[i]) continue;
          const arr = [...(b.mounts[f] ?? [])];
          while (arr.length < pts.length) arr.push(null);
          arr[i] = id;
          const prev = b.mounts[f];
          b.mounts[f] = arr;
          if (validateBuild(b, inv).length === 0) break outer;
          b.mounts[f] = prev;
        }
      }
    }
  }
  const weapons = slotList(b).filter((s) => s.def.category === 'weapon').length;
  return weapons > 0 ? b : null;
}

export function scriptedPit(state: SeasonState, team: TeamId): PitDecision {
  const p = PERSONALITIES[team];
  const s = state.teams[team];
  const rng = rngFor(state, team);
  let build: BotBuild;
  if (state.cursor.battle > 1 && s.lastBuild && validateBuild(s.lastBuild, s.inventory).length === 0) build = s.lastBuild;
  else {
    const best = bestBuild(state, team);
    build = best?.build ?? s.lastBuild ?? clone(ARCH[p.ladder[0]]?.build ?? s.lastBuild!);
    if (planPit(state, team, build).errors.length && s.lastBuild) build = s.lastBuild;
  }
  if (validateBuild(build, s.inventory).length || planPit(state, team, build).errors.length) build = fallbackBuild(state, team);
  const message = feat(state).message ? makeMessage(state, team, rng) : null;
  // Second offer slot: sometimes a trade, loan, buy request or borrow request (so sims exercise them).
  const left = available(state, team) - (message?.deal?.kind === 'pact' || message?.deal?.kind === 'payment' ? message.deal.amount : 0);
  const po = rng.chance(0.35) ? scriptedPartOffer(state, team, (xs) => rng.pick(xs), (x) => rng.chance(x), Math.max(0, left)) : null;
  const partDeal = po ? { to: po.to, ...po.deal } : null;
  // A one-battle boost now and then when there is spare cash.
  const spare = left - (po ? partSenderEscrow(po.deal) : 0);
  const boost = boostsOn(state) && spare >= 300 && rng.chance(0.35) ? rng.pick(boostItems(state).filter((b) => b.price <= spare - 150)) ?? null : null;
  const lesson = s.results.length ? scriptedLesson(state, team) : undefined;
  if (!hasDiplomacy(state)) {
    // No diplomacy phase: the plan is written in the pit (final).
    const best = ladder(p).find((a) => validateTactics(a.tactics, build).errors.length === 0 && sameWeapons(a.build, build))
      ?? ladder(p).find((a) => validateTactics(a.tactics, build).errors.length === 0);
    const tactics: Tactics = clone(best?.tactics ?? DEFAULT_TACTICS);
    return { build, tactics, ...(boost ? { boost: boost.id } : {}), statement: rng.pick(p.lines.statement), ...(lesson ? { lesson } : {}), notes: s.notes };
  }
  return { build, message, ...(partDeal ? { partDeal: partDeal as never } : {}), ...(boost ? { boost: boost.id } : {}) /* raw decision shape: {to, kind, ...} */, statement: rng.pick(p.lines.statement), ...(lesson ? { lesson } : {}), notes: s.notes };
}

function makeMessage(state: SeasonState, team: TeamId, rng: Rng): PitDecision['message'] {
  const p = PERSONALITIES[team];
  const st = standings(state);
  const others = TEAM_IDS.filter((t) => t !== team);
  const leader = st.find((r) => r.team !== team)!.team;
  const myIdx = st.findIndex((r) => r.team === team);
  const neighbour = st[myIdx === 0 ? 1 : myIdx - 1].team;
  const last = state.lastResult;
  const attacker = last ? [...others].sort((a, b) => (last.damage[b]?.[team] ?? 0) - (last.damage[a]?.[team] ?? 0))[0] : rng.pick(others);
  const avail = available(state, team);
  const wantDeal = avail >= 300 && rng.chance(p.dealChance);
  const style = p.deal === 'trader' ? rng.pick(['payer', 'pacter', 'hirer'] as const) : p.deal;
  const amt = (lo: number, hi: number) => Math.min(Math.round(rng.range(lo, hi) / 10) * 10, Math.floor(avail * 0.4), state.config.deals.maxAmount);
  if (wantDeal && style === 'payer') {
    const offer: DealOffer = { kind: 'payment', amount: amt(60, 140), condition: { type: 'spare' } };
    if (offer.amount > 0) return { to: attacker, text: rng.pick(p.lines.plea), deal: offer };
  }
  if (wantDeal && style === 'pacter') {
    const offer: DealOffer = { kind: 'pact', amount: amt(60, 160) };
    if (offer.amount > 0) return { to: neighbour, text: rng.pick(p.lines.pact), deal: offer };
  }
  if (wantDeal && style === 'hirer' && leader !== team) {
    const gun = rng.pick(others.filter((t) => t !== leader));
    const kill = rng.chance(0.3);
    const offer: DealOffer = { kind: 'payment', amount: amt(kill ? 120 : 80, kill ? 220 : 160), condition: kill ? { type: 'kill', target: leader } : { type: 'damage', target: leader, min: 120 } };
    if (offer.amount > 0) return { to: gun, text: rng.pick(p.lines.hire).replace('the leader', TEAMS[leader].country), deal: offer };
  }
  // Grudge wager against the rival we beat most often head to head (sometimes).
  if (avail >= 200 && rng.chance(0.12) && state.teams[team].results.length) {
    const beat = others.filter((t) => { const r = state.teams[team].results.slice(-1)[0]; const o = state.teams[t].results.slice(-1)[0]; return r && o && r.place < o.place; });
    if (beat.length) {
      const offer: DealOffer = { kind: 'wager', amount: amt(50, 150), on: rng.chance(0.5) ? 'outlast' : 'damage' };
      if (offer.amount >= (state.config.deals.minAmount ?? 1)) return { to: rng.pick(beat), text: 'We beat you last time. Wager on it?', deal: offer };
    }
  }
  // League council lobbying and part trades/loans (sometimes), so sims exercise them.
  const lobby = lobbying(state);
  if (lobby && avail >= 200 && rng.chance(0.15)) {
    const motion = scriptedPreference(state, team, lobby);
    const offer: DealOffer = { kind: 'payment', amount: amt(60, 150), condition: { type: 'vote', motion } };
    if (offer.amount >= (state.config.deals.minAmount ?? 1)) return { to: rng.pick(others.filter((t) => t !== leader)), text: `Vote ${motion} at the council. We pay.`, deal: offer };
  }
  return { to: rng.chance(0.5) ? leader : rng.pick(others), text: rng.pick(p.lines.taunt), deal: null };
}

// ───────────── diplomacy ─────────────

export function scriptedDiplomacy(state: SeasonState, team: TeamId): DiplomacyDecision {
  const p = PERSONALITIES[team];
  const s = state.teams[team];
  const rng = rngFor(state, team);
  const build = s.build!;
  const best = ladder(p).find((a) => validateTactics(a.tactics, build).errors.length === 0 && sameWeapons(a.build, build))
    ?? ladder(p).find((a) => validateTactics(a.tactics, build).errors.length === 0);
  const tactics: Tactics = clone(best?.tactics ?? DEFAULT_TACTICS);
  const maxRules = (CATALOG[build.controller] as { maxRules?: number }).maxRules ?? 5;
  const truces: NonNullable<Tactics['truces']> = [];
  const answers: { from: TeamId; accept: boolean; part?: boolean }[] = [];
  const reactions: DiplomacyDecision['reactions'] = [];
  const avail0 = available(state, team);
  let availLeft = avail0;
  const leader = standings(state)[0].team;
  for (const d of state.battle.deals.filter((x) => x.to === team)) {
    let accept = false;
    if (d.offer.kind === 'pact') {
      accept = d.offer.amount <= availLeft * 0.5 && rng.chance(d.from === leader ? p.acceptPact * 0.5 : p.acceptPact);
      if (accept) {
        availLeft -= d.offer.amount;
        const treacherous = rng.chance(p.betray);
        truces.push(treacherous ? { with: d.from, onlyIfDeal: true, until: `time > ${rng.int(25, 50)}` } : { with: d.from, onlyIfDeal: true, until: 'hostiles <= 1' });
        reactions.push({ about: d.from, stance: treacherous ? 'deceive' : 'accept', comment: treacherous ? 'Their bond will look good in our account.' : 'A fair bond. We hold our fire.' });
      }
    } else if (d.offer.kind === 'wager') {
      accept = d.offer.amount <= availLeft * 0.4 && rng.chance(0.5);
      if (accept) { availLeft -= d.offer.amount; reactions.push({ about: d.from, stance: 'accept', comment: 'You are on.' }); }
    } else if (d.offer.kind === 'trade' || d.offer.kind === 'loan') {
      const cost = partRecipientEscrow(d.offer);
      const gets = d.offer.kind === 'loan' ? (d.offer.borrow ? [] : [d.offer.part!]) : (d.offer.give ?? []);
      const useful = !gets.length || gets.some((id) => fitOn(state, team, id));
      accept = cost <= availLeft * 0.5 && !acceptProblem(state, d) && rng.chance(useful ? 0.7 : 0.15);
      if (accept) {
        availLeft -= cost;
        reactions.push({ about: d.from, stance: 'accept', comment: d.offer.kind === 'loan' ? 'We will take the loan.' : 'Deal on the parts.' });
      }
    } else {
      accept = rng.chance(p.acceptPayment);
      const c = d.offer.condition;
      if (accept && c?.type === 'spare') truces.push({ with: d.from, onlyIfDeal: true, until: 'hostiles <= 1' });
      if (accept && (c?.type === 'damage' || c?.type === 'kill') && tactics.rules.length < maxRules) {
        tactics.rules.unshift({ if: `alive(${c.target}) && dist(${c.target}) < 14`, do: { move: 'charge', target: c.target }, label: `Contract: ${c.target}` });
      }
      if (accept) reactions.push({ about: d.from, stance: 'accept', comment: 'Easy money.' });
    }
    if (!accept) reactions.push({ about: d.from, stance: 'reject', comment: 'Not interested.' });
    answers.push({ from: d.from, accept, part: d.offer.kind === 'trade' || d.offer.kind === 'loan' });
  }
  // Truces for deals we offered ourselves (only take effect if accepted).
  for (const d of state.battle.deals.filter((x) => x.from === team)) {
    if (d.offer.kind === 'pact') {
      const treacherous = rng.chance(p.betray);
      truces.push(treacherous ? { with: d.to, onlyIfDeal: true, until: `time > ${rng.int(25, 50)}` } : { with: d.to, onlyIfDeal: true, until: 'hostiles <= 1' });
    }
  }
  for (const m of state.battle.messages.filter((x) => x.to === team && !x.deal)) {
    reactions.push({ about: m.from, stance: rng.pick(['ignore', 'reject'] as const), comment: rng.pick(['Talk is cheap.', 'Noted.', 'We will see in the arena.']) });
  }
  if (truces.length) tactics.truces = truces;
  return { tactics, deals: answers, reactions, notes: s.notes };
}

function sameWeapons(a: BotBuild, b: BotBuild): boolean {
  const w = (x: BotBuild) => slotList(x).filter((s) => s.def.category === 'weapon').map((s) => s.partId).sort().join(',');
  return w(a) === w(b);
}

// ───────────── finale ─────────────

/** A public lesson: what the team changes or keeps next, and why (not a recap). */
function scriptedLesson(state: SeasonState, team: TeamId): string | undefined {
  const r = state.teams[team].results[state.teams[team].results.length - 1];
  if (!r) return undefined;
  if (r.place === 1) return 'We keep the same bot and plan: it wins, and changing it now would only give rivals something new to read.';
  if (r.cause !== 'survived' && r.by) return `We keep our weapons but stop drifting into open ground: we watch ${r.by} first and only commit once it is busy.`;
  if (r.dealt < r.taken) return 'We change the plan from trading hits to picking fights with damaged bots, because we lose straight exchanges.';
  return 'We keep the damage plan but add a finishing rule: switch to the weakest bot once it drops below a third of its hull.';
}

/** Sponsor draft: the package closest to the team's ladder (signature part it will use, discount on what it buys). */
export function scriptedDraft(state: SeasonState, team: TeamId): DraftDecision {
  const p = PERSONALITIES[team];
  const lad = ladder(p);
  const rem = remainingSponsors(state);
  const ids = lad.flatMap((a, i) => slotIds(a.build).map((id) => ({ id, w: 1 / (1 + i) })));
  let best = rem[0];
  let bestScore = -Infinity;
  for (const sp of rem) {
    const sig = ids.filter((x) => x.id === sp.part).reduce((a, x) => a + x.w * 400, 0);
    const disc = ids.filter((x) => familyOf(x.id) === sp.family && !isAuctionPart(x.id)).reduce((a, x) => a + x.w * (CATALOG[x.id]?.cost ?? 0) * sp.discount, 0);
    const score = sig + disc;
    if (score > bestScore) { bestScore = score; best = sp; }
  }
  return { pick: best?.id ?? '', comment: `${best?.name ?? 'Our sponsor'} fits the ${p.style} plan.`, notes: state.teams[team].notes };
}

function slotIds(b: BotBuild): string[] {
  const out = [b.chassis, b.drive, b.motor, b.power, b.controller];
  if (b.sensor) out.push(b.sensor);
  for (const v of Object.values(b.armor ?? {})) if (v) out.push(v);
  for (const arr of Object.values(b.mounts ?? {})) for (const v of arr ?? []) if (v) out.push(v);
  out.push(...(b.bays ?? []));
  return out;
}

export function scriptedFinale(state: SeasonState, team: TeamId): FinaleDecision {
  const st = standings(state);
  const row = st.find((r) => r.team === team)!;
  const p = PERSONALITIES[team];
  const text = row.rank === 1
    ? `Champions. The ${p.style} approach held up across ${state.config.rounds} rounds. We earned every point.`
    : row.rank <= 3
      ? `A podium for the ${p.style} school. We were close; next season we start the upgrades earlier.`
      : `Rank ${row.rank}. The ${p.style} plan needed more money than we earned. Lessons taken.`;
  return { reflection: text };
}

export function scriptedDecide(state: SeasonState, team: TeamId): unknown {
  switch (state.cursor.phase) {
    case 'draft': return scriptedDraft(state, team);
    case 'auction': return scriptedAuction(state, team);
    case 'workshop': return scriptedWorkshop(state, team);
    case 'pit': return scriptedPit(state, team);
    case 'diplomacy': return scriptedDiplomacy(state, team);
    case 'finale': return scriptedFinale(state, team);
    default: return undefined;
  }
}
