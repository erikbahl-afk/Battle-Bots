// The bot brain. Each controller tick it picks the first tactic rule that applies and queues the
// resulting intent behind the controller's latency; every physics step it turns the active intent
// into throttle / turn / strafe. It also runs truces and module triggers.
import type { ManeuverCmd, Shape, TeamId } from '../../shared/types';
import { Bot, SIDE_ANGLE, perfOf, wrapAngle } from '../bot';
import type { Intent, ModuleState } from '../bot';
import { C } from '../constants';
import type { Sim } from '../sim';
import { compile, parseExpr } from './expr';
import type { Compiled, ExprHost } from './expr';
import { MOVES_NEED_TARGET, isTeam, isVar } from './lang';
import type { CostCircle, PathOpts } from './nav';

type Side = 'front' | 'rear' | 'left' | 'right';
interface Pt { x: number; y: number }

interface Prog {
  rules: { cond: Compiled; cmd: ManeuverCmd; label: string }[];
  triggers: { partId: string; cond: Compiled }[];
  face: Side;
  reach: number;
  ctx: Ctx;
}
const PROG = new WeakMap<Bot, Prog>();

const DANGER = new Set(['pit', 'flame_vent', 'crusher', 'saw_slot', 'shock_plate', 'spike_wall']);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function sdf(s: Shape, x: number, y: number): number {
  if (s.type === 'circle') return Math.hypot(x - s.x, y - s.y) - s.r;
  const a = s.angle ?? 0;
  const dx = x - s.x;
  const dy = y - s.y;
  const lx = Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) - s.w / 2;
  const ly = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) - s.h / 2;
  if (lx > 0 || ly > 0) return Math.hypot(Math.max(lx, 0), Math.max(ly, 0));
  return Math.max(lx, ly);
}

// ───────────────────────── evaluation context ─────────────────────────
class Ctx implements ExprHost {
  ruleTarget = -1;
  foes: Bot[] = [];
  private farT = -9;
  private farP: Pt = { x: 0, y: 0 };

  constructor(public sim: Sim, public b: Bot) {}

  refresh() {
    const { sim, b } = this;
    this.foes = sim.bots.filter((o) => sim.hostile(b, o) && sim.canTarget(b, o));
  }

  botOf(team: string): Bot | null { return this.sim.bots.find((o) => o.team === team) ?? null; }
  knownHull(o: Bot): number { return this.sim.senseLevel(this.b, o) >= 2 ? o.hullFrac : 1; }
  facingMe(o: Bot): boolean {
    return Math.abs(wrapAngle(Math.atan2(this.b.y - o.y, this.b.x - o.x) - o.angle)) < 0.8;
  }
  behind(o: Bot): boolean {
    return Math.abs(wrapAngle(Math.atan2(this.b.y - o.y, this.b.x - o.x) - o.angle)) > 2.2;
  }
  helpless(o: Bot): boolean { return o.has('stun') || o.has('flipped') || o.has('lifted'); }
  fighting(o: Bot): boolean { return this.sim.t - o.lastFoughtT < 2 && o.lastFoughtWith !== this.b.idx; }
  nearestDist(): number {
    let d = Infinity;
    for (const o of this.foes) d = Math.min(d, this.sim.dist(this.b, o));
    return d;
  }
  /** Nearest pit / damaging hazard to a point. */
  hazardNear(x: number, y: number, pitsOnly: boolean): { d: number; x: number; y: number } | null {
    let best: { d: number; x: number; y: number } | null = null;
    for (const h of this.sim.arena.hazards) {
      if (pitsOnly ? h.kind !== 'pit' : !DANGER.has(h.kind)) continue;
      const d = sdf(h.shape, x, y);
      if (!best || d < best.d) best = { d, x: h.shape.x, y: h.shape.y };
    }
    return best;
  }

  private best(list: Bot[], score: (o: Bot) => number): Bot | null {
    let best: Bot | null = null;
    let bs = Infinity;
    for (const o of list) {
      // mild stickiness to the current target stops two near-equal candidates from flip-flopping
      const s = score(o) - (o.idx === this.b.intent.target ? 1e-6 : 0);
      if (s < bs) { bs = s; best = o; }
    }
    return best;
  }
  private sticky(o: Bot): number { return o.idx === this.b.intent.target ? 0.85 : 1; }

  /** Resolve a target selector. `attack` = must be attackable (hostile). */
  sel(name: string, attack: boolean): Bot | null {
    const { sim, b, foes } = this;
    const dist = (o: Bot) => sim.dist(b, o) * this.sticky(o);
    switch (name) {
      case 'nearest': return this.best(foes, dist);
      case 'farthest': return this.best(foes, (o) => -sim.dist(b, o));
      case 'weakest': return this.best(foes, (o) => this.knownHull(o) * this.sticky(o) * 1000 + sim.dist(b, o));
      case 'strongest': return this.best(foes, (o) => -this.knownHull(o) * 1000 + sim.dist(b, o));
      case 'prey': return this.best(foes.filter((o) => sim.dist(b, o) < 12), (o) => this.knownHull(o) * this.sticky(o) * 1000 + sim.dist(b, o));
      case 'leader': return this.best(foes, (o) => (o.rank > 0 ? o.rank : 99) * 1000 + sim.dist(b, o));
      case 'attacker': {
        const a = b.lastHitBy >= 0 && sim.t - b.lastHitT < 5 ? sim.bots[b.lastHitBy] : null;
        return a && foes.includes(a) ? a : null;
      }
      case 'threat': return this.best(foes.filter((o) => this.facingMe(o)), dist);
      case 'isolated': return this.best(foes, (o) => {
        let m = Infinity;
        for (const x of sim.bots) if (x !== o && x !== b && x.alive) m = Math.min(m, sim.dist(o, x));
        return -(m === Infinity ? 0 : m);
      });
      case 'engaged': return this.best(foes.filter((o) => this.fighting(o)), dist);
      case 'exposed': return this.best(foes.filter((o) => this.behind(o)), dist);
      case 'helpless': return this.best(foes.filter((o) => this.helpless(o)), dist);
      case 'edge': return this.best(foes.filter((o) => this.hazardNear(o.x, o.y, false) !== null), (o) => this.hazardNear(o.x, o.y, false)!.d);
      case 'heaviest': return this.best(foes, (o) => -o.mass);
      case 'lightest': return this.best(foes, (o) => o.mass);
      case 'ally': {
        let best: Bot | null = null;
        for (const o of sim.bots) {
          if (o === b || !o.alive || !b.truce.get(o.team)?.active) continue;
          if (!best || sim.dist(b, o) < sim.dist(b, best)) best = o;
        }
        return best;
      }
      case 'target': {
        const t = this.ruleTarget >= 0 ? sim.bots[this.ruleTarget] : null;
        return t && t.alive ? t : null;
      }
      default: {
        const team = name.startsWith('team:') ? name.slice(5) : name;
        const o = this.botOf(team);
        if (!o || o === b || !o.alive) return null;
        if (attack) return foes.includes(o) ? o : null;
        return sim.canTarget(b, o) ? o : null;
      }
    }
  }

