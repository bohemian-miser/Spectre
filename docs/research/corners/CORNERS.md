# Corners: circles round supertile vertices

Depoking (`docs/research/depoke/DEPOKE.md`) takes U-turns off the edges of
the metatiles and stops at the corners. In 023468 · 110000001 and
01234568 · 400420040 what it leaves keeps growing: lines round corners, two
more per bundle every two levels. This file looks at a vertex the way
DEPOKE.md looks at an edge: which supertiles can meet there, when the lines
round it close into a circle whatever meets, and what is left when those
circles are taken off as well.

Result in one paragraph. Three supertiles meet at every vertex, in one of
45 arrangements, the same at every level, and the corners fall into 6
classes. When every corner of a class has an arc across it, every vertex of
that class has a closed circle of three arcs, and the circle can be taken
off all nine metatiles at once. Doing that together with depoking, both
023468 · 110000001 and 01234568 · 400420040 repeat with period 2 (from
level 3 and from level 2, checked to level 30). The circles removed are
circuits, 6 every second level in 023468 · 110000001, of 57 and 60 tiles at
level 2 and 5592396 and 7261917 at level 8, all round vertices of one
class. All 64 combinations of rule 258
still repeat, 53 of them with no crossing left at all. 128 · 010100000 is
untouched; 15 · 000000000 is all circles of 3 tiles and nothing is left. The reduction is proved to keep every strand, to give the same
metatiles in any order, and to commute with substitution. Taking a ring off
where only two of the three supertiles have the arc (a poke round a corner)
also keeps every strand, but the result then depends on the order of steps,
so it is an option and not the default.

Code: `web/src/lib/hierarchy/corners.ts`, with `takeOff.ts` and the
`corners` option of `depoke.ts`. Tests:
`web/src/lib/hierarchy/__tests__/corners.test.ts`
(`npx vitest run src/lib/hierarchy/__tests__/corners.test.ts`; the saved
rows are recomputed to level 4, or to every level with `CORNERS_DEEP=1`).
Saved numbers: `web/src/lib/hierarchy/__tests__/corners.jsonl`, written by

    cd web
    node --max-old-space-size=12000 node_modules/.bin/vite-node circuit-classes/corners-report.ts -- out.jsonl 30 7 023468:110000001 01234568:400420040 128:010100000 15:000000000
    node --max-old-space-size=12000 node_modules/.bin/vite-node circuit-classes/corners-report.ts -- out.jsonl 12 6 258:all

(levels from below, then the highest level whose full metatiles are also
reduced directly). Both were run on GitHub Actions with the Drive workflow:
`gh workflow run drive.yml --ref <branch> -f preview=false -f command='…'`.
Every number below is in that file or asserted in the test; the test name
is given where it is not a table entry.

## Definitions

The setting and D1 to D9 are those of DEPOKE.md: a metatile is a type's
border (`perEdge`, `mate`), a line is a crossing and its mate, edges
**meet** as listed by `adjacencies()`, and a removable orbit is a pair of
neighbouring crossings on an edge at which, wherever two edges meet, one of
the two types has a turn.

**C1. Corner.** Corner c of a type is the vertex where its edge c ends and
its edge c + 1 starts (edge 0 after edge 5), going round the border in
position order.

**C2. Vertex configuration.** Three (type, corner) that meet at a vertex,
in the order in which each lies across edge c + 1 of the one before: edge
c + 1 of the first meets edge c′ of the second, whose corner at the vertex
is c′. Written from its least corner, e.g. `Delta.0 Pi.5 Gamma.1`.

**C3. Atlas.** Every vertex configuration that occurs (`vertexAtlas()`).

**C4. Edge end, end class.** An edge end is one end of one edge of a type.
When edge j of T meets edge jj of U, the start of the one lies on the end
of the other. An **end class** is the edge ends identified through any
chain of edges that meet.

