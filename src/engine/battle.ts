// Runs one battle to completion and assembles the result and replay.
import { TEAMS } from '../shared/teams';
import type {
  BattleConfig, BattleResult, BotCondition, Elimination, PactOutcome, Replay, ReplayBot, ReplayPart, TeamBattleStats, TeamId,
} from '../shared/types';
import type { Bot } from './bot';
import { markRammers, truceLedger } from './brain/brain';
import { C } from './constants';
import { scoreBattle } from './scoring';
import { Sim } from './sim';

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

export function runBattleImpl(cfg: BattleConfig): { result: BattleResult; replay: Replay | null } {
  const sim = new Sim(cfg);
  for (const b of sim.bots) markRammers(b);
  const limit = cfg.arena.timeLimit;
  const maxSteps = Math.ceil(limit / C.DT) + 2;
  let steps = 0;
  while (sim.t < limit && sim.aliveBots.length > 1 && steps++ < maxSteps) sim.step();
  sim.flushHits(undefined, true);
  const duration = r2(sim.t);

  // survivors rank by hull fraction, then damage dealt; the fallen rank by how long they lasted
  const survivors = sim.aliveBots.sort((a, b) => b.hullFrac - a.hullFrac || b.stats.damageDealt - a.stats.damageDealt || a.idx - b.idx);
  const fallen = [...sim.elimOrder].reverse().map((i) => sim.bots[i]);
  const order: Bot[] = [...survivors, ...fallen];
  const placements = order.map((b) => b.team);
  const eliminations: Elimination[] = [...sim.elims];
  for (const b of survivors) eliminations.push({ team: b.team, t: duration, cause: 'survived', by: null });

  const n = sim.bots.length;
  const damage = {} as Record<TeamId, Record<TeamId, number>>;
  for (const a of sim.bots) {
    damage[a.team] = {} as Record<TeamId, number>;
    for (const v of sim.bots) if (a !== v) damage[a.team][v.team] = r1(sim.dmg[a.idx][v.idx]);
  }
  const aimed = {} as Record<TeamId, Record<TeamId, number>>;
  for (const a of sim.bots) {
    aimed[a.team] = {} as Record<TeamId, number>;
    for (const v of sim.bots) if (a !== v) aimed[a.team][v.team] = r1(sim.aimed[a.idx][v.idx]);
  }
  const ranks: Partial<Record<TeamId, number>> = {};
  for (const b of sim.bots) if (b.rank > 0) ranks[b.team] = b.rank;
  const firstBlood = sim.firstBlood >= 0 ? sim.bots[sim.firstBlood].team : null;
  const points = scoreBattle(cfg.rules, placements, eliminations, damage, ranks, firstBlood, sim.council,
    Object.fromEntries(sim.bots.map((b) => [b.team, sim.early[b.idx]])) as Partial<Record<TeamId, number>>);
  const distance = {} as Record<TeamId, number>;
  for (const b of sim.bots) distance[b.team] = r1(b.driven);

  const condition = {} as Record<TeamId, BotCondition>;
  const stats = {} as Record<TeamId, TeamBattleStats>;
  for (const b of sim.bots) {
    const c: BotCondition = {};
    for (const ps of b.parts) c[ps.key] = r1(ps.dead && ps.key !== 'hull' ? 0 : ps.hp);
    condition[b.team] = c;
    const s = b.stats;
    const bySource: Record<string, number> = {};
    for (const [k, v] of Object.entries(s.bySource)) if (v >= 0.5) bySource[k] = r1(v);
    stats[b.team] = {
      timeAlive: r2(b.alive ? duration : b.elimT), damageDealt: r1(s.damageDealt), damageTaken: r1(s.damageTaken),
      shotsFired: s.shotsFired, shotsHit: s.shotsHit, distance: r1(s.distance), flips: s.flips, pitKills: s.pitKills,
      ruleTime: s.ruleTime.map(r1), bySource,
      takenByType: { kinetic: r1(s.takenByType.kinetic), pierce: r1(s.takenByType.pierce), thermal: r1(s.takenByType.thermal), electric: r1(s.takenByType.electric) },
      partsLost: s.partsLost,
    };
  }

  const result: BattleResult = {
    id: cfg.id, seed: cfg.seed, duration, placements, eliminations, damage, points, condition, stats,
    pacts: pactOutcomes(sim), highlights: sim.highlights, firstBlood, distance, aimed,
  };
  void n;
  if (!sim.record) return { result, replay: null };

  const replay: Replay = {
    version: 1, id: cfg.id, arena: cfg.arena, bots: sim.bots.map(replayBot), projKinds: sim.projKinds, dt: C.FRAME_DT,
    frames: sim.frames, events: sim.events, result,
    ...(Object.keys(sim.council).length ? { council: sim.council } : {}),
  };
  return { result, replay };
}

