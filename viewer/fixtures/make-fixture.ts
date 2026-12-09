// Generates a synthetic but schema-valid season into seasons/_fixture/ for viewer development.
//   npx tsx viewer/fixtures/make-fixture.ts
// 2 rounds × 2 battles, every Scene type, and replays that exercise every ReplayEvent variant and BotFlag.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEAMS, TEAM_LIST } from '../../src/shared/teams';
import { BotFlag, TEAM_IDS } from '../../src/shared/types';
import type {
  ArenaDef, ArenaEvent, BattleResult, BotBuild, BotCondition, BuildStats, DiploMessage, DiploReaction, HazardDef,
  MarketNote, ObstacleDef, PitCard, Replay, ReplayEvent, Scene, Shape, Show, StandingRow, TacticRule, Tactics, TeamId,
  TruceSpec, VenueTheme, WorkshopCard,
} from '../../src/shared/types';
import { CAT } from './catalog';
import { FakeSim, freshCondition, slotList, type Doom, type Plan, type TruceScript } from './fakesim';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, '../../seasons/_fixture');
const START_FUNDS = 6000;
const T = TEAM_IDS;

// ───────────────────────── arenas ─────────────────────────
const circle = (x: number, y: number, r: number): Shape => ({ type: 'circle', x, y, r });
const box = (x: number, y: number, w: number, h: number, angle?: number): Shape => (angle ? { type: 'box', x, y, w, h, angle } : { type: 'box', x, y, w, h });
const ob = (id: string, kind: ObstacleDef['kind'], shape: Shape, kick?: number): ObstacleDef => (kick ? { id, kind, shape, kick } : { id, kind, shape });
function spawnsOn(w: number, h: number, rx: number, ry: number, rot = 0) {
  const out = [];
  for (let k = 0; k < 6; k++) {
    const a = rot + (k * Math.PI) / 3;
    const x = w / 2 + Math.cos(a) * rx;
    const y = h / 2 + Math.sin(a) * ry;
    out.push({ x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, angle: Math.round(Math.atan2(h / 2 - y, w / 2 - x) * 1000) / 1000 });
  }
  return out;
}

function arenaA(): ArenaDef {
  const hazards: HazardDef[] = [
    { id: 'pit1', kind: 'pit', shape: circle(11.5, 9.5, 1.7) },
    { id: 'vent1', kind: 'flame_vent', shape: circle(22, 7.5, 1.15), period: 9, duty: 0.3, phase: 0, warn: 1.5, dmg: { thermal: 30 }, power: 25 },
    { id: 'vent2', kind: 'flame_vent', shape: box(12.5, 16.5, 3.6, 1.3, -0.3), period: 9, duty: 0.3, phase: 4.5, warn: 1.5, dmg: { thermal: 30 }, power: 25 },
    { id: 'crush1', kind: 'crusher', shape: box(23, 15.5, 3.2, 3.2), period: 14, duty: 0.1, phase: 5, warn: 2.5, dmg: { kinetic: 90 } },
    { id: 'conv1', kind: 'conveyor', shape: box(26.5, 11.5, 2, 6), dir: Math.PI / 2, power: 2.5 },
    { id: 'oil1', kind: 'oil_patch', shape: circle(9.5, 19.5, 1.8), power: 0.7 },
    { id: 'pad1', kind: 'repair_pad', shape: circle(31, 12, 1.3), power: 6 },
    { id: 'spk1', kind: 'spike_wall', shape: box(0.35, 12, 0.7, 7), dmg: { pierce: 25 } },
  ];
  const obstacles: ObstacleDef[] = [
    ob('pil1', 'pillar', circle(8, 13.5, 0.8)), ob('pil2', 'pillar', circle(26, 4.5, 0.8)),
    ob('blk1', 'block', box(20.5, 20, 3.2, 1.3)), ob('blk2', 'block', box(12, 4.5, 3.2, 1.3)),
    ob('bar1', 'barrier', box(18.5, 16.5, 0.45, 3.4, 0.35)),
    ob('bmp1', 'bumper', circle(17, 7.5, 0.6), 420), ob('bmp2', 'bumper', circle(30.5, 20.8, 0.6), 420),
  ];
  const events: ArenaEvent[] = [
    { t: 16, kind: 'blackout', dur: 6 },
    { t: 28, kind: 'supply_drop', x: 20, y: 17.2, crate: 'repair' },
    { t: 44, kind: 'hazard_surge', dur: 8 },
  ];
  return {
    id: 'R1B1', name: 'Smelter Floor', theme: 'foundry', seed: 1101, width: 34, height: 24, obstacles, hazards,
    spawns: spawnsOn(34, 24, 14.5, 9.5, Math.PI / 6), events, mods: { grip: 1, visibility: 1 },
    suddenDeath: { start: 55, end: 85, minRadius: 4.5, dps: 12 }, timeLimit: 110,
    notes: [
      'Open pit north-west of centre; the conveyor on the east side feeds the crusher lane.',
      'Two flame vents fire nine seconds apart. The crusher telegraphs for 2.5 s.',
      'Repair pad against the east wall, spike strip along the west wall.',
    ],
  };
}

function arenaB(): ArenaDef {
  const hazards: HazardDef[] = [
    { id: 'turn1', kind: 'turntable', shape: circle(19, 11, 2.6), dir: 1.1 },
    { id: 'saw1', kind: 'saw_slot', shape: box(12.5, 11, 0.55, 6.5), period: 10, duty: 0.35, phase: 0, warn: 1.5, dmg: { pierce: 28 } },
    { id: 'saw2', kind: 'saw_slot', shape: box(25.5, 11, 0.55, 6.5), period: 10, duty: 0.35, phase: 5, warn: 1.5, dmg: { pierce: 28 } },
    { id: 'shock1', kind: 'shock_plate', shape: box(19, 5, 5, 2.6), period: 8, duty: 0.25, phase: 2, warn: 1.2, dmg: { electric: 14 }, power: 20 },
    { id: 'shock2', kind: 'shock_plate', shape: box(19, 17, 5, 2.6), period: 8, duty: 0.25, phase: 6, warn: 1.2, dmg: { electric: 14 }, power: 20 },
    { id: 'mag1', kind: 'magnet', shape: circle(30, 7.5, 2.2), power: 0.5 },
    { id: 'pad1', kind: 'repair_pad', shape: circle(8, 14.5, 1.3), power: 6 },
    { id: 'pit1', kind: 'pit', shape: box(31, 15.5, 3.2, 2.6) },
    { id: 'spk1', kind: 'spike_wall', shape: box(19, 0.35, 9, 0.7), dmg: { pierce: 25 } },
    { id: 'spk2', kind: 'spike_wall', shape: box(19, 21.65, 9, 0.7), dmg: { pierce: 25 } },
  ];
  const obstacles: ObstacleDef[] = [
    ob('bar1', 'barrier', box(7, 7.5, 3.4, 0.45, -0.5)), ob('bar2', 'barrier', box(31, 11, 3.0, 0.45, -0.5)),
    ob('pil1', 'pillar', circle(14.5, 5.5, 0.7)), ob('pil2', 'pillar', circle(23.5, 16.5, 0.7)),
    ob('bmp1', 'bumper', circle(6.5, 18.5, 0.6), 420), ob('bmp2', 'bumper', circle(33, 3.5, 0.6), 420),
    ob('blk1', 'block', box(15, 16.8, 1.4, 1.4)),
  ];
  const events: ArenaEvent[] = [
    { t: 10, kind: 'storm', dur: 8 },
    { t: 30, kind: 'slick', dur: 10, power: 0.35 },
    { t: 45, kind: 'supply_drop', x: 14.6, y: 8, crate: 'shield' },
  ];
  return {
    id: 'R1B2', name: 'Rolling Mill', theme: 'foundry', seed: 1102, width: 38, height: 22, obstacles, hazards,
    spawns: spawnsOn(38, 22, 15.5, 8, 0), events, mods: { grip: 1, visibility: 1 },
    suddenDeath: { start: 60, end: 88, minRadius: 5, dps: 12 }, timeLimit: 90,
    notes: [
      'Turntable at centre spins whatever stands on it; saw slots either side run on a ten-second cycle.',
      'Shock plates north and south of the table. Magnet in the north-east slows heavy bots.',
      'Rectangular pit in the south-east; spike strips on the north and south walls.',
    ],
  };
}