**C5. Corner class.** The corners joined through configurations
(`cornerClasses()`). A corner has two edge ends, the end of its edge c and
the start of its edge c + 1; a corner class owns the end classes of its
corners. Every edge end of such an end class is at a corner of the class,
because two edge ends that lie on each other are at one vertex.

**C6. Corner arc.** A line of T's metatile from edge c to edge c + 1. The
**innermost** corner arc joins the last crossing of edge c to the first
crossing of edge c + 1 (`cornerArcs`).

**C7. Ring.** The ring of a corner class is the crossing nearest the vertex
on every edge end of the class: two crossings at each corner of the class,
one on each of its edges. At a vertex of the class it is three points, one
on each of the three edges that end there. The ring is a **circle ring**
when every corner of the class has its innermost arc.

**C8. Taking a ring off.** The ring's crossings are deleted from every
metatile and the rest renumbered. A corner with the innermost arc loses
that line. A corner without it has the two lines that ended at its two ring
crossings joined into one (only with `joins`, C10).

**C9. Corner step, reduced metatiles.** A corner step takes off every
circle ring there is (`cornerStep`). R(S) is the state when removable
orbits and circle rings are taken off until there is neither
(`reduceAll(state, { corners: 'circles' })`: depoke until no orbit is
removable, one corner step, and again). The **reduced metatiles** of level
n are R(Sₙ).

**C10. Ring with joins.** A ring such that in every configuration of the
class at least two of the three corners have the innermost arc.
`{ corners: 'rings' }` takes these off too. Where two have it and the third
does not, the strand comes out of the third type, goes round the vertex
through the other two and back into the third: a poke round a corner.

## The vertex atlas

Supertiles are hexagons glued edge to edge. A level-n vertex is inside a
level-(n + 1) supertile, on an edge of one (between two consecutive parts
of that edge, `edgeParts`), or at a vertex of three of them. `vertexAtlas()`
collects, for every two edges that meet, the vertices at which all the
tiles are children of the two supertiles, then for every configuration found
the vertices among the children of its three supertiles, until nothing new
turns up.

