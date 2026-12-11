// The season state machine (DESIGN §2):
//   round_intro → workshop → per battle [battle_intro → pit → diplomacy → battle(+results)] → round_results → … → finale
// System phases run in runSystem(); agent phases (workshop, pit, diplomacy, finale) are resolved by resolveAgent()
// with one decision per team (missing/invalid → fallback).
import { VENUES, generateArena } from '../arena/generator';
import { CATALOG } from '../data/catalog';
import { C as ENGINE_C } from '../engine/constants';
import { DEFAULT_RULES, DEFAULT_TACTICS, buildStats, runBattle, starterBuild, validateBuild, validateTactics } from '../engine/index';
import { TEAMS, TEAM_LIST } from '../shared/teams';
import { TEAM_IDS } from '../shared/types';
import type {
  BattleResult, BotBuild, ChassisDef, DealRecord, DiploReaction, Entrant, PitCard, PlanCard, Replay, RoundPayout, Scene,
  Tactics, TeamId, VenueTheme, WorkshopCard,
} from '../shared/types';
import { prizeRate, roundMultiplier } from './config';
import { contractCap, hitsFromEvents, pactCap, recipientEscrow, senderEscrow, settleDeal } from './deals';
import { checkDecision, checkDiplomacy, checkPit, checkWorkshop, planWorkshop } from './decisions';
import type { DiplomacyDecision, FinaleDecision, PitDecision, WorkshopDecision } from './decisions';
import { dropPaid, marketPrice, moveMarket, recordPaid, resolveAuctions, rollStock } from './market';
import type { Bid } from './market';
import { buildChanges, planPit } from './pit';
import { draftEnabled, fallbackDraft, initDraft, resolveDraft, waitingTeams } from './draft';
import type { DraftDecision } from './draft';
import { activeInfo, councilEngine, councilRules, councilStipend, countVotes, deferVoteDeal, isVoteDeal, lobbying, openBallot, tableMotions } from './council';
import { acceptProblem, isPartDeal, partOfferLine, returnLoans, settlePartDeal } from './trades';
import { isWager, settleWager } from './wager';
import { boostSpent, buyBoost, withBoost } from './boosts';
import { runSimLab } from './simlab';
import { judgeClauses, sponsorMods, sponsorOf } from './sponsors';
import { GOALS } from './goals';
import { measureCouncil } from './councileffect';
import { venueFull } from './state';
import { applyBoardOrders, auctionPhaseOn, boardOn, buyListing, checkListingLine, emptyBoardInfo, feat, hasDiplomacy, listingInfo, openListings, resolveAuctionPhase } from './base';
import type { AuctionDecision } from './base';
import { applyMatch, standingsLeaders } from './match';
import { battleAwards, newsLines, pickChallenge, seasonAwards, judgeChallenge, commentaryLines } from './showbits';
import {
  AGENT_PHASES, addInv, available, battleRanks, dealBudget, emptyBattle, emptyRound, phaseKey, phaseRng, phaseSeed, r2, rankMap, standings,
} from './state';
import type { SeasonState, TeamState } from './state';

export interface RunHooks {
  /** Called with every recorded replay (the CLI writes it to seasons/<id>/replays/<key>.json). */
  onReplay?: (key: string, replay: Replay) => void;
  log?: (line: string) => void;
}

export type DecisionMap = Partial<Record<TeamId, unknown>>;

export interface ResolveReport {
  team: TeamId;
  fallback: boolean;
  errors: string[];
  warnings: string[];
}

export function venueTheme(key: string | null): VenueTheme {
  return VENUES.find((v) => v.key === key) ?? VENUES[0];
}

export function isAgentPhase(state: SeasonState): boolean {
  return AGENT_PHASES.includes(state.cursor.phase);
}

/** Run system phases until an agent decision is needed (or the season is done). */
export function runSystem(state: SeasonState, hooks: RunHooks = {}): void {
  for (;;) {
    const c = state.cursor;
    if (c.phase === 'done' || isAgentPhase(state)) return;
    const key = phaseKey(c);
    if (c.phase === 'round_intro') roundIntro(state);
    else if (c.phase === 'battle_intro') battleIntro(state);
    else if (c.phase === 'battle') fight(state, hooks);
    else if (c.phase === 'round_results') roundResults(state);
    state.log.push(key);
    hooks.log?.(key);
  }
}

/** Resolve the current agent phase. Invalid or missing decisions get the fallback. */
export function resolveAgent(state: SeasonState, decisions: DecisionMap, hooks: RunHooks = {}): ResolveReport[] {
  const phase = state.cursor.phase;
  if (!isAgentPhase(state)) throw new Error(`resolveAgent called in system phase ${phase}`);
  const key = phaseKey(state.cursor);
  const reports: ResolveReport[] = [];
  const chosen: Partial<Record<TeamId, any>> = {};
  const waiting = waitingTeams(state);
  for (const t of waiting) {
    const raw = decisions[t];
    const chk = raw === undefined ? { ok: false, errors: ['no decision'], warnings: [] as string[], decision: null } : checkDecision(state, t, raw);
    if (chk.ok) chosen[t] = chk.decision;
    else {
      chosen[t] = fallbackDecision(state, t);
      state.teams[t].fallbacks.push(key);
    }
    reports.push({ team: t, fallback: !chk.ok, errors: chk.errors, warnings: chk.warnings });
  }
  if (phase === 'draft') resolveDraft(state, waiting[0], chosen[waiting[0]] as DraftDecision);
  else if (phase === 'auction') resolveAuctionPhase(state, chosen as Record<TeamId, AuctionDecision>);
  else if (phase === 'workshop') resolveWorkshop(state, chosen as Record<TeamId, WorkshopDecision>);
  else if (phase === 'pit') resolvePit(state, chosen as Record<TeamId, PitDecision>);
  else if (phase === 'diplomacy') resolveDiplomacy(state, chosen as Record<TeamId, DiplomacyDecision>);
  else if (phase === 'finale') resolveFinale(state, chosen as Record<TeamId, FinaleDecision>);
  state.log.push(key);
  hooks.log?.(key);
  return reports;
}

