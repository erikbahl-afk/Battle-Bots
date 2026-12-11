// Every tunable number of the season layer lives here. Balance passes edit this file only.
// A season stores its resolved config in state.json, so a running season is unaffected by later edits.

export type EconomyMode = 'merit' | 'catchup' | 'hybrid';

export type UpgradeId = 'pit_crew' | 'scouting' | 'telemetry' | 'machine_shop' | 'sponsorship' | 'sim_lab';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  /** One line for the viewer / shop table. */
  desc: string;
  /** Effect text per level (index 0 = level 1). */
  levels: string[];
  /** Cost of level 1, 2, 3. */
  cost: number[];
  /** Disabled upgrades are not sold (sim_lab until it is implemented). */
  enabled: boolean;
}

export interface SeasonConfig {
  rounds: number;
  battlesPerRound: number;
  /** Round multiplier = 1 + step × (round − 1). */
  roundMultiplierStep: number;

  economy: {
    mode: EconomyMode;
    startFunds: number;
    prizePerPoint: number;
    stipend: number;
    /** Resale fraction of the current market price without a machine shop. */
    sellRate: number;
    /**
     * Red team: a unit never sells for more than this share of the price actually paid for it (free parts sell for 0).
     * Undefined (seasons created before the fix) = no cap.
     */
    resaleCapOfPaid?: number;
    /**
     * Red team: if the orders would leave the team unable to field a legal bot, the league issue is paid first and
     * shop buys are dropped from the end of the list (no free league loans by spending on extras). Undefined = off.
     */
    leagueIssueFirst?: boolean;
    /**
     * Battles per round the prize rate is quoted for: the paid rate is prizePerPoint × prizeRefBattles / battlesPerRound,
     * so a round's prize pool does not shrink when a round has fewer battles. Undefined = rate used as is.
     */
    prizeRefBattles?: number;
    /** Season 3: selling a chassis returns what was paid for that unit (free units: nothing). Undefined = normal resale (older seasons). */
    chassisTradeIn?: boolean;
  };

  market: {
    minMult: number;
    maxMult: number;
    /** Multiplier rises by this fraction per unit bought in the previous round. */
    risePerUnit: number;
    /** ... and falls by this fraction if nobody bought it. */
    fallIfUnsold: number;
    /** Fraction of the gap to 1.0 closed each round. */
    drift: number;
    /** Random sale/shortage shocks per round: [min, max] parts. */
    shocks: [number, number];
    /** Shock size (sale −x, shortage +x). */
    shockSize: number;
  };

  shop: {
    /** Fraction of non-core tier-1/2 parts in general stock each round (core parts always stocked). */
    stockFraction: number;
    /** Private offers per team per round (tier-1/2 parts not in general stock). */
    privateOffers: number;
    offerDiscount: number;
    /** Max units of one part per team per round (summed over all order lines). */
    maxQty: number;
  };

  auction: {
    /** Fraction of tier-3 parts put up as general auction lots each round. */
    lotFraction: number;
    /** Units per general lot. */
    unitsPerLot: number;
    /** One extra single-unit lot of a tier-3 part not in the general lots. */
    showcase: boolean;
    /** Showcase reserve as a fraction of list price. */
    showcaseReserve: number;
    /** Auction units a team may win per round. */
    maxWinsPerTeam: number;
    /** If > 0: a tier-3 part is not offered once this many teams own one ("limited production run"). 0 = off. */
    maxOwners: number;
    /** Season 2: general lots per round (overrides lotFraction). Undefined = lotFraction (older seasons). */
    lots?: number;
    /** Season 2: general-lot reserve as a fraction of market price. Undefined = 1. */
    reserveMult?: number;
  };

  pit: {
    /** Pit points per battle break without a pit crew upgrade. */
    basePoints: number;
    /** Reviving a destroyed part costs this much on top of the HP restored. */
    reviveCost: number;
    /** Changing the part in one slot between battles of a round (free before battle 1). */
    swapCost: number;
    /** League safety rule: a bot starts every battle with at least this fraction of hull. */
    hullFloor: number;
    /** League safety rule: drive, motor, power and controller start every battle with at least this fraction of HP (a bot can always move). */
    coreFloor: number;
    /** Red team: a part benched mid-round keeps its damage when refitted later in the round. Undefined = off. */
    benchKeepsDamage?: boolean;
  };

