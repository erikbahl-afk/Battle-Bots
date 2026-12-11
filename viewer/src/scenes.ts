// Scene renderers: one function per Scene type, each returning a SceneView the player can drive.
import type {
  AuctionLot, BattleResult, BoardInfo, BoardListing, BotBuild, CouncilMotion, DealOffer, DealRecord, DiploMessage, DiploReaction, DraftPick, PitCard, PlanCard, Replay, RoundPayout,
  Scene, Show, SponsorInfo, StandingRow, TeamId, VenueTheme, WorkshopCard,
} from '../../src/shared/types';
import { familyOf } from '../../src/season/sponsors';
import { BattleView, hazardKey, renderArenaPreview } from './battle';
import { blueprintSvg, buildSlots, fitBlueprintLabels, freshSlots, partGlyphSvg, type PartLookup } from './blueprint';
import { standingsChart } from './charts';
import { flagSvg } from './flags';
import { icon, iconLegend } from './icons';
import { brainBadge, chip, clamp, cr, el, esc, fmtClock, ordinal, pct, team, tcolor, venueByKey } from './util';

export interface SceneCtx {
  show: Show;
  replay: (path: string) => Promise<Replay>;
  /** Ask the player to start (autoplay) playback. */
  requestPlay: () => void;
  /** A media scene (battle) reached its end. */
  ended: () => void;
  /** Season switcher buttons (empty when the page offers one season). */
  seasonPicker?: () => string;
  /** League-history strip (empty with fewer than two seasons). */
  leagueHistory?: () => string;
}

export interface SceneView {
  el: HTMLElement;
  /** Fixed autoplay hold (s at 1×); undefined = derived from the amount of text. */
  hold?: number;
  /** Extra seconds on top of the reading time (staged reveals). */
  extraHold?: number;
  /** Autoplay must not scroll this scene (its lower part is reference only). */
  noAutoScroll?: boolean;
  /** Media scenes run on their own clock and call ctx.ended(). */
  media?: boolean;
  progress?(): number;
  setPlaying?(on: boolean): void;
  setSpeed?(s: number): void;
  /** Multi-step scenes: reveal the next step on Next; return false when there is nothing left (the player then advances). */
  step?(): boolean;
  destroy?(): void;
}

export function sceneKicker(s: Scene): string {
  switch (s.type) {
    case 'season_intro': return 'SEASON';
    case 'draft': return 'PRE-SEASON';
    case 'season_finale': return 'FINALE';
    case 'round_intro': return `ROUND ${s.round}`;
    case 'workshop': return `ROUND ${s.round} · WORKSHOP`;
    case 'auction': return `ROUND ${s.round} · AUCTION`;
    case 'round_results': return `ROUND ${s.round} · RESULTS`;
    default: return `R${s.round} · BATTLE ${s.battle}`;
  }
}

export function sceneLabel(s: Scene): string {
  switch (s.type) {
    case 'season_intro': return s.title;
    case 'draft': return 'Sponsor draft';
    case 'round_intro': return s.venue ? `Round ${s.round} of ${s.rounds} — ${s.venue.name}` : `Round ${s.round} of ${s.rounds} — venue draft`;
    case 'workshop': return 'Base camps: buying and building';
    case 'auction': return 'Sealed-bid auction';
    case 'battle_intro': return s.arena?.name ?? 'Arena reveal';
    case 'pit': return 'The pit: bots as fielded';
    case 'diplomacy': return 'Intercepted transmissions';
    case 'battle': return (s.title || 'Battle').replace(/^\s*(round|r)\s*\d+\s*[·,.\-–—]?\s*battle\s*\d+\s*[—–:\-·]+\s*/i, '');
    case 'battle_results': return 'Battle results';
    case 'round_results': return `Round ${s.round} standings`;
    case 'season_finale': return 'Season finale';
  }
  return (s as { type: string }).type;
}

// ───────── shared bits ─────────
const head = (kick: string, title: string, sub = '') =>
  `<header class="sc-head"><span class="sc-kick">${esc(kick)}</span><h1>${esc(title)}</h1>${sub ? `<p class="sc-sub">${sub}</p>` : ''}</header>`;
const section = (title: string, body: string, cls = '') => `<section class="blk ${cls}"><h2 class="blk-h">${esc(title)}</h2>${body}</section>`;
const rv = (i: number, step = 0.12, base = 0.1) => `rv" style="--d:${(base + i * step).toFixed(2)}s`;

/** The team's season sponsor (seasons with a sponsor draft only). */
const sponsorOf = (show: Show, t: TeamId): SponsorInfo | undefined => show.sponsors?.[t];
const sponsorTag = (show: Show, t: TeamId, cls = '') => {
  const sp = sponsorOf(show, t);
  if (!sp) return '';
  const pk = perkOf(sp);
  return `<span class="spons ${cls}" title="${esc(sp.name)}${pk ? `: ${esc(pk.name)} — ${esc(pk.desc)}` : sp.discount ? `: ${esc(offLabelText(sp))}` : ''}">${pk ? `${icon('tag', 'Sponsor perk')}${esc(pk.name)}` : esc(sp.name)}</span>`;
};
const offLabelText = (sp: SponsorInfo) => (sp.discount ? `−${Math.round(sp.discount * 100)}% on ${sp.familyLabel} all season` : '');

function partsLookup(show: Show): PartLookup {
  return (id) => {
    const p = show.parts?.[id];
    return p ? { name: p.name, category: p.category, kind: p.kind } : undefined;
  };
}
const partName = (show: Show, id: string | null | undefined) => (id ? show.parts?.[id]?.name ?? id : '—');

function botName(show: Show, round: number, battle: number, t: TeamId): string {
  for (const s of show.scenes) {
    if (s.type === 'battle_intro' && s.round === round && s.battle === battle) return s.lineup.find((l) => l.team === t)?.bot ?? '';
    if (s.type === 'pit' && s.round === round && s.battle === battle) return s.cards.find((c) => c.team === t)?.build.name ?? '';
  }
  return '';
}

/** The build this team fielded before scene `idx` (previous pit card), if any. */
function previousBuild(show: Show, idx: number, t: TeamId): BotBuild | undefined {
  for (let j = idx - 1; j >= 0; j--) {
    const s = show.scenes[j];
    if (s.type === 'pit') { const c = s.cards.find((x) => x.team === t); if (c) return c.build; }
  }
  return undefined;
}

export function dealWords(from: TeamId, to: TeamId, d: DealOffer | null | undefined): string {
  if (!d) return '';
  if ((d.kind as string) === 'wager') return dealShort(null, { from, to, offer: d });
  if (d.kind === 'pact') return `${from} proposes a bonded pact with ${to}: ${cr(d.amount)} each, the first to strike forfeits`;
  const c = d.condition;
  const pay = `${from} offers ${to} ${cr(d.amount)}`;
  if (!c) return pay;
  if (c.type === 'spare') return `${pay} to leave ${from} alone`;
  if (c.type === 'damage') return `${pay} to deal ${c.min}+ damage to ${c.target}`;
  if (c.type === 'vote') return `${pay} to vote for motion ${c.motion}`;
  if (d.kind === 'trade' || d.kind === 'loan') return dealShort(null, { from, to, offer: d });
  return `${pay} to finish off ${c.target}`;
}

function standingsTable(rows: StandingRow[], opts: { funds?: boolean; prev?: StandingRow[]; compact?: boolean; show?: Show } = {}): string {
  const prevRank = new Map((opts.prev ?? []).map((r) => [r.team, r.rank]));
  return `<table class="tbl standings${opts.compact ? ' compact' : ''}"><thead><tr><th>#</th><th>Team</th><th class="r">Pts</th><th class="r">Wins</th><th class="r">KOs</th>${opts.funds ? '<th class="r">Funds</th>' : ''}</tr></thead><tbody>${rows
    .map((r, i) => {
      const pr = prevRank.get(r.team);
      const mv = pr === undefined ? '' : pr > r.rank ? `<i class="mv up">▲${pr - r.rank}</i>` : pr < r.rank ? `<i class="mv dn">▼${r.rank - pr}</i>` : '';
      return `<tr class="rv" style="--tc:${esc(tcolor(r.team))};--d:${(0.1 + i * 0.06).toFixed(2)}s"><td class="rk">${r.rank}${mv}</td><td>${chip(r.team, { name: !opts.compact })}${brainBadge(r.team)}${opts.show ? sponsorTag(opts.show, r.team, 'in-tbl') : ''}</td><td class="r b">${fmtPts(r.score)}</td><td class="r">${r.wins}</td><td class="r">${r.kills}</td>${opts.funds ? `<td class="r">${cr(r.funds)}</td>` : ''}</tr>`;
    })
    .join('')}</tbody></table>`;
}
const fmtPts = (n: number) => (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, '');

function venueCard(v: VenueTheme, extra = ''): string {
  return `<div class="venue" style="--vf:${esc(v.floor)};--vl:${esc(v.line)};--vg:${esc(v.glow)}"><div class="venue-sw"><i></i><i></i><i></i></div><div><b>${esc(v.name)}</b><p>${esc(v.blurb)}</p>${extra}</div></div>`;
}

// ───────── season intro ─────────
/** `season_intro.previous` (read by name): last season's table and its champion. */
function previousCard(s: Scene): string {
  const pv = (s as unknown as { previous?: { id?: string; champion?: string; table?: { team: string; score: number }[] } }).previous;
  if (!pv || (!pv.champion && !pv.table?.length)) return '';
  const rows = (pv.table ?? []).slice().sort((a, b) => b.score - a.score);
  const top = rows[0]?.score || 1;
  return `<div class="prev-season rv" style="--d:1.2s"><b class="sc-kick">${icon('trophy')} LAST SEASON${pv.id ? ` · ${esc(/^s\d+$/.test(pv.id) ? `Season ${pv.id.slice(1)}` : pv.id)}` : ''}</b>
    ${pv.champion ? `<div class="ps-champ">${flagSvg(pv.champion as TeamId)}<span><b>${esc(pv.champion)}</b> ${esc(team(pv.champion).teamName ?? '')}</span><em>defending champion</em></div>` : ''}
    ${rows.length ? `<ol class="ps-table">${rows.map((r, i) => `<li><span class="n">${i + 1}</span>${flagSvg(r.team as TeamId)}<b style="color:${tcolor(r.team)}">${esc(r.team)}</b><i style="width:${Math.max(3, (100 * r.score) / top).toFixed(0)}%;background:${tcolor(r.team)}"></i><span class="v">${Number(r.score).toFixed(1)}</span></li>`).join('')}</ol>` : ''}</div>`;
}