// ───────────── fallbacks ─────────────

export function fallbackDecision(state: SeasonState, team: TeamId): WorkshopDecision | PitDecision | DiplomacyDecision | FinaleDecision | DraftDecision {
  const s = state.teams[team];
  switch (state.cursor.phase) {
    case 'draft':
      return fallbackDraft(state, team);
    case 'auction':
      return { bids: [], statement: '', notes: s.notes } as never;
    case 'workshop':
      return { buy: [], sell: [], upgrades: [], statement: '', notes: s.notes };
    case 'pit': {
      const build = fallbackBuild(state, team);
      if (!hasDiplomacy(state)) {
        const prev = s.lastTactics;
        const tactics = prev && validateTactics(prev, build).errors.length === 0 ? prev : DEFAULT_TACTICS;
        return { build, tactics, statement: '', notes: s.notes };
      }
      return { build, message: null, statement: '', notes: s.notes };
    }
    case 'diplomacy': {
      const build = s.build!;
      const prev = s.lastTactics;
      const tactics = prev && validateTactics(prev, build).errors.length === 0 ? prev : DEFAULT_TACTICS;
      return { tactics, deals: [], reactions: [], notes: s.notes };
    }
    default:
      return { reflection: 'No comment.' };
  }
}

/** Previous build if still legal and affordable in pit points; else the best build from owned parts. */
export function fallbackBuild(state: SeasonState, team: TeamId): BotBuild {
  const s = state.teams[team];
  if (s.lastBuild && validateBuild(s.lastBuild, s.inventory).length === 0 && planPit(state, team, s.lastBuild).errors.length === 0) return s.lastBuild;
  const sb = starterBuild(s.inventory, CATALOG, s.lastBuild?.name ?? `${TEAMS[team].country} Spare`);
  if (sb && planPit(state, team, sb).errors.length === 0) return sb;
  if (s.lastBuild && validateBuild(s.lastBuild, s.inventory).length === 0) return s.lastBuild;
  if (sb) return sb;
  ensureFieldable(state, team);
  return starterBuild(s.inventory, CATALOG, `${TEAMS[team].country} Spare`)!;
}

/**
 * A team must always be able to field a legal bot: if no legal build exists from its parts, the league buys the
 * cheapest missing core parts (a zero-interest loan covers any shortfall, repaid from later payouts).
 */
export function ensureFieldable(state: SeasonState, team: TeamId): string[] {
  const s = state.teams[team];
  if (starterBuild(s.inventory)) return [];
  const bought: string[] = [];
  const cheapest = (cat: string, filter: (id: string) => boolean = () => true) =>
    Object.values(CATALOG).filter((p) => p.category === cat && p.tier < 3 && filter(p.id)).sort((a, b) => marketPrice(state, a.id) - marketPrice(state, b.id) || a.mass - b.mass)[0];
  const buy = (id: string) => {
    const price = marketPrice(state, id);
    if (s.funds - s.reserved < price) {
      const need = price - (s.funds - s.reserved);
      s.loan += need;
      s.funds += need;
      s.ledger.loans += need;
    }
    s.funds -= price;
    s.ledger.parts += price;
    addInv(s.inventory, id, 1);
    recordPaid(state, team, id, price);
    bought.push(id);
  };
  for (const cat of ['chassis', 'drive', 'motor', 'power', 'controller']) {
    const have = Object.keys(s.inventory).some((id) => CATALOG[id]?.category === cat);
    if (!have) buy(cheapest(cat).id);
  }
  if (!starterBuild(s.inventory)) {
    // Owned parts are too heavy for the owned chassis: add the lightest set.
    const light = (cat: string) => Object.values(CATALOG).filter((p) => p.category === cat && p.tier < 3).sort((a, b) => a.mass - b.mass || a.cost - b.cost)[0].id;
    const big = Object.values(CATALOG).filter((p) => p.category === 'chassis' && p.tier < 3).sort((a, b) => (b as ChassisDef).payload - (a as ChassisDef).payload)[0].id;
    for (const id of [big, light('drive'), light('motor'), light('power'), light('controller')]) if (!starterBuild(s.inventory)) buy(id);
  }
  state.round.autoBuys[team] = [...(state.round.autoBuys[team] ?? []), ...bought];
  return bought;
}

// ───────────── round intro ─────────────

