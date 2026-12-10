// Pit: carried-over condition, part swaps and repairs between the battles of a round.
import { CATALOG } from '../data/catalog';
import { slotList, starterBuild } from '../engine/index';
import type { BotBuild, BotCondition, ChassisDef, PartCategory, TeamId } from '../shared/types';
import { councilPitMult, councilSwapFree } from './council';
import { marketPrice } from './market';
import type { SeasonState } from './state';
import { sponsorOf } from './sponsors';
import { PITCREW_MULT } from './goals';

export interface PitPlan {
  points: number;
  swapCost: number;
  swaps: { slot: string; from: string | null; to: string | null }[];
  repairs: { slot: string; name: string; points: number }[];
  spent: number;
  /** Absolute HP per slot after repairs (the battle's starting condition). */
  condition: BotCondition;
  before: Record<string, number>;
  after: Record<string, number>;
  errors: string[];
  warnings: string[];
  /** True for the first battle of a round: everything fresh, swaps free. */
  fresh: boolean;
  /** Damaged units on the bench after this pit stop (HP per part id), with `pit.benchKeepsDamage`. */
  benched?: Record<string, number[]>;
}

const AUTO_ORDER: (string | PartCategory)[] = ['hull', 'drive', 'motor', 'power', 'controller', 'sensor', 'weapon', 'module', 'armor'];

export function pitPoints(state: SeasonState, team: TeamId): number {
  const base = state.config.pitCrewPoints[state.teams[team].basecamp.pit_crew ?? 0] ?? state.config.pit.basePoints;
  // Sponsor perk "Pit Crew Contract" (sponsors v2): +30% pit points.
  const pts = sponsorOf(state, team)?.perk?.id === 'pitcrew' ? Math.round(base * PITCREW_MULT) : base;
  return Math.round(pts * councilPitMult(state)); // council motion "Lean pit"
}

