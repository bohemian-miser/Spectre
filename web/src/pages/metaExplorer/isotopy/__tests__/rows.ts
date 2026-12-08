/** The saved measurements (`isotopy.jsonl`, written by `../report.ts`). */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { CurrentRow, IsotopyRow } from '../measure';

const all = readFileSync(fileURLToPath(new URL('./isotopy.jsonl', import.meta.url)), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as CurrentRow | IsotopyRow);
export const currentRows = all.filter((r): r is CurrentRow => r.what === 'current');
export const isotopyRows = all.filter((r): r is IsotopyRow => r.what === 'isotopy');
/** Every saved row is recomputed with ISOTOPY_DEEP=1; otherwise the cheap ones. */
export const DEEP = !!process.env.ISOTOPY_DEEP;
