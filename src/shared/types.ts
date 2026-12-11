// Iron Summit — core contracts shared by engine, season layer, lab and viewer.
// Units: metres, kilograms, seconds, radians. World: x right, y down (screen), angle 0 = +x, positive = clockwise on screen.
// Local bot frame: +x forward, +y to the bot's RIGHT (so 'left' is the driver's true left on screen).

// ───────────────────────── Teams ─────────────────────────
export type TeamId = 'KOR' | 'JPN' | 'GER' | 'USA' | 'FRA' | 'BRA';
export const TEAM_IDS: TeamId[] = ['KOR', 'JPN', 'GER', 'USA', 'FRA', 'BRA'];

export interface TeamInfo {
  id: TeamId;
  country: string; // "South Korea"
  teamName: string; // "Team South Korea"
  color: string; // primary identity colour (hex)
  accent: string; // secondary colour (hex)
}

// ───────────────────────── Parts ─────────────────────────
export type Facing = 'front' | 'rear' | 'left' | 'right' | 'top' | 'bottom';
export type SideFacing = 'front' | 'rear' | 'left' | 'right';
export type MountFacing = SideFacing | 'top';
export const FACINGS: Facing[] = ['front', 'rear', 'left', 'right', 'top', 'bottom'];
export const MOUNT_FACINGS: MountFacing[] = ['front', 'left', 'right', 'rear', 'top'];

export type DamageType = 'kinetic' | 'pierce' | 'thermal' | 'electric';
export const DAMAGE_TYPES: DamageType[] = ['kinetic', 'pierce', 'thermal', 'electric'];
export type Dmg = Partial<Record<DamageType, number>>;

/** Hardpoint / weapon size: 1 = small, 2 = medium, 3 = large. */
export type SizeClass = 1 | 2 | 3;

export type PartCategory =
  | 'chassis' | 'drive' | 'motor' | 'power' | 'armor'
  | 'weapon' | 'module' | 'controller' | 'sensor';

export interface PartBase {
  id: string;
  name: string;
  category: PartCategory;
  /** List price in credits (before market modifiers). */
  cost: number;
  mass: number;
  /** Component hit points (for chassis this is hull HP). */
  hp: number;
  tier: 1 | 2 | 3;
  /** One-line description shown to agents and viewers. */
  desc: string;
  /** Always stocked in the shop. */
  core?: boolean;
  tags?: string[];
}

export type ChassisShape = 'box' | 'wedge' | 'tri' | 'disc' | 'long' | 'hex';

export interface ChassisDef extends PartBase {
  category: 'chassis';
  shape: ChassisShape;
  length: number;
  width: number;
  /** Max combined mass of every other part. Overload is illegal. */
  payload: number;
  /** Hardpoints per facing; each entry is the max size class that hardpoint accepts. */
  mounts: Partial<Record<MountFacing, SizeClass[]>>;
  /** Internal module bays. */
  bays: number;
  /** Max mass of a single armour plate. */
  armorCap: number;
  /** Runs equally well upside-down: immune to the flipped status. */
  invertible: boolean;
  /** 0..1 — lower is harder to get a wedge under. */
  clearance: number;
  /** Resistance multiplier against flips/launches (1 = normal). */
  stability: number;
}

export type DriveKind = 'wheels' | 'tracks' | 'omni' | 'hover' | 'legs';

export interface DriveDef extends PartBase {
  category: 'drive';
  kind: DriveKind;
  /** Friction coefficient: pushing power and resistance to being shoved. */
  grip: number;
  /** Multiplier on motor top speed. */
  speed: number;
  /** Max yaw rate (rad/s). */
  turn: number;
  /** Reverse speed as a fraction of forward speed. */
  reverse: number;
  /** Can translate sideways while holding heading. */
  strafe?: boolean;
  /** Ignores ground zones (oil, caltrops, glue, shock plates, mines). */
  floorImmune?: boolean;
  /** Can cross pits. */
  crossPits?: boolean;
  /** Immune to caltrops only. */
  caltropImmune?: boolean;
  /** Extra damage multiplier this drive takes from thermal. */
  thermalWeak?: number;
  /** Extra chassis payload (kg) granted by this drive (walkers). */
  payloadBonus?: number;
}

export interface MotorDef extends PartBase {
  category: 'motor';
  /** Stall drive force (N). Actual push is limited by traction. */
  force: number;
  /** Free-running top speed (m/s) before drive multiplier. */
  topSpeed: number;
}

export interface PowerDef extends PartBase {
  category: 'power';
  capacity: number;
  /** Energy regenerated per second. */
  regen: number;
  /** If set, explodes for this much thermal damage to its own bot when destroyed. */
  volatile?: number;
}

export interface ArmorDef extends PartBase {
  category: 'armor';
  /** Fraction of each damage type blocked while the plate has HP (0..0.95). */
  resist: Record<DamageType, number>;
  /** Plate wear multiplier per damage type (default 1): >1 means this type chews the plate up. */
  wear?: Dmg;
  /** Damage dealt back to anything that rams / melee-hits this facing. */
  thorns?: Dmg;
  /** Fraction of projectile damage bounced back at the shooter. */
  reflect?: number;
  /** Explosive tiles: each charge answers one melee hit with a blast. */
  reactive?: { charges: number; dmg: Dmg; knockback: number };
  /** Fraction of incoming heat blocked. */
  heatShield?: number;
  /** Facings this plate may be fitted to (default: all six). */
  facings?: Facing[];
}