/** Plan the pit stop for `build`. Errors only for unaffordable swaps (the build itself is validated elsewhere). */
export function planPit(state: SeasonState, team: TeamId, build: BotBuild, repairs?: { slot: string; points: number }[] | null): PitPlan {
  const cfg = state.config;
  const s = state.teams[team];
  const points = pitPoints(state, team);
  const fresh = state.cursor.battle <= 1 || !s.lastBuild || !s.condition;
  const newSlots = slotList(build);
  const cond: BotCondition = {};
  const errors: string[] = [];
  const warnings: string[] = [];
  const swaps: PitPlan['swaps'] = [];
  if (fresh) {
    for (const ns of newSlots) cond[ns.key] = ns.def.hp;
    const frac: Record<string, number> = {};
    for (const ns of newSlots) frac[ns.key] = 1;
    if (repairs?.length) warnings.push('repairs ignored: your bot is fully repaired before the first battle of a round');
    return { points, swapCost: 0, swaps, repairs: [], spent: 0, condition: cond, before: frac, after: { ...frac }, errors, warnings, fresh, benched: {} };
  }
  const prev = s.lastBuild!;
  const prevCond = s.condition!;
  const oldSlots = slotList(prev).map((o) => ({ key: o.key, id: o.partId, hp: prevCond[o.key] ?? o.def.hp, used: false }));
  const oldAt = new Map(oldSlots.map((o) => [o.key, o]));
  const pending: typeof newSlots = [];
  for (const ns of newSlots) {
    const o = oldAt.get(ns.key);
    if (o && o.id === ns.partId) { cond[ns.key] = o.hp; o.used = true; }
    else pending.push(ns);
  }
  // Bench (red team): a damaged unit taken out mid-round stays damaged; refitting it later in the round is not a free
  // repair. Units come from storage healthiest first: fresh units, then the best benched one.
  const keepBench = !!cfg.pit.benchKeepsDamage;
  const bench: Record<string, number[]> = keepBench ? Object.fromEntries(Object.entries(s.benched ?? {}).map(([k, v]) => [k, [...v]])) : {};
  const prevCount: Record<string, number> = {};
  for (const o of oldSlots) prevCount[o.id] = (prevCount[o.id] ?? 0) + 1;
  const takenFresh: Record<string, number> = {};
  for (const ns of pending) {
    const moved = oldSlots.find((o) => !o.used && o.id === ns.partId);
    if (moved) { moved.used = true; cond[ns.key] = moved.hp; continue; }
    const id = ns.partId;
    const freshLeft = (s.inventory[id] ?? 0) - (prevCount[id] ?? 0) - (bench[id]?.length ?? 0) - (takenFresh[id] ?? 0);
    if (!keepBench || freshLeft > 0 || !bench[id]?.length) { takenFresh[id] = (takenFresh[id] ?? 0) + 1; cond[ns.key] = ns.def.hp; continue; }
    const list = bench[id];
    let bi = 0;
    list.forEach((hp, k) => { if (hp > list[bi]) bi = k; });
    cond[ns.key] = Math.min(ns.def.hp, list[bi]);
    list.splice(bi, 1);
    if (!list.length) delete bench[id];
  }
  // Units of the last bot the team no longer owns (traded away, loan returned): not benched, and removing them is free.
  const gone: Record<string, number> = {};
  for (const [id, n] of Object.entries(prevCount)) if (n > (s.inventory[id] ?? 0)) gone[id] = n - (s.inventory[id] ?? 0);
  const goneBench = { ...gone };
  if (keepBench) for (const o of oldSlots) if (!o.used && o.hp < (CATALOG[o.id]?.hp ?? 0)) { if ((goneBench[o.id] ?? 0) > 0) { goneBench[o.id]--; continue; } (bench[o.id] ??= []).push(o.hp); }
  const newAt = new Map(newSlots.map((n) => [n.key, n.partId]));
  const keys = new Set([...oldAt.keys(), ...newAt.keys()]);
  for (const k of keys) {
    const from = oldAt.get(k)?.id ?? null;
    const to = newAt.get(k) ?? null;
    if (from !== to) swaps.push({ slot: k, from, to });
  }
  let forced = 0;
  for (const sw of swaps) if (sw.from && (gone[sw.from] ?? 0) > 0) { gone[sw.from]--; forced++; }
  const unit = councilSwapFree(state) ? 0 : cfg.pit.swapCost; // council motion "Open garage"
  const swapCost = (swaps.length - forced) * unit;
  if (swapCost > points) errors.push(`part swaps cost ${swapCost} pit points (${swaps.length - forced} changed slot(s) × ${unit}${forced ? `; ${forced} forced by parts you no longer own are free` : ''}) but you have ${points}: change fewer slots`);

  // League safety rule: minimum starting hull.
  const hullMax = CATALOG[build.chassis]?.hp ?? 1;
  if ((cond.hull ?? hullMax) < cfg.pit.hullFloor * hullMax) cond.hull = Math.round(cfg.pit.hullFloor * hullMax);
  // ... and the parts that make it move and think are patched up enough to work.
  const coreFloor = cfg.pit.coreFloor ?? 0;
  for (const ns of newSlots) {
    if (['drive', 'motor', 'power', 'controller'].includes(ns.key) && cond[ns.key] < coreFloor * ns.def.hp) cond[ns.key] = Math.round(coreFloor * ns.def.hp * 10) / 10;
  }

  const before: Record<string, number> = {};
  for (const ns of newSlots) before[ns.key] = frac(cond[ns.key], ns.def.hp);

  let left = Math.max(0, points - swapCost);
  const done = new Map<string, number>();
  const maxOf = new Map(newSlots.map((n) => [n.key, n.def.hp]));
  const catOf = new Map(newSlots.map((n) => [n.key, n.def.category as string]));
  const repairSlot = (key: string, want: number): number => {
    const max = maxOf.get(key)!;
    let hp = cond[key];
    let used = 0;
    if (hp <= 0 && key !== 'hull') {
      if (want < cfg.pit.reviveCost + 1 || left < cfg.pit.reviveCost + 1) return 0;
      used += cfg.pit.reviveCost;
      left -= cfg.pit.reviveCost;
      want -= cfg.pit.reviveCost;
    }
    const add = Math.max(0, Math.min(want, left, max - hp));
    hp += add;
    left -= add;
    used += add;
    cond[key] = Math.round(hp * 10) / 10;
    if (used > 0) done.set(key, (done.get(key) ?? 0) + used);
    return used;
  };
  for (const r of repairs ?? []) {
    if (!r || typeof r.slot !== 'string' || !maxOf.has(r.slot)) { warnings.push(`repairs: unknown slot "${r?.slot}" ignored (valid: ${[...maxOf.keys()].join(', ')})`); continue; }
    const pts = Math.max(0, Math.floor(Number(r.points) || 0));
    if (pts > 0) repairSlot(r.slot, pts);
  }
  // Auto-spend the rest: hull → drive → motor → power → controller → sensor → weapons → modules → armour.
  for (const cat of AUTO_ORDER) {
    for (const ns of newSlots) {
      if (left <= 0) break;
      const match = cat === 'hull' ? ns.key === 'hull' : ns.key !== 'hull' && catOf.get(ns.key) === cat;
      if (!match) continue;
      if (cond[ns.key] < maxOf.get(ns.key)!) repairSlot(ns.key, left);
    }
  }
  const after: Record<string, number> = {};
  for (const ns of newSlots) after[ns.key] = frac(cond[ns.key], ns.def.hp);
  const rep = [...done.entries()].map(([slot, pts]) => ({ slot, name: CATALOG[newAt.get(slot)!]?.name ?? slot, points: Math.round(pts) }));
  const spent = Math.min(points, swapCost + rep.reduce((a, r) => a + r.points, 0));
  return { points, swapCost, swaps, repairs: rep, spent, condition: cond, before, after, errors, warnings, fresh, ...(keepBench ? { benched: bench } : {}) };
}

