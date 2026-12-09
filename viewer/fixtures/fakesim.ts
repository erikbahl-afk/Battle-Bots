// A deliberately fake battle generator for viewer development. It is NOT the engine: bots follow a scripted
// elimination schedule with toy physics. What matters is that its output follows the Replay contract exactly
// and mirrors the engine's recording conventions (corner origin, y down, aim relative to heading, hit
// aggregation, event kinds), so the viewer is exercised against the whole contract.
import { Rng } from '../../src/shared/rng';
import { TEAMS } from '../../src/shared/teams';
import { BotFlag, FACINGS, MOUNT_FACINGS } from '../../src/shared/types';
import type {
  ArenaDef, BattleResult, BotBuild, BotCondition, DamageType, Elimination, EliminationCause, Facing, HazardDef,
  ModuleKind, MountFacing, PactOutcome, PointsBreakdown, Replay, ReplayBot, ReplayEvent, ReplayFrame, ReplayPart,
  Shape, StatusKind, Tactics, TeamBattleStats, TeamId, WeaponKind, ZoneKind,
} from '../../src/shared/types';
import { CAT, type FxPart } from './catalog';

export const DT = 0.05;
const TAU = Math.PI * 2;
const SIDE: Record<string, number> = { front: 0, left: Math.PI / 2, right: -Math.PI / 2, rear: Math.PI, top: 0 };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const wrap = (a: number) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export interface Doom { team: TeamId; t: number; cause: EliminationCause; by: TeamId | null }
export interface TruceScript {
  a: TeamId;
  b: TeamId;
  mutual: boolean;
  end?: { t: number; state: 'broken' | 'betrayed'; by: TeamId; retaliate?: boolean };
  outcome: PactOutcome['outcome'];
}
export interface Plan {
  id: string;
  seed: number;
  arena: ArenaDef;
  order: TeamId[];
  builds: Record<TeamId, BotBuild>;
  tactics: Record<TeamId, Tactics>;
  condition: Partial<Record<TeamId, BotCondition>>;
  ranks: Partial<Record<TeamId, number>>;
  multiplier: number;
  dooms: Doom[];
  truces: TruceScript[];
  notes: { t: number; text: string }[];
  /** Scripted zones so every ZoneKind shows up somewhere in the fixture. */
  zones?: { t: number; kind: ZoneKind; x: number; y: number; r: number; dur: number }[];
}

export interface SlotInfo { slot: string; id: string; def: FxPart; facing?: Facing }

export function slotList(build: BotBuild): SlotInfo[] {
  const out: SlotInfo[] = [];
  const push = (slot: string, id: string | null | undefined, facing?: Facing) => {
    if (!id) return;
    const def = CAT[id];
    if (!def) throw new Error(`fixture: unknown part ${id}`);
    out.push({ slot, id, def, facing });
  };
  push('hull', build.chassis);
  push('drive', build.drive);
  push('motor', build.motor);
  push('power', build.power);
  push('controller', build.controller);
  push('sensor', build.sensor);
  for (const f of FACINGS) push(`armor.${f}`, build.armor?.[f], f);
  for (const f of MOUNT_FACINGS) (build.mounts?.[f] ?? []).forEach((id, i) => push(`mount.${f}.${i}`, id, f));
  (build.bays ?? []).forEach((id, i) => push(`bay.${i}`, id));
  return out;
}

export function freshCondition(build: BotBuild): BotCondition {
  const c: BotCondition = {};
  for (const s of slotList(build)) c[s.slot] = s.def.hp;
  return c;
}

interface SPart { slot: string; id: string; def: FxPart; hp: number; maxHp: number; facing?: Facing; dead: boolean }
interface SWeapon {
  part: SPart; def: FxPart; kind: WeaponKind; facing: MountFacing; dir: number; lx: number; ly: number;
  cd: number; spin: number; firing: boolean; aim: number; holdT: number; holding: SBot | null;
  tether: SBot | null; tetherT: number; zi: number; lastFire: number; hitCd: Map<number, number>;
}
interface SModule { part: SPart; kind: ModuleKind; on: boolean; cd: number; timer: number; pool: number }
interface Goal { x: number; y: number; speed: number; face: number | null }
interface SBot {
  i: number; team: TeamId; build: BotBuild; tactics: Tactics; ch: FxPart;
  halfL: number; halfW: number; radius: number; mass: number; hover: boolean; strafe: boolean; invertible: boolean;
  topSpeed: number; turnRate: number; accel: number;
  x: number; y: number; vx: number; vy: number; a: number; z: number; vz: number;
  parts: SPart[]; byKey: Map<string, SPart>; hull: SPart; weapons: SWeapon[]; modules: SModule[];
  energy: number; maxEnergy: number; regen: number; heat: number;
  alive: boolean; st: Map<StatusKind, number>;
  tempShield: number; cloaked: boolean;
  target: SBot | null; rule: number; ruleTarget: TeamId | null; nextThink: number; orbitDir: number;
  truce: Map<TeamId, boolean>;
  doom: Doom | null; hull0: number; floor: number;
  lastHitBy: number; lastHitT: number;
  pendingFlip: boolean; immobileT: number; outsideT: number; falling: boolean; jumping: boolean;
  retreatUntil: number; retreatCd: number; override: Goal | null; overrideRule: number; forced: { vx: number; vy: number } | null;
  showboatUntil: number; style: 'kiter' | 'charger' | 'flanker'; range: number; engage: number;
  stats: TeamBattleStats;
}
interface SZone { id: number; kind: ZoneKind; x: number; y: number; r: number; t: number; owner: number; arm: number; tick: number }
interface SProj {
  id: number; owner: number; w: SWeapon; kind: number; x: number; y: number; z: number; vx: number; vy: number; life: number;
  lob: null | { sx: number; sy: number; tx: number; ty: number; t: number; total: number }; homing: SBot | null; flare: boolean;
}
interface SCrate { id: number; x: number; y: number; kind: string; runner: SBot | null; taken: boolean }

function inShape(s: Shape, x: number, y: number, pad = 0): boolean {
  if (s.type === 'circle') return Math.hypot(x - s.x, y - s.y) <= s.r + pad;
  const a = s.angle ?? 0;
  const dx = x - s.x;
  const dy = y - s.y;
  const lx = dx * Math.cos(a) + dy * Math.sin(a);
  const ly = -dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(lx) <= s.w / 2 + pad && Math.abs(ly) <= s.h / 2 + pad;
}
function shapeRadius(s: Shape): number { return s.type === 'circle' ? s.r : Math.hypot(s.w, s.h) / 2; }

const STYLE: Record<TeamId, { style: SBot['style']; range: number; engage: number }> = {
  KOR: { style: 'kiter', range: 7, engage: 11 },
  JPN: { style: 'charger', range: 0, engage: 12 },
  GER: { style: 'charger', range: 0, engage: 7 },
  USA: { style: 'flanker', range: 0, engage: 9 },
  FRA: { style: 'charger', range: 0, engage: 7 },
  BRA: { style: 'kiter', range: 5.5, engage: 12 },
};

export class FakeSim {
  plan: Plan;
  arena: ArenaDef;
  rng: Rng;
  t = 0;
  stepN = 0;
  bots: SBot[] = [];
  frames: ReplayFrame[] = [];
  events: ReplayEvent[] = [];
  zones: SZone[] = [];
  projs: SProj[] = [];
  crates: SCrate[] = [];
  projKinds: string[] = [];
  nextId = 1;
  hazState = new Map<string, 'off' | 'warn' | 'on'>();
  hazClock = 0;
  eventIdx = 0;
  glob = { blackout: 0, storm: 0, slick: 0, overdrive: 0, surge: 0 };
  sdActive = false;
  ringR = Infinity;
  cx: number;
  cy: number;
  dmg: number[][];
  elims: Elimination[] = [];
  highlights: { t: number; text: string }[] = [];
  pairCd = new Map<string, number>();
  hitAgg = new Map<string, { from: number; to: number; x: number; y: number; dmg: number; type: DamageType; facing: Facing; src: string; plate: boolean }>();
  nextFlush = 0;
  endAt = Infinity;
  noteIdx = 0;
  zoneIdx = 0;
  truceDone = new Set<number>();
  retaliations: { t: number; a: TeamId; b: TeamId }[] = [];
  pitOf = new Map<TeamId, HazardDef>();

  constructor(plan: Plan) {
    this.plan = plan;
    this.arena = plan.arena;
    this.rng = new Rng(plan.seed);
    this.cx = this.arena.width / 2;
    this.cy = this.arena.height / 2;
    plan.order.forEach((team, i) => this.bots.push(this.makeBot(i, team)));
    const n = this.bots.length;
    this.dmg = Array.from({ length: n + 1 }, () => new Array(n).fill(0));
    for (const h of this.arena.hazards) this.hazState.set(h.id, h.period ? 'off' : 'on');
    for (const tr of plan.truces) {
      this.bot(tr.a).truce.set(tr.b, true);
      if (tr.mutual) this.bot(tr.b).truce.set(tr.a, true);
    }
    for (const d of plan.dooms) this.bot(d.team).doom = d;
  }

  bot(team: TeamId): SBot { return this.bots.find((b) => b.team === team)!; }
  team(i: number): TeamId | null { return i >= 0 && i < this.bots.length ? this.bots[i].team : null; }
  ev(e: ReplayEvent) { this.events.push(e); }
  note(text: string) { this.highlights.push({ t: Math.round(this.t * 10) / 10, text }); }
  has(b: SBot, k: StatusKind) { return (b.st.get(k) ?? 0) > 0; }
  dist(a: { x: number; y: number }, b: { x: number; y: number }) { return Math.hypot(a.x - b.x, a.y - b.y); }
  hostile(a: SBot, b: SBot) { return a !== b && b.alive && !a.truce.get(b.team); }
  canAct(b: SBot) { return b.alive && !this.has(b, 'stun') && !this.has(b, 'flipped') && !b.byKey.get('controller')!.dead; }
  mobile(b: SBot) { return !b.byKey.get('drive')!.dead && !b.byKey.get('motor')!.dead && !b.byKey.get('controller')!.dead; }
  mod(b: SBot, kind: ModuleKind) { return b.modules.find((m) => m.kind === kind && !m.part.dead); }
  anchored(b: SBot) { const a = this.mod(b, 'anchor'); return !!a && a.on; }

