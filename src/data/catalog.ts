// Iron Summit parts catalog. Pure data: balance patches are edits to this file.
// Conventions:
//  - weapon dmg is per hit for cooldown weapons and per second for continuous ones
//    (saw, flamer, beam, clamp, tesla without cooldown).
//  - ram weapons: `dmg` is the damage-type split of collision damage (fractions summing to 1).
//  - top-mounted weapons point forward unless they have a turret.
import type {
  ArmorDef, Catalog, ChassisDef, ControllerDef, DriveDef, ModuleDef, MotorDef, PartDef,
  PowerDef, SensorDef, WeaponDef,
} from '../shared/types';

type Opt<T> = Omit<T, 'id' | 'name' | 'category'>;
const parts: PartDef[] = [];
const add = <T extends PartDef>(p: T): T => { parts.push(p); return p; };

const chassis = (id: string, name: string, o: Opt<ChassisDef>) => add<ChassisDef>({ id, name, category: 'chassis', ...o });
const drive = (id: string, name: string, o: Opt<DriveDef>) => add<DriveDef>({ id, name, category: 'drive', ...o });
const motor = (id: string, name: string, o: Opt<MotorDef>) => add<MotorDef>({ id, name, category: 'motor', ...o });
const power = (id: string, name: string, o: Opt<PowerDef>) => add<PowerDef>({ id, name, category: 'power', ...o });
const armor = (id: string, name: string, o: Opt<ArmorDef>) => add<ArmorDef>({ id, name, category: 'armor', ...o });
const weapon = (id: string, name: string, o: Opt<WeaponDef>) => add<WeaponDef>({ id, name, category: 'weapon', ...o });
const mod = (id: string, name: string, o: Opt<ModuleDef>) => add<ModuleDef>({ id, name, category: 'module', ...o });
const controller = (id: string, name: string, o: Opt<ControllerDef>) => add<ControllerDef>({ id, name, category: 'controller', ...o });
const sensor = (id: string, name: string, o: Opt<SensorDef>) => add<SensorDef>({ id, name, category: 'sensor', ...o });

// ───────────────────────── Chassis ─────────────────────────
chassis('ch_skiff', 'Skiff', {
  cost: 90, mass: 18, hp: 160, tier: 1, core: true, shape: 'tri', length: 1.0, width: 0.8, payload: 58,
  mounts: { front: [1], top: [1] }, bays: 1, armorCap: 10, invertible: true, clearance: 0.3, stability: 0.7,
  desc: 'Featherweight dart. Cheap and quick, folds under any real hit.',
});
chassis('ch_wasp', 'Wasp', {
  cost: 170, mass: 28, hp: 270, tier: 1, core: true, shape: 'tri', length: 1.2, width: 1.0, payload: 85,
  mounts: { front: [2], top: [1], rear: [1] }, bays: 2, armorCap: 14, invertible: true, clearance: 0.35, stability: 0.8,
  desc: 'Light skirmisher. Invertible, so flippers only move it.',
});
chassis('ch_brawler', 'Brawler', {
  cost: 240, mass: 45, hp: 340, tier: 1, core: true, shape: 'box', length: 1.4, width: 1.1, payload: 130,
  mounts: { front: [2], left: [1], right: [1], rear: [1], top: [2] }, bays: 2, armorCap: 22, invertible: false, clearance: 0.5, stability: 1.0,
  desc: 'All-round box with a hardpoint on every side. Cannot drive upside down: flipped without a self-righter it can be counted out.',
});
chassis('ch_doorstop', 'Doorstop', {
  cost: 260, mass: 42, hp: 260, tier: 1, core: true, shape: 'wedge', length: 1.5, width: 1.1, payload: 120,
  mounts: { front: [2], top: [2], rear: [1] }, bays: 2, armorCap: 22, invertible: true, clearance: 0.12, stability: 1.2,
  desc: 'Low wedge body: very hard to get under, and its nose gets under tall bots (Bastion, Juggernaut). Made for shoving.',
});
chassis('ch_lancer', 'Lancer', {
  cost: 280, mass: 48, hp: 320, tier: 2, shape: 'long', length: 1.9, width: 0.9, payload: 135,
  mounts: { front: [3], rear: [2], top: [1] }, bays: 2, armorCap: 20, invertible: false, clearance: 0.45, stability: 0.8,
  desc: 'Long and narrow: carries a large front weapon, weak flanks, tips easily.',
});
chassis('ch_saucer', 'Saucer', {
  cost: 300, mass: 40, hp: 300, tier: 2, shape: 'disc', length: 1.3, width: 1.3, payload: 118,
  mounts: { top: [3], front: [1] }, bays: 3, armorCap: 18, invertible: true, clearance: 0.3, stability: 1.1,
  desc: 'Round hull built around one big top mount (shell spinner or turret).',
});
chassis('ch_bastion', 'Bastion', {
  cost: 480, mass: 75, hp: 520, tier: 2, shape: 'hex', length: 1.7, width: 1.5, payload: 200,
  mounts: { front: [3], left: [2], right: [2], rear: [2], top: [2] }, bays: 4, armorCap: 34, invertible: false, clearance: 0.6, stability: 1.5,
  desc: 'Heavy fortress. Hardpoints everywhere, slow to turn, easy to wedge.',
});
chassis('ch_juggernaut', 'Juggernaut', {
  cost: 720, mass: 100, hp: 680, tier: 3, shape: 'box', length: 2.0, width: 1.6, payload: 260,
  mounts: { front: [3], left: [2], right: [2], rear: [2], top: [3, 2] }, bays: 4, armorCap: 44, invertible: false, clearance: 0.7, stability: 1.8,
  desc: 'Super-heavy. Carries anything, outruns nothing.',
});

