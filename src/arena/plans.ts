// Layout plans: each venue lays down its signature motif, then generic fillers top the arena
// up to the venue's cover and hazard densities. Everything goes through Layout.place/scatter,
// which mirrors pieces according to the arena symmetry and rejects anything that breaks a rule.
import type { HazardKind } from '../shared/types';
import { type BoxShape, type Vec, box, circle } from './geometry';
import { type Layout, type PlaceOpts, type Proto, type ScatterOpts, type Wall, SOLID_GAP } from './layout';
import type { CoverKind, VenueKey, VenueSpec } from './venues';

const HALF_PI = Math.PI / 2;
const SIG: PlaceOpts = { sig: true };

export interface Targets {
  /** Obstacle pieces to aim for. */
  cover: number;
  /** Hazards to aim for (repair pads not counted). */
  hazards: number;
  /** Repair pads (0–2). */
  repair: number;
}

// ───────────────────────── stamps ─────────────────────────

const pillar = (x: number, y: number, r: number): Proto => ({ o: 'pillar', shape: circle(x, y, r) });
const block = (x: number, y: number, w: number, h: number, a = 0, fixed = false): Proto =>
  ({ o: 'block', shape: box(x, y, w, h, a), fixed });
const barrier = (x: number, y: number, len: number, a = 0, fixed = false): Proto =>
  ({ o: 'barrier', shape: box(x, y, len, 0.5, a), fixed });
const bumper = (x: number, y: number, r: number, kick: number): Proto =>
  ({ o: 'bumper', shape: circle(x, y, r), kick });

const pit = (x: number, y: number, r: number): Proto => ({ h: 'pit', shape: circle(x, y, r) });
const vent = (x: number, y: number, r: number): Proto => ({ h: 'flame_vent', shape: circle(x, y, r) });
const crusher = (x: number, y: number, a = 0): Proto =>
  ({ h: 'crusher', shape: box(x, y, 2.6, 2.6, a), fixed: a === 0 });
const saw = (x: number, y: number, a: number, fixed = false): Proto =>
  ({ h: 'saw_slot', shape: box(x, y, 3.2, 0.6, a), fixed });
const shock = (x: number, y: number): Proto => ({ h: 'shock_plate', shape: box(x, y, 3, 3), fixed: true });
const turntable = (x: number, y: number, r: number, spin: number): Proto =>
  ({ h: 'turntable', shape: circle(x, y, r), dir: spin });
/** Belt lying along `axis` (0 = east–west, π/2 = north–south), pushing towards `dir`. */
const conveyor = (x: number, y: number, len: number, axis: number, dir: number): Proto =>
  ({ h: 'conveyor', shape: box(x, y, len, 2, axis), dir, fixed: true });
const oil = (x: number, y: number, r: number): Proto => ({ h: 'oil_patch', shape: circle(x, y, r) });
const magnet = (x: number, y: number, r: number): Proto => ({ h: 'magnet', shape: circle(x, y, r) });
const repair = (x: number, y: number): Proto => ({ h: 'repair_pad', shape: circle(x, y, 1.5) });

/** Two barriers meeting at a corner at (x, y); arms run along `a` and `a + 90°`. */
function lWall(x: number, y: number, len1: number, len2: number, a: number): Proto[] {
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const k1 = len1 / 2 - 0.25;
  const k2 = len2 / 2 - 0.25;
  return [
    barrier(x + ux * k1, y + uy * k1, len1, a, true),
    barrier(x - uy * k2, y + ux * k2, len2, a + HALF_PI, true),
  ];
}

/** A barrier centred on (x, y) along `a` with a stem growing from its middle. */
function tWall(x: number, y: number, len1: number, len2: number, a: number): Proto[] {
  const k = len2 / 2;
  return [
    barrier(x, y, len1, a, true),
    barrier(x - Math.sin(a) * k, y + Math.cos(a) * k, len2, a + HALF_PI, true),
  ];
}

/** Pipe rack: a barrier with a pillar on each end. */
function rack(x: number, y: number, len: number, a: number, r: number): Proto[] {
  const dx = (Math.cos(a) * len) / 2;
  const dy = (Math.sin(a) * len) / 2;
  return [barrier(x, y, len, a, true), pillar(x - dx, y - dy, r), pillar(x + dx, y + dy, r)];
}

function styleAngle(L: Layout, V: VenueSpec): number {
  const rng = L.rng;
  if (V.angles === 'axis') return rng.chance(0.5) ? 0 : HALF_PI;
  if (V.angles === 'any') return rng.range(0, Math.PI);
  if (rng.chance(0.65)) return rng.chance(0.5) ? 0 : HALF_PI;
  return rng.chance(0.5) ? Math.PI / 4 : -Math.PI / 4;
}

