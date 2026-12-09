// Public engine API. Everything outside src/engine imports from here.
import type { BattleConfig, BattleResult, BattleRules, Replay } from '../shared/types';
import { runBattleImpl } from './battle';

export { buildStats, validateBuild, slotList, freshCondition, starterBuild } from './build';
export { validateTactics, DEFAULT_TACTICS } from './brain/validate';

export const DEFAULT_RULES: BattleRules = {
  placement: [10, 6, 4, 2, 1, 0],
  killPoints: 2,
  damagePool: 10,
  bounty: [3, 1],
  multiplier: 1,
  countOut: 8,
};

export interface BattleOutput {
  result: BattleResult;
  /** null when config.record is false. */
  replay: Replay | null;
}

/** Run one battle to completion. Deterministic for a given config. */
export function runBattle(config: BattleConfig): BattleOutput {
  return runBattleImpl(config);
}
