// External (LLM) manager loop — implemented in stage 2.
import type { TeamId } from '../shared/types';
import type { SeasonConfig } from './config';
export function cmdInit(_id: string, _seed: number, _cfg: SeasonConfig): void { throw new Error('not implemented yet'); }
export function cmdStep(_id: string, _force: boolean): void { throw new Error('not implemented yet'); }
export function cmdStatus(_id: string): void { throw new Error('not implemented yet'); }
export function cmdValidate(_id: string, _team: TeamId, _file?: string): number { throw new Error('not implemented yet'); }