/** Scrap heap: two or three overlapping slabs at odd angles. */
function pile(L: Layout, V: VenueSpec, x: number, y: number): Proto[] {
  const rng = L.rng;
  const [b0, b1] = V.blockSize;
  const a = rng.range(0, Math.PI);
  const out: Proto[] = [block(x, y, rng.range(b0 + 0.5, b1), rng.range(b0 + 0.2, b1 - 0.4), a, true)];
  const t = rng.range(0, Math.PI * 2);
  const d = rng.range(0.9, 1.5);
  out.push(block(x + Math.cos(t) * d, y + Math.sin(t) * d, rng.range(1.5, 2.4), rng.range(1.5, 2.2), a + rng.range(0.4, 1.2), true));
  if (rng.chance(0.4)) {
    const t2 = t + rng.range(1.6, 4.6);
    out.push(barrier(x + Math.cos(t2) * 1.2, y + Math.sin(t2) * 1.2, rng.range(3.0, 4.4), t2 + rng.range(-0.5, 0.5), true));
  }
  return out;
}

/** Container stack: two long boxes side by side, slightly offset, or crossed in an L. */
function stack(L: Layout, V: VenueSpec, x: number, y: number): Proto[] {
  const rng = L.rng;
  const a = styleAngle(L, V);
  const len = rng.range(3.5, 4.0);
  const wid = rng.range(2.1, 2.5);
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const first = block(x, y, len, wid, a, true);
  if (rng.chance(0.5)) {
    const slip = rng.range(-1.2, 1.2);
    return [first, block(x + ux * slip - uy * (wid - 0.1), y + uy * slip + ux * (wid - 0.1), len, wid, a, true)];
  }
  const k = len / 2 + wid / 2 - 0.1;
  return [first, block(x + ux * k, y + uy * k + 0, wid, rng.range(3.0, 3.8), a, true)];
}

/** Obstacle stamp for the generic cover filler. */
function coverStamp(L: Layout, V: VenueSpec, kind: CoverKind, p: Vec): Proto[] | null {
  const rng = L.rng;
  const a = styleAngle(L, V);
  const fixed = V.angles === 'axis';
  const [b0, b1] = V.blockSize;
  switch (kind) {
    case 'pillar':
      return [pillar(p.x, p.y, rng.range(0.65, 1.15))];
    case 'block': {
      const w = rng.range(b0, b1);
      return [block(p.x, p.y, w, rng.range(b0, Math.min(b1, w + 0.8)), a, fixed)];
    }
    case 'barrier':
      return [barrier(p.x, p.y, rng.range(3.2, 6.4), a, fixed)];
    case 'bumper':
      return [bumper(p.x, p.y, rng.range(0.72, 0.98), Math.round(rng.range(300, 600) / 10) * 10)];
    case 'lwall':
      return lWall(p.x, p.y, rng.range(3.2, 5.0), rng.range(3.2, 4.4), a + (rng.chance(0.5) ? 0 : Math.PI));
    case 'twall':
      return tWall(p.x, p.y, rng.range(4.0, 5.6), rng.range(3.1, 4.0), a + (rng.chance(0.5) ? 0 : Math.PI));
    case 'pile':
      return pile(L, V, p.x, p.y);
    case 'rack':
      return rack(p.x, p.y, rng.range(3.4, 5.4), a, rng.range(0.65, 0.9));
    case 'stack':
      return stack(L, V, p.x, p.y);
    default:
      return null;
  }
}

function pickSpan(L: Layout, depth: number, minLen: number): { wall: Wall; t0: number; t1: number } | null {
  const spans = L.wallSpans(depth, minLen);
  if (!spans.length) return null;
  return L.rng.weighted(spans, spans.map((s) => s.t1 - s.t0));
}

/** Cover built against a wall: a crate stack or scrap heap between two spawns. */
function wallCover(L: Layout, V: VenueSpec): Proto[] | null {
  const rng = L.rng;
  const [b0, b1] = V.blockSize;
  const depth = rng.range(Math.max(1.5, b0 - 0.3), Math.min(2.8, b1));
  const len = rng.range(Math.max(1.8, b0), b1);
  const span = pickSpan(L, depth, len + 0.2);
  if (!span) return null;
  const t = rng.range(span.t0 + len / 2, span.t1 - len / 2);
  return [{ o: 'block', shape: L.flushBox(span.wall, t, len, depth), flush: span.wall, fixed: true }];
}