function roundIntro(state: SeasonState): void {
  const cfg = state.config;
  const r = state.cursor.round;
  const key = phaseKey(state.cursor);
  const rng = phaseRng(state, key);
  if (r === 1 && state.scenes.length === 0) state.scenes.push(seasonIntroScene(state));
  const prevBought = r > 1 ? state.round.bought : null;
  const prevRound = state.round;
  if (r > 1) state.lastLots = prevRound.lots;
  state.round = emptyRound();
  if (prevBought) state.round.lastBought = { ...prevBought };
  state.round.marketNotes = moveMarket(state, rng.fork(1), prevBought);
  rollStock(state, rng.fork(2));
  const vr = rng.fork(3);
  const st = standings(state);
  // Season 3: a venue hosts at most `venueMaxRounds` rounds per season (absent = no limit).
  const open = VENUES.map((v) => v.key).filter((k) => !venueFull(state, k));
  const venuePool = open.length >= 2 ? open : VENUES.map((v) => v.key);
  if (r > 1 && cfg.venueDraft) {
    const pool = [...venuePool];
    vr.shuffle(pool);
    state.round.venueOptions = pool.slice(0, 2);
    state.round.venuePicker = st[st.length - 1].team;
  } else state.round.venue = vr.pick(venuePool);
  state.round.startRanks = battleRanks(state);
  const ch = pickChallenge(state, rng.fork(4));
  state.round.challenge = ch.challenge;
  state.round.challengeKey = ch.key;
  for (const t of TEAM_IDS) {
    const s = state.teams[t];
    s.condition = null; // repairs between rounds are free
    s.battleCondition = null;
    if (s.benched) s.benched = {};
  }
  openBallot(state);
  tableMotions(state);
  const tabled = lobbying(state);
  state.scenes.push({
    type: 'round_intro', round: r, rounds: cfg.rounds,
    ...(tabled ? { council: { forRound: tabled.forRound, motions: { A: tabled.A, B: tabled.B } } } : {}),
    venue: state.round.venue ? venueTheme(state.round.venue) : null,
    ...(state.round.venuePicker ? { venueOptions: state.round.venueOptions.map(venueTheme), venuePicker: state.round.venuePicker } : {}),
    multiplier: roundMultiplier(cfg, r), market: state.round.marketNotes, standings: st,
    news: newsLines(state, prevRound), challenge: state.round.challenge ? { title: state.round.challenge.title, desc: state.round.challenge.desc, bonus: state.round.challenge.bonus } : undefined,
  });
  if (r === 1 && draftEnabled(state) && !state.draft) {
    initDraft(state);
    state.cursor = { phase: 'draft', round: r, battle: 1 };
    return;
  }
  state.cursor = { phase: auctionPhaseOn(state) ? 'auction' : 'workshop', round: r, battle: 0 };
}

function seasonIntroScene(state: SeasonState): Scene {
  const cfg = state.config;
  return {
    type: 'season_intro', title: state.title,
    ...(state.previous ? { previous: { id: state.previous.id, champion: state.previous.champion, table: state.previous.table } } : {}),
    blurb: `Six national teams, ${cfg.rounds} rounds of ${cfg.battlesPerRound} six-bot free-for-alls. Each team is run by an AI principal who buys the parts, designs the bot${hasDiplomacy(state) ? ', writes its battle program and negotiates with rivals' : ' and writes its battle program'}. Nobody pilots live.`,
    teams: TEAM_LIST,
    rules: [
      `Placement ${DEFAULT_RULES.placement.join('/')} points, ${DEFAULT_RULES.killPoints} per finishing blow, a ${DEFAULT_RULES.damagePool}-point damage pool, bounty +${DEFAULT_RULES.bounty.join('/+')} for finishing the leader/runner-up, +${ENGINE_C.FIRST_BLOOD} for the first knockout.`,
      `Points are multiplied by 1 + ${cfg.roundMultiplierStep} × (round − 1): late rounds matter more.`,
      `Start: ${cfg.economy.startFunds} cr and no parts. Each round pays ${prizeRate(cfg)} cr per point (${cfg.economy.mode} mode) plus a ${cfg.economy.stipend} cr stipend.`,
      `Tier-3 parts are sold only by sealed-bid auction${auctionPhaseOn(state) ? ', held before the shop opens' : ''}, at most one unit per team per round.`,
      ...(cfg.sponsorDraft?.enabled ? [`Before round 1 every team drafts a season sponsor: a free signature part and ${cfg.sponsorDraft.perks ? 'a unique perk and style goal' : `${Math.round(cfg.sponsorDraft.discount * 100)}% off one family of parts all season`}.`] : []),
      'Damage carries over between the battles of a round; everything is repaired between rounds.',
      ...(feat(state).message ? [`One 10-word message per battle, optionally carrying a deal the league settles: a conditional payment, a pact with bonds or a wager.${cfg.trades?.enabled ? ' Teams can also sell or lend each other parts.' : ''}${cfg.council?.enabled ? ' Each round the league council votes on a rule change, and votes can be bought.' : ''}`] : []),
      ...(boardOn(state) ? ['Teams sell parts to each other on a for-sale board (the league buys nothing back); a seller may refuse named rivals.'] : []),
    ],
  };
}

// ───────────── workshop ─────────────

