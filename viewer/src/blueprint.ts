// Blueprint drawing of a BotBuild (top view, front pointing up) for the pit and workshop.
// Geometry comes from the parts catalog (chassis shape/size/hardpoints); names fall back to the show's part table.
import { CATALOG } from '../../src/data/catalog';
import type { BotBuild, ChassisDef, Facing, MountFacing, PartDef } from '../../src/shared/types';
import { edgeFacing, shapePoints } from './battle';
import { esc } from './util';

export interface PartInfo { name: string; category: string; kind?: string }
export type PartLookup = (id: string) => PartInfo | undefined;

const SIDES: Facing[] = ['front', 'rear', 'left', 'right'];
const MOUNTS: MountFacing[] = ['front', 'left', 'right', 'rear', 'top'];

export interface BlueprintOpts {
  /** Slot keys to highlight as new since the last fielded bot. */
  fresh?: Set<string>;
  /** Condition fraction per slot key (colours plates and parts). */
  cond?: Record<string, number>;
  color?: string;
  parts?: PartLookup;
  /** Draw text callouts for weapons and plates. */
  labels?: boolean;
  /** Filled with the callouts (weapons, fresh plates/drive) for an HTML key beside an unlabelled drawing. */
  key?: { text: string; where: string; isNew: boolean; wpn: boolean; cond?: number }[];
}

/** Slot key → part id for every fitted part of a build. */
export function buildSlots(b: BotBuild): Map<string, string> {
  const m = new Map<string, string>();
  const put = (k: string, id: string | null | undefined) => { if (id) m.set(k, id); };
  put('hull', b.chassis); put('drive', b.drive); put('motor', b.motor); put('power', b.power); put('controller', b.controller); put('sensor', b.sensor);
  for (const f of ['front', 'rear', 'left', 'right', 'top', 'bottom'] as Facing[]) put(`armor.${f}`, b.armor?.[f]);
  for (const f of MOUNTS) (b.mounts?.[f] ?? []).forEach((id, i) => put(`mount.${f}.${i}`, id));
  (b.bays ?? []).forEach((id, i) => put(`bay.${i}`, id));
  return m;
}

/** Slots whose part differs from the previous build (all of them on a debut). */
export function freshSlots(prev: BotBuild | undefined, next: BotBuild): Set<string> {
  const b = buildSlots(next);
  if (!prev) return new Set();
  const a = buildSlots(prev);
  const out = new Set<string>();
  if (prev.chassis !== next.chassis) out.add('hull');
  for (const [k, id] of b) if (a.get(k) !== id) out.add(k);
  return out;
}

// damage shades stay red/pink so they never read as the yellow "new part" highlight
const condCol = (f: number | undefined) => (f === undefined ? '#dfe7ef' : f <= 0.001 ? '#ff2d2d' : f < 0.4 ? '#ff5a4a' : f < 0.75 ? '#f0a0a0' : '#dfe7ef');

