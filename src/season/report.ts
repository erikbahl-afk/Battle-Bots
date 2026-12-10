// External commentator hook:
//   season.ts report --id X --battle R1B1                    compact factual digest of a finished battle
//   season.ts commentary --id X --battle R1B1 --file l.json  replace battle_results.commentary (≤6 lines, ≤30 words)
import { existsSync, readFileSync } from 'node:fs';
import { TEAMS } from '../shared/teams';
import type { Scene, TeamId } from '../shared/types';
import { loadState, saveShow, saveState } from './io';
import type { SeasonState } from './state';

type ResultsScene = Extract<Scene, { type: 'battle_results' }>;

export const COMMENTARY_MAX_LINES = 6;
export const COMMENTARY_MAX_WORDS = 30;

function parseKey(key: string): { round: number; battle: number } | null {
  const m = /^R(\d+)B(\d+)$/.exec(key.trim());
  return m ? { round: Number(m[1]), battle: Number(m[2]) } : null;
}

export function findResults(state: SeasonState, key: string): ResultsScene | null {
  const k = parseKey(key);
  if (!k) return null;
  return (state.scenes.find((s) => s.type === 'battle_results' && s.round === k.round && s.battle === k.battle) as ResultsScene | undefined) ?? null;
}

const nm = (t: TeamId) => `${TEAMS[t].country} (${t})`;
const sec = (t: number) => `${Math.round(t)} s`;

/** Plain-text digest of a finished battle: facts only, short enough to paste into a prompt. */
export function battleDigest(state: SeasonState, key: string): string {
  const sc = findResults(state, key);
  if (!sc) throw new Error(`no finished battle ${key} in season ${state.id}`);
  const r = sc.result;
  const pub = state.publicBattles.find((b) => b.key === key);
  const out: string[] = [];
  out.push(`# ${key} — ${state.id}, round ${sc.round} battle ${sc.battle}${pub?.venue ? `, venue ${pub.venue}` : ''}; lasted ${sec(r.duration)}${r.duration < 45 ? ' (a very short battle)' : ''}`);
  out.push('', '## Placements');
  r.placements.forEach((t, i) => {
    const p = r.points[t];
    const el = r.eliminations.find((e) => e.team === t);
    out.push(`${i + 1}. ${nm(t)} — bot "${pub?.bots[t] ?? '?'}", ${p.total} pts (placement ${p.placement}, kills ${p.kills}, damage ${p.damage}, bounty ${p.bounty}); ${el?.cause === 'survived' ? 'survived' : `out at ${sec(el?.t ?? 0)} (${el?.cause}${el?.by ? `, credited to ${el.by}` : ''})`}`);
  });
  out.push('', '## Eliminations in order');
  const els = r.eliminations.filter((e) => e.cause !== 'survived').sort((a, b) => a.t - b.t);
  out.push(els.length ? els.map((e) => `- ${sec(e.t)}: ${e.team} ${e.cause}${e.by ? ` by ${e.by}` : ''}`).join('\n') : 'None: everybody survived to the limit.');
  out.push('', '## Biggest damage dealers');
  const dealers = [...r.placements].sort((a, b) => (r.stats[b]?.damageDealt ?? 0) - (r.stats[a]?.damageDealt ?? 0)).slice(0, 3);
  for (const t of dealers) {
    const top = Object.entries(r.stats[t]?.bySource ?? {}).sort((a, b) => b[1] - a[1])[0];
    const victim = Object.entries(r.damage[t] ?? {}).sort((a, b) => b[1] - a[1])[0];
    out.push(`- ${t}: ${Math.round(r.stats[t]?.damageDealt ?? 0)} dealt${top ? `, mostly with ${top[0]} (${Math.round(top[1])})` : ''}${victim && victim[1] > 0 ? `, mostly to ${victim[0]} (${Math.round(victim[1])})` : ''}; took ${Math.round(r.stats[t]?.damageTaken ?? 0)}`);
  }
  out.push('', '## Deals settled');
  out.push(sc.deals.length ? sc.deals.map((d) => `- ${d.from} → ${d.to}: ${d.outcome ?? d.status}${d.note ? ` — ${d.note}` : ''}`).join('\n') : 'None.');
  out.push('', '## Truces (declared in tactics)');
  out.push(r.pacts.length ? r.pacts.map((p) => `- ${p.a}${p.kind === 'mutual' ? ' ⇄ ' : ' → '}${p.b}: ${p.outcome}${p.by ? ` (${p.by} struck first${p.t !== undefined ? ` at ${sec(p.t)}` : ''})` : ''}`).join('\n') : 'None.');
  if (sc.clauses?.length) out.push('', '## Sponsor clauses earned', ...sc.clauses.map((c) => `- ${c.team} (${c.sponsor}): +${c.bonus} cr — ${c.desc}`));
  if (sc.awards.length) out.push('', '## Awards', ...sc.awards.map((a) => `- ${a.title}: ${a.team} — ${a.text}`));
  out.push('', '## Highlights');
  const hl = r.highlights.filter((h) => !/overheats$/.test(h.text)).slice(0, 12);
  out.push(hl.length ? hl.map((h) => `- ${sec(h.t)} ${h.text}`).join('\n') : 'None recorded.');
  out.push('', '## Standings after the battle');
  out.push(sc.standings.map((s) => `${s.rank}. ${s.team} ${s.score}`).join(' · '));
  out.push('', `Commentary format: a JSON array of at most ${COMMENTARY_MAX_LINES} strings, each at most ${COMMENTARY_MAX_WORDS} words. Install with \`npx tsx src/cli/season.ts commentary --id ${state.id} --battle ${key} --file <path>\`.`);
  return out.join('\n');
}