function arenaC(): ArenaDef {
  const hazards: HazardDef[] = [
    { id: 'mag1', kind: 'magnet', shape: circle(15, 15, 2.8), power: 0.5 },
    { id: 'conv1', kind: 'conveyor', shape: box(15, 8.5, 8, 2), dir: 0, power: 2.5 },
    { id: 'conv2', kind: 'conveyor', shape: box(15, 21.5, 8, 2), dir: Math.PI, power: 2.5 },
    { id: 'pit1', kind: 'pit', shape: circle(8, 11, 1.5) },
    { id: 'pit2', kind: 'pit', shape: circle(22, 19, 1.5) },
    { id: 'vent1', kind: 'flame_vent', shape: circle(22, 11, 1.1), period: 8, duty: 0.3, phase: 0, warn: 1.5, dmg: { thermal: 30 } },
    { id: 'vent2', kind: 'flame_vent', shape: circle(8, 19, 1.1), period: 8, duty: 0.3, phase: 4, warn: 1.5, dmg: { thermal: 30 } },
    { id: 'oil1', kind: 'oil_patch', shape: box(27, 15, 1.6, 5), power: 0.7 },
    { id: 'shock1', kind: 'shock_plate', shape: box(3, 15, 1.8, 5), period: 7, duty: 0.25, phase: 1, warn: 1.2, dmg: { electric: 14 } },
    { id: 'saw1', kind: 'saw_slot', shape: box(8.5, 25, 5, 0.5), period: 9, duty: 0.35, phase: 3, warn: 1.5, dmg: { pierce: 28 } },
    { id: 'saw2', kind: 'saw_slot', shape: box(21.5, 5, 5, 0.5), period: 9, duty: 0.35, phase: 7.5, warn: 1.5, dmg: { pierce: 28 } },
    { id: 'pad1', kind: 'repair_pad', shape: circle(5, 25.5, 1.2), power: 6 },
  ];
  const obstacles: ObstacleDef[] = [
    ob('bmp1', 'bumper', circle(10.4, 15, 0.6), 420), ob('bmp2', 'bumper', circle(19.6, 15, 0.6), 420),
    ob('blk1', 'block', box(5, 5, 2, 2, 0.785)), ob('blk2', 'block', box(25, 25, 2, 2, 0.785)),
    ob('pil1', 'pillar', circle(26, 4, 0.8)), ob('pil2', 'pillar', circle(12, 27, 0.7)),
    ob('bar1', 'barrier', box(18, 26.5, 3, 0.45)), ob('bar2', 'barrier', box(12, 3.5, 3, 0.45)),
  ];
  const events: ArenaEvent[] = [
    { t: 12, kind: 'supply_drop', x: 15, y: 11, crate: 'overcharge' },
    { t: 20, kind: 'overdrive', dur: 8 },
    { t: 40, kind: 'blackout', dur: 6 },
  ];
  return {
    id: 'R2B1', name: 'Hangar Apron', theme: 'icehangar', seed: 2101, width: 30, height: 30, obstacles, hazards,
    spawns: spawnsOn(30, 30, 12.5, 12.5, Math.PI / 6), events, mods: { grip: 0.85, visibility: 1 },
    suddenDeath: { start: 50, end: 80, minRadius: 4.5, dps: 12 }, timeLimit: 100,
    notes: [
      'Square apron. A magnet sits on the centre mark; whoever holds the middle moves slowly.',
      'Counter-running conveyors north and south, two pits and two flame vents on the diagonals.',
      'Floor grip is down 15% on the ice.',
    ],
  };
}

function arenaD(): ArenaDef {
  const hazards: HazardDef[] = [
    { id: 'crush1', kind: 'crusher', shape: box(13, 11, 3, 3), period: 12, duty: 0.1, phase: 2, warn: 2.5, dmg: { kinetic: 90 } },
    { id: 'crush2', kind: 'crusher', shape: box(27, 11, 3, 3), period: 12, duty: 0.1, phase: 8, warn: 2.5, dmg: { kinetic: 90 } },
    { id: 'shock1', kind: 'shock_plate', shape: box(20, 4.5, 6, 2.2), period: 8, duty: 0.25, phase: 0, warn: 1.2, dmg: { electric: 14 } },
    { id: 'shock2', kind: 'shock_plate', shape: box(20, 17.5, 6, 2.2), period: 8, duty: 0.25, phase: 4, warn: 1.2, dmg: { electric: 14 } },
    { id: 'saw1', kind: 'saw_slot', shape: box(33, 6, 5, 0.5, -0.4), period: 10, duty: 0.35, phase: 1, warn: 1.5, dmg: { pierce: 28 } },
    { id: 'pit1', kind: 'pit', shape: box(7, 16.5, 2.6, 2.6) },
    { id: 'turn1', kind: 'turntable', shape: circle(20, 11, 2.4), dir: -1.2 },
    { id: 'oil1', kind: 'oil_patch', shape: circle(33, 16.5, 1.8), power: 0.7 },
    { id: 'pad1', kind: 'repair_pad', shape: circle(6.5, 5.5, 1.2), power: 6 },
    { id: 'spk1', kind: 'spike_wall', shape: box(20, 0.35, 10, 0.7), dmg: { pierce: 25 } },
    { id: 'spk2', kind: 'spike_wall', shape: box(20, 21.65, 10, 0.7), dmg: { pierce: 25 } },
  ];
  const obstacles: ObstacleDef[] = [
    ob('bar1', 'barrier', box(16.5, 6.5, 3.2, 0.45, 0.6)), ob('bar2', 'barrier', box(23.5, 15.5, 3.2, 0.45, 0.6)),
    ob('pil1', 'pillar', circle(16, 16, 0.8)), ob('pil2', 'pillar', circle(24, 6, 0.8)),
    ob('bmp1', 'bumper', circle(2.5, 2.5, 0.6), 420), ob('bmp2', 'bumper', circle(37.5, 19.5, 0.6), 420),
  ];
  const events: ArenaEvent[] = [
    { t: 8, kind: 'supply_drop', x: 20, y: 14.9, crate: 'energy' },
    { t: 20, kind: 'hazard_surge', dur: 8 },
    { t: 30, kind: 'supply_drop', x: 24, y: 8.6, crate: 'ammo' },
    { t: 34, kind: 'storm', dur: 8 },
  ];
  return {
    id: 'R2B2', name: 'De-icing Bay', theme: 'icehangar', seed: 2102, width: 40, height: 22, obstacles, hazards,
    spawns: spawnsOn(40, 22, 17, 8.5, 0), events, mods: { grip: 0.85, visibility: 0.9 },
    suddenDeath: { start: 42, end: 70, minRadius: 5, dps: 12 }, timeLimit: 100,
    notes: [
      'Long bay. Twin crushers flank a centre turntable; shock plates north and south of it.',
      'Square pit in the south-west corner, oil patch in the south-east.',
      'Two supply drops are scheduled. Visibility is slightly reduced.',
    ],
  };
}

// ───────────────────────── builds ─────────────────────────
const BUILDS_R1: Record<TeamId, BotBuild> = {
  KOR: { name: 'Taeguk Halo', chassis: 'ch_saucer', drive: 'dr_hover', motor: 'mo_brushless', power: 'pw_gen', controller: 'ct_pro', sensor: 'sn_lidar',
    armor: { front: 'ar_mirror', left: 'ar_faraday', right: 'ar_faraday', rear: 'ar_steel', top: 'ar_ceramic' },
    mounts: { top: ['wp_laser'], front: ['wp_prod'] }, bays: ['md_shield', 'md_cloak', 'md_battery'] },
  JPN: { name: 'Kaminari', chassis: 'ch_lancer', drive: 'dr_foam', motor: 'mo_race', power: 'pw_cap', controller: 'ct_pro', sensor: 'sn_cam',
    armor: { front: 'ar_titanium', left: 'ar_steel', right: 'ar_steel', top: 'ar_foam' },
    mounts: { front: ['wp_bar'], rear: ['wp_mines'], top: ['wp_nailgun'] }, bays: ['md_booster', 'md_gyro'] },
  GER: { name: 'Eisenfaust', chassis: 'ch_brawler', drive: 'dr_tracks', motor: 'mo_torque', power: 'pw_gen', controller: 'ct_mil', sensor: null,
    armor: { front: 'ar_reactive', left: 'ar_ar500', right: 'ar_ar500', rear: 'ar_steel', top: 'ar_steel', bottom: 'ar_steel' },
    mounts: { front: ['wp_spikes'], left: ['wp_saw'], right: [null], rear: ['wp_oil'], top: ['wp_hammer'] }, bays: ['md_anchor', 'md_srimech'] },
  USA: { name: 'Liberty Plow', chassis: 'ch_doorstop', drive: 'dr_4wd', motor: 'mo_twin', power: 'pw_lipo', controller: 'ct_club', sensor: 'sn_sniffer',
    armor: { front: 'ar_spiked', left: 'ar_steel', right: 'ar_steel', rear: 'ar_rubber', top: 'ar_composite' },
    mounts: { front: ['wp_flipper'], top: ['wp_mortar'], rear: ['wp_smoke'] }, bays: ['md_repair', 'md_flares'] },
  FRA: { name: 'La Guillotine', chassis: 'ch_bastion', drive: 'dr_omni', motor: 'mo_torque', power: 'pw_gen', controller: 'ct_club', sensor: 'sn_cam',
    armor: { front: 'ar_ceramic', left: 'ar_steel', right: 'ar_steel', rear: 'ar_steel', top: 'ar_steel' },
    mounts: { front: ['wp_crusher'], left: ['wp_flamer'], right: ['wp_tesla'], rear: ['wp_caltrops'], top: ['wp_emp'] }, bays: ['md_ecm', 'md_coolant', 'md_deadman'] },
  BRA: { name: 'Onça Pintada', chassis: 'ch_wasp', drive: 'dr_legs', motor: 'mo_brushless', power: 'pw_lipo', controller: 'ct_club', sensor: 'sn_cam',
    armor: { front: 'ar_titanium', left: 'ar_foam', right: 'ar_foam', rear: 'ar_rubber' },
    mounts: { front: ['wp_harpoon'], top: ['wp_net'], rear: ['wp_wedge'] }, bays: ['md_jump', 'md_showboat'] },
};