- Every vertex has exactly three tiles. The walk round a vertex (across
  edge c + 1, to the corner of the edge arrived by) is back at the start
  after three steps in every patch the construction makes, and at every
  vertex of the level-5 supertiles of the nine types (test: "is the
  vertices of built supertiles at every level").
- There are **45 configurations** (test: "has 45 configurations").
- The atlas is the same at every level. The construction uses only
  `childType`, `gluedPairs`, `edgeParts` and `adjacencies()`, none of which
  depends on the level. Checked on built supertiles: every tile of the
  level-5 supertile of each type is enumerated by address, its vertices
  walked with `neighbourOf`, and the level-k ancestors' corners read off for
  k = 0 to 4. At k = 0 and 1 the configurations that occur are exactly the
  45; at k = 2 they are 44 of them, at k = 3 and 4 fewer (the patch has few
  vertices of those levels), and every one that occurs is in the atlas. A
  level is the mirror image of the one below, so the turning order of a
  level-k vertex read from tiles alternates with k; the test reverses it at
  odd k.
- There are **6 corner classes** and 25 end classes (test: "has 6 corner
  classes"):

| Class | Corners | Configurations | End classes | Its corners |
| --- | --- | --- | --- | --- |
| 0 | 10 | 11 | 3 | Gamma.0 Delta.2 Lambda.2 Xi.0 Pi.0 Pi.2 Sigma.2 Phi.2 Psi.0 Psi.2 |
| 1 | 15 | 13 | 7 | Gamma.1 Gamma.5 Delta.0 Delta.3 Theta.0 Theta.2 Lambda.0 Lambda.3 Xi.2 Xi.5 Pi.3 Pi.5 Sigma.3 Phi.0 Psi.5 |
| 2 | 3 | 1 | 3 | Gamma.2 Delta.5 Sigma.5 |
| 3 | 7 | 4 | 4 | Gamma.3 Delta.4 Theta.5 Lambda.5 Sigma.0 Sigma.4 Phi.5 |
| 4 | 17 | 13 | 7 | Gamma.4 Delta.1 Theta.1 Theta.3 Theta.4 Lambda.1 Lambda.4 Xi.1 Xi.3 Xi.4 Pi.4 Sigma.1 Phi.1 Phi.3 Phi.4 Psi.3 Psi.4 |
| 5 | 2 | 3 | 1 | Pi.1 Psi.1 |

Four configurations have a corner more than once: `Phi.2 Phi.2 Phi.2`,
`Psi.1 Psi.1 Psi.1`, `Pi.1 Pi.1 Psi.1` and `Pi.1 Psi.1 Psi.1` (test: "has
45 configurations").

Where the classes are (test: "no configuration of corner classes 0, 4 and
5 occurs inside a supertile"). Only classes 1, 2 and 3 have a vertex inside
a supertile. The child at a supertile's corner has a corner of class 0, 1
or 5 there. A vertex of class 5 is always at a corner of the supertiles one
level up, where the class is 4 or 5; a vertex of class 4 is always on an
edge of the supertiles one level up. So a vertex of class 5 stays a vertex
for one or more levels, then lies on an edge, and is inside a supertile
only at some level after that.

## The step, and the choices in it

**Why the whole class.** Taking the arc off corner c of T deletes two
crossings, one on each of its edges. A deleted crossing has to go from
every edge that can lie on that edge, at the same point, or the edges no
longer match. That point is at the corner of the type across the edge, so
that corner's arc goes too, and its other crossing, and so on: through
every configuration, to the whole corner class. This is the closure the
proposal described ("we have to remove those two as well, and everything
else touching it"). Class 4 has 17 corners, so a circle goes only when 17
arcs are present at once. Test: "takes the same crossing off both sides of
every edge that meets".

**Two tiles, or four or more, at a vertex.** The atlas has none.

**Nested circles.** Only the crossing nearest the vertex is in the ring.
Once a circle ring is off, the next arc in is innermost, and it goes in the
next step if every corner of the class has one.

**Mixed configurations.** If some corner of the class has no innermost arc
there is no circle at the vertices it is at, and the circle ring condition
fails: nothing is taken off, although other vertices of the class do have a
circle. Those circles stay in the metatiles (see "Where it stops"). With
`joins` (C10) the ring goes when at most one corner per configuration lacks
the arc. That is sound (T5) but its end state depends on the order of steps
(T5), so `circles` is the reduction the numbers below use unless they say
`rings`.

**Pokes that straddle a corner.** Depoking never removes two neighbouring
crossings that lie either side of a vertex. A ring with joins is that
removal: the two crossings either side of the corner of the type that joins,
together with the third crossing of the vertex. A circle ring never shares
a crossing with a removable orbit (T3).

**An edge with one crossing.** Its crossing is nearest to both its ends. A
circle ring cannot hold it twice, nor two circle rings once each: the type
would need two lines from one crossing. With joins it can happen; such a
ring is not taken off (`rings` checks that no crossing is used twice).

## Theorems

**T1. The atlas.** Every vertex of every level has three supertiles, in
one of the 45 configurations.

Proof. By the construction above: the three cases cover every vertex of
level n in terms of level n + 1, the first two are read from the
substitution and `adjacencies()` (exact at every level, DEPOKE.md), and
the third is closed by iterating. Every finite patch of the tiling occurs
inside some supertile, so a vertex that is a vertex of supertiles at every
level above it has a configuration that also occurs inside one. ∎

**T2. Taking a circle ring off removes exactly the circles of its class.**
Take any tiling by level-n supertiles with metatiles S whose edges meet as
in D1, and a circle ring of class K. Then:

- at every vertex of class K the three innermost arcs are a closed strand
  of three lines;
- the lines removed are exactly those arcs, and no other line changes;
- so every other strand is the same before and after, closed or endless as
  it was.

Proof. At a vertex of class K the three corners are a configuration of K
(T1). The last crossing of edge c of one tile and the first crossing of
edge c′ + 1 of the tile before it are the same point (D1: crossing i of an
edge is crossing m − 1 − i of the edge it meets). So the three arcs join up
end to end round the vertex. The crossings deleted are the nearest crossing
of every edge end of K's end classes, and every such edge end is at a
vertex of class K (C5), where the nearest crossing is an end of an arc of
the circle there. A line with a deleted end is therefore one of those
arcs. ∎

Tests: "takes a ring off every corner of its class", and "keeps every
strand": supertiles three levels up are cut into level-n pieces and the
full strands found by walking; in every piece far enough inside, each arc
removed as part of a circle lies on a strand that does not reach the
outside, and the full lines sent to one reduced line lie on one strand.

What changes in the counts. Each circle is a circuit of three lines, one at
every vertex of the tiling with that configuration. It is no longer among
the circuits that close inside a higher supertile, so it is recorded where
it is taken off: `tilesThrough` lists a circuit of kind `corners` for each
configuration of the ring, with the tile counts of its three arcs added
up, at the level whose metatiles the step is reducing
(`depokedCircuits(rule, combo, level, { corners })`, and the same in
`catalogue.ts`). It is listed once per configuration, as a turn against a
turn is listed once per pair of edges that meet; the catalogue does not
count how many vertices have each configuration. The level is lower than
the one at which the full supertiles close the circuit: the circles of
023468 · 110000001 are round vertices of class 5, which no supertile has
inside it until some levels later. Its circles of level 2 are among the
circuits of the full supertiles by level 6, with the same tile counts, and
those of level 4 by level 8 (test: "every circle removed by level 2 is a
circuit of the full supertiles by level 6"). In a built patch, each arc
removed as part of a circle lies on a closed strand whose tiles add up to
the count recorded (test: "keeps every strand").

**T3. R(S) does not depend on the order.** Taking off removable orbits and
circle rings in any order, one or many at a time, until there is neither,
ends in the same metatiles.

Proof. A circle ring shares no crossing with a removable orbit. Let x be a
ring crossing and x′ its neighbour on the edge. An orbit through the pair
(x, x′) has the pair at the same end of every edge of the class, and in
every type the line at x is the innermost corner arc, which ends on another
edge. So no type has a turn at the pair and the orbit is not removable.
Two circle rings share no crossing either: the shared crossing would be the
only one of its edge, and a type with that edge would have an innermost arc
from it at each end, two lines from one crossing.

Moves with no crossing in common commute, and each is still there after
the other. Removing an orbit changes only lines that end at its pair, so
the ring's arcs are untouched and its crossings are still nearest their
vertices. Removing a ring changes only its arcs, so every turn at the
orbit's pair is still a turn and the two crossings are still neighbours.
The same for two rings. Two orbits are DEPOKE.md's T2. Every removal lowers
the number of crossings, so by Newman's lemma the end state is unique. ∎

Test: "with circles only, ends in the same metatiles one ring at a time,
with corner steps before depoking, and depoking from the other end".

**T4. Reduction commutes with substitution.** For every state S whose
edges meet as in D1 and S′ got from S by removing removable orbits and
circle rings,

    R(step(S′)) = R(step(S)).

In particular R(Sₙ₊₁) = R(step(R(Sₙ))): the reduced metatiles of each level
are made from those of the level below.

Proof. With T3 and the orbit case (DEPOKE.md, T3) it is enough to show that
for a circle ring of class K in S, step(S without the ring) is step(S) with
some removable orbits and circle rings removed. A child vertex v of class K
is in one of three places (T1).

Inside a parent: the three child edges at v are glued inside it. The
circle is one of the parent's circuits in step(S) and is absent without
the ring; the border and every route are the same.

On a parent edge, between two consecutive parts: the ring's crossings on
the two parts are the last crossing of one part and the first of the next,
a pair of neighbours on the parent edge. On either side of the edge the
parent has one child at v, whose arc joins the pair, or two children at v,
whose two arcs and the weld between them join it. So both parents have a
turn at the pair. Where edges of this kind meet, their parts meet part for
part, and the vertex between two parts lies on the vertex between the two
matching parts, which has the same end classes and so is of class K too.
The pairs marked this way are therefore whole orbits, each removable.

At a parent vertex: each of the three parents has one child at v, whose
innermost arc is a line of the parent and its innermost corner arc. If the
corner child of one parent corner is in K, so are those of every corner it
shares a configuration with, since they meet at one child vertex; so the
parent corners concerned are whole corner classes, and for each the marked
crossings are its ring, a circle ring.

Removing these from step(S) gives step(S without the ring): the same
crossings are gone from the borders, and the only child lines gone are
arcs of the circles, which made up exactly the circuits, turns and arcs
above. ∎

Tests: "commutes with substitution" (after every step, not only the last),
and `fromFull` in every saved row: levels 0 to 7 of the four combinations
of the first report command, levels 0 to 6 of all 64 combinations of rule
258.

**T5. Rings with joins: sound, but not confluent.** Taking a ring with
joins off keeps every strand: at a vertex where two types have the arc, the
strand runs from a line x of the third type through the two arcs to its
line y, and the removal joins x to y. The step lemma of T4 also holds, with
"at least one parent has the turn" on a parent edge. But a ring with joins
can share a crossing with a removable orbit, and removing one or the other
then leads to different end states. In 023468 · 110000001, depoking until
nothing is removable before each corner step ends with 46 crossings at
levels 2, 3 and 4; taking every ring first and one depoke step after ends
with 38, 54 and 50 (test: "with joins the order matters"). So
`{ corners: 'rings' }` means the order of `reduceAll`. In that order the
levels built from below equal the full metatiles reduced directly at every
level computed (`fromFull` of `rings` in every saved row); this is not
proved.

## Computed

In the tables: Full and Depoked are the crossings of the nine full and
depoked metatiles (DEPOKE.md). Circles is the crossings of R(Sₙ); Steps the
steps from the composed level (the `step` of the reduced level below) to
it, with the corner steps among them in brackets; Removed the circles taken
off at that level, one per configuration, with their tile counts; "= n − 2"
whether the reduced metatiles equal those two levels down. Rings is the
crossings with `{ corners: 'rings' }`.

### 023468 · 110000001

| Level | Full | Depoked | Circles | Steps | Removed | Tiles of each | = n − 2 | Rings |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 34 | 34 | 34 | 0 (0) | 0 |  |  | 34 |
| 1 | 70 | 52 | 52 | 1 (0) | 0 |  |  | 52 |
| 2 | 214 | 60 | 52 | 4 (2) | 6 | 57 ×3, 60 ×3 | no | 46 |
| 3 | 814 | 128 | 52 | 2 (0) | 0 |  | no | 46 |
| 4 | 3366 | 144 | 60 | 4 (2) | 6 | 1662 ×3, 2244 ×3 | no | 46 |
| 5 | 14166 | 204 | 52 | 2 (0) | 0 |  | yes | 46 |
| 6 | 59926 | 220 | 60 | 4 (2) | 6 | 101271 ×3, 130434 ×3 | yes | 46 |
| 7 | 253758 | 280 | 52 | 2 (0) | 0 |  | yes | 46 |
| 8 |  | 296 | 60 | 4 (2) | 6 | 5592396 ×3, 7261917 ×3 | yes | 46 |
| 9 |  | 356 | 52 | 2 (0) | 0 |  | yes | 46 |
| 10 |  | 372 | 60 | 4 (2) | 6 | 310031859 ×3, 402626814 ×3 | yes | 46 |

Levels 11 to 30 go on the same way: depoked only the crossings reach 1116 and 1132 at levels 29 and 30; with circles removed they are 52 and 60, each level equal to the one two below from level 5 (period 2 from level 3; test: "repeat with period 2 once circles are removed").

### 01234568 · 400420040

| Level | Full | Depoked | Circles | Steps | Removed | Tiles of each | = n − 2 | Rings |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 54 | 54 | 54 | 0 (0) | 0 |  |  | 48 |
| 1 | 196 | 46 | 22 | 5 (1) | 14 | no count |  | 22 |
| 2 | 798 | 84 | 20 | 3 (1) | 1 | no count | no | 20 |
| 3 | 3348 | 132 | 34 | 3 (2) | 22 | no count | no | 34 |
| 4 | 14150 | 124 | 20 | 2 (1) | 1 | no count | yes | 20 |
| 5 | 59908 | 172 | 34 | 3 (2) | 22 | no count | yes | 34 |
| 6 | 253742 | 164 | 20 | 2 (1) | 1 | no count | yes | 20 |
| 7 | 1074836 | 212 | 34 | 3 (2) | 22 | no count | yes | 34 |
| 8 |  | 204 | 20 | 2 (1) | 1 | no count | yes | 20 |
| 9 |  | 252 | 34 | 3 (2) | 22 | no count | yes | 34 |
| 10 |  | 244 | 20 | 2 (1) | 1 | no count | yes | 20 |

Levels 11 to 30 go on the same way: depoked only the crossings reach 652 and 644 at levels 29 and 30; with circles removed they are 34 and 20, each level equal to the one two below from level 4 (period 2 from level 2; test: "repeat with period 2 once circles are removed").

### All 64 combinations of rule 258

| Depoked crossings, levels 11 and 12 | With circles removed | Period | Combinations |
| --- | --- | --- | --- |
| 38, 38 | 0, 0 | 1 | 32 |
| 48, 48 | 28, 28 | 1 | 4 |
| 48, 48 | 28, 28 | 2 | 6 |
| 56, 66 | 36, 46 | 2 | 1 |
| 70, 70 | 0, 0 | 1 | 5 |
| 78, 78 | 0, 0 | 1 | 16 |

Levels 0 to 12 from below, 0 to 6 also from the full metatiles. The reduced metatiles first repeat at level 1 in 38 combinations, at level 2 in 25 and at level 3 in one. Circles are taken off at levels 0 to 3 only (917 over the 64 combinations, one per configuration). The 53 combinations left with no crossing have only short strands: no line of a full metatile of 258 · 000000000 passes more than 2 tiles at levels 4 to 6, of 258 · 000010010 more than 7 (test: "a combination left with no crossing has only short strands").

258 · 001010110: level 0: 30 depoked, 30 reduced, 0 circles; level 1: 48 depoked, 28 reduced, 11 circles of 3 tiles each; level 2: 48 depoked, 28 reduced, 0 circles; level 3: 48 depoked, 28 reduced, 0 circles; then period 2 from level 1.

### Checks

- **128 · 010100000**: no ring at any level to 30, with or without joins; the reduced metatiles are the depoked ones (28 crossings).
- **15 · 000000000**: the 20 crossings of the tiles are one circle ring, of corner class 0: 11 configurations, each a circle of 3 tiles. Nothing is left at any level; every strand of this combination is a triangle round a vertex.

## Where it stops

1. A circle goes only when its whole corner class has it. Arcs and circles
   that occur at some corners of a class and not at others stay in the
   reduced metatiles. In 023468 · 110000001, 14 of the 26 lines at level 5
   and 21 of the 30 at level 6 are corner arcs; no configuration has all
   three innermost arcs. In 01234568 · 400420040 all 17 lines at level 5 are
   corner arcs, and at level 6 one configuration of the 45 still has a
   circle, in a class where 2 of 10 corners have the arc (test: "corner
   arcs remain"). These do not grow.
2. The circles removed are not small, and they grow with the level (the
   table of 023468 · 110000001). Removing them makes the metatiles repeat;
   it does not bound the circuits.
3. Rings with joins have no order-free end state (T5).
4. Tile counts are missing for 01234568 · 400420040, as they are depoked
   only: a turn taken in at level 1 has different counts in different
   neighbours (`NeighbourDependent`, `tileCount.ts`). The circles are
   removed and counted as circuits; their sizes are not known this way.
5. The catalogue lists each circle once per configuration, not how many
   vertices have it.
6. Rule 258 combinations that reduce to nothing have only short strands;
   for those the reduced metatiles carry no information beyond "every
   strand closes".

## Interface

`web/src/lib/hierarchy/corners.ts`:

- `vertexAtlas()`, `cornerClasses()`: the 45 configurations and the 6
  classes, each class with its corners, configurations and end classes.
- `cornerArcs(border, corner)`: a metatile's arcs across one corner, from
  the corner outwards.
- `rings(state, { joins })`: the rings that can be taken off, each with its
  class and, per configuration, the three types' ring crossings, which of
  them have the arc, and whether it is a circle.
- `cornerStep(state, { joins, limit })`: one step. Per type a
  `CornerIteration`: the metatile after (`state`), `corners` (for each
  corner: its two crossings, `arc` or `join`, the lines, and `cases`: every
  configuration the corner takes part in, as in `rings`), circuits closed
  by joins (`closed`), and the maps `from` and `into` between positions
  before and after, as in a depoke step. The step also lists its `circles`.
- `inspectCorner(state, type, corner)`: for a corner inspector. Every
  configuration the corner takes part in, with the three metatiles' corner
  arcs and the circles they close, and the rings of the corner's class.

`web/src/lib/hierarchy/depoke.ts`, all opt-in through
`ReduceOptions = { corners?: 'circles' | 'rings' }`:

- `reduceAll(state, opts)`: depoking and corner steps to the end, every
  step in order (`isCornerStep` tells them apart).
- `depokedLevels(rule, combo, opts)`, `depokedState`, `depokedBuild`,
  `depokeSteps`, `depokedLines`: as before, with the reduction chosen. A
  stack is kept per reduction, so the depoked stack is the one it was.
- `new Borders(rule, combo, { depoked: true, corners })` (`borders.ts`),
  and through it `catalogue.ts`; `depokedTiles` and `depokedCircuits`
  (`tileCount.ts`) take the same option.

`settle.ts` (the climb, through `graph.ts` and `fates.ts`) and
`depokedLevels.ts` (the Meta Explorer's morph) read corner steps of circle
rings: a composed line that is an arc of a removed circle closes in its
parent with no hop (`Settle.land`), and `Above.corner` marks the crossings a
corner step took off. A ring with joins hands an arc to a type round the
corner; `Settle.land` throws on one, so the pages use `circles` only. Tests:
"with corner circles removed" in `fates.test.ts` (each line's fate against
climbing every chain), the `circles` worlds of `depokedClimb.test.ts`, and
`depokedLevels.test.ts`.

## Figures

Each figure is one level, written by `web/circuit-classes/corners-figure.ts`
(`… -- 023468 110000001 6 circles out.svg`; PNG with `rsvg-convert -w
2400`). For each type: the depoked metatile on the left and the reduced one
on the right. Red arcs are corner arcs that close circles, orange ones are
taken in by a join (`cornerLoops` only), and every other line has the colour of
the line it is on the right.

![023468 · 110000001, level 6, circles](corners-023468-110000001-L6-circles.png)

![023468 · 110000001, level 7, rings](corners-023468-110000001-L7-rings.png)

![01234568 · 400420040, level 7, circles](corners-01234568-400420040-L7-circles.png)

## Open

- A corner inspector on depoke.html, on `inspectCorner`.
- Whether an order can be fixed for rings with joins that is proved to
  commute with substitution, or a condition under which they are confluent.
- Circles at only some vertices of a class: whether splitting a type by
  what it meets at a corner would let them go.
- Other rules.