function resolveWorkshop(state: SeasonState, decisions: Record<TeamId, WorkshopDecision>): void {
  const cfg = state.config;
  const r = state.cursor.round;
  const cards = {} as Record<TeamId, WorkshopCard>;
  const plans = {} as Record<TeamId, ReturnType<typeof planWorkshop>>;
  const onBoard = boardOn(state);
  const boardInfo = emptyBoardInfo(state);
  // Board purchases: a contested unit goes to the lower-ranked requester; if it cannot pay at that point of its own
  // list, the unit passes to the next requester (plans are recomputed until stable).
  let boardWinners: Record<string, TeamId> | undefined;
  if (onBoard) {
    const ranks0 = rankMap(state);
    const excluded = new Set<string>();
    for (let iter = 0; iter < 12; iter++) {
      boardWinners = {};
      for (const t of TEAM_IDS) for (const line of decisions[t].buy ?? []) {
        const lid = line && typeof line === 'object' ? line.listing : undefined;
        if (typeof lid !== 'string' || excluded.has(`${lid}:${t}`) || !checkListingLine(state, t, lid, 0, [])) continue;
        if (!boardWinners[lid] || ranks0[t] > ranks0[boardWinners[lid]]) boardWinners[lid] = t;
      }
      for (const t of TEAM_IDS) plans[t] = planWorkshop(state, t, decisions[t], boardWinners);
      let changed = false;
      for (const [lid, w] of Object.entries(boardWinners)) if (!plans[w].buys.some((b) => b.listing === lid)) { excluded.add(`${lid}:${w}`); changed = true; }
      if (!changed) break;
    }
  } else for (const t of TEAM_IDS) plans[t] = planWorkshop(state, t, decisions[t]);
  for (const t of TEAM_IDS) {
    const s = state.teams[t];
    const d = decisions[t];
    const plan = plans[t];
    const card: WorkshopCard = {
      team: t, fundsBefore: Math.round(s.funds), fundsAfter: 0, bought: [], sold: [], upgrades: [], inventory: {}, basecamp: {},
      ...(s.lastBuild ? { build: s.lastBuild } : {}), statement: d.statement ?? '', ...(d.lesson ? { lesson: d.lesson } : {}),
    };
    for (const x of plan.sells) {
      addInv(s.inventory, x.id, -1);
      if (s.paid) dropPaid(s.paid, x.id);
      s.funds += x.price;
      s.ledger.sales += x.price;
      card.sold.push({ id: x.id, name: CATALOG[x.id].name, price: x.price });
    }
    for (const u of plan.upgrades) {
      s.basecamp[u.id] = u.level;
      s.funds -= u.price;
      s.ledger.upgrades += u.price;
      card.upgrades.push({ id: u.id, name: cfg.basecamp[u.id].name, level: u.level, price: u.price });
    }
    for (const b of plan.buys) {
      if (b.via === 'board') {
        const l = openListings(state).find((x) => x.id === b.listing);
        if (!l || boardWinners?.[l.id] !== t) continue;
        buyListing(state, t, l, boardInfo);
        card.bought.push({ id: b.id, name: CATALOG[b.id].name, price: b.price, via: 'board', listing: l.id });
        if (cards[l.seller]) cards[l.seller].sold.push({ id: l.part, name: CATALOG[l.part].name, price: l.price, to: t, listing: l.id });
        continue;
      }
      addInv(s.inventory, b.id, 1);
      recordPaid(state, t, b.id, b.price);
      s.funds -= b.price;
      s.ledger.parts += b.price;
      state.round.bought[b.id] = (state.round.bought[b.id] ?? 0) + 1;
      card.bought.push({ id: b.id, name: CATALOG[b.id].name, price: b.price, via: b.via });
    }
    s.notes = d.notes ?? s.notes;
    s.statement = d.statement ?? '';
    cards[t] = card;
  }
  // Sealed-bid auctions (classic seasons; otherwise resolved in the auction phase before the workshop).
  if (!auctionPhaseOn(state)) {
    const bids: Bid[] = [];
    for (const t of TEAM_IDS) for (const b of plans[t].bids) if (b.bid <= available(state, t)) bids.push({ team: t, lot: b.lot, bid: b.bid, pref: b.pref });
    const ranks = rankMap(state);
    const winners = resolveAuctions(state.round.lots, bids, ranks, cfg.auction.maxWinsPerTeam);
    state.round.lots.forEach((lot, i) => {
      lot.bids = bids.filter((b) => b.lot === i)
        .sort((a, b) => b.bid - a.bid || ranks[b.team] - ranks[a.team])
        .map((b) => ({ team: b.team, bid: b.bid, won: winners.includes(b) }));
    });
    for (const w of winners) {
      const s = state.teams[w.team];
      const id = state.round.lots[w.lot].part;
      s.funds -= w.bid;
      s.ledger.parts += w.bid;
      addInv(s.inventory, id, 1);
      recordPaid(state, w.team, id, w.bid);
      state.round.bought[id] = (state.round.bought[id] ?? 0) + 1;
      cards[w.team].bought.push({ id, name: CATALOG[id].name, price: w.bid, via: 'auction' });
    }
  }
  // Board: sellers whose card was written before the sale; then unlistings, re-pricing and new listings.
  if (onBoard) {
    for (const x of boardInfo.sold) if (!cards[x.seller].sold.some((y) => y.listing === x.id)) cards[x.seller].sold.push({ id: x.part, name: x.name, price: x.price, to: x.buyer, listing: x.id });
    for (const t of TEAM_IDS) if (plans[t].board) applyBoardOrders(state, t, plans[t].board!, boardInfo);
    boardInfo.standing = openListings(state).map(listingInfo);
  }
  // Venue draft.
  let pickedBy: TeamId | null = null;
  if (state.round.venuePicker) {
    pickedBy = state.round.venuePicker;
    state.round.venue = plans[pickedBy].venue ?? state.round.venueOptions[0];
  }
  // League council: count the votes (public from now on) and settle vote payments.
  const council = countVotes(state, Object.fromEntries(TEAM_IDS.map((t) => [t, decisions[t].council])));
  for (const t of TEAM_IDS) {
    const s = state.teams[t];
    for (const id of ensureFieldable(state, t)) cards[t].bought.push({ id, name: `${CATALOG[id].name} (league issue)`, price: marketPrice(state, id), via: 'shop' });
    cards[t].fundsAfter = Math.round(s.funds);
    cards[t].inventory = { ...s.inventory };
    cards[t].basecamp = Object.fromEntries(Object.entries(s.basecamp).filter(([k]) => cfg.basecamp[k as keyof typeof cfg.basecamp]?.enabled));
  }
  state.scenes.push({
    type: 'workshop', round: r, cards: TEAM_IDS.map((t) => cards[t]), auctions: state.round.lots,
    venue: venueTheme(state.round.venue), venuePickedBy: pickedBy, ...(council ? { council } : {}), ...(onBoard ? { board: boardInfo } : {}),
  });
  state.cursor = { phase: 'battle_intro', round: r, battle: 1 };
}