function seasonIntro(s: Extract<Scene, { type: 'season_intro' }>, show: Show, ctx?: SceneCtx): SceneView {
  const m = show.meta;
  const root = el('section', 'scene sc-intro');
  const rules = s.rules ?? [];
  const pick = (re: RegExp, fallback: string) => { const r = rules.find((x) => re.test(x)); return r ? esc(r) : fallback; };
  // The format in five lines: fixed headings, details from the show's own rules where it has them.
  const format: [string, string, string][] = [
    ['6', 'AI team principals', 'Six national teams, each run by an AI principal. Nobody pilots live: bots fight on the program their principal wrote.'],
    ['⚙\uFE0E', 'What they decide', 'What to buy and bid for, how to build the bot, its battle program, pit repairs, and who to talk to.'],
    ['★', 'Scoring', pick(/placement|points/i, 'Points for placing, finishing blows and damage dealt.')],
    ['cr', 'Money', pick(/\bcr\b|stipend|credits/i, 'Points earn credits; credits buy parts.')],
    ['⇄', 'Deals', pick(/message|deal|pact/i, 'Before each battle one short message, optionally with a deal: a conditional payment or a bonded pact.')],
  ];
  // base-game seasons (no diplomacy phase): no deals card, no "who to talk to"
  if (!show.scenes.some((x) => x.type === 'diplomacy')) {
    for (let k = format.length - 1; k >= 0; k--) if (format[k][1] === 'Deals') format.splice(k, 1);
    const wd = format.find((f) => f[1] === 'What they decide');
    if (wd) wd[2] = 'What to buy and bid for, how to build the bot, its battle program and pit repairs.';
  }
  const extra = rules.filter((r) => !format.some(([, , txt]) => txt === esc(r)));
  root.innerHTML = `
    <div class="hero"><div class="hero-stripe"></div><span class="sc-kick">${m ? `${m.rounds} ROUNDS · ${m.rounds * m.battlesPerRound} BATTLES` : 'SEASON'}</span><h1 class="hero-title">${esc(s.title)}</h1><p class="hero-blurb">${esc(s.blurb)}</p>${ctx?.seasonPicker?.() ?? ''}</div>
    <div class="teams6">${s.teams.map((t, i) => `<div class="team-card rv" style="--tc:${esc(t.color)};--ta:${esc(t.accent)};--d:${(0.5 + i * 0.12).toFixed(2)}s"><div class="team-flag">${flagSvg(t.id)}</div><b>${esc(t.id)}</b><span>${esc(t.teamName)}</span>${brainBadge(t.id)}</div>`).join('')}</div>
    ${ctx?.leagueHistory?.() || previousCard(s)}
    <div class="format">${format.map(([ic, h, txt], i) => `<div class="fmt ${rv(i, 0.35, 0.5)}"><i class="fmt-ic">${ic}</i><b>${h}</b><p>${txt}</p></div>`).join('')}</div>
    <div class="cols2">
      ${extra.length ? section('Fine print', `<ul class="rules">${extra.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`) : ''}
      ${m ? section('This season', `<dl class="facts"><dt>Rounds</dt><dd>${m.rounds}</dd><dt>Battles per round</dt><dd>${m.battlesPerRound}</dd><dt>Economy</dt><dd>${esc(m.economy)}</dd><dt>Team principals</dt><dd>${esc(m.managers)}</dd><dt>Seed</dt><dd>${m.seed}</dd></dl>`) : ''}
    </div>`;
  // autoplay: hero + team cards for ~9 s, no slow scroll through the rules (they stay for anyone scrolling by hand)
  return { el: root, hold: 9, noAutoScroll: true };
}

// ───────── sponsor draft ─────────
const PICK_SECS = 3;
/** "Name: tagline. Free X, 20% off Y all season." → "tagline." (the card shows the part and discount itself). */
function sponsorTagline(sp: SponsorInfo): string {
  let t = sp.blurb ?? '';
  if (t.toLowerCase().startsWith(sp.name.toLowerCase())) t = t.slice(sp.name.length).replace(/^\s*[:—-]\s*/, '');
  t = t.replace(/\s*Free\s.*$/s, '').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}
/** The package's headline perk (`SponsorInfo.perk`, read by name). */
export function perkOf(sp: SponsorInfo | undefined): { id: string; name: string; desc: string } | undefined {
  const p = (sp as unknown as { perk?: { id?: string; name?: string; desc?: string } } | undefined)?.perk;
  return p && p.name ? { id: p.id ?? '', name: p.name, desc: p.desc ?? '' } : undefined;
}
const offLabel = (sp: SponsorInfo) => `−${Math.round(sp.discount * 100)}% on ${esc(sp.familyLabel)} all season`;

function draft(s: Extract<Scene, { type: 'draft' }>, show: Show): SceneView {
  const root = el('section', 'scene sc-draft');
  const lookup = partsLookup(show);
  const picks = [...s.picks].sort((a, b) => a.order - b.order);
  const card = (p: DraftPick) => {
    const t = team(p.team), sp = p.sponsor;
    return `<article class="pick" style="--tc:${esc(t.color)}" data-order="${p.order}">
      <div class="pick-wait"><span class="pick-no">PICK ${p.order}</span>${flagSvg(t.id)}<b>${esc(t.id)}</b><em>on the clock</em></div>
      <div class="pick-body">
        <header><span class="pick-no">${p.order}</span>${flagSvg(t.id)}<b>${esc(t.id)}</b><i class="pick-arrow">signs</i>${p.bonus ? `<span class="sweet">+${cr(p.bonus)}</span>` : ''}</header>
        <h3>${esc(sp.name)}</h3>
        ${perkOf(sp) ? '' : `<p class="tagline">${esc(sponsorTagline(sp))}</p>`}
        ${perkOf(sp) ? `<div class="perk-head" title="${esc(perkOf(sp)!.desc)}">${icon('tag', 'Sponsor perk')}<div><b>${esc(perkOf(sp)!.name)}</b><span>${esc(perkOf(sp)!.desc)}</span></div></div>` : ''}
        <div class="perks"><div class="perk part">${partGlyphSvg(sp.part, lookup)}<span><small>FREE PART</small>${esc(partName(show, sp.part))}</span></div>${sp.discount ? `<div class="perk off"><b>−${Math.round(sp.discount * 100)}%</b><span>on ${esc(sp.familyLabel)} <small>ALL SEASON</small></span></div>` : ''}${sp.clause ? `<div class="perk clause"><b>+${esc(cr(sp.clause.bonus))}</b><span><small>GOAL · EACH BATTLE</small>${esc(sp.clause.desc)}</span></div>` : ''}</div>
        ${p.comment ? `<blockquote class="pick-q">“${esc(p.comment)}”</blockquote>` : ''}
      </div>
    </article>`;
  };
  const unpicked = s.unpicked?.length
    ? `<div class="unpicked"><span class="sub-h">Left on the table</span>${s.unpicked.map((sp) => `<div class="left-pkg">${partGlyphSvg(sp.part, lookup)}<b>${esc(sp.name)}</b><span>${perkOf(sp) ? `${esc(perkOf(sp)!.name)} · ` : ''}${esc(partName(show, sp.part))}${sp.discount ? ` · ${offLabel(sp)}` : ''}</span></div>`).join('')}</div>`
    : '';
  root.innerHTML = `<header class="sc-head slim"><span class="sc-kick">PRE-SEASON</span><h1>Sponsor draft</h1><p class="sc-sub">One sponsor per team for the season. Later picks get cash.</p></header>
    <div class="picks">${picks.map(card).join('')}</div>${unpicked}`;
  const els = [...root.querySelectorAll<HTMLElement>('.pick')];
  const left = root.querySelector<HTMLElement>('.unpicked');
  let shown = 0, playing = false, speed = 1, acc = 0, last = 0, raf = 0;
  const reveal = (n: number) => {
    shown = clamp(n, 0, els.length);
    els.forEach((e, i) => { e.classList.toggle('in', i < shown); e.classList.toggle('next', i === shown); });
    left?.classList.toggle('in', shown >= els.length);
    // small screens: bring the newest pick into view
    const st = root.parentElement;
    if (shown > 0 && st && st.scrollHeight > st.clientHeight + 8) els[shown - 1].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  reveal(0);
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.25, (now - last) / 1000 || 0); last = now;
    if (!playing || shown >= els.length) return;
    acc += dt * speed;
    if (acc >= (shown === 0 ? 1.2 : PICK_SECS)) { acc = 0; reveal(shown + 1); }
  };
  raf = requestAnimationFrame(loop);
  return {
    el: root,
    hold: 1.2 + PICK_SECS * (els.length - 1) + 7,
    setPlaying(on) { playing = on; },
    setSpeed(n) { speed = n; },
    step() { if (shown >= els.length) return false; acc = 0; reveal(shown + 1); return true; },
    destroy() { cancelAnimationFrame(raf); },
  };
}

// ───────── round intro ─────────
function roundIntro(s: Extract<Scene, { type: 'round_intro' }>, show: Show): SceneView {
  const root = el('section', 'scene sc-round');
  const venue = s.venue
    ? venueCard(s.venue)
    : `<div class="draft"><div class="draft-h">${chip(s.venuePicker ?? null, { name: true })} <span>picks the venue</span></div><div class="draft-opts">${(s.venueOptions ?? []).map((v, i) => `<div class="${rv(i, 0.25, 0.5)}">${venueCard(v)}</div>`).join('')}</div><p class="note">Last place chooses where the next fight happens. The pick is revealed in the workshop.</p></div>`;
  const market = s.market?.length
    ? (() => {
      const li = (m: (typeof s.market)[number], i: number) => { const up = m.newPrice > m.oldPrice; return `<li class="${rv(i, 0.1, 0.8)}"><b>${esc(m.name)}</b><span class="px ${up ? 'up' : 'dn'}">${up ? '▲' : '▼'} ${cr(m.oldPrice)} → ${cr(m.newPrice)}</span><em>${esc(m.reason)}</em></li>`; };
      const N = 4, rest = s.market.slice(N);
      return `<ul class="market">${s.market.slice(0, N).map(li).join('')}</ul>${rest.length ? `<details class="fold"><summary>+${rest.length} more price change${rest.length === 1 ? '' : 's'}</summary><ul class="market">${rest.map((m, i) => li(m, i + N)).join('')}</ul></details>` : ''}`;
    })()
    : '<p class="note">Prices unchanged.</p>';
  root.innerHTML = `
    <div class="round-hero"><div class="round-num"><span>ROUND</span><b>${s.round}</b><span>OF ${s.rounds}</span></div>
      <div class="round-meta">${s.multiplier !== 1 ? `<div class="mult">POINTS ×${s.multiplier}</div>` : ''}${venue}</div></div>
    <div class="cols3">
      ${section('Standings', standingsTable(s.standings, { funds: true, compact: true }))}
      ${section('Market', market)}
      <div>${councilBlock(s, show)}${s.challenge ? section('Sponsor challenge', `<div class="challenge"><b>${esc(s.challenge.title)}</b><p>${esc(s.challenge.desc)}</p><span class="bonus">+${cr(s.challenge.bonus)}</span></div>`) : ''}
      ${s.news?.length ? section('Paddock news', `<ul class="news">${s.news.slice(0, 4).map((n, i) => `<li class="${rv(i, 0.3, 1)}">${esc(n)}</li>`).join('')}</ul>${s.news.length > 4 ? `<details class="fold"><summary>+${s.news.length - 4} more</summary><ul class="news">${s.news.slice(4).map((n) => `<li>${esc(n)}</li>`).join('')}</ul></details>` : ''}`) : ''}</div>
    </div>`;
  // the season chart sits under the standings (narrow), not as a full-width row
  if (s.standings.some((r) => r.history?.length)) {
    const first = root.querySelector('.cols3 > *');
    const wrap = el('div', 'ri-left');
    if (first) { first.replaceWith(wrap); wrap.appendChild(first); wrap.insertAdjacentHTML('beforeend', section('The season so far', standingsChart(s.standings, { battlesPerRound: show.meta?.battlesPerRound, width: 420, height: 190 }))); }
  }
  return { el: root, extraHold: 1.5 };
}

// ───────── auction (seasons with an auction phase) ─────────
const BID_SECS = 0.7;
/** One lot per step: sealed bids turned over lowest to highest, then the winner and the price paid. */
function auction(s: Extract<Scene, { type: 'auction' }>, show: Show): SceneView {
  const root = el('section', 'scene sc-auction');
  const lots = s.lots ?? [];
  const lotHtml = (a: AuctionLot, i: number) => {
    const bids = [...a.bids].sort((x, y) => x.bid - y.bid);
    const max = Math.max(a.reserve, ...bids.map((b) => b.bid), 1);
    const desc = show.parts?.[a.part]?.desc ?? '';
    const won = bids.filter((b) => b.won);
    const verdict = !bids.length ? `<p class="al-none">${icon('out', 'No bids')} No bids. Back in the crate.</p>`
      : won.length ? `<p class="al-win" style="--d:${(bids.length * BID_SECS + 0.2).toFixed(2)}s">${icon('trophy', 'Winner')}${won.map((b) => `${chip(b.team)} pays <b>${cr(b.bid)}</b>`).join(' · ')}</p>`
      : `<p class="al-none" style="--d:${(bids.length * BID_SECS + 0.2).toFixed(2)}s">${icon('out', 'Unsold')} ${bids.every((b) => b.bid < a.reserve) ? 'Every bid under the reserve: unsold.' : 'No sale: the lot stays unsold.'}</p>`;
    return `<article class="al-lot" data-i="${i}" title="${esc(desc)}">
      <header>${a.showcase ? '<i class="badge show">SHOWCASE</i>' : ''}<b>${esc(a.name)}</b><span class="al-meta">${a.units > 1 ? `${a.units} units · ` : '1 unit · '}reserve ${cr(a.reserve)}</span></header>
      ${desc ? `<p class="al-desc">${esc(desc)}</p>` : ''}
      ${bids.length ? `<ul class="al-bids">${bids.map((b, j) => `<li class="${b.won ? 'won' : ''}" style="--tc:${esc(tcolor(b.team))};--d:${(j * BID_SECS).toFixed(2)}s">${chip(b.team)}<span class="bar"><i style="width:${pct(b.bid / max)}"></i><em>${cr(b.bid)}</em></span>${b.won ? '<b class="stamp">WON</b>' : b.bid < a.reserve ? '<span class="lostlbl">under reserve</span>' : won.length ? '<span class="lostlbl">outbid</span>' : '<span class="lostlbl">no sale</span>'}</li>`).join('')}</ul>` : ''}
      ${verdict}
    </article>`;
  };
  const st = (s.statements ?? []).filter((x) => x.text);
  root.innerHTML = `${head(`ROUND ${s.round} · AUCTION`, 'Sealed bids', `${icon('ballot', 'Sealed bids')} one secret bid per team per lot, highest bid at or over the reserve wins`)}
    <div class="al-grid"><div class="al-lots">${lots.length ? lots.map(lotHtml).join('') : '<p class="note">No lots this round.</p>'}</div>
    ${st.length ? `<aside class="al-said">${st.map((x) => `<p style="--tc:${esc(tcolor(x.team))}">${chip(x.team)}<q>${esc(x.text)}</q></p>`).join('')}</aside>` : ''}</div>`;
  const els = [...root.querySelectorAll<HTMLElement>('.al-lot')];
  const secs = (i: number) => 1.6 + Math.max(1, lots[i]?.bids.length ?? 0) * BID_SECS + 1.4;
  let shown = 0, playing = false, speed = 1, acc = 0, last = 0, raf = 0;
  const reveal = (n: number) => {
    shown = clamp(n, 0, els.length);
    els.forEach((e, i) => { e.classList.toggle('in', i < shown); e.classList.toggle('next', i === shown); });
    const stg = root.parentElement;
    if (shown > 0 && stg && stg.scrollHeight > stg.clientHeight + 8) els[shown - 1].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  reveal(lots.length ? 1 : 0);
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.25, (now - last) / 1000 || 0); last = now;
    if (!playing || shown >= els.length) return;
    acc += dt * speed;
    if (acc >= secs(shown - 1)) { acc = 0; reveal(shown + 1); }
  };
  raf = requestAnimationFrame(loop);
  const total = lots.reduce((a, _, i) => a + secs(i), 0) + 3 + st.length * 1.5;
  return {
    el: root, hold: clamp(total, 8, 70), noAutoScroll: true,
    setPlaying(on) { playing = on; }, setSpeed(n) { speed = n; },
    step() { if (shown >= els.length) return false; acc = 0; reveal(shown + 1); return true; },
    destroy() { cancelAnimationFrame(raf); },
  };
}

