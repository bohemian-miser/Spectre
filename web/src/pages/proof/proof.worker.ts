/**
 * The Proof page's worker: every film (`scenes.ts`) and the grid of reduced
 * metatiles, one at a time, cheapest first, so the page draws each as it
 * comes.
 */
import { depokedLevels } from '../../lib/hierarchy/depoke';
import { sameState, type State } from '../period/period';
import { slowed, type Film } from './film';
import { acrossFilm, catalogueFilm, chainFilm, closedSearchFilm, failSearchFilm, commuteFilms, cornerFilm, dependsFilms, depokeFilm, infiniteFilm, insideFilm, keptFilm, pokeCase, pokeChain, vertexFilm } from './scenes';

export const C258 = { rule: [2, 5, 8], combo: '001010110' };
export const C023 = { rule: [0, 2, 3, 4, 6, 8], combo: '110000001' };
export const C012 = { rule: [0, 1, 2, 3, 4, 5, 6, 8], combo: '400420040' };
export const C128 = { rule: [1, 2, 8], combo: '010100000' };
export const C128B = { rule: [1, 2, 8], combo: '000100001' };

/** The commutation films play this many times slower than they are cut. */
export const COMMUTE_SLOW = 3;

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
  ['depoke', () => {
    const pc = pokeCase([C258, C023, C012, C128], [0, 1, 2]), f = depokeFilm(pc);
    const sides = (xs: typeof pc.top): string[] => xs.map((x) => `${x.type}.${x.edge}`);
    scope.postMessage({ type: 'film', key: 'depoke', film: f, facts: { rule: pc.combo.rule.join(''), combo: pc.combo.combo, level: pc.level, label: pc.label, top: f.top, bottom: f.bottom, topSides: sides(pc.top), bottomSides: sides(pc.bottom), topPair: pc.top[0].i, bottomPair: pc.bottom[0].i } });
  }],
  ['depoke-next', () => {
    const chain = pokeChain(pokeCase([C258, C023, C012, C128], [0, 1, 2])), next = chain[1], f = depokeFilm(next), c = chainFilm(chain);
    scope.postMessage({ type: 'film', key: 'depoke-next', film: f, facts: { label: next.label, top: next.top.map((x) => x.type), bottom: next.bottom.map((x) => x.type) } });
    scope.postMessage({ type: 'film', key: 'depoke-chain', film: c, facts: { pokes: c.pokes } });
  }],
  ['corner', () => { const f = cornerFilm(C023, 2); scope.postMessage({ type: 'film', key: 'corner', film: f, facts: { configs: f.configs } }); }],
  ['corner-search', () => { const f = closedSearchFilm(C023, 2); scope.postMessage({ type: 'film', key: 'corner-search', film: f, facts: { corners: f.corners, cases: f.cases.length } }); }],
  ['corner-fail', () => { const f = failSearchFilm(C128B); scope.postMessage({ type: 'film', key: 'corner-fail', film: f, facts: { rule: C128B.rule.join(''), combo: C128B.combo, corners: f.corners, level: f.level, closes: f.cases.filter((x) => x.closes).length, fails: f.cases.find((x) => !x.closes)!.config } }); }],
  ['commute-depoke', () => {
    const x = commuteFilms(C258, 1);
    scope.postMessage({ type: 'film', key: 'commute-depoke-left', film: slowed(x.left, COMMUTE_SLOW), facts: { type: x.type, equal: x.equal } });
    scope.postMessage({ type: 'film', key: 'commute-depoke-right', film: slowed(x.right, COMMUTE_SLOW), facts: { type: x.type, equal: x.equal } });
  }],
  ['commute-corner', () => {
    const x = commuteFilms(C023, 1, { corners: 'circles' });
    scope.postMessage({ type: 'film', key: 'commute-corner-left', film: slowed(x.left, COMMUTE_SLOW), facts: { type: x.type, equal: x.equal } });
    scope.postMessage({ type: 'film', key: 'commute-corner-right', film: slowed(x.right, COMMUTE_SLOW), facts: { type: x.type, equal: x.equal } });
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
