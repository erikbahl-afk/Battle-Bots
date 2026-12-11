#!/usr/bin/env node
// Hand-built for-sale board activity on top of a scripted base-game season (default seasons/vt1):
// a sale (JPN to KOR, card marked via 'board'), a listing refused to two teams, a reprice and a withdrawal.
//   node viewer/fixtures/make-board.mjs [seasons/vt1]   → seasons/_fixture/board/
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = path.resolve(root, process.argv[2] ?? 'seasons/vt1');
const out = path.join(root, 'seasons/_fixture/board');
const show = JSON.parse(readFileSync(path.join(src, 'show.json'), 'utf8'));
const ws = show.scenes.filter((s) => s.type === 'workshop' && s.board).pop();
const b = ws.board;
const l = b.listed[0] ?? { id: 'LX', seller: 'JPN', part: 'wp_drill', name: 'Auger drill', price: 120, notTo: [], round: ws.round };
b.sold.push({ id: l.id, seller: l.seller, buyer: 'KOR', part: l.part, name: l.name, price: l.price });
b.listed = b.listed.filter((x) => x.id !== l.id); b.standing = b.standing.filter((x) => x.id !== l.id);
if (b.listed[0]) b.listed[0].notTo = ['USA', 'GER'];
if (b.listed[1]) b.repriced.push({ id: b.listed[1].id, seller: b.listed[1].seller, part: b.listed[1].part, name: b.listed[1].name, from: b.listed[1].price + 30, to: b.listed[1].price });
if (b.listed[2]) { b.unlisted.push({ id: b.listed[2].id, seller: b.listed[2].seller, part: b.listed[2].part, name: b.listed[2].name }); }
const kor = ws.cards.find((c) => c.team === 'KOR');
kor.bought.unshift({ id: l.part, name: l.name, price: l.price, via: 'board', listing: l.id });
show.title = 'Iron Summit Open — board fixture';
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, 'show.json'), JSON.stringify(show));
if (existsSync(path.join(src, 'replays'))) cpSync(path.join(src, 'replays'), path.join(out, 'replays'), { recursive: true });
console.log('wrote', path.relative(root, out), 'board in workshop round', ws.round);
