// A small inline-SVG icon language (24×24, 2px round stroke, currentColor), used instead of words where a symbol reads instantly.
// Every icon carries a <title> so it explains itself on hover / long-press, and the "?" overlay lists them all.

const P: Record<string, string> = {
  out: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7"/>',
  knife: '<path d="M4 20l6.5-6.5"/><path d="M10.5 13.5L19 5c1 2.5.5 5.5-2 8l-3 3z"/><path d="M8.5 11.5l4 4"/>',
  skull: '<path d="M12 3a8 8 0 0 0-5 14.2V20h10v-2.8A8 8 0 0 0 12 3z"/><circle cx="9" cy="11.5" r="1.6" class="f"/><circle cx="15" cy="11.5" r="1.6" class="f"/><path d="M10 20v-2.5M14 20v-2.5"/>',
  handshake: '<path d="M2 11l4-4 4 2 3-2 3 1 6 4"/><path d="M2 11l6 6 2-1 2 2 2-1 2 1 4-4-2-3"/><path d="M10 9l3 3"/>',
  broken: '<path d="M2 11l4-4 4 2 1-.7"/><path d="M2 11l6 6 2-1 1 1"/><path d="M22 11l-6-4-2 .7"/><path d="M22 11l-4 4-2-1-1 1"/><path d="M12 4l-1 5 2 2-1 5" class="hot"/>',
  coin: '<circle cx="12" cy="12" r="8.5"/><path d="M14.5 9.2c-.5-.8-1.4-1.2-2.5-1.2-1.5 0-2.6.8-2.6 2s1.1 1.6 2.6 2 2.6.8 2.6 2-1.1 2-2.6 2c-1.1 0-2-.4-2.5-1.2M12 6.5v11"/>',
  swap: '<path d="M4 8h14l-3.5-3.5"/><path d="M20 16H6l3.5 3.5"/>',
  hourglass: '<path d="M6 3h12M6 21h12"/><path d="M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.4" class="f"/>',
  ballot: '<rect x="4" y="11" width="16" height="10" rx="1"/><path d="M8 11l2-7h5l-1 7"/><path d="M8 15h8"/>',
  flame: '<path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4 2-7 2 1 3 3 3 5 1-2 1-6 1-9z"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  wrench: '<path d="M14.5 4a5 5 0 0 0-4.8 6.5L3.5 16.7a2 2 0 0 0 2.8 2.8l6.2-6.2A5 5 0 0 0 19 8.5l-3 3-2.5-.5-.5-2.5 3-3a5 5 0 0 0-1.5-1.5z"/>',
  bolt: '<path d="M13 2L5 14h6l-1 8 8-12h-6z"/>',
  trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4c0 3 1.5 4.5 3.5 4.7M17 6h3c0 3-1.5 4.5-3.5 4.7"/><path d="M12 14v4M8 21h8l-1-3H9z"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.2" class="f"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  dmg: '<path d="M12 2l2.2 6.3L21 6l-3.8 5.6L22 16l-6.6-.3L14 22l-2-6-2 6-1.4-6.3L2 16l4.8-4.4L3 6l6.8 2.3z"/>',
  pit: '<ellipse cx="12" cy="13" rx="9" ry="5"/><ellipse cx="12" cy="13" rx="4" ry="2" class="f"/>',
  peace: '<path d="M8 15c-3-1-5-4-4-7l4 2 2-6 2 6 2-6 2 6 4-2c1 3-1 6-4 7"/><path d="M8 15v6M16 15v6"/>',
  league: '<path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  star: '<path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z" class="f"/>',
  speech: '<path d="M4 5h16v11H10l-5 4v-4H4z"/>',
  plan: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  wager: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><circle cx="8.5" cy="8.5" r="1.4" class="f"/><circle cx="15.5" cy="15.5" r="1.4" class="f"/><circle cx="12" cy="12" r="1.4" class="f"/>',
  boost: '<path d="M12 2c3 2.5 4.5 6 4.5 10v4h-9v-4c0-4 1.5-7.5 4.5-10z"/><circle cx="12" cy="10" r="1.6" class="f"/><path d="M7.5 14L5 17v2h2.5M16.5 14L19 17v2h-2.5M10 19l2 3 2-3"/>',
  crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/><path d="M5 19h14"/>',
  sign: '<rect x="3" y="4" width="18" height="11" rx="1"/><path d="M8 15v6M16 15v6M7 9.5h10"/>',
  brain: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" class="f"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6"/>',
};

/** Words for each icon (hover title and the legend). */
export const ICON_WORDS: Record<string, string> = {
  out: 'Knocked out (time)', knife: 'First knockout of the battle', skull: 'Knockouts', handshake: 'Pact (both sides post a bond)', broken: 'Betrayal / pact broken',
  coin: 'Payment (held by the league)', swap: 'Part trade', hourglass: 'Part loan', tag: 'Sponsor perk', ballot: 'League council vote',
  flame: 'Hazard', shield: 'Armour', wrench: 'Repairs', bolt: 'Electric', trophy: 'Winner / placement points', target: 'Bounty on a leader',
  clock: 'Time survived', dmg: 'Damage dealt', pit: 'Fell in a pit', peace: 'Truce (a plan refuses to attack)', league: 'League match bonus',
  gear: 'Part', wager: 'Wager (stake on outlasting / out-damaging)', bell: 'Opening bell points', sign: 'For-sale board (parts teams sell to each other)', brain: 'Model that plays the team', crown: "Leader's fate: average place of the table leader in the next battle", boost: 'Pit boost (bought for this battle only)', only: 'Only this team bought it', offer: 'Bought on a private offer', auction: 'Won at auction', speech: 'Promise (words only)', plan: 'Battle plan', mic: 'Commentary',
};

export function icon(name: string, title?: string, cls = ''): string {
  const body = P[name] ?? P.gear;
  const t = title ?? ICON_WORDS[name] ?? name;
  return `<svg class="ic ic-${name}${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" role="img" aria-label="${t.replace(/"/g, '&quot;')}"><title>${t.replace(/</g, '&lt;')}</title>${body}</svg>`;
}

/** The legend for the "?" overlay. */
/** Legend aliases: a word whose symbol is another icon (workshop sources). */
const ALIAS: Record<string, string> = { only: 'star', offer: 'handshake', auction: 'ballot' };
export function iconLegend(skip: Set<string> = new Set()): string {
  return Object.keys(ICON_WORDS).filter((k) => !skip.has(k)).map((k) => ALIAS[k] ? `<li>${icon(ALIAS[k], ICON_WORDS[k])}<span>${ICON_WORDS[k]}</span></li>` : `<li>${icon(k)}<span>${ICON_WORDS[k]}</span></li>`).join('');
}
