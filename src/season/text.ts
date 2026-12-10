// Text helpers shared by briefings, the rulebook and the CLI: one-line part stats, build summaries, tables.
import { rivalQuote } from './safetext';
import { CATALOG, PARTS } from '../data/catalog';
import { buildStats, slotList } from '../engine/index';
import type {
  ArmorDef, BotBuild, ChassisDef, ControllerDef, DriveDef, Dmg, ModuleDef, MotorDef, PartDef, PowerDef, SensorDef, WeaponDef,
} from '../shared/types';

const pct = (x: number) => `${Math.round(x * 100)}%`;
const num = (x: number) => (Number.isInteger(x) ? String(x) : String(Math.round(x * 100) / 100));
const MOUNT_SHORT: Record<string, string> = { front: 'F', left: 'L', right: 'R', rear: 'Rr', top: 'T' };

export function dmgText(d: Dmg | undefined): string {
  if (!d) return '';
  return Object.entries(d).filter(([, v]) => v).map(([k, v]) => `${num(v!)} ${k}`).join(' + ');
}

const CONTINUOUS = new Set(['saw', 'flamer', 'beam', 'clamp', 'tesla']);
export function isContinuous(w: WeaponDef): boolean {
  return !w.cooldown && CONTINUOUS.has(w.kind);
}

/** Compact stats for one part (no name/price). */
export function partStats(def: PartDef): string {
  const base = `${num(def.mass)} kg, ${def.hp} HP`;
  switch (def.category) {
    case 'chassis': {
      const c = def as ChassisDef;
      const mounts = Object.entries(c.mounts).map(([f, arr]) => `${MOUNT_SHORT[f] ?? f}[${(arr ?? []).join(',')}]`).join(' ');
      return `hull ${c.hp} HP, ${c.mass} kg, payload ${c.payload} kg, hardpoints ${mounts}, ${c.bays} bay(s), plate ≤${c.armorCap} kg, ${c.length}×${c.width} m, clearance ${c.clearance}, stability ${c.stability}${c.invertible ? ', invertible' : ''}`;
    }
    case 'drive': {
      const d = def as DriveDef;
      const flags = [d.strafe && 'strafes', d.floorImmune && 'ignores floor zones', d.crossPits && 'crosses pits', d.caltropImmune && 'caltrop-proof', d.thermalWeak && `takes ×${d.thermalWeak} thermal`, d.payloadBonus && `+${d.payloadBonus} kg payload`].filter(Boolean);
      return `${d.kind}, grip ${d.grip}, speed ×${d.speed}, turn ${d.turn} rad/s, reverse ${pct(d.reverse)}${flags.length ? ', ' + flags.join(', ') : ''}; ${base}`;
    }
    case 'motor': {
      const m = def as MotorDef;
      return `${m.force} N push, top speed ${m.topSpeed} m/s; ${base}`;
    }
    case 'power': {
      const p = def as PowerDef;
      return `${p.capacity} energy, +${p.regen}/s${p.volatile ? `, explodes for ${p.volatile} thermal if destroyed` : ''}; ${base}`;
    }
    case 'armor': {
      const a = def as ArmorDef;
      const r = a.resist;
      const extra = [
        a.wear && `worn fast by ${Object.keys(a.wear).join('/')}`, a.thorns && `thorns ${dmgText(a.thorns)}`, a.reflect && `reflects ${pct(a.reflect)} of shots`,
        a.reactive && `${a.reactive.charges} reactive blasts`, a.heatShield && `heat shield ${pct(a.heatShield)}`, a.facings && `only ${a.facings.join('/')}`,
      ].filter(Boolean);
      return `blocks kin ${pct(r.kinetic)} / pierce ${pct(r.pierce)} / thermal ${pct(r.thermal)} / elec ${pct(r.electric)}${extra.length ? ', ' + extra.join(', ') : ''}; ${base}`;
    }
    case 'weapon': {
      const w = def as WeaponDef;
      const bits: string[] = [`${w.kind}, size ${w.size}`];
      if (w.kind === 'ram' && w.ram) bits.push(`×${w.ram.mult} collision damage, takes ${pct(1 - w.ram.guard)} on that side`);
      else if (w.kind === 'wedge') bits.push(`wedge ${w.wedge}`);
      else if (w.dmg) bits.push(`${dmgText(w.dmg)}${isContinuous(w) ? '/s' : ' per hit'}`);
      if (w.cooldown) bits.push(`every ${w.cooldown} s`);
      if (w.range) bits.push(`range ${w.range} m`);
      bits.push(`arc ${Math.round((w.arc * 180) / Math.PI)}°`);
      if (w.ap) bits.push(`AP ${pct(w.ap)}`);
      if (w.ammo) bits.push(`${w.ammo} ammo`);
      if (w.energy) bits.push(`${w.energy} energy${isContinuous(w) ? '/s' : '/shot'}`);
      if (w.facings) bits.push(`mounts: ${w.facings.join('/')}`);
      if (w.topAttack) bits.push('hits top armour');
      if (w.turret) bits.push('turret');
      return `${bits.join(', ')}; ${base}`;
    }
    case 'module': {
      const m = def as ModuleDef;
      return `${m.kind} module, size ${m.size}, ${m.slot === 'bay' ? 'internal bay' : m.slot === 'mount' ? 'needs a hardpoint' : 'bay or hardpoint'}${m.active ? ', TRIGGERED via tactics.modules' : ', passive'}; ${base}`;
    }
    case 'controller': {
      const c = def as ControllerDef;
      return `thinks every ${c.tick} s, lag ${c.latency} s, max ${c.maxRules} tactic rules, aim error ${c.aim} rad, EMP/stun hardening ${pct(c.hardening)}; ${base}`;
    }
    case 'sensor': {
      const s = def as SensorDef;
      return `detail range ${s.range} m, level ${s.level}, detects mines/cloaks at ${s.detect} m, jam resist ${pct(s.jamResist)}; ${base}`;
    }
  }
  return base;
}

