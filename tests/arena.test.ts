// Arena generator contract tests.  Run: npx tsx --test tests/arena.test.ts
//
// The geometry in this file (distances, overlap tests, flood fill) is written independently of
// src/arena/geometry.ts on purpose: the tests check the generator's output against the rules,
// not against the generator's own helpers.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { ArenaDef, HazardDef, HazardKind, ObstacleDef, Shape } from '../src/shared/types';
import { VENUES, describeArena, generateArena } from '../src/arena/generator';

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const ROUNDS = [1, 6];
const ENTRANTS = 6;
const EPS = 1e-6;

const cache = new Map<string, ArenaDef>();
function arenaFor(theme: string, seed: number, round: number): ArenaDef {
  const key = `${theme}|${seed}|${round}`;
  let a = cache.get(key);
  if (!a) {
    a = generateArena({ theme, seed, entrants: ENTRANTS, round });
    cache.set(key, a);
  }
  return a;
}

/** Run a check over every venue × seed × round, labelling failures with the arena they came from. */
function forEachArena(fn: (a: ArenaDef, tag: string, round: number) => void, themes = VENUES.map((v) => v.key)): void {
  for (const theme of themes) {
    for (const seed of SEEDS) {
      for (const round of ROUNDS) fn(arenaFor(theme, seed, round), `[${theme} seed ${seed} round ${round}]`, round);
    }
  }
}

// ───────────────────────── independent geometry ─────────────────────────

type Pt = { x: number; y: number };

/** Point in the box's own frame (box centred on the origin, unrotated). */
function toLocal(s: Extract<Shape, { type: 'box' }>, x: number, y: number): Pt {
  const a = s.angle ?? 0;
  const dx = x - s.x;
  const dy = y - s.y;
  return { x: dx * Math.cos(a) + dy * Math.sin(a), y: -dx * Math.sin(a) + dy * Math.cos(a) };
}

/** Signed distance from a point to a shape's edge (negative inside). */
function distTo(s: Shape, x: number, y: number): number {
  if (s.type === 'circle') return Math.hypot(x - s.x, y - s.y) - s.r;
  const p = toLocal(s, x, y);
  const ox = Math.abs(p.x) - s.w / 2;
  const oy = Math.abs(p.y) - s.h / 2;
  if (ox > 0 || oy > 0) return Math.hypot(Math.max(ox, 0), Math.max(oy, 0));
  return Math.max(ox, oy);
}

function cornersOf(s: Extract<Shape, { type: 'box' }>): Pt[] {
  const a = s.angle ?? 0;
  const out: Pt[] = [];
  for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    const lx = (sx * s.w) / 2;
    const ly = (sy * s.h) / 2;
    out.push({ x: s.x + lx * Math.cos(a) - ly * Math.sin(a), y: s.y + lx * Math.sin(a) + ly * Math.cos(a) });
  }
  return out;
}

/** Axis-aligned extent of a shape. */
function extent(s: Shape): { x0: number; y0: number; x1: number; y1: number } {
  if (s.type === 'circle') return { x0: s.x - s.r, y0: s.y - s.r, x1: s.x + s.r, y1: s.y + s.r };
  const c = cornersOf(s);
  return {
    x0: Math.min(...c.map((p) => p.x)), y0: Math.min(...c.map((p) => p.y)),
    x1: Math.max(...c.map((p) => p.x)), y1: Math.max(...c.map((p) => p.y)),
  };
}

/** Do two shapes share any area? (Touching edges do not count.) */
function overlaps(a: Shape, b: Shape): boolean {
  if (a.type === 'circle' && b.type === 'circle') return Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r - EPS;
  if (a.type === 'circle' && b.type === 'box') return distTo(b, a.x, a.y) < a.r - EPS;
  if (a.type === 'box' && b.type === 'circle') return distTo(a, b.x, b.y) < b.r - EPS;
  if (a.type !== 'box' || b.type !== 'box') return false;
  // Separating axes: the edge normals of both rectangles.
  const pa = cornersOf(a);
  const pb = cornersOf(b);
  for (const poly of [pa, pb]) {
    for (let i = 0; i < 2; i++) {
      const nx = -(poly[i + 1].y - poly[i].y);
      const ny = poly[i + 1].x - poly[i].x;
      const len = Math.hypot(nx, ny);
      const proj = (pts: Pt[]): [number, number] => {
        const v = pts.map((p) => (p.x * nx + p.y * ny) / len);
        return [Math.min(...v), Math.max(...v)];
      };
      const [a0, a1] = proj(pa);
      const [b0, b1] = proj(pb);
      if (a1 <= b0 + EPS || b1 <= a0 + EPS) return false;
    }
  }
  return true;
}

