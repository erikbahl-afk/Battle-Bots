// Build helpers: slot enumeration, validation, derived stats. Shared by engine, season and viewer tools.
import { CATALOG } from '../data/catalog';
import type {
  ArmorDef, BotBuild, BotCondition, BuildStats, Catalog, ChassisDef, ControllerDef, DriveDef, Facing,
  ModuleDef, MotorDef, MountFacing, PartDef, PowerDef, SensorDef, WeaponDef,
} from '../shared/types';
import { FACINGS, MOUNT_FACINGS } from '../shared/types';
import { C } from './constants';

export interface SlotInfo {
  /** 'hull' | 'drive' | 'motor' | 'power' | 'controller' | 'sensor' | 'armor.<facing>' | 'mount.<facing>.<i>' | 'bay.<i>' */
  key: string;
  partId: string;
  def: PartDef;
  facing?: Facing;
}

/** Own-property part lookup: ids like "constructor" or "__proto__", or non-string ids, are simply unknown. */
export function lookup(catalog: Catalog, id: unknown): PartDef | undefined {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(catalog, id) ? catalog[id] : undefined;
}
const show = (id: unknown): string => (typeof id === 'string' ? id : (() => { try { return String(JSON.stringify(id)).slice(0, 40); } catch { return '?'; } })());

/** Every fitted part with its slot key. Unknown ids and empty slots are skipped. */
export function slotList(build: BotBuild, catalog: Catalog = CATALOG): SlotInfo[] {
  const out: SlotInfo[] = [];
  const push = (key: string, id: string | null | undefined, facing?: Facing) => {
    if (!id) return;
    const def = lookup(catalog, id);
    if (def) out.push({ key, partId: id, def, facing });
  };
  push('hull', build.chassis);
  push('drive', build.drive);
  push('motor', build.motor);
  push('power', build.power);
  push('controller', build.controller);
  push('sensor', build.sensor);
  for (const f of FACINGS) push(`armor.${f}`, build.armor?.[f], f);
  for (const f of MOUNT_FACINGS) {
    const arr = build.mounts?.[f];
    if (Array.isArray(arr)) arr.forEach((id, i) => push(`mount.${f}.${i}`, id, f));
  }
  if (Array.isArray(build.bays)) build.bays.forEach((id, i) => push(`bay.${i}`, id));
  return out;
}

export function freshCondition(build: BotBuild, catalog: Catalog = CATALOG): BotCondition {
  const c: BotCondition = {};
  for (const s of slotList(build, catalog)) c[s.key] = s.def.hp;
  return c;
}

export function buildMass(build: BotBuild, catalog: Catalog = CATALOG): { total: number; payload: number } {
  let total = 0;
  let payload = 0;
  for (const s of slotList(build, catalog)) {
    total += s.def.mass;
    if (s.key !== 'hull') payload += s.def.mass;
  }
  return { total, payload };
}

/** Numbers the physics uses, derived in one place so briefings and the sim always agree. */
export function derive(build: BotBuild, catalog: Catalog = CATALOG) {
  const ch = catalog[build.chassis] as ChassisDef;
  const dr = catalog[build.drive] as DriveDef;
  const mo = catalog[build.motor] as MotorDef;
  const pw = catalog[build.power] as PowerDef;
  const ct = catalog[build.controller] as ControllerDef;
  const sn = (build.sensor ? catalog[build.sensor] : undefined) as SensorDef | undefined;
  const slots = slotList(build, catalog);
  const { total: mass, payload } = buildMass(build, catalog);
  const mods = slots.filter((s) => s.def.category === 'module').map((s) => s.def as ModuleDef);
  const sum = (kind: string, key: string) => mods.filter((m) => m.kind === kind).reduce((a, m) => a + (m.p[key] ?? 0), 0);
  const massFactor = Math.min(1.25, Math.max(0.6, Math.sqrt(C.REF_MASS / mass)));
  const grip = dr.grip;
  const traction = grip * mass * C.G;
  // plate stacking: every plated face beyond PLATE_FREE_FACES costs PLATE_FACE_PEN of speed, push and turn
  const faces = Object.values(build.armor ?? {}).filter(Boolean).length;
  const stack = Math.max(0.3, 1 - C.PLATE_FACE_PEN * Math.max(0, faces - C.PLATE_FREE_FACES));
  const topSpeed = mo.topSpeed * dr.speed * massFactor * stack;
  const push = Math.min(mo.force, traction) * stack;
  return {
    ch, dr, mo, pw, ct, sn, slots, mods, mass, payload,
    payloadMax: ch.payload + (dr.payloadBonus ?? 0),
    grip, traction, topSpeed, push,
    accel: push / mass,
    turnRate: dr.turn * Math.min(1.2, Math.max(0.6, Math.sqrt(C.REF_MASS / mass))) * stack,
    energy: pw.capacity + sum('battery', 'cap'),
    regen: pw.regen + sum('battery', 'regen'),
    stability: ch.stability + sum('gyro', 'stability'),
    hardening: Math.min(0.95, ct.hardening + sum('hardener', 'hardening')),
    cool: C.BASE_COOL + sum('heatsink', 'cool') + sum('extinguisher', 'cool'),
    heatCap: C.HEAT_CAP + sum('heatsink', 'cap'),
    ammoMult: mods.some((m) => m.kind === 'ammo') ? Math.max(...mods.filter((m) => m.kind === 'ammo').map((m) => m.p.mult)) : 1,
  };
}

