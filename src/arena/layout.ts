// Placement engine: symmetric stamping of obstacles and hazards with rejection sampling, plus
// the fairness checks (path width, safe lanes, centre standing room) the generator relies on.
import type { HazardKind, ObstacleKind, Shape } from '../shared/types';
import type { Rng } from '../shared/rng';
import {
  type Aabb, type BoxShape, type Sym, type Vec, type Xf,
  Field, SYM_OPS, aabbGap, box, circle, sdf, shapeBounds, shapeGap, xfDir, xfPoint, xfShape, xfSpin,
} from './geometry';

/** Flood-fill cell size (m). */
export const CELL = 0.125;
/** Every pair of spawns is joined by a path at least this wide that avoids obstacles and pits. */
export const PATH_WIDTH = 2.2;
/**
 * Clearance a cell centre needs to count as walkable. The half cell on top of the half path
 * width makes the check conservative: the whole polyline through accepted centres keeps
 * PATH_WIDTH / 2 of clearance, not just the sampled points.
 */
export const NAV_CLEAR = PATH_WIDTH / 2 + CELL / 2;
/** Minimum gap between separate solid things (obstacle groups, pits, walls) so every gap is passable. */
export const SOLID_GAP = 2.6;
/** Nothing is placed within this distance of a spawn point (the rule is 3.5 m). */
export const SPAWN_CLEAR = 3.6;
/** Hazards other than wall-mounted ones keep this far from the walls. */
const WALL_PAD = 0.4;
/** Radius around the arena centre that must keep standing room for the end of sudden death. */
export const FINAL_ZONE = 4.5;

/** Hazards that hurt (everything except movement modifiers and repair pads). */
export const DANGEROUS: ReadonlySet<HazardKind> = new Set<HazardKind>([
  'pit', 'flame_vent', 'crusher', 'saw_slot', 'shock_plate', 'spike_wall',
]);

/** Rough threat weight per hazard kind for the spawn-fairness metric. */
const THREAT: Partial<Record<HazardKind, number>> = {
  pit: 1.4, crusher: 1.2, flame_vent: 1.0, saw_slot: 0.8, shock_plate: 0.8, spike_wall: 0.5,
  oil_patch: 0.3, conveyor: 0.3, turntable: 0.3, magnet: 0.3,
};

export type Wall = 'N' | 'S' | 'W' | 'E';

export interface SpawnPt {
  x: number;
  y: number;
  angle: number;
}

/** A piece before it is committed: either an obstacle (`o`) or a hazard (`h`). */
export interface Proto {
  o?: ObstacleKind;
  h?: HazardKind;
  shape: Shape;
  /** Bumper kick (N·s). */
  kick?: number;
  /** Conveyor: push direction (rad). Turntable: spin sense (+1 or −1). */
  dir?: number;
  /** Built against this wall (spike walls, edge pits, wall-side cover). */
  flush?: Wall;
  /** Keep the orientation exact (no angle jitter). */
  fixed?: boolean;
}

export interface Piece extends Proto {
  /** Pieces placed together with their mirror images share an orbit; they are removed together. */
  orbit: number;
  /** Which mirror image of the orbit this piece belongs to. */
  image: number;
  /** Part of the venue's signature motif (removed last when fixing a layout). */
  sig: boolean;
  /** Added for the later-round danger bonus. */
  extra: boolean;
  /** Nominal (pre-jitter) position, used to recognise mirror duplicates. */
  nom: Vec;
  /** Blocks movement: obstacles and pits. */
  solid: boolean;
  bb: Aabb;
}

export interface PlaceOpts {
  sig?: boolean;
  extra?: boolean;
  /** Override the venue's positional jitter (m). */
  jitter?: number;
}

export interface ScatterOpts extends PlaceOpts {
  /** Candidate positions to sample (default 30). */
  tries?: number;
  /** Keep sampling until this many valid candidates are found, then keep the best-spread one (default 3). */
  best?: number;
  /** Position sampler (defaults to the whole fundamental domain). */
  at?: () => Vec;
  /** Extra score added to the spread score of a candidate (higher is better). */
  score?: (pieces: Piece[]) => number;
}