// ───────────────────────── Drives ─────────────────────────
drive('dr_2wd', 'Two-wheel drive', {
  cost: 70, mass: 8, hp: 70, tier: 1, core: true, kind: 'wheels', grip: 0.75, speed: 1.0, turn: 5.0, reverse: 0.8,
  desc: 'Cheap and nimble, modest traction.',
});
drive('dr_4wd', 'Four-wheel drive', {
  cost: 150, mass: 14, hp: 110, tier: 1, core: true, kind: 'wheels', grip: 0.95, speed: 0.95, turn: 4.2, reverse: 0.9,
  desc: 'Solid traction and redundancy.',
});
drive('dr_foam', 'Foam racing wheels', {
  cost: 230, mass: 12, hp: 60, tier: 2, kind: 'wheels', grip: 1.25, speed: 1.05, turn: 4.8, reverse: 0.9, thermalWeak: 2.0,
  desc: 'Sticky and fast. Fragile, and fire eats them.',
});
drive('dr_tracks', 'Tank tracks', {
  cost: 260, mass: 26, hp: 180, tier: 2, kind: 'tracks', grip: 1.4, speed: 0.7, turn: 2.6, reverse: 1.0, caltropImmune: true,
  desc: 'Huge traction, slow, tough. Ignores caltrops.',
});
drive('dr_omni', 'Mecanum set', {
  cost: 280, mass: 14, hp: 80, tier: 2, kind: 'omni', grip: 0.65, speed: 0.9, turn: 5.5, reverse: 1.0, strafe: true,
  desc: 'Strafes sideways while keeping its facing. Easy to shove.',
});
drive('dr_legs', 'Shuffler legs', {
  cost: 300, mass: 30, hp: 200, tier: 2, kind: 'legs', grip: 1.6, speed: 0.5, turn: 2.2, reverse: 1.0, caltropImmune: true, payloadBonus: 45,
  desc: 'Walker: nearly unshovable, +45 kg payload, very slow.',
});
drive('dr_hover', 'Hover skirt', {
  cost: 340, mass: 16, hp: 70, tier: 3, kind: 'hover', grip: 0.18, speed: 1.15, turn: 3.5, reverse: 1.0, floorImmune: true, crossPits: true,
  desc: 'Floats over pits, oil, mines and floor hazards. Any shove sends it sliding.',
});

// ───────────────────────── Motors ─────────────────────────
motor('mo_brushed', 'Brushed 2 kW', { cost: 60, mass: 8, hp: 60, tier: 1, core: true, force: 700, topSpeed: 5.5, desc: 'Entry-level motor.' });
motor('mo_brushless', 'Brushless 4 kW', { cost: 160, mass: 9, hp: 60, tier: 1, core: true, force: 1100, topSpeed: 7.5, desc: 'Good speed and push for the money.' });
motor('mo_torque', 'Gearhead torque', { cost: 200, mass: 14, hp: 90, tier: 2, force: 1900, topSpeed: 4.5, desc: 'Slow but wins shoving matches (needs grip to use it).' });
motor('mo_race', 'Race outrunner', { cost: 260, mass: 8, hp: 45, tier: 2, force: 1000, topSpeed: 10.5, desc: 'Very fast, fragile.' });
motor('mo_twin', 'Twin-stack 9 kW', { cost: 420, mass: 20, hp: 100, tier: 3, force: 2400, topSpeed: 8.0, desc: 'Fast and strong; heavy.' });

// ───────────────────────── Power ─────────────────────────
power('pw_lead', 'Lead-acid pack', { cost: 50, mass: 14, hp: 80, tier: 1, core: true, capacity: 80, regen: 4, desc: 'Heavy, stable, small.' });
power('pw_lipo', 'LiPo pack', { cost: 140, mass: 7, hp: 50, tier: 1, core: true, capacity: 140, regen: 7, volatile: 60, desc: 'Light and punchy. Burns its own bot if destroyed.' });
power('pw_cap', 'Supercap bank', { cost: 210, mass: 8, hp: 50, tier: 2, capacity: 60, regen: 16, desc: 'Tiny reserve, very fast recharge: suits burst weapons.' });
power('pw_gen', 'Turbine generator', { cost: 300, mass: 22, hp: 100, tier: 2, capacity: 120, regen: 13, desc: 'Sustained output for energy-hungry builds; heavy.' });
power('pw_fusion', 'Fusion cell', { cost: 520, mass: 12, hp: 70, tier: 3, capacity: 260, regen: 14, volatile: 120, desc: 'Best power there is. A catastrophe if it is breached.' });

