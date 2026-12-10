// Engine invariants: determinism, sane results, validation, truce lapse.
//   npx tsx --test tests/engine.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateArena } from '../src/arena/generator';
import { DEFAULT_RULES, runBattle, validateBuild, validateTactics } from '../src/engine/index';
import { ARCH, ARCHETYPES } from '../src/lab/archetypes';
import { Rng } from '../src/shared/rng';
import { TEAM_IDS } from '../src/shared/types';
import type { BattleConfig, Entrant, Tactics } from '../src/shared/types';

function config(seed: number, ids: string[], record = false, theme = 'colosseum'): BattleConfig {
  const entrants: Entrant[] = ids.map((id, i) => ({ team: TEAM_IDS[i], build: ARCH[id].build, tactics: ARCH[id].tactics, rank: i + 1 }));
  return { id: `t-${seed}`, seed, arena: generateArena({ theme, seed, entrants: ids.length, round: 1 }), entrants, rules: DEFAULT_RULES, record };
}

function pick6(seed: number): string[] {
  return new Rng(seed).shuffle(ARCHETYPES.map((a) => a.id)).slice(0, 6);
}

test('every archetype is a legal build with legal tactics', () => {
  for (const a of ARCHETYPES) {
    assert.deepEqual(validateBuild(a.build), [], `${a.id} build`);
    assert.deepEqual(validateTactics(a.tactics, a.build).errors, [], `${a.id} tactics`);
  }
});

test('same seed gives the same battle, with or without recording', () => {
  for (const seed of [11, 12]) {
    const ids = pick6(seed);
    const a = runBattle(config(seed, ids)).result;
    const b = runBattle(config(seed, ids)).result;
    const c = runBattle(config(seed, ids, true));
    assert.deepEqual(a, b, `seed ${seed} repeat`);
    assert.deepEqual(a, c.result, `seed ${seed} recorded`);
    assert.ok(c.replay && c.replay.frames.length > 10);
  }
});

test('results are well formed across venues and line-ups', () => {
  const themes = ['foundry', 'scrapyard', 'refinery', 'assembly_line', 'power_station', 'colosseum', 'docks', 'warehouse'];
  for (let seed = 21; seed < 29; seed++) {
    const cfg = config(seed, pick6(seed), true, themes[seed % themes.length]);
    const { result, replay } = runBattle(cfg);
    const label = `seed ${seed}`;
    assert.equal(new Set(result.placements).size, 6, label);
    assert.equal(result.eliminations.length, 6, label);
    assert.ok(result.duration > 3 && result.duration <= cfg.arena.timeLimit + 0.1, `${label} duration ${result.duration}`);
    let placement = 0;
    let dmg = 0;
    for (const t of result.placements) {
      const p = result.points[t];
      placement += p.placement;
      dmg += p.damage;
      assert.ok(Number.isFinite(p.total) && p.total >= 0, label);
      assert.ok(Math.abs(p.total - (p.placement + p.kills + p.damage + p.bounty + (p.first ?? 0) + (p.opening ?? 0))) < 0.02, label);
      for (const hp of Object.values(result.condition[t])) assert.ok(Number.isFinite(hp) && hp >= 0, label);
    }
    assert.equal(placement, 23, label);
    assert.ok(dmg <= 10.05, `${label} damage pool ${dmg}`);
    // every frame: finite poses inside the walls
    for (const f of replay!.frames) {
      for (const b of f.b) {
        for (const v of b) assert.ok(Number.isFinite(v), `${label} non-finite frame value at t=${f.t}`);
        assert.ok(b[0] >= -150 && b[0] <= cfg.arena.width * 100 + 150 && b[1] >= -150 && b[1] <= cfg.arena.height * 100 + 150, `${label} bot outside arena at t=${f.t}: ${b[0]},${b[1]}`);
      }
    }
    // kills in the points table match credited eliminations
    for (const t of result.placements) {
      const kills = result.eliminations.filter((e) => e.by === t && e.cause !== 'survived').length;
      assert.ok(Math.abs(result.points[t].kills - kills * DEFAULT_RULES.killPoints) < 0.01, label);
    }
  }
});

test('tactics validation catches mistakes', () => {
  const build = ARCH.rammer.build;
  const bad = (t: Tactics) => validateTactics(t, build).errors.length > 0;
  assert.ok(bad({ rules: [] }));
  assert.ok(bad({ rules: [{ if: 'hull <', do: { move: 'charge' } }] }));
  assert.ok(bad({ rules: [{ if: 'true', do: { move: 'teleport' as never } }] }));
  assert.ok(bad({ rules: [{ if: 'dist(nobody) < 3', do: { move: 'charge' } }] }));
  assert.ok(bad({ rules: [{ if: 'true', do: { move: 'charge', target: 'the_moon' } }] }));
  assert.ok(bad({ rules: [{ if: 'ready(wp_railgun)', do: { move: 'charge' } }] }), 'part not fitted');
  assert.ok(bad({ rules: Array.from({ length: 6 }, () => ({ if: 'true', do: { move: 'charge' as const } })) }), 'hobby radio runs 5 rules');
  assert.ok(!bad({ rules: [{ if: 'hull < 0.5 && dist(nearest) < 4 || m.flag == 1', do: { move: 'retreat', to: 'repair', set: { flag: 1 } } }, { if: 'true', do: { move: 'charge', target: 'team:USA' } }] }));
});