export function blueprintSvg(b: BotBuild, o: BlueprintOpts = {}): string {
  const ch = CATALOG[b.chassis] as ChassisDef | undefined;
  const L = ch?.length ?? 1.4, W = ch?.width ?? 1.1, hl = L / 2, hw = W / 2;
  const lookup = (id: string): PartInfo | undefined => o.parts?.(id) ?? (CATALOG[id] as PartDef | undefined);
  const fresh = o.fresh ?? new Set<string>();
  const cond = o.cond ?? {};
  const poly = shapePoints(ch?.shape ?? 'box', L, W);
  const faces = poly.map((p, i) => edgeFacing(p, poly[(i + 1) % poly.length], L, W));
  // local (x fwd, −y = left, as in the engine) → svg (X right, Y down) with front up and "left" on the left
  const P = (x: number, y: number): [number, number] => [y, -x];
  const pts = (arr: [number, number][], k = 1) => arr.map(([x, y]) => P(x * k, y * k).map((v) => v.toFixed(3)).join(',')).join(' ');
  const R = Math.max(L, W) / 2;
  const hasW = (f: MountFacing) => (b.mounts?.[f] ?? []).some(Boolean);
  // drawing extents in local metres (weapons stick out past the hull)
  const reach = 0.8;
  const yTop = hl + (hasW('front') ? reach : 0.28), yBot = hl + (hasW('rear') ? reach : 0.22);
  const xExt = Math.max(hw + (hasW('left') || hasW('right') ? reach : 0.36), R * 0.9);
  const u = Math.max(R, 0.6) / 10; // drawing unit (text and strokes)
  const fs = u * 2.2; // label font size
  const M = o.labels ? fs * 6.2 : u * 1.5; // label column width
  const top = -yTop - (o.labels ? u * 3.2 : u * 2.2), bot = yBot + u * 1.2;
  const vx = -xExt - M, vw = 2 * (xExt + M), vh = bot - top;
  const vb = `${vx.toFixed(3)} ${top.toFixed(3)} ${vw.toFixed(3)} ${vh.toFixed(3)}`;
  const s: string[] = [];
  const glow = (k: string) => (fresh.has(k) ? ' class="bp-new"' : '');
  // grid
  s.push(`<defs><pattern id="bpg" width="${(u * 2).toFixed(3)}" height="${(u * 2).toFixed(3)}" patternUnits="userSpaceOnUse"><path d="M ${(u * 2).toFixed(3)} 0 L 0 0 0 ${(u * 2).toFixed(3)}" fill="none" stroke="rgba(120,180,230,.14)" stroke-width="${(u * 0.06).toFixed(3)}"/></pattern></defs>`);
  s.push(`<rect x="${vx.toFixed(3)}" y="${top.toFixed(3)}" width="${vw.toFixed(3)}" height="${vh.toFixed(3)}" fill="url(#bpg)"/>`);
  // front arrow
  s.push(`<path d="M 0 ${(top + u * 0.4).toFixed(3)} l ${(u * 0.9).toFixed(3)} ${(u * 1.2).toFixed(3)} h ${(-u * 1.8).toFixed(3)} z" fill="rgba(160,200,235,.5)"/>`);
  if (o.labels) s.push(`<text x="0" y="${(top + u * 2.6).toFixed(3)}" class="bp-t bp-dim" font-size="${(u * 0.9).toFixed(3)}" text-anchor="middle">FRONT</text>`);
  // callouts, laid out in two columns beside the drawing so they never overlap
  interface Callout { ax: number; ay: number; text: string; cls: string; isNew: boolean; side: -1 | 0 | 1 }
  const callouts: Callout[] = [];
  const callout = (ax: number, ay: number, text: string, cls: string, key: string, side: -1 | 0 | 1) => {
    if (o.labels) callouts.push({ ax, ay, text, cls, isNew: fresh.has(key), side });
    const where = /^mount\.(\w+)/.exec(key)?.[1] ?? /^armor\.(\w+)/.exec(key)?.[1] ?? key;
    o.key?.push({ text: text.replace(/^top: /, ''), where, isNew: fresh.has(key), wpn: cls === 'bp-wpn', cond: cond[key] });
  };

  // drive
  const dk = (lookup(b.drive)?.kind ?? (CATALOG[b.drive] as { kind?: string } | undefined)?.kind ?? 'wheels') as string;
  const driveStroke = condCol(cond.drive);
  const dg: string[] = [];
  if (dk === 'tracks') for (const sy of [-1, 1]) { const [x, y] = P(hl * 1.02, sy * hw); dg.push(`<rect x="${(x - 0.11).toFixed(3)}" y="${y.toFixed(3)}" width="0.22" height="${(L * 1.04).toFixed(3)}" rx="0.05"/>`); }
  else if (dk === 'legs') for (let k = 0; k < 3; k++) for (const sy of [-1, 1]) { const [x1, y1] = P((k - 1) * hl * 0.7, sy * hw * 0.8), [x2, y2] = P((k - 1) * hl * 0.7 + 0.08, sy * (hw + 0.32)); dg.push(`<path d="M ${x1.toFixed(3)} ${y1.toFixed(3)} L ${x2.toFixed(3)} ${y2.toFixed(3)}" stroke-width="0.07" fill="none"/>`); }
  else if (dk === 'hover') dg.push(`<polygon points="${pts(poly, 1.18)}" fill="none" stroke-dasharray="0.06 0.05"/>`);
  else if (dk === 'omni') for (const [x0, y0] of [[hl * 0.72, hw], [hl * 0.72, -hw], [-hl * 0.72, hw], [-hl * 0.72, -hw]]) { const [x, y] = P(x0, y0); dg.push(`<circle cx="${x.toFixed(3)}" cy="${y.toFixed(3)}" r="0.13"/>`); }
  else for (const [x0, y0] of [[hl * 0.58, hw], [hl * 0.58, -hw], [-hl * 0.58, hw], [-hl * 0.58, -hw]]) { const [x, y] = P(x0, y0); dg.push(`<rect x="${(x - 0.075).toFixed(3)}" y="${(y - 0.17).toFixed(3)}" width="0.15" height="0.34" rx="0.03"/>`); }
  s.push(`<g${glow('drive')} fill="rgba(20,30,40,.9)" stroke="${driveStroke}" stroke-width="0.025">${dg.join('')}</g>`);

  // chassis
  s.push(`<polygon${glow('hull')} points="${pts(poly)}" fill="${o.color ? o.color + '22' : 'rgba(120,180,230,.08)'}" stroke="${condCol(cond.hull)}" stroke-width="0.03"/>`);
  s.push(`<polygon points="${pts(poly, 0.62)}" fill="none" stroke="rgba(160,200,235,.25)" stroke-width="0.012" stroke-dasharray="0.04 0.03"/>`);

  // armour plates per side facing
  for (const f of SIDES) {
    const id = b.armor?.[f];
    if (!id) continue;
    const key = `armor.${f}`;
    const segs: string[] = [];
    let mx = 0, my = 0, n = 0;
    poly.forEach((p, i) => {
      if (faces[i] !== f) return;
      const q = poly[(i + 1) % poly.length];
      const [x1, y1] = P(p[0], p[1]), [x2, y2] = P(q[0], q[1]);
      segs.push(`M ${x1.toFixed(3)} ${y1.toFixed(3)} L ${x2.toFixed(3)} ${y2.toFixed(3)}`);
      mx += (x1 + x2) / 2; my += (y1 + y2) / 2; n++;
    });
    if (!segs.length) continue;
    s.push(`<path${glow(key)} d="${segs.join(' ')}" stroke="${condCol(cond[key])}" stroke-width="0.075" stroke-linecap="round" fill="none"/>`);
    if (fresh.has(key)) callout(mx / n, my / n, `${lookup(id)?.name ?? id}`, 'bp-plate', key, f === 'left' ? -1 : f === 'right' ? 1 : 0);
  }
  if (b.armor?.top) s.push(`<polygon${glow('armor.top')} points="${pts(poly, 0.8)}" fill="none" stroke="${condCol(cond['armor.top'])}" stroke-width="0.03" stroke-dasharray="0.09 0.04"/>`);
  if (b.armor?.bottom) s.push(`<polygon${glow('armor.bottom')} points="${pts(poly, 0.9)}" fill="none" stroke="${condCol(cond['armor.bottom'])}" stroke-width="0.015"/>`);

  // internals: power, controller, sensor, bays as small labelled boxes along the centre line
  const inner: [string, string][] = [];
  for (const k of ['power', 'controller', 'sensor']) { const id = (b as unknown as Record<string, string | null | undefined>)[k]; if (id) inner.push([k, id]); }
  (b.bays ?? []).forEach((id, i) => inner.push([`bay.${i}`, id]));
  const box = Math.min(W * 0.5, 0.42), gap = 0.05;
  const cols = 2, rows = Math.ceil(inner.length / cols);
  inner.forEach(([k, id], i) => {
    const r = Math.floor(i / cols), c = i % cols;
    const x = (c - (cols - 1) / 2) * (box + gap) - box / 2;
    const y = (r - (rows - 1) / 2) * (box * 0.5 + gap) - box * 0.25 + L * 0.05;
    const info = lookup(id);
    const cat = info?.category ?? (k.startsWith('bay') ? 'module' : k);
    s.push(`<g${glow(k)}><rect x="${x.toFixed(3)}" y="${y.toFixed(3)}" width="${box.toFixed(3)}" height="${(box * 0.5).toFixed(3)}" rx="0.02" class="bp-box k-${esc(cat)}" stroke="${condCol(cond[k])}"/><title>${esc(info?.name ?? id)}</title></g>`);
  });

  // weapons and mount modules on hardpoints (empty hardpoints dashed)
  for (const f of MOUNTS) {
    const hp = ch?.mounts?.[f] ?? [];
    const fitted = b.mounts?.[f] ?? [];
    const n = Math.max(hp.length, fitted.length);
    for (let i = 0; i < n; i++) {
      const off = n > 1 ? (i - (n - 1) / 2) * 0.5 : 0;
      const [lx, ly] = f === 'front' ? [hl, off] : f === 'rear' ? [-hl, off] : f === 'left' ? [off, -hw] : f === 'right' ? [off, hw] : [off * 0.6, 0];
      const [x, y] = P(lx, ly);
      const rot = { front: 0, rear: 180, left: -90, right: 90, top: 0 }[f]; // svg degrees; front = up
      const id = fitted[i];
      const key = `mount.${f}.${i}`;
      if (!id) { s.push(`<rect x="${(x - 0.08).toFixed(3)}" y="${(y - 0.08).toFixed(3)}" width="0.16" height="0.16" fill="none" stroke="rgba(160,200,235,.45)" stroke-width="0.015" stroke-dasharray="0.03 0.025"/>`); continue; }
      const info = lookup(id);
      s.push(`<g${glow(key)} transform="translate(${x.toFixed(3)} ${y.toFixed(3)}) rotate(${rot})">${weaponGlyph(info?.kind ?? '', info?.category ?? 'weapon', condCol(cond[key]), (hp[i] ?? 1) as number)}<title>${esc(info?.name ?? id)}</title></g>`);
      callout(x, y, `${f === 'top' ? 'top: ' : ''}${info?.name ?? id}`, 'bp-wpn', key, f === 'left' ? -1 : f === 'right' ? 1 : 0);
    }
  }
  // fresh drive / motor get a callout too (they have no other label)
  for (const k of ['drive', 'motor'] as const) if (fresh.has(k) && b[k]) { const [x, y] = P(-hl * 0.58, k === 'drive' ? hw : 0); callout(x, y, lookup(b[k])?.name ?? b[k], 'bp-plate', k, 0); }
  s.push(layoutCallouts(callouts, { xExt, top: top + u * 3.4, bot, fs }));

  return `<svg class="bp${o.labels ? '' : ' bp-mini'}" viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Blueprint of ${esc(b.name)}">${s.join('')}</svg>`;
}

