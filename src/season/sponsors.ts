// Sponsor packages for the pre-season sponsor draft: part families, package generation, discounts.
// Families are derived from catalog fields (category, weapon kind, damage type), never from hard-coded ids.
import { CATALOG, PARTS } from '../data/catalog';
import { Rng, hashStr } from '../shared/rng';
import type { PartDef, SponsorInfo, TeamId, WeaponDef } from '../shared/types';
import type { SeasonState } from './state';

export interface Family {
  id: string;
  label: string;
  /** Tagline used in package blurbs. */
  pitch: string;
}

export const FAMILIES: Family[] = [
  { id: 'spinners', label: 'spinner weapons', pitch: 'stored energy, delivered all at once' },
  { id: 'cutters', label: 'saws, hammers and crushers', pitch: 'patient damage that chews through plate' },
  { id: 'pushers', label: 'rams, wedges and flippers', pitch: 'control the floor and the hazards do the rest' },
  { id: 'guns', label: 'guns and launchers', pitch: 'hit them before they reach you' },
  { id: 'thermal', label: 'thermal weapons', pitch: 'heat wins long fights' },
  { id: 'electric', label: 'electric weapons', pitch: 'drain the battery, stun the brain' },
  { id: 'traps', label: 'deployers and traps', pitch: 'make the arena fight for you' },
  { id: 'armour', label: 'armour plates', pitch: 'outlast everybody' },
  { id: 'drives', label: 'drives and motors', pitch: 'be where the others are not' },
  { id: 'modules', label: 'modules', pitch: 'tricks nobody sees coming' },
];

function mainDmgType(w: WeaponDef): string | null {
  const d = w.dmg ?? {};
  let best: string | null = null;
  let v = 0;
  for (const [k, x] of Object.entries(d)) if ((x ?? 0) > v) { v = x ?? 0; best = k; }
  return best;
}

/** The family a part belongs to (null for chassis, power, controllers and sensors). */
export function familyOf(id: string): string | null {
  const p = CATALOG[id];
  if (!p) return null;
  if (p.category === 'armor') return 'armour';
  if (p.category === 'drive' || p.category === 'motor') return 'drives';
  if (p.category === 'module') return 'modules';
  if (p.category !== 'weapon') return null;
  const w = p as WeaponDef;
  const dt = mainDmgType(w);
  if (w.kind === 'spinner') return 'spinners';
  if (w.kind === 'saw' || w.kind === 'hammer' || w.kind === 'clamp') return 'cutters';
  if (w.kind === 'ram' || w.kind === 'wedge' || w.kind === 'flipper') return 'pushers';
  if (w.kind === 'deployer') return 'traps';
  if (dt === 'thermal' || w.kind === 'flamer' || w.kind === 'beam' || (!dt && (w.heatDmg ?? 0) > 0)) return 'thermal';
  if (dt === 'electric' || w.kind === 'tesla' || w.kind === 'emp') return 'electric';
  return 'guns';
}

export function familyLabel(id: string): string {
  return FAMILIES.find((f) => f.id === id)?.label ?? id;
}

const PREFIX = ['Kestrel', 'Bluefin', 'Corvid', 'Halcyon', 'Ironbark', 'Lumen', 'Marrow', 'Northgate', 'Quarry', 'Redline', 'Saltmarsh', 'Tallow', 'Umber', 'Vantage', 'Wrenfield', 'Zephyr', 'Cobalt', 'Juniper', 'Oxbow', 'Pikestaff'];
const SUFFIX = ['Dynamics', 'Foundry', 'Motor Works', 'Labs', 'Industrial', 'Freight', 'Energy', 'Outfitters', 'Robotics', 'Supply Co.', 'Engineering', 'Systems'];

function candidates(min: number, max: number): PartDef[] {
  return PARTS.filter((p) => p.tier < 3 && (p.category === 'weapon' || p.category === 'module') && p.cost >= min && p.cost <= max && p.id !== 'md_showboat');
}

