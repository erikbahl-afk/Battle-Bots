// Iron Summit viewer: loads ./season/show.json and plays it scene by scene like a broadcast.
import type { Replay, Scene, Show } from '../../src/shared/types';
import { renderScene, sceneLabel, sceneKicker, type SceneView } from './scenes';
import { clamp, el, esc, setShowTeams, storage, words } from './util';
import { icon, iconLegend } from './icons';
import { flagSvg } from './flags';
import type { TeamId } from '../../src/shared/types';

/** Seasons this page offers (from seasons/index.json); a single-season build lists one. */
export interface SeasonSummary {
  champion?: string; table?: { team: string; score: number }[]; battles?: number; meanLength?: number; knockouts?: number;
  deals?: { paid?: number; pactsKept?: number; pactsBroken?: number; partDeals?: number; wagers?: number };
  leaderFate?: { places: number[]; avg: number }; chassis?: Record<string, number>; boosts?: number; motions?: string[];
}
export interface SeasonEntry { id: string; title: string; path: string; league?: { id: string; name: string }; summary?: SeasonSummary }
const leagueOf = (e: SeasonEntry | undefined) => e?.league?.id ?? '';
const leagueName = (e: SeasonEntry) => e.league?.name ?? 'Iron Summit';
/** Seasons grouped by league, the default league (no league field) first; build order inside a league. */
function byLeague(): SeasonEntry[][] {
  const groups = new Map<string, SeasonEntry[]>();
  for (const e of SEASONS) { const k = leagueOf(e); if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(e); }
  return [...groups.entries()].sort((a, b) => (a[0] === '' ? -1 : b[0] === '' ? 1 : 0)).map(([, v]) => v);
}
let SEASON = './season/';
let SEASONS: SeasonEntry[] = [];
let SEASON_ID = '';
/** `#s2/scene-5` names a season; a bare `#scene-5` (old links) opens the default one. */
function parseHash(): { season: string | null; n: number | null } {
  const m = /^#(?:([A-Za-z0-9_-]+)\/)?scene-(\d+)$/.exec(window.location.hash);
  if (m) return { season: m[1] ?? null, n: Number(m[2]) };
  const only = /^#([A-Za-z0-9_-]+)\/?$/.exec(window.location.hash);
  return { season: only && SEASONS.some((s) => s.id === only[1]) ? only[1] : null, n: null };
}
const sceneHash = (n: number) => (SEASONS.length > 1 ? `#${SEASON_ID}/scene-${n}` : `#scene-${n}`);
/** Switch season: the page reloads on the new hash, so every view starts clean. */
export function switchSeason(id: string) {
  if (id === SEASON_ID) return;
  window.location.hash = `${id}/scene-1`;
}
const SPEEDS = [0.5, 1, 2, 4];

class Player {
  i = -1;
  playing = false;
  speed = 1;
  private view: SceneView | null = null;
  private hold = 0; // seconds of reading time left on a text scene (scaled at 1×)
  private holdTotal = 1;
  private endWait = -1; // seconds left before moving on after a battle ends
  private last = 0;
  private replays = new Map<string, Promise<Replay>>();
  private token = 0;
  private els: Record<string, HTMLElement> = {};

