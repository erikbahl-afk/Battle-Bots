// The tactics language: single source of truth for validation, evaluation and the rulebook reference.
import { TEAM_IDS } from '../../shared/types';
import type { ManeuverKind } from '../../shared/types';

export const VARS: Record<string, string> = {
  time: 'seconds since the battle started',
  time_left: 'seconds until the hard time limit',
  sd: '1 once sudden death has started, else 0',
  ring: 'current radius of the sudden-death safe zone (9999 before it starts)',
  ring_dist: 'how far inside the safe zone you are (negative = outside, taking damage)',
  alive: 'bots still alive, including you',
  enemies: 'other bots still alive',
  hostiles: 'living bots you have no active truce with',
  allies: 'living bots you have an active truce with',
  hull: 'your hull, 0..1',
  energy: 'your energy, 0..1',
  heat: 'your heat, 0..1 (1 = overheat)',
  speed: 'your current speed (m/s)',
  ammo: 'lowest remaining ammo fraction among your ammo weapons, 0..1 (1 if none use ammo)',
  weapons: 'fraction of your weapons still working, 0..1',
  drive: 'your drivetrain performance, 0..1',
  shield: 'your shield strength, 0..1 (0 if none)',
  flipped: '1 while you are on your back',
  stunned: '1 while your controller is stunned',
  rank: 'your season standing before this battle (1 = leader)',
  hit: 'damage you took in the last 3 s, as a fraction of max hull',
  threats: 'hostile bots within 8 m of you',
  holding: '1 while your clamp/lifter is holding a bot',
  'armor.front': 'front plate condition 0..1 (0 = none/destroyed); also armor.rear/left/right/top/bottom',
  'm.<name>': 'a memory value you stored with a rule\'s "set" (0 if never set)',
};

export type ArgKind = 'sel' | 'team' | 'loc' | 'part' | 'num';
export const FUNCS: Record<string, { args: ArgKind[]; doc: string }> = {
  has: { args: ['sel'], doc: '1 if the selector currently matches a bot' },
  dist: { args: ['sel'], doc: 'distance to that bot in metres (9999 if none)' },
  hull: { args: ['sel'], doc: "that bot's hull 0..1 (needs a level-2 sensor in range, otherwise reads 1)" },
  energy: { args: ['sel'], doc: "that bot's energy 0..1 (level-3 sensor, otherwise 0.5)" },
  heat: { args: ['sel'], doc: "that bot's heat 0..1 (level-3 sensor, otherwise 0)" },
  speed: { args: ['sel'], doc: "that bot's speed in m/s" },
  mass: { args: ['sel'], doc: "that bot's mass in kg" },
  angle: { args: ['sel'], doc: 'how far off your nose that bot is, 0..3.14 rad' },
  facing_me: { args: ['sel'], doc: '1 if its front points at you (within ~45°)' },
  behind: { args: ['sel'], doc: '1 if you are in its rear arc' },
  fighting: { args: ['sel'], doc: '1 if it traded damage with someone other than you in the last 2 s' },
  targeting_me: { args: ['sel'], doc: '1 if it is targeting you (level-3 sensor; otherwise a guess from its facing)' },
  helpless: { args: ['sel'], doc: '1 if it is stunned, flipped or lifted' },
  los: { args: ['sel'], doc: '1 if no obstacle blocks the line to it' },
  rank: { args: ['sel'], doc: 'its season standing (1 = leader)' },
  hazard_dist: { args: ['sel'], doc: 'distance from that bot to the nearest pit or damaging hazard' },
  truce: { args: ['team'], doc: '1 while your truce with that team holds' },
  alive: { args: ['team'], doc: '1 if that team is still alive' },
  dmg_from: { args: ['team'], doc: 'damage that team has dealt you this battle, as a fraction of your max hull' },
  dmg_to: { args: ['team'], doc: 'damage you have dealt that team this battle, as a fraction of its max hull' },
  near: { args: ['loc'], doc: 'your distance to a location (see locations)' },
  count: { args: ['num'], doc: 'hostile bots within that many metres of you' },
  ready: { args: ['part'], doc: '1 if your weapon with that part id is ready (spinners: above 80% spin)' },
  spin: { args: ['part'], doc: 'spin level 0..1 of your spinner with that part id' },
  ammo: { args: ['part'], doc: 'remaining ammo fraction of your weapon with that part id' },
  min: { args: ['num', 'num'], doc: 'smaller of two numbers' },
  max: { args: ['num', 'num'], doc: 'larger of two numbers' },
  abs: { args: ['num'], doc: 'absolute value' },
};

export const SELECTORS: Record<string, string> = {
  nearest: 'closest hostile bot',
  farthest: 'most distant hostile bot',
  weakest: 'hostile with the lowest hull fraction (unknown hulls count as full)',
  strongest: 'hostile with the highest hull fraction',
  prey: 'weakest hostile within 12 m',
  leader: 'hostile with the best season standing',
  attacker: 'the bot that damaged you most recently (last 5 s)',
  threat: 'nearest hostile whose front is pointed at you',
  isolated: 'hostile farthest from every other bot',
  engaged: 'nearest hostile currently fighting someone else',
  exposed: 'nearest hostile whose rear arc faces you',
  helpless: 'nearest stunned, flipped or lifted hostile',
  edge: 'hostile closest to a pit or damaging hazard',
  heaviest: 'heaviest hostile',
  lightest: 'lightest hostile',
  ally: 'nearest bot you have an active truce with',
  target: "the active rule's target (for module triggers)",
  '<TEAM>': 'a specific team by id: KOR, JPN, GER, USA, FRA, BRA',
};