export function buildStats(build: BotBuild, catalog: Catalog = CATALOG): BuildStats {
  const d = derive(build, catalog);
  let armorHp = 0;
  let cost = 0;
  for (const s of d.slots) {
    cost += s.def.cost;
    if (s.def.category === 'armor') armorHp += s.def.hp;
  }
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return {
    mass: r1(d.mass), payloadUsed: r1(d.payload), payloadMax: d.payloadMax, cost,
    hullHp: d.ch.hp, armorHp,
    topSpeed: r1(d.topSpeed), accel: r1(d.accel), turnRate: r1(d.turnRate), pushForce: Math.round(d.push),
    energy: d.energy, regen: d.regen,
    brainTick: d.ct.tick, latency: d.ct.latency, maxRules: d.ct.maxRules,
  };
}

/** Returns a list of problems; empty means the build is legal. `owned` maps part id → units owned. */
export function validateBuild(build: BotBuild, owned?: Record<string, number> | null, catalog: Catalog = CATALOG): string[] {
  const errs: string[] = [];
  if (!build || typeof build !== 'object') return ['build must be an object'];
  if (typeof build.name !== 'string' || !build.name.trim()) errs.push('build.name is required');
  else if (build.name.length > 24) errs.push('build.name must be at most 24 characters');

  const need = (field: 'chassis' | 'drive' | 'motor' | 'power' | 'controller', cat: string) => {
    const id = build[field];
    if (!id) { errs.push(`build.${field} is required`); return null; }
    const def = lookup(catalog, id);
    if (!def) { errs.push(`build.${field}: unknown part "${show(id)}"`); return null; }
    if (def.category !== cat) { errs.push(`build.${field}: "${id}" is a ${def.category}, not a ${cat}`); return null; }
    return def;
  };
  const ch = need('chassis', 'chassis') as ChassisDef | null;
  const dr = need('drive', 'drive') as DriveDef | null;
  need('motor', 'motor');
  need('power', 'power');
  need('controller', 'controller');
  if (build.sensor) {
    const def = lookup(catalog, build.sensor);
    if (!def) errs.push(`build.sensor: unknown part "${show(build.sensor)}"`);
    else if (def.category !== 'sensor') errs.push(`build.sensor: "${build.sensor}" is a ${def.category}, not a sensor`);
  }

  for (const key of Object.keys(build.armor ?? {})) {
    if (!FACINGS.includes(key as Facing)) { errs.push(`build.armor: unknown facing "${key}"`); continue; }
    const id = build.armor[key as Facing];
    if (!id) continue;
    const def = lookup(catalog, id) as ArmorDef | undefined;
    if (!def) { errs.push(`build.armor.${key}: unknown part "${show(id)}"`); continue; }
    if (def.category !== 'armor') { errs.push(`build.armor.${key}: "${id}" is a ${def.category}, not armor`); continue; }
    if (def.facings && !def.facings.includes(key as Facing)) errs.push(`build.armor.${key}: "${id}" cannot be fitted to the ${key}`);
    if (ch && def.mass > ch.armorCap) errs.push(`build.armor.${key}: "${id}" (${def.mass} kg) exceeds this chassis' plate limit of ${ch.armorCap} kg`);
  }

  for (const key of Object.keys(build.mounts ?? {})) {
    if (!MOUNT_FACINGS.includes(key as MountFacing)) { errs.push(`build.mounts: unknown facing "${key}"`); continue; }
    const arr = build.mounts[key as MountFacing] ?? [];
    if (!Array.isArray(arr)) { errs.push(`build.mounts.${key} must be an array`); continue; }
    const points = ch?.mounts[key as MountFacing] ?? [];
    arr.forEach((id, i) => {
      if (!id) return;
      if (ch && i >= points.length) { errs.push(`build.mounts.${key}[${i}]: chassis has only ${points.length} hardpoint(s) on the ${key}`); return; }
      const def = lookup(catalog, id);
      if (!def) { errs.push(`build.mounts.${key}[${i}]: unknown part "${show(id)}"`); return; }
      if (def.category === 'weapon') {
        const w = def as WeaponDef;
        if (ch && w.size > points[i]) errs.push(`build.mounts.${key}[${i}]: "${id}" is size ${w.size}, hardpoint takes size ${points[i]} or smaller`);
        if (w.facings && !w.facings.includes(key as MountFacing)) errs.push(`build.mounts.${key}[${i}]: "${id}" can only be mounted on: ${w.facings.join(', ')}`);
      } else if (def.category === 'module') {
        const m = def as ModuleDef;
        if (m.slot === 'bay') errs.push(`build.mounts.${key}[${i}]: "${id}" goes in an internal bay, not on a hardpoint`);
        else if (ch && m.size > points[i]) errs.push(`build.mounts.${key}[${i}]: "${id}" is size ${m.size}, hardpoint takes size ${points[i]} or smaller`);
      } else errs.push(`build.mounts.${key}[${i}]: "${id}" is a ${def.category}; hardpoints take weapons or mount modules`);
    });
  }

  const bays = build.bays ?? [];
  if (!Array.isArray(bays)) errs.push('build.bays must be an array');
  else {
    if (ch && bays.length > ch.bays) errs.push(`build.bays: ${bays.length} modules but chassis has ${ch.bays} bay(s)`);
    bays.forEach((id, i) => {
      const def = lookup(catalog, id);
      if (!def) { errs.push(`build.bays[${i}]: unknown part "${show(id)}"`); return; }
      if (def.category !== 'module') { errs.push(`build.bays[${i}]: "${id}" is a ${def.category}, not a module`); return; }
      if ((def as ModuleDef).slot === 'mount') errs.push(`build.bays[${i}]: "${id}" needs a hardpoint, not a bay`);
    });
  }

  if (ch && dr && errs.length === 0) {
    const { payload } = buildMass(build, catalog);
    const max = ch.payload + (dr.payloadBonus ?? 0);
    if (payload > max + 1e-6) errs.push(`overweight: parts weigh ${payload.toFixed(1)} kg, payload limit is ${max} kg`);
  }

  if (owned) {
    const used: Record<string, number> = {};
    for (const s of slotList(build, catalog)) used[s.partId] = (used[s.partId] ?? 0) + 1;
    for (const [id, n] of Object.entries(used)) {
      const have = owned[id] ?? 0;
      if (n > have) errs.push(`not owned: build uses ${n} × "${id}" but you own ${have}`);
    }
  }
  return errs;
}

