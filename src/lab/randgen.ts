// Random legal builds and valid tactics for soak/fuzz testing. Uses only Rng for randomness.
import { CATALOG } from '../data/catalog';
import { slotList, validateBuild, validateTactics, buildStats } from '../engine/index';
import { FUNCS, LOCATIONS, MOVES, SELECTORS, VARS } from '../engine/brain/lang';
import type { Rng } from '../shared/rng';
import { FACINGS, MOUNT_FACINGS, TEAM_IDS } from '../shared/types';
import type {
  ArmorDef, BotBuild, ChassisDef, DriveDef, Facing, ManeuverCmd, ManeuverKind, ModuleDef, MountFacing, PartDef,
  Tactics, TacticRule, WeaponDef,
} from '../shared/types';

const ALL = Object.values(CATALOG) as PartDef[];
const of = <T extends PartDef>(cat: string) => ALL.filter((p) => p.category === cat) as T[];
const CHASSIS = of<ChassisDef>('chassis');
const DRIVES = of<DriveDef>('drive');
const MOTORS = of('motor');
const POWERS = of('power');
const CONTROLLERS = of('controller');
const SENSORS = of('sensor');
const ARMORS = of<ArmorDef>('armor');
const WEAPONS = of<WeaponDef>('weapon');
const MODULES = of<ModuleDef>('module');

export interface RandomBuildOpts {
  name?: string;
  chassis?: string;
  /** Probability that an armour facing / hardpoint is filled (default random per build). */
  fill?: number;
}

const NAMES = ['Scrap Baron', 'Blender', 'Rust Bucket', 'Hex', 'Gnasher', 'Nope', 'Tin Tyrant', 'Vex', 'Pancake', 'Zed', 'Mk-7', 'Bolt Cutter'];

/** A LEGAL build drawn uniformly across the catalog (per slot), trimmed to fit payload. Asserts legality. */
export function randomBuild(rng: Rng, opts: RandomBuildOpts = {}): BotBuild {
  for (let attempt = 0; attempt < 200; attempt++) {
    const b = attemptBuild(rng, opts);
    if (validateBuild(b).length === 0) return b;
  }
  // Last resort: bare minimum on a chosen chassis.
  const b: BotBuild = {
    name: opts.name ?? 'Bare', chassis: opts.chassis ?? 'ch_brawler', drive: 'dr_2wd', motor: 'mo_brushed', power: 'pw_lead',
    controller: 'ct_hobby', sensor: null, armor: {}, mounts: {}, bays: [],
  };
  const errs = validateBuild(b);
  if (errs.length) throw new Error(`randomBuild fallback illegal: ${errs.join('; ')}`);
  return b;
}

