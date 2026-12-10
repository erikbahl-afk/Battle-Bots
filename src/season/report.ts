// External commentator hook:
//   season.ts report --id X --battle R1B1                    compact factual digest of a finished battle
//   season.ts commentary --id X --battle R1B1 --file l.json  install booth commentary:
//     {"calls": [{"t": seconds, "text": "≤16 words"}] (≤10), "wrap": ["≤30 words"] (≤4)} → battle_results.calls / .commentary
//     (the old format, a plain array of ≤6 strings of ≤30 words, is still accepted as wrap lines)
import { existsSync, readFileSync } from 'node:fs';
import { TEAMS } from '../shared/teams';
import type { Scene, TeamId } from '../shared/types';
import { loadState, saveShow, saveState } from './io';
import type { SeasonState } from './state';
import { sponsorOf } from './sponsors';

type ResultsScene = Extract<Scene, { type: 'battle_results' }>;

export const COMMENTARY_MAX_LINES = 6;
export const COMMENTARY_MAX_WORDS = 30;
export const CALLS_MAX = 10;
export const CALL_MAX_WORDS = 16;
export const WRAP_MAX = 4;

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
    out.push(`${i + 1}. ${nm(t)} — bot "${pub?.bots[t] ?? '?'}", ${p.total} pts (placement ${p.placement}, kills ${p.kills}, damage ${p.damage}, bounty ${p.bounty}${p.first ? `, first knockout ${p.first}` : ''}${p.opening ? `, opening bell ${p.opening}` : ''}); ${el?.cause === 'survived' ? 'survived' : `out at ${sec(el?.t ?? 0)} (${el?.cause}${el?.by ? `, credited to ${el.by}` : ''})`}`);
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
  const pitSc = state.scenes.find((x) => x.type === 'pit' && x.round === sc.round && x.battle === sc.battle);
  const boosted = pitSc && pitSc.type === 'pit' ? pitSc.cards.filter((c) => c.boost) : [];
  if (boosted.length) out.push('', '## Pit boosts (one battle, bot only)', ...boosted.map((c) => `- ${c.team}: ${c.boost!.name} (${c.boost!.price} cr) — ${c.boost!.text}`));
  out.push('', '## Deals settled');
  out.push(sc.deals.length ? sc.deals.map((d) => `- ${d.from} → ${d.to}: ${d.outcome ?? d.status}${d.note ? ` — ${d.note}` : ''}`).join('\n') : 'None.');
  out.push('', '## Truces (declared in tactics)');
  out.push(r.pacts.length ? r.pacts.map((p) => `- ${p.a}${p.kind === 'mutual' ? ' ⇄ ' : ' → '}${p.b}: ${p.outcome}${p.by ? ` (${p.by} struck first${p.t !== undefined ? ` at ${sec(p.t)}` : ''})` : ''}`).join('\n') : 'None.');
  if (sc.clauses?.length) out.push('', '## Sponsor clauses earned', ...sc.clauses.map((c) => `- ${c.team} (${c.sponsor}): +${c.bonus} cr — ${c.desc}`));
  if (sc.awards.length) out.push('', '## Awards', ...sc.awards.map((a) => `- ${a.title}: ${a.team} — ${a.text}`));
  out.push('', '## Timeline (seconds from the start)');
  const tl = timeline(state, key);
  out.push(tl.length ? tl.map((e) => `- ${e.t.toFixed(1)} s — ${e.text}`).join('\n') : 'Nothing recorded.');
  out.push('', '## Standings after the battle');
  out.push(sc.standings.map((s) => `${s.rank}. ${s.team} ${s.score}`).join(' · '));
  out.push('', ...seasonContext(state, key));
  out.push('', '## Commentary format');
  out.push(`A JSON object: \`{"calls": [{"t": 12.5, "text": "…"}], "wrap": ["…"]}\`. \`calls\`: at most ${CALLS_MAX} live calls, each pinned to a time in seconds within the battle (0–${Math.ceil(r.duration)}) and at most ${CALL_MAX_WORDS} words — call the action as it happens, like a play-by-play commentator. \`wrap\`: at most ${WRAP_MAX} closing lines of at most ${COMMENTARY_MAX_WORDS} words — the colour commentator's verdict, using the season context. Install with \`npx tsx src/cli/season.ts commentary --id ${state.id} --battle ${key} --file <path>\`.`);
  return out.join('\n');
}

