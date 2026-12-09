// Venue themes: what each of the eight venues is made of. The layout motifs live in plans.ts;
// this file is data only (weights, densities, modifiers, event tables, palette, names).
import type { ArenaEvent, ArenaEventKind, HazardKind, ObstacleKind, VenueTheme } from '../shared/types';
import type { Sym } from './geometry';

export type VenueKey =
  | 'foundry' | 'scrapyard' | 'refinery' | 'assembly_line'
  | 'power_station' | 'colosseum' | 'docks' | 'warehouse';

export type GlobalEventKind = Exclude<ArenaEventKind, 'supply_drop'>;
export type CrateKind = NonNullable<ArenaEvent['crate']>;

/** Obstacle stamps the generic cover filler knows how to build. */
export type CoverKind =
  | 'pillar' | 'block' | 'barrier' | 'bumper'
  | 'lwall' // two barriers meeting at a corner
  | 'twall' // barrier with a stem
  | 'pile' // overlapping blocks at odd angles (scrap heap)
  | 'rack' // barrier with a pillar on each end (pipe rack)
  | 'stack' // two blocks side by side (container stack)
  | 'wallblock'; // block built against a wall

export interface VenueSpec extends VenueTheme {
  key: VenueKey;
  /** Arena size ranges in metres (integers). */
  size: { w: [number, number]; h: [number, number] };
  /** Layout symmetry weights. */
  sym: Partial<Record<Sym, number>>;
  /** Chance of the "four corners + two mid-sides" spawn pattern instead of the even hexagon. */
  cornerSpawns: number;
  /** Rotationally symmetric layouts may slide the spawns to any position along the perimeter. */
  freePhase: boolean;
  /** Positional jitter (m) and orientation jitter (rad) applied to every mirror image. */
  jitter: number;
  angleJitter: number;
  /** How free-standing boxes are oriented. */
  angles: 'axis' | 'any' | 'mixed';
  /** Obstacle stamp weights and the number of obstacle pieces for a mid-sized arena. */
  cover: Partial<Record<CoverKind, number>>;
  coverCount: [number, number];
  /** Block side range (m). */
  blockSize: [number, number];
  /** Hazard weights for filler placement and the hazard count (repair pads excluded). */
  hazards: Partial<Record<HazardKind, number>>;
  hazardCount: [number, number];
  /** Per-kind caps so no single hazard takes over. */
  caps: Partial<Record<HazardKind, number>>;
  /** Pits are round holes in the floor or open water along the walls. */
  pitStyle: 'round' | 'edge';
  /** Probability weights for 0, 1 or 2 repair pads. */
  repair: [number, number, number];
  grip: [number, number];
  visibility: [number, number];
  /** Global events: probability weights for 0, 1 or 2 of them, and which kinds fit the venue. */
  events: { count: [number, number, number]; table: Partial<Record<GlobalEventKind, number>> };
  crates: Record<CrateKind, number>;
  /** Minimum piece counts for the venue to read as itself; layouts that miss them are re-rolled. */
  identity: Partial<Record<HazardKind | ObstacleKind, number>>;
  /** Name fragments: "<venue> — <first> <second>". A first part may require a hazard to be present. */
  nameFirst: (string | [string, HazardKind])[];
  nameSecond: string[];
}

const CRATES_DEFAULT: Record<CrateKind, number> = { repair: 3, energy: 2, ammo: 2, overcharge: 1.5, shield: 1.5 };