  /** The reachable spot farthest from every hostile (cached for a second). */
  far(): Pt {
    const { sim, b } = this;
    if (sim.t - this.farT < 1) return this.farP;
    this.farT = sim.t;
    const o = pathOpts(sim, b);
    const w = sim.arena.width;
    const h = sim.arena.height;
    let best = { x: b.x, y: b.y };
    let bs = -Infinity;
    for (let i = 0; i < 9; i++) {
      for (let j = 0; j < 7; j++) {
        const x = 1.5 + ((w - 3) * i) / 8;
        const y = 1.5 + ((h - 3) * j) / 6;
        if (!sim.nav.free(x, y, o)) continue;
        if (sim.ringR !== Infinity && Math.hypot(x - sim.cx, y - sim.cy) > sim.ringR - 2) continue;
        let m = 40;
        for (const f of this.foes) m = Math.min(m, Math.hypot(f.x - x, f.y - y));
        const s = m - 0.2 * Math.hypot(b.x - x, b.y - y) - sim.nav.cost(sim.nav.idx(x, y), o);
        if (s > bs) { bs = s; best = { x, y }; }
      }
    }
    this.farP = best;
    return best;
  }

  /** Resolve a location. `ref` is the bot that pit/hazard/wall are measured from (the shove target, else me). */
  loc(name: string, ref: Bot = this.b): Pt | null {
    const { sim, b } = this;
    const w = sim.arena.width;
    const h = sim.arena.height;
    switch (name) {
      case 'center': return { x: sim.cx, y: sim.cy };
      case 'repair': {
        let best: Pt | null = null;
        for (const hz of sim.arena.hazards) {
          if (hz.kind !== 'repair_pad') continue;
          if (!best || Math.hypot(hz.shape.x - b.x, hz.shape.y - b.y) < Math.hypot(best.x - b.x, best.y - b.y)) best = { x: hz.shape.x, y: hz.shape.y };
        }
        return best ?? { x: sim.cx, y: sim.cy };
      }
      case 'crate': {
        let best: Pt | null = null;
        for (const c of sim.crates) if (!best || Math.hypot(c.x - b.x, c.y - b.y) < Math.hypot(best.x - b.x, best.y - b.y)) best = { x: c.x, y: c.y };
        return best;
      }
      case 'cover': {
        const foe = this.sel('nearest', true);
        if (!foe) return this.far();
        const o = pathOpts(sim, b);
        let best: Pt | null = null;
        let bd = Infinity;
        for (const ob of sim.arena.obstacles) {
          const s = ob.shape;
          const r = s.type === 'circle' ? s.r : Math.hypot(s.w, s.h) / 2;
          const dx = s.x - foe.x;
          const dy = s.y - foe.y;
          const l = Math.hypot(dx, dy) || 1;
          const p = sim.nav.nearestFree(s.x + (dx / l) * (r + b.radius + 0.7), s.y + (dy / l) * (r + b.radius + 0.7), o);
          if (!sim.rayStatic(foe.x, foe.y, p.x, p.y)) continue;
          const d = Math.hypot(p.x - b.x, p.y - b.y);
          if (d < bd) { bd = d; best = p; }
        }
        return best ?? this.far();
      }
      case 'far': return this.far();
      case 'pit': { const hz = this.hazardNear(ref.x, ref.y, true); return hz ? { x: hz.x, y: hz.y } : null; }
      case 'hazard': { const hz = this.hazardNear(ref.x, ref.y, false); return hz ? { x: hz.x, y: hz.y } : null; }
      case 'wall': {
        const d = [ref.x, w - ref.x, ref.y, h - ref.y];
        const k = d.indexOf(Math.min(...d));
        return k === 0 ? { x: 0, y: ref.y } : k === 1 ? { x: w, y: ref.y } : k === 2 ? { x: ref.x, y: 0 } : { x: ref.x, y: h };
      }
      case 'corner': return { x: ref.x < w / 2 ? 0.8 : w - 0.8, y: ref.y < h / 2 ? 0.8 : h - 0.8 };
      case 'spawn': { const sp = sim.arena.spawns[b.idx % sim.arena.spawns.length]; return { x: sp.x, y: sp.y }; }
      case 'ally': { const a = this.sel('ally', false); return a ? { x: a.x, y: a.y } : null; }
      default: {
        if (name.startsWith('ally:')) {
          const a = this.botOf(name.slice(5));
          return a && a.alive && a !== b ? { x: a.x, y: a.y } : null;
        }
        return null;
      }
    }
  }