/** Open water (or a loading bay) cut into the floor along a wall. */
function edgePit(L: Layout): Proto | null {
  const rng = L.rng;
  const depth = rng.range(1.6, 2.4);
  const span = pickSpan(L, depth, 4.2);
  if (!span) return null;
  const len = Math.min(span.t1 - span.t0 - 0.2, rng.range(4.2, 7.6));
  const mid = (span.t0 + span.t1) / 2;
  const slack = (span.t1 - span.t0 - len) / 2;
  const t = mid + rng.range(-slack, slack) * 0.6;
  return { h: 'pit', shape: L.flushBox(span.wall, t, len, depth), flush: span.wall, fixed: true };
}

function spikeWall(L: Layout): Proto | null {
  const rng = L.rng;
  const span = pickSpan(L, 0.5, 4.2);
  if (!span) return null;
  const len = Math.min(span.t1 - span.t0 - 0.2, rng.range(4.2, 7.8));
  const mid = (span.t0 + span.t1) / 2;
  const slack = (span.t1 - span.t0 - len) / 2;
  const t = mid + rng.range(-slack, slack) * 0.5;
  return { h: 'spike_wall', shape: L.flushBox(span.wall, t, len, 0.5), flush: span.wall, fixed: true };
}

/** Generic hazard stamp at a sampled point. */
function hazardStamp(L: Layout, V: VenueSpec, kind: HazardKind, p: Vec): Proto | null {
  const rng = L.rng;
  const onX = Math.abs(p.x - L.cx) < 0.01;
  const onY = Math.abs(p.y - L.cy) < 0.01;
  switch (kind) {
    case 'pit':
      return pit(p.x, p.y, rng.range(1.3, 2.0));
    case 'flame_vent':
      return vent(p.x, p.y, rng.range(1.25, 1.75));
    case 'crusher':
      return crusher(p.x, p.y, V.angles === 'any' ? rng.range(0.15, HALF_PI - 0.15) : 0);
    case 'saw_slot':
      return saw(p.x, p.y, styleAngle(L, V), V.angles === 'axis');
    case 'shock_plate':
      return shock(p.x, p.y);
    case 'turntable':
      return turntable(p.x, p.y, rng.range(2.05, 2.9), rng.chance(0.5) ? 1 : -1);
    case 'conveyor': {
      // A belt on a mirror axis has to run along it to stay symmetric; none on the exact centre.
      if (onX && onY) return null;
      let axis = rng.chance(0.65) ? 0 : HALF_PI;
      if (onX && (L.sym === 'mx' || L.sym === 'd2')) axis = HALF_PI;
      else if (onY && (L.sym === 'my' || L.sym === 'd2')) axis = 0;
      return conveyor(p.x, p.y, rng.range(5.6, 6.4), axis, axis + (rng.chance(0.5) ? 0 : Math.PI));
    }
    case 'oil_patch':
      return oil(p.x, p.y, rng.range(1.6, 2.9));
    case 'magnet':
      return magnet(p.x, p.y, rng.range(2.55, 3.4));
    case 'repair_pad':
      return repair(p.x, p.y);
    default:
      return null;
  }
}

/** Place one symmetric group of a hazard kind somewhere sensible. */
export function placeHazard(L: Layout, V: VenueSpec, kind: HazardKind, opts: ScatterOpts = {}): boolean {
  if (kind === 'spike_wall') return L.scatter(() => spikeWall(L), { tries: 10, best: 2, ...opts });
  if (kind === 'pit' && V.pitStyle === 'edge') return L.scatter(() => edgePit(L), { tries: 12, best: 2, ...opts });
  if (kind === 'repair_pad') return placeRepair(L, 2);
  return L.scatter((p) => hazardStamp(L, V, kind, p), opts);
}

function farFromSpawns(L: Layout, p: Vec, d: number): boolean {
  for (const s of L.spawns) if (Math.hypot(s.x - p.x, s.y - p.y) < d) return false;
  return true;
}

/** One pad goes on the centre spot when it is free; otherwise a mirrored pair near the middle. */
function placeRepair(L: Layout, n: number): boolean {
  if (n <= 0) return false;
  const { rng, cx, cy } = L;
  if (n === 1 && L.place(repair(cx, cy), { jitter: 0 })) return true;
  const at = (): Vec => {
    const d = rng.range(3.5, 8);
    if (L.sym === 'd2') return rng.chance(0.6) ? { x: cx - d, y: cy } : { x: cx, y: cy - d * 0.7 };
    if (L.sym === 'mx') return { x: cx - d, y: cy + rng.range(-3, 3) };
    if (L.sym === 'my') return { x: cx + rng.range(-5, 5), y: cy - d * 0.7 };
    return L.ringPt(3.5, 8);
  };
  return L.scatter((p) => (farFromSpawns(L, p, 7.5) ? repair(p.x, p.y) : null), { at, tries: 40, best: 3, jitter: 0 });
}