function attemptBuild(rng: Rng, opts: RandomBuildOpts): BotBuild {
  const ch = (opts.chassis ? CATALOG[opts.chassis] : rng.pick(CHASSIS)) as ChassisDef;
  const fill = opts.fill ?? rng.range(0.25, 1);
  const build: BotBuild = {
    name: opts.name ?? `${rng.pick(NAMES)} ${rng.int(1, 99)}`,
    chassis: ch.id,
    drive: rng.pick(DRIVES).id,
    motor: rng.pick(MOTORS).id,
    power: rng.pick(POWERS).id,
    controller: rng.pick(CONTROLLERS).id,
    sensor: rng.chance(0.75) ? rng.pick(SENSORS).id : rng.chance(0.5) ? null : undefined,
    armor: {},
    mounts: {},
    bays: [],
  };
  for (const f of FACINGS) {
    if (!rng.chance(fill * 0.8)) { if (rng.chance(0.3)) build.armor[f] = null; continue; }
    const ok = ARMORS.filter((a) => a.mass <= ch.armorCap && (!a.facings || a.facings.includes(f)));
    if (ok.length) build.armor[f] = rng.pick(ok).id;
  }
  for (const f of MOUNT_FACINGS) {
    const points = ch.mounts[f];
    if (!points) { continue; }
    const arr: (string | null)[] = [];
    points.forEach((size) => {
      if (!rng.chance(fill)) { arr.push(null); return; }
      const ok: WeaponDef[] = WEAPONS.filter((w) => w.size <= size && (!w.facings || w.facings.includes(f)));
      // mount modules (slot 'mount' or 'any') are rare but must show up
      const mm = MODULES.filter((m) => m.slot !== 'bay' && m.size <= size);
      arr.push(rng.chance(0.08) && mm.length ? rng.pick(mm).id : ok.length ? rng.weighted(ok, ok.map((w) => (w.size === size ? 2 : 1))).id : null);
    });
    build.mounts[f] = arr;
  }
  const nBays = rng.int(0, ch.bays);
  const bayOk = MODULES.filter((m) => m.slot !== 'mount');
  for (let i = 0; i < nBays; i++) if (rng.chance(Math.max(0.5, fill))) build.bays.push(rng.pick(bayOk).id);

  // Trim until the payload fits: drop random heavy-ish optional parts.
  const dr = CATALOG[build.drive] as DriveDef;
  const max = ch.payload + (dr.payloadBonus ?? 0);
  for (let guard = 0; guard < 60; guard++) {
    const payload = slotList(build).filter((s) => s.key !== 'hull').reduce((a, s) => a + s.def.mass, 0);
    if (payload <= max + 1e-6) break;
    const opt = slotList(build).filter((s) => s.key.startsWith('armor.') || s.key.startsWith('mount.') || s.key.startsWith('bay.') || s.key === 'sensor');
    if (!opt.length) break;
    // armour and bays go first so big weapons survive the trim
    const w = opt.map((s) => s.def.mass * s.def.mass * (s.key.startsWith('mount.') ? 0.25 : 1));
    const victim = rng.weighted(opt, w);
    if (victim.key.startsWith('armor.')) build.armor[victim.facing as Facing] = null;
    else if (victim.key.startsWith('mount.')) {
      const [, f, i] = victim.key.split('.');
      build.mounts[f as MountFacing]![Number(i)] = null;
    } else if (victim.key.startsWith('bay.')) build.bays.splice(Number(victim.key.split('.')[1]), 1);
    else build.sensor = null;
  }
  return build;
}

// ───────────────────────── Tactics ─────────────────────────
const VAR_NAMES = Object.keys(VARS).filter((v) => v !== 'armor.front' && v !== 'm.<name>');
const MEM = ['alpha', 'beta', 'mode', 'panic', 'x1', 'Seen_It'];
const SELS = Object.keys(SELECTORS).filter((s) => s !== '<TEAM>');
const LOCS = Object.keys(LOCATIONS);
const MOVE_NAMES = Object.keys(MOVES) as ManeuverKind[];
const SELECTOR_FUNCS = Object.entries(FUNCS).filter(([, f]) => f.args[0] === 'sel').map(([n]) => n);

const pickSel = (rng: Rng, allowTarget = true): string => {
  const r = rng.next();
  if (r < 0.1) return rng.pick(TEAM_IDS);
  if (r < 0.15) return `team:${rng.pick(TEAM_IDS)}`;
  const s = rng.pick(SELS);
  return !allowTarget && s === 'target' ? 'nearest' : s;
};
const pickLoc = (rng: Rng): string => (rng.chance(0.08) ? `ally:${rng.pick(TEAM_IDS)}` : rng.pick(LOCS));
const num = (rng: Rng): string => {
  const v = rng.pick([0, 0, 1, 2, 3, 5, 8, 12, 20, 40, 100, 0.1, 0.25, 0.3, 0.5, 0.75, 0.9, 1.5, 3.14, 999, 9999]);
  return String(v);
};

interface Ctx { rng: Rng; parts: string[]; weapons: string[]; allowTarget: boolean }

