// Weapon behaviour per kind. Direct weapons only ever engage hostile bots (truce partners are safe);
// area effects (blasts, EMP, zones) hit everyone.
import { Vec2, WeldJoint } from 'planck';
import { Bot, perfOf, wrapAngle } from './bot';
import type { WeaponState } from './bot';
import { C } from './constants';
import { Sim, scaleDmg } from './sim';

const TAU = Math.PI * 2;

function edgeDist(b: Bot, w: WeaponState): number {
  return w.facing === 'left' || w.facing === 'right' ? b.halfW : b.halfL;
}

function mountWorld(b: Bot, w: WeaponState) {
  const c = Math.cos(b.angle);
  const s = Math.sin(b.angle);
  return { x: b.x + w.lx * c - w.ly * s, y: b.y + w.lx * s + w.ly * c };
}

function valid(sim: Sim, b: Bot, w: WeaponState, o: Bot, melee: boolean, arc: number, needLos: boolean): boolean {
  if (!sim.hostile(b, o) || !sim.canTarget(b, o)) return false;
  if (melee && o.z > C.AIRBORNE_CLEAR) return false;
  const dx = o.x - b.x;
  const dy = o.y - b.y;
  const dist = Math.hypot(dx, dy);
  const reach = melee ? edgeDist(b, w) + w.def.range + o.radius : w.def.range + o.radius * 0.5;
  if (dist > reach) return false;
  if (arc < TAU - 0.01) {
    const off = Math.abs(wrapAngle(Math.atan2(dy, dx) - (b.angle + w.dir)));
    const allow = arc / 2 + Math.atan2(o.radius * (melee ? 0.9 : 0.3), Math.max(dist, 0.1));
    if (off > allow) return false;
  }
  if (needLos && !sim.los(b, o)) return false;
  return true;
}

function pick(sim: Sim, b: Bot, w: WeaponState, melee: boolean, arc: number, needLos: boolean): Bot | null {
  const fire = b.intent.fire;
  if (fire === 'none') return null;
  const tg = b.intent.target >= 0 ? sim.bots[b.intent.target] : null;
  if (tg && valid(sim, b, w, tg, melee, arc, needLos)) return tg;
  if (fire === 'target') return null;
  let best: Bot | null = null;
  let bd = Infinity;
  for (const o of sim.bots) {
    if (o === b || !o.alive) continue;
    const d = sim.dist(b, o);
    if (d < bd && valid(sim, b, w, o, melee, arc, needLos)) { bd = d; best = o; }
  }
  return best;
}

function spend(b: Bot, amount: number): boolean {
  if (amount <= 0) return true;
  if (b.energy < amount) return false;
  b.energy -= amount;
  return true;
}

function fireEvent(sim: Sim, b: Bot, w: WeaponState, ang: number) {
  const last = (w as any).lastFireEv ?? -9;
  if (sim.t - last < 0.3) return;
  (w as any).lastFireEv = sim.t;
  const m = mountWorld(b, w);
  sim.ev({ t: sim.rt, e: 'fire', team: b.team, slot: w.part.key, kind: w.def.kind, x: r2(m.x), y: r2(m.y), angle: r2(ang) });
}

/** Custom trigger from tactics.modules if present, else the supplied default. */
function trigger(b: Bot, partId: string, dflt: () => boolean): boolean {
  const t = (b as any).trig as Map<string, boolean> | undefined;
  if (t && t.has(partId)) return !!t.get(partId);
  return dflt();
}

function nearestHostileDist(sim: Sim, b: Bot): number {
  let d = Infinity;
  for (const o of sim.bots) if (sim.hostile(b, o)) d = Math.min(d, sim.dist(b, o));
  return d;
}

export function releaseHolds(sim: Sim, b: Bot) {
  for (const o of sim.bots) {
    for (const w of o.weapons) {
      const involved = o === b || w.holding === b.idx || w.tether === b.idx;
      if (!involved) continue;
      if (w.holding >= 0 && (o === b ? true : w.holding === b.idx)) release(sim, o, w);
      if (w.tether >= 0 && (o === b || w.tether === b.idx)) { w.tether = -1; w.tetherT = 0; }
    }
  }
}