// ───────────────────────── motif helpers ─────────────────────────

type Make = (x: number, y: number, sx: number, sy: number) => Proto | Proto[];

/**
 * Place the same stamp at every sign combination (±dx, ±dy) around the centre. Mirror images
 * that the arena symmetry already produced are skipped, so the set comes out symmetric under
 * both mirrors whatever the arena's own symmetry is. Returns the number of pieces added.
 */
function quad(L: Layout, make: Make, dx: number, dy: number, opts: PlaceOpts = SIG): number {
  const zx = Math.abs(dx) < 0.05;
  const zy = Math.abs(dy) < 0.05;
  const signs: [number, number][] = zx && zy ? [[0, 0]] : zx ? [[0, -1], [0, 1]] : zy ? [[-1, 0], [1, 0]] : [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  const before = L.pieces.length;
  for (const [sx, sy] of signs) L.place(make(L.cx + sx * dx, L.cy + sy * dy, sx, sy), opts);
  return L.pieces.length - before;
}

/** Try offsets in order until one of them takes. */
function firstQuad(L: Layout, make: Make, options: [number, number][], opts: PlaceOpts = SIG): number {
  for (const [dx, dy] of options) {
    const n = quad(L, make, dx, dy, opts);
    if (n > 0) return n;
  }
  return 0;
}

/** Place every stamp or none of them. */
function allOrNothing(L: Layout, stamps: (Proto | Proto[])[], opts: PlaceOpts = SIG): boolean {
  const mark = L.pieces.length;
  for (const s of stamps) {
    if (!L.place(s, opts)) {
      L.pieces.length = mark;
      return false;
    }
  }
  return true;
}

// ───────────────────────── venue motifs ─────────────────────────

interface PlanResult {
  /** Custom position sampler for the cover filler. */
  coverAt?: () => Vec;
}

type Plan = (L: Layout, V: VenueSpec, T: Targets) => PlanResult | void;

/** Furnace row, crucible ring or twin forges: vents in formation with hammers beside them. */
const foundry: Plan = (L) => {
  const { rng, cx, cy, W } = L;
  const variant = rng.weighted(['row', 'ring', 'twin'] as const, [4, 3, 3]);
  const r0 = rng.range(1.4, 1.75);
  const r1 = rng.range(1.25, 1.6);
  if (variant === 'row') {
    const s = rng.range(4.5, 5.3);
    const n = W >= 34 && rng.chance(0.6) ? 2 : 1;
    for (let k = -n; k <= n; k++) L.place(vent(cx + k * s, cy, k === 0 ? r0 : r1), SIG);
    const b = rng.range(4.0, 4.6);
    const options = rng.shuffle<[number, number]>([[s / 2, b], [s * 1.5, b]]);
    options.push([0, b + 0.3], [s * (n + 1) + 0.6, 0]);
    firstQuad(L, (x, y) => crusher(x, y), options);
  } else if (variant === 'ring') {
    const rx = rng.range(6.4, 7.8);
    const ry = rng.range(4.4, 5.2);
    const al = rng.range(0.6, 0.95);
    quad(L, (x, y) => vent(x, y, r1), rx * Math.cos(al), ry * Math.sin(al));
    if (rng.chance(0.5)) quad(L, (x, y) => vent(x, y, r0), rx + 0.5, 0);
    const mid = rng.weighted(['block', 'pit', 'crusher'] as const, [3, 2, 3]);
    if (mid === 'block') {
      const s = rng.range(2.6, 3.4);
      L.place(block(cx, cy, s, s, rng.chance(0.5) ? Math.PI / 4 : 0, true), SIG);
    } else if (mid === 'pit') {
      L.place(pit(cx, cy, rng.range(1.4, 1.8)), SIG);
    } else {
      L.place(crusher(cx, cy), SIG);
    }
    firstQuad(L, (x, y) => crusher(x, y), rng.shuffle<[number, number]>([[0, ry + 0.4], [rx + 3.8, 0], [rx * 0.45, ry + 1.2]]));
  } else {
    const dx = rng.range(6.6, 8.4);
    quad(L, (x, y) => crusher(x, y), dx, 0);
    const dy = rng.range(3.5, 4.2);
    firstQuad(L, (x, y) => vent(x, y, r1), [[dx, dy], [dx - 2.6, dy + 0.4], [dx - 4.2, dy + 0.6]]);
    const mid = rng.weighted(['vent', 'block', 'pit'] as const, [4, 2, 2]);
    if (mid === 'vent') L.place(vent(cx, cy, r0), SIG);
    else if (mid === 'block') L.place(block(cx, cy, 3, 3, Math.PI / 4, true), SIG);
    else L.place(pit(cx, cy, rng.range(1.4, 1.8)), SIG);
    if (rng.chance(0.6)) firstQuad(L, (x, y) => vent(x, y, r1), [[0, rng.range(4.2, 5.0)], [2.8, 4.6]]);
  }
};

/** Crane magnets over a yard framed by heaps against the walls; saws and spikes in the gaps. */
const scrapyard: Plan = (L, V) => {
  const { rng, cx, cy } = L;
  if (!(rng.chance(0.35) && L.place(magnet(cx, cy, rng.range(2.9, 3.4)), SIG))) {
    L.scatter((p) => magnet(p.x, p.y, rng.range(2.55, 3.3)), { ...SIG, at: () => L.pt(5, 0) });
  }
  placeHazard(L, V, 'saw_slot', SIG);
  placeHazard(L, V, 'spike_wall', SIG);
  const heaps = rng.int(1, 2);
  for (let i = 0; i < heaps; i++) L.scatter(() => wallCover(L, V), { tries: 8, best: 2 });
};

/** A spill at the heart of the deck, sump pits and flare stacks around it, pipe racks for cover. */
const refinery: Plan = (L, V) => {
  const { rng, cx, cy } = L;
  if (rng.chance(0.55)) {
    L.place(oil(cx, cy, rng.range(2.3, 2.9)), SIG);
  } else {
    const r = rng.range(1.9, 2.6);
    quad(L, (x, y) => oil(x, y, r), rng.range(3.6, 5.6), rng.chance(0.5) ? 0 : rng.range(1.5, 2.5));
  }
  const pr = rng.range(1.4, 1.95);
  L.scatter((p) => pit(p.x, p.y, pr), { ...SIG, at: () => L.pt(6, 0.1) });
  const vr = rng.range(1.3, 1.7);
  L.scatter((p) => vent(p.x, p.y, vr), { ...SIG, at: () => L.pt(5, 0.2) });
  const racks = rng.int(1, 2);
  for (let i = 0; i < racks; i++) {
    L.scatter((p) => rack(p.x, p.y, rng.range(3.6, 5.4), styleAngle(L, V), rng.range(0.7, 0.9)), SIG);
  }
};

/** Belt lines across the floor feeding presses, with turntables at the junctions. */
const assemblyLine: Plan = (L) => {
  const { rng, cx, cy, W, H } = L;
  const len = rng.range(5.7, 6.3);
  const gap = 0.7;
  const tr = rng.range(2.05, 2.5);
  const spin = rng.chance(0.5) ? 1 : -1;
  // Highest a belt can sit without entering the clear zone of the spawns along the long walls.
  const dyMax = cy - 8.25;
  const variant = dyMax >= 3.2 && rng.chance(0.6) ? 'loop' : 'spine';
  if (variant === 'loop') {
    const dy = rng.range(Math.max(3.2, dyMax - 0.8), dyMax);
    const circulate = L.sym === 'rot' && rng.chance(0.75);
    if (circulate) {
      // Top belt runs east, bottom belt runs west: bots get carried round the floor.
      const n = rng.chance(0.45) ? 3 : 2;
      const span = n * len + (n - 1) * gap;
      for (let i = 0; i < n; i++) {
        L.place(conveyor(cx - span / 2 + len / 2 + i * (len + gap), cy - dy, len, 0, 0), SIG);
      }
      // A press waits at the downstream end of each belt.
      L.place(crusher(cx + span / 2 + 0.7 + 1.3, cy - dy), SIG);
      if (dy - 1 - 0.7 >= 2.05) L.place(turntable(cx, cy, Math.min(tr, dy - 1.7), spin), SIG);
      else L.place(crusher(cx, cy), SIG);
    } else {
      // Belts converge on a press (or part around a turntable) in the middle of each line.
      const inward = rng.chance(0.65);
      const half = 2.0;
      quad(L, (x, y, sx) => conveyor(x, y, len, 0, (sx < 0) === inward ? 0 : Math.PI), half + len / 2, dy);
      if (W >= 38 && rng.chance(0.5)) {
        quad(L, (x, y, sx) => conveyor(x, y, len, 0, (sx < 0) === inward ? 0 : Math.PI), half + len * 1.5 + gap, dy);
      }
      quad(L, (x, y) => crusher(x, y), 0, dy);
      if (dy - 1 - 0.7 >= 2.05) L.place(turntable(cx, cy, Math.min(tr, dy - 1.7), spin), SIG);
    }
  } else {
    // One spine belt along the long axis, split around a centre piece.
    const mid = rng.weighted(['turntable', 'crusher'] as const, [3, 2]);
    const half = mid === 'turntable' ? tr + 0.7 : 2.0;
    if (mid === 'turntable') L.place(turntable(cx, cy, tr, spin), SIG);
    else L.place(crusher(cx, cy), SIG);
    const inward = rng.chance(0.6);
    quad(L, (x, y, sx) => conveyor(x, y, len, 0, (sx < 0) === inward ? 0 : Math.PI), half + len / 2, 0);
    quad(L, (x, y, sx) => conveyor(x, y, len, 0, (sx < 0) === inward ? 0 : Math.PI), half + len * 1.5 + gap, 0);
    // Presses beside the line, turntables off its ends or flanks.
    const off = Math.min(rng.range(3.0, 3.8), H / 2 - 8.5 > 3 ? 3.8 : 3.4);
    firstQuad(L, (x, y) => crusher(x, y), rng.shuffle<[number, number]>([[half + len / 2, off], [half + len + gap / 2, off], [0, off + 0.6]]));
    if (mid !== 'turntable') firstQuad(L, (x, y, sx) => turntable(x, y, tr, sx * spin), [[half + len * 0.5, tr + 1.7], [0, tr + 2.1]]);
  }
};

/** Live plates on a checkerboard with pylons on the grid nodes and bus bars along a few edges. */
const powerStation: Plan = (L, V, T) => {
  const { rng, cx, cy } = L;
  const px = rng.range(5.2, 6.0);
  const py = rng.range(4.6, 5.2);
  const mid = rng.weighted(['turbine', 'block', 'magnet', 'plate', 'open'] as const, [3, 1.5, 2, 2.5, 1]);
  if (mid === 'turbine') L.place(turntable(cx, cy, rng.range(2.2, 2.8), rng.chance(0.5) ? 1 : -1), SIG);
  else if (mid === 'block') L.place(block(cx, cy, 2.6, 2.6, 0, true), SIG);
  else if (mid === 'magnet') L.place(magnet(cx, cy, rng.range(2.6, 3.0)), SIG);
  // Plates take the checkerboard colour that leaves the centre piece its own cell.
  const parity = mid === 'plate' ? 0 : 1;
  const cells: [number, number][] = [];
  for (let i = 0; i <= 3; i++) for (let j = 0; j <= 1; j++) if ((i + j) % 2 === parity) cells.push([i, j]);
  cells.sort((a, b) => a[0] + a[1] * 1.2 - (b[0] + b[1] * 1.2) + rng.range(-0.6, 0.6));
  const wantPlates = Math.max(4, Math.min(V.caps.shock_plate ?? 8, T.hazards - 1));
  for (const [i, j] of cells) {
    if (L.count('shock_plate') >= wantPlates) break;
    quad(L, (x, y) => shock(x, y), i * px, j * py);
  }
  // Bus bars: a barrier slung between two pylons along a grid edge.
  const pr = rng.range(0.65, 0.85);
  if (rng.chance(0.7)) {
    const bars: [number, number, number][] = rng.shuffle<[number, number, number]>([[1, 0.5, 0], [0, 0.5, 0], [0.5, 0, HALF_PI], [1.5, 0, HALF_PI], [2, 0.5, 0]]);
    for (const [i, j, a] of bars.slice(0, 2)) {
      const n = quad(L, (x, y) => rack(x, y, a === 0 ? px : py, a, pr), i * px, j * py);
      if (n > 0 && rng.chance(0.6)) break;
    }
  }
  const nodes: [number, number][] = [[0.5, 0.5], [1.5, 0.5], [2.5, 0.5], [0.5, 1.5], [1.5, 1.5]];
  nodes.sort((a, b) => a[0] + a[1] - (b[0] + b[1]) + rng.range(-0.8, 0.8));
  for (const [i, j] of nodes) {
    if (L.count('pillar') >= T.cover) break;
    quad(L, (x, y) => pillar(x, y, pr), i * px, j * py);
  }
};

/** Open sand: a ring of pits around the centre pad, a few columns, spikes on the walls. */
const colosseum: Plan = (L) => {
  const { rng, cx, cy, W } = L;
  L.place(repair(cx, cy), { sig: true, jitter: 0 });
  // The top/bottom pits sit under the gap between the spawns on the long walls.
  const eight = rng.chance(0.45);
  const r = eight ? rng.range(1.3, 1.45) : rng.range(1.5, 1.85);
  const ry = rng.range(5.6, 6.1);
  const b = Math.max(1.4 + r, Math.min(rng.range(3.0, 3.6), cy - 3.5 - 3.8 - r));
  const a = eight ? rng.range(5.3, 5.9) : rng.range(6.8, 8.0);
  const ring: Proto[] = [];
  for (const sy of [-1, 1]) ring.push(pit(cx, cy + sy * ry, r));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) ring.push(pit(cx + sx * a, cy + sy * b, r));
  if (eight) for (const sx of [-1, 1]) ring.push(pit(cx + sx * rng.range(9.9, 10.5), cy, r));
  if (!allOrNothing(L, ring)) {
    // Unusual spawn layout: fall back to pits on the bisectors between neighbouring spawns.
    const angs = L.spawns.map((s) => Math.atan2(s.y - cy, s.x - cx)).sort((p, q) => p - q);
    const n = angs.length;
    const dirs = n >= 4 ? angs.map((t, i) => (t + (i + 1 < n ? angs[i + 1] : angs[0] + Math.PI * 2)) / 2) : [0, 1, 2, 3, 4, 5].map((k) => (k * Math.PI) / 3 + 0.5);
    for (const t of dirs) {
      const rho = (7.6 * 5.8) / Math.hypot(5.8 * Math.cos(t), 7.6 * Math.sin(t));
      for (const rr of [1.6, 1.4, 1.25]) {
        if (L.place(pit(cx + rho * Math.cos(t), cy + rho * Math.sin(t), rr), SIG)) break;
      }
    }
  }
  // Corner columns (the corners are free when the spawns sit mid-wall).
  if (rng.chance(0.65)) {
    const cr = rng.range(0.8, 1.1);
    firstQuad(L, (x, y) => pillar(x, y, cr), [[W / 2 - rng.range(5.6, 6.6), cy - rng.range(4.2, 4.8)], [W / 2 - 4.6, cy - 4.4]]);
  }
  // Spiked walls: the middle of the long walls and/or the ends of the short walls.
  const spans = L.wallSpans(0.5, 4.4);
  const long = spans.filter((s) => (s.wall === 'N' || s.wall === 'S') && Math.abs((s.t0 + s.t1) / 2 - cx) < 1.5);
  const short = spans.filter((s) => s.wall === 'W' || s.wall === 'E');
  const picks = rng.chance(0.5) ? [long, short] : rng.chance(0.5) ? [long] : [short];
  for (const group of picks) {
    const len = rng.range(4.5, 7.5);
    for (const s of group) {
      const l = Math.min(len, s.t1 - s.t0 - 0.3);
      if (l < 4) continue;
      L.place({ h: 'spike_wall', shape: L.flushBox(s.wall, (s.t0 + s.t1) / 2, l, 0.5), flush: s.wall, fixed: true }, SIG);
    }
  }
};