export type StatusKind =
  | 'stun' // controller offline: no thinking, no driving, no firing
  | 'slow' // drive force and top speed multiplied by (1 - power)
  | 'snare' // like slow but can be cut free by spinning/sawing weapons
  | 'blind' // sensors reduced to short range
  | 'jam' // aim error multiplied, homing weapons lose lock
  | 'burn' // thermal damage over time
  | 'lifted' // traction mostly gone (on a wedge / clamp)
  | 'flipped' // upside-down: immobile and unarmed until righted
  | 'oiled' // grip multiplied by (1 - power)
  | 'overheat'; // weapons offline, drive at half power

export interface StatusApply {
  kind: StatusKind;
  dur: number;
  /** 0..1 strength where meaningful. */
  power?: number;
}

export type ZoneKind =
  | 'oil' | 'fire' | 'caltrops' | 'mine' | 'smoke' | 'glue' | 'shock' | 'repair' | 'acid';

export interface ZoneSpec {
  kind: ZoneKind;
  radius: number;
  /** Lifetime in seconds (mines: until triggered or expired). */
  dur: number;
  /** Damage per second while inside (mines: damage on trigger). */
  dmg?: Dmg;
  statuses?: StatusApply[];
  /** Mines: arming delay. */
  arm?: number;
  knockback?: number;
  /** Ignites into a fire zone when touched by thermal damage. */
  flammable?: boolean;
  /** Hull HP restored per second (repair zones). */
  heal?: number;
}

export type WeaponKind =
  | 'ram' // passive: multiplies collision damage on its facing
  | 'wedge' // passive: lifts lower-clearance victims, deflects frontal impacts
  | 'flipper' // launches and may flip the target
  | 'spinner' // stores energy while spinning, dumps it on contact
  | 'hammer' // overhead strike: hits TOP armour
  | 'saw' // continuous contact damage, shreds plates
  | 'clamp' // grabs and holds a target, crushing or carrying it
  | 'flamer' // short cone, thermal damage and heat
  | 'tesla' // short arc, electric damage, drains energy
  | 'gun' // fires projectiles (direct, lobbed, homing)
  | 'beam' // hitscan continuous ray
  | 'deployer' // drops zones (mines, oil, caltrops, smoke ...)
  | 'emp' // radial pulse centred on self
  | 'harpoon'; // fires a tether, reels the victim in

export interface ProjectileSpec {
  speed: number;
  /** Seconds before it expires. */
  life: number;
  /** Blast radius (0 = single target). */
  radius?: number;
  /** Aim scatter (rad, std-dev) added to controller aim error. */
  spread?: number;
  pellets?: number;
  /** Homing turn rate (rad/s). */
  homing?: number;
  /** Lobbed: flies over bots and obstacles, lands on the aim point, hits TOP armour. */
  lob?: boolean;
  /** Leaves a zone where it lands. */
  zone?: ZoneSpec;
  /** Visual hint for the viewer. */
  look?: 'slug' | 'nail' | 'shell' | 'missile' | 'plasma' | 'net' | 'harpoon' | 'canister' | 'bolt';
}

export interface WeaponDef extends PartBase {
  category: 'weapon';
  kind: WeaponKind;
  size: SizeClass;
  /** Facings this weapon may be mounted on (default: any hardpoint). */
  facings?: MountFacing[];
  /** Total arc (rad) centred on the mount direction in which it can hit. */
  arc: number;
  /** Reach beyond the chassis edge (melee) or max range (ranged), metres. */
  range: number;
  /** Damage per hit (burst weapons) or per second (continuous weapons). */
  dmg?: Dmg;
  /** Armour penetration: fraction of damage that ignores plate resistance. */
  ap?: number;
  /** Impulse (N·s) applied to the victim per hit. */
  knockback?: number;
  /** Energy per shot, or per second for continuous weapons. */
  energy?: number;
  /** Shots/uses per battle (undefined = unlimited). */
  ammo?: number;
  /** Seconds between shots. */
  cooldown?: number;
  /** Self-heat per shot, or per second for continuous weapons. */
  heat?: number;
  /** Heat added to the victim per hit / per second. */
  heatDmg?: number;
  /** 0..1 chance that a hit on this weapon's facing strikes the weapon itself. */
  exposed?: number;
  statuses?: StatusApply[];
  /** Energy drained from the victim per hit / per second. */
  drain?: number;
  /** Hits the TOP facing regardless of approach direction. */
  topAttack?: boolean;
  /** Plate wear multiplier (saws). */
  shred?: number;
  spin?: {
    /** Seconds from rest to full speed. */
    up: number;
    /** Fraction of spin kept after a hit. */
    retain: number;
    /** Fraction of knockback thrown back at the wielder. */
    recoil: number;
    /** Turn-rate penalty at full spin (0..1). */
    gyro: number;
    /** Energy/s while spinning. */
    idle: number;
  };
  launch?: {
    /** Vertical launch speed (m/s). */
    vz: number;
    /** Flip strength; compared against chassis stability. */
    flip: number;
  };
  proj?: ProjectileSpec;
  turret?: { traverse: number; slew: number };
  /** Deployer: what it drops and how far it can throw it (0 = drops behind itself). */
  deploy?: ZoneSpec;
  throwRange?: number;
  /** EMP: pulse radius. */
  pulse?: number;
  /** Ram: multiplier on collision damage dealt / fraction of self-damage avoided. */
  ram?: { mult: number; guard: number };
  /** Wedge tier (0..1): beats chassis clearance above (1 - tier). */
  wedge?: number;
  clamp?: { hold: number; lift: boolean };
  tether?: { length: number; reel: number; dur: number };
}