// ───────────── battle intro ─────────────

function battleIntro(state: SeasonState): void {
  const c = state.cursor;
  state.battle = emptyBattle();
  state.battle.arena = generateArena({ theme: state.round.venue ?? VENUES[0].key, seed: phaseSeed(state, `R${c.round}B${c.battle}-arena`), entrants: TEAM_IDS.length, round: c.round });
  state.scenes.push({
    type: 'battle_intro', round: c.round, battle: c.battle, arena: state.battle.arena,
    lineup: TEAM_IDS.map((t) => {
      const s = state.teams[t];
      const hullMax = s.lastBuild ? CATALOG[s.lastBuild.chassis]?.hp ?? 1 : 1;
      return { team: t, bot: s.lastBuild?.name ?? 'Unrevealed', health: s.condition ? r2((s.condition.hull ?? hullMax) / hullMax) : 1 };
    }),
    ...(activeInfo(state) ? { rule: activeInfo(state) } : {}),
  });
  state.cursor = { ...c, phase: 'pit' };
}

// ───────────── pit ─────────────

function resolvePit(state: SeasonState, decisions: Record<TeamId, PitDecision>): void {
  const c = state.cursor;
  const cards: PitCard[] = [];
  for (const t of TEAM_IDS) {
    const s = state.teams[t];
    const d = decisions[t];
    const plan = planPit(state, t, d.build, d.repairs);
    s.build = d.build;
    s.battleCondition = plan.condition;
    if (plan.benched) s.benched = plan.benched;
    s.notes = d.notes ?? s.notes;
    s.statement = d.statement ?? '';
    cards.push({
      team: t, build: d.build, stats: buildStats(d.build), changes: buildChanges(s.lastBuild, d.build),
      before: plan.before, after: plan.after, repairs: plan.repairs, swaps: plan.swaps,
      pitPoints: { available: plan.points, spent: plan.spent }, statement: d.statement ?? '', ...(d.lesson ? { lesson: d.lesson } : {}),
    });
    if (d.message) {
      state.battle.messages.push({ from: t, to: d.message.to, text: d.message.text, deal: d.message.deal ?? null });
      if (d.message.deal) {
        const esc = senderEscrow(d.message.deal);
        if (esc <= dealBudget(state, t)) {
          s.reserved += esc;
          state.battle.deals.push({ id: `R${c.round}B${c.battle}-${t}-${d.message.to}`, from: t, to: d.message.to, offer: d.message.deal, status: 'declined' });
        }
      }
    }
    if (d.partDeal) { // second offer slot: trades and loans (own transmission row in the diplomacy scene)
      const esc = senderEscrow(d.partDeal.deal);
      if (esc <= dealBudget(state, t)) {
        s.reserved += esc;
        state.battle.messages.push({ from: t, to: d.partDeal.to, text: d.partDeal.note ?? partOfferLine(d.partDeal.deal), deal: d.partDeal.deal });
        state.battle.deals.push({ id: `R${c.round}B${c.battle}-${t}-${d.partDeal.to}-part`, from: t, to: d.partDeal.to, offer: d.partDeal.deal, status: 'declined' });
      }
    }
    const boost = buyBoost(state, t, d.boost); // after deal escrows: paid from what is left
    if (boost) cards[cards.length - 1].boost = boost;
  }
  // Patch the battle_intro lineup with the bots actually fielded.
  const intro = [...state.scenes].reverse().find((sc) => sc.type === 'battle_intro');
  if (intro && intro.type === 'battle_intro') {
    intro.lineup = TEAM_IDS.map((t) => {
      const s = state.teams[t];
      const max = CATALOG[s.build!.chassis].hp;
      return { team: t, bot: s.build!.name, health: r2((s.battleCondition?.hull ?? max) / max) };
    });
  }
  if (!hasDiplomacy(state)) {
    // No diplomacy phase: the plan written in the pit is final.
    const plans = TEAM_IDS.map((t) => applyTactics(state, t, decisions[t].tactics!, decisions[t].variants, () => false));
    state.scenes.push({ type: 'pit', round: c.round, battle: c.battle, cards, plans });
    state.cursor = { ...c, phase: 'battle' };
    return;
  }
  state.scenes.push({ type: 'pit', round: c.round, battle: c.battle, cards });
  state.cursor = { ...c, phase: 'diplomacy' };
}

// ───────────── diplomacy ─────────────