// ───────────────────────── Controllers ─────────────────────────
controller('ct_hobby', 'Hobby radio', { cost: 40, mass: 1, hp: 30, tier: 1, core: true, tick: 0.5, latency: 0.3, maxRules: 5, aim: 0.14, hardening: 0, desc: 'Laggy, 5 tactic rules, poor aim.' });
controller('ct_club', 'Club-spec link', { cost: 130, mass: 1, hp: 30, tier: 1, core: true, tick: 0.3, latency: 0.18, maxRules: 8, aim: 0.09, hardening: 0.1, desc: 'Decent reactions, 8 rules.' });
controller('ct_pro', 'Pro telemetry rig', { cost: 300, mass: 2, hp: 35, tier: 2, tick: 0.15, latency: 0.09, maxRules: 12, aim: 0.05, hardening: 0.2, desc: 'Quick and accurate, 12 rules.' });
controller('ct_mil', 'Hardened milspec', { cost: 320, mass: 3, hp: 50, tier: 2, tick: 0.25, latency: 0.14, maxRules: 10, aim: 0.07, hardening: 0.8, desc: 'Shrugs off stuns and EMP; average speed.' });
controller('ct_neural', 'Neural co-pilot', { cost: 620, mass: 2, hp: 30, tier: 3, tick: 0.05, latency: 0.03, maxRules: 20, aim: 0.02, hardening: 0, desc: 'Near-instant reactions, 20 rules, pinpoint aim. Defenceless against EMP.' });

// ───────────────────────── Sensors ─────────────────────────
sensor('sn_cam', 'Arena cam feed', { cost: 60, mass: 1, hp: 25, tier: 1, core: true, range: 12, level: 2, detect: 3, jamResist: 0, desc: 'Enemy hull/status within 12 m.' });
sensor('sn_lidar', 'Lidar', { cost: 160, mass: 2, hp: 30, tier: 2, range: 24, level: 2, detect: 8, jamResist: 0.3, desc: 'Enemy hull/status within 24 m; spots mines at 8 m.' });
sensor('sn_sniffer', 'Signal sniffer', { cost: 220, mass: 1, hp: 25, tier: 2, range: 16, level: 3, detect: 4, jamResist: 0.2, desc: 'Reads enemy weapons, energy and current targets within 16 m.' });
sensor('sn_radar', 'Phased radar', { cost: 340, mass: 3, hp: 35, tier: 3, range: 60, level: 3, detect: 14, jamResist: 0.7, desc: 'Full enemy data arena-wide; sees cloaks and mines; hard to jam.' });

// ───────────────────────── Armour ─────────────────────────
const R = (kinetic: number, pierce: number, thermal: number, electric: number) => ({ kinetic, pierce, thermal, electric });
armor('ar_foam', 'Ablative foam', { cost: 60, mass: 4, hp: 60, tier: 1, core: true, resist: R(0.8, 0.8, 0.8, 0.5), desc: 'Blocks almost everything, briefly. A one-hit buffer.' });
armor('ar_steel', 'Mild steel', { cost: 50, mass: 12, hp: 120, tier: 1, core: true, resist: R(0.5, 0.45, 0.3, 0.1), desc: 'Cheap, heavy, honest. Good against blunt hits; saws chew through it.' });
armor('ar_rubber', 'Rubber bumper', { cost: 80, mass: 7, hp: 100, tier: 1, core: true, resist: R(0.6, 0.15, 0.05, 0.85), wear: { thermal: 2, pierce: 1.5 }, desc: 'Soaks impacts and shocks. Saws and fire destroy it.' });
armor('ar_ar500', 'AR500 hardened', { cost: 130, mass: 18, hp: 170, tier: 2, resist: R(0.65, 0.6, 0.35, 0.1), desc: 'Serious kinetic/pierce protection; very heavy.' });
armor('ar_titanium', 'Titanium', { cost: 210, mass: 8, hp: 140, tier: 2, resist: R(0.6, 0.55, 0.4, 0.15), desc: 'Steel-class protection at a fraction of the weight.' });
armor('ar_ceramic', 'Ceramic tile', { cost: 150, mass: 9, hp: 110, tier: 2, resist: R(0.35, 0.75, 0.8, 0.3), wear: { kinetic: 2.2 }, heatShield: 0.6, desc: 'Stops fire, lasers and points. Shatters under impacts.' });
armor('ar_reactive', 'Reactive tiles', { cost: 220, mass: 11, hp: 90, tier: 2, resist: R(0.45, 0.45, 0.3, 0.1), reactive: { charges: 3, dmg: { kinetic: 35 }, knockback: 250 }, desc: 'Answers the first three melee hits with a blast.' });
armor('ar_spiked', 'Spiked plate', { cost: 140, mass: 13, hp: 110, tier: 2, resist: R(0.45, 0.4, 0.25, 0.1), thorns: { pierce: 16 }, desc: 'Hurts whatever rams or grabs this side.' });
armor('ar_mirror', 'Mirror laminate', { cost: 180, mass: 6, hp: 80, tier: 2, resist: R(0.25, 0.25, 0.7, 0.2), reflect: 0.4, desc: 'Bounces 40% of projectile and beam damage back at the shooter.' });
armor('ar_faraday', 'Faraday mesh', { cost: 90, mass: 3, hp: 70, tier: 2, resist: R(0.15, 0.1, 0.2, 0.9), desc: 'Weightless anti-electric skin; useless against anything else.' });
armor('ar_composite', 'Carbon composite', { cost: 300, mass: 6, hp: 130, tier: 3, resist: R(0.5, 0.5, 0.5, 0.5), desc: 'Light, with no weak damage type.' });