  deals: {
    /** Effective damage below which a hit counts as a stray (spare condition and pacts). */
    tolerance: number;
    /** "While N or more bots remain in the fight." */
    minBots: number;
    /** Largest amount one deal may carry. */
    maxAmount: number;
    /**
     * League deal credit: deal escrow may exceed cash by this much per battle of the round (cumulative, capped at the
     * stipend), repaid from the round payout. Backs escrow only, never parts. Undefined/0 = off (older seasons).
     */
    creditPerBattle?: number;
    /** Red team: smallest amount one deal may carry (no free 1-cr deals). Undefined = 1. */
    minAmount?: number;
    /** Red team: smallest `min` for a damage contract (a 1-damage contract is a gift). Undefined = 1. */
    minDamage?: number;
    /** Red team: share of a forfeited pact bond paid to the victim; the rest is a league fine. Undefined = 1. */
    pactVictimShare?: number;
    /**
     * Red team: a spare payment is pro-rated by the share of the sparing window (until the sender is out or fewer than
     * minBots remain) the recipient was still in the fight. Undefined = off (paid in full).
     */
    spareProRata?: boolean;
    /** "Hit them" payments pay pro rata below the agreed damage (rest refunded). Undefined = all-or-nothing (older seasons). */
    damageProRata?: boolean;
    /**
     * League match (new seasons): an earned payment brings the recipient +`payment` × amount from the league; a pact kept
     * by both returns each bond +`pact` × bond. Only when neither side leads the standings at the time of the offer
     * (a leader exists once somebody has scored). At most `capPerBattle` cr of match per team per battle.
     */
    match?: { payment: number; pact: number; capPerBattle: number };
  };

  /** Fraction of the market value of the parts fielded in a round's last battle charged at round end (0 = off). */
  upkeepRate: number;

  /** From round 2 the last-ranked team picks the venue from two options in its workshop decision. */
  venueDraft: boolean;
  /** Season 3: a venue hosts at most this many rounds per season. Undefined = no limit (older seasons). */
  venueMaxRounds?: number;

  /**
   * Pre-season sponsor draft (optional: seasons created before it have no `sponsorDraft` and skip it).
   * N+extra packages; each = a free signature part + a season-long discount on one part family.
   */
  sponsorDraft?: {
    enabled: boolean;
    /** Packages on the table beyond one per team. */
    extra: number;
    /** Family discount (0.2 = −20%). */
    discount: number;
    /** Signature part list-price window (cr). */
    partMin: number;
    partMax: number;
    /** Cash sweetener per later pick position (pick k gets (k−1) × this). */
    sweetener: number;
    /** Per-battle sponsor clause bonus (cr; 0 or undefined = no clauses). */
    clauseBonus?: number;
    /**
     * Sponsors v2 (round 3): packages carry a unique perk (engine stat mods from src/data/perks.ts, or a league perk)
     * and a style goal instead of a family discount (set `discount` 0). Undefined = v1 (older seasons).
     */
    perks?: boolean;
  };

  /** League council (optional: absent in seasons created before it = no council). */
  council?: {
    enabled: boolean;
    /** Solidarity fund motion: stipend bonus for each of the two lowest-ranked teams (cr). */
    solidarity: number;
    /** Motion ids that may be tabled (default: the whole pool in council.ts). */
    pool?: string[];
  };

  /** Hit contracts (payments with a damage or kill condition; optional: absent in older seasons = no limit). */
  contracts?: {
    /** Largest amount of one contract (offers above are clamped). */
    maxAmount: number;
    /** Accepted contracts on the same target per battle (largest stand, the rest are void). */
    maxPerTarget: number;
  };
  /** Pit boosts (optional: absent in older seasons = off). Items default to BOOSTS in boosts.ts. */
  boosts?: {
    enabled: boolean;
    perBattle: number;
    items?: import('./boosts').BoostDef[];
  };
  /** Pact cap (optional: absent in older seasons = no cap). */
  pacts?: {
    /** Different rivals a team may hold accepted pacts with in one battle (largest bonds stand, the rest are void). */
    maxRivals: number;
  };
  /** Part trades and loans between teams (optional: absent = off). */
  trades?: {
    enabled: boolean;
    /** Part units a team may send out (trades given + loans lent) per round. */
    maxPartsOut: number;
  };

