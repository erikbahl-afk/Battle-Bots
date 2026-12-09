// Fixture-only parts table. A hand-copied subset of src/data/catalog.ts (ids, names and the few numbers the
// fake battle generator needs) so the fixture looks like real engine output without importing unfinished code.
import type { ChassisShape, DamageType, MountFacing, PartCategory, SizeClass, ZoneKind } from '../../src/shared/types';

export interface FxPart {
  name: string;
  category: PartCategory;
  kind?: string;
  desc: string;
  cost: number;
  tier: 1 | 2 | 3;
  hp: number;
  mass: number;
  // chassis
  shape?: ChassisShape;
  length?: number;
  width?: number;
  mounts?: Partial<Record<MountFacing, SizeClass[]>>;
  bays?: number;
  invertible?: boolean;
  payload?: number;
  // drive / motor / power / controller
  speed?: number;
  turn?: number;
  strafe?: boolean;
  hover?: boolean;
  force?: number;
  topSpeed?: number;
  capacity?: number;
  regen?: number;
  tick?: number;
  latency?: number;
  maxRules?: number;
  // weapon
  size?: SizeClass;
  arc?: number;
  range?: number;
  dmg?: number;
  dtype?: DamageType;
  cd?: number;
  look?: string;
  turret?: number;
  slew?: number;
  pspeed?: number;
  lob?: boolean;
  homing?: number;
  blast?: number;
  pellets?: number;
  zone?: ZoneKind;
  zr?: number;
  zdur?: number;
  spinUp?: number;
  retain?: number;
  vz?: number;
  flip?: number;
  continuous?: boolean;
}

export const CAT: Record<string, FxPart> = {};
const add = (id: string, name: string, category: PartCategory, o: Omit<FxPart, 'name' | 'category'>) => {
  CAT[id] = { name, category, ...o };
};

// ── chassis ──
add('ch_wasp', 'Wasp', 'chassis', { cost: 170, mass: 28, hp: 230, tier: 1, kind: 'tri', shape: 'tri', length: 1.2, width: 1.0, payload: 85, mounts: { front: [2], top: [1], rear: [1] }, bays: 2, invertible: true, desc: 'Light skirmisher. Invertible, so flippers only move it.' });
add('ch_brawler', 'Brawler', 'chassis', { cost: 240, mass: 45, hp: 340, tier: 1, kind: 'box', shape: 'box', length: 1.4, width: 1.1, payload: 130, mounts: { front: [2], left: [1], right: [1], rear: [1], top: [2] }, bays: 2, invertible: false, desc: 'All-round box with a hardpoint on every side.' });
add('ch_doorstop', 'Doorstop', 'chassis', { cost: 260, mass: 42, hp: 300, tier: 1, kind: 'wedge', shape: 'wedge', length: 1.5, width: 1.1, payload: 120, mounts: { front: [2], top: [2], rear: [1] }, bays: 2, invertible: true, desc: 'Low wedge body. Very hard to get under; made for shoving.' });
add('ch_lancer', 'Lancer', 'chassis', { cost: 280, mass: 48, hp: 320, tier: 2, kind: 'long', shape: 'long', length: 1.9, width: 0.9, payload: 135, mounts: { front: [3], rear: [2], top: [1] }, bays: 2, invertible: false, desc: 'Long and narrow: carries a large front weapon, weak flanks, tips easily.' });
add('ch_saucer', 'Saucer', 'chassis', { cost: 300, mass: 40, hp: 300, tier: 2, kind: 'disc', shape: 'disc', length: 1.3, width: 1.3, payload: 118, mounts: { top: [3], front: [1] }, bays: 3, invertible: true, desc: 'Round hull built around one big top mount (shell spinner or turret).' });
add('ch_bastion', 'Bastion', 'chassis', { cost: 480, mass: 75, hp: 520, tier: 2, kind: 'hex', shape: 'hex', length: 1.7, width: 1.5, payload: 200, mounts: { front: [3], left: [2], right: [2], rear: [2], top: [2] }, bays: 4, invertible: false, desc: 'Heavy fortress. Hardpoints everywhere, slow to turn, easy to wedge.' });