/**
 * Parts the league must issue so that `inv` can field a legal bot (cheapest missing core parts; if the owned parts are
 * too heavy, the biggest chassis and the lightest core set). Pure: `inv` is not modified. Empty if already fieldable.
 */
export function leagueIssueParts(state: SeasonState, inv: Record<string, number>): string[] {
  const have: Record<string, number> = {};
  for (const [k, v] of Object.entries(inv)) if (v > 0) have[k] = v;
  if (starterBuild(have)) return [];
  const out: string[] = [];
  const add = (id: string) => { have[id] = (have[id] ?? 0) + 1; out.push(id); };
  const cheapest = (cat: string) =>
    Object.values(CATALOG).filter((p) => p.category === cat && p.tier < 3).sort((a, b) => marketPrice(state, a.id) - marketPrice(state, b.id) || a.mass - b.mass)[0];
  for (const cat of ['chassis', 'drive', 'motor', 'power', 'controller']) {
    if (!Object.keys(have).some((id) => CATALOG[id]?.category === cat)) add(cheapest(cat).id);
  }
  if (!starterBuild(have)) {
    const light = (cat: string) => Object.values(CATALOG).filter((p) => p.category === cat && p.tier < 3).sort((a, b) => a.mass - b.mass || a.cost - b.cost)[0].id;
    const big = Object.values(CATALOG).filter((p) => p.category === 'chassis' && p.tier < 3).sort((a, b) => (b as ChassisDef).payload - (a as ChassisDef).payload)[0].id;
    for (const id of [big, light('drive'), light('motor'), light('power'), light('controller')]) if (!starterBuild(have)) add(id);
  }
  return out;
}

/** Market cost of the league issue for `inv` (0 if it can already field a legal bot). */
export function leagueIssueNeed(state: SeasonState, inv: Record<string, number>): number {
  return leagueIssueParts(state, inv).reduce((a, id) => a + marketPrice(state, id), 0);
}

function frac(hp: number, max: number): number {
  return Math.round(Math.max(0, Math.min(1, hp / max)) * 100) / 100;
}

/** Readable differences between two builds, for the pit card. */
export function buildChanges(prev: BotBuild | null, next: BotBuild): string[] {
  if (!prev) return ['New bot'];
  const out: string[] = [];
  const nm = (id: string | null | undefined) => (id ? CATALOG[id]?.name ?? id : 'none');
  if (prev.name !== next.name) out.push(`Renamed: ${prev.name} → ${next.name}`);
  const core: [keyof BotBuild, string][] = [['chassis', 'Chassis'], ['drive', 'Drive'], ['motor', 'Motor'], ['power', 'Power'], ['controller', 'Controller'], ['sensor', 'Sensor']];
  for (const [k, label] of core) {
    const a = (prev[k] as string | null | undefined) ?? null;
    const b = (next[k] as string | null | undefined) ?? null;
    if (a !== b) {
      if (!a) out.push(`+ ${nm(b)} (${label.toLowerCase()})`);
      else if (!b) out.push(`− ${nm(a)} (${label.toLowerCase()})`);
      else out.push(`${label}: ${nm(a)} → ${nm(b)}`);
    }
  }
  for (const f of ['front', 'rear', 'left', 'right', 'top', 'bottom'] as const) {
    const a = prev.armor?.[f] ?? null;
    const b = next.armor?.[f] ?? null;
    if (a === b) continue;
    if (!a) out.push(`+ ${nm(b)} armour (${f})`);
    else if (!b) out.push(`− ${nm(a)} armour (${f})`);
    else out.push(`${cap(f)} armour: ${nm(a)} → ${nm(b)}`);
  }
  for (const f of ['front', 'left', 'right', 'rear', 'top'] as const) {
    const a = (prev.mounts?.[f] ?? []).filter((x): x is string => !!x);
    const b = (next.mounts?.[f] ?? []).filter((x): x is string => !!x);
    const { added, removed } = multisetDiff(a, b);
    if (added.length === 1 && removed.length === 1) out.push(`${cap(f)} mount: ${nm(removed[0])} → ${nm(added[0])}`);
    else {
      for (const id of added) out.push(`+ ${nm(id)} (${f})`);
      for (const id of removed) out.push(`− ${nm(id)} (${f})`);
    }
  }
  const { added, removed } = multisetDiff(prev.bays ?? [], next.bays ?? []);
  for (const id of added) out.push(`+ ${nm(id)} (bay)`);
  for (const id of removed) out.push(`− ${nm(id)} (bay)`);
  return out;
}

function multisetDiff(a: string[], b: string[]): { added: string[]; removed: string[] } {
  const left = [...a];
  const added: string[] = [];
  for (const id of b) {
    const i = left.indexOf(id);
    if (i >= 0) left.splice(i, 1);
    else added.push(id);
  }
  return { added, removed: left };
}

function cap(s: string): string {
  return s[0].toUpperCase() + s.slice(1);
}
