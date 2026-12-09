// Arena preview: draws an ArenaDef to a standalone SVG with a legend and the briefing notes.
//
//   npx tsx src/arena/preview.ts <theme> <seed> <out.svg> [round=1] [entrants=6]
//
// The drawing is omniscient (it shows supply-drop spots and times) — it is a debugging aid for
// the generator, not something to hand to the teams.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ArenaDef, HazardDef, HazardKind, ObstacleDef, ObstacleKind, Shape } from '../shared/types';
import { generateArena } from './generator';
import { findVenue } from './venues';

const S = 22; // pixels per metre
const PAD = 26;
const LEGEND_W = 318;

const HAZARD_STYLE: Record<HazardKind, { label: string; fill: string; stroke: string }> = {
  pit: { label: 'Pit', fill: '#020304', stroke: '#000000' },
  flame_vent: { label: 'Flame vent', fill: '#ff6a1a', stroke: '#ffb347' },
  crusher: { label: 'Crusher', fill: '#4a4034', stroke: '#ffd60a' },
  saw_slot: { label: 'Saw slot', fill: '#16090a', stroke: '#ff4d4d' },
  shock_plate: { label: 'Shock plate', fill: '#12466e', stroke: '#4cc9ff' },
  turntable: { label: 'Turntable', fill: '#3d5a5a', stroke: '#a5d8d8' },
  conveyor: { label: 'Conveyor', fill: '#3b4048', stroke: '#b9c0c8' },
  oil_patch: { label: 'Oil patch', fill: '#0a0812', stroke: '#8f6fd6' },
  magnet: { label: 'Magnet', fill: '#c2185b', stroke: '#ff5c9d' },
  repair_pad: { label: 'Repair pad', fill: '#0f6b3e', stroke: '#48e08c' },
  spike_wall: { label: 'Spike wall', fill: '#8c1414', stroke: '#ff7b7b' },
};

const OBSTACLE_STYLE: Record<ObstacleKind, { label: string; fill: string; stroke: string }> = {
  pillar: { label: 'Pillar', fill: '#8a939e', stroke: '#e3e8ee' },
  block: { label: 'Block', fill: '#6c7580', stroke: '#d5dbe2' },
  barrier: { label: 'Barrier', fill: '#aab3bd', stroke: '#f1f4f7' },
  bumper: { label: 'Bumper', fill: '#f2c14e', stroke: '#fff6d6' },
};

const CRATE_COLOR: Record<string, string> = {
  repair: '#48e08c', energy: '#4cc9ff', ammo: '#ffb347', overcharge: '#ff5c9d', shield: '#c9b6ff',
};

const f = (v: number): string => (Math.round(v * 100) / 100).toString();
const px = (m: number): string => f(m * S);

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function shapeTag(s: Shape, attrs: string): string {
  if (s.type === 'circle') return `<circle cx="${px(s.x)}" cy="${px(s.y)}" r="${px(s.r)}" ${attrs}/>`;
  const rot = s.angle ? ` transform="rotate(${f((s.angle * 180) / Math.PI)} ${px(s.x)} ${px(s.y)})"` : '';
  return `<rect x="${px(s.x - s.w / 2)}" y="${px(s.y - s.h / 2)}" width="${px(s.w)}" height="${px(s.h)}"${rot} ${attrs}/>`;
}

/** Draw content in a shape's local frame (origin at its centre, rotated with it, in pixels). */
function local(s: Shape, inner: string): string {
  const a = s.type === 'box' && s.angle ? ` rotate(${f((s.angle * 180) / Math.PI)})` : '';
  return `<g transform="translate(${px(s.x)} ${px(s.y)})${a}">${inner}</g>`;
}

function arrow(x: number, y: number, dir: number, len: number, color: string, width = 2): string {
  const x2 = x + Math.cos(dir) * len;
  const y2 = y + Math.sin(dir) * len;
  const h = Math.min(0.45, len * 0.4);
  const a1 = dir + Math.PI * 0.82;
  const a2 = dir - Math.PI * 0.82;
  return (
    `<path d="M${px(x)} ${px(y)} L${px(x2)} ${px(y2)} M${px(x2 + Math.cos(a1) * h)} ${px(y2 + Math.sin(a1) * h)} L${px(x2)} ${px(y2)} ` +
    `L${px(x2 + Math.cos(a2) * h)} ${px(y2 + Math.sin(a2) * h)}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`
  );
}