function resolveDiplomacy(state: SeasonState, decisions: Record<TeamId, DiplomacyDecision>): void {
  const c = state.cursor;
  // Deal answers, in a deterministic order.
  const answerOf = (deal: DealRecord) => {
    const mine = state.battle.deals.filter((x) => x.from === deal.from && x.to === deal.to);
    return decisions[deal.to].deals?.find((a) => a.from === deal.from && (a.part === undefined ? mine.length === 1 : !!a.part === isPartDeal(deal)));
  };
  const acceptedNow = state.battle.deals.filter((d) => !!answerOf(d)?.accept);
  const capped = new Map([...pactCap(state, acceptedNow), ...contractCap(state, acceptedNow)]);
  for (const deal of state.battle.deals) {
    const ans = answerOf(deal);
    const sender = state.teams[deal.from];
    if (ans?.accept) {
      const need = recipientEscrow(deal.offer);
      const problem = capped.get(deal) ?? (need > dealBudget(state, deal.to) ? `${deal.to} could not cover the ${need} cr escrow` : acceptProblem(state, deal));
      if (problem) {
        deal.status = 'void';
        deal.note = `void: ${problem}`;
        sender.reserved -= senderEscrow(deal.offer);
      } else {
        deal.status = 'accepted';
        state.teams[deal.to].reserved += need;
      }
    } else {
      deal.status = 'declined';
      sender.reserved -= senderEscrow(deal.offer);
    }
  }
  const dealBetween = (a: TeamId, b: TeamId) => state.battle.deals.some((d) => d.status === 'accepted' && ((d.from === a && d.to === b) || (d.from === b && d.to === a)));
  const plans: PlanCard[] = [];
  const reactions: DiploReaction[] = [];
  for (const t of TEAM_IDS) {
    const s = state.teams[t];
    const d = decisions[t];
    plans.push(applyTactics(state, t, d.tactics, d.variants, dealBetween));
    s.notes = d.notes ?? s.notes;
    for (const r of d.reactions ?? []) {
      if (!state.battle.messages.some((m) => m.from === r.about && m.to === t)) continue;
      reactions.push({ team: t, about: r.about, stance: r.stance, comment: r.comment });
    }
  }
  state.battle.reactions = reactions;
  state.scenes.push({
    type: 'diplomacy', round: c.round, battle: c.battle, messages: state.battle.messages,
    deals: state.battle.deals.map((d) => ({ ...d })), reactions, plans,
  });
  state.cursor = { ...c, phase: 'battle' };
}

/** Fix a team's battle plan (sim lab picks among variants; deal-only truces dropped without a deal). */
function applyTactics(state: SeasonState, t: TeamId, main: Tactics, variants: Tactics[] | undefined, dealBetween: (a: TeamId, b: TeamId) => boolean): PlanCard {
  const s = state.teams[t];
  let chosenTactics = main;
  const lab = s.basecamp.sim_lab ?? 0;
  if (lab > 0 && state.config.basecamp.sim_lab.enabled && (state.config.simLab.sims[lab] ?? 0) > 0) {
    const cands = [main, ...(variants ?? [])].map((x) => stripTruces(x, t, dealBetween));
    const { best, report } = runSimLab(state, t, cands);
    chosenTactics = [main, ...(variants ?? [])][best];
    s.simLab = report;
  }
  const tactics: Tactics = JSON.parse(JSON.stringify(chosenTactics));
  if (tactics.truces) {
    tactics.truces = tactics.truces.filter((tr) => !tr.onlyIfDeal || dealBetween(t, tr.with));
    for (const tr of tactics.truces) delete tr.onlyIfDeal;
    if (!tactics.truces.length) delete tactics.truces;
  }
  s.tactics = tactics;
  return {
    team: t, tacticsName: tactics.name ?? 'Unnamed plan',
    rules: tactics.rules.map((r, i) => ({ label: r.label ?? `Rule ${i + 1}`, if: r.if, move: describeMove(r.do) })),
    truces: (tactics.truces ?? []).map((tr) => tr.with),
  };
}

function stripTruces(x: Tactics, team: TeamId, dealBetween: (a: TeamId, b: TeamId) => boolean): Tactics {
  const t: Tactics = JSON.parse(JSON.stringify(x));
  if (t.truces) t.truces = t.truces.filter((tr) => !tr.onlyIfDeal || dealBetween(team, tr.with)).map(({ onlyIfDeal: _o, ...rest }) => rest);
  return t;
}

export function describeMove(d: Tactics['rules'][number]['do']): string {
  const parts: string[] = [d.move];
  if (d.target) parts.push(d.target);
  if (d.to) parts.push(`→ ${d.to}`);
  if (d.range !== undefined) parts.push(`@${d.range} m`);
  if (d.side) parts.push(`(${d.side})`);
  if (d.fire === 'none') parts.push('hold fire');
  return parts.join(' ');
}

// ───────────── battle + results ─────────────

