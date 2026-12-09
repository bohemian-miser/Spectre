/**
 * A rule's stability results packed one fixed-width record per
 * combination, for rules too large to list (`circuit-classes/stability-index.ts`
 * writes them, the Stability page looks one combination up).
 *
 * Combinations are numbered in mixed radix, digit i running over
 * `counts[i]` options, the first digit most significant (the order of
 * `combosOf`). The records of the combinations sharing their first two
 * digits form one chunk, `<d0><d1>.bin.gz`, in that order.
 *
 * A record is `RECORD` bytes, little-endian:
 *
 * | bytes | field |
 * | --- | --- |
 * | 0 | L0 (255: none) |
 * | 1 | p (0: none) |
 * | 2 | catalogue check (bits 0–1: none, pass, neighbour, fail), infinite strands (bits 2–3: none, yes, no, open), a check failed (bit 4) |
 * | 3 | last level of the full metatiles compared, + 1 (0: not compared) |
 * | 4–5 | levels with a corner-loop, one bit per level 0 to 15 |
 * | 6–7 | reduced crossings at the last level built |
 * | 8–9 | catalogue size (65535: none) |
 * | 10–13 | lines that close always, never, depends, depends and reach a growing cycle (255: none) |
 * | 14 | most corner-loops at any level built |
 * | 15 | levels built |
 */

export const RECORD = 16;

export type Verify = 'pass' | 'neighbour' | 'fail';
export type Infinite = 'yes' | 'no' | 'open';

export interface Packed {
  readonly L0: number | null;
  readonly p: number | null;
  readonly verify: Verify | null;
  readonly infinite: Infinite | null;
  readonly failed: boolean;
  /** −1 when not compared. */
  readonly commute: number;
  readonly loopLevels: readonly number[];
  readonly crossings: number;
  readonly catalogue: number | null;
  readonly always: number | null;
  readonly never: number | null;
  readonly depends: number | null;
  readonly dependsGrowing: number | null;
  readonly cornerLoops: number;
  readonly levels: number;
}

const VERIFY: readonly (Verify | null)[] = [null, 'pass', 'neighbour', 'fail'];
const INFINITE: readonly (Infinite | null)[] = [null, 'yes', 'no', 'open'];

function fit(x: number, max: number, name: string): number {
  if (!Number.isInteger(x) || x < 0 || x > max) throw new Error(`${name} ${x} does not fit in a record`);
  return x;
}

export function packRecord(v: DataView, at: number, x: Packed): void {
  v.setUint8(at, x.L0 === null ? 255 : fit(x.L0, 254, 'L0'));
  v.setUint8(at + 1, x.p === null ? 0 : fit(x.p, 255, 'p'));
  v.setUint8(at + 2, VERIFY.indexOf(x.verify) | (INFINITE.indexOf(x.infinite) << 2) | (x.failed ? 16 : 0));
  v.setUint8(at + 3, fit(x.commute + 1, 255, 'commute'));
  let mask = 0;
  for (const l of x.loopLevels) mask |= 1 << fit(l, 15, 'corner-loop level');
  v.setUint16(at + 4, mask, true);
  v.setUint16(at + 6, fit(x.crossings, 65535, 'crossings'), true);
  v.setUint16(at + 8, x.catalogue === null ? 65535 : fit(x.catalogue, 65534, 'catalogue'), true);
  ([['always', x.always], ['never', x.never], ['depends', x.depends], ['dependsGrowing', x.dependsGrowing]] as const).forEach(([name, n], k) => v.setUint8(at + 10 + k, n === null ? 255 : fit(n, 254, name)));
  v.setUint8(at + 14, fit(x.cornerLoops, 255, 'corner-loops'));
  v.setUint8(at + 15, fit(x.levels, 255, 'levels'));
}

export function unpackRecord(v: DataView, at: number): Packed {
  const flags = v.getUint8(at + 2), mask = v.getUint16(at + 4, true);
  const n = (k: number): number | null => { const x = v.getUint8(at + k); return x === 255 ? null : x; };
  const cat = v.getUint16(at + 8, true);
  return {
    L0: n(0),
    p: v.getUint8(at + 1) || null,
    verify: VERIFY[flags & 3],
    infinite: INFINITE[(flags >> 2) & 3],
    failed: (flags & 16) !== 0,
    commute: v.getUint8(at + 3) - 1,
    loopLevels: Array.from({ length: 16 }, (_, l) => l).filter((l) => mask & (1 << l)),
    crossings: v.getUint16(at + 6, true),
    catalogue: cat === 65535 ? null : cat,
    always: n(10),
    never: n(11),
    depends: n(12),
    dependsGrowing: n(13),
    cornerLoops: v.getUint8(at + 14),
    levels: v.getUint8(at + 15),
  };
}

/** The chunk a combination is in, its place there, and how many records the chunk has. */
export function chunkOf(combo: string, counts: readonly number[]): { chunk: string; at: number; size: number } {
  if (combo.length !== counts.length) throw new Error(`a combination of this rule has ${counts.length} digits`);
  let at = 0, size = 1;
  for (let i = 2; i < counts.length; i++) {
    const d = Number(combo[i]);
    if (!(d < counts[i])) throw new Error(`digit ${i + 1} is at most ${counts[i] - 1}`);
    at = at * counts[i] + d;
    size *= counts[i];
  }
  for (let i = 0; i < 2; i++) if (!(Number(combo[i]) < counts[i])) throw new Error(`digit ${i + 1} is at most ${counts[i] - 1}`);
  return { chunk: combo.slice(0, 2), at, size };
}

/** The bytes of a chunk, gunzipped unless the server already did. */
export async function unpackBytes(bytes: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  if (head[0] !== 0x1f || head[1] !== 0x8b) return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}
