#!/usr/bin/env node
// Hand-built fixture for the round-6 optional fields, copied from a real season (default seasons/s1):
// wager deals (outlast paid, damage refunded on a tie), season_intro.previous, points.opening and
// round_results.councilEffect, plus an "aimed" note on a broken pact. Writes seasons/_fixture/round6/.
//   node viewer/fixtures/make-round6.mjs [seasons/s1]
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = path.resolve(root, process.argv[2] ?? 'seasons/s1');
const out = path.join(root, 'seasons/_fixture/round6');
const show = JSON.parse(readFileSync(path.join(src, 'show.json'), 'utf8'));
const S = show.scenes;
const find = (type, round, battle) => S.find((s) => s.type === type && s.round === round && (battle === undefined || s.battle === battle));

// previous season card
const intro = S.find((s) => s.type === 'season_intro');
const ids = show.teams.map((t) => t.id);
intro.previous = { id: 's0', champion: ids[2], table: ids.map((team, i) => ({ team, score: Math.round((60 - i * 7.3) * 10) / 10 })).reverse() };

// wagers: R1B1 outlast (paid), R1B2 damage (tie → refunded)
const addWager = (battle, on, amount, settle) => {
  const dip = find('diplomacy', 1, battle), res = find('battle_results', 1, battle);
  const r = res.result, [a, b] = [r.placements[1], r.placements[3]];
  const offer = { kind: 'wager', on, amount };
  dip.messages.unshift({ from: a, to: b, text: on === 'outlast' ? `${amount} says we outlast you.` : `${amount} on who hits harder.`, deal: offer });
  const rec = { id: `R1B${battle}-${a}-${b}-W`, from: a, to: b, offer, status: 'accepted' };
  dip.deals.unshift(rec);
  dip.reactions.unshift({ team: b, about: a, stance: 'accept', comment: 'Taken. Bring the money.' });
  const done = { ...rec, ...settle(r, a, b) };
  res.deals = [done, ...(res.deals ?? [])];
};
addWager(1, 'outlast', 80, (r, a, b) => { const win = r.placements.indexOf(a) < r.placements.indexOf(b) ? a : b; return { outcome: 'paid', transfer: { from: win === a ? b : a, to: win, amount: 80 }, note: `${win} outlasted ${win === a ? b : a}` }; });
addWager(2, 'damage', 60, () => ({ outcome: 'refunded', note: 'Equal damage: stakes returned' }));

// opening-bell points on R1B1's winner
const r1 = find('battle_results', 1, 1).result;
const w = r1.placements[0];
r1.points[w].opening = 1.5;
r1.points[w].total = Math.round((r1.points[w].total + 1.5) * 100) / 100;

// council effect under every round result that follows a council vote
for (const s of S) if (s.type === 'round_results') s.councilEffect = { title: 'Open garage', text: 'Parts swaps cost no pit points this round: 9 swaps, against 3 the round before.' };

// pact wording: a broken pact note that says "aimed"
for (const s of S) if (s.type === 'battle_results') for (const d of s.deals ?? []) if (d.offer?.kind === 'pact' && d.outcome === 'broken') d.note = `${d.brokenBy ?? d.from} aimed 42 damage at its partner (30 allowed)`;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
show.title = 'Iron Summit — fixture round 6 fields';
writeFileSync(path.join(out, 'show.json'), JSON.stringify(show));
if (existsSync(path.join(src, 'replays'))) cpSync(path.join(src, 'replays'), path.join(out, 'replays'), { recursive: true });
console.log(`wrote ${path.relative(root, out)} from ${path.relative(root, src)}`);
