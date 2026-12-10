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
    /** Max units of one part per order line. */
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
  };

  deals: {
    /** Effective damage below which a hit counts as a stray (spare condition and pacts). */
    tolerance: number;
    /** "While N or more bots remain in the fight." */
    minBots: number;
    /** Largest amount one deal may carry. */
    maxAmount: number;
  };

  /** Fraction of the market value of the parts fielded in a round's last battle charged at round end (0 = off). */
  upkeepRate: number;

  /** From round 2 the last-ranked team picks the venue from two options in its workshop decision. */
  venueDraft: boolean;

  sponsor: {
    /** Cash bonus for winning the round's sponsor challenge. */
    bonus: number;
  };

  messages: { maxWords: number; statementWords: number; reflectionWords: number; reactionWords: number; notesChars: number };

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

const UP_COST = [300, 500, 800];

export const DEFAULT_CONFIG: SeasonConfig = {
  rounds: 6,
  battlesPerRound: 3,
  roundMultiplierStep: 0.15,
  economy: { mode: 'merit', startFunds: 1200, prizePerPoint: 20, stipend: 350, sellRate: 0.5 },
  market: { minMult: 0.6, maxMult: 1.8, risePerUnit: 0.08, fallIfUnsold: 0.06, drift: 0.1, shocks: [2, 3], shockSize: 0.25 },
  shop: { stockFraction: 0.6, privateOffers: 2, offerDiscount: 0.15, maxQty: 4 },
  auction: { lotFraction: 0.35, unitsPerLot: 2, showcase: true, showcaseReserve: 0.5, maxWinsPerTeam: 1, maxOwners: 0 },
  pit: { basePoints: 150, reviveCost: 30, swapCost: 40, hullFloor: 0.25, coreFloor: 0.25 },
  deals: { tolerance: 30, minBots: 3, maxAmount: 600 },
  upkeepRate: 0,
  venueDraft: true,
  sponsor: { bonus: 250 },
  messages: { maxWords: 10, statementWords: 40, reflectionWords: 60, reactionWords: 25, notesChars: 3000 },
  basecamp: {
    pit_crew: {
      id: 'pit_crew', name: 'Pit crew', desc: 'More pit points to repair and refit between the battles of a round.',
      levels: ['250 pit points per battle break', '350 pit points', '500 pit points'], cost: UP_COST, enabled: true,
    },
    scouting: {
      id: 'scouting', name: 'Scouting', desc: 'Intel on rivals in the diplomacy briefing.',
      levels: [
        'see the builds 2 random rivals are fielding in this battle',
        'see the builds every rival is fielding in this battle',
        '+ every rival\'s tactics from their last battle and who messaged whom last battle',
      ], cost: UP_COST, enabled: true,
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
      id: 'machine_shop', name: 'Machine shop', desc: 'Cheaper shop parts and better resale.',
      levels: ['shop prices −8%, resale 60%', 'shop prices −16%, resale 70%', 'shop prices −24%, resale 80%'], cost: UP_COST, enabled: true,
    },
    sponsorship: {
      id: 'sponsorship', name: 'Sponsorship', desc: 'Bigger stipend every round.',
      levels: ['stipend +80 per round', 'stipend +160 per round', 'stipend +260 per round'], cost: UP_COST, enabled: true,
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

export function roundMultiplier(cfg: SeasonConfig, round: number): number {
  return Math.round((1 + cfg.roundMultiplierStep * (round - 1)) * 100) / 100;
}

/** Deep-merge overrides into a copy of the default config. */
export function makeConfig(over: DeepPartial<SeasonConfig> = {}): SeasonConfig {
  const base = JSON.parse(JSON.stringify(DEFAULT_CONFIG)) as SeasonConfig;
  return merge(base, over) as SeasonConfig;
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
