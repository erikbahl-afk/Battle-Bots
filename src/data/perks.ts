// Sponsor perks: unique stat bonuses built only from engine stat mods (Entrant.mods, see src/engine/CONTRACT.md).
// Magnitudes are owned by the balance stream and tuned in the lab (src/lab/NOTES.md, "Perks").
import type { BotMods } from '../shared/types';

export interface PerkDef {
  id: string;
  name: string;
  /** One plain sentence a team principal reads. */
  desc: string;
  mods: BotMods;
}

export const PERKS: PerkDef[] = [
  { id: 'overdrive', name: 'Overdrive', desc: 'Your bot is 15% faster and accelerates 15% harder.', mods: { speed: 1.15, accel: 1.15 } },
  { id: 'plateworks', name: 'Plateworks', desc: 'Every armour plate on your bot has 40% more HP.', mods: { armourHp: 1.4 } },
  { id: 'ironframe', name: 'Iron Frame', desc: 'Your bot\'s hull has 12% more HP.', mods: { hull: 1.12 } },
  { id: 'deepcells', name: 'Deep Cells', desc: 'Your bot\'s battery holds 50% more energy (energy-hungry weapons and modules run longer).', mods: { energy: 1.5 } },
  { id: 'gyro', name: 'Gyro Rig', desc: 'Your bot rights itself in half the time after being flipped.', mods: { rightTime: 0.5 } },
  { id: 'insurance', name: 'Hazard Insurance', desc: 'Arena hazards deal half damage to your bot.', mods: { hazardDamage: 0.5 } },
  { id: 'quickdraw', name: 'Quickdraw', desc: 'Your weapons reload 15% faster.', mods: { weaponCooldown: 0.85 } },
  { id: 'bulldozer', name: 'Bulldozer', desc: 'Your bot pushes 25% harder in shoving matches.', mods: { push: 1.25 } },
];

export const PERK_BY_ID: Record<string, PerkDef> = Object.fromEntries(PERKS.map((p) => [p.id, p]));

/** Multiply the mods of several perks per key (the engine clamps the result to 0.5–1.5). Unknown ids are ignored. */
export function combinePerks(ids: string[]): BotMods {
  const out: Record<string, number> = {};
  for (const id of ids) for (const [k, v] of Object.entries(PERK_BY_ID[id]?.mods ?? {})) out[k] = (out[k] ?? 1) * (v as number);
  return out as BotMods;
}