/** Timed events of a battle: eliminations, first blood, broken truces and the engine's highlights (no overheats). */
export function timeline(state: SeasonState, key: string): { t: number; text: string }[] {
  const sc = findResults(state, key);
  if (!sc) return [];
  const r = sc.result;
  const ev: { t: number; text: string }[] = [];
  const outs = r.eliminations.filter((e) => e.cause !== 'survived');
  for (const e of outs) ev.push({ t: e.t, text: `${e.team} is out (${e.cause})${e.by ? `, credited to ${e.by}` : ''}` });
  const betrayals = r.highlights.some((h) => /BETRAYS/.test(h.text));
  if (!betrayals) for (const p of r.pacts) if (p.by && p.t !== undefined) ev.push({ t: p.t, text: `${p.by} breaks the truce between ${p.a} and ${p.b}` });
  const seen = new Set(ev.map((e) => `${Math.round(e.t)}|${e.text}`));
  for (const h of r.highlights) {
    if (/overheats$/.test(h.text)) continue;
    // the elimination line above already says it
    if (outs.some((e) => Math.abs(e.t - h.t) < 0.6 && h.text.startsWith(`${e.team} `) && /destroyed|finished|counted out|falls|pit|eliminated/i.test(h.text))) continue;
    const k = `${Math.round(h.t)}|${h.text}`;
    if (!seen.has(k)) { seen.add(k); ev.push({ t: h.t, text: h.text }); }
  }
  ev.sort((a, b) => a.t - b.t);
  return ev.slice(0, 40).map((e) => ({ t: Math.round(e.t * 10) / 10, text: e.text }));
}

/** What a broadcast team knows going in: standings before, earlier knockouts and deals between these teams, sponsors, lessons. */
export function seasonContext(state: SeasonState, key: string): string[] {
  const sc = findResults(state, key)!;
  const idx = state.scenes.indexOf(sc);
  const out: string[] = ['## Season context (before this battle)'];
  const prev = state.scenes.slice(0, idx).filter((x) => x.type === 'battle_results' || x.type === 'round_results').pop() as { standings?: { rank: number; team: TeamId; score: number }[] } | undefined;
  out.push(`- Standings before: ${prev?.standings ? prev.standings.map((s) => `${s.rank}. ${s.team} ${s.score}`).join(' · ') : 'first battle of the season, nobody has scored'}.`);
  const earlier = state.publicBattles.filter((b) => b.key !== key && (b.round < sc.round || (b.round === sc.round && b.battle < sc.battle)));
  const kos = earlier.flatMap((b) => b.eliminations.filter((e) => e.by && e.by !== e.team && e.cause !== 'survived').map((e) => `${e.by} → ${e.team} (${b.key}, ${e.cause})`));
  out.push(`- Earlier knockouts (finisher → victim): ${kos.length ? kos.slice(-16).join('; ') : 'none yet'}.`);
  const keys = new Set(earlier.map((b) => b.key));
  const dl = state.dealLog.filter((d) => d.status === 'accepted' && d.outcome && keys.has(d.id.split('-')[0]));
  out.push(`- Earlier deals: ${dl.length ? dl.slice(-12).map((d) => `${d.id.split('-')[0]} ${d.from}→${d.to} ${d.offer.kind} ${d.outcome}${d.brokenBy ? ` (broken by ${d.brokenBy})` : ''}`).join('; ') : 'none'}.`);
  const sp = state.scenes.slice(0, idx).filter((x) => x.type === 'pit' || x.type === 'workshop') as Extract<Scene, { type: 'pit' | 'workshop' }>[];
  for (const t of sc.result.placements) {
    const spn = sponsorOf(state, t);
    let lesson = '';
    for (const x of sp) { const c = (x.cards as { team: TeamId; lesson?: string }[]).find((y) => y.team === t); if (c?.lesson) lesson = c.lesson; }
    out.push(`- ${nm(t)}: ${spn ? `sponsor ${spn.name}${spn.perk ? ` (perk ${spn.perk.name})` : ''}${spn.clause ? `, goal: ${spn.clause.desc}` : ''}` : 'no sponsor'}${lesson ? `; stated lesson: "${lesson}"` : ''}.`);
  }
  return out;
}

