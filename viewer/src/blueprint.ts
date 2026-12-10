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

const condCol = (f: number | undefined) => (f === undefined ? '#dfe7ef' : f <= 0.001 ? '#ff3b30' : f < 0.4 ? '#ff7a45' : f < 0.75 ? '#f5b301' : '#dfe7ef');

export function blueprintSvg(b: BotBuild, o: BlueprintOpts = {}): string {
  const ch = CATALOG[b.chassis] as ChassisDef | undefined;
  const L = ch?.length ?? 1.4, W = ch?.width ?? 1.1, hl = L / 2, hw = W / 2;
  const lookup = (id: string): PartInfo | undefined => o.parts?.(id) ?? (CATALOG[id] as PartDef | undefined);
  const fresh = o.fresh ?? new Set<string>();
  const cond = o.cond ?? {};
  const poly = shapePoints(ch?.shape ?? 'box', L, W);
  const faces = poly.map((p, i) => edgeFacing(p, poly[(i + 1) % poly.length], L, W));
  // local (x fwd, y left) → svg (X right, Y down) with front up and "left" on the left
  const P = (x: number, y: number): [number, number] => [-y, -x];
  const pts = (arr: [number, number][], k = 1) => arr.map(([x, y]) => P(x * k, y * k).map((v) => v.toFixed(3)).join(',')).join(' ');
  const R = Math.max(L, W) / 2;
  const pad = R * 0.95;
  const vb = `${(-R - pad).toFixed(2)} ${(-R - pad * 0.75).toFixed(2)} ${(2 * (R + pad)).toFixed(2)} ${(2 * R + pad * 1.5).toFixed(2)}`;
  const u = R / 10; // drawing unit
  const s: string[] = [];
  const glow = (k: string) => (fresh.has(k) ? ' class="bp-new"' : '');
  // grid
  s.push(`<defs><pattern id="bpg" width="${(u * 2).toFixed(3)}" height="${(u * 2).toFixed(3)}" patternUnits="userSpaceOnUse"><path d="M ${(u * 2).toFixed(3)} 0 L 0 0 0 ${(u * 2).toFixed(3)}" fill="none" stroke="rgba(120,180,230,.14)" stroke-width="${(u * 0.06).toFixed(3)}"/></pattern></defs>`);
  s.push(`<rect x="${(-R - pad).toFixed(2)}" y="${(-R - pad * 0.75).toFixed(2)}" width="${(2 * (R + pad)).toFixed(2)}" height="${(2 * R + pad * 1.5).toFixed(2)}" fill="url(#bpg)"/>`);
  // front arrow
  s.push(`<path d="M 0 ${(-R - pad * 0.62).toFixed(3)} l ${(u * 0.9).toFixed(3)} ${(u * 1.2).toFixed(3)} h ${(-u * 1.8).toFixed(3)} z" fill="rgba(160,200,235,.5)"/>`);
  s.push(`<text x="0" y="${(-R - pad * 0.62 + u * 2.3).toFixed(3)}" class="bp-t bp-dim" font-size="${(u * 0.9).toFixed(3)}" text-anchor="middle">FRONT</text>`);

  // drive
  const dk = (lookup(b.drive)?.kind ?? (CATALOG[b.drive] as { kind?: string } | undefined)?.kind ?? 'wheels') as string;
  const driveStroke = condCol(cond.drive);
  const dg: string[] = [];
  if (dk === 'tracks') for (const sy of [-1, 1]) { const [x, y] = P(hl * 1.02, sy * hw + 0.11); dg.push(`<rect x="${(sy > 0 ? x : x - 0.22).toFixed(3)}" y="${y.toFixed(3)}" width="0.22" height="${(L * 1.04).toFixed(3)}" rx="0.05"/>`); }
  else if (dk === 'legs') for (let k = 0; k < 3; k++) for (const sy of [-1, 1]) { const [x1, y1] = P((k - 1) * hl * 0.7, sy * hw * 0.8), [x2, y2] = P((k - 1) * hl * 0.7 + 0.08, sy * (hw + 0.32)); dg.push(`<path d="M ${x1.toFixed(3)} ${y1.toFixed(3)} L ${x2.toFixed(3)} ${y2.toFixed(3)}" stroke-width="0.07" fill="none"/>`); }
  else if (dk === 'hover') dg.push(`<polygon points="${pts(poly, 1.18)}" fill="none" stroke-dasharray="0.06 0.05"/>`);
  else if (dk === 'omni') for (const [x0, y0] of [[hl * 0.72, hw], [hl * 0.72, -hw], [-hl * 0.72, hw], [-hl * 0.72, -hw]]) { const [x, y] = P(x0, y0); dg.push(`<circle cx="${x.toFixed(3)}" cy="${y.toFixed(3)}" r="0.13"/>`); }
  else for (const [x0, y0] of [[hl * 0.58, hw], [hl * 0.58, -hw], [-hl * 0.58, hw], [-hl * 0.58, -hw]]) { const [x, y] = P(x0, y0); dg.push(`<rect x="${(x - 0.075).toFixed(3)}" y="${(y - 0.17).toFixed(3)}" width="0.15" height="0.34" rx="0.03"/>`); }
  s.push(`<g${glow('drive')} fill="rgba(20,30,40,.9)" stroke="${driveStroke}" stroke-width="0.025">${dg.join('')}</g>`);

  // chassis
  s.push(`<polygon${glow('hull')} points="${pts(poly)}" fill="${o.color ? o.color + '22' : 'rgba(120,180,230,.08)'}" stroke="${condCol(cond.hull)}" stroke-width="0.03"/>`);
  s.push(`<polygon points="${pts(poly, 0.62)}" fill="none" stroke="rgba(160,200,235,.25)" stroke-width="0.012" stroke-dasharray="0.04 0.03"/>`);

  // armour plates per side facing
  const labels: string[] = [];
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
    if (o.labels) {
      mx /= n; my /= n;
      const name = lookup(id)?.name ?? id;
      const lx = f === 'left' ? mx - u * 1.2 : f === 'right' ? mx + u * 1.2 : mx;
      const ly = f === 'front' ? my - u * 0.9 : f === 'rear' ? my + u * 1.6 : my;
      labels.push(`<text x="${lx.toFixed(3)}" y="${ly.toFixed(3)}" class="bp-t bp-plate${fresh.has(key) ? ' bp-tnew' : ''}" font-size="${(u * 1.45).toFixed(3)}" text-anchor="${f === 'left' ? 'end' : f === 'right' ? 'start' : 'middle'}" dominant-baseline="middle">${esc(name)}</text>`);
    }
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
      const [lx, ly] = f === 'front' ? [hl, off] : f === 'rear' ? [-hl, off] : f === 'left' ? [off, hw] : f === 'right' ? [off, -hw] : [off * 0.6, 0];
      const [x, y] = P(lx, ly);
      const rot = { front: 0, rear: 180, left: -90, right: 90, top: 0 }[f]; // svg degrees; front = up
      const id = fitted[i];
      const key = `mount.${f}.${i}`;
      if (!id) { s.push(`<rect x="${(x - 0.08).toFixed(3)}" y="${(y - 0.08).toFixed(3)}" width="0.16" height="0.16" fill="none" stroke="rgba(160,200,235,.45)" stroke-width="0.015" stroke-dasharray="0.03 0.025"/>`); continue; }
      const info = lookup(id);
      s.push(`<g${glow(key)} transform="translate(${x.toFixed(3)} ${y.toFixed(3)}) rotate(${rot})">${weaponGlyph(info?.kind ?? '', info?.category ?? 'weapon', condCol(cond[key]), (hp[i] ?? 1) as number)}<title>${esc(info?.name ?? id)}</title></g>`);
      if (o.labels) {
        const far = f === 'top' ? [x, R + pad * 0.5] : f === 'front' ? [x + (off ? off * 0 : 0) + u * 2.2, y - u * 2.4] : f === 'rear' ? [x + u * 2.2, y + u * 2.4] : f === 'left' ? [x - u * 1.6, y - u * 1.8] : [x + u * 1.6, y - u * 1.8];
        const anchor = f === 'left' ? 'end' : f === 'top' ? 'middle' : 'start';
        labels.push(`<path d="M ${x.toFixed(3)} ${y.toFixed(3)} L ${far[0].toFixed(3)} ${(far[1] + (f === 'top' ? -u * 1.4 : u * 0.3)).toFixed(3)}" class="bp-lead"/><text x="${far[0].toFixed(3)}" y="${far[1].toFixed(3)}" class="bp-t bp-wpn${fresh.has(key) ? ' bp-tnew' : ''}" font-size="${(u * 1.7).toFixed(3)}" text-anchor="${anchor}">${f === 'top' ? 'top: ' : ''}${esc(info?.name ?? id)}</text>`);
      }
    }
  }
  s.push(...labels);
  return `<svg class="bp" viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Blueprint of ${esc(b.name)}">${s.join('')}</svg>`;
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
