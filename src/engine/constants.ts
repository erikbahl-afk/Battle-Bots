// Engine tuning constants. Balance passes edit this file and src/data/catalog.ts only.
export const C = {
  // ── time ──
  DT: 1 / 60,
  FRAME_DT: 0.05, // replay sampling interval
  HIT_FLUSH: 0.5, // seconds between aggregated replay `hit` events for continuous damage

  // ── physics ──
  G: 9.8,
  REF_MASS: 110, // mass at which speed/turn multipliers are 1.0
  PLATE_FREE_FACES: 3, // plated faces beyond this each cost PLATE_FACE_PEN of speed, push and turn
  PLATE_FACE_PEN: 0,
  LATERAL_GRIP: 1.0, // sideways friction as a fraction of traction
  BRAKE_GRIP: 0.9, // braking friction as a fraction of traction
  ROLL_DRAG: 0.6, // 1/s velocity damping while coasting
  AIR_DRAG: 0.05,
  TURN_GAIN: 8, // how hard steering chases the desired yaw rate
  TURN_TRACTION: 0.9, // share of traction available as steering torque (× half track width)
  LIFTED_GRIP: 0.15,
  FLIPPED_GRIP: 0.5,
  GRAVITY_Z: 14, // vertical gravity for launches (m/s²), tuned for readability rather than realism
  RELAUNCH_GRACE: 0.9, // seconds after landing during which a bot cannot be launched again (no juggling)
  AIRBORNE_CLEAR: 0.5, // z above which bots fly over other bots
  LANDING_DMG: 3.2, // kinetic damage per m/s of landing speed
  RESTITUTION: 0.15,
  BODY_FRICTION: 0.25,

  // ── collisions ──
  RAM_MIN_DV: 1.0, // velocity change (m/s) below which a bump does no damage
  RAM_DMG_PER_DV: 14, // kinetic damage per m/s of velocity change above the threshold
  RAM_MAX: 140,
  RAM_STRIKER_MIN: 0.25, // share of collision damage dealt by a bot that was not the one closing
  BOOST_SPEED: 1.8, // top-speed multiplier while a booster burns
  RAM_STAGGER_DMG: 40, // a ram-weapon hit at least this hard rattles the victim's controller
  RAM_STAGGER_DUR: 0.6,
  RAM_PUNT: 5, // extra shove (N·s) per point of ram-weapon damage: rams punt their victims
  SHOVE_FLIP_ERR: 2.2, // shove: if the pushing face is this far (rad) off the push line, push with the other end
  RAM_BACKOFF: 2.0, // max seconds a ram bot reverses for another run-up
  RAM_RUNUP: 3.0, // metres of gap it wants before charging again
  RAM_PAIR_CD: 0.3, // seconds before the same pair can damage each other by collision again
  WALL_DMG_SCALE: 0.8,
  PIN_DPS: 45, // kinetic dps to a bot lifted by a wedge/lifter and pressed against a wall or obstacle (credited to the lifter)
  PUSH_CREDIT_WINDOW: 5, // seconds a shove/hit earns credit for hazard and pit damage
  KILL_CREDIT_WINDOW: 6,

  // ── damage model ──
  DMG_SCALE: 0.6, // global multiplier on weapon, collision and other damage (battle length knob)
  HAZARD_SCALE: 1.0, // the same for arena hazards (flame vents, crushers, floor saws, shock plates, spike walls)
  NAV_FLOOR_HAZ_COST: 1.5, // path cost per cell of floor saws / shock plates (wheels avoid them; lower = cut across more often)
  CRUSH_WHOLE_STROKE: true, // crushers hit bots that arrive during the down-stroke, not only those under it as it starts
  CORE_EXPOSED_BELOW: 0.6, // controller, power and motor can only be hit once hull drops below this fraction
  PERF_FLOOR: 0.4, // performance of a nearly dead component
  CRIT_SHARE: 0.5, // share of leaked damage also applied to a component on that facing
  CRIT_CHANCE_PLATED: 0.35,
  CRIT_CHANCE_BARE: 0.8,
  BARE_HULL_MULT: 1.0,
  // Plate wear per point blocked = clamp(2·(1 − resist)): a plate absorbs plate-HP / (2·(1−r)) of its rated damage
  // type in total, so resistances matter (rubber soaks shocks for a long time, steel barely slows them).
  PLATE_FIT_WEAR: true,
  PLATE_WEAR_MIN: 0.3,
  PLATE_WEAR_MAX: 2,
  REACTIVE_STALL: 0.15, // a reactive tile blast leaves the attacker's spinners at this share of their spin
  REACTIVE_JAM: 2.0, // ... and puts its hammers/flippers on at least this cooldown
  LIFTED_BONUS: 1.4, // extra damage taken while propped up on a wedge or held by a lifter
  TOP_FLIPPED_BONUS: 1.25, // extra damage taken while flipped

  // ── heat ──
  HEAT_CAP: 100,
  BASE_COOL: 5,
  OVERHEAT_DUR: 3,
  HEAT_PER_THERMAL: 0.6, // heat per point of thermal damage that reaches the hull
  COOK_THRESHOLD: 0.7, // above this fraction of heat cap internals take damage
  COOK_DPS: 6,

  // ── statuses ──
  FLIP_TIME: 4.5,
  // unaided self-right takes FLIP_TIME × U(min,max); flipped time counts toward the count-out, so an unprotected
  // bot that lands on its back is out about a third of the time. Counters: srimech, invertible chassis, gyro.
  FLIP_RAND_MIN: 0.6,
  FLIP_RAND_MAX: 2.4,
  FLIP_COUNTS_OUT: true,
  STUN_ENERGY: 0,
  BURN_DPS: 5,

  // ── brain ──
  NAV_CELL: 0.75,
  REPATH: 0.4,
  ARRIVE_DIST: 0.8,
  IMMOBILE_SPEED: 0.25,
  PIT_LOOKAHEAD: 0.45, // seconds of travel the pit guard looks ahead

  // ── sensing ──
  BASE_SENSE: 0, // detailed sensing radius without a sensor
  BLACKOUT_RANGE: 6,

  // ── supply crates ──
  CRATE_RADIUS: 0.9,
  CRATE_REPAIR: 90,
  CRATE_ENERGY: 150,
  CRATE_SHIELD: 80,
  CRATE_OVERCHARGE_DUR: 10,

  // ── sudden death ──
  SD_RAMP: 0.08, // extra dps fraction per second spent outside the ring
  // Overtime: once sudden death starts, every point of damage (weapons, collisions, hazards) is multiplied by
  // 1 + OT_RAMP × seconds since the ring started closing, up to OT_MAX. Viewers see it as "damage climbing".
  OT_RAMP: 0.2,
  OT_MAX: 8,
  // Passivity: a bot that has dealt no damage for PASSIVE_GRACE s takes 1 + PASSIVE_RAMP × extra seconds more
  // damage (up to PASSIVE_MAX) until it lands a hit. Hiding is allowed; hiding for free is not.
  TESLA_FULL_TARGETS: 2, // a coil arcing to more bots than this shares the same total damage equally
  MOD_MIN: 0.5, // entrant stat multipliers (sponsor perks) are clamped to [MOD_MIN, MOD_MAX]
  MOD_MAX: 1.5,
  AIMED_MIN_BOTS: 3, // BattleResult.aimed counts hits while at least this many bots are alive
  OPENING_T: 20, // opening-bell window (s)
  OPENING_POOL: 3, // opening-bell pool points at council openingPool = 1 (off unless the council turns it on)
  WEDGE_CHASSIS_TIER: 0.45, // a wedge-shaped chassis' front lifts bots with clearance above 1 − this
  FIRST_BLOOD: 2, // points for the team credited with the battle's first knockout (× round multiplier)
  STUN_IMMUNE: 2, // after a stun ends the bot cannot be stunned again for this many seconds
  PASSIVE_GRACE: 15,
  PASSIVE_RAMP: 0.08,
  PASSIVE_MAX: 3,
  // Camping: the same clock also runs while a bot stays within CAMP_RADIUS m of one spot with CAMP_MIN_ALIVE+ bots alive.
  CAMP_ON: true,
  CAMP_RADIUS: 2,
  CAMP_MIN_ALIVE: 3,
  // Scoring. Placement points are scaled by min(1, own share of all bot-on-bot damage / PLACE_GATE)
  // ("you bank full placement points only if you did your share of the fighting"); 0 = off.
  PLACE_GATE: 0,
  // Take-out credit split: the finisher gets KILL_FINISHER_SHARE of the kill and bounty points, everyone who damaged
  // the victim shares the rest in proportion to the damage they dealt it.
  KILL_SPLIT: false,
  KILL_FINISHER_SHARE: 0.4,
  SD_NO_RECHARGE: true, // during sudden death repair modules, repair pads and shield regeneration stop
} as const;