function release(sim: Sim, b: Bot, w: WeaponState) {
  const j = (w as any).joint;
  if (j) { try { sim.world.destroyJoint(j); } catch { /* body already gone */ } (w as any).joint = null; }
  w.holding = -1;
  w.holdT = 0;
  w.firing = false;
  w.cooldown = w.def.cooldown ?? 5;
}

export function updateWeapons(sim: Sim, b: Bot, dt: number) {
  const online = b.weaponsOnline && b.z <= C.AIRBORNE_CLEAR;
  const rate = sim.glob.overdrive > 0 ? 1.4 : 1;
  const fire = b.intent.fire;
  for (const w of b.weapons) {
    const def = w.def;
    if (w.part.dead) { w.firing = false; w.spin = 0; if (w.holding >= 0) release(sim, b, w); w.tether = -1; continue; }
    const perf = perfOf(w.part);
    if (w.cooldown > 0) w.cooldown -= (dt * rate) / b.mods.weaponCooldown;
    const ready = online && w.cooldown <= 0 && w.ammo > 0 && fire !== 'none';

    switch (def.kind) {
      case 'ram': case 'wedge': break;

      case 'spinner': {
        const sp = def.spin!;
        const powered = online && fire !== 'none' && spend(b, sp.idle * dt * (w.spin >= 1 ? 0.5 : 1));
        if (powered) w.spin = Math.min(1, w.spin + (dt / sp.up) * perf * rate);
        else w.spin = Math.max(0, w.spin - dt / (sp.up * 1.5));
        for (const [k, v] of w.hitCd) if (v > 0) w.hitCd.set(k, v - dt);
        w.firing = w.spin > 0.05;
        if (!online || w.spin < 0.25) break;
        for (const o of sim.bots) {
          if (o === b || !o.alive || (w.hitCd.get(o.idx) ?? 0) > 0) continue;
          if (!valid(sim, b, w, o, true, def.arc, false)) continue;
          const e = w.spin * w.spin;
          const dx = o.x - b.x;
          const dy = o.y - b.y;
          const d = Math.hypot(dx, dy) || 1;
          const px = b.x + (dx / d) * (d - o.radius * 0.6);
          const py = b.y + (dy / d) * (d - o.radius * 0.6);
          sim.damage(o, scaleDmg(def.dmg ?? {}, e * perf), { from: b.idx, facing: o.facingOf(b.x, b.y), src: def.name, melee: true, burst: true, ap: def.ap, x: px, y: py });
          const kb = (def.knockback ?? 0) * w.spin;
          sim.push(o, dx, dy, kb, b.idx);
          sim.push(b, -dx, -dy, kb * sp.recoil, -1);
          if (def.launch) sim.launch(o, def.launch.vz * w.spin, def.launch.flip * w.spin, b.idx);
          w.spin *= sp.retain;
          w.hitCd.set(o.idx, 0.45);
          b.stats.shotsFired++;
          b.stats.shotsHit++;
          fireEvent(sim, b, w, Math.atan2(dy, dx));
          break;
        }
        break;
      }

      case 'hammer': case 'flipper': {
        if (!ready) break;
        const tg = pick(sim, b, w, true, def.arc, false);
        if (!tg || !spend(b, def.energy ?? 0)) break;
        strike(sim, b, w, tg, perf);
        break;
      }

      case 'tesla': {
        if (def.cooldown) {
          if (!ready) break;
          const tg = pick(sim, b, w, true, def.arc, false);
          if (!tg || !spend(b, def.energy ?? 0)) break;
          strike(sim, b, w, tg, perf);
          break;
        }
        w.firing = false;
        if (!online || fire === 'none') break;
        const first = pick(sim, b, w, false, def.arc, true);
        if (!first || !spend(b, (def.energy ?? 0) * dt)) break;
        w.firing = true;
        w.aim = wrapAngle(Math.atan2(first.y - b.y, first.x - b.x) - b.angle);
        // the coil arcs to every hostile in reach at once: a crowd-control weapon. Full damage on up to
        // TESLA_FULL_TARGETS bots; beyond that the same total is shared equally across the crowd.
        const arcs = sim.bots.filter((tg) => tg === first || (tg !== b && tg.alive && valid(sim, b, w, tg, false, def.arc, true)));
        const share = Math.min(1, C.TESLA_FULL_TARGETS / arcs.length);
        if (share < 1 && !w.splitNoted) { w.splitNoted = true; sim.note(`${b.team}'s tesla arc splits across ${arcs.length} bots: each takes less`); }
        for (const tg of arcs) {
          sim.damage(tg, scaleDmg(def.dmg ?? {}, dt * perf * share), { from: b.idx, facing: tg.facingOf(b.x, b.y), src: def.name, x: tg.x, y: tg.y });
          if (def.drain) tg.energy = Math.max(0, tg.energy - def.drain * dt * (tg.mod('hardener') ? tg.mod('hardener')!.def.p.drainCut : 1));
          for (const s of def.statuses ?? []) if (sim.rng.chance((s.power ?? 1) * dt)) sim.applyStatus(tg, s.kind, s.dur, 1, b.idx);
          if (sim.record && sim.step_ % 3 === 0) {
            const m = mountWorld(b, w);
            sim.ev({ t: sim.rt, e: 'beam', team: b.team, slot: w.part.key, x1: r2(m.x), y1: r2(m.y), x2: r2(tg.x), y2: r2(tg.y), kind: 'arc' });
          }
        }
        break;
      }

      case 'saw': {
        w.firing = false;
        if (!online || fire === 'none') break;
        const tg = pick(sim, b, w, true, def.arc, false);
        if (!tg || !spend(b, (def.energy ?? 0) * dt)) break;
        w.firing = true;
        b.heat += (def.heat ?? 0) * dt;
        sim.damage(tg, scaleDmg(def.dmg ?? {}, dt * perf), { from: b.idx, facing: tg.facingOf(b.x, b.y), src: def.name, melee: true, ap: def.ap, shred: def.shred, x: (b.x + tg.x) / 2, y: (b.y + tg.y) / 2 });
        break;
      }

      case 'flamer': {
        w.firing = false;
        if (!online || fire === 'none' || w.ammo <= 0) break;
        const first = pick(sim, b, w, false, def.arc, true);
        if (!first) break;
        w.firing = true;
        w.ammo -= dt;
        b.heat += (def.heat ?? 0) * dt;
        for (const o of sim.bots) {
          if (o === b || !o.alive || !valid(sim, b, w, o, false, def.arc, true)) continue;
          const fall = 1 - 0.4 * Math.min(1, sim.dist(b, o) / def.range);
          sim.damage(o, scaleDmg(def.dmg ?? {}, dt * fall * perf), { from: b.idx, facing: o.facingOf(b.x, b.y), src: def.name, heat: (def.heatDmg ?? 0) * dt * fall, x: o.x, y: o.y });
          sim.applyStatus(o, 'burn', 1.5, 1, b.idx);
        }
        if (sim.step_ % 12 === 0) {
          const a = b.angle + w.dir;
          sim.ignite(b.x + Math.cos(a) * def.range * 0.6, b.y + Math.sin(a) * def.range * 0.6, def.range * 0.4, b.idx);
          fireEvent(sim, b, w, a);
        }
        break;
      }

      case 'gun': case 'harpoon': {
        if (def.kind === 'harpoon' && w.tether >= 0) { tetherUpdate(sim, b, w, dt); break; }
        const ps = def.proj!;
        const arc = def.turret ? def.turret.traverse : def.arc;
        const tg = online ? pick(sim, b, w, false, arc, !ps.lob) : null;
        if (!tg) { w.aim += wrapAngle(w.dir - w.aim) * Math.min(1, dt * 2); break; }
        const m = mountWorld(b, w);
        const obs = sim.observe(b, tg);
        const dist = Math.hypot(obs.x - m.x, obs.y - m.y);
        const tof = dist / ps.speed;
        const px = obs.x + obs.vx * tof;
        const py = obs.y + obs.vy * tof;
        const rel = wrapAngle(Math.atan2(py - m.y, px - m.x) - b.angle);
        const slew = def.turret ? def.turret.slew : 6;
        const dA = wrapAngle(rel - w.aim);
        w.aim = wrapAngle(w.aim + Math.max(-slew * dt, Math.min(slew * dt, dA)));
        if (Math.abs(wrapAngle(w.aim - w.dir)) > arc / 2) w.aim = wrapAngle(w.dir + Math.sign(wrapAngle(w.aim - w.dir)) * (arc / 2));
        const aligned = Math.abs(wrapAngle(w.aim - rel)) < 0.07 + (ps.radius ? 0.1 : 0) + (ps.homing ? 0.5 : 0);
        if (!ready || !aligned || !spend(b, def.energy ?? 0)) break;
        const err = b.d.ct.aim * (2 - perfOf(b.controller)) * (1 + 2 * b.power_('jam')) + (ps.spread ?? 0);
        const n = ps.pellets ?? 1;
        for (let i = 0; i < n; i++) {
          const ang = b.angle + w.aim + sim.rng.gauss() * err;
          const scatter = ps.lob ? dist * err * 0.6 : 0;
          sim.spawnProj(b, w, m.x, m.y, ang, tg, px + sim.rng.gauss() * scatter, py + sim.rng.gauss() * scatter);
        }
        w.ammo--;
        w.cooldown = def.cooldown ?? 1;
        b.heat += def.heat ?? 0;
        b.stats.shotsFired += n;
        if (b.cloaked) { const cl = b.mod('cloak'); if (cl) sim.setModule(b, cl, false); }
        fireEvent(sim, b, w, b.angle + w.aim);
        break;
      }

      case 'beam': {
        w.firing = false;
        const arc = def.turret ? def.turret.traverse : def.arc;
        const tg = online && fire !== 'none' ? pick(sim, b, w, false, arc, true) : null;
        if (!tg) { w.aim += wrapAngle(w.dir - w.aim) * Math.min(1, dt * 2); break; }
        const m = mountWorld(b, w);
        const obs = sim.observe(b, tg);
        const rel = wrapAngle(Math.atan2(obs.y - m.y, obs.x - m.x) - b.angle);
        const slew = def.turret ? def.turret.slew : 6;
        w.aim = wrapAngle(w.aim + Math.max(-slew * dt, Math.min(slew * dt, wrapAngle(rel - w.aim))));
        const off = Math.abs(wrapAngle(w.aim - rel));
        if (off > 0.12 || !spend(b, (def.energy ?? 0) * dt)) break;
        w.firing = true;
        b.heat += (def.heat ?? 0) * dt;
        // the beam lands only if the lagged aim is still on the real target
        const trueRel = wrapAngle(Math.atan2(tg.y - m.y, tg.x - m.x) - b.angle);
        const d = Math.hypot(tg.x - m.x, tg.y - m.y);
        const onTarget = Math.abs(wrapAngle(w.aim - trueRel)) < Math.atan2(tg.radius, Math.max(d, 0.5)) + 0.03;
        const a = b.angle + w.aim;
        const len = onTarget ? d : def.range;
        if (onTarget) {
          sim.damage(tg, scaleDmg(def.dmg ?? {}, dt * perf), { from: b.idx, facing: tg.facingOf(m.x, m.y), src: def.name, ap: def.ap, projectile: true, heat: (def.heatDmg ?? 0) * dt, x: tg.x, y: tg.y });
        }
        if (sim.record && sim.step_ % 3 === 0) {
          sim.ev({ t: sim.rt, e: 'beam', team: b.team, slot: w.part.key, x1: r2(m.x), y1: r2(m.y), x2: r2(m.x + Math.cos(a) * len), y2: r2(m.y + Math.sin(a) * len), kind: 'laser' });
        }
        if (b.cloaked) { const cl = b.mod('cloak'); if (cl) sim.setModule(b, cl, false); }
        break;
      }

      case 'deployer': {
        if (!ready) break;
        const spec = def.deploy!;
        const a = b.angle + w.dir;
        const m = mountWorld(b, w);
        const x = m.x + Math.cos(a) * 0.9;
        const y = m.y + Math.sin(a) * 0.9;
        const crowded = sim.zones.some((z) => z.owner === b.idx && z.spec.kind === spec.kind && Math.hypot(z.x - x, z.y - y) < spec.radius * 1.3);
        if (crowded) break;
        const dflt = spec.kind === 'smoke'
          ? () => b.dmgSince(sim.t - 2) > 20 || (b.hullFrac < 0.5 && nearestHostileDist(sim, b) < 10)
          : () => nearestHostileDist(sim, b) < 9 && b.speed > 1;
        if (!trigger(b, def.id, dflt)) break;
        sim.addZone(spec, x, y, b.idx);
        w.ammo--;
        w.cooldown = def.cooldown ?? 4;
        b.stats.shotsFired++;
        fireEvent(sim, b, w, a);
        break;
      }

      case 'emp': {
        if (!ready || b.energy < (def.energy ?? 0)) break;
        const radius = def.pulse ?? def.range;
        const dflt = () => {
          let foes = 0;
          let friends = 0;
          for (const o of sim.bots) {
            if (o === b || !o.alive || sim.dist(b, o) > radius * 0.85) continue;
            if (sim.hostile(b, o)) foes++; else friends++;
          }
          return foes >= 1 && friends === 0;
        };
        if (!trigger(b, def.id, dflt)) break;
        spend(b, def.energy ?? 0);
        w.cooldown = def.cooldown ?? 10;
        b.stats.shotsFired++;
        sim.ev({ t: sim.rt, e: 'boom', x: r2(b.x), y: r2(b.y), r: radius, kind: 'emp' });
        for (const o of sim.bots) {
          if (o === b || !o.alive || sim.dist(b, o) > radius + o.radius * 0.5) continue;
          for (const mm of o.modules) if (mm.def.kind === 'shield') { mm.pool = 0; mm.delay = mm.def.p.delay * 1.5; }
          o.tempShield = 0;
          sim.damage(o, scaleDmg(def.dmg ?? {}, perf), { from: b.idx, facing: o.facingOf(b.x, b.y), src: def.name, burst: true, x: o.x, y: o.y });
          for (const s of def.statuses ?? []) sim.applyStatus(o, s.kind, s.dur, s.power ?? 1, b.idx);
          if (def.drain) o.energy = Math.max(0, o.energy - def.drain * (o.mod('hardener') ? o.mod('hardener')!.def.p.drainCut : 1));
          b.stats.shotsHit++;
        }
        break;
      }

      case 'clamp': {
        if (w.holding >= 0) {
          const v = sim.bots[w.holding];
          w.holdT -= dt;
          const lift = def.clamp!.lift;
          if (!v.alive || !b.canAct || w.holdT <= 0 || !spend(b, (def.energy ?? 0) * dt)) { release(sim, b, w); break; }
          w.firing = true;
          sim.applyStatus(v, lift ? 'lifted' : 'slow', 0.25, lift ? 1 : 0.85, b.idx);
          v.lastPushBy = b.idx;
          v.lastPushT = sim.t;
          if (def.dmg) sim.damage(v, scaleDmg(def.dmg, dt * perf), { from: b.idx, facing: v.facingOf(b.x, b.y), src: def.name, melee: true, ap: def.ap, x: (b.x + v.x) / 2, y: (b.y + v.y) / 2 });
          if (lift) {
            for (const h of sim.arena.hazards) {
              if (h.kind !== 'pit' && h.kind !== 'flame_vent' && h.kind !== 'crusher') continue;
              if (Sim.inShape(h.shape, v.x, v.y)) { release(sim, b, w); break; }
            }
          }
          break;
        }
        w.firing = false;
        if (!ready) break;
        const tg = pick(sim, b, w, true, def.arc, false);
        if (!tg || tg.anchored) break;
        const anchor = new Vec2((b.x + tg.x) / 2, (b.y + tg.y) / 2);
        const j = sim.world.createJoint(new WeldJoint({ frequencyHz: 6, dampingRatio: 0.8 }, b.body, tg.body, anchor));
        (w as any).joint = j;
        w.holding = tg.idx;
        w.holdT = def.clamp!.hold;
        b.stats.shotsFired++;
        b.stats.shotsHit++;
        fireEvent(sim, b, w, Math.atan2(tg.y - b.y, tg.x - b.x));
        sim.note(`${b.team} grabs ${tg.team}`);
        break;
      }
    }
  }
}