// ── drives ──
add('dr_4wd', 'Four-wheel drive', 'drive', { cost: 150, mass: 14, hp: 110, tier: 1, kind: 'wheels', speed: 0.95, turn: 4.2, desc: 'Solid traction and redundancy.' });
add('dr_foam', 'Foam racing wheels', 'drive', { cost: 230, mass: 12, hp: 60, tier: 2, kind: 'wheels', speed: 1.05, turn: 4.8, desc: 'Sticky and fast. Fragile, and fire eats them.' });
add('dr_tracks', 'Tank tracks', 'drive', { cost: 260, mass: 26, hp: 180, tier: 2, kind: 'tracks', speed: 0.7, turn: 2.6, desc: 'Huge traction, slow, tough. Ignores caltrops.' });
add('dr_omni', 'Mecanum set', 'drive', { cost: 280, mass: 14, hp: 80, tier: 2, kind: 'omni', speed: 0.9, turn: 5.5, strafe: true, desc: 'Strafes sideways while keeping its facing. Easy to shove.' });
add('dr_legs', 'Shuffler legs', 'drive', { cost: 300, mass: 30, hp: 200, tier: 2, kind: 'legs', speed: 0.5, turn: 2.2, desc: 'Walker: nearly unshovable, +45 kg payload, very slow.' });
add('dr_hover', 'Hover skirt', 'drive', { cost: 340, mass: 16, hp: 70, tier: 3, kind: 'hover', speed: 1.15, turn: 3.5, strafe: true, hover: true, desc: 'Floats over pits, oil, mines and floor hazards. Any shove sends it sliding.' });

// ── motors ──
add('mo_brushless', 'Brushless 4 kW', 'motor', { cost: 160, mass: 9, hp: 60, tier: 1, force: 1100, topSpeed: 7.5, desc: 'Good speed and push for the money.' });
add('mo_torque', 'Gearhead torque', 'motor', { cost: 200, mass: 14, hp: 90, tier: 2, force: 1900, topSpeed: 4.5, desc: 'Slow but wins shoving matches (needs grip to use it).' });
add('mo_race', 'Race outrunner', 'motor', { cost: 260, mass: 8, hp: 45, tier: 2, force: 1000, topSpeed: 10.5, desc: 'Very fast, fragile.' });
add('mo_twin', 'Twin-stack 9 kW', 'motor', { cost: 420, mass: 20, hp: 100, tier: 3, force: 2400, topSpeed: 8.0, desc: 'Fast and strong; heavy.' });

// ── power ──
add('pw_lipo', 'LiPo pack', 'power', { cost: 140, mass: 7, hp: 50, tier: 1, capacity: 140, regen: 7, desc: 'Light and punchy. Burns its own bot if destroyed.' });
add('pw_cap', 'Supercap bank', 'power', { cost: 210, mass: 8, hp: 50, tier: 2, capacity: 60, regen: 16, desc: 'Tiny reserve, very fast recharge: suits burst weapons.' });
add('pw_gen', 'Turbine generator', 'power', { cost: 300, mass: 22, hp: 100, tier: 2, capacity: 120, regen: 13, desc: 'Sustained output for energy-hungry builds; heavy.' });
add('pw_fusion', 'Fusion cell', 'power', { cost: 520, mass: 12, hp: 70, tier: 3, capacity: 260, regen: 14, desc: 'Best power there is. A catastrophe if it is breached.' });

