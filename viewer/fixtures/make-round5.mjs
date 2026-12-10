#!/usr/bin/env node
// Hand-built fixture for the round-5 optional fields, derived from a real season (default seasons/reh2):
// sponsor perks (no family discount), first blood + "first" points, timed booth calls, league match on deals,
// part trades and loans, and the league council (motions, vote, rule in force). Writes seasons/_fixture/round5/.
//   node viewer/fixtures/make-round5.mjs [seasons/<id>]
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = path.resolve(root, process.argv[2] ?? 'seasons/reh2');
const out = path.join(root, 'seasons/_fixture/round5');
const show = JSON.parse(readFileSync(path.join(src, 'show.json'), 'utf8'));
show.season = 'round5-fixture'; show.title = 'Fixture — round 5 fields';

// sponsors: perk headline, no family discount
const PERKS = [
  { id: 'pk_cool', name: 'Cold Hands', desc: 'Weapons cycle 10% faster.', mods: { weaponCooldown: 0.9 } },
  { id: 'pk_grip', name: 'Sticky Rubber', desc: 'Pushes 15% harder; harder to shove.', mods: { push: 1.15 } },
  { id: 'pk_hull', name: 'Thick Skin', desc: '+10% hull.', mods: { hull: 1.1 } },
  { id: 'pk_fast', name: 'Light Foot', desc: '+8% top speed.', mods: { speed: 1.08 } },
  { id: 'pk_haz', name: 'Asbestos Socks', desc: 'Hazards hurt 30% less.', mods: { hazardDamage: 0.7 } },
  { id: 'pk_right', name: 'Cat Reflexes', desc: 'Self-rights 40% faster.', mods: { rightTime: 0.6 } },
  { id: 'pk_spare', name: 'Spare Battery', desc: '+15% energy.', mods: { energy: 1.15 } },
];
const strip = (sp, i) => { if (!sp) return sp; const s = { ...sp, perk: PERKS[i % PERKS.length] }; delete s.discount; delete s.family; delete s.familyLabel; return s; };
const ids = new Map();
for (const sc of show.scenes) if (sc.type === 'draft') {
  sc.picks.forEach((p, i) => { p.sponsor = strip(p.sponsor, i); ids.set(p.team, p.sponsor); });
  sc.unpicked = sc.unpicked.map((u, i) => strip(u, i + 6));
}
if (show.sponsors) for (const t of Object.keys(show.sponsors)) show.sponsors[t] = ids.get(t) ?? strip(show.sponsors[t], 0);

const mult = (round) => show.scenes.find((x) => x.type === 'round_intro' && x.round === round)?.multiplier ?? 1;
const partIds = Object.keys(show.parts);
const weapon = partIds.filter((id) => show.parts[id].category === 'weapon');
const armour = partIds.filter((id) => show.parts[id].category === 'armor');

// council: tabled in round 1's intro for round 2, voted in round 2's workshop, in force in round 2's battles
const motions = {
  A: { id: 'm_hot', title: 'Hot Floors', text: 'Arena hazards deal 50% more damage.', scope: 'battle' },
  B: { id: 'm_ring', title: 'Early Ring', text: 'The closing ring starts at 0:50.', scope: 'battle' },
};
let bi = 0;
for (const sc of show.scenes) {
  if (sc.type === 'round_intro' && sc.round === 1) sc.council = { forRound: 2, motions };
  if (sc.type === 'workshop' && sc.round === 2) {
    const teams = sc.cards.map((c) => c.team);
    const votes = Object.fromEntries(teams.map((t, i) => [t, i % 3 === 2 ? 'B' : 'A']));
    delete votes[teams[5]]; // one abstention
    const tally = { A: Object.values(votes).filter((v) => v === 'A').length, B: Object.values(votes).filter((v) => v === 'B').length };
    sc.council = { round: 2, motions, votes, tally, result: tally.A >= tally.B ? 'A' : 'B', how: 'majority',
      deals: [{ id: 'R2-VOTE-1', from: teams[0], to: teams[2], offer: { kind: 'payment', amount: 30, condition: { type: 'vote', motion: 'A' } }, status: 'accepted', outcome: 'refunded', transfer: null, note: `${teams[2]} voted B anyway: the payment goes back.` }] };
  }
  if (sc.type === 'battle_intro' && sc.round === 2) sc.rule = motions.A;
}

