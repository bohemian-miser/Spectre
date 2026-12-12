/**
 * Writes the long-line report of one combination as JSON
 * (src/pages/substructure/report.ts), the fixture
 * src/pages/substructure/__tests__/long-lines.json is made of.
 *
 *   NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/long-lines-report.ts -- 01234568 400420040 8 out.json
 */
import { writeFileSync } from 'node:fs';
import { levelsOf, report } from '../src/pages/substructure/report';

const [rule, combo, top, out] = process.argv.slice(2).filter((a) => a !== '--');
const r = report(levelsOf([...rule].map(Number), combo, Number(top)));
writeFileSync(out, JSON.stringify({ rule, combo, top: Number(top), ...r }));
console.log(`${rule} ${combo}: levels 0 to ${top}, crossings ${r.crossings.join(' ')}`);
