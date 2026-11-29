/**
 * Prints the address machine of `walker-machine.ts` as a table: the PAIR rows
 * of a combination and the UP and DOWN rows of the hexagon substitution.
 *
 *   vite-node circuit-classes/walker-table.ts -- <rule> <combo>
 */
import { T, UP, DOWN, pairOf, upName, downName } from './walker-machine';

const [rule, combo] = process.argv.slice(2).filter((a) => a !== '--');
const pair = pairOf(rule, combo);
console.log(`# Address machine, hexagons, rule ${rule}, combination ${combo}`);
console.log('# Tape: cell 0 = tile type; cell k = (type of the level-k supertile, slot of the level-(k-1) one in it).');
console.log('# STEP(e) on cell 0 reads type T: go to UP(PAIR[T][e]) on cell 1.');
console.log('# UP(e) on cell k reads (P, s): "in s\' e\'" writes (P, s\') and goes to DOWN(child(P, s\'), e\') on cell k-1;');
console.log('#   "out j i/n" writes the mark i and goes to UP(j) on cell k+1.');
console.log('# DOWN(T, e) on cell k >= 1 reads the mark i and uses row [n-1-i/n]: writes (T, s), goes to DOWN(child(T, s), e\') on cell k-1.');
console.log('# DOWN(T, e) on cell 0 writes T and becomes STEP(e).');
console.log(`\n# PAIR: type entry>exit (${[...pair].filter((x) => x >= 0).length} rows)`);
T.forEach((t, ti) => { const r = [0, 1, 2, 3, 4, 5].filter((e) => pair[ti * 6 + e] >= 0).map((e) => `${e}>${pair[ti * 6 + e]}`); console.log(`${t}: ${r.join(' ')}`); });
console.log(`\n# UP: type slot edge -> result (${UP.filter(Boolean).length} rows)`);
UP.forEach((u, row) => { if (u) console.log(upName(row)); });
console.log(`\n# DOWN: type edge [row/n] -> slot edge (${DOWN.reduce((a, d) => a + d.length, 0)} rows)`);
DOWN.forEach((d, te) => d.forEach((_, i) => console.log(downName(te * 5 + i))));
