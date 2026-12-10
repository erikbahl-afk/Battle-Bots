// Season layer tests: npx tsx --test tests/season.test.ts
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CATALOG } from '../src/data/catalog';
import { makeConfig } from '../src/season/config';
import { settleDeal } from '../src/season/deals';
import type { HitLite } from '../src/season/deals';
import { checkPit, checkWorkshop } from '../src/season/decisions';
import { buildShow } from '../src/season/io';
import { scriptedDecide } from '../src/season/managers/scripted';
import { owners, resolveAuctions, rollStock } from '../src/season/market';
import { resolveAgent, runSeason, runSystem } from '../src/season/phases';
import { newState } from '../src/season/state';
import { Rng } from '../src/shared/rng';
import type { SeasonState } from '../src/season/state';
import { TEAM_IDS } from '../src/shared/types';
import type { BattleResult, DealRecord, Replay, TeamId } from '../src/shared/types';

const short = () => makeConfig({ rounds: 2, battlesPerRound: 2 });

function runShort(seed: number, replays: Record<string, Replay> | null = null): SeasonState {
  const st = newState(`t${seed}`, seed, short(), 'scripted');
  st.replays = !!replays;
  runSeason(st, scriptedDecide, { onReplay: (k, r) => { if (replays) replays[k] = r; } });
  return st;
}

test('a short scripted season completes and produces every scene type', () => {
  const replays: Record<string, Replay> = {};
  const st = runShort(5, replays);
  assert.equal(st.cursor.phase, 'done');
  const types = new Set(st.scenes.map((s) => s.type));
  for (const t of ['season_intro', 'round_intro', 'workshop', 'battle_intro', 'pit', 'diplomacy', 'battle', 'battle_results', 'round_results', 'season_finale']) assert.ok(types.has(t as never), `missing scene ${t}`);
  assert.equal(st.scenes.filter((s) => s.type === 'battle').length, 4);
  assert.equal(Object.keys(replays).length, 4);
  // The show references only replays that exist and part ids that are known and described.
  const show = buildShow(st);
  for (const sc of show.scenes) if (sc.type === 'battle') assert.ok(replays[sc.replay.replace('replays/', '').replace('.json', '')], `replay ${sc.replay} missing`);
  for (const id of Object.keys(show.parts)) assert.ok(CATALOG[id], `unknown part ${id}`);
  for (const sc of show.scenes) {
    if (sc.type === 'pit') for (const c of sc.cards) for (const v of Object.values(c.build.mounts).flat()) if (v) assert.ok(show.parts[v], `part ${v} not in show.parts`);
    if (sc.type === 'workshop') for (const c of sc.cards) for (const id of Object.keys(c.inventory)) assert.ok(show.parts[id], `part ${id} not in show.parts`);
  }
});