function numExpr(c: Ctx, depth: number): string {
  const { rng } = c;
  const r = rng.next();
  if (depth <= 0 || r < 0.25) {
    if (rng.chance(0.4)) return num(rng);
    return varName(c);
  }
  if (r < 0.55) return callExpr(c, depth);
  if (r < 0.62) return `(-${numExpr(c, depth - 1)})`;
  if (r < 0.66) return `(!${numExpr(c, depth - 1)})`;
  const op = rng.pick(['+', '-', '*', '/', '%']);
  return `(${numExpr(c, depth - 1)} ${op} ${numExpr(c, depth - 1)})`;
}

function varName(c: Ctx): string {
  const { rng } = c;
  const r = rng.next();
  if (r < 0.1) return `m.${rng.pick(MEM)}`;
  if (r < 0.2) return `armor.${rng.pick(FACINGS)}`;
  return rng.pick(VAR_NAMES);
}

function callExpr(c: Ctx, depth: number): string {
  const { rng } = c;
  const names = Object.keys(FUNCS);
  for (let i = 0; i < 10; i++) {
    const name = rng.chance(0.5) ? rng.pick(SELECTOR_FUNCS) : rng.pick(names);
    const f = FUNCS[name];
    const args: string[] = [];
    let ok = true;
    for (const k of f.args) {
      if (k === 'sel') args.push(pickSel(rng, c.allowTarget));
      else if (k === 'team') args.push(rng.pick(TEAM_IDS));
      else if (k === 'loc') args.push(pickLoc(rng));
      else if (k === 'part') {
        const pool = c.weapons.length ? c.weapons : c.parts;
        if (!pool.length) { ok = false; break; }
        args.push(rng.pick(pool));
      } else args.push(numExpr(c, depth - 1));
    }
    if (ok) return `${name}(${args.join(', ')})`;
  }
  return 'time';
}

function boolExpr(c: Ctx, depth: number): string {
  const { rng } = c;
  const r = rng.next();
  if (depth <= 0 || r < 0.5) {
    if (rng.chance(0.15)) return `${callExpr(c, 2)}`;
    const op = rng.pick(['<', '<=', '>', '>=', '==', '!=']);
    return `${numExpr(c, 2)} ${op} ${numExpr(c, 1)}`;
  }
  if (r < 0.6) return `!(${boolExpr(c, depth - 1)})`;
  const op = rng.pick(['&&', '||']);
  const l = boolExpr(c, depth - 1);
  const rr = boolExpr(c, depth - 1);
  return rng.chance(0.5) ? `(${l}) ${op} (${rr})` : `${l.includes('&&') || l.includes('||') ? `(${l})` : l} ${op} ${rr.includes('&&') || rr.includes('||') ? `(${rr})` : rr}`;
}

function condition(c: Ctx): string {
  const e = c.rng.chance(0.1) ? numExpr(c, 3) : boolExpr(c, c.rng.int(0, 3));
  return e.length > 380 ? 'true' : e;
}

function randomDo(rng: Rng, hasAlly: boolean): ManeuverCmd {
  const move = rng.pick(MOVE_NAMES);
  const d: ManeuverCmd = { move };
  if (rng.chance(0.75)) d.target = pickSel(rng, false);
  if (rng.chance(0.6)) d.to = pickLoc(rng);
  if (rng.chance(0.5)) d.range = Math.round(rng.range(0, 60) * 10) / 10;
  if (rng.chance(0.3)) d.speed = Math.round(rng.range(0.05, 1) * 100) / 100;
  if (rng.chance(0.4)) d.face = rng.pick(['front', 'rear', 'left', 'right'] as const);
  if (rng.chance(0.4)) d.side = rng.pick(['rear', 'left', 'right', 'any'] as const);
  if (rng.chance(0.6)) d.fire = rng.pick(['all', 'target', 'none'] as const);
  if (rng.chance(0.25)) {
    d.set = {};
    for (let i = rng.int(1, 2); i > 0; i--) d.set[rng.pick(MEM)] = rng.pick([0, 1, 2, -1, 0.5, 100, rng.int(-5, 5)]);
  }
  void hasAlly;
  return d;
}

