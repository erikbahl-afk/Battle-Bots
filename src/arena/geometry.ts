// Geometry helpers for the arena generator: shapes, distances, symmetry and coarse grids.
//
// Conventions (shared with the engine):
//   - Arena origin is the top-left corner, x runs right (east), y runs down (south).
//   - Circles AND boxes are positioned by their CENTRE.
//   - A box's `angle` rotates it about its centre (radians, measured from +x towards +y, i.e.
//     clockwise on screen). Axis-aligned boxes omit `angle`; a quarter-turned box is stored with
//     w/h swapped instead of angle = π/2, so axis-aligned geometry is exact.
import type { Shape } from '../shared/types';

export type CircleShape = Extract<Shape, { type: 'circle' }>;
export type BoxShape = Extract<Shape, { type: 'box' }>;

export interface Vec {
  x: number;
  y: number;
}

export interface Aabb {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Round to 2 decimals (and never return -0). */
export function r2(v: number): number {
  return Math.round(v * 100) / 100 + 0;
}

/** Round to 4 decimals (angles). */
export function r4(v: number): number {
  return Math.round(v * 10000) / 10000 + 0;
}

/** Normalise a direction to (−π, π]. */
export function normAngle(a: number): number {
  let v = a % (2 * Math.PI);
  if (v > Math.PI) v -= 2 * Math.PI;
  if (v <= -Math.PI) v += 2 * Math.PI;
  return v;
}

/** Box orientations repeat every half turn: normalise to (−π/2, π/2]. */
export function normHalfTurn(a: number): number {
  let v = a % Math.PI;
  if (v > Math.PI / 2) v -= Math.PI;
  if (v <= -Math.PI / 2) v += Math.PI;
  return v;
}

export function circle(x: number, y: number, r: number): CircleShape {
  return { type: 'circle', x: r2(x), y: r2(y), r: r2(r) };
}

/** Canonical box: centre (x, y), size w × h, rotated by `angle` about the centre. */
export function box(x: number, y: number, w: number, h: number, angle = 0): BoxShape {
  const a = normHalfTurn(angle);
  if (Math.abs(Math.abs(a) - Math.PI / 2) < 1e-3) return { type: 'box', x: r2(x), y: r2(y), w: r2(h), h: r2(w) };
  if (Math.abs(a) < 1e-3) return { type: 'box', x: r2(x), y: r2(y), w: r2(w), h: r2(h) };
  return { type: 'box', x: r2(x), y: r2(y), w: r2(w), h: r2(h), angle: r4(a) };
}

export function shapeArea(s: Shape): number {
  return s.type === 'circle' ? Math.PI * s.r * s.r : s.w * s.h;
}

/** Signed distance from a point to the shape boundary (negative inside). */
export function sdf(s: Shape, px: number, py: number): number {
  if (s.type === 'circle') return Math.hypot(px - s.x, py - s.y) - s.r;
  let dx = px - s.x;
  let dy = py - s.y;
  if (s.angle) {
    const c = Math.cos(s.angle);
    const sn = Math.sin(s.angle);
    const lx = dx * c + dy * sn;
    dy = -dx * sn + dy * c;
    dx = lx;
  }
  const qx = Math.abs(dx) - s.w / 2;
  const qy = Math.abs(dy) - s.h / 2;
  if (qx <= 0 && qy <= 0) return Math.max(qx, qy);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
}

export function contains(s: Shape, px: number, py: number): boolean {
  return sdf(s, px, py) <= 0;
}

/** World-space corners of a box, in order around the perimeter. */
export function boxCorners(s: BoxShape): Vec[] {
  const a = s.angle ?? 0;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const hw = s.w / 2;
  const hh = s.h / 2;
  const out: Vec[] = [];
  for (const [lx, ly] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]) {
    out.push({ x: s.x + lx * c - ly * sn, y: s.y + lx * sn + ly * c });
  }
  return out;
}

export function shapeBounds(s: Shape): Aabb {
  if (s.type === 'circle') return { x0: s.x - s.r, y0: s.y - s.r, x1: s.x + s.r, y1: s.y + s.r };
  if (!s.angle) return { x0: s.x - s.w / 2, y0: s.y - s.h / 2, x1: s.x + s.w / 2, y1: s.y + s.h / 2 };
  const c = Math.abs(Math.cos(s.angle));
  const sn = Math.abs(Math.sin(s.angle));
  const ex = (s.w * c + s.h * sn) / 2;
  const ey = (s.w * sn + s.h * c) / 2;
  return { x0: s.x - ex, y0: s.y - ey, x1: s.x + ex, y1: s.y + ey };
}