export type ModuleKind =
  | 'shield' | 'booster' | 'repair' | 'srimech' | 'anchor' | 'downforce' | 'heatsink'
  | 'ecm' | 'cloak' | 'ammo' | 'battery' | 'jump' | 'flares' | 'deadman' | 'gyro' | 'coolant'
  | 'hardener' | 'showboat' | 'extinguisher';

export interface ModuleDef extends PartBase {
  category: 'module';
  kind: ModuleKind;
  size: SizeClass;
  /** 'bay' = internal bay, 'mount' = uses a hardpoint, 'any' = either. */
  slot: 'bay' | 'mount' | 'any';
  /** True if it must be triggered by tactics (`modules` map); passive otherwise. */
  active?: boolean;
  energy?: number;
  cooldown?: number;
  duration?: number;
  /** Uses per battle for active modules (undefined = unlimited). */
  ammo?: number;
  /** Kind-specific numbers, documented per module in the rulebook. */
  p: Record<string, number>;
}

export interface ControllerDef extends PartBase {
  category: 'controller';
  /** Seconds between tactic re-evaluations. */
  tick: number;
  /** Seconds of command/observation lag. */
  latency: number;
  /** Max tactic rules it can run. */
  maxRules: number;
  /** Aim error (rad std-dev) for ranged fire. */
  aim: number;
  /** 0..1 resistance to stun/EMP. */
  hardening: number;
}

export interface SensorDef extends PartBase {
  category: 'sensor';
  /** Radius within which detailed enemy data is available. */
  range: number;
  /** 1 = positions only, 2 = + enemy hull/status, 3 = + enemy weapons/energy/targets. */
  level: 1 | 2 | 3;
  /** Radius at which mines and cloaked bots are detected. */
  detect: number;
  /** 0..1 resistance to jam/blind. */
  jamResist: number;
}

export type PartDef =
  | ChassisDef | DriveDef | MotorDef | PowerDef | ArmorDef
  | WeaponDef | ModuleDef | ControllerDef | SensorDef;

export type Catalog = Record<string, PartDef>;

// ───────────────────────── Builds ─────────────────────────
export interface BotBuild {
  /** Bot name chosen by the team (shown to viewers). */
  name: string;
  chassis: string;
  drive: string;
  motor: string;
  power: string;
  controller: string;
  sensor?: string | null;
  /** Armour plate part id per facing. */
  armor: Partial<Record<Facing, string | null>>;
  /** Weapon or mount-module part id per hardpoint, indexed like the chassis `mounts` arrays. */
  mounts: Partial<Record<MountFacing, (string | null)[]>>;
  /** Internal bay modules. */
  bays: string[];
}

/** Remaining HP of every fitted part, keyed by slot key (see slotKeys in engine/build.ts). */
export type BotCondition = Record<string, number>;

/** Derived, human-readable stats for a build (used by briefings and the viewer). */
export interface BuildStats {
  mass: number;
  payloadUsed: number;
  payloadMax: number;
  cost: number;
  hullHp: number;
  armorHp: number;
  topSpeed: number;
  accel: number;
  turnRate: number;
  pushForce: number;
  energy: number;
  regen: number;
  brainTick: number;
  latency: number;
  maxRules: number;
}

// ───────────────────────── Tactics ─────────────────────────
export type ManeuverKind =
  | 'charge' // drive straight at the target, weapon first
  | 'flank' // route to the target's side/rear, then strike
  | 'orbit' // circle the target at `range`
  | 'kite' // hold `range`: back off when closer, close in when farther
  | 'shove' // get behind the target and push it toward `to`
  | 'retreat' // move away from threats toward `to`
  | 'hold' // go to `to` and stay there
  | 'stalk' // shadow the target at `range` without engaging
  | 'evade' // dodge: maximise distance from everyone
  | 'goto' // travel to `to`
  | 'guard' // stay near an ally/location and attack whatever comes close
  | 'idle';

export interface ManeuverCmd {
  move: ManeuverKind;
  /** Target selector, e.g. "nearest", "weakest", "leader", "attacker", "team:USA". */
  target?: string;
  /** Location selector, e.g. "repair", "center", "cover", "far", "pit", "hazard", "crate", "ally:USA". */
  to?: string;
  /** Desired distance (m) for orbit / kite / stalk. */
  range?: number;
  /** 0..1 throttle cap. */
  speed?: number;
  /** Which side of your own bot to point at the target (default front). */
  face?: SideFacing;
  /** For flank: which side of the TARGET to attack (default rear). */
  side?: 'rear' | 'left' | 'right' | 'any';
  /** Fire policy: all = anything hostile in arc; target = only the chosen target; none = hold fire. */
  fire?: 'all' | 'target' | 'none';
  /** Named flags/numbers to store in bot memory when this rule fires. */
  set?: Record<string, number>;
}

export interface TacticRule {
  /** Condition expression; first rule whose condition is true wins each tick. */
  if: string;
  do: ManeuverCmd;
  /** Short label shown in reports and the viewer. */
  label?: string;
}

export interface TruceSpec {
  with: TeamId;
  /** Expression; while false the truce holds. Omit for "until one of us is dead". */
  until?: string;
  /** Break the truce automatically if they damage us (default true). */
  retaliate?: boolean;
  /** Season layer only: drop this truce unless a deal (payment or pact) between the two teams was accepted for this battle. */
  onlyIfDeal?: boolean;
}

export interface Tactics {
  name?: string;
  rules: TacticRule[];
  truces?: TruceSpec[];
  /** Trigger expression per active module part id, e.g. { "mod_booster": "dist(target) < 9" }. */
  modules?: Record<string, string>;
}