  /**
   * Base game switches (owner pass "base game first"). Absent (seasons created before it) = classic: every feature on,
   * auctions in the workshop, league selling. Council, part offers and pit boosts use their own `enabled` flags and
   * league matching uses `deals.match`.
   */
  features?: Features;

  sponsor: {
    /** Cash bonus for winning the round's sponsor challenge. */
    bonus: number;
  };

  messages: {
    maxWords: number; statementWords: number; reflectionWords: number; reactionWords: number; notesChars: number;
    /** Red team: character budget per allowed word for public texts (message ≤ maxWords × this). Undefined = 12. */
    charsPerWord?: number;
  };

  basecamp: Record<UpgradeId, UpgradeDef>;
  /** Pit points by pit_crew level 0..3. */
  pitCrewPoints: number[];
  /** Stipend bonus by sponsorship level 0..3. */
  sponsorshipBonus: number[];
  /** Price cut per machine_shop level. */
  machineShopDiscount: number;
  /** Resale rate by machine_shop level 0..3. */
  machineShopResale: number[];
  /** sim_lab: practice sims and tactic variants by level 0..3. */
  simLab: { sims: number[]; variants: number[] };
}

export interface Features {
  /** The 10-word pre-battle message (carries payments, pacts and wagers). */
  message: boolean;
  payments: boolean;
  pacts: boolean;
  wagers: boolean;
  /** Sealed-bid auction as its own phase before the workshop (the workshop then takes no bids). */
  auctionPhase: boolean;
  /** For-sale board between teams replaces league selling. */
  board: boolean;
}

/** Features of seasons created before the switches existed (and of the "classic" preset). */
export const CLASSIC_FEATURES: Features = { message: true, payments: true, pacts: true, wagers: true, auctionPhase: false, board: false };

const UP_COST = [300, 500, 800];

export const DEFAULT_CONFIG: SeasonConfig = {
  rounds: 6,
  battlesPerRound: 3,
  roundMultiplierStep: 0.15,
  economy: { mode: 'merit', startFunds: 1200, prizePerPoint: 14, stipend: 450, sellRate: 0.5, resaleCapOfPaid: 0.9, leagueIssueFirst: true, prizeRefBattles: 3, chassisTradeIn: true },
  market: { minMult: 0.6, maxMult: 1.8, risePerUnit: 0.08, fallIfUnsold: 0.06, drift: 0.1, shocks: [2, 3], shockSize: 0.25 },
  shop: { stockFraction: 0.6, privateOffers: 4, offerDiscount: 0.2, maxQty: 4 },
  auction: { lotFraction: 0.35, unitsPerLot: 2, showcase: true, showcaseReserve: 0.4, maxWinsPerTeam: 1, maxOwners: 2, lots: 2, reserveMult: 0.75 },
  pit: { basePoints: 150, reviveCost: 30, swapCost: 40, hullFloor: 0.25, coreFloor: 0.25, benchKeepsDamage: true },
  deals: { tolerance: 30, minBots: 3, maxAmount: 600, creditPerBattle: 0, minAmount: 25, minDamage: 100, pactVictimShare: 0.5, spareProRata: true, damageProRata: true },
  upkeepRate: 0,
  venueDraft: true,
  venueMaxRounds: 2,
  sponsorDraft: { enabled: true, extra: 2, discount: 0, partMin: 180, partMax: 290, sweetener: 40, clauseBonus: 50, perks: true },
  council: { enabled: false, solidarity: 200 },
  trades: { enabled: false, maxPartsOut: 2 },
  pacts: { maxRivals: 2 },
  contracts: { maxAmount: 150, maxPerTarget: 2 },
  boosts: { enabled: false, perBattle: 1 },
  features: { message: false, payments: false, pacts: false, wagers: false, auctionPhase: true, board: true },
  sponsor: { bonus: 150 },
  messages: { maxWords: 10, statementWords: 40, reflectionWords: 60, reactionWords: 25, notesChars: 3000, charsPerWord: 12 },
  basecamp: {
    pit_crew: {
      id: 'pit_crew', name: 'Pit crew', desc: 'More pit points to repair and refit between the battles of a round.',
      levels: ['250 pit points per battle break', '350 pit points', '500 pit points'], cost: [450, 700, 1000], enabled: true,
    },
    scouting: {
      id: 'scouting', name: 'Scouting', desc: 'Intel on rivals in the diplomacy briefing.',
      levels: [
        'see the builds 2 random rivals are fielding in this battle',
        'see the builds every rival is fielding in this battle',
        '+ every rival\'s tactics from their last battle and who messaged whom last battle',
      ], cost: UP_COST, enabled: false, // base game: scouting reads the diplomacy phase, which is parked
    },
    telemetry: {
      id: 'telemetry', name: 'Telemetry', desc: 'Detail of your own battle report.',
      levels: [
        'damage by weapon and by type, time spent in each tactic rule',
        '+ timeline of your fight and the full damage matrix',
        '+ which rules your rivals spent their time in',
      ], cost: UP_COST, enabled: true,
    },
    machine_shop: {
      id: 'machine_shop', name: 'Machine shop', desc: 'Cheaper shop parts; resale up to a higher share of market price (a part never sells for more than 90% of what you paid for it).',
      levels: ['shop prices −8%; resale up to 60% of market', 'shop prices −16%; resale up to 70% of market', 'shop prices −24%; resale up to 80% of market'], cost: UP_COST, enabled: false, // Season 2: never bought in Season 1 → removed
    },
    sponsorship: {
      id: 'sponsorship', name: 'Sponsorship', desc: 'Bigger stipend every round.',
      levels: ['stipend +80 per round', 'stipend +160 per round', 'stipend +260 per round'], cost: UP_COST, enabled: false, // Season 2: removed (the stipend is cut)
    },
    sim_lab: {
      id: 'sim_lab', name: 'Sim lab', desc: 'Practice sims of your tactics on the upcoming arena against rivals\' last known bots; the best plan is used.',
      levels: ['3 practice sims of your tactics', '6 sims each of your tactics + 1 variant (best is used)', '10 sims each of your tactics + 2 variants (best is used)'], cost: UP_COST, enabled: true,
    },
  },
  pitCrewPoints: [150, 250, 350, 500],
  sponsorshipBonus: [0, 80, 160, 260],
  machineShopDiscount: 0.08,
  machineShopResale: [0.5, 0.6, 0.7, 0.8],
  simLab: { sims: [0, 3, 6, 10], variants: [1, 1, 2, 3] },
};