// ───────── for-sale board (workshop) ─────────
function boardBlock(b: BoardInfo | undefined): string {
  if (!b) return '';
  const fresh = new Set(b.listed.map((l) => l.id));
  const refuse = (l: BoardListing) => l.notTo?.length ? `<span class="bd-not" title="Will not sell to ${esc(l.notTo.join(', '))}">${l.notTo.map((t) => `<i class="bd-x">${flagSvg(t)}</i>`).join('')}</span>` : '';
  const sales = b.sold.map((x) => `<li class="bd-sale">${icon('sign', 'Sold on the board')}${chip(x.seller)}<i class="bd-ar">▸</i>${chip(x.buyer)}<span>${esc(x.name)}</span><b>${cr(x.price)}</b></li>`).join('');
  const listed = b.listed.map((l) => `<li class="bd-new"><i class="df df-new">NEW</i>${chip(l.seller)}<span>${esc(l.name)}</span><b>${cr(l.price)}</b>${refuse(l)}</li>`).join('');
  const repr = b.repriced.map((r) => `<li>${chip(r.seller)}<span>${esc(r.name)}</span><b><s>${cr(r.from)}</s> ${cr(r.to)}</b></li>`).join('');
  const gone = b.unlisted.map((u) => `<li class="bd-gone">${chip(u.seller)}<span><s>${esc(u.name)}</s> withdrawn</span></li>`).join('');
  const standing = b.standing.filter((l) => !fresh.has(l.id));
  const stand = standing.length ? `<details class="fold bd-stand"><summary>${standing.length} older listing${standing.length === 1 ? '' : 's'} still up</summary><ul class="bd-list">${standing.map((l) => `<li>${chip(l.seller)}<span>${esc(l.name)}</span><b>${cr(l.price)}</b>${refuse(l)}</li>`).join('')}</ul></details>` : '';
  if (!sales && !listed && !repr && !gone && !stand) return '';
  return `<div class="board rv" style="--d:.1s"><b class="bd-h">${icon('sign')} FOR-SALE BOARD</b><ul class="bd-list">${sales}${listed}${repr}${gone}</ul>${stand}</div>`;
}

// ───────── workshop ─────────
function workshop(s: Extract<Scene, { type: 'workshop' }>, show: Show): SceneView {
  const root = el('section', 'scene sc-workshop');
  const bc = show.basecamp ?? {};
  // the "standard kit": parts most teams bought this round, shown once instead of on every card
  const buyers = new Map<string, Set<TeamId>>();
  for (const c of s.cards) for (const b of c.bought) { if (!buyers.has(b.id)) buyers.set(b.id, new Set()); buyers.get(b.id)!.add(c.team); }
  const need = Math.max(3, Math.ceil(s.cards.length / 2));
  const standard = new Set([...buyers].filter(([, ts]) => ts.size >= need).map(([id]) => id));
  const kitRow = standard.size ? `<div class="kit rv" style="--d:.15s"><span class="kit-lbl">STANDARD KIT</span><span class="kit-sub">what most teams bought</span><ul>${[...standard].map((id) => `<li><b>${esc(partName(show, id))}</b><span>${buyers.get(id)!.size} teams</span></li>`).join('')}</ul></div>` : '';
  const card = (c: WorkshopCard, i: number) => {
    const t = team(c.team);
    const spent = c.fundsBefore - c.fundsAfter;
    const sp = sponsorOf(show, c.team);
    // where a part came from, as a symbol (the shop is the default and gets none)
    const via: Record<string, string> = { shop: '', offer: icon('handshake', 'Private offer from another team'), auction: icon('ballot', 'Won at auction'), board: icon('sign', 'Bought from the for-sale board') };
    // duplicates collapse into one row ("Mild steel ×2")
    const grouped: (WorkshopCard['bought'][number] & { n: number })[] = [];
    for (const b of c.bought) { const g = grouped.find((x) => x.id === b.id && x.via === b.via); if (g) { g.n++; g.price += b.price; } else grouped.push({ ...b, n: 1 }); }
    const own = grouped.filter((b) => !standard.has(b.id)), kit = c.bought.filter((b) => standard.has(b.id));
    // rarer buys first: what only this team bought leads
    own.sort((a, b) => (buyers.get(a.id)?.size ?? 0) - (buyers.get(b.id)?.size ?? 0) || b.price - a.price);
    const kitLine = kit.length ? `<li class="kit-line"><span class="nm">+ standard kit · ${kit.length} item${kit.length > 1 ? 's' : ''}</span><span class="pr">${cr(kit.reduce((a, b) => a + b.price, 0))}</span></li>` : '';
    const lesson = (c as { lesson?: string }).lesson?.trim();
    const bought = c.bought.length
      ? `<ul class="buys">${own.slice(0, own.length > 5 ? 4 : 5).map((b) => `<li class="${(buyers.get(b.id)?.size ?? 0) === 1 && s.cards.length > 2 ? 'only ' : ''}via-${b.via}"><span class="nm">${(buyers.get(b.id)?.size ?? 0) === 1 && s.cards.length > 2 ? `<i class="only-ic">${icon('star', 'Only this team bought it')}</i>` : ''}${esc(b.name)}${b.n > 1 ? ` ×${b.n}` : ''}${sp && sp.discount && b.via !== 'auction' && familyOf(b.id) === sp.family ? ` <i class="tag spons-off" title="Sponsor discount (${esc(sp.name)}): shop and private offers, not auctions">−${Math.round(sp.discount * 100)}% SPONSOR</i>` : ''}</span><i class="via-ic">${via[b.via] ?? esc(b.via)}</i><span class="pr">${cr(b.price)}</span></li>`).join('')}${own.length > 5 ? `<li class="kit-line more-line"><span class="nm">+ ${own.length - 4} more parts</span><span class="pr">${cr(own.slice(4).reduce((x, y) => x + y.price, 0))}</span></li>` : ''}${kitLine}</ul>`
      : '<p class="note">Bought nothing.</p>';
    // sold parts and base-camp upgrades: one line each (grouped by name)
    const soldBy = new Map<string, { n: number; sum: number }>();
    for (const b of c.sold) { const g = soldBy.get(b.name) ?? { n: 0, sum: 0 }; g.n++; g.sum += b.price; soldBy.set(b.name, g); }
    const sold = soldBy.size ? `<p class="ws-line sold"><b>SOLD</b>${[...soldBy].map(([nm, g]) => `<span>${esc(nm)}${g.n > 1 ? ` ×${g.n}` : ''} <em class="pos">+${cr(g.sum)}</em></span>`).join(' · ')}</p>` : '';
    const ups = c.upgrades.length ? `<p class="ws-line ups"><b>${icon('wrench', 'Base camp upgrade')}</b>${c.upgrades.map((u) => `<span title="${cr(u.price)}">${esc(u.name)} → ${u.level}</span>`).join(' · ')} <em>${cr(c.upgrades.reduce((x, u) => x + u.price, 0))}</em></p>` : '';
    const camp = Object.entries(c.basecamp ?? {}).filter(([, lv]) => lv > 0).map(([k, lv]) => `<span class="camp" title="${esc(bc[k]?.desc ?? '')}">${esc(bc[k]?.name ?? k)} ${'<i></i>'.repeat(Math.min(5, lv))}${'<i class="off"></i>'.repeat(Math.max(0, 3 - lv))}</span>`).join('');
    const nInv = Object.values(c.inventory ?? {}).reduce((a, b) => a + b, 0);
    return `<article class="camp-card rv" style="--tc:${esc(t.color)};--d:${(0.2 + i * 0.18).toFixed(2)}s">
      <header>${flagSvg(t.id)}<b>${esc(t.id)}</b><span>${esc(t.country)}${sp ? '' : ' base camp'}</span>${sponsorTag(show, c.team)}</header>
      ${lesson ? `<p class="lesson ws-q"><b>WHAT WE LEARNED</b>${esc(lesson)}</p>` : ''}
      ${leadQuote(c.statement, 'ws-q')}
      <div class="funds"><span>${cr(c.fundsBefore)}</span><i class="arrow">→</i><b>${cr(c.fundsAfter)}</b><em class="${spent >= 0 ? 'neg' : 'pos'}">${spent >= 0 ? '−' : '+'}${cr(Math.abs(spent))}</em>${camp ? `<span class="camp-row" title="${nInv} parts in store">${camp}</span>` : ''}</div>
      <div class="fundbar"><i style="width:${pct(c.fundsBefore ? c.fundsAfter / Math.max(c.fundsBefore, c.fundsAfter) : 0)}"></i></div>
      ${c.bought.length ? `<details class="buy-fold"><summary>${icon('gear', 'Parts bought')}<b>${c.bought.length}</b> part${c.bought.length === 1 ? '' : 's'} bought${own.some((b) => (buyers.get(b.id)?.size ?? 0) === 1 && s.cards.length > 2) ? ` ${icon('star', 'Includes a part only this team bought')}` : ''}${c.bought.some((b) => b.via === 'board') ? ` ${icon('sign', `Bought from the for-sale board: ${c.bought.filter((b) => b.via === 'board').map((b) => b.name).join(', ')}`)}` : ''}<em>${cr(c.bought.reduce((x, b) => x + b.price, 0))}</em></summary>${bought}</details>` : bought}${sold}${ups}
    </article>`;
  };
  const lot = (a: AuctionLot, i: number) => {
    const max = Math.max(a.reserve, ...a.bids.map((b) => b.bid));
    const bids = [...a.bids].sort((x, y) => y.bid - x.bid);
    const desc = show.parts?.[a.part]?.desc ?? '';
    return `<article class="lot ${rv(i, 0.5, 1.4)}" title="${esc(desc)}">
      <header>${a.showcase ? '<i class="badge show">SHOWCASE LOT</i>' : `<i class="badge">LIMITED STOCK · ${a.units}</i>`}<b>${esc(a.name)}</b><span>reserve ${cr(a.reserve)}</span></header>
      ${bids.length ? `<ul class="bids">${bids.filter((b) => b.won).map((b, j) => `<li class="${b.won ? 'won' : 'lost'} rv" style="--tc:${esc(tcolor(b.team))};--d:${(1.8 + i * 0.5 + j * 0.45).toFixed(2)}s">${chip(b.team)}<span class="bar"><i style="width:${pct(b.bid / max)}"></i><em>${cr(b.bid)}</em></span>${b.won ? '<b class="stamp">WON</b>' : '<span class="lostlbl">outbid</span>'}</li>`).join('')}<li class="reserve" style="--x:${pct(a.reserve / max)}"></li></ul>${bids.some((b) => !b.won) ? `<p class="lot-lost"><span>outbid</span>${bids.filter((b) => !b.won).map((b) => `${chip(b.team)}<em>${cr(b.bid)}</em>`).join('')}</p>` : ''}` : '<p class="note">No bids. The lot goes back in the crate.</p>'}
    </article>`;
  };
  const auctionHouse = () => {
    // seasons with an auction phase reveal the lots in their own scene: no repeat here
    if (show.scenes.some((x) => x.type === 'auction' && x.round === s.round)) return '';
    const lots = s.auctions ?? [];
    if (!lots.length) return '';
    const live = lots.filter((a) => a.bids.length), dead = lots.filter((a) => !a.bids.length);
    const unsold = dead.length ? `<details class="unsold"><summary class="sub-h">No bids${live.length ? '' : ' on any lot'}: ${dead.length} lot${dead.length === 1 ? '' : 's'} back in the crate</summary><ul>${dead.map((a) => `<li title="${esc(show.parts?.[a.part]?.desc ?? '')}">${a.showcase ? '<i class="badge show">SHOWCASE</i>' : ''}<b>${esc(a.name)}</b><span>reserve ${cr(a.reserve)}${a.units > 1 ? ` · ${a.units} units` : ''}</span></li>`).join('')}</ul></details>` : '';
    return `<div class="auction-house"><h2 class="blk-h">Sealed-bid auctions</h2>${live.length ? `<div class="lots">${live.map(lot).join('')}</div>` : ''}${unsold}</div>`;
  };
  const picked = s.venuePickedBy ? `<span class="picked">picked by ${chip(s.venuePickedBy)}</span>` : '';
  // no scene header (the top bar names the scene): six cards should fit one 720p screen
  root.innerHTML = `${councilBlock(s, show)}${boardBlock(s.board)}${kitRow}
    <div class="camps">${s.cards.map(card).join('')}</div>
    <div class="ws-top">${venueCard(s.venue, picked)}${auctionHouse()}</div>`;
  root.querySelector('.ws-top .venue')?.setAttribute('title', s.venue.blurb ?? '');
  return { el: root, extraHold: 3 };
}

// ───────── pit ─────────

function slotName(card: PitCard, show: Show, slot: string): string {
  const b = card.build;
  if (slot === 'hull') return partName(show, b.chassis);
  const direct = (b as unknown as Record<string, string | null | undefined>)[slot];
  if (typeof direct === 'string') return partName(show, direct);
  let m = /^armor\.(\w+)$/.exec(slot);
  if (m) return `${partName(show, b.armor?.[m[1] as keyof BotBuild['armor']])} (${m[1][0].toUpperCase()})`;
  m = /^mount\.(\w+)\.(\d+)$/.exec(slot);
  if (m) return `${partName(show, b.mounts?.[m[1] as keyof BotBuild['mounts']]?.[+m[2]])} (${m[1][0].toUpperCase()})`;
  m = /^bay\.(\d+)$/.exec(slot);
  if (m) return partName(show, b.bays?.[+m[1]]);
  return slot;
}

/** "Mild steel armour (left)" → "Mild steel (L)"; drop "(bay)" / "(sensor)" style slot suffixes. */
const tidyPart = (t: string) => t.replace(/(?:\s*armou?r)?\s*\((front|rear|left|right|top|bottom)\)$/i, (_, f: string) => ` (${f[0].toUpperCase()})`).replace(/\s*\((bay|sensor|module|power|controller|drive|motor)\)$/i, '');

