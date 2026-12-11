// Pre-season sponsor draft: phases draft-1 … draft-N between the round-1 intro and the round-1 workshop.
// One team picks per phase (seeded random order); each pick = a free signature part + a season-long family discount.
import { carriedDraftOrder, lastSeasonBlock } from './carry';
import { limitText, rivalQuote } from './safetext';
import { findVenue } from '../arena/venues';
import { CATALOG } from '../data/catalog';
import { TEAMS } from '../shared/teams';
import { TEAM_IDS } from '../shared/types';
import type { SponsorInfo, TeamId } from '../shared/types';
import { marketPrice } from './market';
import { familyLabel, familyOf, generateSponsors } from './sponsors';
import { addInv, phaseKey, phaseRng } from './state';
import type { SeasonState } from './state';
import { partRow } from './text';
import { FILE_RULE } from './guards';

export interface DraftDecision {
  pick: string;
  comment: string;
  notes: string;
}

const NAME = (t: TeamId) => `${TEAMS[t].country} (${t})`;

export function draftEnabled(state: SeasonState): boolean {
  return !!state.config.sponsorDraft?.enabled;
}

/** Called at the end of the round-1 intro: generates the packages and the pick order. */
export function initDraft(state: SeasonState): void {
  const cfg = state.config.sponsorDraft!;
  const sponsors = generateSponsors(state, TEAM_IDS.length + cfg.extra);
  const order = carriedDraftOrder(state) ?? phaseRng(state, 'draft-order').shuffle([...TEAM_IDS]);
  state.draft = { sponsors, order, picks: [] };
}

/** Teams that must decide in the current phase. */
export function waitingTeams(state: SeasonState): TeamId[] {
  if (state.cursor.phase === 'draft' && state.draft) {
    const t = state.draft.order[state.cursor.battle - 1];
    return t ? [t] : [];
  }
  return [...TEAM_IDS];
}

export function remainingSponsors(state: SeasonState): SponsorInfo[] {
  const taken = new Set(state.draft?.picks.map((p) => p.sponsor.id) ?? []);
  return (state.draft?.sponsors ?? []).filter((s) => !taken.has(s.id));
}

export function pickBonus(state: SeasonState, order: number): number {
  return Math.max(0, order - 1) * (state.config.sponsorDraft?.sweetener ?? 0);
}

function isObj(x: unknown): x is Record<string, any> {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

export function checkDraft(state: SeasonState, team: TeamId, raw: unknown): { ok: boolean; errors: string[]; warnings: string[]; decision: DraftDecision } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const d: DraftDecision = { pick: '', comment: '', notes: state.teams[team].notes };
  if (!waitingTeams(state).includes(team)) errors.push(`it is not ${team}'s turn to pick in ${phaseKey(state.cursor)}`);
  if (!isObj(raw)) { errors.push('decision must be a JSON object'); return { ok: false, errors, warnings, decision: d }; }
  const rem = remainingSponsors(state);
  if (typeof raw.pick !== 'string' || !rem.some((s) => s.id === raw.pick)) {
    const taken = state.draft?.picks.find((p) => p.sponsor.id === raw.pick);
    errors.push(taken ? `"${raw.pick}" was already taken by ${taken.team}; remaining: ${rem.map((s) => s.id).join(', ')}` : `"pick" must be one of the remaining sponsor ids: ${rem.map((s) => s.id).join(', ')}`);
  } else d.pick = raw.pick;
  const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
  if (raw.comment !== undefined && typeof raw.comment !== 'string') warnings.push('comment must be a string; ignored');
  else if (typeof raw.comment === 'string') {
    const { text, notes } = limitText(raw.comment, 25, state.config.messages.charsPerWord ?? 12);
    for (const n of notes) warnings.push(`comment: ${n}`);
    d.comment = text;
  }
  const max = state.config.messages.notesChars;
  if (raw.notes !== undefined && typeof raw.notes !== 'string') warnings.push('notes must be a string; ignored');
  else if (typeof raw.notes === 'string') {
    if (raw.notes.length > max) warnings.push(`notes has ${raw.notes.length} characters; truncated to ${max}`);
    d.notes = raw.notes.slice(0, max);
  }
  return { ok: errors.length === 0, errors, warnings, decision: d };
}