  private makeBot(i: number, team: TeamId): SBot {
    const build = this.plan.builds[team];
    const tactics = this.plan.tactics[team];
    const cond = this.plan.condition[team];
    const ch = CAT[build.chassis];
    const dr = CAT[build.drive];
    const mo = CAT[build.motor];
    const pw = CAT[build.power];
    const halfL = ch.length! / 2;
    const halfW = ch.width! / 2;
    const parts: SPart[] = [];
    const byKey = new Map<string, SPart>();
    let mass = 0;
    for (const s of slotList(build)) {
      const maxHp = s.def.hp;
      const hp = clamp(cond?.[s.slot] ?? maxHp, 0, maxHp);
      const p: SPart = { slot: s.slot, id: s.id, def: s.def, hp, maxHp, facing: s.facing, dead: hp <= 0 && s.slot !== 'hull' };
      parts.push(p);
      byKey.set(s.slot, p);
      mass += s.def.mass;
    }
    const hull = byKey.get('hull')!;
    if (hull.hp <= 0) hull.hp = 1;
    const sp = this.arena.spawns[i % this.arena.spawns.length];
    const massF = clamp(Math.sqrt(110 / mass), 0.6, 1.25);
    const style = STYLE[team];
    const b: SBot = {
      i, team, build, tactics, ch, halfL, halfW, radius: 0.5 * Math.hypot(ch.length!, ch.width!) * 0.85, mass,
      hover: !!dr.hover, strafe: !!dr.strafe, invertible: !!ch.invertible,
      topSpeed: mo.topSpeed! * dr.speed! * massF, turnRate: dr.turn! * massF, accel: clamp(mo.force! / mass, 6, 22),
      x: sp.x, y: sp.y, vx: 0, vy: 0, a: sp.angle, z: 0, vz: 0,
      parts, byKey, hull, weapons: [], modules: [],
      energy: pw.capacity!, maxEnergy: pw.capacity!, regen: pw.regen!, heat: 0,
      alive: true, st: new Map(), tempShield: 0, cloaked: false,
      target: null, rule: -1, ruleTarget: null, nextThink: 0.2 + i * 0.05, orbitDir: i % 2 ? 1 : -1,
      truce: new Map(), doom: null, hull0: hull.hp, floor: 0.22 + 0.05 * i,
      lastHitBy: -1, lastHitT: -99, pendingFlip: false, immobileT: 0, outsideT: 0, falling: false, jumping: false,
      retreatUntil: -1, retreatCd: 0, override: null, overrideRule: -1, forced: null, showboatUntil: -1,
      style: style.style, range: style.range, engage: style.engage,
      stats: {
        timeAlive: 0, damageDealt: 0, damageTaken: 0, shotsFired: 0, shotsHit: 0, distance: 0, flips: 0, pitKills: 0,
        ruleTime: tactics.rules.map(() => 0), bySource: {}, takenByType: { kinetic: 0, pierce: 0, thermal: 0, electric: 0 }, partsLost: [],
      },
    };
    for (const p of parts) {
      const isMount = p.slot.startsWith('mount.');
      if (isMount && p.def.category === 'weapon') {
        const [, f, iStr] = p.slot.split('.');
        const facing = f as MountFacing;
        const idx = parseInt(iStr, 10);
        const n = (ch.mounts?.[facing] ?? []).length || 1;
        const off = n > 1 ? (idx - (n - 1) / 2) * 0.5 : 0;
        let lx = off * 0.6;
        let ly = 0;
        if (facing === 'front') { lx = halfL; ly = off; }
        else if (facing === 'rear') { lx = -halfL; ly = off; }
        else if (facing === 'left') { lx = off; ly = halfW; }
        else if (facing === 'right') { lx = off; ly = -halfW; }
        b.weapons.push({
          part: p, def: p.def, kind: p.def.kind as WeaponKind, facing, dir: SIDE[facing], lx, ly, cd: 1 + this.rng.next() * 2,
          spin: 0, firing: false, aim: SIDE[facing], holdT: 0, holding: null, tether: null, tetherT: 0, zi: 0, lastFire: -9, hitCd: new Map(),
        });
      } else if (p.def.category === 'module') {
        const kind = p.def.kind as ModuleKind;
        const m: SModule = { part: p, kind, on: false, cd: 2 + this.rng.next() * 4, timer: 0, pool: 0 };
        if (kind === 'shield') { m.pool = 120; m.on = true; }
        if (kind === 'battery') { b.maxEnergy += 80; b.energy += 80; b.regen += 2; }
        b.modules.push(m);
      }
    }
    return b;
  }

  // ───────────────────────── geometry helpers ─────────────────────────
  mountWorld(b: SBot, w: SWeapon) {
    const c = Math.cos(b.a);
    const s = Math.sin(b.a);
    return { x: b.x + w.lx * c - w.ly * s, y: b.y + w.lx * s + w.ly * c };
  }
  facingOf(b: SBot, wx: number, wy: number): Facing {
    const dx = wx - b.x;
    const dy = wy - b.y;
    const c = Math.cos(b.a);
    const s = Math.sin(b.a);
    const lx = dx * c + dy * s;
    const ly = -dx * s + dy * c;
    if (Math.abs(lx) / b.halfL >= Math.abs(ly) / b.halfW) return lx >= 0 ? 'front' : 'rear';
    return ly >= 0 ? 'left' : 'right';
  }
  ringAt(t: number): number {
    const sd = this.arena.suddenDeath;
    if (t < sd.start) return Infinity;
    const r0 = Math.hypot(this.arena.width, this.arena.height) / 2;
    const k = Math.min(1, (t - sd.start) / Math.max(1, sd.end - sd.start));
    return r0 + (sd.minRadius - r0) * k;
  }

  // ───────────────────────── damage ─────────────────────────
  damage(target: SBot, amount: number, type: DamageType, o: { from: number; facing: Facing; src: string; x?: number; y?: number; burst?: boolean; direct?: boolean; kill?: boolean }): number {
    if (!target.alive || amount <= 0) return 0;
    const t = this.t;
    let amt = amount * 0.55;
    const attacker = o.from >= 0 ? this.bots[o.from] : null;
    // shields
    if (!o.direct) {
      if (target.tempShield > 0) { const take = Math.min(target.tempShield, amt); target.tempShield -= take; amt -= take; }
      const sh = this.mod(target, 'shield');
      if (sh && sh.on && sh.pool > 0 && amt > 0) {
        const load = amt * (type === 'electric' ? 2 : 1);
        const take = Math.min(sh.pool, load);
        sh.pool -= take;
        sh.timer = 4;
        amt *= 1 - take / load;
        if (sh.pool <= 0) this.ev({ t: r3(t), e: 'module', team: target.team, slot: sh.part.slot, kind: 'shield', state: 'off' });
      }
      if (amt <= 0.01) return 0;
    }
    // pacing: steer every bot towards its scripted fate so the fixture has a watchable arc
    const hf = target.hull.hp;
    const max = target.hull.maxHp;
    const doom = target.doom;
    if (!o.kill) {
      if (!doom) {
        if (hf - amt < max * target.floor) amt *= 0.18;
        amt = Math.min(amt, Math.max(0, hf - max * 0.07));
      } else {
        const expected = target.hull0 * (1 - Math.pow(clamp(t / doom.t, 0, 1), 1.6)) + (doom.cause === 'ko' ? 0 : max * 0.12);
        if (hf > expected + max * 0.07) amt *= 2.2;
        else if (hf < expected - max * 0.04) amt *= 0.25;
        const canDie = doom.cause === 'ko' && t >= doom.t - 0.15 && (attacker?.team === doom.by || t > doom.t + 2.5);
        if (canDie) amt = Math.max(amt, hf + 1);
        else amt = Math.min(amt, Math.max(0, hf - max * 0.06));
      }
    }
    if (amt <= 0.01) return 0;
    let effective = 0;
    const plate = o.direct ? null : target.byKey.get(`armor.${o.facing}`);
    const livePlate = plate && !plate.dead ? plate : null;
    let leak = amt;
    if (livePlate) {
      const blocked = amt * 0.45;
      leak = amt - blocked;
      const before = livePlate.hp;
      this.hurtPart(target, livePlate, blocked * 1.5, o.from, true);
      effective += before - livePlate.hp;
    }
    const before = target.hull.hp;
    target.hull.hp = Math.max(0, target.hull.hp - leak);
    effective += before - target.hull.hp;
    target.stats.takenByType[type] += leak;
    if (!o.direct && this.rng.chance(livePlate ? 0.3 : 0.6)) {
      const comp = this.pickComponent(target, o.facing);
      if (comp) effective += this.hurtPart(target, comp, leak * 0.5, o.from, false);
    }
    if (type === 'thermal') target.heat += leak * 0.6;
    // credit
    const by = o.from === target.i ? -1 : o.from;
    this.dmg[by >= 0 ? by : this.bots.length][target.i] += effective;
    target.stats.damageTaken += effective;
    if (by >= 0) {
      const a = this.bots[by];
      a.stats.damageDealt += effective;
      a.stats.bySource[o.src] = (a.stats.bySource[o.src] ?? 0) + effective;
      target.lastHitBy = by;
      target.lastHitT = t;
    }
    const key = `${by}|${target.i}|${o.src}|${o.facing}`;
    const cur = this.hitAgg.get(key);
    if (cur) { cur.dmg += effective; cur.x = o.x ?? target.x; cur.y = o.y ?? target.y; }
    else this.hitAgg.set(key, { from: by, to: target.i, x: o.x ?? target.x, y: o.y ?? target.y, dmg: effective, type, facing: o.facing, src: o.src, plate: !!livePlate && !livePlate.dead });
    if (o.burst) this.flushHits();
    if (target.hull.hp <= 0 && target.alive) this.eliminate(target, 'ko', by >= 0 ? by : (t - target.lastHitT < 6 ? target.lastHitBy : -1));
    return effective;
  }

  flushHits() {
    for (const h of this.hitAgg.values()) {
      if (h.dmg < 0.5) continue;
      this.ev({ t: r3(this.t), e: 'hit', from: this.team(h.from), to: this.bots[h.to].team, x: r2(h.x), y: r2(h.y), dmg: Math.round(h.dmg * 10) / 10, type: h.type, facing: h.facing, src: h.src, plate: h.plate });
    }
    this.hitAgg.clear();
  }

  pickComponent(target: SBot, f: Facing): SPart | null {
    const c: SPart[] = [];
    const add = (p?: SPart) => { if (p && !p.dead) c.push(p); };
    for (const p of target.parts) if (p.slot.startsWith(`mount.${f}.`)) add(p);
    const bays = target.parts.filter((p) => p.slot.startsWith('bay.'));
    const k = target.byKey;
    switch (f) {
      case 'front': add(k.get('sensor')); add(k.get('controller')); break;
      case 'rear': add(k.get('motor')); add(k.get('power')); break;
      case 'left': case 'right': add(k.get('drive')); break;
      case 'top': add(k.get('controller')); add(k.get('sensor')); bays.forEach(add); break;
      case 'bottom': add(k.get('drive')); add(k.get('power')); add(k.get('motor')); bays.forEach(add); break;
    }
    return c.length ? this.rng.pick(c) : null;
  }

  /** `lethal` false keeps drive-train parts barely alive so only the script can immobilise a bot. */
  hurtPart(target: SBot, p: SPart, amt: number, from: number, lethal: boolean): number {
    if (p.dead || amt <= 0) return 0;
    const vital = p.slot === 'drive' || p.slot === 'motor' || p.slot === 'controller' || p.slot === 'power';
    const before = p.hp;
    p.hp = Math.max(0, p.hp - amt);
    if (vital && !lethal) p.hp = Math.max(p.maxHp * 0.12, p.hp);
    if (before / p.maxHp >= 0.5 && p.hp / p.maxHp < 0.5 && p.hp > 0) {
      this.ev({ t: r3(this.t), e: 'part', team: target.team, slot: p.slot, name: p.def.name, state: 'damaged' });
    }
    if (p.hp <= 0) this.destroyPart(target, p, from);
    return before - p.hp;
  }

  destroyPart(target: SBot, p: SPart, from: number) {
    if (p.dead) return;
    p.dead = true;
    p.hp = 0;
    target.stats.partsLost.push(p.def.name);
    this.ev({ t: r3(this.t), e: 'part', team: target.team, slot: p.slot, name: p.def.name, state: 'destroyed' });
    if (p.def.category !== 'armor') this.note(`${target.team} loses its ${p.def.name}`);
    if (p.def.category === 'module' && p.def.kind === 'ammo') {
      this.ev({ t: r3(this.t), e: 'boom', x: r2(target.x), y: r2(target.y), r: 1.2, kind: 'ammo' });
      this.damage(target, 20, 'kinetic', { from, facing: 'bottom', src: 'ammo cook-off', direct: true, burst: true });
    }
    for (const b of this.bots) for (const w of b.weapons) {
      if (b === target && w.part === p) { w.holding = null; w.tether = null; w.firing = false; }
    }
  }

  applyStatus(target: SBot, kind: StatusKind, dur: number, by = -1) {
    if (!target.alive || dur <= 0) return;
    if (kind === 'flipped' && target.invertible) return;
    const cur = target.st.get(kind) ?? 0;
    const fresh = cur <= 0;
    if (cur < dur) target.st.set(kind, dur);
    // The engine only reports the dramatic statuses; the fixture reports every kind so the viewer sees them all.
    if (fresh && dur >= 0.3) this.ev({ t: r3(this.t), e: 'status', team: target.team, kind, dur: r2(dur), by: this.team(by) });
  }

  push(target: SBot, dx: number, dy: number, dv: number) {
    if (!target.alive || this.anchored(target)) return;
    const len = Math.hypot(dx, dy) || 1;
    target.vx += (dx / len) * dv;
    target.vy += (dy / len) * dv;
  }