/** Parse a `changes` line into +/− chips: "+ X", "− X", "Slot: A → B" (→ −A +B), "Renamed: A → B". */
function changeChips(changes: string[]): { cls: 'add' | 'rem' | 'mod'; text: string; slot?: string }[] {
  const out: { cls: 'add' | 'rem' | 'mod'; text: string; slot?: string }[] = [];
  for (const raw of changes) {
    const x = raw.trim();
    if (!x || x === 'New bot') continue;
    let m = /^[+＋]\s*(.+)$/.exec(x);
    if (m) { out.push({ cls: 'add', text: tidyPart(m[1]) }); continue; }
    m = /^[−-]\s*(.+)$/.exec(x);
    if (m) { out.push({ cls: 'rem', text: tidyPart(m[1]) }); continue; }
    m = /^Renamed:\s*(.+?)\s*→\s*(.+)$/.exec(x);
    if (m) { out.push({ cls: 'mod', text: `renamed ${m[2]}` }); continue; }
    m = /^([^:]+):\s*(.+?)\s*→\s*(.+)$/.exec(x);
    if (m) {
      const slot = m[1].toLowerCase();
      const side = /^(front|rear|left|right|top|bottom) armou?r$/.exec(slot);
      const suf = side ? ` (${side[1][0].toUpperCase()})` : '';
      if (m[3] !== '—' && m[3] !== 'none') out.push({ cls: 'add', text: m[3] + suf, slot });
      if (m[2] !== '—' && m[2] !== 'none') out.push({ cls: 'rem', text: m[2] + suf, slot });
      continue;
    }
    out.push({ cls: 'mod', text: x });
  }
  // additions first, then removals, then the rest
  const rank = { add: 0, rem: 1, mod: 2 };
  return out.sort((a, b) => rank[a.cls] - rank[b.cls]);
}

const buildSig = (b: BotBuild) => JSON.stringify([...buildSlots(b)].sort());

/** Builds this team fielded in pit scenes up to and including scene `idx` (consecutive repeats merged). */
export function lineage(show: Show, idx: number, t: TeamId): { build: BotBuild; label: string; fresh: Set<string> }[] {
  const out: { build: BotBuild; label: string; fresh: Set<string> }[] = [];
  let prev: BotBuild | undefined;
  for (let j = 0; j <= Math.min(idx, show.scenes.length - 1); j++) {
    const s = show.scenes[j];
    if (s.type !== 'pit') continue;
    const c = s.cards.find((x) => x.team === t);
    if (!c) continue;
    const label = `R${s.round}·B${s.battle}`;
    if (prev && buildSig(prev) === buildSig(c.build)) { prev = c.build; continue; }
    out.push({ build: c.build, label, fresh: freshSlots(prev, c.build) });
    prev = c.build;
  }
  return out;
}

function lineageStrip(show: Show, idx: number, t: TeamId, color: string, max = 5): string {
  const lin = lineage(show, idx, t);
  if (lin.length < 2) return '';
  const shown = lin.slice(-max);
  return `<div class="lineage">${lin.length > max ? `<span class="lin-more">+${lin.length - max}</span>` : ''}${shown.map((l, i) => `${i ? '<i class="lin-arrow">›</i>' : ''}<figure class="${i === shown.length - 1 ? 'cur' : ''}">${blueprintSvg(l.build, { color, fresh: l.fresh })}<figcaption>${esc(l.label)}</figcaption></figure>`).join('')}</div>`;
}

/** The principal's words as the card's lead; long statements step the type down a size so nothing is cut off. */
const leadQuote = (text: string | undefined, cls = '') => {
  if (!text) return '';
  const t = text.trim().replace(/^["“]|["”]$/g, '');
  const size = t.length > 165 ? ' xxl' : t.length > 105 ? ' xl' : t.length > 62 ? ' long' : '';
  return `<blockquote class="lead-q${size} ${cls}">“${esc(t)}”</blockquote>`;
};

/** A one-battle pit boost (`PitCard.boost`): icon, name, price; the effect in the tooltip (tap shows it too). */
function boostChip(b: { name: string; text: string; price: number }): string {
  const tip = `${b.name}: ${b.text} (this battle only, ${cr(b.price)})`;
  return `<button type="button" class="boost-chip" title="${esc(tip)}" aria-label="${esc(tip)}">${icon('boost', tip)}<b>${esc(b.name)}</b><em>${cr(b.price)}</em><span class="bc-txt">${esc(b.text)} · this battle only</span></button>`;
}
/** The boost a team bought in the pit before this battle, if any. */
function boostFor(show: Show, round: number, battle: number, t: TeamId) {
  const p = show.scenes.find((x): x is Extract<Scene, { type: 'pit' }> => x.type === 'pit' && x.round === round && x.battle === battle);
  return p?.cards.find((c) => c.team === t)?.boost;
}

function pit(s: Extract<Scene, { type: 'pit' }>, show: Show, idx: number): SceneView {
  const root = el('section', 'scene sc-pit');
  const lookup = partsLookup(show);
  // this battle's plans come in the diplomacy scene that follows; compare each with the team's previous plan
  const dipIdx = show.scenes.findIndex((x) => x.type === 'diplomacy' && x.round === s.round && x.battle === s.battle);
  const dip = dipIdx >= 0 ? (show.scenes[dipIdx] as Extract<Scene, { type: 'diplomacy' }>) : undefined;
  const planLine = (t: TeamId) => {
    const p = dip?.plans?.find((q) => q.team === t);
    if (!p) return '';
    const df = planDiff(p, previousPlan(show, dipIdx, t));
    if (df.first) return '';
    const n = df.added.size + df.changed.size + df.dropped.length;
    const tip = n ? `Battle plan vs last battle: ${df.added.size} new, ${df.changed.size} changed, ${df.dropped.length} dropped rules` : 'Same battle plan as last battle';
    return `<p class="pit-plan${n ? ' has' : ''}" title="${tip}">${icon('plan', tip)}<span class="pp-lbl">plan rules</span>${n ? `${df.added.size ? `<span class="pp-new">+${df.added.size}</span>` : ''}${df.changed.size ? `<span class="pp-chg">~${df.changed.size}</span>` : ''}${df.dropped.length ? `<span class="pp-drop">−${df.dropped.length}</span>` : ''}` : '<span>same plan</span>'}<span class="pp-tip">${tip}</span></p>`;
  };
  let changed = 0, lessons = 0;
  const card = (c: PitCard, i: number) => {
    const t = team(c.team);
    const prev = previousBuild(show, idx, c.team);
    const fresh = freshSlots(prev, c.build);
    const debut = !prev;
    const rebuilt = !!prev && prev.chassis !== c.build.chassis;
    const chips = changeChips(c.changes ?? []);
    const st = c.stats;
    const kstats = st ? `<div class="kstats"><span title="hull"><b>${Math.round(st.hullHp)}</b>hp</span><span title="armour"><b>${Math.round(st.armorHp)}</b>arm</span><span title="top speed"><b>${st.topSpeed.toFixed(1)}</b>m/s</span><span title="mass"><b>${Math.round(st.mass)}</b>kg</span></div>` : '';
    // condition: only damaged parts, worst first, a few lines
    const damaged = Object.keys(c.after ?? {})
      .map((k) => ({ k, b0: clamp(c.before?.[k] ?? 1, 0, 1), a0: clamp(c.after?.[k] ?? c.before?.[k] ?? 1, 0, 1) }))
      .filter((d) => d.a0 < 0.995)
      .sort((x, y) => x.a0 - y.a0);
    const NCOND = 3;
    const fixedPts = (c.repairs ?? []).reduce((a, r) => a + r.points, 0);
    const condRows = damaged.length
      ? `<ul class="cond">${damaged.slice(0, NCOND).map(({ k, b0, a0 }) => `<li><span class="nm">${esc(slotName(c, show, k))}</span><span class="cbar"><i class="b" style="width:${pct(b0)}"></i><i class="a" style="left:${pct(b0)};width:${pct(Math.max(0, a0 - b0))}"></i></span><em class="${a0 < 0.4 ? 'bad' : a0 < 0.75 ? 'mid' : ''}">${pct(a0)}</em></li>`).join('')}${damaged.length > NCOND ? `<li class="more">+${damaged.length - NCOND} more worn part${damaged.length - NCOND > 1 ? 's' : ''}</li>` : ''}</ul>`
      : debut || !fixedPts ? '' : `<p class="note ok">${icon('wrench', 'Repairs')} fully repaired</p>`;
    const repairs = fixedPts ? `<span class="rep" title="Pit points spent on repairs">${icon('wrench', 'Pit points spent on repairs')}${fixedPts}</span>` : '';
    const adds = chips.filter((x) => x.cls === 'add'), rems = chips.filter((x) => x.cls === 'rem'), mods = chips.filter((x) => x.cls === 'mod');
    const NCH = rems.length ? 2 : 3;
    const chg = debut
      ? '<div class="changes debut"><b>DEBUT</b> first time in the arena</div>'
      : chips.length
        ? `${adds.length || mods.length ? `<ul class="chips">${adds.slice(0, NCH).map((x) => `<li class="ch-add" title="${esc(x.slot ?? '')}"><b>+</b>${esc(x.text)}</li>`).join('')}${adds.length > NCH ? `<li class="ch-more">+${adds.length - NCH} more</li>` : ''}${adds.length ? '' : mods.map((x) => `<li class="ch-mod">${esc(x.text)}</li>`).join('')}</ul>` : ''}${rems.length ? `<p class="ch-rems"><b>−</b>${rems.slice(0, 2).map((x) => `<s>${esc(x.text)}</s>`).join(', ')}${rems.length > 2 ? ` <span>+${rems.length - 2} more</span>` : ''}</p>` : ''}`
        : '<div class="changes same">= unchanged</div>';
    const badge = debut ? '<i class="badge">NEW BOT</i>' : rebuilt ? '<i class="badge hot">REBUILT</i>' : fresh.size ? `<i class="badge hot">${fresh.size} NEW PART${fresh.size > 1 ? 'S' : ''}</i>` : '';
    // the lineage goes under whichever column is likely shorter: the info column when there is no change list
    const linLeft = !debut && chips.length > 0;
    const lin = chips.length || debut ? lineageStrip(show, idx, c.team, t.color, 3) : ''; // an unchanged bot needs no before/after strip
    // the drawing carries no text; weapons and new parts are listed beside it at a readable size
    const bpKey: NonNullable<Parameters<typeof blueprintSvg>[1]>['key'] & object = [];
    const bpSvg = blueprintSvg(c.build, { fresh, cond: c.after, color: t.color, parts: lookup, key: bpKey });
    const lesson = (c as { lesson?: string }).lesson?.trim();
    const qLong = (c.statement ?? '').length > 105 || (!!lesson && (c.statement ?? '').length > 62);
    if (debut || chips.length || fresh.size) changed++;
    if (lesson) lessons++;
    return `<article class="pit-card rv${fresh.size ? ' evolved' : ''}${qLong ? ' q-long' : ''}${lesson ? ' has-lesson' : ''}" style="--tc:${esc(t.color)};--d:${(0.2 + i * 0.2).toFixed(2)}s">
      <header>${flagSvg(t.id)}<b>${esc(t.id)}</b><span class="bot${c.build.name.length > 24 ? ' xl' : c.build.name.length > 17 ? ' long' : ''}">${esc(c.build.name)}</span>${c.boost ? boostChip(c.boost) : ''}</header>
      ${lesson ? `<p class="lesson"><b>WHAT WE LEARNED</b>${esc(lesson)}</p>` : ''}
      ${leadQuote(c.statement)}
      <div class="pit-body">
        <div class="pit-left"><div class="pit-bp">${bpSvg}<ul class="bp-key">${bpKey.filter((k) => k.wpn).slice(0, 4).map((k) => `<li class="${k.isNew ? 'new' : ''}${k.cond !== undefined && k.cond < 0.75 ? ' worn' : ''}"><small>${esc(k.where.toUpperCase())}</small>${k.isNew ? '<b>+</b>' : ''}${esc(k.text)}</li>`).join('')}</ul>${badge}${sponsorTag(show, c.team, 'bp-spons')}</div>${kstats}${linLeft ? lin : ''}</div>
        <div class="pit-info">${chg}${planLine(c.team)}${damaged.length || fixedPts ? `<div class="sub-h" title="Condition of parts after repairs">Wear ${repairs}</div>` : ''}${condRows}${linLeft ? '' : lin}</div>
      </div>
    </article>`;
  };
  // no scene header: the top bar already names the scene, and six cards must fit one 720p screen
  // seasons without a diplomacy phase carry the battle plans here
  const plans = (s as { plans?: PlanCard[] }).plans ?? [];
  const hasDiplo = show.scenes.some((x) => x.type === 'diplomacy' && x.round === s.round && x.battle === s.battle);
  const plansHtml = plans.length && !hasDiplo ? `<div class="pit-plans"><h2 class="blk-h">Battle plans <small>first true rule wins · click a plan for all rules</small></h2><div class="plans">${plans.map((p, i) => planCard(plans, show, idx, p, i)).join('')}</div></div>` : '';
  root.innerHTML = `<div class="pits">${s.cards.map(card).join('')}</div>${plansHtml}`;
  if (plansHtml) wirePlans(root);
  requestAnimationFrame(() => requestAnimationFrame(() => fitBlueprintLabels(root)));
  // dwell follows content: a quiet pit (nothing changed) is short, a busy one with lessons longer
  return { el: root, hold: clamp(9 + changed * 2.5 + lessons * 2, 10, 28) };
}

