// Rule text for the red-team guards (resale cap, quantity cap, league issue, bench damage, deal floors, text limits).
// Each line appears only when the season's config enables the rule, so older seasons keep their old text.
import type { SeasonConfig } from './config';

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function workshopGuards(cfg: SeasonConfig): string[] {
  const out = [`- At most ${cfg.shop.maxQty} units of any one part per round, all order lines together.`];
  if (cfg.economy.resaleCapOfPaid !== undefined) out.push(`- **Resale cap:** a unit never sells for more than ${pct(cfg.economy.resaleCapOfPaid)} of the price you actually paid for it (after every discount, offer or auction); parts you got for free sell for 0. Buying to resell never makes money; buying ahead to field later is fine.`);
  if (cfg.economy.leagueIssueFirst) out.push('- If your orders would leave you unable to field a legal bot, the league issue (cheapest missing core parts at market price) is paid **first**: shop buys are dropped from the end of your list until it is covered, and bids must fit in what is left.');
  return out;
}

export function pitGuards(cfg: SeasonConfig): string[] {
  return cfg.pit.benchKeepsDamage
    ? ['- A damaged part you take out mid-round keeps its damage on the bench: refitting it later in the same round brings the damage back (spare undamaged units are used first). Everything is repaired between rounds.']
    : [];
}

export function dealGuards(cfg: SeasonConfig): string[] {
  const d = cfg.deals;
  const out = [`- A \`damage\` or \`kill\` target must be a third team: not the recipient and not you.`];
  if ((d.minAmount ?? 1) > 1 || (d.minDamage ?? 1) > 1) out.push(`- Every deal carries at least ${d.minAmount ?? 1} cr; a \`damage\` contract needs \`min\` ≥ ${d.minDamage ?? 1}.`);
  if (d.spareProRata) out.push(`- \`spare\` is pro-rated: if the recipient is knocked out before the sparing window ends (the sender out, or fewer than ${d.minBots} bots left), it earns only the share of the window it was still fighting.`);
  if (d.pactVictimShare !== undefined && d.pactVictimShare < 1) out.push(`- A pact breaker forfeits its whole bond: ${pct(d.pactVictimShare)} goes to the betrayed team, the rest is a league fine.`);
  return out;
}

export function textGuards(cfg: SeasonConfig): string {
  const m = cfg.messages;
  return `Words are counted as runs of letters or digits ("a-b-c" is three words); public texts are reduced to one plain line (line breaks, invisible characters and markup removed) and limited to ${m.charsPerWord ?? 12} characters per allowed word.`;
}

export const FILE_RULE = 'League integrity rule: you may open only your own briefing, `rulebook.md` and your own decision file. Every other file in the season folder (state.json, show.json, replays, other teams\' briefings and decisions) is off-limits; decisions are simultaneous and sealed. **The league audits file access: opening any other season file forfeits your team\'s points for that battle.**';
