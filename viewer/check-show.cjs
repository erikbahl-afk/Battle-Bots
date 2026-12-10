// usage: node viewer/check-show.cjs seasons/<id>
// Structural check of a show.json against the Show contract (required fields per scene type).
const fs = require('fs'); const path = require('path');
const dir = process.argv[2]; const show = JSON.parse(fs.readFileSync(path.join(dir, 'show.json'), 'utf8'));
const out = []; const req = (o, keys, where) => { for (const k of keys) if (o[k] === undefined) out.push(`${where}: missing ${k}`); };
req(show, ['version', 'season', 'title', 'meta', 'teams', 'parts', 'basecamp', 'scenes'], 'show');
const R = { season_intro: ['title', 'blurb', 'teams', 'rules'], round_intro: ['round', 'rounds', 'venue', 'multiplier', 'market', 'standings', 'news'], workshop: ['round', 'cards', 'auctions', 'venue'], battle_intro: ['round', 'battle', 'arena', 'lineup'], pit: ['round', 'battle', 'cards'], diplomacy: ['round', 'battle', 'messages', 'deals', 'reactions', 'plans'], battle: ['round', 'battle', 'title', 'replay'], battle_results: ['round', 'battle', 'result', 'awards', 'deals', 'standings'], round_results: ['round', 'scores', 'payouts', 'standings'], season_finale: ['standings', 'awards', 'reflections'], draft: ['round', 'battle', 'picks', 'unpicked'] };
const partIds = new Set(Object.keys(show.parts));
const bcIds = new Set(Object.keys(show.basecamp));
const missingParts = new Set(), missingBc = new Set();
const checkBuild = (b, where) => { for (const id of [b.chassis, b.drive, b.motor, b.power, b.controller, b.sensor, ...Object.values(b.armor || {}), ...Object.values(b.mounts || {}).flat(), ...(b.bays || [])]) if (id && !partIds.has(id)) missingParts.add(id); };
show.scenes.forEach((s, i) => {
  const w = `#${i + 1} ${s.type}`;
  if (!R[s.type]) { out.push(`${w}: unknown type`); return; }
  req(s, R[s.type], w);
  if (s.type === 'round_intro' && s.venue === null && (!s.venueOptions || !s.venuePicker)) out.push(`${w}: venue null without draft`);
  if (s.type === 'season_intro' && s.previous !== undefined) { const pv = s.previous; if (!pv || typeof pv !== 'object') out.push(`${w}: previous is not an object`); else { if (pv.champion && !(show.teams || []).some((x) => x.id === pv.champion)) out.push(`${w}: previous.champion ${pv.champion} unknown team`); if (pv.table !== undefined && (!Array.isArray(pv.table) || pv.table.some((r) => !r || typeof r.team !== 'string' || typeof r.score !== 'number'))) out.push(`${w}: previous.table rows need {team, score}`); } }
  if (s.type === 'round_results' && s.councilEffect !== undefined && !(s.councilEffect && (typeof s.councilEffect.title === 'string' || typeof s.councilEffect.text === 'string'))) out.push(`${w}: councilEffect needs title/text`);
  if (s.type === 'round_intro' && s.challenge && s.challenge.winner !== undefined) out.push(`${w}: challenge.winner already set in round_intro (spoiler; type says it is set in round_results)`);
  if (s.type === 'workshop') for (const c of s.cards) { req(c, ['team', 'fundsBefore', 'fundsAfter', 'bought', 'sold', 'upgrades', 'inventory', 'basecamp', 'statement'], `${w} card ${c.team}`); for (const k of Object.keys(c.basecamp || {})) if (!bcIds.has(k)) missingBc.add(k); for (const b of c.bought) { if (!b.via) out.push(`${w} ${c.team}: bought without via`); if (!partIds.has(b.id)) missingParts.add(b.id); } if (c.build) checkBuild(c.build, w); }
  if (s.type === 'pit') for (const c of s.cards) { req(c, ['team', 'build', 'stats', 'changes', 'before', 'after', 'repairs', 'swaps', 'pitPoints', 'statement'], `${w} card ${c.team}`); checkBuild(c.build, w); }
  if (s.type === 'diplomacy') { for (const m of s.messages) if (m.text.split(/\s+/).length > 10) out.push(`${w}: message over 10 words: ${m.text}`); for (const d of s.deals) if (d.outcome) out.push(`${w}: deal ${d.id} already settled in diplomacy`); for (const p of s.plans) req(p, ['team', 'tacticsName', 'rules', 'truces'], `${w} plan`); }
  if (s.type === 'draft') { for (const p of s.picks) { req(p, ['team', 'order', 'sponsor', 'comment', 'bonus'], `${w} pick`); req(p.sponsor || {}, ['id', 'name', 'blurb', 'part'], `${w} pick ${p.team} sponsor`); if (p.sponsor?.perk) req(p.sponsor.perk, ['id', 'name', 'desc'], `${w} pick ${p.team} perk`); if (!p.sponsor?.perk && p.sponsor?.discount === undefined) out.push(`${w} pick ${p.team}: sponsor has neither perk nor discount`); if (p.sponsor && !partIds.has(p.sponsor.part)) missingParts.add(p.sponsor.part); if (show.sponsors && show.sponsors[p.team]?.id !== p.sponsor?.id) out.push(`${w}: show.sponsors.${p.team} does not match the draft pick`); } for (const u of s.unpicked) if (!partIds.has(u.part)) missingParts.add(u.part); }
  if (s.type === 'battle' && !fs.existsSync(path.join(dir, s.replay))) out.push(`${w}: replay file missing ${s.replay}`);
  if (s.type === 'battle_results') for (const d of s.deals) if (d.status === 'accepted' && !d.outcome) out.push(`${w}: accepted deal ${d.id} not settled`);
  // optional newer fields (read by name in the viewer): check their shapes when present
  const teamSet = new Set(show.teams.map((t) => t.id));
  const checkDeal = (d, where) => { const o = d.offer || {}; if (!['payment', 'pact', 'trade', 'loan', 'wager'].includes(o.kind)) out.push(`${where}: deal ${d.id} unknown kind ${o.kind}`); if (o.kind === 'wager') { if (!['outlast', 'damage'].includes(o.on)) out.push(`${where}: wager ${d.id} on=${o.on} (want outlast|damage)`); if (!(o.amount > 0)) out.push(`${where}: wager ${d.id} has no stake`); if (d.outcome === 'paid' && !(d.transfer && [d.from, d.to].includes(d.transfer.from) && [d.from, d.to].includes(d.transfer.to) && d.transfer.from !== d.transfer.to)) out.push(`${where}: wager ${d.id} paid without a loser→winner transfer`); if (d.outcome === 'refunded' && d.transfer && d.transfer.amount) out.push(`${where}: wager ${d.id} refunded (tie) but moves money`); } if (o.kind === 'trade') { for (const id of [...(o.give || []), ...(o.want || [])]) if (!partIds.has(id)) missingParts.add(id); if (!(o.give || []).length && !(o.want || []).length) out.push(`${where}: trade ${d.id} moves no parts`); } if (o.kind === 'loan') { if (!o.part) out.push(`${where}: loan ${d.id} without part`); else if (!partIds.has(o.part)) missingParts.add(o.part); } if (d.match !== undefined && typeof d.match !== 'number') out.push(`${where}: deal ${d.id} match not a number`); if (d.fine !== undefined && typeof d.fine !== 'number') out.push(`${where}: deal ${d.id} fine not a number`); };
  for (const d of s.deals || []) checkDeal(d, w);
  if (s.type === 'battle_results') {
    const r = s.result || {};
    if (r.firstBlood !== undefined && r.firstBlood !== null && !teamSet.has(r.firstBlood)) out.push(`${w}: firstBlood ${r.firstBlood} is not a team`);
    if (r.firstBlood && !(r.points?.[r.firstBlood]?.first > 0)) out.push(`${w}: firstBlood ${r.firstBlood} has no "first" points`);
    for (const [t, p] of Object.entries(r.points || {})) { const sum = (p.placement || 0) + (p.kills || 0) + (p.damage || 0) + (p.bounty || 0) + (p.first || 0) + (p.opening || 0); if (p.opening !== undefined && typeof p.opening !== 'number') out.push(`${w}: ${t} points.opening not a number`); if (Math.abs(sum - p.total) > 0.06) out.push(`${w}: ${t} points components sum ${sum.toFixed(2)} ≠ total ${p.total}`); }
    if (s.calls !== undefined) { if (!Array.isArray(s.calls)) out.push(`${w}: calls not an array`); else { if (s.calls.length > 10) out.push(`${w}: ${s.calls.length} calls (max 10)`); for (const c of s.calls) if (typeof c.t !== 'number' || typeof c.text !== 'string' || c.t < 0 || c.t > (r.duration || 1e9) + 1) out.push(`${w}: bad call ${JSON.stringify(c)}`); } }
    for (const c of s.clauses || []) req(c, ['team', 'desc', 'bonus'], `${w} clause`);
  }
  const motion = (m, where) => req(m || {}, ['id', 'title', 'text', 'scope'], where);
  if (s.type === 'round_intro' && s.council) { req(s.council, ['forRound', 'motions'], `${w} council`); motion(s.council.motions?.A, `${w} motion A`); motion(s.council.motions?.B, `${w} motion B`); }
  if (s.type === 'workshop' && s.council) { const v = s.council; req(v, ['round', 'motions', 'votes', 'tally', 'result', 'how'], `${w} council`); motion(v.motions?.A, `${w} motion A`); motion(v.motions?.B, `${w} motion B`); const a = Object.values(v.votes || {}).filter((x) => x === 'A').length, b = Object.values(v.votes || {}).filter((x) => x === 'B').length; if (v.tally && (v.tally.A !== a || v.tally.B !== b)) out.push(`${w}: council tally ${JSON.stringify(v.tally)} ≠ votes A${a}/B${b}`); for (const d of v.deals || []) checkDeal(d, `${w} council`); }
  if (s.type === 'battle_intro' && s.rule) motion(s.rule, `${w} rule`);
});
if (missingParts.size) out.push(`parts referenced but missing from show.parts: ${[...missingParts].join(', ')}`);
if (missingBc.size) out.push(`basecamp keys missing from show.basecamp: ${[...missingBc].join(', ')}`);
const types = {}; for (const s of show.scenes) types[s.type] = (types[s.type] || 0) + 1;
console.log(dir, JSON.stringify(types)); console.log(out.length ? [...new Set(out)].join('\n') : 'OK');