export const LOCATIONS: Record<string, string> = {
  center: 'arena centre (also the centre of the sudden-death ring)',
  repair: 'nearest repair pad (arena centre if there is none)',
  crate: 'nearest supply crate on the floor (rule is skipped if there is none)',
  cover: 'nearest spot hidden from the nearest hostile by an obstacle',
  far: 'the reachable spot farthest from all hostiles',
  pit: 'nearest pit to the target (shove) or to you',
  hazard: 'nearest pit or damaging hazard to the target (shove) or to you',
  wall: 'nearest wall point',
  corner: 'nearest corner',
  ally: 'position of your nearest truce partner',
  spawn: 'where you started',
};

export const MOVES: Record<ManeuverKind, string> = {
  charge: 'drive straight at the target, chosen side first',
  flank: "route to the target's `side` (default rear), then strike",
  orbit: 'circle the target at `range` metres',
  kite: 'hold `range` metres from the target: back off when it closes, follow when it leaves',
  shove: 'get behind the target and push it toward `to` (default hazard)',
  retreat: 'withdraw to `to` (default far) keeping `face` toward the nearest hostile',
  hold: 'go to `to` (default: where you are) and stay, facing the nearest hostile',
  stalk: 'shadow the target at `range` metres, holding fire unless `fire` is set',
  evade: 'run to the spot farthest from all hostiles',
  goto: 'travel to `to`',
  guard: 'stay near `to` and attack anything hostile that comes within `range`',
  idle: 'stop',
};

export const MOVES_NEED_TARGET: ManeuverKind[] = ['charge', 'flank', 'orbit', 'kite', 'shove', 'stalk'];

const has = (o: object, k: unknown): boolean => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
export function isTeam(s: string): boolean { return (TEAM_IDS as string[]).includes(s); }
export function isVar(name: string): boolean {
  if (has(VARS, name)) return true;
  if (name.startsWith('m.') && /^m\.[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return true;
  return /^armor\.(front|rear|left|right|top|bottom)$/.test(name);
}
export function isSelector(name: string): boolean {
  if (has(SELECTORS, name) && name !== '<TEAM>') return true;
  if (isTeam(name)) return true;
  return name.startsWith('team:') && isTeam(name.slice(5));
}
export function isLocation(name: string): boolean {
  if (has(LOCATIONS, name)) return true;
  return name.startsWith('ally:') && isTeam(name.slice(5));
}
export { has as hasOwn };

/** Markdown reference for the rulebook and briefings. */
export function tacticsReference(): string {
  const lines: string[] = [];
  const table = (rows: [string, string][]) => rows.map(([a, b]) => `- \`${a}\` — ${b}`).join('\n');
  lines.push('### Tactics');
  lines.push('Your bot runs an ordered list of rules. Each time its controller ticks it takes the **first** rule whose `if` is true **and** whose target/location exists, and performs that rule\'s `do`. Controller hardware sets how often it ticks, how laggy it is, and the maximum number of rules. End with a catch-all `"if": "true"` rule or the bot idles when nothing matches.');
  lines.push('```json\n{ "name": "Example", "rules": [\n  { "if": "hull < 0.3 && enemies >= 3", "do": { "move": "retreat", "to": "repair", "fire": "all" }, "label": "Lick wounds" },\n  { "if": "has(helpless)", "do": { "move": "charge", "target": "helpless" }, "label": "Punish" },\n  { "if": "true", "do": { "move": "flank", "target": "weakest", "side": "rear" }, "label": "Hunt the weak" }\n],\n  "truces": [{ "with": "USA", "until": "hostiles <= 2 || dmg_from(USA) > 0.05" }],\n  "modules": { "md_booster": "dist(target) < 9 && angle(target) < 0.4" } }\n```');
  lines.push('**`do` fields:** `move` (required), `target` (selector, default `nearest`), `to` (location), `range` (m), `speed` (0..1), `face` (`front|rear|left|right` — which side of your bot to keep toward the target; default: the side your main weapon is on), `side` (`rear|left|right|any` for flank), `fire` (`all` = shoot any hostile in arc, `target` = only the target, `none` = hold fire), `set` (`{ "name": number }` stored as `m.name`).');
  lines.push('**Moves**\n' + table(Object.entries(MOVES)));
  lines.push('**Target selectors** (hostile = alive and not under an active truce)\n' + table(Object.entries(SELECTORS)));
  lines.push('**Locations** (`to`; also `ally:<TEAM>`)\n' + table(Object.entries(LOCATIONS)));
  lines.push('**Condition variables** — operators: `! - * / % + < <= > >= == != && ||` and parentheses\n' + table(Object.entries(VARS)));
  lines.push('**Condition functions**\n' + table(Object.entries(FUNCS).map(([n, f]) => [`${n}(${f.args.map((a) => ({ sel: 'selector', team: 'TEAM', loc: 'location', part: 'part_id', num: 'number' }[a])).join(', ')})`, f.doc] as [string, string])));
  lines.push('**Truces** — `{ "with": "USA", "until": "<condition>", "retaliate": true }`. While a truce holds your bot will not target or fire on that team (area blasts, EMP and zones still hurt them). It ends when `until` becomes true, when they deal you real damage (unless `retaliate` is false), when either of you is eliminated, or when only truce partners are left. If **both** teams declared a truce it is a **pact**; the first to end it deliberately and then hit the other is recorded publicly as the betrayer.');
  lines.push('**Module/deployer triggers** — `modules` maps a part id you have fitted to a condition. Active modules (booster, anchor, cloak, jump jets, coolant) and deployers/EMP fire when their condition is true (they have sensible built-in defaults if you give none; the anchor has no default). Inside these conditions `target` is the active rule\'s target.');
  return lines.join('\n\n');
}
