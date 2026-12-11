// Battle replay renderer: top-down canvas at 60 fps, interpolated between replay frames, plus the HUD.
// World convention (same as the engine): metres, origin top-left, x right, y down, angle 0 = +x, positive = clockwise.
import { BotFlag } from '../../src/shared/types';
import type { ArenaDef, ChassisShape, DealRecord, HazardDef, ObstacleDef, Replay, ReplayBot, ReplayEvent, ReplayPart, Shape, TeamId } from '../../src/shared/types';
import { DEFAULT_DEAL_RULES, DealTracker, type DealRules } from './livedeals';
import { flagImage, flagSvg } from './flags';
import { icon } from './icons';
import { brainBadge } from './util';

type C2D = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
const noise = (k: number) => { const v = Math.sin(k * 127.1) * 43758.5453; return v - Math.floor(v); };
function lerpAngle(a: number, b: number, k: number) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
  return a + d * k;
}
/** f < 0 darkens, f > 0 lightens. */
export function shade(hex: string, f: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  const n = m ? parseInt(m[1], 16) : 0x888888;
  const ch = (v: number) => Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f);
  return `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}
const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : Math.min(n % 10, 4) % 4]}`;
const CAUSE: Record<string, string> = { ko: 'KNOCKOUT', pit: 'INTO THE PIT', countout: 'COUNTED OUT', sudden_death: 'CAUGHT BY THE RING', survived: 'SURVIVED' };

export interface Palette { floor: string; line: string; glow: string }
const PALETTES: Record<string, Palette> = {
  foundry: { floor: '#2b2622', line: '#f5b301', glow: '#ff6b1a' },
  icehangar: { floor: '#1b2731', line: '#7dd3fc', glow: '#38bdf8' },
  scrapyard: { floor: '#29261f', line: '#e0a93b', glow: '#e2622b' },
};
export const paletteFor = (theme: string, venue?: Palette | null): Palette =>
  venue?.floor ? venue : PALETTES[theme] ?? { floor: '#23272e', line: '#f5b301', glow: '#ff8a1f' };

// ───────────────────────── geometry ─────────────────────────
/** Chassis outline in the bot frame (+x forward), first edge = front. */
export function shapePoints(shape: ChassisShape | string, L: number, W: number): [number, number][] {
  const l = L / 2, w = W / 2;
  switch (shape) {
    case 'wedge': return [[l, w * 0.86], [l, -w * 0.86], [-l * 0.5, -w], [-l, -w * 0.9], [-l, w * 0.9], [-l * 0.5, w]];
    case 'tri': return [[l, w * 0.16], [l, -w * 0.16], [-l, -w], [-l, w]];
    case 'disc': { const p: [number, number][] = []; for (let i = 0; i < 24; i++) { const a = ((i + 0.5) / 24) * TAU; p.push([Math.cos(a) * l, Math.sin(a) * w]); } return p; }
    case 'long': return [[l, w * 0.45], [l, -w * 0.45], [l * 0.7, -w], [-l, -w], [-l, w], [l * 0.7, w]];
    case 'hex': return [[l, w * 0.5], [l, -w * 0.5], [0, -w], [-l, -w * 0.5], [-l, w * 0.5], [0, w]];
    default: { const c = Math.min(l, w) * 0.22; return [[l, w - c], [l, -w + c], [l - c, -w], [-l + c, -w], [-l, -w + c], [-l, w - c], [-l + c, w], [l - c, w]]; }
  }
}
export function edgeFacing(p: [number, number], q: [number, number], L: number, W: number): string {
  const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
  return Math.abs(mx) / (L / 2) >= Math.abs(my) / (W / 2) ? (mx >= 0 ? 'front' : 'rear') : my >= 0 ? 'right' : 'left';
}
function polyPath(c: C2D, pts: [number, number][], k = 1) {
  c.beginPath();
  pts.forEach((p, i) => (i ? c.lineTo(p[0] * k, p[1] * k) : c.moveTo(p[0] * k, p[1] * k)));
  c.closePath();
}
function shapePath(c: C2D, s: Shape, grow = 0) {
  c.beginPath();
  if (s.type === 'circle') { c.arc(s.x, s.y, Math.max(0.02, s.r + grow), 0, TAU); return; }
  const a = s.angle ?? 0, hw = Math.max(0.02, s.w / 2 + grow), hh = Math.max(0.02, s.h / 2 + grow), ca = Math.cos(a), sa = Math.sin(a);
  [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].forEach(([px, py], i) => {
    const x = s.x + px * ca - py * sa, y = s.y + px * sa + py * ca;
    if (i) c.lineTo(x, y); else c.moveTo(x, y);
  });
  c.closePath();
}
const shapeR = (s: Shape) => (s.type === 'circle' ? s.r : Math.hypot(s.w, s.h) / 2);

export function hazStateAt(h: HazardDef, t: number): 'on' | 'warn' | 'off' {
  const period = h.period ?? 0;
  if (!period) return 'on';
  const ct = (((t + (h.phase ?? 0)) % period) + period) % period;
  if (ct < (h.duty ?? 0.3) * period) return 'on';
  return ct > period - (h.warn ?? 0) ? 'warn' : 'off';
}

function flames(c: C2D, x: number, y: number, hw: number, hh: number, ang: number, t: number) {
  c.save();
  c.translate(x, y); c.rotate(ang);
  c.globalCompositeOperation = 'lighter';
  const m = Math.min(hw, hh);
  for (let i = 0; i < 10; i++) {
    const seed = i * 7.3 + Math.floor(t * 11 + i * 0.37);
    const px = (noise(seed) - 0.5) * 1.7 * hw, py = (noise(seed + 3) - 0.5) * 1.7 * hh;
    const r = (0.35 + 0.65 * noise(seed + 5)) * m * 0.55 + 0.12;
    c.fillStyle = 'rgba(255,90,16,.28)'; c.beginPath(); c.arc(px, py, r, 0, TAU); c.fill();
    c.fillStyle = 'rgba(255,214,110,.32)'; c.beginPath(); c.arc(px, py, r * 0.45, 0, TAU); c.fill();
  }
  c.restore();
}
function zap(c: C2D, x1: number, y1: number, x2: number, y2: number, seed: number, amp = 0.25) {
  const n = Math.max(3, Math.round(Math.hypot(x2 - x1, y2 - y1) / 0.5));
  const nx = -(y2 - y1), ny = x2 - x1, nl = Math.hypot(nx, ny) || 1;
  c.beginPath(); c.moveTo(x1, y1);
  for (let i = 1; i < n; i++) {
    const k = i / n, o = (noise(seed + i * 3.1) - 0.5) * 2 * amp;
    c.lineTo(lerp(x1, x2, k) + (nx / nl) * o, lerp(y1, y2, k) + (ny / nl) * o);
  }
  c.lineTo(x2, y2); c.stroke();
}

function drawObstacle(c: C2D, o: ObstacleDef, pal: Palette) {
  const s = o.shape;
  c.save();
  c.translate(0.12, 0.16); shapePath(c, s); c.fillStyle = 'rgba(0,0,0,.4)'; c.fill(); c.translate(-0.12, -0.16);
  shapePath(c, s);
  c.fillStyle = o.kind === 'bumper' ? '#a3262b' : o.kind === 'barrier' ? '#5c4d28' : '#434a54';
  c.fill(); c.lineWidth = 0.06; c.strokeStyle = '#0a0c0f'; c.stroke();
  const inset = Math.min(0.17, shapeR(s) * 0.3, s.type === 'box' ? Math.min(s.w, s.h) * 0.3 : 9);
  shapePath(c, s, -inset);
  c.fillStyle = o.kind === 'bumper' ? '#f3f3f3' : o.kind === 'barrier' ? pal.line : '#69717c';
  c.globalAlpha = o.kind === 'barrier' ? 0.75 : 1; c.fill(); c.globalAlpha = 1;
  if (o.kind === 'bumper') { c.beginPath(); c.arc(s.x, s.y, shapeR(s) * 0.35, 0, TAU); c.fillStyle = '#d0312d'; c.fill(); }
  c.restore();
}

function drawHazard(c: C2D, h: HazardDef, st: string, t: number, pal: Palette) {
  const s = h.shape, on = st === 'on', warn = st === 'warn';
  const blink = 0.5 + 0.5 * Math.sin(t * 16);
  const [hw, hh] = s.type === 'circle' ? [s.r, s.r] : [s.w / 2, s.h / 2];
  const ang = s.type === 'box' ? s.angle ?? 0 : 0;
  const R = shapeR(s);
  const base = (fill: string, stroke: string, lw = 0.06) => { shapePath(c, s); c.fillStyle = fill; c.fill(); c.lineWidth = lw; c.strokeStyle = stroke; c.stroke(); };
  const local = (fn: () => void, clip = true) => { c.save(); if (clip) { shapePath(c, s); c.clip(); } c.translate(s.x, s.y); c.rotate(ang); fn(); c.restore(); };
  c.save();
  switch (h.kind) {
    case 'pit':
      shapePath(c, s, 0.22); c.fillStyle = '#15171a'; c.fill();
      c.lineWidth = 0.16; c.strokeStyle = pal.line; c.setLineDash([0.42, 0.3]); c.stroke(); c.setLineDash([]);
      shapePath(c, s); c.fillStyle = '#040405'; c.fill();
      shapePath(c, s, -Math.min(hw, hh) * 0.38); c.fillStyle = '#000'; c.fill();
      break;
    case 'flame_vent':
      base('#141518', on || warn ? pal.glow : '#5a4a3a', 0.08);
      local(() => { c.strokeStyle = '#3d3630'; c.lineWidth = 0.07; c.beginPath(); for (let x = -hw; x <= hw; x += 0.28) { c.moveTo(x, -hh); c.lineTo(x, hh); } c.stroke(); });
      if (warn) { shapePath(c, s, 0.18); c.fillStyle = `rgba(255,120,20,${0.15 + 0.32 * blink})`; c.fill(); }
      if (on) flames(c, s.x, s.y, hw * 1.1, hh * 1.1, ang, t);
      break;
    case 'crusher':
      base('#262a30', '#07080a', 0.08);
      local(() => {
        c.strokeStyle = pal.line; c.lineWidth = 0.2; c.setLineDash([0.4, 0.4]); c.strokeRect(-hw + 0.14, -hh + 0.14, 2 * hw - 0.28, 2 * hh - 0.28); c.setLineDash([]);
        if (warn) { c.fillStyle = `rgba(255,40,30,${0.22 + 0.4 * blink})`; c.fillRect(-hw, -hh, 2 * hw, 2 * hh); }
        if (on) { c.fillStyle = '#cfd6de'; c.fillRect(-hw * 0.9, -hh * 0.9, hw * 1.8, hh * 1.8); c.strokeStyle = '#fff'; c.lineWidth = 0.1; c.strokeRect(-hw * 0.9, -hh * 0.9, hw * 1.8, hh * 1.8); c.fillStyle = '#7d8691'; c.fillRect(-hw * 0.5, -hh * 0.5, hw, hh); }
      });
      break;
    case 'saw_slot':
      base('#08090b', warn ? `rgba(255,70,50,${0.4 + 0.6 * blink})` : '#3c424b', warn ? 0.12 : 0.05);
      if (on) local(() => {
        const along = hw >= hh, len = Math.max(hw, hh), n = Math.max(1, Math.round((len * 2) / 1.1));
        for (let i = 0; i < n; i++) {
          const p = -len + ((i + 0.5) * len * 2) / n, x = along ? p : 0, y = along ? 0 : p;
          c.beginPath(); c.arc(x, y, 0.36, 0, TAU); c.fillStyle = '#aeb7c1'; c.fill();
          c.lineWidth = 0.1; c.strokeStyle = '#eef2f6'; c.setLineDash([0.1, 0.09]); c.lineDashOffset = -t * 6; c.stroke(); c.setLineDash([]);
          c.beginPath(); c.arc(x, y, 0.09, 0, TAU); c.fillStyle = '#30353c'; c.fill();
        }
      }, false);
      break;
    case 'shock_plate':
      base('#1a2633', warn || on ? '#6cb8ff' : '#3a5578', 0.07);
      local(() => {
        c.strokeStyle = 'rgba(120,170,220,.22)'; c.lineWidth = 0.04; c.beginPath();
        for (let x = -hw + 0.5; x < hw; x += 0.5) { c.moveTo(x, -hh); c.lineTo(x, hh); }
        for (let y = -hh + 0.5; y < hh; y += 0.5) { c.moveTo(-hw, y); c.lineTo(hw, y); }
        c.stroke();
        if (warn) { c.fillStyle = `rgba(90,170,255,${0.1 + 0.25 * blink})`; c.fillRect(-hw, -hh, 2 * hw, 2 * hh); }
        if (on) {
          c.fillStyle = 'rgba(120,190,255,.25)'; c.fillRect(-hw, -hh, 2 * hw, 2 * hh);
          c.strokeStyle = '#e6f4ff'; c.lineWidth = 0.05;
          for (let i = 0; i < 4; i++) { const sd = Math.floor(t * 18) * 5 + i * 11; zap(c, (noise(sd) - 0.5) * 2 * hw, (noise(sd + 1) - 0.5) * 2 * hh, (noise(sd + 2) - 0.5) * 2 * hw, (noise(sd + 3) - 0.5) * 2 * hh, sd, 0.3); }
        }
      });
      break;
    case 'turntable':
      base('#2b3037', '#0c0e11', 0.1);
      local(() => {
        c.rotate(t * (h.dir ?? 1));
        c.strokeStyle = 'rgba(255,255,255,.16)'; c.lineWidth = 0.07; c.beginPath();
        for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; c.moveTo(Math.cos(a) * R * 0.25, Math.sin(a) * R * 0.25); c.lineTo(Math.cos(a) * R * 0.92, Math.sin(a) * R * 0.92); }
        c.stroke();
        c.strokeStyle = pal.line; c.globalAlpha = 0.6; c.lineWidth = 0.1; c.beginPath(); c.arc(0, 0, R * 0.75, 0, 1.1); c.stroke(); c.beginPath(); c.arc(0, 0, R * 0.75, Math.PI, Math.PI + 1.1); c.stroke();
      });
      break;
    case 'conveyor':
      base('#1b1e23', '#07080a', 0.07);
      local(() => {
        c.rotate((h.dir ?? 0) - ang);
        const off = (t * (h.power ?? 2)) % 0.8, span = R;
        c.strokeStyle = pal.line; c.globalAlpha = 0.45; c.lineWidth = 0.11; c.beginPath();
        for (let x = -span - 0.8; x < span + 0.8; x += 0.8) { c.moveTo(x + off - 0.22, -span); c.lineTo(x + off, 0); c.lineTo(x + off - 0.22, span); }
        c.stroke();
      });
      break;
    case 'oil_patch':
      shapePath(c, s); c.fillStyle = 'rgba(14,11,8,.62)'; c.fill();
      local(() => {
        // oily sheen: thin iridescent arcs drifting slowly
        const cols = ['rgba(170,110,255,.35)', 'rgba(70,210,220,.3)', 'rgba(240,180,70,.28)'];
        c.lineWidth = 0.05;
        for (let i = 0; i < 3; i++) {
          const a = noise(i * 3.7 + R) * TAU + t * 0.04 * (i % 2 ? 1 : -1);
          c.beginPath(); c.arc(0, 0, R * (0.35 + 0.18 * i), a, a + 1.6); c.strokeStyle = cols[i]; c.stroke();
        }
      });
      shapePath(c, s); c.strokeStyle = 'rgba(120,100,70,.35)'; c.lineWidth = 0.05; c.stroke();
      break;
    case 'magnet':
      base('rgba(150,30,45,.2)', '#b23a48', 0.06);
      for (let k = 0; k < 3; k++) { const r = R * (1 - ((t * 0.45 + k / 3) % 1)); c.beginPath(); c.arc(s.x, s.y, Math.max(0.05, r), 0, TAU); c.strokeStyle = 'rgba(255,90,110,.32)'; c.lineWidth = 0.05; c.stroke(); }
      c.lineWidth = 0.2; c.strokeStyle = '#d0312d'; c.beginPath(); c.arc(s.x, s.y, 0.42, 0, Math.PI); c.stroke();
      c.fillStyle = '#e8ecf1'; c.fillRect(s.x - 0.52, s.y - 0.22, 0.2, 0.22); c.fillRect(s.x + 0.32, s.y - 0.22, 0.2, 0.22);
      break;
    case 'repair_pad':
      base('rgba(30,130,75,.28)', '#35d07f', 0.07);
      c.fillStyle = '#35d07f'; c.fillRect(s.x - 0.14, s.y - 0.5, 0.28, 1); c.fillRect(s.x - 0.5, s.y - 0.14, 1, 0.28);
      c.beginPath(); c.arc(s.x, s.y, R * (0.55 + 0.4 * ((t * 0.6) % 1)), 0, TAU); c.strokeStyle = `rgba(53,208,127,${0.5 * (1 - ((t * 0.6) % 1))})`; c.lineWidth = 0.06; c.stroke();
      break;
    case 'spike_wall':
      base('#343941', '#0a0c0f', 0.05);
      local(() => {
        const along = hw >= hh, len = Math.max(hw, hh), th = Math.min(hw, hh);
        c.fillStyle = '#d7dde4'; c.beginPath();
        for (let p = -len; p < len - 0.01; p += 0.5) {
          if (along) { c.moveTo(p, th); c.lineTo(p + 0.25, -th * 1.6); c.lineTo(p + 0.5, th); c.moveTo(p, -th); c.lineTo(p + 0.25, th * 1.6); c.lineTo(p + 0.5, -th); }
          else { c.moveTo(th, p); c.lineTo(-th * 1.6, p + 0.25); c.lineTo(th, p + 0.5); c.moveTo(-th, p); c.lineTo(th * 1.6, p + 0.25); c.lineTo(-th, p + 0.5); }
        }
        c.fill();
      }, false);
      break;
    default:
      base('rgba(255,255,255,.08)', pal.line);
  }
  if (warn && h.kind !== 'pit') {
    // telegraph: a pulsing striped outline and a warning sign over the hazard
    shapePath(c, s, 0.22 + 0.12 * blink);
    c.setLineDash([0.36, 0.24]); c.lineDashOffset = -t * 2;
    c.lineWidth = 0.13; c.strokeStyle = `rgba(255,${Math.round(200 - 120 * blink)},0,${0.55 + 0.45 * blink})`; c.stroke(); c.setLineDash([]);
    const k = 0.42, x = s.x, y = s.y - Math.min(hh, R) - 0.55;
    c.beginPath(); c.moveTo(x, y - k); c.lineTo(x + k * 1.1, y + k * 0.8); c.lineTo(x - k * 1.1, y + k * 0.8); c.closePath();
    c.fillStyle = blink > 0.5 ? '#ffcc00' : '#ff8a00'; c.fill(); c.lineWidth = 0.05; c.strokeStyle = '#111'; c.stroke();
    c.fillStyle = '#111'; c.fillRect(x - 0.035, y - k * 0.45, 0.07, k * 0.75); c.fillRect(x - 0.035, y + k * 0.42, 0.07, 0.07);
  }
  c.restore();
}