test('same seed gives an identical season; a different seed does not', () => {
  const a = JSON.stringify(runShort(9));
  const b = JSON.stringify(runShort(9));
  const c = JSON.stringify(runShort(10));
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('money is conserved: funds = start + workshop deltas + payouts; deals net to zero', () => {
  for (const seed of [3, 4, 21]) {
    const st = runShort(seed);
    const start = st.config.economy.startFunds;
    let dealSum = 0;
    for (const t of TEAM_IDS) {
      let f = start;
      for (const sc of st.scenes) {
        if (sc.type === 'workshop') { const c = sc.cards.find((x) => x.team === t)!; assert.equal(c.fundsBefore, Math.round(f)); f += c.fundsAfter - c.fundsBefore; }
        if (sc.type === 'round_results') f += sc.payouts[t].total;
      }
      assert.ok(Math.abs(f - st.teams[t].funds) < 1.5, `${t} seed ${seed}: expected ${f}, has ${st.teams[t].funds}`);
      const L = st.teams[t].ledger;
      const viaLedger = start - L.parts - L.upgrades + L.sales + L.income + L.deals - L.upkeep + L.loans - L.repaid;
      assert.ok(Math.abs(viaLedger - st.teams[t].funds) < 1e-6, `${t} ledger mismatch`);
      assert.equal(st.teams[t].reserved, 0, 'escrow released at season end');
      dealSum += L.deals;
    }
    const fines = st.dealLog.reduce((a, d) => a + (d.fine ?? 0), 0);
    assert.equal(dealSum + fines, 0, 'deals create or destroy credits (pact fines are the only sink)');
    for (const d of st.dealLog) if (d.transfer) assert.notEqual(d.transfer.from, d.transfer.to);
  }
});

test('auctions: highest bid wins, ties go to the lower-ranked team, one unit per team per round', () => {
  const rank: Record<string, number> = { KOR: 1, JPN: 2, GER: 3, USA: 4, FRA: 5, BRA: 6 };
  // one lot, one unit
  let w = resolveAuctions([{ units: 1 }], [{ team: 'KOR', lot: 0, bid: 500, pref: 0 }, { team: 'JPN', lot: 0, bid: 520, pref: 0 }], rank);
  assert.deepEqual(w.map((x) => x.team), ['JPN']);
  // tie → lower-ranked (higher rank number) wins
  w = resolveAuctions([{ units: 1 }], [{ team: 'KOR', lot: 0, bid: 500, pref: 0 }, { team: 'BRA', lot: 0, bid: 500, pref: 0 }], rank);
  assert.deepEqual(w.map((x) => x.team), ['BRA']);
  // two units
  w = resolveAuctions([{ units: 2 }], [{ team: 'KOR', lot: 0, bid: 400, pref: 0 }, { team: 'BRA', lot: 0, bid: 450, pref: 0 }, { team: 'GER', lot: 0, bid: 300, pref: 0 }], rank);
  assert.deepEqual(w.map((x) => x.team).sort(), ['BRA', 'KOR']);
  // KOR tops both lots: keeps the first in its own list (lot 1), lot 0 passes to the next bidder (USA)
  w = resolveAuctions([{ units: 1 }, { units: 1 }], [
    { team: 'KOR', lot: 1, bid: 700, pref: 0 }, { team: 'KOR', lot: 0, bid: 900, pref: 1 },
    { team: 'USA', lot: 0, bid: 600, pref: 0 }, { team: 'GER', lot: 1, bid: 650, pref: 0 },
  ], rank);
  const won = Object.fromEntries(w.map((x) => [x.team, x.lot]));
  assert.deepEqual(won, { KOR: 1, USA: 0 });
  assert.equal(w.filter((x) => x.team === 'KOR').length, 1);
});

// ───────────── deals on synthetic results ─────────────

function fakeResult(over: Partial<BattleResult> = {}): BattleResult {
  const zero = () => Object.fromEntries(TEAM_IDS.map((t) => [t, 0])) as Record<TeamId, number>;
  const damage = Object.fromEntries(TEAM_IDS.map((t) => [t, zero()])) as Record<TeamId, Record<TeamId, number>>;
  return {
    id: 'X', seed: 1, duration: 100, placements: ['KOR', 'JPN', 'GER', 'USA', 'FRA', 'BRA'],
    eliminations: [
      { team: 'BRA', t: 10, cause: 'ko', by: 'GER' }, { team: 'FRA', t: 20, cause: 'ko', by: 'USA' },
      { team: 'USA', t: 30, cause: 'pit', by: 'JPN' }, { team: 'GER', t: 40, cause: 'ko', by: 'KOR' },
      { team: 'JPN', t: 100, cause: 'survived', by: null }, { team: 'KOR', t: 100, cause: 'survived', by: null },
    ],
    damage, points: {} as never, condition: {} as never, stats: {} as never, pacts: [], highlights: [], ...over,
  };
}
const opts = { tolerance: 30, minBots: 3 };
const deal = (from: TeamId, to: TeamId, offer: DealRecord['offer']): DealRecord => ({ id: 'd', from, to, offer, status: 'accepted' });

test('deal: spare is paid when the recipient holds off while 3+ bots remain, refunded otherwise', () => {
  const res = fakeResult();
  res.damage.JPN.KOR = 200;
  // GER is eliminated at t=40, leaving JPN and KOR: hits after 40 s do not count.
  const late: HitLite[] = [{ t: 50, from: 'JPN', to: 'KOR', dmg: 200 }];
  let out = settleDeal(deal('KOR', 'JPN', { kind: 'payment', amount: 100, condition: { type: 'spare' } }), res, late, opts);
  assert.equal(out.outcome, 'paid');
  assert.deepEqual(out.transfer, { from: 'KOR', to: 'JPN', amount: 100 });
  const early: HitLite[] = [{ t: 15, from: 'JPN', to: 'KOR', dmg: 20 }, { t: 25, from: 'JPN', to: 'KOR', dmg: 20 }, { t: 50, from: 'JPN', to: 'KOR', dmg: 160 }];
  out = settleDeal(deal('KOR', 'JPN', { kind: 'payment', amount: 100, condition: { type: 'spare' } }), res, early, opts);
  assert.equal(out.outcome, 'refunded');
  assert.equal(out.transfer, null);
  // a stray hit under the tolerance is fine
  res.damage.JPN.KOR = 12;
  out = settleDeal(deal('KOR', 'JPN', { kind: 'payment', amount: 100, condition: { type: 'spare' } }), res, [{ t: 5, from: 'JPN', to: 'KOR', dmg: 12 }], opts);
  assert.equal(out.outcome, 'paid');
});

test('deal: damage and kill contracts', () => {
  const res = fakeResult();
  res.damage.GER.BRA = 160;
  assert.equal(settleDeal(deal('USA', 'GER', { kind: 'payment', amount: 80, condition: { type: 'damage', target: 'BRA', min: 150 } }), res, [], opts).outcome, 'paid');
  assert.equal(settleDeal(deal('USA', 'GER', { kind: 'payment', amount: 80, condition: { type: 'damage', target: 'BRA', min: 161 } }), res, [], opts).outcome, 'refunded');
  assert.equal(settleDeal(deal('BRA', 'JPN', { kind: 'payment', amount: 80, condition: { type: 'kill', target: 'USA' } }), res, [], opts).outcome, 'paid');
  assert.equal(settleDeal(deal('BRA', 'KOR', { kind: 'payment', amount: 80, condition: { type: 'kill', target: 'USA' } }), res, [], opts).outcome, 'refunded');
  assert.equal(settleDeal(deal('BRA', 'KOR', { kind: 'payment', amount: 80, condition: { type: 'kill', target: 'JPN' } }), res, [], opts).outcome, 'refunded', 'survivor cannot be killed');
});

test('deal: pacts are honoured, or the first to pass the tolerance forfeits its bond', () => {
  const res = fakeResult();
  let out = settleDeal(deal('KOR', 'JPN', { kind: 'pact', amount: 150 }), res, [{ t: 60, from: 'JPN', to: 'KOR', dmg: 300 }], opts);
  assert.equal(out.outcome, 'honored');
  assert.equal(out.transfer, null);
  const hits: HitLite[] = [
    { t: 12, from: 'KOR', to: 'JPN', dmg: 20 }, { t: 14, from: 'JPN', to: 'KOR', dmg: 25 },
    { t: 16, from: 'JPN', to: 'KOR', dmg: 10 }, // JPN passes 30 at 16 s
    { t: 18, from: 'KOR', to: 'JPN', dmg: 40 }, // KOR retaliates (free)
  ];
  res.damage.KOR.JPN = 60;
  res.damage.JPN.KOR = 35;
  out = settleDeal(deal('KOR', 'JPN', { kind: 'pact', amount: 150 }), res, hits, opts);
  assert.equal(out.outcome, 'broken');
  assert.equal(out.brokenBy, 'JPN');
  assert.deepEqual(out.transfer, { from: 'JPN', to: 'KOR', amount: 150 });
});

// ───────────── validation ─────────────

function workshopState(): SeasonState {
  const st = newState('v', 2, short(), 'scripted');
  runSystem(st);
  assert.equal(st.cursor.phase, 'workshop');
  return st;
}

test('validation: unaffordable orders are dropped with a warning; tier-3 parts need a bid', () => {
  const st = workshopState();
  const chk = checkWorkshop(st, 'USA', { buy: [{ part: 'ch_brawler', qty: 4 }, { part: 'ch_bastion', qty: 4 }, { part: 'not_a_part' }], sell: [], upgrades: [] });
  assert.ok(chk.ok);
  assert.ok(chk.warnings.some((w) => w.includes('cannot afford')), chk.warnings.join('\n'));
  assert.ok(chk.warnings.some((w) => w.includes('unknown part')));
  const lot = st.round.lots[0];
  const c2 = checkWorkshop(st, 'USA', { buy: [{ part: lot.part }], sell: [], upgrades: [] });
  assert.ok(c2.warnings.some((w) => w.includes('auction')));
  assert.equal(c2.plan!.bids.length, 0);
  const c3 = checkWorkshop(st, 'USA', { buy: [{ part: lot.part, bid: lot.reserve }], sell: [], upgrades: [] });
  assert.equal(c3.plan!.bids.length, 1);
  assert.ok(!checkWorkshop(st, 'USA', 'nonsense').ok);
});

test('validation: illegal builds are errors; long messages are truncated', () => {
  const st = workshopState();
  const decisions: Partial<Record<TeamId, unknown>> = {};
  for (const t of TEAM_IDS) decisions[t] = scriptedDecide(st, t);
  resolveAgent(st, decisions);
  runSystem(st);
  assert.equal(st.cursor.phase, 'pit');
  const good = scriptedDecide(st, 'USA') as { build: Record<string, unknown> };
  assert.ok(checkPit(st, 'USA', good).ok);
  const notOwned = checkPit(st, 'USA', { ...good, build: { ...good.build, chassis: 'ch_juggernaut' } });
  assert.ok(!notOwned.ok);
  assert.ok(notOwned.errors.some((e) => e.includes('not owned')));
  const bad = checkPit(st, 'USA', { ...good, build: { ...good.build, mounts: { front: ['wp_bar', 'wp_bar', 'wp_bar'] } } });
  assert.ok(!bad.ok);
  const msg = checkPit(st, 'USA', { ...good, message: { to: 'GER', text: 'one two three four five six seven eight nine ten eleven twelve' } });
  assert.ok(msg.ok);
  assert.equal(msg.decision.message!.text.split(' ').length, 10);
  assert.ok(msg.warnings.some((w) => w.includes('truncated')));
  const rich = checkPit(st, 'USA', { ...good, message: { to: 'GER', text: 'pay', deal: { kind: 'payment', amount: 99999, condition: { type: 'spare' } } } });
  assert.equal(rich.decision.message!.deal, null);
  assert.ok(!checkPit(st, 'USA', { statement: 'no build' }).ok);
});

// ───────────── external loop ─────────────

test('external loop: completes from decision files, and --force falls back for missing ones', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'iron-summit-'));
  process.env.IRON_SUMMIT_SEASONS = dir;
  const io = await import('../src/season/io');
  assert.equal(io.seasonsRoot(), dir);
  const ext = await import('../src/season/external');
  const st = newState('ext', 4, short(), 'external');
  let out = ext.stepSeason(st, false);
  assert.equal(out.phase, 'R1-workshop');
  assert.equal(out.waiting.length, 6);
  // Step without decisions: nothing advances.
  out = ext.stepSeason(st, false);
  assert.equal(out.phase, 'R1-workshop');
  let guard = 0;
  let forced = false;
  while (!out.done && guard++ < 50) {
    for (const t of TEAM_IDS) {
      if (t === 'BRA' && st.cursor.phase === 'pit' && !forced) continue; // leave one out → force
      const p = join(dir, 'ext', 'decisions', `${out.phase}-${t}.json`);
      writeFileSync(p, JSON.stringify(scriptedDecide(st, t)));
    }
    assert.ok(existsSync(join(dir, 'ext', 'briefings', `${out.phase}-USA.md`)));
    const before = out.phase;
    out = ext.stepSeason(st, false);
    if (out.phase === before && out.waiting.length) {
      assert.deepEqual(out.waiting.map((w) => w.team), ['BRA']);
      out = ext.stepSeason(st, true);
      assert.deepEqual(out.fallbacks, ['BRA']);
      forced = true;
    }
  }
  assert.ok(out.done);
  assert.ok(forced);
  assert.equal(st.cursor.phase, 'done');
  // An invalid decision file is reported, not accepted.
  const brief = readFileSync(join(dir, 'ext', 'briefings', 'R1B1-diplomacy-USA.md'), 'utf8');
  assert.ok(brief.includes('### Tactics') && brief.includes('Decision schema'));
});