const words = (x: string) => x.trim().split(/\s+/).filter(Boolean).length;
const clean = (x: string) => x.trim().replace(/\s+/g, ' ');

function checkLines(raw: unknown[], max: number, maxWords: number, what: string, errors: string[]): string[] {
  if (raw.length > max) errors.push(`${what}: ${raw.length} lines; at most ${max}`);
  const lines: string[] = [];
  raw.forEach((x, i) => {
    if (typeof x !== 'string' || !x.trim()) { errors.push(`${what} line ${i + 1} must be a non-empty string`); return; }
    if (words(x) > maxWords) errors.push(`${what} line ${i + 1} has ${words(x)} words; at most ${maxWords}`);
    lines.push(clean(x));
  });
  return lines;
}

/** Validate booth commentary: `{calls, wrap}` (v2) or a plain array of wrap lines (v1). */
export function checkCommentary(raw: unknown, duration = Infinity): { ok: boolean; errors: string[]; lines: string[]; calls: { t: number; text: string }[] } {
  const errors: string[] = [];
  if (Array.isArray(raw)) {
    if (raw.length === 0) errors.push('the array is empty');
    const lines = checkLines(raw, COMMENTARY_MAX_LINES, COMMENTARY_MAX_WORDS, 'commentary', errors);
    return { ok: errors.length === 0, errors, lines, calls: [] };
  }
  if (!raw || typeof raw !== 'object') return { ok: false, errors: ['the file must contain {"calls": [...], "wrap": [...]} or a JSON array of strings'], lines: [], calls: [] };
  const o = raw as { calls?: unknown; wrap?: unknown };
  const calls: { t: number; text: string }[] = [];
  if (o.calls !== undefined && !Array.isArray(o.calls)) errors.push('calls must be an array');
  if (o.wrap !== undefined && !Array.isArray(o.wrap)) errors.push('wrap must be an array of strings');
  const rc = Array.isArray(o.calls) ? o.calls : [];
  const rw = Array.isArray(o.wrap) ? o.wrap : [];
  if (!rc.length && !rw.length) errors.push('nothing to install: calls and wrap are both empty');
  if (rc.length > CALLS_MAX) errors.push(`calls: ${rc.length}; at most ${CALLS_MAX}`);
  rc.forEach((c, i) => {
    const x = c as { t?: unknown; text?: unknown };
    const t = Number(x?.t);
    if (!c || typeof c !== 'object' || !Number.isFinite(t) || t < 0 || t > duration) { errors.push(`call ${i + 1}: "t" must be a time in seconds between 0 and ${Number.isFinite(duration) ? Math.ceil(duration) : 'the battle length'}`); return; }
    if (typeof x.text !== 'string' || !x.text.trim()) { errors.push(`call ${i + 1}: "text" must be a non-empty string`); return; }
    if (words(x.text) > CALL_MAX_WORDS) errors.push(`call ${i + 1} has ${words(x.text)} words; at most ${CALL_MAX_WORDS}`);
    calls.push({ t: Math.round(t * 10) / 10, text: clean(x.text) });
  });
  calls.sort((a, b) => a.t - b.t);
  const lines = checkLines(rw, WRAP_MAX, COMMENTARY_MAX_WORDS, 'wrap', errors);
  return { ok: errors.length === 0, errors, lines, calls };
}

/** Install a battle's commentary; on any error nothing changes (the templated lines stay). */
export function applyCommentary(state: SeasonState, key: string, raw: unknown): { ok: boolean; errors: string[] } {
  const sc = findResults(state, key);
  if (!sc) return { ok: false, errors: [`no finished battle ${key} in season ${state.id}`] };
  const chk = checkCommentary(raw, sc.result.duration + 0.5);
  if (!chk.ok) return { ok: false, errors: chk.errors };
  if (chk.lines.length) sc.commentary = chk.lines;
  if (chk.calls.length) sc.calls = chk.calls;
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
  const sc = findResults(state, key)!;
  console.log(`Commentary for ${key} installed (${sc.calls?.length ?? 0} timed calls, ${sc.commentary?.length ?? 0} wrap lines).`);
  return 0;
}