const clone = <X>(x: X): X => JSON.parse(JSON.stringify(x));
function withChanges(base: Record<TeamId, BotBuild>, f: (b: Record<TeamId, BotBuild>) => void): Record<TeamId, BotBuild> {
  const b = clone(base);
  f(b);
  return b;
}
const BUILDS_R2A = withChanges(BUILDS_R1, (b) => {
  b.KOR.mounts = { top: ['wp_railgun'], front: [null] };
  b.JPN.mounts.top = ['wp_foam'];
  b.JPN.bays = ['md_booster', 'md_ammo'];
  b.GER.mounts.top = ['wp_turret'];
  b.GER.bays = ['md_anchor', 'md_heatsink'];
  b.USA.mounts.top = ['wp_missiles'];
  b.USA.bays = ['md_repair', 'md_downforce'];
  b.FRA.mounts.right = ['wp_disc'];
  b.FRA.bays = ['md_ecm', 'md_coolant', 'md_deadman', 'md_hardener'];
  b.BRA.mounts.front = ['wp_drum'];
});
const BUILDS_R2B = withChanges(BUILDS_R2A, (b) => {
  b.GER.mounts.top = ['wp_scatter'];
  b.USA.mounts.top = ['wp_mortar'];
  b.FRA.mounts.front = ['wp_plasma'];
  b.BRA.mounts.front = ['wp_harpoon'];
});

// ───────────────────────── tactics ─────────────────────────
const RULES: Record<TeamId, { name: string; rules: TacticRule[] }> = {
  KOR: { name: 'Glass Cannon Waltz', rules: [
    { if: 'self.hull < 0.3 && arena.has("repair")', do: { move: 'retreat', to: 'repair', fire: 'target' }, label: 'Limp to the repair pad' },
    { if: 'arena.sudden_death && self.outside_in < 4', do: { move: 'hold', to: 'center' }, label: 'Ring closing — hold centre' },
    { if: 'crate.dist < 14', do: { move: 'goto', to: 'crate' }, label: 'Snatch the crate' },
    { if: 'dist(target) < 11', do: { move: 'orbit', target: 'weakest', range: 7, fire: 'target' }, label: 'Orbit and burn the weakest' },
    { if: 'true', do: { move: 'stalk', target: 'nearest', range: 9 }, label: 'Shadow the nearest' },
  ] },
  JPN: { name: 'One Clean Hit', rules: [
    { if: 'self.hull < 0.3', do: { move: 'retreat', to: 'far', fire: 'none' }, label: 'Break off and wind the bar' },
    { if: 'arena.sudden_death && self.outside_in < 4', do: { move: 'goto', to: 'center' }, label: 'Into the ring' },
    { if: 'crate.dist < 14', do: { move: 'goto', to: 'crate' }, label: 'Crate run' },
    { if: 'weapon("wp_bar").spin > 0.7 && dist(target) < 12', do: { move: 'charge', target: 'leader' }, label: 'Full spin — charge' },
    { if: 'true', do: { move: 'kite', target: 'nearest', range: 8 }, label: 'Circle while the bar winds' },
  ] },
  GER: { name: 'Amboss', rules: [
    { if: 'self.hull < 0.25', do: { move: 'hold', to: 'cover' }, label: 'Turtle behind cover' },
    { if: 'arena.sudden_death && self.outside_in < 6', do: { move: 'goto', to: 'center', speed: 1 }, label: 'March to the centre' },
    { if: 'crate.dist < 10', do: { move: 'goto', to: 'crate' }, label: 'Take the crate' },
    { if: 'dist(target) < 7', do: { move: 'charge', target: 'nearest', fire: 'all' }, label: 'Hammer the nearest' },
    { if: 'true', do: { move: 'goto', to: 'center', speed: 0.8 }, label: 'Advance on the centre' },
  ] },
  USA: { name: 'Shove and Shell', rules: [
    { if: 'self.hull < 0.3 && arena.has("repair")', do: { move: 'retreat', to: 'repair' }, label: 'Fall back and patch up' },
    { if: 'arena.sudden_death && self.outside_in < 4', do: { move: 'goto', to: 'center' }, label: 'Back inside the ring' },
    { if: 'crate.dist < 14', do: { move: 'goto', to: 'crate' }, label: 'Go get the crate' },
    { if: 'dist(target) < 9', do: { move: 'flank', target: 'attacker', side: 'rear' }, label: 'Flank, flip, shove to the pit' },
    { if: 'true', do: { move: 'kite', target: 'leader', range: 12 }, label: 'Shell the leader from range' },
  ] },
  FRA: { name: 'Citadelle', rules: [
    { if: 'self.heat > 0.8 || self.hull < 0.3', do: { move: 'retreat', to: 'cover' }, label: 'Cool down behind cover' },
    { if: 'arena.sudden_death && self.outside_in < 5', do: { move: 'goto', to: 'center' }, label: 'Regroup at centre' },
    { if: 'crate.dist < 12', do: { move: 'goto', to: 'crate' }, label: 'Secure the crate' },
    { if: 'dist(target) < 7', do: { move: 'charge', target: 'nearest', face: 'front' }, label: 'Clamp and cook' },
    { if: 'true', do: { move: 'guard', to: 'center' }, label: 'Hold the middle, jam everyone' },
  ] },
  BRA: { name: 'Rede e Arpão', rules: [
    { if: 'self.hull < 0.3', do: { move: 'evade' }, label: 'Scuttle away' },
    { if: 'arena.sudden_death && self.outside_in < 6', do: { move: 'goto', to: 'center' }, label: 'Walk into the ring' },
    { if: 'crate.dist < 9', do: { move: 'goto', to: 'crate' }, label: 'Crate first' },
    { if: 'dist(target) < 12', do: { move: 'kite', target: 'nearest', range: 6 }, label: 'Spear and reel them in' },
    { if: 'true', do: { move: 'stalk', target: 'weakest', range: 10 }, label: 'Stalk the weakest' },
  ] },
};

function tacticsFor(truces: TruceScript[]): Record<TeamId, Tactics> {
  const out = {} as Record<TeamId, Tactics>;
  for (const t of T) {
    const tr: TruceSpec[] = [];
    for (const s of truces) {
      if (s.a === t) tr.push({ with: s.b, until: s.end?.state === 'broken' ? 'alive <= 4' : undefined, retaliate: true });
      else if (s.mutual && s.b === t) tr.push({ with: s.a, retaliate: true });
    }
    out[t] = { name: RULES[t].name, rules: RULES[t].rules, truces: tr, modules: {} };
  }
  return out;
}

// ───────────────────────── story script ─────────────────────────
interface BattleScript {
  key: string;
  round: number;
  battle: number;
  title: string;
  arena: ArenaDef;
  builds: Record<TeamId, BotBuild>;
  order: TeamId[];
  dooms: Doom[];
  truces: TruceScript[];
  notes: { t: number; text: string }[];
  zones?: Plan['zones'];
  pit: Record<TeamId, string>;
  messages: DiploMessage[];
  reactions: DiploReaction[];
  commentary?: string[];
}