export function fallbackDraft(state: SeasonState, team: TeamId): DraftDecision {
  return { pick: remainingSponsors(state)[0]?.id ?? '', comment: '', notes: state.teams[team].notes };
}

/** Apply the current pick; advances to the next pick, or (after the last) pushes the draft scene and opens the workshop. */
export function resolveDraft(state: SeasonState, team: TeamId, d: DraftDecision): void {
  const draft = state.draft!;
  const order = state.cursor.battle;
  const sponsor = remainingSponsors(state).find((s) => s.id === d.pick) ?? remainingSponsors(state)[0];
  const s = state.teams[team];
  const bonus = pickBonus(state, order);
  if (sponsor) {
    s.sponsor = sponsor.id;
    addInv(s.inventory, sponsor.part, 1);
    draft.picks.push({ team, order, sponsor, comment: d.comment, bonus });
  }
  if (bonus) {
    s.funds += bonus;
    s.ledger.income += bonus;
  }
  s.notes = d.notes ?? s.notes;
  if (order < draft.order.length) {
    state.cursor = { phase: 'draft', round: state.cursor.round, battle: order + 1 };
    return;
  }
  state.scenes.push({ type: 'draft', round: state.cursor.round, battle: 0, picks: draft.picks.map((p) => ({ ...p })), unpicked: remainingSponsors(state) });
  state.cursor = { phase: state.config.features?.auctionPhase ? 'auction' : 'workshop', round: state.cursor.round, battle: 0 };
}

// ───────────── briefing ─────────────