// ───────── diplomacy ─────────
const STANCE: Record<DiploReaction['stance'], [string, string]> = {
  accept: ['ACCEPTS', 'ok'],
  ignore: ['IGNORES', 'meh'],
  reject: ['REJECTS', 'no'],
  deceive: ['PLANS TO DECEIVE', 'lie'],
};
/** The team's plan from its previous battle (for NEW / CHANGED / DROPPED tags). */
export function previousPlan(show: Show, idx: number, t: TeamId): PlanCard | undefined {
  for (let j = idx - 1; j >= 0; j--) {
    const x = show.scenes[j];
    if (x.type === 'diplomacy') { const p = x.plans?.find((q) => q.team === t); if (p) return p; }
  }
  return undefined;
}
export interface PlanDiff { added: Set<string>; changed: Set<string>; dropped: string[]; first: boolean }
export function planDiff(cur: PlanCard, prev: PlanCard | undefined): PlanDiff {
  const d: PlanDiff = { added: new Set(), changed: new Set(), dropped: [], first: !prev };
  if (!prev) return d;
  const old = new Map(prev.rules.map((r) => [r.label, r]));
  for (const r of cur.rules) {
    const o = old.get(r.label);
    if (!o) d.added.add(r.label); else if (o.if !== r.if || o.move !== r.move) d.changed.add(r.label);
  }
  const now = new Set(cur.rules.map((r) => r.label));
  d.dropped = prev.rules.filter((r) => !now.has(r.label)).map((r) => r.label);
  return d;
}
export function planDiffSummary(d: PlanDiff): string {
  if (d.first) return '';
  const bits = [d.added.size ? `${d.added.size} new` : '', d.changed.size ? `${d.changed.size} changed` : '', d.dropped.length ? `${d.dropped.length} dropped` : ''].filter(Boolean);
  return bits.length ? bits.join(' · ') : 'same plan as last battle';
}

/** A battle-plan card (diplomacy scene, and the pit scene in seasons without diplomacy): top rules, change counter, truces. */
function planCard(plans: PlanCard[], show: Show, idx: number, p: PlanCard, i: number): string {
  const planOf = (t: TeamId) => plans.find((x) => x.team === t);
  const NRULES = 3;
    const df = planDiff(p, previousPlan(show, idx, p.team));
    const tag = (lbl: string) => (df.added.has(lbl) ? '<i class="df df-new">NEW</i>' : df.changed.has(lbl) ? '<i class="df df-chg">CHANGED</i>' : '');
    const rule = (r: PlanCard['rules'][number], j: number, full: boolean) => `<li class="${j >= NRULES ? 'extra' : ''}" title="${esc(r.if)}"><b>${tag(r.label)}${esc(r.label)}</b><span>${esc(r.move)}</span>${full ? `<code>${esc(r.if)}</code>` : ''}</li>`;
    const more = p.rules.length - NRULES;
    const sum = planDiffSummary(df);
    const truce = (x: TeamId) => { const mutual = !!planOf(x)?.truces?.includes(p.team); return `<span class="truce${mutual ? ' mutual' : ''}" title="${mutual ? 'Both plans refuse to attack each other' : `This plan refuses to attack ${esc(x)}; ${esc(x)}'s plan makes no such promise`}">${mutual ? '⇄' : '→'} TRUCE ${esc(x)}</span>`; };
    return `<article class="plan rv" style="--tc:${esc(tcolor(p.team))};--d:${(1 + i * 0.12).toFixed(2)}s">
      <header>${chip(p.team)}<b>${esc(p.tacticsName)}</b>${p.truces?.length ? p.truces.map(truce).join('') : ''}${(() => { const lbl = more > 0 ? `+${more} more` : 'details'; return `<button type="button" class="plan-more" data-lbl="${lbl}">${lbl}</button>`; })()}</header>
      ${sum ? `<p class="plan-diff${df.added.size || df.changed.size || df.dropped.length ? ' has' : ''}">${df.added.size + df.dropped.length > p.rules.length * 0.6 ? 'REWRITTEN · ' : ''}${esc(planDiffSummary({ ...df, dropped: [] }) === 'same plan as last battle' && df.dropped.length ? '' : planDiffSummary({ ...df, dropped: [] }))}${df.dropped.length ? ` <span class="df-drop">${df.added.size || df.changed.size ? '· ' : ''}dropped ${df.dropped.slice(0, 2).map(esc).join(', ')}${df.dropped.length > 2 ? ` +${df.dropped.length - 2}` : ''}</span>` : ''}</p>` : ''}
      <ol class="short">${p.rules.slice(0, NRULES).map((r, j) => rule(r, j, false)).join('')}</ol>
      <ol class="full" hidden>${p.rules.map((r, j) => rule(r, j, true)).join('')}</ol>
    </article>`;
  }
/** Plan cards toggle between top rules and all rules on click. */
function wirePlans(root: HTMLElement) {
  root.addEventListener('click', (e) => {
    const card = (e.target as HTMLElement).closest('.plan');
    if (!card) return;
    const open = card.classList.toggle('open');
    (card.querySelector('.short') as HTMLElement).hidden = open;
    (card.querySelector('.full') as HTMLElement).hidden = !open;
    const btn = card.querySelector('.plan-more') as HTMLElement | null;
    if (btn) btn.textContent = open ? 'show less' : btn.dataset.lbl ?? '';
  });
}

function diplomacy(s: Extract<Scene, { type: 'diplomacy' }>, show: Show, idx: number): SceneView {
  const root = el('section', 'scene sc-diplo');
  const planOf = (t: TeamId) => s.plans?.find((p) => p.team === t);
  const truceTruth = (a: TeamId, b: TeamId) => {
    if (!s.plans?.length) return '';
    const ab = !!planOf(a)?.truces?.includes(b), ba = !!planOf(b)?.truces?.includes(a);
    const txt = ab && ba ? `${esc(a)} ⇄ ${esc(b)} mutual truce` : ab ? `${esc(a)} → ${esc(b)} one-way truce` : ba ? `${esc(b)} → ${esc(a)} one-way truce` : 'no truce in either plan';
    return `<span class="tx-plan${ab || ba ? ' on' : ''}" title="What the battle plans actually say">${icon('plan', 'What the battle plans actually say')} ${txt}</span>`;
  };
  const used = new Set<DiploReaction>();
  // Each message with an offer gets its own record (a team can send two offers to the same team).
  const dealUsed = new Set<DealRecord>();
  const dealMap = new Map<DiploMessage, DealRecord>();
  for (const m of s.messages) {
    if (!m.deal) continue;
    const r = s.deals.find((d) => !dealUsed.has(d) && d.from === m.from && d.to === m.to && d.offer?.kind === m.deal!.kind) ?? s.deals.find((d) => !dealUsed.has(d) && d.from === m.from && d.to === m.to);
    if (r) { dealUsed.add(r); dealMap.set(m, r); }
  }
  const dealFor = (m: DiploMessage): DealRecord | undefined => dealMap.get(m);
  const isPart = (k: string | undefined) => k === 'trade' || k === 'loan';
  // Order: accepted deals, then declined money deals, then declined part offers (one line), then words only (two lines).
  const rank = (m: DiploMessage) => { const dl = dealFor(m); if (!m.deal) return 3; if (dl?.status === 'accepted') return 0; return isPart(m.deal.kind) ? 2 : 1; };
  const ordered = s.messages.map((m, i) => ({ m, i })).sort((a, b) => rank(a.m) - rank(b.m) || a.i - b.i).map((x) => x.m);
  const reactFor = (m: DiploMessage) => {
    const r = s.reactions.find((x) => x.team === m.to && x.about === m.from && !used.has(x));
    if (r) used.add(r);
    return r;
  };
  let d = 0.3;
  const firstLine = (t: string) => esc(t.split(/(?<=[.!?])\s/)[0] ?? t);
  const msg = (m: DiploMessage) => {
    const deal = dealFor(m);
    const r = reactFor(m);
    const t0 = d;
    const k = rank(m);
    if (k === 2 || k === 3) {
      // compact rows: a declined part offer on one line, a words-only message on two
      d += 0.2;
      const [lbl, cls] = r ? STANCE[r.stance] ?? [r.stance.toUpperCase(), 'meh'] : ['', ''];
      const vnote = deal?.status === 'void' && deal.note ? deal.note.replace(/^void:\s*/i, '') : '';
      const why = vnote ? `<span class="cx-why tx-void" title="${esc(deal!.note!)}">${esc(vnote)}</span>` : r ? `<span class="cx-why" title="${esc(r.comment)}">${firstLine(r.comment)}</span>` : '';
      if (k === 2) {
        const st = deal?.status === 'void' ? 'void' : 'declined';
        return `<details class="tx-line rv" style="--d:${t0.toFixed(2)}s;--tc:${esc(tcolor(m.from))}"><summary>${dealIcon(m.deal!.kind)}<span class="cx-w"><b>${esc(m.from)}</b> offered <b>${esc(m.to)}</b>: ${esc(dealShort(show, { from: m.from, to: m.to, offer: m.deal }).replace(new RegExp('^' + m.from + '\\s'), ''))}</span><b class="stamp st-${st}">${st.toUpperCase()}</b>${why}</summary><p class="tx-text">“${esc(m.text)}”</p></details>`;
      }
      return `<details class="tx-words rv" style="--d:${t0.toFixed(2)}s;--tc:${esc(tcolor(m.from))};--tc2:${esc(tcolor(m.to))}"><summary><span class="cx-a">${icon('speech', 'Promise: words only')}${chip(m.from)}<i class="tx-arrow">▶</i>${chip(m.to)}<q>${esc(m.text)}</q></span><span class="cx-b">${r ? `<b class="rx-st rx-${cls}">${lbl}</b>${why}` : ''}${truceTruth(m.from, m.to)}</span></summary>${r ? reaction(r, 0) : ''}</details>`;
    }
    d += r ? 0.75 : 0.45;
    const voidWhy = deal?.status === 'void' ? String((deal as { note?: string }).note ?? '').replace(/^void:\s*/i, '') : '';
    const status = deal ? `<b class="stamp st-${deal.status}"${voidWhy ? ` title="${esc(voidWhy)}"` : ''}>${deal.status === 'accepted' ? 'ACCEPTED' : deal.status === 'declined' ? 'DECLINED' : 'VOID'}</b>` : '';
    return `<article class="tx rv${k === 1 ? ' tx-dec' : ''}" style="--d:${t0.toFixed(2)}s;--tc:${esc(tcolor(m.from))};--tc2:${esc(tcolor(m.to))}">
      <header><span class="tx-lbl">TRANSMISSION</span>${chip(m.from)}<i class="tx-arrow">▶</i>${chip(m.to)}</header>
      <p class="tx-text">“${esc(m.text)}”</p>
      ${m.deal ? `<div class="tx-deal ${m.deal.kind}">${dealIcon(m.deal.kind)}<span>${esc(dealShort(show, { from: m.from, to: m.to, offer: m.deal }))}</span>${truceTruth(m.from, m.to)}${status}</div>${voidWhy ? `<p class="tx-void">Void: ${esc(voidWhy)}</p>` : ''}` : `<div class="tx-promise">${icon('speech', 'Promise: words only, nothing enforces it')}<span>words only</span>${truceTruth(m.from, m.to)}</div>`}

      ${r ? reaction(r, t0 + 0.4) : ''}
    </article>`;
  };
  const reaction = (r: DiploReaction, at: number) => {
    const [lbl, cls] = STANCE[r.stance] ?? [r.stance.toUpperCase(), 'meh'];
    return `<div class="rx rx-${cls} rv" style="--d:${at.toFixed(2)}s"><span class="rx-lbl">PRIVATE · ${esc(r.team)} on ${esc(r.about)}</span><b class="rx-st">${lbl}</b><span class="rx-c">${esc(r.comment)}</span></div>`;
  };
  const msgs = ordered.map(msg).join('');
  const loose = s.reactions.filter((r) => !used.has(r));
  const looseHtml = loose.length ? section('Other private thoughts', `<div class="rx-list">${loose.map((r) => reaction(r, (d += 0.4))).join('')}</div>`) : '';
  const plan = (p: PlanCard, i: number) => planCard(s.plans ?? [], show, idx, p, i);
  root.innerHTML = `<header class="sc-head slim"><span class="sc-kick">R${s.round} · BATTLE ${s.battle} · DIPLOMACY</span><h1>Intercepted transmissions</h1><p class="sc-sub key-row">${icon('speech')} promise (words only) · ${icon('peace')} truce in a plan (→ one-way, ⇄ mutual) · ${icon('coin')} payment · ${icon('handshake')} pact · ${icon('swap')} trade · ${icon('hourglass')} loan · ${icon('wager')} wager</p></header>
    <div class="dip-grid">
      <div class="dip-tx">${msgs ? `<div class="txs">${msgs}</div>` : '<p class="note">Radio silence: nobody sent a message before this battle.</p>'}${looseHtml}</div>
      ${s.plans?.length ? `<div class="dip-plans"><h2 class="blk-h">Battle plans <small>first true rule wins · click a plan for all rules</small></h2><div class="plans">${s.plans.map(plan).join('')}</div></div>` : ''}
    </div>`;
  root.addEventListener('click', (e) => {
    const tx = (e.target as HTMLElement).closest('.tx');
    if (tx) { tx.classList.toggle('open'); return; }
    const card = (e.target as HTMLElement).closest('.plan');
    if (!card) return;
    const open = card.classList.toggle('open');
    (card.querySelector('.short') as HTMLElement).hidden = open;
    (card.querySelector('.full') as HTMLElement).hidden = !open;
    const btn = card.querySelector('.plan-more') as HTMLElement | null;
    if (btn) btn.textContent = open ? 'show less' : btn.dataset.lbl ?? '';
  });
  // Dwell scales with what there is to read: transmissions, deals and private reactions (the plans are skimmed).
  // Target: pit + diplomacy under ~70 s per battle at 1×, unless there are many deals.
  const hold = clamp(6 + s.messages.length * 3.5 + s.deals.length * 2.5 + s.reactions.length * 1.5, 10, 45 + s.deals.length * 3);
  return { el: root, hold: Math.max(hold, d + 4) };
}

// ───────── battle intro ─────────
function eventSummary(evs: { kind: string; t: number }[]): string {
  const n = new Map<string, number[]>();
  for (const e of evs) { const k = e.kind.replace(/_/g, ' '); n.set(k, [...(n.get(k) ?? []), e.t]); }
  return [...n].map(([k, ts]) => `${esc(k)}${ts.length > 1 ? ` ×${ts.length}` : ` at ${fmtClock(ts[0])}`}`).join(', ');
}
const HAZARD_INFO: Record<string, [string, string]> = {
  pit: ['Pit', 'fall in and you are out'],
  flame_vent: ['Flame vent', 'fires in bursts; burns'],
  crusher: ['Crusher', 'slams down on a timer; flashes first'],
  saw_slot: ['Floor saw', 'pops up on a timer; cuts from below'],
  shock_plate: ['Shock plate', 'electrified on a timer'],
  turntable: ['Turntable', 'spins whatever sits on it'],
  conveyor: ['Conveyor', 'drags bots along'],
  oil_patch: ['Oil', 'no grip'],
  magnet: ['Magnet', 'slows heavy bots'],
  repair_pad: ['Repair pad', 'slowly heals a bot that sits still'],
  spike_wall: ['Spike wall', 'hurts on contact'],
};

function battleIntro(s: Extract<Scene, { type: 'battle_intro' }>, show: Show, idx: number): SceneView {
  const root = el('section', 'scene sc-bintro');
  const rule = councilRuleAt(show, idx);
  const a = s.arena;
  const v = venueByKey(a.theme);
  const counts = new Map<string, number>();
  for (const h of a.hazards ?? []) counts.set(h.kind, (counts.get(h.kind) ?? 0) + 1);
  const key = hazardKey(a);
  const hz = key.map((k, i) => { const n = counts.get(k) ?? 1, info = HAZARD_INFO[k]; return `<li><i class="hz-n">${i + 1}</i><b>${esc(info?.[0] ?? k.replace(/_/g, ' '))}${n > 1 ? ` ×${n}` : ''}</b><span>${esc(info?.[1] ?? '')}</span></li>`; }).join('');
  root.innerHTML = `${head(`R${s.round} · BATTLE ${s.battle}`, a.name, v ? esc(v.name) : '')}
    <div class="bi-grid"><div class="bi-map"><canvas></canvas></div>
    <div class="bi-side">
      <dl class="facts">${rule ? `<dt>${icon('ballot')} Council</dt><dd>${esc(rule)}</dd>` : ''}<dt>Floor</dt><dd>${a.width} × ${a.height} m</dd><dt>Time limit</dt><dd>${fmtClock(a.timeLimit)}</dd><dt>Ring closes</dt><dd>${fmtClock(a.suddenDeath.start)} → ${fmtClock(a.suddenDeath.end)}</dd>${a.mods && a.mods.grip !== 1 ? `<dt>Grip</dt><dd>×${a.mods.grip}</dd>` : ''}${a.events?.length ? `<dt>Arena events</dt><dd>${eventSummary(a.events)}</dd>` : ''}</dl>
      ${hz ? `<div class="sub-h">Hazards on the map</div><ul class="hz hz-key">${hz}</ul>` : ''}
      <div class="sub-h">Lineup <small>condition coming in</small></div>
      <ul class="lineup">${s.lineup.map((l, i) => `<li class="rv" style="--tc:${esc(tcolor(l.team))};--d:${(0.4 + i * 0.15).toFixed(2)}s">${chip(l.team)}<span class="nm">${esc(l.bot)}${(() => { const b = boostFor(show, s.round, s.battle, l.team); return b ? ` <i class="li-boost" title="${esc(`${b.name}: ${b.text} (this battle only)`)}">${icon('boost', `${b.name}: ${b.text}`)}</i>` : ''; })()}</span><span class="hb"><i style="width:${pct(l.health)}"></i></span><em>${pct(l.health)}</em></li>`).join('')}</ul>
      <div class="sub-h">Reading the battle</div>
      <ul class="bi-read"><li><b>Bars</b> hull (green), energy (blue), heat (orange); squares are parts: dim = damaged, crossed = lost</li><li><b>≥ 4.2</b> points banked so far, counting the worst place still possible</li><li><b>⇄ KOR</b> mutual truce · <b>→ KOR</b> one-way truce: the plan refuses to attack KOR</li></ul>
    </div></div>`;
  const canvas = root.querySelector('canvas') as HTMLCanvasElement;
  const draw = () => renderArenaPreview(canvas, a, v ?? { floor: '#23272e', line: '#f5b301', glow: '#ff8a1f' }, s.lineup.map((l) => ({ color: tcolor(l.team), label: l.team })), true);
  requestAnimationFrame(draw);
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => draw()) : null;
  ro?.observe(canvas.parentElement!);
  return { el: root, hold: 16, destroy: () => ro?.disconnect() };
}