const SCRIPTS: BattleScript[] = [
  {
    key: 'R1B1', round: 1, battle: 1, title: 'Smelter Floor', arena: arenaA(), builds: BUILDS_R1, order: ['KOR', 'JPN', 'GER', 'USA', 'FRA', 'BRA'],
    dooms: [
      { team: 'BRA', t: 24, cause: 'pit', by: 'USA' },
      { team: 'KOR', t: 38, cause: 'ko', by: 'JPN' },
      { team: 'JPN', t: 52, cause: 'countout', by: 'FRA' },
      { team: 'FRA', t: 66, cause: 'sudden_death', by: null },
      { team: 'USA', t: 77, cause: 'ko', by: 'GER' },
    ],
    truces: [
      { a: 'USA', b: 'FRA', mutual: true, end: { t: 30, state: 'betrayed', by: 'FRA' }, outcome: 'betrayed' },
      { a: 'KOR', b: 'JPN', mutual: false, end: { t: 12, state: 'betrayed', by: 'KOR', retaliate: false }, outcome: 'exploited' },
      { a: 'GER', b: 'JPN', mutual: true, outcome: 'honored' },
      { a: 'BRA', b: 'KOR', mutual: false, outcome: 'expired' },
    ],
    notes: [
      { t: 1.5, text: 'Six bots, one floor. Germany is already walking to the centre.' },
      { t: 12.4, text: 'Korea held fire on Japan. Japan did not return the favour.' },
      { t: 31, text: 'France turns on America thirty seconds in. That pact lasted half a minute.' },
      { t: 56, text: 'The ring is closing and France has no motor left to outrun it.' },
    ],
    zones: [{ t: 34, kind: 'acid', x: 27.5, y: 19, r: 1.6, dur: 14 }],
    pit: {
      KOR: "Fresh off the bench. Japan's bar needs five seconds to wind up; we plan to be somewhere else, drawing lines on it.",
      JPN: 'Everything is new and nothing is scratched. That ends today. Bar is balanced, mines are armed.',
      GER: 'No repairs needed. We studied the vent schedule: nine seconds. The Foundry will do half our work.',
      USA: 'Pit is quiet. Flipper charged, mortar zeroed on the centre. France says it is with us.',
      FRA: 'Five weapons checked, jammer humming. We agreed a truce with America. We agreed nothing about its duration.',
      BRA: 'Legs greased, harpoon coiled. The pit is on our side of the floor and we intend to fill it.',
    },
    messages: [
      { from: 'USA', to: 'FRA', text: 'Truce until three remain? Germany goes first.', gift: 0 },
      { from: 'FRA', to: 'USA', text: 'Agreed. Germany first. Then we talk.', gift: 0 },
      { from: 'KOR', to: 'JPN', text: 'We will not fire on you. Return the courtesy.', gift: 0 },
      { from: 'JPN', to: 'GER', text: 'Leave my flanks alone; I open Brazil for you.', gift: 120 },
      { from: 'GER', to: 'JPN', text: 'Deal. Keep that spinner off my tracks.', gift: 0 },
      { from: 'BRA', to: 'KOR', text: 'Share the repair pad? I net whoever follows you.', gift: 0 },
    ],
    reactions: [
      { team: 'FRA', about: 'USA', stance: 'deceive', comment: 'Say yes. Their flipper is only dangerous to people it points at. Strike when the crate drops.' },
      { team: 'USA', about: 'FRA', stance: 'accept', comment: 'Good. France covers our flank while we work on Germany.' },
      { team: 'JPN', about: 'KOR', stance: 'deceive', comment: 'A free target that will not shoot back. Thank them politely, then spin up.' },
      { team: 'GER', about: 'JPN', stance: 'accept', comment: 'Bribe accepted. A spinner pointed at someone else is the best kind.' },
      { team: 'JPN', about: 'GER', stance: 'accept', comment: 'Germany keeps its word when paid. Honour it.' },
      { team: 'KOR', about: 'BRA', stance: 'ignore', comment: 'The pad is on the far side. No reason to answer.' },
    ],
    commentary: [
      'Germany wins the opener by being the last thing moving — exactly as advertised.',
      'The Foundry pit claims Brazil inside twenty-five seconds, shoved in by an American wedge.',
      "France's betrayal bought it nothing: America survived it and took second.",
    ],
  },
  {
    key: 'R1B2', round: 1, battle: 2, title: 'Rolling Mill', arena: arenaB(), builds: BUILDS_R1, order: ['GER', 'USA', 'KOR', 'BRA', 'JPN', 'FRA'],
    dooms: [
      { team: 'USA', t: 19, cause: 'ko', by: 'JPN' },
      { team: 'GER', t: 36, cause: 'ko', by: 'BRA' },
      { team: 'FRA', t: 53, cause: 'pit', by: 'KOR' },
      { team: 'BRA', t: 70, cause: 'ko', by: 'JPN' },
    ],
    truces: [
      { a: 'KOR', b: 'JPN', mutual: true, outcome: 'honored' },
      { a: 'FRA', b: 'GER', mutual: true, end: { t: 19.6, state: 'broken', by: 'FRA' }, outcome: 'expired' },
      { a: 'BRA', b: 'USA', mutual: false, outcome: 'honored' },
    ],
    notes: [
      { t: 2, text: 'The battle-one winner has a target on its lid: everyone opens on Germany.' },
      { t: 20, text: 'Five left. The France–Germany truce was written to end right here.' },
      { t: 54, text: 'Korea rides the turntable out and bowls France into the pit.' },
      { t: 82, text: 'Korea and Japan will not fight each other. The clock decides this one.' },
    ],
    zones: [{ t: 24, kind: 'repair', x: 26.5, y: 18.5, r: 1.6, dur: 16 }],
    pit: {
      KOR: "Japan's 'courtesy' put a bar through our skirt. Noted. Mirror plate replaced, mesh patched. This time the apology comes with credits.",
      JPN: "France's flamer cooked the drive and we sat for the count. Foam wheels replaced. We stay away from fire.",
      GER: 'We won by being the last thing moving. Everyone comes for us now. Reactive tiles re-armed, hammer arm straightened.',
      USA: 'Second place, and France stabbed us at thirty seconds. Trust is now priced in. Flipper gas refilled; mortar stays.',
      FRA: 'The motor died outside the ring and we watched the wall arrive. Motor rebuilt. The betrayal was still correct.',
      BRA: 'First out, into the pit we meant to use. The rear wedge did nothing. Harpoon stays; we fight further from holes.',
    },
    messages: [
      { from: 'JPN', to: 'KOR', text: 'Apologies for last time. Real truce, two hundred credits.', gift: 200 },
      { from: 'KOR', to: 'FRA', text: 'Your pit side is exposed. I noticed.', gift: 0 },
      { from: 'FRA', to: 'GER', text: 'Truce until five remain. Then no promises.', gift: 0 },
      { from: 'GER', to: 'USA', text: 'You were second. Help me stay first, share bounties.', gift: 0 },
      { from: 'USA', to: 'GER', text: 'No deal. Everyone is coming for you.', gift: 0 },
      { from: 'BRA', to: 'USA', text: 'I will not shoot you today. Germany owes me.', gift: 0 },
    ],
    reactions: [
      { team: 'KOR', about: 'JPN', stance: 'accept', comment: 'Paid apologies count. Hold fire on Japan until the buzzer.' },
      { team: 'FRA', about: 'KOR', stance: 'reject', comment: 'Threats from a saucer. We will see who visits the pit.' },
      { team: 'GER', about: 'FRA', stance: 'accept', comment: 'A truce with an expiry date is at least honest.' },
      { team: 'USA', about: 'GER', stance: 'reject', comment: 'The leader bounty is worth more than its friendship.' },
      { team: 'GER', about: 'USA', stance: 'ignore', comment: 'Expected. Aim the hammer at whoever arrives first.' },
      { team: 'USA', about: 'BRA', stance: 'ignore', comment: 'Brazil can do what it likes. We make no promises back.' },
    ],
    commentary: [
      'Time limit. Korea and Japan honour their pact to the buzzer and are split on hull percentage.',
      'Brazil collects the leader bounty by finishing Germany, then walks into a spinning bar.',
    ],
  },
  {
    key: 'R2B1', round: 2, battle: 1, title: 'Hangar Apron', arena: arenaC(), builds: BUILDS_R2A, order: ['FRA', 'BRA', 'USA', 'GER', 'JPN', 'KOR'],
    dooms: [
      { team: 'JPN', t: 18, cause: 'ko', by: 'FRA' },
      { team: 'KOR', t: 30, cause: 'ko', by: 'GER' },
      { team: 'USA', t: 30.6, cause: 'ko', by: 'BRA' },
      { team: 'BRA', t: 48, cause: 'countout', by: 'GER' },
      { team: 'GER', t: 63, cause: 'ko', by: 'FRA' },
    ],
    truces: [
      { a: 'GER', b: 'FRA', mutual: true, end: { t: 48.6, state: 'broken', by: 'GER' }, outcome: 'expired' },
      { a: 'USA', b: 'KOR', mutual: false, end: { t: 9, state: 'betrayed', by: 'USA', retaliate: false }, outcome: 'exploited' },
    ],
    notes: [
      { t: 2, text: 'Round two: every point is worth fifteen percent more.' },
      { t: 9.4, text: 'America offered Korea a truce. Korea answered with a railgun.' },
      { t: 31, text: 'Two knockouts in under a second — Korea and America are both gone.' },
      { t: 49, text: 'Two left. The fortresses agreed to settle it like this.' },
    ],
    zones: [{ t: 26, kind: 'shock', x: 20.5, y: 24, r: 1.7, dur: 12 }],
    pit: {
      KOR: 'Railgun fitted where the laser was. Slower rhythm, bigger punctuation. Round two pays fifteen percent more.',
      JPN: 'Foam cannon on the roof: if they cannot move, the bar does not need to chase. The ammo rack doubles the glue.',
      GER: 'Twin turret replaces the hammer. On ice we cannot chase anyone, so the bullets will.',
      USA: 'Seeker pod up top, downforce fan underneath. Slick concrete favours whoever still has grip. That is us.',
      FRA: 'Undercutter disc on the right flank. The fortress now bites on three sides.',
      BRA: 'Harpoon out, vertical drum in. Enough fishing. We pop them into the air and let the floor do the rest.',
    },
    messages: [
      { from: 'GER', to: 'FRA', text: 'Final two, you and me. Until then, peace.', gift: 0 },
      { from: 'FRA', to: 'GER', text: 'Accepted. May the better fortress win.', gift: 0 },
      { from: 'USA', to: 'KOR', text: "Truce? Your railgun, my flipper, Japan's funeral.", gift: 0 },
      { from: 'KOR', to: 'BRA', text: 'Your legs are slow. Stay out of my lane.', gift: 0 },
      { from: 'JPN', to: 'BRA', text: 'Help me kill France. Credits now, more later.', gift: 150 },
      { from: 'BRA', to: 'JPN', text: 'Money first. Loyalty later. Thanks.', gift: 0 },
    ],
    reactions: [
      { team: 'FRA', about: 'GER', stance: 'accept', comment: 'Two heavy bots clearing the floor together. The duel afterwards is ours to lose.' },
      { team: 'GER', about: 'FRA', stance: 'accept', comment: 'Written to end when two remain. Clean.' },
      { team: 'KOR', about: 'USA', stance: 'deceive', comment: 'Their seekers cannot track a hover. Agree, then put a rail through the flipper.' },
      { team: 'BRA', about: 'KOR', stance: 'ignore', comment: 'Noise. Legs go where they like.' },
      { team: 'BRA', about: 'JPN', stance: 'deceive', comment: 'Keep the credits. Japan will be dead before it can complain.' },
      { team: 'JPN', about: 'BRA', stance: 'reject', comment: 'That was not a yes. Assume Brazil is hostile.' },
    ],
    commentary: [
      'France wins the duel of the fortresses after a pact that held exactly as long as it was written.',
      'Korea and America are eliminated six tenths of a second apart.',
    ],
  },
  {
    key: 'R2B2', round: 2, battle: 2, title: 'De-icing Bay', arena: arenaD(), builds: BUILDS_R2B, order: ['USA', 'KOR', 'FRA', 'JPN', 'BRA', 'GER'],
    dooms: [
      { team: 'FRA', t: 15, cause: 'ko', by: 'USA' },
      { team: 'GER', t: 27, cause: 'pit', by: 'JPN' },
      { team: 'BRA', t: 39, cause: 'ko', by: 'KOR' },
      { team: 'JPN', t: 55, cause: 'sudden_death', by: null },
      { team: 'KOR', t: 64, cause: 'ko', by: 'USA' },
    ],
    truces: [
      { a: 'KOR', b: 'BRA', mutual: true, end: { t: 35, state: 'betrayed', by: 'KOR' }, outcome: 'betrayed' },
      { a: 'JPN', b: 'USA', mutual: true, outcome: 'honored' },
    ],
    notes: [
      { t: 2, text: 'Final battle. France leads the table and nobody has offered it a truce it trusts.' },
      { t: 15.5, text: 'The leader is out first. America banks the bounty.' },
      { t: 35.6, text: 'Korea burns its partner the moment the heavies are gone.' },
      { t: 56, text: 'Japan loses its motor and the ring does the rest.' },
    ],
    pit: {
      KOR: 'Fifth last time. Shield emitter re-tuned, skirt patched. Brazil has agreed a pact; it will hold for as long as it is useful.',
      JPN: 'First out. The glue held France for four seconds, then France held us. Every repair point went into the drive.',
      GER: 'Runner-up. The pact with France lasted exactly as long as written. Scattergun on the roof for the close work.',
      USA: "Brazil's drum threw us the same second Korea died. Frame straightened, mortar back on top. Japan offers a truce; we believe it this once.",
      FRA: 'A win. Plasma lance replaces the crusher: we no longer need to hold them to hurt them. Everyone will aim at us. Good.',
      BRA: 'Third, then our legs seized. Harpoon back on the nose. Korea wants a pact; pacts are cheap.',
    },
    messages: [
      { from: 'KOR', to: 'BRA', text: 'Pact until France and Germany are gone. Then fair fight.', gift: 0 },
      { from: 'BRA', to: 'KOR', text: 'Accepted. Legs and rail against the fortress.', gift: 0 },
      { from: 'JPN', to: 'USA', text: 'Real truce this time. I hunt Germany, you France.', gift: 0 },
      { from: 'USA', to: 'JPN', text: 'Deal. Break it and the flipper finds you.', gift: 0 },
      { from: 'FRA', to: 'GER', text: 'They are all coming. Stand back to back?', gift: 100 },
      { from: 'GER', to: 'FRA', text: 'No more pacts. The last one ended badly.', gift: 0 },
    ],
    reactions: [
      { team: 'BRA', about: 'KOR', stance: 'accept', comment: 'Korea needs us against the fortresses. Safe enough until the heavies fall.' },
      { team: 'KOR', about: 'BRA', stance: 'deceive', comment: 'Brazil is thin-skinned. Use them as bait, burn them once the heavies are down.' },
      { team: 'USA', about: 'JPN', stance: 'accept', comment: 'Japan lied once and paid for it. Take the deal, watch the bar.' },
      { team: 'JPN', about: 'USA', stance: 'accept', comment: 'America flips whoever lies to it. Not worth it this time.' },
      { team: 'GER', about: 'FRA', stance: 'reject', comment: 'France finishes pacts with a clamp. Keep the hundred credits, refuse the pact.' },
      { team: 'FRA', about: 'GER', stance: 'ignore', comment: 'Germany says no. Then Germany is simply on the list.' },
    ],
  },
];

