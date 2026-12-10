// Builds seasons/_fixture: 2 rounds × 2 battles of REAL engine battles (archetype bots, generated arenas)
// wrapped in fabricated season scenes that exercise every Scene type and optional field of the Show contract.
//   npx tsx viewer/fixtures/make-fixture.ts            (writes seasons/_fixture/show.json + replays/)
// The season data (deals, statements, funds, auctions) is invented; the battles, results and replays are real.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VENUES, generateArena } from '../../src/arena/generator';
import { CATALOG } from '../../src/data/catalog';
import { DEFAULT_RULES, buildStats, runBattle, slotList, validateBuild, validateTactics } from '../../src/engine/index';
import { ARCH } from '../../src/lab/archetypes';
import { TEAM_LIST } from '../../src/shared/teams';
import { TEAM_IDS } from '../../src/shared/types';
import type {
  AuctionLot, BattleResult, BotBuild, BotCondition, DealRecord, DiploMessage, DiploReaction, Entrant, MarketNote, PitCard, PlanCard,
  Replay, RoundPayout, Scene, Show, StandingRow, Tactics, TeamId, VenueTheme, WorkshopCard,
} from '../../src/shared/types';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, '../../seasons/_fixture');
const ROUNDS = 2;
const BATTLES = 2;
const START_FUNDS = 1200;

const venue = (key: string): VenueTheme => {
  const v = VENUES.find((x) => x.key === key);
  if (!v) throw new Error(`no venue ${key}`);
  return v;
};
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const r1 = (n: number) => Math.round(n * 10) / 10;
const partName = (id: string | null | undefined) => (id ? CATALOG[id]?.name ?? id : '—');

// ───────── who fields what ─────────
interface TeamPlan { arch: string; name: string; tweak?: (b: BotBuild) => void; b2?: (b: BotBuild) => void }
const PLANS: Record<number, Record<TeamId, TeamPlan>> = {
  1: {
    KOR: { arch: 'flail', name: 'Haetae' },
    JPN: { arch: 'nailer', name: 'Hachi' },
    GER: { arch: 'hammer', name: 'Der Richter', b2: (b) => { b.armor.rear = 'ar_foam'; } },
    USA: { arch: 'flamer', name: 'Liberty Grill' },
    FRA: { arch: 'prodder', name: 'La Fourchette' },
    BRA: { arch: 'saw', name: 'Serra Brava' },
  },
  2: {
    KOR: { arch: 'disc', name: 'Haetae II' },
    JPN: { arch: 'nailer', name: 'Hachi Kai', tweak: (b) => { b.armor.front = 'ar_steel'; b.controller = 'ct_club'; } },
    GER: { arch: 'hammer', name: 'Der Richter', tweak: (b) => { b.armor.rear = 'ar_foam'; b.armor.left = 'ar_faraday'; } },
    USA: { arch: 'laser', name: 'Liberty Beam' },
    FRA: { arch: 'tesla', name: 'La Foudre' },
    BRA: { arch: 'drum', name: 'Serra Tambor' },
  },
};

function buildFor(round: number, team: TeamId, battle: number): { build: BotBuild; tactics: Tactics } {
  const p = PLANS[round][team];
  const a = ARCH[p.arch];
  if (!a) throw new Error(`unknown archetype ${p.arch}`);
  const base = clone(a.build);
  base.name = p.name;
  let build = base;
  for (const f of [p.tweak, battle === 2 ? p.b2 : undefined]) {
    if (!f) continue;
    const t = clone(build);
    f(t);
    if (validateBuild(t).length === 0) build = t;
    else console.warn(`  (${team} R${round}: tweak rejected: ${validateBuild(t).join('; ')})`);
  }
  const errs = [...validateBuild(build), ...validateTactics(a.tactics, build).errors];
  if (errs.length) throw new Error(`${team} ${p.arch}: ${errs.join('; ')}`);
  return { build, tactics: clone(a.tactics) };
}

/** Human diff between two builds, slot by slot (the season layer writes these strings in PitCard.changes). */
function diffBuilds(prev: BotBuild | undefined, next: BotBuild): string[] {
  if (!prev) return ['New bot'];
  if (prev.chassis !== next.chassis) return [`New chassis: ${partName(next.chassis)}`, ...diffParts(prev, next).filter((s) => !s.includes('(hull)'))];
  return diffParts(prev, next);
}
function diffParts(prev: BotBuild, next: BotBuild): string[] {
  const a = new Map(slotList(prev).map((s) => [s.key, s.partId]));
  const b = new Map(slotList(next).map((s) => [s.key, s.partId]));
  const out: string[] = [];
  const where = (k: string) => k.replace(/^armor\./, '').replace(/^mount\.(\w+)\.\d+$/, '$1').replace(/^bay\.\d+$/, 'bay');
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(k), y = b.get(k);
    if (x === y) continue;
    if (x) out.push(`− ${partName(x)} (${where(k)})`);
    if (y) out.push(`+ ${partName(y)} (${where(k)})`);
  }
  return out;
}

