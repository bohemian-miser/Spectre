/** The infinite line: rule 128 with combination 010100000 has one strand, through every tile. */
import { periodicChain, type Chain } from './address';

export const LINE_RULE: readonly number[] = [1, 2, 8];
export const LINE_COMBO = '010100000';

/** A chain that repeats every two levels: a Delta in slot 1 of a Gamma in slot 7 of a Delta, and so on up. */
export const lineChain = (): Chain => periodicChain('Delta', [], [{ slot: 1, parent: 'Gamma' }, { slot: 7, parent: 'Delta' }]);