export interface FairnessMetrics {
  /** Per spawn: floor reachable within a 10 m walk, relative to the empty arena (0..1). */
  mobility: number[];
  /** Per spawn: distance-weighted threat from nearby hazards. */
  danger: number[];
  mobMin: number;
  mobSpread: number;
  dangerSpread: number;
}

function minGap(a: Piece, b: Piece): number {
  if (a.solid && b.solid) return SOLID_GAP;
  if (a.h === 'repair_pad' || b.h === 'repair_pad') return 1.5;
  if (a.o || b.o) return 0.5;
  if (a.h === 'pit' || b.h === 'pit') return 0.8;
  return 0.6;
}

const FLIP_X: Record<Wall, Wall> = { N: 'N', S: 'S', W: 'E', E: 'W' };
const FLIP_Y: Record<Wall, Wall> = { N: 'S', S: 'N', W: 'W', E: 'E' };

function xfWall(xf: Xf, w: Wall): Wall {
  if (xf === 'mx') return FLIP_X[w];
  if (xf === 'my') return FLIP_Y[w];
  if (xf === 'rot') return FLIP_X[FLIP_Y[w]];
  return w;
}

export class Layout {
  readonly W: number;
  readonly H: number;
  readonly cx: number;
  readonly cy: number;
  readonly sym: Sym;
  readonly spawns: SpawnPt[];
  readonly rng: Rng;
  /** Positional jitter applied to every mirror image independently (m). */
  jitter: number;
  /** Orientation jitter for free-standing boxes (rad). */
  angleJitter: number;
  pieces: Piece[] = [];
  private nextOrbit = 1;
  private emptyReach: number[] | null = null;

  constructor(init: { W: number; H: number; sym: Sym; spawns: SpawnPt[]; rng: Rng; jitter: number; angleJitter: number }) {
    this.W = init.W;
    this.H = init.H;
    this.cx = init.W / 2;
    this.cy = init.H / 2;
    this.sym = init.sym;
    this.spawns = init.spawns;
    this.rng = init.rng;
    this.jitter = init.jitter;
    this.angleJitter = init.angleJitter;
  }

  // ───────────── queries ─────────────

  count(kind: HazardKind | ObstacleKind): number {
    let n = 0;
    for (const p of this.pieces) if (p.h === kind || p.o === kind) n++;
    return n;
  }

  get hazardCount(): number {
    let n = 0;
    for (const p of this.pieces) if (p.h) n++;
    return n;
  }

  get obstacleCount(): number {
    let n = 0;
    for (const p of this.pieces) if (p.o) n++;
    return n;
  }

  /** Number of periodic-or-not hazards excluding repair pads (the "danger budget"). */
  get threatCount(): number {
    let n = 0;
    for (const p of this.pieces) if (p.h && p.h !== 'repair_pad') n++;
    return n;
  }

  // ───────────── samplers ─────────────

  /**
   * Random point in the fundamental domain of the symmetry (the half or quarter of the arena
   * that the mirror images are generated from). With probability `pAxis` the point is snapped
   * onto a symmetry axis so that some pieces sit on the centre lines.
   */
  pt(margin = 1.5, pAxis = 0.15): Vec {
    const { W, H, cx, cy, rng } = this;
    const u = rng.next();
    const x = rng.range(margin, cx);
    const y = rng.range(margin, H - margin);
    const yHalf = rng.range(margin, cy);
    const xFull = rng.range(margin, W - margin);
    switch (this.sym) {
      case 'rot':
        return u < pAxis * 0.35 ? { x: cx, y: cy } : { x, y };
      case 'mx':
        return u < pAxis ? { x: cx, y } : { x, y };
      case 'my':
        return u < pAxis ? { x: xFull, y: cy } : { x: xFull, y: yHalf };
      default:
        if (u < pAxis * 0.45) return { x: cx, y: yHalf };
        if (u < pAxis * 0.9) return { x, y: cy };
        if (u < pAxis) return { x: cx, y: cy };
        return { x, y: yHalf };
    }
  }