function fractions(build: BotBuild, cond?: BotCondition): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of slotList(build)) out[s.key] = r1(Math.max(0, Math.min(1, (cond?.[s.key] ?? s.def.hp) / s.def.hp)) * 100) / 100;
  return out;
}

function planCard(team: TeamId, t: Tactics): PlanCard {
  const move = (d: Tactics['rules'][number]['do']) =>
    [d.move, d.target ? `→ ${d.target}` : '', d.to ? `to ${d.to}` : '', d.range ? `@ ${d.range} m` : '', d.side ? `(${d.side})` : ''].filter(Boolean).join(' ');
  return { team, tacticsName: t.name ?? 'Plan', rules: t.rules.map((r, i) => ({ label: r.label ?? `Rule ${i + 1}`, if: r.if, move: move(r.do) })), truces: (t.truces ?? []).map((x) => x.with) };
}

// ───────── fabricated season flavour ─────────
const STATEMENTS: Record<TeamId, string[]> = {
  KOR: ['A cheap flail and fast feet. We learn first, spend later.', 'The flail taught us reach matters. Haetae II carries a disc that ends arguments.'],
  JPN: ['Precision over power. Hachi will never be where you swing.', 'Same bee, harder shell. We kept what worked and fixed what broke.'],
  GER: ['Steel on top, steel in front. Der Richter hears every case.', 'Our rear was a door left open. It is closed now.'],
  USA: ['Fire sells tickets. Liberty Grill brings the barbecue.', 'Flames ran hot and short. Light travels further — meet Liberty Beam.'],
  FRA: ['Stun first, ask questions never. La Fourchette prods with élan.', 'The prod was polite. La Foudre is not.'],
  BRA: ['Fast, sharp, behind you. Serra Brava cuts where armour is thin.', 'We traded the saw for a drum. More bounce, more samba.'],
};
const PIT_LINES: Record<TeamId, string> = {
  KOR: 'Pit crew patched the drive first: movement is life.', JPN: 'Fresh nails, same plan.', GER: 'Rear plate bolted on. No more cheap shots.',
  USA: 'Burner cleaned and refuelled.', FRA: 'Prongs sharpened, capacitor topped up.', BRA: 'New blade, same bad intentions.',
};
const BASECAMP: Show['basecamp'] = {
  pit_crew: { name: 'Pit crew', desc: '+40 repair points per battle per level' },
  scouting: { name: 'Scouting desk', desc: 'See rival builds before the pit' },
  machine_shop: { name: 'Machine shop', desc: '10% off shop prices per level' },
};