/** VALID tactics for `build` exercising the whole language. Asserts validity. */
export function randomTactics(rng: Rng, build: BotBuild): Tactics {
  for (let attempt = 0; attempt < 50; attempt++) {
    const t = attemptTactics(rng, build);
    const v = validateTactics(t, build);
    if (v.errors.length === 0) return t;
  }
  const fb: Tactics = { name: 'Fallback', rules: [{ if: 'true', do: { move: 'charge', target: 'nearest' } }] };
  const v = validateTactics(fb, build);
  if (v.errors.length) throw new Error(`randomTactics fallback invalid: ${v.errors.join('; ')}`);
  return fb;
}

function attemptTactics(rng: Rng, build: BotBuild): Tactics {
  const slots = slotList(build);
  const parts = [...new Set(slots.map((s) => s.partId))];
  const weapons = [...new Set(slots.filter((s) => s.def.category === 'weapon').map((s) => s.partId))];
  const ct = CATALOG[build.controller] as { maxRules: number };
  const c: Ctx = { rng, parts, weapons, allowTarget: false };
  const nRules = rng.int(1, Math.max(1, ct.maxRules));
  const rules: TacticRule[] = [];
  for (let i = 0; i < nRules; i++) {
    const last = i === nRules - 1;
    const rule: TacticRule = {
      if: last && rng.chance(0.85) ? (rng.chance(0.8) ? 'true' : '1') : condition(c),
      do: randomDo(rng, true),
    };
    if (rng.chance(0.6)) rule.label = `R${i + 1} ${rng.pick(['hunt', 'dodge', 'wait', 'bite', 'run'])}`;
    rules.push(rule);
  }
  const t: Tactics = { rules };
  if (rng.chance(0.8)) t.name = `Plan ${rng.int(1, 999)}`;
  if (rng.chance(0.4)) {
    t.truces = [];
    const teams = rng.shuffle([...TEAM_IDS]).slice(0, rng.int(1, 4));
    for (const w of teams) {
      const tr: NonNullable<Tactics['truces']>[number] = { with: w };
      if (rng.chance(0.6)) tr.until = condition(c);
      if (rng.chance(0.3)) tr.retaliate = rng.chance(0.5);
      if (rng.chance(0.1)) tr.onlyIfDeal = rng.chance(0.5);
      t.truces.push(tr);
    }
  }
  const trig = slots.filter((s) => (s.def.category === 'module' && (s.def as ModuleDef).active)
    || (s.def.category === 'weapon' && ['deployer', 'emp'].includes((s.def as WeaponDef).kind)));
  if (trig.length && rng.chance(0.8)) {
    t.modules = {};
    c.allowTarget = true;
    for (const s of trig) if (rng.chance(0.85)) t.modules[s.partId] = condition(c);
    c.allowTarget = false;
  }
  return t;
}

/** Part ids used by a build (for coverage accounting). */
export function partsOf(build: BotBuild): string[] {
  return slotList(build).map((s) => s.partId);
}
export const CATALOG_IDS = ALL.map((p) => p.id);
export { buildStats };

// ───────────── accepted-but-nasty tactics ─────────────

const MOVE_LIST = ['charge', 'flank', 'orbit', 'kite', 'shove', 'retreat', 'hold', 'stalk', 'evade', 'goto', 'guard', 'idle'] as const;
const FAR = '9'.repeat(399); // parses to Infinity