export function draftBriefing(state: SeasonState, team: TeamId): string {
  const draft = state.draft!;
  const cfg = state.config;
  const dc = cfg.sponsorDraft!;
  const key = phaseKey(state.cursor);
  const myOrder = draft.order.indexOf(team) + 1;
  const out: string[] = [
    `# Iron Summit — Sponsor draft, pick ${myOrder} of ${draft.order.length} — ${TEAMS[team].teamName} (${team})`,
    '',
    `You are the team principal of **${TEAMS[team].teamName}**. Phase key: \`${key}\`.`,
    `Write your decision as one JSON object to \`decisions/${key}-${team}.json\` (inside the season folder). Check it with`,
    `\`npx tsx src/cli/season.ts validate --id ${state.id} --team ${team}\`. The full rulebook (\`rulebook.md\`) has the complete catalog.`,
    FILE_RULE,
    '',
    ...lastSeasonBlock(state, team),
    '## What this is',
    `Before the first workshop each team signs **one season sponsor**. ${draft.sponsors.length} packages are on the table for ${draft.order.length} teams. Teams pick one at a time in a random order; you see what is already taken. Each package gives:`,
    `- a free **signature part** (yours from now on, usable from battle 1${state.config.economy.resaleCapOfPaid !== undefined ? '; free parts have no resale value' : ''}),`,
    ...(dc.perks
      ? ['- a **unique perk** for the whole season: a stat bonus your bot carries into every battle (faster, tougher plates, quicker reloads…), or extra pit points. No two packages share a perk.']
      : [`- **−${Math.round(dc.discount * 100)}% on one part family in the shop, all season** (shop stock and private offers; not auctions). It does not stack with the private-offer discount: you get the larger of the two.`]),
    ...(dc.clauseBonus ? [dc.perks
      ? `- a **style goal**: the sponsor pays ${dc.clauseBonus} cr (with the round payout) for every battle in which you meet it. Goals reward aggression and moving around the board, never a particular part; no two packages share a goal.`
      : `- a **per-battle clause**: the sponsor pays ${dc.clauseBonus} cr (with the round payout) for every battle in which you meet its condition. Each sponsor rewards a different style, so it is worth picking one that matches the bot you want to build.`] : []),
    `Later picks get a cash sweetener of ${dc.sweetener} cr per position (pick 1: 0 cr, pick ${draft.order.length}: ${pickBonus(state, draft.order.length)} cr). **You pick ${ordinal(myOrder)}: +${pickBonus(state, myOrder)} cr.**`,
    'Sponsors are public: every briefing shows every team\'s sponsor. Six teams reading the same shop tend to build the same bot, and identical bots split the same points: a sponsor that pushes you away from the crowd is worth more than its list price.',
    '',
    '## Pick order',
    draft.order.map((t, i) => `${i + 1}. ${NAME(t)}${t === team ? ' **(you)**' : ''}`).join('  '),
    '',
    '## Packages',
    `| id | sponsor | signature part (free) | list | ${dc.perks ? 'perk' : 'discount family'} | ${dc.perks ? 'style goal' : 'per-battle clause'} | status |`,
    '|---|---|---|---|---|---|---|',
  ];
  for (const sp of draft.sponsors) {
    const p = draft.picks.find((x) => x.sponsor.id === sp.id);
    const part = CATALOG[sp.part];
    out.push(`| \`${sp.id}\` | ${sp.name} | ${part?.name ?? sp.part} (\`${sp.part}\`) | ${part?.cost ?? '?'} cr | ${sp.perk ? `**${sp.perk.name}**: ${sp.perk.desc}` : `−${Math.round(sp.discount * 100)}% ${sp.familyLabel ?? ''}`} | ${sp.clause ? `${sp.clause.bonus} cr each battle you ${sp.clause.desc}` : '—'} | ${p ? `taken by ${p.team}${p.comment ? ` (rival words): ${rivalQuote(p.comment, 300)}` : ''}` : '**available**'} |`);
  }
  out.push('');
  for (const sp of draft.sponsors) out.push(`- ${sp.blurb}`);
  out.push('');
  out.push('### Signature parts');
  out.push('| id | name | list | tier | stats |', '|---|---|---|---|---|');
  for (const sp of draft.sponsors) out.push(partRow(sp.part, [`${CATALOG[sp.part]?.cost ?? '?'} cr`]));
  out.push('');
  const v = state.round.venue ? findVenue(state.round.venue) : null;
  out.push('## Round 1');
  out.push(`- Venue: **${v?.name ?? state.round.venue ?? 'unknown'}**${v ? ` — ${v.blurb} Typical hazards: ${Object.keys(v.hazards ?? {}).join(', ')}.` : ''}`);
  out.push(`- You start with ${Math.round(state.teams[team].funds)} cr and no parts (plus your signature part and sweetener after this pick).`);
  if (dc.perks) {
    out.push('- Round-1 shop preview (list prices):');
    out.push('| id | name | price |', '|---|---|---|');
    for (const id of state.round.stock) out.push(`| \`${id}\` | ${CATALOG[id]?.name ?? id} | ${marketPrice(state, id)} cr |`);
  } else {
    out.push('- Round-1 shop preview (list prices before any discount; the family column shows which sponsor discount would apply):');
    out.push('| id | name | price | family |', '|---|---|---|---|');
    for (const id of state.round.stock) out.push(`| \`${id}\` | ${CATALOG[id]?.name ?? id} | ${marketPrice(state, id)} cr | ${familyOf(id) ? familyLabel(familyOf(id)!) : '—'} |`);
  }
  out.push('Private offers (4 discounted parts only you can buy) and tier-3 auctions are revealed in the workshop briefing.');
  out.push('');
  out.push('## Decision schema');
  const rem = remainingSponsors(state);
  out.push('```jsonc', '{', `  "pick": "<sponsor id>",          // one of: ${rem.map((s) => s.id).join(' | ')}`,
    '  "comment": "≤25 words for the broadcast: why this sponsor",',
    `  "notes": "private notebook, ≤${cfg.messages.notesChars} chars, returned verbatim in your next briefing"`, '}', '```');
  out.push('Missing or invalid → you get the first package still available.');
  return out.join('\n');
}

function ordinal(n: number): string {
  return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
}