function drawHazard(h: HazardDef): string {
  const st = HAZARD_STYLE[h.kind];
  const s = h.shape;
  const half = s.type === 'circle' ? s.r : Math.min(s.w, s.h) / 2;
  let out = '';
  switch (h.kind) {
    case 'pit':
      out += shapeTag(s, `fill="${st.fill}" stroke="#39414b" stroke-width="3"`);
      out += shapeTag(s, `fill="none" stroke="#ffd60a" stroke-width="1" stroke-dasharray="5 4" opacity="0.8"`);
      break;
    case 'flame_vent':
      out += shapeTag(s, `fill="url(#gFlame)" stroke="${st.stroke}" stroke-width="1.5"`);
      out += `<circle cx="${px(s.x)}" cy="${px(s.y)}" r="${px(half * 0.28)}" fill="#1a0d08" stroke="#ffd9a0" stroke-width="1"/>`;
      break;
    case 'crusher':
      out += shapeTag(s, `fill="url(#pStripe)" stroke="${st.stroke}" stroke-width="2"`);
      out += local(s, `<rect x="${px(-half * 0.62)}" y="${px(-half * 0.62)}" width="${px(half * 1.24)}" height="${px(half * 1.24)}" fill="#3a3f46" stroke="#11151a" stroke-width="1.5"/>`);
      break;
    case 'saw_slot': {
      out += shapeTag(s, `fill="${st.fill}" stroke="${st.stroke}" stroke-width="1.5"`);
      if (s.type === 'box') {
        const horizontal = s.w >= s.h;
        const len = (horizontal ? s.w : s.h) * S;
        let d = '';
        for (let i = 0; i <= 10; i++) {
          const t = -len / 2 + 4 + ((len - 8) * i) / 10;
          const o = i % 2 ? -2.6 : 2.6;
          d += `${i ? 'L' : 'M'}${f(horizontal ? t : o)} ${f(horizontal ? o : t)} `;
        }
        out += local(s, `<path d="${d}" fill="none" stroke="#d9dde2" stroke-width="1.2"/>`);
      }
      break;
    }
    case 'shock_plate':
      out += shapeTag(s, `fill="${st.fill}" fill-opacity="0.85" stroke="${st.stroke}" stroke-width="1.5"`);
      out += local(s, `<path d="M${px(-0.15)} ${px(-half * 0.7)} L${px(-half * 0.45)} ${px(0.12)} L${px(0.05)} ${px(0.12)} L${px(-0.2)} ${px(half * 0.7)} L${px(half * 0.45)} ${px(-0.18)} L${px(0.0)} ${px(-0.18)} Z" fill="#bfe9ff"/>`);
      break;
    case 'turntable': {
      out += shapeTag(s, `fill="${st.fill}" fill-opacity="0.75" stroke="${st.stroke}" stroke-width="1.5"`);
      const r = half * 0.62;
      const cw = (h.dir ?? 0) >= 0;
      // Arc with an arrow head showing the spin sense (clockwise on screen for positive spin).
      const a0 = -2.2;
      const a1 = cw ? 1.4 : -5.8;
      const p0 = { x: s.x + Math.cos(a0) * r, y: s.y + Math.sin(a0) * r };
      const p1 = { x: s.x + Math.cos(a1) * r, y: s.y + Math.sin(a1) * r };
      out += `<path d="M${px(p0.x)} ${px(p0.y)} A${px(r)} ${px(r)} 0 1 ${cw ? 1 : 0} ${px(p1.x)} ${px(p1.y)}" fill="none" stroke="#e8ffff" stroke-width="2"/>`;
      const tangent = a1 + (cw ? Math.PI / 2 : -Math.PI / 2);
      out += arrow(p1.x - Math.cos(tangent) * 0.3, p1.y - Math.sin(tangent) * 0.3, tangent, 0.3, '#e8ffff', 2);
      break;
    }
    case 'conveyor': {
      out += shapeTag(s, `fill="${st.fill}" stroke="${st.stroke}" stroke-width="1.5"`);
      const dir = h.dir ?? 0;
      const long = s.type === 'box' ? Math.max(s.w, s.h) : half * 2;
      for (const t of [-0.3, 0, 0.3]) {
        const cx = s.x + Math.cos(dir) * long * t;
        const cy = s.y + Math.sin(dir) * long * t;
        const b = 0.55;
        const a1 = dir + Math.PI * 0.75;
        const a2 = dir - Math.PI * 0.75;
        out += `<path d="M${px(cx + Math.cos(a1) * b)} ${px(cy + Math.sin(a1) * b)} L${px(cx + Math.cos(dir) * 0.3)} ${px(cy + Math.sin(dir) * 0.3)} L${px(cx + Math.cos(a2) * b)} ${px(cy + Math.sin(a2) * b)}" fill="none" stroke="#ffd60a" stroke-width="2.4" stroke-linejoin="round"/>`;
      }
      break;
    }
    case 'oil_patch':
      out += shapeTag(s, `fill="${st.fill}" fill-opacity="0.82" stroke="${st.stroke}" stroke-width="1.5"`);
      out += `<ellipse cx="${px(s.x - half * 0.25)}" cy="${px(s.y - half * 0.3)}" rx="${px(half * 0.42)}" ry="${px(half * 0.2)}" fill="#8f6fd6" opacity="0.35"/>`;
      break;
    case 'magnet':
      out += shapeTag(s, `fill="${st.fill}" fill-opacity="0.16" stroke="${st.stroke}" stroke-width="1.8" stroke-dasharray="7 4"`);
      out += `<circle cx="${px(s.x)}" cy="${px(s.y)}" r="${px(half * 0.5)}" fill="none" stroke="${st.stroke}" stroke-width="1" opacity="0.7"/>`;
      out += `<text x="${px(s.x)}" y="${px(s.y + 0.3)}" text-anchor="middle" font-size="16" font-weight="700" fill="#ff8fbb">U</text>`;
      break;
    case 'repair_pad':
      out += shapeTag(s, `fill="${st.fill}" fill-opacity="0.85" stroke="${st.stroke}" stroke-width="2"`);
      out += `<path d="M${px(s.x - 0.7)} ${px(s.y)} H${px(s.x + 0.7)} M${px(s.x)} ${px(s.y - 0.7)} V${px(s.y + 0.7)}" stroke="#eafff3" stroke-width="5" stroke-linecap="round"/>`;
      break;
    case 'spike_wall': {
      out += shapeTag(s, `fill="${st.fill}" stroke="${st.stroke}" stroke-width="1"`);
      if (s.type === 'box') {
        const horizontal = s.w >= s.h;
        const len = horizontal ? s.w : s.h;
        const n = Math.max(3, Math.round(len / 0.7));
        let d = '';
        for (let i = 0; i < n; i++) {
          const t0 = -len / 2 + (len * i) / n;
          const t1 = t0 + len / n;
          const tip = 0.75;
          // Spikes point into the arena (away from the nearest wall).
          const inward = horizontal ? (s.y < 1 ? 1 : -1) : s.x < 1 ? 1 : -1;
          const base = (horizontal ? s.h : s.w) / 2;
          if (horizontal) d += `M${px(s.x + t0)} ${px(s.y + inward * base)} L${px(s.x + (t0 + t1) / 2)} ${px(s.y + inward * (base + tip))} L${px(s.x + t1)} ${px(s.y + inward * base)} Z `;
          else d += `M${px(s.x + inward * base)} ${px(s.y + t0)} L${px(s.x + inward * (base + tip))} ${px(s.y + (t0 + t1) / 2)} L${px(s.x + inward * base)} ${px(s.y + t1)} Z `;
        }
        out += `<path d="${d}" fill="#d43b3b" stroke="#ffb3b3" stroke-width="0.6"/>`;
      }
      break;
    }
  }
  return out;
}