// ───────────────────────── Arena ─────────────────────────
export type Shape =
  | { type: 'circle'; x: number; y: number; r: number }
  | { type: 'box'; x: number; y: number; w: number; h: number; angle?: number };

export type ObstacleKind = 'pillar' | 'block' | 'barrier' | 'bumper';

export interface ObstacleDef {
  id: string;
  kind: ObstacleKind;
  shape: Shape;
  /** Bumpers kick bots away with this impulse. */
  kick?: number;
}

export type HazardKind =
  | 'pit' // falling in is elimination
  | 'flame_vent' // periodic thermal jets
  | 'crusher' // periodic heavy kinetic slam (telegraphed)
  | 'saw_slot' // periodic floor saws: pierce to bottom armour
  | 'shock_plate' // periodic electric floor
  | 'turntable' // rotates bots standing on it
  | 'conveyor' // pushes bots along a direction
  | 'oil_patch' // permanent low-grip area
  | 'magnet' // slows heavy bots
  | 'repair_pad' // slowly heals a bot that sits on it
  | 'spike_wall'; // damaging wall strip

export interface HazardDef {
  id: string;
  kind: HazardKind;
  shape: Shape;
  /** Cycle length in seconds for periodic hazards (0 = always on). */
  period?: number;
  /** Fraction of the cycle it is active. */
  duty?: number;
  /** Phase offset in seconds. */
  phase?: number;
  /** Seconds of visible warning before activation. */
  warn?: number;
  dmg?: Dmg;
  /** Direction (rad) for conveyors; spin rate (rad/s) for turntables. */
  dir?: number;
  /** Strength: conveyor speed (m/s), magnet slow (0..1), heal per second, heat per second ... */
  power?: number;
}

export type ArenaEventKind =
  | 'supply_drop' // a crate lands: first bot to touch it gets the payload
  | 'blackout' // sensor ranges collapse for a while
  | 'storm' // controller latency rises for a while
  | 'slick' // grip drops arena-wide for a while
  | 'overdrive' // weapon cooldowns shorten for a while
  | 'hazard_surge'; // periodic hazards run double-time for a while

export interface ArenaEvent {
  t: number;
  kind: ArenaEventKind;
  dur?: number;
  x?: number;
  y?: number;
  /** supply_drop payload. */
  crate?: 'repair' | 'energy' | 'ammo' | 'overcharge' | 'shield';
  power?: number;
}

export interface ArenaDef {
  id: string;
  name: string;
  /** Venue theme key (drives hazard mix and visuals). */
  theme: string;
  seed: number;
  width: number;
  height: number;
  obstacles: ObstacleDef[];
  hazards: HazardDef[];
  /** One spawn per entrant: position and heading. */
  spawns: { x: number; y: number; angle: number }[];
  events: ArenaEvent[];
  /** Arena-wide multipliers. */
  mods: { grip: number; visibility: number };
  /** Sudden death: from `start` the safe zone shrinks to `minRadius` by `end`; outside it bots take escalating damage. */
  suddenDeath: { start: number; end: number; minRadius: number; dps: number };
  /** Hard time limit (s). */
  timeLimit: number;
  /** Short human-readable notes for briefings / broadcast. */
  notes: string[];
}

export interface VenueTheme {
  key: string;
  name: string;
  blurb: string;
  /** Palette hints for the viewer. */
  floor: string;
  line: string;
  glow: string;
}

// ───────────────────────── Battle ─────────────────────────
export interface Entrant {
  team: TeamId;
  build: BotBuild;
  tactics: Tactics;
  /** Carried-over part HP from earlier battles this round (missing = full). */
  condition?: BotCondition;
  /** Season standing before this battle (1 = leader). */
  rank?: number;
  /** Extra consumables/bonuses applied this battle (from base camp etc.). */
  perks?: Record<string, number>;
  /** Stat multipliers (sponsor perks); each optional, clamped to 0.5–1.5. */
  mods?: BotMods;
}

/** Per-bot stat multipliers applied when the bot is created. Every field optional; values clamped to 0.5–1.5. */
export interface BotMods {
  speed?: number;
  accel?: number;
  armourHp?: number;
  hull?: number;
  energy?: number;
  /** Damage taken from arena hazards. */
  hazardDamage?: number;
  /** Time to self-right (with or without a srimech). */
  rightTime?: number;
  weaponCooldown?: number;
  push?: number;
}

export interface BattleRules {
  /** Placement points, index 0 = winner. */
  placement: number[];
  /** Points for landing the finishing blow on a bot. */
  killPoints: number;
  /** Pool split between attackers in proportion to damage dealt. */
  damagePool: number;
  /** Extra points for finishing the standings leader / runner-up. */
  bounty: number[];
  /** Multiplier applied to every point this battle (escalation). */
  multiplier: number;
  /** Seconds a bot may be immobile before it is counted out. */
  countOut: number;
}

export interface BattleConfig {
  id: string;
  seed: number;
  arena: ArenaDef;
  entrants: Entrant[];
  rules: BattleRules;
  /** Record a replay (off for bulk lab sims). */
  record?: boolean;
  /** League-council overrides of a few engine constants for this battle only (see src/engine/CONTRACT.md). */
  council?: CouncilRules;
}