function fight(state: SeasonState, hooks: RunHooks): void {
  const c = state.cursor;
  const cfg = state.config;
  const key = `R${c.round}B${c.battle}`;
  const ranks = battleRanks(state);
  const leaders = standingsLeaders(state); // standings when the deals were offered (league match)
  const entrants: Entrant[] = TEAM_IDS.map((t) => {
    const s = state.teams[t];
    const mods = withBoost(state, t, sponsorMods(state, t));
    return { team: t, build: s.build!, tactics: s.tactics!, condition: s.battleCondition ?? undefined, ...(ranks[t] ? { rank: ranks[t] } : {}), ...(mods ? { mods } : {}) };
  });
  const accepted = state.battle.deals.filter((d) => d.status === 'accepted');
  // Hit events are needed to settle deals and to judge time-based sponsor goals.
  const record = state.replays || accepted.length > 0 || TEAM_IDS.some((t) => GOALS[sponsorOf(state, t)?.clause?.id ?? '']?.needsHits && !!sponsorOf(state, t)?.perk);
  const { result, replay } = runBattle({
    id: key, seed: phaseSeed(state, `${key}-battle`), arena: state.battle.arena!, entrants,
    rules: councilRules(state, { ...DEFAULT_RULES, multiplier: roundMultiplier(cfg, c.round) }), record,
    ...(councilEngine(state) ? { council: councilEngine(state) } : {}),
  });
  if (replay && state.replays) hooks.onReplay?.(key, replay);

  // Scores and history.
  for (const t of TEAM_IDS) {
    const s = state.teams[t];
    const p = result.points[t];
    s.score = r2(s.score + p.total);
    const kills = result.eliminations.filter((e) => e.by === t && e.team !== t && e.cause !== 'survived').length;
    s.kills += kills;
    if (result.placements[0] === t) s.wins++;
    s.history.push(s.score);
    const el = result.eliminations.find((e) => e.team === t)!;
    s.results.push({
      key, round: c.round, battle: c.battle, place: result.placements.indexOf(t) + 1, points: p.total, kills,
      dealt: result.stats[t].damageDealt, taken: result.stats[t].damageTaken, cause: el.cause, by: el.by, bot: s.build!.name,
    });
    s.condition = result.condition[t];
    s.lastBuild = s.build;
    s.lastTactics = s.tactics;
    if (s.build!.bays.includes('md_showboat') || Object.values(s.build!.mounts ?? {}).some((m) => (m ?? []).includes('md_showboat'))) {
      const p2 = (CATALOG.md_showboat as { p?: Record<string, number> } | undefined)?.p ?? {};
      state.round.showboat[t] = (state.round.showboat[t] ?? 0) + (p2.perBattle ?? 0) + (p2.perKill ?? 0) * kills;
    }
  }
  // Deals.
  const hits = replay ? hitsFromEvents(replay.events) : [];
  const settled: DealRecord[] = [];
  const matchUsed: Partial<Record<TeamId, number>> = {};
  for (const d of state.battle.deals) {
    if (d.status !== 'accepted') { state.dealLog.push({ ...d }); continue; }
    if (isVoteDeal(d)) { deferVoteDeal(state, d); continue; } // settled at the council count (escrow stays reserved)
    if (isPartDeal(d)) { const pd = settlePartDeal(state, d); settled.push(pd); state.dealLog.push(pd); state.round.deals.push(pd); continue; } // no league match
    if (isWager(d)) { const wd = settleWager(state, d, result); settled.push(wd); state.dealLog.push(wd); state.round.deals.push(wd); continue; } // zero-sum, no league match
    let out = settleDeal(d, result, hits, { tolerance: cfg.deals.tolerance, minBots: cfg.deals.minBots, pactVictimShare: cfg.deals.pactVictimShare, spareProRata: cfg.deals.spareProRata, damageProRata: cfg.deals.damageProRata });
    state.teams[d.from].reserved -= senderEscrow(d.offer);
    state.teams[d.to].reserved -= recipientEscrow(d.offer);
    if (out.transfer) {
      state.teams[out.transfer.from].funds -= out.transfer.amount;
      state.teams[out.transfer.from].ledger.deals -= out.transfer.amount;
      state.teams[out.transfer.to].funds += out.transfer.amount;
      state.teams[out.transfer.to].ledger.deals += out.transfer.amount;
    }
    if (out.fine && out.brokenBy) {
      state.teams[out.brokenBy].funds -= out.fine;
      state.teams[out.brokenBy].ledger.deals -= out.fine;
    }
    out = applyMatch(state, out, leaders, matchUsed);
    settled.push(out);
    state.dealLog.push(out);
    state.round.deals.push(out);
  }
  for (const t of TEAM_IDS) state.teams[t].reserved = Math.max(0, Math.round(state.teams[t].reserved));
  if (returnLoans(state, key).length) for (const t of TEAM_IDS) ensureFieldable(state, t);
  const clauses = judgeClauses(state, result, { ranksBefore: ranks, hits });
  for (const c of clauses) {
    state.round.clauses ??= {};
    state.round.clauses[c.team] = (state.round.clauses[c.team] ?? 0) + c.bonus;
  }
  state.round.results.push(result);
  state.lastResult = result;
  state.publicBattles.push({
    key, round: c.round, battle: c.battle, venue: state.round.venue ?? '', placements: result.placements,
    points: Object.fromEntries(TEAM_IDS.map((t) => [t, result.points[t].total])),
    eliminations: result.eliminations.map((e) => ({ team: e.team, t: e.t, cause: e.cause, by: e.by })),
    damage: result.damage, bots: Object.fromEntries(TEAM_IDS.map((t) => [t, state.teams[t].build!.name])),
    pacts: result.pacts, messages: state.battle.messages.map((m) => ({ from: m.from, to: m.to })),
  });
  const arena = state.battle.arena!;
  state.scenes.push({ type: 'battle', round: c.round, battle: c.battle, title: `Round ${c.round} · Battle ${c.battle} — ${arena.name}`, replay: `replays/${key}.json` });
  state.scenes.push({
    type: 'battle_results', round: c.round, battle: c.battle, result, awards: battleAwards(state, result, settled), deals: settled,
    standings: standings(state), commentary: commentaryLines(state, result, settled), ...(clauses.length ? { clauses } : {}),
  });
  if (c.battle >= cfg.battlesPerRound) state.cursor = { phase: 'round_results', round: c.round, battle: 0 };
  else state.cursor = { phase: 'battle_intro', round: c.round, battle: c.battle + 1 };
}

// ───────────── round results ─────────────