function strike(sim: Sim, b: Bot, w: WeaponState, tg: Bot, perf: number) {
  const def = w.def;
  if (w.ammo !== Infinity) w.ammo--;
  w.cooldown = def.cooldown ?? 1;
  b.stats.shotsFired++;
  b.stats.shotsHit++;
  const dx = tg.x - b.x;
  const dy = tg.y - b.y;
  const facing = def.topAttack ? 'top' : tg.facingOf(b.x, b.y);
  if (def.dmg) sim.damage(tg, scaleDmg(def.dmg, perf), { from: b.idx, facing, src: def.name, melee: true, burst: true, ap: def.ap, x: tg.x - dx * 0.3, y: tg.y - dy * 0.3 });
  if (def.knockback) sim.push(tg, dx, dy, def.knockback, b.idx);
  for (const s of def.statuses ?? []) sim.applyStatus(tg, s.kind, s.dur, s.power ?? 1, b.idx);
  if (def.drain) tg.energy = Math.max(0, tg.energy - def.drain * (tg.mod('hardener') ? tg.mod('hardener')!.def.p.drainCut : 1));
  if (def.launch) sim.launch(tg, def.launch.vz, def.launch.flip, b.idx);
  fireEvent(sim, b, w, Math.atan2(dy, dx));
}