/** Open water along the walls with mooring bumpers at the edge; containers fill the quay. */
const docks: Plan = (L) => {
  const { rng } = L;
  const water = rng.int(1, 2);
  for (let i = 0; i < water; i++) L.scatter(() => edgePit(L), { ...SIG, tries: 12, best: 2 });
  // Bumpers stand just inland of each stretch of water, ready to punt bots back towards it.
  const kick = Math.round(rng.range(350, 600) / 10) * 10;
  const br = rng.range(0.8, 0.98);
  const ends = rng.chance(0.5);
  for (const p of L.pieces.filter((q) => q.h === 'pit' && q.flush)) {
    const s = p.shape as BoxShape;
    const horizontal = p.flush === 'N' || p.flush === 'S';
    const depth = horizontal ? s.h : s.w;
    const len = horizontal ? s.w : s.h;
    const inland = depth + SOLID_GAP + 0.15 + br;
    const offs = ends ? [-(len / 2 - 0.4), len / 2 - 0.4] : [0];
    for (const o of offs) {
      const pos: Vec =
        p.flush === 'N' ? { x: p.nom.x + o, y: inland }
        : p.flush === 'S' ? { x: p.nom.x + o, y: L.H - inland }
        : p.flush === 'W' ? { x: inland, y: p.nom.y + o }
        : { x: L.W - inland, y: p.nom.y + o };
      L.place(bumper(pos.x, pos.y, br, kick), SIG);
    }
  }
};