/** Best-effort legal build from owned parts (used as a fallback when a team submits nothing valid). */
export function starterBuild(owned: Record<string, number>, catalog: Catalog = CATALOG, name = 'Fallback Unit'): BotBuild | null {
  const left: Record<string, number> = { ...owned };
  const ownedOf = (cat: string) => Object.keys(left).filter((id) => left[id] > 0 && catalog[id]?.category === cat)
    .sort((a, b) => catalog[b].cost - catalog[a].cost);
  const take = (id: string) => { left[id]--; return id; };
  for (const chId of ownedOf('chassis')) {
    const ch = catalog[chId] as ChassisDef;
    const base: Partial<BotBuild> = {};
    let ok = true;
    for (const cat of ['drive', 'motor', 'power', 'controller'] as const) {
      const ids = ownedOf(cat);
      if (!ids.length) { ok = false; break; }
      base[cat] = ids[0];
    }
    if (!ok) return null;
    const build: BotBuild = {
      name, chassis: chId, drive: base.drive!, motor: base.motor!, power: base.power!, controller: base.controller!,
      sensor: ownedOf('sensor')[0] ?? null, armor: {}, mounts: {}, bays: [],
    };
    for (const k of ['chassis', 'drive', 'motor', 'power', 'controller', 'sensor'] as const) { const id = build[k]; if (id) take(id); }
    const fits = () => validateBuild(build, owned, catalog).length === 0;
    if (!fits()) {
      // Too heavy with the priciest core parts: try the lightest ones instead.
      for (const cat of ['drive', 'motor', 'power'] as const) {
        const ids = Object.keys(owned).filter((id) => owned[id] > 0 && catalog[id]?.category === cat).sort((a, b) => catalog[a].mass - catalog[b].mass);
        if (ids.length) build[cat] = ids[0];
      }
      build.sensor = null;
      if (!fits()) continue;
    }
    // Weapons: biggest first into the first hardpoint that takes them.
    for (const f of MOUNT_FACINGS) {
      const points = ch.mounts[f] ?? [];
      build.mounts[f] = points.map(() => null);
      points.forEach((size, i) => {
        for (const id of ownedOf('weapon')) {
          const w = catalog[id] as WeaponDef;
          if (w.size > size || (w.facings && !w.facings.includes(f))) continue;
          build.mounts[f]![i] = id;
          if (fits()) { take(id); return; }
          build.mounts[f]![i] = null;
        }
      });
    }
    for (const id of ownedOf('module')) {
      if (build.bays.length >= ch.bays) break;
      if ((catalog[id] as ModuleDef).slot === 'mount') continue;
      build.bays.push(id);
      if (fits()) take(id); else build.bays.pop();
    }
    for (const f of ['front', 'left', 'right', 'rear', 'top', 'bottom'] as Facing[]) {
      for (const id of ownedOf('armor')) {
        build.armor[f] = id;
        if (fits()) { take(id); break; }
        build.armor[f] = null;
      }
    }
    return build;
  }
  return null;
}
