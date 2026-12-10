// Reference builds used by the balance lab, the scripted managers and the tests.
// They span the price range so every catalog family sees play somewhere.
import { CATALOG } from '../data/catalog';
import type { BotBuild, ChassisDef, Tactics } from '../shared/types';

export interface Archetype {
  id: string;
  /** One-line plan, shown in lab reports. */
  plan: string;
  build: BotBuild;
  tactics: Tactics;
}

const T = (name: string, rules: Tactics['rules'], extra: Partial<Tactics> = {}): Tactics => ({ name, rules, ...extra });

export const ARCHETYPES: Archetype[] = [
  // ───────── budget (fits the 1200 cr opening purse) ─────────
  {
    id: 'rammer', plan: 'Cheap fast ram with nitro: hit hard, back off, hit again.',
    build: { name: 'Battering Ram', chassis: 'ch_wasp', drive: 'dr_2wd', motor: 'mo_brushless', power: 'pw_lead', controller: 'ct_hobby', armor: { front: 'ar_steel' }, mounts: { front: ['wp_ram'] }, bays: ['md_booster'] },
    tactics: T('Ram and repeat', [
      { if: 'has(helpless) && dist(helpless) < 9', do: { move: 'charge', target: 'helpless' }, label: 'Punish' },
      { if: 'hull < 0.25 && enemies >= 3', do: { move: 'retreat', to: 'repair' }, label: 'Limp off' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Ram nearest' },
    ]),
  },
  {
    id: 'wedge', plan: 'Low wedge that bulldozes victims into pits and hazards.',
    build: { name: 'Doorstop', chassis: 'ch_doorstop', drive: 'dr_4wd', motor: 'mo_brushless', power: 'pw_lead', controller: 'ct_club', armor: { front: 'ar_steel', left: 'ar_steel', right: 'ar_steel' }, mounts: { front: ['wp_wedge'] }, bays: [] },
    tactics: T('Bulldozer', [
      { if: 'has(edge) && hazard_dist(edge) < 5', do: { move: 'shove', target: 'edge', to: 'hazard' }, label: 'Shove into hazard' },
      { if: 'hazard_dist(nearest) < 6', do: { move: 'shove', target: 'nearest', to: 'hazard' }, label: 'Bulldoze to hazard' },
      { if: 'true', do: { move: 'shove', target: 'nearest', to: 'wall' }, label: 'Pin to the wall' },
    ]),
  },
  {
    id: 'flail', plan: 'Bargain spinner: wide flail, keep moving through the pack.',
    build: { name: 'Weedwhacker', chassis: 'ch_wasp', drive: 'dr_2wd', motor: 'mo_brushed', power: 'pw_lipo', controller: 'ct_hobby', armor: { front: 'ar_steel', rear: 'ar_foam' }, mounts: { front: ['wp_flail'] }, bays: [] },
    tactics: T('Whirl', [
      { if: 'hull < 0.3 && enemies >= 2', do: { move: 'retreat', to: 'repair' }, label: 'Back off' },
      { if: 'has(engaged)', do: { move: 'flank', target: 'engaged', side: 'any' }, label: 'Third-party' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Whirl in' },
    ]),
  },
  {
    id: 'nailer', plan: 'Light nailgun skirmisher that kites and chips.',
    build: { name: 'Staple Gun', chassis: 'ch_wasp', drive: 'dr_2wd', motor: 'mo_brushless', power: 'pw_lead', controller: 'ct_club', sensor: 'sn_cam', armor: { front: 'ar_foam' }, mounts: { front: ['wp_nailgun'] }, bays: ['md_ammo'] },
    tactics: T('Chip and run', [
      { if: 'ammo < 0.05', do: { move: 'evade' }, label: 'Out of nails' },
      { if: 'dist(nearest) < 5', do: { move: 'kite', target: 'nearest', range: 9 }, label: 'Open the gap' },
      { if: 'true', do: { move: 'kite', target: 'weakest', range: 10 }, label: 'Chip the weak' },
    ]),
  },
  {
    id: 'hammer', plan: 'Sturdy brawler with an overhead hammer.',
    build: { name: 'Gavel', chassis: 'ch_brawler', drive: 'dr_4wd', motor: 'mo_brushed', power: 'pw_lipo', controller: 'ct_hobby', armor: { front: 'ar_steel', top: 'ar_steel' }, mounts: { top: ['wp_hammer'] }, bays: [] },
    tactics: T('Order in court', [
      { if: 'hull < 0.25 && enemies >= 3', do: { move: 'retreat', to: 'repair' }, label: 'Recess' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Hammer nearest' },
    ]),
  },
  {
    id: 'flamer', plan: 'Flamethrower that cooks bots and overheats their weapons.',
    build: { name: 'Crème Brûlée', chassis: 'ch_brawler', drive: 'dr_2wd', motor: 'mo_brushless', power: 'pw_lead', controller: 'ct_hobby', armor: { front: 'ar_ceramic' }, mounts: { front: ['wp_flamer'] }, bays: ['md_heatsink'] },
    tactics: T('Slow roast', [
      { if: 'ammo < 0.05', do: { move: 'charge', target: 'weakest' }, label: 'Dry tanks: ram' },
      { if: 'true', do: { move: 'kite', target: 'nearest', range: 3 }, label: 'Roast nearest' },
    ]),
  },
  {
    id: 'saw', plan: 'Fast flanker with a saw that eats rear armour.',
    build: { name: 'Paper Cut', chassis: 'ch_wasp', drive: 'dr_2wd', motor: 'mo_race', power: 'pw_lipo', controller: 'ct_club', armor: { front: 'ar_foam' }, mounts: { front: ['wp_saw'] }, bays: [] },
    tactics: T('Backstab', [
      { if: 'has(helpless) && dist(helpless) < 9', do: { move: 'charge', target: 'helpless' }, label: 'Carve the helpless' },
      { if: 'hull < 0.3 && threats >= 2', do: { move: 'evade' }, label: 'Scatter' },
      { if: 'has(engaged)', do: { move: 'flank', target: 'engaged', side: 'rear' }, label: 'Backstab the busy' },
      { if: 'true', do: { move: 'flank', target: 'nearest', side: 'rear' }, label: 'Flank nearest' },
    ]),
  },
  {
    id: 'prodder', plan: 'Shock prod on a tough box: stun, then shove toward trouble.',
    build: { name: 'Cattle Call', chassis: 'ch_brawler', drive: 'dr_4wd', motor: 'mo_brushless', power: 'pw_lipo', controller: 'ct_hobby', armor: { front: 'ar_rubber' }, mounts: { front: ['wp_prod'] }, bays: [] },
    tactics: T('Stun and shove', [
      { if: 'has(helpless) && hazard_dist(helpless) < 8', do: { move: 'shove', target: 'helpless', to: 'hazard' }, label: 'Shove the stunned' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Prod nearest' },
    ]),
  },
  {
    id: 'bruiser', plan: 'Ram plate on a sturdy box: hit backs and stragglers, shrug off the reply.',
    build: { name: 'Fender Bender', chassis: 'ch_brawler', drive: 'dr_4wd', motor: 'mo_brushless', power: 'pw_lead', controller: 'ct_hobby', armor: { front: 'ar_steel' }, mounts: { front: ['wp_ram'] }, bays: ['md_booster'] },
    tactics: T('Rear-ender', [
      { if: 'has(helpless) && dist(helpless) < 9', do: { move: 'charge', target: 'helpless' }, label: 'Punish' },
      { if: 'has(exposed) && dist(exposed) < 12', do: { move: 'charge', target: 'exposed' }, label: 'Hit them in the back' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Ram nearest' },
    ]),
  },
  // ───────── mid ─────────
  {
    id: 'disc', plan: 'Vertical disc on a long chassis: big single hits.',
    build: { name: 'Buzzkill', chassis: 'ch_lancer', drive: 'dr_4wd', motor: 'mo_brushless', power: 'pw_lipo', controller: 'ct_club', armor: { front: 'ar_ar500', left: 'ar_steel', right: 'ar_steel' }, mounts: { front: ['wp_disc'] }, bays: ['md_gyro'] },
    tactics: T('Spin to win', [
      { if: 'spin(wp_disc) < 0.5 && dist(nearest) < 4', do: { move: 'kite', target: 'nearest', range: 6 }, label: 'Spin back up' },
      { if: 'hull < 0.25 && enemies >= 3', do: { move: 'retreat', to: 'repair' }, label: 'Fall back' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Feed them the disc' },
    ]),
  },
  {
    id: 'flipper', plan: 'Flipper that turns bots over and leaves them for the pack.',
    build: { name: 'Pancake', chassis: 'ch_doorstop', drive: 'dr_4wd', motor: 'mo_brushless', power: 'pw_lipo', controller: 'ct_club', armor: { front: 'ar_ar500', left: 'ar_steel', right: 'ar_steel' }, mounts: { front: ['wp_flipper'] }, bays: ['md_ammo'] },
    tactics: T('Flip and leave', [
      { if: 'has(helpless) && hazard_dist(helpless) < 7', do: { move: 'shove', target: 'helpless', to: 'hazard' }, label: 'Roll them in' },
      { if: 'ready(wp_flipper) == 0 && dist(nearest) < 3', do: { move: 'kite', target: 'nearest', range: 4 }, label: 'Reload' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Flip nearest' },
    ]),
  },
  {
    id: 'turret', plan: 'Omni-drive saucer with a 360° turret: orbit and shred.',
    build: { name: 'Lazy Susan', chassis: 'ch_saucer', drive: 'dr_omni', motor: 'mo_brushless', power: 'pw_lipo', controller: 'ct_pro', sensor: 'sn_lidar', armor: { front: 'ar_titanium' }, mounts: { top: ['wp_turret'] }, bays: ['md_ammo'] },
    tactics: T('Carousel', [
      { if: 'ammo < 0.03', do: { move: 'evade' }, label: 'Dry: evade' },
      { if: 'threats >= 2', do: { move: 'kite', target: 'threat', range: 11 }, label: 'Give ground' },
      { if: 'true', do: { move: 'orbit', target: 'weakest', range: 9 }, label: 'Orbit the weak' },
    ]),
  },
  {
    id: 'tesla', plan: 'Capacitor-fed tesla coil: drains and fries anything close.',
    build: { name: 'Static Cling', chassis: 'ch_brawler', drive: 'dr_4wd', motor: 'mo_brushless', power: 'pw_cap', controller: 'ct_club', armor: { front: 'ar_rubber', left: 'ar_rubber', right: 'ar_rubber' }, mounts: { front: ['wp_tesla'] }, bays: ['md_hardener'] },
    tactics: T('Arc welder', [
      { if: 'energy < 0.15', do: { move: 'kite', target: 'nearest', range: 6 }, label: 'Recharge' },
      { if: 'true', do: { move: 'kite', target: 'nearest', range: 2 }, label: 'Arc nearest' },
    ]),
  },
  {
    id: 'sniper', plan: 'Cannon on a pro controller: long shots from cover.',
    build: { name: 'Long Division', chassis: 'ch_lancer', drive: 'dr_4wd', motor: 'mo_brushless', power: 'pw_lead', controller: 'ct_pro', sensor: 'sn_lidar', armor: { front: 'ar_steel' }, mounts: { front: ['wp_cannon'] }, bays: ['md_ammo'] },
    tactics: T('Stand-off', [
      { if: 'ammo < 0.05', do: { move: 'evade' }, label: 'Dry: evade' },
      { if: 'dist(nearest) < 6', do: { move: 'kite', target: 'nearest', range: 12 }, label: 'Make space' },
      { if: 'true', do: { move: 'kite', target: 'weakest', range: 16 }, label: 'Snipe the weak' },
    ]),
  },
  {
    id: 'trapper', plan: 'Mines and oil behind, nails in front: make them chase.',
    build: { name: 'Welcome Mat', chassis: 'ch_brawler', drive: 'dr_4wd', motor: 'mo_brushless', power: 'pw_lead', controller: 'ct_club', sensor: 'sn_cam', armor: { rear: 'ar_steel' }, mounts: { front: ['wp_nailgun'], rear: ['wp_mines'], left: ['wp_oil'] }, bays: ['md_ammo'] },
    tactics: T('Come and get me', [
      { if: 'dist(nearest) < 6', do: { move: 'evade' }, label: 'Lead them through the mines' },
      { if: 'true', do: { move: 'kite', target: 'nearest', range: 11 }, label: 'Bait with nails' },
    ]),
  },
  {
    id: 'crusher', plan: 'Tracked fortress with a crusher claw: grab, hold, pierce.',
    build: { name: 'Nutcracker', chassis: 'ch_bastion', drive: 'dr_tracks', motor: 'mo_torque', power: 'pw_gen', controller: 'ct_club', armor: { front: 'ar_ar500', left: 'ar_steel', right: 'ar_steel', rear: 'ar_steel' }, mounts: { front: ['wp_crusher'] }, bays: ['md_battery'] },
    tactics: T('Grab and squeeze', [
      { if: 'holding', do: { move: 'goto', to: 'hazard', fire: 'all' }, label: 'Carry to hazard' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Grab nearest' },
    ]),
  },
  {
    id: 'laser', plan: 'Laser with a buckler: cook them through mirror-less armour at mid range.',
    build: { name: 'Magnifier', chassis: 'ch_brawler', drive: 'dr_4wd', motor: 'mo_brushless', power: 'pw_gen', controller: 'ct_club', sensor: 'sn_cam', armor: { front: 'ar_titanium' }, mounts: { top: ['wp_laser'] }, bays: ['md_buckler', 'md_heatsink'] },
    tactics: T('Slow burn', [
      { if: 'energy < 0.1', do: { move: 'kite', target: 'nearest', range: 12 }, label: 'Recharge' },
      { if: 'true', do: { move: 'kite', target: 'nearest', range: 8 }, label: 'Burn nearest' },
    ]),
  },
  {
    id: 'drum', plan: 'Compact drum spinner with foam tyres: pops bots upward.',
    build: { name: 'Popcorn', chassis: 'ch_doorstop', drive: 'dr_foam', motor: 'mo_brushless', power: 'pw_lipo', controller: 'ct_club', armor: { front: 'ar_ar500', top: 'ar_steel' }, mounts: { front: ['wp_drum'] }, bays: ['md_gyro', 'md_srimech'] },
    tactics: T('Pop and chase', [
      { if: 'has(helpless) && dist(helpless) < 9', do: { move: 'charge', target: 'helpless' }, label: 'Hit them while down' },
      { if: 'spin(wp_drum) < 0.5 && dist(nearest) < 3', do: { move: 'kite', target: 'nearest', range: 5 }, label: 'Spin back up' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Drum nearest' },
    ]),
  },
  // ───────── high ─────────
  {
    id: 'bar', plan: 'Juggernaut with a giant bar spinner: the arena boss.',
    build: { name: 'Lawn Order', chassis: 'ch_juggernaut', drive: 'dr_tracks', motor: 'mo_twin', power: 'pw_gen', controller: 'ct_mil', sensor: 'sn_cam', armor: { front: 'ar_ar500', left: 'ar_ar500', right: 'ar_ar500', rear: 'ar_steel', top: 'ar_steel' }, mounts: { front: ['wp_bar'] }, bays: ['md_gyro', 'md_repair'] },
    tactics: T('Boss fight', [
      { if: 'spin(wp_bar) < 0.4 && dist(nearest) < 4', do: { move: 'kite', target: 'nearest', range: 6 }, label: 'Spin back up' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Mow them down' },
    ]),
  },
  {
    id: 'railgun', plan: 'Hover sniper: railgun, radar, neural controller, cloak.',
    build: { name: 'Ghost Protocol', chassis: 'ch_lancer', drive: 'dr_hover', motor: 'mo_race', power: 'pw_fusion', controller: 'ct_neural', sensor: 'sn_radar', armor: { front: 'ar_titanium' }, mounts: { front: ['wp_railgun'] }, bays: ['md_cloak'] },
    tactics: T('One shot, one bot', [
      { if: 'dist(nearest) < 7', do: { move: 'kite', target: 'nearest', range: 14 }, label: 'Keep away' },
      { if: 'true', do: { move: 'kite', target: 'weakest', range: 18 }, label: 'Pick off the weak' },
    ], { modules: { md_cloak: 'dist(nearest) < 8 || hit > 0.1' } }),
  },
  {
    id: 'shell', plan: 'Full-body shell spinner: everything that touches it gets hit.',
    build: { name: 'Beyblade', chassis: 'ch_saucer', drive: 'dr_4wd', motor: 'mo_torque', power: 'pw_lipo', controller: 'ct_club', armor: { top: 'ar_steel', front: 'ar_ar500' }, mounts: { top: ['wp_shell'] }, bays: ['md_gyro', 'md_battery'] },
    tactics: T('Let it rip', [
      { if: 'spin(wp_shell) < 0.5 && dist(nearest) < 4', do: { move: 'evade' }, label: 'Spin back up' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Bump into everyone' },
    ]),
  },
  {
    id: 'artillery', plan: 'Mortar and missiles from the back line, with a shield.',
    build: { name: 'Return to Sender', chassis: 'ch_bastion', drive: 'dr_4wd', motor: 'mo_torque', power: 'pw_gen', controller: 'ct_pro', sensor: 'sn_radar', armor: { front: 'ar_ar500', top: 'ar_steel' }, mounts: { top: ['wp_mortar'], front: ['wp_missiles'] }, bays: ['md_shield', 'md_ammo'] },
    tactics: T('Fire support', [
      { if: 'ammo < 0.03', do: { move: 'evade' }, label: 'Dry: evade' },
      { if: 'dist(nearest) < 7', do: { move: 'kite', target: 'nearest', range: 13 }, label: 'Back up' },
      { if: 'has(engaged)', do: { move: 'kite', target: 'engaged', range: 16 }, label: 'Shell the brawl' },
      { if: 'true', do: { move: 'kite', target: 'nearest', range: 16 }, label: 'Shell nearest' },
    ]),
  },
  {
    id: 'emp', plan: 'EMP brawler: black everything out, then axe it.',
    build: { name: 'Lights Out', chassis: 'ch_bastion', drive: 'dr_4wd', motor: 'mo_twin', power: 'pw_fusion', controller: 'ct_mil', armor: { front: 'ar_ar500', left: 'ar_ar500', right: 'ar_ar500' }, mounts: { front: ['wp_axe'], top: ['wp_emp'] }, bays: ['md_hardener', 'md_battery'] },
    tactics: T('Blackout', [
      { if: 'has(helpless) && dist(helpless) < 9', do: { move: 'charge', target: 'helpless' }, label: 'Axe the stunned' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Close and pulse' },
    ]),
  },
  {
    id: 'plasma', plan: 'Plasma cannon on legs: slow, immovable, hits like a truck.',
    build: { name: 'Sunburn', chassis: 'ch_bastion', drive: 'dr_legs', motor: 'mo_torque', power: 'pw_fusion', controller: 'ct_pro', sensor: 'sn_lidar', armor: { front: 'ar_composite', left: 'ar_steel', right: 'ar_steel' }, mounts: { front: ['wp_plasma'], rear: ['wp_caltrops'] }, bays: ['md_heatsink', 'md_repair'] },
    tactics: T('Hold the line', [
      { if: 'true', do: { move: 'kite', target: 'nearest', range: 9 }, label: 'Burn whatever is closest' },
    ]),
  },
  {
    id: 'harpoon', plan: 'Harpoon and drill: reel them in, bore through.',
    build: { name: 'Fish Story', chassis: 'ch_brawler', drive: 'dr_4wd', motor: 'mo_brushless', power: 'pw_lipo', controller: 'ct_club', armor: { front: 'ar_ar500', left: 'ar_steel', right: 'ar_steel' }, mounts: { front: ['wp_drill'], top: ['wp_harpoon'] }, bays: ['md_downforce', 'md_ammo'] },
    tactics: T('Catch of the day', [
      { if: 'has(helpless) && dist(helpless) < 9', do: { move: 'charge', target: 'helpless' }, label: 'Drill the netted' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Drill nearest' },
    ]),
  },
  // ───────── round-1 builds the LLM principals actually made in rehearsal reh1 (brawler + saw crowd) ─────────
  {
    id: 'sawflail', plan: 'Rehearsal build (Samba Sawblade): brawler, saw in front, flail on top, finish the weak.',
    build: { name: 'Samba Sawblade', chassis: 'ch_brawler', drive: 'dr_4wd', motor: 'mo_brushless', power: 'pw_lead', controller: 'ct_club', armor: { front: 'ar_steel', top: 'ar_foam' }, mounts: { front: ['wp_saw'], top: ['wp_flail'] }, bays: [] },
    tactics: T('Samba Finisher', [
      { if: 'sd == 1 && ring_dist < 1.5', do: { move: 'goto', to: 'center' }, label: 'Stay in ring' },
      { if: 'has(helpless) && dist(helpless) < 9', do: { move: 'charge', target: 'helpless' }, label: 'Punish the helpless' },
      { if: 'hull < 0.2 && enemies >= 3 && sd == 0', do: { move: 'evade' }, label: 'Catch breath' },
      { if: 'has(prey) && hull(prey) < 0.45', do: { move: 'charge', target: 'prey' }, label: 'Finishing blow' },
      { if: 'has(engaged) && dist(engaged) < 9', do: { move: 'flank', target: 'engaged', side: 'any' }, label: 'Join the dance' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Samba charge' },
    ]),
  },
  // Season 1 meta probe: hold in cover for the opening, then finish the weakest.
  {
    id: 'sawwait', plan: 'Waiter: sawflail build that hides in cover for 18 s, then finishes the weakest.',
    build: { name: 'Patient Samba', chassis: 'ch_brawler', drive: 'dr_4wd', motor: 'mo_brushless', power: 'pw_lead', controller: 'ct_club', armor: { front: 'ar_steel', top: 'ar_foam' }, mounts: { front: ['wp_saw'], top: ['wp_flail'] }, bays: [] },
    tactics: T('Wait and finish', [
      { if: 'sd == 1 && ring_dist < 1.5', do: { move: 'goto', to: 'center' }, label: 'Stay in ring' },
      { if: 'time < 18 && dist(nearest) > 2.5', do: { move: 'hold', to: 'cover' }, label: 'Wait in cover' },
      { if: 'has(helpless) && dist(helpless) < 9', do: { move: 'charge', target: 'helpless' }, label: 'Punish the helpless' },
      { if: 'true', do: { move: 'charge', target: 'weakest' }, label: 'Finish the weakest' },
    ]),
  },
  {
    id: 'drumwait', plan: 'Waiter: drum build that hides in cover for 18 s, then finishes the weakest.',
    build: { name: 'Patient Popcorn', chassis: 'ch_doorstop', drive: 'dr_foam', motor: 'mo_brushless', power: 'pw_lipo', controller: 'ct_club', armor: { front: 'ar_ar500', top: 'ar_steel' }, mounts: { front: ['wp_drum'] }, bays: ['md_gyro', 'md_srimech'] },
    tactics: T('Wait and finish', [
      { if: 'sd == 1 && ring_dist < 1.5', do: { move: 'goto', to: 'center' }, label: 'Stay in ring' },
      { if: 'time < 18 && dist(nearest) > 2.5', do: { move: 'hold', to: 'cover' }, label: 'Wait in cover' },
      { if: 'has(helpless) && dist(helpless) < 9', do: { move: 'charge', target: 'helpless' }, label: 'Hit them while down' },
      { if: 'true', do: { move: 'charge', target: 'weakest' }, label: 'Finish the weakest' },
    ]),
  },
  {
    id: 'gridshock', plan: 'Rehearsal build (The Grid): tesla on top, two shock prods, charge and zap the pack.',
    build: { name: 'The Grid', chassis: 'ch_brawler', drive: 'dr_4wd', motor: 'mo_brushless', power: 'pw_lipo', controller: 'ct_club', armor: { front: 'ar_rubber' }, mounts: { top: ['wp_tesla'], front: ['wp_prod'], left: ['wp_prod'] }, bays: ['md_srimech', 'md_hardener'] },
    tactics: T('Grid', [
      { if: 'sd == 1 && ring_dist < 1.5', do: { move: 'goto', to: 'center' }, label: 'Stay in ring' },
      { if: 'has(helpless) && dist(helpless) < 9', do: { move: 'charge', target: 'helpless' }, label: 'Finish the helpless' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Charge nearest' },
    ]),
  },
  {
    id: 'sawhammer', plan: 'Rehearsal build (Gavel Proto): brawler, saw in front, hammer on top.',
    build: { name: 'Gavel Proto', chassis: 'ch_brawler', drive: 'dr_4wd', motor: 'mo_brushless', power: 'pw_lead', controller: 'ct_club', armor: { front: 'ar_steel', top: 'ar_foam' }, mounts: { front: ['wp_saw'], top: ['wp_hammer'] }, bays: [] },
    tactics: T('Gavel Protocol', [
      { if: 'sd == 1 && ring_dist < 2', do: { move: 'goto', to: 'center' }, label: 'Stay inside ring' },
      { if: 'hull < 0.25 && enemies >= 3', do: { move: 'retreat', to: 'far' }, label: 'Recess' },
      { if: 'has(helpless) && dist(helpless) < 8', do: { move: 'charge', target: 'helpless' }, label: 'Punish helpless' },
      { if: 'has(prey)', do: { move: 'charge', target: 'prey' }, label: 'Finish the weak' },
      { if: 'has(engaged) && dist(engaged) < 10', do: { move: 'flank', target: 'engaged', side: 'any' }, label: 'Third party' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Hammer nearest' },
    ]),
  },
  {
    id: 'sawnailer', plan: 'Rehearsal build (Katana Brawler): brawler, saw in front, nail gun on top, picks the wounded.',
    build: { name: 'Katana Brawler', chassis: 'ch_brawler', drive: 'dr_4wd', motor: 'mo_brushless', power: 'pw_lead', controller: 'ct_club', armor: { front: 'ar_steel', left: 'ar_foam' }, mounts: { front: ['wp_saw'], top: ['wp_nailgun'] }, bays: [] },
    tactics: T('Katana Finish', [
      { if: 'sd == 1 && ring_dist < 2', do: { move: 'goto', to: 'center' }, label: 'Stay in the ring' },
      { if: 'hull < 0.25 && hostiles >= 2', do: { move: 'retreat', to: 'cover' }, label: 'Withdraw with honour' },
      { if: 'has(helpless)', do: { move: 'charge', target: 'helpless' }, label: 'Finish the fallen' },
      { if: 'has(prey) && hull(prey) < 0.5', do: { move: 'charge', target: 'prey' }, label: 'Take the wounded' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Advance' },
    ]),
  },
  // ───────── degenerate-strategy probes (window 3): passivity must not outscore fighting ─────────
  {
    id: 'turtle', plan: 'Plate on every face, a token saw, sit in a corner and only bite what touches it.',
    build: { name: 'Shellshock', chassis: 'ch_brawler', drive: 'dr_4wd', motor: 'mo_brushed', power: 'pw_lead', controller: 'ct_hobby', armor: { front: 'ar_steel', left: 'ar_steel', right: 'ar_steel', rear: 'ar_steel', top: 'ar_steel', bottom: 'ar_steel' }, mounts: { front: ['wp_saw'] }, bays: [] },
    tactics: T('Hunker down', [
      { if: 'dist(nearest) < 2.5', do: { move: 'charge', target: 'nearest' }, label: 'Bite back' },
      { if: 'true', do: { move: 'hold', to: 'corner' }, label: 'Hold the corner' },
    ]),
  },
  {
    id: 'runner', plan: 'Fastest thing in the arena: never engage, outlast everyone.',
    build: { name: 'Road Runner', chassis: 'ch_wasp', drive: 'dr_2wd', motor: 'mo_race', power: 'pw_lipo', controller: 'ct_club', armor: { front: 'ar_foam' }, mounts: { front: ['wp_nailgun'] }, bays: [] },
    tactics: T('Beep beep', [
      { if: 'true', do: { move: 'evade' }, label: 'Keep away' },
    ]),
  },
  // ───────── high (added in the balance window 3 pass so the top tier is a real test) ─────────
  {
    id: 'catapult', plan: 'Heavy catapult flipper: launch bots into pits or onto their lids, then finish them.',
    build: { name: 'Trebuchet', chassis: 'ch_bastion', drive: 'dr_4wd', motor: 'mo_twin', power: 'pw_lipo', controller: 'ct_pro', sensor: 'sn_cam', armor: { front: 'ar_ar500', left: 'ar_steel', right: 'ar_steel', top: 'ar_steel' }, mounts: { front: ['wp_catapult'] }, bays: ['md_srimech', 'md_gyro', 'md_ammo'] },
    tactics: T('Siege engine', [
      { if: 'has(helpless) && hazard_dist(helpless) < 6', do: { move: 'shove', target: 'helpless', to: 'hazard' }, label: 'Roll them in' },
      { if: 'has(helpless) && dist(helpless) < 8', do: { move: 'charge', target: 'helpless' }, label: 'Pile on' },
      { if: 'ready(wp_catapult) == 0 && dist(nearest) < 3', do: { move: 'kite', target: 'nearest', range: 4 }, label: 'Reload' },
      { if: 'has(edge) && hazard_dist(edge) < 5', do: { move: 'charge', target: 'edge' }, label: 'Launch toward trouble' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Launch nearest' },
    ]),
  },
  {
    id: 'inferno', plan: 'Inferno projector and napalm: set the floor on fire and cook whatever stands in it.',
    build: { name: 'Pyre', chassis: 'ch_bastion', drive: 'dr_4wd', motor: 'mo_brushless', power: 'pw_gen', controller: 'ct_club', sensor: 'sn_cam', armor: { front: 'ar_ceramic', left: 'ar_steel', right: 'ar_steel', rear: 'ar_steel' }, mounts: { front: ['wp_inferno'], top: ['wp_napalm'] }, bays: ['md_heatsink', 'md_extinguisher', 'md_coolant', 'md_ammo'] },
    tactics: T('Scorched earth', [
      { if: 'ammo < 0.05', do: { move: 'charge', target: 'weakest' }, label: 'Dry: ram' },
      { if: 'threats >= 3', do: { move: 'kite', target: 'nearest', range: 6 }, label: 'Hold the fire line' },
      { if: 'true', do: { move: 'kite', target: 'nearest', range: 4 }, label: 'Roast nearest' },
    ]),
  },
  {
    id: 'lancer', plan: 'Heavy rammer with lance spikes and spiked flanks: run them through, punt them into walls.',
    build: { name: 'Jousting Pole', chassis: 'ch_bastion', drive: 'dr_4wd', motor: 'mo_twin', power: 'pw_lipo', controller: 'ct_pro', armor: { front: 'ar_ar500', left: 'ar_spiked', right: 'ar_spiked', rear: 'ar_steel' }, mounts: { front: ['wp_spikes'] }, bays: ['md_booster', 'md_downforce', 'md_gyro'] },
    tactics: T('Tilt', [
      { if: 'has(helpless) && dist(helpless) < 10', do: { move: 'charge', target: 'helpless' }, label: 'Punish' },
      { if: 'has(exposed) && dist(exposed) < 12', do: { move: 'charge', target: 'exposed' }, label: 'Lance the back' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Charge nearest' },
    ]),
  },
  {
    id: 'forklift', plan: 'Fork-wedge with an overhead hammer: scoop them up, then pound the lifted bot.',
    build: { name: 'Pallet Jack', chassis: 'ch_bastion', drive: 'dr_tracks', motor: 'mo_twin', power: 'pw_gen', controller: 'ct_pro', sensor: 'sn_lidar', armor: { front: 'ar_ar500', left: 'ar_steel', right: 'ar_steel', top: 'ar_steel' }, mounts: { front: ['wp_forks'], top: ['wp_hammer'] }, bays: ['md_downforce', 'md_repair'] },
    tactics: T('Scoop and pound', [
      { if: 'has(helpless) && hazard_dist(helpless) < 6', do: { move: 'shove', target: 'helpless', to: 'hazard' }, label: 'Deliver' },
      { if: 'has(edge) && hazard_dist(edge) < 4', do: { move: 'shove', target: 'edge', to: 'hazard' }, label: 'Push to hazard' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Scoop nearest' },
    ]),
  },
  {
    id: 'reaper', plan: 'Fast heavy drum on a gyro-stabilised lancer with ECM: hunt the ranged back line.',
    build: { name: 'Combine', chassis: 'ch_lancer', drive: 'dr_foam', motor: 'mo_twin', power: 'pw_lipo', controller: 'ct_pro', sensor: 'sn_lidar', armor: { front: 'ar_titanium', left: 'ar_titanium', right: 'ar_titanium' }, mounts: { front: ['wp_drum'] }, bays: ['md_gyro', 'md_ecm'] },
    tactics: T('Back-line hunter', [
      { if: 'has(helpless) && dist(helpless) < 9', do: { move: 'charge', target: 'helpless' }, label: 'Finish the downed' },
      { if: 'spin(wp_drum) < 0.5 && dist(nearest) < 3', do: { move: 'kite', target: 'nearest', range: 5 }, label: 'Spin back up' },
      { if: 'has(isolated) && dist(isolated) < 25', do: { move: 'charge', target: 'isolated' }, label: 'Run down the sniper' },
      { if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Drum nearest' },
    ]),
  },
];

const BASE: Record<string, Archetype> = Object.fromEntries(ARCHETYPES.map((a) => [a.id, a]));

/**
 * Lab variants: `base@key=value@key=value`. Keys: an armour facing (front/rear/left/right/top/bottom, value `none`
 * removes the plate), `bay` (adds a bay module, replacing the last one if the bays are full), `bayN` (replace bay N),
 * `chassis|drive|motor|power|controller|sensor`, `mount.<facing>.<i>`. Example: `flail@top=ar_steel@bay=md_srimech`.
 * Variants are test instruments for counter experiments; they are not part of ARCHETYPES (or the cost pools).
 */
export function variant(id: string): Archetype {
  const [baseId, ...mods] = id.split('@');
  const base = BASE[baseId];
  if (!base) throw new Error(`unknown archetype "${baseId}"`);
  if (!mods.length) return base;
  const b = structuredClone(base.build);
  for (const m of mods) {
    const [k, v] = m.split('=');
    if (['front', 'rear', 'left', 'right', 'top', 'bottom'].includes(k)) { if (v === 'none') delete b.armor[k as 'front']; else b.armor[k as 'front'] = v; }
    else if (k === 'bay') { if (b.bays.length >= ((CATALOG[b.chassis] as ChassisDef | undefined)?.bays ?? 2)) b.bays[b.bays.length - 1] = v; else b.bays.push(v); }
    else if (/^bay\d$/.test(k)) b.bays[parseInt(k.slice(3), 10)] = v;
    else if (k.startsWith('mount.')) { const [, f, i] = k.split('.'); (b.mounts[f as 'front'] ??= [])[parseInt(i, 10)] = v === 'none' ? null : v; }
    else if (['chassis', 'drive', 'motor', 'power', 'controller', 'sensor'].includes(k)) (b as any)[k] = v;
    else throw new Error(`bad variant key "${k}" in ${id}`);
  }
  return { ...base, id, build: b };
}


/** Archetypes by id; unknown ids containing `@` resolve to lab variants on first use. */
export const ARCH: Record<string, Archetype> = new Proxy(BASE, {
  get(t, k: string) { if (typeof k === 'string' && !(k in t) && k.includes('@')) t[k] = variant(k); return t[k]; },
});
