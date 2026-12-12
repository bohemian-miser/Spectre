/**
 * Measures the Meta Explorer's morph and the isotopy, one JSON row per
 * supertile type and level.
 *
 *   vite-node src/pages/metaExplorer/isotopy/report.ts -- <out.jsonl> <what> <rule> <combination> <first level> <last level> [type]
 *
 * `what` is `current` (the morph as drawn, raw and depoked) or `isotopy`.
 * Rows are appended. `__tests__/isotopy.jsonl` holds the saved ones and the
 * tests recompute them.
 */
import { appendFileSync } from 'node:fs';
import { HEX_TYPES, type HexType } from '../../../core';
import { Borders } from '../borders';
import { currentRow, isotopyRow } from './measure';

const [out, what, rule, combo, first, last, only] = process.argv.slice(2).filter((a) => a !== '--');
const borders = new Borders([...rule].map(Number), combo);
for (let level = Number(first); level <= Number(last); level++) for (const type of HEX_TYPES) {
  if (only && only !== type) continue;
  const rows = what === 'current' ? [currentRow(borders, level, type as HexType, false), currentRow(borders, level, type as HexType, true)] : [isotopyRow(borders, level, type as HexType)];
  for (const row of rows) appendFileSync(out, `${JSON.stringify(row)}\n`);
}
