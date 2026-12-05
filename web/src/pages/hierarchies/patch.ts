/**
 * The patch a hierarchy describes, for drawing the way the Explorer draws
 * the tiling.
 *
 * A hierarchy of height `h` names the circuit's first tile and its ancestors
 * up to a level-`h` supertile. The patch is that top supertile with the
 * circuit placed in it by its address. A level-7 supertile has over 800,000
 * tiles, so only the tiles near the circuit are drawn, and the ancestors on
 * the path from the tile to the top as outlines (the X-ray).
 *
 * The drawing's frame puts the circuit's first tile at the origin the same way
 * in every hierarchy (`anchor: 'circuit'`), so stepping between hierarchies
 * changes the surroundings round a fixed circuit; or keeps the top supertile
 * where the tiling puts it (`anchor: 'top'`), so two hierarchies that share
 * their upper levels draw those levels in one place.
 *
 * `groundOf` is the tiles near the circuit, or the supertiles `k` levels up
 * near the ring the circuit leaves when `k` layers are forgotten, laid over
 * the tiles they are made of. Every tile's pairing is split by the strand it
 * lies on, followed through the top supertile, so each can be drawn in the
 * colour of that strand.
 */
import { addressFromId, flatten, idOf, inv, mul, transPt, typeAt, type Address, type Affine, type HexType, type MetaNode, type StrandState, type TileNode } from '../../core';
import { HEX_OUTLINE, chordD, nodeAt, placeNear, pointOnEdge, strandPathD, tileCentre, tilesAround, xformInRoot, type BoardWorld, type PlacedTile } from '../../lib/hexBoard';
import { boxOfPoints, expandBox, type Box } from '../../lib/viewport';
import { strandFrom, type Walker } from '../breakdowns/lift';
import { placedIn, supertilesOf } from '../breakdowns/starts';
import { outlineOf } from '../explorer/xray';
import { fit } from './drawing';
import { CAP, circuitKey, tilesOf, type Removed } from './outcomes';
import { stackOf } from './stacks';

const IDENTITY: Affine = [1, 0, 0, 0, 1, 0];

export type Anchor = 'circuit' | 'top';

/** The outline of one supertile the circuit's first tile sits in. */
export interface Xray { readonly level: number; readonly type: HexType; readonly d: string; readonly box: Box; /** Its highest point, for a label. */ readonly top: { readonly x: number; readonly y: number } }

export interface Patch {
  readonly text: string;
  readonly world: BoardWorld;
  /** Where the top supertile's frame is drawn. */
  readonly frame: Affine;
  /** The circuit's tiles in order, addressed under the top supertile. */
  readonly states: readonly StrandState[];
  /** The circuit's tiles, each once, placed in the drawing. */
  readonly tiles: readonly (PlacedTile & { readonly address: Address })[];
  readonly strand: string;
  /** The circuit's key, as the results name circuits. */
  readonly key: string;
  readonly box: Box;
  /** Levels 1 to the top. */
  readonly xray: readonly Xray[];
}

export const ancestor = (a: Address, level: number): Address => ({ leaf: typeAt(a, level), path: a.path.slice(level) });
const loopD = (pts: readonly { x: number; y: number }[]): string => `M${pts.map((p) => `${p.x.toFixed(3)} ${p.y.toFixed(3)}`).join('L')}Z`;

/** The outline of a node, placed by `x`, as a path and its box. */
export function outlineD(node: TileNode, x: Affine): { d: string; box: Box; top: { x: number; y: number } } {
  const pts = outlineOf(node, 'hex').full.map((p) => transPt(x, p));
  return { d: loopD(pts), box: boxOfPoints(pts), top: pts.reduce((a, p) => (p.y < a.y ? p : a), pts[0]) };
}

/** The circuit in hierarchy `text`, in the frame `anchor` names; null when the circuit does not close in it. */
export function patchOf(walker: Walker, first: StrandState, text: string, tiles: number, anchor: Anchor): Patch | null {
  const stack = stackOf(text);
  if (!stack?.length) return null;
  const strand = placedIn(walker, first, stack, tiles + 1);
  if (strand.end !== 'circuit') return null;
  const states = strand.states;
  const world: BoardWorld = { root: stack[stack.length - 1].parent, level: stack.length, startId: '' };
  const frame = anchor === 'top' ? IDENTITY : inv(xformInRoot(world, idOf(states[0].address)));
  const placed = new Map<string, PlacedTile & { address: Address }>();
  for (const st of states) {
    const id = idOf(st.address);
    if (!placed.has(id)) placed.set(id, { id, type: st.address.leaf, xform: mul(frame, xformInRoot(world, id)), address: st.address });
  }
  const steps = states.map((st) => ({ type: st.address.leaf, entry: st.entry, exit: walker.exits[st.address.leaf][st.entry], xform: placed.get(idOf(st.address))!.xform }));
  const xray: Xray[] = [];
  for (let level = 1; level <= stack.length; level++) {
    const { node, x } = nodeAt(world, idOf(ancestor(states[0].address, level)));
    xray.push({ level, type: node.type as HexType, ...outlineD(node, mul(frame, x)) });
  }
  return {
    text, world, frame, states, tiles: [...placed.values()], strand: strandPathD(steps, walker.subset), key: circuitKey(strand.word),
    box: expandBox(boxOfPoints([...placed.values()].map((t) => tileCentre(t.xform))), 1.2), xray,
  };
}