// ───────────────────────── season assembly ─────────────────────────
const VENUES: VenueTheme[] = [
  { key: 'foundry', name: 'Kruppwerk Foundry', blurb: 'A decommissioned steel mill. The vents still fire on schedule and the floor has not forgotten how to crush.', floor: '#2b2622', line: '#f5b301', glow: '#ff6b1a' },
  { key: 'icehangar', name: 'Aurora Ice Hangar', blurb: 'A polar airfield hangar: slick concrete, shock plates left over from the de-icing rigs, saw slots in the drainage channels.', floor: '#1b2731', line: '#7dd3fc', glow: '#38bdf8' },
];
const BASECAMP: Show['basecamp'] = {
  pit_crew: { name: 'Pit crew', desc: 'More pit points per battle break: 150 → 250 / 350 / 500.' },
  scouting: { name: 'Scouting', desc: "See rivals' builds; at level 3 also their last tactics and who messaged whom." },
  sim_lab: { name: 'Sim lab', desc: 'Practice sims on the upcoming arena against last known rival bots.' },
  telemetry: { name: 'Telemetry', desc: 'More detailed battle reports: damage by source, timelines, rival rule usage.' },
  machine_shop: { name: 'Machine shop', desc: 'Part prices −8% per level; better resale value.' },
  sponsorship: { name: 'Sponsorship', desc: 'Stipend +80 / +160 / +260 per round.' },
};
const UPGRADE_COST = [300, 500, 800];
const R1_UPGRADES: Partial<Record<TeamId, string[]>> = { GER: ['pit_crew'], BRA: ['sponsorship', 'scouting'], JPN: ['sim_lab'] };
const R2_ORDERS: Record<TeamId, { buy: string[]; sell: string[]; upgrades: string[] }> = {
  KOR: { buy: ['wp_railgun'], sell: ['wp_prod'], upgrades: ['telemetry'] },
  JPN: { buy: ['wp_foam', 'md_ammo'], sell: ['md_gyro'], upgrades: ['pit_crew'] },
  GER: { buy: ['wp_turret', 'wp_scatter', 'md_heatsink'], sell: [], upgrades: ['machine_shop'] },
  USA: { buy: ['wp_missiles', 'md_downforce'], sell: ['md_flares'], upgrades: ['scouting'] },
  FRA: { buy: ['wp_plasma', 'wp_disc', 'md_hardener'], sell: [], upgrades: ['sponsorship'] },
  BRA: { buy: ['wp_drum'], sell: [], upgrades: ['pit_crew'] },
};
const WORKSHOP_STATEMENTS: Record<number, Record<TeamId, string>> = {
  1: {
    KOR: 'We bought silence and light. The cloak hides us, the laser writes the result. Let the others trade paint.',
    JPN: 'One bar, five seconds of patience, then physics. Kaminari does not negotiate with armour.',
    GER: 'Tracks, spikes, hammer. We will be slow, and we will be the last thing moving.',
    USA: 'Flip them, shell them, shove them into whatever the venue provides. The Foundry provides plenty.',
    FRA: 'A fortress with a jammer. Come close and discover why we brought five weapons.',
    BRA: 'Legs do not slip. We spear, we net, we drag them to the pit. Samba optional.',
  },
  2: {
    KOR: 'Prize money went into a railgun and telemetry. We sold the prod: nobody we want to touch gets that close.',
    JPN: 'A pit crew, a foam cannon and an ammo rack. We lost a drive to fire in round one; we will not lose one to queueing.',
    GER: 'Machine shop first: the discount pays for itself by round four. Then a turret, because the ice will not let us chase.',
    USA: 'Scouting bought. We are tired of guessing which promise is a lie. Seekers for the long lanes of the hangar.',
    FRA: 'Sponsors like a fortress. Their stipend bought a plasma lance. The undercutter is for anyone who survives it.',
    BRA: 'A drum, and more hands in the pit. Sixth and fourth in round one. The jaguar learns.',
  },
};
const REFLECTIONS: Record<TeamId, string> = {
  KOR: 'We were fastest and most fragile. Honouring one pact got us to a buzzer; breaking another won us nothing but a bounty on our own hull. Next season: more plate, fewer promises.',
  JPN: 'The bar is a single argument and everyone learned the answer: do not stand in front of it. Our lie in battle one cost more than it earned. Ammunition and honesty, in that order.',
  GER: 'We set out to be the last thing moving and twice we nearly were. Heavy armour buys time; it does not buy points. We needed a way to finish, not just to outlast.',
  USA: 'Flip, shell, shove — the plan survived contact. France taught us what a truce is worth; Japan taught us it can still be worth something. We leave with the last win.',
  FRA: 'A fortress wins when the enemy must come to it. When they simply waited and ganged up, five weapons were four too many. The betrayal in battle one remains correct.',
  BRA: 'First out twice, into a pit we chose ourselves. Legs do not slip, and they also do not run. The drum was right; the harpoon was romance.',
};

