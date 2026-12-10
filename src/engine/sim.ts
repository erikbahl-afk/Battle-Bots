// The battle simulation: world, physics, damage, statuses, hazards, zones, projectiles, recording.
import { Box, Circle, Polygon, Vec2, World } from 'planck';
import type { Body, Contact } from 'planck';
import { Rng } from '../shared/rng';
import type {
  ArenaDef, BattleConfig, CouncilRules, DamageType, Dmg, Elimination, EliminationCause, Facing, HazardDef, ReplayEvent,
  ReplayFrame, Shape, StatusKind, TeamId, WeaponDef, ZoneSpec,
} from '../shared/types';
import { BotFlag, DAMAGE_TYPES } from '../shared/types';
import { Bot, perfOf, wrapAngle } from './bot';
import type { PartState, WeaponState } from './bot';
import { C } from './constants';
import { think, drive as brainDrive, initBrain } from './brain/brain';
import { Nav } from './brain/nav';
import { updateWeapons, releaseHolds } from './weapons';

export interface Zone { id: number; spec: ZoneSpec; x: number; y: number; r: number; t: number; owner: number; arm: number }
export interface Proj {
  id: number; owner: number; def: WeaponDef; slot: string; kind: number;
  x: number; y: number; vx: number; vy: number; z: number; life: number;
  lob: null | { sx: number; sy: number; tx: number; ty: number; t: number; total: number };
  homing: number; flareChecked: boolean; scale: number;
}
export interface Crate { id: number; x: number; y: number; kind: string }

export interface DamageOpts {
  from: number; // attacker index, -1 = environment
  facing: Facing;
  src: string;
  x?: number;
  y?: number;
  ap?: number;
  shred?: number;
  melee?: boolean;
  burst?: boolean;
  heat?: number;
  /** Bypass plates and shields entirely (ring burn, internal fires). */
  direct?: boolean;
  projectile?: boolean;
  /** Arena hazard: scaled by HAZARD_SCALE instead of DMG_SCALE. */
  hazard?: boolean;
}

const ENV = -1;

