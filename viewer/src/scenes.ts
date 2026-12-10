// Scene renderers: one function per Scene type, each returning a SceneView the player can drive.
import type { Replay, Scene, Show } from '../../src/shared/types';
import { BattleView } from './battle';
import { el, esc, venueByKey } from './util';

export interface SceneCtx {
  show: Show;
  replay: (path: string) => Promise<Replay>;
  /** Ask the player to start (autoplay) playback. */
  requestPlay: () => void;
  /** A media scene (battle) reached its end. */
  ended: () => void;
}

export interface SceneView {
  el: HTMLElement;
  /** Fixed autoplay hold (s at 1×); undefined = derived from the amount of text. */
  hold?: number;
  /** Extra seconds on top of the reading time (staged reveals). */
  extraHold?: number;
  /** Media scenes run on their own clock and call ctx.ended(). */
  media?: boolean;
  progress?(): number;
  setPlaying?(on: boolean): void;
  setSpeed?(s: number): void;
  destroy?(): void;
}

export function sceneKicker(s: Scene): string {
  switch (s.type) {
    case 'season_intro': return 'SEASON';
    case 'season_finale': return 'FINALE';
    case 'round_intro': return `ROUND ${s.round}`;
    case 'workshop': return `ROUND ${s.round} · WORKSHOP`;
    case 'round_results': return `ROUND ${s.round} · RESULTS`;
    default: return `R${s.round} · BATTLE ${s.battle}`;
  }
}

export function sceneLabel(s: Scene): string {
  switch (s.type) {
    case 'season_intro': return s.title;
    case 'round_intro': return s.venue ? `Round ${s.round} of ${s.rounds} — ${s.venue.name}` : `Round ${s.round} of ${s.rounds} — venue draft`;
    case 'workshop': return 'Base camps: buying and building';
    case 'battle_intro': return s.arena?.name ?? 'Arena reveal';
    case 'pit': return 'The pit: bots as fielded';
    case 'diplomacy': return 'Intercepted transmissions';
    case 'battle': return s.title || 'Battle';
    case 'battle_results': return 'Battle results';
    case 'round_results': return `Round ${s.round} standings`;
    case 'season_finale': return 'Season finale';
  }
  return (s as { type: string }).type;
}

function battleScene(s: Extract<Scene, { type: 'battle' }>, ctx: SceneCtx): SceneView {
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
      view = new BattleView(root, rep, { palette: venue ?? null, onEnd: () => ctx.ended(), onPlayRequest: () => ctx.requestPlay() });
      view.setSpeed(speed);
      if (playing) view.play();
    },
    (err) => {
      if (dead) return;
      root.innerHTML = `<div class="loading err">Replay unavailable: ${esc((err as Error).message)}</div>`;
      console.error(err);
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

function genericScene(s: Scene): SceneView {
  return { el: el('section', 'scene scene-generic', `<h1>${esc(sceneLabel(s))}</h1>`) };
}

export function renderScene(s: Scene, _i: number, ctx: SceneCtx): SceneView {
  switch (s.type) {
    case 'battle': return battleScene(s, ctx);
    default: return genericScene(s);
  }
}