/** Where a strand through the drawing ends, or 'unknown' when the walking budget ran out first. */
export type End = 'circuit' | 'open' | 'cap' | 'unknown';

/** The chords of one strand (or one kind of strand) in the tiles drawn. */
export interface Chords { readonly key: string; readonly end: End; readonly length: number; readonly d: string }

export interface Ground {
  /** 0: tiles; `k`: the supertiles `k` levels up. */
  readonly level: number;
  /** The tiles, one path per type. */
  readonly tiles: readonly { readonly type: HexType; readonly d: string }[];
  readonly count: number;
  /** Per strand key, every chord of the tiles drawn that lies on it. */
  readonly chords: readonly Chords[];
  /** For supertiles: the similarity that lays the tiling `level` up over the tiles. */
  readonly by: Affine;
  /** For supertiles: a hexagon's side on the drawing. */
  readonly size: number;
}

interface Drawn extends PlacedTile { readonly address: Address }

/**
 * Every chord of `tiles`, grouped by the strand it lies on. `known` gives
 * strands already followed (chord `${id}/${edge}` to key); the others are
 * followed from the tiles until `budget` tiles have been walked.
 */
function chordsOf(walker: Walker, tiles: readonly Drawn[], known: ReadonlyMap<string, { key: string; end: End; length: number }>, budget: number): Chords[] {
  const ids = new Set(tiles.map((t) => t.id));
  const on = new Map(known);
  let walked = 0;
  const mark = (states: readonly StrandState[], what: { key: string; end: End; length: number }): void => {
    walked += states.length;
    for (const st of states) {
      const id = idOf(st.address);
      if (!ids.has(id)) continue;
      on.set(`${id}/${st.entry}`, what).set(`${id}/${walker.exits[st.address.leaf][st.entry]}`, what);
    }
  };
  const unknown = { key: 'unknown', end: 'unknown' as End, length: 0 };
  const out = new Map<string, { key: string; end: End; length: number; d: string[] }>();
  for (const t of tiles) {
    for (let e = 0; e < 6; e++) {
      const x = walker.exits[t.type][e];
      if (x < e) continue;
      let what = on.get(`${t.id}/${e}`);
      if (!what && walked > budget) what = unknown;
      if (!what) {
        const s = strandFrom(walker, { address: t.address, entry: e }, CAP)!;
        what = { key: s.end === 'circuit' ? circuitKey(s.word) : s.end, end: s.end, length: s.states.length };
        mark(s.states, what);
        if (s.end !== 'circuit') mark(strandFrom(walker, { address: t.address, entry: x }, CAP)!.states, what);
      }
      const a = pointOnEdge(t.type, walker.subset, e), b = pointOnEdge(t.type, walker.subset, x);
      if (!a || !b) continue;
      let g = out.get(what.key);
      if (!g) out.set(what.key, g = { ...what, d: [] });
      g.d.push(chordD(t.xform, t.type, a, b));
    }
  }
  return [...out.values()].map((g) => ({ key: g.key, end: g.end, length: g.length, d: g.d.join(' ') }));
}

export const byType = (tiles: readonly PlacedTile[]): { type: HexType; d: string }[] => {
  const m = new Map<HexType, string[]>();
  for (const t of tiles) {
    const pts = [0, 1, 2, 3, 4, 5].map((i) => transPt(t.xform, HEX_OUTLINE[i]));
    (m.get(t.type) ?? m.set(t.type, []).get(t.type)!).push(loopD(pts));
  }
  return [...m].map(([type, d]) => ({ type, d: d.join('') }));
};

/** Tiles drawn round the circuit, and the most of them. */
const REACH = 6;
const MOST = 2500;
/** Tiles walked along strands to colour the chords drawn. */
const WALK = 120000;

/** The tiles of the top supertile near the circuit. */
export function groundOf(walker: Walker, patch: Patch): Ground {
  const depth = Math.min(3, patch.world.level);
  const all: Drawn[] = [];
  for (const t of placeNear(patch.world, patch.tiles.map((x) => x.id), depth).values()) all.push({ ...t, xform: mul(patch.frame, t.xform), address: addressFromId(patch.world.root, t.id) });
  const near = tilesAround(all, patch.tiles, REACH, MOST, new Set()) as Drawn[];
  return { level: 0, tiles: byType(near), count: near.length, chords: chordsOf(walker, near, new Map(), WALK), by: IDENTITY, size: 1 };
}

