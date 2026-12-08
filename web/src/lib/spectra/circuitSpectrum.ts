/**
 * The spectrum of a combination's circuits, from its depoked metatiles.
 *
 * Once the depoked metatiles repeat (level n₀ + p has those of level n₀),
 * the tile counts of the lines at levels n₀ + jp are Bʲv for one integer
 * matrix B and vector v (`catalogue.ts`). The minimal polynomial of B on v
 * (`linePoly`) is the recurrence every line count satisfies, and every
 * circuit class's tile counts satisfy a divisor of it (`ClassSpectrum.poly`,
 * the shortest one). The largest root of that divisor is the class's
 * growth per period; its p-th root is the growth per level, and
 *
 *     D = 2 ln(growth per level) / ln(4 + √15)
 *
 * is the dimension of the circuits of that class: their length against
 * their width, which grows by √(4 + √15) per level.
 */
import { Borders } from '../hierarchy/borders';
import { catalogue, classCount, type Catalogue } from '../hierarchy/catalogue';
import type { Circuit } from '../hierarchy/tileCount';
import { factor, minimalDivisor, type Factor, type Poly } from './poly';
import { dimensionOf, spectralRadius } from './roots';

export interface ClassSpectrum {
  /** First level the class closes at; it closes again every `period` levels. */
  readonly first: number;
  readonly kind: Circuit['kind'];
  /** Shortest recurrence of its tile counts: a divisor of `linePoly`. */
  readonly poly: Poly;
  /** Tile counts at first, first + p, first + 2p, first + 3p. */
  readonly counts: readonly bigint[];
  /** How many classes have this first level, kind and counts. */
  readonly copies: number;
  readonly perLevel: number;
}

export interface ComboSpectrum {
  readonly rule: string;
  readonly combo: string;
  readonly start: number;
  readonly period: number;
  /** Lines of the repeating metatiles. */
  readonly lines: number;
  readonly linePoly: Poly;
  readonly lineFactors: readonly Factor[];
  /** Growth per level of the line counts: the largest root of `linePoly`, to the 1/p. */
  readonly linePerLevel: number;
  readonly classes: readonly ClassSpectrum[];
  /** Growth per level of the fastest circuit class (1 when every class keeps its size). */
  readonly circuitPerLevel: number;
  /** The fastest class's recurrence, factored. */
  readonly circuitFactors: readonly Factor[];
  readonly dimension: number;
  /** Circuits closing at levels 0 to n₀, and the largest of them. */
  readonly below: number;
  readonly belowLargest: bigint;
}

/** a(j + k) = Σ rec[i] a(j + i)  ⇔  xᵏ − Σ rec[i] xⁱ. */
export const recurrencePoly = (rec: readonly bigint[]): bigint[] => [1n, ...[...rec].reverse().map((c) => -c)];

const MAX_LEVEL = 16;

/** The depoked borders built until they repeat; null if they have not by `MAX_LEVEL`. */
export function repeatingBorders(rule: readonly number[], combo: string): { borders: Borders; cat: Catalogue } | null {
  const borders = new Borders(rule, combo, { depoked: true });
  for (let l = 1; !borders.repeat() && l <= MAX_LEVEL; l++) borders.state(l);
  const cat = catalogue(borders);
  return cat ? { borders, cat } : null;
}

export function comboSpectrum(rule: readonly number[], combo: string): ComboSpectrum | null {
  const built = repeatingBorders(rule, combo);
  if (!built) return null;
  const { cat } = built;
  const linePoly = recurrencePoly(cat.recurrence);
  const { factors: lineFactors } = factor(linePoly);
  const k = linePoly.length - 1, p = cat.period;
  const byKey = new Map<string, ClassSpectrum>();
  for (const c of cat.classes) {
    const a = Array.from({ length: 2 * k }, (_, j) => classCount(cat, c, j));
    const poly = minimalDivisor(lineFactors, a);
    const key = `${c.first}|${c.kind}|${a.join(',')}`;
    const hit = byKey.get(key);
    if (hit) { byKey.set(key, { ...hit, copies: hit.copies + 1 }); continue; }
    byKey.set(key, { first: c.first, kind: c.kind, poly, counts: a.slice(0, 4), copies: 1, perLevel: Math.pow(spectralRadius(poly), 1 / p) });
  }
  const classes = [...byKey.values()];
  const fastest = classes.reduce<ClassSpectrum | null>((m, c) => (!m || c.perLevel > m.perLevel + 1e-9 ? c : m), null);
  const circuitPerLevel = fastest ? fastest.perLevel : 1;
  const belowLargest = cat.below.reduce((m, c) => (c.circuit.tiles > m ? c.circuit.tiles : m), 0n);
  return {
    rule: rule.join(''),
    combo,
    start: cat.start,
    period: p,
    lines: cat.lines,
    linePoly,
    lineFactors,
    linePerLevel: Math.pow(spectralRadius(linePoly), 1 / p),
    classes,
    circuitPerLevel,
    circuitFactors: fastest ? factor(fastest.poly).factors : [],
    dimension: dimensionOf(circuitPerLevel),
    below: cat.below.length,
    belowLargest,
  };
}

/**
 * What a combination's spectrum says, in four kinds:
 *  - `bounded`: every line keeps its size; finitely many circuit sizes;
 *  - `fractal`: circuits that grow, with dimension between 1 and 2;
 *  - `filling`: circuits keep their size and the lines grow with the area,
 *    so the strands that do not close fill the plane;
 *  - `growing`: lines grow slower than the area while circuits keep their size.
 */
export type SpectrumKind = 'bounded' | 'fractal' | 'filling' | 'growing';

export function spectrumKind(s: ComboSpectrum): SpectrumKind {
  if (s.circuitPerLevel > 1 + 1e-9) return 'fractal';
  if (s.linePerLevel <= 1 + 1e-9) return 'bounded';
  return Math.abs(s.linePerLevel - (4 + Math.sqrt(15))) < 1e-6 ? 'filling' : 'growing';
}