// ── controllers / sensors ──
add('ct_club', 'Club-spec link', 'controller', { cost: 130, mass: 1, hp: 30, tier: 1, tick: 0.3, latency: 0.18, maxRules: 8, desc: 'Decent reactions, 8 rules.' });
add('ct_pro', 'Pro telemetry rig', 'controller', { cost: 300, mass: 2, hp: 35, tier: 2, tick: 0.15, latency: 0.09, maxRules: 12, desc: 'Quick and accurate, 12 rules.' });
add('ct_mil', 'Hardened milspec', 'controller', { cost: 320, mass: 3, hp: 50, tier: 2, tick: 0.25, latency: 0.14, maxRules: 10, desc: 'Shrugs off stuns and EMP; average speed.' });
add('sn_cam', 'Arena cam feed', 'sensor', { cost: 60, mass: 1, hp: 25, tier: 1, desc: 'Enemy hull/status within 12 m.' });
add('sn_lidar', 'Lidar', 'sensor', { cost: 160, mass: 2, hp: 30, tier: 2, desc: 'Enemy hull/status within 24 m; spots mines at 8 m.' });
add('sn_sniffer', 'Signal sniffer', 'sensor', { cost: 220, mass: 1, hp: 25, tier: 2, desc: 'Reads enemy weapons, energy and current targets within 16 m.' });

// ── armour ──
add('ar_foam', 'Ablative foam', 'armor', { cost: 60, mass: 4, hp: 60, tier: 1, desc: 'Blocks almost everything, briefly. A one-hit buffer.' });
add('ar_steel', 'Mild steel', 'armor', { cost: 50, mass: 12, hp: 120, tier: 1, desc: 'Cheap, heavy, honest.' });
add('ar_rubber', 'Rubber bumper', 'armor', { cost: 80, mass: 7, hp: 100, tier: 1, desc: 'Soaks impacts and shocks. Saws and fire destroy it.' });
add('ar_ar500', 'AR500 hardened', 'armor', { cost: 130, mass: 18, hp: 170, tier: 2, desc: 'Serious kinetic/pierce protection; very heavy.' });
add('ar_titanium', 'Titanium', 'armor', { cost: 210, mass: 8, hp: 140, tier: 2, desc: 'Steel-class protection at a fraction of the weight.' });
add('ar_ceramic', 'Ceramic tile', 'armor', { cost: 150, mass: 9, hp: 110, tier: 2, desc: 'Stops fire, lasers and points. Shatters under impacts.' });
add('ar_reactive', 'Reactive tiles', 'armor', { cost: 220, mass: 11, hp: 90, tier: 2, desc: 'Answers the first three melee hits with a blast.' });
add('ar_spiked', 'Spiked plate', 'armor', { cost: 140, mass: 13, hp: 110, tier: 2, desc: 'Hurts whatever rams or grabs this side.' });
add('ar_mirror', 'Mirror laminate', 'armor', { cost: 180, mass: 6, hp: 80, tier: 2, desc: 'Bounces 40% of projectile and beam damage back at the shooter.' });
add('ar_faraday', 'Faraday mesh', 'armor', { cost: 90, mass: 3, hp: 70, tier: 2, desc: 'Weightless anti-electric skin; useless against anything else.' });
add('ar_composite', 'Carbon composite', 'armor', { cost: 300, mass: 6, hp: 130, tier: 3, desc: 'Light, with no weak damage type.' });