  /** Point on an ellipse-shaped band around the centre (polar sampling, full circle). */
  ringPt(r0: number, r1: number, squash = this.H / this.W): Vec {
    const a = this.rng.range(0, Math.PI * 2);
    const r = this.rng.range(r0, r1);
    return { x: this.cx + Math.cos(a) * r, y: this.cy + Math.sin(a) * r * Math.max(0.55, squash * 1.25) };
  }

  /**
   * Stretches of wall where a strip `depth` deep can be mounted without coming within the spawn
   * clearance. `t` runs along the wall (x for N/S, y for W/E).
   */
  wallSpans(depth: number, minLen: number): { wall: Wall; t0: number; t1: number }[] {
    const out: { wall: Wall; t0: number; t1: number }[] = [];
    const step = 0.25;
    for (const wall of ['N', 'E', 'S', 'W'] as Wall[]) {
      const len = wall === 'N' || wall === 'S' ? this.W : this.H;
      let start = -1;
      for (let t = 0; t <= len + 1e-9; t += step) {
        let ok = true;
        for (const s of this.spawns) {
          const along = wall === 'N' || wall === 'S' ? s.x : s.y;
          const off = wall === 'N' ? s.y : wall === 'S' ? this.H - s.y : wall === 'W' ? s.x : this.W - s.x;
          if (Math.hypot(t - along, Math.max(0, off - depth)) < SPAWN_CLEAR + 0.05) { ok = false; break; }
        }
        if (ok && start < 0) start = t;
        if ((!ok || t + step > len + 1e-9) && start >= 0) {
          const end = ok ? t : t - step;
          if (end - start >= minLen) out.push({ wall, t0: start, t1: end });
          start = -1;
        }
      }
    }
    return out;
  }

  /** Axis-aligned box built against a wall: `t` is its centre along the wall. */
  flushBox(wall: Wall, t: number, len: number, depth: number): BoxShape {
    // Even hundredths keep the wall-side edge exactly on the wall after rounding.
    const L = Math.round(len * 50) / 50;
    const D = Math.round(depth * 50) / 50;
    const c = Math.round(t * 100) / 100;
    switch (wall) {
      case 'N': return box(c, D / 2, L, D);
      case 'S': return box(c, this.H - D / 2, L, D);
      case 'W': return box(D / 2, c, D, L);
      default: return box(this.W - D / 2, c, D, L);
    }
  }

  // ───────────── placement ─────────────

  private xfProto(xf: Xf, p: Proto): Proto {
    const out: Proto = { ...p, shape: xfShape(xf, p.shape, this.W, this.H) };
    if (p.dir !== undefined) out.dir = p.h === 'turntable' ? xfSpin(xf, p.dir) : xfDir(xf, p.dir);
    if (p.flush) out.flush = xfWall(xf, p.flush);
    return out;
  }

  private jitterParts(parts: Proto[], j: number): Proto[] {
    if (j <= 0) return parts;
    const rng = this.rng;
    const flush = parts[0].flush;
    let dx = rng.range(-j, j);
    let dy = rng.range(-j, j);
    if (flush === 'N' || flush === 'S') dy = 0;
    if (flush === 'W' || flush === 'E') dx = 0;
    const da = rng.range(-this.angleJitter, this.angleJitter);
    const single = parts.length === 1;
    return parts.map((p) => {
      const s = p.shape;
      if (s.type === 'circle') return { ...p, shape: circle(s.x + dx, s.y + dy, s.r) };
      const a = (s.angle ?? 0) + (single && !p.fixed && !p.flush ? da : 0);
      return { ...p, shape: box(s.x + dx, s.y + dy, s.w, s.h, a) };
    });
  }