export const VENUE_SPECS: VenueSpec[] = [
  {
    key: 'foundry',
    name: 'Foundry',
    blurb: 'A working steel mill where flame vents roar along the casting floor and forge hammers slam down on a timer.',
    floor: '#2b1d18',
    line: '#ffb347',
    glow: '#ff5a1f',
    size: { w: [32, 36], h: [22, 24] },
    sym: { mx: 4, rot: 3, d2: 2, my: 1 },
    cornerSpawns: 0.2,
    freePhase: true,
    jitter: 0.22,
    angleJitter: 0.06,
    angles: 'mixed',
    cover: { block: 4, pillar: 3, barrier: 1.5, wallblock: 1.5 },
    coverCount: [6, 9],
    blockSize: [1.8, 3.2],
    hazards: { flame_vent: 5, crusher: 3, pit: 0.6 },
    hazardCount: [7, 10],
    caps: { pit: 2, crusher: 4 },
    pitStyle: 'round',
    repair: [0.6, 0.3, 0.1],
    grip: [0.95, 1.05],
    visibility: [0.8, 0.9],
    events: { count: [0.15, 0.5, 0.35], table: { hazard_surge: 3, overdrive: 2, blackout: 0.6 } },
    crates: { ...CRATES_DEFAULT, overcharge: 2.5 },
    identity: { flame_vent: 3, crusher: 2 },
    nameFirst: [
      'Crucible', 'Blast Furnace', 'Cinder', 'Anvil', 'White Heat', 'Bellows', 'Ingot', 'Hammerfall',
      'Molten', 'Tapping Floor', 'Ladle', 'Quench', ['Slag Pit', 'pit'], ['Drop Forge', 'crusher'],
    ],
    nameSecond: ['Alley', 'Row', 'Gallery', 'Works', 'Bay', 'Floor', 'Hall', 'Gauntlet', 'Line', 'Deck'],
  },
  {
    key: 'scrapyard',
    name: 'Scrapyard',
    blurb: 'A cluttered wrecking yard of scrap heaps and blind corners, with crane magnets, floor saws and spiked walls.',
    floor: '#2a2a22',
    line: '#c8b560',
    glow: '#a3d93c',
    size: { w: [36, 40], h: [24, 26] },
    sym: { rot: 5, mx: 2.5, my: 1.5, d2: 1 },
    cornerSpawns: 0.25,
    freePhase: true,
    jitter: 0.45,
    angleJitter: 0.3,
    angles: 'any',
    cover: { pile: 4, block: 3, barrier: 2.5, pillar: 1.5, lwall: 1, wallblock: 2 },
    coverCount: [14, 19],
    blockSize: [1.6, 3.4],
    hazards: { magnet: 2.5, saw_slot: 3.5, spike_wall: 3, crusher: 1, oil_patch: 0.8 },
    hazardCount: [6, 9],
    caps: { magnet: 2, crusher: 2, oil_patch: 2, spike_wall: 4 },
    pitStyle: 'round',
    repair: [0.6, 0.3, 0.1],
    grip: [0.85, 0.95],
    visibility: [0.8, 0.9],
    events: { count: [0.25, 0.5, 0.25], table: { hazard_surge: 2.5, slick: 1.5, storm: 1, overdrive: 1 } },
    crates: { ...CRATES_DEFAULT, ammo: 3 },
    identity: { saw_slot: 2, magnet: 1, spike_wall: 2 },
    nameFirst: [
      'Rust', 'Wreckers', 'Crusher', 'Shredder', 'Junk', 'Tetanus', 'Scrap Heap', 'Axle',
      'Iron Bone', 'Salvage', 'Baler', ['Magnet Crane', 'magnet'], ['Sawtooth', 'saw_slot'], ['Barbed', 'spike_wall'],
    ],
    nameSecond: ['Yard', 'Row', 'Maze', 'Lot', 'Gulch', 'Heap', 'Corner', 'Graveyard', 'Stacks', 'Run'],
  },
  {
    key: 'refinery',
    name: 'Refinery',
    blurb: 'Slick decks around open sump pits, where flare stacks light up between the pipe racks and the oil spills.',
    floor: '#1e2530',
    line: '#f5d04c',
    glow: '#3ee6c1',
    size: { w: [34, 38], h: [23, 26] },
    sym: { mx: 3.5, rot: 3.5, my: 1.5, d2: 1.5 },
    cornerSpawns: 0.2,
    freePhase: true,
    jitter: 0.3,
    angleJitter: 0.08,
    angles: 'mixed',
    cover: { rack: 4, pillar: 3, block: 2, barrier: 1 },
    coverCount: [8, 11],
    blockSize: [2.4, 3.6],
    hazards: { oil_patch: 4, pit: 2.5, flame_vent: 3 },
    hazardCount: [8, 11],
    caps: { pit: 4, oil_patch: 5, flame_vent: 4 },
    pitStyle: 'round',
    repair: [0.55, 0.35, 0.1],
    grip: [0.8, 0.9],
    visibility: [0.85, 0.95],
    events: { count: [0.15, 0.5, 0.35], table: { slick: 3, hazard_surge: 2, blackout: 1 } },
    crates: { ...CRATES_DEFAULT, repair: 3.5 },
    identity: { oil_patch: 2, pit: 2, flame_vent: 2 },
    nameFirst: [
      'Crude', 'Cracker', 'Pipeline', 'Black Gold', 'Distillate', 'Manifold', 'Vapour', 'Tank Farm',
      'Bitumen', 'Octane', ['Sump', 'pit'], ['Flare Stack', 'flame_vent'], ['Spillway', 'oil_patch'],
    ],
    nameSecond: ['Deck', 'Row', 'Junction', 'Basin', 'Terminal', 'Works', 'Run', 'Yard', 'Platform', 'Gallery'],
  },
  {
    key: 'assembly_line',
    name: 'Assembly Line',
    blurb: 'A factory floor in full production: conveyor belts drag bots toward the presses and turntables spin them off course.',
    floor: '#2a3038',
    line: '#ffd60a',
    glow: '#7fd4ff',
    size: { w: [36, 40], h: [22, 24] },
    sym: { rot: 5, mx: 2.5, d2: 1.5, my: 1 },
    cornerSpawns: 0.15,
    freePhase: false,
    jitter: 0.1,
    angleJitter: 0.0,
    angles: 'axis',
    cover: { block: 4, pillar: 2, barrier: 2, wallblock: 1.5 },
    coverCount: [5, 8],
    blockSize: [2.0, 3.4],
    hazards: { conveyor: 4, turntable: 2, crusher: 3, saw_slot: 1 },
    hazardCount: [9, 13],
    caps: { turntable: 3, crusher: 4, saw_slot: 2, conveyor: 8 },
    pitStyle: 'round',
    repair: [0.4, 0.4, 0.2],
    grip: [1.0, 1.1],
    visibility: [1.0, 1.0],
    events: { count: [0.2, 0.5, 0.3], table: { overdrive: 3, hazard_surge: 3 } },
    crates: { ...CRATES_DEFAULT, energy: 3 },
    identity: { conveyor: 4, crusher: 2, turntable: 1 },
    nameFirst: [
      'Line Nine', 'Stamping', 'Swing Shift', 'Overtime', 'Quality Control', 'Tool and Die', 'Robot Cell',
      'Just-in-Time', 'Final Fit', ['Press Shop', 'crusher'], ['Belt Drive', 'conveyor'], ['Carousel', 'turntable'],
    ],
    nameSecond: ['Line', 'Floor', 'Bay', 'Station', 'Hall', 'Works', 'Cell', 'Shift', 'Loop', 'Block'],
  },
  {
    key: 'power_station',
    name: 'Power Station',
    blurb: 'A switchyard of live floor plates between rows of pylons, plagued by electrical storms and blackouts.',
    floor: '#171a30',
    line: '#8ea2ff',
    glow: '#4cc9ff',
    size: { w: [34, 38], h: [23, 26] },
    sym: { d2: 4, mx: 2.5, rot: 2, my: 1.5 },
    cornerSpawns: 0.15,
    freePhase: false,
    jitter: 0.1,
    angleJitter: 0.0,
    angles: 'axis',
    cover: { pillar: 5, barrier: 2, block: 1.5 },
    coverCount: [7, 11],
    blockSize: [2.2, 3.2],
    hazards: { shock_plate: 6, magnet: 1.2, turntable: 0.8 },
    hazardCount: [7, 10],
    caps: { magnet: 2, turntable: 1, shock_plate: 8 },
    pitStyle: 'round',
    repair: [0.5, 0.35, 0.15],
    grip: [0.95, 1.05],
    visibility: [0.9, 1.0],
    events: { count: [0, 0.45, 0.55], table: { storm: 3, blackout: 3, hazard_surge: 1, overdrive: 0.8 } },
    crates: { ...CRATES_DEFAULT, energy: 3.5, shield: 2 },
    identity: { shock_plate: 4, pillar: 4 },
    nameFirst: [
      'Substation', 'Grid', 'Dynamo', 'Busbar', 'High Tension', 'Breaker', 'Faraday', 'Turbine',
      'Arc Flash', 'Megawatt', 'Live Wire', ['Capacitor', 'shock_plate'], ['Stator', 'magnet'],
    ],
    nameSecond: ['Hall', 'Yard', 'Block', 'Floor', 'Bay', 'Annex', 'Gallery', 'Ring', 'Deck', 'Vault'],
  },
  {
    key: 'colosseum',
    name: 'Colosseum',
    blurb: 'An open gladiator pit with clear sight lines, a ring of pits around the lone repair pad at the centre, and spiked walls.',
    floor: '#3b2f22',
    line: '#ead9b0',
    glow: '#ffc857',
    size: { w: [36, 40], h: [24, 26] },
    sym: { d2: 5, rot: 2.5, mx: 2.5 },
    cornerSpawns: 0,
    freePhase: false,
    jitter: 0.08,
    angleJitter: 0.0,
    angles: 'axis',
    cover: { pillar: 1 },
    coverCount: [0, 6],
    blockSize: [1.5, 2.5],
    hazards: { spike_wall: 3, flame_vent: 1, saw_slot: 1 },
    hazardCount: [8, 11],
    caps: { flame_vent: 2, saw_slot: 2, spike_wall: 6, pit: 8 },
    pitStyle: 'round',
    repair: [0, 1, 0],
    grip: [0.9, 1.0],
    visibility: [1.0, 1.0],
    events: { count: [0.4, 0.45, 0.15], table: { overdrive: 3, hazard_surge: 0.6, blackout: 0.4 } },
    crates: { ...CRATES_DEFAULT, shield: 2.5 },
    identity: { pit: 4, repair_pad: 1 },
    nameFirst: [
      'Arena', 'Gladiator', 'Imperial', 'Blood and Sand', 'Triumph', 'Centurion', 'Lion Gate', 'Thumbs Down',
      'Laurel', 'Ludus', ['Pit Ring', 'pit'], ['Iron Thorn', 'spike_wall'],
    ],
    nameSecond: ['Circus', 'Ring', 'Floor', 'Sands', 'Games', 'Bowl', 'Ground', 'Stage', 'Court', 'Oval'],
  },
  {
    key: 'docks',
    name: 'Docks',
    blurb: 'A rain-slick quayside with open water at the edges, mooring bumpers that punt bots around, and stacked containers.',
    floor: '#18282f',
    line: '#e8f1f2',
    glow: '#2fb8c6',
    size: { w: [36, 40], h: [22, 24] },
    sym: { rot: 3.5, mx: 3, my: 2, d2: 1.5 },
    cornerSpawns: 0.25,
    freePhase: true,
    jitter: 0.25,
    angleJitter: 0.06,
    angles: 'axis',
    cover: { bumper: 5, block: 2.5, stack: 2, pillar: 0.8, wallblock: 1 },
    coverCount: [10, 14],
    blockSize: [2.2, 4.0],
    hazards: { pit: 4, oil_patch: 2, conveyor: 1, magnet: 1 },
    hazardCount: [5, 8],
    caps: { pit: 4, oil_patch: 3, conveyor: 2, magnet: 2 },
    pitStyle: 'edge',
    repair: [0.5, 0.35, 0.15],
    grip: [0.72, 0.8],
    visibility: [0.75, 0.9],
    events: { count: [0.15, 0.5, 0.35], table: { slick: 3, storm: 2, blackout: 1 } },
    crates: { ...CRATES_DEFAULT, repair: 3.5, shield: 2 },
    identity: { pit: 2, bumper: 4 },
    nameFirst: [
      'Pier Nine', 'Breakwater', 'Low Tide', 'Longshore', 'Gantry', 'Bilge', 'Harbour Master', 'Riptide',
      'Mooring', 'Container', 'Fogbank', ['Dry Dock', 'pit'], ['Crane', 'magnet'],
    ],
    nameSecond: ['Quay', 'Wharf', 'Berth', 'Slip', 'Jetty', 'Landing', 'Terminal', 'Basin', 'Yard', 'Front'],
  },
  {
    key: 'warehouse',
    name: 'Warehouse',
    blurb: 'A dim maze of shelving rows and pallet stacks with short sight lines and an ambush around every corner.',
    floor: '#2c2925',
    line: '#ff9f1c',
    glow: '#ffe2a8',
    size: { w: [36, 40], h: [24, 26] },
    sym: { rot: 4, mx: 2.5, d2: 2, my: 1.5 },
    cornerSpawns: 0.25,
    freePhase: true,
    jitter: 0.1,
    angleJitter: 0.0,
    angles: 'axis',
    cover: { barrier: 4, block: 3, lwall: 2, twall: 1.5, wallblock: 1.5 },
    coverCount: [16, 22],
    blockSize: [1.5, 2.6],
    hazards: { conveyor: 3, oil_patch: 2.5, pit: 1, crusher: 0.8 },
    hazardCount: [3, 5],
    caps: { pit: 2, crusher: 2, conveyor: 2, oil_patch: 2 },
    pitStyle: 'edge',
    repair: [0.35, 0.45, 0.2],
    grip: [0.95, 1.05],
    visibility: [0.6, 0.7],
    events: { count: [0.2, 0.5, 0.3], table: { blackout: 3, overdrive: 1, hazard_surge: 0.4 } },
    crates: { ...CRATES_DEFAULT, ammo: 3 },
    identity: { barrier: 8 },
    nameFirst: [
      'Aisle Thirteen', 'Night Shift', 'Dead Stock', 'Cold Storage', 'Pallet', 'Cross-Dock', 'Back Room',
      'Mezzanine', 'Inventory', 'Bay Seven', 'Forklift', ['Loading Bay', 'pit'], ['Spill', 'oil_patch'],
    ],
    nameSecond: ['Maze', 'Stacks', 'Racks', 'Aisles', 'Depot', 'Annex', 'Block', 'Lockup', 'Floor', 'Shed'],
  },
];

/** Public venue list (palette and blurb only) in a fixed order. */
export const VENUES: VenueTheme[] = VENUE_SPECS.map((v) => ({
  key: v.key,
  name: v.name,
  blurb: v.blurb,
  floor: v.floor,
  line: v.line,
  glow: v.glow,
}));

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Find a venue by key or display name (case, spaces, dashes and underscores are ignored). */
export function findVenue(theme: string): VenueSpec | undefined {
  const t = norm(String(theme));
  return VENUE_SPECS.find((v) => norm(v.key) === t || norm(v.name) === t);
}