/** Per-battle engine overrides; each optional, clamped to its safe range by the engine. */
export interface CouncilRules {
  /** Multiplier on arena hazard damage (default 1, range 0–2). */
  hazardScale?: number;
  /** Sudden-death start time in s (default: the arena's, range 40–100); the ring keeps its closing duration. */
  suddenDeathStart?: number;
  /** First-knockout bonus points before the round multiplier (default 2, range 0–5). */
  firstBlood?: number;
  /** Multiplier on the bounty for finishing the standings leader (default 1, range 0–3). */
  leaderBounty?: number;
  /** Multiplier on how fast plates wear (default 1, range 0.5–2). */
  plateWear?: number;
  /** Seconds before the passivity / camping clock starts (default 15, range 8–30). */
  passiveGrace?: number;
  /** 1 = knockout points split: half to the finisher, half to the top damage dealer on the victim (default 0 = off). */
  assistSplit?: number;
  /** Opening-bell pool: OPENING_POOL (3) × this many points, split by damage dealt in the first 20 s (default 0 = off, range 0–3). */
  openingPool?: number;
}

export type EliminationCause = 'ko' | 'pit' | 'countout' | 'sudden_death' | 'survived';

export interface Elimination {
  team: TeamId;
  t: number;
  cause: EliminationCause;
  /** Who gets finisher credit (null = nobody). */
  by: TeamId | null;
}

export interface PointsBreakdown {
  placement: number;
  kills: number;
  damage: number;
  bounty: number;
  /** First-blood bonus (FIRST_BLOOD × multiplier) for the team credited with the battle's first knockout. */
  first?: number;
  /** Opening-bell pool share: damage dealt in the first 20 s (council `openingPool`; 0 by default). */
  opening?: number;
  total: number;
}

export interface PactOutcome {
  a: TeamId;
  b: TeamId;
  /** mutual = both declared a truce; onesided = only `a` did. */
  kind: 'mutual' | 'onesided';
  outcome: 'honored' | 'betrayed' | 'expired' | 'exploited';
  /** For betrayed/exploited: who struck first. */
  by?: TeamId;
  t?: number;
}

export interface TeamBattleStats {
  timeAlive: number;
  damageDealt: number;
  damageTaken: number;
  shotsFired: number;
  shotsHit: number;
  distance: number;
  flips: number;
  pitKills: number;
  /** Seconds each rule (by index) was the active rule. */
  ruleTime: number[];
  /** Damage dealt broken down by weapon slot key / source label. */
  bySource: Record<string, number>;
  /** Damage received by type. */
  takenByType: Record<DamageType, number>;
  partsLost: string[];
}

export interface BattleResult {
  id: string;
  seed: number;
  duration: number;
  /** Finishing order, winner first. */
  placements: TeamId[];
  eliminations: Elimination[];
  /** damage[attacker][victim] = effective damage dealt. */
  damage: Record<TeamId, Record<TeamId, number>>;
  points: Record<TeamId, PointsBreakdown>;
  /** End-of-battle part HP per team. */
  condition: Record<TeamId, BotCondition>;
  stats: Record<TeamId, TeamBattleStats>;
  pacts: PactOutcome[];
  /** Human-readable timeline of the notable moments. */
  highlights: { t: number; text: string }[];
  /** Team credited with the first knockout that had a credited attacker, or null. */
  firstBlood?: TeamId | null;
  /** Metres each bot's centre travelled under its own drive while alive. */
  distance?: Record<TeamId, number>;
  /** aimed[a][v]: damage a dealt to v while v was a's selected target, counted while 3+ bots were alive. */
  aimed?: Record<TeamId, Record<TeamId, number>>;
}

// ───────────────────────── Replay ─────────────────────────
// A replay is self-contained: the viewer needs nothing but this file to draw the battle.

export interface ReplayPart {
  /** Slot key, e.g. "mount.front.0", "armor.left", "drive". */
  slot: string;
  id: string;
  name: string;
  category: PartCategory;
  kind?: string;
  facing?: Facing;
  size?: SizeClass;
  maxHp: number;
  /** Weapon geometry for drawing arcs/effects. */
  arc?: number;
  range?: number;
  look?: string;
}

export interface ReplayBot {
  team: TeamId;
  name: string;
  color: string;
  accent: string;
  shape: ChassisShape;
  length: number;
  width: number;
  driveKind: DriveKind;
  mass: number;
  maxHull: number;
  maxEnergy: number;
  parts: ReplayPart[];
  /** Slot keys of weapons, in the order their state appears in frames. */
  weaponSlots: string[];
  rules: { label: string; if: string }[];
  /** Stat multipliers this bot carried (as applied, after clamping). */
  mods?: BotMods;
}

/**
 * One sampled frame. All numbers are integers.
 * b[i] = [x_cm, y_cm, angle_mrad, z_cm, hull, energy, heat, flags, ruleIdx, shield, ...weaponState pairs]
 *   flags bitmask: see BotFlag. weaponState pairs: [primary, aux] per weapon slot
 *   (primary: spin% / firing 0-1 / cooldown%; aux: weapon aim relative to the bot, mrad).
 * p = projectiles: [id, kindIdx, x_cm, y_cm, z_cm] flattened.
 */
export interface ReplayFrame {
  t: number;
  b: number[][];
  p: number[];
}

export const BotFlag = {
  alive: 1,
  stunned: 2,
  flipped: 4,
  burning: 8,
  shielded: 16,
  cloaked: 32,
  boosting: 64,
  lifted: 128,
  overheated: 256,
  anchored: 512,
  slowed: 1024,
  airborne: 2048,
} as const;