/** Generate the sponsor packages for a season (deterministic from the seed and the catalog). */
export function generateSponsors(state: SeasonState, n: number): SponsorInfo[] {
  const cfg = state.config.sponsorDraft!;
  const rng = new Rng(hashStr(`${state.seed}:sponsors`));
  let cands = candidates(cfg.partMin, cfg.partMax);
  // Widen the window if the catalog changes and leaves too few candidates.
  for (let widen = 20; cands.length < n && widen <= 400; widen += 20) cands = candidates(cfg.partMin - widen, cfg.partMax + widen);
  const fams = rng.shuffle(FAMILIES.map((f) => f.id));
  const names = rng.shuffle(PREFIX.flatMap((p) => SUFFIX.map((s) => `${p} ${s}`)));
  const usedNames = new Set<string>();
  const chosen = fams.slice(0, n);
  // Signature parts: families that have candidates get one of their own; the others (armour, drives) get a part
  // from a family no package discounts, so every package points a different way.
  const sigOf: Record<number, PartDef> = {};
  const usedParts = new Set<string>();
  chosen.forEach((fam, i) => {
    const own = rng.shuffle(cands.filter((p) => familyOf(p.id) === fam && !usedParts.has(p.id)))[0];
    if (own) { sigOf[i] = own; usedParts.add(own.id); }
  });
  chosen.forEach((_fam, i) => {
    if (sigOf[i]) return;
    const usedFams = new Set(Object.values(sigOf).map((p) => familyOf(p.id)));
    const free = rng.shuffle(cands.filter((p) => !usedParts.has(p.id)));
    const pick = free.find((p) => !chosen.includes(familyOf(p.id) ?? '') && !usedFams.has(familyOf(p.id))) ?? free.find((p) => !usedFams.has(familyOf(p.id))) ?? free[0];
    if (pick) { sigOf[i] = pick; usedParts.add(pick.id); }
  });
  const out: SponsorInfo[] = [];
  chosen.forEach((fam, i) => {
    const sig = sigOf[i];
    if (!sig) return;
    const name = names.find((x) => !usedNames.has(x.split(' ')[0])) ?? `Sponsor ${i + 1}`;
    usedNames.add(name.split(' ')[0]);
    const f = FAMILIES.find((x) => x.id === fam)!;
    const sameFam = familyOf(sig.id) === fam;
    out.push({
      id: `sp_${name.split(' ')[0].toLowerCase()}`,
      name,
      blurb: `${name}: ${f.pitch}. Free ${sig.name}${sameFam ? '' : ` (${familyLabel(familyOf(sig.id) ?? '')})`}, ${Math.round(cfg.discount * 100)}% off ${f.label} all season.`,
      part: sig.id,
      family: fam,
      familyLabel: f.label,
      discount: cfg.discount,
      ...(cfg.clauseBonus ? { clause: clauseFor(fam, cfg.clauseBonus) } : {}),
    });
  });
  return out;
}

export function sponsorOf(state: SeasonState, team: TeamId): SponsorInfo | null {
  const id = state.teams[team].sponsor;
  if (!id || !state.draft) return null;
  return state.draft.sponsors.find((s) => s.id === id) ?? null;
}

/** Sponsor discount on a part for a team (0 when none). */
export function sponsorDiscount(state: SeasonState, team: TeamId, id: string): number {
  const sp = sponsorOf(state, team);
  if (!sp) return 0;
  return familyOf(id) === sp.family ? sp.discount : 0;
}

/** One line per team: who is sponsored by whom (empty before the draft). */
export function sponsorLines(state: SeasonState, label: (t: TeamId) => string): string[] {
  if (!state.draft?.picks.length) return [];
  return state.draft.picks.map((p) => `- ${label(p.team)}: **${p.sponsor.name}** — free ${CATALOG[p.sponsor.part]?.name ?? p.sponsor.part}, −${Math.round(p.sponsor.discount * 100)}% on ${p.sponsor.familyLabel}${p.sponsor.clause ? `; clause: ${p.sponsor.clause.bonus} cr per battle to ${p.sponsor.clause.desc}` : ''}`);
}

// ───────────── sponsor clauses (per-battle bonus, computed exactly from the battle result) ─────────────

export interface ClauseDef {
  id: string;
  /** Text after "pays you N cr for each battle in which you …". */
  desc: string;
  met: (ctx: ClauseCtx) => boolean;
}