  launch(target: SBot, vz: number, flipChance: number, by: number) {
    if (!target.alive || this.anchored(target) || target.z > 0.05) return;
    target.vz = vz * clamp(Math.sqrt(110 / target.mass), 0.55, 1.3);
    target.z = 0.02;
    if (!target.invertible && this.rng.chance(flipChance)) { target.pendingFlip = true; if (by >= 0) this.bots[by].stats.flips++; }
    if (by >= 0) { target.lastHitBy = by; target.lastHitT = this.t; }
  }

  explode(x: number, y: number, radius: number, dmg: number, type: DamageType, owner: number, o: { src: string; kind: string; top?: boolean; bottom?: boolean; kb?: number; skip?: number; status?: { kind: StatusKind; dur: number } }) {
    this.ev({ t: r3(this.t), e: 'boom', x: r2(x), y: r2(y), r: radius, kind: o.kind });
    for (const b of this.bots) {
      if (!b.alive || b.i === o.skip) continue;
      const d = Math.hypot(b.x - x, b.y - y);
      if (d > radius + b.radius * 0.7) continue;
      const fall = 1 - 0.5 * Math.min(1, d / radius);
      const facing: Facing = o.top ? 'top' : o.bottom ? 'bottom' : this.facingOf(b, x, y);
      if (dmg > 0) this.damage(b, dmg * fall, type, { from: owner, facing, src: o.src, burst: true, x: b.x, y: b.y });
      if (o.kb) this.push(b, b.x - x || 0.01, b.y - y, o.kb * fall);
      if (o.status) this.applyStatus(b, o.status.kind, o.status.dur, owner);
    }
    if (type === 'thermal') this.ignite(x, y, radius, owner);
  }

  ignite(x: number, y: number, radius: number, owner: number) {
    for (const z of this.zones) {
      if (z.kind !== 'oil' || z.t <= 0) continue;
      if (Math.hypot(z.x - x, z.y - y) > z.r + radius) continue;
      this.ev({ t: r3(this.t), e: 'zone_del', id: z.id });
      z.t = 0;
      this.addZone('fire', z.r, 7, z.x, z.y, owner);
    }
  }

  addZone(kind: ZoneKind, radius: number, dur: number, x: number, y: number, owner: number): SZone {
    x = clamp(x, 0.3, this.arena.width - 0.3);
    y = clamp(y, 0.3, this.arena.height - 0.3);
    const z: SZone = { id: this.nextId++, kind, x, y, r: radius, t: dur, owner, arm: kind === 'mine' ? 1.2 : 0, tick: 0 };
    this.zones.push(z);
    this.ev({ t: r3(this.t), e: 'zone_add', id: z.id, zone: kind, x: r2(x), y: r2(y), r: radius, dur, owner: this.team(owner) });
    return z;
  }

  eliminate(b: SBot, cause: EliminationCause, by: number) {
    if (!b.alive) return;
    b.alive = false;
    if (cause !== 'pit') b.hull.hp = 0;
    if (by === b.i) by = -1;
    this.flushHits();
    this.elims.push({ team: b.team, t: r2(this.t), cause, by: this.team(by) });
    this.ev({ t: r3(this.t), e: 'ko', team: b.team, by: this.team(by), cause, x: r2(b.x), y: r2(b.y) });
    const how = cause === 'pit' ? 'drops into the pit' : cause === 'countout' ? 'is counted out' : cause === 'sudden_death' ? 'is consumed by the ring' : 'is destroyed';
    this.note(by >= 0 ? `${b.team} ${how} — finished by ${this.bots[by].team}` : `${b.team} ${how}`);
    if (by >= 0 && cause === 'pit') this.bots[by].stats.pitKills++;
    if (cause === 'pit') b.falling = true;
    b.vx = 0; b.vy = 0; b.forced = null; b.override = null;
    for (const o of this.bots) for (const w of o.weapons) {
      if (w.holding === b || o === b) { w.holding = null; if (o !== b) w.cd = 5; w.firing = w.kind === 'spinner' ? w.firing : false; }
      if (w.tether === b || o === b) w.tether = null;
    }
    for (const m of b.modules) m.on = false;
    b.cloaked = false;
    b.tempShield = 0;
    const dm = this.mod(b, 'deadman');
    if (dm && cause !== 'pit') this.explode(b.x, b.y, 4, 50, 'kinetic', b.i, { src: "dead man's switch", kb: 5, kind: 'deadman', skip: b.i });
    if (by >= 0) {
      const killer = this.bots[by];
      const sb = this.mod(killer, 'showboat');
      if (sb) { killer.showboatUntil = this.t + 2; this.ev({ t: r3(this.t), e: 'module', team: killer.team, slot: sb.part.slot, kind: 'showboat', state: 'on' }); }
    }
    if (this.bots.filter((x) => x.alive).length <= 1 && this.endAt === Infinity) this.endAt = this.t + 2.5;
  }

  // ───────────────────────── scripted beats ─────────────────────────
  private scripts() {
    const t = this.t;
    const notes = this.plan.notes;
    while (this.noteIdx < notes.length && notes[this.noteIdx].t <= t) this.ev({ t: r3(t), e: 'note', text: notes[this.noteIdx++].text });
    const zs = this.plan.zones ?? [];
    while (this.zoneIdx < zs.length && zs[this.zoneIdx].t <= t) { const z = zs[this.zoneIdx++]; this.addZone(z.kind, z.r, z.dur, z.x, z.y, -1); }

    this.plan.truces.forEach((tr, idx) => {
      if (!tr.end || this.truceDone.has(idx) || t < tr.end.t) return;
      this.truceDone.add(idx);
      const a = this.bot(tr.a);
      const b = this.bot(tr.b);
      if (!a.alive || !b.alive) return;
      const by = tr.end.by;
      const other = by === tr.a ? tr.b : tr.a;
      this.bot(by).truce.delete(other);
      this.ev({ t: r3(t), e: 'truce', a: by, b: other, state: tr.end.state });
      if (tr.end.state === 'betrayed') this.note(`${by} betrays its pact with ${other}`);
      else { this.bot(other).truce.delete(by); this.note(`Truce between ${tr.a} and ${tr.b} is over`); }
      if (tr.end.retaliate !== false && tr.end.state === 'betrayed') this.retaliations.push({ t: t + 1.6, a: other, b: by });
    });
    for (const r of this.retaliations) {
      if (r.t > t || r.t < 0) continue;
      r.t = -1;
      const a = this.bot(r.a);
      if (!a.alive || !this.bot(r.b).alive) continue;
      a.truce.delete(r.b);
      this.ev({ t: r3(t), e: 'truce', a: r.a, b: r.b, state: 'retaliated' });
    }

    for (const d of this.plan.dooms) {
      const v = this.bot(d.team);
      if (!v.alive) continue;
      const by = d.by ? this.bot(d.by) : null;
      const lead = d.t - t;
      if (d.cause === 'pit') {
        if (lead > 11) continue;
        let pit = this.pitOf.get(d.team);
        if (!pit) {
          let bd = Infinity;
          for (const h of this.arena.hazards) if (h.kind === 'pit') { const dd = this.dist(v, h.shape); if (dd < bd) { bd = dd; pit = h; } }
          if (!pit) continue;
          this.pitOf.set(d.team, pit);
        }
        const s = pit.shape;
        const pr = s.type === 'circle' ? s.r : Math.min(s.w, s.h) / 2;
        let ux = this.cx - s.x;
        let uy = this.cy - s.y;
        const ul = Math.hypot(ux, uy) || 1;
        ux /= ul; uy /= ul;
        if (lead > 1.25) {
          v.override = { x: s.x + ux * (pr + 2.4), y: s.y + uy * (pr + 2.4), speed: 1, face: null };
          v.overrideRule = 4;
        } else {
          v.override = null;
          const dx = s.x - v.x;
          const dy = s.y - v.y;
          const dl = Math.hypot(dx, dy) || 1;
          v.forced = { vx: (dx / dl) * 4.4, vy: (dy / dl) * 4.4 };
          this.applyStatus(v, 'lifted', 0.3, by ? by.i : -1);
        }
        if (by && by.alive) {
          by.overrideRule = 3;
          by.override = lead > 2.6
            ? { x: s.x + ux * (pr + 6.5), y: s.y + uy * (pr + 6.5), speed: 1, face: null }
            : { x: v.x, y: v.y, speed: 1.5, face: null };
          if (lead <= 1.25) { v.lastHitBy = by.i; v.lastHitT = t; }
        }
        if (inShape(s, v.x, v.y, -0.15) || lead < -2) {
          if (by && by.alive) { by.override = null; by.overrideRule = -1; }
          this.eliminate(v, 'pit', by && by.alive ? by.i : -1);
        }
      } else if (d.cause === 'countout') {
        if (lead <= 8.2 && !v.byKey.get('drive')!.dead) {
          const p = v.byKey.get('drive')!;
          const src = by && by.alive ? by.i : -1;
          if (src >= 0) this.damage(v, 14, 'thermal', { from: src, facing: 'left', src: by!.weapons[0]?.def.name ?? 'collision', burst: true });
          this.destroyPart(v, p, src);
          this.ev({ t: r3(t), e: 'note', text: `${TEAMS[v.team].country} has lost drive — the count is on` });
        }
      } else if (d.cause === 'sudden_death') {
        if (lead <= 16) {
          const fx = v.x < this.cx ? 2.6 : this.arena.width - 2.6;
          const fy = v.y < this.cy ? 2.6 : this.arena.height - 2.6;
          v.override = { x: fx, y: fy, speed: 1, face: null };
          v.overrideRule = 0;
        }
        if (lead <= 7 && !v.byKey.get('motor')!.dead) {
          const src = v.lastHitBy >= 0 && this.bots[v.lastHitBy].alive ? v.lastHitBy : -1;
          this.destroyPart(v, v.byKey.get('motor')!, src);
        }
      } else if (d.cause === 'ko') {
        if (lead <= -5) this.damage(v, 999, 'kinetic', { from: by && by.alive ? by.i : -1, facing: 'top', src: by?.weapons[0]?.def.name ?? 'collision', burst: true, kill: true });
      }
    }
  }

  private focusFor(b: SBot): SBot | null {
    for (const d of this.plan.dooms) {
      if (d.by !== b.team || d.cause === 'sudden_death') continue;
      const v = this.bot(d.team);
      const lead = d.t - this.t;
      if (v.alive && lead < 9 && !b.truce.get(v.team)) return v;
    }
    return null;
  }