  v(name: string): number {
    const { sim, b } = this;
    switch (name) {
      case 'time': return sim.t;
      case 'time_left': return Math.max(0, sim.arena.timeLimit - sim.t);
      case 'sd': return sim.sdActive ? 1 : 0;
      case 'ring': return sim.ringR === Infinity ? 9999 : sim.ringR;
      case 'ring_dist': return sim.ringR === Infinity ? 9999 : sim.ringR - Math.hypot(b.x - sim.cx, b.y - sim.cy);
      case 'alive': return sim.bots.filter((o) => o.alive).length;
      case 'enemies': return sim.bots.filter((o) => o.alive).length - 1;
      case 'hostiles': return sim.bots.filter((o) => sim.hostile(b, o)).length;
      case 'allies': return sim.bots.filter((o) => o !== b && o.alive && !sim.hostile(b, o)).length;
      case 'hull': return b.hullFrac;
      case 'energy': return b.d.energy > 0 ? b.energy / b.d.energy : 0;
      case 'heat': return b.heat / b.d.heatCap;
      case 'speed': return b.speed;
      case 'ammo': {
        let m = 1;
        for (const w of b.weapons) if (w.def.ammo !== undefined && !w.part.dead) m = Math.min(m, w.ammo / Math.max(1, Math.round(w.def.ammo * b.d.ammoMult)));
        return m;
      }
      case 'weapons': return b.weapons.length ? b.weapons.filter((w) => !w.part.dead).length / b.weapons.length : 0;
      case 'drive': return b.motor.dead ? 0 : perfOf(b.drive);
      case 'shield': {
        const m = b.mod('shield');
        return m ? Math.max(0, m.pool / m.def.p.hp) : b.tempShield > 0 ? 1 : 0;
      }
      case 'flipped': return b.has('flipped') ? 1 : 0;
      case 'stunned': return b.has('stun') ? 1 : 0;
      case 'rank': return b.rank;
      case 'hit': return b.dmgSince(sim.t - 3) / b.hull.maxHp;
      case 'threats': return this.foes.filter((o) => sim.dist(b, o) < 8).length;
      case 'holding': return b.weapons.some((w) => w.holding >= 0) ? 1 : 0;
      default: {
        if (name.startsWith('m.')) { const mv = b.mem[name.slice(2)]; return typeof mv === 'number' ? mv : 0; }
        if (name.startsWith('armor.')) {
          const ps = b.plates[name.slice(6) as 'front'];
          return ps && !ps.dead ? ps.hp / ps.maxHp : 0;
        }
        return 0;
      }
    }
  }

  f(name: string, args: (number | string)[]): number {
    const { sim, b } = this;
    const a0 = args[0];
    switch (name) {
      case 'min': return Math.min(Number(a0), Number(args[1]));
      case 'max': return Math.max(Number(a0), Number(args[1]));
      case 'abs': return Math.abs(Number(a0));
      case 'truce': return b.truce.get(a0 as TeamId)?.active ? 1 : 0;
      case 'alive': return this.botOf(String(a0))?.alive ? 1 : 0;
      case 'dmg_from': { const o = this.botOf(String(a0)); return o ? sim.dmg[o.idx][b.idx] / b.hull.maxHp : 0; }
      case 'dmg_to': { const o = this.botOf(String(a0)); return o ? sim.dmg[b.idx][o.idx] / o.hull.maxHp : 0; }
      case 'near': { const p = this.loc(String(a0)); return p ? Math.hypot(p.x - b.x, p.y - b.y) : 9999; }
      case 'count': return this.foes.filter((o) => sim.dist(b, o) <= Number(a0)).length;
      case 'ready': case 'spin': case 'ammo': {
        const w = b.weapons.find((x) => x.def.id === a0 && !x.part.dead);
        if (!w) return 0;
        if (name === 'spin') return w.spin;
        if (name === 'ammo') return w.def.ammo !== undefined ? w.ammo / Math.max(1, Math.round(w.def.ammo * b.d.ammoMult)) : 1;
        return w.cooldown <= 0 && w.ammo > 0 && (!w.def.spin || w.spin >= 0.8) ? 1 : 0;
      }
      default: break;
    }
    const o = typeof a0 === 'string' ? this.sel(a0, false) : null;
    if (name === 'has') return o ? 1 : 0;
    if (!o) {
      switch (name) {
        case 'dist': case 'hazard_dist': return 9999;
        case 'hull': return 1;
        case 'energy': return 0.5;
        case 'angle': return Math.PI;
        case 'rank': return 9;
        default: return 0;
      }
    }
    const lvl = sim.senseLevel(b, o);
    switch (name) {
      case 'dist': return sim.dist(b, o);
      case 'hull': return lvl >= 2 ? o.hullFrac : 1;
      case 'energy': return lvl >= 3 && o.d.energy > 0 ? o.energy / o.d.energy : 0.5;
      case 'heat': return lvl >= 3 ? o.heat / o.d.heatCap : 0;
      case 'speed': return o.speed;
      case 'mass': return o.mass;
      case 'angle': return Math.abs(wrapAngle(Math.atan2(o.y - b.y, o.x - b.x) - b.angle));
      case 'facing_me': return this.facingMe(o) ? 1 : 0;
      case 'behind': return this.behind(o) ? 1 : 0;
      case 'fighting': return this.fighting(o) ? 1 : 0;
      case 'targeting_me': return (lvl >= 3 ? o.intent.target === b.idx : this.facingMe(o) && sim.dist(b, o) < 10) ? 1 : 0;
      case 'helpless': return this.helpless(o) ? 1 : 0;
      case 'los': return sim.los(b, o) ? 1 : 0;
      case 'rank': return o.rank > 0 ? o.rank : 9;
      case 'hazard_dist': return this.hazardNear(o.x, o.y, false)?.d ?? 9999;
      default: return 0;
    }
  }
}

// ───────────────────────── setup ─────────────────────────
function compileSafe(src: string): Compiled {
  try { return compile(parseExpr(src), isVar); } catch { return () => 0; }
}

export function initBrain(sim: Sim, b: Bot) {
  const ctx = new Ctx(sim, b);
  const rules = (b.tactics.rules ?? []).slice(0, b.d.ct.maxRules).map((r, i) => ({ cond: compileSafe(r.if), cmd: r.do, label: r.label ?? `Rule ${i + 1}` }));
  const triggers = Object.entries(b.tactics.modules ?? {})
    .filter(([id]) => b.parts.some((p) => p.def.id === id))
    .map(([partId, src]) => ({ partId, cond: compileSafe(src) }));
  // which side leads: the most expensive weapon's mount (turrets and top mounts lead with the nose)
  let face: Side = 'front';
  let reach = 5;
  const byCost = [...b.weapons].sort((x, y) => y.def.cost - x.def.cost);
  if (byCost.length && byCost[0].facing !== 'top') face = byCost[0].facing as Side;
  const ranged = byCost.find((w) => w.def.proj || w.def.kind === 'beam' || w.def.kind === 'gun');
  if (ranged) reach = clamp(ranged.def.range * 0.6, 4, 12);
  PROG.set(b, { rules, triggers, face, reach, ctx });
  (b as any).trig = new Map<string, boolean>();
  for (const tr of b.tactics.truces ?? []) {
    if (!isTeam(tr.with) || tr.with === b.team || !sim.bots.some((o) => o.team === tr.with)) continue;
    b.truce.set(tr.with, { until: tr.until ? compileSafe(tr.until) : null, retaliate: tr.retaliate !== false, active: true, endedBy: null, endedT: -1 });
  }
  b.nextThink = sim.rng.range(0, Math.max(0.02, b.d.ct.tick));
  b.orbitDir = sim.rng.chance(0.5) ? 1 : -1;
}