// ── weapons ──
add('wp_spikes', 'Lance spikes', 'weapon', { cost: 130, mass: 10, hp: 100, tier: 2, kind: 'ram', size: 2, arc: 1.2, range: 0, desc: 'Ramming spikes: collision damage becomes mostly armour-piercing.' });
add('wp_plow', 'Bulldozer plow', 'weapon', { cost: 180, mass: 18, hp: 220, tier: 2, kind: 'ram', size: 3, arc: 2.2, range: 0, desc: 'Wide shield-plow: shrugs off frontal impacts and gets under high-riding bots.' });
add('wp_wedge', 'Hinged wedge', 'weapon', { cost: 90, mass: 6, hp: 110, tier: 1, kind: 'wedge', size: 1, arc: 1.4, range: 0.2, desc: 'Gets under most bots: a lifted bot loses traction and can be shoved anywhere.' });
add('wp_flipper', 'Pneumatic flipper', 'weapon', { cost: 260, mass: 14, hp: 100, tier: 2, kind: 'flipper', size: 2, arc: 1.2, range: 0.5, dmg: 10, dtype: 'kinetic', cd: 3, vz: 6.5, flip: 1.0, desc: 'Tosses a bot through the air and may leave it on its back. 8 gas charges.' });
add('wp_crusher', 'Hydraulic crusher', 'weapon', { cost: 420, mass: 26, hp: 150, tier: 3, kind: 'clamp', size: 3, arc: 0.9, range: 0.5, dmg: 34, dtype: 'pierce', cd: 6, continuous: true, desc: 'Pins a bot for 4 s and drives a spike through its armour.' });
add('wp_lifter', 'Lifting forks', 'weapon', { cost: 200, mass: 12, hp: 90, tier: 2, kind: 'clamp', size: 2, arc: 1.0, range: 0.5, dmg: 0, dtype: 'kinetic', cd: 6, continuous: true, desc: 'Grabs and carries a bot for 5 s so you can deliver it to a hazard. No damage of its own.' });
add('wp_hammer', 'Pneumatic hammer', 'weapon', { cost: 190, mass: 13, hp: 90, tier: 1, kind: 'hammer', size: 2, arc: 1.0, range: 0.9, dmg: 42, dtype: 'kinetic', cd: 2.2, desc: 'Overhead blow that lands on TOP armour, wherever the target is facing.' });
add('wp_axe', 'Overhead axe', 'weapon', { cost: 330, mass: 20, hp: 110, tier: 2, kind: 'hammer', size: 3, arc: 0.9, range: 1.1, dmg: 60, dtype: 'pierce', cd: 3, desc: 'Slow, armour-piercing strike to TOP armour.' });
add('wp_saw', 'Circular saw', 'weapon', { cost: 120, mass: 7, hp: 70, tier: 1, kind: 'saw', size: 1, arc: 0.9, range: 0.4, dmg: 22, dtype: 'pierce', continuous: true, desc: 'Continuous cutting while in contact; strips armour plates fast.' });
add('wp_drill', 'Auger drill', 'weapon', { cost: 210, mass: 11, hp: 80, tier: 2, kind: 'saw', size: 2, arc: 0.6, range: 0.5, dmg: 30, dtype: 'pierce', continuous: true, desc: 'Bores straight through armour into the hull while in contact.' });
add('wp_flail', 'Chain flail', 'weapon', { cost: 110, mass: 6, hp: 50, tier: 1, kind: 'spinner', size: 1, arc: 3.2, range: 0.9, dmg: 28, dtype: 'kinetic', spinUp: 1.2, retain: 0.6, desc: 'Light, wide-arc spinner. Quick to spin back up; cuts nets.' });
add('wp_disc', 'Undercutter disc', 'weapon', { cost: 280, mass: 15, hp: 110, tier: 2, kind: 'spinner', size: 2, arc: 1.8, range: 0.5, dmg: 70, dtype: 'kinetic', spinUp: 3, retain: 0.35, desc: 'Mid-weight horizontal spinner: big hits every few seconds.' });
add('wp_drum', 'Vertical drum', 'weapon', { cost: 300, mass: 16, hp: 130, tier: 2, kind: 'spinner', size: 2, arc: 1.0, range: 0.35, dmg: 60, dtype: 'kinetic', spinUp: 2.2, retain: 0.5, vz: 4, flip: 0.6, desc: 'Pops victims into the air, little recoil. Its gyro makes turning sluggish.' });
add('wp_bar', 'Horizontal bar spinner', 'weapon', { cost: 420, mass: 24, hp: 160, tier: 2, kind: 'spinner', size: 3, arc: 2.4, range: 0.7, dmg: 120, dtype: 'kinetic', spinUp: 5, retain: 0.25, desc: 'The big hit. Five seconds to spin up, throws both bots apart, and the bar itself can be broken.' });
add('wp_shell', 'Shell spinner', 'weapon', { cost: 480, mass: 30, hp: 260, tier: 3, kind: 'spinner', size: 3, arc: 6.283, range: 0.3, dmg: 85, dtype: 'kinetic', spinUp: 6, retain: 0.3, desc: 'The whole body is the weapon: hits in every direction, steers like a brick.' });
add('wp_prod', 'Shock prod', 'weapon', { cost: 110, mass: 4, hp: 50, tier: 1, kind: 'tesla', size: 1, arc: 1.0, range: 0.6, dmg: 26, dtype: 'electric', cd: 1.5, desc: 'Contact zap: brief stun and energy drain. Electric damage ignores most plating.' });
add('wp_tesla', 'Tesla coil', 'weapon', { cost: 240, mass: 9, hp: 60, tier: 2, kind: 'tesla', size: 2, arc: 2.0, range: 3.2, dmg: 16, dtype: 'electric', continuous: true, desc: 'Arcs to anything within 3 m: steady electric damage, energy drain, random stutters.' });
add('wp_flamer', 'Flamethrower', 'weapon', { cost: 180, mass: 10, hp: 70, tier: 1, kind: 'flamer', size: 2, arc: 0.7, range: 4.5, dmg: 20, dtype: 'thermal', continuous: true, desc: 'Cone of fire: cooks internals, overheats the victim, lights oil. 14 s of fuel.' });
add('wp_emp', 'EMP burst', 'weapon', { cost: 340, mass: 10, hp: 60, tier: 3, kind: 'emp', size: 2, arc: 6.283, range: 6, dmg: 30, dtype: 'electric', cd: 12, desc: 'Stuns and drains every bot within 6 m, truce partners included. Hardened controllers resist.' });
add('wp_nailgun', 'Nail gun', 'weapon', { cost: 120, mass: 6, hp: 60, tier: 1, kind: 'gun', size: 1, arc: 0.4, range: 22, dmg: 5, dtype: 'pierce', cd: 0.18, look: 'nail', pspeed: 30, desc: 'Stream of nails: steady chip damage at range. 160 rounds.' });
add('wp_scatter', 'Scattergun', 'weapon', { cost: 190, mass: 10, hp: 80, tier: 2, kind: 'gun', size: 2, arc: 0.5, range: 8, dmg: 9, dtype: 'kinetic', cd: 1.6, look: 'slug', pspeed: 24, pellets: 5, desc: 'Seven pellets a shot: brutal inside 5 m, useless beyond 8.' });
add('wp_cannon', 'Pneumatic cannon', 'weapon', { cost: 220, mass: 14, hp: 90, tier: 2, kind: 'gun', size: 2, arc: 0.3, range: 28, dmg: 30, dtype: 'kinetic', cd: 2, look: 'slug', pspeed: 26, desc: 'Heavy slug with real knockback: shoves targets off line or toward hazards.' });
add('wp_turret', 'Twin auto-turret', 'weapon', { cost: 300, mass: 13, hp: 80, tier: 2, kind: 'gun', size: 2, arc: 6.283, range: 20, dmg: 7, dtype: 'pierce', cd: 0.3, look: 'nail', pspeed: 28, turret: 6.283, slew: 3, desc: 'Swivels 360°: shoots while you drive in any direction.' });
add('wp_mortar', 'Mortar', 'weapon', { cost: 280, mass: 15, hp: 80, tier: 2, kind: 'gun', size: 2, arc: 6.283, range: 26, dmg: 42, dtype: 'kinetic', cd: 3.5, look: 'shell', pspeed: 12, lob: true, blast: 2.2, turret: 6.283, slew: 2, desc: 'Lobs shells over cover onto TOP armour with a 2 m blast. Slow shells: easy to dodge on the move.' });
add('wp_missiles', 'Seeker pod', 'weapon', { cost: 320, mass: 11, hp: 70, tier: 3, kind: 'gun', size: 2, arc: 1.2, range: 30, dmg: 24, dtype: 'thermal', cd: 2.5, look: 'missile', pspeed: 13, homing: 2.5, blast: 1.0, pellets: 2, desc: 'Pairs of homing missiles. Flares, jammers and hard cover defeat them.' });
add('wp_railgun', 'Railgun', 'weapon', { cost: 520, mass: 22, hp: 90, tier: 3, kind: 'gun', size: 3, arc: 0.15, range: 40, dmg: 85, dtype: 'pierce', cd: 5, look: 'bolt', pspeed: 70, desc: 'One armour-ignoring shot every 5 s. Eats energy, runs hot, needs a steady aim.' });
add('wp_laser', 'Cutting laser', 'weapon', { cost: 300, mass: 10, hp: 60, tier: 2, kind: 'beam', size: 2, arc: 1.2, range: 16, dmg: 18, dtype: 'thermal', turret: 1.2, slew: 4, continuous: true, desc: 'Instant-hit beam: cannot be dodged, heats the target and yourself. Mirrors and smoke stop it.' });
add('wp_plasma', 'Plasma lance', 'weapon', { cost: 460, mass: 18, hp: 90, tier: 3, kind: 'gun', size: 3, arc: 0.3, range: 22, dmg: 46, dtype: 'thermal', cd: 2.8, look: 'plasma', pspeed: 20, blast: 1.2, desc: 'Bolts of plasma with a small blast. Overheats targets quickly.' });
add('wp_harpoon', 'Harpoon winch', 'weapon', { cost: 260, mass: 12, hp: 80, tier: 2, kind: 'harpoon', size: 2, arc: 0.5, range: 12, dmg: 14, dtype: 'pierce', cd: 9, look: 'harpoon', pspeed: 28, desc: 'Spears a bot and reels it in for 7 s. Whoever has more traction does the dragging.' });
add('wp_net', 'Net launcher', 'weapon', { cost: 150, mass: 6, hp: 50, tier: 2, kind: 'gun', size: 1, arc: 0.6, range: 12, dmg: 0, dtype: 'kinetic', cd: 7, look: 'net', pspeed: 18, blast: 1.2, desc: 'Tangles a bot (−70% drive) for 5 s. Spinners and saws cut themselves free.' });
add('wp_foam', 'Foam cannon', 'weapon', { cost: 170, mass: 8, hp: 60, tier: 2, kind: 'gun', size: 1, arc: 1.2, range: 14, dmg: 0, dtype: 'kinetic', cd: 6, look: 'canister', pspeed: 14, lob: true, zone: 'glue', zr: 2.2, zdur: 9, desc: 'Lobs a sticky patch (−60% drive inside it) to trap or wall off bots.' });
add('wp_napalm', 'Napalm lobber', 'weapon', { cost: 300, mass: 12, hp: 70, tier: 3, kind: 'gun', size: 2, arc: 1.2, range: 18, dmg: 0, dtype: 'thermal', cd: 5, look: 'canister', pspeed: 13, lob: true, zone: 'fire', zr: 2.0, zdur: 7, desc: 'Lobs burning patches: area denial that cooks anything standing in it.' });
add('wp_mines', 'Mine layer', 'weapon', { cost: 190, mass: 8, hp: 60, tier: 2, kind: 'deployer', size: 1, arc: 6.283, range: 0, cd: 4, zone: 'mine', zr: 1.4, zdur: 40, desc: 'Drops mines behind you (invisible to weak sensors). Hits BOTTOM armour.' });
add('wp_oil', 'Oil slick dropper', 'weapon', { cost: 100, mass: 6, hp: 50, tier: 1, kind: 'deployer', size: 1, arc: 6.283, range: 0, cd: 5, zone: 'oil', zr: 2.4, zdur: 25, desc: 'Slicks kill traction (−70% grip). Any flame turns a slick into a fire.' });
add('wp_caltrops', 'Caltrop spreader', 'weapon', { cost: 110, mass: 6, hp: 50, tier: 2, kind: 'deployer', size: 1, arc: 6.283, range: 0, cd: 5, zone: 'caltrops', zr: 2.0, zdur: 30, desc: 'Shreds wheels that cross it. Tracks, legs and hover ignore it.' });
add('wp_smoke', 'Smoke generator', 'weapon', { cost: 90, mass: 4, hp: 40, tier: 1, kind: 'deployer', size: 1, arc: 6.283, range: 0, cd: 10, zone: 'smoke', zr: 4, zdur: 10, desc: 'Smoke cloud: bots inside cannot be targeted from outside, beams are blocked.' });