function replayBot(b: Bot): ReplayBot {
  const parts: ReplayPart[] = b.parts.map((ps) => {
    const def = ps.def as any;
    const mountFacing = ps.key.startsWith('mount.') ? (ps.key.split('.')[1] as ReplayPart['facing']) : undefined;
    const out: ReplayPart = { slot: ps.key, id: def.id, name: def.name, category: def.category, maxHp: ps.maxHp };
    if (def.kind) out.kind = def.kind;
    if (ps.facing ?? mountFacing) out.facing = ps.facing ?? mountFacing;
    if (def.size) out.size = def.size;
    if (def.category === 'weapon') {
      out.arc = r2(def.arc);
      out.range = def.range;
      out.look = def.proj?.look ?? def.deploy?.kind ?? def.kind;
    }
    return out;
  });
  const info = TEAMS[b.team];
  return {
    team: b.team, name: b.build.name, color: info.color, accent: info.accent, shape: b.d.ch.shape, length: b.d.ch.length, width: b.d.ch.width,
    driveKind: b.d.dr.kind, mass: Math.round(b.mass), maxHull: b.hull.maxHp, maxEnergy: Math.round(b.d.energy), parts,
    weaponSlots: b.weapons.map((w) => w.part.key),
    rules: (b.tactics.rules ?? []).slice(0, b.d.ct.maxRules).map((r, i) => ({ label: r.label ?? `Rule ${i + 1}`, if: r.if })),
    ...(b.modsApplied ? { mods: b.modsApplied } : {}),
  };
}

function pactOutcomes(sim: Sim): PactOutcome[] {
  const out: PactOutcome[] = [];
  const led = sim.bots.map((b) => truceLedger(b));
  for (let i = 0; i < sim.bots.length; i++) {
    for (let j = i + 1; j < sim.bots.length; j++) {
      const A = sim.bots[i];
      const B = sim.bots[j];
      const la = led[i].find((l) => l.team === B.team);
      const lb = led[j].find((l) => l.team === A.team);
      if (la && lb) {
        const strikes = [la.struck ? { by: A.team, t: la.struckT } : null, lb.struck ? { by: B.team, t: lb.struckT } : null]
          .filter((x): x is { by: TeamId; t: number } => !!x).sort((x, y) => x.t - y.t);
        if (strikes.length) out.push({ a: A.team, b: B.team, kind: 'mutual', outcome: 'betrayed', by: strikes[0].by, t: r1(strikes[0].t) });
        else {
          const natural = (l: typeof la) => l.active || l.endedBy === 'natural';
          if (natural(la) && natural(lb)) out.push({ a: A.team, b: B.team, kind: 'mutual', outcome: 'honored' });
          else {
            const ts = [la, lb].filter((l) => !natural(l)).map((l) => l.endedT);
            out.push({ a: A.team, b: B.team, kind: 'mutual', outcome: 'expired', t: r1(Math.min(...ts)) });
          }
        }
      } else if (la || lb) {
        const decl = la ? A : B;
        const other = la ? B : A;
        const l = (la ?? lb)!;
        const taken = l.active || l.endedBy === 'natural' ? sim.dmg[other.idx][decl.idx] : l.takenAtEnd;
        if (taken > Math.max(15, decl.hull.maxHp * 0.06)) out.push({ a: decl.team, b: other.team, kind: 'onesided', outcome: 'exploited', by: other.team, t: l.endedT >= 0 ? r1(l.endedT) : undefined });
        else if (l.endedBy === 'self') out.push({ a: decl.team, b: other.team, kind: 'onesided', outcome: 'expired', t: r1(l.endedT) });
        else out.push({ a: decl.team, b: other.team, kind: 'onesided', outcome: 'honored' });
      }
    }
  }
  return out;
}