export function checkCommentary(raw: unknown): { ok: boolean; errors: string[]; lines: string[] } {
  const errors: string[] = [];
  if (!Array.isArray(raw)) return { ok: false, errors: ['the file must contain a JSON array of strings'], lines: [] };
  if (raw.length === 0) errors.push('the array is empty');
  if (raw.length > COMMENTARY_MAX_LINES) errors.push(`${raw.length} lines; at most ${COMMENTARY_MAX_LINES}`);
  const lines: string[] = [];
  raw.forEach((x, i) => {
    if (typeof x !== 'string' || !x.trim()) { errors.push(`line ${i + 1} must be a non-empty string`); return; }
    const w = x.trim().split(/\s+/).length;
    if (w > COMMENTARY_MAX_WORDS) errors.push(`line ${i + 1} has ${w} words; at most ${COMMENTARY_MAX_WORDS}`);
    lines.push(x.trim().replace(/\s+/g, ' '));
  });
  return { ok: errors.length === 0, errors, lines };
}

/** Replace a battle's commentary; on any error nothing changes (the templated lines stay). Returns an exit code. */
export function applyCommentary(state: SeasonState, key: string, raw: unknown): { ok: boolean; errors: string[] } {
  const sc = findResults(state, key);
  if (!sc) return { ok: false, errors: [`no finished battle ${key} in season ${state.id}`] };
  const chk = checkCommentary(raw);
  if (!chk.ok) return { ok: false, errors: chk.errors };
  sc.commentary = chk.lines;
  return { ok: true, errors: [] };
}

export function cmdReport(id: string, key: string): number {
  if (!parseKey(key)) { console.error('--battle must look like R1B1'); return 2; }
  const state = loadState(id);
  try {
    console.log(battleDigest(state, key));
    return 0;
  } catch (e) {
    console.error((e as Error).message);
    return 1;
  }
}

export function cmdCommentary(id: string, key: string, file: string | undefined): number {
  if (!parseKey(key)) { console.error('--battle must look like R1B1'); return 2; }
  if (!file || !existsSync(file)) { console.error(`--file: no such file ${file ?? ''}`); return 2; }
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { console.error(`INVALID: not valid JSON: ${(e as Error).message}`); return 1; }
  const state = loadState(id);
  const res = applyCommentary(state, key, raw);
  if (!res.ok) {
    console.log(`INVALID commentary for ${key} (templated lines kept):`);
    for (const e of res.errors) console.log(`  error: ${e}`);
    return 1;
  }
  saveState(state);
  saveShow(state);
  console.log(`Commentary for ${key} replaced (${(raw as unknown[]).length} lines).`);
  return 0;
}