// ───────────────────────── Weapons: melee ─────────────────────────
weapon('wp_ram', 'Ram plate', {
  cost: 60, mass: 8, hp: 120, tier: 1, core: true, kind: 'ram', size: 1, arc: 1.6, range: 0, dmg: { kinetic: 1 }, ap: 0.3, ram: { mult: 2.0, guard: 0.5 },
  desc: 'Doubles collision damage dealt on this side and halves what you take there. Needs speed and mass.',
});
weapon('wp_spikes', 'Lance spikes', {
  cost: 130, mass: 10, hp: 100, tier: 2, kind: 'ram', size: 2, arc: 1.2, range: 0, dmg: { kinetic: 0.4, pierce: 0.6 }, ap: 0.35, ram: { mult: 2.3, guard: 0.3 },
  desc: 'Ramming spikes: collision damage becomes mostly armour-piercing.',
});
weapon('wp_plow', 'Bulldozer plow', {
  cost: 180, mass: 18, hp: 220, tier: 2, kind: 'ram', size: 3, arc: 2.2, range: 0, dmg: { kinetic: 1 }, ram: { mult: 1.4, guard: 0.8 }, wedge: 0.35,
  desc: 'Wide shield-plow: shrugs off frontal impacts and gets under high-riding bots.',
});
weapon('wp_wedge', 'Hinged wedge', {
  cost: 90, mass: 6, hp: 110, tier: 1, core: true, kind: 'wedge', size: 1, arc: 1.4, range: 0.2, wedge: 0.7,
  desc: 'Gets under most bots: a lifted bot loses traction and can be shoved anywhere.',
});
weapon('wp_forks', 'Titanium forks', {
  cost: 220, mass: 7, hp: 80, tier: 2, kind: 'wedge', size: 2, arc: 1.0, range: 0.35, wedge: 0.92,
  desc: 'Ground-scraping forks that get under nearly anything.',
});
weapon('wp_flipper', 'Pneumatic flipper', {
  cost: 260, mass: 14, hp: 100, tier: 2, kind: 'flipper', size: 2, arc: 1.2, range: 0.5, dmg: { kinetic: 10 }, knockback: 500, cooldown: 3, ammo: 8,
  launch: { vz: 6.5, flip: 1.0 }, wedge: 0.5,
  desc: 'Tosses a bot through the air and may leave it on its back, where non-invertible bots without a self-righter risk a count-out. 8 gas charges.',
});
weapon('wp_catapult', 'Catapult flipper', {
  cost: 450, mass: 24, hp: 120, tier: 3, kind: 'flipper', size: 3, arc: 1.1, range: 0.6, dmg: { kinetic: 18 }, knockback: 950, cooldown: 5, ammo: 5,
  launch: { vz: 9, flip: 1.7 }, wedge: 0.5,
  desc: 'Throws even heavy bots metres — into pits, hazards or onto their lids. 5 charges.',
});
weapon('wp_lifter', 'Lifting forks', {
  cost: 200, mass: 12, hp: 90, tier: 2, kind: 'clamp', size: 2, arc: 1.0, range: 0.5, cooldown: 6, clamp: { hold: 5, lift: true },
  desc: 'Grabs and carries a bot for 5 s so you can deliver it to a hazard. No damage of its own.',
});
weapon('wp_crusher', 'Hydraulic crusher', {
  cost: 420, mass: 26, hp: 150, tier: 3, kind: 'clamp', size: 3, arc: 0.9, range: 0.5, dmg: { pierce: 34 }, ap: 0.6, energy: 6, cooldown: 6, clamp: { hold: 4, lift: false },
  desc: 'Pins a bot for 4 s and drives a spike through its armour.',
});
weapon('wp_hammer', 'Pneumatic hammer', {
  cost: 190, mass: 13, hp: 90, tier: 1, core: true, kind: 'hammer', size: 2, facings: ['top', 'front'], arc: 1.0, range: 0.9, dmg: { kinetic: 31 }, knockback: 100, cooldown: 2.6, energy: 6, topAttack: true,
  desc: 'Overhead blow that lands on TOP armour, wherever the target is facing.',
});
weapon('wp_axe', 'Overhead axe', {
  cost: 330, mass: 20, hp: 110, tier: 2, kind: 'hammer', size: 3, facings: ['top', 'front'], arc: 0.9, range: 1.1, dmg: { pierce: 60 }, ap: 0.5, cooldown: 3, energy: 10, topAttack: true,
  desc: 'Slow, armour-piercing strike to TOP armour.',
});
weapon('wp_saw', 'Circular saw', {
  cost: 120, mass: 7, hp: 70, tier: 1, core: true, kind: 'saw', size: 1, arc: 0.9, range: 0.4, dmg: { pierce: 18 }, shred: 4, energy: 3, heat: 6, exposed: 0.4,
  desc: 'Armour-eater: shreds plates very fast while in contact, but cuts bare hull slowly. Exposed blade: hits on its side can wreck it. Rubber goes fastest; AR500 holds longest.',
});
weapon('wp_drill', 'Auger drill', {
  cost: 210, mass: 11, hp: 80, tier: 2, kind: 'saw', size: 2, arc: 0.6, range: 0.5, dmg: { pierce: 30 }, ap: 0.7, energy: 5,
  desc: 'Bores straight through armour into the hull while in contact.',
});
weapon('wp_flail', 'Chain flail', {
  cost: 110, mass: 6, hp: 50, tier: 1, core: true, kind: 'spinner', size: 1, arc: 3.2, range: 0.9, dmg: { kinetic: 24 }, knockback: 250, energy: 0,
  spin: { up: 1.2, retain: 0.3, recoil: 0.1, gyro: 0.05, idle: 1.5 }, exposed: 0.3,
  desc: 'Light, wide-arc spinner: hits often but sheds most of its spin on each hit. Quick to spin back up; cuts nets.',
});
weapon('wp_disc', 'Undercutter disc', {
  cost: 280, mass: 15, hp: 110, tier: 2, kind: 'spinner', size: 2, arc: 1.8, range: 0.5, dmg: { kinetic: 60, pierce: 12 }, knockback: 700,
  spin: { up: 3, retain: 0.35, recoil: 0.4, gyro: 0.2, idle: 3 }, exposed: 0.4,
  desc: 'Mid-weight horizontal spinner: big hits every few seconds.',
});
weapon('wp_drum', 'Vertical drum', {
  cost: 300, mass: 16, hp: 130, tier: 2, kind: 'spinner', size: 2, arc: 1.0, range: 0.35, dmg: { kinetic: 50 }, knockback: 350,
  spin: { up: 2.2, retain: 0.5, recoil: 0.15, gyro: 0.5, idle: 3 }, launch: { vz: 3.6, flip: 0.45 }, exposed: 0.25,
  desc: 'Pops victims into the air and can turn them over; brutal on boxy melee bots. Its gyro makes turning sluggish.',
});
weapon('wp_bar', 'Horizontal bar spinner', {
  cost: 420, mass: 24, hp: 160, tier: 2, kind: 'spinner', size: 3, arc: 2.4, range: 0.7, dmg: { kinetic: 105 }, knockback: 1300,
  spin: { up: 5, retain: 0.25, recoil: 0.5, gyro: 0.3, idle: 4 }, exposed: 0.5,
  desc: 'The big hit. Five seconds to spin up, throws both bots apart, and the bar itself can be broken.',
});
weapon('wp_shell', 'Shell spinner', {
  cost: 480, mass: 30, hp: 260, tier: 3, kind: 'spinner', size: 3, facings: ['top'], arc: 6.283, range: 0.3, dmg: { kinetic: 85 }, knockback: 1100,
  spin: { up: 6, retain: 0.3, recoil: 0.6, gyro: 0.6, idle: 5 }, exposed: 0.9,
  desc: 'The whole body is the weapon: hits in every direction, steers like a brick.',
});
weapon('wp_prod', 'Shock prod', {
  cost: 110, mass: 4, hp: 50, tier: 1, core: true, kind: 'tesla', size: 1, arc: 1.0, range: 0.6, dmg: { electric: 26 }, cooldown: 1.5, energy: 4, drain: 12, statuses: [{ kind: 'stun', dur: 0.5 }],
  desc: 'Contact zap: brief stun and energy drain. Electric damage ignores most plating.',
});
weapon('wp_tesla', 'Tesla coil', {
  cost: 240, mass: 9, hp: 60, tier: 2, kind: 'tesla', size: 2, arc: 2.0, range: 3.2, dmg: { electric: 16 }, energy: 7, drain: 28, statuses: [{ kind: 'stun', dur: 0.4, power: 0.4 }],
  desc: 'Arcs to every bot within 3 m at once: electric damage (full on one or two bots, shared across a bigger crowd), heavy energy drain (stalls spinners and beams), random stutters.',
});
weapon('wp_flamer', 'Flamethrower', {
  cost: 180, mass: 10, hp: 70, tier: 1, core: true, kind: 'flamer', size: 2, arc: 0.7, range: 4.5, dmg: { thermal: 20 }, heatDmg: 14, ammo: 14, heat: 2,
  desc: 'Cone of fire: cooks internals, overheats the victim, lights oil. 14 s of fuel.',
});
weapon('wp_inferno', 'Inferno projector', {
  cost: 380, mass: 18, hp: 90, tier: 3, kind: 'flamer', size: 3, arc: 0.8, range: 6, dmg: { thermal: 34 }, heatDmg: 22, ammo: 12, heat: 3,
  desc: 'Longer, hotter flame. 12 s of fuel.',
});
weapon('wp_emp', 'EMP burst', {
  cost: 340, mass: 10, hp: 60, tier: 3, kind: 'emp', size: 2, arc: 6.283, range: 6, pulse: 6, dmg: { electric: 30 }, cooldown: 12, energy: 50, drain: 40, statuses: [{ kind: 'stun', dur: 2 }],
  desc: 'Stuns and drains every bot within 6 m, truce partners included. Hardened controllers resist.',
});