function pathOpts(sim: Sim, b: Bot, circles?: CostCircle[]): PathOpts {
  const all: CostCircle[] = circles ? [...circles] : [];
  const detect = sim.detectRange(b);
  for (const z of sim.zones) {
    if (z.owner === b.idx && z.spec.kind !== 'fire') continue;
    const k = z.spec.kind;
    if (k === 'smoke' || k === 'repair') continue;
    if (b.d.dr.floorImmune && k !== 'fire') continue;
    if (k === 'mine' && Math.hypot(z.x - b.x, z.y - b.y) > detect) continue;
    all.push({ x: z.x, y: z.y, r: (k === 'mine' ? 1.2 : z.r) + b.radius * 0.6, cost: k === 'oil' || k === 'glue' ? 2.5 : 6 });
  }
  return {
    radius: b.radius,
    crossPits: !!b.d.dr.crossPits,
    floorImmune: !!b.d.dr.floorImmune,
    circles: all.length ? all : undefined,
    ring: sim.ringR !== Infinity ? { cx: sim.cx, cy: sim.cy, r: Math.max(1, sim.ringR - 1) } : null,
  };
}

// ───────────────────────── thinking ─────────────────────────
function endTruce(sim: Sim, b: Bot, team: TeamId, by: 'self' | 'retaliate' | 'natural') {
  const tr = b.truce.get(team) as any;
  if (!tr || !tr.active) return;
  const o = sim.bots.find((x) => x.team === team)!;
  tr.active = false;
  tr.endedBy = by;
  tr.endedT = sim.t;
  tr.mutual = !!o.truce.get(b.team)?.active;
  tr.dmgAtEnd = sim.dmg[b.idx][o.idx];
  tr.takenAtEnd = sim.dmg[o.idx][b.idx];
  if (by === 'self') {
    sim.ev({ t: sim.rt, e: 'truce', a: b.team, b: team, state: 'broken' });
    sim.note(`${b.team} ends its truce with ${team}`);
  } else if (by === 'retaliate') {
    sim.ev({ t: sim.rt, e: 'truce', a: b.team, b: team, state: 'retaliated' });
    sim.note(`${b.team} retaliates against ${team} — truce over`);
  }
}

function updateTruces(sim: Sim, b: Bot, ctx: Ctx) {
  if (!b.truce.size) return;
  let anyHostile = false;
  for (const o of sim.bots) if (sim.hostile(b, o)) anyHostile = true;
  for (const [team, tr0] of b.truce) {
    const tr = tr0 as any;
    const o = sim.bots.find((x) => x.team === team)!;
    if (!tr.active) {
      // we ended a live pact on purpose: the first blow we land afterwards is the betrayal
      if (tr.endedBy === 'self' && tr.mutual && !tr.struck && sim.dmg[b.idx][o.idx] > tr.dmgAtEnd + 5) {
        tr.struck = true;
        tr.struckT = sim.t;
        sim.ev({ t: sim.rt, e: 'truce', a: b.team, b: team, state: 'betrayed' });
        sim.note(`${b.team} BETRAYS ${team}`);
      }
      continue;
    }
    if (!o.alive) { endTruce(sim, b, team, 'natural'); continue; }
    // if our partner has run out of other enemies its side has lapsed, so ours lapses with it (no free first strike)
    const theirs = o.truce.get(b.team);
    if (theirs && !theirs.active && theirs.endedBy === 'natural') { endTruce(sim, b, team, 'natural'); continue; }
    if (!anyHostile) {
      endTruce(sim, b, team, 'natural');
      sim.note(`Only truce partners remain — ${b.team} and ${team} are enemies again`);
      continue;
    }
    if (tr.until && tr.until(ctx) !== 0) { endTruce(sim, b, team, 'self'); continue; }
    if (tr.retaliate && b.dmgSince(sim.t - 5, o.idx) > Math.max(15, b.hull.maxHp * 0.06)) endTruce(sim, b, team, 'retaliate');
  }
}

function defaultTrigger(sim: Sim, b: Bot, m: ModuleState, ctx: Ctx): boolean {
  const it = b.intent;
  const tg = it.target >= 0 && sim.bots[it.target].alive ? sim.bots[it.target] : null;
  const dT = tg ? sim.dist(b, tg) : Infinity;
  const near = ctx.nearestDist();
  switch (m.def.kind) {
    case 'booster': {
      if ((it.move === 'charge' || it.move === 'shove' || it.move === 'flank') && tg && dT > 3 && dT < 10) {
        const off = Math.abs(wrapAngle(Math.atan2(tg.y - b.y, tg.x - b.x) - (b.angle + (it.face === 'rear' ? Math.PI : 0))));
        return off < 0.3 && sim.los(b, tg);
      }
      return (it.move === 'retreat' || it.move === 'evade') && near < 5;
    }
    case 'cloak': return (b.hullFrac < 0.5 && near < 9) || ((it.move === 'flank' || it.move === 'stalk') && dT > 4 && dT < 14);
    case 'coolant': return b.heat > b.d.heatCap * 0.75;
    case 'jump': {
      const v = b.speed;
      if (v > 1.5 && !b.d.dr.crossPits) {
        const hz = ctx.hazardNear(b.x + (b.vx / v) * 1.8, b.y + (b.vy / v) * 1.8, true);
        if (hz && hz.d < 0.3) return true;
      }
      return b.hullFrac < 0.35 && near < 3;
    }
    default: return false;
  }
}