function tetherUpdate(sim: Sim, b: Bot, w: WeaponState, dt: number) {
  const v = sim.bots[w.tether];
  const te = w.def.tether!;
  w.tetherT -= dt;
  if (!v.alive || w.tetherT <= 0 || !b.alive) { w.tether = -1; w.cooldown = w.def.cooldown ?? 8; w.firing = false; return; }
  w.firing = true;
  w.tetherLen = Math.max(b.radius + v.radius + 0.3, w.tetherLen - te.reel * dt);
  const dx = v.x - b.x;
  const dy = v.y - b.y;
  const d = Math.hypot(dx, dy) || 1;
  if (d > w.tetherLen) {
    const f = Math.min(7000, (d - w.tetherLen) * 5000);
    const fx = (dx / d) * f;
    const fy = (dy / d) * f;
    if (!v.anchored) v.body.applyForceToCenter(new Vec2(-fx, -fy), true);
    if (!b.anchored) b.body.applyForceToCenter(new Vec2(fx, fy), true);
    v.lastPushBy = b.idx;
    v.lastPushT = sim.t;
  }
  if (sim.record && sim.step_ % 3 === 0) {
    sim.ev({ t: sim.rt, e: 'beam', team: b.team, slot: w.part.key, x1: r2(b.x), y1: r2(b.y), x2: r2(v.x), y2: r2(v.y), kind: 'tether' });
  }
}

function r2(n: number) { return Math.round(n * 100) / 100; }
