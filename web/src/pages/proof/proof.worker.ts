/**
 * The Proof page's worker: every film (`scenes.ts`) and the grid of reduced
 * metatiles, one at a time, cheapest first, so the page draws each as it
 * comes.
 */
import { depokedLevels } from '../../lib/hierarchy/depoke';
import { sameState, type State } from '../period/period';
import type { Film } from './film';
import { acrossFilm, catalogueFilm, commuteFilms, cornerFilm, cornerLoopFilm, dependsFilms, depokeFilm, infiniteFilm, insideFilm, keptFilm, vertexFilm } from './scenes';

export const C258 = { rule: [2, 5, 8], combo: '001010110' };
export const C023 = { rule: [0, 2, 3, 4, 6, 8], combo: '110000001' };
export const C012 = { rule: [0, 1, 2, 3, 4, 5, 6, 8], combo: '400420040' };
export const C128 = { rule: [1, 2, 8], combo: '010100000' };

/** The reduced metatiles of a combination by level, and whether each level equals the one two above it. */
export interface Grid { readonly states: readonly State[]; readonly equal: readonly boolean[] }

/** What a film's caption is made from: words worked out with it. */
export type Facts = Readonly<Record<string, string | number | boolean | readonly unknown[]>>;

export type FromWorker =
  | { readonly type: 'film'; readonly key: string; readonly film: Film; readonly facts: Facts }
  | { readonly type: 'grid'; readonly grid: Grid }
  | { readonly type: 'none'; readonly key: string; readonly message: string }
  | { readonly type: 'error'; readonly key: string; readonly message: string };

type Scope = { postMessage(m: FromWorker): void };
const scope = globalThis as unknown as Scope;
const pause = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

const jobs: [string, () => void][] = [
  ['depoke', () => { const f = depokeFilm(C258, 1); scope.postMessage({ type: 'film', key: 'depoke', film: f, facts: { type: f.type, edge: f.edge } }); }],
  ['corner', () => { const f = cornerFilm(C023, 2); scope.postMessage({ type: 'film', key: 'corner', film: f, facts: { configs: f.configs } }); }],
  ['commute-depoke', () => {
    const x = commuteFilms(C258, 1);
    scope.postMessage({ type: 'film', key: 'commute-depoke-left', film: x.left, facts: { type: x.type, equal: x.equal } });
    scope.postMessage({ type: 'film', key: 'commute-depoke-right', film: x.right, facts: { type: x.type, equal: x.equal } });
  }],
  ['commute-corner', () => {
    const x = commuteFilms(C023, 1, { corners: 'circles' });
    scope.postMessage({ type: 'film', key: 'commute-corner-left', film: x.left, facts: { type: x.type, equal: x.equal } });
    scope.postMessage({ type: 'film', key: 'commute-corner-right', film: x.right, facts: { type: x.type, equal: x.equal } });
  }],
  ['grid', () => {
    const stack = depokedLevels(C023.rule, C023.combo, { corners: 'circles' });
    const states = Array.from({ length: 9 }, (_, l) => stack.state(l));
    scope.postMessage({ type: 'grid', grid: { states, equal: states.map((s, l) => l + 2 < states.length && sameState(s, states[l + 2])) } });
  }],
  ['inside', () => { const f = insideFilm(C258); scope.postMessage({ type: 'film', key: 'inside', film: f, facts: { level: f.level, type: f.type, circuits: f.circuits } }); }],
  ['across', () => { const f = acrossFilm(C258, 2); scope.postMessage({ type: 'film', key: 'across', film: f, facts: { type: f.type, edge: f.edge, other: f.other } }); }],
  ['vertex', () => { const f = vertexFilm(C258, 1); scope.postMessage({ type: 'film', key: 'vertex', film: f, facts: { config: f.config } }); }],
  ['kept', () => { const f = keptFilm(C012); scope.postMessage({ type: 'film', key: 'kept', film: f, facts: { level: f.level, closes: f.closes, open: f.open } }); }],
  ['corner-loop', () => {
    const f = cornerLoopFilm(C023);
    if (f) scope.postMessage({ type: 'film', key: 'corner-loop', film: f, facts: { level: f.level, config: f.config } });
    else scope.postMessage({ type: 'none', key: 'corner-loop', message: 'none found' });
  }],
  ['infinite', () => { const f = infiniteFilm(C128, 1); scope.postMessage({ type: 'film', key: 'infinite', film: f, facts: { cycle: f.cycle } }); }],
  ['depends', () => {
    const x = dependsFilms(C258, { level: 1, type: 'Phi', low: 1 });
    scope.postMessage({ type: 'film', key: 'depends-closes', film: x.closes, facts: { way: x.closing } });
    scope.postMessage({ type: 'film', key: 'depends-never', film: x.never, facts: { cycle: x.cycle } });
  }],
  ['catalogue', () => { const f = catalogueFilm(C023); scope.postMessage({ type: 'film', key: 'catalogue', film: f, facts: { config: f.config, rows: f.rows } }); }],
];

async function run(): Promise<void> {
  for (const [key, job] of jobs) {
    try { job(); } catch (e) { scope.postMessage({ type: 'error', key, message: e instanceof Error ? e.message : String(e) }); }
    await pause();
  }
}
void run();