/** Tactics that PASS validation but push numbers to the edge. `self` is the team the bot will play as. */
export function extremeTactics(build: BotBuild, self: string): Tactics[] {
  const slots = slotList(build);
  const weapon = slots.find((x) => x.def.category === 'weapon')?.partId;
  const trig = slots.filter((x) => (x.def.category === 'module' && (x.def as { active?: boolean }).active) || (x.def.category === 'weapon' && ['deployer', 'emp'].includes((x.def as { kind: string }).kind)));
  const catchAll = { if: 'true', do: { move: 'charge' as const, target: 'nearest' } };
  const out: any[] = [];
  const maxRules = (CATALOG[build.controller] as { maxRules: number }).maxRules;
  for (const v of [NaN, Infinity, -Infinity, 1e308, -1e308, 1e-320]) {
    out.push({ rules: [
      { if: 'time > 1', do: { move: 'orbit', target: 'nearest', range: 8, set: { a: v, constructor: v, __proto__: v } } as never },
      { if: 'm.a > 5 || m.a < -5 || m.a == 0', do: { move: 'kite', target: 'weakest', range: 5 } },
      { if: 'count(m.a * 3) >= 0 && min(m.a, 1) < 2 && abs(m.a) > 0 && max(m.a, m.a) != 7', do: { move: 'stalk', target: 'nearest', range: 6 } },
      { if: 'm.constructor > 1 || m.__proto__ > 1 || m.toString > 1 || m.valueOf < 0', do: { move: 'evade' } },
      catchAll,
    ].slice(0, 5) });
  }
  const spread = (move: string, extra: object) => ({ if: 'true', do: { move, ...extra } });
  for (const range of [0, 60, 1e-300, 59.999999]) for (const speed of [1, 1e-300, 0.0001]) {
    out.push({ rules: [spread('goto', { target: 'nearest', to: 'center', range, speed })] });
    out.push({ rules: [{ if: 'time < 40', do: { move: 'orbit', target: 'nearest', range, speed } }, { if: 'time < 80', do: { move: 'kite', target: 'nearest', range, speed } }, { if: 'time < 100', do: { move: 'stalk', target: 'nearest', range, speed } }, { if: 'time < 110', do: { move: 'guard', to: 'center', range, speed } }, catchAll] });
  }
  for (const [i, c] of [`${FAR} > 1`, `${FAR} * 0 == 0`, '(1/0) == 0', 'dist(nearest) / 0 < 1', '0 % 0 == 0', `count(${FAR}) > 0`, `dist(nearest) - ${FAR} < 0`, 'angle(nearest) / angle(nearest) > 0', `m.zz / (time - time) >= 0`].entries()) {
    out.push({ rules: [{ if: c, do: { move: 'charge', target: 'nearest' } }, { if: 'true', do: { move: 'orbit', target: 'weakest', range: 5 } }], modules: trig.length ? { [trig[i % trig.length].partId]: c } : undefined });
  }
  // Every move against every selector / location, including a bot targeting its own team and truce partners.
  for (const target of ['nearest', 'target', 'ally', self, `team:${self}`, 'attacker', 'helpless', 'edge', 'isolated', 'leader']) {
    for (const to of ['center', 'ally', 'ally:' + self, 'crate', 'pit', 'hazard', 'cover', 'far', 'wall', 'corner', 'spawn', 'repair']) {
      out.push({ rules: MOVE_LIST.map((m) => ({ if: `time >= ${MOVE_LIST.indexOf(m) * 10}`, do: { move: m, target, to, range: 7 } })).reverse().slice(0, 5), truces: [{ with: 'GER' as never, until: 'time > 30' }, { with: self as never }] });
    }
  }
  out.push({ rules: [{ if: 'true', do: { move: 'goto', to: 'ally' } }], truces: ['KOR', 'JPN', 'GER', 'USA', 'FRA', 'BRA'].map((with_) => ({ with: with_ as never })) });
  out.push({ rules: [{ if: 'ally == 0 && has(ally)', do: { move: 'charge', target: 'ally' } }, catchAll], truces: ['KOR', 'JPN', 'GER', 'USA', 'FRA', 'BRA'].map((with_) => ({ with: with_ as never, until: 'hostiles <= 1' })) });
  if (weapon) out.push({ rules: [{ if: `ready(${weapon}) && spin(${weapon}) >= 0 && ammo(${weapon}) > -1`, do: { move: 'charge', target: 'nearest', fire: 'none' } }, catchAll] });
  out.push({ rules: [{ if: 'true', do: { move: 'idle', fire: 'none' } }] });
  for (const t of out) t.rules = t.rules.slice(0, maxRules);
  return out.filter((t) => validateTactics(t, build).errors.length === 0);
}

