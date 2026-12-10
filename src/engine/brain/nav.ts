// Grid navigation: clearance field + A* with soft hazard costs + string pulling.
import type { ArenaDef, Shape } from '../../shared/types';
import { C } from '../constants';

export interface CostCircle { x: number; y: number; r: number; cost: number }
export interface PathOpts {
  radius: number;
  crossPits: boolean;
  floorImmune: boolean;
  circles?: CostCircle[];
  ring?: { cx: number; cy: number; r: number } | null;
}

function shapeDist(s: Shape, x: number, y: number): number {
  if (s.type === 'circle') return Math.hypot(x - s.x, y - s.y) - s.r;
  const a = s.angle ?? 0;
  const dx = x - s.x;
  const dy = y - s.y;
  const lx = Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) - s.w / 2;
  const ly = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) - s.h / 2;
  if (lx > 0 || ly > 0) return Math.hypot(Math.max(lx, 0), Math.max(ly, 0));
  return Math.max(lx, ly);
}

export class Nav {
  cell = C.NAV_CELL;
  cols: number;
  rows: number;
  /** Distance from each cell centre to the nearest wall/obstacle. */
  clear: Float32Array;
  /** Distance to the nearest pit (Infinity if none). */
  pit: Float32Array;
  /** Soft cost for floor hazards (avoided by wheels, ignored by hover). */
  floorCost: Float32Array;
  /** Soft cost for hazards that hurt everyone (flame vents, crushers, spike walls). */
  hazCost: Float32Array;
  private g: Float32Array;
  private from: Int32Array;
  private state: Uint8Array;
  private heap: number[] = [];
  private f: Float32Array;

