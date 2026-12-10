// Pit boosts: a one-battle upgrade bought in the pit (`"boost": "<id>"`). It only changes the bot through the engine's
// stat mods (Entrant.mods, the same fields sponsor perks use) for that one battle; it never touches the score, is not
// part of the bot, cannot be traded and is not counted in any cost cap. Paid from funds at pit resolution, no refund.
import type { BotMods, TeamId } from '../shared/types';
import type { SeasonState } from './state';

export interface BoostDef {
  id: string;
  name: string;
  price: number;
  /** One plain sentence. */
  text: string;
  mods: BotMods;
}

/** Default items: roughly a third to a half of a sponsor perk's strength. */
export const BOOSTS: BoostDef[] = [
  { id: 'nitro', name: 'Nitro shot', price: 140, text: 'Your bot is 8% faster and accelerates 8% harder this battle.', mods: { speed: 1.08, accel: 1.08 } },
  { id: 'cells', name: 'Fresh cells', price: 110, text: 'Your battery holds 20% more energy this battle.', mods: { energy: 1.2 } },
  { id: 'wrap', name: 'Ablative wrap', price: 160, text: 'Your hull has 5% more HP this battle.', mods: { hull: 1.05 } },
  { id: 'boots', name: 'Hazard boots', price: 120, text: 'Arena hazards deal 20% less damage to your bot this battle.', mods: { hazardDamage: 0.8 } },
  { id: 'loaders', name: 'Quick loaders', price: 180, text: 'Your weapons reload 8% faster this battle.', mods: { weaponCooldown: 0.92 } },
];

declare module './state' {
  interface TeamState {
    /** Boost bought for battle `key` (e.g. "R2B1"). */
    boost?: { key: string; id: string } | null;
    /** Credits spent on boosts in round `round` (reported in the round payout). */
    boostSpent?: { round: number; cr: number };
  }
}

export function boostsOn(state: SeasonState): boolean {
  return !!state.config.boosts?.enabled;
}

export function boostItems(state: SeasonState): BoostDef[] {
  return state.config.boosts?.items ?? BOOSTS;
}

export function boostById(state: SeasonState, id: string): BoostDef | undefined {
  return boostItems(state).find((b) => b.id === id);
}

/** Validate a pit `boost` field: returns the id or null (with a warning). `funds` = cash left for it. */
export function checkBoost(state: SeasonState, raw: unknown, funds: number, warnings: string[]): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (!boostsOn(state)) { warnings.push('boost: pit boosts are not part of this season; ignored'); return null; }
  const b = typeof raw === 'string' ? boostById(state, raw) : undefined;
  if (!b) { warnings.push(`boost must be one of ${boostItems(state).map((x) => `"${x.id}"`).join(', ')} or null; dropped`); return null; }
  if (b.price > funds) { warnings.push(`boost "${b.id}" costs ${b.price} cr but you have ${funds} cr spendable; dropped`); return null; }
  return b.id;
}

const clamp = (x: number) => Math.min(1.5, Math.max(0.5, x));

/** Combine the sponsor perk mods with this battle's boost (multiplied per key, clamped to the engine's 0.5–1.5). */
export function withBoost(state: SeasonState, team: TeamId, perk: BotMods | undefined): BotMods | undefined {
  const s = state.teams[team];
  const key = `R${state.cursor.round}B${state.cursor.battle}`;
  const b = s.boost && s.boost.key === key ? boostById(state, s.boost.id) : undefined;
  if (!b) return perk;
  const out: Record<string, number> = { ...(perk ?? {}) } as Record<string, number>;
  for (const [k, v] of Object.entries(b.mods)) out[k] = clamp((out[k] ?? 1) * (v as number));
  return out as BotMods;
}

export function boostBriefing(state: SeasonState, spendable: number): string[] {
  if (!boostsOn(state)) return [];
  return [
    `## Boosts (optional, one per battle: \`"boost": "<id>"\`)`,
    `A one-battle upgrade paid from your funds now (you have ${spendable} cr spendable), no refund. It changes only your bot, never the score, and stacks with your sponsor perk.`,
    ...boostItems(state).map((b) => `- \`${b.id}\` ${b.name}, ${b.price} cr: ${b.text}`),
    '',
  ];
}

/** Pit resolution: pay for the boost and arm it for this battle. Returns the pit-card record, or null. */
export function buyBoost(state: SeasonState, team: TeamId, id: string | null | undefined): { id: string; name: string; text: string; price: number } | null {
  const s = state.teams[team];
  const key = `R${state.cursor.round}B${state.cursor.battle}`;
  const b = id && boostsOn(state) ? boostById(state, id) : undefined;
  if (!b || b.price > s.funds - s.reserved) { s.boost = null; return null; }
  s.funds -= b.price;
  s.ledger.upgrades += b.price; // lifetime non-part spending (ledger has no boost field)
  const r = state.cursor.round;
  if (!s.boostSpent || s.boostSpent.round !== r) s.boostSpent = { round: r, cr: 0 };
  s.boostSpent.cr += b.price;
  s.boost = { key, id: b.id };
  return { id: b.id, name: b.name, text: b.text, price: b.price };
}

export function boostSpent(state: SeasonState, team: TeamId): number {
  const b = state.teams[team].boostSpent;
  return b && b.round === state.cursor.round ? b.cr : 0;
}
