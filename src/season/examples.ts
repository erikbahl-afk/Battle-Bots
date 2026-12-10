// Briefing examples that do not teach one pattern: three contrasting tactics styles (brawler, kiter, controller),
// varied per team and battle, each validated against the team's exact bot.
import { CATALOG } from '../data/catalog';
import { slotList, validateTactics } from '../engine/index';
import { Rng, hashStr } from '../shared/rng';
import type { BotBuild, ControllerDef, Tactics, TeamId, WeaponDef } from '../shared/types';

export interface StyleExample {
  style: string;
  idea: string;
  tactics: Tactics;
}

/** Three short, clearly different programs for this bot (only the ones that validate are returned). */
export function styleExamples(build: BotBuild, team: TeamId, salt: string): StyleExample[] {
  const rng = new Rng(hashStr(`${salt}:${team}:styles`));
  const weapons = slotList(build).filter((x) => x.def.category === 'weapon').map((x) => x.def as WeaponDef);
  const longest = Math.max(4, ...weapons.map((w) => w.range ?? 0));
  const kiteRange = Math.round(Math.min(14, Math.max(6, longest * 0.8)));
  const mainTarget = rng.pick(['strongest', 'heaviest', 'leader', 'threat']);
  const kiteTarget = rng.pick(['weakest', 'isolated', 'leader', 'farthest']);
  const lurk = rng.pick(['cover', 'corner', 'wall']);
  const waitUntil = rng.pick([15, 20, 25, 30]);
  const ex: StyleExample[] = [
    {
      style: 'Brawler',
      idea: 'goes looking for the biggest fight and stays in it',
      tactics: {
        name: 'Iron Hug',
        rules: [
          { if: 'has(exposed) && dist(exposed) < 6', do: { move: 'flank', target: 'exposed', side: 'rear' }, label: 'Take the open back' },
          { if: 'heat > 0.85', do: { move: 'orbit', target: 'nearest', range: 4 }, label: 'Cool off circling' },
          { if: 'true', do: { move: 'charge', target: mainTarget }, label: `Charge the ${mainTarget}` },
        ],
      },
    },
    {
      style: 'Kiter',
      idea: 'never lets anyone touch it and chips at one victim',
      tactics: {
        name: 'Long Leash',
        rules: [
          { if: 'dist(nearest) < 4', do: { move: 'evade' }, label: 'Too close: break away' },
          { if: 'hull < 0.4', do: { move: 'retreat', to: 'far', fire: 'all' }, label: 'Shoot while backing off' },
          { if: 'true', do: { move: 'kite', target: kiteTarget, range: kiteRange }, label: `Hold ${kiteRange} m from the ${kiteTarget}` },
        ],
      },
    },
    {
      style: 'Controller / ambusher',
      idea: 'waits out the opening brawl, then uses the arena and the wounded',
      tactics: {
        name: 'Quiet Corner',
        rules: [
          { if: `time < ${waitUntil} && hostiles >= 4`, do: { move: 'hold', to: lurk }, label: `Wait in the ${lurk}` },
          { if: 'has(edge) && dist(edge) < 8', do: { move: 'shove', target: 'edge', to: 'hazard' }, label: 'Push the edge bot in' },
          { if: 'has(engaged)', do: { move: 'stalk', target: 'engaged', range: 3, fire: 'all' }, label: 'Feed on a fight' },
          { if: 'true', do: { move: 'guard', to: 'center', range: 6 }, label: 'Own the middle' },
        ],
      },
    },
  ];
  const ct = CATALOG[build.controller] as ControllerDef | undefined;
  const max = Math.max(1, ct?.maxRules ?? 3);
  const out: StyleExample[] = [];
  for (const e of ex) {
    // Keep the catch-all last rule when the controller allows fewer rules.
    const rules = e.tactics.rules.length > max ? [...e.tactics.rules.slice(0, max - 1), e.tactics.rules[e.tactics.rules.length - 1]] : e.tactics.rules;
    const t = { ...e.tactics, rules };
    if (validateTactics(t, build).errors.length === 0) out.push({ ...e, tactics: t });
  }
  return out;
}

/** Markdown block for the diplomacy briefing. */
export function styleExamplesBlock(build: BotBuild, team: TeamId, salt: string, json: (x: unknown) => string): string[] {
  const ex = styleExamples(build, team, salt);
  if (!ex.length) return [];
  const out = ['### Three contrasting styles (format references only — none of them is "the right way"; write your own)'];
  for (const e of ex) out.push(`**${e.style}** — ${e.idea}:`, '```json', json(e.tactics), '```');
  out.push('');
  return out;
}