// ───────── run ─────────
async function main() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(path.join(OUT, 'replays'), { recursive: true });

  const teams = TEAM_LIST;
  const scenes: Scene[] = [];
  const usedParts = new Set<string>();
  const funds: Record<TeamId, number> = Object.fromEntries(TEAM_IDS.map((t) => [t, START_FUNDS])) as Record<TeamId, number>;
  const score: Record<TeamId, number> = Object.fromEntries(TEAM_IDS.map((t) => [t, 0])) as Record<TeamId, number>;
  const wins: Record<TeamId, number> = Object.fromEntries(TEAM_IDS.map((t) => [t, 0])) as Record<TeamId, number>;
  const kills: Record<TeamId, number> = Object.fromEntries(TEAM_IDS.map((t) => [t, 0])) as Record<TeamId, number>;
  const history: Record<TeamId, number[]> = Object.fromEntries(TEAM_IDS.map((t) => [t, []])) as unknown as Record<TeamId, number[]>;
  const inventory: Record<TeamId, Record<string, number>> = Object.fromEntries(TEAM_IDS.map((t) => [t, {}])) as Record<TeamId, Record<string, number>>;
  const basecamp: Record<TeamId, Record<string, number>> = Object.fromEntries(TEAM_IDS.map((t) => [t, { pit_crew: 0, scouting: 0, machine_shop: 0 }])) as unknown as Record<TeamId, Record<string, number>>;
  const lastBuild: Partial<Record<TeamId, BotBuild>> = {};
  const seasonAwards: { title: string; team: TeamId; text: string }[] = [];
  let bestDamage = { team: 'KOR' as TeamId, dmg: 0, where: '' };

  const standings = (): StandingRow[] => {
    const rows = TEAM_IDS.map((t) => ({ team: t, rank: 0, score: r1(score[t]), funds: Math.round(funds[t]), wins: wins[t], kills: kills[t], history: [...history[t]] }));
    rows.sort((a, b) => b.score - a.score || b.wins - a.wins || a.team.localeCompare(b.team));
    rows.forEach((r, i) => (r.rank = i + 1));
    return rows;
  };

  scenes.push({
    type: 'season_intro',
    title: 'Iron Summit — Fixture Season',
    blurb: 'Six nations, six AI team principals, one arena circuit. Every round they shop, build, scheme and fight. This fixture season replays real engine battles inside an invented season.',
    teams,
    rules: [
      'Free-for-all: six bots enter, placement points 10 / 6 / 4 / 2 / 1 / 0.',
      '2 points per knockout, a 10-point damage pool split by damage dealt, bounties on the leaders.',
      'One ≤10-word message per battle, optionally with an escrowed deal: a payment or a bonded pact.',
      'Repairs are free; pit points limit how much can be fixed between battles.',
      'Round 2 points count ×1.5.',
    ],
  });

  const venues: Record<number, VenueTheme> = { 1: venue('refinery'), 2: venue('power_station') };
  const roundScores: Record<TeamId, number>[] = [];

  for (let round = 1; round <= ROUNDS; round++) {
    const v = venues[round];
    const multiplier = round === 1 ? 1 : 1.5;
    const before = standings();
    const picker = before[before.length - 1].team;
    const challenge = round === 1
      ? { title: 'Pyro prize', desc: 'Most thermal damage dealt this round', bonus: 100 }
      : { title: 'Giant killer', desc: 'Knock out the standings leader', bonus: 150 };
    const market: MarketNote[] = round === 1
      ? [{ id: 'wp_flamer', name: partName('wp_flamer'), oldPrice: CATALOG.wp_flamer?.cost ?? 100, newPrice: Math.round((CATALOG.wp_flamer?.cost ?? 100) * 0.9), reason: 'Sponsor discount' }]
      : [
        { id: 'wp_hammer', name: partName('wp_hammer'), oldPrice: CATALOG.wp_hammer?.cost ?? 100, newPrice: Math.round((CATALOG.wp_hammer?.cost ?? 100) * 1.2), reason: 'Demand after round 1' },
        { id: 'ar_steel', name: partName('ar_steel'), oldPrice: CATALOG.ar_steel?.cost ?? 50, newPrice: Math.round((CATALOG.ar_steel?.cost ?? 50) * 1.1), reason: 'Everyone wants a top plate' },
        { id: 'wp_laser', name: partName('wp_laser'), oldPrice: CATALOG.wp_laser?.cost ?? 200, newPrice: Math.round((CATALOG.wp_laser?.cost ?? 200) * 0.85), reason: 'Overstock' },
      ];
    scenes.push(round === 1
      ? { type: 'round_intro', round, rounds: ROUNDS, venue: v, multiplier, market, standings: before, news: ['The circuit opens at the Refinery: pits, flame vents and oil.', 'All six teams start with 1,200 credits.'], challenge }
      : { type: 'round_intro', round, rounds: ROUNDS, venue: null, venueOptions: [venue('power_station'), venue('assembly_line'), venue('colosseum')], venuePicker: picker, multiplier, market, standings: before, news: [`${picker} finished last and picks the next venue.`, 'Prices move: hammers up 20% after round 1.'], challenge });

    // ── workshop ──
    const lots: AuctionLot[] = round === 1
      ? [
        { part: 'wp_railgun', name: partName('wp_railgun'), units: 2, reserve: 350, bids: [{ team: 'USA', bid: 410, won: true }, { team: 'KOR', bid: 380, won: true }, { team: 'GER', bid: 360, won: false }] },
        { part: 'wp_plasma', name: partName('wp_plasma'), units: 1, reserve: 300, showcase: true, bids: [{ team: 'BRA', bid: 520, won: true }, { team: 'FRA', bid: 495, won: false }, { team: 'JPN', bid: 310, won: false }] },
      ]
      : [
        { part: 'wp_shell', name: partName('wp_shell'), units: 1, reserve: 400, showcase: true, bids: [{ team: 'GER', bid: 450, won: false }, { team: 'KOR', bid: 470, won: true }] },
        { part: 'ar_composite', name: partName('ar_composite'), units: 2, reserve: 250, bids: [] },
      ];
    const cards: WorkshopCard[] = [];
    for (const t of TEAM_IDS) {
      const { build } = buildFor(round, t, 1);
      const fundsBefore = funds[t];
      const inv = inventory[t];
      const need: Record<string, number> = {};
      for (const s of slotList(build)) need[s.partId] = (need[s.partId] ?? 0) + 1;
      const sold: WorkshopCard['sold'] = [];
      if (round === 2) {
        for (const [id, n] of Object.entries(inv)) {
          const spare = n - (need[id] ?? 0);
          if (spare > 0 && CATALOG[id]?.category !== 'chassis') {
            const price = Math.round((CATALOG[id]?.cost ?? 0) * 0.5);
            for (let k = 0; k < spare; k++) sold.push({ id, name: partName(id), price });
            inv[id] = n - spare;
            if (!inv[id]) delete inv[id];
          }
        }
      }
      const bought: WorkshopCard['bought'] = [];
      let first = true;
      for (const [id, n] of Object.entries(need)) {
        const have = inv[id] ?? 0;
        for (let k = have; k < n; k++) {
          const list = CATALOG[id]?.cost ?? 0;
          const via = t === 'JPN' && first && round === 1 ? 'offer' : 'shop';
          bought.push({ id, name: partName(id), price: via === 'offer' ? Math.round(list * 0.8) : list, via });
          first = false;
          inv[id] = (inv[id] ?? 0) + 1;
        }
      }
      for (const lot of lots) for (const b of lot.bids) if (b.team === t && b.won) { bought.push({ id: lot.part, name: lot.name, price: b.bid, via: 'auction' }); inv[lot.part] = (inv[lot.part] ?? 0) + 1; }
      const upgrades: WorkshopCard['upgrades'] = [];
      if ((round === 1 && (t === 'GER' || t === 'FRA')) || (round === 2 && t === 'KOR')) {
        basecamp[t].pit_crew += 1;
        upgrades.push({ id: 'pit_crew', name: 'Pit crew', level: basecamp[t].pit_crew, price: 150 });
      }
      if (round === 2 && t === 'USA') { basecamp[t].scouting += 1; upgrades.push({ id: 'scouting', name: 'Scouting desk', level: 1, price: 120 }); }
      const spent = bought.reduce((s, b) => s + b.price, 0) + upgrades.reduce((s, u) => s + u.price, 0) - sold.reduce((s, x) => s + x.price, 0);
      funds[t] = Math.max(0, fundsBefore - spent);
      for (const id of Object.keys(inv)) usedParts.add(id);
      cards.push({
        team: t, fundsBefore, fundsAfter: funds[t], bought, sold, upgrades, inventory: { ...inv }, basecamp: { ...basecamp[t] },
        ...(lastBuild[t] ? { build: clone(lastBuild[t]!) } : {}), statement: STATEMENTS[t][round - 1],
      });
    }
    for (const lot of lots) usedParts.add(lot.part);
    scenes.push(round === 1
      ? { type: 'workshop', round, cards, auctions: lots, venue: v }
      : { type: 'workshop', round, cards, auctions: lots, venue: v, venuePickedBy: picker });

    // ── battles ──
    const condition: Partial<Record<TeamId, BotCondition>> = {};
    const roundPts: Record<TeamId, number> = Object.fromEntries(TEAM_IDS.map((t) => [t, 0])) as Record<TeamId, number>;
    const roundDeals: Record<TeamId, number> = Object.fromEntries(TEAM_IDS.map((t) => [t, 0])) as Record<TeamId, number>;
    let thermal: Record<TeamId, number> = Object.fromEntries(TEAM_IDS.map((t) => [t, 0])) as Record<TeamId, number>;
    let leaderKilledBy: TeamId | null = null;

    for (let battle = 1; battle <= BATTLES; battle++) {
      const id = `R${round}B${battle}`;
      const ranks = standings();
      const fielded = Object.fromEntries(TEAM_IDS.map((t) => [t, buildFor(round, t, battle)])) as Record<TeamId, { build: BotBuild; tactics: Tactics }>;

      // Diplomacy script per battle (deals of every kind and every outcome across the season).
      const script = diplomacyScript(round, battle);
      for (const pact of script.truces) {
        const tt = fielded[pact.team].tactics;
        tt.truces = [...(tt.truces ?? []), { with: pact.with, ...(pact.until ? { until: pact.until } : {}) }];
      }

      // Pit: repairs between battles of a round.
      const pitCards: PitCard[] = [];
      const entrants: Entrant[] = [];
      for (const t of TEAM_IDS) {
        const { build, tactics } = fielded[t];
        const prevCond = condition[t];
        const beforeF = fractions(build, prevCond);
        const avail = 100 + 40 * basecamp[t].pit_crew;
        let left = avail;
        const repairs: PitCard['repairs'] = [];
        const cond: BotCondition = {};
        const slots = slotList(build);
        for (const s of slots) cond[s.key] = prevCond?.[s.key] ?? s.def.hp;
        // fix the most damaged parts first (destroyed parts come back too: rebuilt from spares)
        for (const s of [...slots].sort((a, b) => cond[a.key] / a.def.hp - cond[b.key] / b.def.hp)) {
          const miss = s.def.hp - cond[s.key];
          if (miss <= 0.5 || left <= 0) continue;
          const pts = Math.min(miss, left);
          cond[s.key] += pts;
          left -= pts;
          repairs.push({ slot: s.key, name: s.def.name, points: Math.round(pts) });
        }
        const afterF = fractions(build, cond);
        const prevB = battle === 1 ? lastBuild[t] : buildFor(round, t, battle - 1).build;
        const swaps: PitCard['swaps'] = [];
        if (battle === 2) for (const ch of diffSwaps(prevB, build)) swaps.push(ch);
        pitCards.push({
          team: t, build, stats: buildStats(build), changes: diffBuilds(prevB, build), before: beforeF, after: afterF, repairs, swaps,
          pitPoints: { available: avail, spent: Math.round(avail - left) }, statement: battle === 1 ? STATEMENTS[t][round - 1] : PIT_LINES[t],
        });
        for (const s of slots) usedParts.add(s.partId);
        entrants.push({ team: t, build, tactics, condition: prevCond ? cond : undefined, rank: ranks.find((r) => r.team === t)!.rank });
      }

      const arenaSeed = 1000 * round + 17 * battle + 5;
      const arena = generateArena({ theme: v.key, seed: arenaSeed, entrants: entrants.length, round });
      scenes.push({ type: 'battle_intro', round, battle, arena, lineup: entrants.map((e) => ({ team: e.team, bot: e.build.name, health: pitCards.find((p) => p.team === e.team)!.after.hull ?? 1 })) });
      scenes.push({ type: 'pit', round, battle, cards: pitCards });

      // Run the battle; for the scripted betrayal, search seeds until the engine actually produces it.
      let out: { result: BattleResult; replay: Replay } | null = null;
      for (let k = 0; k < 40; k++) {
        const seed = arenaSeed * 7 + k;
        const o = runBattle({ id, seed, arena, entrants, rules: { ...DEFAULT_RULES, multiplier }, record: true });
        if (!o.replay) throw new Error('no replay');
        out = { result: o.result, replay: o.replay };
        if (!script.needBetrayal || o.result.pacts.some((p) => p.outcome === 'betrayed' && p.by === script.needBetrayal)) break;
        if (k === 39) console.warn(`  ${id}: no betrayal found after 40 seeds`);
      }
      const { result, replay } = out!;
      writeFileSync(path.join(OUT, 'replays', `${id}.json`), JSON.stringify(replay));

      // Deals: status for the diplomacy scene, settled copies for the results scene.
      const settled: DealRecord[] = script.deals.map((d) => settle(d, result));
      const pending: DealRecord[] = script.deals.map((d) => ({ id: d.id, from: d.from, to: d.to, offer: d.offer, status: d.status }));
      for (const d of settled) if (d.transfer) { roundDeals[d.transfer.from] -= d.transfer.amount; roundDeals[d.transfer.to] += d.transfer.amount; }
      scenes.push({ type: 'diplomacy', round, battle, messages: script.messages, deals: pending, reactions: script.reactions, plans: TEAM_IDS.map((t) => planCard(t, fielded[t].tactics)) });
      scenes.push({ type: 'battle', round, battle, title: `${arena.name}`, replay: `replays/${id}.json` });

      // Season bookkeeping.
      for (const t of TEAM_IDS) {
        const p = result.points[t].total;
        score[t] += p; roundPts[t] += p; history[t].push(r1(score[t]));
      }
      for (const t of TEAM_IDS) for (const [src, dmg] of Object.entries(result.stats[t].bySource)) if (/flam|fire|burn|inferno|laser/i.test(src)) thermal[t] += dmg;
      wins[result.placements[0]] += 1;
      for (const e of result.eliminations) if (e.by && e.cause !== 'survived') {
        kills[e.by] += 1;
        if (e.team === ranks[0].team && round === 2) leaderKilledBy ??= e.by;
      }
      for (const t of TEAM_IDS) condition[t] = result.condition[t];
      const top = [...TEAM_IDS].sort((a, b) => result.stats[b].damageDealt - result.stats[a].damageDealt)[0];
      if (result.stats[top].damageDealt > bestDamage.dmg) bestDamage = { team: top, dmg: result.stats[top].damageDealt, where: id };
      const tank = [...TEAM_IDS].sort((a, b) => result.stats[b].damageTaken - result.stats[a].damageTaken)[0];
      const killer = [...TEAM_IDS].sort((a, b) => result.points[b].kills - result.points[a].kills)[0];
      const awards = [
        { title: 'Wrecking ball', team: top, text: `${Math.round(result.stats[top].damageDealt)} damage dealt` },
        { title: 'Iron hide', team: tank, text: `soaked ${Math.round(result.stats[tank].damageTaken)} damage` },
        ...(result.points[killer].kills > 0 ? [{ title: 'Finisher', team: killer, text: `${Math.round(result.points[killer].kills / (DEFAULT_RULES.killPoints * multiplier))} knockout(s)` }] : []),
      ];
      scenes.push({
        type: 'battle_results', round, battle, result, awards, deals: settled, standings: standings(),
        commentary: result.highlights.slice(0, 6).map((h) => `${Math.floor(h.t / 60)}:${String(Math.floor(h.t % 60)).padStart(2, '0')} — ${h.text}`),
      });
      console.log(`${id}: ${arena.name} — ${result.duration}s — winner ${result.placements[0]} — pacts ${JSON.stringify(result.pacts)}`);
    }

    for (const t of TEAM_IDS) lastBuild[t] = buildFor(round, t, BATTLES).build;
    // Round results: payouts.
    const order = [...TEAM_IDS].sort((a, b) => roundPts[b] - roundPts[a]);
    const prizes = [300, 220, 160, 120, 90, 70];
    const chWinner: TeamId | null = round === 1 ? [...TEAM_IDS].sort((a, b) => thermal[b] - thermal[a])[0] : leaderKilledBy;
    const payouts = {} as Record<TeamId, RoundPayout>;
    for (const t of TEAM_IDS) {
      const prize = prizes[order.indexOf(t)];
      const stipend = 150;
      const bonus = chWinner === t ? challenge.bonus : 0;
      const upkeep = round === 2 ? Math.round(buildStats(lastBuild[t]!).cost * 0.05) : 0;
      const deals = roundDeals[t];
      const total = prize + stipend + bonus - upkeep;
      funds[t] += total; // deal money moved at settlement already
      funds[t] += deals;
      payouts[t] = { prize, stipend, bonus, upkeep, deals, total: total + deals };
    }
    roundScores.push(roundPts);
    scenes.push({ type: 'round_results', round, scores: Object.fromEntries(TEAM_IDS.map((t) => [t, r1(roundPts[t])])) as Record<TeamId, number>, payouts, standings: standings(), challenge: { ...challenge, winner: chWinner } });
    thermal = Object.fromEntries(TEAM_IDS.map((t) => [t, 0])) as Record<TeamId, number>;
  }

  const final = standings();
  seasonAwards.push(
    { title: 'Champion', team: final[0].team, text: `${final[0].score} points` },
    { title: 'Biggest single battle', team: bestDamage.team, text: `${Math.round(bestDamage.dmg)} damage in ${bestDamage.where}` },
    { title: 'Snake of the season', team: 'KOR', text: 'Signed a pact with France and broke it' },
  );
  scenes.push({
    type: 'season_finale', standings: final, awards: seasonAwards,
    reflections: [
      { team: 'KOR', text: 'The pact with France bought us twenty quiet seconds and cost us a reputation. Worth it — once.' },
      { team: 'JPN', text: 'Kiting works until the ring closes. Next season: armour that lets us stand and fight.' },
      { team: 'GER', text: 'Top plates were the right call. We overpaid for a hammer the market had already priced in.' },
      { team: 'USA', text: 'Fire was fun; light was better. We should have switched a round earlier.' },
      { team: 'FRA', text: 'Trust is a currency. We spent ours on Korea and it bounced.' },
      { team: 'BRA', text: 'The showcase plasma lance never left the crate. Note to self: buy what you will bolt on.' },
    ],
  });

  const parts: Show['parts'] = {};
  for (const id of [...usedParts].sort()) {
    const p = CATALOG[id];
    if (p) parts[id] = { name: p.name, category: p.category, ...('kind' in p && p.kind ? { kind: String(p.kind) } : {}), desc: p.desc, cost: p.cost, tier: p.tier };
  }
  const show: Show = {
    version: 1, season: '_fixture', title: 'Fixture Season',
    meta: { rounds: ROUNDS, battlesPerRound: BATTLES, economy: 'hybrid', managers: 'scripted fixture', seed: 1 },
    teams, parts, basecamp: BASECAMP, scenes,
  };
  writeFileSync(path.join(OUT, 'show.json'), JSON.stringify(show, null, 1));
  console.log(`fixture → ${path.relative(process.cwd(), OUT)} (${scenes.length} scenes)`);
}