  constructor(private root: HTMLElement, private show: Show) {
    const sp = Number(storage.get('is.speed'));
    if (SPEEDS.includes(sp)) this.speed = sp;
    root.innerHTML = `
      <header class="topbar">
        <div class="brand"><span class="brand-mark"></span><b>IRON SUMMIT</b><span class="brand-season">${esc((show.title ?? '').replace(/^\s*iron summit\s*[—–:\-|·]*\s*/i, ''))}</span></div>
        <div class="crumb"><span class="crumb-kick"></span><span class="crumb-title"></span></div>
        <div class="live"><i></i>REPLAY</div>
      </header>
      <main class="stage" tabindex="-1"></main>
      <footer class="controls">
        <button class="btn btn-list" type="button" title="Scene list" aria-label="Scene list"><svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>
        <button class="btn btn-prev" type="button" title="Previous (←)" aria-label="Previous scene"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg><span>PREV</span></button>
        <button class="btn btn-play" type="button" title="Autoplay (space)" aria-label="Autoplay"><svg class="i-play" viewBox="0 0 24 24"><path d="M7 4v16l13-8z" class="fill"/></svg><svg class="i-pause" viewBox="0 0 24 24"><path d="M7 4h4v16H7zM13 4h4v16h-4z" class="fill"/></svg><span class="lbl">AUTOPLAY</span></button>
        <button class="btn btn-next" type="button" title="Next (→)" aria-label="Next scene"><span>NEXT</span><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg><b class="next-cd" hidden></b></button>
        <div class="speed" role="group" aria-label="Speed">${SPEEDS.map((s) => `<button type="button" data-s="${s}">${s}×</button>`).join('')}</div>
        <div class="progress"><div class="progress-scenes"></div><div class="progress-hold"><i></i></div></div>
        <div class="counter"></div>
        <button class="btn btn-keys" type="button" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts">?</button>
      </footer>
      <aside class="help" hidden role="dialog" aria-label="Keyboard shortcuts"><div class="help-box"><b>KEYBOARD</b><dl>
        <dt>Space</dt><dd>Autoplay on / off</dd><dt>→</dt><dd>Next (or next draft pick)</dd><dt>←</dt><dd>Previous scene</dd>
        <dt>Home</dt><dd>First scene</dd><dt>End</dt><dd>Season finale</dd><dt>1 – 4</dt><dd>Speed 0.5× · 1× · 2× · 4×</dd>
        <dt>L</dt><dd>Running order</dd><dt>?</dt><dd>This list</dd><dt>Esc</dt><dd>Close</dd></dl>
        <b>SYMBOLS</b><ul class="ic-legend">${iconLegend(legendSkip(show))}</ul>
        <p>In a battle: drag the timeline to scrub; tap the arena to drop a zoom. Tap any symbol for its meaning.</p><button class="btn btn-help-close" type="button">CLOSE</button></div></aside>
      <aside class="drawer" hidden>${seasonPicker('sw-drawer')}<div class="drawer-head"><b>RUNNING ORDER</b><button class="btn btn-close" type="button" aria-label="Close">✕</button></div><ol class="drawer-list"></ol></aside>`;
    const q = (s: string) => root.querySelector(s) as HTMLElement;
    this.els = {
      stage: q('.stage'), kick: q('.crumb-kick'), title: q('.crumb-title'), play: q('.btn-play'), prev: q('.btn-prev'), next: q('.btn-next'),
      list: q('.btn-list'), drawer: q('.drawer'), dlist: q('.drawer-list'), hold: q('.progress-hold i'), dots: q('.progress-scenes'), counter: q('.counter'), speed: q('.speed'), cd: q('.next-cd'), help: q('.help'),
    };
    this.els.prev.addEventListener('click', () => this.go(this.i - 1));
    this.els.next.addEventListener('click', () => this.next());
    this.els.play.addEventListener('click', () => this.toggle());
    this.els.list.addEventListener('click', () => this.drawer(!!this.els.drawer.hidden));
    q('.btn-close').addEventListener('click', () => this.drawer(false));
    q('.btn-help-close').addEventListener('click', () => this.help(false));
    this.els.help.addEventListener('click', (e) => { if (e.target === this.els.help) this.help(false); });
    q('.btn-keys').addEventListener('click', () => this.help(!!this.els.help.hidden));
    this.els.speed.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b) this.setSpeed(Number(b.dataset.s));
    });
    this.els.dlist.innerHTML = show.scenes.map((s, i) => `<li data-i="${i}" class="k-${s.type}"><span class="n">${i + 1}</span><span class="k">${esc(sceneKicker(s))}</span><span class="t">${esc(sceneLabel(s))}</span></li>`).join('');
    this.els.dlist.addEventListener('click', (e) => {
      const li = (e.target as HTMLElement).closest('li');
      if (li) { this.go(Number(li.dataset.i)); this.drawer(false); }
    });
    this.els.dots.innerHTML = show.scenes.map((s, i) => `<i class="k-${s.type}" data-i="${i}" title="${esc(sceneLabel(s))}"></i>`).join('');
    this.els.dots.addEventListener('click', (e) => {
      const d = (e.target as HTMLElement).closest('i');
      if (d?.dataset.i) this.go(Number(d.dataset.i));
    });
    root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-season]') as HTMLElement | null;
      if (b?.dataset.season) switchSeason(b.dataset.season);
      const q = (e.target as HTMLElement).closest('.ws-q');
      if (q) q.classList.toggle('open');
      const mo = (e.target as HTMLElement).closest('.sc-workshop .motion');
      if (mo) mo.classList.toggle('open');
      const pp = (e.target as HTMLElement).closest('.pit-plan');
      if (pp) pp.classList.toggle('open');
    });
    document.addEventListener('keydown', (e) => this.key(e));
    window.addEventListener('hashchange', () => {
      const h = parseHash();
      if (SEASONS.length > 1 && (h.season ?? DEFAULT_ID) !== SEASON_ID) { window.location.reload(); return; }
      const n = this.hashIndex();
      if (n !== null && n !== this.i) this.go(n, false);
    });
    this.setSpeed(this.speed);
    this.go(this.hashIndex() ?? 0, false);
    requestAnimationFrame(this.tick);
  }

  private hashIndex(): number | null {
    const { n } = parseHash();
    return n !== null ? clamp(n - 1, 0, this.show.scenes.length - 1) : null;
  }

  replay(path: string): Promise<Replay> {
    let p = this.replays.get(path);
    if (!p) {
      p = fetch(SEASON + path).then((r) => {
        if (!r.ok) throw new Error(`${r.status} ${r.statusText} for ${path}`);
        return r.json() as Promise<Replay>;
      });
      p.catch(() => this.replays.delete(path));
      this.replays.set(path, p);
    }
    return p;
  }

  go(n: number, pushHash = true) {
    const scenes = this.show.scenes;
    if (!scenes.length) return;
    n = clamp(n, 0, scenes.length - 1);
    if (n === this.i && this.view) return;
    this.view?.destroy?.();
    this.view = null;
    this.i = n;
    const tok = ++this.token;
    const scene = scenes[n];
    if (pushHash) {
      try { history.replaceState(null, '', sceneHash(n + 1)); } catch { window.location.hash = sceneHash(n + 1).slice(1); }
    }
    const stage = this.els.stage;
    stage.innerHTML = '';
    stage.scrollTop = 0;
    stage.className = `stage s-${scene.type}`;
    const view = renderScene(scene, n, {
      show: this.show,
      replay: (p) => this.replay(p),
      requestPlay: () => this.setPlaying(true),
      seasonPicker: () => seasonPicker('sw-intro'),
      leagueHistory,
      ended: () => { if (tok === this.token && this.playing) this.endWait = 6 * Math.min(this.speed, 2); }, // the winner card stays up ≥ 6 s
    });
    this.view = view;
    stage.appendChild(view.el);
    view.setSpeed?.(this.speed);
    const text = words(view.el.textContent ?? '');
    this.holdTotal = view.hold ?? clamp(4 + text / 3.6 + (view.extraHold ?? 0), 6, 45);
    this.hold = this.holdTotal;
    this.endWait = -1;
    view.setPlaying?.(this.playing);
    this.els.kick.textContent = sceneKicker(scene);
    this.els.title.textContent = sceneLabel(scene);
    this.els.counter.textContent = `${n + 1} / ${scenes.length}`;
    (this.els.prev as HTMLButtonElement).disabled = n === 0;
    (this.els.next as HTMLButtonElement).disabled = n === scenes.length - 1;
    this.els.dots.querySelectorAll('i').forEach((d, j) => { d.classList.toggle('on', j === n); d.classList.toggle('past', j < n); });
    this.els.dlist.querySelectorAll('li').forEach((d, j) => d.classList.toggle('on', j === n));
    // Warm the next battle's replay so the cut is instant.
    for (let j = n + 1; j < Math.min(scenes.length, n + 6); j++) {
      const s = scenes[j];
      if (s.type === 'battle') { this.replay(s.replay).catch(() => {}); break; }
    }
  }

  /** Next: multi-step scenes (the sponsor draft) reveal their next step first. */
  next() { if (this.view?.step?.()) return; this.go(this.i + 1); }

  toggle() { this.setPlaying(!this.playing); }

  setPlaying(on: boolean) {
    this.playing = on;
    this.root.classList.toggle('is-playing', on);
    this.els.play.querySelector('.lbl')!.textContent = on ? 'PAUSE' : 'AUTOPLAY';
    if (on && this.hold <= 0 && !this.view?.media) this.go(this.i + 1);
    this.view?.setPlaying?.(on);
  }

  setSpeed(s: number) {
    this.speed = s;
    storage.set('is.speed', String(s));
    this.els.speed.querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.s) === s));
    this.view?.setSpeed?.(s);
  }

  private drawer(open: boolean) {
    this.els.drawer.hidden = !open;
    if (open) (this.els.dlist.querySelector('li.on') as HTMLElement | null)?.scrollIntoView({ block: 'center' });
  }

  private key(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); this.toggle(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); this.next(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); this.go(this.i - 1); }
    else if (e.key === 'Home') { e.preventDefault(); this.go(0); }
    else if (e.key === 'End') { e.preventDefault(); this.go(this.show.scenes.length - 1); }
    else if (e.key === '?' || (e.key === '/' && e.shiftKey)) { e.preventDefault(); this.help(!!this.els.help.hidden); }
    else if (e.key === 'l' || e.key === 'L') this.drawer(!!this.els.drawer.hidden);
    else if (e.key >= '1' && e.key <= '4' && e.key.length === 1) this.setSpeed(SPEEDS[+e.key - 1]);
    else if (e.key === 'Escape') { this.drawer(false); this.help(false); }
  }

  private help(open: boolean) { this.els.help.hidden = !open; }

  /** Autoplay countdown to the next scene, on the Next button (wall-clock seconds). */
  private countdown(secs: number | null) {
    const cd = this.els.cd;
    const txt = secs === null ? '' : `${Math.max(0, Math.ceil(secs))}s`;
    if (cd.textContent !== txt) cd.textContent = txt;
    cd.hidden = secs === null;
  }

  private tick = (now: number) => {
    requestAnimationFrame(this.tick);
    const dt = Math.min(0.25, (now - this.last) / 1000 || 0);
    this.last = now;
    const lastScene = this.i >= this.show.scenes.length - 1;
    if (!this.playing || !this.view || lastScene) this.countdown(null);
    else if (this.view.media) this.countdown(this.endWait >= 0 ? this.endWait / Math.min(this.speed, 2) : null);
    else this.countdown(this.hold / this.speed);
    if (!this.playing || !this.view) { this.els.hold.style.transform = `scaleX(${this.view?.media ? 0 : 1 - this.hold / this.holdTotal})`; return; }
    if (this.view.media) {
      if (this.endWait >= 0) {
        this.endWait -= dt * Math.min(this.speed, 2);
        if (this.endWait < 0) this.go(this.i + 1);
      }
      this.els.hold.style.transform = `scaleX(${this.view.progress?.() ?? 0})`;
      return;
    }
    this.hold -= dt * this.speed;
    const prog = clamp(1 - this.hold / this.holdTotal, 0, 1);
    this.els.hold.style.transform = `scaleX(${prog})`;
    // Long scenes scroll themselves while autoplaying, so every card gets screen time.
    const st = this.els.stage, over = st.scrollHeight - st.clientHeight;
    if (over > 8 && !this.view.noAutoScroll) {
      const target = over * clamp((prog - 0.12) / 0.76, 0, 1);
      st.scrollTop += (target - st.scrollTop) * Math.min(1, dt * 2.5);
    }
    if (this.hold <= 0) {
      if (this.i >= this.show.scenes.length - 1) this.setPlaying(false);
      else this.go(this.i + 1);
    }
  };
}

