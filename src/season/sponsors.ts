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
  return state.draft.picks.map((p) => `- ${label(p.team)}: **${p.sponsor.name}** — free ${CATALOG[p.sponsor.part]?.name ?? p.sponsor.part}, −${Math.round(p.sponsor.discount * 100)}% on ${p.sponsor.familyLabel}`);
}