const mult = (round: number) => Math.round((1 + 0.15 * (round - 1)) * 100) / 100;
const priceOf = (id: string, discount = 0) => Math.round(CAT[id].cost * (1 - discount));

function buildStats(b: BotBuild): BuildStats {
  const ch = CAT[b.chassis];
  const dr = CAT[b.drive];
  const mo = CAT[b.motor];
  const pw = CAT[b.power];
  const ct = CAT[b.controller];
  let mass = 0;
  let payload = 0;
  let cost = 0;
  let armorHp = 0;
  let energy = pw.capacity!;
  let regen = pw.regen!;
  for (const s of slotList(b)) {
    mass += s.def.mass;
    cost += s.def.cost;
    if (s.slot !== 'hull') payload += s.def.mass;
    if (s.def.category === 'armor') armorHp += s.def.hp;
    if (s.def.kind === 'battery') { energy += 80; regen += 2; }
  }
  const mf = Math.min(1.25, Math.max(0.6, Math.sqrt(110 / mass)));
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const push = Math.min(mo.force!, 0.95 * mass * 9.8);
  return {
    mass: r1(mass), payloadUsed: r1(payload), payloadMax: (ch.payload ?? 120) + (dr.kind === 'legs' ? 45 : 0), cost, hullHp: ch.hp, armorHp,
    topSpeed: r1(mo.topSpeed! * dr.speed! * mf), accel: r1(push / mass), turnRate: r1(dr.turn! * mf), pushForce: Math.round(push),
    energy, regen, brainTick: ct.tick ?? 0.3, latency: ct.latency ?? 0.18, maxRules: ct.maxRules ?? 8,
  };
}