// ───────── battle ─────────
/** Deal tolerance / minBots from `Show.meta.deals` when the season records them; else the live tracker's defaults. */
function dealRulesOf(show: Show): { tolerance: number; minBots: number } | undefined {
  const d = (show.meta as { deals?: { tolerance?: unknown; minBots?: unknown } } | undefined)?.deals;
  return d && typeof d.tolerance === 'number' && typeof d.minBots === 'number' ? { tolerance: d.tolerance, minBots: d.minBots } : undefined;
}

/** Deals in force for a battle: accepted in its diplomacy scene, with settled copies from its results scene when present. */
function dealsFor(show: Show, round: number, battle: number): DealRecord[] {
  const dip = show.scenes.find((x): x is Extract<Scene, { type: 'diplomacy' }> => x.type === 'diplomacy' && x.round === round && x.battle === battle);
  const res = show.scenes.find((x): x is Extract<Scene, { type: 'battle_results' }> => x.type === 'battle_results' && x.round === round && x.battle === battle);
  const settled = new Map((res?.deals ?? []).map((d) => [d.id, d]));
  return (dip?.deals ?? []).filter((d) => d.status === 'accepted').map((d) => settled.get(d.id) ?? d);
}
/** Standings as they stood before scene idx (latest scene that carries them). */
function standingsBefore(show: Show, idx: number): StandingRow[] | undefined {
  for (let j = idx - 1; j >= 0; j--) {
    const x = show.scenes[j];
    if ((x.type === 'battle_results' || x.type === 'round_intro' || x.type === 'round_results' || x.type === 'season_intro') && 'standings' in x && x.standings?.length) return x.standings;
  }
  return undefined;
}
/** Bounty targets for a battle: the standings leader(s) and runner(s)-up, once anybody has scored. */
function bountyTargets(rows: StandingRow[] | undefined): { team: TeamId; label: string }[] {
  if (!rows?.length || rows.every((r) => r.score === 0)) return [];
  return rows.filter((r) => r.rank <= 2).map((r) => ({ team: r.team, label: r.rank === 1 ? 'led the season' : 'was second in the season' }));
}
function multiplierFor(show: Show, round: number): number {
  const ri = show.scenes.find((x): x is Extract<Scene, { type: 'round_intro' }> => x.type === 'round_intro' && x.round === round);
  return ri?.multiplier ?? 1;
}
const country = (t: TeamId) => team(t).country;
const fmtP = (v: number) => (Math.round(v * 10) / 10).toFixed(1);
const nWord = (n: number) => ['no', 'one', 'two', 'three', 'four', 'five', 'six'][n] ?? String(n);

/** One plain sentence: who won the battle and what decided it, from the numbers. */
export function battleWhy(r: BattleResult): string {
  const W = r.placements[0], second = r.placements[1];
  if (!W) return '';
  const el2 = r.eliminations.find((e) => e.team === second);
  const survivors = r.eliminations.filter((e) => e.cause === 'survived').length;
  let how: string;
  if (survivors > 1) how = `outlasted the field and led on hull when the clock ran out`;
  else if (el2 && el2.by === W) how = `finished ${country(second)} at ${fmtClock(el2.t)}`;
  else if (el2) how = `was the last bot standing after ${country(second)} ${el2.cause === 'pit' ? 'fell in the pit' : el2.cause === 'countout' ? 'was counted out' : el2.cause === 'sudden_death' ? 'was caught by the ring' : 'went down'} at ${fmtClock(el2.t)}`;
  else how = 'was the last bot standing';
  const p = r.points[W];
  const kos = r.eliminations.filter((e) => e.by === W && e.cause !== 'survived').length;
  const parts: string[] = [];
  if (p) {
    if (p.placement) parts.push(`${fmtP(p.placement)} for 1st place`);
    if (p.kills) parts.push(`${fmtP(p.kills)} for ${nWord(kos)} knockout${kos === 1 ? '' : 's'}`);
    if (p.bounty) parts.push(`${fmtP(p.bounty)} bounty`);
    if (p.first) parts.push(`${fmtP(p.first)} for the first knockout`);
    const opening = (p as unknown as { opening?: number }).opening;
    if (opening) parts.push(`${fmtP(opening)} at the opening bell`);
    if (p.damage >= 1) parts.push(`${fmtP(p.damage)} for damage`);
  }
  let out = `${country(W)} won: it ${how}${p ? `, and took ${fmtP(p.total)} points (${parts.join(', ')})` : ''}.`;
  const top = [...r.placements].sort((a, b) => (r.points[b]?.total ?? 0) - (r.points[a]?.total ?? 0))[0];
  if (top && top !== W && (r.points[top]?.total ?? 0) > (p?.total ?? 0)) {
    const q = r.points[top]!;
    const big = (['kills', 'damage', 'bounty', 'placement'] as const).reduce((a, b) => (q[b] > q[a] ? b : a));
    out += ` ${country(top)} scored more (${fmtP(q.total)}), mostly from ${big === 'kills' ? 'knockouts' : big === 'damage' ? 'damage dealt' : big === 'bounty' ? 'the bounty' : 'placement'}.`;
  }
  return out;
}

/** One plain sentence on what won the season. */
function finaleWhy(s: Extract<Scene, { type: 'season_finale' }>, show: Show): string {
  const [c, r2] = s.standings;
  if (!c || !r2) return '';
  const margin = c.score - r2.score;
  const results = show.scenes.filter((x): x is Extract<Scene, { type: 'battle_results' }> => x.type === 'battle_results');
  const lastI = results.length - 1;
  const where = (i: number) => (i === lastI ? 'in the last battle' : `in Round ${results[i].round} · Battle ${results[i].battle}`);
  const lead = `${country(c.team)} took the title by ${fmtP(margin)} point${Math.abs(margin - 1) < 0.05 ? '' : 's'}`;
  if (margin <= 0.05) return `${country(c.team)} and ${country(r2.team)} finished level; ${country(c.team)} won the tie-break.`;
  // a bounty worth more than the margin is the cleanest story; latest first
  for (let i = lastI; i >= 0; i--) {
    const res = results[i].result, p = res.points[c.team];
    if (!p || p.bounty <= margin) continue;
    const victims = res.eliminations.filter((e) => e.by === c.team && e.cause !== 'survived').map((e) => e.team);
    const before = bountyTargets(standingsBefore(show, show.scenes.indexOf(results[i])));
    const v = victims.find((t) => before.some((b) => b.team === t));
    const role = v ? (before.find((b) => b.team === v)!.label === 'led the season' ? 'the leader' : 'the runner-up') : '';
    return `${lead}, and finishing ${v ? `${role} ${country(v)}` : 'a front-runner'} for the bounty ${where(i)} was worth more than that.`;
  }
  // otherwise the battle with the biggest swing between the top two
  let best = -1, bestD = -Infinity;
  results.forEach((x, i) => { const d = (x.result.points[c.team]?.total ?? 0) - (x.result.points[r2.team]?.total ?? 0); if (d > bestD) { bestD = d; best = i; } });
  if (best >= 0 && bestD > margin) {
    const x = results[best], won = x.result.placements[0] === c.team;
    return `${lead}; the swing came ${where(best)}, where ${won ? 'winning' : 'finishing ahead of ' + country(r2.team)} gave ${country(c.team)} ${fmtP(bestD)} more than ${country(r2.team)}.`;
  }
  return `${lead}, built on ${c.wins} win${c.wins === 1 ? '' : 's'} and ${c.kills} knockout${c.kills === 1 ? '' : 's'} against ${country(r2.team)}'s ${r2.wins} and ${r2.kills}.`;
}