test('external loop: invalid decisions are listed with their errors', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'iron-summit-'));
  process.env.IRON_SUMMIT_SEASONS = dir;
  const ext = await import('../src/season/external');
  const io = await import('../src/season/io');
  void io;
  const st = newState('inv', 6, short(), 'external');
  let out = ext.stepSeason(st, false);
  const base = join(process.env.IRON_SUMMIT_SEASONS!, 'inv', 'decisions');
  void base;
  for (const t of TEAM_IDS) writeFileSync(join(dirOf(out.waiting, t)), JSON.stringify(scriptedDecide(st, t)));
  out = ext.stepSeason(st, false);
  assert.equal(out.phase, 'R1B1-pit');
  for (const t of TEAM_IDS) writeFileSync(dirOf(out.waiting, t), JSON.stringify(t === 'JPN' ? { build: { name: 'x' } } : scriptedDecide(st, t)));
  out = ext.stepSeason(st, false);
  assert.equal(out.phase, 'R1B1-pit');
  assert.deepEqual(out.invalid.map((x) => x.team), ['JPN']);
  assert.ok(out.invalid[0].errors.length > 0);
});

function dirOf(waiting: { team: TeamId; decision: string }[], t: TeamId): string {
  const w = waiting.find((x) => x.team === t)!;
  return join(process.cwd(), w.decision);
}