const centres = new WeakMap<TileNode, { x: number; y: number }>();
/** The mean of a node's tiles' centres, in its frame. */
function centreOf(node: TileNode): { x: number; y: number } {
  let c = centres.get(node);
  if (!c) {
    const insts = flatten(node);
    c = insts.reduce((a, i) => { const p = tileCentre(i.xform); return { x: a.x + p.x / insts.length, y: a.y + p.y / insts.length }; }, { x: 0, y: 0 });
    centres.set(node, c);
  }
  return c;
}

/**
 * The supertiles `k` levels up near the circuit's own, as tiles of the tiling
 * `k` levels up laid over the tiles they are made of, with every chord split
 * by the strand it lies on; the strands through the ring left (`removed`)
 * are known already. Null when the top supertile has too few of them to lay
 * them by.
 */
export function groundUp(walker: Walker, patch: Patch, k: number, removed: Removed): Ground | null {
  const top = patch.world.level;
  if (k < 1 || k > top) return null;
  const worldK: BoardWorld = { root: patch.world.root, level: top - k, startId: '' };
  const own = [...supertilesOf(patch.states, k).values()];
  const ownIds = own.map(idOf);
  const placed = placeNear(worldK, ownIds, Math.min(3, top - k));
  const ownPlaced = ownIds.map((id) => placed.get(id)!).filter(Boolean);
  const near = tilesAround(placed.values(), ownPlaced, 4.5, 1500, new Set());
  if (near.length < 3) return null;
  // each supertile's hexagon onto the middle of its tiles
  const from = near.map((t) => tileCentre(t.xform));
  const to = near.map((t) => { const n = nodeAt(patch.world, t.id); return transPt(mul(patch.frame, n.x), centreOf(n.node)); });
  const plain = fit(from, to, false), flipped = fit(from, to, true);
  const by = flipped.miss < plain.miss ? flipped.by : plain.by;
  const tiles: Drawn[] = near.map((t) => ({ id: t.id, type: t.type, xform: mul(by, t.xform), address: addressFromId(patch.world.root, t.id) }));
  const known = new Map<string, { key: string; end: End; length: number }>();
  for (const t of removed.through) {
    const what = { key: t.key, end: t.end, length: t.length };
    for (const run of tilesOf(walker, t)) for (const st of run.states) known.set(`${idOf(st.address)}/${st.entry}`, what).set(`${idOf(st.address)}/${walker.exits[st.address.leaf][st.entry]}`, what);
  }
  return { level: k, tiles: byType(tiles), count: tiles.length, chords: chordsOf(walker, tiles, known, WALK), by, size: Math.hypot(by[0], by[3]) };
}


/** The circuit on its own tiles, its first tile placed as `patchOf` places it, for the page's head. */
export function circuitPicture(walker: Walker, found: { root: HexType; id: string; entry: number }, tiles: number): { tiles: { type: HexType; d: string }[]; strand: string; box: Box } | null {
  const s = strandFrom(walker, { address: addressFromId(found.root, found.id), entry: found.entry }, tiles + 1);
  if (!s || s.end !== 'circuit') return null;
  const world: BoardWorld = { root: found.root, level: s.states[0].address.path.length, startId: '' };
  const frame = inv(xformInRoot(world, idOf(s.states[0].address)));
  const at = new Map<string, PlacedTile>();
  for (const st of s.states) { const id = idOf(st.address); if (!at.has(id)) at.set(id, { id, type: st.address.leaf, xform: mul(frame, xformInRoot(world, id)) }); }
  const steps = s.states.map((st) => ({ type: st.address.leaf, entry: st.entry, exit: walker.exits[st.address.leaf][st.entry], xform: at.get(idOf(st.address))!.xform }));
  const pts = [...at.values()].flatMap((t) => HEX_OUTLINE.map((q) => transPt(t.xform, q)));
  return { tiles: byType([...at.values()]), strand: strandPathD(steps, walker.subset), box: expandBox(boxOfPoints(pts), 0.4) };
}

/** The supertiles `k` levels up that a node's children are, outlined, placed as `patch` places them; `slot` is the child the circuit is in. */
export function childrenOf(patch: Patch, level: number): { d: string; slot: number }[] {
  const { node, x } = nodeAt(patch.world, idOf(ancestor(patch.states[0].address, level)));
  if (node.kind === 'leaf') return [];
  return (node as MetaNode).children.map((c) => ({ d: outlineD(c.node, mul(mul(patch.frame, x), c.xform)).d, slot: c.pos }));
}