let DEFAULT_ID = '';
/** Season buttons (menu and season intro); empty when the page has one season. */
export function seasonPicker(cls = ''): string {
  if (SEASONS.length < 2) return '';
  const groups = byLeague();
  const btn = (s: SeasonEntry) => `<button type="button" class="sw-b${s.id === SEASON_ID ? ' on' : ''}" data-season="${esc(s.id)}" title="${esc(s.title)}">${esc(s.title.replace(/^\s*iron summit\s*[—–:\-|·]*\s*/i, '') || s.id)}${s.id === DEFAULT_ID ? ' <i>latest</i>' : ''}</button>`;
  const b = groups.map((g) => `${groups.length > 1 ? `<span class="sw-lg">${esc(leagueName(g[0]))}</span>` : ''}${g.map(btn).join('')}`).join('');
  return `<div class="season-sw ${cls}"><b>SEASON</b>${b}</div>`;
}

const CHASSIS_COL = ['#f5b301', '#4cc9f0', '#ff6b6b', '#7bd389', '#b39ddb', '#ff9f43', '#9aa5b1'];
const chassisCol = new Map<string, string>();
/** "LEAGUE HISTORY": one row per season (oldest first), symbols + numbers, tap a row to switch season. */
export function leagueHistory(): string {
  // one league's history only: never mix in another league's seasons
  const cur = SEASONS.find((e) => e.id === SEASON_ID);
  const LS = SEASONS.filter((e) => leagueOf(e) === leagueOf(cur));
  if (LS.length < 2) return '';
  const name = (e: SeasonEntry) => e.title.replace(/^\s*iron summit\s*[—–:\-|·]*\s*/i, '') || e.id;
  for (const e of LS) for (const k of Object.keys(e.summary?.chassis ?? {})) if (!chassisCol.has(k)) chassisCol.set(k, CHASSIS_COL[chassisCol.size % CHASSIS_COL.length]);
  const chipH = (ic: string, n: number | string | undefined, tip: string) => (n === undefined ? '' : `<span class="lh-chip" title="${esc(tip)}">${icon(ic, tip)}<b>${n}</b></span>`);
  const rows = LS.map((e) => {
    const m = e.summary ?? {};
    const champ = m.table?.[0];
    const mix = Object.entries(m.chassis ?? {}).sort((a, b) => b[1] - a[1]);
    const tot = mix.reduce((a, [, n]) => a + n, 0) || 1;
    const bar = mix.length ? `<span class="lh-mix" title="${esc(mix.map(([k, n]) => `${k} ${Math.round((100 * n) / tot)}%`).join(' · '))}">${mix.map(([k, n]) => `<i style="width:${((100 * n) / tot).toFixed(1)}%;background:${chassisCol.get(k)}"></i>`).join('')}</span>` : '<span class="lh-mix"></span>';
    const d = m.deals;
    const pacts = d && (d.pactsKept || d.pactsBroken) ? `<span class="lh-chip" title="Pacts kept / broken">${icon('handshake', 'Pacts kept')}<b>${d.pactsKept ?? 0}</b>${icon('broken', 'Pacts broken')}<b>${d.pactsBroken ?? 0}</b></span>` : '';
    return `<li class="lh-row${e.id === SEASON_ID ? ' on' : ''}" data-season="${esc(e.id)}" title="${esc(e.title)}${m.motions?.length ? ` · council: ${esc(m.motions.join(', '))}` : ''}">
      <b class="lh-name">${esc(name(e))}</b>
      <span class="lh-champ" title="Champion">${champ ? `${icon('trophy', 'Champion')}${flagSvg(champ.team as TeamId)}<b>${esc(champ.team)}</b><em>${champ.score}</em>` : ''}</span>
      <span class="lh-order" title="Final table: ${esc((m.table ?? []).map((r, i) => `${i + 1}. ${r.team} ${r.score}`).join(', '))}">${(m.table ?? []).map((r) => flagSvg(r.team as TeamId)).join('')}</span>
      ${bar}
      <span class="lh-chips">${chipH('clock', m.meanLength !== undefined ? `${m.meanLength}s` : undefined, `Mean battle length over ${m.battles ?? '?'} battles`)}${chipH('skull', m.knockouts, 'Knockouts')}${chipH('coin', d?.paid, 'Paid contracts')}${pacts}${d?.partDeals ? chipH('swap', d.partDeals, 'Part trades and loans completed') : ''}${d?.wagers ? chipH('wager', d.wagers, 'Wagers settled') : ''}${m.boosts ? chipH('boost', m.boosts, 'Pit boosts bought') : ''}${m.leaderFate ? chipH('crown', `${m.leaderFate.avg}`, `Leader's fate: the team leading the table finished on average ${m.leaderFate.avg} of 6 in the next battle`) : ''}</span>
    </li>`;
  }).join('');
  const key = [...chassisCol].map(([k, c]) => `<span><i style="background:${c}"></i>${esc(k)}</span>`).join('');
  return `<div class="league-hist rv" style="--d:1s"><div class="lh-head"><b class="sc-kick">${icon('league')} LEAGUE HISTORY</b>${LS.some((e) => e.league) ? `<span class="lh-lg">${esc(leagueName(LS[0]))}</span>` : ''}<span class="lh-key">${key}</span></div><ol class="lh-rows">${rows}</ol></div>`;
}

/** Legend entries for features this season does not use. */
function legendSkip(show: Show): Set<string> {
  const S = show.scenes;
  const skip = new Set<string>();
  const has = (t: string) => S.some((x) => x.type === t);
  if (!has('diplomacy')) for (const k of ['handshake', 'broken', 'coin', 'swap', 'hourglass', 'wager', 'speech', 'peace', 'league', 'offer']) skip.add(k);
  if (!S.some((x) => (x.type === 'workshop' && x.council) || (x.type === 'round_intro' && (x as { council?: unknown }).council))) skip.add('ballot');
  if (!S.some((x) => x.type === 'pit' && x.cards.some((c) => c.boost))) skip.add('boost');
  if (!show.brains) skip.add('brain');
  if (!S.some((x) => x.type === 'workshop' && x.board)) skip.add('sign');
  if (!S.some((x) => x.type === 'auction' || (x.type === 'workshop' && x.auctions?.length))) skip.add('auction');
  if (!S.some((x) => x.type === 'battle_results' && (x.result.points as Record<string, { opening?: number }>) && Object.values(x.result.points).some((p) => (p as { opening?: number })?.opening))) skip.add('bell');
  return skip;
}

async function loadIndex() {
  try {
    const r = await fetch('./seasons/index.json');
    if (!r.ok) return;
    const idx = (await r.json()) as { default?: string; seasons?: SeasonEntry[] };
    if (!Array.isArray(idx.seasons) || !idx.seasons.length) return;
    SEASONS = idx.seasons;
    DEFAULT_ID = idx.seasons.some((s) => s.id === idx.default) ? idx.default! : idx.seasons[idx.seasons.length - 1].id;
    const want = parseHash().season;
    const pick = SEASONS.find((s) => s.id === want) ?? SEASONS.find((s) => s.id === DEFAULT_ID)!;
    SEASON_ID = pick.id;
    SEASON = './' + pick.path.replace(/^\.?\//, '');
  } catch { /* no index: the single-season layout (./season/) */ }
}

async function boot() {
  const app = document.getElementById('app')!;
  try {
    await loadIndex();
    const r = await fetch(SEASON + 'show.json');
    if (!r.ok) throw new Error(`${r.status} ${r.statusText} — no season at ${SEASON}show.json`);
    const show = (await r.json()) as Show;
    if (!Array.isArray(show.scenes)) throw new Error('show.json has no scenes');
    setShowTeams(show);
    document.title = `${show.title ?? 'Iron Summit'} — Iron Summit`;
    app.className = 'app';
    new Player(app, show);
  } catch (err) {
    app.innerHTML = '';
    app.appendChild(el('div', 'boot boot-err', `<b>IRON SUMMIT</b><p>Could not load the season.</p><code>${esc((err as Error).message)}</code>`));
    console.error(err);
  }
}

export type { Scene };
boot();
