// Season folders: seasons/<id>/{state.json, show.json, replays/, briefings/, decisions/, rulebook.md}.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CATALOG } from '../data/catalog';
import { TEAM_LIST } from '../shared/teams';
import type { Replay, Show } from '../shared/types';
import type { SeasonState } from './state';

/** Root folder for seasons (env IRON_SUMMIT_SEASONS overrides, read on every call). */
export function seasonsRoot(): string {
  return process.env.IRON_SUMMIT_SEASONS ?? join(process.cwd(), 'seasons');
}

export function seasonDir(id: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) throw new Error(`bad season id "${id}" (letters, digits, - and _ only)`);
  return join(seasonsRoot(), id);
}

export function ensureDirs(id: string): string {
  const dir = seasonDir(id);
  for (const sub of ['', 'replays', 'briefings', 'decisions']) mkdirSync(join(dir, sub), { recursive: true });
  return dir;
}

function atomicWrite(path: string, text: string): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

export function saveState(state: SeasonState): void {
  const dir = ensureDirs(state.id);
  atomicWrite(join(dir, 'state.json'), JSON.stringify(state));
}

export function loadState(id: string): SeasonState {
  const p = join(seasonDir(id), 'state.json');
  if (!existsSync(p)) throw new Error(`no season "${id}" (missing ${p}); run "season.ts init --id ${id}" first`);
  return JSON.parse(readFileSync(p, 'utf8')) as SeasonState;
}

export function writeReplay(id: string, key: string, replay: Replay): void {
  const dir = ensureDirs(id);
  atomicWrite(join(dir, 'replays', `${key}.json`), JSON.stringify(replay));
}

export function buildShow(state: SeasonState): Show {
  const parts: Show['parts'] = {};
  const visit = (x: unknown): void => {
    if (typeof x === 'string') {
      const def = CATALOG[x];
      if (def && !parts[x]) parts[x] = { name: def.name, category: def.category, ...('kind' in def && def.kind ? { kind: def.kind } : {}), desc: def.desc, cost: def.cost, tier: def.tier };
      return;
    }
    if (Array.isArray(x)) { for (const v of x) visit(v); return; }
    if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { visit(k); visit(v); }
  };
  visit(state.scenes);
  const sponsors: NonNullable<Show['sponsors']> = {};
  for (const p of state.draft?.picks ?? []) sponsors[p.team] = p.sponsor;
  visit(sponsors);
  const basecamp: Show['basecamp'] = {};
  for (const u of Object.values(state.config.basecamp)) basecamp[u.id] = { name: u.name, desc: `${u.desc}${u.enabled ? '' : ' (not available this season)'} L1: ${u.levels[0]}; L2: ${u.levels[1]}; L3: ${u.levels[2]}.` };
  return {
    version: 1, season: state.id, title: state.title,
    meta: { rounds: state.config.rounds, battlesPerRound: state.config.battlesPerRound, economy: state.config.economy.mode, managers: state.managers, seed: state.seed, deals: { tolerance: state.config.deals.tolerance, minBots: state.config.deals.minBots } },
    teams: TEAM_LIST, parts, basecamp, ...(Object.keys(sponsors).length ? { sponsors } : {}),
    ...(state.league ? { league: { ...state.league } } : {}), ...(state.brains ? { brains: { ...state.brains } } : {}), scenes: state.scenes,
  };
}

export function saveShow(state: SeasonState): void {
  const dir = ensureDirs(state.id);
  atomicWrite(join(dir, 'show.json'), JSON.stringify(buildShow(state), null, 1));
}

export function writeText(id: string, rel: string, text: string): string {
  const dir = ensureDirs(id);
  const p = join(dir, rel);
  atomicWrite(p, text);
  return p;
}