/** Credits paid per round point (scaled by battles per round when `economy.prizeRefBattles` is set). */
export function prizeRate(cfg: SeasonConfig): number {
  const ref = cfg.economy.prizeRefBattles;
  if (!ref) return cfg.economy.prizePerPoint;
  return Math.round((cfg.economy.prizePerPoint * ref) / Math.max(1, cfg.battlesPerRound) * 100) / 100;
}

export function roundMultiplier(cfg: SeasonConfig, round: number): number {
  return Math.round((1 + cfg.roundMultiplierStep * (round - 1)) * 100) / 100;
}

/**
 * "classic" = every feature on, as before the base-game pass (deals, pacts, wagers, league match, message, council,
 * part offers, pit boosts, scouting; auctions in the workshop; league selling). Applied under the overrides.
 */
export const CLASSIC_PRESET: DeepPartial<SeasonConfig> = {
  deals: { match: { payment: 0.5, pact: 0.25, capPerBattle: 50 } },
  council: { enabled: true } as never,
  trades: { enabled: true } as never,
  boosts: { enabled: true } as never,
  basecamp: { scouting: { enabled: true } } as DeepPartial<SeasonConfig['basecamp']>,
};

export type Preset = 'base' | 'classic';

/** Deep-merge overrides into a copy of the default config (`preset` "classic" = everything on, see CLASSIC_PRESET). */
export function makeConfig(over: DeepPartial<SeasonConfig> = {}, preset: Preset = 'base'): SeasonConfig {
  const base = JSON.parse(JSON.stringify(DEFAULT_CONFIG)) as SeasonConfig;
  if (preset === 'classic') {
    merge(base, JSON.parse(JSON.stringify(CLASSIC_PRESET)));
    delete base.features;
  }
  return merge(base, over) as SeasonConfig;
}

/** The season's feature switches (absent = classic). */
export function featuresOf(cfg: SeasonConfig): Features {
  return cfg.features ?? CLASSIC_FEATURES;
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? (T[K] extends unknown[] ? T[K] : DeepPartial<T[K]>) : T[K] };

function merge(a: any, b: any): any {
  if (!b || typeof b !== 'object') return a;
  for (const [k, v] of Object.entries(b)) {
    if (v === undefined) continue;
    if (v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object') a[k] = merge(a[k], v);
    else a[k] = v;
  }
  return a;
}