// ───────────────────────── Weapons: ranged ─────────────────────────
weapon('wp_nailgun', 'Nail gun', {
  cost: 120, mass: 6, hp: 60, tier: 1, core: true, kind: 'gun', size: 1, arc: 0.4, range: 22, dmg: { pierce: 4 }, cooldown: 0.18, ammo: 160,
  proj: { speed: 30, life: 0.8, spread: 0.05, look: 'nail' },
  desc: 'Stream of nails: steady chip damage at range. 160 rounds.',
});
weapon('wp_scatter', 'Scattergun', {
  cost: 190, mass: 10, hp: 80, tier: 2, kind: 'gun', size: 2, arc: 0.5, range: 8, dmg: { kinetic: 9 }, knockback: 80, cooldown: 1.6, ammo: 26,
  proj: { speed: 24, life: 0.35, spread: 0.22, pellets: 7, look: 'slug' },
  desc: 'Seven pellets a shot: brutal inside 5 m, useless beyond 8.',
});
weapon('wp_cannon', 'Pneumatic cannon', {
  cost: 220, mass: 14, hp: 90, tier: 2, kind: 'gun', size: 2, arc: 0.3, range: 28, dmg: { kinetic: 30 }, knockback: 500, cooldown: 2, ammo: 22,
  proj: { speed: 26, life: 1.2, look: 'slug' },
  desc: 'Heavy slug with real knockback: shoves targets off line or toward hazards.',
});
weapon('wp_turret', 'Twin auto-turret', {
  cost: 300, mass: 13, hp: 80, tier: 2, kind: 'gun', size: 2, facings: ['top'], arc: 6.283, range: 20, dmg: { pierce: 11 }, cooldown: 0.3, ammo: 120,
  proj: { speed: 28, life: 0.8, spread: 0.04, look: 'nail' }, turret: { traverse: 6.283, slew: 3 },
  desc: 'Swivels 360°: shoots while you drive in any direction.',
});
weapon('wp_mortar', 'Mortar', {
  cost: 280, mass: 15, hp: 80, tier: 2, kind: 'gun', size: 2, facings: ['top'], arc: 6.283, range: 26, dmg: { kinetic: 26, thermal: 16 }, knockback: 200, cooldown: 3.5, ammo: 12, topAttack: true,
  proj: { speed: 12, life: 4, radius: 2.2, lob: true, look: 'shell' }, turret: { traverse: 6.283, slew: 2 },
  desc: 'Lobs shells over cover onto TOP armour with a 2 m blast. Slow shells: easy to dodge on the move.',
});
weapon('wp_missiles', 'Seeker pod', {
  cost: 320, mass: 11, hp: 70, tier: 3, kind: 'gun', size: 2, arc: 1.2, range: 30, dmg: { kinetic: 14, thermal: 10 }, cooldown: 2.5, ammo: 12,
  proj: { speed: 13, life: 4, homing: 2.5, radius: 1.0, pellets: 2, look: 'missile' },
  desc: 'Pairs of homing missiles. Flares, jammers and hard cover defeat them.',
});
weapon('wp_railgun', 'Railgun', {
  cost: 520, mass: 22, hp: 90, tier: 3, kind: 'gun', size: 3, arc: 0.15, range: 40, dmg: { pierce: 85 }, ap: 0.75, knockback: 300, cooldown: 5, energy: 45, heat: 18,
  proj: { speed: 70, life: 0.6, look: 'bolt' },
  desc: 'One armour-ignoring shot every 5 s. Eats energy, runs hot, needs a steady aim.',
});
weapon('wp_laser', 'Cutting laser', {
  cost: 300, mass: 10, hp: 60, tier: 2, kind: 'beam', size: 2, arc: 1.2, range: 16, dmg: { thermal: 18 }, heatDmg: 8, ap: 0.3, energy: 9, heat: 7,
  turret: { traverse: 1.2, slew: 4 },
  desc: 'Instant-hit beam: cannot be dodged, heats the target and yourself. Mirrors and smoke stop it.',
});
weapon('wp_plasma', 'Plasma lance', {
  cost: 460, mass: 18, hp: 90, tier: 3, kind: 'gun', size: 3, arc: 0.3, range: 22, dmg: { thermal: 46 }, heatDmg: 24, cooldown: 2.8, energy: 26, heat: 12,
  proj: { speed: 20, life: 1.2, radius: 1.2, look: 'plasma' },
  desc: 'Bolts of plasma with a small blast. Overheats targets quickly.',
});
weapon('wp_harpoon', 'Harpoon winch', {
  cost: 260, mass: 12, hp: 80, tier: 2, kind: 'harpoon', size: 2, arc: 0.5, range: 12, dmg: { pierce: 14 }, cooldown: 9, ammo: 5,
  proj: { speed: 28, life: 0.5, look: 'harpoon' }, tether: { length: 12, reel: 3.5, dur: 7 },
  desc: 'Spears a bot and reels it in for 7 s. Whoever has more traction does the dragging.',
});
weapon('wp_net', 'Net launcher', {
  cost: 150, mass: 6, hp: 50, tier: 2, kind: 'gun', size: 1, arc: 0.6, range: 12, cooldown: 7, ammo: 4, statuses: [{ kind: 'snare', dur: 5, power: 0.7 }],
  proj: { speed: 18, life: 0.8, radius: 1.2, look: 'net' },
  desc: 'Tangles a bot (−70% drive) for 5 s. Spinners and saws cut themselves free.',
});
weapon('wp_foam', 'Foam cannon', {
  cost: 170, mass: 8, hp: 60, tier: 2, kind: 'gun', size: 1, facings: ['top', 'front'], arc: 1.2, range: 14, cooldown: 6, ammo: 5,
  proj: { speed: 14, life: 2, lob: true, look: 'canister', zone: { kind: 'glue', radius: 2.2, dur: 9, statuses: [{ kind: 'slow', dur: 1, power: 0.6 }] } },
  desc: 'Lobs a sticky patch (−60% drive inside it) to trap or wall off bots.',
});
weapon('wp_napalm', 'Napalm lobber', {
  cost: 300, mass: 12, hp: 70, tier: 3, kind: 'gun', size: 2, facings: ['top', 'front'], arc: 1.2, range: 18, cooldown: 5, ammo: 6,
  proj: { speed: 13, life: 2.5, lob: true, look: 'canister', zone: { kind: 'fire', radius: 2.0, dur: 7, dmg: { thermal: 16 } } },
  desc: 'Lobs burning patches: area denial that cooks anything standing in it.',
});