/** Distance between two axis-aligned boxes (0 when they touch or overlap). */
export function aabbGap(a: Aabb, b: Aabb): number {
  const dx = Math.max(a.x0 - b.x1, b.x0 - a.x1, 0);
  const dy = Math.max(a.y0 - b.y1, b.y0 - a.y1, 0);
  return Math.hypot(dx, dy);
}

function boxGap(a: BoxShape, b: BoxShape): number {
  const ca = boxCorners(a);
  const cb = boxCorners(b);
  // Separating-axis test on the two face directions of each box.
  let sep = -Infinity;
  for (const poly of [ca, cb]) {
    for (let i = 0; i < 2; i++) {
      const ex = poly[i + 1].x - poly[i].x;
      const ey = poly[i + 1].y - poly[i].y;
      const len = Math.hypot(ex, ey) || 1;
      const ax = ex / len;
      const ay = ey / len;
      let minA = Infinity;
      let maxA = -Infinity;
      let minB = Infinity;
      let maxB = -Infinity;
      for (const p of ca) {
        const d = p.x * ax + p.y * ay;
        if (d < minA) minA = d;
        if (d > maxA) maxA = d;
      }
      for (const p of cb) {
        const d = p.x * ax + p.y * ay;
        if (d < minB) minB = d;
        if (d > maxB) maxB = d;
      }
      const d = Math.max(minB - maxA, minA - maxB);
      if (d > sep) sep = d;
    }
  }
  if (sep <= 0) return sep; // overlapping: negative penetration depth
  // Disjoint convex polygons: the closest pair always involves a vertex of one of them.
  let best = Infinity;
  for (const v of ca) best = Math.min(best, sdf(b, v.x, v.y));
  for (const v of cb) best = Math.min(best, sdf(a, v.x, v.y));
  return best;
}

/** Boundary-to-boundary distance between two shapes; ≤ 0 when they touch or overlap. */
export function shapeGap(a: Shape, b: Shape): number {
  if (a.type === 'circle') {
    if (b.type === 'circle') return Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;
    return sdf(b, a.x, a.y) - a.r;
  }
  if (b.type === 'circle') return sdf(a, b.x, b.y) - b.r;
  return boxGap(a, b);
}

/**
 * Distance along a unit ray (ox,oy)+t·(dx,dy) to the first hit on a shape.
 * Returns 0 when the origin is inside and Infinity when the ray misses.
 */
export function rayHit(s: Shape, ox: number, oy: number, dx: number, dy: number): number {
  if (s.type === 'circle') {
    const cx = ox - s.x;
    const cy = oy - s.y;
    const c = cx * cx + cy * cy - s.r * s.r;
    if (c <= 0) return 0;
    const b = cx * dx + cy * dy;
    const disc = b * b - c;
    if (disc < 0) return Infinity;
    const t = -b - Math.sqrt(disc);
    return t >= 0 ? t : Infinity;
  }
  let px = ox - s.x;
  let py = oy - s.y;
  let vx = dx;
  let vy = dy;
  if (s.angle) {
    const c = Math.cos(s.angle);
    const sn = Math.sin(s.angle);
    [px, py] = [px * c + py * sn, -px * sn + py * c];
    [vx, vy] = [vx * c + vy * sn, -vx * sn + vy * c];
  }
  let tmin = -Infinity;
  let tmax = Infinity;
  const axes: [number, number, number][] = [[px, vx, s.w / 2], [py, vy, s.h / 2]];
  for (const [p, v, half] of axes) {
    if (Math.abs(v) < 1e-12) {
      if (Math.abs(p) > half) return Infinity;
      continue;
    }
    const t1 = (-half - p) / v;
    const t2 = (half - p) / v;
    tmin = Math.max(tmin, Math.min(t1, t2));
    tmax = Math.min(tmax, Math.max(t1, t2));
    if (tmin > tmax) return Infinity;
  }
  if (tmax < 0) return Infinity;
  return Math.max(tmin, 0);
}

// ───────────────────────── Symmetry ─────────────────────────

/** Arena symmetry: 180° rotation, mirror left↔right, mirror top↔bottom, or both mirrors. */
export type Sym = 'rot' | 'mx' | 'my' | 'd2';
/** One symmetry operation. */
export type Xf = 'id' | 'mx' | 'my' | 'rot';

export const SYM_OPS: Record<Sym, Xf[]> = {
  rot: ['id', 'rot'],
  mx: ['id', 'mx'],
  my: ['id', 'my'],
  d2: ['id', 'mx', 'my', 'rot'],
};

export function xfPoint(xf: Xf, x: number, y: number, W: number, H: number): Vec {
  switch (xf) {
    case 'mx': return { x: W - x, y };
    case 'my': return { x, y: H - y };
    case 'rot': return { x: W - x, y: H - y };
    default: return { x, y };
  }
}