/** Shelving rows with staggered cross-aisles; pallets cap some of the rows. */
const warehouse: Plan = (L, V) => {
  const { rng, W, H } = L;
  const alongX = rng.chance(0.7);
  const pitch = rng.range(3.25, 3.7);
  const centreRow = rng.chance(0.5);
  const across = alongX ? H : W; // rows are spaced across this dimension
  const along = alongX ? W : H;
  const mid = across / 2;
  const rows: number[] = [];
  for (let k = centreRow ? 0 : 0.5; mid - k * pitch >= SOLID_GAP + 0.3; k += 1) {
    rows.push(mid - k * pitch);
    if (k > 0) rows.push(mid + k * pitch);
  }
  const at = (t: number, c: number): Vec => (alongX ? { x: t, y: c } : { x: c, y: t });
  const axis = alongX ? 0 : HALF_PI;
  for (const c of rows) {
    // Stagger each row so cross-aisles do not line up into long sight lines.
    let t = SOLID_GAP + 0.3 + rng.range(0, 3.2);
    while (t < along - SOLID_GAP - 3.3) {
      const len = Math.min(rng.range(3.2, 6.8), along - SOLID_GAP - 0.3 - t);
      if (len >= 3) {
        const p = at(t + len / 2, c);
        const shelf = barrier(p.x, p.y, len, axis, true);
        let done = false;
        if (rng.chance(0.3)) {
          // Pallet stack capping one end of the shelf.
          const bs = rng.range(1.5, 1.9);
          const e = at(t + (rng.chance(0.5) ? bs / 2 - 0.1 : len - bs / 2 + 0.1), c);
          done = L.place([shelf, block(e.x, e.y, bs, bs, 0, true)], SIG);
        }
        if (!done) L.place(shelf, SIG);
      }
      t += len + rng.range(SOLID_GAP + 0.1, SOLID_GAP + 0.9);
    }
  }
  // Later cover keeps to the shelf lines.
  return {
    coverAt: () => {
      const p = L.pt(SOLID_GAP + 0.3, 0.2);
      const c = rng.pick(rows);
      return rng.chance(0.75) ? (alongX ? { x: p.x, y: c } : { x: c, y: p.y }) : p;
    },
  };
};