export type ReplayEvent =
  | { t: number; e: 'hit'; from: TeamId | null; to: TeamId; x: number; y: number; dmg: number; type: DamageType; facing: Facing; src: string; plate?: boolean }
  | { t: number; e: 'ko'; team: TeamId; by: TeamId | null; cause: EliminationCause; x: number; y: number }
  | { t: number; e: 'part'; team: TeamId; slot: string; name: string; state: 'damaged' | 'destroyed' }
  | { t: number; e: 'status'; team: TeamId; kind: StatusKind; dur: number; by?: TeamId | null }
  | { t: number; e: 'fire'; team: TeamId; slot: string; kind: WeaponKind; x: number; y: number; angle: number }
  | { t: number; e: 'zone_add'; id: number; zone: ZoneKind; x: number; y: number; r: number; dur: number; owner: TeamId | null }
  | { t: number; e: 'zone_del'; id: number; boom?: boolean }
  | { t: number; e: 'boom'; x: number; y: number; r: number; kind: string }
  | { t: number; e: 'hazard'; id: string; state: 'warn' | 'on' | 'off' }
  | { t: number; e: 'arena'; kind: ArenaEventKind | 'sudden_death'; dur?: number; text: string }
  | { t: number; e: 'crate'; id: number; state: 'drop' | 'taken'; x: number; y: number; crate: string; team?: TeamId }
  | { t: number; e: 'truce'; a: TeamId; b: TeamId; state: 'broken' | 'betrayed' | 'retaliated' }
  | { t: number; e: 'rule'; team: TeamId; idx: number; label: string; target?: TeamId | null }
  | { t: number; e: 'module'; team: TeamId; slot: string; kind: ModuleKind; state: 'on' | 'off' }
  | { t: number; e: 'beam'; team: TeamId; slot: string; x1: number; y1: number; x2: number; y2: number; kind: string }
  | { t: number; e: 'note'; text: string };

export interface Replay {
  version: 1;
  id: string;
  arena: ArenaDef;
  bots: ReplayBot[];
  /** Projectile look names indexed by kindIdx. */
  projKinds: string[];
  /** Seconds between frames. */
  dt: number;
  frames: ReplayFrame[];
  events: ReplayEvent[];
  result: BattleResult;
  /** Council overrides in force for this battle, after clamping (absent when none). */
  council?: CouncilRules;
}

// ───────────────────────── Season / show ─────────────────────────
export interface StandingRow {
  team: TeamId;
  rank: number;
  score: number;
  funds: number;
  wins: number;
  kills: number;
  /** Score after each battle so far (for charts). */
  history: number[];
}

// Deals: contracts between two teams, attached to the pre-battle message and settled by the league after the battle.
export type DealCondition =
  /** The recipient must not damage the payer (beyond the stray-hit tolerance) while 3+ bots remain. */
  | { type: 'spare' }
  /** The recipient must deal at least `min` effective damage to `target`. */
  | { type: 'damage'; target: TeamId; min: number }
  /** The recipient must land the finishing blow on `target`. */
  | { type: 'kill'; target: TeamId }
  /** League council: the recipient must vote for `motion` when the votes are counted (settled then, not after the battle). */
  | { type: 'vote'; motion: 'A' | 'B' };

export interface DealOffer {
  /**
   * payment — the sender escrows `amount`; it is paid to the recipient if `condition` holds after the battle, else refunded.
   * pact    — both sides escrow `amount` as a bond; whoever first damages the other (beyond tolerance, while 3+ bots
   *           remain) forfeits their bond to the victim; otherwise both bonds are returned.
   */
  kind: 'payment' | 'pact' | 'trade' | 'loan' | 'wager';
  /** payment/pact: credits. trade: cash moving with the parts (0 allowed; `payer` says who pays). loan: the fee the borrower (recipient) pays. */
  amount: number;
  /** payment only. */
  condition?: DealCondition;
  /** trade only: part ids (one entry per unit) the sender gives / wants from the recipient. */
  give?: string[];
  want?: string[];
  /** trade only: who pays `amount` (default "sender"). */
  payer?: 'sender' | 'recipient';
  /** loan only: the part the sender lends for the recipient's next battle. */
  part?: string;
  /** Loan only: true = the sender asks to BORROW `part` from the recipient (sender pays the fee). */
  borrow?: boolean;
  /** Wager only (grudge wager, both escrow `amount`, winner takes both): "outlast" = eliminated later or survived; "damage" = dealt more damage to the other. */
  on?: 'outlast' | 'damage';
}

export interface DealRecord {
  /** e.g. "R2B1-USA-GER". */
  id: string;
  from: TeamId;
  to: TeamId;
  offer: DealOffer;
  /** The recipient's answer (void = accepted but an escrow could not be covered). */
  status: 'accepted' | 'declined' | 'void';
  /** Set once the battle has been fought (accepted deals only). */
  outcome?: 'paid' | 'refunded' | 'honored' | 'broken';
  /** Broken pacts: who struck first. */
  brokenBy?: TeamId;
  /** Credits that changed hands at settlement (direction of the money, not of the offer); null = everything refunded. */
  transfer?: { from: TeamId; to: TeamId; amount: number } | null;
  /** One broadcast line explaining the outcome. */
  note?: string;
  /** Broken pacts (seasons with `deals.pactVictimShare` < 1): part of the forfeited bond taken by the league as a fine, paid by `brokenBy`. */
  fine?: number;
  /** Trades and loans: the part units that changed hands at settlement (a completed trade or loan has outcome "paid"). */
  parts?: { id: string; from: TeamId; to: TeamId }[];
  /** Loans: the battle after which the part goes back to the lender (e.g. "R2B1"). */
  returnsAfter?: string;
  /** League match (seasons with `deals.match`): total credits the league added on top of this deal. */
  match?: number;
  /** League match per receiving team (a kept pact can pay both sides). */
  matchTo?: Partial<Record<TeamId, number>>;
}