test('a truce between the last two bots lapses and they fight', () => {
  const truce = (other: 'KOR' | 'JPN'): Tactics => ({ rules: [{ if: 'true', do: { move: 'charge', target: 'nearest' } }], truces: [{ with: other }] });
  const cfg = config(31, ['hammer', 'flail']);
  cfg.entrants[0].tactics = truce('JPN');
  cfg.entrants[1].tactics = truce('KOR');
  const { result } = runBattle(cfg);
  assert.equal(result.pacts.length, 1);
  assert.equal(result.pacts[0].kind, 'mutual');
  assert.equal(result.pacts[0].outcome, 'honored');
  assert.ok(result.stats.KOR.damageDealt + result.stats.JPN.damageDealt > 50, 'they fought once only partners remained');
});

test('a truce holds while other enemies are alive', () => {
  const cfg = config(32, ['hammer', 'flail', 'prodder', 'flamer']);
  const withTruce = (t: Tactics, other: 'KOR' | 'JPN'): Tactics => ({ ...t, truces: [{ with: other, retaliate: false }] });
  cfg.entrants[0].tactics = withTruce(cfg.entrants[0].tactics, 'JPN');
  cfg.entrants[1].tactics = withTruce(cfg.entrants[1].tactics, 'KOR');
  const { result, replay } = runBattle({ ...cfg, record: true });
  // no weapon hits between the partners while a third bot was still alive (collisions and area effects excluded)
  const firstTwoLeft = result.eliminations.filter((e) => e.cause !== 'survived' && e.team !== 'KOR' && e.team !== 'JPN').map((e) => e.t).sort((a, b) => a - b)[1] ?? result.duration;
  const direct = replay!.events.filter((e) => e.e === 'hit' && e.t < firstTwoLeft - 0.5
    && ((e.from === 'KOR' && e.to === 'JPN') || (e.from === 'JPN' && e.to === 'KOR'))
    && (e.src === 'Pneumatic hammer' || e.src === 'Chain flail'));
  assert.equal(direct.length, 0, `partners hit each other with weapons: ${JSON.stringify(direct.slice(0, 3))}`);
});

test('replay hit events add up to the damage ledger, burns and other damage over time included', () => {
  for (const [seed, ids, theme] of [[41, ['flamer', 'hammer', 'flail', 'prodder', 'nailer', 'bruiser'], 'foundry'], [42, ['inferno', 'trapper', 'tesla', 'plasma', 'drum', 'flamer'], 'refinery']] as const) {
    const { result, replay } = runBattle(config(seed, [...ids], true, theme));
    const sum: Record<string, number> = {};
    let burn = 0;
    for (const e of replay!.events) {
      if (e.e !== 'hit' || !e.from) continue;
      sum[`${e.from}>${e.to}`] = (sum[`${e.from}>${e.to}`] ?? 0) + e.dmg;
      if (e.src === 'burning') burn += e.dmg;
    }
    assert.ok(burn > 0, `seed ${seed}: the battle has burn damage`);
    for (const [a, row] of Object.entries(result.damage)) {
      for (const [v, d] of Object.entries(row)) {
        const s = sum[`${a}>${v}`] ?? 0;
        assert.ok(Math.abs(s - d) <= Math.max(0.6, d * 0.005), `seed ${seed} ${a}>${v}: events ${s.toFixed(1)} vs ledger ${d}`);
      }
    }
  }
});

test('stat mods: neutral mods change nothing, speed mod scales top speed, out-of-range values are clamped', async () => {
  const { Bot } = await import('../src/engine/bot');
  const { C } = await import('../src/engine/constants');
  const ids = pick6(21);
  const plain = runBattle(config(21, ids)).result;
  const cfg = config(21, ids);
  cfg.entrants[0].mods = { speed: 1, accel: 1, armourHp: 1, hull: 1, energy: 1, hazardDamage: 1, rightTime: 1, weaponCooldown: 1, push: 1 };
  assert.deepEqual(runBattle(cfg).result, plain, 'neutral mods must not change the battle');
  const e = config(21, ids).entrants[0];
  const base = new Bot(0, e);
  const fast = new Bot(0, { ...e, mods: { speed: 1.3, hull: 1.2 } });
  assert.ok(Math.abs(fast.d.topSpeed / base.d.topSpeed - 1.3) < 1e-9);
  assert.ok(Math.abs(fast.hull.maxHp / base.hull.maxHp - 1.2) < 1e-9);
  const wild = new Bot(0, { ...e, mods: { speed: 9, push: 0.01 } });
  assert.equal(wild.mods.speed, C.MOD_MAX);
  assert.equal(wild.mods.push, C.MOD_MIN);
  const modCfg = config(21, ids, true);
  modCfg.entrants[0].mods = { speed: 1.4 };
  const out = runBattle(modCfg);
  assert.deepEqual(out.replay!.bots[0].mods, { speed: 1.4 });
  assert.equal(out.replay!.bots[1].mods, undefined);
  assert.notDeepEqual(out.result, plain, 'a speed mod should change the battle');
});