  // ───────────────────────── arena ─────────────────────────
  private arenaEvents(dt: number) {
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
      const rt = r3(this.t);
      switch (e.kind) {
        case 'supply_drop': {
          const cr: SCrate = { id: this.nextId++, x: e.x ?? this.cx, y: e.y ?? this.cy, kind: e.crate ?? 'repair', runner: null, taken: false };
          this.crates.push(cr);
          this.ev({ t: rt, e: 'crate', id: cr.id, state: 'drop', x: cr.x, y: cr.y, crate: cr.kind });
          let bd = Infinity;
          for (const b of this.bots) {
            if (!b.alive || (b.doom && b.doom.t - this.t < 14) || this.focusFor(b)) continue;
            const d = this.dist(b, cr);
            if (d < bd) { bd = d; cr.runner = b; }
          }
          break;
        }
        case 'blackout': g.blackout = dur; this.ev({ t: rt, e: 'arena', kind: e.kind, dur, text: 'BLACKOUT — sensors down' }); break;
        case 'storm': g.storm = dur; this.ev({ t: rt, e: 'arena', kind: e.kind, dur, text: 'SIGNAL STORM — controls lagging' }); break;
        case 'slick': g.slick = dur; this.ev({ t: rt, e: 'arena', kind: e.kind, dur, text: 'SLICK FLOOR — grip is down' }); break;
        case 'overdrive': g.overdrive = dur; this.ev({ t: rt, e: 'arena', kind: e.kind, dur, text: 'OVERDRIVE — weapons cycle faster' }); break;
        case 'hazard_surge': g.surge = dur; this.ev({ t: rt, e: 'arena', kind: e.kind, dur, text: 'HAZARD SURGE — the arena speeds up' }); break;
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

  private hazards(dt: number) {
    this.hazClock += dt * (this.glob.surge > 0 ? 2 : 1);
    for (const h of this.arena.hazards) {
      const st = this.hazardPhase(h);
      const prev = this.hazState.get(h.id);
      const edgeOn = st === 'on' && prev !== 'on';
      if (st !== prev) {
        this.hazState.set(h.id, st);
        if (h.period) this.ev({ t: r3(this.t), e: 'hazard', id: h.id, state: st });
      }
      for (const b of this.bots) {
        if (!b.alive) continue;
        const air = b.z > 0.05;
        const inside = inShape(h.shape, b.x, b.y);
        const credit = this.t - b.lastHitT <= 5 ? b.lastHitBy : -1;
        switch (h.kind) {
          case 'flame_vent':
            if (st === 'on' && inside && !air) { this.damage(b, 30 * dt, 'thermal', { from: credit, facing: 'bottom', src: 'flame vent' }); this.applyStatus(b, 'burn', 1.5, credit); b.heat += 25 * dt; }
            if (edgeOn) this.ignite(h.shape.x, h.shape.y, 1.5, -1);
            break;
          case 'crusher':
            if (edgeOn && inside && !air) { this.damage(b, 90, 'kinetic', { from: credit, facing: 'top', src: 'crusher', burst: true }); this.applyStatus(b, 'stun', 0.6, credit); }
            break;
          case 'saw_slot':
            if (st === 'on' && inside && !air && !b.hover) this.damage(b, 28 * dt, 'pierce', { from: credit, facing: 'bottom', src: 'floor saws' });
            break;
          case 'shock_plate':
            if (st === 'on' && inside && !air && !b.hover) { this.damage(b, 14 * dt, 'electric', { from: credit, facing: 'bottom', src: 'shock plate' }); b.energy = Math.max(0, b.energy - 20 * dt); if (this.rng.chance(dt * 0.8)) this.applyStatus(b, 'stun', 0.5, credit); }
            break;
          case 'turntable':
            if (inside && !air && !b.hover && h.shape.type === 'circle') {
              const w = h.dir ?? 1;
              const rx = b.x - h.shape.x;
              const ry = b.y - h.shape.y;
              b.vx += (-ry * w - b.vx) * Math.min(1, 2.5 * dt);
              b.vy += (rx * w - b.vy) * Math.min(1, 2.5 * dt);
              b.a = wrap(b.a + w * dt * 0.8);
            }
            break;
          case 'conveyor':
            if (inside && !air && !b.hover) { const sp = h.power ?? 2.5; b.vx += Math.cos(h.dir ?? 0) * sp * dt * 2.5; b.vy += Math.sin(h.dir ?? 0) * sp * dt * 2.5; }
            break;
          case 'oil_patch':
            if (inside && !air && !b.hover) this.applyStatus(b, 'oiled', 0.3, -1);
            break;
          case 'magnet':
            if (inside && !air) this.applyStatus(b, 'slow', 0.3, -1);
            break;
          case 'repair_pad':
            if (inside && !air && Math.hypot(b.vx, b.vy) < 1) b.hull.hp = Math.min(b.hull.maxHp, b.hull.hp + (h.power ?? 6) * dt);
            break;
          case 'spike_wall':
            if (!air && inShape(h.shape, b.x, b.y, b.radius * 0.8)) this.damage(b, 25 * dt, 'pierce', { from: credit, facing: this.facingOf(b, h.shape.x, h.shape.y), src: 'spike wall' });
            break;
          default: break;
        }
      }
    }
  }

  private zonesStep(dt: number) {
    for (const z of this.zones) {
      if (z.t <= 0) continue;
      z.t -= dt;
      if (z.arm > 0) z.arm -= dt;
      for (const b of this.bots) {
        if (!b.alive || b.z > 0.05) continue;
        const d = Math.hypot(b.x - z.x, b.y - z.y);
        switch (z.kind) {
          case 'mine':
            if (z.arm <= 0 && b.i !== z.owner && !b.hover && d < 0.9 + b.radius * 0.5 && !(z.owner >= 0 && this.bots[z.owner].truce.get(b.team))) {
              this.explode(z.x, z.y, z.r, 60, 'kinetic', z.owner, { bottom: true, kb: 4, src: 'mine', kind: 'mine' });
              z.t = 0;
              this.ev({ t: r3(this.t), e: 'zone_del', id: z.id, boom: true });
            }
            break;
          case 'oil': if (d < z.r && !b.hover) this.applyStatus(b, 'oiled', 0.5, z.owner); break;
          case 'glue': if (d < z.r && !b.hover) this.applyStatus(b, 'slow', 0.5, z.owner); break;
          case 'caltrops':
            if (d < z.r && !b.hover && b.ch.shape !== 'tri' && CAT[b.build.drive].kind === 'wheels') { this.hurtPart(b, b.byKey.get('drive')!, 12 * dt, z.owner, false); this.applyStatus(b, 'slow', 0.4, z.owner); }
            break;
          case 'fire': case 'acid': case 'shock':
            if (d < z.r && !(b.hover && z.kind !== 'fire')) {
              this.damage(b, 14 * dt, z.kind === 'shock' ? 'electric' : 'thermal', { from: z.owner === b.i ? -1 : z.owner, facing: 'bottom', src: z.kind });
              if (z.kind === 'fire') this.applyStatus(b, 'burn', 1.2, z.owner);
            }
            break;
          case 'smoke': if (d < z.r) this.applyStatus(b, 'blind', 0.5, z.owner); break;
          case 'repair': if (d < z.r) b.hull.hp = Math.min(b.hull.maxHp, b.hull.hp + 5 * dt); break;
        }
        if (z.t <= 0) break;
      }
      // like the engine, mines that simply time out are not reported
      if (z.t <= 0 && z.kind !== 'mine') this.ev({ t: r3(this.t), e: 'zone_del', id: z.id });
    }
    if (this.zones.some((z) => z.t <= 0)) this.zones = this.zones.filter((z) => z.t > 0);
  }

  private cratesStep() {
    for (const cr of this.crates) {
      for (const b of this.bots) {
        if (!b.alive || b.z > 0.05) continue;
        if (Math.hypot(b.x - cr.x, b.y - cr.y) > 0.9 + b.radius * 0.7) continue;
        switch (cr.kind) {
          case 'repair': b.hull.hp = Math.min(b.hull.maxHp, b.hull.hp + 90); break;
          case 'energy': b.energy = Math.min(b.maxEnergy, b.energy + 150); b.heat = Math.max(0, b.heat - 40); break;
          case 'shield': b.tempShield = 80; break;
          default: break;
        }
        this.ev({ t: r3(this.t), e: 'crate', id: cr.id, state: 'taken', x: cr.x, y: cr.y, crate: cr.kind, team: b.team });
        this.note(`${b.team} grabs the ${cr.kind} crate`);
        cr.taken = true;
        break;
      }
    }
    if (this.crates.some((c) => c.taken)) this.crates = this.crates.filter((c) => !c.taken);
  }

  // ───────────────────────── brain ─────────────────────────
  private think(b: SBot) {
    const t = this.t;
    b.nextThink = t + 0.25;
    let tg: SBot | null = this.focusFor(b);
    if (!tg) {
      let best = Infinity;
      for (const o of this.bots) {
        if (!this.hostile(b, o)) continue;
        const d = this.dist(b, o);
        if (o.cloaked && d > 4) continue;
        const score = d * (b.style === 'kiter' ? 0.5 + o.hull.hp / o.hull.maxHp : 1) * (o === b.target ? 0.8 : 1);
        if (score < best) { best = score; tg = o; }
      }
    }
    b.target = tg;
    const hf = b.hull.hp / b.hull.maxHp;
    let rule = 4;
    const crate = this.crates.find((c) => c.runner === b);
    if (hf < 0.3 && t > b.retreatCd && b.overrideRule < 0) { b.retreatUntil = t + 4.5; b.retreatCd = t + 24; }
    if (b.overrideRule >= 0) rule = b.overrideRule;
    else if (t < b.retreatUntil) rule = 0;
    else if (this.sdActive && Math.hypot(b.x - this.cx, b.y - this.cy) > this.ringR - 3.5) rule = 1;
    else if (crate) rule = 2;
    else if (tg && this.dist(b, tg) < b.engage) rule = 3;
    rule = Math.min(rule, b.tactics.rules.length - 1);
    const tt = rule === 3 || rule === 4 ? tg?.team ?? null : null;
    if (rule !== b.rule || tt !== b.ruleTarget) {
      b.rule = rule;
      b.ruleTarget = tt;
      this.ev({ t: r3(t), e: 'rule', team: b.team, idx: rule, label: b.tactics.rules[rule]?.label ?? `rule ${rule}`, target: tt });
    }
  }

  private goal(b: SBot): Goal {
    if (b.override) return b.override;
    const tg = b.target;
    const here: Goal = { x: b.x, y: b.y, speed: 0, face: null };
    switch (b.rule) {
      case 0: {
        const pad = this.arena.hazards.find((h) => h.kind === 'repair_pad');
        if (pad && b.team !== 'JPN' && b.team !== 'BRA') return { x: pad.shape.x, y: pad.shape.y, speed: 1, face: null };
        let ax = 0;
        let ay = 0;
        for (const o of this.bots) if (o !== b && o.alive) { const d = Math.max(1, this.dist(b, o)); ax += (b.x - o.x) / (d * d); ay += (b.y - o.y) / (d * d); }
        const l = Math.hypot(ax, ay) || 1;
        return { x: clamp(b.x + (ax / l) * 5, 2.5, this.arena.width - 2.5), y: clamp(b.y + (ay / l) * 5, 2.5, this.arena.height - 2.5), speed: 1, face: null };
      }
      case 1: {
        const a = (b.i / this.bots.length) * TAU;
        const r = Math.min(this.arena.suddenDeath.minRadius * 0.55, this.ringR * 0.4);
        return { x: this.cx + Math.cos(a) * r, y: this.cy + Math.sin(a) * r, speed: 1, face: tg ? Math.atan2(tg.y - b.y, tg.x - b.x) : null };
      }
      case 2: {
        const cr = this.crates.find((c) => c.runner === b);
        return cr ? { x: cr.x, y: cr.y, speed: 1, face: null } : here;
      }
      default: break;
    }
    if (!tg) return here;
    const dx = tg.x - b.x;
    const dy = tg.y - b.y;
    const d = Math.hypot(dx, dy) || 1;
    const face = Math.atan2(dy, dx);
    if (b.rule === 4 && b.style !== 'charger') {
      // stalk: close to a loose range
      const want = b.style === 'kiter' ? b.range + 2 : 9;
      if (d > want) return { x: tg.x, y: tg.y, speed: 0.8, face };
      return { x: b.x - (dy / d) * b.orbitDir * 3, y: b.y + (dx / d) * b.orbitDir * 3, speed: 0.5, face };
    }
    if (b.style === 'kiter') {
      const R = b.range;
      if (d < R - 1.5) return { x: b.x - (dx / d) * 4, y: b.y - (dy / d) * 4, speed: 1, face };
      if (d > R + 1.5) return { x: tg.x, y: tg.y, speed: 1, face };
      if (b.strafe) return { x: b.x - (dy / d) * b.orbitDir * 3, y: b.y + (dx / d) * b.orbitDir * 3, speed: 0.6, face };
      return { x: b.x, y: b.y, speed: 0, face };
    }
    if (b.style === 'flanker') {
      const bx = tg.x - Math.cos(tg.a) * 2.4;
      const by = tg.y - Math.sin(tg.a) * 2.4;
      if (Math.hypot(bx - b.x, by - b.y) > 1.6 && d > 2.2) return { x: bx, y: by, speed: 1, face: null };
    }
    return { x: tg.x, y: tg.y, speed: b.rule === 4 ? 0.75 : 1, face };
  }

  private move(b: SBot, dt: number) {
    if (!b.alive) {
      if (b.falling) b.z = Math.max(-2.5, b.z - 3.2 * dt);
      return;
    }
    // vertical
    if (b.z > 0 || b.vz > 0) {
      b.z += b.vz * dt;
      b.vz -= 14 * dt;
      if (b.z <= 0) {
        const impact = Math.abs(b.vz);
        b.z = 0;
        b.vz = 0;
        if (b.jumping) {
          b.jumping = false;
          this.explode(b.x, b.y, 1.5, 25, 'kinetic', b.i, { src: 'jump stomp', kb: 3, top: true, skip: b.i, kind: 'stomp' });
        } else {
          this.damage(b, impact * 4.5, 'kinetic', { from: this.t - b.lastHitT < 5 ? b.lastHitBy : -1, facing: 'bottom', src: 'hard landing', burst: true });
          if (b.pendingFlip && b.alive) {
            const sm = this.mod(b, 'srimech');
            this.applyStatus(b, 'flipped', sm ? 1.2 : 6, b.lastHitBy);
            if (sm) this.ev({ t: r3(this.t + 0.05), e: 'module', team: b.team, slot: sm.part.slot, kind: 'srimech', state: 'on' });
            this.note(`${b.team} is flipped${b.lastHitBy >= 0 ? ` by ${this.bots[b.lastHitBy].team}` : ''}`);
          }
        }
        b.pendingFlip = false;
      }
    }
    const air = b.z > 0.05;
    const sp0 = Math.hypot(b.vx, b.vy);
    if (b.forced) {
      b.vx = b.forced.vx;
      b.vy = b.forced.vy;
      b.a = wrap(b.a + 2.5 * dt);
    } else if (air) {
      b.vx *= 1 - 0.05 * dt;
      b.vy *= 1 - 0.05 * dt;
      b.a = wrap(b.a + (b.pendingFlip ? 3 : 1) * dt);
    } else {
      const canDrive = this.canAct(b) && this.mobile(b) && !this.anchored(b) && !this.has(b, 'lifted');
      let slow = 1;
      if (this.has(b, 'slow')) slow *= 0.45;
      if (this.has(b, 'snare')) slow *= 0.3;
      if (this.has(b, 'overheat')) slow *= 0.5;
      const boost = this.mod(b, 'booster');
      if (boost && boost.on) slow *= 1.9;
      let grip = b.hover ? 0.3 : 1;
      if (this.has(b, 'oiled') || this.glob.slick > 0) grip *= 0.3;
      if (!canDrive) {
        const k = Math.max(0, 1 - (this.anchored(b) ? 12 : 3.5) * grip * dt);
        b.vx *= k;
        b.vy *= k;
        if (b.showboatUntil > this.t) b.a = wrap(b.a + 9 * dt);
      } else if (b.showboatUntil > this.t) {
        b.vx *= 1 - 4 * dt;
        b.vy *= 1 - 4 * dt;
        b.a = wrap(b.a + 9 * dt);
      } else {
        let g = this.goal(b);
        g = this.avoid(b, g);
        const dx = g.x - b.x;
        const dy = g.y - b.y;
        const d = Math.hypot(dx, dy);
        const want = Math.min(b.topSpeed * g.speed * slow, d * 2.5);
        const dir = Math.atan2(dy, dx);
        let dvx: number;
        let dvy: number;
        let wantA: number;
        if (b.strafe) {
          dvx = Math.cos(dir) * want;
          dvy = Math.sin(dir) * want;
          wantA = g.face ?? (d > 0.5 ? dir : b.a);
        } else {
          wantA = d > 0.7 ? dir : g.face ?? b.a;
          const err = wrap(wantA - b.a);
          const fwd = d > 0.7 ? want * Math.max(0, Math.cos(err)) : 0;
          dvx = Math.cos(b.a) * fwd;
          dvy = Math.sin(b.a) * fwd;
        }
        let gyro = 0;
        for (const w of b.weapons) if (w.kind === 'spinner' && !w.part.dead) gyro = Math.max(gyro, 0.3 * w.spin);
        const turn = b.turnRate * Math.max(0.4, slow > 1 ? 1 : slow) * (1 - gyro) * dt;
        b.a = wrap(b.a + clamp(wrap(wantA - b.a), -turn, turn));
        const ax = dvx - b.vx;
        const ay = dvy - b.vy;
        const al = Math.hypot(ax, ay);
        const lim = b.accel * grip * (slow > 1 ? 1.8 : 1) * dt;
        const k = al > lim ? lim / al : 1;
        b.vx += ax * k;
        b.vy += ay * k;
      }
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.stats.distance += sp0 * dt;
    // walls
    const r = b.radius * 0.85;
    const W = this.arena.width;
    const H = this.arena.height;
    let slam = 0;
    if (b.x < r) { b.x = r; slam = Math.max(slam, -b.vx); b.vx = Math.abs(b.vx) * 0.25; }
    if (b.x > W - r) { b.x = W - r; slam = Math.max(slam, b.vx); b.vx = -Math.abs(b.vx) * 0.25; }
    if (b.y < r) { b.y = r; slam = Math.max(slam, -b.vy); b.vy = Math.abs(b.vy) * 0.25; }
    if (b.y > H - r) { b.y = H - r; slam = Math.max(slam, b.vy); b.vy = -Math.abs(b.vy) * 0.25; }
    if (slam > 4.5) this.damage(b, (slam - 3) * 3, 'kinetic', { from: this.t - b.lastHitT < 5 ? b.lastHitBy : -1, facing: this.facingOf(b, b.x + b.vx, b.y + b.vy), src: 'wall slam', burst: true });
    if (!air) {
      for (const o of this.arena.obstacles) {
        const hit = this.pushOut(o.shape, b, r);
        if (hit && o.kind === 'bumper' && (this.pairCd.get(`bump${b.i}`) ?? 0) <= this.t) {
          this.pairCd.set(`bump${b.i}`, this.t + 0.5);
          this.push(b, b.x - o.shape.x, b.y - o.shape.y, 5);
          this.ev({ t: r3(this.t), e: 'boom', x: r2((b.x + o.shape.x) / 2), y: r2((b.y + o.shape.y) / 2), r: 0.8, kind: 'bumper' });
        }
      }
      if (!b.hover && !b.forced) for (const h of this.arena.hazards) if (h.kind === 'pit') this.pushOut(h.shape, b, 0.35);
    }
  }

  /** Nudge the goal sideways when a solid obstacle or pit sits on the straight line to it. */
  private avoid(b: SBot, g: Goal): Goal {
    const dx = g.x - b.x;
    const dy = g.y - b.y;
    const d = Math.hypot(dx, dy);
    if (d < 1) return g;
    const ux = dx / d;
    const uy = dy / d;
    const look = Math.min(d, 5);
    const solids: Shape[] = this.arena.obstacles.map((o) => o.shape);
    if (!b.hover && !b.forced) for (const h of this.arena.hazards) if (h.kind === 'pit') solids.push(h.shape);
    for (const s of solids) {
      const ox = s.x - b.x;
      const oy = s.y - b.y;
      const along = ox * ux + oy * uy;
      if (along < 0 || along > look) continue;
      const perp = -ox * uy + oy * ux;
      const R = shapeRadius(s) + b.radius + 0.4;
      if (Math.abs(perp) > R) continue;
      const side = perp > 0 ? -1 : 1;
      return { x: s.x + -uy * side * (R + 0.9), y: s.y + ux * side * (R + 0.9), speed: g.speed, face: g.face };
    }
    return g;
  }

  private pushOut(s: Shape, b: SBot, r: number): boolean {
    if (s.type === 'circle') {
      const dx = b.x - s.x;
      const dy = b.y - s.y;
      const d = Math.hypot(dx, dy) || 0.001;
      if (d >= s.r + r) return false;
      b.x = s.x + (dx / d) * (s.r + r);
      b.y = s.y + (dy / d) * (s.r + r);
      const vn = b.vx * (dx / d) + b.vy * (dy / d);
      if (vn < 0) { b.vx -= vn * (dx / d); b.vy -= vn * (dy / d); }
      return true;
    }
    const a = s.angle ?? 0;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const dx = b.x - s.x;
    const dy = b.y - s.y;
    let lx = dx * c + dy * sn;
    let ly = -dx * sn + dy * c;
    const qx = Math.abs(lx) - s.w / 2;
    const qy = Math.abs(ly) - s.h / 2;
    if (qx > r || qy > r) return false;
    let nx = 0;
    let ny = 0;
    if (qx <= 0 && qy <= 0) {
      if (qx > qy) { nx = Math.sign(lx) || 1; lx = nx * (s.w / 2 + r); } else { ny = Math.sign(ly) || 1; ly = ny * (s.h / 2 + r); }
    } else {
      const ex = Math.max(qx, 0);
      const ey = Math.max(qy, 0);
      const dd = Math.hypot(ex, ey);
      if (dd >= r) return false;
      nx = (ex / (dd || 1)) * Math.sign(lx);
      ny = (ey / (dd || 1)) * Math.sign(ly);
      const cxl = clamp(lx, -s.w / 2, s.w / 2);
      const cyl = clamp(ly, -s.h / 2, s.h / 2);
      lx = cxl + nx * r;
      ly = cyl + ny * r;
    }
    b.x = s.x + lx * c - ly * sn;
    b.y = s.y + lx * sn + ly * c;
    const wnx = nx * c - ny * sn;
    const wny = nx * sn + ny * c;
    const vn = b.vx * wnx + b.vy * wny;
    if (vn < 0) { b.vx -= vn * wnx; b.vy -= vn * wny; }
    return true;
  }

  private collide() {
    const bs = this.bots;
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
      const a = bs[i];
      const b = bs[j];
      if (!a.alive || !b.alive || a.z > 0.5 || b.z > 0.5) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 0.001;
      const min = (a.radius + b.radius) * 0.82;
      if (d >= min) continue;
      const nx = dx / d;
      const ny = dy / d;
      const over = min - d;
      const ma = this.anchored(a) ? a.mass * 20 : a.mass;
      const mb = this.anchored(b) ? b.mass * 20 : b.mass;
      const held = a.weapons.some((w) => w.holding === b) || b.weapons.some((w) => w.holding === a);
      a.x -= nx * over * (mb / (ma + mb));
      a.y -= ny * over * (mb / (ma + mb));
      b.x += nx * over * (ma / (ma + mb));
      b.y += ny * over * (ma / (ma + mb));
      const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (closing <= 0 || held) continue;
      const jimp = (1.25 * closing) / (1 / ma + 1 / mb);
      a.vx -= (jimp / ma) * nx; a.vy -= (jimp / ma) * ny;
      b.vx += (jimp / mb) * nx; b.vy += (jimp / mb) * ny;
      const px = a.x + nx * a.radius * 0.8;
      const py = a.y + ny * a.radius * 0.8;
      this.wedge(a, b, px, py);
      this.wedge(b, a, px, py);
      const key = `${i}:${j}`;
      if (closing < 2.4 || (this.pairCd.get(key) ?? 0) > this.t) continue;
      this.pairCd.set(key, this.t + 0.4);
      this.ram(a, b, closing * (ma / (ma + mb)) * 2, px, py);
      this.ram(b, a, closing * (mb / (ma + mb)) * 2, px, py);
    }
  }

  private ram(att: SBot, vic: SBot, dv: number, px: number, py: number) {
    if (dv < 1.2 || !this.hostile(att, vic)) return;
    const fa = this.facingOf(att, px, py);
    const fv = this.facingOf(vic, px, py);
    let amt = Math.min(70, (dv - 1.2) * 6);
    const ram = att.weapons.find((w) => w.kind === 'ram' && !w.part.dead && w.facing === fa);
    if (ram) amt *= 2.2;
    if (amt < 1) return;
    this.damage(vic, amt, ram ? 'pierce' : 'kinetic', { from: att.i, facing: fv, src: ram ? ram.def.name : 'collision', burst: true, x: px, y: py });
    const plate = vic.byKey.get(`armor.${fv}`);
    if (plate && !plate.dead && plate.id === 'ar_reactive' && vic.alive && att.alive) {
      this.ev({ t: r3(this.t), e: 'boom', x: r2(px), y: r2(py), r: 1.2, kind: 'reactive' });
      this.damage(att, 35, 'kinetic', { from: vic.i, facing: fa, src: 'reactive armour', burst: true, x: att.x, y: att.y });
      this.push(att, att.x - vic.x, att.y - vic.y, 3);
    }
    if (plate && !plate.dead && plate.id === 'ar_spiked' && att.alive) this.damage(att, 16, 'pierce', { from: vic.i, facing: fa, src: 'spiked armour', burst: true, x: att.x, y: att.y });
  }

  private wedge(att: SBot, vic: SBot, px: number, py: number) {
    const fa = this.facingOf(att, px, py);
    const has = att.weapons.some((w) => (w.kind === 'wedge' || w.kind === 'flipper' || w.part.id === 'wp_plow') && !w.part.dead && w.facing === fa) || (att.ch.shape === 'wedge' && fa === 'front');
    if (!has || this.has(att, 'flipped') || att.z > 0.05 || this.anchored(vic) || !this.hostile(att, vic)) return;
    if (vic.ch.shape === 'wedge') return;
    this.applyStatus(vic, 'lifted', 0.35, att.i);
  }

  // ───────────────────────── per-bot upkeep ─────────────────────────
  private updateBot(b: SBot, dt: number) {
    const t = this.t;
    b.stats.timeAlive = t;
    if (b.rule >= 0 && b.rule < b.stats.ruleTime.length) b.stats.ruleTime[b.rule] += dt;
    for (const [k, v] of b.st) {
      if (v <= 0) continue;
      b.st.set(k, v - dt);
      if (k === 'burn') this.damage(b, 5 * dt, 'thermal', { from: b.lastHitBy, facing: 'bottom', src: 'burning', direct: true });
    }
    b.energy = Math.min(b.maxEnergy, b.energy + b.regen * dt);
    const sink = this.mod(b, 'heatsink');
    b.heat = Math.max(0, b.heat - (sink ? 13 : 5) * dt);
    const cap = sink ? 140 : 100;
    if (b.heat >= cap && !this.has(b, 'overheat')) {
      this.applyStatus(b, 'overheat', 3, b.lastHitBy);
      b.heat = cap * 0.65;
      this.note(`${b.team} overheats`);
    }
    // modules
    for (const m of b.modules) {
      if (m.part.dead) { m.on = false; continue; }
      if (m.cd > 0) m.cd -= dt;
      const tg = b.target;
      const d = tg ? this.dist(b, tg) : 99;
      const act = this.canAct(b);
      const setOn = (on: boolean) => { if (m.on !== on) { m.on = on; this.ev({ t: r3(t), e: 'module', team: b.team, slot: m.part.slot, kind: m.kind, state: on ? 'on' : 'off' }); } };
      const pulse = () => this.ev({ t: r3(t), e: 'module', team: b.team, slot: m.part.slot, kind: m.kind, state: 'on' });
      switch (m.kind) {
        case 'shield':
          m.on = b.energy > 2 && !this.has(b, 'stun');
          if (m.on) {
            if (m.timer > 0) m.timer -= dt;
            else if (m.pool < 120) { const before = m.pool; m.pool = Math.min(120, m.pool + 10 * dt); if (before <= 0 && m.pool > 0) this.ev({ t: r3(t), e: 'module', team: b.team, slot: m.part.slot, kind: 'shield', state: 'on' }); }
          }
          break;
        case 'cloak':
          if (m.on) { m.timer -= dt; if (m.timer <= 0 || b.weapons.some((w) => w.firing && w.kind !== 'spinner')) { setOn(false); m.cd = 12; } }
          else if (act && m.cd <= 0 && d > 6 && b.energy > 40) { m.timer = 5; setOn(true); }
          break;
        case 'booster':
          if (m.on) { m.timer -= dt; if (m.timer <= 0) { setOn(false); m.cd = 8; } }
          else if (act && m.cd <= 0 && b.rule === 3 && d > 5 && d < 14) { m.timer = 1.2; setOn(true); }
          break;
        case 'anchor':
          if (m.on) { m.timer -= dt; if (m.timer <= 0 || d > 3.2) { setOn(false); m.cd = 9; } }
          else if (act && m.cd <= 0 && d < 2.0 && b.overrideRule < 0) { m.timer = 2.6; setOn(true); }
          break;
        case 'coolant':
          if (act && m.cd <= 0 && b.heat > 60) { b.heat = Math.max(0, b.heat - 70); m.cd = 15; pulse(); }
          break;
        case 'jump':
          if (act && m.cd <= 0 && b.z <= 0 && b.energy > 20 && d < 4.5 && d > 1.5 && !b.forced && !b.override) {
            b.energy -= 20; b.vz = 6; b.z = 0.02; b.jumping = true; m.cd = 9;
            b.vx += Math.cos(b.a) * 4; b.vy += Math.sin(b.a) * 4;
            pulse();
          }
          break;
        case 'repair':
          if (b.hull.hp < b.hull.maxHp * 0.7 && m.pool < 150 && b.energy > 2) {
            b.hull.hp = Math.min(b.hull.maxHp, b.hull.hp + 3 * dt); m.pool += 3 * dt;
            if (!m.on) setOn(true);
          } else if (m.on) setOn(false);
          break;
        case 'ecm': {
          const on = act && b.energy > 5;
          if (on !== m.on) setOn(on);
          if (on && this.stepN % 10 === 0) for (const o of this.bots) if (this.hostile(b, o) && this.dist(b, o) <= 9) this.applyStatus(o, 'jam', 0.6, b.i);
          break;
        }
        case 'downforce': { const on = act && b.energy > 5; if (on !== m.on) setOn(on); break; }
        default: break;
      }
    }
    b.cloaked = !!b.modules.find((m) => m.kind === 'cloak' && m.on);
    // sudden death ring burns the hull directly (no hit events, like the engine)
    if (this.ringR !== Infinity) {
      const d = Math.hypot(b.x - this.cx, b.y - this.cy);
      if (d > this.ringR) {
        b.outsideT += dt;
        let dps = this.arena.suddenDeath.dps * (1 + 0.8 * b.outsideT);
        if (b.doom?.cause === 'sudden_death') {
          const left = Math.max(0.3, b.doom.t - t);
          dps = Math.max(dps * 0.2, b.hull.hp / left);
        } else dps = Math.min(dps, Math.max(0, (b.hull.hp - b.hull.maxHp * 0.07) / dt));
        b.hull.hp = Math.max(0, b.hull.hp - dps * dt);
        b.stats.damageTaken += dps * dt;
        if (b.hull.hp <= 0) this.eliminate(b, 'sudden_death', t - b.lastHitT <= 6 ? b.lastHitBy : -1);
      } else b.outsideT = Math.max(0, b.outsideT - dt);
    }
    if (!b.alive) return;
    // count-out
    if (!this.mobile(b)) b.immobileT += dt; else b.immobileT = 0;
    if (b.doom?.cause === 'countout' && b.immobileT >= 8) this.eliminate(b, 'countout', b.doom.by && this.bot(b.doom.by).alive ? this.bot(b.doom.by).i : b.lastHitBy);
  }

  // ───────────────────────── weapons ─────────────────────────
  private fireEvent(b: SBot, w: SWeapon, ang: number) {
    if (this.t - w.lastFire < 0.3) return;
    w.lastFire = this.t;
    const m = this.mountWorld(b, w);
    this.ev({ t: r3(this.t), e: 'fire', team: b.team, slot: w.part.slot, kind: w.kind, x: r2(m.x), y: r2(m.y), angle: r2(ang) });
  }

  private valid(b: SBot, w: SWeapon, o: SBot, melee: boolean, arc: number): boolean {
    if (!this.hostile(b, o)) return false;
    if (o.cloaked && this.dist(b, o) > 4) return false;
    if (melee && o.z > 0.5) return false;
    const dx = o.x - b.x;
    const dy = o.y - b.y;
    const dist = Math.hypot(dx, dy);
    const edge = w.facing === 'left' || w.facing === 'right' ? b.halfW : b.halfL;
    const reach = melee ? edge + w.def.range! + o.radius : w.def.range! + o.radius * 0.5;
    if (dist > reach) return false;
    if (arc < TAU - 0.01) {
      const off = Math.abs(wrap(Math.atan2(dy, dx) - (b.a + w.dir)));
      const allow = arc / 2 + Math.atan2(o.radius * (melee ? 0.9 : 0.3), Math.max(dist, 0.1));
      if (off > allow) return false;
    }
    return true;
  }

  private pick(b: SBot, w: SWeapon, melee: boolean, arc: number): SBot | null {
    const tg = b.target;
    if (tg && this.valid(b, w, tg, melee, arc)) return tg;
    let best: SBot | null = null;
    let bd = Infinity;
    for (const o of this.bots) {
      if (o === b || !o.alive) continue;
      const d = this.dist(b, o);
      if (d < bd && this.valid(b, w, o, melee, arc)) { bd = d; best = o; }
    }
    return best;
  }

  private weaponsStep(b: SBot, dt: number) {
    const online = this.canAct(b) && !this.has(b, 'overheat') && b.z <= 0.5;
    const rate = this.glob.overdrive > 0 ? 1.4 : 1;
    for (const w of b.weapons) {
      const def = w.def;
      if (w.part.dead) { w.firing = false; w.spin = 0; w.holding = null; w.tether = null; continue; }
      if (w.cd > 0) w.cd -= dt * rate;
      const ready = online && w.cd <= 0;
      switch (w.kind) {
        case 'ram': case 'wedge': break;
        case 'spinner': {
          const powered = online && b.energy > 1;
          if (powered) { w.spin = Math.min(1, w.spin + (dt / def.spinUp!) * rate); b.energy -= 2 * dt; }
          else w.spin = Math.max(0, w.spin - dt / (def.spinUp! * 1.5));
          for (const [k, v] of w.hitCd) if (v > 0) w.hitCd.set(k, v - dt);
          w.firing = w.spin > 0.05;
          if (!online || w.spin < 0.25) break;
          for (const o of this.bots) {
            if (o === b || !o.alive || (w.hitCd.get(o.i) ?? 0) > 0) continue;
            if (!this.valid(b, w, o, true, def.arc!)) continue;
            const e = w.spin * w.spin;
            const dx = o.x - b.x;
            const dy = o.y - b.y;
            const d = Math.hypot(dx, dy) || 1;
            this.damage(o, def.dmg! * e, 'kinetic', { from: b.i, facing: this.facingOf(o, b.x, b.y), src: def.name, burst: true, x: b.x + (dx / d) * (d - o.radius * 0.6), y: b.y + (dy / d) * (d - o.radius * 0.6) });
            this.push(o, dx, dy, 7 * w.spin);
            this.push(b, -dx, -dy, 3 * w.spin);
            if (def.vz) this.launch(o, def.vz * w.spin, 0.3 * w.spin, b.i);
            w.spin *= def.retain!;
            w.hitCd.set(o.i, 0.45);
            b.stats.shotsFired++;
            b.stats.shotsHit++;
            this.fireEvent(b, w, Math.atan2(dy, dx));
            break;
          }
          break;
        }
        case 'hammer': case 'flipper': {
          if (!ready) break;
          const tg = this.pick(b, w, true, def.arc!);
          if (!tg) break;
          this.strike(b, w, tg);
          break;
        }
        case 'tesla': {
          if (def.cd) {
            if (!ready) break;
            const tg = this.pick(b, w, true, def.arc!);
            if (!tg) break;
            this.strike(b, w, tg);
            break;
          }
          w.firing = false;
          if (!online || b.energy < 1) break;
          const tg = this.pick(b, w, false, def.arc!);
          if (!tg) break;
          w.firing = true;
          b.energy -= 7 * dt;
          w.aim = wrap(Math.atan2(tg.y - b.y, tg.x - b.x) - b.a);
          this.damage(tg, def.dmg! * dt, 'electric', { from: b.i, facing: this.facingOf(tg, b.x, b.y), src: def.name, x: tg.x, y: tg.y });
          tg.energy = Math.max(0, tg.energy - 14 * dt);
          if (this.rng.chance(0.25 * dt)) this.applyStatus(tg, 'stun', 0.5, b.i);
          const m = this.mountWorld(b, w);
          this.ev({ t: r3(this.t), e: 'beam', team: b.team, slot: w.part.slot, x1: r2(m.x), y1: r2(m.y), x2: r2(tg.x), y2: r2(tg.y), kind: 'arc' });
          break;
        }
        case 'saw': {
          w.firing = false;
          if (!online) break;
          const tg = this.pick(b, w, true, def.arc!);
          if (!tg) break;
          w.firing = true;
          this.damage(tg, def.dmg! * dt, 'pierce', { from: b.i, facing: this.facingOf(tg, b.x, b.y), src: def.name, x: (b.x + tg.x) / 2, y: (b.y + tg.y) / 2 });
          break;
        }
        case 'flamer': {
          w.firing = false;
          if (!online) break;
          const first = this.pick(b, w, false, def.arc!);
          if (!first) break;
          w.firing = true;
          b.heat += 9 * dt;
          for (const o of this.bots) {
            if (o === b || !o.alive || !this.valid(b, w, o, false, def.arc!)) continue;
            const fall = 1 - 0.4 * Math.min(1, this.dist(b, o) / def.range!);
            this.damage(o, def.dmg! * dt * fall, 'thermal', { from: b.i, facing: this.facingOf(o, b.x, b.y), src: def.name, x: o.x, y: o.y });
            o.heat += 14 * dt * fall;
            this.applyStatus(o, 'burn', 1.5, b.i);
          }
          if (this.stepN % 4 === 0) {
            const a = b.a + w.dir;
            this.ignite(b.x + Math.cos(a) * def.range! * 0.6, b.y + Math.sin(a) * def.range! * 0.6, def.range! * 0.4, b.i);
            this.fireEvent(b, w, a);
          }
          break;
        }
        case 'gun': case 'harpoon': {
          if (w.kind === 'harpoon' && w.tether) { this.tetherStep(b, w, dt); break; }
          const arc = def.turret ?? def.arc!;
          const tg = online ? this.pick(b, w, false, arc) : null;
          if (!tg) { w.aim += wrap(w.dir - w.aim) * Math.min(1, dt * 2); break; }
          const m = this.mountWorld(b, w);
          const dist = Math.hypot(tg.x - m.x, tg.y - m.y);
          const tof = dist / def.pspeed!;
          const px = tg.x + tg.vx * tof;
          const py = tg.y + tg.vy * tof;
          const rel = wrap(Math.atan2(py - m.y, px - m.x) - b.a);
          const slew = def.slew ?? 6;
          w.aim = wrap(w.aim + clamp(wrap(rel - w.aim), -slew * dt, slew * dt));
          if (Math.abs(wrap(w.aim - w.dir)) > arc / 2) w.aim = wrap(w.dir + Math.sign(wrap(w.aim - w.dir)) * (arc / 2));
          const aligned = Math.abs(wrap(w.aim - rel)) < 0.07 + (def.blast ? 0.1 : 0) + (def.homing ? 0.5 : 0);
          if (!ready || !aligned) break;
          const err = 0.05 * (this.has(b, 'jam') ? 3 : 1);
          const n = def.pellets ?? 1;
          for (let i = 0; i < n; i++) {
            const ang = b.a + w.aim + this.rng.gauss() * err + (n > 1 ? (i - (n - 1) / 2) * 0.12 : 0);
            this.spawnProj(b, w, m.x, m.y, ang, tg, px + this.rng.gauss() * dist * err * 0.6, py + this.rng.gauss() * dist * err * 0.6);
          }
          w.cd = def.cd ?? 1;
          b.stats.shotsFired += n;
          this.fireEvent(b, w, b.a + w.aim);
          break;
        }
        case 'beam': {
          w.firing = false;
          const arc = def.turret ?? def.arc!;
          const tg = online && b.energy > 2 ? this.pick(b, w, false, arc) : null;
          if (!tg) { w.aim += wrap(w.dir - w.aim) * Math.min(1, dt * 2); break; }
          const m = this.mountWorld(b, w);
          const rel = wrap(Math.atan2(tg.y - m.y, tg.x - m.x) - b.a);
          const slew = def.slew ?? 6;
          w.aim = wrap(w.aim + clamp(wrap(rel - w.aim), -slew * dt, slew * dt));
          if (Math.abs(wrap(w.aim - rel)) > 0.12) break;
          w.firing = true;
          b.energy -= 9 * dt;
          b.heat += 7 * dt;
          const d = Math.hypot(tg.x - m.x, tg.y - m.y);
          const onTarget = Math.abs(wrap(w.aim - rel)) < Math.atan2(tg.radius, Math.max(d, 0.5)) + 0.03;
          const a = b.a + w.aim;
          const len = onTarget ? d : def.range!;
          if (onTarget) { this.damage(tg, def.dmg! * dt, 'thermal', { from: b.i, facing: this.facingOf(tg, m.x, m.y), src: def.name, x: tg.x, y: tg.y }); tg.heat += 8 * dt; }
          this.ev({ t: r3(this.t), e: 'beam', team: b.team, slot: w.part.slot, x1: r2(m.x), y1: r2(m.y), x2: r2(m.x + Math.cos(a) * len), y2: r2(m.y + Math.sin(a) * len), kind: 'laser' });
          break;
        }
        case 'deployer': {
          if (!ready) break;
          let near = Infinity;
          for (const o of this.bots) if (this.hostile(b, o)) near = Math.min(near, this.dist(b, o));
          if (near > 9) break;
          const a = b.a + w.dir;
          const m = this.mountWorld(b, w);
          const x = m.x + Math.cos(a) * 0.9;
          const y = m.y + Math.sin(a) * 0.9;
          const kind = def.zone!;
          if (this.zones.some((z) => z.owner === b.i && z.kind === kind && Math.hypot(z.x - x, z.y - y) < def.zr! * 1.3)) break;
          this.addZone(kind, def.zr!, def.zdur!, x, y, b.i);
          w.cd = def.cd ?? 4;
          b.stats.shotsFired++;
          this.fireEvent(b, w, a);
          break;
        }
        case 'emp': {
          if (!ready || b.energy < 50) break;
          let foes = 0;
          for (const o of this.bots) if (this.hostile(b, o) && this.dist(b, o) < def.range! * 0.85) foes++;
          if (!foes) break;
          b.energy -= 50;
          w.cd = def.cd ?? 12;
          b.stats.shotsFired++;
          this.ev({ t: r3(this.t), e: 'boom', x: r2(b.x), y: r2(b.y), r: def.range!, kind: 'emp' });
          for (const o of this.bots) {
            if (o === b || !o.alive || this.dist(b, o) > def.range! + o.radius * 0.5) continue;
            const sh = this.mod(o, 'shield');
            if (sh) { if (sh.pool > 0) this.ev({ t: r3(this.t), e: 'module', team: o.team, slot: sh.part.slot, kind: 'shield', state: 'off' }); sh.pool = 0; sh.timer = 6; }
            o.tempShield = 0;
            this.damage(o, def.dmg!, 'electric', { from: b.i, facing: this.facingOf(o, b.x, b.y), src: def.name, burst: true, x: o.x, y: o.y });
            this.applyStatus(o, 'stun', this.mod(o, 'hardener') ? 0.8 : 2, b.i);
            o.energy = Math.max(0, o.energy - 40);
            b.stats.shotsHit++;
          }
          break;
        }
        case 'clamp': {
          if (w.holding) {
            const v = w.holding;
            w.holdT -= dt;
            if (!v.alive || !this.canAct(b) || w.holdT <= 0) { w.holding = null; w.firing = false; w.cd = def.cd ?? 5; break; }
            w.firing = true;
            this.applyStatus(v, def.dmg ? 'slow' : 'lifted', 0.25, b.i);
            const hx = b.x + Math.cos(b.a + w.dir) * (b.halfL + v.radius * 0.8);
            const hy = b.y + Math.sin(b.a + w.dir) * (b.halfL + v.radius * 0.8);
            v.x += (hx - v.x) * Math.min(1, 8 * dt);
            v.y += (hy - v.y) * Math.min(1, 8 * dt);
            v.vx = b.vx; v.vy = b.vy;
            if (def.dmg) this.damage(v, def.dmg * dt, 'pierce', { from: b.i, facing: this.facingOf(v, b.x, b.y), src: def.name, x: (b.x + v.x) / 2, y: (b.y + v.y) / 2 });
            break;
          }
          w.firing = false;
          if (!ready) break;
          const tg = this.pick(b, w, true, def.arc!);
          if (!tg || this.anchored(tg) || tg.forced) break;
          w.holding = tg;
          w.holdT = 3.2;
          b.stats.shotsFired++;
          b.stats.shotsHit++;
          this.fireEvent(b, w, Math.atan2(tg.y - b.y, tg.x - b.x));
          this.note(`${b.team} grabs ${tg.team}`);
          break;
        }
        default: break;
      }
    }
  }

  private strike(b: SBot, w: SWeapon, tg: SBot) {
    const def = w.def;
    w.cd = def.cd ?? 1;
    b.stats.shotsFired++;
    b.stats.shotsHit++;
    const dx = tg.x - b.x;
    const dy = tg.y - b.y;
    const facing: Facing = w.kind === 'hammer' ? 'top' : this.facingOf(tg, b.x, b.y);
    if (def.dmg) this.damage(tg, def.dmg, def.dtype ?? 'kinetic', { from: b.i, facing, src: def.name, burst: true, x: tg.x - dx * 0.3, y: tg.y - dy * 0.3 });
    if (w.kind === 'flipper') { this.push(tg, dx, dy, 4); this.launch(tg, def.vz ?? 6, 0.7, b.i); }
    if (w.kind === 'hammer' && this.rng.chance(0.25)) this.applyStatus(tg, 'stun', 0.7, b.i);
    if (w.kind === 'tesla') { this.applyStatus(tg, 'stun', 0.5, b.i); tg.energy = Math.max(0, tg.energy - 12); }
    this.fireEvent(b, w, Math.atan2(dy, dx));
  }

  private tetherStep(b: SBot, w: SWeapon, dt: number) {
    const v = w.tether!;
    w.tetherT -= dt;
    if (!v.alive || w.tetherT <= 0 || !b.alive) { w.tether = null; w.cd = w.def.cd ?? 8; w.firing = false; return; }
    w.firing = true;
    const dx = v.x - b.x;
    const dy = v.y - b.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d > b.radius + v.radius + 0.4 && !this.anchored(v) && !v.forced) { v.vx -= (dx / d) * 9 * dt; v.vy -= (dy / d) * 9 * dt; }
    this.applyStatus(v, 'snare', 0.4, b.i);
    this.ev({ t: r3(this.t), e: 'beam', team: b.team, slot: w.part.slot, x1: r2(b.x), y1: r2(b.y), x2: r2(v.x), y2: r2(v.y), kind: 'tether' });
  }

  private spawnProj(owner: SBot, w: SWeapon, x: number, y: number, ang: number, target: SBot | null, tx: number, ty: number) {
    const def = w.def;
    const look = def.look ?? 'slug';
    let kind = this.projKinds.indexOf(look);
    if (kind < 0) { kind = this.projKinds.length; this.projKinds.push(look); }
    const p: SProj = {
      id: this.nextId++, owner: owner.i, w, kind, x, y, z: 0.4, vx: Math.cos(ang) * def.pspeed!, vy: Math.sin(ang) * def.pspeed!,
      life: def.homing ? 4 : Math.max(0.3, (def.range! / def.pspeed!) * 1.1), lob: null, homing: def.homing && target ? target : null, flare: false,
    };
    if (def.lob) {
      const d = Math.min(def.range!, Math.hypot(tx - x, ty - y));
      const total = Math.max(0.5, d / def.pspeed!);
      const a2 = Math.atan2(ty - y, tx - x);
      p.lob = { sx: x, sy: y, tx: x + Math.cos(a2) * d, ty: y + Math.sin(a2) * d, t: 0, total };
      p.life = total + 0.1;
    }
    this.projs.push(p);
  }

  private projStep(dt: number) {
    for (const p of this.projs) {
      if (p.life <= 0) continue;
      const def = p.w.def;
      const owner = this.bots[p.owner];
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
      if (p.homing) {
        const tg = p.homing;
        if (!tg.alive || tg.cloaked) p.homing = null;
        else {
          const d = Math.hypot(tg.x - p.x, tg.y - p.y);
          if (!p.flare && d < 7) {
            p.flare = true;
            const fl = this.mod(tg, 'flares');
            if (fl && this.rng.chance(0.7)) { p.homing = null; this.ev({ t: r3(this.t), e: 'module', team: tg.team, slot: fl.part.slot, kind: 'flares', state: 'on' }); }
          }
          if (p.homing) {
            const want = Math.atan2(tg.y - p.y, tg.x - p.x);
            const cur = Math.atan2(p.vy, p.vx);
            const dA = clamp(wrap(want - cur), -def.homing! * dt, def.homing! * dt);
            p.vx = Math.cos(cur + dA) * def.pspeed!;
            p.vy = Math.sin(cur + dA) * def.pspeed!;
          }
        }
      }
      const steps = Math.max(1, Math.ceil((def.pspeed! * dt) / 0.4));
      let hit: SBot | null = null;
      let stat = false;
      for (let s = 0; s < steps && !hit && !stat; s++) {
        p.x += (p.vx * dt) / steps;
        p.y += (p.vy * dt) / steps;
        for (const o of this.bots) {
          if (o.i === p.owner || !o.alive || o.z > 0.5 || !this.hostile(owner, o)) continue;
          if (Math.hypot(o.x - p.x, o.y - p.y) < o.radius * 0.8) { hit = o; break; }
        }
        if (!hit) for (const ob of this.arena.obstacles) if (inShape(ob.shape, p.x, p.y)) { stat = true; break; }
        if (p.x < 0 || p.y < 0 || p.x > this.arena.width || p.y > this.arena.height) stat = true;
      }
      if (hit || stat) { this.projHit(p, hit, p.x, p.y); p.life = 0; continue; }
      if (p.life <= 0 && def.blast) this.projHit(p, null, p.x, p.y);
    }
    if (this.projs.some((p) => p.life <= 0)) this.projs = this.projs.filter((p) => p.life > 0);
  }

  private projHit(p: SProj, bot: SBot | null, x: number, y: number) {
    const def = p.w.def;
    const owner = this.bots[p.owner];
    if (bot) owner.stats.shotsHit++;
    if (p.w.kind === 'harpoon') {
      if (bot) {
        this.damage(bot, def.dmg!, 'pierce', { from: p.owner, facing: this.facingOf(bot, p.x - p.vx * 0.05, p.y - p.vy * 0.05), src: def.name, burst: true, x, y });
        if (bot.alive && owner.alive && !p.w.part.dead) { p.w.tether = bot; p.w.tetherT = 5; this.applyStatus(bot, 'snare', 0.6, p.owner); }
      }
      return;
    }
    if (def.blast) {
      const snare = def.look === 'net';
      this.explode(x, y, def.blast, def.dmg ?? 0, def.dtype ?? 'kinetic', p.owner, { top: !!def.lob, kb: snare ? 0 : 2, src: def.name, kind: def.look ?? 'blast', status: snare ? { kind: 'snare', dur: 5 } : undefined, skip: p.owner });
    } else if (bot) {
      this.damage(bot, def.dmg ?? 0, def.dtype ?? 'kinetic', { from: p.owner, facing: this.facingOf(bot, p.x - p.vx * 0.05, p.y - p.vy * 0.05), src: def.name, burst: (def.cd ?? 0) > 0.5, x, y });
      if (def.look === 'slug') this.push(bot, p.vx, p.vy, 2.5);
      if (def.look === 'bolt') this.applyStatus(bot, 'jam', 3, p.owner);
    }
    if (def.zone) this.addZone(def.zone, def.zr!, def.zdur!, x, y, p.owner);
  }

  // ───────────────────────── main loop ─────────────────────────
  private sample() {
    const f: ReplayFrame = { t: r3(this.t), b: [], p: [] };
    for (const b of this.bots) {
      let flags = 0;
      if (b.alive) flags |= BotFlag.alive;
      if (this.has(b, 'stun')) flags |= BotFlag.stunned;
      if (this.has(b, 'flipped')) flags |= BotFlag.flipped;
      if (this.has(b, 'burn')) flags |= BotFlag.burning;
      let shield = Math.round(b.tempShield);
      for (const m of b.modules) if (m.kind === 'shield' && m.on && m.pool > 0 && !m.part.dead && b.alive) { flags |= BotFlag.shielded; shield += Math.round(m.pool); }
      if (b.tempShield > 0) flags |= BotFlag.shielded;
      if (b.cloaked) flags |= BotFlag.cloaked;
      if (b.modules.some((m) => m.kind === 'booster' && m.on)) flags |= BotFlag.boosting;
      if (this.has(b, 'lifted')) flags |= BotFlag.lifted;
      if (this.has(b, 'overheat')) flags |= BotFlag.overheated;
      if (this.anchored(b)) flags |= BotFlag.anchored;
      if (this.has(b, 'slow') || this.has(b, 'snare') || this.has(b, 'oiled')) flags |= BotFlag.slowed;
      if (b.z > 0.05) flags |= BotFlag.airborne;
      const row = [
        Math.round(b.x * 100), Math.round(b.y * 100), Math.round(wrap(b.a) * 1000), Math.round(b.z * 100),
        Math.round(b.hull.hp), Math.round(b.energy), Math.round(b.heat), flags, b.rule, shield,
      ];
      for (const w of b.weapons) row.push(w.kind === 'spinner' ? Math.round(w.spin * 100) : w.firing ? 1 : 0, Math.round(wrap(w.aim) * 1000));
      f.b.push(row);
    }
    for (const p of this.projs) f.p.push(p.id, p.kind, Math.round(p.x * 100), Math.round(p.y * 100), Math.round(p.z * 100));
    this.frames.push(f);
  }

  private step() {
    const dt = DT;
    this.t = r3(this.t + dt);
    this.stepN++;
    const t = this.t;
    this.arenaEvents(dt);
    this.hazards(dt);
    const ring = this.ringAt(t);
    if (ring !== Infinity && !this.sdActive) {
      this.sdActive = true;
      this.ev({ t: r3(t), e: 'arena', kind: 'sudden_death', text: 'SUDDEN DEATH — the ring is closing' });
      this.note('Sudden death begins');
    }
    this.ringR = ring;
    this.scripts();
    for (const b of this.bots) if (b.alive) this.updateBot(b, dt);
    for (const b of this.bots) if (b.alive && t >= b.nextThink) this.think(b);
    for (const b of this.bots) this.move(b, dt);
    this.collide();
    for (const b of this.bots) if (b.alive) this.weaponsStep(b, dt);
    this.projStep(dt);
    this.zonesStep(dt);
    this.cratesStep();
    if (t >= this.nextFlush) { this.flushHits(); this.nextFlush = t + 0.2; }
    this.sample();
  }

  run(): { replay: Replay; result: BattleResult } {
    this.sample();
    const limit = this.arena.timeLimit;
    while (this.t < limit && this.t < this.endAt) this.step();
    this.flushHits();
    const duration = r2(this.t);
    const alive = this.bots.filter((b) => b.alive);
    alive.sort((a, b) => b.hull.hp / b.hull.maxHp - a.hull.hp / a.hull.maxHp || b.stats.damageDealt - a.stats.damageDealt);
    const placements: TeamId[] = [...alive.map((b) => b.team), ...this.elims.map((e) => e.team).reverse()];
    const eliminations: Elimination[] = [...this.elims, ...alive.map((b) => ({ team: b.team, t: duration, cause: 'survived' as const, by: null }))];
    const damage = {} as Record<TeamId, Record<TeamId, number>>;
    for (const a of this.bots) {
      damage[a.team] = {} as Record<TeamId, number>;
      for (const v of this.bots) damage[a.team][v.team] = a === v ? 0 : Math.round(this.dmg[a.i][v.i] * 10) / 10;
    }
    const points = scoreBattle({ placement: [10, 6, 4, 2, 1, 0], killPoints: 2, damagePool: 10, bounty: [3, 1], multiplier: this.plan.multiplier }, placements, eliminations, damage, this.plan.ranks);
    const condition = {} as Record<TeamId, BotCondition>;
    const stats = {} as Record<TeamId, TeamBattleStats>;
    for (const b of this.bots) {
      const c: BotCondition = {};
      for (const p of b.parts) c[p.slot] = Math.round(p.hp);
      condition[b.team] = c;
      const s = b.stats;
      s.damageDealt = Math.round(s.damageDealt);
      s.damageTaken = Math.round(s.damageTaken);
      s.distance = Math.round(s.distance);
      s.timeAlive = r2(s.timeAlive);
      s.ruleTime = s.ruleTime.map((v) => Math.round(v * 10) / 10);
      for (const k of Object.keys(s.bySource)) s.bySource[k] = Math.round(s.bySource[k]);
      for (const k of Object.keys(s.takenByType) as DamageType[]) s.takenByType[k] = Math.round(s.takenByType[k]);
      stats[b.team] = s;
    }
    const pacts: PactOutcome[] = this.plan.truces.map((tr) => {
      const p: PactOutcome = { a: tr.a, b: tr.b, kind: tr.mutual ? 'mutual' : 'onesided', outcome: tr.outcome };
      if (tr.end && (tr.outcome === 'betrayed' || tr.outcome === 'exploited')) { p.by = tr.end.by; p.t = tr.end.t; }
      return p;
    });
    const result: BattleResult = { id: this.plan.id, seed: this.plan.seed, duration, placements, eliminations, damage, points, condition, stats, pacts, highlights: this.highlights };
    const bots: ReplayBot[] = this.bots.map((b) => {
      const info = TEAMS[b.team];
      const parts: ReplayPart[] = b.parts.map((p) => {
        const rp: ReplayPart = { slot: p.slot, id: p.id, name: p.def.name, category: p.def.category, maxHp: p.maxHp };
        if (p.def.kind && p.def.category !== 'chassis') rp.kind = p.def.kind;
        if (p.facing) rp.facing = p.facing;
        if (p.def.size) rp.size = p.def.size;
        if (p.def.category === 'weapon') { rp.arc = p.def.arc; rp.range = p.def.range; if (p.def.look) rp.look = p.def.look; }
        return rp;
      });
      return {
        team: b.team, name: b.build.name, color: info.color, accent: info.accent, shape: b.ch.shape!, length: b.ch.length!, width: b.ch.width!,
        driveKind: CAT[b.build.drive].kind as ReplayBot['driveKind'], mass: Math.round(b.mass * 10) / 10, maxHull: b.hull.maxHp, maxEnergy: b.maxEnergy,
        parts, weaponSlots: b.weapons.map((w) => w.part.slot), rules: b.tactics.rules.map((r) => ({ label: r.label ?? r.do.move, if: r.if })),
      };
    });
    const events = this.events.map((e, i) => ({ e, i })).sort((a, b) => a.e.t - b.e.t || a.i - b.i).map((x) => x.e);
    const replay: Replay = { version: 1, id: this.plan.id, arena: this.arena, bots, projKinds: this.projKinds, dt: DT, frames: this.frames, events, result };
    return { replay, result };
  }
}

export interface FxRules { placement: number[]; killPoints: number; damagePool: number; bounty: number[]; multiplier: number }

export function scoreBattle(
  rules: FxRules, placements: TeamId[], eliminations: Elimination[], damage: Record<string, Record<string, number>>, ranks: Partial<Record<TeamId, number>>,
): Record<TeamId, PointsBreakdown> {
  const q = (n: number) => Math.round(n * 100) / 100;
  const out = {} as Record<TeamId, PointsBreakdown>;
  for (const t of placements) out[t] = { placement: 0, kills: 0, damage: 0, bounty: 0, total: 0 };
  placements.forEach((t, i) => { out[t].placement = rules.placement[i] ?? 0; });
  for (const e of eliminations) {
    if (e.cause === 'survived' || !e.by || e.by === e.team || !out[e.by]) continue;
    out[e.by].kills += rules.killPoints;
    const rank = ranks[e.team];
    if (rank && rules.bounty[rank - 1]) out[e.by].bounty += rules.bounty[rank - 1];
  }
  const dealt: Record<string, number> = {};
  let total = 0;
  for (const a of placements) {
    let s = 0;
    for (const v of placements) if (v !== a) s += damage[a]?.[v] ?? 0;
    dealt[a] = s;
    total += s;
  }
  if (total > 0) for (const a of placements) out[a].damage = (rules.damagePool * dealt[a]) / total;
  for (const t of placements) {
    const p = out[t];
    p.placement = q(p.placement * rules.multiplier);
    p.kills = q(p.kills * rules.multiplier);
    p.damage = q(p.damage * rules.multiplier);
    p.bounty = q(p.bounty * rules.multiplier);
    p.total = q(p.placement + p.kills + p.damage + p.bounty);
  }
  return out;
}
