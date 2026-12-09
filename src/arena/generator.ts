// Random arena generator. Deterministic: the same options always produce the same ArenaDef.
//
// Geometry conventions (see geometry.ts): origin top-left, x east, y south; circles and boxes
// are positioned by their centre; a box `angle` rotates it about that centre.
//
// Fairness: every layout is built with mirror or 180° rotational symmetry (plus a little
// jitter) around spawns that share the same symmetry, then checked for path width, hazard-free
// routes, standing room at the centre, and even mobility/threat across the spawns.
import type {
  ArenaDef, ArenaEvent, Dmg, HazardDef, HazardKind, ObstacleDef, ObstacleKind, VenueTheme,
} from '../shared/types';
import { Rng, hashStr } from '../shared/rng';
import { type Sym, type Vec, r2, r4, sdf } from './geometry';
import { type Piece, type SpawnPt, Layout, NAV_CLEAR } from './layout';
import { type Targets, buildLayout, pickHazardKind, placeHazard } from './plans';
import { type CrateKind, type GlobalEventKind, type VenueSpec, VENUES as VENUE_LIST, VENUE_SPECS, findVenue } from './venues';
import { describeArena } from './describe';

export { describeArena };

/** The eight venues, in a fixed order. `generateArena` takes a venue `key` as its theme. */
export const VENUES: VenueTheme[] = VENUE_LIST;

export interface ArenaOpts {
  /** Venue key (see VENUES); the display name works too. */
  theme: string;
  seed: number;
  /** Number of spawns to lay out. */
  entrants: number;
  /** Season round (1-based). Rounds 4+ get somewhat more hazards and shorter cycles. */
  round: number;
  /** Override the generated arena name. */
  name?: string;
}

const TIME_LIMIT = 130;
const MAX_ATTEMPTS = 10;
/** Soft fairness limits; a layout beyond them is re-rolled (the best attempt wins). */
const MOB_MIN = 0.55;
const MOB_SPREAD = 0.25;
const DANGER_SPREAD = 1.5;

const OBSTACLE_ORDER: ObstacleKind[] = ['pillar', 'block', 'barrier', 'bumper'];
const HAZARD_ORDER: HazardKind[] = [
  'pit', 'flame_vent', 'crusher', 'saw_slot', 'shock_plate', 'turntable',
  'conveyor', 'oil_patch', 'magnet', 'repair_pad', 'spike_wall',
];
const HAZARD_ID: Record<HazardKind, string> = {
  pit: 'pit', flame_vent: 'vent', crusher: 'crusher', saw_slot: 'saw', shock_plate: 'shock',
  turntable: 'turntable', conveyor: 'belt', oil_patch: 'oil', magnet: 'magnet', repair_pad: 'repair',
  spike_wall: 'spikes',
};
const PERIODIC: ReadonlySet<HazardKind> = new Set<HazardKind>(['flame_vent', 'crusher', 'saw_slot', 'shock_plate']);

/** 0 for rounds 1–3, rising to 1 by round 6. */
function dangerLevel(round: number): number {
  const r = Number.isFinite(round) ? round : 1;
  return Math.max(0, Math.min(1, (r - 3) / 3));
}

function seedLabel(seed: number): string {
  return Number.isInteger(seed) && seed >= 0 ? String(seed) : `x${hashStr(String(seed)).toString(16)}`;
}

const r1 = (v: number): number => Math.round(v * 10) / 10 + 0;
const half = (v: number): number => Math.round(v * 2) / 2;

// ───────────────────────── spawns ─────────────────────────

/** Point on the rectangle `inset` inside the walls; s = 0 is top-centre, increasing clockwise. */
function perimeterPoint(W: number, H: number, inset: number, s: number): Vec {
  const w = W - 2 * inset;
  const h = H - 2 * inset;
  const P = 2 * (w + h);
  let t = ((s % P) + P) % P;
  if (t < w / 2) return { x: W / 2 + t, y: inset };
  t -= w / 2;
  if (t < h) return { x: W - inset, y: inset + t };
  t -= h;
  if (t < w) return { x: W - inset - t, y: H - inset };
  t -= w;
  if (t < h) return { x: inset, y: H - inset - t };
  t -= h;
  return { x: inset + t, y: inset };
}