/** A league council motion: a rule change for one round's battles, voted on in that round's workshop. */
export interface CouncilMotion {
  id: string;
  title: string;
  /** One sentence: what changes. */
  text: string;
  /** "battle" = changes the battle rules / scoring; "season" = changes pit, payouts or the market. */
  scope: 'battle' | 'season';
}

/** The council vote, counted at the workshop of the round the motion applies to (public once counted). */
export interface CouncilVote {
  /** Round whose battles the winning motion applies to. */
  round: number;
  motions: { A: CouncilMotion; B: CouncilMotion };
  /** Each team's vote; missing = abstained. */
  votes: Partial<Record<TeamId, 'A' | 'B'>>;
  tally: { A: number; B: number };
  result: 'A' | 'B';
  /** majority; tiebreak = decided by the lowest-ranked team that voted; default = nobody voted (motion A). */
  how: 'majority' | 'tiebreak' | 'default';
  tieBreaker?: TeamId;
  /** Vote-buying payments settled at the count. */
  deals?: DealRecord[];
}

export interface DiploMessage {
  from: TeamId;
  to: TeamId;
  /** At most 10 words. */
  text: string;
  deal?: DealOffer | null;
}

export interface DiploReaction {
  team: TeamId;
  /** What the team privately decided about each message it received. */
  about: TeamId;
  stance: 'accept' | 'ignore' | 'reject' | 'deceive';
  comment: string;
}

/** One sealed-bid sale: limited tier-3 stock (2 units) or the round's one-of-a-kind showcase lot (1 unit). */
export interface AuctionLot {
  part: string;
  name: string;
  units: number;
  /** Minimum acceptable bid. */
  reserve: number;
  showcase?: boolean;
  /** Every bid, revealed after resolution, highest first. */
  bids: { team: TeamId; bid: number; won: boolean }[];
}

/** Workshop (once per round): what the team bought, sold and upgraded. */
export interface WorkshopCard {
  team: TeamId;
  fundsBefore: number;
  fundsAfter: number;
  bought: { id: string; name: string; price: number; via: 'shop' | 'offer' | 'auction' | 'board'; listing?: string }[];
  /** `to`/`listing`: a sale on the for-sale board (seasons with the board). */
  sold: { id: string; name: string; price: number; to?: TeamId; listing?: string }[];
  upgrades: { id: string; name: string; level: number; price: number }[];
  /** Everything the team owns after this workshop: part id → count. */
  inventory: Record<string, number>;
  /** Base camp upgrade levels after this workshop. */
  basecamp: Record<string, number>;
  /** The bot as last fielded (absent before the team's first battle). */
  build?: BotBuild;
  statement: string;
  /** Public "what we learned last round" line (≤25 words; from round 2). */
  lesson?: string;
}

/** Pit (before every battle): the bot as fielded, repairs, and what changed. */
export interface PitCard {
  team: TeamId;
  build: BotBuild;
  stats: BuildStats;
  /** Differences from the bot this team fielded last time, e.g. "+ Drum spinner (front)", "− Steel plate (rear)". Empty = unchanged; ["New bot"] on debut. */
  changes: string[];
  /** Condition before repairs: slot key → fraction 0..1 (see slotList in engine/build.ts; "hull" is the chassis). */
  before: Record<string, number>;
  after: Record<string, number>;
  repairs: { slot: string; name: string; points: number }[];
  swaps: { slot: string; from: string | null; to: string | null }[];
  pitPoints: { available: number; spent: number };
  statement: string;
  /** Public "what we learned last battle" line (≤25 words; from the team's second battle). */
  lesson?: string;
  /** One-battle pit boost bought for this battle (changes the bot only). */
  boost?: { id: string; name: string; text: string; price: number };
}

/** Battle plan (decided after reading the messages). */
export interface PlanCard {
  team: TeamId;
  tacticsName: string;
  rules: { label: string; if: string; move: string }[];
  truces: TeamId[];
}

export interface MarketNote {
  id: string;
  name: string;
  oldPrice: number;
  newPrice: number;
  reason: string;
}

export interface RoundPayout {
  prize: number;
  stipend: number;
  /** Sponsor challenge bonus. */
  bonus: number;
  /** Charged, so shown as a positive number that is subtracted (0 when the upkeep rule is off). */
  upkeep: number;
  /** Net credits from deals settled during the round (can be negative). */
  deals: number;
  total: number;
  /** Pyro showboat sponsor money (md_showboat fitted), when any. */
  showboat?: number;
  /** League loan repaid out of this payout (subtracted), when any. */
  loan?: number;
  /** Sponsor clause money earned in this round's battles (included in total). */
  clause?: number;
  /** League council solidarity-fund bonus (included in total). */
  council?: number;
  /** Credits spent on pit boosts during the round (already paid in the pit; subtracted in total). */
  boosts?: number;
  /** Deal credit used this round and covered by this payout (informational: it was already deducted when the deal settled). */
  dealCredit?: number;
}

export interface SponsorChallenge {
  title: string;
  desc: string;
  bonus: number;
  /** Set in round_results. */
  winner?: TeamId | null;
}