test('first blood and driven distance', async () => {
  const { C } = await import('../src/engine/constants');
  let seen = 0;
  for (const seed of [31, 32, 33, 34]) {
    const { result } = runBattle(config(seed, pick6(seed)));
    const first = [...result.eliminations].filter((e) => e.cause !== 'survived' && e.by && e.by !== e.team).sort((a, b) => a.t - b.t)[0];
    assert.equal(result.firstBlood ?? null, first?.by ?? null, `seed ${seed} first blood`);
    for (const t of result.placements) {
      const p = result.points[t];
      assert.equal(p.first, t === first?.by ? C.FIRST_BLOOD * DEFAULT_RULES.multiplier : 0);
      assert.ok(Math.abs(p.total - (p.placement + p.kills + p.damage + p.bounty + (p.first ?? 0) + (p.opening ?? 0))) < 0.021);
      const d = result.distance![t];
      assert.ok(d >= 0 && d <= result.stats[t].distance + 0.1, `seed ${seed} ${t} distance ${d} vs ${result.stats[t].distance}`);
    }
    assert.ok(result.placements.some((t) => result.distance![t] > 1), 'somebody drove');
    if (first) { seen++; assert.ok(result.highlights.some((h) => h.text === `${first.by} draws first blood`)); }
  }
  assert.ok(seen > 0);
});

test('council overrides apply to one battle only, are clamped and recorded', () => {
  const ids = pick6(41);
  const plain = runBattle(config(41, ids)).result;
  const cfg = config(41, ids, true, 'foundry');
  cfg.council = { hazardScale: 9, suddenDeathStart: 45, firstBlood: 4, passiveGrace: 10 };
  const out = runBattle(cfg);
  assert.deepEqual(out.replay!.council, { hazardScale: 2, suddenDeathStart: 45, firstBlood: 4, passiveGrace: 10 });
  const fb = out.result.firstBlood;
  if (fb) assert.equal(out.result.points[fb].first, 4 * DEFAULT_RULES.multiplier);
  assert.notDeepEqual(out.result, runBattle(config(41, ids, false, 'foundry')).result);
  assert.deepEqual(runBattle(config(41, ids)).result, plain, 'no leak into the next battle');
  assert.equal(runBattle(config(41, ids, true)).replay!.council, undefined);
});

test('aimed damage counts only hits on the selected target while 3+ bots are alive', () => {
  let less = 0;
  for (const seed of [51, 52, 53]) {
    const ids = seed === 51 ? ['gridshock', 'hammer', 'prodder', 'flamer', 'trapper', 'drum'] : pick6(seed);
    const { result } = runBattle(config(seed, ids));
    assert.ok(result.aimed);
    for (const a of result.placements) for (const v of result.placements) {
      if (a === v) continue;
      const am = result.aimed![a][v];
      assert.ok(am >= 0 && am <= result.damage[a][v] + 0.11, `seed ${seed} ${a}>${v} aimed ${am} > damage ${result.damage[a][v]}`);
      if (am < result.damage[a][v] - 1) less++;
    }
  }
  assert.ok(less > 0, 'area damage and late hits should leave aimed below the full ledger somewhere');
});

test('council motions: assist split and opening-bell pool', () => {
  const ids = pick6(61);
  const plain = runBattle(config(61, ids)).result;
  const cfg = config(61, ids);
  cfg.council = { assistSplit: 1, openingPool: 1 };
  const r = runBattle(cfg).result;
  let open = 0;
  let kills = 0;
  let plainKills = 0;
  for (const t of r.placements) {
    open += r.points[t].opening ?? 0;
    kills += r.points[t].kills;
    plainKills += plain.points[t].kills;
    assert.equal(plain.points[t].opening, 0);
  }
  assert.ok(Math.abs(open - 3 * DEFAULT_RULES.multiplier) < 0.05, `opening pool ${open}`);
  assert.ok(Math.abs(kills - plainKills) < 0.05, 'assist split moves knockout points, it does not create them');
  assert.deepEqual(r.placements, plain.placements, 'scoring motions do not change the fight');
});