/** One table row: id | name | tier | stats | desc. */
export function partRow(id: string, extra: string[] = []): string {
  const d = CATALOG[id];
  return `| \`${id}\` | ${d.name} | ${[...extra, `T${d.tier}`].join(' | ')} | ${partStats(d)}. ${d.desc} |`;
}

export function buildSummary(b: BotBuild): string {
  const st = buildStats(b);
  const nm = (id: string | null | undefined) => (id ? CATALOG[id]?.name ?? id : '—');
  const weapons = slotList(b).filter((s) => s.key.startsWith('mount.')).map((s) => `${s.def.name} (${s.key.split('.')[1]})`);
  const armor = slotList(b).filter((s) => s.key.startsWith('armor.')).map((s) => `${s.key.split('.')[1]}: ${s.def.name}`);
  return `${rivalQuote(b.name, 24)}: ${nm(b.chassis)}, ${nm(b.drive)}, ${nm(b.motor)}, ${nm(b.power)}, ${nm(b.controller)}${b.sensor ? ', ' + nm(b.sensor) : ''}; ` +
    `weapons/mounts: ${weapons.join(', ') || 'none'}; armour: ${armor.join(', ') || 'none'}; bays: ${b.bays.map(nm).join(', ') || 'none'}. ` +
    `${st.mass} kg, hull ${st.hullHp}, armour ${st.armorHp} HP, top speed ${st.topSpeed} m/s, push ${st.pushForce} N, ${st.maxRules} rules, list value ${st.cost} cr.`;
}

export function buildJson(b: BotBuild): string {
  return JSON.stringify(b);
}

export function catalogTables(): string {
  const cats: [string, string][] = [
    ['chassis', 'Chassis'], ['drive', 'Drives'], ['motor', 'Motors'], ['power', 'Power'], ['controller', 'Controllers'], ['sensor', 'Sensors'],
    ['armor', 'Armour'], ['weapon', 'Weapons'], ['module', 'Modules'],
  ];
  const out: string[] = [];
  for (const [cat, title] of cats) {
    out.push(`### ${title}`);
    out.push('| id | name | list cr | tier | stats |');
    out.push('|---|---|---|---|---|');
    for (const p of PARTS.filter((x) => x.category === cat)) out.push(partRow(p.id, [String(p.cost)]) + (p.core ? '' : ''));
    out.push('');
  }
  return out.join('\n');
}

/** Cost of the most expensive legal build found greedily (the "fully kitted top-tier bot" yardstick). */
export function topBuildCost(): { cost: number; build: BotBuild } {
  const by = (cat: string) => PARTS.filter((p) => p.category === cat).sort((a, b) => b.cost - a.cost);
  let best: { cost: number; build: BotBuild } = { cost: 0, build: null as unknown as BotBuild };
  for (const ch of by('chassis').slice(0, 3) as ChassisDef[]) {
    for (const dr of by('drive').slice(0, 4)) {
      const b: BotBuild = {
        name: 'Top kit', chassis: ch.id, drive: dr.id, motor: by('motor')[0].id, power: by('power')[0].id,
        controller: by('controller')[0].id, sensor: by('sensor')[0].id, armor: {}, mounts: {}, bays: [],
      };
      const ok = () => validateQuiet(b);
      if (!ok()) continue;
      for (const [f, pts] of Object.entries(ch.mounts)) {
        b.mounts[f as keyof typeof ch.mounts] = (pts ?? []).map(() => null);
        (pts ?? []).forEach((_size, i) => {
          for (const w of by('weapon')) {
            b.mounts[f as keyof typeof ch.mounts]![i] = w.id;
            if (ok()) return;
            b.mounts[f as keyof typeof ch.mounts]![i] = null;
          }
        });
      }
      for (let i = 0; i < ch.bays; i++) for (const m of by('module')) { b.bays.push(m.id); if (ok()) break; b.bays.pop(); }
      for (const f of ['front', 'left', 'right', 'rear', 'top', 'bottom'] as const) for (const a of by('armor')) { b.armor[f] = a.id; if (ok()) break; b.armor[f] = null; }
      const cost = buildStats(b).cost;
      if (cost > best.cost) best = { cost, build: JSON.parse(JSON.stringify(b)) };
    }
  }
  return best;
}

import { validateBuild } from '../engine/index';
function validateQuiet(b: BotBuild): boolean {
  return validateBuild(b).length === 0;
}
