#!/usr/bin/env node
// Hand-built fixture for pit boosts (PitCard.boost, RoundPayout.boosts), copied from a real season.
//   node viewer/fixtures/make-boosts.mjs [seasons/s2]   → seasons/_fixture/boosts/
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = path.resolve(root, process.argv[2] ?? 'seasons/s2');
const out = path.join(root, 'seasons/_fixture/boosts');
const show = JSON.parse(readFileSync(path.join(src, 'show.json'), 'utf8'));
const B = [
  { id: 'nitro', name: 'Nitro shot', text: '+25% top speed for the first 20 s', price: 60 },
  { id: 'cells', name: 'Fresh cells', text: 'Starts with +30% energy', price: 45 },
  { id: 'wrap', name: 'Ablative wrap', text: '+40 armour on the front plate', price: 70 },
];
const spent = {};
for (const s of show.scenes) if (s.type === 'pit' && s.round <= 2) s.cards.forEach((c, i) => { if ((i + s.battle) % 3 === 0) { c.boost = B[(i + s.round) % 3]; const k = `${s.round}|${c.team}`; spent[k] = (spent[k] ?? 0) + c.boost.price; } });
for (const s of show.scenes) if (s.type === 'round_results' && s.round <= 2) for (const [t, p] of Object.entries(s.payouts ?? {})) { const b = spent[`${s.round}|${t}`]; if (b) { p.boosts = b; p.total -= b; } }
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
show.title = 'Iron Summit — fixture pit boosts';
writeFileSync(path.join(out, 'show.json'), JSON.stringify(show));
if (existsSync(path.join(src, 'replays'))) cpSync(path.join(src, 'replays'), path.join(out, 'replays'), { recursive: true });
console.log('wrote', path.relative(root, out));