/** League-council overrides in words ("Hazards ×1.5 · Ring at 0:50"). */
export function councilWords(c: Record<string, unknown> | undefined | null): string {
  if (!c) return '';
  const n = (k: string) => (typeof c[k] === 'number' ? (c[k] as number) : undefined);
  const out: string[] = [];
  if (n('hazardScale') !== undefined && n('hazardScale') !== 1) out.push(`Hazards ×${n('hazardScale')}`);
  if (n('suddenDeathStart') !== undefined) out.push(`Ring from ${fmtClock(n('suddenDeathStart')!)}`);
  if (n('firstBlood') !== undefined && n('firstBlood') !== 2) out.push(`First KO +${n('firstBlood')}`);
  if (n('leaderBounty') !== undefined && n('leaderBounty') !== 1) out.push(`Leader bounty ×${n('leaderBounty')}`);
  if (n('plateWear') !== undefined && n('plateWear') !== 1) out.push(`Plate wear ×${n('plateWear')}`);
  if (n('passiveGrace') !== undefined && n('passiveGrace') !== 15) out.push(`Camping clock ${n('passiveGrace')} s`);
  return out.join(' · ');
}
/** The council rule in force for the battle at scene idx: the battle intro's motion, else the result's overrides. */
function councilRuleAt(show: Show, idx: number): string | undefined {
  const sc = show.scenes[idx] as { round?: number; battle?: number };
  const bi = show.scenes.find((x): x is Extract<Scene, { type: 'battle_intro' }> => x.type === 'battle_intro' && x.round === sc.round && x.battle === sc.battle);
  if (bi?.rule) return bi.rule.title;
  const res = show.scenes.find((x): x is Extract<Scene, { type: 'battle_results' }> => x.type === 'battle_results' && x.round === sc.round && x.battle === sc.battle);
  return councilWords((res?.result as unknown as { council?: Record<string, unknown> } | undefined)?.council) || undefined;
}
/** Council motions (round intro) or the counted vote (workshop). */
function councilBlock(scene: Scene, show: Show): string {
  const mcard = (k: 'A' | 'B', m: CouncilMotion, win?: boolean, n?: number) => `<div class="motion${win === undefined ? '' : win ? ' won' : ' lost'}"><b class="mk">${k}</b><div><b>${esc(m.title)}</b><p>${esc(m.text)}</p></div>${n !== undefined ? `<span class="tally">${n}</span>` : ''}</div>`;
  if (scene.type === 'round_intro' && scene.council) {
    const c = scene.council;
    return section(`League council · vote for round ${c.forRound}`, `<div class="council">${icon('ballot')}${mcard('A', c.motions.A)}${mcard('B', c.motions.B)}</div>`);
  }
  if (scene.type === 'workshop' && scene.council) {
    const v = scene.council;
    const who = (k: 'A' | 'B') => (Object.entries(v.votes) as [TeamId, 'A' | 'B'][]).filter(([, x]) => x === k).map(([t]) => `<i style="--tc:${esc(tcolor(t))}">${esc(t)}</i>`).join('');
    const how = v.how === 'tiebreak' ? `tie broken by ${esc(v.tieBreaker ?? '')}` : v.how === 'default' ? 'nobody voted' : 'majority';
    const bought = v.deals?.filter((d) => d.status === 'accepted').length ? `<ul class="deals compact">${v.deals.filter((d) => d.status === 'accepted').map((d, i) => settlement(show, d, i, 0.4)).join('')}</ul>` : '';
    return section(`League council · round ${v.round} rule`, `<div class="council vote">${mcard('A', v.motions.A, v.result === 'A', v.tally.A)}<span class="votes">${who('A')}</span>${mcard('B', v.motions.B, v.result === 'B', v.tally.B)}<span class="votes">${who('B')}</span></div><p class="cv-how">${icon('ballot')} Motion ${v.result} passes · ${how}</p>${bought}`);
  }
  return '';
}

function battleScene(s: Extract<Scene, { type: 'battle' }>, ctx: SceneCtx, idx: number): SceneView {
  const root = el('section', 'scene scene-battle', '<div class="loading">Loading replay…</div>');
  let view: BattleView | null = null;
  let playing = false;
  let speed = 1;
  let dead = false;
  ctx.replay(s.replay).then(
    (rep) => {
      if (dead) return;
      root.innerHTML = '';
      const venue = venueByKey(rep.arena?.theme);
      const dip = ctx.show.scenes.find((x): x is Extract<Scene, { type: 'diplomacy' }> => x.type === 'diplomacy' && x.round === s.round && x.battle === s.battle);
      const resScene = ctx.show.scenes.find((x) => x.type === 'battle_results' && x.round === s.round && x.battle === s.battle);
      const truces = (dip?.plans ?? []).flatMap((p) => (p.truces ?? []).map((b) => ({ a: p.team, b })));
      // "Play battle" plays this battle only (no onPlayRequest): show-wide autoplay stays as the viewer left it
      view = new BattleView(root, rep, {
        palette: venue ?? null, onEnd: () => ctx.ended(), deals: dealsFor(ctx.show, s.round, s.battle), dealRules: dealRulesOf(ctx.show),
        truces, bounty: bountyTargets(standingsBefore(ctx.show, idx)), why: rep.result ? battleWhy(rep.result) : undefined,
        calls: (resScene as { calls?: { t: number; text: string }[] } | undefined)?.calls, rule: councilRuleAt(ctx.show, idx),
      });
      view.setSpeed(speed);
      if (playing) view.play();
    },
    (err) => {
      if (dead) return;
      root.innerHTML = `<div class="loading err">Replay unavailable: ${esc((err as Error).message)}</div>`;
      console.error(err);
      if (playing) ctx.ended();
    },
  );
  return {
    el: root,
    media: true,
    progress: () => (view ? view.t / view.duration : 0),
    setPlaying(on) { playing = on; if (view) { if (on) view.play(); else view.pause(); } },
    setSpeed(n) { speed = n; view?.setSpeed(n); },
    destroy() { dead = true; view?.destroy(); },
  };
}

// ───────── battle results ─────────
const FATE: Record<string, string> = { ko: 'Knocked out', pit: 'Fell in a pit', countout: 'Counted out', sudden_death: 'Caught by the ring', survived: 'Survived' };

/** Icon per deal kind (payment, pact, and the newer trade / loan kinds, read by name). */
export function dealIcon(kind: string, broken = false): string {
  if (kind === 'pact') return icon(broken ? 'broken' : 'handshake');
  if (kind === 'trade') return icon('swap');
  if (kind === 'loan') return icon('hourglass');
  if (kind === 'wager') return icon('wager');
  return icon('coin');
}
/** Short words for a deal (any kind): who, what, for what. */
export function dealShort(show: Show | null, d: { from: TeamId; to: TeamId; offer: DealOffer | null | undefined }): string {
  const o = d.offer as (DealOffer & Record<string, unknown>) | null | undefined;
  if (!o) return '';
  const pn = (id: unknown) => (typeof id === 'string' ? (show ? partName(show, id) : id) : '');
  const amt = typeof o.amount === 'number' && o.amount ? cr(o.amount) : '';
  if (o.kind === 'pact') return `${d.from} ⇄ ${d.to} pact · ${amt} bond each`;
  if ((o.kind as string) === 'wager') return `${d.from} and ${d.to}: ${amt} on who ${(o as { on?: string }).on === 'damage' ? 'deals more damage' : 'outlasts whom'}`;
  if ((o.kind as string) === 'trade') {
    const names = (v: unknown) => (Array.isArray(v) ? v.map(pn).join(' + ') : pn(v));
    const give = names(o.give), get = names(o.want);
    const payer = (o as { payer?: string }).payer === 'recipient' ? d.to : d.from;
    if (give && !get) return amt && payer === d.to ? `${d.from} sells ${give} to ${d.to} · ${amt}` : `${d.from} gives ${give} to ${d.to}${amt ? ` + ${amt}` : ''}`;
    if (get && !give) return amt && payer === d.from ? `${d.from} buys ${get} from ${d.to} · ${amt}` : `${d.from} asks ${d.to} for ${get}${amt ? ` · ${d.to} adds ${amt}` : ''}`;
    return `${d.from} swaps ${give || 'parts'} for ${d.to}'s ${get || 'parts'}${amt ? ` · ${payer} adds ${amt}` : ''}`;
  }
  if ((o.kind as string) === 'loan') {
    const borrow = (o as { borrow?: boolean }).borrow === true;
    const lender = borrow ? d.to : d.from, taker = borrow ? d.from : d.to;
    return `${lender} lends ${pn(o.part) || 'a part'} to ${taker} for a battle${amt ? ` · ${amt} fee` : ''}`;
  }
  const c = o.condition;
  const what = !c ? '' : c.type === 'spare' ? `to spare ${d.from}` : c.type === 'damage' ? `for ${c.min}+ dmg on ${c.target}` : c.type === 'kill' ? `to finish ${c.target}` : c.type === 'vote' ? `to vote for motion ${c.motion}` : '';
  return `${d.from} pays ${d.to} ${amt} ${what}`.trim();
}
/** League match on a deal (`match`, read by name): number of credits or {amount}. */
function matchOf(d: DealRecord): number {
  const m = (d as unknown as { match?: number | { amount?: number } }).match;
  return typeof m === 'number' ? m : m?.amount ?? 0;
}

function settlement(show: Show, d: DealRecord, i: number, base: number): string {
  const oc = d.outcome ?? d.status;
  const ok = oc === 'paid' || oc === 'honored', bad = oc === 'broken';
  const lbl: Record<string, string> = { paid: 'PAID', refunded: 'NO PAY', honored: 'KEPT', broken: 'BROKEN', declined: 'DECLINED', void: 'VOID', accepted: 'PENDING' };
  if ((d.offer.kind as string) === 'trade' || (d.offer.kind as string) === 'loan') { lbl.paid = 'DONE'; lbl.refunded = 'CALLED OFF'; }
  if ((d.offer.kind as string) === 'wager') { lbl.paid = d.transfer ? `${d.transfer.to} WON` : 'WON'; lbl.refunded = 'PUSH'; }
  const aimed = d.offer.kind === 'pact' && oc === 'broken' && /aimed/i.test(d.note ?? '') ? `<small class="dl-note">${esc(d.note!)}</small>`
    : oc === 'void' && d.note ? `<small class="dl-note void">${esc(d.note.replace(/^void:\s*/i, 'Void: '))}</small>` : '';
  const money = d.transfer ? `<span class="xfer">${chip(d.transfer.from)}<i>${cr(d.transfer.amount)}▸</i>${chip(d.transfer.to)}</span>` : '';
  const m = matchOf(d);
  const tags = `${m ? `<span class="lg-tag" title="League match: the league adds this to the payment">${icon('league')}+${cr(m)} league</span>` : ''}${d.fine ? `<span class="fine" title="League fine on a broken pact">−${cr(d.fine)} fine</span>` : ''}`;
  return `<li class="deal oc-${oc} ${ok ? 'good ' : bad ? 'bad ' : ''}${rv(i, 0.2, base)}" title="${esc(d.note ?? '')}">${dealIcon(d.offer.kind, bad)}<span class="dw">${esc(dealShort(show, d))}</span><b class="stamp">${lbl[oc] ?? oc.toUpperCase()}</b>${money}${tags}${aimed}</li>`;
}

/** First knockout: `result.firstBlood` when the season records it, else the earliest credited knockout. */
function firstBloodOf(r: BattleResult): TeamId | null {
  if (r.firstBlood !== undefined) return r.firstBlood ?? null;
  const ko = [...r.eliminations].filter((e) => e.by && e.cause !== 'survived').sort((a, b) => a.t - b.t)[0];
  return ko?.by ?? null;
}