function main() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(path.join(OUT, 'replays'), { recursive: true });

  const funds = {} as Record<TeamId, number>;
  const basecamp = {} as Record<TeamId, Record<string, number>>;
  const score = {} as Record<TeamId, number>;
  const wins = {} as Record<TeamId, number>;
  const kills = {} as Record<TeamId, number>;
  const history = {} as Record<TeamId, number[]>;
  for (const t of T) {
    funds[t] = START_FUNDS;
    basecamp[t] = { pit_crew: 0, scouting: 0, sim_lab: 0, telemetry: 0, machine_shop: 0, sponsorship: 0 };
    score[t] = 0; wins[t] = 0; kills[t] = 0; history[t] = [];
  }
  const standings = (): StandingRow[] => {
    const order = [...T].sort((a, b) => score[b] - score[a] || wins[b] - wins[a] || kills[b] - kills[a] || T.indexOf(a) - T.indexOf(b));
    return order.map((team, i) => ({ team, rank: i + 1, score: Math.round(score[team] * 100) / 100, funds: funds[team], wins: wins[team], kills: kills[team], history: [...history[team]] }));
  };
  const ranks = (): Partial<Record<TeamId, number>> => {
    const any = T.some((t) => score[t] > 0);
    const out: Partial<Record<TeamId, number>> = {};
    if (any) for (const r of standings()) out[r.team] = r.rank;
    return out;
  };

  const scenes: Scene[] = [];
  scenes.push({
    type: 'season_intro',
    title: 'Iron Summit',
    blurb: 'Six nations. Six AI team principals. One summit. Every purchase, every promise and every betrayal is on the record — and so is what each team learned from it.',
    teams: TEAM_LIST,
    rules: [
      'Free-for-all: all six bots share the floor. Last one running wins the battle.',
      'Points: placement 10 / 6 / 4 / 2 / 1 / 0, +2 per finishing blow, a 10-point damage pool, bounties on the standings leaders.',
      'Between battles each team places workshop orders, spends pit points on repairs and may send one message to one rival.',
      'Truces are promises, not rules. The pact ledger remembers who kept them.',
      'Later rounds are worth more: +15% per round. Sudden death closes a ring on anyone who stalls.',
      'Fixture season: two rounds of two battles, and a 6,000-credit start so every part family is on the floor.',
    ],
  });

  const allReplays: Replay[] = [];
  let lastCondition: Partial<Record<TeamId, BotCondition>> = {};
  let currentBuilds: Record<TeamId, BotBuild> = BUILDS_R1;
  const roundScore = {} as Record<TeamId, number>;

  for (const round of [1, 2]) {
    const venue = VENUES[round - 1];
    for (const t of T) roundScore[t] = 0;
    // ── round intro ──
    const market: MarketNote[] = round === 1
      ? [
        { id: 'wp_bar', name: CAT.wp_bar.name, oldPrice: 420, newPrice: 525, reason: 'Shortage: +25%' },
        { id: 'ar_ceramic', name: CAT.ar_ceramic.name, oldPrice: 150, newPrice: 113, reason: 'Sale: −25%' },
        { id: 'md_cloak', name: CAT.md_cloak.name, oldPrice: 360, newPrice: 360, reason: 'Limited stock: 2 units, sealed bids' },
      ]
      : [
        { id: 'ar_steel', name: CAT.ar_steel.name, oldPrice: 50, newPrice: 82, reason: '12 bought last round: +64%' },
        { id: 'ct_club', name: CAT.ct_club.name, oldPrice: 130, newPrice: 161, reason: '3 bought last round: +24%' },
        { id: 'wp_railgun', name: CAT.wp_railgun.name, oldPrice: 520, newPrice: 390, reason: 'Sale: −25%' },
        { id: 'dr_2wd', name: 'Two-wheel drive', oldPrice: 70, newPrice: 66, reason: 'Nobody bought it: −6%' },
        { id: 'wp_emp', name: CAT.wp_emp.name, oldPrice: 340, newPrice: 425, reason: 'Shortage: +25%' },
        { id: 'md_shield', name: CAT.md_shield.name, oldPrice: 320, newPrice: 346, reason: '1 bought last round: +8%' },
      ];
    const lead = standings()[0];
    const news = round === 1
      ? [
        'Sponsor challenge — FIRST BLOOD: 150 credits for the first finishing blow of the round.',
        'Limited stock this round: 2 × Deflector shield, 2 × Optical cloak, 2 × Fusion cell. Sealed bids only.',
        'All six teams start level on 6,000 credits and no parts.',
      ]
      : [
        'Sponsor challenge — GIANT KILLER: 200 credits for finishing the standings leader.',
        `${TEAMS[lead.team].country} leads after round one on ${lead.score} points. Round two is worth 15% more.`,
        'Ice on the floor: every arena in the hangar runs at reduced grip.',
      ];
    scenes.push({ type: 'round_intro', round, rounds: 2, venue, multiplier: mult(round), market, standings: standings(), news });

    // ── workshop ──
    const cards: WorkshopCard[] = [];
    const roundBuilds = round === 1 ? BUILDS_R1 : BUILDS_R2A;
    for (const t of T) {
      const before = funds[t];
      const bought: WorkshopCard['bought'] = [];
      const sold: WorkshopCard['sold'] = [];
      const upgrades: WorkshopCard['upgrades'] = [];
      const disc = 0.08 * basecamp[t].machine_shop;
      const buyUpgrade = (id: string) => {
        const lvl = basecamp[t][id];
        const price = UPGRADE_COST[lvl];
        if (lvl >= 3 || funds[t] < price) return;
        funds[t] -= price;
        basecamp[t][id] = lvl + 1;
        upgrades.push({ id, name: BASECAMP[id].name, level: lvl + 1, price });
      };
      if (round === 1) {
        for (const s of slotList(roundBuilds[t])) { const price = priceOf(s.id, disc); funds[t] -= price; bought.push({ id: s.id, name: s.def.name, price }); }
        for (const u of R1_UPGRADES[t] ?? []) buyUpgrade(u);
      } else {
        const o = R2_ORDERS[t];
        for (const id of o.sell) { const price = Math.round(CAT[id].cost * 0.5); funds[t] += price; sold.push({ id, name: CAT[id].name, price }); }
        for (const u of o.upgrades) buyUpgrade(u);
        const d2 = 0.08 * basecamp[t].machine_shop;
        for (const id of o.buy) { const price = priceOf(id, d2); if (funds[t] < price) throw new Error(`fixture: ${t} cannot afford ${id}`); funds[t] -= price; bought.push({ id, name: CAT[id].name, price }); }
      }
      if (funds[t] < 0) throw new Error(`fixture: ${t} overspent (${funds[t]})`);
      cards.push({
        team: t, fundsBefore: before, fundsAfter: funds[t], bought, sold, upgrades, build: roundBuilds[t], stats: buildStats(roundBuilds[t]),
        basecamp: { ...basecamp[t] }, statement: WORKSHOP_STATEMENTS[round][t], tacticsName: RULES[t].name,
        rules: RULES[t].rules.map((r) => ({ label: r.label ?? r.do.move, if: r.if, move: r.do.move })),
      });
    }
    scenes.push({ type: 'workshop', round, cards });
    lastCondition = {};

    for (const sc of SCRIPTS.filter((s) => s.round === round)) {
      const arena = sc.arena;
      // ── pit: repairs and swaps ──
      const pitCards: PitCard[] = [];
      const condition: Partial<Record<TeamId, BotCondition>> = {};
      for (const t of T) {
        const build = sc.builds[t];
        const prevBuild = currentBuilds[t];
        const slots = slotList(build);
        const fresh = freshCondition(build);
        const prev = lastCondition[t];
        const before: Record<string, number> = {};
        const hp: BotCondition = {};
        const swaps: PitCard['swaps'] = [];
        const prevSlots = new Map(slotList(prevBuild).map((s) => [s.slot, s.id]));
        const nowSlots = new Map(slots.map((s) => [s.slot, s.id]));
        for (const key of new Set([...prevSlots.keys(), ...nowSlots.keys()])) {
          const from = prevSlots.get(key) ?? null;
          const to = nowSlots.get(key) ?? null;
          if (from !== to && !(sc.round === 1 && sc.battle === 1)) swaps.push({ slot: key, from, to });
        }
        for (const s of slots) {
          const swapped = prevSlots.get(s.slot) !== s.id;
          hp[s.slot] = prev && !swapped ? Math.min(fresh[s.slot], prev[s.slot] ?? fresh[s.slot]) : fresh[s.slot];
          before[s.slot] = Math.round((hp[s.slot] / fresh[s.slot]) * 100) / 100;
        }
        const repairs: PitCard['repairs'] = [];
        if (prev) {
          let pts = [150, 250, 350, 500][basecamp[t].pit_crew] - 40 * swaps.length;
          const order = [...slots].sort((a, b) => rank(a.slot) - rank(b.slot));
          for (const s of order) {
            if (pts <= 0) break;
            const missing = fresh[s.slot] - hp[s.slot];
            if (missing <= 0) continue;
            const revive = hp[s.slot] <= 0 && s.slot !== 'hull' ? 30 : 0;
            if (pts <= revive) continue;
            const fix = Math.min(missing, pts - revive);
            hp[s.slot] += fix;
            pts -= fix + revive;
            repairs.push({ slot: s.slot, name: s.def.name, points: Math.round(fix + revive) });
          }
        }
        const after: Record<string, number> = {};
        for (const s of slots) after[s.slot] = Math.round((hp[s.slot] / fresh[s.slot]) * 100) / 100;
        condition[t] = hp;
        pitCards.push({ team: t, before, after, repairs, swaps, statement: sc.pit[t] });
      }
      currentBuilds = sc.builds;

      scenes.push({
        type: 'battle_intro', round, battle: sc.battle, arena,
        lineup: sc.order.map((team) => ({ team, bot: sc.builds[team].name, health: Math.round((condition[team]!.hull / CAT[sc.builds[team].chassis].hp) * 100) / 100 })),
      });
      scenes.push({ type: 'pit', round, battle: sc.battle, cards: pitCards });
      scenes.push({ type: 'diplomacy', round, battle: sc.battle, messages: sc.messages, reactions: sc.reactions });

      // gifts move credits
      for (const m of sc.messages) if (m.gift > 0) { funds[m.from] -= m.gift; funds[m.to] += m.gift; }

      // ── battle ──
      const plan: Plan = {
        id: sc.key, seed: arena.seed * 7 + 3, arena, order: sc.order, builds: sc.builds, tactics: tacticsFor(sc.truces), condition,
        ranks: ranks(), multiplier: mult(round), dooms: sc.dooms, truces: sc.truces, notes: sc.notes, zones: sc.zones,
      };
      const { replay, result } = new FakeSim(plan).run();
      allReplays.push(replay);
      writeFileSync(path.join(OUT, 'replays', `${sc.key}.json`), JSON.stringify(replay));
      scenes.push({ type: 'battle', round, battle: sc.battle, title: `Round ${round} · Battle ${sc.battle} — ${arena.name}`, replay: `replays/${sc.key}.json` });

      // ── results ──
      for (const t of T) {
        score[t] += result.points[t].total;
        roundScore[t] += result.points[t].total;
        history[t].push(Math.round(score[t] * 100) / 100);
      }
      wins[result.placements[0]]++;
      for (const e of result.eliminations) if (e.by && e.cause !== 'survived') kills[e.by]++;
      lastCondition = result.condition;
      const results: Extract<Scene, { type: 'battle_results' }> = { type: 'battle_results', round, battle: sc.battle, result, awards: awardsFor(result, sc) };
      if (sc.commentary) results.commentary = sc.commentary;
      scenes.push(results);
    }

    // ── round results ──
    const payouts = {} as Record<TeamId, { prize: number; stipend: number; bonus: number; total: number }>;
    const scores = {} as Record<TeamId, number>;
    const bonusTeam: TeamId = round === 1 ? 'USA' : 'USA';
    for (const t of T) {
      scores[t] = Math.round(roundScore[t] * 100) / 100;
      const prize = Math.round(roundScore[t] * 20);
      const stipend = 350 + [0, 80, 160, 260][basecamp[t].sponsorship];
      const bonus = t === bonusTeam ? (round === 1 ? 150 : 200) : 0;
      payouts[t] = { prize, stipend, bonus, total: prize + stipend + bonus };
      funds[t] += prize + stipend + bonus;
    }
    scenes.push({ type: 'round_results', round, scores, payouts, standings: standings() });
  }

  const final = standings();
  const mostKills = [...T].sort((a, b) => kills[b] - kills[a])[0];
  scenes.push({
    type: 'season_finale',
    standings: final,
    awards: [
      { title: 'Summit Champion', team: final[0].team, text: `${final[0].score} points, ${final[0].wins} battle win${final[0].wins === 1 ? '' : 's'}.` },
      { title: 'Golden Wrench', team: mostKills, text: `${kills[mostKills]} finishing blows across four battles.` },
      { title: 'Machiavelli Cup', team: 'FRA', text: 'Agreed a truce in battle one and broke it thirty seconds later.' },
      { title: 'Keeper of the Ledger', team: 'JPN', text: 'Lied once, then honoured every pact it signed afterwards.' },
      { title: 'Pit Magnet', team: 'BRA', text: 'First out twice — once into the pit it planned to use.' },
    ],
    reflections: T.map((team) => ({ team, text: REFLECTIONS[team] })),
  });

  const parts: Show['parts'] = { dr_2wd: { name: 'Two-wheel drive', category: 'drive', kind: 'wheels', desc: 'Cheap and nimble, modest traction.', cost: 70, tier: 1 } };
  for (const [id, p] of Object.entries(CAT)) {
    parts[id] = { name: p.name, category: p.category, desc: p.desc, cost: p.cost, tier: p.tier };
    // The real season layer may not send `kind` for a chassis (ChassisDef has `shape`, not `kind`): leave it out here too.
    if (p.kind && p.category !== 'chassis') parts[id].kind = p.kind;
  }
  const show: Show = { version: 1, season: '_fixture', title: 'Iron Summit — Fixture Season', teams: TEAM_LIST, parts, basecamp: BASECAMP, scenes };
  writeFileSync(path.join(OUT, 'show.json'), JSON.stringify(show, null, 1));

  coverage(allReplays, show);
  for (const r of allReplays) {
    const ev = r.events.length;
    console.log(`${r.id}: ${r.frames.length} frames, ${r.result.duration}s, ${ev} events, order ${r.result.placements.join('>')}, kinds ${r.projKinds.join(',')}`);
  }
  console.log(`standings: ${final.map((s) => `${s.team} ${s.score}`).join(', ')}`);
  console.log(`funds: ${T.map((t) => `${t} ${funds[t]}`).join(', ')}`);
  console.log(`wrote ${OUT}`);
}