/** Split a label into at most three lines of about `max` characters (the "+ " new-part marker rides on line one). */
function wrap2(t: string, max = 10): string[] {
  const pre = t.startsWith('+ ') ? '+ ' : '';
  const w = t.slice(pre.length).split(' ');
  const lines: string[] = [];
  while (w.length && lines.length < 3) {
    let a = w.shift()!;
    while (w.length && (a + ' ' + w[0]).length <= max) a += ' ' + w.shift();
    lines.push(a);
  }
  if (w.length) lines[2] = (lines[2] + ' ' + w.join(' ')).slice(0, max) + '…';
  lines[0] = pre + lines[0];
  return lines;
}

/** After layout: squeeze any callout that still runs past the drawing's edge (fallback fonts are wider than ours). */
export function fitBlueprintLabels(root: ParentNode) {
  root.querySelectorAll<SVGSVGElement>('svg.bp:not(.bp-mini)').forEach((svg) => {
    const vb = svg.viewBox.baseVal;
    if (!vb || !vb.width) return;
    svg.querySelectorAll<SVGTextElement>('text.bp-t tspan').forEach((ts) => {
      let len = 0;
      try { len = ts.getComputedTextLength(); } catch { return; }
      const txt = ts.parentNode as SVGTextElement;
      const x = Number(ts.getAttribute('x'));
      const end = txt.getAttribute('text-anchor') === 'end';
      const room = end ? x - vb.x - vb.width * 0.01 : vb.x + vb.width * 0.99 - x;
      if (len > room && room > 0) { ts.setAttribute('textLength', room.toFixed(3)); ts.setAttribute('lengthAdjust', 'spacingAndGlyphs'); }
    });
  });
}

