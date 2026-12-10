// Runtime bot: parts with HP, weapons, modules, statuses. Physics body is created by the Sim.
import type { Body } from 'planck';
import { CATALOG } from '../data/catalog';
import type {
  ArmorDef, BotBuild, BotMods, Catalog, DamageType, Entrant, Facing, ModuleDef, MountFacing, PartDef, StatusKind,
  Tactics, TeamBattleStats, TeamId, WeaponDef,
} from '../shared/types';
import { derive } from './build';
import { C } from './constants';

export interface PartState {
  key: string;
  def: PartDef;
  hp: number;
  maxHp: number;
  facing?: Facing;
  dead: boolean;
}

export const MOD_KEYS = ['speed', 'accel', 'armourHp', 'hull', 'energy', 'hazardDamage', 'rightTime', 'weaponCooldown', 'push'] as const;

export interface WeaponState {
  part: PartState;
  def: WeaponDef;
  facing: MountFacing;
  /** Mount direction in the bot's local frame (rad). */
  dir: number;
  /** Highlight for a split tesla arc already written. */
  splitNoted?: boolean;
  /** Mount position in the local frame. */
  lx: number;
  ly: number;
  cooldown: number;
  ammo: number;
  spin: number;
  firing: boolean;
  /** Turret/gimbal angle relative to the bot heading. */
  aim: number;
  /** Per-target re-hit timers for spinners. */
  hitCd: Map<number, number>;
  /** Clamp: victim index and remaining hold. */
  holding: number;
  holdT: number;
  /** Harpoon: tethered victim and remaining time. */
  tether: number;
  tetherT: number;
  tetherLen: number;
}

export interface ModuleState {
  part: PartState;
  def: ModuleDef;
  cooldown: number;
  ammo: number;
  on: boolean;
  timer: number;
  /** Shield pool / repair budget remaining. */
  pool: number;
  delay: number;
}

export interface StatusState { t: number; power: number; by: number }

export interface Intent {
  rule: number;
  move: string;
  target: number; // bot index or -1
  to: string;
  range: number;
  speed: number;
  face: 'front' | 'rear' | 'left' | 'right';
  side: 'rear' | 'left' | 'right' | 'any';
  fire: 'all' | 'target' | 'none';
  /** Fixed anchor captured when the rule became active (for hold). */
  ax: number;
  ay: number;
}

export const SIDE_ANGLE: Record<string, number> = { front: 0, left: -Math.PI / 2, right: Math.PI / 2, rear: Math.PI, top: 0 };

export function perfOf(p: PartState | undefined): number {
  if (!p) return 1;
  if (p.dead) return 0;
  return C.PERF_FLOOR + (1 - C.PERF_FLOOR) * (p.hp / p.maxHp);
}

export class Bot {
  idx: number;
  team: TeamId;
  build: BotBuild;
  tactics: Tactics;
  rank: number;
  d: ReturnType<typeof derive>;
  body!: Body;
  halfL: number;
  halfW: number;
  radius: number;
  mass: number;

  parts: PartState[] = [];
  byKey = new Map<string, PartState>();
  hull: PartState;
  plates: Partial<Record<Facing, PartState>> = {};
  weapons: WeaponState[] = [];
  modules: ModuleState[] = [];
  drive: PartState;
  motor: PartState;
  power: PartState;
  controller: PartState;
  sensor?: PartState;

  alive = true;
  energy: number;
  heat = 0;
  z = 0;
  vz = 0;
  pendingFlip = false;
  status = new Map<StatusKind, StatusState>();
  overcharge = 0;
  tempShield = 0;

  /** Velocity just before the last physics step (who was closing on whom). */
  pvx = 0;
  pvy = 0;

  // drive command (set by the brain every step)
  throttle = 0;
  turn = 0;
  strafe = 0;

