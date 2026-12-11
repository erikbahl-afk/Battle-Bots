// Small shared helpers for the viewer (DOM, formatting, team lookups).
import { TEAMS } from '../../src/shared/teams';
import type { Show, TeamId, TeamInfo, VenueTheme } from '../../src/shared/types';
import { VENUES } from '../../src/arena/venues';
import { flagSvg } from './flags';

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : Math.min(n % 10, 4) % 4]}`;
export const cr = (n: number) => `${Math.round(n).toLocaleString('en-US')} cr`;
export const signed = (n: number, d = 0) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n).toFixed(d)}`;
export const pct = (f: number) => `${Math.round(clamp(f, 0, 1) * 100)}%`;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

/** Team display info: the show's own list wins, then the shared table, then a grey fallback. */
let showTeams: Partial<Record<string, TeamInfo>> = {};
let brains: Record<string, string> = {};
/** Small badge with the model that plays a team (`show.brains`); empty when the season has none. */
export function brainBadge(id: TeamId | string | null | undefined): string {
  const b = brains[String(id ?? '')];
  return b ? `<i class="brain" title="${esc(b)}: the model that plays this team">${esc(b)}</i>` : '';
}
export function setShowTeams(show: Show) {
  brains = { ...((show as { brains?: Record<string, string> }).brains ?? {}) };
  showTeams = {};
  for (const t of show.teams ?? []) showTeams[t.id] = t;
}
export function team(id: TeamId | string | null | undefined): TeamInfo {
  const k = String(id ?? '');
  return showTeams[k] ?? (TEAMS as Record<string, TeamInfo>)[k] ?? { id: k as TeamId, country: k || '—', teamName: k || '—', color: '#8b96a5', accent: '#ffffff' };
}
export const tcolor = (id: TeamId | string | null | undefined) => team(id).color;

/** Inline team chip: flag + code in team colour. */
export function chip(id: TeamId | string | null | undefined, opts: { name?: boolean } = {}): string {
  if (!id) return '<span class="chip chip-none">—</span>';
  const t = team(id);
  return `<span class="chip" style="--tc:${esc(t.color)}">${flagSvg(t.id)}<b>${esc(t.id)}</b>${opts.name ? `<span>${esc(t.country)}</span>` : ''}</span>`;
}

export function venueByKey(key: string | undefined | null): VenueTheme | undefined {
  if (!key) return undefined;
  const n = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  return VENUES.find((v) => n(v.key) === n(key) || n(v.name) === n(key));
}

export function fmtClock(t: number, tenths = false): string {
  const m = Math.floor(t / 60), s = t - m * 60;
  return tenths ? `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}` : `${m}:${String(Math.floor(s)).padStart(2, '0')}`;
}

export function words(text: string): number {
  return (text.match(/\S+/g) ?? []).length;
}

export const storage = {
  get(k: string): string | null {
    try { return window.localStorage.getItem(k); } catch { return null; }
  },
  set(k: string, v: string) {
    try { window.localStorage.setItem(k, v); } catch { /* private mode / blocked */ }
  },
};