function layoutCallouts(cs: { ax: number; ay: number; text: string; cls: string; isNew: boolean; side: -1 | 0 | 1 }[], g: { xExt: number; top: number; bot: number; fs: number }): string {
  if (!cs.length) return '';
  // assign centre items (front/rear/top/internal) to the emptier column, by anchor x first
  const cols: Record<string, typeof cs> = { '-1': [], '1': [] };
  for (const c of cs) if (c.side) cols[c.side].push(c);
  for (const c of cs.filter((c) => !c.side).sort((a, b) => a.ay - b.ay)) {
    const pref = c.ax < -0.02 ? -1 : c.ax > 0.02 ? 1 : 0;
    const side = pref && cols[pref].length <= cols[-pref].length + 1 ? pref : cols['-1'].length < cols['1'].length ? -1 : 1;
    cols[side].push(c);
  }
  const lh = g.fs * 1.08, gap = g.fs * 0.45;
  const out: string[] = [];
  for (const side of [-1, 1] as const) {
    const items = cols[side].sort((a, b) => a.ay - b.ay).map((c) => ({ c, lines: wrap2((c.isNew ? '+ ' : '') + c.text) }));
    const hs = items.map((it) => it.lines.length * lh);
    const ys: number[] = [];
    let y = g.top;
    items.forEach((it, i) => { y = Math.max(y, it.c.ay - hs[i] / 2); ys.push(y); y += hs[i] + gap; });
    // pull back up if the column runs off the bottom
    let over = y - gap - g.bot;
    for (let i = items.length - 1; i >= 0 && over > 0; i--) {
      const floor = i ? ys[i - 1] + hs[i - 1] + gap : g.top;
      const d = Math.min(over, ys[i] - floor);
      for (let j = i; j < items.length; j++) ys[j] -= d;
      over -= d;
    }
    const tx = side * (g.xExt + g.fs * 0.5);
    items.forEach((it, i) => {
      const { c, lines } = it;
      const ly = ys[i] + hs[i] / 2;
      const ex = side * (g.xExt + g.fs * 0.2);
      out.push(`<path d="M ${c.ax.toFixed(3)} ${c.ay.toFixed(3)} L ${(side * g.xExt).toFixed(3)} ${ly.toFixed(3)} L ${ex.toFixed(3)} ${ly.toFixed(3)}" class="bp-lead${c.isNew ? ' new' : ''}"/>`);
      out.push(`<text x="${tx.toFixed(3)}" y="${(ys[i] + lh * 0.8).toFixed(3)}" class="bp-t ${c.cls}${c.isNew ? ' bp-tnew' : ''}" font-size="${g.fs.toFixed(3)}" text-anchor="${side < 0 ? 'end' : 'start'}">${lines.map((l, k) => `<tspan x="${tx.toFixed(3)}"${k ? ` dy="${lh.toFixed(3)}"` : ''}>${esc(l)}</tspan>`).join('')}</text>`);
    });
  }
  return out.join('');
}