export function xfShape(xf: Xf, s: Shape, W: number, H: number): Shape {
  const p = xfPoint(xf, s.x, s.y, W, H);
  if (s.type === 'circle') return circle(p.x, p.y, s.r);
  const a = s.angle ?? 0;
  return box(p.x, p.y, s.w, s.h, xf === 'mx' || xf === 'my' ? -a : a);
}

/** Transform a direction (e.g. a conveyor push direction). */
export function xfDir(xf: Xf, dir: number): number {
  switch (xf) {
    case 'mx': return normAngle(Math.PI - dir);
    case 'my': return normAngle(-dir);
    case 'rot': return normAngle(dir + Math.PI);
    default: return normAngle(dir);
  }
}

/** Transform a spin (mirrors reverse the sense of rotation). */
export function xfSpin(xf: Xf, spin: number): number {
  return xf === 'mx' || xf === 'my' ? -spin : spin;
}

// ───────────────────────── Clearance grid ─────────────────────────

/**
 * Clearance field sampled at cell centres: distance from each centre to the nearest wall or
 * stamped blocker, capped at `cap`. Used for path-width flood fills and free-floor sampling.
 */
export class Field {
  readonly nx: number;
  readonly ny: number;
  readonly d: Float64Array;

  constructor(readonly W: number, readonly H: number, readonly cell: number, readonly cap: number) {
    this.nx = Math.max(1, Math.round(W / cell));
    this.ny = Math.max(1, Math.round(H / cell));
    this.d = new Float64Array(this.nx * this.ny);
    for (let j = 0; j < this.ny; j++) {
      const y = (j + 0.5) * cell;
      for (let i = 0; i < this.nx; i++) {
        const x = (i + 0.5) * cell;
        this.d[j * this.nx + i] = Math.min(cap, x, W - x, y, H - y);
      }
    }
  }

  stamp(s: Shape): this {
    const b = shapeBounds(s);
    const { cell, nx, ny, cap, d } = this;
    const i0 = Math.max(0, Math.floor((b.x0 - cap) / cell));
    const i1 = Math.min(nx - 1, Math.floor((b.x1 + cap) / cell));
    const j0 = Math.max(0, Math.floor((b.y0 - cap) / cell));
    const j1 = Math.min(ny - 1, Math.floor((b.y1 + cap) / cell));
    for (let j = j0; j <= j1; j++) {
      const y = (j + 0.5) * cell;
      for (let i = i0; i <= i1; i++) {
        const v = sdf(s, (i + 0.5) * cell, y);
        const k = j * nx + i;
        if (v < d[k]) d[k] = v;
      }
    }
    return this;
  }

  stampAll(shapes: Iterable<Shape>): this {
    for (const s of shapes) this.stamp(s);
    return this;
  }

  /** Index of the cell containing a point (clamped to the grid). */
  index(x: number, y: number): number {
    const i = Math.min(this.nx - 1, Math.max(0, Math.floor(x / this.cell)));
    const j = Math.min(this.ny - 1, Math.max(0, Math.floor(y / this.cell)));
    return j * this.nx + i;
  }

  at(x: number, y: number): number {
    return this.d[this.index(x, y)];
  }

  /**
   * 4-connected flood fill over cells with clearance ≥ `minClear`, starting from the cell that
   * contains (sx, sy). Returns a mask (1 = reached). `maxSteps` bounds the walk (in cells).
   */
  flood(sx: number, sy: number, minClear: number, maxSteps = Infinity): Uint8Array {
    const { nx, ny, d } = this;
    const seen = new Uint8Array(nx * ny);
    const start = this.index(sx, sy);
    if (d[start] < minClear) return seen;
    let frontier = [start];
    seen[start] = 1;
    let steps = 0;
    while (frontier.length && steps < maxSteps) {
      const next: number[] = [];
      for (const k of frontier) {
        const i = k % nx;
        const j = (k - i) / nx;
        if (i > 0 && !seen[k - 1] && d[k - 1] >= minClear) { seen[k - 1] = 1; next.push(k - 1); }
        if (i < nx - 1 && !seen[k + 1] && d[k + 1] >= minClear) { seen[k + 1] = 1; next.push(k + 1); }
        if (j > 0 && !seen[k - nx] && d[k - nx] >= minClear) { seen[k - nx] = 1; next.push(k - nx); }
        if (j < ny - 1 && !seen[k + nx] && d[k + nx] >= minClear) { seen[k + nx] = 1; next.push(k + nx); }
      }
      frontier = next;
      steps++;
    }
    return seen;
  }
}