const isSolid = (h: HazardDef): boolean => h.kind === 'pit';
const solidsOf = (a: ArenaDef): Shape[] => [...a.obstacles.map((o) => o.shape), ...a.hazards.filter(isSolid).map((h) => h.shape)];

/**
 * Path-width check by flood fill. Cells are 0.125 m; a cell is walkable when its centre is at
 * least halfWidth + half a cell from every wall and blocker, so the straight hops between
 * neighbouring walkable centres keep `halfWidth` of clearance all the way along.
 * Returns true when every spawn is reached from the first one.
 */
function spawnsConnected(a: ArenaDef, blockers: Shape[], width: number): boolean {
  const cell = 0.125;
  const need = width / 2 + cell / 2 - 1e-6;
  const nx = Math.round(a.width / cell);
  const ny = Math.round(a.height / cell);
  const walk = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x = (i + 0.5) * cell;
      const y = (j + 0.5) * cell;
      walk[j * nx + i] = Math.min(x, y, a.width - x, a.height - y) >= need ? 1 : 0;
    }
  }
  for (const s of blockers) {
    const e = extent(s);
    const i0 = Math.max(0, Math.floor((e.x0 - need) / cell) - 1);
    const i1 = Math.min(nx - 1, Math.ceil((e.x1 + need) / cell) + 1);
    const j0 = Math.max(0, Math.floor((e.y0 - need) / cell) - 1);
    const j1 = Math.min(ny - 1, Math.ceil((e.y1 + need) / cell) + 1);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        if (walk[j * nx + i] && distTo(s, (i + 0.5) * cell, (j + 0.5) * cell) < need) walk[j * nx + i] = 0;
      }
    }
  }
  const cellOf = (p: Pt): number => Math.min(ny - 1, Math.floor(p.y / cell)) * nx + Math.min(nx - 1, Math.floor(p.x / cell));
  if (a.spawns.length < 2) return true;
  const start = cellOf(a.spawns[0]);
  if (!walk[start]) return false;
  const seen = new Uint8Array(nx * ny);
  const stack = [start];
  seen[start] = 1;
  while (stack.length) {
    const k = stack.pop()!;
    const i = k % nx;
    const nb = [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, k - nx, k + nx];
    for (const n of nb) {
      if (n >= 0 && n < seen.length && walk[n] && !seen[n]) {
        seen[n] = 1;
        stack.push(n);
      }
    }
  }
  return a.spawns.every((s) => seen[cellOf(s)] === 1);
}

function freeFloor(a: ArenaDef): number {
  const solids = solidsOf(a);
  const step = 0.25;
  let free = 0;
  let total = 0;
  for (let y = step / 2; y < a.height; y += step) {
    for (let x = step / 2; x < a.width; x += step) {
      total++;
      if (!solids.some((s) => distTo(s, x, y) <= 0)) free++;
    }
  }
  return free / total;
}

const within = (v: number | undefined, lo: number, hi: number): boolean => v !== undefined && v >= lo - EPS && v <= hi + EPS;
/** Sorted sides of a box (short, long). */
const sides = (s: Shape): [number, number] => (s.type === 'box' ? [Math.min(s.w, s.h), Math.max(s.w, s.h)] : [NaN, NaN]);

// ───────────────────────── tests ─────────────────────────

test('VENUES lists eight distinct venues with palette and blurb', () => {
  assert.equal(VENUES.length, 8);
  assert.equal(new Set(VENUES.map((v) => v.key)).size, 8);
  for (const v of VENUES) {
    assert.deepEqual(Object.keys(v).sort(), ['blurb', 'floor', 'glow', 'key', 'line', 'name']);
    for (const c of [v.floor, v.line, v.glow]) assert.match(c, /^#[0-9a-f]{6}$/i, `${v.key} colour ${c}`);
    assert.ok(v.blurb.length > 30 && v.blurb.trim().endsWith('.'), `${v.key} blurb`);
    assert.equal((v.blurb.match(/[.!?](\s|$)/g) ?? []).length, 1, `${v.key} blurb is one sentence`);
  }
  assert.equal(new Set(VENUES.map((v) => v.floor)).size, 8, 'floor colours differ');
});

test('same options give a deep-equal arena (determinism), and arenas survive JSON', () => {
  forEachArena((a, tag, round) => {
    const again = generateArena({ theme: a.theme, seed: a.seed, entrants: ENTRANTS, round });
    assert.deepStrictEqual(again, a, `${tag} not deterministic`);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), a, `${tag} does not round-trip through JSON`);
  });
});