export function think(sim: Sim, b: Bot) {
  const p = PROG.get(b)!;
  // commands arrive after the controller's latency
  while (b.pending.length && b.pending[0].at <= sim.t) {
    const it = b.pending.shift()!.intent;
    const changed = it.rule !== b.intent.rule || it.target !== b.intent.target;
    b.intent = it;
    if (changed) {
      b.ruleSince = sim.t;
      b.path = [];
      b.pathT = -99;
      sim.ev({ t: sim.rt, e: 'rule', team: b.team, idx: it.rule, label: it.rule >= 0 ? p.rules[it.rule].label : 'Idle', target: sim.team(it.target) });
    }
  }
  if (!b.canAct || sim.t < b.nextThink) return;
  b.nextThink = sim.t + b.d.ct.tick * (2 - perfOf(b.controller));
  const ctx = p.ctx;
  ctx.refresh();
  ctx.ruleTarget = b.intent.target;
  updateTruces(sim, b, ctx);
  ctx.refresh();

  let chosen = -1;
  let tgt: Bot | null = null;
  for (let i = 0; i < p.rules.length; i++) {
    const r = p.rules[i];
    if (r.cond(ctx) === 0) continue;
    const cmd = r.cmd;
    const need = MOVES_NEED_TARGET.includes(cmd.move);
    let tb: Bot | null = null;
    if (need || cmd.target !== undefined) {
      const name = cmd.target ?? 'nearest';
      tb = ctx.sel(name, name !== 'ally');
      if (!tb && (need || cmd.target !== undefined)) continue;
    }
    if (cmd.to !== undefined && (cmd.to === 'crate' || cmd.to.startsWith('ally')) && !ctx.loc(cmd.to)) continue;
    chosen = i;
    tgt = tb;
    break;
  }
  const last = b.pending.length ? b.pending[b.pending.length - 1].intent : b.intent;
  const tIdx = tgt ? tgt.idx : -1;
  if (last.rule !== chosen || last.target !== tIdx) {
    let it: Intent;
    if (chosen < 0) it = { rule: -1, move: 'idle', target: -1, to: '', range: -1, speed: 1, face: p.face, side: 'rear', fire: 'all', ax: b.x, ay: b.y };
    else {
      const c = p.rules[chosen].cmd;
      it = {
        rule: chosen, move: c.move, target: tIdx, to: c.to ?? '', range: c.range ?? -1, speed: clamp(c.speed ?? 1, 0.05, 1),
        face: c.face ?? p.face, side: c.side ?? 'rear', fire: c.fire ?? (c.move === 'stalk' ? 'none' : 'all'), ax: b.x, ay: b.y,
      };
    }
    b.pending.push({ at: sim.t + sim.latency(b), intent: it });
    if (b.pending.length > 8) b.pending.splice(0, b.pending.length - 8);
  }
  if (chosen >= 0) {
    const set = p.rules[chosen].cmd.set;
    if (set) for (const k of Object.keys(set)) b.mem[k] = set[k];
  }

  // module / deployer triggers
  ctx.ruleTarget = tIdx;
  const trig = (b as any).trig as Map<string, boolean>;
  for (const tr of p.triggers) trig.set(tr.partId, tr.cond(ctx) !== 0);
  for (const m of b.modules) {
    if (!m.def.active || m.part.dead) continue;
    const want = trig.has(m.def.id) ? trig.get(m.def.id)! : defaultTrigger(sim, b, m, ctx);
    if (want) sim.triggerModule(b, m);
    else if (m.def.kind === 'anchor' && m.on) sim.setModule(b, m, false);
  }
}

// ───────────────────────── driving ─────────────────────────
/** Turn so the chosen side points along a world angle. Returns the remaining error. */
function faceAngle(b: Bot, ang: number, side: Side): number {
  const err = wrapAngle(ang - SIDE_ANGLE[side] - b.angle);
  const w = b.body.getAngularVelocity();
  b.turn = clamp(((err - w * 0.1) * 6) / Math.max(1, b.d.turnRate), -1, 1);
  return err;
}

/** Travel along a world angle. `faceAt` = world angle the chosen side should point at (strafing drives only). */
function moveDir(b: Bot, ang: number, speed: number, side: Side, faceAt: number | null) {
  if (b.d.dr.strafe) {
    faceAngle(b, faceAt ?? ang, faceAt === null && side !== 'rear' ? 'front' : side);
    const rel = ang - b.angle;
    b.throttle = Math.cos(rel) * speed;
    b.strafe = Math.sin(rel) * speed;
    return;
  }
  const rev = side === 'rear';
  const err = faceAngle(b, ang, rev ? 'rear' : 'front');
  const a = Math.abs(err);
  const align = Math.cos(err);
  b.throttle = (rev ? -1 : 1) * speed * (a > 1.15 ? 0 : align * align);
}

function ringClamp(sim: Sim, x: number, y: number, margin: number): Pt {
  const w = sim.arena.width;
  const h = sim.arena.height;
  x = clamp(x, 0.4, w - 0.4);
  y = clamp(y, 0.4, h - 0.4);
  if (sim.ringR === Infinity) return { x, y };
  const d = Math.hypot(x - sim.cx, y - sim.cy);
  const r = Math.max(0.5, sim.ringR - margin);
  if (d <= r) return { x, y };
  return { x: sim.cx + ((x - sim.cx) / d) * r, y: sim.cy + ((y - sim.cy) / d) * r };
}

function waypoint(sim: Sim, b: Bot, gx: number, gy: number, circles?: CostCircle[]): Pt {
  const moved = Math.hypot(gx - b.pathGoalX, gy - b.pathGoalY);
  if (sim.t - b.pathT > C.REPATH || moved > 1.5 || !b.path.length) {
    b.path = sim.nav.path(b.x, b.y, gx, gy, pathOpts(sim, b, circles));
    b.pathT = sim.t;
    b.pathGoalX = gx;
    b.pathGoalY = gy;
  }
  while (b.path.length > 1 && Math.hypot(b.path[0].x - b.x, b.path[0].y - b.y) < C.ARRIVE_DIST) b.path.shift();
  return b.path.length > 1 ? b.path[0] : { x: gx, y: gy };
}

/** Follow the nav path to a point. Returns the remaining distance. */
function travel(sim: Sim, b: Bot, gx: number, gy: number, speed: number, side: Side, faceAt: number | null, o: { circles?: CostCircle[]; arrive?: number; brake?: boolean } = {}): number {
  const g = ringClamp(sim, gx, gy, b.radius + 0.8);
  const d = Math.hypot(g.x - b.x, g.y - b.y);
  const arrive = o.arrive ?? C.ARRIVE_DIST;
  if (d < arrive) {
    if (faceAt !== null) faceAngle(b, faceAt, side);
    return d;
  }
  const wp = waypoint(sim, b, g.x, g.y, o.circles);
  const ang = Math.atan2(wp.y - b.y, wp.x - b.x);
  const slow = o.brake !== false && d < 2.2 ? Math.max(0.3, d / 2.2) : 1;
  moveDir(b, ang, speed * slow, side, faceAt);
  return d;
}