function minSpacing(pts: Vec[]): number {
  let d = Infinity;
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) d = Math.min(d, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y));
  }
  return d;
}

/**
 * Spawns sit evenly spaced along the perimeter (about 3.5 m from the walls) at a phase that
 * shares the layout's symmetry, facing the centre.
 */
function makeSpawns(W: number, H: number, n: number, sym: Sym, V: VenueSpec, rng: Rng): SpawnPt[] {
  if (n <= 0) return [];
  const inset = r2(rng.range(3.3, 3.7));
  const P = 2 * (W + H - 4 * inset);
  const step = P / n;
  const ring = (phase: number): Vec[] => {
    const out: Vec[] = [];
    for (let k = 0; k < n; k++) {
      const p = perimeterPoint(W, H, inset, phase + k * step);
      out.push({ x: r2(p.x), y: r2(p.y) });
    }
    return out;
  };
  // Phases compatible with the symmetry: mirrors need the pattern centred on their axis.
  let phases: number[];
  if (sym === 'my') {
    let b = (P / 4) % (step / 2);
    if (Math.abs(b - step / 2) < 1e-6) b = 0;
    phases = [b, b + step / 2];
  } else {
    phases = [0, step / 2];
  }
  const corner = rng.chance(V.cornerSpawns);
  const slide = rng.chance(0.6);
  const free = rng.range(0.2, 0.8) * step;
  if (n === 6) {
    // Phase 0 = four corners + two mid-long-wall spawns; half a step = even hexagon.
    phases.sort((a, b) => (corner ? a - b : b - a));
  } else {
    phases.sort((a, b) => minSpacing(ring(b)) - minSpacing(ring(a)));
  }
  if (sym === 'rot' && V.freePhase && slide && n % 2 === 0) phases.unshift(free);
  let best = ring(phases[0]);
  for (const ph of phases) {
    const pts = ring(ph);
    if (minSpacing(pts) >= 9.05) {
      best = pts;
      break;
    }
    if (minSpacing(pts) > minSpacing(best)) best = pts;
  }
  const spawns = best.map((p) => ({ x: p.x, y: p.y, angle: r4(Math.atan2(H / 2 - p.y, W / 2 - p.x)) }));
  // Spawn order is shuffled so entrant index does not map to a fixed side of the arena.
  return rng.shuffle(spawns);
}

function pickSym(V: VenueSpec, rng: Rng, entrants: number): Sym {
  const syms = Object.keys(V.sym) as Sym[];
  const sym = rng.weighted(syms, syms.map((s) => V.sym[s] ?? 0));
  // An odd number of spawns can only be mirrored about an axis one of them sits on.
  if (entrants % 2 === 1 && (sym === 'rot' || sym === 'd2')) return 'mx';
  return sym;
}

// ───────────────────────── scoring ─────────────────────────

function scoreLayout(L: Layout, V: VenueSpec, T: Targets): number {
  let score = 0;
  for (const k of Object.keys(V.identity) as (HazardKind | ObstacleKind)[]) {
    const miss = (V.identity[k] ?? 0) - L.count(k);
    if (miss > 0) score += 10 * miss;
  }
  if (L.threatCount < T.hazards * 0.7) score += 5;
  if (L.obstacleCount < T.cover * 0.6) score += 5;
  const m = L.metrics();
  if (m.mobMin < MOB_MIN) score += (MOB_MIN - m.mobMin) * 20;
  if (m.mobSpread > MOB_SPREAD) score += (m.mobSpread - MOB_SPREAD) * 20;
  if (m.dangerSpread > DANGER_SPREAD) score += (m.dangerSpread - DANGER_SPREAD) * 4;
  return score;
}