// ───────────────────────── Weapons: deployers ─────────────────────────
weapon('wp_mines', 'Mine layer', {
  cost: 190, mass: 8, hp: 60, tier: 2, kind: 'deployer', size: 1, facings: ['rear', 'left', 'right'], arc: 6.283, range: 0, cooldown: 4, ammo: 6,
  deploy: { kind: 'mine', radius: 1.4, dur: 40, dmg: { kinetic: 45, thermal: 15 }, arm: 1.2, knockback: 500 },
  desc: 'Drops mines behind you (invisible to weak sensors). Hits BOTTOM armour.',
});
weapon('wp_oil', 'Oil slick dropper', {
  cost: 100, mass: 6, hp: 50, tier: 1, core: true, kind: 'deployer', size: 1, facings: ['rear', 'left', 'right'], arc: 6.283, range: 0, cooldown: 5, ammo: 5,
  deploy: { kind: 'oil', radius: 2.4, dur: 25, statuses: [{ kind: 'oiled', dur: 1.5, power: 0.7 }], flammable: true },
  desc: 'Slicks kill traction (−70% grip). Any flame turns a slick into a fire.',
});
weapon('wp_caltrops', 'Caltrop spreader', {
  cost: 110, mass: 6, hp: 50, tier: 2, kind: 'deployer', size: 1, facings: ['rear', 'left', 'right'], arc: 6.283, range: 0, cooldown: 5, ammo: 5,
  deploy: { kind: 'caltrops', radius: 2.0, dur: 30, dmg: { pierce: 12 }, statuses: [{ kind: 'slow', dur: 1, power: 0.3 }] },
  desc: 'Shreds wheels that cross it. Tracks, legs and hover ignore it.',
});
weapon('wp_smoke', 'Smoke generator', {
  cost: 90, mass: 4, hp: 40, tier: 1, core: true, kind: 'deployer', size: 1, arc: 6.283, range: 0, cooldown: 10, ammo: 4,
  deploy: { kind: 'smoke', radius: 4, dur: 10, statuses: [{ kind: 'blind', dur: 1 }] },
  desc: 'Smoke cloud: bots inside cannot be targeted from outside, beams are blocked.',
});