  private fits(p: Piece, batch: Piece[]): boolean {
    const need = p.solid ? SOLID_GAP : WALL_PAD;
    const b = p.bb;
    for (const g of [b.x0, this.W - b.x1, b.y0, this.H - b.y1]) {
      if (g < -1e-6) return false;
      if (g < need - 1e-9 && !(p.flush && g <= 0.011)) return false;
    }
    for (const s of this.spawns) if (sdf(p.shape, s.x, s.y) < SPAWN_CLEAR) return false;
    for (const q of this.pieces) if (!compatible(p, q)) return false;
    for (const q of batch) if (q.image !== p.image && !compatible(p, q)) return false;
    return true;
  }

  /** Build the full orbit of a stamp (all mirror images, jittered) and validate it. */
  private build(stamp: Proto[], opts: PlaceOpts, jitter: number): Piece[] | 'dup' | null {
    const orbit = this.nextOrbit;
    const out: Piece[] = [];
    const seen: Proto[][] = [];
    let image = 0;
    for (const xf of SYM_OPS[this.sym]) {
      const parts = stamp.map((p) => this.xfProto(xf, p));
      const c = { x: parts[0].shape.x, y: parts[0].shape.y };
      // An image that lands on its own source (a stamp sitting on a symmetry axis) is not
      // duplicated. Every part has to coincide: a lopsided group on the axis counts as two
      // images, which then overlap and are rejected, so the floor stays symmetric.
      const same = (prev: Proto[]): boolean =>
        parts.every((p) => prev.some((q) => q.o === p.o && q.h === p.h && Math.hypot(q.shape.x - p.shape.x, q.shape.y - p.shape.y) < 0.05));
      if (seen.some(same)) continue;
      seen.push(parts);
      // Motifs are laid out point by point: skip images an earlier call already placed.
      const head = parts[0];
      if (this.pieces.some((q) => q.h === head.h && q.o === head.o && Math.hypot(q.nom.x - c.x, q.nom.y - c.y) < 0.3)) continue;
      const noms = parts.map((p) => ({ x: p.shape.x, y: p.shape.y }));
      const moved = this.jitterParts(parts, jitter);
      moved.forEach((p, i) => {
        out.push({
          ...p,
          orbit,
          image,
          sig: !!opts.sig,
          extra: !!opts.extra,
          nom: noms[i],
          solid: !!p.o || p.h === 'pit',
          bb: shapeBounds(p.shape),
        });
      });
      image++;
    }
    if (!out.length) return 'dup';
    for (const p of out) if (!this.fits(p, out)) return null;
    return out;
  }

  private commit(pieces: Piece[]): void {
    for (const p of pieces) this.pieces.push(p);
    this.nextOrbit++;
  }

  /**
   * Place a stamp (one or more touching pieces) together with its mirror images.
   * Returns false when it does not fit; images that an earlier call already placed are skipped.
   */
  place(stamp: Proto[] | Proto, opts: PlaceOpts = {}): boolean {
    const list = Array.isArray(stamp) ? stamp : [stamp];
    const j = opts.jitter ?? this.jitter;
    let res = this.build(list, opts, j);
    if (res === null && j > 0) res = this.build(list, opts, 0);
    if (res === 'dup') return true;
    if (!res) return false;
    this.commit(res);
    return true;
  }

  /** Would this stamp fit (ignoring jitter)? */
  canPlace(stamp: Proto[] | Proto): boolean {
    const res = this.build(Array.isArray(stamp) ? stamp : [stamp], {}, 0);
    return res !== null && res !== 'dup';
  }