function drawObstacle(o: ObstacleDef): string {
  const st = OBSTACLE_STYLE[o.kind];
  let out = shapeTag(o.shape, `fill="${st.fill}" stroke="${st.stroke}" stroke-width="1.5"`);
  if (o.kind === 'bumper') {
    out += `<circle cx="${px(o.shape.x)}" cy="${px(o.shape.y)}" r="${px((o.shape.type === 'circle' ? o.shape.r : 0.5) * 0.5)}" fill="#c0392b" stroke="#fff6d6" stroke-width="1"/>`;
  } else if (o.kind === 'pillar') {
    out += `<circle cx="${px(o.shape.x)}" cy="${px(o.shape.y)}" r="${px((o.shape.type === 'circle' ? o.shape.r : 0.5) * 0.45)}" fill="none" stroke="#5c6670" stroke-width="1"/>`;
  }
  return out;
}

function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && line.length + word.length + 1 > width) {
      out.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) out.push(line);
  return out;
}

/** Render an arena as a self-contained SVG document. */
export function renderArenaSvg(arena: ArenaDef): string {
  const venue = findVenue(arena.theme);
  const floor = venue?.floor ?? '#22262c';
  const line = venue?.line ?? '#ffd60a';
  const glow = venue?.glow ?? '#7fd4ff';
  const W = arena.width;
  const H = arena.height;
  const aw = W * S;
  const ah = H * S;

  const noteLines: string[] = [];
  const cols = Math.floor((aw + LEGEND_W + PAD) / 6.1);
  for (const n of arena.notes) {
    const w = wrap(n, cols);
    w.forEach((l, i) => noteLines.push((i ? '   ' : '• ') + l));
  }
  const notesH = noteLines.length * 14 + 16;
  const totalW = PAD * 3 + aw + LEGEND_W;

  let g = '';
  // Floor, grid and sector guides.
  g += `<rect x="0" y="0" width="${aw}" height="${ah}" fill="${floor}"/>`;
  g += `<rect x="0" y="0" width="${aw}" height="${ah}" fill="url(#gGlow)"/>`;
  for (let x = 2; x < W; x += 2) g += `<path d="M${px(x)} 0 V${ah}" stroke="#ffffff" stroke-opacity="0.045"/>`;
  for (let y = 2; y < H; y += 2) g += `<path d="M0 ${px(y)} H${aw}" stroke="#ffffff" stroke-opacity="0.045"/>`;
  for (const t of [1 / 3, 2 / 3]) {
    g += `<path d="M${px(W * t)} 0 V${ah} M0 ${px(H * t)} H${aw}" stroke="${line}" stroke-opacity="0.16" stroke-dasharray="2 7"/>`;
  }
  g += `<path d="M${px(W / 2 - 0.6)} ${px(H / 2)} H${px(W / 2 + 0.6)} M${px(W / 2)} ${px(H / 2 - 0.6)} V${px(H / 2 + 0.6)}" stroke="${line}" stroke-opacity="0.5"/>`;

  // Ground-level hazards first, then obstacles, then markers.
  const order: HazardKind[] = ['oil_patch', 'magnet', 'conveyor', 'turntable', 'shock_plate', 'repair_pad', 'flame_vent', 'saw_slot', 'crusher', 'pit', 'spike_wall'];
  for (const kind of order) for (const h of arena.hazards) if (h.kind === kind) g += drawHazard(h);
  for (const o of arena.obstacles) g += drawObstacle(o);

  // Sudden-death final circle.
  g += `<circle cx="${px(W / 2)}" cy="${px(H / 2)}" r="${px(arena.suddenDeath.minRadius)}" fill="none" stroke="#ff3b3b" stroke-width="1.5" stroke-dasharray="10 6" opacity="0.8"/>`;

  // Supply drops.
  for (const e of arena.events) {
    if (e.kind !== 'supply_drop' || e.x === undefined || e.y === undefined) continue;
    const c = CRATE_COLOR[e.crate ?? ''] ?? '#ffffff';
    g += `<rect x="${px(e.x - 0.45)}" y="${px(e.y - 0.45)}" width="${px(0.9)}" height="${px(0.9)}" fill="#1b1f24" stroke="${c}" stroke-width="2"/>`;
    g += `<path d="M${px(e.x - 0.45)} ${px(e.y - 0.45)} L${px(e.x + 0.45)} ${px(e.y + 0.45)} M${px(e.x + 0.45)} ${px(e.y - 0.45)} L${px(e.x - 0.45)} ${px(e.y + 0.45)}" stroke="${c}" stroke-width="1"/>`;
    g += `<text x="${px(e.x)}" y="${px(e.y + 1.05)}" text-anchor="middle" font-size="9" fill="${c}">${esc(e.crate ?? '')} @${f(e.t)}s</text>`;
  }

  // Spawns with their clear zone and heading.
  arena.spawns.forEach((s, i) => {
    g += `<circle cx="${px(s.x)}" cy="${px(s.y)}" r="${px(3.5)}" fill="#ffffff" fill-opacity="0.03" stroke="#ffffff" stroke-opacity="0.35" stroke-dasharray="3 5"/>`;
    g += arrow(s.x, s.y, s.angle, 1.5, '#ffffff', 2);
    g += `<circle cx="${px(s.x)}" cy="${px(s.y)}" r="${px(0.6)}" fill="#f8fafc" stroke="#0b0d10" stroke-width="1.5"/>`;
    g += `<text x="${px(s.x)}" y="${px(s.y + 0.22)}" text-anchor="middle" font-size="12" font-weight="700" fill="#0b0d10">${i + 1}</text>`;
  });

  // Walls and compass.
  g += `<rect x="0" y="0" width="${aw}" height="${ah}" fill="none" stroke="${line}" stroke-width="4"/>`;
  g += `<text x="${aw / 2}" y="-7" text-anchor="middle" font-size="11" fill="${line}">N</text>`;
  g += `<text x="${aw / 2}" y="${ah + 15}" text-anchor="middle" font-size="11" fill="${line}">S</text>`;
  g += `<text x="-13" y="${ah / 2 + 4}" text-anchor="middle" font-size="11" fill="${line}">W</text>`;
  g += `<text x="${aw + 13}" y="${ah / 2 + 4}" text-anchor="middle" font-size="11" fill="${line}">E</text>`;

  // Legend.
  let lg = '';
  let ly = 0;
  const row = (swatch: string, text: string, sub = ''): void => {
    lg += `<g transform="translate(0 ${ly})">${swatch}<text x="34" y="5" font-size="12" fill="#e8ecf1">${esc(text)}</text>`;
    if (sub) lg += `<text x="34" y="19" font-size="10" fill="#9aa5b1">${esc(sub)}</text>`;
    lg += '</g>';
    ly += sub ? 34 : 22;
  };
  const heading = (text: string): void => {
    lg += `<text x="0" y="${ly + 4}" font-size="11" font-weight="700" fill="${line}" letter-spacing="1.5">${esc(text.toUpperCase())}</text>`;
    ly += 20;
  };
  const sw = (fill: string, stroke: string, round: boolean, extra = ''): string =>
    round
      ? `<circle cx="12" cy="1" r="9" fill="${fill}" stroke="${stroke}" stroke-width="1.5" ${extra}/>`
      : `<rect x="2" y="-8" width="20" height="18" fill="${fill}" stroke="${stroke}" stroke-width="1.5" ${extra}/>`;

  heading('Obstacles');
  for (const kind of ['pillar', 'block', 'barrier', 'bumper'] as ObstacleKind[]) {
    const n = arena.obstacles.filter((o) => o.kind === kind).length;
    if (!n) continue;
    const st = OBSTACLE_STYLE[kind];
    row(sw(st.fill, st.stroke, kind === 'pillar' || kind === 'bumper'), `${st.label} ×${n}`);
  }
  if (!arena.obstacles.length) row('', 'none');
  ly += 6;
  heading('Hazards');
  for (const kind of Object.keys(HAZARD_STYLE) as HazardKind[]) {
    const group = arena.hazards.filter((h) => h.kind === kind);
    if (!group.length) continue;
    const st = HAZARD_STYLE[kind];
    const h0 = group[0];
    const bits: string[] = [];
    if ((h0.period ?? 0) > 0) bits.push(`every ${h0.period}s, on ${f((h0.period ?? 0) * (h0.duty ?? 0))}s, warn ${h0.warn}s`);
    else if (kind !== 'pit') bits.push('always on');
    if (h0.dmg) bits.push(Object.entries(h0.dmg).map(([k, v]) => `${v} ${k}`).join(' + '));
    if (h0.power !== undefined) bits.push(`power ${h0.power}`);
    if (kind === 'turntable') bits.push(`spin ±${Math.abs(h0.dir ?? 0)} rad/s`);
    if (kind === 'pit') bits.push('elimination');
    const round = h0.shape.type === 'circle';
    const fillOp = kind === 'magnet' ? 'fill-opacity="0.3"' : '';
    row(sw(st.fill, st.stroke, round, fillOp), `${st.label} ×${group.length}`, bits.join(' · '));
  }
  if (!arena.hazards.length) row('', 'none');
  ly += 6;
  heading('Markers');
  row(`<circle cx="12" cy="1" r="8" fill="#f8fafc" stroke="#0b0d10"/>`, `Spawn ×${arena.spawns.length}`, 'dashed ring = 3.5 m clear zone');
  row(`<rect x="4" y="-7" width="16" height="16" fill="#1b1f24" stroke="#48e08c" stroke-width="2"/>`, `Supply drop ×${arena.events.filter((e) => e.kind === 'supply_drop').length}`, 'hidden from teams: kind @ time');
  row(`<circle cx="12" cy="1" r="9" fill="none" stroke="#ff3b3b" stroke-dasharray="4 3"/>`, `Final circle r ${arena.suddenDeath.minRadius} m`, `shrinks ${arena.suddenDeath.start}s → ${arena.suddenDeath.end}s, ${arena.suddenDeath.dps} dps`);
  ly += 6;
  heading('Conditions');
  row('', `grip ×${arena.mods.grip}   visibility ×${arena.mods.visibility}`);
  for (const e of arena.events) {
    if (e.kind === 'supply_drop') continue;
    row('', `${e.kind} @${e.t}s for ${e.dur}s`);
  }

  const bodyH = Math.max(ah + 22, ly + 16);
  const totalH = PAD * 2 + 34 + bodyH + notesH;
  let notes = '';
  noteLines.forEach((l, i) => {
    notes += `<text x="0" y="${i * 14 + 12}" font-size="10.5" fill="#c4ccd6" xml:space="preserve">${esc(l)}</text>`;
  });

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" font-family="DejaVu Sans, Verdana, Arial, sans-serif">` +
    `<defs>` +
    `<radialGradient id="gFlame"><stop offset="0" stop-color="#fff2b0" stop-opacity="0.95"/><stop offset="0.45" stop-color="#ff8a1a" stop-opacity="0.85"/><stop offset="1" stop-color="#b3200a" stop-opacity="0.55"/></radialGradient>` +
    `<radialGradient id="gGlow" cx="0.5" cy="0.5" r="0.75"><stop offset="0" stop-color="${glow}" stop-opacity="0.13"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient>` +
    `<pattern id="pStripe" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="10" height="10" fill="#1a1a1a"/><rect width="5" height="10" fill="#ffd60a"/></pattern>` +
    `</defs>` +
    `<rect width="${totalW}" height="${totalH}" fill="#0d1014"/>` +
    `<text x="${PAD}" y="${PAD + 4}" font-size="17" font-weight="700" fill="#f3f6f9">${esc(arena.name)}</text>` +
    `<text x="${PAD}" y="${PAD + 21}" font-size="11" fill="#9aa5b1">${esc(`${arena.id} · theme ${arena.theme} · seed ${arena.seed} · ${W} × ${H} m · ${arena.obstacles.length} obstacles · ${arena.hazards.length} hazards`)}</text>` +
    `<g transform="translate(${PAD} ${PAD + 34})">${g}</g>` +
    `<g transform="translate(${PAD * 2 + aw} ${PAD + 44})">${lg}</g>` +
    `<g transform="translate(${PAD} ${PAD + 34 + bodyH})">${notes}</g>` +
    `</svg>`
  );
}

function main(argv: string[]): void {
  const [theme, seedArg, out, roundArg, entrantsArg] = argv;
  if (!theme || seedArg === undefined || !out) {
    console.error('usage: npx tsx src/arena/preview.ts <theme> <seed> <out.svg> [round=1] [entrants=6]');
    process.exitCode = 1;
    return;
  }
  const arena = generateArena({
    theme,
    seed: Number(seedArg),
    entrants: entrantsArg === undefined ? 6 : Number(entrantsArg),
    round: roundArg === undefined ? 1 : Number(roundArg),
  });
  writeFileSync(out, renderArenaSvg(arena));
  console.log(`${arena.name} (${arena.id}) → ${out}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