/** Later rounds: a few more hazards on top of the same floor plan. */
function addExtras(L: Layout, V: VenueSpec, danger: number): void {
  const want = Math.max(1, Math.min(3, Math.round(L.threatCount * 0.3 * danger)));
  const before = L.metrics();
  let added = 0;
  let fails = 0;
  while (added < want && fails < 10) {
    const kind = pickHazardKind(L, V, 2);
    if (!kind) break;
    const mark = L.pieces.length;
    if (!placeHazard(L, V, kind, { extra: true, at: () => L.pt(1.5, 0.45) })) {
      fails++;
      continue;
    }
    const n = L.pieces.length - mark;
    const m = L.metrics();
    const unfair = m.dangerSpread > Math.max(before.dangerSpread + 0.4, DANGER_SPREAD);
    if (n > want - added + 1 || unfair || !L.safeOk() || !L.centreOk()) {
      L.pieces.length = mark;
      fails++;
      continue;
    }
    added += n;
  }
}

// ───────────────────────── finalisation ─────────────────────────

interface KindParams {
  period: number;
  duty?: number;
  warn?: number;
  dmg?: Dmg;
  power?: number;
  /** Turntable spin magnitude (rad/s). */
  spin?: number;
}

/** One parameter set per hazard kind per arena, so the whole floor runs on a learnable rhythm. */
function kindParams(kind: HazardKind, rng: Rng, d: number): KindParams {
  switch (kind) {
    case 'flame_vent':
      return {
        period: half(rng.range(6, 8) - d),
        duty: r2(rng.range(0.3, 0.36) + 0.04 * d),
        warn: 1.0,
        dmg: { thermal: Math.round(rng.range(26, 31) + 3 * d) },
        power: Math.round(rng.range(20, 27) + 3 * d),
      };
    case 'crusher':
      return { period: half(rng.range(8, 10) - d), duty: 0.12, warn: 1.5, dmg: { kinetic: Math.round(rng.range(80, 100) + 10 * d) } };
    case 'saw_slot':
      return { period: half(rng.range(4.7, 6) - 0.7 * d), duty: 0.5, warn: 0.7, dmg: { pierce: Math.round(rng.range(24, 29) + 3 * d) } };
    case 'shock_plate':
      return {
        period: half(rng.range(7, 9) - d),
        duty: 0.25,
        warn: 1.0,
        dmg: { electric: Math.round(rng.range(12, 15) + d) },
        power: Math.round(rng.range(15, 22) + 3 * d),
      };
    case 'turntable':
      return { period: 0, spin: r2(rng.range(0.8, 1.2) + 0.2 * d) };
    case 'conveyor':
      return { period: 0, power: r1(rng.range(2.0, 2.7) + 0.3 * d) };
    case 'oil_patch':
      return { period: 0, power: r2(rng.range(0.6, 0.7) + 0.05 * d) };
    case 'magnet':
      return { period: 0, power: r2(rng.range(0.4, 0.55) + 0.05 * d) };
    case 'repair_pad':
      return { period: 0, power: rng.int(5, 7) };
    case 'spike_wall':
      return { period: 0, dmg: { pierce: Math.round(rng.range(22, 26) + 2 * d) } };
    default:
      return { period: 0 };
  }
}

function byKindThenPlace<K extends string>(order: K[], kindOf: (p: Piece) => K) {
  return (a: Piece, b: Piece): number =>
    order.indexOf(kindOf(a)) - order.indexOf(kindOf(b)) || a.shape.x - b.shape.x || a.shape.y - b.shape.y;
}

function finishObstacles(L: Layout): ObstacleDef[] {
  const list = L.pieces.filter((p) => p.o).sort(byKindThenPlace(OBSTACLE_ORDER, (p) => p.o!));
  const n: Partial<Record<ObstacleKind, number>> = {};
  return list.map((p) => {
    const kind = p.o!;
    n[kind] = (n[kind] ?? 0) + 1;
    const def: ObstacleDef = { id: `${kind}${n[kind]}`, kind, shape: p.shape };
    if (kind === 'bumper') def.kick = p.kick ?? 450;
    return def;
  });
}