  /**
   * Sample positions and place the stamp `make` returns for one of them. Among the first few
   * valid candidates the one furthest from similar pieces wins, which spreads features out.
   */
  scatter(make: (p: Vec) => Proto[] | Proto | null, opts: ScatterOpts = {}): boolean {
    const tries = opts.tries ?? 30;
    const want = opts.best ?? 3;
    const j = opts.jitter ?? this.jitter;
    let best: Piece[] | null = null;
    let bestScore = -Infinity;
    let found = 0;
    for (let t = 0; t < tries && found < want; t++) {
      const made = make(opts.at ? opts.at() : this.pt());
      if (!made) continue;
      const res = this.build(Array.isArray(made) ? made : [made], opts, j);
      if (!res || res === 'dup') continue;
      found++;
      const score = this.spread(res) + (opts.score ? opts.score(res) : 0) + this.rng.range(0, 1.5);
      if (score > bestScore) {
        bestScore = score;
        best = res;
      }
    }
    if (!best) return false;
    this.commit(best);
    return true;
  }

  /** Distance from a candidate orbit to the nearest similar piece (capped), for even spreading. */
  private spread(cand: Piece[]): number {
    let d = 10;
    for (const p of cand) {
      for (const q of this.pieces) {
        const similar = p.o ? !!q.o : q.h === p.h;
        const other = p.o ? false : !!q.h;
        if (!similar && !other) continue;
        const dist = Math.hypot(p.shape.x - q.shape.x, p.shape.y - q.shape.y) * (similar ? 1 : 1.6);
        if (dist < d) d = dist;
      }
      for (const q of cand) {
        if (q.image === p.image) continue;
        const dist = Math.hypot(p.shape.x - q.shape.x, p.shape.y - q.shape.y);
        if (dist < d) d = dist;
      }
    }
    return d;
  }

  removeOrbit(orbit: number): void {
    this.pieces = this.pieces.filter((p) => p.orbit !== orbit);
  }

  // ───────────── checks ─────────────

  private field(include: (p: Piece) => boolean, pieces = this.pieces): Field {
    const f = new Field(this.W, this.H, CELL, NAV_CLEAR + 0.3);
    for (const p of pieces) if (include(p)) f.stamp(p.shape);
    return f;
  }

  /** Field with obstacles and pits stamped. */
  navField(pieces = this.pieces): Field {
    return this.field((p) => p.solid, pieces);
  }

  private linked(f: Field): boolean {
    if (this.spawns.length < 2) return true;
    const s0 = this.spawns[0];
    const seen = f.flood(s0.x, s0.y, NAV_CLEAR);
    for (const s of this.spawns) if (!seen[f.index(s.x, s.y)]) return false;
    return true;
  }

  /** Every pair of spawns joined by a PATH_WIDTH-wide route avoiding obstacles and pits. */
  navOk(pieces = this.pieces): boolean {
    return this.linked(this.navField(pieces));
  }

  /** The same, also avoiding every damaging hazard: nobody is forced through a hazard. */
  safeOk(pieces = this.pieces): boolean {
    return this.linked(this.field((p) => p.solid || (!!p.h && DANGEROUS.has(p.h)), pieces));
  }

  /**
   * Sudden death ends on a small circle at the arena centre: keep most of it standable, and
   * make sure it can be reached from the spawns.
   */
  centreOk(pieces = this.pieces): boolean {
    const nav = this.navField(pieces);
    const seen = this.spawns.length ? nav.flood(this.spawns[0].x, this.spawns[0].y, NAV_CLEAR) : null;
    let total = 0;
    let blocked = 0;
    let hot = 0;
    let reach = 0;
    const step = 0.25;
    for (let y = this.cy - FINAL_ZONE; y <= this.cy + FINAL_ZONE; y += step) {
      for (let x = this.cx - FINAL_ZONE; x <= this.cx + FINAL_ZONE; x += step) {
        if (Math.hypot(x - this.cx, y - this.cy) > FINAL_ZONE) continue;
        total++;
        let solid = false;
        let danger = false;
        for (const p of pieces) {
          if (!p.solid && !(p.h && DANGEROUS.has(p.h))) continue;
          if (sdf(p.shape, x, y) > 0) continue;
          if (p.solid) solid = true;
          else danger = true;
        }
        if (solid) blocked++;
        else if (danger) hot++;
        if (seen && seen[nav.index(x, y)]) reach++;
      }
    }
    return blocked <= total * 0.22 && blocked + hot <= total * 0.5 && (!seen || reach >= total * 0.2);
  }