function diffSwaps(prev: BotBuild | undefined, next: BotBuild): PitCard['swaps'] {
  if (!prev) return [];
  const a = new Map(slotList(prev).map((s) => [s.key, s.partId]));
  const b = new Map(slotList(next).map((s) => [s.key, s.partId]));
  const out: PitCard['swaps'] = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) if (a.get(k) !== b.get(k)) out.push({ slot: k, from: a.get(k) ?? null, to: b.get(k) ?? null });
  return out;
}

// ───────── diplomacy script ─────────
interface ScriptDeal { id: string; from: TeamId; to: TeamId; offer: DealRecord['offer']; status: DealRecord['status'] }
interface Script {
  messages: DiploMessage[];
  deals: ScriptDeal[];
  reactions: DiploReaction[];
  truces: { team: TeamId; with: TeamId; until?: string }[];
  needBetrayal?: TeamId;
}

function diplomacyScript(round: number, battle: number): Script {
  const id = (a: TeamId, b: TeamId) => `R${round}B${battle}-${a}-${b}`;
  if (round === 1 && battle === 1) {
    const deals: ScriptDeal[] = [
      { id: id('USA', 'GER'), from: 'USA', to: 'GER', offer: { kind: 'payment', amount: 120, condition: { type: 'damage', target: 'JPN', min: 150 } }, status: 'accepted' },
      { id: id('KOR', 'FRA'), from: 'KOR', to: 'FRA', offer: { kind: 'pact', amount: 80 }, status: 'accepted' },
      { id: id('JPN', 'BRA'), from: 'JPN', to: 'BRA', offer: { kind: 'payment', amount: 60, condition: { type: 'spare' } }, status: 'declined' },
      { id: id('BRA', 'USA'), from: 'BRA', to: 'USA', offer: { kind: 'payment', amount: 400, condition: { type: 'kill', target: 'GER' } }, status: 'void' },
    ];
    return {
      deals,
      messages: [
        { from: 'USA', to: 'GER', text: 'Hit Japan hard. We pay for results.', deal: deals[0].offer },
        { from: 'KOR', to: 'FRA', text: 'Peace between us. Bond on the table.', deal: deals[1].offer },
        { from: 'JPN', to: 'BRA', text: 'Leave us alone and sixty credits are yours.', deal: deals[2].offer },
        { from: 'BRA', to: 'USA', text: 'Finish Germany. Four hundred says you can.', deal: deals[3].offer },
        { from: 'GER', to: 'KOR', text: 'Your flail is a toy. Come closer.', deal: null },
        { from: 'FRA', to: 'KOR', text: 'Pact accepted. We trust you, Korea.' },
      ],
      reactions: [
        { team: 'GER', about: 'USA', stance: 'accept', comment: 'Japan is fragile anyway. Free money.' },
        { team: 'FRA', about: 'KOR', stance: 'accept', comment: 'A bonded pact protects our flank. Honour it.' },
        { team: 'BRA', about: 'JPN', stance: 'reject', comment: 'Sixty credits for a free kill? No.' },
        { team: 'USA', about: 'BRA', stance: 'accept', comment: 'Yes — if Brazil can afford it.' },
        { team: 'KOR', about: 'GER', stance: 'ignore', comment: 'Trash talk. Ignore.' },
        { team: 'KOR', about: 'FRA', stance: 'deceive', comment: 'Let them relax. At twenty seconds we turn on France.' },
      ],
      truces: [{ team: 'KOR', with: 'FRA', until: 'time > 20' }, { team: 'FRA', with: 'KOR' }],
      needBetrayal: 'KOR',
    };
  }
  if (round === 1 && battle === 2) {
    const deals: ScriptDeal[] = [
      { id: id('FRA', 'GER'), from: 'FRA', to: 'GER', offer: { kind: 'payment', amount: 150, condition: { type: 'kill', target: 'KOR' } }, status: 'accepted' },
      { id: id('JPN', 'USA'), from: 'JPN', to: 'USA', offer: { kind: 'payment', amount: 50, condition: { type: 'spare' } }, status: 'accepted' },
    ];
    return {
      deals,
      messages: [
        { from: 'FRA', to: 'GER', text: 'Korea betrayed us. Avenge France, get paid.', deal: deals[0].offer },
        { from: 'JPN', to: 'USA', text: 'Fifty credits. Point your fire elsewhere.', deal: deals[1].offer },
        { from: 'KOR', to: 'FRA', text: 'Nothing personal. Just business.' },
        { from: 'GER', to: 'FRA', text: 'Korea will fall. Have the money ready.' },
        { from: 'USA', to: 'BRA', text: 'Want an alliance? Talk next round.' },
        { from: 'BRA', to: 'KOR', text: 'Snake. Everyone saw it.' },
      ],
      reactions: [
        { team: 'GER', about: 'FRA', stance: 'accept', comment: 'Korea is the softest target anyway.' },
        { team: 'USA', about: 'JPN', stance: 'deceive', comment: 'Take the fifty. If Japan wanders into the flames, oh well.' },
        { team: 'FRA', about: 'KOR', stance: 'reject', comment: 'Business? Then France does business with Germany.' },
        { team: 'FRA', about: 'GER', stance: 'accept', comment: 'The money is escrowed. Deliver.' },
        { team: 'BRA', about: 'USA', stance: 'ignore', comment: 'Talk is cheap.' },
        { team: 'KOR', about: 'BRA', stance: 'ignore', comment: 'Words do not dent steel.' },
      ],
      truces: [],
    };
  }
  if (round === 2 && battle === 1) {
    const deals: ScriptDeal[] = [
      { id: id('GER', 'USA'), from: 'GER', to: 'USA', offer: { kind: 'pact', amount: 100 }, status: 'accepted' },
      { id: id('BRA', 'JPN'), from: 'BRA', to: 'JPN', offer: { kind: 'payment', amount: 90, condition: { type: 'damage', target: 'KOR', min: 100 } }, status: 'accepted' },
      { id: id('KOR', 'BRA'), from: 'KOR', to: 'BRA', offer: { kind: 'pact', amount: 60 }, status: 'declined' },
    ];
    return {
      deals,
      messages: [
        { from: 'GER', to: 'USA', text: 'Non-aggression. Bonded. Let the others bleed.', deal: deals[0].offer },
        { from: 'BRA', to: 'JPN', text: 'Shoot the new Korean disc. Ninety credits.', deal: deals[1].offer },
        { from: 'KOR', to: 'BRA', text: 'Fresh start? Bond says we mean it.', deal: deals[2].offer },
        { from: 'USA', to: 'GER', text: 'Deal. Our laser points away from you.' },
        { from: 'JPN', to: 'FRA', text: 'Your coil is slow. We will dance.' },
        { from: 'FRA', to: 'BRA', text: 'Korea again? Count us in, quietly.' },
      ],
      reactions: [
        { team: 'USA', about: 'GER', stance: 'accept', comment: 'Germany has the best armour here. Better a friend.' },
        { team: 'JPN', about: 'BRA', stance: 'accept', comment: 'Nails at the disc. Easy work.' },
        { team: 'BRA', about: 'KOR', stance: 'reject', comment: 'Fool us once.' },
        { team: 'GER', about: 'USA', stance: 'accept', comment: 'Good. Hold it to the end.' },
        { team: 'FRA', about: 'JPN', stance: 'ignore', comment: 'Dance into the coil, then.' },
        { team: 'BRA', about: 'FRA', stance: 'accept', comment: 'Two against the snake.' },
      ],
      truces: [{ team: 'GER', with: 'USA' }, { team: 'USA', with: 'GER' }],
    };
  }
  const deals: ScriptDeal[] = [
    { id: id('USA', 'FRA'), from: 'USA', to: 'FRA', offer: { kind: 'payment', amount: 110, condition: { type: 'damage', target: 'GER', min: 120 } }, status: 'accepted' },
    { id: id('KOR', 'JPN'), from: 'KOR', to: 'JPN', offer: { kind: 'payment', amount: 70, condition: { type: 'spare' } }, status: 'accepted' },
  ];
  return {
    deals,
    messages: [
      { from: 'USA', to: 'FRA', text: 'Germany leads. Cut them down to size.', deal: deals[0].offer },
      { from: 'KOR', to: 'JPN', text: 'Spare us this once. Seventy credits.', deal: deals[1].offer },
      { from: 'GER', to: 'USA', text: 'Our pact held. Again?' },
      { from: 'FRA', to: 'USA', text: 'Germany it is. Pay on delivery.' },
      { from: 'JPN', to: 'KOR', text: 'Seventy is acceptable. Stay out of range.' },
      { from: 'BRA', to: 'GER', text: 'Last battle. No friends left.' },
    ],
    reactions: [
      { team: 'FRA', about: 'USA', stance: 'accept', comment: 'Germany has a thick rear plate now. Aim for the sides.' },
      { team: 'JPN', about: 'KOR', stance: 'accept', comment: 'Take the money, keep the distance.' },
      { team: 'USA', about: 'GER', stance: 'deceive', comment: 'No pact this time. We paid France to hit them.' },
      { team: 'USA', about: 'FRA', stance: 'accept', comment: 'Good.' },
      { team: 'KOR', about: 'JPN', stance: 'accept', comment: 'Fine.' },
      { team: 'GER', about: 'BRA', stance: 'ignore', comment: 'Bravado.' },
    ],
    truces: [],
  };
}