export function prizes(state: SeasonState, scores: Record<TeamId, number>): Record<TeamId, number> {
  const cfg = state.config;
  const pool = TEAM_IDS.reduce((a, t) => a + scores[t], 0) * prizeRate(cfg);
  const merit = Object.fromEntries(TEAM_IDS.map((t) => [t, scores[t] * prizeRate(cfg)])) as Record<TeamId, number>;
  // catch-up: same pool, split inversely to round rank (round winner gets the smallest share).
  const order = [...TEAM_IDS].sort((a, b) => scores[b] - scores[a] || state.tiebreak.indexOf(a) - state.tiebreak.indexOf(b));
  const w = Object.fromEntries(order.map((t, i) => [t, i + 1])) as Record<TeamId, number>;
  const wsum = order.reduce((a, t) => a + w[t], 0);
  const catchup = Object.fromEntries(TEAM_IDS.map((t) => [t, (pool * w[t]) / wsum])) as Record<TeamId, number>;
  const out = {} as Record<TeamId, number>;
  for (const t of TEAM_IDS) {
    const m = cfg.economy.mode;
    out[t] = Math.round(m === 'merit' ? merit[t] : m === 'catchup' ? catchup[t] : (merit[t] + catchup[t]) / 2);
  }
  return out;
}

function roundResults(state: SeasonState): void {
  const cfg = state.config;
  const r = state.cursor.round;
  const scores = {} as Record<TeamId, number>;
  for (const t of TEAM_IDS) scores[t] = r2(state.round.results.reduce((a, res) => a + (res.points[t]?.total ?? 0), 0));
  const prize = prizes(state, scores);
  const winner = judgeChallenge(state);
  if (state.round.challenge) state.round.challenge.winner = winner;
  const payouts = {} as Record<TeamId, RoundPayout>;
  for (const t of TEAM_IDS) {
    const s = state.teams[t];
    const stipend = cfg.economy.stipend + (cfg.sponsorshipBonus[s.basecamp.sponsorship ?? 0] ?? 0);
    const bonus = winner === t ? state.round.challenge?.bonus ?? 0 : 0;
    const showboat = Math.round(state.round.showboat[t] ?? 0);
    const clause = Math.round(state.round.clauses?.[t] ?? 0);
    const councilBonus = councilStipend(state, t);
    const income = prize[t] + stipend + bonus + showboat + clause + councilBonus;
    let upkeep = 0;
    if (cfg.upkeepRate > 0 && s.lastBuild) {
      const value = slotIds(s.lastBuild).reduce((a, id) => a + marketPrice(state, id), 0);
      upkeep = Math.min(Math.round(value * cfg.upkeepRate), Math.max(0, Math.round(s.funds - s.reserved + income)));
    }
    // Deal credit drawn this round (negative funds) is settled first: it is capped at the stipend, so it always fits.
    const debt = Math.max(0, Math.round(-s.funds));
    let loan = 0;
    if (s.loan > 0) {
      loan = Math.min(s.loan, Math.max(0, income - upkeep - debt));
      s.loan -= loan;
      s.ledger.repaid += loan;
    }
    const deals = state.round.deals.reduce((a, d) => a + (d.transfer ? (d.transfer.to === t ? d.transfer.amount : d.transfer.from === t ? -d.transfer.amount : 0) : 0) - (d.fine && d.brokenBy === t ? d.fine : 0) + (d.matchTo?.[t] ?? 0), 0);
    s.funds += income - upkeep - loan;
    s.ledger.income += income;
    s.ledger.upkeep += upkeep;
    s.roundScores.push(scores[t]);
    const boosts = boostSpent(state, t);
    payouts[t] = {
      prize: prize[t], stipend, bonus, upkeep, deals, total: income - upkeep - loan + deals - boosts, ...(boosts ? { boosts } : {}),
      ...(showboat ? { showboat } : {}), ...(loan ? { loan } : {}), ...(clause ? { clause } : {}), ...(councilBonus ? { council: councilBonus } : {}), ...(debt ? { dealCredit: debt } : {}),
    };
  }
  const councilEffect = measureCouncil(state);
  state.councilEffect = councilEffect ? { round: r, ...councilEffect } : null;
  state.scenes.push({ type: 'round_results', round: r, scores, payouts, standings: standings(state), challenge: state.round.challenge ? { ...state.round.challenge } : undefined, ...(councilEffect ? { councilEffect } : {}) });
  if (r >= cfg.rounds) state.cursor = { phase: 'finale', round: r, battle: 0 };
  else state.cursor = { phase: 'round_intro', round: r + 1, battle: 0 };
}

export function slotIds(b: BotBuild): string[] {
  const out = [b.chassis, b.drive, b.motor, b.power, b.controller];
  if (b.sensor) out.push(b.sensor);
  for (const v of Object.values(b.armor ?? {})) if (v) out.push(v);
  for (const arr of Object.values(b.mounts ?? {})) for (const v of arr ?? []) if (v) out.push(v);
  out.push(...(b.bays ?? []));
  return out;
}

// ───────────── finale ─────────────

function resolveFinale(state: SeasonState, decisions: Record<TeamId, FinaleDecision>): void {
  state.scenes.push({
    type: 'season_finale', standings: standings(state), awards: seasonAwards(state),
    reflections: TEAM_IDS.map((t) => ({ team: t, text: decisions[t].reflection })),
  });
  state.cursor = { phase: 'done', round: state.cursor.round, battle: 0 };
}

/** Convenience: run a whole season with a decision function (scripted managers, tests). */
export function runSeason(state: SeasonState, decide: (state: SeasonState, team: TeamId) => unknown, hooks: RunHooks = {}): void {
  for (;;) {
    runSystem(state, hooks);
    if (state.cursor.phase === 'done') return;
    const decisions: DecisionMap = {};
    for (const t of waitingTeams(state)) decisions[t] = decide(state, t);
    const rep = resolveAgent(state, decisions, hooks);
    for (const x of rep) if (x.fallback && hooks.log) hooks.log(`  ${state.log[state.log.length - 1]} ${x.team} fallback: ${x.errors.join('; ')}`);
  }
}

export type { TeamState };
export { checkWorkshop, checkPit, checkDiplomacy };