  /**
   * Remove pieces until the hard layout rules hold. Tries to find a single orbit whose removal
   * fixes the problem (newest, non-signature first) before falling back to plain removal.
   * Returns the number of orbits removed.
   */
  fixup(): number {
    let removed = 0;
    for (let guard = 0; guard < 60; guard++) {
      let check: (pieces: Piece[]) => boolean;
      let relevant: (p: Piece) => boolean;
      if (!this.navOk()) {
        check = (ps) => this.navOk(ps);
        relevant = (p) => p.solid;
      } else if (!this.safeOk()) {
        check = (ps) => this.safeOk(ps);
        relevant = (p) => p.solid || (!!p.h && DANGEROUS.has(p.h));
      } else if (!this.centreOk()) {
        check = (ps) => this.centreOk(ps);
        relevant = (p) =>
          (p.solid || (!!p.h && DANGEROUS.has(p.h))) && sdf(p.shape, this.cx, this.cy) < FINAL_ZONE + 1.2;
      } else {
        return removed;
      }
      const orbits: { id: number; sig: boolean }[] = [];
      for (const p of this.pieces) {
        if (relevant(p) && !orbits.some((o) => o.id === p.orbit)) orbits.push({ id: p.orbit, sig: p.sig });
      }
      if (!orbits.length) return removed;
      orbits.sort((a, b) => Number(a.sig) - Number(b.sig) || b.id - a.id);
      let victim = orbits[0].id;
      for (const o of orbits) {
        if (check(this.pieces.filter((p) => p.orbit !== o.id))) {
          victim = o.id;
          break;
        }
      }
      this.removeOrbit(victim);
      removed++;
    }
    return removed;
  }

  // ───────────── fairness ─────────────

  private reach(f: Field): number[] {
    const steps = Math.round(10 / CELL);
    return this.spawns.map((s) => {
      const seen = f.flood(s.x, s.y, NAV_CLEAR, steps);
      let n = 0;
      for (let i = 0; i < seen.length; i++) n += seen[i];
      return n;
    });
  }

  /** How even the spawns are: room to move and exposure to hazards. */
  metrics(): FairnessMetrics {
    if (!this.emptyReach) this.emptyReach = this.reach(new Field(this.W, this.H, CELL, NAV_CLEAR + 0.3));
    const got = this.reach(this.navField());
    const mobility = got.map((n, i) => n / Math.max(1, this.emptyReach![i]));
    const danger = this.spawns.map((s) => {
      let sum = 0;
      for (const p of this.pieces) {
        if (!p.h) continue;
        const w = THREAT[p.h] ?? 0;
        if (!w) continue;
        const d = sdf(p.shape, s.x, s.y);
        sum += w * Math.min(1, Math.max(0, (12 - d) / 8.5));
      }
      return sum;
    });
    const mobMin = mobility.length ? Math.min(...mobility) : 1;
    const mobMax = mobility.length ? Math.max(...mobility) : 1;
    const dMin = danger.length ? Math.min(...danger) : 0;
    const dMax = danger.length ? Math.max(...danger) : 0;
    return { mobility, danger, mobMin, mobSpread: mobMax - mobMin, dangerSpread: dMax - dMin };
  }
}

function compatible(p: Piece, q: Piece): boolean {
  const need = minGap(p, q);
  if (aabbGap(p.bb, q.bb) >= need) return true;
  return shapeGap(p.shape, q.shape) >= need;
}

/** Symmetry-aware helper for plans: the mirror image of a point across the arena centre lines. */
export function mirrorPoints(sym: Sym, p: Vec, W: number, H: number): Vec[] {
  return SYM_OPS[sym].map((xf) => xfPoint(xf, p.x, p.y, W, H));
}