/** A season sponsor package, picked once per team in the pre-season sponsor draft. */
export interface SponsorInfo {
  id: string;
  name: string;
  blurb: string;
  /** Signature part id, given free to the team that picks the package. */
  part: string;
  /** Part family the discount applies to (e.g. "spinners"). Sponsors v1 only (older seasons). */
  family?: string;
  /** Human label of the family (e.g. "spinner weapons"). Sponsors v1 only. */
  familyLabel?: string;
  /** Season-long shop discount on that family (0.2 = −20%); 0 in sponsors v2 (no discount). */
  discount: number;
  /** Per-battle sponsor clause (v1) / style goal (v2): paid (with the round payout) for each battle the condition is met. */
  clause?: { id: string; desc: string; bonus: number };
  /** Sponsors v2: the package's unique perk. `mods` are engine stat multipliers (empty for league-level perks such as extra pit points). */
  perk?: { id: string; name: string; desc: string; mods: BotMods };
}

export interface DraftPick {
  team: TeamId;
  /** 1 = first pick. */
  order: number;
  sponsor: SponsorInfo;
  comment: string;
  /** Cash sweetener for picking later (cr). */
  bonus: number;
}

export type Scene =
  | { type: 'season_intro'; title: string; blurb: string; teams: TeamInfo[]; rules: string[]; previous?: { id: string; champion: TeamId; table: { team: TeamId; score: number }[] } }
  /** Pre-season sponsor draft (after the round-1 intro, before the round-1 workshop). Always round 1, battle 0. */
  | { type: 'draft'; round: number; battle: number; picks: DraftPick[]; unpicked: SponsorInfo[] }
  /** `venue` is null while the venue draft is pending: then `venueOptions` and `venuePicker` are set. */
  /** `council`: the two motions tabled this round for round `forRound` (voted in that round's workshop). */
  | { type: 'round_intro'; round: number; rounds: number; venue: VenueTheme | null; venueOptions?: VenueTheme[]; venuePicker?: TeamId; multiplier: number; market: MarketNote[]; standings: StandingRow[]; news: string[]; challenge?: SponsorChallenge; council?: { forRound: number; motions: { A: CouncilMotion; B: CouncilMotion } } }
  /** `council`: the vote counted in this workshop (its winning motion applies to this round's battles). */
  | { type: 'workshop'; round: number; cards: WorkshopCard[]; auctions: AuctionLot[]; venue: VenueTheme; venuePickedBy?: TeamId | null; council?: CouncilVote; board?: BoardInfo }
  /** Sealed-bid auction phase (seasons with `features.auctionPhase`): before the workshop, every bid revealed. */
  | { type: 'auction'; round: number; battle: number; lots: AuctionLot[]; winners: { team: TeamId; part: string; name: string; price: number }[]; statements?: { team: TeamId; text: string }[] }
  /** `rule`: the council motion in force for this battle. */
  | { type: 'battle_intro'; round: number; battle: number; arena: ArenaDef; lineup: { team: TeamId; bot: string; health: number }[]; rule?: CouncilMotion }
  /** `plans`: seasons without a diplomacy phase write the battle plan in the pit (final). */
  | { type: 'pit'; round: number; battle: number; cards: PitCard[]; plans?: PlanCard[] }
  /** `deals` here carry status only; the settled copies are in the following battle_results scene. */
  | { type: 'diplomacy'; round: number; battle: number; messages: DiploMessage[]; deals: DealRecord[]; reactions: DiploReaction[]; plans: PlanCard[] }
  | { type: 'battle'; round: number; battle: number; title: string; replay: string }
  | { type: 'battle_results'; round: number; battle: number; result: BattleResult; awards: { title: string; team: TeamId; text: string }[]; deals: DealRecord[]; standings: StandingRow[]; commentary?: string[]; clauses?: { team: TeamId; sponsor: string; desc: string; bonus: number }[]; calls?: { t: number; text: string }[] }
  | { type: 'round_results'; round: number; scores: Record<TeamId, number>; payouts: Record<TeamId, RoundPayout>; standings: StandingRow[]; challenge?: SponsorChallenge; councilEffect?: { title: string; text: string } }
  /** `purse`: championship purse (seasons with `economy.purseCrPerPoint`): banked credits converted to season points, already included in `standings`. */
  | { type: 'season_finale'; standings: StandingRow[]; awards: { title: string; team: TeamId; text: string }[]; reflections: { team: TeamId; text: string }[]; purse?: { team: TeamId; credits: number; points: number }[] };

export interface Show {
  version: 1;
  season: string;
  title: string;
  meta: {
    rounds: number; battlesPerRound: number; economy: string; managers: string; seed: number;
    /** Deal settlement parameters of this season (spare/pact tolerance and "while N+ bots remain"). */
    deals?: { tolerance: number; minBots: number };
  };
  teams: TeamInfo[];
  /** Display info for every part referenced anywhere in the show. */
  parts: Record<string, { name: string; category: PartCategory; kind?: string; desc: string; cost: number; tier: number }>;
  basecamp: Record<string, { name: string; desc: string }>;
  /** Each team's season sponsor (seasons with a sponsor draft only). */
  sponsors?: Partial<Record<TeamId, SponsorInfo>>;
  /** League the season belongs to (seasons started with --league). */
  league?: { id: string; name: string };
  /** Model label per team (display only; never shown to the principals). */
  brains?: Partial<Record<TeamId, string>>;
  scenes: Scene[];
}

/** For-sale board in the workshop scene: listings opened, sales made, listings withdrawn, and what still stands. */
export interface BoardListing { id: string; seller: TeamId; part: string; name: string; price: number; notTo: TeamId[]; round: number }
export interface BoardInfo {
  listed: BoardListing[];
  sold: { id: string; seller: TeamId; buyer: TeamId; part: string; name: string; price: number }[];
  unlisted: { id: string; seller: TeamId; part: string; name: string }[];
  repriced: { id: string; seller: TeamId; part: string; name: string; from: number; to: number }[];
  standing: BoardListing[];
}