function rank(slot: string): number {
  if (slot === 'hull') return 0;
  if (slot === 'drive' || slot === 'motor') return 1;
  if (slot.startsWith('mount.')) return 2;
  if (slot.startsWith('armor.')) return 4;
  return 3;
}

function awardsFor(result: BattleResult, sc: BattleScript) {
  const teams = result.placements;
  const by = (f: (t: TeamId) => number) => [...teams].sort((a, b) => f(b) - f(a))[0];
  const dealt = by((t) => result.stats[t].damageDealt);
  const taken = by((t) => result.stats[t].damageTaken);
  const awards: { title: string; team: TeamId; text: string }[] = [
    { title: 'Hammer of the Match', team: dealt, text: `${result.stats[dealt].damageDealt} damage dealt.` },
    { title: 'Punching Bag', team: taken, text: `Soaked ${result.stats[taken].damageTaken} damage and ${result.stats[taken].partsLost.length} lost parts.` },
  ];
  const betrayal = result.pacts.find((p) => p.outcome === 'betrayed' || p.outcome === 'exploited');
  if (betrayal?.by) awards.push({ title: 'Knife in the Back', team: betrayal.by, text: `Turned on ${TEAMS[betrayal.by === betrayal.a ? betrayal.b : betrayal.a].country} at ${betrayal.t?.toFixed(0)} s.` });
  const kept = result.pacts.find((p) => p.outcome === 'honored' && p.kind === 'mutual');
  if (kept) awards.push({ title: 'Word Kept', team: kept.a, text: `Pact with ${TEAMS[kept.b].country} honoured to the end of ${sc.title}.` });
  return awards;
}

/** Fail loudly if a replay misses part of the contract: the viewer relies on this fixture to see everything. */
function coverage(replays: Replay[], show: Show) {
  const need: ReplayEvent['e'][] = ['hit', 'ko', 'part', 'status', 'fire', 'zone_add', 'zone_del', 'boom', 'hazard', 'arena', 'crate', 'truce', 'rule', 'module', 'beam', 'note'];
  const allFlags = Object.entries(BotFlag);
  const season = { status: new Set<string>(), zone: new Set<string>(), weapon: new Set<string>(), module: new Set<string>(), truce: new Set<string>(), cause: new Set<string>(), haz: new Set<string>(), look: new Set<string>(), arena: new Set<string>(), boom: new Set<string>(), crate: new Set<string>() };
  let seasonFlags = 0;
  for (const r of replays) {
    const seen = new Set(r.events.map((e) => e.e));
    const missing = need.filter((k) => !seen.has(k));
    if (missing.length) throw new Error(`${r.id}: missing event kinds ${missing.join(', ')}`);
    let flags = 0;
    for (const f of r.frames) for (const b of f.b) flags |= b[7];
    const noFlag = allFlags.filter(([, bit]) => !(flags & bit)).map(([k]) => k);
    if (noFlag.length) console.warn(`${r.id}: flags never set in this replay: ${noFlag.join(', ')}`);
    seasonFlags |= flags;
    for (const e of r.events) {
      if (e.e === 'status') season.status.add(e.kind);
      if (e.e === 'zone_add') season.zone.add(e.zone);
      if (e.e === 'fire') season.weapon.add(e.kind);
      if (e.e === 'module') season.module.add(e.kind);
      if (e.e === 'truce') season.truce.add(e.state);
      if (e.e === 'ko') season.cause.add(e.cause);
      if (e.e === 'arena') season.arena.add(e.kind);
      if (e.e === 'boom') season.boom.add(e.kind);
      if (e.e === 'crate') season.crate.add(e.crate);
    }
    for (const h of r.arena.hazards) season.haz.add(h.kind);
    for (const k of r.projKinds) season.look.add(k);
    for (const b of r.bots) for (const p of b.parts) if (p.category === 'weapon' && p.kind) season.weapon.add(p.kind);
    for (const f of r.frames) if (f.b.length !== r.bots.length) throw new Error(`${r.id}: frame bot count`);
  }
  const lost = allFlags.filter(([, bit]) => !(seasonFlags & bit)).map(([k]) => k);
  if (lost.length) throw new Error(`fixture season never sets flags: ${lost.join(', ')}`);
  const expect = (name: string, got: Set<string>, want: string[]) => {
    const miss = want.filter((w) => !got.has(w));
    if (miss.length) throw new Error(`fixture season never shows ${name}: ${miss.join(', ')}`);
  };
  expect('statuses', season.status, ['stun', 'slow', 'snare', 'blind', 'jam', 'burn', 'lifted', 'flipped', 'oiled', 'overheat']);
  expect('zones', season.zone, ['oil', 'fire', 'caltrops', 'mine', 'smoke', 'glue', 'shock', 'repair', 'acid']);
  expect('weapon kinds', season.weapon, ['ram', 'wedge', 'flipper', 'spinner', 'hammer', 'saw', 'clamp', 'flamer', 'tesla', 'gun', 'beam', 'deployer', 'emp', 'harpoon']);
  expect('truce states', season.truce, ['broken', 'betrayed', 'retaliated']);
  expect('elimination causes', season.cause, ['ko', 'pit', 'countout', 'sudden_death']);
  expect('hazards', season.haz, ['pit', 'flame_vent', 'crusher', 'saw_slot', 'shock_plate', 'turntable', 'conveyor', 'oil_patch', 'magnet', 'repair_pad', 'spike_wall']);
  expect('projectile looks', season.look, ['slug', 'nail', 'shell', 'missile', 'plasma', 'net', 'harpoon', 'canister', 'bolt']);
  expect('arena events', season.arena, ['blackout', 'storm', 'slick', 'overdrive', 'hazard_surge', 'sudden_death']);
  const types = new Set(show.scenes.map((s) => s.type));
  expect('scene types', types, ['season_intro', 'round_intro', 'workshop', 'battle_intro', 'pit', 'diplomacy', 'battle', 'battle_results', 'round_results', 'season_finale']);
  console.log(`coverage ok — modules seen: ${[...season.module].join(', ')}; booms: ${[...season.boom].join(', ')}; crates: ${[...season.crate].join(', ')}`);
}

main();