function finishHazards(L: Layout, key: string, danger: number): HazardDef[] {
  const list = L.pieces.filter((p) => p.h).sort(byKindThenPlace(HAZARD_ORDER, (p) => p.h!));
  const out: HazardDef[] = [];
  for (const kind of HAZARD_ORDER) {
    const group = list.filter((p) => p.h === kind);
    if (!group.length) continue;
    const rng = new Rng(hashStr(`${key}|params|${kind}`));
    const kp = kindParams(kind, rng, danger);
    // Stagger periodic hazards evenly through their cycle, in a shuffled order.
    const slots = rng.shuffle(group.map((_, i) => i));
    group.forEach((p, i) => {
      const def: HazardDef = { id: `${HAZARD_ID[kind]}${i + 1}`, kind, shape: p.shape };
      if (kind !== 'pit') {
        def.period = kp.period;
        if (PERIODIC.has(kind)) {
          def.duty = kp.duty;
          const phase = r1(((slots[i] + rng.range(0, 0.6)) / group.length) * kp.period);
          def.phase = phase >= kp.period ? 0 : phase;
          def.warn = kp.warn;
        }
        if (kp.dmg) def.dmg = { ...kp.dmg };
        if (kind === 'turntable') def.dir = r2((p.dir ?? 1) >= 0 ? kp.spin! : -kp.spin!);
        if (kind === 'conveyor') def.dir = r4(p.dir ?? 0);
        if (kp.power !== undefined) def.power = kp.power;
      }
      out.push(def);
    });
  }
  return out;
}

function supplyDrops(L: Layout, V: VenueSpec, rng: Rng): ArenaEvent[] {
  const n = rng.int(2, 4);
  const nav = L.navField();
  const seen = L.spawns.length ? nav.flood(L.spawns[0].x, L.spawns[0].y, NAV_CLEAR) : null;
  // Free floor: reachable, clear of obstacles, pits and hazards, away from the walls and spawns.
  // The requirements relax step by step in the (unlikely) case nothing qualifies.
  let cands: Vec[] = [];
  for (const [hazGap, spawnGap] of [[1.2, 6], [0.2, 4.5], [-99, 3.6]]) {
    for (let y = 2; y <= L.H - 2; y += 0.5) {
      for (let x = 2; x <= L.W - 2; x += 0.5) {
        if (seen && !seen[nav.index(x, y)]) continue;
        if (nav.at(x, y) < 1.3) continue;
        let ok = true;
        for (const s of L.spawns) if (Math.hypot(s.x - x, s.y - y) < spawnGap) { ok = false; break; }
        if (!ok) continue;
        for (const p of L.pieces) if (p.h && sdf(p.shape, x, y) < hazGap) { ok = false; break; }
        if (ok) cands.push({ x, y });
      }
    }
    if (cands.length >= n) break;
    cands = [];
  }
  const kinds = Object.keys(V.crates) as CrateKind[];
  const used: Partial<Record<CrateKind, number>> = {};
  const spots: Vec[] = [];
  const out: ArenaEvent[] = [];
  for (let i = 0; i < n; i++) {
    // One drop per time slice between 12 s and 75 s.
    const t = r1(12 + (63 / n) * (i + rng.range(0.08, 0.92)));
    let spot: Vec = cands.length ? rng.pick(cands) : { x: L.cx, y: L.cy };
    for (let k = 0; k < 30 && cands.length; k++) {
      const c = rng.pick(cands);
      spot = c;
      if (spots.every((q) => Math.hypot(q.x - c.x, q.y - c.y) >= 7)) break;
    }
    spots.push(spot);
    const open = kinds.filter((k) => (used[k] ?? 0) < 2);
    const crate = rng.weighted(open, open.map((k) => V.crates[k]));
    used[crate] = (used[crate] ?? 0) + 1;
    out.push({ t, kind: 'supply_drop', x: spot.x, y: spot.y, crate });
  }
  return out;
}

function globalEvents(V: VenueSpec, rng: Rng, danger: number, hazards: HazardDef[]): ArenaEvent[] {
  const [c0, c1, c2] = V.events.count;
  const count = rng.weighted([0, 1, 2], [c0 * (1 - 0.5 * danger), c1, c2 * (1 + 0.5 * danger)]);
  const periodic = hazards.filter((h) => (h.period ?? 0) > 0).length;
  const pool = (Object.keys(V.events.table) as GlobalEventKind[]).filter((k) => k !== 'hazard_surge' || periodic >= 3);
  const out: ArenaEvent[] = [];
  let earliest = 16;
  for (let i = 0; i < count && pool.length; i++) {
    const kind = rng.weighted(pool, pool.map((k) => V.events.table[k] ?? 0));
    pool.splice(pool.indexOf(kind), 1);
    const dur = rng.int(8, 15);
    // Two events split the battle between them; one can fall anywhere in the middle.
    const latest = count === 2 && i === 0 ? 50 : 104;
    const t = Math.round(rng.range(Math.max(earliest, count === 2 && i === 1 ? 58 : 20), latest));
    out.push({ t, kind, dur });
    earliest = t + dur + 8;
  }
  return out;
}