export interface ClauseCtx {
  team: TeamId;
  result: import('../shared/types').BattleResult;
  /** Chassis max HP of the bot the team fielded. */
  hullMax: number;
  /** Family this package discounts (for "most damage with …" clauses). */
  family: string;
}

const NAME_TO_ID: Record<string, string> = Object.fromEntries(PARTS.map((p) => [p.name, p.id]));

/** Damage a team dealt with weapons of one family (from the result's per-source breakdown). */
export function familyDamage(result: import('../shared/types').BattleResult, team: TeamId, family: string): number {
  const by = result.stats[team]?.bySource ?? {};
  let sum = 0;
  for (const [src, v] of Object.entries(by)) {
    const id = NAME_TO_ID[src] ?? (CATALOG[src] ? src : null);
    if (id && familyOf(id) === family) sum += v;
  }
  return sum;
}

export const CLAUSES: Record<string, ClauseDef> = {
  family_top: {
    id: 'family_top', desc: 'deal at least 250 damage with {family}',
    met: ({ team, result, family }) => familyDamage(result, team, family) >= 250,
  },
  arena_kill: {
    id: 'arena_kill', desc: 'finish a rival by pit or count-out (credited to you)',
    met: ({ team, result }) => result.eliminations.some((e) => e.by === team && e.team !== team && (e.cause === 'pit' || e.cause === 'countout')),
  },
  first_ko: {
    id: 'first_ko', desc: 'land the first finishing blow of the battle',
    met: ({ team, result }) => {
      const first = result.eliminations.filter((e) => e.cause !== 'survived' && e.by).sort((a, b) => a.t - b.t)[0];
      return !!first && first.by === team;
    },
  },
  iron_hull: {
    id: 'iron_hull', desc: 'survive to the end with at least 35% hull',
    met: ({ team, result, hullMax }) => {
      const el = result.eliminations.find((e) => e.team === team);
      return !!el && el.cause === 'survived' && (result.condition[team]?.hull ?? 0) >= 0.35 * hullMax;
    },
  },
  final_two: {
    id: 'final_two', desc: 'finish in the top two',
    met: ({ team, result }) => result.placements.indexOf(team) >= 0 && result.placements.indexOf(team) < 2,
  },
  spread: {
    id: 'spread', desc: 'deal at least 25 damage to each of 4 or more different rivals',
    met: ({ team, result }) => Object.entries(result.damage[team] ?? {}).filter(([t, v]) => t !== team && v >= 25).length >= 4,
  },
};

/** Clause per discount family: brand-matching, and each rewards a different style. */
export const FAMILY_CLAUSE: Record<string, string> = {
  spinners: 'family_top', cutters: 'family_top', guns: 'family_top', thermal: 'family_top', electric: 'family_top',
  pushers: 'arena_kill', traps: 'spread', armour: 'iron_hull', drives: 'first_ko', modules: 'final_two',
};

export function clauseFor(family: string, bonus: number): SponsorInfo['clause'] {
  const def = CLAUSES[FAMILY_CLAUSE[family] ?? 'final_two'];
  return { id: def.id, desc: def.desc.replace('{family}', familyLabel(family)), bonus };
}

/** Sponsor clause payouts for one battle: [{team, sponsor, desc, bonus}] for every team whose clause was met. */
export function judgeClauses(state: SeasonState, result: import('../shared/types').BattleResult): { team: TeamId; sponsor: string; desc: string; bonus: number }[] {
  const out: { team: TeamId; sponsor: string; desc: string; bonus: number }[] = [];
  for (const p of state.draft?.picks ?? []) {
    const c = p.sponsor.clause;
    if (!c || !c.bonus) continue;
    const def = CLAUSES[c.id];
    const build = state.teams[p.team].build;
    if (!def || !build) continue;
    const hullMax = CATALOG[build.chassis]?.hp ?? 1;
    if (def.met({ team: p.team, result, hullMax, family: p.sponsor.family })) out.push({ team: p.team, sponsor: p.sponsor.name, desc: c.desc, bonus: c.bonus });
  }
  return out;
}