  constructor(public arena: ArenaDef) {
    this.cols = Math.ceil(arena.width / this.cell);
    this.rows = Math.ceil(arena.height / this.cell);
    const n = this.cols * this.rows;
    this.clear = new Float32Array(n);
    this.pit = new Float32Array(n).fill(Infinity);
    this.floorCost = new Float32Array(n);
    this.hazCost = new Float32Array(n);
    this.g = new Float32Array(n);
    this.f = new Float32Array(n);
    this.from = new Int32Array(n);
    this.state = new Uint8Array(n);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const i = r * this.cols + c;
        const x = (c + 0.5) * this.cell;
        const y = (r + 0.5) * this.cell;
        let d = Math.min(x, y, arena.width - x, arena.height - y);
        for (const o of arena.obstacles) d = Math.min(d, shapeDist(o.shape, x, y));
        this.clear[i] = d;
        for (const h of arena.hazards) {
          const hd = shapeDist(h.shape, x, y);
          switch (h.kind) {
            case 'pit': this.pit[i] = Math.min(this.pit[i], hd); break;
            case 'flame_vent': case 'crusher': if (hd < 0.6) this.hazCost[i] += 6; break;
            case 'spike_wall': if (hd < 1.0) this.hazCost[i] += 5; break;
            case 'saw_slot': case 'shock_plate': if (hd < 0.5) this.floorCost[i] += C.NAV_FLOOR_HAZ_COST; break;
            case 'oil_patch': if (hd < 0.2) this.floorCost[i] += 2.5; break;
            case 'magnet': if (hd < 0) this.hazCost[i] += 1; break;
            case 'conveyor': case 'turntable': if (hd < 0) this.floorCost[i] += 0.8; break;
            default: break;
          }
        }
      }
    }
  }

  idx(x: number, y: number): number {
    const c = Math.min(this.cols - 1, Math.max(0, Math.floor(x / this.cell)));
    const r = Math.min(this.rows - 1, Math.max(0, Math.floor(y / this.cell)));
    return r * this.cols + c;
  }
  cx(i: number) { return ((i % this.cols) + 0.5) * this.cell; }
  cy(i: number) { return (Math.floor(i / this.cols) + 0.5) * this.cell; }

  walkable(i: number, o: PathOpts): boolean {
    if (this.clear[i] < o.radius * 0.8) return false;
    if (!o.crossPits && this.pit[i] < o.radius * 0.55 + 0.25) return false;
    return true;
  }
  free(x: number, y: number, o: PathOpts): boolean {
    if (x < 0 || y < 0 || x > this.arena.width || y > this.arena.height) return false;
    return this.walkable(this.idx(x, y), o);
  }
  cost(i: number, o: PathOpts): number {
    let c = this.hazCost[i] + (o.floorImmune ? 0 : this.floorCost[i]);
    if (!o.crossPits && this.pit[i] < o.radius + 1.2) c += 3;
    if (this.clear[i] < o.radius + 0.4) c += 0.6;
    if (o.circles) {
      const x = this.cx(i);
      const y = this.cy(i);
      for (const k of o.circles) if (Math.hypot(x - k.x, y - k.y) < k.r) c += k.cost;
      if (o.ring && Math.hypot(x - o.ring.cx, y - o.ring.cy) > o.ring.r) c += 12;
    } else if (o.ring) {
      if (Math.hypot(this.cx(i) - o.ring.cx, this.cy(i) - o.ring.cy) > o.ring.r) c += 12;
    }
    return c;
  }

  /** Nearest walkable cell centre to a point (spiral search). */
  nearestFree(x: number, y: number, o: PathOpts): { x: number; y: number } {
    const i0 = this.idx(x, y);
    if (this.walkable(i0, o)) return { x, y };
    const c0 = i0 % this.cols;
    const r0 = Math.floor(i0 / this.cols);
    for (let rad = 1; rad < Math.max(this.cols, this.rows); rad++) {
      let best = -1;
      let bd = Infinity;
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
          const r = r0 + dr;
          const c = c0 + dc;
          if (r < 0 || c < 0 || r >= this.rows || c >= this.cols) continue;
          const i = r * this.cols + c;
          if (!this.walkable(i, o)) continue;
          const d = Math.hypot(this.cx(i) - x, this.cy(i) - y);
          if (d < bd) { bd = d; best = i; }
        }
      }
      if (best >= 0) return { x: this.cx(best), y: this.cy(best) };
    }
    return { x, y };
  }

  private lineOk(x1: number, y1: number, x2: number, y2: number, o: PathOpts, maxCost: number): boolean {
    const d = Math.hypot(x2 - x1, y2 - y1);
    const n = Math.max(1, Math.ceil(d / (this.cell * 0.5)));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const i = this.idx(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t);
      if (!this.walkable(i, o) || this.cost(i, o) > maxCost) return false;
    }
    return true;
  }

  /** Waypoints from start to goal (excluding the start). Falls back to a straight line if unreachable. */
  path(sx: number, sy: number, gx: number, gy: number, o: PathOpts): { x: number; y: number }[] {
    const goalP = this.nearestFree(gx, gy, o);
    const startCost = this.cost(this.idx(sx, sy), o);
    if (this.lineOk(sx, sy, goalP.x, goalP.y, o, Math.max(1.5, startCost))) return [goalP];
    const s = this.idx(sx, sy);
    const e = this.idx(goalP.x, goalP.y);
    const { cols, rows, g, f, from, state, heap } = this;
    state.fill(0);
    heap.length = 0;
    g[s] = 0;
    f[s] = 0;
    from[s] = -1;
    state[s] = 1;
    heap.push(s);
    const ex = this.cx(e);
    const ey = this.cy(e);
    let found = false;
    while (heap.length) {
      // pop min f
      let bi = 0;
      for (let k = 1; k < heap.length; k++) if (f[heap[k]] < f[heap[bi]]) bi = k;
      const cur = heap[bi];
      heap[bi] = heap[heap.length - 1];
      heap.pop();
      if (cur === e) { found = true; break; }
      state[cur] = 2;
      const c = cur % cols;
      const r = Math.floor(cur / cols);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nc < 0 || nr >= rows || nc >= cols) continue;
          const ni = nr * cols + nc;
          if (state[ni] === 2) continue;
          if (!this.walkable(ni, o) && ni !== e) continue;
          if (dr && dc && (!this.walkable(r * cols + nc, o) || !this.walkable(nr * cols + c, o))) continue;
          const step = (dr && dc ? 1.4142 : 1) * this.cell * (1 + this.cost(ni, o));
          const ng = g[cur] + step;
          if (state[ni] === 1 && ng >= g[ni]) continue;
          g[ni] = ng;
          f[ni] = ng + Math.hypot(this.cx(ni) - ex, this.cy(ni) - ey);
          from[ni] = cur;
          if (state[ni] !== 1) { state[ni] = 1; heap.push(ni); }
        }
      }
    }
    if (!found) return [goalP];
    const cells: number[] = [];
    for (let i = e; i !== -1 && i !== s; i = from[i]) cells.push(i);
    cells.reverse();
    const pts = cells.map((i) => ({ x: this.cx(i), y: this.cy(i) }));
    if (pts.length) pts[pts.length - 1] = goalP;
    // string pulling
    const out: { x: number; y: number }[] = [];
    let ax = sx;
    let ay = sy;
    let k = 0;
    const maxCost = Math.max(1.5, startCost);
    while (k < pts.length) {
      let far = k;
      for (let j = Math.min(pts.length - 1, k + 14); j > k; j--) {
        if (this.lineOk(ax, ay, pts[j].x, pts[j].y, o, maxCost)) { far = j; break; }
      }
      out.push(pts[far]);
      ax = pts[far].x;
      ay = pts[far].y;
      k = far + 1;
    }
    return out;
  }
}
