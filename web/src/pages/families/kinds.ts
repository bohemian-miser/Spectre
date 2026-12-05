/**
 * Kinds of circuit across a rule's combinations (`circuit-classes/families-kinds.ts`
 * writes the data): every family's foundational circuit as a ring form, so
 * families of different combinations whose circuits draw the same ring are
 * one kind, and the templates of its breakdown (`breakdowns/template.ts`),
 * which group kinds more coarsely.
 *
 * Pure: no React, no DOM.
 */
import { symmetryLabel, type Symmetry } from '../breakdowns/template';
import { unpackWord } from '../breakdowns/data';
import { DRAWINGS } from '../repeats/repeats';

/** One ring form. */
export interface Kind {
  /** Tiles. */
  readonly n: number;
  /** The largest k with ring = unit*k. */
  readonly k: number;
  /** The drawings other than forwards that give the same ring: bit i for `DRAWINGS[i]`. */
  readonly s: number;
  /** Slices all alike but one: how many, and the tiles that one differs in (rings of at most `cap` tiles). */
  readonly d?: readonly [slices: number, differs: number];
  /** The unit of the ring form, packed (`packWord`); rings of at most `wordCap` tiles. */
  readonly w?: string;
  /** Templates at depths 0 to `DEPTH`, as indices into `templates`; rings of at most `cap` tiles. */
  readonly t?: readonly number[];
  /** A hash of the ring form, for a ring past `wordCap` tiles. */
  readonly h?: string;
}

export interface KindsData {
  readonly rule: string;
  /** Rings past this many tiles are not cut into templates. */
  readonly cap: number;
  /** Rings past this many tiles keep no word. */
  readonly wordCap: number;
  readonly templates: readonly string[];
  readonly kinds: readonly Kind[];
  /** Per combination, each family as its Foundations id and its kind, in the order of its Foundations file's `found`. */
  readonly combos: Readonly<Record<string, readonly (readonly [id: number, kind: number])[]>>;
}

const TURNS = ['', 'R', 'r', 'S', 'l', 'L'];

/**
 * The turn word of a circuit given as `wordCodes` (type * 64 + entry edge *
 * 8 + exit edge per tile): a tile left by the edge opposite the one it is
 * entered by goes straight on, and each edge round from that turns a sixth.
 */
export function turnLetters(codes: ArrayLike<number>): string {
  let w = '';
  for (let i = 0; i < codes.length; i++) {
    const x = codes[i];
    const turn = TURNS[((((x & 7) - ((x >> 3) & 7)) % 6) + 6) % 6];
    if (!turn) throw new Error(`tile ${i} is left by the edge it is entered by`);
    w += turn;
  }
  return w;
}

export const symmetryOfKind = (k: Kind): Symmetry => ({
  repeat: k.k,
  same: DRAWINGS.filter((_, i) => (k.s >> i) & 1),
  ...(k.d && { near: { slices: k.d[0], differs: k.d[1] } }),
});

export const kindSymmetry = (k: Kind): string => symmetryLabel(symmetryOfKind(k));

/** The unit of a kind's ring, or null for a ring past the cap. */
export const unitOf = (k: Kind): string | null => (k.w === undefined ? null : unpackWord(k.w, k.n / k.k));

/** A family by its combination and its Foundations id. */
export interface FamilyRef {
  readonly combo: string;
  readonly id: number;
  readonly kind: number;
}

export type GroupBy = 'shape' | 'template';

export interface KindGroup {
  /** The ring form's index for `shape`; the template's text (or `NOT_CUT`) for `template`. */
  readonly key: string;
  readonly kinds: readonly number[];
  readonly families: readonly FamilyRef[];
  readonly combos: readonly string[];
  /** The smallest kind with a word, for the picture. */
  readonly example: number | null;
}

/** The template group of rings too long to be cut. */
export const NOT_CUT = '';

/** The template depth kinds are grouped by. */
export const TEMPLATE_DEPTH = 1;

/** Families grouped by kind or by template, those in the most combinations first, then the smallest. */
export function groupKinds(data: KindsData, by: GroupBy): KindGroup[] {
  const groups = new Map<string, { kinds: Set<number>; families: FamilyRef[]; combos: Set<string> }>();
  for (const [combo, list] of Object.entries(data.combos)) {
    for (const [id, kind] of list) {
      const k = data.kinds[kind];
      const key = by === 'shape' ? String(kind) : k.t ? data.templates[k.t[TEMPLATE_DEPTH]] : NOT_CUT;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { kinds: new Set(), families: [], combos: new Set() }));
      g.kinds.add(kind);
      g.families.push({ combo, id, kind });
      g.combos.add(combo);
    }
  }
  const out = [...groups].map(([key, g]): KindGroup => {
    const kinds = [...g.kinds].sort((a, b) => data.kinds[a].n - data.kinds[b].n || a - b);
    return { key, kinds, families: g.families, combos: [...g.combos].sort(), example: kinds.find((k) => data.kinds[k].w !== undefined) ?? null };
  });
  const size = (g: KindGroup): number => (g.example === null ? Infinity : data.kinds[g.example].n);
  return out.sort((a, b) => b.combos.length - a.combos.length || size(a) - size(b) || data.kinds[a.kinds[0]].n - data.kinds[b.kinds[0]].n);
}

/** A combination's families' kinds, by Foundations id. */
export const kindsIn = (data: KindsData, combo: string): Map<number, number> => new Map(data.combos[combo] ?? []);

/** Per kind, the combinations with a family of it. */
export function combosPerKind(data: KindsData): Map<number, number> {
  const out = new Map<number, number>();
  for (const list of Object.values(data.combos)) for (const k of new Set(list.map(([, kind]) => kind))) out.set(k, (out.get(k) ?? 0) + 1);
  return out;
}
