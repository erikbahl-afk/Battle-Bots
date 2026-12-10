// Engine rules principals must know, for the rulebook. The balance stream owns the wording: if src/lab/NOTES.md has a
// section whose heading starts with "Rulebook" (e.g. "## Rulebook paragraph"), its body is used verbatim; otherwise a
// condensed list taken from the lab notes' change log (window 3) is used.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const FALLBACK = [
  '- **Overtime:** once sudden death starts, all damage (weapons, collisions, wall slams, hazards) ramps up every second (×3 after 10 s, ×5 after 20 s, cap ×8), and nothing heals: repair nanites, repair pads and zones and shield regeneration stop.',
  '- **Passivity clock:** a bot that has dealt no damage for 15 s takes progressively more damage (up to ×3) until it lands a hit ("warned for passivity"). Hiding is not a plan.',
  '- **Wall pin:** a bot lifted by a wedge or lifter and pressed against a wall or block is ground against it (about 45 damage per second, credited to the lifter).',
  '- **Flipped bots can be counted out:** a flipped bot without a self-righting mechanism (srimech), an invertible chassis or a gyro may take several seconds to right itself and is counted out about a third of the time. The srimech is the answer.',
  '- **Counter-armour wears by fit:** a plate matched to the damage type it blocks wears much more slowly than a mismatched one, so the right plate on the right side really soaks that weapon.',
];

/** Lines for the rulebook's engine-rules section. */
export function engineRuleLines(root = process.cwd()): { lines: string[]; source: 'lab' | 'fallback' } {
  const p = join(root, 'src', 'lab', 'NOTES.md');
  if (existsSync(p)) {
    const text = readFileSync(p, 'utf8');
    const m = /^##+\s*Rulebook[^\n]*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/im.exec(text);
    if (m && m[1].trim()) return { lines: m[1].trim().split('\n'), source: 'lab' };
  }
  return { lines: FALLBACK, source: 'fallback' };
}
