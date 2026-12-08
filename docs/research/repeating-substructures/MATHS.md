# Repeating substructures: definitions and proofs

A combination whose metatiles do not repeat may still contain a set of
strands that does: lines that decompose into lines of the same set at
every level, with the same picture every p levels once everything else is
deleted. This file defines such a set, proves what it gives, and reports
what a first computation finds. `web/src/pages/substructure/maths.ts`
computes every object defined here; `__tests__/maths.test.ts` checks every
number quoted.

## Definitions

The setting is `period.ts`. The **border** of a type T at level n is the
crossings on its six edges (`perEdge`) and the pairing `mate`. A
**crossing** is (T, j, i): crossing i along edge j, in border order. A
**line** is a crossing and its mate; a line with both ends on one edge is a
U-turn and counts. `step` makes the level-(n + 1) borders from the
level-n ones: each crossing on a parent's border is one crossing of one
child (`compose(...).border`), and each parent line is a chain of child
lines joined across the glued child edges.

Two edges **meet** when they can lie against each other somewhere in the
tiling: the list is `adjacencies()` in `harmonicProof/adjacency.ts`. When
edge j of a T meets edge jj of a U, both carry the same number m of
crossings, and crossing i of the first is the same point as crossing
m − 1 − i of the second.

**D1. Marking.** A marking of level n is a set M of crossings of the nine
level-n borders. A line is in M when both its ends are.

**D2. Closed.** M is closed when

- (mate) a crossing is in M exactly when its mate is, and
- (meet) for every pair of edges that meet, crossing i of one is in M
  exactly when crossing m − 1 − i of the other is.

(mate) says M is a set of whole lines. (meet) says a marked line continues
into a marked line in every neighbour that can be there.

**D3. The marking one level up.** A crossing on a parent's level-(n + 1)
border is marked when the child crossing it is made of is marked
(`induce`). Write M⁺ for it, and M⁺ᵏ for k steps.

**D4. Restricted metatile.** R(M)(T) is T's border with only the marked
crossings, renumbered 0, 1, 2, … in order along each edge, and each kept
crossing's mate renumbered with it (`restrict`). It is a border in the
sense of `period.ts`: crossings per edge and a pairing.

**D5. Repeats.** A closed marking M of level n **repeats with period p
from level n₁ ≥ n** when R(M⁺ᵏ) at level n₁ + p equals R(M⁺ᵏ) at level n₁
for all nine types (`sameState`: same crossings per edge, same pairs).

**D6. Sparse edge.** Edge kind y = (U, e) is sparse when the number of
level-n edges of kind y among the level-n edges that make up one
level-(n + k) edge stays bounded as k grows, whatever the kind of the
larger edge. Otherwise it is dense. The count is entry (x, y) of the k-th
power of the 54 × 54 matrix `partsMatrix()` (row x: the child edges
`edgeParts` lists for x).

**D7. Component.** The components of level n are the classes of the finest
partition of its crossings in which a crossing is with its mate and with
every crossing it meets (`components`). A component is the smallest closed
marking containing any one of its crossings.

**D8. Stationary, growing.** A closed marking is stationary when the
number of tiles its lines pass (`chords`) is bounded over all later
levels, and growing otherwise.

A **repeating substructure** is a closed marking that repeats (D5) and
is growing (D8).

### The three choices in the definition

- Positions are renumbered within the marking (D4). Without that nothing
  can repeat in a rule whose crossings grow: the unmarked crossings between
  two marked ones increase every level.
- The hand does not enter. Every level is mirrored against the one below
  in the same way for every type; `compose` already reverses each child
  edge on the parent's border and each glued pair, and D2 to D5 are stated
  in border positions. Matching up to a reflection of the hexagon (the
  `mirror` relation of `classify.ts`) can only shorten the period: by T3 a
  marking that repeats in that sense also repeats in the sense of D5.
- Closure across edges is required (D2, meet). T2 below is false without
  it.

### What the sweep should check

For a rule, a combination and a level n:

1. `components(state, sparse)` gives the components lying wholly on sparse
   edges. Their union is the largest marking of level n that can repeat
   (T4, T5).
2. For each such component, carry it up (`carry`) and record the longest
   line per level (`longest`). A component whose longest line never grows
   is stationary: its strands are closed circuits of bounded size (T6).
3. A component whose longest line keeps growing is a candidate. Its
   restricted metatiles `restrict(state, marks)` are the reduced tile; find
   n₁ and p with `sameState`.
