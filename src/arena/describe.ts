// Human-readable arena briefing. Everything here is derived from the ArenaDef alone, and only
// public information is given away: supply drops are counted but not located or timed, and
// global events are announced by kind with an approximate time.
import type { ArenaDef, ArenaEventKind, HazardDef, HazardKind, ObstacleDef, ObstacleKind, Shape } from '../shared/types';
import { Field, rayHit, sdf } from './geometry';
import { findVenue } from './venues';

const SECTORS = ['NW', 'N', 'NE', 'W', 'centre', 'E', 'SW', 'S', 'SE'];

/** Compass sector of a point on a 3 × 3 grid over the arena (north = top of the map). */
export function sectorOf(arena: { width: number; height: number }, x: number, y: number): string {
  const col = x < arena.width / 3 ? 'W' : x > (arena.width * 2) / 3 ? 'E' : '';
  const row = y < arena.height / 3 ? 'N' : y > (arena.height * 2) / 3 ? 'S' : '';
  return row + col || 'centre';
}

function num(v: number): string {
  return String(Math.round(v * 10) / 10 + 0);
}

function span(values: number[]): string {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return num(lo) === num(hi) ? num(lo) : `${num(lo)}–${num(hi)}`;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return n === 1 ? one : many;
}

/** "NW, centre ×2, SE" */
function where(arena: ArenaDef, shapes: Shape[]): string {
  const count = new Map<string, number>();
  for (const s of shapes) {
    const k = sectorOf(arena, s.x, s.y);
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  return SECTORS.filter((k) => count.has(k)).map((k) => (count.get(k)! > 1 ? `${k} ×${count.get(k)}` : k)).join(', ');
}

function clock(t: number): string {
  const s = Math.round(t / 5) * 5;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Long and short side of a box, or diameter twice for a circle. */
function dims(s: Shape): [number, number] {
  return s.type === 'circle' ? [s.r * 2, s.r * 2] : [Math.max(s.w, s.h), Math.min(s.w, s.h)];
}

function nearestWall(arena: ArenaDef, s: Shape): string {
  const d: [number, string][] = [[s.y, 'N'], [arena.height - s.y, 'S'], [s.x, 'W'], [arena.width - s.x, 'E']];
  d.sort((a, b) => a[0] - b[0]);
  return d[0][1];
}

function compass(dir: number): string {
  const names = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
  const i = ((Math.round(dir / (Math.PI / 4)) % 8) + 8) % 8;
  return names[i];
}

function tally(labels: string[]): string {
  const count = new Map<string, number>();
  for (const l of labels) count.set(l, (count.get(l) ?? 0) + 1);
  return [...count.entries()].map(([l, n]) => `${n} ${l}`).join(', ');
}

/** Share of the floor not covered by obstacles or pits (0..1), by sampling. */
export function freeFloorFraction(arena: ArenaDef): number {
  const solids: Shape[] = [...arena.obstacles.map((o) => o.shape), ...arena.hazards.filter((h) => h.kind === 'pit').map((h) => h.shape)];
  const f = new Field(arena.width, arena.height, 0.25, 0.5).stampAll(solids);
  let free = 0;
  for (let i = 0; i < f.d.length; i++) if (f.d[i] > 0) free++;
  return free / f.d.length;
}

/** Median unobstructed line of sight (m) over a lattice of floor points and 12 directions. */
export function medianSightLine(arena: ArenaDef): number {
  const obs = arena.obstacles.map((o) => o.shape);
  const lens: number[] = [];
  for (let y = 1; y < arena.height; y += 2) {
    for (let x = 1; x < arena.width; x += 2) {
      if (obs.some((s) => sdf(s, x, y) <= 0)) continue;
      for (let k = 0; k < 12; k++) {
        const a = (k + 0.5) * (Math.PI / 6);
        const dx = Math.cos(a);
        const dy = Math.sin(a);
        let t = Math.min(dx > 0 ? (arena.width - x) / dx : -x / dx, dy > 0 ? (arena.height - y) / dy : -y / dy);
        for (const s of obs) t = Math.min(t, rayHit(s, x, y, dx, dy));
        lens.push(t);
      }
    }
  }
  if (!lens.length) return 0;
  lens.sort((p, q) => p - q);
  return lens[Math.floor(lens.length / 2)];
}

const OBSTACLE_NAMES: Record<ObstacleKind, [string, string]> = {
  pillar: ['pillar', 'pillars'],
  block: ['block', 'blocks'],
  barrier: ['barrier', 'barriers'],
  bumper: ['bumper', 'bumpers'],
};

function describeObstacles(arena: ArenaDef): string {
  const obs = arena.obstacles;
  if (!obs.length) return 'Cover: none — the floor is completely open.';
  const parts: string[] = [];
  for (const kind of ['block', 'barrier', 'pillar', 'bumper'] as ObstacleKind[]) {
    const group: ObstacleDef[] = obs.filter((o) => o.kind === kind);
    if (!group.length) continue;
    const shapes = group.map((o) => o.shape);
    const name = `${group.length} ${plural(group.length, ...OBSTACLE_NAMES[kind])}`;
    let size: string;
    if (kind === 'pillar' || kind === 'bumper') size = `r ${span(shapes.map((s) => dims(s)[0] / 2))} m`;
    else if (kind === 'barrier') size = `${span(shapes.map((s) => dims(s)[0]))} m long`;
    else size = `${span(shapes.flatMap((s) => dims(s)))} m across`;
    const extra = kind === 'bumper' ? `, kick bots away with ${span(group.map((o) => o.kick ?? 0))} N·s` : '';
    parts.push(`${name} (${size}${extra}) at ${where(arena, shapes)}`);
  }
  return `Cover: ${obs.length} solid ${plural(obs.length, 'obstacle')} — ${parts.join('; ')}.`;
}

function cycle(h: HazardDef, active: string): string {
  const period = h.period ?? 0;
  const on = period * (h.duty ?? 0);
  return `cycle ${num(period)} s — ${num(h.warn ?? 0)} s warning, then ${active.replace('#', num(on))}`;
}

function dmgOf(h: HazardDef): number {
  let sum = 0;
  for (const v of Object.values(h.dmg ?? {})) sum += v ?? 0;
  return sum;
}

function describeHazards(arena: ArenaDef): string[] {
  const lines: string[] = [];
  const of = (kind: HazardKind): HazardDef[] => arena.hazards.filter((h) => h.kind === kind);
  const head = (label: string, group: HazardDef[], size: string, place?: string): string =>
    `${label} ×${group.length} (${size}) ${place ?? `at ${where(arena, group.map((h) => h.shape))}`}`;
  const stagger = (group: HazardDef[]): string =>
    group.length > 1 && new Set(group.map((h) => h.phase ?? 0)).size > 1 ? ' They fire out of step with each other.' : '';
  let g: HazardDef[];

  if ((g = of('pit')).length) {
    const round = g.filter((h) => h.shape.type === 'circle');
    const boxes = g.filter((h) => h.shape.type === 'box');
    const bits: string[] = [];
    if (round.length) bits.push(`${round.length} round, r ${span(round.map((h) => dims(h.shape)[0] / 2))} m`);
    if (boxes.length) {
      const edge = boxes.filter((h) => {
        const s = h.shape;
        return s.type === 'box' && Math.min(s.x - s.w / 2, s.y - s.h / 2, arena.width - s.x - s.w / 2, arena.height - s.y - s.h / 2) < 0.05;
      });
      bits.push(`${boxes.length} rectangular, ${span(boxes.map((h) => dims(h.shape)[0]))} × ${span(boxes.map((h) => dims(h.shape)[1]))} m${edge.length ? ` (${edge.length === boxes.length ? 'all' : edge.length} cut into the floor along the ${[...new Set(edge.map((h) => nearestWall(arena, h.shape)))].join('/')} ${plural(new Set(edge.map((h) => nearestWall(arena, h.shape))).size, 'wall')})` : ''}`);
    }
    lines.push(`${head('Pits', g, bits.join('; '))}: falling in is instant elimination.`);
  }
  if ((g = of('flame_vent')).length) {
    lines.push(`${head('Flame vents', g, `r ${span(g.map((h) => dims(h.shape)[0] / 2))} m`)}: ${cycle(g[0], '# s of flame')}; ${num(dmgOf(g[0]))} thermal dmg/s plus ${num(g[0].power ?? 0)} heat/s while in the jet.${stagger(g)}`);
  }
  if ((g = of('crusher')).length) {
    lines.push(`${head('Crushers', g, `${span(g.map((h) => dims(h.shape)[0]))} m square`)}: ${cycle(g[0], `one slam of ${num(dmgOf(g[0]))} kinetic dmg to TOP armour`)}.${stagger(g)}`);
  }
  if ((g = of('saw_slot')).length) {
    lines.push(`${head('Saw slots', g, `${span(g.map((h) => dims(h.shape)[0]))} × ${span(g.map((h) => dims(h.shape)[1]))} m`)}: ${cycle(g[0], 'blades up for # s')}; ${num(dmgOf(g[0]))} pierce dmg/s to BOTTOM armour.${stagger(g)}`);
  }
  if ((g = of('shock_plate')).length) {
    lines.push(`${head('Shock plates', g, `${span(g.map((h) => dims(h.shape)[0]))} m square`)}: ${cycle(g[0], 'live for # s')}; ${num(dmgOf(g[0]))} electric dmg/s and drains ${num(g[0].power ?? 0)} energy/s.${stagger(g)}`);
  }
  if ((g = of('turntable')).length) {
    const sense = tally(g.map((h) => ((h.dir ?? 0) >= 0 ? 'clockwise' : 'counter-clockwise')));
    lines.push(`${head('Turntables', g, `r ${span(g.map((h) => dims(h.shape)[0] / 2))} m`)}: always on, spin bots standing on them at ${span(g.map((h) => Math.abs(h.dir ?? 0)))} rad/s (${sense}, as seen on the map).`);
  }
  if ((g = of('conveyor')).length) {
    const flow = tally(g.map((h) => `push ${compass(h.dir ?? 0)}`));
    lines.push(`${head('Conveyor belts', g, `${span(g.map((h) => dims(h.shape)[0]))} × ${span(g.map((h) => dims(h.shape)[1]))} m`)}: always on, carry bots along at ${span(g.map((h) => h.power ?? 0))} m/s (${flow}).`);
  }
  if ((g = of('oil_patch')).length) {
    lines.push(`${head('Oil patches', g, `r ${span(g.map((h) => dims(h.shape)[0] / 2))} m`)}: permanent, grip −${num((g[0].power ?? 0) * 100)}% while on them.`);
  }
  if ((g = of('magnet')).length) {
    lines.push(`${head('Floor magnets', g, `r ${span(g.map((h) => dims(h.shape)[0] / 2))} m`)}: always on, slow bots inside by up to ${num((g[0].power ?? 0) * 100)}% (heavy bots suffer most).`);
  }
  if ((g = of('repair_pad')).length) {
    lines.push(`${head(plural(g.length, 'Repair pad'), g, `r ${span(g.map((h) => dims(h.shape)[0] / 2))} m`)}: heals ${num(g[0].power ?? 0)} hull HP/s while a bot sits still on it.`);
  }
  if ((g = of('spike_wall')).length) {
    const walls = tally(g.map((h) => `on the ${nearestWall(arena, h.shape)} wall`));
    lines.push(`${head('Spike walls', g, `strips ${span(g.map((h) => dims(h.shape)[0]))} m long`, `— ${walls}`)}: ${num(dmgOf(g[0]))} pierce dmg/s to anything touching them.`);
  }
  return lines;
}

const EVENT_TEXT: Record<Exclude<ArenaEventKind, 'supply_drop'>, [string, string]> = {
  blackout: ['Blackout', 'sensor ranges collapse'],
  storm: ['Electrical storm', 'controller latency rises'],
  slick: ['Slick', 'grip drops across the whole floor'],
  overdrive: ['Overdrive', 'weapon cooldowns shorten'],
  hazard_surge: ['Hazard surge', 'periodic hazards run double-time'],
};

function describeEvents(arena: ArenaDef): string {
  const drops = arena.events.filter((e) => e.kind === 'supply_drop').length;
  const parts: string[] = [];
  parts.push(
    drops
      ? `${drops} supply ${plural(drops, 'drop')} will land during the battle (times and places unannounced; the first bot to touch a crate takes it)`
      : 'no supply drops',
  );
  const globals = arena.events.filter((e) => e.kind !== 'supply_drop').sort((a, b) => a.t - b.t);
  if (!globals.length) parts.push('No arena-wide events are forecast');
  for (const e of globals) {
    const [label, effect] = EVENT_TEXT[e.kind as Exclude<ArenaEventKind, 'supply_drop'>];
    parts.push(`${label} forecast around ${clock(e.t)} for roughly ${Math.round((e.dur ?? 10) / 5) * 5} s (${effect})`);
  }
  return `Events: ${parts.join('. ')}.`;
}

function gripWord(g: number): string {
  if (g >= 1.03) return 'extra traction';
  if (g >= 0.97) return 'normal';
  if (g >= 0.85) return 'a little loose';
  return 'slippery — pushing and braking suffer';
}

function visWord(v: number): string {
  if (v >= 0.98) return 'clear';
  if (v >= 0.8) return 'hazy — sensor ranges slightly shorter';
  return 'dim — sensor ranges noticeably shorter';
}

/**
 * Short briefing lines for the team principals: size, floor, spawns, cover, every hazard with
 * what it does and its timing, the public event forecast, and the sudden-death schedule.
 */
export function describeArena(arena: ArenaDef): string[] {
  const venue = findVenue(arena.theme);
  const { width: W, height: H } = arena;
  const lines: string[] = [];

  const title = venue && !arena.name.startsWith(venue.name) ? `${arena.name} (${venue.name})` : arena.name;
  lines.push(venue ? `${title}: ${venue.blurb}` : title);
  lines.push(`Arena ${num(W)} × ${num(H)} m, walled on all sides. Map: (0,0) is the NW corner, x runs east, y runs south; centre at (${num(W / 2)}, ${num(H / 2)}).`);

  const sight = medianSightLine(arena);
  const sightWord = sight >= 12 ? 'long' : sight >= 8.5 ? 'medium' : 'short';
  lines.push(
    `Floor: grip ×${arena.mods.grip} (${gripWord(arena.mods.grip)}), visibility ×${arena.mods.visibility} (${visWord(arena.mods.visibility)}). ` +
      `${Math.round(freeFloorFraction(arena) * 100)}% of the floor is open; sight lines are ${sightWord} (a typical clear line runs ${num(sight)} m).`,
  );

  if (arena.spawns.length) {
    const sp = arena.spawns;
    const wall = sp.map((s) => Math.min(s.x, s.y, W - s.x, H - s.y));
    let apart = Infinity;
    for (let i = 0; i < sp.length; i++) for (let j = i + 1; j < sp.length; j++) apart = Math.min(apart, Math.hypot(sp[i].x - sp[j].x, sp[i].y - sp[j].y));
    let clear = Infinity;
    for (const s of sp) {
      for (const o of arena.obstacles) clear = Math.min(clear, sdf(o.shape, s.x, s.y));
      for (const h of arena.hazards) clear = Math.min(clear, sdf(h.shape, s.x, s.y));
    }
    const sectors = where(arena, sp.map((s) => ({ type: 'circle', x: s.x, y: s.y, r: 0 })));
    lines.push(
      `Spawns: ${sp.length} around the perimeter (${sectors}), ${span(wall)} m from the walls, facing the centre` +
        (sp.length > 1 ? `; the closest pair starts ${num(apart)} m apart` : '') +
        (Number.isFinite(clear) ? `. Nothing solid or hazardous within ${num(Math.floor(clear * 10) / 10)} m of any spawn.` : '.'),
    );
  }

  lines.push(describeObstacles(arena));
  const hz = describeHazards(arena);
  if (hz.length) lines.push(...hz);
  else lines.push('Hazards: none.');
  lines.push(describeEvents(arena));

  const sd = arena.suddenDeath;
  const inZone = (s: Shape): boolean => sdf(s, W / 2, H / 2) < sd.minRadius;
  const inside = [
    ...arena.hazards.filter((h) => inZone(h.shape)).map((h) => h.kind.replace('_', ' ')),
    ...arena.obstacles.filter((o) => inZone(o.shape)).map((o) => o.kind),
  ];
  lines.push(
    `Sudden death: from ${num(sd.start)} s the safe zone shrinks onto the arena centre, down to a ${num(sd.minRadius)} m radius by ${num(sd.end)} s; ` +
      `outside it bots take escalating damage (from ${num(sd.dps)}/s). The final circle ${inside.length ? `contains: ${tally(inside)}` : 'is clear floor'}. Hard time limit ${num(arena.timeLimit)} s.`,
  );
  return lines;
}