/** Floor, markings, hazards, obstacles and walls. `stateOf` returns 'on' | 'warn' | 'off' per hazard. */
export function drawArena(c: C2D, arena: ArenaDef, pal: Palette, t: number, stateOf: (h: HazardDef) => string) {
  const W = arena.width, H = arena.height;
  c.fillStyle = '#0b0d10'; c.fillRect(-4, -4, W + 8, H + 8);
  c.fillStyle = pal.floor; c.fillRect(0, 0, W, H);
  c.strokeStyle = 'rgba(255,255,255,.05)'; c.lineWidth = 0.04; c.beginPath();
  for (let x = 2; x < W; x += 2) { c.moveTo(x, 0); c.lineTo(x, H); }
  for (let y = 2; y < H; y += 2) { c.moveTo(0, y); c.lineTo(W, y); }
  c.stroke();
  c.save();
  c.strokeStyle = pal.line; c.globalAlpha = 0.25; c.lineWidth = 0.09;
  c.beginPath(); c.arc(W / 2, H / 2, 2.2, 0, TAU); c.moveTo(W / 2 - 0.6, H / 2); c.lineTo(W / 2 + 0.6, H / 2); c.moveTo(W / 2, H / 2 - 0.6); c.lineTo(W / 2, H / 2 + 0.6); c.stroke();
  c.strokeRect(0.6, 0.6, W - 1.2, H - 1.2);
  c.restore();
  for (const h of arena.hazards ?? []) drawHazard(c, h, stateOf(h), t, pal);
  for (const o of arena.obstacles ?? []) drawObstacle(c, o, pal);
  c.save();
  c.lineWidth = 0.5; c.strokeStyle = '#3b424b'; c.strokeRect(-0.25, -0.25, W + 0.5, H + 0.5);
  c.lineWidth = 0.2; c.strokeStyle = pal.line; c.setLineDash([0.7, 0.7]); c.strokeRect(-0.25, -0.25, W + 0.5, H + 0.5);
  c.restore();
}

/** Hazard kinds in first-seen order, for numbered map markers keyed to a legend. */
export function hazardKey(arena: ArenaDef): string[] {
  const out: string[] = [];
  for (const h of arena.hazards ?? []) if (!out.includes(h.kind)) out.push(h.kind);
  return out;
}

export function renderArenaPreview(canvas: HTMLCanvasElement, arena: ArenaDef, pal: Palette, spawns: { color: string; label: string }[], markers = false) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = canvas.clientWidth || 640, h = canvas.clientHeight || 400;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const c = canvas.getContext('2d');
  if (!c) return;
  const S = Math.min((w - 16) / (arena.width + 1.2), (h - 16) / (arena.height + 1.2));
  const ox = w / 2 - (arena.width / 2) * S, oy = h / 2 - (arena.height / 2) * S;
  c.setTransform(dpr * S, 0, 0, dpr * S, dpr * ox, dpr * oy);
  drawArena(c, arena, pal, 0.4, (hz) => (hz.period ? 'warn' : 'on'));
  (arena.spawns ?? []).forEach((sp, i) => {
    const who = spawns[i];
    if (!who) return;
    c.beginPath(); c.arc(sp.x, sp.y, 0.75, 0, TAU); c.fillStyle = who.color; c.fill(); c.lineWidth = 0.1; c.strokeStyle = '#0a0c0f'; c.stroke();
    c.beginPath(); c.moveTo(sp.x + Math.cos(sp.angle) * 0.75, sp.y + Math.sin(sp.angle) * 0.75); c.lineTo(sp.x + Math.cos(sp.angle) * 1.5, sp.y + Math.sin(sp.angle) * 1.5); c.lineWidth = 0.14; c.strokeStyle = who.color; c.stroke();
  });
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.font = '700 11px "Barlow Condensed", "Arial Narrow", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  (arena.spawns ?? []).forEach((sp, i) => { const who = spawns[i]; if (!who) return; c.fillStyle = '#0a0c0f'; c.fillText(who.label, ox + sp.x * S, oy + sp.y * S + 0.5); });
  if (!markers) return;
  // numbered markers on each hazard, keyed to the legend beside the map
  const key = hazardKey(arena);
  c.font = '800 13px "Barlow Condensed", "Arial Narrow", sans-serif';
  for (const h of arena.hazards ?? []) {
    const n = key.indexOf(h.kind) + 1, x = ox + h.shape.x * S, y = oy + h.shape.y * S;
    c.beginPath(); c.arc(x, y, 10, 0, TAU); c.fillStyle = '#f5b301'; c.fill(); c.lineWidth = 2; c.strokeStyle = '#0a0c0f'; c.stroke();
    c.fillStyle = '#0a0c0f'; c.fillText(String(n), x, y + 0.5);
  }
}

// ───────────────────────── battle view ─────────────────────────
interface Wp { part: ReplayPart; mx: number; my: number; base: number; wi: number; span: number }
interface Meta { bot: ReplayBot; team: TeamId; color: string; accent: string; r: number; poly: [number, number][]; faces: string[]; armor: Record<string, ReplayPart | undefined>; weapons: Wp[]; pips: ReplayPart[] }
interface Cur { x: number; y: number; a: number; z: number; hull: number; energy: number; heat: number; flags: number; rule: number; shield: number; row: number[] }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; col: string; kind: number; rot: number }
interface Zone { zone: string; x: number; y: number; r: number; t0: number; end: number }
interface St {
  ei: number;
  parts: Record<string, Record<string, string>>;
  zones: Map<number, Zone>;
  crates: Map<number, { x: number; y: number; crate: string; t0: number }>;
  haz: Record<string, string>;
  rule: Record<string, string>;
  target: Record<string, string | null>;
  ko: Record<string, { t: number; by: TeamId | null; cause: string }>;
  dealt: Record<string, number>;
  kills: Record<string, number>;
}
export interface BattleOpts {
  palette?: Palette | null; onEnd?: () => void; onPlayRequest?: () => void;
  /** Deals in force for this battle (accepted in the diplomacy scene; settled copies preferred). */
  deals?: DealRecord[];
  dealRules?: DealRules;
  /** Declared truces from the teams' battle plans (a refuses to attack b); used when the replay carries no pact list. */
  truces?: { a: TeamId; b: TeamId }[];
  /** Bounty targets going into this battle (season leader / runner-up), with how to describe them. */
  bounty?: { team: TeamId; label: string }[];
  /** One plain sentence on what decided the battle (shown on the winner card). */
  why?: string;
  /** Timed play-by-play from the booth (`battle_results.calls`), shown as captions. */
  calls?: { t: number; text: string }[];
  /** Active league-council rule, shown as a chip on the clock. */
  rule?: string;
}
/** One side of a truce: `a`'s plan refuses to attack `b` from the start until t1. */
interface TruceEdge { a: TeamId; b: TeamId; t1: number }
const SIDE: Record<string, number> = { front: 0, left: -Math.PI / 2, right: Math.PI / 2, rear: Math.PI, top: 0 };
const STATUS_TXT: Record<string, string> = { stun: 'STUNNED', slow: 'SLOWED', snare: 'SNARED', blind: 'BLINDED', jam: 'JAMMED', burn: 'ON FIRE', lifted: 'LIFTED', flipped: 'FLIPPED', oiled: 'OILED', overheat: 'OVERHEAT' };
const FONT = '"Barlow Condensed", Bahnschrift, "Arial Narrow", sans-serif';

function hitType(e: { type: string; src: string }): string {
  if (e.type && e.type !== 'kinetic') return e.type;
  const s = e.src ?? '';
  if (/flam|fire|burn|laser|plasma|napalm|inferno|therm|vent|cook/i.test(s)) return 'thermal';
  if (/shock|tesla|emp|prod|volt|electr/i.test(s)) return 'electric';
  if (/saw|spike|nail|drill|harpoon|caltrop/i.test(s)) return 'pierce';
  return 'kinetic';
}

function buildMeta(bot: ReplayBot): Meta {
  const L = bot.length || 1.4, W = bot.width || 1.1, hl = L / 2, hw = W / 2;
  const poly = shapePoints(bot.shape, L, W);
  const faces = poly.map((p, i) => edgeFacing(p, poly[(i + 1) % poly.length], L, W));
  const armor: Record<string, ReplayPart | undefined> = {};
  const counts: Record<string, number> = {};
  const parts = bot.parts ?? [];
  for (const p of parts) {
    if (p.slot.startsWith('armor.')) armor[p.slot.slice(6)] = p;
    const m = /^mount\.(\w+)\.(\d+)$/.exec(p.slot);
    if (m) counts[m[1]] = Math.max(counts[m[1]] ?? 0, +m[2] + 1);
  }
  const weapons: Wp[] = [];
  for (const p of parts) {
    const m = /^mount\.(\w+)\.(\d+)$/.exec(p.slot);
    if (!m) continue;
    const f = m[1], n = counts[f], off = n > 1 ? (+m[2] - (n - 1) / 2) * 0.5 : 0;
    const [mx, my] = f === 'front' ? [hl, off] : f === 'rear' ? [-hl, off] : f === 'left' ? [off, -hw] : f === 'right' ? [off, hw] : [off * 0.6, 0];
    weapons.push({ part: p, mx, my, base: SIDE[f] ?? 0, wi: (bot.weaponSlots ?? []).indexOf(p.slot), span: f === 'left' || f === 'right' ? L : W });
  }
  return { bot, team: bot.team, color: bot.color || '#9aa4b1', accent: bot.accent || '#ffffff', r: 0.5 * Math.hypot(L, W) * 0.85, poly, faces, armor, weapons, pips: parts.filter((p) => p.slot !== 'hull') };
}

export class BattleView {
  playing = false;
  private legendOpen = false;
  private liveBox: { x0: number; y0: number; x1: number; y1: number } | null = null;
  private legendBtn!: HTMLElement;
  speed = 1;
  t = 0;
  readonly duration: number;
  private root: HTMLElement;
  private canvas: HTMLCanvasElement;
  private c: C2D;
  private raf = 0;
  private last = 0;
  private hudAt = 0;
  private cw = 0; private ch = 0; private dpr = 1;
  private ro: ResizeObserver | null = null;
  private events: ReplayEvent[];
  private meta: Meta[];
  private ti: Record<string, number> = {};
  private cur: Cur[];
  private projs: { x: number; y: number; z: number; kind: string; dir: number }[] = [];
  private st!: St;
  private pal: Palette;
  private t0: number;
  private ptc: Particle[] = [];
  private beams: { t: number; x1: number; y1: number; x2: number; y2: number; kind: string; team: string }[] = [];
  private nums = new Map<string, { v: number; w: number; w0: number }>();
  private pops: { team: string; text: string; w0: number }[] = [];
  private fired = new Map<string, number>();
  private phase = new Map<string, number>();
  private shake = 0;
  private focus: { x: number; y: number; w0: number; dur: number; amp: number } | null = null;
  private lastBigHit = -99;
  private countIn = 0;
  /** Last frame's world→screen transform (test hook). */
  lastView = { S: 1, ox: 0, oy: 0, W: 0, H: 0, fz: 0 };
  private feed: { t: number; html: string }[] = [];
  private callouts: { t: number; dur: number; kick: string; text: string; col: string; ic?: string }[] = [];
  private fb: { team: string; t: number } | null = null;
  private deals: DealTracker | null = null;
  private decals: { t: number; x: number; y: number; r: number; hot: boolean }[] = [];
  private arenaFx: { t: number; end: number; kind: string }[] = [];
  private finalDealt: Record<string, number> = {};
  private finalKills: Record<string, number> = {};
  private truces: TruceEdge[] = [];
  private calls: { t: number; text: string }[] = [];
  private koT: { team: string; t: number }[] = [];
  private clusters: { t0: number; t1: number; n: number; span: number }[] = [];
  private placePts: number[] = [];
  private clockRect = { x0: 0, x1: 0, y0: 0, y1: 0 };
  private feedRect = { x0: 0, x1: 0, y0: 0, y1: 0 };
  private hazEvents = new Set<string>();
  private cam = { x: 0, y: 0, s: 0 };
  private camSnap = true;
  /** Test hook (Playwright): pin the camera. */
  debugCam: { x: number; y: number; zoom: number } | null = null;
  private wallDt = 0;
  private el: Record<string, HTMLElement> = {};
  private panels: { fb: HTMLElement; root: HTMLElement; hull: HTMLElement; hullTxt: HTMLElement; en: HTMLElement; heat: HTMLElement; rule: HTMLElement; deals: HTMLElement; truce: HTMLElement; pts: HTMLElement; ko: HTMLElement; pips: HTMLElement[] }[] = [];

