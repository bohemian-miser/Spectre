/**
 * Each circuit of a combination as an Explorer link and as the strand spec
 * `trail-scale/biggie.ts --spec` walks: the circuits of the build to a level,
 * and the ones above it that `tails-above.ts` found (its JSON's `above`).
 *
 *   node_modules/.bin/vite-node circuit-classes/circuit-links.ts -- <combo> [build level] [min tiles] [rule]
 *
 * Writes `circuit-classes/data/links/<rule>-<combo>.json`: per circuit its
 * tiles, level, type, family, the Explorer link and the spec.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeExplorerState } from '../src/core';
import type { Found } from '../src/pages/harmonics/found';
import { HarmonicsEngine, type CircuitInfo } from '../src/pages/harmonics/harmonicsJob';
import { explorerFirstTileHref } from '../src/pages/shapes/explorerLink';

const args = process.argv.slice(2).filter((a) => a !== '--');
const [combo = '110000001', lv = '11', mn = '1000', rule = '023468'] = args;
const subset = [...rule].map(Number);
const build = Number(lv), minTiles = Number(mn);

const H = new HarmonicsEngine({ family: 'hex', subset, combo, level: Math.min(build, 9) });
for (let l = 10; l <= build; l++) H.next();
const infos: CircuitInfo[] = [...H.result().circuits];

const tails = resolve(__dirname, `data/tails-above/${rule}-${combo}.json`);
if (existsSync(tails)) {
  const above: Found[] = JSON.parse(readFileSync(tails, 'utf8')).above;
  infos.push(...H.found(above, 1).map((f) => f.info));
} else {
  console.log(`no ${tails}: only the build's circuits`);
}

const out = infos
  .filter((c) => c.length >= minTiles)
  .map((c) => {
    const href = explorerFirstTileHref('https://bohemian-miser.github.io/Spectre/', { subset, combo }, c);
    const state = decodeExplorerState(new URLSearchParams(href.slice(href.indexOf('?') + 1)));
    return {
      tiles: c.length, level: c.level, type: c.type, family: c.family, href,
      spec: { subset, combo, chain: state.worldChain, seed: state.traceSeed },
    };
  });
for (const c of out) console.log(`${c.tiles.toLocaleString('en-US')} tiles, level ${c.level} ${c.type}, family ${c.family}`);
const dir = resolve(__dirname, 'data/links');
mkdirSync(dir, { recursive: true });
writeFileSync(resolve(dir, `${rule}-${combo}.json`), JSON.stringify(out, null, 1));
console.log(`wrote ${dir}/${rule}-${combo}.json`);