/** A small glyph per weapon kind, pointing up (svg -Y) from its hardpoint. */
function weaponGlyph(kind: string, category: string, stroke: string, size: number): string {
  const sw = `stroke="${stroke}" stroke-width="0.022"`;
  const k = 0.8 + size * 0.2;
  if (category !== 'weapon') return `<rect x="-0.1" y="-0.1" width="0.2" height="0.2" class="bp-box k-module" ${sw}/>`;
  switch (kind) {
    case 'ram': return `<path d="M -0.4 0 L -0.4 -0.1 L 0.4 -0.1 L 0.4 0 Z M -0.32 -0.1 l 0.08 -0.14 l 0.08 0.14 M -0.04 -0.1 l 0.08 -0.14 l 0.08 0.14 M 0.2 -0.1 l 0.06 -0.12 l 0.06 0.12" fill="#9fb4c8" ${sw}/>`;
    case 'wedge': return `<path d="M -0.42 0 L 0.42 0 L 0.38 -0.32 L -0.38 -0.32 Z" fill="#8094a8" ${sw}/>`;
    case 'flipper': return `<rect x="-0.22" y="-0.45" width="0.44" height="0.45" fill="#9fb4c8" ${sw}/><rect x="-0.1" y="-0.38" width="0.2" height="0.3" fill="#2a3440"/>`;
    case 'spinner': return `<circle cx="0" cy="${(-0.22 * k).toFixed(3)}" r="${(0.24 * k).toFixed(3)}" fill="#b8c6d4" ${sw} stroke-dasharray="0.05 0.03"/><circle cx="0" cy="${(-0.22 * k).toFixed(3)}" r="0.05" fill="#2a3440"/>`;
    case 'hammer': return `<path d="M 0 0.1 L 0 -0.5" stroke="#8094a8" stroke-width="0.07"/><rect x="-0.16" y="-0.62" width="0.32" height="0.18" fill="#c3ccd6" ${sw}/>`;
    case 'saw': return `<circle cx="0" cy="-0.2" r="0.2" fill="#b8c6d4" ${sw} stroke-dasharray="0.03 0.025"/>`;
    case 'clamp': return `<path d="M -0.1 0 L -0.25 -0.3 L -0.06 -0.5 M 0.1 0 L 0.25 -0.3 L 0.06 -0.5" fill="none" stroke="#c3ccd6" stroke-width="0.06" stroke-linecap="round"/>`;
    case 'flamer': return `<rect x="-0.08" y="-0.3" width="0.16" height="0.32" fill="#7a4a2a" ${sw}/><path d="M 0 -0.32 L -0.22 -0.75 Q 0 -0.85 0.22 -0.75 Z" fill="rgba(255,140,40,.35)"/>`;
    case 'tesla': return `<circle cx="0" cy="-0.1" r="0.14" fill="#2b3a55" stroke="#8fd0ff" stroke-width="0.03"/><path d="M 0 -0.24 l -0.06 -0.12 l 0.08 0.02 l -0.05 -0.14" fill="none" stroke="#bfe3ff" stroke-width="0.025"/>`;
    case 'gun': case 'harpoon': return `<circle cx="0" cy="0" r="${(0.13 * k).toFixed(3)}" fill="#2a3440" ${sw}/><rect x="${(-0.04 * k).toFixed(3)}" y="${(-0.42 * k).toFixed(3)}" width="${(0.08 * k).toFixed(3)}" height="${(0.42 * k).toFixed(3)}" fill="#1c2128" ${sw}/>`;
    case 'beam': return `<circle cx="0" cy="0" r="0.14" fill="#2a3440" ${sw}/><rect x="-0.05" y="-0.38" width="0.1" height="0.38" fill="#59616c"/><circle cx="0" cy="-0.4" r="0.05" fill="#ff5a5a"/>`;
    case 'deployer': return `<rect x="-0.15" y="-0.18" width="0.3" height="0.22" fill="#2a3440" ${sw}/><rect x="-0.15" y="-0.18" width="0.3" height="0.04" fill="#f5b301"/>`;
    case 'emp': return `<circle cx="0" cy="0" r="0.18" fill="#23405f" stroke="#8fd0ff" stroke-width="0.03"/><circle cx="0" cy="0" r="0.32" fill="none" stroke="rgba(143,208,255,.4)" stroke-width="0.015" stroke-dasharray="0.04 0.03"/>`;
    default: return `<rect x="-0.12" y="-0.12" width="0.24" height="0.24" fill="#59616c" ${sw}/>`;
  }
}