for (const sc of show.scenes) {
  if (sc.type !== 'battle_results') continue;
  const r = sc.result;
  // first blood: earliest credited knockout, +2 × round multiplier
  const ko = [...r.eliminations].filter((e) => e.by && e.cause !== 'survived').sort((a, b) => a.t - b.t)[0];
  r.firstBlood = ko?.by ?? null;
  for (const t of Object.keys(r.points)) r.points[t].first = 0;
  if (ko) { const p = r.points[ko.by]; p.first = 2 * mult(sc.round); p.total = Math.round((p.total + p.first) * 100) / 100; }
  if (sc.round === 2) r.council = { hazardScale: 1.5 };
  // timed play-by-play: an opener, every knockout (max 8), and a closer
  const kos = [...r.eliminations].filter((e) => e.cause !== 'survived').sort((a, b) => a.t - b.t).slice(0, 8);
  sc.calls = [
    { t: 1.5, text: `Six bots, one floor — and ${r.placements[0]} looks hungry.` },
    ...kos.map((e, i) => ({ t: Math.round((e.t + 0.4) * 10) / 10, text: i === 0 && e.by ? `First blood to ${e.by}! ${e.team} is out.` : e.cause === 'pit' ? `${e.team} drops into the pit!` : `${e.team} goes down${e.by ? ` — ${e.by} takes the credit` : ''}.` })),
    { t: Math.max(2, Math.round((r.duration - 0.5) * 10) / 10), text: `That's it — ${r.placements[0]} takes it.` },
  ].slice(0, 10).sort((a, b) => a.t - b.t);
  // league match on the first earned payment / kept pact
  const d = sc.deals.find((x) => x.outcome === 'paid' || x.outcome === 'honored');
  if (d) { const amt = d.offer.kind === 'pact' ? Math.round(d.offer.amount * 0.25) : Math.round(d.offer.amount * 0.5); d.match = d.offer.kind === 'pact' ? amt * 2 : amt; d.matchTo = d.offer.kind === 'pact' ? { [d.from]: amt, [d.to]: amt } : { [d.to]: amt }; }
}

// part trade + loan before the first battle of round 1 (status in diplomacy, settled copies in the results)
const dip = show.scenes.find((x) => x.type === 'diplomacy');
const res = show.scenes.find((x) => x.type === 'battle_results' && x.round === dip.round && x.battle === dip.battle);
const [ta, tb, tc] = dip.plans.map((p) => p.team);
const trade = { id: `R${dip.round}B${dip.battle}-${ta}-${tb}-T`, from: ta, to: tb, offer: { kind: 'trade', amount: 40, give: [weapon[0]], want: [armour[0]], payer: 'sender' }, status: 'accepted' };
const loan = { id: `R${dip.round}B${dip.battle}-${tc}-${ta}-L`, from: tc, to: ta, offer: { kind: 'loan', amount: 25, part: weapon[1] ?? weapon[0] }, status: 'accepted' };
dip.messages.push({ from: ta, to: tb, text: 'My spare spinner for your plate, plus forty.', deal: trade.offer });
dip.messages.push({ from: tc, to: ta, text: 'Borrow my gun for one fight. Twenty-five.', deal: loan.offer });
dip.deals.push(trade, loan);
res.deals.push({ ...trade, outcome: 'paid', transfer: { from: ta, to: tb, amount: 40 }, parts: [{ id: weapon[0], from: ta, to: tb }, { id: armour[0], from: tb, to: ta }], note: 'Trade done.' },
  { ...loan, outcome: 'paid', transfer: { from: ta, to: tc, amount: 25 }, parts: [{ id: loan.offer.part, from: tc, to: ta }], returnsAfter: `R${dip.round}B${dip.battle}`, note: 'Loan done; the part goes back after the battle.' });

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(path.join(src, 'replays'), path.join(out, 'replays'), { recursive: true });
writeFileSync(path.join(out, 'show.json'), JSON.stringify(show, null, 1));
console.log('wrote', path.relative(root, out));