  // credit tracking
  lastHitBy = -1;
  lastHitT = -99;
  lastPushBy = -1;
  lastPushT = -99;
  recentDmg: { t: number; amt: number; by: number }[] = [];
  lastFoughtT = -99;
  /** Last time this bot dealt damage (passivity clock). */
  lastDealtT = 0;
  passiveNoted = false;
  crushedAt = -1;
  /** Stat multipliers (sponsor perks), 1 when absent; modsApplied = what the entrant carried, after clamping. */
  mods: Required<BotMods> = { speed: 1, accel: 1, armourHp: 1, hull: 1, energy: 1, hazardDamage: 1, rightTime: 1, weaponCooldown: 1, push: 1 };
  modsApplied?: BotMods;
  /** Metres driven under its own power while alive. */
  driven = 0;
  stunImmuneUntil = 0;
  stunImmuneNoted = false;
  campTrail: number[] = []; campAcc = 0; campT = 0; campNoted = false;
  lastFoughtWith = -1;
  immobileT = 0;
  outsideT = 0;
  elimT = -1;

  // brain state
  intent: Intent;
  pending: { at: number; intent: Intent }[] = [];
  nextThink = 0;
  mem: Record<string, number> = {};
  truce = new Map<TeamId, { until: ((h: any) => number) | null; retaliate: boolean; active: boolean; endedBy: 'self' | 'retaliate' | 'natural' | null; endedT: number; mutual?: boolean; dmgAtEnd?: number; takenAtEnd?: number; struck?: boolean; struckT?: number }>();
  path: { x: number; y: number }[] = [];
  pathT = -99;
  pathGoalX = 0;
  pathGoalY = 0;
  orbitDir = 1;
  stuckT = 0;
  stuckX = 0;
  stuckY = 0;
  unstickT = 0;
  unstickTurn = 1;
  ruleSince = 0;
  cloaked = false;

  stats: TeamBattleStats;

  constructor(idx: number, e: Entrant, catalog: Catalog = CATALOG) {
    this.idx = idx;
    this.team = e.team;
    this.build = e.build;
    this.tactics = e.tactics;
    this.rank = e.rank ?? 0;
    this.d = derive(e.build, catalog);
    const d = this.d;
    if (e.mods) {
      const m: BotMods = {};
      for (const k of MOD_KEYS) {
        const v = e.mods[k];
        if (typeof v !== 'number' || !Number.isFinite(v)) continue;
        m[k] = Math.min(C.MOD_MAX, Math.max(C.MOD_MIN, v));
        this.mods[k] = m[k]!;
      }
      this.modsApplied = m;
      d.topSpeed *= this.mods.speed;
      d.energy *= this.mods.energy;
    }
    this.halfL = d.ch.length / 2;
    this.halfW = d.ch.width / 2;
    this.radius = 0.5 * Math.hypot(d.ch.length, d.ch.width) * 0.85;
    this.mass = d.mass;
    for (const s of d.slots) {
      const maxHp = s.def.hp * (s.key === 'hull' ? this.mods.hull : s.def.category === 'armor' ? this.mods.armourHp : 1);
      const hp = Math.max(0, Math.min(maxHp, e.condition?.[s.key] ?? maxHp));
      const ps: PartState = { key: s.key, def: s.def, hp, maxHp, facing: s.facing, dead: hp <= 0 && s.key !== 'hull' };
      this.parts.push(ps);
      this.byKey.set(s.key, ps);
    }
    this.hull = this.byKey.get('hull')!;
    if (this.hull.hp <= 0) this.hull.hp = 1;
    this.drive = this.byKey.get('drive')!;
    this.motor = this.byKey.get('motor')!;
    this.power = this.byKey.get('power')!;
    this.controller = this.byKey.get('controller')!;
    this.sensor = this.byKey.get('sensor');
    for (const ps of this.parts) {
      if (ps.def.category === 'armor' && ps.facing) this.plates[ps.facing] = ps;
      if (ps.key.startsWith('mount.')) {
        const [, f, iStr] = ps.key.split('.');
        const facing = f as MountFacing;
        const i = parseInt(iStr, 10);
        const n = (d.ch.mounts[facing] ?? []).length || 1;
        const off = n > 1 ? (i - (n - 1) / 2) * 0.5 : 0;
        const pos = mountPos(facing, this.halfL, this.halfW, off);
        if (ps.def.category === 'weapon') {
          const def = ps.def as WeaponDef;
          this.weapons.push({
            part: ps, def, facing, dir: SIDE_ANGLE[facing], lx: pos.x, ly: pos.y,
            cooldown: 0, ammo: def.ammo !== undefined ? Math.round(def.ammo * d.ammoMult) : Infinity,
            spin: 0, firing: false, aim: SIDE_ANGLE[facing], hitCd: new Map(),
            holding: -1, holdT: 0, tether: -1, tetherT: 0, tetherLen: 0,
          });
        } else if (ps.def.category === 'module') this.addModule(ps);
      } else if (ps.key.startsWith('bay.')) this.addModule(ps);
    }
    this.energy = d.energy * perfOf(this.power);
    this.intent = { rule: -1, move: 'idle', target: -1, to: '', range: 6, speed: 1, face: 'front', side: 'rear', fire: 'all', ax: 0, ay: 0 };
    this.stats = {
      timeAlive: 0, damageDealt: 0, damageTaken: 0, shotsFired: 0, shotsHit: 0, distance: 0, flips: 0, pitKills: 0,
      ruleTime: (e.tactics.rules ?? []).map(() => 0), bySource: {},
      takenByType: { kinetic: 0, pierce: 0, thermal: 0, electric: 0 }, partsLost: [],
    };
  }