function nearestFoe(sim: Sim, b: Bot): Bot | null {
  let best: Bot | null = null;
  let bd = Infinity;
  for (const o of sim.bots) {
    if (!sim.hostile(b, o) || !sim.canTarget(b, o)) continue;
    const d = sim.dist(b, o);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

function foeCircles(sim: Sim, b: Bot, r: number, cost: number, skip = -1): CostCircle[] {
  const out: CostCircle[] = [];
  for (const o of sim.bots) if (o.idx !== skip && sim.hostile(b, o) && sim.canTarget(b, o)) out.push({ x: o.x, y: o.y, r, cost });
  return out;
}

/** Keep `range` metres from a point while facing it. */
function standoff(sim: Sim, b: Bot, tx: number, ty: number, range: number, it: Intent, band: number) {
  const dx = tx - b.x;
  const dy = ty - b.y;
  const d = Math.hypot(dx, dy) || 0.01;
  const toward = Math.atan2(dy, dx);
  if (d > range + band) {
    travel(sim, b, tx, ty, it.speed, it.face, b.d.dr.strafe ? toward : null, { arrive: range, brake: false });
    return;
  }
  if (d < range - band) {
    // back away, sliding sideways when there is no room behind
    const o = pathOpts(sim, b);
    let ang = toward + Math.PI;
    if (!sim.nav.free(b.x + Math.cos(ang) * 1.8, b.y + Math.sin(ang) * 1.8, o) || !insideRing(sim, b.x + Math.cos(ang) * 1.8, b.y + Math.sin(ang) * 1.8)) {
      const s1 = toward + Math.PI / 2 * b.orbitDir;
      if (sim.nav.free(b.x + Math.cos(s1) * 1.8, b.y + Math.sin(s1) * 1.8, o) && insideRing(sim, b.x + Math.cos(s1) * 1.8, b.y + Math.sin(s1) * 1.8)) ang = s1;
      else { b.orbitDir = -b.orbitDir; ang = toward - Math.PI / 2 * b.orbitDir; }
    }
    if (b.d.dr.strafe) { moveDir(b, ang, it.speed, it.face, toward); return; }
    if (it.face === 'front' || it.face === 'rear') {
      // keep the weapon side on the target and drive the other way
      const err = faceAngle(b, ang + (it.face === 'front' ? Math.PI : 0), 'front');
      b.throttle = (it.face === 'front' ? -1 : 1) * it.speed * (Math.abs(err) > 1.0 ? 0.2 : 1);
      return;
    }
    moveDir(b, ang, it.speed, 'front', null);
    return;
  }
  faceAngle(b, toward, it.face);
}

function insideRing(sim: Sim, x: number, y: number): boolean {
  return sim.ringR === Infinity || Math.hypot(x - sim.cx, y - sim.cy) < sim.ringR - 1;
}

export function drive(sim: Sim, b: Bot, dt: number) {
  b.throttle = 0;
  b.turn = 0;
  b.strafe = 0;
  const it = b.intent;
  if (it.rule >= 0 && it.rule < b.stats.ruleTime.length) b.stats.ruleTime[it.rule] += dt;
  if (!b.canAct || !b.mobile || b.z > 0.05) return;
  const p = PROG.get(b)!;
  let tg = it.target >= 0 ? sim.bots[it.target] : null;
  if (tg && (!tg.alive || !sim.canTarget(b, tg))) {
    if (!tg.alive) b.nextThink = Math.min(b.nextThink, sim.t);
    tg = null;
  }

  // escaping a jam
  if (b.unstickT > 0) {
    b.unstickT -= dt;
    b.throttle = (b as any).unstickSign ?? -0.8;
    b.turn = b.unstickTurn;
    return;
  }

  const obs = tg ? sim.observe(b, tg) : null;
  const need = (MOVES_NEED_TARGET as string[]).includes(it.move);
  if (need && !obs) { idleFace(sim, b, it); return; }
  let pushing = false;

  // the closing ring outranks every rule: get inside before doing anything else
  let ringRun = false;
  if (sim.ringR !== Infinity && Math.hypot(b.x - sim.cx, b.y - sim.cy) > sim.ringR - 2.5) {
    travel(sim, b, sim.cx, sim.cy, 1, 'front', null, { arrive: 0.5, brake: false });
    ringRun = true;
  }

  if (!ringRun) switch (it.move) {
    case 'charge': {
      const o = obs!;
      const d = Math.hypot(o.x - b.x, o.y - b.y);
      const contact = b.radius + tg!.radius + 0.35;
      // ram bots back off for another run-up instead of leaning on the target
      const st = b as any;
      if (st.backoffT > 0) {
        st.backoffT -= dt;
        if (st.backoffT < C.RAM_BACKOFF - 0.4 && b.speed < 0.4) st.backoffT = 0; // pinned: stop reversing into the wall
        if (d > contact + C.RAM_RUNUP) st.backoffT = 0; // enough room for a proper run-up
        const away = Math.atan2(b.y - o.y, b.x - o.x);
        if (b.d.dr.strafe) moveDir(b, away, it.speed, it.face, away + Math.PI);
        else { faceAngle(b, away + Math.PI, it.face === 'rear' ? 'rear' : 'front'); b.throttle = (it.face === 'rear' ? 1 : -1) * it.speed; }
        break;
      }
      if (d < contact && b.speed < 1.2 && (st.rammer || !canHurt(b))) {
        st.leanT = (st.leanT ?? 0) + dt;
        if (st.leanT > 0.3) { st.leanT = 0; st.backoffT = C.RAM_BACKOFF; }
      } else st.leanT = 0;
      const sideOn = it.face === 'left' || it.face === 'right';
      if (sideOn && d < contact + 0.6) { faceAngle(b, Math.atan2(o.y - b.y, o.x - b.x), it.face); b.throttle = 0.15; pushing = true; break; }
      // lead the target a little
      const lead = clamp(d / Math.max(2, b.d.topSpeed), 0, 0.6);
      const gx = o.x + o.vx * lead;
      const gy = o.y + o.vy * lead;
      travel(sim, b, gx, gy, it.speed, it.face, b.d.dr.strafe ? Math.atan2(o.y - b.y, o.x - b.x) : null, { arrive: 0.1, brake: false });
      pushing = d < contact + 0.3;
      break;
    }
    case 'flank': {
      const o = obs!;
      const sides: [string, number][] = it.side === 'any' ? [['rear', Math.PI], ['left', -Math.PI / 2], ['right', Math.PI / 2]] : [[it.side, SIDE_ANGLE[it.side]]];
      const R = tg!.radius + b.radius + 1.6;
      let best: Pt | null = null;
      let bestAng = 0;
      let bd = Infinity;
      for (const [, off] of sides) {
        const a = o.a + off;
        const px = o.x + Math.cos(a) * R;
        const py = o.y + Math.sin(a) * R;
        const dd = Math.hypot(px - b.x, py - b.y);
        if (dd < bd) { bd = dd; best = { x: px, y: py }; bestAng = a; }
      }
      const mine = Math.atan2(b.y - o.y, b.x - o.x);
      const d = Math.hypot(o.x - b.x, o.y - b.y);
      const inArc = Math.abs(wrapAngle(mine - bestAng)) < 0.75;
      if (inArc || bd < 1.3 || d < b.radius + tg!.radius + 0.5) {
        travel(sim, b, o.x, o.y, it.speed, it.face, b.d.dr.strafe ? mine + Math.PI : null, { arrive: 0.1, brake: false });
        pushing = d < b.radius + tg!.radius + 0.6;
      } else {
        // route around its nose
        const nose = { x: o.x + Math.cos(o.a) * 2.2, y: o.y + Math.sin(o.a) * 2.2, r: 2.8, cost: 5 };
        travel(sim, b, best!.x, best!.y, it.speed, it.face, null, { circles: [nose, { x: o.x, y: o.y, r: R - 0.4, cost: 3 }], arrive: 0.6, brake: false });
      }
      break;
    }
    case 'orbit': {
      const o = obs!;
      const R = it.range > 0 ? it.range : p.reach;
      const dx = b.x - o.x;
      const dy = b.y - o.y;
      const d = Math.hypot(dx, dy) || 0.01;
      const step = clamp(2.6 / Math.max(R, 1.5), 0.25, 1.0);
      const sideOn = it.face === 'left' || it.face === 'right';
      if (sideOn && !b.d.dr.strafe) b.orbitDir = it.face === 'left' ? 1 : -1; // keep that flank toward the centre
      const opts = pathOpts(sim, b);
      let gp: Pt | null = null;
      for (let k = 0; k < 2 && !gp; k++) {
        const a = Math.atan2(dy, dx) + step * b.orbitDir;
        const g = { x: o.x + Math.cos(a) * R, y: o.y + Math.sin(a) * R };
        if (sim.nav.free(g.x, g.y, opts) && insideRing(sim, g.x, g.y)) gp = g;
        else if (!sideOn || b.d.dr.strafe) b.orbitDir = -b.orbitDir;
        else break;
      }
      if (!gp) { standoff(sim, b, o.x, o.y, R, it, 1); break; }
      const toward = Math.atan2(-dy, -dx);
      if (Math.abs(d - R) > R * 0.6 + 2) travel(sim, b, gp.x, gp.y, it.speed, it.face, b.d.dr.strafe ? toward : null, { arrive: 0.3, brake: false });
      else {
        const wp = waypoint(sim, b, gp.x, gp.y);
        moveDir(b, Math.atan2(wp.y - b.y, wp.x - b.x), it.speed, sideOn ? 'front' : it.face, b.d.dr.strafe ? toward : null);
      }
      break;
    }
    case 'kite':
    case 'stalk': {
      const o = obs!;
      const R = it.range > 0 ? it.range : it.move === 'stalk' ? 9 : p.reach;
      standoff(sim, b, o.x, o.y, R, it, it.move === 'stalk' ? 1.5 : 0.8);
      break;
    }
    case 'shove': {
      const o = obs!;
      const dest = p.ctx.loc(it.to || 'hazard', tg!) ?? p.ctx.loc('wall', tg!)!;
      const vx = dest.x - o.x;
      const vy = dest.y - o.y;
      const l = Math.hypot(vx, vy) || 1;
      const ux = vx / l;
      const uy = vy / l;
      const gap = tg!.radius + b.radius + 0.5;
      const px = o.x - ux * gap;
      const py = o.y - uy * gap;
      const mx = o.x - b.x;
      const my = o.y - b.y;
      const md = Math.hypot(mx, my) || 0.01;
      const aligned = (mx * ux + my * uy) / md;
      if (aligned > 0.8 && md < gap + 1.2) {
        // lined up: drive through the target toward the hazard. A bot wedged in facing the wrong way (it cannot turn
        // while pressed between bots) pushes with the side that is touching instead of spinning in place forever.
        const pushAng = Math.atan2(o.y + uy * 0.5 - b.y, o.x + ux * 0.5 - b.x);
        let side: Side = it.face === 'rear' ? 'rear' : 'front';
        if (!b.d.dr.strafe && Math.abs(wrapAngle(pushAng - SIDE_ANGLE[side] - b.angle)) > C.SHOVE_FLIP_ERR) side = side === 'rear' ? 'front' : 'rear';
        moveDir(b, pushAng, it.speed, side, b.d.dr.strafe ? Math.atan2(uy, ux) : null);
        pushing = true;
      } else {
        travel(sim, b, px, py, it.speed, it.face === 'rear' ? 'rear' : 'front', null, { circles: [{ x: o.x, y: o.y, r: gap - 0.2, cost: 6 }], arrive: 0.35, brake: false });
      }
      break;
    }
    case 'retreat':
    case 'evade':
    case 'goto':
    case 'hold': {
      let g: Pt | null;
      if (it.move === 'evade') g = p.ctx.loc('far');
      else if (it.move === 'retreat') g = p.ctx.loc(it.to || 'far');
      else if (it.move === 'hold') g = it.to ? p.ctx.loc(it.to) : { x: it.ax, y: it.ay };
      else g = p.ctx.loc(it.to || 'center');
      if (!g) g = { x: it.ax, y: it.ay };
      const foe = nearestFoe(sim, b);
      const faceAt = foe ? Math.atan2(foe.y - b.y, foe.x - b.x) : null;
      const running = it.move === 'retreat' || it.move === 'evade';
      const d = travel(sim, b, g.x, g.y, it.speed, b.d.dr.strafe ? it.face : 'front', b.d.dr.strafe ? faceAt : null, { circles: running ? foeCircles(sim, b, 4.5, 3) : undefined, arrive: it.to === 'crate' ? 0.2 : 0.9 });
      if (d < 0.9 && faceAt !== null) faceAngle(b, faceAt, it.face);
      break;
    }
    case 'guard': {
      const anchor = (it.to ? p.ctx.loc(it.to) : null) ?? { x: it.ax, y: it.ay };
      const R = it.range > 0 ? it.range : 7;
      let foe: Bot | null = null;
      let fd = Infinity;
      for (const o of sim.bots) {
        if (!sim.hostile(b, o) || !sim.canTarget(b, o)) continue;
        const d = Math.hypot(o.x - anchor.x, o.y - anchor.y);
        if (d < R && d < fd) { fd = d; foe = o; }
      }
      if (foe) {
        const o = sim.observe(b, foe);
        travel(sim, b, o.x, o.y, it.speed, it.face, b.d.dr.strafe ? Math.atan2(o.y - b.y, o.x - b.x) : null, { arrive: 0.1, brake: false });
        pushing = sim.dist(b, foe) < b.radius + foe.radius + 0.6;
      } else {
        const nf = nearestFoe(sim, b);
        const faceAt = nf ? Math.atan2(nf.y - b.y, nf.x - b.x) : null;
        // stand beside a moving anchor rather than on top of it
        const d = travel(sim, b, anchor.x, anchor.y, it.speed, 'front', null, { arrive: it.to && it.to.startsWith('ally') ? 2.6 : 0.9 });
        if (d < 2.6 && faceAt !== null && Math.abs(b.throttle) < 0.05) faceAngle(b, faceAt, it.face);
      }
      break;
    }
    default: idleFace(sim, b, it);
  }

  // pit guard: never drive yourself over a pit edge (being pushed in is another matter)
  if (!b.d.dr.crossPits && !b.has('lifted')) {
    const nav = sim.nav;
    const ca = Math.cos(b.angle);
    const sa = Math.sin(b.angle);
    const ix = ca * b.throttle - sa * b.strafe;
    const iy = sa * b.throttle + ca * b.strafe;
    const stop = (b.speed * b.speed) / (2 * Math.max(2, b.d.grip * C.G * 0.8));
    const sp = b.speed || 1;
    const px = b.x + (b.vx / sp) * stop + ix * 0.6;
    const py = b.y + (b.vy / sp) * stop + iy * 0.6;
    const here = nav.pit[nav.idx(b.x, b.y)];
    const there = nav.pit[nav.idx(px, py)];
    if (there < b.radius * 0.6 + 0.5 && there < here) {
      const vf = b.vx * ca + b.vy * sa;
      const vl = -b.vx * sa + b.vy * ca;
      b.throttle = b.speed > 1 ? -Math.sign(vf) : 0;
      if (b.d.dr.strafe) b.strafe = b.speed > 1 ? -Math.sign(vl) : 0;
    }
  }

  // never idle outside the closing ring
  if (sim.ringR !== Infinity && Math.abs(b.throttle) < 0.05 && Math.abs(b.strafe) < 0.05 && !insideRing(sim, b.x, b.y)) {
    travel(sim, b, sim.cx, sim.cy, 1, 'front', null, { arrive: 0.5 });
  }

  // jam detection: wants to move (or pivot), is not getting anywhere, and is not deliberately pushing a bot
  const wants = (Math.abs(b.throttle) > 0.3 || Math.abs(b.strafe) > 0.3) && !pushing;
  const pivoting = !wants && Math.abs(b.turn) > 0.7 && Math.abs(b.throttle) < 0.3;
  const st = b as any;
  if ((wants || pivoting) && !b.has('lifted') && !b.has('snare') && !b.anchored) {
    b.stuckT += dt;
    if (b.stuckT >= (pivoting ? 0.6 : 1.0)) {
      const still = Math.hypot(b.x - b.stuckX, b.y - b.stuckY) < 0.25;
      const turned = Math.abs(wrapAngle(b.angle - (st.stuckA ?? b.angle))) > 0.2;
      if (still && !(pivoting && turned)) {
        b.unstickT = 0.55;
        if (pivoting) {
          // wedged against something while trying to turn: creep toward open floor, keep turning the same way
          const o = pathOpts(sim, b);
          const fwd = sim.nav.free(b.x + Math.cos(b.angle) * 1.1, b.y + Math.sin(b.angle) * 1.1, o);
          const back = sim.nav.free(b.x - Math.cos(b.angle) * 1.1, b.y - Math.sin(b.angle) * 1.1, o);
          st.unstickFlip = !st.unstickFlip;
          st.unstickSign = fwd && !back ? 0.9 : back && !fwd ? -0.9 : st.unstickFlip ? 0.9 : -0.9;
          b.unstickTurn = Math.sign(b.turn) || 1;
        } else {
          st.unstickSign = b.throttle > 0 ? -0.9 : 0.9;
          b.unstickTurn = sim.rng.chance(0.5) ? 1 : -1;
        }
        b.path = [];
      }
      b.stuckT = 0;
      b.stuckX = b.x;
      b.stuckY = b.y;
      st.stuckA = b.angle;
    }
  } else {
    b.stuckT = 0;
    b.stuckX = b.x;
    b.stuckY = b.y;
    st.stuckA = b.angle;
  }
}

function idleFace(sim: Sim, b: Bot, it: Intent) {
  const foe = nearestFoe(sim, b);
  if (foe && it.move !== 'idle') faceAngle(b, Math.atan2(foe.y - b.y, foe.x - b.x), it.face);
}

/** True while at least one weapon could still deal damage (alive and not out of ammo). */
function canHurt(b: Bot): boolean {
  return b.weapons.some((w) => !w.part.dead && w.ammo > 0 && w.def.kind !== 'wedge' && w.def.kind !== 'ram');
}

/** Bots whose main contact weapon wants a run-up. Called once by the sim after construction. */
export function markRammers(b: Bot) {
  const ws = b.weapons.filter((w) => !w.part.dead);
  (b as any).rammer = ws.length === 0 || ws.every((w) => w.def.kind === 'ram' || w.def.kind === 'wedge' || w.def.kind === 'spinner');
}

/** Read-only view of a bot's pact ledger for the battle report. */
export function truceLedger(b: Bot): { team: TeamId; active: boolean; endedBy: string | null; endedT: number; mutual: boolean; struck: boolean; struckT: number; takenAtEnd: number }[] {
  const out = [];
  for (const [team, tr0] of b.truce) {
    const tr = tr0 as any;
    out.push({ team, active: !!tr.active, endedBy: tr.endedBy ?? null, endedT: tr.endedT ?? -1, mutual: !!tr.mutual, struck: !!tr.struck, struckT: tr.struckT ?? -1, takenAtEnd: tr.takenAtEnd ?? 0 });
  }
  return out;
}