// ── modules ──
add('md_srimech', 'Self-righting arm', 'module', { cost: 90, mass: 5, hp: 50, tier: 1, kind: 'srimech', desc: 'Back on your wheels 1.2 s after a flip (otherwise ~6 s).' });
add('md_booster', 'Nitro booster', 'module', { cost: 150, mass: 6, hp: 40, tier: 1, kind: 'booster', desc: 'Burst of thrust for rams and escapes. 6 charges. Needs a trigger in tactics.modules.' });
add('md_heatsink', 'Heat sinks', 'module', { cost: 90, mass: 4, hp: 40, tier: 1, kind: 'heatsink', desc: 'Sheds heat faster and tolerates more of it.' });
add('md_ammo', 'Ammo rack', 'module', { cost: 80, mass: 6, hp: 40, tier: 1, kind: 'ammo', desc: '+60% ammo, fuel and charges for every weapon. Cooks off if destroyed.' });
add('md_battery', 'Aux battery', 'module', { cost: 90, mass: 6, hp: 40, tier: 1, kind: 'battery', desc: '+80 energy capacity, +2 regen.' });
add('md_showboat', 'Pyro showboat kit', 'module', { cost: 120, mass: 3, hp: 30, tier: 1, kind: 'showboat', desc: 'No combat value: sponsors pay +25 credits per battle fought and +45 per finishing blow.' });
add('md_shield', 'Deflector shield', 'module', { cost: 320, mass: 8, hp: 60, tier: 3, kind: 'shield', desc: 'All-round energy bubble: 120 points. Electric damage hits it double; EMP collapses it.' });
add('md_repair', 'Repair nanites', 'module', { cost: 240, mass: 5, hp: 40, tier: 2, kind: 'repair', desc: 'Regenerates hull at 3 HP/s, up to 150 per battle.' });
add('md_anchor', 'Mag-lock anchor', 'module', { cost: 170, mass: 9, hp: 60, tier: 2, kind: 'anchor', desc: 'While locked: cannot be shoved, flipped or dragged — and cannot drive.' });
add('md_downforce', 'Downforce fan', 'module', { cost: 160, mass: 6, hp: 40, tier: 2, kind: 'downforce', desc: '+0.35 grip while it has power.' });
add('md_coolant', 'Coolant flush', 'module', { cost: 110, mass: 4, hp: 30, tier: 2, kind: 'coolant', desc: 'Dumps 70 heat on demand, 3 uses.' });
add('md_ecm', 'ECM jammer', 'module', { cost: 220, mass: 5, hp: 40, tier: 2, kind: 'ecm', desc: 'Enemies within 9 m aim badly, their missiles lose lock and their sensors degrade.' });
add('md_flares', 'Flare dispenser', 'module', { cost: 80, mass: 3, hp: 30, tier: 2, kind: 'flares', desc: 'Each flare has an 80% chance to decoy an incoming missile. 8 flares.' });
add('md_deadman', "Dead man's switch", 'module', { cost: 140, mass: 6, hp: 40, tier: 2, kind: 'deadman', desc: 'Explodes when your bot is destroyed, punishing whoever is close.' });
add('md_gyro', 'Gyro stabiliser', 'module', { cost: 130, mass: 5, hp: 40, tier: 2, kind: 'gyro', desc: 'Much harder to flip; cancels most spinner turn penalty.' });
add('md_hardener', 'Surge protector', 'module', { cost: 100, mass: 2, hp: 30, tier: 2, kind: 'hardener', desc: '+40% stun resistance and halves energy drain.' });
add('md_cloak', 'Optical cloak', 'module', { cost: 360, mass: 5, hp: 30, tier: 3, kind: 'cloak', desc: 'Untargetable for 6 s unless an enemy sensor detects you; firing breaks it.' });
add('md_jump', 'Jump jets', 'module', { cost: 300, mass: 9, hp: 40, tier: 3, kind: 'jump', desc: 'Leap over pits, bots and floor hazards; landing stomps nearby bots.' });