function battleResults(s: Extract<Scene, { type: 'battle_results' }>, show: Show, idx: number): SceneView {
  const root = el('section', 'scene sc-bres');
  const r: BattleResult = s.result;
  const elim = new Map(r.eliminations.map((e) => [e.team, e]));
  const teams = r.placements; // winner first = lasted longest first
  const first = firstBloodOf(r);
  const dealt = (t: TeamId) => r.stats?.[t]?.damageDealt ?? Object.values(r.damage?.[t] ?? {}).reduce((a, b) => a + (b as number), 0);
  const maxD = Math.max(1, ...teams.map(dealt));
  const kos = (t: TeamId) => r.eliminations.filter((e) => e.by === t && e.cause !== 'survived').length;
  const mult = multiplierFor(show, s.round);
  const multTxt = mult !== 1 ? `×${mult.toFixed(2).replace(/0$/, '')}` : '';
  const topScorer = [...teams].sort((a, b) => (r.points[b]?.total ?? 0) - (r.points[a]?.total ?? 0))[0];
  const rows = teams.map((t, i) => {
    const e = elim.get(t), p = r.points[t];
    const out = e && e.cause !== 'survived';
    const fate = !out ? icon('trophy', i === 0 ? 'Winner' : 'Survived to the end') : e!.cause === 'pit' ? icon('pit', `Fell in a pit at ${fmtClock(e!.t)}`) : icon('out', `Knocked out${e!.by ? ` by ${e!.by}` : ''} at ${fmtClock(e!.t)}`);
    const k = kos(t);
    const brk = p ? [['trophy', p.placement, 'Placement'], ['skull', p.kills, 'Knockouts'], ['dmg', p.damage, 'Damage share'], ['target', p.bounty, 'Bounty'], ['knife', p.first ?? 0, 'First knockout'], ['bell', (p as unknown as { opening?: number }).opening ?? 0, 'Opening bell']].filter(([, v]) => (v as number) > 0.04).map(([ic, v, w]) => `<span title="${w}">${icon(ic as string, w as string)}${fmtPts(v as number)}</span>`).join('') : '';
    return `<li class="rr${i === 0 ? ' win' : ''} rv" style="--tc:${esc(tcolor(t))};--d:${(0.2 + (teams.length - 1 - i) * 0.2).toFixed(2)}s" tabindex="0">
      <span class="rr-rk">${i + 1}</span><span class="rr-tm">${flagSvg(t)}<b>${esc(t)}</b></span>
      <span class="rr-fate">${fate}<small>${out ? fmtClock(e!.t) : fmtClock(r.duration)}</small></span>
      <span class="rr-bar" title="Damage dealt: ${Math.round(dealt(t))}"><i style="width:${pct(dealt(t) / maxD)}"></i><em>${Math.round(dealt(t))}</em></span>
      <span class="rr-ko">${k ? `${icon('skull')}<b>${k}</b>` : ''}${first === t ? icon('knife', 'First knockout of the battle', 'knife') : ''}</span>
      <b class="rr-pts">${t === topScorer && i > 0 ? `<i class="rr-top" title="Most points this battle">${icon('star', 'Most points this battle')}</i>` : ''}${fmtPts(p?.total ?? 0)}</b>
      <span class="rr-brk">${brk}</span>
    </li>`;
  }).join('');
  const chart = `<div class="rchart"><div class="rr-cap"><b>Finish order</b> · last bot standing on top${multTxt ? ` · <span class="mult-note">round ${s.round} counts <i class="mult">${multTxt}</i></span>` : ''}</div><div class="rr-head"><span></span><span></span><span title="Out at / time survived">${icon('clock')}</span><span title="Damage dealt">${icon('dmg')} damage</span><span title="Knockouts">${icon('skull')}</span><span class="r" title="Points earned in this battle${multTxt ? ` (already ${multTxt})` : ''}">pts</span></div><ol class="rrows">${rows}</ol><p class="rr-tip">Tap a row for the points breakdown</p></div>`;
  const why = battleWhy(r);
  const commLines = (s.commentary ?? []).map((c) => c.trim()).filter(Boolean);
  const booth = commLines.length ? `<div class="booth clamp rv" style="--d:.5s">${icon('mic', 'From the booth')}<div class="booth-txt">${commLines.map((c) => `<p>${esc(c)}</p>`).join('')}</div><button type="button" class="booth-more">more</button></div>` : '';
  const clauses = (s.clauses ?? []).filter((c) => c && c.team);
  const clauseHtml = clauses.length ? `<ul class="clauses">${clauses.map((c) => `<li title="${esc(c.desc)}">${icon('tag', 'Sponsor bonus')}${chip(c.team)}<span>${esc(c.desc)}</span><b class="pos">+${cr(c.bonus)}</b></li>`).join('')}</ul>` : '';
  // void deals (e.g. the cap of two contracts per target) may only be recorded in the diplomacy scene: list them too
  const dip = show.scenes.find((x): x is Extract<Scene, { type: 'diplomacy' }> => x.type === 'diplomacy' && x.round === s.round && x.battle === s.battle);
  const voids = (dip?.deals ?? []).filter((d) => d.status === 'void' && !(s.deals ?? []).some((x) => x.id === d.id));
  const shown = [...(s.deals ?? []).filter((d) => d.status === 'accepted' || d.status === 'void'), ...voids];
  const deals = shown.length ? `<ul class="deals compact">${shown.map((d, i) => settlement(show, d, i, 1.6)).join('')}</ul>` : '';
  // a pair with a bonded pact is told by its settlement row above; the plan-level truce row would repeat it with the older any-hit rule
  const bonded = new Set((s.deals ?? []).filter((d) => d.status === 'accepted' && d.offer.kind === 'pact').flatMap((d) => [`${d.from}|${d.to}`, `${d.to}|${d.from}`]));
  const truceRows = (r.pacts ?? []).filter((p) => !bonded.has(`${p.a}|${p.b}`));
  const pacts = truceRows.length ? `<ul class="pacts compact">${truceRows.map((p) => {
    const bad = p.outcome === 'betrayed' || p.outcome === 'exploited';
    const words = p.outcome === 'betrayed' ? `${esc(p.by ?? p.a)} hit ${esc(p.by === p.b ? p.a : p.b)}` : p.outcome === 'exploited' ? `${esc(p.b)} hit ${esc(p.a)}` : p.outcome === 'expired' ? 'a plan ended it' : 'kept';
    return `<li class="pc-${p.outcome}">${icon(bad ? 'broken' : 'peace', bad ? 'Truce broken' : 'Truce')}${chip(p.a)}<i>${p.kind === 'mutual' ? '⇄' : '→'}</i>${chip(p.b)}<span>${words}${p.t !== undefined ? ` · ${fmtClock(p.t)}` : ''}</span></li>`;
  }).join('')}</ul>` : '';
  const prev = [...show.scenes.slice(0, idx)].reverse().find((x): x is Extract<Scene, { type: 'battle_results' | 'round_intro' | 'round_results' }> => x.type === 'battle_results' || x.type === 'round_intro' || x.type === 'round_results');
  const awards = s.awards?.length ? `<div class="awards">${s.awards.map((a) => `<div class="award" style="--tc:${esc(tcolor(a.team))}"><span>${esc(a.title)}</span>${chip(a.team)}<em>${esc(a.text)}</em></div>`).join('')}</div>` : '';
  const more = `<details class="more-blk"><summary>Awards &amp; season standings</summary>${awards}${s.standings?.length ? standingsTable(s.standings, { compact: true, prev: prev && 'standings' in prev ? prev.standings : undefined }) : ''}</details>`;
  const topNote = topScorer && topScorer !== teams[0] ? ` · ${icon('star', 'Most points this battle')} ${esc(topScorer)} scored most (${fmtPts(r.points[topScorer]?.total ?? 0)})` : '';
  root.innerHTML = `${head(`R${s.round} · B${s.battle}`, `${team(teams[0]).country} wins`, `${icon('trophy', 'Winner = last bot standing')} last bot standing · ${esc(botName(show, s.round, s.battle, teams[0]))} · ${fmtClock(r.duration)}${topNote}`)}
    ${why ? `<p class="why rv" style="--d:.3s">${esc(why)}</p>` : ''}
    <div class="res2">
      <div>${chart}</div>
      <div class="res2-side">${booth}${clauseHtml}${deals}${pacts}${more}</div>
    </div>`;
  root.querySelectorAll('.rr').forEach((li) => li.addEventListener('click', () => li.classList.toggle('open')));
  root.querySelector('.booth-more')?.addEventListener('click', (e) => {
    const b = root.querySelector('.booth')!;
    const open = b.classList.toggle('clamp') === false;
    (e.target as HTMLElement).textContent = open ? 'less' : 'more';
  });
  return { el: root, extraHold: 2 + commLines.length * 2 };
}

// ───────── round results ─────────
function roundResults(s: Extract<Scene, { type: 'round_results' }>, show: Show, idx: number): SceneView {
  const root = el('section', 'scene sc-rres');
  const teams = [...s.standings].map((x) => x.team);
  const byScore = Object.entries(s.scores ?? {}).sort((a, b) => b[1] - a[1]) as [TeamId, number][];
  const maxS = Math.max(1, ...byScore.map(([, v]) => v));
  const bars = `<ul class="hbars">${byScore.map(([t, v], i) => `<li class="rv" style="--tc:${esc(tcolor(t))};--d:${(0.2 + i * 0.15).toFixed(2)}s">${chip(t)}${brainBadge(t)}<span class="bar"><i style="width:${pct(v / maxS)}"></i></span><b>${fmtPts(v)}</b></li>`).join('')}</ul>`;
  const anyBoost = Object.values(s.payouts ?? {}).some((p) => (p as RoundPayout | undefined)?.boosts);
  const pay = (p: RoundPayout | undefined) => p ? `<td class="r">${cr(p.prize)}</td><td class="r stp">${cr(p.stipend)}</td><td class="r">${p.bonus ? `+${cr(p.bonus)}` : '—'}</td><td class="r">${p.upkeep ? `−${cr(p.upkeep)}` : '—'}</td>${anyBoost ? `<td class="r">${p.boosts ? `−${cr(p.boosts)}` : '—'}</td>` : ''}<td class="r ${p.deals > 0 ? 'pos' : p.deals < 0 ? 'neg' : ''}">${p.deals ? `${p.deals > 0 ? '+' : '−'}${cr(Math.abs(p.deals))}` : '—'}</td><td class="r b">${cr(p.total)}</td>` : '<td colspan="${anyBoost ? 7 : 6}"></td>';
  const payouts = `<table class="tbl payouts"><thead><tr><th>Team</th><th class="r">Prize</th><th class="r stp">Stipend</th><th class="r">Bonus</th><th class="r">Upkeep</th>${anyBoost ? `<th class="r" title="Pit boosts bought this round (one battle each)">${icon('boost', 'Pit boosts')}<span class="bh-w"> Boosts</span></th>` : ''}<th class="r">Deals</th><th class="r">Total</th></tr></thead><tbody>${teams.map((t) => `<tr style="--tc:${esc(tcolor(t))}"><td>${chip(t)}</td>${pay(s.payouts?.[t])}</tr>`).join('')}</tbody></table>`;
  const prev = [...show.scenes.slice(0, idx)].reverse().find((x) => x.type === 'round_intro') as Extract<Scene, { type: 'round_intro' }> | undefined;
  const ch = s.challenge ? section('Sponsor challenge', `<div class="challenge"><b>${esc(s.challenge.title)}</b><p>${esc(s.challenge.desc)}</p>${s.challenge.winner ? `<div class="winner">${chip(s.challenge.winner, { name: true })} <span class="bonus">+${cr(s.challenge.bonus)}</span></div>` : '<p class="note">Nobody claimed it.</p>'}</div>`) : '';
  const ce = (s as unknown as { councilEffect?: { title?: string; text?: string } }).councilEffect;
  root.innerHTML = `${head(`ROUND ${s.round} · RESULTS`, `Round ${s.round} in the books`, '')}
    ${ce && (ce.title || ce.text) ? `<p class="council-effect rv" style="--d:.3s">${icon('ballot', 'Council rule this round')}${ce.title ? `<b>${esc(ce.title)}</b>` : ''}<span>${esc(ce.title && (ce.text ?? '').toLowerCase().startsWith(`${ce.title.toLowerCase()}:`) ? (ce.text ?? '').slice(ce.title.length + 1).trim().replace(/^./, (c) => c.toUpperCase()) : ce.text ?? '')}</span></p>` : ''}
    <div class="res-grid">
      <div>${section('Round points', bars)}${section('Payouts', payouts)}${ch}</div>
      <div>${section('Standings over time', standingsChart(s.standings, { battlesPerRound: show.meta?.battlesPerRound }))}${section('Season standings', standingsTable(s.standings, { funds: true, prev: prev?.standings }))}</div>
    </div>`;
  return { el: root, extraHold: 2 };
}

// ───────── finale ─────────
/** A team's season evolution: every distinct bot it fielded, oldest first. */
function evolution(show: Show, t: TeamId): string {
  const lin = lineage(show, show.scenes.length - 1, t);
  if (!lin.length) return '';
  return `<div class="lineage evo">${lin.map((l, i) => `${i ? '<i class="lin-arrow">›</i>' : ''}<figure class="${i === lin.length - 1 ? 'cur' : ''}">${blueprintSvg(l.build, { color: tcolor(t), fresh: l.fresh })}<figcaption>${esc(l.label)}</figcaption></figure>`).join('')}</div>`;
}

function finale(s: Extract<Scene, { type: 'season_finale' }>, show: Show): SceneView {
  const root = el('section', 'scene sc-finale');
  const champ = s.standings[0];
  const t = champ ? team(champ.team) : null;
  const why = finaleWhy(s, show);
  root.innerHTML = `
    ${t ? `<div class="champ" style="--tc:${esc(t.color)};--ta:${esc(t.accent)}"><div class="champ-flag">${flagSvg(t.id)}</div><div><span class="sc-kick">SEASON CHAMPION</span><h1>${esc(t.teamName)} ${brainBadge(t.id)}</h1><p>${fmtPts(champ.score)} points · ${champ.wins} win${champ.wins === 1 ? '' : 's'} · ${champ.kills} knockout${champ.kills === 1 ? '' : 's'} · ${cr(champ.funds)} in the bank</p>${why ? `<p class="why">${esc(why)}</p>` : ''}</div></div>` : ''}
    <div class="res-grid">
      <div>${section('Final standings', standingsTable(s.standings, { funds: true, show }))}${section('Season awards', `<div class="awards">${s.awards.map((a, i) => `<div class="award rv" style="--tc:${esc(tcolor(a.team))};--d:${(0.8 + i * 0.3).toFixed(2)}s"><span>${esc(a.title)}</span>${chip(a.team)}<em>${esc(a.text)}</em></div>`).join('')}</div>`)}</div>
      <div>${section('The season in one chart', standingsChart(s.standings, { battlesPerRound: show.meta?.battlesPerRound }))}</div>
    </div>
    ${s.reflections?.length ? section('Team principals look back', `<div class="refl">${s.reflections.map((r, i) => `<article class="refl-card rv" style="--tc:${esc(tcolor(r.team))};--d:${(1.5 + i * 0.4).toFixed(2)}s"><header>${chip(r.team, { name: true })}<span>${ordinal(s.standings.find((x) => x.team === r.team)?.rank ?? 0)}</span></header>${leadQuote(r.text)}${evolution(show, r.team)}</article>`).join('')}</div>`) : ''}`;
  return { el: root, extraHold: 3 };
}

export function renderScene(s: Scene, i: number, ctx: SceneCtx): SceneView {
  switch (s.type) {
    case 'season_intro': return seasonIntro(s, ctx.show, ctx);
    case 'round_intro': return roundIntro(s, ctx.show);
    case 'draft': return draft(s, ctx.show);
    case 'workshop': return workshop(s, ctx.show);
    case 'auction': return auction(s, ctx.show);
    case 'battle_intro': return battleIntro(s, ctx.show, i);
    case 'pit': return pit(s, ctx.show, i);
    case 'diplomacy': return diplomacy(s, ctx.show, i);
    case 'battle': return battleScene(s, ctx, i);
    case 'battle_results': return battleResults(s, ctx.show, i);
    case 'round_results': return roundResults(s, ctx.show, i);
    case 'season_finale': return finale(s, ctx.show);
  }
  return { el: el('section', 'scene', `<h1>${esc((s as { type: string }).type)}</h1>`) };
}