test('ids are stable per (theme, seed); names are flavourful and varied', () => {
  for (const v of VENUES) {
    const names = new Set<string>();
    const ids = new Set<string>();
    for (const seed of SEEDS) {
      const a1 = arenaFor(v.key, seed, 1);
      const a6 = arenaFor(v.key, seed, 6);
      assert.equal(a1.id, a6.id, `${v.key} seed ${seed}: id depends on the round`);
      assert.equal(a1.name, a6.name, `${v.key} seed ${seed}: name depends on the round`);
      assert.equal(a1.theme, v.key);
      assert.equal(a1.seed, seed);
      assert.ok(a1.name.startsWith(`${v.name} — `) && a1.name.length > v.name.length + 6, `name "${a1.name}"`);
      names.add(a1.name);
      ids.add(a1.id);
    }
    assert.equal(ids.size, SEEDS.length, `${v.key}: ids collide`);
    assert.ok(names.size >= 20, `${v.key}: only ${names.size} distinct names in ${SEEDS.length} seeds`);
  }
  assert.notEqual(arenaFor('foundry', 1, 1).id, arenaFor('docks', 1, 1).id);
  assert.equal(generateArena({ theme: 'foundry', seed: 5, entrants: 6, round: 1, name: 'Grand Final' }).name, 'Grand Final');
});

test('theme lookup accepts keys and display names, and rejects unknown themes', () => {
  const byKey = generateArena({ theme: 'assembly_line', seed: 3, entrants: 6, round: 1 });
  assert.deepStrictEqual(generateArena({ theme: 'Assembly Line', seed: 3, entrants: 6, round: 1 }), byKey);
  assert.throws(() => generateArena({ theme: 'moonbase', seed: 1, entrants: 6, round: 1 }), /Unknown arena theme/);
});

