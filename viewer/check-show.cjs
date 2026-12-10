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
  if (s.type === 'round_intro' && s.challenge && s.challenge.winner !== undefined) out.push(`${w}: challenge.winner already set in round_intro (spoiler; type says it is set in round_results)`);
  if (s.type === 'workshop') for (const c of s.cards) { req(c, ['team', 'fundsBefore', 'fundsAfter', 'bought', 'sold', 'upgrades', 'inventory', 'basecamp', 'statement'], `${w} card ${c.team}`); for (const k of Object.keys(c.basecamp || {})) if (!bcIds.has(k)) missingBc.add(k); for (const b of c.bought) { if (!b.via) out.push(`${w} ${c.team}: bought without via`); if (!partIds.has(b.id)) missingParts.add(b.id); } if (c.build) checkBuild(c.build, w); }
  if (s.type === 'pit') for (const c of s.cards) { req(c, ['team', 'build', 'stats', 'changes', 'before', 'after', 'repairs', 'swaps', 'pitPoints', 'statement'], `${w} card ${c.team}`); checkBuild(c.build, w); }
  if (s.type === 'diplomacy') { for (const m of s.messages) if (m.text.split(/\s+/).length > 10) out.push(`${w}: message over 10 words: ${m.text}`); for (const d of s.deals) if (d.outcome) out.push(`${w}: deal ${d.id} already settled in diplomacy`); for (const p of s.plans) req(p, ['team', 'tacticsName', 'rules', 'truces'], `${w} plan`); }
  if (s.type === 'draft') { for (const p of s.picks) { req(p, ['team', 'order', 'sponsor', 'comment', 'bonus'], `${w} pick`); req(p.sponsor || {}, ['id', 'name', 'blurb', 'part', 'family', 'familyLabel', 'discount'], `${w} pick ${p.team} sponsor`); if (p.sponsor && !partIds.has(p.sponsor.part)) missingParts.add(p.sponsor.part); if (show.sponsors && show.sponsors[p.team]?.id !== p.sponsor?.id) out.push(`${w}: show.sponsors.${p.team} does not match the draft pick`); } for (const u of s.unpicked) if (!partIds.has(u.part)) missingParts.add(u.part); }
  if (s.type === 'battle' && !fs.existsSync(path.join(dir, s.replay))) out.push(`${w}: replay file missing ${s.replay}`);
  if (s.type === 'battle_results') for (const d of s.deals) if (d.status === 'accepted' && !d.outcome) out.push(`${w}: accepted deal ${d.id} not settled`);
});
if (missingParts.size) out.push(`parts referenced but missing from show.parts: ${[...missingParts].join(', ')}`);
if (missingBc.size) out.push(`basecamp keys missing from show.basecamp: ${[...missingBc].join(', ')}`);
const types = {}; for (const s of show.scenes) types[s.type] = (types[s.type] || 0) + 1;
console.log(dir, JSON.stringify(types)); console.log(out.length ? [...new Set(out)].join('\n') : 'OK');