  constructor(host: HTMLElement, private replay: Replay, private opts: BattleOpts = {}) {
    const frames = replay.frames ?? [];
    this.t0 = frames[0]?.t ?? 0;
    this.duration = Math.max(replay.result?.duration ?? 0, frames[frames.length - 1]?.t ?? 0, 0.1);
    this.events = [...(replay.events ?? [])].sort((a, b) => a.t - b.t);
    this.meta = (replay.bots ?? []).map(buildMeta);
    this.meta.forEach((m, i) => (this.ti[m.team] = i));
    this.cur = this.meta.map(() => ({ x: 0, y: 0, a: 0, z: 0, hull: 0, energy: 0, heat: 0, flags: 0, rule: -1, shield: 0, row: [] }));
    this.pal = paletteFor(replay.arena?.theme ?? '', opts.palette);
    if (opts.deals?.some((d) => d.status === 'accepted') && replay.result) {
      this.deals = new DealTracker(opts.deals, replay.result, this.events, opts.dealRules ?? DEFAULT_DEAL_RULES, (t) => this.meta[this.ti[t]]?.color ?? '#fff');
    }
    this.calls = (opts.calls ?? []).filter((c) => c && typeof c.t === 'number' && c.text).sort((a, b) => a.t - b.t);
    this.index();
    this.root = document.createElement('div');
    this.root.className = 'bt';
    this.root.innerHTML =
      this.meta.map((m, i) => this.panelHtml(m, i)).join('') +
      `<div class="bt-stage"><canvas></canvas>
        <div class="bt-clock"><b>0:00.0</b><span></span></div>
        <div class="bt-feed"></div>
        <div class="bt-countin" hidden></div>
        <div class="bt-legend" hidden><b>HOW TO READ THE PANELS</b><span><i class="lg-hull"></i>hull left</span><span class="lg-x"><i class="lg-en"></i>energy</span><span class="lg-x"><i class="lg-heat"></i>heat</span><span class="lg-x"><i class="lg-pip"></i>parts (dim = damaged, crossed = lost)</span><span><em>≥4.2</em>points banked so far, counting the worst place still possible</span><span><em>⇄</em>mutual truce · <em>→</em>one-way truce</span></div>
        <button class="bt-legend-btn" type="button" hidden title="How to read the panels" aria-label="How to read the panels">?</button>
        <button class="bt-paused" type="button" hidden>❚❚ PAUSED · tap to resume</button>
        <div class="bt-winner" hidden></div>
        <div class="bt-callout" hidden><span class="co-kick"></span><span class="co-text"></span></div>
        <div class="bt-call" hidden>${icon('mic', 'Commentary')}<span></span></div>
        ${this.opts.rule ? `<div class="bt-rule" title="League council rule in force">${icon('ballot')}<span>${esc(this.opts.rule)}</span></div>` : ''}
        <button class="bt-bigplay" type="button" aria-label="Play battle"><svg viewBox="0 0 24 24" width="38" height="38"><path d="M7 4v16l13-8z" fill="currentColor"/></svg><span>PLAY BATTLE</span></button>
      </div>
      <div class="bt-scrub"><span class="bt-time">0:00</span><input type="range" min="0" max="${this.duration.toFixed(2)}" step="0.05" value="0" aria-label="Battle timeline"><span class="bt-dur">${fmt(this.duration)}</span></div>`;
    host.appendChild(this.root);
    const q = (s: string) => this.root.querySelector(s) as HTMLElement;
    this.canvas = q('canvas') as HTMLCanvasElement;
    this.c = this.canvas.getContext('2d')!;
    this.legendBtn = q('.bt-legend-btn');
    this.legendBtn.addEventListener('click', (e) => { e.stopPropagation(); this.legendOpen = !this.legendOpen; });
    this.el = { clock: q('.bt-clock b'), sub: q('.bt-clock span'), feed: q('.bt-feed'), callout: q('.bt-callout'), coKick: q('.co-kick'), coText: q('.co-text'), big: q('.bt-bigplay'), countIn: q('.bt-countin'), time: q('.bt-time'), scrub: q('.bt-scrub input'), legend: q('.bt-legend'), paused: q('.bt-paused'), winner: q('.bt-winner'), call: q('.bt-call'), callTxt: q('.bt-call span') };
    this.el.winner.innerHTML = this.winnerHtml();
    this.root.querySelectorAll<HTMLElement>('.tp').forEach((p) => {
      const g = (s: string) => p.querySelector(s) as HTMLElement;
      this.panels.push({ root: p, hull: g('.hull i'), hullTxt: g('.hull span'), en: g('.en i'), heat: g('.heat i'), rule: g('.tp-rule'), deals: g('.tp-deals'), truce: g('.tp-truce'), pts: g('.tp-pts'), fb: g('.tp-fb'), ko: g('.tp-ko'), pips: [...p.querySelectorAll<HTMLElement>('.pip')] });
    });
    // "Play battle" plays this battle only; it does not switch on show-wide autoplay
    this.el.big.addEventListener('click', () => (this.opts.onPlayRequest ? this.opts.onPlayRequest() : this.play()));
    this.canvas.addEventListener('click', () => { this.focus = null; });
    this.el.paused.addEventListener('click', () => this.play());
    this.el.winner.addEventListener('click', () => { this.el.winner.classList.add('dim'); });
    this.el.scrub.addEventListener('input', () => this.seek(+(this.el.scrub as HTMLInputElement).value));
    this.ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.resize()) : null;
    this.ro?.observe(this.canvas.parentElement!);
    this.resize();
    this.seek(0);
    this.raf = requestAnimationFrame(this.frame);
    (window as unknown as { __battle?: BattleView }).__battle = this;
  }

  play() {
    if (this.t >= this.duration - 0.05) this.seek(0);
    if (this.t < 0.05) this.countIn = performance.now(); // short "3 · 2 · 1 · FIGHT" card before the clock starts
    this.playing = true; this.el.big.hidden = true;
  }
  pause() { this.playing = false; }
  setSpeed(n: number) { this.speed = n; }
  destroy() {
    cancelAnimationFrame(this.raf); this.ro?.disconnect(); this.root.remove();
    const w = window as unknown as { __battle?: BattleView };
    if (w.__battle === this) w.__battle = undefined;
  }

  seek(t: number) {
    this.st = { ei: 0, parts: {}, zones: new Map(), crates: new Map(), haz: {}, rule: {}, target: {}, ko: {}, dealt: {}, kills: {} };
    this.t = clamp(t, 0, this.duration);
    this.advance(this.t, false);
    this.ptc.length = 0; this.beams.length = 0; this.nums.clear(); this.pops.length = 0; this.fired.clear(); this.focus = null; this.shake = 0;
    this.hudAt = 0;
    this.camSnap = true;
    if (this.t > 0.05 && this.countIn) { this.countIn = 0; this.el.countIn.hidden = true; }
  }

  // ── precomputed, time-indexed overlays (so scrubbing needs no bookkeeping) ──
  private index() {
    const name = (t: string) => `${esc(this.meta[this.ti[t]]?.bot.name ?? t)}`;
    const chip = (t: string | null) => (t ? `<b style="color:${this.meta[this.ti[t]]?.color ?? '#fff'}">${esc(t)}</b>` : 'the arena');
    for (const e of this.events) {
      switch (e.e) {
        case 'hit':
          if (e.from && e.from !== e.to) this.finalDealt[e.from] = (this.finalDealt[e.from] ?? 0) + e.dmg;
          if (e.dmg >= 14 && this.decals.length < 500) this.decals.push({ t: e.t, x: e.x + (noise(e.t) - 0.5) * 0.5, y: e.y + (noise(e.t + 7) - 0.5) * 0.5, r: clamp(e.dmg / 70, 0.14, 0.7), hot: hitType(e) === 'thermal' });
          break;
        case 'ko':
          if (e.by) this.finalKills[e.by] = (this.finalKills[e.by] ?? 0) + 1;
          this.decals.push({ t: e.t, x: e.x, y: e.y, r: 1.3, hot: true });
          this.callouts.push({ t: e.t, dur: 3.4, kick: CAUSE[e.cause] ?? 'ELIMINATED', text: `${name(e.team)} · ${e.team}${e.by ? ` — finished by ${e.by}` : ''}`, col: this.meta[this.ti[e.team]]?.color ?? '#fff' });
          this.feed.push({ t: e.t, html: `${chip(e.team)} ${e.cause === 'pit' ? 'fell in the pit' : e.cause === 'countout' ? 'counted out' : e.cause === 'sudden_death' ? 'lost to the ring' : 'knocked out'}${e.by ? ` · ${chip(e.by)}` : ''}` });
          break;
        case 'part': if (e.state === 'destroyed') this.feed.push({ t: e.t, html: `${chip(e.team)} lost ${esc(e.name)}` }); break;
        case 'status': if (e.kind === 'flipped' || e.kind === 'stun') this.feed.push({ t: e.t, html: `${chip(e.team)} ${e.kind === 'stun' ? 'stunned' : 'flipped'}${e.by ? ` by ${chip(e.by)}` : ''}` }); break;
        case 'boom': this.decals.push({ t: e.t, x: e.x, y: e.y, r: clamp(e.r * 0.5, 0.3, 1.6), hot: true }); break;
        case 'hazard': this.hazEvents.add(e.id); break;
        case 'arena':
          this.callouts.push({ t: e.t, dur: 3.6, kick: e.kind === 'sudden_death' ? 'SUDDEN DEATH' : 'ARENA EVENT', text: e.text, col: e.kind === 'sudden_death' ? '#ff3b30' : this.pal.line });
          this.arenaFx.push({ t: e.t, end: e.t + (e.dur ?? 8), kind: e.kind });
          break;
        case 'crate':
          if (e.state === 'drop') this.callouts.push({ t: e.t, dur: 2.8, kick: 'SUPPLY DROP', text: `${e.crate} crate on the floor`, col: '#35d07f' });
          else this.feed.push({ t: e.t, html: `${chip(e.team ?? null)} took the ${esc(e.crate)} crate` });
          break;
        case 'note': this.callouts.push({ t: e.t, dur: 4, kick: 'COMMENTARY', text: e.text, col: '#8b96a5' }); break;
      }
    }
    if (this.deals) this.callouts.push(...this.deals.callouts);
    this.indexTruces();
    this.indexKos();
    this.callouts.sort((a, b) => a.t - b.t);
  }

  private winnerHtml(): string {
    const res = this.replay.result, win = res?.placements?.[0];
    if (!win) return '';
    const m = this.meta[this.ti[win]];
    const kos = this.events.filter((e): e is Extract<ReplayEvent, { e: 'ko' }> => e.e === 'ko');
    const last = kos[kos.length - 1];
    const lastTxt = last ? `Last knockout: ${esc(last.team)}${last.by ? ` by ${esc(last.by)}` : last.cause === 'pit' ? ' into the pit' : ''} at ${fmt(last.t)}` : 'No knockouts';
    const pts = res?.points?.[win]?.total;
    return `<div class="bw-card" style="--tc:${esc(m?.color ?? '#fff')}"><span class="bw-kick">WINNER</span><div class="bw-main">${flagSvg(win)}<div><b>${esc(win)}</b><span>${esc(m?.bot.name ?? '')}</span></div></div>
      <p class="bw-facts">${fmt(res?.duration ?? this.duration)} of fighting · ${lastTxt}${pts !== undefined ? ` · ${pts.toFixed(1)} pts` : ''}</p>${this.opts.why ? `<p class="bw-why">${esc(this.opts.why)}</p>` : ''}</div>`;
  }

  /** Truces: who refuses to attack whom, from t=0, and the moment each side's truce ends (with words for why). */
  private indexTruces() {
    const res = this.replay.result;
    const edges: TruceEdge[] = [];
    const add = (a: TeamId, b: TeamId) => { if (a !== b && this.ti[a] !== undefined && this.ti[b] !== undefined && !edges.some((x) => x.a === a && x.b === b)) edges.push({ a, b, t1: Infinity }); };
    if (res?.pacts?.length) for (const p of res.pacts) { add(p.a, p.b); if (p.kind === 'mutual') add(p.b, p.a); }
    else for (const x of this.opts.truces ?? []) add(x.a, x.b);
    if (!edges.length) return;
    const edge = (a: string, b: string) => edges.find((x) => x.a === a && x.b === b);
    const col = (t: string) => this.meta[this.ti[t]]?.color ?? '#fff';
    const kos = this.events.filter((e): e is Extract<ReplayEvent, { e: 'ko' }> => e.e === 'ko');
    const alive = (t: number) => this.meta.length - kos.filter((k) => k.t <= t).length;
    const deal = (a: string, b: string) => !!this.deals?.pactPairs.has([a, b].sort().join('|'));
    const say = (t: number, kick: string, text: string, c: string) => this.callouts.push({ t, dur: 4.2, kick, text, col: c });
    for (const e of this.events) {
      if (e.e !== 'truce') continue;
      const ab = edge(e.a, e.b), ba = edge(e.b, e.a);
      const wasMutual = !!ab && !!ba && ab.t1 > e.t && ba.t1 > e.t;
      if (e.state === 'broken') {
        if (ab && ab.t1 > e.t) ab.t1 = e.t;
        if (!deal(e.a, e.b) && e.t > 0.5) say(e.t, 'TRUCE ENDED', `${e.a}'s plan drops its ${wasMutual ? 'mutual ' : ''}truce with ${e.b} · ${alive(e.t)} bots left`, '#c9d1da');
        this.feed.push({ t: e.t, html: `<b style="color:${col(e.a)}">${esc(e.a)}</b> ends its truce with <b style="color:${col(e.b)}">${esc(e.b)}</b>` });
      } else if (e.state === 'retaliated') {
        if (ab && ab.t1 > e.t) ab.t1 = e.t;
        if (!deal(e.a, e.b)) say(e.t, 'TRUCE BROKEN', `${e.b} hit ${e.a} — ${e.a} hits back`, '#ff3b30');
        this.feed.push({ t: e.t, html: `<b style="color:${col(e.b)}">${esc(e.b)}</b> hit <b style="color:${col(e.a)}">${esc(e.a)}</b>: truce broken` });
      } else if (e.state === 'betrayed') {
        if (ab && ab.t1 > e.t) ab.t1 = e.t;
        if (ba && ba.t1 > e.t) ba.t1 = e.t;
        if (!deal(e.a, e.b)) say(e.t, 'TRUCE BROKEN', `${e.a} hit ${e.b}`, '#ff3b30');
        this.feed.push({ t: e.t, html: `<b style="color:${col(e.a)}">${esc(e.a)}</b> hit <b style="color:${col(e.b)}">${esc(e.b)}</b>: truce broken` });
      }
    }
    // natural ends: only truce partners left (engine highlight), or a partner is out
    const said = new Set<string>();
    for (const h of res?.highlights ?? []) {
      const m = /Only truce partners remain\W+(\w+) and (\w+)/.exec(h.text);
      if (!m) continue;
      const t = h.t;
      for (const x of [edge(m[1], m[2]), edge(m[2], m[1])]) if (x && x.t1 > t) x.t1 = t;
      const key = [m[1], m[2]].sort().join('|');
      if (said.has(key)) continue;
      said.add(key);
      say(t + 0.02, 'TRUCE ENDED', `only truce partners left — ${m[1]} and ${m[2]} fight · ${alive(t)} bots left`, '#c9d1da');
    }
    for (const k of kos) for (const x of edges) if ((x.a === k.team || x.b === k.team) && x.t1 > k.t) x.t1 = k.t;
    this.truces = edges;
  }

  /** Knockout clusters (3+ inside 6 s) get slow motion; the bounty leader going down gets a banner. */
  private indexKos() {
    const res = this.replay.result;
    this.koT = this.events.filter((e): e is Extract<ReplayEvent, { e: 'ko' }> => e.e === 'ko').map((e) => ({ team: e.team, t: e.t }));
    const ks = this.koT.map((k) => k.t);
    for (let i = 0; i < ks.length; i++) {
      let j = i;
      while (j + 1 < ks.length && ks[j + 1] - ks[i] <= 6) j++;
      if (j - i + 1 >= 3) {
        const c = { t0: ks[i] - 1.2, t1: ks[j] + 0.8, n: j - i + 1, span: ks[j] - ks[i] };
        const last = this.clusters[this.clusters.length - 1];
        if (last && c.t0 <= last.t1) { last.t1 = c.t1; last.n = Math.max(last.n, c.n); last.span = Math.max(last.span, c.span); } else this.clusters.push(c);
        i = j;
      }
    }
    // placement points by finishing rank (rank 1 = winner), read from the result itself
    const pl = res?.placements ?? [];
    this.placePts = pl.map((t) => res?.points?.[t]?.placement ?? 0);
    // first knockout (credited): knife banner + a knife on that team's panel from then on
    const fbTeam = res?.firstBlood;
    const fko = this.events.find((e): e is Extract<ReplayEvent, { e: 'ko' }> => e.e === 'ko' && !!e.by && (fbTeam === undefined || e.by === fbTeam));
    if (fko?.by && fbTeam !== null) {
      this.fb = { team: fko.by, t: fko.t };
      const bonus = res?.points?.[fko.by]?.first;
      this.callouts.push({ t: fko.t + 1.0, dur: 3.6, kick: 'FIRST KO', text: `${fko.by} draws first blood${bonus ? ` · +${bonus.toFixed(1)} pts` : ''}`, col: '#ff5a4a', ic: 'knife' });
    }
    const targets = this.opts.bounty ?? [];
    for (const e of this.events) {
      const tg = e.e === 'ko' ? targets.find((x) => x.team === e.team) : undefined;
      if (e.e !== 'ko' || !tg) continue;
      const by = e.by, paid = by ? (res?.points?.[by]?.bounty ?? 0) > 0 : false;
      this.callouts.push({ t: e.t + 1.2, dur: 4.6, kick: paid ? 'BOUNTY' : 'LEADER DOWN', text: paid && by ? `${e.team} ${tg.label} — ${by} collects the bounty` : `${e.team} ${tg.label} and is out — no bounty paid`, col: '#f5b301' });
    }
  }

  /** Live truces for one team at time t: mutual partners and one-way refusals in each direction. */
  private trucesAt(team: string, t: number) {
    const on = (a: string, b: string) => this.truces.some((x) => x.a === a && x.b === b && t < x.t1);
    const mutual: string[] = [], mine: string[] = [], theirs: string[] = [];
    for (const m of this.meta) {
      const o = m.team;
      if (o === team) continue;
      const ab = on(team, o), ba = on(o, team);
      if (ab && ba) mutual.push(o); else if (ab) mine.push(o); else if (ba) theirs.push(o);
    }
    return { mutual, mine, theirs };
  }

  private truceLine(team: TeamId, t: number): string {
    const { mutual, mine, theirs } = this.trucesAt(team, t);
    const c = (x: string) => `<b style="color:${esc(this.meta[this.ti[x]]?.color ?? '#fff')}">${esc(x)}</b>`;
    const out: string[] = [];
    if (mutual.length) out.push(`<span class="tc-m" title="Truce, mutual: both plans refuse to attack each other">${icon('peace', 'Truce')}⇄ ${mutual.map(c).join(' ')}</span>`);
    if (mine.length) out.push(`<span class="tc-o" title="Truce, one-way: this plan refuses to attack them">${icon('peace', 'Truce')}→ ${mine.map(c).join(' ')}</span>`);
    if (theirs.length) out.push(`<span class="tc-i" title="Their plan refuses to attack this bot">← ${theirs.map(c).join(' ')} <i>won't attack</i></span>`);
    return out.join('');
  }

  /** Points a team has banked at the current moment; alive bots also bank the worst placement still possible. */
  private banked(team: string): { v: number; atLeast: boolean } {
    const p = this.replay.result?.points?.[team as TeamId];
    if (!p) return { v: 0, atLeast: false };
    const dealt = this.finalDealt[team] ? (this.st.dealt[team] ?? 0) / this.finalDealt[team] : 0;
    const kills = this.finalKills[team] ? (this.st.kills[team] ?? 0) / this.finalKills[team] : 0;
    const base = p.damage * dealt + (p.kills + p.bounty) * kills;
    if (this.st.ko[team] || this.t >= this.duration - 0.05) return { v: base + p.placement, atLeast: false };
    const left = this.meta.length - Object.keys(this.st.ko).length;
    return { v: base + (this.placePts[left - 1] ?? 0), atLeast: true };
  }

  private apply(e: ReplayEvent) {
    const st = this.st;
    switch (e.e) {
      case 'part': (st.parts[e.team] ??= {})[e.slot] = e.state; break;
      case 'zone_add': st.zones.set(e.id, { zone: e.zone, x: e.x, y: e.y, r: e.r, t0: e.t, end: e.t + (e.dur > 0 ? e.dur : 9999) }); break;
      case 'zone_del': st.zones.delete(e.id); break;
      case 'crate': if (e.state === 'drop') st.crates.set(e.id, { x: e.x, y: e.y, crate: e.crate, t0: e.t }); else st.crates.delete(e.id); break;
      case 'hazard': st.haz[e.id] = e.state; break;
      case 'rule': st.rule[e.team] = e.label; st.target[e.team] = e.target ?? null; break;
      case 'ko': st.ko[e.team] = { t: e.t, by: e.by, cause: e.cause }; if (e.by) st.kills[e.by] = (st.kills[e.by] ?? 0) + 1; break;
      case 'hit': if (e.from && e.from !== e.to) st.dealt[e.from] = (st.dealt[e.from] ?? 0) + e.dmg; break;
    }
  }

  private advance(to: number, live: boolean) {
    const ev = this.events, st = this.st;
    while (st.ei < ev.length && ev[st.ei].t <= to) {
      const e = ev[st.ei++];
      if (live) this.fx(e);
      this.apply(e);
    }
  }

  private burst(x: number, y: number, n: number, col: string, kind: number, speed: number, life: number, size: number) {
    for (let i = 0; i < n && this.ptc.length < 700; i++) {
      const a = Math.random() * TAU, v = speed * (0.3 + Math.random());
      this.ptc.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: life * (0.5 + Math.random() * 0.7), max: life * 1.2, size: size * (0.6 + Math.random() * 0.8), col, kind, rot: Math.random() * TAU });
    }
  }
  private ring(x: number, y: number, r: number, col: string, life = 0.5) { this.ptc.push({ x, y, vx: 0, vy: 0, life, max: life, size: r, col, kind: 5, rot: 0 }); }

  /** Transient effects, only when events stream past in real time. */
  private fx(e: ReplayEvent) {
    const at = (team: string) => this.cur[this.ti[team]];
    switch (e.e) {
      case 'hit': {
        const ty = hitType(e), n = Math.min(14, 2 + Math.round(e.dmg / 5));
        if (ty === 'thermal') this.burst(e.x, e.y, n, '#ff9a3c', 1, 2.2, 0.7, 0.07);
        else if (ty === 'electric') this.burst(e.x, e.y, n, '#9fd4ff', 0, 5, 0.25, 0.035);
        else this.burst(e.x, e.y, n, ty === 'pierce' ? '#fff2c2' : '#ffd166', 0, 6, 0.35, 0.03);
        const now = performance.now(), cur = this.nums.get(e.to);
        // one number per victim: hits within ~0.4 s merge; a long scrum starts a fresh number every 1.6 s
        if (cur && now - cur.w < 400 / Math.max(1, this.speed * 0.5) && now - cur.w0 < 1600) { cur.v += e.dmg; cur.w = now; } else this.nums.set(e.to, { v: e.dmg, w: now, w0: now });
        if (e.dmg >= 25) this.shake = Math.min(0.5, this.shake + e.dmg / 220);
        // a brief, light push-in on the biggest hits (at most one every 8 s of battle time; KOs take priority)
        if (e.dmg >= 45 && !this.focus && e.t - this.lastBigHit > 8) { this.lastBigHit = e.t; this.focus = { x: e.x, y: e.y, w0: now, dur: 1100 / Math.max(1, this.speed * 0.6), amp: 0.45 }; }
        break;
      }
      case 'ko': {
        const col = this.meta[this.ti[e.team]]?.color ?? '#fff';
        this.burst(e.x, e.y, 26, col, 3, 6, 1.4, 0.16); this.burst(e.x, e.y, 18, '#ffb347', 4, 4, 0.8, 0.22); this.burst(e.x, e.y, 10, '#666', 2, 1.5, 2, 0.5);
        this.ring(e.x, e.y, 2.6, '#ffffff', 0.6); this.shake = 0.7;
        this.focus = { x: e.x, y: e.y, w0: performance.now(), dur: 2200 / Math.max(1, this.speed * 0.6), amp: 1 };
        break;
      }
      case 'part': if (e.state === 'destroyed') { const s = at(e.team); if (s) this.burst(s.x, s.y, 7, '#aab3bd', 3, 4, 0.9, 0.09); } break;
      case 'fire':
        this.fired.set(e.team + e.slot, e.t);
        if (e.kind === 'gun' || e.kind === 'harpoon') this.burst(e.x + Math.cos(e.angle) * 0.35, e.y + Math.sin(e.angle) * 0.35, 3, '#fff3b0', 4, 1.2, 0.12, 0.12);
        break;
      case 'zone_del': if (e.boom) { const z = this.st.zones.get(e.id); if (z) { this.burst(z.x, z.y, 16, '#ffb347', 4, 4.5, 0.6, 0.2); this.ring(z.x, z.y, z.r + 0.8, '#ffd9a0'); this.shake = Math.min(0.6, this.shake + 0.25); } } break;
      case 'boom': {
        const cold = /emp|shock|tesla/i.test(e.kind);
        this.ring(e.x, e.y, Math.max(0.6, e.r), cold ? '#8fd0ff' : '#ffd9a0', 0.55);
        this.burst(e.x, e.y, 12, cold ? '#bfe3ff' : '#ffb347', cold ? 0 : 4, cold ? 7 : 4, 0.5, cold ? 0.04 : 0.2);
        this.shake = Math.min(0.6, this.shake + e.r * 0.08);
        break;
      }
      case 'beam': this.beams.push({ t: e.t, x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2, kind: e.kind, team: e.team }); break;
      case 'module': { const s = at(e.team); if (s && e.state === 'on') this.ring(s.x, s.y, 1.3, e.kind === 'repair' ? '#35d07f' : e.kind === 'shield' ? '#7fdcff' : '#f5d27a', 0.45); break; }
      case 'crate': if (e.state === 'taken') { this.ring(e.x, e.y, 1.4, '#35d07f'); this.burst(e.x, e.y, 10, '#b6f5d0', 0, 4, 0.5, 0.04); } break;
      case 'status': this.pops.push({ team: e.team, text: STATUS_TXT[e.kind] ?? String(e.kind).toUpperCase(), w0: performance.now() }); break;
    }
  }

  private sample(t: number) {
    const fr = this.replay.frames ?? [], n = fr.length;
    if (!n) return;
    // Frames are ~dt apart but the first one is offset: locate by timestamp, then interpolate.
    const dt = this.replay.dt || 0.05;
    let i0 = clamp(Math.floor((t - (fr[1]?.t ?? this.t0)) / dt) + 1, 0, n - 1);
    while (i0 < n - 1 && fr[i0 + 1].t <= t) i0++;
    while (i0 > 0 && fr[i0].t > t) i0--;
    const i1 = Math.min(n - 1, i0 + 1);
    const A = fr[i0], B = fr[i1];
    const k = B.t > A.t ? clamp((t - A.t) / (B.t - A.t), 0, 1) : 0;
    for (let i = 0; i < this.meta.length; i++) {
      const a = A.b[i], b = B.b[i] ?? a, s = this.cur[i];
      if (!a) continue;
      s.x = lerp(a[0], b[0], k) / 100; s.y = lerp(a[1], b[1], k) / 100; s.a = lerpAngle(a[2] / 1000, b[2] / 1000, k); s.z = lerp(a[3], b[3], k) / 100;
      const near = k < 0.5 ? a : b;
      s.hull = near[4]; s.energy = near[5]; s.heat = near[6]; s.flags = near[7]; s.rule = near[8] ?? -1; s.shield = near[9] ?? 0; s.row = near;
    }
    this.projs.length = 0;
    const pa = A.p ?? [], pb = B.p ?? [], at = new Map<number, number>();
    for (let j = 0; j + 4 < pb.length; j += 5) at.set(pb[j], j);
    for (let j = 0; j + 4 < pa.length; j += 5) {
      const jb = at.get(pa[j]), kind = this.replay.projKinds?.[pa[j + 1]] ?? 'slug';
      if (jb === undefined) { if (k < 0.5) this.projs.push({ x: pa[j + 2] / 100, y: pa[j + 3] / 100, z: pa[j + 4] / 100, kind, dir: this.phase.get('p' + pa[j]) ?? 0 }); continue; }
      const dx = pb[jb + 2] - pa[j + 2], dy = pb[jb + 3] - pa[j + 3];
      const dir = dx || dy ? Math.atan2(dy, dx) : this.phase.get('p' + pa[j]) ?? 0;
      this.phase.set('p' + pa[j], dir);
      this.projs.push({ x: lerp(pa[j + 2], pb[jb + 2], k) / 100, y: lerp(pa[j + 3], pb[jb + 3], k) / 100, z: lerp(pa[j + 4], pb[jb + 4], k) / 100, kind, dir });
    }
  }

  private resize() {
    const p = this.canvas.parentElement!;
    this.cw = Math.max(50, p.clientWidth); this.ch = Math.max(50, p.clientHeight);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.cw * this.dpr); this.canvas.height = Math.round(this.ch * this.dpr);
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - this.last) / 1000 || 0);
    this.last = now;
    this.wallDt = dt;
    let slow = 1, fz = 0;
    if (this.focus) {
      const k = (now - this.focus.w0) / this.focus.dur;
      if (k >= 1) this.focus = null; else { fz = Math.sin(Math.PI * k) * this.focus.amp; slow = lerp(1, 0.22, fz); }
    }
    let holding = false;
    if (this.countIn) {
      const ms = (now - this.countIn) * Math.max(1, this.speed * 0.5);
      const step = Math.floor(ms / 650);
      const txt = step < 3 ? String(3 - step) : step === 3 ? 'FIGHT!' : '';
      holding = this.playing && step < 3;
      if (!this.playing || step > 3) { this.countIn = 0; this.el.countIn.hidden = true; }
      else if (this.el.countIn.textContent !== txt) { this.el.countIn.textContent = txt; this.el.countIn.hidden = false; this.el.countIn.classList.toggle('go', step === 3); this.el.countIn.style.animation = 'none'; void this.el.countIn.offsetWidth; this.el.countIn.style.animation = ''; }
    }
    if (this.playing && this.inCluster(this.t)) slow *= 0.45; // a burst of knockouts plays at under half speed
    if (this.playing && !holding) {
      const nt = Math.min(this.duration, this.t + dt * this.speed * slow);
      this.advance(nt, true);
      this.t = nt;
      if (nt >= this.duration) { this.playing = false; this.opts.onEnd?.(); }
    }
    this.sample(this.t);
    this.draw(this.playing ? dt * slow : 0, fz);
    if (now - this.hudAt > 110) { this.hudAt = now; this.hud(); }
  };

  /** Broadcast camera: frames the bots still fighting, eased; never zooms out past the whole arena. */
  private camera(W: number, H: number, pad: number) {
    const A = this.replay.arena;
    const fitC = Math.min((W - pad * 2) / (A.width + 1.2), (H - pad * 2) / (A.height + 1.2));
    // a tall (phone portrait) view would leave empty bands above and below the arena: the follow camera may zoom
    // towards "cover" there, and only drops back to the whole-arena shot when the bots spread out
    const cover = Math.max((W - pad * 2) / (A.width + 1.2), (H - pad * 2) / (A.height + 1.2));
    const tall = H / W > (A.height / A.width) * 1.25;
    const fit = tall ? Math.min(cover, fitC * 1.8) : fitC;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0;
    for (const s of this.cur) {
      if (!(s.flags & BotFlag.alive)) continue;
      n++; x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x); y1 = Math.max(y1, s.y);
    }
    let tx = A.width / 2, ty = A.height / 2, ts = this.t > 1.5 ? fit : fitC;
    if (n > 0 && this.t > 1.5) {
      const m = 4.5, bw = Math.max(x1 - x0 + m * 2, 15), bh = Math.max(y1 - y0 + m * 2, 15 * 0.6);
      ts = clamp(Math.min((W - pad * 2) / bw, (H - pad * 2) / bh), fit, fit * 2.2);
      const vw = (W - pad * 2) / ts, vh = (H - pad * 2) / ts;
      tx = clamp((x0 + x1) / 2, Math.min(A.width / 2, vw / 2 - 0.6), Math.max(A.width / 2, A.width - vw / 2 + 0.6));
      ty = clamp((y0 + y1) / 2, Math.min(A.height / 2, vh / 2 - 0.6), Math.max(A.height / 2, A.height - vh / 2 + 0.6));
    }
    const c = this.cam;
    if (this.debugCam) { const d = this.debugCam; c.x = d.x; c.y = d.y; c.s = fitC * d.zoom; return c; }
    if (!c.s || this.camSnap) { c.x = tx; c.y = ty; c.s = ts; this.camSnap = false; }
    else {
      const k = 1 - Math.exp(-this.wallDt * 1.4);
      c.x = lerp(c.x, tx, k); c.y = lerp(c.y, ty, k); c.s = lerp(c.s, ts, k);
    }
    // hard rule: the easing may lag, but every live bot stays in frame (2 m margin for the body and its name tag)
    this.liveBox = n > 0 ? { x0, y0, x1, y1 } : null;
    if (n > 0) {
      const m = 2.2;
      const bw = x1 - x0 + m * 2, bh = y1 - y0 + m * 2;
      c.s = Math.max(Math.min(c.s, (W - pad * 2) / bw, (H - pad * 2) / bh), fitC * 0.98);
      const vw = (W - pad * 2) / c.s, vh = (H - pad * 2) / c.s;
      if (bw <= vw) c.x = clamp(c.x, x1 + m - vw / 2, x0 - m + vw / 2);
      if (bh <= vh) c.y = clamp(c.y, y1 + m - vh / 2, y0 - m + vh / 2);
    }
    return c;
  }

  // ───────────── drawing ─────────────
  private draw(dt: number, fz: number) {
    const c = this.c, A = this.replay.arena, t = this.t, W = this.cw, H = this.ch, dpr = this.dpr;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#07090b'; c.fillRect(0, 0, W, H);
    const pad = W < 600 ? 8 : 22;
    const cam = this.camera(W, H, pad);
    let S = Math.min(cam.s * (1 + 0.6 * fz), Math.max(cam.s, Math.min(W, H) / 9));
    let cx = lerp(cam.x, this.focus?.x ?? cam.x, fz * 0.6), cy = lerp(cam.y, this.focus?.y ?? cam.y, fz * 0.6);
    if (!this.debugCam) {
      // never show empty floor beyond the walls when the view is smaller than the arena (punch-ins near an edge included)
      const vw = W / S, vh = H / S, mg = 0.8;
      cx = vw >= A.width + mg * 2 ? A.width / 2 : clamp(cx, vw / 2 - mg, A.width - vw / 2 + mg);
      cy = vh >= A.height + mg * 2 ? A.height / 2 : clamp(cy, vh / 2 - mg, A.height - vh / 2 + mg);
      // every living bot stays in view, punch-ins included (a 2.5 m margin covers the body and its name tag)
      const lb = this.liveBox;
      if (lb) {
        const m = 2.5, bw = lb.x1 - lb.x0 + m * 2, bh = lb.y1 - lb.y0 + m * 2;
        const fitS = Math.min((W - pad * 2) / bw, (H - pad * 2) / bh);
        if (S > fitS) S = Math.max(fitS, cam.s * 0.98 > fitS ? fitS : cam.s);
        const vw2 = (W - pad * 2) / S, vh2 = (H - pad * 2) / S;
        if (bw <= vw2) cx = clamp(cx, lb.x1 + m - vw2 / 2, lb.x0 - m + vw2 / 2); else cx = (lb.x0 + lb.x1) / 2;
        if (bh <= vh2) cy = clamp(cy, lb.y1 + m - vh2 / 2, lb.y0 - m + vh2 / 2); else cy = (lb.y0 + lb.y1) / 2;
      }
    }
    this.shake *= 0.88;
    const shx = (Math.random() - 0.5) * this.shake * 22 * (dt > 0 ? 1 : 0), shy = (Math.random() - 0.5) * this.shake * 22 * (dt > 0 ? 1 : 0);
    const ox = W / 2 - cx * S + shx, oy = H / 2 - cy * S + shy;
    this.lastView = { S, ox, oy, W, H, fz };
    c.setTransform(dpr * S, 0, 0, dpr * S, dpr * ox, dpr * oy);
    c.lineCap = 'butt'; c.lineJoin = 'miter';
    drawArena(c, A, this.pal, t, (h) => (this.hazEvents.has(h.id) ? this.st.haz[h.id] ?? hazStateAt(h, t) : hazStateAt(h, t)));

    // decals
    for (const d of this.decals) {
      if (d.t > t) break;
      c.beginPath(); c.arc(d.x, d.y, d.r, 0, TAU); c.fillStyle = d.hot ? 'rgba(0,0,0,.32)' : 'rgba(0,0,0,.2)'; c.fill();
      if (!d.hot) { c.strokeStyle = 'rgba(210,215,225,.16)'; c.lineWidth = 0.03; c.beginPath(); c.moveTo(d.x - d.r, d.y - d.r * 0.4); c.lineTo(d.x + d.r, d.y + d.r * 0.5); c.stroke(); }
    }
    // zones
    for (const [id, z] of this.st.zones) { if (t > z.end) { this.st.zones.delete(id); continue; } this.drawZone(c, z, t, id); }
    // crates
    for (const cr of this.st.crates.values()) {
      const k = clamp((t - cr.t0) / 0.6, 0, 1), sc = 1 + (1 - k) * 1.6;
      c.save(); c.translate(cr.x, cr.y); c.scale(sc, sc); c.globalAlpha = 0.3 + 0.7 * k;
      c.fillStyle = '#7a5c2e'; c.fillRect(-0.45, -0.45, 0.9, 0.9); c.lineWidth = 0.07; c.strokeStyle = '#f5d27a'; c.strokeRect(-0.45, -0.45, 0.9, 0.9);
      c.beginPath(); c.moveTo(-0.45, -0.45); c.lineTo(0.45, 0.45); c.moveTo(0.45, -0.45); c.lineTo(-0.45, 0.45); c.stroke();
      c.fillStyle = ({ repair: '#35d07f', energy: '#ffd84a', ammo: '#c9d1da', overcharge: '#ff8a1f', shield: '#7fdcff' } as Record<string, string>)[cr.crate] ?? '#fff';
      c.fillRect(-0.2, -0.2, 0.4, 0.4);
      c.beginPath(); c.arc(0, 0, 0.75 + 0.2 * Math.sin(t * 5), 0, TAU); c.strokeStyle = 'rgba(245,210,122,.5)'; c.lineWidth = 0.05; c.stroke();
      c.restore();
    }
    // sudden-death ring
    const sd = A.suddenDeath;
    if (sd && t >= sd.start) {
      const k = Math.min(1, (t - sd.start) / Math.max(1, sd.end - sd.start)), r0 = Math.hypot(A.width, A.height) / 2, r = r0 + (sd.minRadius - r0) * k;
      c.save(); c.beginPath(); c.rect(0, 0, A.width, A.height); c.clip();
      c.beginPath(); c.rect(0, 0, A.width, A.height); c.arc(A.width / 2, A.height / 2, r, 0, TAU);
      c.fillStyle = `rgba(255,30,20,${0.17 + 0.06 * Math.sin(t * 6)})`; c.fill('evenodd');
      c.beginPath(); c.arc(A.width / 2, A.height / 2, r, 0, TAU); c.lineWidth = 0.16; c.strokeStyle = '#ff3b30'; c.setLineDash([0.55, 0.35]); c.lineDashOffset = -t * 1.5; c.stroke();
      c.restore();
    }
    // bots: wrecks first, then by height
    const order = this.meta.map((_, i) => i).sort((a, b) => ((this.cur[a].flags & 1) - (this.cur[b].flags & 1)) || this.cur[a].z - this.cur[b].z);
    for (const i of order) this.drawBot(c, i, t, dt);
    // projectiles
    for (const p of this.projs) this.drawProj(c, p, t);
    // beams
    this.beams = this.beams.filter((b) => t >= b.t && t - b.t < 0.1);
    for (const b of this.beams) {
      const col = this.meta[this.ti[b.team]]?.color ?? '#fff';
      c.save(); c.lineCap = 'round';
      if (b.kind === 'arc') { c.strokeStyle = 'rgba(140,200,255,.5)'; c.lineWidth = 0.12; zap(c, b.x1, b.y1, b.x2, b.y2, Math.floor(t * 30), 0.3); c.strokeStyle = '#f1f9ff'; c.lineWidth = 0.04; zap(c, b.x1, b.y1, b.x2, b.y2, Math.floor(t * 30), 0.3); }
      else if (b.kind === 'tether') { c.strokeStyle = '#b9c2cc'; c.lineWidth = 0.05; c.setLineDash([0.16, 0.08]); c.beginPath(); c.moveTo(b.x1, b.y1); c.lineTo(b.x2, b.y2); c.stroke(); }
      else { c.globalCompositeOperation = 'lighter'; c.strokeStyle = col; c.globalAlpha = 0.45; c.lineWidth = 0.22; c.beginPath(); c.moveTo(b.x1, b.y1); c.lineTo(b.x2, b.y2); c.stroke(); c.globalAlpha = 1; c.strokeStyle = '#fff'; c.lineWidth = 0.06; c.stroke(); c.beginPath(); c.arc(b.x2, b.y2, 0.16, 0, TAU); c.fillStyle = '#fff'; c.fill(); }
      c.restore();
    }
    this.drawParticles(c, dt);

    // ── screen space ──
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const fxe of this.arenaFx) {
      if (t < fxe.t || t > fxe.end) continue;
      if (fxe.kind === 'blackout') { const g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.2, W / 2, H / 2, Math.max(W, H) * 0.7); g.addColorStop(0, 'rgba(0,0,0,.25)'); g.addColorStop(1, 'rgba(0,0,0,.82)'); c.fillStyle = g; c.fillRect(0, 0, W, H); }
      else if (fxe.kind === 'storm') { c.fillStyle = 'rgba(160,200,255,.07)'; for (let i = 0; i < 7; i++) c.fillRect(0, noise(Math.floor(t * 20) + i) * H, W, 2 + noise(i + t) * 5); }
      else if (fxe.kind === 'slick') { c.fillStyle = 'rgba(140,190,255,.06)'; c.fillRect(0, 0, W, H); }
      else if (fxe.kind === 'overdrive' || fxe.kind === 'hazard_surge') { c.strokeStyle = fxe.kind === 'overdrive' ? `rgba(255,138,31,${0.35 + 0.3 * Math.sin(t * 9)})` : `rgba(245,179,1,${0.35 + 0.3 * Math.sin(t * 9)})`; c.lineWidth = 6; c.strokeRect(3, 3, W - 6, H - 6); }
    }
    // truce tethers: a faint dashed link between bots whose plans refuse to attack each other
    if (this.truces.length) {
      c.save(); c.setLineDash([5, 6]); c.lineWidth = 1.5; c.strokeStyle = 'rgba(143,194,255,.45)';
      for (const x of this.truces) {
        if (t >= x.t1 || x.a > x.b || !this.truces.some((y) => y.a === x.b && y.b === x.a && t < y.t1)) continue;
        const p = this.cur[this.ti[x.a]], q = this.cur[this.ti[x.b]];
        if (!p || !q) continue;
        c.beginPath(); c.moveTo(ox + p.x * S, oy + p.y * S); c.lineTo(ox + q.x * S, oy + q.y * S); c.stroke();
      }
      c.restore();
    }
    const minor = this.minorBots();
    const wall = performance.now();
    const dmgLabels: { x: number; y: number; txt: string; size: number; alpha: number }[] = [];
    const tagRects: { x0: number; x1: number; y0: number; y1: number }[] = [];
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let i = 0; i < this.meta.length; i++) {
      const m = this.meta[i], s = this.cur[i], alive = (s.flags & 1) !== 0;
      const sx = ox + s.x * S, sy = oy + (s.y - s.z * 0.3) * S, top = sy - m.r * S - 11;
      if (!alive && this.st.ko[m.team]?.cause === 'pit') continue;
      c.globalAlpha = alive ? (s.flags & BotFlag.cloaked ? 0.4 : minor.has(i) ? 0.5 : 1) : 0.4;
      tagRects.push({ x0: sx - 22, x1: sx + 24, y0: top - 7, y1: top + 11 });
      const img = flagImage(m.team);
      if (img.complete && img.naturalWidth) { c.drawImage(img, sx - 21, top - 5, 15, 10); c.strokeStyle = 'rgba(0,0,0,.6)'; c.lineWidth = 1; c.strokeRect(sx - 21.5, top - 5.5, 16, 11); }
      c.font = `700 12px ${FONT}`; c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.75)'; c.strokeText(m.team, sx + 8, top + 0.5); c.fillStyle = alive ? '#fff' : '#9aa4b1'; c.fillText(m.team, sx + 8, top + 0.5);
      if (alive) { const fr = clamp(s.hull / (m.bot.maxHull || 1), 0, 1); c.fillStyle = 'rgba(0,0,0,.65)'; c.fillRect(sx - 17, top + 7, 34, 3); c.fillStyle = fr > 0.5 ? '#3ddc84' : fr > 0.25 ? '#f5b301' : '#ff4d4d'; c.fillRect(sx - 17, top + 7, 34 * fr, 3); }
      if (alive && this.truces.length && !minor.has(i)) {
        const tr = this.trucesAt(m.team, t), bits = [...tr.mutual.map((x) => `⇄${x}`), ...tr.mine.map((x) => `→${x}`)];
        if (bits.length) {
          const txt = bits.join(' ');
          c.font = `700 11px ${FONT}`; c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.8)'; c.strokeText(txt, sx, top + 17); c.fillStyle = '#9fcbff'; c.fillText(txt, sx, top + 17);
          const tw = c.measureText(txt).width / 2 + 2;
          tagRects[tagRects.length - 1] = { x0: Math.min(sx - 22, sx - tw), x1: Math.max(sx + 24, sx + tw), y0: top - 7, y1: top + 23 };
        }
      }
      c.globalAlpha = 1;
      const num = this.nums.get(m.team);
      if (num) {
        const age = (wall - num.w) / 1000;
        if (age > 1.1) this.nums.delete(m.team);
        else if (minor.has(i) && num.v < 15) { /* the side fight keeps only its big numbers */ }
        else {
          const rise = Math.min(1.1, (wall - num.w0) / 1000) * 14; // bounded: the number stays beside its victim
          const size = Math.round(clamp(13 + num.v / 7, 13, 28));
          dmgLabels.push({ x: sx + m.r * S + 16, y: sy - rise, txt: `-${Math.round(num.v)}`, size, alpha: clamp(1.6 - age * 1.5, 0, 1) });
        }
      }
    }
    // damage numbers: keep them inside the arena frame and on screen, and push overlapping ones apart
    {
      const fx0 = Math.max(4, ox), fx1 = Math.min(W - 4, ox + A.width * S), fy0 = Math.max(4, oy), fy1 = Math.min(H - 4, oy + A.height * S);
      const placed: { x0: number; x1: number; y0: number; y1: number }[] = [...tagRects, this.clockRect, this.feedRect];
      dmgLabels.sort((a, b) => a.y - b.y);
      for (const d of dmgLabels) {
        c.font = `800 ${d.size}px ${FONT}`;
        const w = c.measureText(d.txt).width + 4, h = d.size + 2;
        let x = clamp(d.x, fx0 + w / 2, Math.max(fx0 + w / 2, fx1 - w / 2)), y = clamp(d.y, fy0 + h / 2, Math.max(fy0 + h / 2, fy1 - h / 2));
        for (let k = 0; k < 12; k++) {
          const hit = placed.find((r) => x - w / 2 < r.x1 && x + w / 2 > r.x0 && y - h / 2 < r.y1 && y + h / 2 > r.y0);
          if (!hit) break;
          y = hit.y1 + h / 2 + 1;
          if (y + h / 2 > fy1) { y = clamp(d.y, fy0 + h / 2, fy1 - h / 2); x = hit.x1 + w / 2 + 2; }
        }
        placed.push({ x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 });
        c.globalAlpha = d.alpha; c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.8)'; c.strokeText(d.txt, x, y); c.fillStyle = '#ffd166'; c.fillText(d.txt, x, y); c.globalAlpha = 1;
      }
    }
    this.pops = this.pops.filter((p) => wall - p.w0 < 1300);
    for (const p of this.pops) {
      const i = this.ti[p.team]; if (i === undefined) continue;
      const s = this.cur[i], age = (wall - p.w0) / 1300;
      c.globalAlpha = 1 - age * age; c.font = `800 12px ${FONT}`; c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.8)';
      const x = ox + s.x * S, y = oy + s.y * S + this.meta[i].r * S + 12 + age * 10;
      c.strokeText(p.text, x, y); c.fillStyle = '#ffe066'; c.fillText(p.text, x, y); c.globalAlpha = 1;
    }
  }

  private drawZone(c: C2D, z: Zone, t: number, id: number) {
    const fade = clamp((t - z.t0) / 0.3, 0, 1) * clamp((z.end - t) / 0.8, 0, 1);
    const disc = (fill: string, r = z.r) => { c.beginPath(); c.arc(z.x, z.y, r, 0, TAU); c.fillStyle = fill; c.fill(); };
    c.save(); c.globalAlpha = fade;
    switch (z.zone) {
      case 'oil': disc('rgba(28,22,14,.6)'); disc('rgba(150,90,220,.14)', z.r * 0.6); disc('rgba(60,190,200,.1)', z.r * 0.3); c.beginPath(); c.arc(z.x - z.r * 0.2, z.y - z.r * 0.2, z.r * 0.5, 3.6, 5.2); c.strokeStyle = 'rgba(160,140,230,.35)'; c.lineWidth = 0.06; c.stroke(); break;
      case 'fire': disc('rgba(255,90,20,.22)'); flames(c, z.x, z.y, z.r * 0.8, z.r * 0.8, 0, t + id); break;
      case 'caltrops': disc('rgba(200,205,215,.07)'); c.strokeStyle = '#cfd6de'; c.lineWidth = 0.04; c.beginPath(); for (let i = 0; i < 16; i++) { const a = noise(id + i) * TAU, r = Math.sqrt(noise(id + i * 3.3)) * z.r * 0.9, x = z.x + Math.cos(a) * r, y = z.y + Math.sin(a) * r; c.moveTo(x - 0.07, y - 0.07); c.lineTo(x + 0.07, y + 0.07); c.moveTo(x + 0.07, y - 0.07); c.lineTo(x - 0.07, y + 0.07); } c.stroke(); break;
      case 'mine': c.beginPath(); c.arc(z.x, z.y, z.r, 0, TAU); c.setLineDash([0.14, 0.14]); c.strokeStyle = 'rgba(255,90,70,.35)'; c.lineWidth = 0.04; c.stroke(); c.setLineDash([]); disc('#22262b', 0.24); disc(Math.sin(t * 9 + id) > 0 ? '#ff3b30' : '#5a1512', 0.09); break;
      case 'smoke': for (let i = 0; i < 7; i++) { const a = noise(id + i) * TAU + t * 0.2, r = noise(id + i * 2.2) * z.r * 0.6; c.beginPath(); c.arc(z.x + Math.cos(a) * r, z.y + Math.sin(a) * r, z.r * 0.55, 0, TAU); c.fillStyle = 'rgba(150,156,165,.2)'; c.fill(); } break;
      case 'glue': disc('rgba(214,222,120,.5)'); disc('rgba(240,245,170,.35)', z.r * 0.55); break;
      case 'shock': disc('rgba(90,170,255,.18)'); c.strokeStyle = '#dff1ff'; c.lineWidth = 0.045; for (let i = 0; i < 3; i++) { const sd = Math.floor(t * 16) * 3 + i + id, a = noise(sd) * TAU, b = noise(sd + 1) * TAU; zap(c, z.x + Math.cos(a) * z.r, z.y + Math.sin(a) * z.r, z.x + Math.cos(b) * z.r, z.y + Math.sin(b) * z.r, sd, 0.2); } break;
      case 'repair': disc('rgba(50,220,130,.16)'); c.strokeStyle = '#35d07f'; c.lineWidth = 0.05; c.beginPath(); c.arc(z.x, z.y, z.r, 0, TAU); c.stroke(); c.fillStyle = '#35d07f'; c.fillRect(z.x - 0.08, z.y - 0.3, 0.16, 0.6); c.fillRect(z.x - 0.3, z.y - 0.08, 0.6, 0.16); break;
      case 'acid': disc('rgba(150,230,40,.32)'); for (let i = 0; i < 6; i++) { const a = noise(id + i) * TAU, r = noise(id + i * 5.1) * z.r * 0.8, k = (t * 0.8 + noise(i + id)) % 1; c.beginPath(); c.arc(z.x + Math.cos(a) * r, z.y + Math.sin(a) * r, 0.05 + k * 0.12, 0, TAU); c.strokeStyle = `rgba(220,255,120,${1 - k})`; c.lineWidth = 0.03; c.stroke(); } break;
      default: disc('rgba(255,255,255,.12)');
    }
    c.restore();
  }

  private drawProj(c: C2D, p: { x: number; y: number; z: number; kind: string; dir: number }, t: number) {
    const lift = p.z * 0.3, sc = 1 + p.z * 0.12;
    if (p.z > 0.6) { c.beginPath(); c.arc(p.x + p.z * 0.3, p.y + p.z * 0.4, 0.12, 0, TAU); c.fillStyle = 'rgba(0,0,0,.3)'; c.fill(); }
    c.save(); c.translate(p.x, p.y - lift); c.rotate(p.dir); c.scale(sc, sc); c.lineCap = 'round';
    switch (p.kind) {
      case 'nail': c.strokeStyle = '#f1f5f9'; c.lineWidth = 0.035; c.beginPath(); c.moveTo(-0.22, 0); c.lineTo(0.08, 0); c.stroke(); break;
      case 'shell': c.beginPath(); c.arc(0, 0, 0.14, 0, TAU); c.fillStyle = '#2b2f36'; c.fill(); c.strokeStyle = '#ffb347'; c.lineWidth = 0.04; c.stroke(); break;
      case 'missile': c.fillStyle = 'rgba(255,170,60,.8)'; c.beginPath(); c.moveTo(-0.2, 0); c.lineTo(-0.5 - 0.1 * Math.sin(t * 50), 0.06); c.lineTo(-0.5, -0.06); c.fill(); c.fillStyle = '#e8ecf1'; c.beginPath(); c.moveTo(0.22, 0); c.lineTo(-0.2, 0.08); c.lineTo(-0.2, -0.08); c.closePath(); c.fill(); break;
      case 'plasma': c.globalCompositeOperation = 'lighter'; c.beginPath(); c.arc(0, 0, 0.24, 0, TAU); c.fillStyle = 'rgba(90,255,200,.35)'; c.fill(); c.beginPath(); c.arc(0, 0, 0.11, 0, TAU); c.fillStyle = '#eafff8'; c.fill(); break;
      case 'net': c.strokeStyle = '#d7dde4'; c.lineWidth = 0.03; c.beginPath(); c.arc(0, 0, 0.3, 0, TAU); c.moveTo(-0.3, 0); c.lineTo(0.3, 0); c.moveTo(0, -0.3); c.lineTo(0, 0.3); c.moveTo(-0.21, -0.21); c.lineTo(0.21, 0.21); c.moveTo(0.21, -0.21); c.lineTo(-0.21, 0.21); c.stroke(); break;
      case 'harpoon': c.strokeStyle = '#cfd6de'; c.lineWidth = 0.05; c.beginPath(); c.moveTo(-0.3, 0); c.lineTo(0.2, 0); c.stroke(); c.fillStyle = '#f1f5f9'; c.beginPath(); c.moveTo(0.34, 0); c.lineTo(0.14, 0.09); c.lineTo(0.14, -0.09); c.fill(); break;
      case 'canister': c.fillStyle = '#c98f2b'; c.fillRect(-0.13, -0.08, 0.26, 0.16); c.strokeStyle = '#111'; c.lineWidth = 0.025; c.strokeRect(-0.13, -0.08, 0.26, 0.16); break;
      case 'bolt': c.globalCompositeOperation = 'lighter'; c.strokeStyle = '#bfe3ff'; c.lineWidth = 0.06; c.beginPath(); c.moveTo(-0.25, 0.06); c.lineTo(-0.05, -0.06); c.lineTo(0.05, 0.06); c.lineTo(0.25, -0.04); c.stroke(); break;
      default: c.strokeStyle = 'rgba(255,220,130,.5)'; c.lineWidth = 0.05; c.beginPath(); c.moveTo(-0.4, 0); c.lineTo(0, 0); c.stroke(); c.beginPath(); c.arc(0, 0, 0.07, 0, TAU); c.fillStyle = '#fff6d6'; c.fill();
    }
    c.restore();
  }

  private drawParticles(c: C2D, dt: number) {
    const P = this.ptc;
    let n = 0;
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (dt > 0) { const drag = p.kind === 2 ? 0.97 : 0.92; p.vx *= drag; p.vy *= drag; }
      P[n++] = p;
      const k = clamp(p.life / p.max, 0, 1);
      if (p.kind === 0) { c.strokeStyle = p.col; c.globalAlpha = k; c.lineWidth = p.size; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - p.vx * 0.05, p.y - p.vy * 0.05); c.stroke(); }
      else if (p.kind === 2) { c.fillStyle = p.col; c.globalAlpha = k * 0.35; c.beginPath(); c.arc(p.x, p.y, p.size * (1.7 - k), 0, TAU); c.fill(); }
      else if (p.kind === 3) { c.fillStyle = p.col; c.globalAlpha = Math.min(1, k * 2); c.save(); c.translate(p.x, p.y); c.rotate(p.rot + k * 9); c.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66); c.restore(); }
      else if (p.kind === 5) { c.strokeStyle = p.col; c.globalAlpha = k; c.lineWidth = 0.1 * k + 0.02; c.beginPath(); c.arc(p.x, p.y, p.size * (1 - k) + 0.1, 0, TAU); c.stroke(); }
      else { c.fillStyle = p.col; c.globalAlpha = k; c.beginPath(); c.arc(p.x, p.y, p.size * (0.4 + k * 0.6), 0, TAU); c.fill(); }
    }
    P.length = n;
    c.globalAlpha = 1;
  }

  private drawDrive(c: C2D, m: Meta, s: Cur, alive: boolean) {
    const L = m.bot.length, W = m.bot.width, hl = L / 2, hw = W / 2;
    const ph = alive ? s.x * Math.cos(s.a) + s.y * Math.sin(s.a) : 0;
    c.fillStyle = '#14161a'; c.strokeStyle = '#3b424b'; c.lineWidth = 0.025;
    switch (m.bot.driveKind) {
      case 'tracks':
        for (const sy of [-1, 1]) {
          c.fillRect(-hl * 1.02, sy * hw - 0.11, L * 1.04, 0.22); c.strokeRect(-hl * 1.02, sy * hw - 0.11, L * 1.04, 0.22);
          c.beginPath(); for (let x = -hl + ((((ph % 0.14) + 0.14) % 0.14)); x < hl; x += 0.14) { c.moveTo(x, sy * hw - 0.11); c.lineTo(x, sy * hw + 0.11); } c.stroke();
        }
        break;
      case 'omni':
        for (const [x, y] of [[hl * 0.72, hw], [hl * 0.72, -hw], [-hl * 0.72, hw], [-hl * 0.72, -hw]]) { c.beginPath(); c.arc(x, y, 0.13, 0, TAU); c.fill(); c.stroke(); c.beginPath(); c.moveTo(x - 0.09, y - 0.09 * Math.sign(x * y)); c.lineTo(x + 0.09, y + 0.09 * Math.sign(x * y)); c.stroke(); }
        break;
      case 'hover':
        polyPath(c, m.poly, 1.2); c.fillStyle = '#1a1d22'; c.fill(); c.strokeStyle = shade(m.accent, -0.2); c.lineWidth = 0.05; c.stroke();
        if (alive) { polyPath(c, m.poly, 1.32 + 0.05 * Math.sin(this.t * 9)); c.strokeStyle = 'rgba(170,225,255,.28)'; c.lineWidth = 0.04; c.stroke(); }
        break;
      case 'legs':
        c.strokeStyle = '#272b31'; c.lineWidth = 0.07; c.lineCap = 'round';
        for (let k = 0; k < 3; k++) for (const sy of [-1, 1]) {
          const lx = (k - 1) * hl * 0.7, sw = Math.sin((ph / 0.5) * TAU + k * 2.1 + (sy > 0 ? Math.PI : 0)) * 0.13;
          c.beginPath(); c.moveTo(lx, sy * hw * 0.8); c.lineTo(lx + sw * 0.4, sy * (hw + 0.16)); c.lineTo(lx + sw, sy * (hw + 0.32)); c.stroke();
          c.beginPath(); c.arc(lx + sw, sy * (hw + 0.32), 0.05, 0, TAU); c.fillStyle = '#8b96a5'; c.fill();
        }
        c.lineCap = 'butt';
        break;
      default:
        for (const [x, y] of [[hl * 0.58, hw], [hl * 0.58, -hw], [-hl * 0.58, hw], [-hl * 0.58, -hw]]) {
          c.fillRect(x - 0.17, y - 0.075, 0.34, 0.15); c.strokeRect(x - 0.17, y - 0.075, 0.34, 0.15);
          const o = (((ph % 0.11) + 0.11) % 0.11); c.beginPath(); for (let tx = x - 0.17 + o; tx < x + 0.17; tx += 0.11) { c.moveTo(tx, y - 0.075); c.lineTo(tx, y + 0.075); } c.stroke();
        }
    }
  }

  private drawWeapon(c: C2D, m: Meta, w: Wp, s: Cur, dead: boolean, t: number, dt: number) {
    const p = w.part, kind = p.kind ?? '', size = p.size ?? 1;
    const prim = w.wi >= 0 ? s.row[10 + w.wi * 2] ?? 0 : 0, aux = w.wi >= 0 ? s.row[11 + w.wi * 2] ?? 0 : 0;
    const ago = t - (this.fired.get(m.team + p.slot) ?? -99);
    const firing = !dead && (prim === 1 || (ago >= 0 && ago < 0.3));
    const aimed = kind === 'gun' || kind === 'beam' || kind === 'harpoon' || kind === 'flamer' || kind === 'tesla';
    const hs = w.span * 0.4, u = 0.16 + 0.07 * size, STEEL = '#c3ccd6';
    c.save(); c.translate(w.mx, w.my); c.rotate(aimed && w.wi >= 0 ? aux / 1000 : w.base);
    c.lineWidth = 0.03; c.strokeStyle = '#0b0d10';
    if (p.category !== 'weapon') { c.fillStyle = '#59616c'; c.fillRect(-0.12, -0.12, 0.24, 0.24); c.strokeRect(-0.12, -0.12, 0.24, 0.24); c.restore(); return; }
    if (dead) { c.fillStyle = '#2a2d33'; c.fillRect(-0.06, -0.1, 0.2, 0.2); c.restore(); return; }
    const key = m.team + p.slot;
    let ph = this.phase.get(key) ?? 0;
    switch (kind) {
      case 'ram': c.fillStyle = STEEL; c.fillRect(0, -hs, 0.13, hs * 2); c.strokeRect(0, -hs, 0.13, hs * 2); c.fillStyle = '#e8ecf1'; c.beginPath(); for (let y = -hs + 0.08; y < hs - 0.1; y += 0.22) { c.moveTo(0.13, y); c.lineTo(0.3, y + 0.07); c.lineTo(0.13, y + 0.14); } c.fill(); break;
      case 'wedge': c.fillStyle = '#9aa4b1'; c.beginPath(); c.moveTo(0, -hs); c.lineTo(0.4, -hs * 0.92); c.lineTo(0.4, hs * 0.92); c.lineTo(0, hs); c.closePath(); c.fill(); c.stroke(); c.strokeStyle = '#f1f5f9'; c.lineWidth = 0.04; c.beginPath(); c.moveTo(0.4, -hs * 0.92); c.lineTo(0.4, hs * 0.92); c.stroke(); break;
      case 'flipper': { const len = firing && ago < 0.25 ? 0.7 : 0.42; c.fillStyle = firing ? '#fff3b0' : STEEL; c.fillRect(-0.1, -hs * 0.6, len + 0.1, hs * 1.2); c.strokeRect(-0.1, -hs * 0.6, len + 0.1, hs * 1.2); c.fillStyle = '#30353c'; c.fillRect(0.05, -hs * 0.2, len - 0.15, hs * 0.4); break; }
      case 'spinner': {
        ph += dt * (prim / 100) * 40; this.phase.set(key, ph);
        const id = `${p.id} ${p.look ?? ''} ${p.name}`.toLowerCase(), fast = prim > 55;
        if (/shell|ring/.test(id)) { c.translate(-w.mx, -w.my); c.beginPath(); c.arc(0, 0, m.r * 1.12, 0, TAU); c.lineWidth = 0.14; c.strokeStyle = STEEL; c.setLineDash([0.3, 0.12]); c.lineDashOffset = -ph * m.r; c.stroke(); c.setLineDash([]); if (fast) { c.lineWidth = 0.2; c.strokeStyle = 'rgba(230,236,243,.25)'; c.stroke(); } }
        else if (/drum/.test(id)) { c.fillStyle = '#8b96a5'; c.fillRect(0.02, -hs * 0.75, 0.3, hs * 1.5); c.strokeRect(0.02, -hs * 0.75, 0.3, hs * 1.5); c.strokeStyle = '#f1f5f9'; c.lineWidth = 0.035; c.beginPath(); for (let k = 0; k < 3; k++) { const x = 0.02 + ((((ph * 0.05 + k / 3) % 1) + 1) % 1) * 0.3; c.moveTo(x, -hs * 0.75); c.lineTo(x, hs * 0.75); } c.stroke(); }
        else if (/bar|flail/.test(id)) { const R = Math.max(0.42, hs * 1.25); c.translate(0.14, 0); if (fast) { c.beginPath(); c.arc(0, 0, R, 0, TAU); c.fillStyle = 'rgba(225,232,240,.16)'; c.fill(); } c.rotate(ph); c.fillStyle = STEEL; c.fillRect(-R, -0.07, R * 2, 0.14); c.strokeRect(-R, -0.07, R * 2, 0.14); if (/flail/.test(id)) { c.beginPath(); c.arc(R, 0, 0.12, 0, TAU); c.arc(-R, 0, 0.12, 0, TAU); c.fill(); } c.beginPath(); c.arc(0, 0, 0.09, 0, TAU); c.fillStyle = '#30353c'; c.fill(); }
        else { const R = 0.22 + 0.1 * size; c.translate(R * 0.55, 0); c.beginPath(); c.arc(0, 0, R, 0, TAU); c.fillStyle = fast ? 'rgba(200,208,218,.75)' : '#aeb7c1'; c.fill(); c.lineWidth = 0.09; c.strokeStyle = '#eef2f6'; c.setLineDash([0.16, 0.14]); c.lineDashOffset = -ph * R; c.stroke(); c.setLineDash([]); c.beginPath(); c.arc(0, 0, R * 0.25, 0, TAU); c.fillStyle = '#30353c'; c.fill(); }
        break;
      }
      case 'hammer': { const len = firing && ago < 0.22 ? 0.95 : 0.55; c.strokeStyle = '#6a727d'; c.lineWidth = 0.09; c.beginPath(); c.moveTo(-0.1, 0); c.lineTo(len, 0); c.stroke(); c.fillStyle = firing ? '#fff3b0' : STEEL; c.fillRect(len - 0.08, -0.17, 0.24, 0.34); c.lineWidth = 0.03; c.strokeStyle = '#0b0d10'; c.strokeRect(len - 0.08, -0.17, 0.24, 0.34); break; }
      case 'saw': { ph += dt * (firing ? 34 : 5); this.phase.set(key, ph); const R = u * 1.15; c.translate(R * 0.6, 0); c.beginPath(); c.arc(0, 0, R, 0, TAU); c.fillStyle = '#aeb7c1'; c.fill(); c.lineWidth = 0.07; c.strokeStyle = '#f1f5f9'; c.setLineDash([0.09, 0.08]); c.lineDashOffset = -ph * R; c.stroke(); c.setLineDash([]); c.beginPath(); c.arc(0, 0, R * 0.22, 0, TAU); c.fillStyle = '#30353c'; c.fill(); break; }
      case 'clamp': { const open = prim === 1 ? 0.08 : 0.3; c.strokeStyle = STEEL; c.lineWidth = 0.09; c.lineCap = 'round'; for (const sg of [-1, 1]) { c.beginPath(); c.moveTo(0, sg * 0.12); c.lineTo(0.3, sg * (0.12 + open)); c.lineTo(0.55, sg * open * 0.5); c.stroke(); } c.lineCap = 'butt'; break; }
      case 'flamer':
        c.fillStyle = '#7a4a2a'; c.fillRect(-0.06, -0.09, 0.3, 0.18); c.strokeRect(-0.06, -0.09, 0.3, 0.18); c.fillStyle = '#ff8a1f'; c.fillRect(0.2, -0.05, 0.06, 0.1);
        if (firing) { const len = Math.max(1.2, p.range ?? 2.4) * (0.85 + 0.15 * Math.sin(t * 40)), half = Math.min(0.6, (p.arc ?? 0.7) / 2); const g = c.createRadialGradient(0.25, 0, 0.05, 0.25, 0, len); g.addColorStop(0, 'rgba(255,245,200,.95)'); g.addColorStop(0.35, 'rgba(255,160,40,.7)'); g.addColorStop(1, 'rgba(255,60,10,0)'); c.fillStyle = g; c.beginPath(); c.moveTo(0.25, 0); c.arc(0.25, 0, len, -half, half); c.closePath(); c.fill(); }
        break;
      case 'tesla': c.beginPath(); c.arc(0.08, 0, 0.15, 0, TAU); c.fillStyle = '#2b3a55'; c.fill(); c.strokeStyle = '#8fd0ff'; c.lineWidth = 0.04; c.stroke(); c.beginPath(); c.arc(0.08, 0, 0.06, 0, TAU); c.fillStyle = firing ? '#fff' : '#8fd0ff'; c.fill(); if (firing) { c.strokeStyle = '#dff1ff'; c.lineWidth = 0.03; for (let i = 0; i < 3; i++) { const a = noise(Math.floor(t * 25) + i) * TAU; zap(c, 0.08, 0, 0.08 + Math.cos(a) * 0.45, Math.sin(a) * 0.45, i + Math.floor(t * 25), 0.08); } } break;
      case 'gun': case 'harpoon': { const len = 0.3 + 0.13 * size, th = 0.05 + 0.025 * size; c.beginPath(); c.arc(0, 0, u * 0.62, 0, TAU); c.fillStyle = '#30353c'; c.fill(); c.stroke(); c.fillStyle = kind === 'harpoon' ? '#8b96a5' : '#1c1f24'; c.fillRect(0, -th, len, th * 2); c.strokeStyle = STEEL; c.lineWidth = 0.02; c.strokeRect(0, -th, len, th * 2); if (kind === 'harpoon') { c.fillStyle = '#f1f5f9'; c.beginPath(); c.moveTo(len + 0.16, 0); c.lineTo(len, 0.08); c.lineTo(len, -0.08); c.fill(); } if (ago >= 0 && ago < 0.08) { c.globalCompositeOperation = 'lighter'; c.fillStyle = '#ffe9a3'; c.beginPath(); c.moveTo(len, -0.1); c.lineTo(len + 0.4, 0); c.lineTo(len, 0.1); c.fill(); } break; }
      case 'beam': c.beginPath(); c.arc(0, 0, u * 0.62, 0, TAU); c.fillStyle = '#30353c'; c.fill(); c.stroke(); c.fillStyle = '#59616c'; c.fillRect(0, -0.06, 0.32, 0.12); c.beginPath(); c.arc(0.34, 0, 0.06, 0, TAU); c.fillStyle = firing ? '#fff' : m.accent; c.fill(); break;
      case 'deployer': c.fillStyle = '#30353c'; c.fillRect(-0.04, -0.15, 0.22, 0.3); c.strokeRect(-0.04, -0.15, 0.22, 0.3); c.fillStyle = '#f5b301'; c.fillRect(0.1, -0.15, 0.04, 0.3); break;
      case 'emp': c.beginPath(); c.arc(0, 0, 0.19, 0, TAU); c.fillStyle = '#23405f'; c.fill(); c.strokeStyle = '#8fd0ff'; c.lineWidth = 0.035; c.stroke(); c.beginPath(); c.arc(0, 0, 0.1, 0, TAU); c.stroke(); break;
      default: c.fillStyle = '#59616c'; c.fillRect(-0.1, -0.1, 0.24, 0.2);
    }
    c.restore();
  }

  private drawBot(c: C2D, i: number, t: number, dt: number) {
    const m = this.meta[i], s = this.cur[i], f = s.flags, L = m.bot.length, W = m.bot.width;
    const alive = (f & BotFlag.alive) !== 0, ko = this.st.ko[m.team], parts = this.st.parts[m.team] ?? {};
    const flipped = alive && (f & BotFlag.flipped) !== 0;
    let alpha = alive && f & BotFlag.cloaked ? 0.2 : 1, sc = 1 + s.z * 0.1;
    const pit = !alive && ko?.cause === 'pit';
    if (pit) { const k = clamp((t - ko.t) / 0.8, 0, 1); sc = lerp(1, 0.5, k); alpha = lerp(1, 0.3, k); }
    if (!pit) { c.save(); c.translate(s.x + 0.1 + s.z * 0.35, s.y + 0.14 + s.z * 0.45); c.rotate(s.a); c.fillStyle = `rgba(0,0,0,${0.4 / (1 + s.z)})`; polyPath(c, m.poly); c.fill(); c.restore(); }
    c.save(); c.translate(s.x, s.y - s.z * 0.3); c.scale(sc, sc);
    if (alive && f & BotFlag.slowed) { c.beginPath(); c.arc(0, 0, m.r * 1.15, 0, TAU); c.setLineDash([0.14, 0.12]); c.strokeStyle = 'rgba(120,210,170,.7)'; c.lineWidth = 0.06; c.stroke(); c.setLineDash([]); }
    if (alive && f & BotFlag.anchored) { c.strokeStyle = '#f5b301'; c.lineWidth = 0.09; for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + (k * Math.PI) / 2; c.beginPath(); c.moveTo(Math.cos(a) * m.r * 0.8, Math.sin(a) * m.r * 0.8); c.lineTo(Math.cos(a) * m.r * 1.35, Math.sin(a) * m.r * 1.35); c.stroke(); c.fillStyle = '#c3ccd6'; c.fillRect(Math.cos(a) * m.r * 1.35 - 0.08, Math.sin(a) * m.r * 1.35 - 0.08, 0.16, 0.16); } }
    if (alive && f & BotFlag.lifted) { c.strokeStyle = '#ffe066'; c.lineWidth = 0.05; for (const sx of [-1, 1]) { c.beginPath(); c.moveTo(sx * m.r * 1.2 - 0.12, 0.08); c.lineTo(sx * m.r * 1.2, -0.1); c.lineTo(sx * m.r * 1.2 + 0.12, 0.08); c.stroke(); } }
    c.rotate(s.a); c.globalAlpha = alpha;
    this.drawDrive(c, m, s, alive);
    if (alive && f & BotFlag.boosting) { c.fillStyle = 'rgba(255,170,60,.85)'; c.beginPath(); c.moveTo(-L / 2, -W * 0.22); c.lineTo(-L / 2 - 0.6 - 0.25 * noise(Math.floor(t * 30)), 0); c.lineTo(-L / 2, W * 0.22); c.fill(); if (dt > 0 && this.ptc.length < 600) this.ptc.push({ x: s.x - Math.cos(s.a) * L * 0.6, y: s.y - Math.sin(s.a) * L * 0.6, vx: 0, vy: 0, life: 0.4, max: 0.4, size: 0.16, col: '#ffb347', kind: 4, rot: 0 }); }
    const body = !alive ? shade(m.color, -0.68) : flipped ? shade(m.color, -0.55) : m.color;
    polyPath(c, m.poly); c.fillStyle = body; c.fill();
    c.save(); polyPath(c, m.poly); c.clip();
    if (alive && !flipped) {
      c.fillStyle = m.accent; c.fillRect(-L * 0.16, -W, L * 0.12, W * 2);
      polyPath(c, m.poly, 0.6); c.fillStyle = shade(m.color, -0.38); c.fill();
      c.fillStyle = m.accent; c.beginPath(); c.arc(L * 0.12, 0, Math.min(L, W) * 0.07, 0, TAU); c.fill();
    } else { c.strokeStyle = 'rgba(0,0,0,.5)'; c.lineWidth = 0.06; c.beginPath(); c.moveTo(-L / 2, -W / 2); c.lineTo(L / 2, W / 2); c.moveTo(L / 2, -W / 2); c.lineTo(-L / 2, W / 2); c.stroke(); }
    if (alive && f & BotFlag.overheated) { c.fillStyle = `rgba(255,50,20,${0.3 + 0.2 * Math.sin(t * 12)})`; c.fillRect(-L, -W, 2 * L, 2 * W); }
    c.restore();
    c.lineWidth = 0.035; c.strokeStyle = '#090b0e'; polyPath(c, m.poly); c.stroke();
    // armour plates: one thick edge segment per side facing; cracked when damaged, gone when destroyed
    for (let e = 0; e < m.poly.length; e++) {
      const plate = m.armor[m.faces[e]];
      if (!plate) continue;
      const stt = parts[plate.slot];
      if (stt === 'destroyed') continue;
      const p = m.poly[e], q = m.poly[(e + 1) % m.poly.length];
      c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]);
      c.lineWidth = 0.09; c.strokeStyle = !alive ? '#4a515b' : stt === 'damaged' ? '#e8943a' : '#dfe5ec';
      if (stt === 'damaged') c.setLineDash([0.13, 0.07]);
      c.stroke(); c.setLineDash([]);
    }
    const topPlate = m.armor.top;
    if (topPlate && parts[topPlate.slot] !== 'destroyed' && alive && !flipped) { polyPath(c, m.poly, 0.8); c.lineWidth = 0.03; c.strokeStyle = parts[topPlate.slot] === 'damaged' ? '#e8943a' : 'rgba(223,229,236,.7)'; if (parts[topPlate.slot] === 'damaged') c.setLineDash([0.1, 0.06]); c.stroke(); c.setLineDash([]); }
    if (!flipped) for (const w of m.weapons) this.drawWeapon(c, m, w, s, !alive || parts[w.part.slot] === 'destroyed', t, dt);
    c.restore();
    if (!alive) { if (!pit && dt > 0 && Math.random() < 0.06 && this.ptc.length < 600) this.ptc.push({ x: s.x, y: s.y, vx: 0.2, vy: -0.5, life: 1.8, max: 1.8, size: 0.35, col: '#555', kind: 2, rot: 0 }); return; }
    // status overlays in world space
    c.save(); c.translate(s.x, s.y - s.z * 0.3);
    if (f & BotFlag.shielded) { const r = m.r * 1.3; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fillStyle = 'rgba(120,220,255,.13)'; c.fill(); c.strokeStyle = 'rgba(150,230,255,.85)'; c.lineWidth = 0.05; c.stroke(); c.beginPath(); c.arc(0, 0, r * 0.86, t * 2, t * 2 + 1.2); c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 0.04; c.stroke(); }
    if (f & BotFlag.cloaked) { polyPath(c, m.poly.map(([x, y]) => [x * Math.cos(s.a) - y * Math.sin(s.a), x * Math.sin(s.a) + y * Math.cos(s.a)] as [number, number])); c.setLineDash([0.1, 0.1]); c.strokeStyle = 'rgba(200,230,255,.55)'; c.lineWidth = 0.03; c.stroke(); c.setLineDash([]); }
    if (f & BotFlag.stunned) { c.fillStyle = '#ffe066'; for (let k = 0; k < 3; k++) { const a = t * 5 + (k * TAU) / 3, x = Math.cos(a) * m.r * 0.75, y = Math.sin(a) * m.r * 0.4 - m.r * 0.5; c.beginPath(); for (let j = 0; j < 8; j++) { const rr = j % 2 ? 0.05 : 0.13, aa = (j / 8) * TAU; c.lineTo(x + Math.cos(aa) * rr, y + Math.sin(aa) * rr); } c.fill(); } c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 0.03; zap(c, -m.r * 0.6, 0, m.r * 0.6, 0, Math.floor(t * 20), 0.2); }
    if (f & BotFlag.flipped) { c.strokeStyle = '#ffe066'; c.lineWidth = 0.06; c.beginPath(); c.arc(0, 0, m.r * 0.45, t * 3, t * 3 + 4.4); c.stroke(); }
    if (f & BotFlag.airborne) { c.beginPath(); c.arc(0, 0, m.r * 1.25, 0, TAU); c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = 0.03; c.stroke(); }
    c.restore();
    if (dt > 0 && this.ptc.length < 600) {
      if (f & BotFlag.burning && Math.random() < 0.6) this.ptc.push({ x: s.x + (Math.random() - 0.5) * m.r, y: s.y + (Math.random() - 0.5) * m.r, vx: (Math.random() - 0.5) * 0.6, vy: -0.9 - Math.random(), life: 0.5, max: 0.5, size: 0.17, col: Math.random() < 0.5 ? '#ff7a1a' : '#ffd166', kind: 4, rot: 0 });
      if (s.hull / (m.bot.maxHull || 1) < 0.3 && Math.random() < 0.18) this.ptc.push({ x: s.x, y: s.y, vx: 0.3, vy: -0.6, life: 1.4, max: 1.4, size: 0.28, col: '#777', kind: 2, rot: 0 });
    }
  }

  // ───────────── HUD ─────────────
  private panelHtml(m: Meta, i: number): string {
    const pips = m.pips.map((p) => `<i class="pip k-${esc(p.category)}" title="${esc(p.name)}"></i>`).join('');
    return `<div class="tp" style="--tc:${esc(m.color)};--ta:${esc(m.accent)};grid-column:${i < 3 ? 1 : 3};grid-row:${(i % 3) + 1}">
      <div class="tp-head">${flagSvg(m.team)}<b>${esc(m.team)}</b>${brainBadge(m.team)}<span class="tp-name">${esc(m.bot.name)}</span><span class="tp-fb" hidden>${icon('knife', 'First knockout')}</span><span class="tp-pts">0.0</span></div>
      <div class="tp-bar hull"><i></i><span></span></div>
      <div class="tp-bar en"><i></i></div><div class="tp-bar heat"><i></i></div>
      <div class="tp-pips">${pips}</div>
      <div class="tp-rule"></div>
      <div class="tp-truce"></div>
      <div class="tp-deals"></div>
      <div class="tp-ko" hidden></div>
    </div>`;
  }

  private hud() {
    const t = this.t, A = this.replay.arena, res = this.replay.result;
    for (let i = 0; i < this.meta.length; i++) {
      const m = this.meta[i], s = this.cur[i], el = this.panels[i];
      if (!el) continue;
      const ko = this.st.ko[m.team], parts = this.st.parts[m.team] ?? {};
      const fr = clamp(s.hull / (m.bot.maxHull || 1), 0, 1);
      el.hull.style.transform = `scaleX(${fr.toFixed(3)})`;
      el.hull.style.background = fr > 0.5 ? '#3ddc84' : fr > 0.25 ? '#f5b301' : '#ff4d4d';
      el.hullTxt.textContent = `${Math.max(0, Math.round(s.hull))}`;
      el.en.style.transform = `scaleX(${clamp(s.energy / (m.bot.maxEnergy || 1), 0, 1).toFixed(3)})`;
      el.heat.style.transform = `scaleX(${clamp(s.heat / 100, 0, 1).toFixed(3)})`;
      const bk = this.banked(m.team), ptxt = `${bk.atLeast ? '≥' : ''}${bk.v.toFixed(1)}`;
      if (el.pts.textContent !== ptxt) el.pts.textContent = ptxt;
      const fbOn = !!this.fb && this.fb.team === m.team && t >= this.fb.t;
      if (el.fb.hidden === fbOn) el.fb.hidden = !fbOn;
      const tl = this.truceLine(m.team as TeamId, t);
      if (el.truce.dataset.v !== tl) { el.truce.dataset.v = tl; el.truce.innerHTML = tl; }
      m.pips.forEach((p, j) => { const cls = `pip k-${p.category}${parts[p.slot] ? ` ${parts[p.slot]}` : ''}`; if (el.pips[j] && el.pips[j].className !== cls) el.pips[j].className = cls; });
      const target = this.st.target[m.team];
      const label = s.rule >= 0 ? m.bot.rules?.[s.rule]?.label ?? this.st.rule[m.team] ?? `Rule ${s.rule + 1}` : 'Idle';
      const rule = `${label}${target ? ` → ${target}` : ''}`;
      if (el.rule.textContent !== rule) el.rule.textContent = rule;
      if (this.deals) { const dl = this.deals.lines(m.team as TeamId, t); if (el.deals.dataset.v !== dl) { el.deals.dataset.v = dl; el.deals.innerHTML = dl; } }
      el.root.classList.toggle('out', !!ko);
      if (ko) { const place = (res?.placements?.indexOf(m.team) ?? -1) + 1; el.ko.hidden = false; el.ko.textContent = `${place ? `${ordinal(place)} · ` : ''}${CAUSE[ko.cause] ?? 'OUT'} ${fmt(ko.t)}${ko.by ? ` · by ${ko.by}` : ''}`; } else el.ko.hidden = true;
    }
    this.el.clock.textContent = fmt(t, true);
    const sd = A.suddenDeath;
    const cl = this.inCluster(t);
    const sub = cl ? `SLOW-MO · ${cl.n} KOs IN ${Math.max(1, Math.round(cl.span))} s` : sd && t >= sd.start ? 'SUDDEN DEATH' : sd && sd.start - t <= 15 ? `RING CLOSES IN ${Math.ceil(sd.start - t)}` : `LIMIT ${fmt(A.timeLimit ?? this.duration)}`;
    if (this.el.sub.textContent !== sub) { this.el.sub.textContent = sub; this.el.sub.classList.toggle('hot', !!cl || (!!sd && sd.start - t <= 15)); }
    const feed = this.feed.filter((x) => x.t <= t && t - x.t < 8).slice(-5).map((x) => `<div>${x.html}</div>`).join('');
    if (this.el.feed.innerHTML !== feed) this.el.feed.innerHTML = feed;
    let co: (typeof this.callouts)[number] | null = null;
    for (const x of this.callouts) { if (x.t > t) break; if (t - x.t < x.dur) co = x; }
    this.el.callout.hidden = !co;
    if (co && this.el.coText.textContent !== co.text) { this.el.coKick.innerHTML = `${co.ic ? icon(co.ic) : ''}${esc(co.kick)}`; this.el.coText.textContent = co.text; this.el.callout.style.setProperty('--cc', co.col); }
    this.el.time.textContent = fmt(t);
    if (document.activeElement !== this.el.scrub || this.playing) (this.el.scrub as HTMLInputElement).value = String(t);
    this.el.big.hidden = this.playing || t > 0.05;
    const ended = t >= this.duration - 0.05;
    // the panel key shows only before the replay starts; afterwards a small "?" chip opens it (top-left, clear of banners)
    const pre = t <= 0.05 && !this.playing;
    this.el.legend.hidden = ended || !(pre || this.legendOpen);
    this.el.legend.classList.toggle('pre-on', pre && !ended);
    this.el.legend.classList.toggle('lg-open', !pre && this.legendOpen);
    this.legendBtn.hidden = pre || ended;
    this.el.paused.hidden = this.playing || t <= 0.05 || ended;
    const showWin = ended && !!this.el.winner.innerHTML;
    if (this.el.winner.hidden === showWin) { this.el.winner.hidden = !showWin; if (!showWin) this.el.winner.classList.remove('dim'); }
    this.el.callout.hidden ||= showWin;
    // play-by-play caption: the latest call within 4.5 s; sits above the lower-third when both are up
    let call: { t: number; text: string } | null = null;
    for (const c of this.calls) { if (c.t > t) break; if (t - c.t < 4.5) call = c; }
    const callOn = !!call && !showWin && !this.el.legend.classList.contains('pre-on');
    if (this.el.call.hidden === callOn) this.el.call.hidden = !callOn;
    if (call && this.el.callTxt.textContent !== call.text) this.el.callTxt.textContent = call.text;
    this.el.call.classList.toggle('lift', callOn && !this.el.callout.hidden);
    // clock and kill-feed boxes, in canvas pixels, for keeping damage numbers clear of them
    const box = (e: HTMLElement) => ({ x0: e.offsetLeft - 4, x1: e.offsetLeft + e.offsetWidth + 4, y0: e.offsetTop - 4, y1: e.offsetTop + e.offsetHeight + 4 });
    const ck = this.el.clock.parentElement as HTMLElement;
    this.clockRect = { ...box(ck), x0: ck.offsetLeft - ck.offsetWidth / 2 - 4, x1: ck.offsetLeft + ck.offsetWidth / 2 + 4 }; // centred with translateX(-50%)
    this.feedRect = box(this.el.feed);
  }

  /** With two fights far apart, the smaller group (fewer bots, else less recent damage) is "minor": dimmer tags, fewer numbers. */
  private minorBots(): Set<number> {
    const live = this.cur.map((s, i) => ({ s, i })).filter((x) => x.s.flags & BotFlag.alive);
    if (live.length < 3) return new Set();
    const groups: number[][] = [];
    const seen = new Set<number>();
    for (const a of live) {
      if (seen.has(a.i)) continue;
      const g = [a.i]; seen.add(a.i);
      for (let k = 0; k < g.length; k++) {
        const p = this.cur[g[k]];
        for (const b of live) if (!seen.has(b.i) && Math.hypot(this.cur[b.i].x - p.x, this.cur[b.i].y - p.y) < 9) { seen.add(b.i); g.push(b.i); }
      }
      groups.push(g);
    }
    if (groups.length < 2) return new Set();
    groups.sort((a, b) => b.length - a.length);
    if (groups[0].length === groups[1].length) return new Set(); // two even fights: keep both
    return new Set(groups.slice(1).flat());
  }

  private inCluster(t: number) { return this.clusters.find((c) => t >= c.t0 && t <= c.t1) ?? null; }
}

function fmt(t: number, tenths = false): string {
  const m = Math.floor(t / 60), s = t - m * 60;
  return tenths ? `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}` : `${m}:${String(Math.floor(s)).padStart(2, '0')}`;
}