test('size, bounds, time limit, sudden death and modifiers are in range', () => {
  forEachArena((a, tag) => {
    assert.ok(within(a.width, 32, 40) && within(a.height, 22, 26), `${tag} size ${a.width}×${a.height}`);
    for (const item of [...a.obstacles, ...a.hazards]) {
      const e = extent(item.shape);
      assert.ok(e.x0 >= -EPS && e.y0 >= -EPS && e.x1 <= a.width + EPS && e.y1 <= a.height + EPS, `${tag} ${item.id} leaves the arena`);
      for (const v of Object.values(item.shape)) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${tag} ${item.id} has a non-finite number`);
    }
    assert.equal(a.timeLimit, 130, tag);
    const sd = a.suddenDeath;
    assert.ok(within(sd.start, 70, 80), `${tag} suddenDeath.start ${sd.start}`);
    assert.ok(within(sd.end, 110, 118), `${tag} suddenDeath.end ${sd.end}`);
    assert.ok(within(sd.minRadius, 4, 5), `${tag} suddenDeath.minRadius ${sd.minRadius}`);
    assert.ok(within(sd.dps, 10, 14), `${tag} suddenDeath.dps ${sd.dps}`);
    assert.ok(within(a.mods.grip, 0.7, 1.1), `${tag} grip ${a.mods.grip}`);
    assert.ok(within(a.mods.visibility, 0.6, 1.0), `${tag} visibility ${a.mods.visibility}`);
    const ids = [...a.obstacles.map((o) => o.id), ...a.hazards.map((h) => h.id)];
    assert.equal(new Set(ids).size, ids.length, `${tag} duplicate ids`);
  });
});

test('obstacles follow the size conventions', () => {
  forEachArena((a, tag) => {
    for (const o of a.obstacles) {
      const s = o.shape;
      const what = `${tag} ${o.id}`;
      const [short, long] = sides(s);
      switch (o.kind) {
        case 'pillar':
          assert.ok(s.type === 'circle' && within(s.r, 0.6, 1.2), `${what} pillar radius`);
          break;
        case 'block':
          assert.ok(s.type === 'box' && within(short, 1.5, 4) && within(long, 1.5, 4), `${what} block ${short}×${long}`);
          break;
        case 'barrier':
          assert.ok(s.type === 'box' && within(short, 0.5, 0.5) && within(long, 3, 7), `${what} barrier ${short}×${long}`);
          break;
        case 'bumper':
          assert.ok(s.type === 'circle' && within(s.r, 0.7, 1.0), `${what} bumper radius`);
          assert.ok(within(o.kick, 300, 600), `${what} bumper kick ${o.kick}`);
          break;
        default:
          assert.fail(`${what} unknown obstacle kind ${o.kind}`);
      }
      if (o.kind !== 'bumper') assert.equal(o.kick, undefined, `${what} only bumpers kick`);
    }
  });
});

test('hazards follow the parameter conventions', () => {
  const periodic = (h: HazardDef, tag: string, period: [number, number], duty: [number, number], warn: number): void => {
    assert.ok(within(h.period, ...period), `${tag} period ${h.period}`);
    assert.ok(within(h.duty, ...duty), `${tag} duty ${h.duty}`);
    assert.ok(within(h.warn, warn, warn), `${tag} warn ${h.warn}`);
    assert.ok(h.phase !== undefined && h.phase >= 0 && h.phase < h.period!, `${tag} phase ${h.phase}`);
  };
  const alwaysOn = (h: HazardDef, tag: string): void => {
    assert.equal(h.period ?? 0, 0, `${tag} should be always on`);
    assert.equal(h.duty, undefined, `${tag} duty`);
    assert.equal(h.phase, undefined, `${tag} phase`);
  };
  const onlyDmg = (h: HazardDef, tag: string, type: string, lo: number, hi: number): void => {
    assert.deepEqual(Object.keys(h.dmg ?? {}), [type], `${tag} damage types`);
    assert.ok(within((h.dmg as Record<string, number>)[type], lo, hi), `${tag} ${type} damage ${JSON.stringify(h.dmg)}`);
  };
  forEachArena((a, tag0) => {
    for (const h of a.hazards) {
      const s = h.shape;
      const tag = `${tag0} ${h.id}`;
      const [short, long] = sides(s);
      switch (h.kind) {
        case 'pit':
          assert.ok(s.type === 'box' || within(s.r, 1.2, 2.2), `${tag} pit radius`);
          assert.deepEqual(Object.keys(h).sort(), ['id', 'kind', 'shape'], `${tag} pits take no parameters`);
          break;
        case 'flame_vent':
          assert.ok(s.type === 'circle' && within(s.r, 1.2, 1.8), `${tag} radius`);
          periodic(h, tag, [5, 8], [0.3, 0.4], 1.0);
          onlyDmg(h, tag, 'thermal', 26, 34);
          assert.ok(within(h.power, 20, 30), `${tag} heat ${h.power}`);
          break;
        case 'crusher':
          assert.ok(s.type === 'box' && within(short, 2.4, 2.8) && within(long, 2.4, 2.8), `${tag} size ${short}×${long}`);
          periodic(h, tag, [7, 10], [0.12, 0.12], 1.5);
          onlyDmg(h, tag, 'kinetic', 80, 110);
          break;
        case 'saw_slot':
          assert.ok(s.type === 'box' && within(short, 0.5, 0.7) && within(long, 2.9, 3.5), `${tag} size ${short}×${long}`);
          periodic(h, tag, [4, 6], [0.5, 0.5], 0.7);
          onlyDmg(h, tag, 'pierce', 24, 32);
          break;
        case 'shock_plate':
          assert.ok(s.type === 'box' && within(short, 2.7, 3.3) && within(long, 2.7, 3.3), `${tag} size ${short}×${long}`);
          periodic(h, tag, [6, 9], [0.25, 0.25], 1.0);
          onlyDmg(h, tag, 'electric', 12, 16);
          assert.ok(within(h.power, 15, 25), `${tag} drain ${h.power}`);
          break;
        case 'turntable':
          assert.ok(s.type === 'circle' && within(s.r, 2, 3), `${tag} radius`);
          alwaysOn(h, tag);
          assert.ok(within(Math.abs(h.dir ?? 0), 0.8, 1.4), `${tag} spin ${h.dir}`);
          break;
        case 'conveyor':
          assert.ok(s.type === 'box' && within(short, 1.8, 2.2) && within(long, 5.4, 6.6), `${tag} size ${short}×${long}`);
          alwaysOn(h, tag);
          assert.ok(h.dir !== undefined && Math.abs(h.dir) <= Math.PI + 1e-3, `${tag} direction ${h.dir}`);
          assert.ok(within(h.power, 2, 3), `${tag} speed ${h.power}`);
          break;
        case 'oil_patch':
          assert.ok(s.type === 'circle' && within(s.r, 1.5, 3), `${tag} radius`);
          alwaysOn(h, tag);
          assert.ok(within(h.power, 0.6, 0.75), `${tag} grip loss ${h.power}`);
          break;
        case 'magnet':
          assert.ok(s.type === 'circle' && within(s.r, 2.5, 3.5), `${tag} radius`);
          alwaysOn(h, tag);
          assert.ok(within(h.power, 0.4, 0.6), `${tag} slow ${h.power}`);
          break;
        case 'repair_pad':
          assert.ok(s.type === 'circle' && within(s.r, 1.5, 1.5), `${tag} radius`);
          alwaysOn(h, tag);
          assert.ok(within(h.power, 5, 7), `${tag} heal ${h.power}`);
          break;
        case 'spike_wall': {
          assert.ok(s.type === 'box' && !s.angle && within(short, 0.5, 0.5) && within(long, 4, 8), `${tag} size ${short}×${long}`);
          alwaysOn(h, tag);
          onlyDmg(h, tag, 'pierce', 22, 28);
          const e = extent(s);
          const horizontal = s.type === 'box' && s.w > s.h;
          const flush = horizontal
            ? Math.min(Math.abs(e.y0), Math.abs(a.height - e.y1))
            : Math.min(Math.abs(e.x0), Math.abs(a.width - e.x1));
          assert.ok(flush < 1e-6, `${tag} is not flush against a wall`);
          break;
        }
        default:
          assert.fail(`${tag} unknown hazard kind ${h.kind}`);
      }
    }
  });
});

test('periodic hazards of a kind are staggered', () => {
  forEachArena((a, tag) => {
    const kinds = new Set(a.hazards.filter((h) => (h.period ?? 0) > 0).map((h) => h.kind));
    for (const kind of kinds) {
      const group = a.hazards.filter((h) => h.kind === kind);
      if (group.length < 2) continue;
      assert.ok(new Set(group.map((h) => h.phase)).size > 1, `${tag} all ${kind}s fire together`);
    }
  });
});

test('spawns: one per entrant, near the walls, apart, facing the centre, with a clear zone', () => {
  forEachArena((a, tag) => {
    assert.equal(a.spawns.length, ENTRANTS, `${tag} spawn count`);
    a.spawns.forEach((s, i) => {
      const wall = Math.min(s.x, s.y, a.width - s.x, a.height - s.y);
      assert.ok(within(wall, 3, 4), `${tag} spawn ${i} is ${wall} m from the wall`);
      const want = Math.atan2(a.height / 2 - s.y, a.width / 2 - s.x);
      const off = Math.abs(Math.atan2(Math.sin(s.angle - want), Math.cos(s.angle - want)));
      assert.ok(off < 0.01, `${tag} spawn ${i} does not face the centre`);
      for (let j = i + 1; j < a.spawns.length; j++) {
        const d = Math.hypot(s.x - a.spawns[j].x, s.y - a.spawns[j].y);
        assert.ok(d >= 9, `${tag} spawns ${i} and ${j} are ${d.toFixed(2)} m apart`);
      }
      for (const item of [...a.obstacles, ...a.hazards]) {
        const d = distTo(item.shape, s.x, s.y);
        assert.ok(d >= 3.5 - EPS, `${tag} ${item.id} is ${d.toFixed(2)} m from spawn ${i}`);
      }
    });
  });
});

test('every pair of spawns is joined by a 2.2 m wide path clear of obstacles and pits', () => {
  forEachArena((a, tag) => {
    assert.ok(spawnsConnected(a, solidsOf(a), 2.2), `${tag} spawns are not connected`);
  });
});

test('no spawn is forced through a damaging hazard to reach another', () => {
  const hurts = new Set<HazardKind>(['pit', 'flame_vent', 'crusher', 'saw_slot', 'shock_plate', 'spike_wall']);
  forEachArena((a, tag) => {
    const blockers = [...a.obstacles.map((o) => o.shape), ...a.hazards.filter((h) => hurts.has(h.kind)).map((h) => h.shape)];
    assert.ok(spawnsConnected(a, blockers, 2.2), `${tag} has no hazard-free route between spawns`);
  });
});

test('at least 55% of the floor is free of obstacles and pits', () => {
  forEachArena((a, tag) => {
    const free = freeFloor(a);
    assert.ok(free >= 0.55, `${tag} only ${(free * 100).toFixed(0)}% free floor`);
  });
});

test('hazards overlap neither obstacles nor each other', () => {
  forEachArena((a, tag) => {
    a.hazards.forEach((h, i) => {
      for (const o of a.obstacles) assert.ok(!overlaps(h.shape, o.shape), `${tag} ${h.id} overlaps ${o.id}`);
      for (let j = i + 1; j < a.hazards.length; j++) {
        assert.ok(!overlaps(h.shape, a.hazards[j].shape), `${tag} ${h.id} overlaps ${a.hazards[j].id}`);
      }
    });
  });
});

test('layouts are mirror- or rotation-symmetric up to a small jitter', () => {
  const ops: Record<string, (a: ArenaDef, p: Pt) => Pt> = {
    'mirror-x': (a, p) => ({ x: a.width - p.x, y: p.y }),
    'mirror-y': (a, p) => ({ x: p.x, y: a.height - p.y }),
    'rotate-180': (a, p) => ({ x: a.width - p.x, y: a.height - p.y }),
  };
  forEachArena((a, tag) => {
    const items = [
      ...a.obstacles.map((o) => ({ kind: o.kind as string, shape: o.shape })),
      ...a.hazards.map((h) => ({ kind: h.kind as string, shape: h.shape })),
    ];
    const ok = Object.values(ops).some((op) => {
      const spawnsMap = a.spawns.every((s) => {
        const t = op(a, s);
        return a.spawns.some((q) => Math.hypot(q.x - t.x, q.y - t.y) < 0.03);
      });
      return spawnsMap && items.every((it) => {
        const t = op(a, it.shape);
        return items.some((q) => q.kind === it.kind && Math.hypot(q.shape.x - t.x, q.shape.y - t.y) <= 1.25);
      });
    });
    assert.ok(ok, `${tag} has no symmetry`);
  });
});

test('the end of sudden death has standing room at the centre', () => {
  forEachArena((a, tag) => {
    const solids = solidsOf(a);
    const r = a.suddenDeath.minRadius;
    let total = 0;
    let free = 0;
    for (let y = a.height / 2 - r; y <= a.height / 2 + r; y += 0.25) {
      for (let x = a.width / 2 - r; x <= a.width / 2 + r; x += 0.25) {
        if (Math.hypot(x - a.width / 2, y - a.height / 2) > r) continue;
        total++;
        if (!solids.some((s) => distTo(s, x, y) <= 0)) free++;
      }
    }
    assert.ok(free / total >= 0.7, `${tag} final circle is ${(100 - (free / total) * 100).toFixed(0)}% blocked`);
  });
});

test('events: 2–4 supply drops on free floor between 12 s and 75 s, 0–2 global events of 8–15 s', () => {
  const crates = new Set(['repair', 'energy', 'ammo', 'overcharge', 'shield']);
  const globals = new Set(['blackout', 'storm', 'slick', 'overdrive', 'hazard_surge']);
  forEachArena((a, tag) => {
    const drops = a.events.filter((e) => e.kind === 'supply_drop');
    const rest = a.events.filter((e) => e.kind !== 'supply_drop');
    assert.ok(drops.length >= 2 && drops.length <= 4, `${tag} ${drops.length} supply drops`);
    assert.ok(rest.length <= 2, `${tag} ${rest.length} global events`);
    for (let i = 1; i < a.events.length; i++) assert.ok(a.events[i].t >= a.events[i - 1].t, `${tag} events out of order`);
    for (const e of drops) {
      assert.ok(within(e.t, 12, 75), `${tag} drop at ${e.t}s`);
      assert.ok(crates.has(e.crate ?? ''), `${tag} crate ${e.crate}`);
      assert.ok(e.x !== undefined && e.y !== undefined, `${tag} drop without a position`);
      assert.ok(e.x! >= 1 && e.x! <= a.width - 1 && e.y! >= 1 && e.y! <= a.height - 1, `${tag} drop outside the arena`);
      // Free floor: room for the crate (r 0.9) clear of obstacles, pits and every hazard.
      for (const item of [...a.obstacles, ...a.hazards]) {
        assert.ok(distTo(item.shape, e.x!, e.y!) >= 1.0, `${tag} drop at (${e.x}, ${e.y}) lands on ${item.id}`);
      }
      assert.equal(e.dur, undefined, `${tag} drops have no duration`);
    }
    for (const e of rest) {
      assert.ok(globals.has(e.kind), `${tag} event kind ${e.kind}`);
      assert.ok(within(e.dur, 8, 15), `${tag} ${e.kind} lasts ${e.dur}s`);
      assert.ok(e.t >= 10 && e.t + e.dur! <= a.timeLimit, `${tag} ${e.kind} at ${e.t}s`);
      assert.equal(e.x, undefined);
      assert.equal(e.crate, undefined);
    }
    assert.equal(new Set(rest.map((e) => e.kind)).size, rest.length, `${tag} repeated global event`);
    for (let i = 1; i < rest.length; i++) assert.ok(rest[i].t >= rest[i - 1].t + rest[i - 1].dur!, `${tag} global events overlap`);
    if (rest.some((e) => e.kind === 'hazard_surge')) {
      assert.ok(a.hazards.some((h) => (h.period ?? 0) > 0), `${tag} hazard surge without periodic hazards`);
    }
  });
});

test('notes are the public briefing: concrete, complete and without supply-drop details', () => {
  forEachArena((a, tag) => {
    assert.deepStrictEqual(a.notes, describeArena(a), `${tag} notes differ from describeArena`);
    assert.ok(a.notes.length >= 7 && a.notes.length <= 20, `${tag} ${a.notes.length} note lines`);
    for (const l of a.notes) assert.ok(l.length > 10 && l.length < 420 && !/undefined|NaN|\[object/.test(l), `${tag} bad note: ${l}`);
    const text = a.notes.join('\n');
    assert.ok(text.includes(`${a.width} × ${a.height} m`), `${tag} size missing`);
    assert.ok(text.includes(`grip ×${a.mods.grip}`) && text.includes(`visibility ×${a.mods.visibility}`), `${tag} modifiers missing`);
    assert.ok(text.includes(`from ${a.suddenDeath.start} s`) && text.includes(`${a.suddenDeath.minRadius} m radius`), `${tag} sudden death missing`);
    const drops = a.events.filter((e) => e.kind === 'supply_drop');
    assert.match(text, new RegExp(`\\b${drops.length} supply drops?\\b`), `${tag} supply drop count missing`);
    const eventsLine = a.notes.find((l) => l.startsWith('Events:'))!;
    // The map line legitimately prints the arena centre; nothing else may carry coordinates.
    const body = a.notes.filter((l) => !l.startsWith('Arena ')).join('\n');
    // The supply-drop sentence carries one number only (the count); the forecast uses m:ss
    // clock times and whole seconds, so no drop time (one decimal) can appear anywhere in it.
    assert.equal(eventsLine.split('). ')[0].replace(/\D/g, ''), String(drops.length), `${tag} drop sentence carries extra numbers`);
    assert.ok(!/\d\.\d/.test(eventsLine), `${tag} events line carries a precise time`);
    for (const e of drops) assert.ok(!body.includes(`${e.x}, ${e.y}`), `${tag} leaks a drop position`);
    const labels: Record<string, string> = { blackout: 'Blackout', storm: 'storm', slick: 'Slick', overdrive: 'Overdrive', hazard_surge: 'Hazard surge' };
    for (const e of a.events) if (e.kind !== 'supply_drop') assert.ok(eventsLine.includes(labels[e.kind]), `${tag} ${e.kind} not announced`);
    // Every hazard kind on the floor is explained, with its count.
    const names: Record<HazardKind, string> = {
      pit: 'Pit', flame_vent: 'Flame vent', crusher: 'Crusher', saw_slot: 'Saw slot', shock_plate: 'Shock plate',
      turntable: 'Turntable', conveyor: 'Conveyor belt', oil_patch: 'Oil patch', magnet: 'Floor magnet',
      repair_pad: 'Repair pad', spike_wall: 'Spike wall',
    };
    for (const kind of new Set(a.hazards.map((h) => h.kind))) {
      const n = a.hazards.filter((h) => h.kind === kind).length;
      assert.ok(a.notes.some((l) => l.startsWith(names[kind]) && l.includes(`×${n} `)), `${tag} ${kind} ×${n} not described`);
    }
  });
});

test('venues play differently: each has its signature pieces', () => {
  const stats = new Map<string, { obstacles: number; hazards: number; kinds: Map<string, number>; free: number; n: number }>();
  forEachArena((a) => {
    let s = stats.get(a.theme);
    if (!s) stats.set(a.theme, (s = { obstacles: 0, hazards: 0, kinds: new Map(), free: 0, n: 0 }));
    s.n++;
    s.obstacles += a.obstacles.length;
    s.hazards += a.hazards.length;
    for (const k of new Set([...a.hazards.map((h) => h.kind as string), ...a.obstacles.map((o) => o.kind as string)])) {
      s.kinds.set(k, (s.kinds.get(k) ?? 0) + 1);
    }
  });
  /** Share of a venue's arenas that contain the piece kind. */
  const share = (theme: string, kind: string): number => (stats.get(theme)!.kinds.get(kind) ?? 0) / stats.get(theme)!.n;
  const signature: Record<string, string[]> = {
    foundry: ['flame_vent', 'crusher'],
    scrapyard: ['magnet', 'saw_slot', 'spike_wall', 'block'],
    refinery: ['oil_patch', 'pit', 'flame_vent'],
    assembly_line: ['conveyor', 'turntable', 'crusher'],
    power_station: ['shock_plate', 'pillar'],
    colosseum: ['pit', 'repair_pad'],
    docks: ['pit', 'bumper'],
    warehouse: ['barrier'],
  };
  for (const [theme, kinds] of Object.entries(signature)) {
    for (const k of kinds) assert.ok(share(theme, k) >= 0.9, `${theme}: only ${(share(theme, k) * 100).toFixed(0)}% of arenas have ${k}`);
  }
  const avg = (theme: string, f: 'obstacles' | 'hazards'): number => stats.get(theme)![f] / stats.get(theme)!.n;
  assert.ok(avg('warehouse', 'obstacles') > avg('colosseum', 'obstacles') * 2.5, 'warehouse should have far more cover than the colosseum');
  assert.ok(avg('scrapyard', 'obstacles') > avg('foundry', 'obstacles') * 1.4, 'scrapyard should have denser cover than the foundry');
  assert.ok(avg('warehouse', 'hazards') < avg('foundry', 'hazards'), 'warehouse should have fewer hazards than the foundry');
  // Colosseum: the repair pad sits on the centre spot inside a ring of pits.
  forEachArena((a, tag) => {
    const pad = a.hazards.find((h) => h.kind === 'repair_pad')!;
    assert.ok(Math.hypot(pad.shape.x - a.width / 2, pad.shape.y - a.height / 2) < 0.5, `${tag} repair pad off-centre`);
    assert.ok(a.hazards.filter((h) => h.kind === 'pit').length >= 4, `${tag} pit ring too thin`);
  }, ['colosseum']);
  // Docks: pits are open water along the walls.
  forEachArena((a, tag) => {
    for (const h of a.hazards.filter((q) => q.kind === 'pit')) {
      const e = extent(h.shape);
      assert.ok(Math.min(e.x0, e.y0, a.width - e.x1, a.height - e.y1) < 1e-6, `${tag} ${h.id} is not at the edge`);
    }
  }, ['docks']);
  // Grip and visibility bands separate the venues too.
  forEachArena((a, tag) => assert.ok(a.mods.grip <= 0.8, `${tag} docks should be slippery`), ['docks']);
  forEachArena((a, tag) => assert.ok(a.mods.visibility <= 0.7, `${tag} warehouse should be dim`), ['warehouse']);
});

test('later rounds are somewhat more dangerous, on the same floor plan', () => {
  let more = 0;
  let total = 0;
  let h1 = 0;
  let h6 = 0;
  for (const v of VENUES) {
    for (const seed of SEEDS) {
      const a1 = arenaFor(v.key, seed, 1);
      const a6 = arenaFor(v.key, seed, 6);
      const tag = `[${v.key} seed ${seed}]`;
      assert.deepStrictEqual(a6.spawns, a1.spawns, `${tag} spawns move between rounds`);
      assert.deepStrictEqual(a6.obstacles, a1.obstacles, `${tag} obstacles change between rounds`);
      assert.ok(a6.hazards.length >= a1.hazards.length, `${tag} fewer hazards in round 6`);
      assert.ok(a6.hazards.length <= a1.hazards.length + 4, `${tag} round 6 adds ${a6.hazards.length - a1.hazards.length} hazards`);
      // Every round-1 hazard is still there, in the same place.
      for (const h of a1.hazards) {
        assert.ok(a6.hazards.some((q) => q.kind === h.kind && q.shape.x === h.shape.x && q.shape.y === h.shape.y), `${tag} ${h.id} vanished`);
      }
      for (const kind of new Set(a1.hazards.map((h) => h.kind))) {
        const p1 = a1.hazards.find((h) => h.kind === kind)!;
        const p6 = a6.hazards.find((h) => h.kind === kind)!;
        if ((p1.period ?? 0) > 0) assert.ok(p6.period! < p1.period!, `${tag} ${kind} cycle not shorter in round 6`);
      }
      assert.ok(a6.suddenDeath.start <= a1.suddenDeath.start && a6.suddenDeath.dps >= a1.suddenDeath.dps, `${tag} sudden death`);
      total++;
      if (a6.hazards.length > a1.hazards.length) more++;
      h1 += a1.hazards.length;
      h6 += a6.hazards.length;
    }
  }
  assert.ok(more / total >= 0.6, `only ${more}/${total} arenas gain hazards in round 6`);
  assert.ok(h6 / h1 > 1.03 && h6 / h1 < 1.45, `round 6 has ${(h6 / h1).toFixed(2)}× the hazards of round 1`);
  // Rounds 1–3 are identical; round 4 sits between.
  const r1 = arenaFor('foundry', 7, 1);
  assert.deepStrictEqual(generateArena({ theme: 'foundry', seed: 7, entrants: 6, round: 3 }), r1);
  const r4 = generateArena({ theme: 'foundry', seed: 7, entrants: 6, round: 4 });
  assert.ok(r4.hazards.length >= r1.hazards.length && r4.hazards.length <= arenaFor('foundry', 7, 6).hazards.length);
});

test('other entrant counts still get legal, connected spawns', () => {
  for (const v of VENUES) {
    for (const entrants of [1, 2, 3, 4, 5, 7, 8]) {
      for (const seed of [3, 11]) {
        const a = generateArena({ theme: v.key, seed, entrants, round: 2 });
        const tag = `[${v.key} seed ${seed} entrants ${entrants}]`;
        assert.equal(a.spawns.length, entrants, tag);
        for (const s of a.spawns) {
          assert.ok(within(Math.min(s.x, s.y, a.width - s.x, a.height - s.y), 3, 4), `${tag} spawn wall distance`);
          for (const item of [...a.obstacles, ...a.hazards]) assert.ok(distTo(item.shape, s.x, s.y) >= 3.5 - EPS, `${tag} ${item.id} too close to a spawn`);
        }
        let apart = Infinity;
        for (let i = 0; i < entrants; i++) for (let j = i + 1; j < entrants; j++) apart = Math.min(apart, Math.hypot(a.spawns[i].x - a.spawns[j].x, a.spawns[i].y - a.spawns[j].y));
        assert.ok(apart >= (entrants <= 6 ? 9 : 7.5), `${tag} spawns ${apart.toFixed(2)} m apart`);
        assert.ok(spawnsConnected(a, solidsOf(a), 2.2), `${tag} spawns not connected`);
      }
    }
  }
});