// ───────────────────────── Modules ─────────────────────────
mod('md_srimech', 'Self-righting arm', { cost: 90, mass: 5, hp: 50, tier: 1, core: true, kind: 'srimech', size: 1, slot: 'any', p: { time: 1.2 }, desc: 'Back on your wheels 1.2 s after a flip. Without one a flipped bot waits 3-11 s and can be counted out (8 s).' });
mod('md_booster', 'Nitro booster', { cost: 150, mass: 6, hp: 40, tier: 1, core: true, kind: 'booster', size: 1, slot: 'bay', active: true, cooldown: 8, ammo: 6, duration: 1.2, p: { force: 1100 }, desc: 'Burst of thrust for rams and escapes. 6 charges. Needs a trigger in tactics.modules.' });
mod('md_heatsink', 'Heat sinks', { cost: 90, mass: 4, hp: 40, tier: 1, core: true, kind: 'heatsink', size: 1, slot: 'bay', p: { cool: 8, cap: 40 }, desc: 'Sheds heat faster and tolerates more of it.' });
mod('md_ammo', 'Ammo rack', { cost: 80, mass: 6, hp: 40, tier: 1, core: true, kind: 'ammo', size: 1, slot: 'bay', p: { mult: 1.6, volatile: 30 }, desc: '+60% ammo, fuel and charges for every weapon. Cooks off if destroyed.' });
mod('md_battery', 'Aux battery', { cost: 90, mass: 6, hp: 40, tier: 1, core: true, kind: 'battery', size: 1, slot: 'bay', p: { cap: 80, regen: 2 }, desc: '+80 energy capacity, +2 regen.' });
mod('md_extinguisher', 'Fire suppression', { cost: 70, mass: 3, hp: 30, tier: 1, core: true, kind: 'extinguisher', size: 1, slot: 'bay', p: { burnCut: 0.7, cool: 3 }, desc: 'Cuts burn time by 70% and adds a little cooling.' });
mod('md_showboat', 'Pyro showboat kit', { cost: 120, mass: 3, hp: 30, tier: 1, core: true, kind: 'showboat', size: 1, slot: 'bay', p: { perBattle: 25, perKill: 45 }, desc: 'No combat value: sponsors pay +25 credits per battle fought and +45 per finishing blow.' });
mod('md_buckler', 'Front projector', { cost: 180, mass: 6, hp: 50, tier: 2, kind: 'shield', size: 1, slot: 'bay', energy: 3, p: { hp: 90, regen: 8, delay: 4, arc: 2.0 }, desc: 'Energy shield covering the front arc: 90 points, recharges after 4 s without a hit.' });
mod('md_shield', 'Deflector shield', { cost: 320, mass: 8, hp: 60, tier: 3, kind: 'shield', size: 2, slot: 'bay', energy: 6, p: { hp: 120, regen: 10, delay: 4, arc: 6.283 }, desc: 'All-round energy bubble: 120 points. Electric damage hits it double; EMP collapses it.' });
mod('md_repair', 'Repair nanites', { cost: 240, mass: 5, hp: 40, tier: 2, kind: 'repair', size: 1, slot: 'bay', energy: 2, p: { rate: 3, total: 150 }, desc: 'Regenerates hull at 3 HP/s, up to 150 per battle.' });
mod('md_anchor', 'Mag-lock anchor', { cost: 170, mass: 9, hp: 60, tier: 2, kind: 'anchor', size: 1, slot: 'bay', active: true, energy: 3, p: { grip: 4 }, desc: 'While locked: cannot be shoved, flipped or dragged — and cannot drive. Trigger it in tactics.modules.' });
mod('md_downforce', 'Downforce fan', { cost: 160, mass: 6, hp: 40, tier: 2, kind: 'downforce', size: 1, slot: 'bay', energy: 2, p: { grip: 0.35 }, desc: '+0.35 grip while it has power.' });
mod('md_coolant', 'Coolant flush', { cost: 110, mass: 4, hp: 30, tier: 2, kind: 'coolant', size: 1, slot: 'bay', active: true, cooldown: 15, ammo: 3, p: { dump: 70 }, desc: 'Dumps 70 heat on demand, 3 uses.' });
mod('md_ecm', 'ECM jammer', { cost: 220, mass: 5, hp: 40, tier: 2, kind: 'ecm', size: 1, slot: 'bay', energy: 3, p: { radius: 9, jam: 0.6 }, desc: 'Enemies within 9 m aim badly, their missiles lose lock and their sensors degrade.' });
mod('md_flares', 'Flare dispenser', { cost: 80, mass: 3, hp: 30, tier: 2, kind: 'flares', size: 1, slot: 'bay', ammo: 8, p: { chance: 0.8 }, desc: 'Each flare has an 80% chance to decoy an incoming missile. 8 flares.' });
mod('md_deadman', "Dead man's switch", { cost: 140, mass: 6, hp: 40, tier: 2, kind: 'deadman', size: 1, slot: 'bay', p: { radius: 4, kinetic: 60, thermal: 40 }, desc: 'Explodes when your bot is destroyed, punishing whoever is close.' });
mod('md_gyro', 'Gyro stabiliser', { cost: 130, mass: 5, hp: 40, tier: 2, kind: 'gyro', size: 1, slot: 'bay', p: { stability: 0.8, gyroCancel: 0.7 }, desc: 'Much harder to flip; cancels most spinner turn penalty.' });
mod('md_hardener', 'Surge protector', { cost: 100, mass: 2, hp: 30, tier: 2, kind: 'hardener', size: 1, slot: 'bay', p: { hardening: 0.4, drainCut: 0.5 }, desc: '+40% stun resistance and halves energy drain.' });
mod('md_cloak', 'Optical cloak', { cost: 360, mass: 5, hp: 30, tier: 3, kind: 'cloak', size: 1, slot: 'bay', active: true, energy: 10, cooldown: 14, duration: 6, p: {}, desc: 'Untargetable for 6 s unless an enemy sensor detects you; firing breaks it.' });
mod('md_jump', 'Jump jets', { cost: 300, mass: 9, hp: 40, tier: 3, kind: 'jump', size: 1, slot: 'bay', active: true, energy: 20, cooldown: 9, p: { vz: 6, boost: 5, stomp: 25, radius: 1.5 }, desc: 'Leap over pits, bots and floor hazards; landing stomps nearby bots.' });

export const PARTS: PartDef[] = parts;
export const CATALOG: Catalog = Object.fromEntries(parts.map((p) => [p.id, p]));

export function part<T extends PartDef = PartDef>(id: string, catalog: Catalog = CATALOG): T {
  const p = catalog[id];
  if (!p) throw new Error(`Unknown part id: ${id}`);
  return p as T;
}