test('sim lab: tactics and variants are practised and the best one is used', () => {
  const st = newState('lab', 8, short(), 'scripted');
  st.replays = false;
  const step = () => { const d: Partial<Record<TeamId, unknown>> = {}; for (const t of TEAM_IDS) d[t] = scriptedDecide(st, t); resolveAgent(st, d); runSystem(st); };
  runSystem(st);
  step(); // workshop
  st.teams.USA.basecamp.sim_lab = 3;
  step(); // pit
  assert.equal(st.cursor.phase, 'diplomacy');
  const base = scriptedDecide(st, 'USA') as { tactics: { name?: string; rules: unknown[] } };
  const v1 = { name: 'Turtle', rules: [{ if: 'true', do: { move: 'evade' }, label: 'Hide' }] };
  const v2 = { name: 'Brawl', rules: [{ if: 'true', do: { move: 'charge', target: 'nearest' }, label: 'Go' }] };
  const d: Partial<Record<TeamId, unknown>> = {};
  for (const t of TEAM_IDS) d[t] = t === 'USA' ? { ...base, variants: [v1, v2] } : scriptedDecide(st, t);
  const rep = resolveAgent(st, d);
  assert.ok(!rep.find((r) => r.team === 'USA')!.fallback);
  const lab = st.teams.USA.simLab!;
  assert.equal(lab.results.length, 3);
  assert.equal(lab.sims, st.config.simLab.sims[3]);
  const chosen = lab.results.find((r) => r.chosen)!;
  assert.equal(st.teams.USA.tactics!.name ?? 'Plan 1', chosen.name);
  assert.ok(lab.results.every((r) => r.avgPoints <= chosen.avgPoints));
});

test('limited production: a tier-3 part owned by maxOwners teams is not listed; lots never exceed places left', () => {
  const st = newState('mo', 5, makeConfig({ rounds: 2, battlesPerRound: 2, auction: { maxOwners: 2 } }), 'scripted');
  const t3 = Object.values(CATALOG).filter((p) => p.tier === 3).map((p) => p.id);
  // Half of the tier-3 parts are owned by two teams, the other half by one.
  t3.forEach((id, i) => {
    st.teams.KOR.inventory[id] = 1;
    if (i % 2 === 0) st.teams.JPN.inventory[id] = 1;
  });
  for (let k = 0; k < 20; k++) {
    rollStock(st, new Rng(1000 + k));
    for (const lot of st.round.lots) {
      const have = owners(st, lot.part).length;
      assert.ok(have < 2, `${lot.part} listed although ${have} teams own it`);
      assert.ok(lot.units <= 2 - have, `${lot.part}: ${lot.units} units for ${2 - have} places`);
    }
  }
});