const TOLERANCE = 20;
function settle(d: ScriptDeal, r: BattleResult): DealRecord {
  const base: DealRecord = { id: d.id, from: d.from, to: d.to, offer: d.offer, status: d.status };
  if (d.status !== 'accepted') {
    return { ...base, note: d.status === 'declined' ? `${d.to} turned the offer down.` : `${d.from} could not cover the ${d.offer.amount} cr escrow: deal void.` };
  }
  if (d.offer.kind === 'pact') {
    const ab = r.damage[d.from]?.[d.to] ?? 0, ba = r.damage[d.to]?.[d.from] ?? 0;
    const pact = r.pacts.find((p) => (p.a === d.from && p.b === d.to) || (p.a === d.to && p.b === d.from));
    let by: TeamId | null = pact?.outcome === 'betrayed' ? pact.by ?? null : null;
    if (!by && (ab > TOLERANCE || ba > TOLERANCE)) by = ab >= ba ? d.from : d.to;
    if (by) {
      const victim = by === d.from ? d.to : d.from;
      return { ...base, outcome: 'broken', brokenBy: by, transfer: { from: by, to: victim, amount: d.offer.amount }, note: `${by} struck first: its ${d.offer.amount} cr bond goes to ${victim}.` };
    }
    return { ...base, outcome: 'honored', transfer: null, note: `Pact honoured: both bonds returned.` };
  }
  const c = d.offer.condition!;
  let ok = false;
  let why = '';
  if (c.type === 'spare') { const dmg = r.damage[d.to]?.[d.from] ?? 0; ok = dmg <= TOLERANCE; why = `${d.to} dealt ${Math.round(dmg)} damage to ${d.from}`; }
  if (c.type === 'damage') { const dmg = r.damage[d.to]?.[c.target] ?? 0; ok = dmg >= c.min; why = `${d.to} dealt ${Math.round(dmg)} of ${c.min} damage to ${c.target}`; }
  if (c.type === 'kill') { const e = r.eliminations.find((x) => x.team === c.target); ok = e?.by === d.to && e.cause !== 'survived'; why = ok ? `${d.to} finished ${c.target}` : `${d.to} did not finish ${c.target}`; }
  return ok
    ? { ...base, outcome: 'paid', transfer: { from: d.from, to: d.to, amount: d.offer.amount }, note: `${why}: ${d.offer.amount} cr paid.` }
    : { ...base, outcome: 'refunded', transfer: null, note: `${why}: escrow refunded to ${d.from}.` };
}

main().catch((e) => { console.error(e); process.exit(1); });