function makeName(V: VenueSpec, rng: Rng, L: Layout): string {
  const firsts = V.nameFirst.filter((f) => typeof f === 'string' || L.count(f[1]) > 0).map((f) => (typeof f === 'string' ? f : f[0]));
  return `${V.name} — ${rng.pick(firsts)} ${rng.pick(V.nameSecond)}`;
}

// ───────────────────────── entry point ─────────────────────────

export function generateArena(opts: ArenaOpts): ArenaDef {
  const V = findVenue(opts.theme);
  if (!V) {
    throw new Error(`Unknown arena theme "${opts.theme}". Valid themes: ${VENUE_SPECS.map((v) => v.key).join(', ')}`);
  }
  const entrants = Math.max(0, Math.floor(Number.isFinite(opts.entrants) ? opts.entrants : 0));
  const danger = dangerLevel(opts.round);
  const label = seedLabel(opts.seed);
  const key = `${V.key}|${label}|${entrants}`;

  const frame = new Rng(hashStr(`${key}|frame`));
  let W = frame.int(V.size.w[0], V.size.w[1]);
  let H = frame.int(V.size.h[0], V.size.h[1]);
  if (entrants > 6) {
    // More than six bots need the biggest floor to keep their spawns apart.
    W = 40;
    H = 26;
  }
  const area = Math.max(0.85, Math.min(1.2, (W * H) / 864));
  const targets: Targets = {
    cover: Math.round(frame.range(V.coverCount[0], V.coverCount[1]) * area),
    hazards: Math.round(frame.range(V.hazardCount[0], V.hazardCount[1]) * area),
    repair: frame.weighted([0, 1, 2], V.repair),
  };
  const grip = r2(frame.range(V.grip[0], V.grip[1]));
  const visibility = r2(frame.range(V.visibility[0], V.visibility[1]));

  // Build floor plans until one is fair enough; otherwise keep the best attempt.
  let best: { L: Layout; score: number } | null = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const rng = new Rng(hashStr(`${key}|layout|${attempt}`));
    const sym = pickSym(V, rng, entrants);
    const spawns = makeSpawns(W, H, entrants, sym, V, rng);
    const L = new Layout({ W, H, sym, spawns, rng, jitter: V.jitter, angleJitter: V.angleJitter });
    buildLayout(L, V, targets);
    L.fixup();
    const score = scoreLayout(L, V, targets);
    if (!best || score < best.score) best = { L, score };
    if (score === 0) break;
  }
  const L = best!.L;
  const name = opts.name ?? makeName(V, new Rng(hashStr(`${key}|name`)), L);
  if (danger > 0) addExtras(L, V, danger);

  const hazards = finishHazards(L, key, danger);
  const evRng = new Rng(hashStr(`${key}|events`));
  const events = [...supplyDrops(L, V, evRng), ...globalEvents(V, evRng, danger, hazards)].sort((a, b) => a.t - b.t);
  const sd = new Rng(hashStr(`${key}|sudden`));
  const late = Math.round(2 * danger);
  const arena: ArenaDef = {
    id: `${V.key}-${label}`,
    name,
    theme: V.key,
    seed: opts.seed,
    width: W,
    height: H,
    obstacles: finishObstacles(L),
    hazards,
    spawns: L.spawns.map((s) => ({ x: s.x, y: s.y, angle: s.angle })),
    events,
    mods: { grip, visibility },
    suddenDeath: {
      start: sd.int(72, 80) - late,
      end: sd.int(112, 118) - late,
      minRadius: r1(sd.range(4, 5)),
      dps: sd.int(10, 12) + late,
    },
    timeLimit: TIME_LIMIT,
    notes: [],
  };
  arena.notes = describeArena(arena);
  return arena;
}