/** A standalone icon for one part (weapon glyph pointing up, or a module/armour/drive tile). */
export function partGlyphSvg(id: string, parts?: PartLookup): string {
  const info: PartInfo | undefined = parts?.(id) ?? (CATALOG[id] as unknown as PartInfo | undefined);
  const cat = info?.category ?? 'module';
  let body: string;
  if (cat === 'weapon') body = weaponGlyph(info?.kind ?? '', 'weapon', '#dfe7ef', 1);
  else if (cat === 'armor') body = '<path d="M -0.42 -0.05 L 0.42 -0.05" stroke="#dfe7ef" stroke-width="0.12" stroke-linecap="round"/><path d="M -0.3 0.12 L 0.3 0.12" stroke="#8094a8" stroke-width="0.05"/>';
  else if (cat === 'drive') body = '<rect x="-0.4" y="-0.3" width="0.18" height="0.6" rx="0.04" fill="#1c2128" stroke="#dfe7ef" stroke-width="0.03"/><rect x="0.22" y="-0.3" width="0.18" height="0.6" rx="0.04" fill="#1c2128" stroke="#dfe7ef" stroke-width="0.03"/>';
  else body = `<rect x="-0.26" y="-0.18" width="0.52" height="0.36" rx="0.04" class="bp-box k-${esc(cat)}" stroke="#dfe7ef" stroke-width="0.03"/>`;
  return `<svg class="part-glyph" viewBox="-0.5 -0.85 1 1.1" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;
}