/** Safe ranges for council overrides; values outside are clamped, non-numbers dropped. */
export const COUNCIL_RANGES: Record<keyof CouncilRules, [number, number]> = {
  hazardScale: [0, 2], suddenDeathStart: [40, 100], firstBlood: [0, 5], leaderBounty: [0, 3], plateWear: [0.5, 2], passiveGrace: [8, 30],
  assistSplit: [0, 1], openingPool: [0, 3],
};
export function resolveCouncil(c?: CouncilRules): CouncilRules {
  const out: CouncilRules = {};
  if (!c) return out;
  for (const k of Object.keys(COUNCIL_RANGES) as (keyof CouncilRules)[]) {
    const v = c[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const [lo, hi] = COUNCIL_RANGES[k];
    out[k] = Math.min(hi, Math.max(lo, v));
  }
  return out;
}

export class Sim {
  cfg: BattleConfig;
  arena: ArenaDef;
  /** Council overrides (clamped) and the per-battle values derived from them. */
  council: CouncilRules;
  hazScale: number;
  wearMult: number;
  grace: number;
  rng: Rng;
  world: World;
  bots: Bot[] = [];
  nav: Nav;
  t = 0;
  step_ = 0;
  zones: Zone[] = [];
  projs: Proj[] = [];
  crates: Crate[] = [];
  nextId = 1;
  hazState = new Map<string, 'off' | 'warn' | 'on'>();
  hazClock = 0;
  eventIdx = 0;
  glob = { blackout: 0, storm: 0, slick: 0, slickPower: 0, overdrive: 0, surge: 0 };
  sdActive = false;
  ringR = Infinity;
  /** Overtime damage multiplier (1 until sudden death starts). */
  otMult = 1;
  /** Index of the bot credited with the first knockout that had a credited attacker (-1 = none yet). */
  firstBlood = -1;
  cx: number;
  cy: number;

  record: boolean;
  events: ReplayEvent[] = [];
  frames: ReplayFrame[] = [];
  projKinds: string[] = [];
  nextFrame = 0;
  hitAgg = new Map<string, { from: number; to: number; x: number; y: number; dmg: number; type: DamageType; facing: Facing; src: string; plate: boolean }>();
  nextHitFlush = 0;

  /** damage[attacker][victim]; attacker index n = environment. */
  dmg: number[][];
  /** aimed[a][v]: damage a dealt to v while v was a's selected target and AIMED_MIN_BOTS+ bots were alive. */
  aimed: number[][];
  /** Credited damage each bot dealt in the first OPENING_T s (opening-bell pool). */
  early: number[];
  elims: Elimination[] = [];
  elimOrder: number[] = [];
  highlights: { t: number; text: string }[] = [];
  pairCd = new Map<number, number>();
  contacts: { a: Bot | null; b: Bot | null; ud: any; J: number; px: number; py: number }[] = [];
  history: number[][][] = []; // per bot: ring of [t,x,y,a,vx,vy]

  constructor(cfg: BattleConfig) {
    this.cfg = cfg;
    this.council = resolveCouncil(cfg.council);
    this.arena = cfg.arena;
    if (this.council.suddenDeathStart !== undefined) {
      const sd = cfg.arena.suddenDeath;
      const start = this.council.suddenDeathStart;
      this.arena = { ...cfg.arena, suddenDeath: { ...sd, start, end: Math.min(cfg.arena.timeLimit - 2, start + (sd.end - sd.start)) } };
    }
    this.hazScale = C.HAZARD_SCALE * (this.council.hazardScale ?? 1);
    this.wearMult = this.council.plateWear ?? 1;
    this.grace = this.council.passiveGrace ?? C.PASSIVE_GRACE;
    this.rng = new Rng(cfg.seed);
    this.record = cfg.record !== false;
    this.cx = this.arena.width / 2;
    this.cy = this.arena.height / 2;
    this.world = new World({ gravity: new Vec2(0, 0), allowSleep: false });
    this.buildArena();
    cfg.entrants.forEach((e, i) => {
      const bot = new Bot(i, e);
      const sp = this.arena.spawns[i % this.arena.spawns.length];
      this.makeBody(bot, sp.x, sp.y, sp.angle);
      this.bots.push(bot);
      this.history.push([]);
    });
    const n = this.bots.length;
    this.dmg = Array.from({ length: n + 1 }, () => new Array(n).fill(0));
    this.aimed = Array.from({ length: n }, () => new Array(n).fill(0));
    this.early = new Array(n).fill(0);
    this.nav = new Nav(this.arena);
    for (const b of this.bots) initBrain(this, b);
    this.world.on('pre-solve', (c) => this.preSolve(c));
    this.world.on('post-solve', (c, imp) => this.postSolve(c, imp.normalImpulses));
    for (const h of this.arena.hazards) this.hazState.set(h.id, h.period ? 'off' : 'on');
  }

  // ───────────────────────── setup ─────────────────────────
  private buildArena() {
    const { width: w, height: h } = this.arena;
    const wall = (x: number, y: number, hw: number, hh: number) => {
      const b = this.world.createBody({ type: 'static', position: new Vec2(x, y) });
      b.createFixture({ shape: new Box(hw, hh), friction: 0.2, restitution: 0.2 });
      b.setUserData({ wall: true });
    };
    wall(w / 2, -1, w / 2 + 2, 1);
    wall(w / 2, h + 1, w / 2 + 2, 1);
    wall(-1, h / 2, 1, h / 2 + 2);
    wall(w + 1, h / 2, 1, h / 2 + 2);
    for (const o of this.arena.obstacles) {
      const s = o.shape;
      const b = this.world.createBody({ type: 'static', position: new Vec2(s.x, s.y), angle: s.type === 'box' ? s.angle ?? 0 : 0 });
      b.createFixture({ shape: s.type === 'circle' ? new Circle(s.r) : new Box(s.w / 2, s.h / 2), friction: 0.2, restitution: o.kind === 'bumper' ? 0.6 : 0.2 });
      b.setUserData({ obstacle: o });
    }
  }

  private makeBody(bot: Bot, x: number, y: number, angle: number) {
    const body = this.world.createBody({ type: 'dynamic', position: new Vec2(x, y), angle, allowSleep: false });
    const hl = bot.halfL;
    const hw = bot.halfW;
    let shape;
    let area;
    switch (bot.d.ch.shape) {
      case 'tri': shape = new Polygon([new Vec2(hl, 0), new Vec2(-hl, hw), new Vec2(-hl, -hw)]); area = 2 * hl * hw; break;
      case 'disc': shape = new Circle(hl); area = Math.PI * hl * hl; break;
      case 'hex': shape = new Polygon([new Vec2(hl, 0), new Vec2(hl / 2, hw), new Vec2(-hl / 2, hw), new Vec2(-hl, 0), new Vec2(-hl / 2, -hw), new Vec2(hl / 2, -hw)]); area = 3 * hl * hw; break;
      default: shape = new Box(hl, hw); area = 4 * hl * hw;
    }
    body.createFixture({ shape, density: bot.mass / area, friction: C.BODY_FRICTION, restitution: C.RESTITUTION });
    body.setUserData(bot);
    bot.body = body;
  }

  // ───────────────────────── queries ─────────────────────────
  get aliveBots(): Bot[] { return this.bots.filter((b) => b.alive); }
  dist(a: Bot, b: Bot) { return Math.hypot(a.x - b.x, a.y - b.y); }
  hostile(a: Bot, b: Bot): boolean {
    if (a === b || !b.alive) return false;
    const tr = a.truce.get(b.team);
    return !(tr && tr.active);
  }
  latency(b: Bot): number {
    return b.d.ct.latency * (2 - perfOf(b.controller)) + (this.glob.storm > 0 ? 0.25 : 0);
  }
  /** Where `viewer` believes `target` is (lagged by its controller latency). */
  observe(viewer: Bot, target: Bot): { x: number; y: number; a: number; vx: number; vy: number } {
    const h = this.history[target.idx];
    const want = this.t - this.latency(viewer);
    for (let i = h.length - 1; i >= 0; i--) {
      if (h[i][0] <= want) return { x: h[i][1], y: h[i][2], a: h[i][3], vx: h[i][4], vy: h[i][5] };
    }
    return { x: target.x, y: target.y, a: target.angle, vx: target.vx, vy: target.vy };
  }
  senseRange(b: Bot): number {
    if (!b.sensor || b.sensor.dead) return C.BASE_SENSE;
    const sn = b.d.sn!;
    let r = sn.range * perfOf(b.sensor) * this.arena.mods.visibility;
    if (b.has('blind')) r *= 0.25;
    if (this.glob.blackout > 0) r = Math.min(r, C.BLACKOUT_RANGE);
    return r;
  }
  senseLevel(viewer: Bot, target: Bot): number {
    if (!viewer.sensor || viewer.sensor.dead) return 1;
    const sn = viewer.d.sn!;
    if (this.dist(viewer, target) > this.senseRange(viewer)) return 1;
    let lvl: number = sn.level;
    if (viewer.power_('jam') > sn.jamResist) lvl -= 1;
    return Math.max(1, lvl);
  }
  detectRange(b: Bot): number {
    return b.sensor && !b.sensor.dead ? b.d.sn!.detect : 2;
  }
  inSmoke(x: number, y: number): boolean {
    for (const z of this.zones) if (z.spec.kind === 'smoke' && Math.hypot(z.x - x, z.y - y) < z.r) return true;
    return false;
  }
  canTarget(viewer: Bot, target: Bot): boolean {
    if (!target.alive || viewer === target) return false;
    const d = this.dist(viewer, target);
    if (target.cloaked && d > this.detectRange(viewer)) return false;
    if (viewer.has('blind') && d > 6) return false;
    if (d > 3.5 && (this.inSmoke(target.x, target.y) || this.inSmoke(viewer.x, viewer.y))) return false;
    return true;
  }
  /** First static obstacle/wall hit on a segment, or null. */
  rayStatic(x1: number, y1: number, x2: number, y2: number): { x: number; y: number; f: number } | null {
    if (Math.abs(x1 - x2) + Math.abs(y1 - y2) < 1e-6) return null;
    let best: { x: number; y: number; f: number } | null = null;
    this.world.rayCast(new Vec2(x1, y1), new Vec2(x2, y2), (fx, p, _n, f) => {
      if (fx.getBody().getUserData() instanceof Bot) return -1;
      best = { x: p.x, y: p.y, f };
      return f;
    });
    return best;
  }
  los(a: Bot, b: Bot): boolean { return !this.rayStatic(a.x, a.y, b.x, b.y); }
  static inShape(s: Shape, x: number, y: number, pad = 0): boolean {
    if (s.type === 'circle') return Math.hypot(x - s.x, y - s.y) <= s.r + pad;
    const a = s.angle ?? 0;
    const dx = x - s.x;
    const dy = y - s.y;
    const lx = dx * Math.cos(a) + dy * Math.sin(a);
    const ly = -dx * Math.sin(a) + dy * Math.cos(a);
    return Math.abs(lx) <= s.w / 2 + pad && Math.abs(ly) <= s.h / 2 + pad;
  }
  ringRadiusAt(t: number): number {
    const sd = this.arena.suddenDeath;
    if (t < sd.start) return Infinity;
    const r0 = Math.hypot(this.arena.width, this.arena.height) / 2;
    const k = Math.min(1, (t - sd.start) / Math.max(1, sd.end - sd.start));
    return r0 + (sd.minRadius - r0) * k;
  }

  // ───────────────────────── events ─────────────────────────
  ev(e: ReplayEvent) { if (this.record) this.events.push(e); }
  note(text: string) { this.highlights.push({ t: Math.round(this.t * 10) / 10, text }); }
  get rt() { return Math.round(this.t * 1000) / 1000; }
  team(i: number): TeamId | null { return i >= 0 && i < this.bots.length ? this.bots[i].team : null; }

  // ───────────────────────── damage ─────────────────────────
  /** Apply damage to a bot. Returns effective damage dealt (hull + plate + component). */
  damage(target: Bot, dmg: Dmg, o: DamageOpts): number {
    if (!target.alive) return 0;
    let scale: number = o.hazard ? this.hazScale * target.mods.hazardDamage : C.DMG_SCALE;
    const attacker = o.from >= 0 ? this.bots[o.from] : null;
    if (attacker && attacker.overcharge > 0) scale *= 1.3;
    if (target.has('flipped')) scale *= C.TOP_FLIPPED_BONUS;
    if (target.has('lifted')) scale *= C.LIFTED_BONUS;
    scale *= this.otMult * this.passiveMult(target);
    let raw = 0;
    const d: Record<DamageType, number> = { kinetic: 0, pierce: 0, thermal: 0, electric: 0 };
    for (const ty of DAMAGE_TYPES) { d[ty] = (dmg[ty] ?? 0) * scale; raw += d[ty]; }
    if (raw <= 0 && !o.heat) return 0;
    let effective = 0;

    if (!o.direct) {
      // shields
      if (target.tempShield > 0) {
        const take = Math.min(target.tempShield, raw);
        target.tempShield -= take;
        const k = 1 - take / raw;
        for (const ty of DAMAGE_TYPES) d[ty] *= k;
        raw *= k;
      }
      for (const m of target.modules) {
        if (m.def.kind !== 'shield' || m.part.dead || !m.on || m.pool <= 0 || raw <= 0) continue;
        const bubble = m.def.p.arc > 6;
        if (!bubble && o.facing !== 'front') continue;
        if (bubble && o.facing === 'bottom') continue;
        const load = raw + d.electric; // electric counts double against shields
        const take = Math.min(m.pool, load);
        m.pool -= take;
        m.delay = m.def.p.delay;
        const k = 1 - take / load;
        for (const ty of DAMAGE_TYPES) d[ty] *= k;
        raw *= k;
        if (m.pool <= 0) this.ev({ t: this.rt, e: 'module', team: target.team, slot: m.part.key, kind: 'shield', state: 'off' });
      }
      if (raw <= 0.001 && !o.heat) return 0;

      // exposed weapon on this facing may take the hit itself
      for (const w of target.weapons) {
        if (w.part.dead || !w.def.exposed || w.facing !== o.facing) continue;
        if (this.rng.chance(w.def.exposed * 0.5)) {
          const share = 0.6;
          effective += this.hurtPart(target, w.part, raw * share, o.from);
          for (const ty of DAMAGE_TYPES) d[ty] *= 1 - share;
          raw *= 1 - share;
          break;
        }
      }
    }

    // plate
    const plate = o.direct ? null : target.plateOf(o.facing);
    let leak = 0;
    let leakThermal = 0;
    let plateWear = 0;
    for (const ty of DAMAGE_TYPES) {
      const amt = d[ty];
      if (amt <= 0) continue;
      let through = amt;
      if (plate) {
        const block = plate.def.resist[ty] * (1 - (o.ap ?? 0));
        const blocked = amt * block;
        through = amt - blocked;
        // a plate rated against this damage type barely wears from it; a mismatched plate is ground away
        const fit = Math.min(C.PLATE_WEAR_MAX, Math.max(C.PLATE_WEAR_MIN, 2 * (1 - block)));
        plateWear += blocked * (C.PLATE_FIT_WEAR ? fit : 1) * (plate.def.wear?.[ty] ?? 1) * (o.shred ?? 1) * this.wearMult;
      }
      leak += through;
      if (ty === 'thermal') leakThermal += through;
      target.stats.takenByType[ty] += through;
    }
    if (plate && plateWear > 0) {
      const before = plate.ps.hp;
      plate.ps.hp = Math.max(0, plate.ps.hp - plateWear);
      effective += before - plate.ps.hp;
      if (plate.ps.hp <= 0) this.destroyPart(target, plate.ps, o.from);
      // reactive tiles / thorns / mirror answer the attacker
      if (attacker && attacker.alive && attacker !== target) {
        if (o.melee && plate.def.reactive && (plate.ps as any).charges !== 0) {
          const ps: any = plate.ps;
          ps.charges = (ps.charges ?? plate.def.reactive.charges) - 1;
          this.damage(attacker, plate.def.reactive.dmg, { from: target.idx, facing: attacker.facingOf(target.x, target.y), src: 'reactive armour', burst: true, x: attacker.x, y: attacker.y });
          this.push(attacker, attacker.x - target.x, attacker.y - target.y, plate.def.reactive.knockback, target.idx);
          // the blast stalls the weapon that set it off: spinners lose their spin, strikers their rhythm
          for (const w of attacker.weapons) {
            if (w.def.spin) w.spin *= C.REACTIVE_STALL;
            else if (w.def.kind === 'hammer' || w.def.kind === 'flipper' || w.def.kind === 'saw') w.cooldown = Math.max(w.cooldown, C.REACTIVE_JAM);
          }
          this.ev({ t: this.rt, e: 'boom', x: o.x ?? target.x, y: o.y ?? target.y, r: 1.2, kind: 'reactive' });
        }
        if (o.melee && plate.def.thorns) {
          this.damage(attacker, scaleDmg(plate.def.thorns, o.burst ? 1 : 1 / 30), { from: target.idx, facing: attacker.facingOf(target.x, target.y), src: 'spiked armour', x: attacker.x, y: attacker.y });
        }
        if (o.projectile && plate.def.reflect) {
          this.damage(attacker, scaleDmg(dmg, plate.def.reflect), { from: target.idx, facing: attacker.facingOf(target.x, target.y), src: 'mirror armour', x: attacker.x, y: attacker.y });
        }
      }
    }

    // hull
    if (leak > 0) {
      const before = target.hull.hp;
      target.hull.hp = Math.max(0, target.hull.hp - leak * C.BARE_HULL_MULT);
      effective += before - target.hull.hp;
      // component crit
      if (!o.direct && this.rng.chance(plate ? C.CRIT_CHANCE_PLATED : C.CRIT_CHANCE_BARE)) {
        const comp = this.pickComponent(target, o.facing);
        if (comp) {
          let amt = leak * C.CRIT_SHARE;
          if (comp === target.drive && target.d.dr.thermalWeak && leakThermal > 0) amt += leakThermal * C.CRIT_SHARE * (target.d.dr.thermalWeak - 1);
          effective += this.hurtPart(target, comp, amt, o.from);
        }
      }
    }
    // heat
    const heatShield = plate?.def.heatShield ?? 0;
    const heatAdd = (leakThermal * C.HEAT_PER_THERMAL + (o.heat ?? 0)) * (1 - heatShield);
    if (heatAdd > 0) target.heat += heatAdd;

    let domType: DamageType = 'kinetic';
    for (const ty of DAMAGE_TYPES) if (d[ty] > d[domType]) domType = ty;
    this.credit(o.from, target, effective, o, domType);
    if (target.hull.hp <= 0 && target.alive) {
      this.eliminate(target, 'ko', this.creditFor(target));
    }
    return effective;
  }

  /** Passivity: a bot that has not dealt damage for PASSIVE_GRACE s takes progressively more. */
  passiveMult(b: Bot): number {
    const idle = this.t - b.lastDealtT - this.grace;
    const camp = C.CAMP_ON ? b.campT : 0;
    if (idle <= 0 && camp <= 0) return 1;
    if (idle > 0 && !b.passiveNoted) { b.passiveNoted = true; this.note(`${b.team} is warned for passivity: it takes extra damage until it lands a hit`); }
    if (camp > 0 && !b.campNoted) { b.campNoted = true; this.note(`${b.team} is warned for camping: it takes extra damage until it leaves its spot`); }
    return Math.min(C.PASSIVE_MAX, 1 + C.PASSIVE_RAMP * Math.max(idle, camp));
  }

  private credit(from: number, target: Bot, effective: number, o: DamageOpts, type: DamageType) {
    if (effective <= 0) return;
    let by = from;
    if (by < 0 && this.t - target.lastPushT <= C.PUSH_CREDIT_WINDOW) by = target.lastPushBy;
    if (by === target.idx) by = ENV;
    const row = by >= 0 ? by : this.bots.length;
    this.dmg[row][target.idx] += effective;
    target.stats.damageTaken += effective;
    target.noteDamage(this.t, effective, by);
    if (by >= 0) {
      const a = this.bots[by];
      a.stats.damageDealt += effective;
      if (effective >= 1) { a.lastDealtT = this.t; a.passiveNoted = false; }
      a.stats.bySource[o.src] = (a.stats.bySource[o.src] ?? 0) + effective;
      // aimed damage: only while the victim is the attacker's selected target and AIMED_MIN_BOTS+ bots are alive
      if (a.intent.target === target.idx && this.aliveBots.length >= C.AIMED_MIN_BOTS) this.aimed[by][target.idx] += effective;
      if (this.t < C.OPENING_T) this.early[by] += effective;
      target.lastHitBy = by;
      target.lastHitT = this.t;
      target.lastFoughtT = this.t;
      target.lastFoughtWith = by;
      a.lastFoughtT = this.t;
      a.lastFoughtWith = target.idx;
    }
    this.recordHit(by, target, effective, o.src, o.facing, type, o.x, o.y, !!o.burst);
  }

  /** Aggregate credited damage into replay `hit` events (bursts at once, continuous damage every HIT_FLUSH s). */
  recordHit(by: number, target: Bot, amt: number, src: string, facing: Facing, type: DamageType, x?: number, y?: number, burst = false) {
    if (!this.record || amt <= 0) return;
    const key = `${by}|${target.idx}|${src}|${facing}`;
    const cur = this.hitAgg.get(key);
    if (cur) { cur.dmg += amt; cur.x = x ?? target.x; cur.y = y ?? target.y; }
    else this.hitAgg.set(key, { from: by, to: target.idx, x: x ?? target.x, y: y ?? target.y, dmg: amt, type, facing, src, plate: !!target.plateOf(facing) });
    if (burst) this.flushHits(key);
  }

  /**
   * Emit aggregated hits. Amounts too small to show (< 0.5) carry over to the next flush instead of being dropped,
   * and `final` emits everything, so per-pair event totals match the damage ledger within rounding.
   */
  flushHits(only?: string, final = false) {
    for (const [k, h] of this.hitAgg) {
      if (only !== undefined && k !== only) continue;
      if (h.dmg < 0.5 && !(final && h.dmg >= 0.05)) { if (final) this.hitAgg.delete(k); continue; }
      this.events.push({ t: this.rt, e: 'hit', from: this.team(h.from), to: this.bots[h.to].team, x: r2(h.x), y: r2(h.y), dmg: Math.round(h.dmg * 10) / 10, type: h.type, facing: h.facing, src: h.src, plate: h.plate });
      this.hitAgg.delete(k);
    }
  }

  private pickComponent(target: Bot, f: Facing): PartState | null {
    const c: PartState[] = [];
    const core = target.hullFrac < C.CORE_EXPOSED_BELOW;
    const add = (p?: PartState) => {
      if (!p || p.dead) return;
      if (!core && (p === target.controller || p === target.power || p === target.motor)) return;
      c.push(p);
    };
    for (const p of target.parts) if (p.key.startsWith(`mount.${f}.`)) add(p);
    const bays = target.parts.filter((p) => p.key.startsWith('bay.'));
    switch (f) {
      case 'front': add(target.sensor); add(target.controller); break;
      case 'rear': add(target.motor); add(target.power); break;
      case 'left': case 'right': add(target.drive); add(target.drive); break;
      case 'top': add(target.controller); add(target.sensor); bays.forEach(add); break;
      case 'bottom': add(target.drive); add(target.power); add(target.motor); bays.forEach(add); break;
    }
    return c.length ? this.rng.pick(c) : null;
  }

  hurtPart(target: Bot, p: PartState, amt: number, from: number): number {
    if (p.dead || amt <= 0) return 0;
    const before = p.hp;
    p.hp = Math.max(0, p.hp - amt);
    if (before / p.maxHp >= 0.5 && p.hp / p.maxHp < 0.5 && p.hp > 0) {
      this.ev({ t: this.rt, e: 'part', team: target.team, slot: p.key, name: p.def.name, state: 'damaged' });
    }
    if (p.hp <= 0) this.destroyPart(target, p, from);
    return before - p.hp;
  }

  private destroyPart(target: Bot, p: PartState, from: number) {
    if (p.dead) return;
    p.dead = true;
    p.hp = 0;
    target.stats.partsLost.push(p.def.name);
    this.ev({ t: this.rt, e: 'part', team: target.team, slot: p.key, name: p.def.name, state: 'destroyed' });
    const def: any = p.def;
    if (p.def.category !== 'armor') this.note(`${target.team} loses its ${p.def.name}`);
    if (def.category === 'power' && def.volatile) {
      this.ev({ t: this.rt, e: 'boom', x: r2(target.x), y: r2(target.y), r: 1.5, kind: 'battery' });
      this.damage(target, { thermal: def.volatile }, { from, facing: 'bottom', src: 'battery fire', direct: true, burst: true, heat: 30 });
      this.applyStatus(target, 'burn', 4, 1, from);
    }
    if (def.category === 'module' && def.kind === 'ammo' && def.p.volatile) {
      this.ev({ t: this.rt, e: 'boom', x: r2(target.x), y: r2(target.y), r: 1.2, kind: 'ammo' });
      this.damage(target, { kinetic: def.p.volatile }, { from, facing: 'bottom', src: 'ammo cook-off', direct: true, burst: true });
    }
    if (p === target.power) target.energy = 0;
    releaseHolds(this, target);
  }

  // ───────────────────────── forces / statuses ─────────────────────────
  /** Shove a bot along (dx,dy) with the given impulse; credits `by` for what happens next. */
  push(target: Bot, dx: number, dy: number, impulse: number, by: number) {
    if (!target.alive || impulse <= 0) return;
    const len = Math.hypot(dx, dy) || 1;
    const k = target.anchored ? 0.1 : 1;
    target.body.applyLinearImpulse(new Vec2((dx / len) * impulse * k, (dy / len) * impulse * k), target.body.getWorldCenter(), true);
    if (by >= 0 && by !== target.idx) { target.lastPushBy = by; target.lastPushT = this.t; }
  }

  launch(target: Bot, vz: number, flipPower: number, by: number) {
    if (!target.alive || target.anchored || target.z > 0.05) return;
    if (this.t - ((target as any).landT ?? -9) < C.RELAUNCH_GRACE) return;
    target.vz = vz * Math.min(1.3, Math.max(0.55, Math.sqrt(C.REF_MASS / target.mass)));
    target.z = 0.02;
    if (by >= 0) { target.lastPushBy = by; target.lastPushT = this.t; }
    if (!target.invertible && flipPower > 0) {
      const p = Math.min(0.95, Math.max(0.05, (0.55 * flipPower) / target.d.stability));
      if (this.rng.chance(p)) { target.pendingFlip = true; if (by >= 0) this.bots[by].stats.flips++; }
    }
  }

  applyStatus(target: Bot, kind: StatusKind, dur: number, power = 1, by = -1) {
    if (!target.alive || dur <= 0) return;
    if (kind === 'stun') {
      dur *= 1 - target.d.hardening;
      if (dur < 0.1) return;
      // stun immunity: a bot that has just come out of a stun cannot be stunned again for STUN_IMMUNE s
      const cur = target.status.get('stun');
      if (!(cur && cur.t > 0)) {
        if (this.t < target.stunImmuneUntil) {
          if (!target.stunImmuneNoted) { target.stunImmuneNoted = true; this.note(`${target.team} shrugs off a stun: bots are stun-immune for ${C.STUN_IMMUNE} s after recovering`); }
          return;
        }
        target.stunImmuneUntil = this.t + dur + C.STUN_IMMUNE;
      }
    }
    if (kind === 'flipped' && target.invertible) return;
    if (kind === 'burn') { const ex = target.mod('extinguisher'); if (ex) dur *= 1 - ex.def.p.burnCut; }
    if ((kind === 'jam' || kind === 'blind') && target.sensor && !target.sensor.dead) power *= 1;
    const cur = target.status.get(kind);
    const fresh = !cur || cur.t <= 0;
    if (!cur || cur.t < dur || cur.power < power) target.status.set(kind, { t: Math.max(dur, cur?.t ?? 0), power: Math.max(power, cur && cur.t > 0 ? cur.power : 0), by });
    if (fresh && (kind === 'stun' || kind === 'flipped' || kind === 'overheat' || kind === 'snare' || kind === 'burn')) {
      this.ev({ t: this.rt, e: 'status', team: target.team, kind, dur: r2(dur), by: this.team(by) });
    }
  }

  explode(x: number, y: number, radius: number, dmg: Dmg, owner: number, o: { top?: boolean; bottom?: boolean; kb?: number; src: string; statuses?: { kind: StatusKind; dur: number; power?: number }[]; kind?: string; skip?: number; heat?: number }) {
    this.ev({ t: this.rt, e: 'boom', x: r2(x), y: r2(y), r: radius, kind: o.kind ?? 'blast' });
    for (const b of this.bots) {
      if (!b.alive || b.idx === o.skip) continue;
      const d = Math.hypot(b.x - x, b.y - y);
      if (d > radius + b.radius * 0.7) continue;
      if (b.z > C.AIRBORNE_CLEAR && o.bottom) continue;
      const fall = 1 - 0.5 * Math.min(1, d / radius);
      const facing: Facing = o.top ? 'top' : o.bottom ? 'bottom' : b.facingOf(x, y);
      this.damage(b, scaleDmg(dmg, fall), { from: owner, facing, src: o.src, burst: true, x: b.x, y: b.y, heat: (o.heat ?? 0) * fall });
      if (o.kb) this.push(b, b.x - x || 0.01, b.y - y, o.kb * fall, owner);
      for (const s of o.statuses ?? []) this.applyStatus(b, s.kind, s.dur, s.power ?? 1, owner);
    }
    // thermal blasts light oil
    if ((dmg.thermal ?? 0) > 0) this.ignite(x, y, radius, owner);
  }

  ignite(x: number, y: number, radius: number, owner: number) {
    for (const z of this.zones) {
      if (z.spec.kind !== 'oil' || !z.spec.flammable) continue;
      if (Math.hypot(z.x - x, z.y - y) > z.r + radius) continue;
      this.ev({ t: this.rt, e: 'zone_del', id: z.id });
      z.t = 0;
      this.addZone({ kind: 'fire', radius: z.r, dur: 7, dmg: { thermal: 14 } }, z.x, z.y, owner);
    }
    for (const h of this.arena.hazards) {
      if (h.kind !== 'oil_patch') continue;
      const s = h.shape;
      if (Math.hypot(s.x - x, s.y - y) > (s.type === 'circle' ? s.r : Math.max(s.w, s.h) / 2) + radius) continue;
      const key = `burn:${h.id}`;
      if ((this as any)[key] > this.t) continue;
      (this as any)[key] = this.t + 12;
      this.addZone({ kind: 'fire', radius: s.type === 'circle' ? s.r : Math.min(s.w, s.h) / 2, dur: 6, dmg: { thermal: 14 } }, s.x, s.y, owner);
    }
  }

  addZone(spec: ZoneSpec, x: number, y: number, owner: number): Zone {
    x = Math.min(this.arena.width - 0.3, Math.max(0.3, x));
    y = Math.min(this.arena.height - 0.3, Math.max(0.3, y));
    const z: Zone = { id: this.nextId++, spec, x, y, r: spec.radius, t: spec.dur, owner, arm: spec.arm ?? 0 };
    this.zones.push(z);
    this.ev({ t: this.rt, e: 'zone_add', id: z.id, zone: spec.kind, x: r2(x), y: r2(y), r: spec.radius, dur: spec.dur, owner: this.team(owner) });
    return z;
  }

  spawnProj(owner: Bot, w: WeaponState, x: number, y: number, ang: number, target: Bot | null, tx: number, ty: number) {
    const def = w.def;
    const ps = def.proj!;
    const look = ps.look ?? 'slug';
    let kind = this.projKinds.indexOf(look);
    if (kind < 0) { kind = this.projKinds.length; this.projKinds.push(look); }
    const p: Proj = {
      id: this.nextId++, owner: owner.idx, def, slot: w.part.key, kind, x, y,
      vx: Math.cos(ang) * ps.speed, vy: Math.sin(ang) * ps.speed, z: 0.4, life: ps.life,
      lob: null, homing: ps.homing && target ? target.idx : -1, flareChecked: false, scale: perfOf(w.part),
    };
    if (ps.lob) {
      const d = Math.min(def.range, Math.hypot(tx - x, ty - y));
      const total = Math.max(0.5, d / ps.speed);
      const a2 = Math.atan2(ty - y, tx - x);
      p.lob = { sx: x, sy: y, tx: x + Math.cos(a2) * d, ty: y + Math.sin(a2) * d, t: 0, total };
      p.life = total + 0.1;
    }
    this.projs.push(p);
  }

  // ───────────────────────── eliminations ─────────────────────────
  creditFor(b: Bot): number {
    if (this.t - b.lastHitT <= C.KILL_CREDIT_WINDOW && b.lastHitBy >= 0 && b.lastHitBy !== b.idx) return b.lastHitBy;
    let best = -1;
    let bestAmt = b.hull.maxHp * 0.15;
    for (let a = 0; a < this.bots.length; a++) if (a !== b.idx && this.dmg[a][b.idx] > bestAmt) { best = a; bestAmt = this.dmg[a][b.idx]; }
    return best;
  }

  eliminate(b: Bot, cause: EliminationCause, by: number) {
    if (!b.alive) return;
    b.alive = false;
    b.elimT = this.t;
    b.hull.hp = Math.max(0, cause === 'pit' ? b.hull.hp : 0);
    if (by === b.idx) by = -1;
    this.elims.push({ team: b.team, t: Math.round(this.t * 100) / 100, cause, by: this.team(by) });
    this.elimOrder.push(b.idx);
    const x = b.x;
    const y = b.y;
    this.flushHits();
    this.ev({ t: this.rt, e: 'ko', team: b.team, by: this.team(by), cause, x: r2(x), y: r2(y) });
    const how = cause === 'pit' ? 'drops into the pit' : cause === 'countout' ? 'is counted out' : cause === 'sudden_death' ? 'is consumed by the ring' : 'is destroyed';
    this.note(by >= 0 ? `${b.team} ${how} — finished by ${this.bots[by].team}` : `${b.team} ${how}`);
    if (by >= 0 && cause === 'pit') this.bots[by].stats.pitKills++;
    if (by >= 0 && this.firstBlood < 0) { this.firstBlood = by; this.note(`${this.bots[by].team} draws first blood`); }
    releaseHolds(this, b);
    const dm = b.mod('deadman');
    this.world.destroyBody(b.body);
    // keep a frozen pose for the recorder
    (b as any).body = frozenBody(x, y, b.angle);
    if (dm && cause !== 'pit') {
      this.explode(x, y, dm.def.p.radius, { kinetic: dm.def.p.kinetic, thermal: dm.def.p.thermal }, b.idx, { src: "dead man's switch", kb: 600, kind: 'deadman', skip: b.idx });
    }
  }

  // ───────────────────────── contacts ─────────────────────────
  private preSolve(c: Contact) {
    const a = c.getFixtureA().getBody().getUserData();
    const b = c.getFixtureB().getBody().getUserData();
    if (a instanceof Bot && b instanceof Bot) {
      if (a.z > C.AIRBORNE_CLEAR || b.z > C.AIRBORNE_CLEAR) { c.setEnabled(false); return; }
    }
  }

  private postSolve(c: Contact, impulses: number[]) {
    let J = 0;
    for (const v of impulses) J += v;
    if (J <= 0) return;
    const ua = c.getFixtureA().getBody().getUserData();
    const ub = c.getFixtureB().getBody().getUserData();
    const a = ua instanceof Bot ? ua : null;
    const b = ub instanceof Bot ? ub : null;
    if (!a && !b) return;
    const wm = c.getWorldManifold(null);
    const pt = wm?.points?.[0];
    const px = pt ? pt.x : (a ?? b)!.x;
    const py = pt ? pt.y : (a ?? b)!.y;
    this.contacts.push({ a, b, ud: a ? ub : ua, J, px, py });
  }

  private resolveContacts() {
    for (const c of this.contacts) {
      const { a, b } = c;
      if (a && b) {
        if (!a.alive || !b.alive) continue;
        // wedges: lift the higher-riding bot
        this.wedge(a, b, c.px, c.py);
        this.wedge(b, a, c.px, c.py);
        const key = a.idx < b.idx ? a.idx * 16 + b.idx : b.idx * 16 + a.idx;
        if ((this.pairCd.get(key) ?? 0) > this.t) continue;
        const dvA = c.J / a.mass;
        const dvB = c.J / b.mass;
        if (dvA < C.RAM_MIN_DV && dvB < C.RAM_MIN_DV) continue;
        this.pairCd.set(key, this.t + C.RAM_PAIR_CD);
        // the bot doing the closing is the striker: it deals most of the damage and takes the least
        const nx = b.x - a.x;
        const ny = b.y - a.y;
        const nl = Math.hypot(nx, ny) || 1;
        const sA = Math.max(0, (a.pvx * nx + a.pvy * ny) / nl);
        const sB = Math.max(0, -(b.pvx * nx + b.pvy * ny) / nl);
        const shA = sA + sB > 0.01 ? sA / (sA + sB) : 0.5;
        this.ramHit(a, b, dvB, c.px, c.py, C.RAM_STRIKER_MIN + (1 - C.RAM_STRIKER_MIN) * shA);
        this.ramHit(b, a, dvA, c.px, c.py, C.RAM_STRIKER_MIN + (1 - C.RAM_STRIKER_MIN) * (1 - shA));
      } else {
        const bot = (a ?? b)!;
        if (!bot.alive) continue;
        const o = c.ud?.obstacle;
        if (o?.kind === 'bumper' && o.kick) {
          const key = 1000 + bot.idx;
          if ((this.pairCd.get(key) ?? 0) <= this.t) {
            this.pairCd.set(key, this.t + 0.5);
            this.push(bot, bot.x - o.shape.x, bot.y - o.shape.y, o.kick, -1);
            this.ev({ t: this.rt, e: 'boom', x: r2(c.px), y: r2(c.py), r: 0.8, kind: 'bumper' });
          }
        }
        // pinned: a bot held up on a wedge and driven into a wall or block is ground against it
        const lift = bot.status.get('lifted');
        if (lift && lift.t > 0 && lift.by >= 0 && lift.by !== bot.idx && this.bots[lift.by].alive) {
          const pk = 3000 + bot.idx;
          if ((this.pairCd.get(pk) ?? 0) <= this.t) {
            this.pairCd.set(pk, this.t + C.DT * 0.5);
            this.damage(bot, { kinetic: C.PIN_DPS * C.DT }, { from: lift.by, facing: bot.facingOf(c.px, c.py), src: 'wall pin', melee: true, x: c.px, y: c.py });
          }
        }
        const dv = c.J / bot.mass;
        if (dv < C.RAM_MIN_DV * 1.5) continue;
        const key = 2000 + bot.idx;
        if ((this.pairCd.get(key) ?? 0) > this.t) continue;
        this.pairCd.set(key, this.t + C.RAM_PAIR_CD);
        const f = bot.facingOf(c.px, c.py);
        let amt = Math.min(C.RAM_MAX, (dv - C.RAM_MIN_DV * 1.5) * C.RAM_DMG_PER_DV) * C.WALL_DMG_SCALE;
        const ram = bot.weapons.find((w) => w.def.ram && !w.part.dead && w.facing === f);
        if (ram) amt *= 1 - ram.def.ram!.guard;
        this.damage(bot, { kinetic: amt }, { from: ENV, facing: f, src: 'wall slam', x: c.px, y: c.py, burst: true });
      }
    }
    this.contacts.length = 0;
  }

  /** `att` rams `vic`: damage to vic scales with vic's velocity change and att's ram gear. */
  private ramHit(att: Bot, vic: Bot, dvVic: number, px: number, py: number, share = 1) {
    if (dvVic < C.RAM_MIN_DV) return;
    const fa = att.facingOf(px, py);
    const fv = vic.facingOf(px, py);
    let amt = Math.min(C.RAM_MAX, (dvVic - C.RAM_MIN_DV) * C.RAM_DMG_PER_DV) * share;
    const ram = att.weapons.find((w) => w.def.ram && !w.part.dead && w.facing === fa);
    const guard = vic.weapons.find((w) => w.def.ram && !w.part.dead && w.facing === fv);
    let split: Dmg = { kinetic: 1 };
    let ap = 0;
    if (ram) { amt *= ram.def.ram!.mult * perfOf(ram.part); split = ram.def.dmg ?? split; ap = ram.def.ap ?? 0; }
    if (guard) amt *= 1 - guard.def.ram!.guard;
    if (amt < 1) return;
    this.damage(vic, scaleDmg(split, amt), { from: att.idx, facing: fv, src: ram ? ram.def.name : 'collision', ap, melee: true, burst: true, x: px, y: py });
    if (ram && amt >= C.RAM_STAGGER_DMG && vic.alive) this.applyStatus(vic, 'stun', C.RAM_STAGGER_DUR, 1, att.idx);
    if (ram && vic.alive) this.push(vic, vic.x - att.x, vic.y - att.y, amt * C.RAM_PUNT, att.idx);
    if (vic.alive) { vic.lastPushBy = att.idx; vic.lastPushT = this.t; }
  }

  private wedge(att: Bot, vic: Bot, px: number, py: number) {
    const fa = att.facingOf(px, py);
    let tier = 0;
    for (const w of att.weapons) if (w.def.wedge && !w.part.dead && w.facing === fa) tier = Math.max(tier, w.def.wedge);
    if (att.d.ch.shape === 'wedge' && fa === 'front') tier = Math.max(tier, C.WEDGE_CHASSIS_TIER);
    if (tier <= 0 || att.has('flipped') || att.z > 0.05) return;
    const fv = vic.facingOf(px, py);
    let other = 0;
    for (const w of vic.weapons) if (w.def.wedge && !w.part.dead && w.facing === fv) other = Math.max(other, w.def.wedge);
    if (vic.d.ch.shape === 'wedge' && fv === 'front') other = Math.max(other, C.WEDGE_CHASSIS_TIER);
    if (other >= tier) return;
    if (vic.d.ch.clearance <= 1 - tier) return;
    if (vic.anchored) return;
    this.applyStatus(vic, 'lifted', 0.5, 1, att.idx);
    vic.lastPushBy = att.idx;
    vic.lastPushT = this.t;
  }

  // ───────────────────────── step ─────────────────────────
  step() {
    const dt = C.DT;
    this.t += dt;
    this.step_++;
    const t = this.t;

    this.runArenaEvents(dt);
    this.updateHazards(dt);

    const ring = this.ringRadiusAt(t);
    if (ring !== Infinity && !this.sdActive) {
      this.sdActive = true;
      this.ev({ t: this.rt, e: 'arena', kind: 'sudden_death', text: 'SUDDEN DEATH — the ring is closing, every hit lands harder and nothing heals' });
      this.note('Sudden death begins: overtime damage climbs');
    }
    this.ringR = ring;
    if (this.sdActive) {
      const sdT = t - this.arena.suddenDeath.start;
      this.otMult = Math.min(C.OT_MAX, 1 + C.OT_RAMP * sdT);
    }

    for (const b of this.bots) {
      if (!b.alive) continue;
      b.stats.timeAlive = t;
      this.updateBot(b, dt);
    }
    for (const b of this.bots) if (b.alive) think(this, b);
    for (const b of this.bots) {
      if (!b.alive) continue;
      brainDrive(this, b, dt);
      this.applyDrive(b, dt);
      updateWeapons(this, b, dt);
    }
    this.updateProjs(dt);
    this.updateZones(dt);
    this.updateCrates();

    for (const b of this.bots) if (b.alive) { b.pvx = b.vx; b.pvy = b.vy; }
    this.world.step(dt, 6, 3);
    this.resolveContacts();

    for (const b of this.bots) {
      if (!b.alive) continue;
      this.updateAir(b, dt);
      b.stats.distance += b.speed * dt;
      // driven distance: only while its own drive is pushing (not lifted, airborne, flipped or stunned)
      if (b.canAct && b.mobile && !b.has('lifted') && !b.has('flipped') && b.z <= 0.05 && Math.abs(b.throttle) + Math.abs(b.strafe) > 0.05) b.driven += b.speed * dt;
      // count-out
      // a bot on its back is helpless too: if it cannot right itself it is counted out
      if (!b.mobile || (C.FLIP_COUNTS_OUT && b.has('flipped'))) b.immobileT += dt; else b.immobileT = 0;
      if (b.immobileT >= this.cfg.rules.countOut) this.eliminate(b, 'countout', this.creditFor(b));
      // camping: every position of the last PASSIVE_GRACE s within CAMP_RADIUS of where it is now, with
      // CAMP_MIN_ALIVE+ bots alive. The clock climbs while camping and drains at the same rate once it moves on.
      b.campAcc += dt;
      if (b.campAcc >= 1) {
        b.campAcc -= 1;
        b.campTrail.push(b.x, b.y);
        const keep = 2 * Math.round(this.grace);
        if (b.campTrail.length > keep) b.campTrail.splice(0, b.campTrail.length - keep);
        let camping = b.campTrail.length >= keep && this.aliveBots.length >= C.CAMP_MIN_ALIVE;
        for (let k = 0; camping && k < b.campTrail.length; k += 2) if (Math.hypot(b.campTrail[k] - b.x, b.campTrail[k + 1] - b.y) > C.CAMP_RADIUS) camping = false;
        if (camping) b.campT += 1;
        else { b.campT = Math.max(0, b.campT - 1); if (b.campT === 0) b.campNoted = false; }
      }
    }

    if (this.step_ % 2 === 0) {
      for (const b of this.bots) {
        if (!b.alive) continue;
        const h = this.history[b.idx];
        h.push([t, b.x, b.y, b.angle, b.vx, b.vy]);
        if (h.length > 60) h.shift();
      }
    }
    if (this.record) {
      if (t >= this.nextHitFlush) { this.flushHits(); this.nextHitFlush = t + C.HIT_FLUSH; }
      if (t >= this.nextFrame) { this.sample(); this.nextFrame += C.FRAME_DT; }
    }
  }

  private updateBot(b: Bot, dt: number) {
    // statuses
    for (const [k, s] of b.status) {
      if (s.t <= 0) continue;
      s.t -= dt;
      if (k === 'burn') this.damage(b, { thermal: C.BURN_DPS * dt }, { from: s.by, facing: 'bottom', src: 'burning', direct: true, heat: 4 * dt });
      if (k === 'snare' && b.weapons.some((w) => !w.part.dead && (w.def.kind === 'saw' || (w.def.kind === 'spinner' && w.spin > 0.4)))) s.t -= dt * 4;
    }
    if (b.overcharge > 0) b.overcharge -= dt;
    // energy
    const pp = perfOf(b.power);
    b.energy = Math.min(b.d.energy * Math.max(pp, 0.0001), b.energy + b.d.regen * pp * dt);
    if (b.power.dead) b.energy = 0;
    // heat
    b.heat = Math.max(0, b.heat - b.d.cool * dt);
    if (b.heat >= b.d.heatCap && !b.has('overheat')) {
      this.applyStatus(b, 'overheat', C.OVERHEAT_DUR, 1, b.lastHitBy);
      b.heat = b.d.heatCap * 0.65;
      this.note(`${b.team} overheats`);
    }
    if (b.heat > b.d.heatCap * C.COOK_THRESHOLD) {
      const comp = this.pickComponent(b, 'bottom');
      if (comp) {
        const dealt = this.hurtPart(b, comp, C.COOK_DPS * dt, b.lastHitBy);
        if (dealt > 0 && b.lastHitBy >= 0 && this.t - b.lastHitT < C.KILL_CREDIT_WINDOW) {
          this.dmg[b.lastHitBy][b.idx] += dealt;
          this.bots[b.lastHitBy].stats.damageDealt += dealt;
          b.stats.damageTaken += dealt;
          this.recordHit(b.lastHitBy, b, dealt, 'overheating', 'bottom', 'thermal');
        }
      }
    }
    // modules
    for (const m of b.modules) {
      if (m.part.dead) { m.on = false; continue; }
      if (m.cooldown > 0) m.cooldown -= dt;
      const def = m.def;
      const p = def.p;
      switch (def.kind) {
        case 'shield': {
          const cost = (def.energy ?? 0) * dt;
          const was = m.on;
          m.on = b.energy >= cost && !b.has('stun');
          if (m.on) {
            b.energy -= cost;
            if (m.delay > 0) m.delay -= dt;
            else if (m.pool < p.hp && !(this.sdActive && C.SD_NO_RECHARGE)) {
              const before = m.pool;
              m.pool = Math.min(p.hp, m.pool + p.regen * dt);
              if (before <= 0 && m.pool > 0) this.ev({ t: this.rt, e: 'module', team: b.team, slot: m.part.key, kind: 'shield', state: 'on' });
            }
          } else if (was) m.pool = Math.max(0, m.pool - 30 * dt);
          break;
        }
        case 'repair': {
          const cost = (def.energy ?? 0) * dt;
          if (m.pool > 0 && b.hull.hp < b.hull.maxHp && b.energy >= cost && !(this.sdActive && C.SD_NO_RECHARGE)) {
            const amt = Math.min(m.pool, p.rate * dt);
            b.hull.hp = Math.min(b.hull.maxHp, b.hull.hp + amt);
            m.pool -= amt;
            b.energy -= cost;
          }
          break;
        }
        case 'downforce': case 'ecm': {
          const cost = (def.energy ?? 0) * dt;
          m.on = b.energy >= cost && !b.has('stun');
          if (m.on) b.energy -= cost;
          if (m.on && def.kind === 'ecm' && this.step_ % 15 === 0) {
            for (const o of this.bots) if (this.hostile(b, o) && this.dist(b, o) <= p.radius) this.applyStatus(o, 'jam', 0.5, p.jam, b.idx);
          }
          break;
        }
        case 'booster': case 'cloak': case 'anchor': {
          if (m.on) {
            if (def.kind !== 'anchor') { m.timer -= dt; if (m.timer <= 0) this.setModule(b, m, false); }
            const cost = (def.energy ?? 0) * dt;
            if (b.energy < cost) this.setModule(b, m, false); else b.energy -= cost;
            if (def.kind === 'booster' && m.on && b.canAct) {
              b.body.applyForceToCenter(new Vec2(Math.cos(b.angle) * p.force * Math.sign(b.throttle || 1), Math.sin(b.angle) * p.force * Math.sign(b.throttle || 1)), true);
            }
          }
          break;
        }
        default: break;
      }
    }
    b.cloaked = !!b.modules.find((m) => m.def.kind === 'cloak' && m.on);
    // sudden death ring
    if (this.ringR !== Infinity) {
      const d = Math.hypot(b.x - this.cx, b.y - this.cy);
      if (d > this.ringR) {
        b.outsideT += dt;
        const dps = this.arena.suddenDeath.dps * (1 + C.SD_RAMP * b.outsideT * 10);
        const before = b.hull.hp;
        b.hull.hp = Math.max(0, b.hull.hp - dps * dt);
        const dealt = before - b.hull.hp;
        const by = this.t - b.lastHitT <= C.KILL_CREDIT_WINDOW ? b.lastHitBy : -1;
        this.dmg[by >= 0 ? by : this.bots.length][b.idx] += by >= 0 ? dealt * 0.5 : 0;
        if (by >= 0) this.recordHit(by, b, dealt * 0.5, 'ring', 'bottom', 'thermal');
        b.stats.damageTaken += dealt;
        if (b.hull.hp <= 0) this.eliminate(b, 'sudden_death', by);
      } else b.outsideT = Math.max(0, b.outsideT - dt);
    }
  }

  setModule(b: Bot, m: Bot['modules'][number], on: boolean) {
    if (m.on === on) return;
    m.on = on;
    if (!on && m.def.cooldown) m.cooldown = m.def.cooldown;
    this.ev({ t: this.rt, e: 'module', team: b.team, slot: m.part.key, kind: m.def.kind, state: on ? 'on' : 'off' });
  }

  /** Called by the brain when a module's trigger expression is true. */
  triggerModule(b: Bot, m: Bot['modules'][number]) {
    if (m.part.dead || m.on || m.cooldown > 0 || m.ammo <= 0 || !b.canAct) return;
    const def = m.def;
    if (def.kind === 'anchor') { this.setModule(b, m, true); return; }
    if (def.kind === 'coolant') {
      b.heat = Math.max(0, b.heat - def.p.dump);
      m.ammo--; m.cooldown = def.cooldown ?? 10;
      this.ev({ t: this.rt, e: 'module', team: b.team, slot: m.part.key, kind: def.kind, state: 'on' });
      return;
    }
    if (def.kind === 'jump') {
      if (b.energy < (def.energy ?? 0) || b.z > 0) return;
      b.energy -= def.energy ?? 0;
      b.vz = def.p.vz;
      b.z = 0.02;
      (b as any).jumping = m;
      const v = b.body.getLinearVelocity();
      b.body.setLinearVelocity(new Vec2(v.x + Math.cos(b.angle) * def.p.boost, v.y + Math.sin(b.angle) * def.p.boost));
      m.cooldown = def.cooldown ?? 9;
      this.ev({ t: this.rt, e: 'module', team: b.team, slot: m.part.key, kind: def.kind, state: 'on' });
      return;
    }
    if (def.kind === 'booster' || def.kind === 'cloak') {
      if (b.energy < (def.energy ?? 0) * 0.5) return;
      if (m.ammo !== Infinity) m.ammo--;
      m.timer = def.duration ?? 1;
      this.setModule(b, m, true);
    }
  }

  private applyDrive(b: Bot, dt: number) {
    const body = b.body;
    if (b.z > 0.05) {
      const v = body.getLinearVelocity();
      body.setLinearVelocity(new Vec2(v.x * (1 - C.AIR_DRAG * dt), v.y * (1 - C.AIR_DRAG * dt)));
      return;
    }
    const dr = b.d.dr;
    const drivePerf = perfOf(b.drive);
    const motorPerf = perfOf(b.motor) * (b.power.dead ? 0.4 : 1);
    let grip = b.d.grip;
    const df = b.mod('downforce');
    if (df && df.on) grip += df.def.p.grip;
    grip *= this.arena.mods.grip;
    if (!dr.floorImmune) {
      grip *= 1 - Math.min(0.9, b.power_('oiled'));
      if (this.glob.slick > 0) grip *= 1 - this.glob.slickPower;
    }
    if (b.has('lifted')) grip *= C.LIFTED_GRIP;
    const flipped = b.has('flipped');
    if (flipped) grip *= C.FLIPPED_GRIP;
    if (b.anchored) grip *= b.mod('anchor')!.def.p.grip;
    const N = b.mass * C.G;
    const traction = grip * N * (flipped ? 1 : Math.max(0.25, drivePerf)) * b.mods.push;
    const canDrive = b.canAct && b.mobile && !b.anchored && !b.has('lifted');
    let slow = 1;
    slow *= 1 - Math.min(0.9, Math.max(b.power_('slow'), b.power_('snare')));
    if (b.has('overheat')) slow *= 0.5;

    const a = body.getAngle();
    const c = Math.cos(a);
    const s = Math.sin(a);
    const v = body.getLinearVelocity();
    const vf = v.x * c + v.y * s;
    const vl = -v.x * s + v.y * c;
    let Ff = 0;
    let Fl = 0;
    const servo = (cur: number, target: number, limit: number) => Math.max(-limit, Math.min(limit, ((target - cur) * b.mass) / dt));

    if (flipped || !b.canAct || !b.mobile) {
      // dead-stick: plain sliding friction
      const sp = Math.hypot(vf, vl);
      if (sp > 1e-4) {
        const f = Math.min((sp * b.mass) / dt, traction * 0.6);
        Ff = (-vf / sp) * f;
        Fl = (-vl / sp) * f;
      }
    } else {
      const boosting = b.modules.some((m) => m.def.kind === 'booster' && m.on);
      const vmax = b.d.topSpeed * motorPerf * slow * (0.5 + 0.5 * drivePerf) * (boosting ? C.BOOST_SPEED : 1);
      const motorF = b.d.mo.force * motorPerf * slow * b.mods.accel;
      if (canDrive && Math.abs(b.throttle) > 0.02) {
        const target = b.throttle * vmax * (b.throttle < 0 ? dr.reverse : 1);
        Ff = servo(vf, target, Math.min(motorF, traction));
      } else {
        Ff = servo(vf, 0, traction * (b.anchored ? 1 : C.BRAKE_GRIP));
      }
      if (dr.strafe && canDrive && Math.abs(b.strafe) > 0.02) {
        Fl = servo(vl, b.strafe * vmax * 0.85, Math.min(motorF, traction));
      } else {
        Fl = servo(vl, 0, traction * C.LATERAL_GRIP);
      }
      // friction circle
      const mag = Math.hypot(Ff, Fl);
      if (mag > traction && mag > 0) { Ff *= traction / mag; Fl *= traction / mag; }
    }
    body.applyForceToCenter(new Vec2(Ff * c - Fl * s, Ff * s + Fl * c), true);

    // steering
    const w = body.getAngularVelocity();
    const I = body.getInertia();
    const tauMax = traction * b.halfW * C.TURN_TRACTION + 5;
    let tau;
    if (canDrive) {
      let gyro = 0;
      for (const wp of b.weapons) if (wp.def.spin && !wp.part.dead) gyro = Math.max(gyro, wp.def.spin.gyro * wp.spin);
      const gy = b.mod('gyro');
      if (gy) gyro *= 1 - gy.def.p.gyroCancel;
      const want = b.turn * b.d.turnRate * Math.max(0.3, drivePerf) * slow * (1 - gyro);
      tau = Math.max(-tauMax, Math.min(tauMax, (want - w) * C.TURN_GAIN * I));
    } else {
      tau = Math.max(-tauMax * 0.5, Math.min(tauMax * 0.5, (-w * I) / dt));
    }
    body.applyTorque(tau, true);
  }

  private updateAir(b: Bot, dt: number) {
    if (b.z <= 0 && b.vz <= 0) return;
    b.z += b.vz * dt;
    b.vz -= C.GRAVITY_Z * dt;
    if (b.z > 0) return;
    const impact = Math.abs(b.vz);
    b.z = 0;
    b.vz = 0;
    (b as any).landT = this.t;
    const jump = (b as any).jumping;
    (b as any).jumping = null;
    if (jump) {
      this.explode(b.x, b.y, jump.def.p.radius, { kinetic: jump.def.p.stomp }, b.idx, { src: 'jump stomp', kb: 300, top: true, skip: b.idx, kind: 'stomp' });
      return;
    }
    this.damage(b, { kinetic: impact * C.LANDING_DMG }, { from: this.t - b.lastPushT <= C.PUSH_CREDIT_WINDOW ? b.lastPushBy : ENV, facing: 'bottom', src: 'hard landing', burst: true });
    if (b.pendingFlip && b.alive) {
      b.pendingFlip = false;
      const sm = b.mod('srimech');
      // without a self-righting arm a bot rocks itself back over in its own time (sometimes too late)
      this.applyStatus(b, 'flipped', (sm ? sm.def.p.time : C.FLIP_TIME * this.rng.range(C.FLIP_RAND_MIN, C.FLIP_RAND_MAX)) * b.mods.rightTime, 1, b.lastPushBy);
      this.note(`${b.team} is flipped${b.lastPushBy >= 0 ? ` by ${this.bots[b.lastPushBy].team}` : ''}`);
    }
    b.pendingFlip = false;
  }

  // ───────────────────────── arena events / hazards ─────────────────────────
  private runArenaEvents(dt: number) {
    const g = this.glob;
    g.blackout = Math.max(0, g.blackout - dt);
    g.storm = Math.max(0, g.storm - dt);
    g.slick = Math.max(0, g.slick - dt);
    g.overdrive = Math.max(0, g.overdrive - dt);
    g.surge = Math.max(0, g.surge - dt);
    const evs = this.arena.events;
    while (this.eventIdx < evs.length && evs[this.eventIdx].t <= this.t) {
      const e = evs[this.eventIdx++];
      const dur = e.dur ?? 10;
      switch (e.kind) {
        case 'supply_drop': {
          const cr: Crate = { id: this.nextId++, x: e.x ?? this.cx, y: e.y ?? this.cy, kind: e.crate ?? 'repair' };
          this.crates.push(cr);
          this.ev({ t: this.rt, e: 'crate', id: cr.id, state: 'drop', x: cr.x, y: cr.y, crate: cr.kind });
          break;
        }
        case 'blackout': g.blackout = dur; this.ev({ t: this.rt, e: 'arena', kind: e.kind, dur, text: 'BLACKOUT — sensors down' }); break;
        case 'storm': g.storm = dur; this.ev({ t: this.rt, e: 'arena', kind: e.kind, dur, text: 'SIGNAL STORM — controls lagging' }); break;
        case 'slick': g.slick = dur; g.slickPower = e.power ?? 0.35; this.ev({ t: this.rt, e: 'arena', kind: e.kind, dur, text: 'SLICK FLOOR — grip is down' }); break;
        case 'overdrive': g.overdrive = dur; this.ev({ t: this.rt, e: 'arena', kind: e.kind, dur, text: 'OVERDRIVE — weapons cycle faster' }); break;
        case 'hazard_surge': g.surge = dur; this.ev({ t: this.rt, e: 'arena', kind: e.kind, dur, text: 'HAZARD SURGE — the arena speeds up' }); break;
      }
    }
  }

  hazardPhase(h: HazardDef): 'off' | 'warn' | 'on' {
    if (!h.period) return 'on';
    const ct = (((this.hazClock + (h.phase ?? 0)) % h.period) + h.period) % h.period;
    if (ct < (h.duty ?? 0.3) * h.period) return 'on';
    if (ct > h.period - (h.warn ?? 0)) return 'warn';
    return 'off';
  }

  private hazCycle(h: HazardDef): number { return h.period ? Math.floor((this.hazClock + (h.phase ?? 0)) / h.period) : 0; }

  private updateHazards(dt: number) {
    this.hazClock += dt * (this.glob.surge > 0 ? 2 : 1);
    for (const h of this.arena.hazards) {
      const st = this.hazardPhase(h);
      const prev = this.hazState.get(h.id);
      const edgeOn = st === 'on' && prev !== 'on';
      if (st !== prev) {
        this.hazState.set(h.id, st);
        if (h.period) this.ev({ t: this.rt, e: 'hazard', id: h.id, state: st });
      }
      for (const b of this.bots) {
        if (!b.alive) continue;
        const air = b.z > 0.05;
        const hover = !!b.d.dr.floorImmune;
        const inside = Sim.inShape(h.shape, b.x, b.y);
        const credit = this.t - b.lastPushT <= C.PUSH_CREDIT_WINDOW ? b.lastPushBy : ENV;
        switch (h.kind) {
          case 'pit':
            if (inside && !air && !b.d.dr.crossPits) {
              const by = this.t - b.lastPushT <= C.PUSH_CREDIT_WINDOW ? b.lastPushBy : this.t - b.lastHitT <= 3 ? b.lastHitBy : -1;
              this.eliminate(b, 'pit', by);
            }
            break;
          case 'flame_vent':
            if (st === 'on' && inside && !air) this.damage(b, scaleDmg(h.dmg ?? { thermal: 30 }, dt), { from: credit, facing: 'bottom', src: 'flame vent', hazard: true, heat: (h.power ?? 25) * dt });
            if (edgeOn) this.ignite(h.shape.x, h.shape.y, 1.5, ENV);
            break;
          case 'crusher':
            // the press hits whatever is under it at any moment of the down-stroke, once per stroke
            if (st === 'on' && inside && !air && (edgeOn || C.CRUSH_WHOLE_STROKE) && b.crushedAt !== this.hazCycle(h)) {
              b.crushedAt = this.hazCycle(h);
              this.damage(b, h.dmg ?? { kinetic: 90 }, { from: credit, facing: 'top', src: 'crusher', burst: true, hazard: true });
              this.applyStatus(b, 'stun', 0.6, 1, credit);
            }
            break;
          case 'saw_slot':
            if (st === 'on' && inside && !air && !hover) this.damage(b, scaleDmg(h.dmg ?? { pierce: 28 }, dt), { from: credit, facing: 'bottom', src: 'floor saws', hazard: true });
            break;
          case 'shock_plate':
            if (st === 'on' && inside && !air && !hover) {
              this.damage(b, scaleDmg(h.dmg ?? { electric: 14 }, dt), { from: credit, facing: 'bottom', src: 'shock plate', hazard: true });
              b.energy = Math.max(0, b.energy - (h.power ?? 20) * dt * (b.mod('hardener') ? 0.5 : 1));
            }
            break;
          case 'turntable':
            if (inside && !air && !hover && h.shape.type === 'circle') {
              const rx = b.x - h.shape.x;
              const ry = b.y - h.shape.y;
              const w = h.dir ?? 1;
              const tvx = -ry * w;
              const tvy = rx * w;
              const k = b.mass * 2.5;
              b.body.applyForceToCenter(new Vec2((tvx - b.vx) * k, (tvy - b.vy) * k), true);
              b.body.applyTorque((w - b.body.getAngularVelocity()) * b.body.getInertia() * 2, true);
            }
            break;
          case 'conveyor':
            if (inside && !air && !hover) {
              const sp = h.power ?? 2.5;
              const dx = Math.cos(h.dir ?? 0);
              const dy = Math.sin(h.dir ?? 0);
              const along = b.vx * dx + b.vy * dy;
              const f = Math.max(-1, Math.min(1, (sp - along) / sp)) * b.mass * C.G * 0.5;
              b.body.applyForceToCenter(new Vec2(dx * f, dy * f), true);
            }
            break;
          case 'oil_patch':
            if (inside && !air && !hover) this.applyStatus(b, 'oiled', 0.3, h.power ?? 0.7, ENV);
            break;
          case 'magnet':
            if (inside && !air) this.applyStatus(b, 'slow', 0.2, Math.min(0.85, (h.power ?? 0.5) * Math.min(1.5, Math.max(0.5, b.mass / 150))), ENV);
            break;
          case 'repair_pad':
            if (inside && !air && b.speed < 1 && !(this.sdActive && C.SD_NO_RECHARGE)) b.hull.hp = Math.min(b.hull.maxHp, b.hull.hp + (h.power ?? 6) * dt);
            break;
          case 'spike_wall':
            if (!air && Sim.inShape(h.shape, b.x, b.y, b.radius * 0.8)) {
              this.damage(b, scaleDmg(h.dmg ?? { pierce: 25 }, dt), { from: credit, facing: b.facingOf(h.shape.x, h.shape.y), src: 'spike wall', hazard: true });
            }
            break;
        }
      }
    }
  }

  private updateZones(dt: number) {
    for (const z of this.zones) {
      if (z.t <= 0) continue;
      z.t -= dt;
      if (z.arm > 0) z.arm -= dt;
      const spec = z.spec;
      for (const b of this.bots) {
        if (!b.alive || b.z > 0.05) continue;
        const d = Math.hypot(b.x - z.x, b.y - z.y);
        const hover = !!b.d.dr.floorImmune;
        switch (spec.kind) {
          case 'mine':
            if (z.arm <= 0 && b.idx !== z.owner && !hover && d < 0.9 + b.radius * 0.5) {
              this.explode(z.x, z.y, z.r, spec.dmg ?? { kinetic: 40 }, z.owner, { bottom: true, kb: spec.knockback, src: 'mine', kind: 'mine' });
              z.t = 0;
              this.ev({ t: this.rt, e: 'zone_del', id: z.id, boom: true });
            }
            break;
          case 'oil': case 'glue':
            if (d < z.r && !hover) for (const s of spec.statuses ?? []) this.applyStatus(b, s.kind, Math.max(0.3, s.dur * 0.3), s.power ?? 1, z.owner);
            break;
          case 'caltrops':
            if (d < z.r && !hover && !b.d.dr.caltropImmune) {
              const dealt = this.hurtPart(b, b.drive, (spec.dmg?.pierce ?? 10) * dt, z.owner);
              if (dealt > 0 && z.owner >= 0 && z.owner !== b.idx) { this.dmg[z.owner][b.idx] += dealt; this.bots[z.owner].stats.damageDealt += dealt; b.stats.damageTaken += dealt; this.recordHit(z.owner, b, dealt, 'caltrops', 'bottom', 'pierce'); }
              for (const s of spec.statuses ?? []) this.applyStatus(b, s.kind, 0.3, s.power ?? 1, z.owner);
            }
            break;
          case 'fire': case 'acid': case 'shock':
            if (d < z.r && !(hover && spec.kind !== 'fire')) {
              this.damage(b, scaleDmg(spec.dmg ?? { thermal: 14 }, dt), { from: z.owner === b.idx ? ENV : z.owner, facing: 'bottom', src: spec.kind === 'fire' ? 'fire' : spec.kind, heat: spec.kind === 'fire' ? 10 * dt : 0 });
            }
            break;
          case 'smoke':
            if (d < z.r) this.applyStatus(b, 'blind', 0.3, 1, z.owner);
            break;
          case 'repair':
            if (d < z.r && !(this.sdActive && C.SD_NO_RECHARGE)) b.hull.hp = Math.min(b.hull.maxHp, b.hull.hp + (spec.heal ?? 5) * dt);
            break;
        }
        if (z.t <= 0) break;
      }
      if (z.t <= 0 && spec.kind !== 'mine') this.ev({ t: this.rt, e: 'zone_del', id: z.id });
      else if (z.t <= 0 && spec.kind === 'mine' && z.arm > -900) { /* already reported */ }
    }
    if (this.zones.some((z) => z.t <= 0)) this.zones = this.zones.filter((z) => z.t > 0);
  }

  private updateCrates() {
    for (const cr of this.crates) {
      for (const b of this.bots) {
        if (!b.alive || b.z > 0.05) continue;
        if (Math.hypot(b.x - cr.x, b.y - cr.y) > C.CRATE_RADIUS + b.radius * 0.7) continue;
        switch (cr.kind) {
          case 'repair': b.hull.hp = Math.min(b.hull.maxHp, b.hull.hp + C.CRATE_REPAIR); break;
          case 'energy': b.energy = Math.min(b.d.energy, b.energy + C.CRATE_ENERGY); b.heat = Math.max(0, b.heat - 40); break;
          case 'ammo': for (const w of b.weapons) if (w.def.ammo !== undefined) w.ammo = Math.max(w.ammo, Math.round(w.def.ammo * b.d.ammoMult * 0.6)); break;
          case 'overcharge': b.overcharge = C.CRATE_OVERCHARGE_DUR; break;
          case 'shield': b.tempShield = C.CRATE_SHIELD; break;
        }
        this.ev({ t: this.rt, e: 'crate', id: cr.id, state: 'taken', x: cr.x, y: cr.y, crate: cr.kind, team: b.team });
        this.note(`${b.team} grabs the ${cr.kind} crate`);
        (cr as any).taken = true;
        break;
      }
    }
    if (this.crates.some((c) => (c as any).taken)) this.crates = this.crates.filter((c) => !(c as any).taken);
  }

  private updateProjs(dt: number) {
    for (const p of this.projs) {
      if (p.life <= 0) continue;
      const owner = this.bots[p.owner];
      const def = p.def;
      const ps = def.proj!;
      p.life -= dt;
      if (p.lob) {
        const L = p.lob;
        L.t += dt;
        const k = Math.min(1, L.t / L.total);
        p.x = L.sx + (L.tx - L.sx) * k;
        p.y = L.sy + (L.ty - L.sy) * k;
        p.z = 4 * 3.0 * k * (1 - k) + 0.3;
        if (k >= 1) { this.projHit(p, null, p.x, p.y); p.life = 0; }
        continue;
      }
      if (p.homing >= 0) {
        const tg = this.bots[p.homing];
        if (!tg.alive || tg.cloaked) p.homing = -1;
        else {
          const d = Math.hypot(tg.x - p.x, tg.y - p.y);
          if (!p.flareChecked && d < 7) {
            p.flareChecked = true;
            const fl = tg.mod('flares');
            if (fl && fl.ammo > 0) { fl.ammo--; if (this.rng.chance(fl.def.p.chance)) { p.homing = -1; this.ev({ t: this.rt, e: 'module', team: tg.team, slot: fl.part.key, kind: 'flares', state: 'on' }); } }
            const ecm = tg.mod('ecm');
            if (p.homing >= 0 && ecm && ecm.on && this.rng.chance(ecm.def.p.jam)) p.homing = -1;
          }
          if (p.homing >= 0) {
            const want = Math.atan2(tg.y - p.y, tg.x - p.x);
            const cur = Math.atan2(p.vy, p.vx);
            const dA = Math.max(-ps.homing! * dt, Math.min(ps.homing! * dt, wrapAngle(want - cur)));
            p.vx = Math.cos(cur + dA) * ps.speed;
            p.vy = Math.sin(cur + dA) * ps.speed;
          }
        }
      }
      const nx = p.x + p.vx * dt;
      const ny = p.y + p.vy * dt;
      let hitBot: Bot | null = null;
      let hx = nx;
      let hy = ny;
      let hitStatic = false;
      let bestF = 1.01;
      this.world.rayCast(new Vec2(p.x, p.y), new Vec2(nx, ny), (fx, pt, _n, f) => {
        const ud = fx.getBody().getUserData();
        if (ud instanceof Bot) {
          if (ud.idx === p.owner || !ud.alive || ud.z > C.AIRBORNE_CLEAR) return -1;
          if (!this.hostile(owner, ud)) return -1;
          if (f < bestF) { bestF = f; hitBot = ud; hitStatic = false; hx = pt.x; hy = pt.y; }
          return f;
        }
        if (f < bestF) { bestF = f; hitBot = null; hitStatic = true; hx = pt.x; hy = pt.y; }
        return f;
      });
      if (hitBot || hitStatic) { this.projHit(p, hitBot, hx, hy); p.life = 0; continue; }
      p.x = nx;
      p.y = ny;
      if (p.x < -1 || p.y < -1 || p.x > this.arena.width + 1 || p.y > this.arena.height + 1) p.life = 0;
      if (p.life <= 0 && (ps.radius ?? 0) > 0) this.projHit(p, null, p.x, p.y);
    }
    if (this.projs.some((p) => p.life <= 0)) this.projs = this.projs.filter((p) => p.life > 0);
  }

  private projHit(p: Proj, bot: Bot | null, x: number, y: number) {
    const def = p.def;
    const ps = def.proj!;
    const owner = this.bots[p.owner];
    const dmg = scaleDmg(def.dmg ?? {}, p.scale);
    if (bot) owner.stats.shotsHit++;
    if (def.kind === 'harpoon') {
      if (bot) {
        this.damage(bot, dmg, { from: p.owner, facing: bot.facingOf(p.x, p.y), src: def.name, ap: def.ap, burst: true, projectile: true, x, y });
        const w = owner.weapons.find((ww) => ww.part.key === p.slot);
        if (w && bot.alive && owner.alive && !w.part.dead) { w.tether = bot.idx; w.tetherT = def.tether!.dur; w.tetherLen = this.dist(owner, bot); }
      }
      return;
    }
    if ((ps.radius ?? 0) > 0) {
      this.explode(x, y, ps.radius!, dmg, p.owner, { top: !!ps.lob || def.topAttack, kb: def.knockback, src: def.name, statuses: def.statuses, kind: ps.look ?? 'blast', heat: def.heatDmg });
    } else if (bot) {
      this.damage(bot, dmg, { from: p.owner, facing: def.topAttack ? 'top' : bot.facingOf(p.x, p.y), src: def.name, ap: def.ap, burst: (def.cooldown ?? 0) > 0.5, projectile: true, x, y, heat: def.heatDmg });
      if (def.knockback) this.push(bot, p.vx, p.vy, def.knockback, p.owner);
      for (const s of def.statuses ?? []) this.applyStatus(bot, s.kind, s.dur, s.power ?? 1, p.owner);
    }
    if (ps.zone) this.addZone(ps.zone, x, y, p.owner);
  }

  // ───────────────────────── recording ─────────────────────────
  private sample() {
    const f: ReplayFrame = { t: Math.round(this.t * 1000) / 1000, b: [], p: [] };
    for (const b of this.bots) {
      let flags = 0;
      if (b.alive) flags |= BotFlag.alive;
      if (b.has('stun')) flags |= BotFlag.stunned;
      if (b.has('flipped')) flags |= BotFlag.flipped;
      if (b.has('burn')) flags |= BotFlag.burning;
      let shield = Math.round(b.tempShield);
      for (const m of b.modules) if (m.def.kind === 'shield' && m.on && m.pool > 0 && !m.part.dead) { flags |= BotFlag.shielded; shield += Math.round(m.pool); }
      if (b.tempShield > 0) flags |= BotFlag.shielded;
      if (b.cloaked) flags |= BotFlag.cloaked;
      if (b.modules.some((m) => m.def.kind === 'booster' && m.on)) flags |= BotFlag.boosting;
      if (b.has('lifted')) flags |= BotFlag.lifted;
      if (b.has('overheat')) flags |= BotFlag.overheated;
      if (b.anchored) flags |= BotFlag.anchored;
      if (b.has('slow') || b.has('snare') || b.has('oiled')) flags |= BotFlag.slowed;
      if (b.z > 0.05) flags |= BotFlag.airborne;
      const row = [
        Math.round(b.x * 100), Math.round(b.y * 100), Math.round(wrapAngle(b.angle) * 1000), Math.round(b.z * 100),
        Math.round(b.hull.hp), Math.round(b.energy), Math.round(b.heat), flags, b.intent.rule, shield,
      ];
      for (const w of b.weapons) {
        const primary = w.def.spin ? Math.round(w.spin * 100) : w.firing ? 1 : 0;
        row.push(primary, Math.round(wrapAngle(w.aim) * 1000));
      }
      f.b.push(row);
    }
    for (const p of this.projs) f.p.push(p.id, p.kind, Math.round(p.x * 100), Math.round(p.y * 100), Math.round(p.z * 100));
    this.frames.push(f);
  }
}

export function scaleDmg(d: Dmg, k: number): Dmg {
  const o: Dmg = {};
  for (const ty of DAMAGE_TYPES) if (d[ty]) o[ty] = d[ty]! * k;
  return o;
}

function r2(n: number) { return Math.round(n * 100) / 100; }

function frozenBody(x: number, y: number, angle: number): Body {
  const pos = { x, y };
  const vel = { x: 0, y: 0 };
  return {
    getPosition: () => pos, getAngle: () => angle, getLinearVelocity: () => vel, getAngularVelocity: () => 0,
    getWorldCenter: () => pos, applyLinearImpulse: () => {}, applyForceToCenter: () => {}, applyTorque: () => {},
    setLinearVelocity: () => {}, getInertia: () => 1,
  } as unknown as Body;
}