  private addModule(ps: PartState) {
    const def = ps.def as ModuleDef;
    const m: ModuleState = {
      part: ps, def, cooldown: 0,
      ammo: def.ammo !== undefined ? Math.round(def.ammo * (def.kind === 'flares' || def.kind === 'booster' ? this.d.ammoMult : 1)) : Infinity,
      on: false, timer: 0, pool: 0, delay: 0,
    };
    if (def.kind === 'shield') { m.pool = def.p.hp; m.on = true; }
    if (def.kind === 'repair') m.pool = def.p.total;
    this.modules.push(m);
  }

  // ── pose helpers ──
  get x() { return this.body.getPosition().x; }
  get y() { return this.body.getPosition().y; }
  get angle() { return this.body.getAngle(); }
  get vx() { return this.body.getLinearVelocity().x; }
  get vy() { return this.body.getLinearVelocity().y; }
  get speed() { const v = this.body.getLinearVelocity(); return Math.hypot(v.x, v.y); }

  has(kind: StatusKind): boolean { return (this.status.get(kind)?.t ?? 0) > 0; }
  power_(kind: StatusKind): number { const s = this.status.get(kind); return s && s.t > 0 ? s.power : 0; }
  mod(kind: string): ModuleState | undefined { return this.modules.find((m) => m.def.kind === kind && !m.part.dead); }
  get hullFrac() { return Math.max(0, this.hull.hp / this.hull.maxHp); }
  get anchored() { const a = this.mod('anchor'); return !!a && a.on; }
  get invertible() { return this.d.ch.invertible; }
  /** Can the bot move under its own power at all? */
  get mobile() { return !this.drive.dead && !this.motor.dead && !this.controller.dead; }
  get canAct() { return this.alive && !this.has('stun') && !this.has('flipped') && !this.controller.dead; }
  get weaponsOnline() { return this.canAct && !this.has('overheat'); }

  /** Which side facing a world point falls on. */
  facingOf(wx: number, wy: number): Facing {
    const dx = wx - this.x;
    const dy = wy - this.y;
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    const lx = dx * c + dy * s;
    const ly = -dx * s + dy * c;
    if (Math.abs(lx) / this.halfL >= Math.abs(ly) / this.halfW) return lx >= 0 ? 'front' : 'rear';
    return ly >= 0 ? 'right' : 'left';
  }

  plateOf(f: Facing): { ps: PartState; def: ArmorDef } | null {
    const ps = this.plates[f];
    return ps && !ps.dead ? { ps, def: ps.def as ArmorDef } : null;
  }

  noteDamage(t: number, amt: number, by: number, _type?: DamageType) {
    this.recentDmg.push({ t, amt, by });
    if (this.recentDmg.length > 64) this.recentDmg.splice(0, 32);
  }
  dmgSince(t0: number, by = -2): number {
    let s = 0;
    for (const r of this.recentDmg) if (r.t >= t0 && (by === -2 || r.by === by)) s += r.amt;
    return s;
  }
}

export function mountPos(f: MountFacing, halfL: number, halfW: number, off: number) {
  switch (f) {
    case 'front': return { x: halfL, y: off };
    case 'rear': return { x: -halfL, y: off };
    case 'left': return { x: off, y: -halfW };
    case 'right': return { x: off, y: halfW };
    default: return { x: off * 0.6, y: 0 };
  }
}

export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}