const PLANS: Record<VenueKey, Plan> = {
  foundry,
  scrapyard,
  refinery,
  assembly_line: assemblyLine,
  power_station: powerStation,
  colosseum,
  docks,
  warehouse,
};

// ───────────────────────── fillers ─────────────────────────

function fillCover(L: Layout, V: VenueSpec, target: number, at?: () => Vec): void {
  const kinds = Object.keys(V.cover) as CoverKind[];
  const weights = kinds.map((k) => V.cover[k] ?? 0);
  let fails = 0;
  while (L.obstacleCount < target && fails < 10) {
    const kind = L.rng.weighted(kinds, weights);
    const ok = kind === 'wallblock'
      ? L.scatter(() => wallCover(L, V), { tries: 8, best: 2 })
      : L.scatter((p) => coverStamp(L, V, kind, p), at ? { at } : {});
    if (!ok) fails++;
  }
}

/** Weighted choice of a hazard kind that is still under its cap. */
export function pickHazardKind(L: Layout, V: VenueSpec, boostPresent = 1): HazardKind | null {
  const kinds = (Object.keys(V.hazards) as HazardKind[]).filter((k) => L.count(k) < (V.caps[k] ?? 99));
  if (!kinds.length) return null;
  return L.rng.weighted(kinds, kinds.map((k) => (V.hazards[k] ?? 0) * (L.count(k) > 0 ? boostPresent : 1)));
}

function fillHazards(L: Layout, V: VenueSpec, target: number): void {
  let fails = 0;
  while (L.threatCount < target && fails < 10) {
    const kind = pickHazardKind(L, V);
    if (!kind) return;
    if (!placeHazard(L, V, kind)) fails++;
  }
}

/** Lay out a whole arena floor for a venue: signature motif, hazards, repair pads, cover. */
export function buildLayout(L: Layout, V: VenueSpec, T: Targets): void {
  const res = PLANS[V.key](L, V, T) || {};
  if (T.repair > 0 && L.count('repair_pad') === 0) placeRepair(L, T.repair);
  fillHazards(L, V, T.hazards);
  fillCover(L, V, T.cover, res.coverAt);
}
