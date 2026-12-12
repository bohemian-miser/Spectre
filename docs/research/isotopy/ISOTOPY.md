# Morphing a supertile's lines with no crossings

The Meta Explorer morphs each level-(L + 1) supertile from its children's
picture (t = 0) to its own metatile (t = 1) by moving every drawn point in
a straight line (`web/src/pages/metaExplorer/SPEC.md`, §2 to §5). This file
measures where lines cross during that morph, gives a motion in which they
never do, proves it, and says what it costs.

Result in one paragraph. In the page's morph no two strands were found to
cross each other, on 128 · 010100000 at levels 0 to 2 or on
258 · 001010110 at levels 0 to 3. What does
happen: a strand crosses itself (128 from level 1, 258 from level 2), and a
circuit that is fading crosses a strand (258 from level 2). A motion with no
crossings exists whenever the two end pictures have none and the cluster's
mesh does not fold, and it is piecewise linear: one piece in which the
cluster's mesh carries every line, then one or more pieces inside the fixed
hexagon. Two pieces are enough for all nine types of both combinations at
level 0 and of 258 at level 1; the 128 supertiles of levels 1 and 2 take 2
to 4. Each piece is certified for every t at once by a closed form, per
type and level, so the result can be cached as the meshes are. It is not
cheap when more than two pieces are needed, the pieces after the first look
jagged, and it is not wired into the page.

Code: `web/src/pages/metaExplorer/isotopy/`. Tests:
`web/src/pages/metaExplorer/isotopy/__tests__/`
(`npx vitest run src/pages/metaExplorer/isotopy`; the saved rows are
recomputed in part, or all of them with `ISOTOPY_DEEP=1`). Saved numbers:
`__tests__/isotopy.jsonl`, written by

    cd web
    node_modules/.bin/vite-node src/pages/metaExplorer/isotopy/report.ts -- out.jsonl current 128 010100000 0 2
    node_modules/.bin/vite-node src/pages/metaExplorer/isotopy/report.ts -- out.jsonl isotopy 128 010100000 0 2

and the same for 258 001010110, with the current rows to level 3 and the
isotopy rows to level 1. Every number below is a row of that file
or asserted in a test; the test is named where the number is not a table
entry.

## Definitions

A **picture** of a supertile is its outline and its lines, each a polyline:
the **strands** through it, which end on the outline, and the **circuits**
closed inside it. Two lines **meet** when they share a point. A line meets
itself when it passes through a point twice, or when two neighbouring
segments fold back onto each other. A strand's two ends are points of the
outline; that is not a meeting.

A **motion** gives every point of every line a place for each t in [0, 1].
It is **in k straight pieces** when there are times 0 = τ₀ < … < τₖ = 1
(the **knots**) between which every point moves in a straight line at
constant speed. The page's morph is a motion in one straight piece. An
**isotopy** here is a motion in which no two lines meet, no line meets
itself and no line meets the outline other than a strand at its two ends,
at any t.

All measurements are on one supertile per type and level, built with its
hexagon laid over its cluster (`own.ts`). A placed supertile differs from
it by a motion of the whole and a shift of the hexagon, and a shift of the
`to` positions moves the whole picture at time t by t times the shift. So
whether lines meet, and when, is the same for every supertile of the type
and level (test: `own.test.ts`). Every child line is drawn with 8 segments
(`measure.ts`, `SAMPLES`).

## 1. What the page's morph does

Each row of the tables is nine supertiles, one per type. The morph is
sampled at t = k/200 and crossings are counted between segments
(`crossings.ts`); for the raw strands the first time a strand touches a
strand is also found exactly (§2).

Raw (test: `current.test.ts`, "raw: no two strands cross…"):

| rule · level | types where a strand touches itself | earliest touch (t) | most self-crossings at one t | types where a fading circuit crosses a strand | most such crossings at one t |
| --- | --- | --- | --- | --- | --- |
| 128 · 0 | 0 | | 0 | 0 | 0 |
| 128 · 1 | 8 | 0.6588 | 6 | 0 | 0 |
| 128 · 2 | 9 | 0.4897 | 4 | 0 | 0 |
| 258 · 0 | 0 | | 0 | 0 | 0 |
| 258 · 1 | 0 | | 0 | 0 | 0 |
| 258 · 2 | 9 | 0.5666 | 12 | 9 | 12 |
| 258 · 3 | 9 | 0.22 | 58 | 9 | 56 |

128 has no circuits closed inside a supertile at these levels, and 258 has
none below level 2.

Depoked (test: `current.test.ts`, "depoked: lines cross themselves…"). A
line here is a depoked line of the supertile, drawn in pieces; a fading
line is a turn taken off, a run the joins close, or a circuit closed
inside:

| rule · level | types where a line crosses itself | most at one t | types where a line crosses a fading line | most at one t |
| --- | --- | --- | --- | --- |
| 128 · 0 | 2 | 4 | 0 | 0 |
| 128 · 1 | 2 | 2 | 0 | 0 |
| 128 · 2 | 2 | 4 | 0 | 0 |
| 258 · 0 | 4 | 4 | 0 | 0 |
| 258 · 1 | 2 | 4 | 3 | 1 |
| 258 · 2 | 2 | 2 | 0 | 0 |
| 258 · 3 | 2 | 4 | 3 | 1 |

In no row does a strand cross a different strand, or a fading line a fading
line. The cause of the self-crossings is the rule that sends the point a
share s of the way along the run of child lines to the point a share s of
the way along the supertile's line: where the run doubles back, two parts
of it are sent through each other. The cause of the crossings with circuits
is that circuits are carried by the mesh and strands are not.

The top row of the figure is the page's morph of the Psi supertile of
128 · 010100000 at level 1, which has one strand. It first touches itself
at t = 0.7673; the ring in the t = 0.8 panel marks the crossing. The bottom
row is the motion of §3 (`debug/isotopyFrames.ts` writes the figure).

![128 · 010100000, level 1, Psi: the morph as drawn and the isotopy](128-010100000-L1-Psi.svg)

## 2. One straight piece is settled by finitely many quadratics

**Lemma 1.** Let lines that do not meet at t = 0 move in one straight
piece. If they meet at some t, then at some t′ ≤ t a point v of a polyline
lies on a segment ab that v is not an end of.

Proof. Let t′ be the first time two segments that do not share an end, or
two neighbouring segments beyond their shared end, have a common point; it
exists because having one is a closed condition. If at t′ the two segments
crossed with each one's ends strictly either side of the other, they would
also cross a little earlier. So at t′ an end of one is on the other. ∎

For v, a and b moving in straight lines, the signed area of the triangle
(a, b, v) is a quadratic in t, zero exactly when v is on the line through
a and b. Its roots in [0, 1] are at most two times, and at each v is
between a and b or it is not. `firstContact` (`certificate.ts`) does this
for every point and segment near each other and returns the first touch or
null. Null proves that the piece has no meeting at any t. The tests compare
it with sampling on random motions (`certificate.test.ts`).

With the supertile's outline among the lines, null also proves that no line
touches the outline, so each line stays inside its supertile. Two
supertiles that share an edge compute it from the same numbers
(SPEC §3), so lines of different supertiles never meet either, and a strand
that goes on across an edge goes on from the same point at every t.

## 3. A motion with no meetings

### First piece: the mesh carries every line

The cluster's mesh is a fan of triangles per child, and each vertex moves
in a straight line from t = 0 to t = 1. A point of a child is **carried**
by keeping its weights in the fan triangle that holds it; the page already
carries circuits this way. `carryLine` (`carried.ts`) cuts each child line
where it passes from one fan triangle to the next. A segment inside one
triangle stays a segment, since the map is affine there, so the carried
polyline at time t is exactly the image of the polyline at t = 0, and each
of its points moves in a straight line.

**Lemma 2.** If no triangle of any supertile's mesh has area ≤ 0 at any t,
the carried lines never meet.

Proof. The meshes of all supertiles together triangulate the plane, and
neighbours agree on their shared edges. At time t the carrying map is
affine on each triangle and keeps its orientation. The angles round a
vertex sum to a multiple of a full turn that varies continuously with t and
is one turn at t = 0, so the map is one-to-one near every vertex, and hence
near every point. It moves no point further than a fixed distance, so it is
a covering of the plane by the plane, which is one-to-one. The image of
lines that do not meet under a one-to-one map do not meet. ∎

The hypothesis is the check the mesh already has (`check.leastMeshArea`,
a closed form per triangle). The code does not lean on the lemma: it runs
the test of §2 on this piece, with the outline, for the supertile at hand.

At the end of this piece the outline is the hexagon and the crossings are
where the metatile has them, but a strand is the image of its run of child
lines, not the metatile's line.

### Later pieces: inside the fixed hexagon

The hexagon and its crossings no longer move. The strands have to go from
the mesh's picture, W, to the metatile's picture, M. The point of W that
came from a share s of the way along the run goes to the point of M's line
at the same share, as on the page, so the last knot is the picture the
page has at t = 1.

The straight move from W to M is tried first, with the test of §2. If it
passes, the motion has two pieces. If not, pictures are put between W and
M as follows.

**One triangulation for both pictures** (`compatible.ts`). The strands cut
the hexagon into faces. A face is bounded by the same cycle of points in W
and in M: runs of strand points and runs of outline points. In each
picture it is a simple polygon, and clipping ears cuts it into triangles
with no new points. The two results are two sets of diagonals of one cycle
of n points. Put the cycle on a convex n-gon: a diagonal of the first set
crosses a diagonal of the second exactly when their ends alternate round
the cycle, and the crossings along a diagonal come in an order the cycle
fixes. Add a vertex at every crossing. In W, place the new vertices evenly
along the first set's diagonals, in that order; in M, evenly along the
second set's.

**Lemma 3.** With those vertices, the two sets of diagonals cut the face
into the same cells in both pictures, each cell is convex in both, and a
fan of triangles in each cell is a triangulation of the face with every
triangle the right way round in both.

Proof. In W the first set's diagonals are straight and cut the face into
its ear-clipping triangles. Inside one such triangle Δ, the pieces of the
second set's diagonals are straight segments between points of two sides
of Δ, or a corner and the opposite side. Round the boundary of Δ their ends
come in the order they have on the convex n-gon, where the pieces are
straight and do not meet, so the ends of no two alternate. Segments across
a convex region whose ends do not alternate round it do not meet. So the
pieces cut Δ into convex cells, the same cells as on the n-gon. The same
holds in M with the two sets exchanged. ∎

Tested on random pairs of polygons: the triangle count, positive area in
both, and the areas adding up to the polygon's in both
(`compatible.test.ts`).

**Pictures between** (`convex.ts`). This is the morph of Floater and
Gotsman ([How to morph tilings injectively](https://doi.org/10.1016/S0377-0427(98)00202-7),
1999). In a drawing of a triangulation with every triangle the right way
round, each vertex inside is a mean of its neighbours with positive
weights; the mean value weights are one choice. Take those weights in W
and in M, mix them (1 − s) to s, and solve for the drawing in which every
inside vertex is that mean of its neighbours and the boundary is the
hexagon.

**Lemma 4** (Tutte; Floater, [One-to-one piecewise linear mappings over
triangulations](https://doi.org/10.1090/S0025-5718-02-01466-7), 2002). For
positive weights and a convex boundary, with no edge joining two boundary
vertices along a side, that drawing has every triangle the right way
round. At s = 0 it is W and at s = 1 it is M.

So for every s the strands, being edges of the triangulation, do not meet.
The drawings depend continuously on s. `pathBetween` halves the interval
of s wherever the straight move between two drawings fails the test of §2,
and stops when every step passes.

**Theorem.** Suppose the children's picture and the metatile's picture
each have no two lines meeting, and the first piece passes the test of §2.
Then the construction ends, and gives a motion in 1 + k straight pieces
from the children's picture to the metatile's in which no two lines meet,
no line meets itself and no line leaves its supertile, at any t.

Proof. The first piece passes by hypothesis. Along 0 ≤ s ≤ 1 the strands
of the mixed-weight drawings never meet (Lemma 4), so their least distance
apart, over all s, is some d > 0; here distance is between a point and a
segment it is not an end of. The drawings move by at most C·|s′ − s| for
some C, so once the steps are shorter than d/(2C) the straight move between
neighbours stays within d/2 of the drawings between and no point reaches a
segment. Each step then passes the test, which is exact (Lemma 1). ∎

The hypotheses are checked, not proved: SPEC §4 says of the metatile's
cubics that they are "not proved never to cross", and of the mesh that the
fold check is "a check, not a proof for every combination". `buildIsotopy`
throws if either fails. The theorem is about exact arithmetic; the code
solves the drawings to ten digits and then certifies the knots it actually
has, so a certified motion is correct whatever the solver did, and only the
claim that halving must end depends on the solver.

### Circuits and child edges

Circuits closed inside are carried by the mesh through the first piece and
fade over it, so they are gone when the later pieces start. The child
edges inside the supertile are mesh edges and fade the same way. The first
piece takes the first half of t (`FIRST_PART`) and the later knots share
the second half in proportion to s.

## 4. How many straight pieces

Test: `isotopy.test.ts`, "no crossing at any sampled t…". Each row is the
supertiles of one level; "two pieces" counts the types where the straight
move from W to M passes.

| rule · level | two pieces | pieces, fewest to most | most points on a supertile's strands | most vertices | most triangles |
| --- | --- | --- | --- | --- | --- |
| 128 · 0 | 9 of 9 | 2 | 117 | 0 | 0 |
| 128 · 1 | 2 of 9 | 2 to 4 | 228 | 7513 | 15012 |
| 128 · 2 | 2 of 9 | 2 to 4 | 221 | 6516 | 13016 |
| 258 · 0 | 9 of 9 | 2 | 126 | 0 | 0 |
| 258 · 1 | 9 of 9 | 2 | 639 | 0 | 0 |

Vertices and triangles are those of the triangulation, which is built only
when two pieces are not enough. In every row no crossing was found at any
of the 201 sampled t, besides the test of §2 passing on every piece.

Whether one straight piece could do, with some other matching of points
between the two pictures, is open. The page's matching fails (§1). A
necessary condition:

**Lemma 5.** Take a motion in k straight pieces in which no segment shrinks
to a point and no two neighbouring segments fold onto each other. If a line
turns by a turns between two of its segments at the start, and by at most
b turns between any two at the end, then k > a − b.

Proof. A segment whose ends move in straight lines has as its direction a
mix of two fixed vectors, which never vanishes, so it turns by less than
half a turn. The angle between two segments of a line, followed along the
line, changes by the difference of their two turnings: less than one turn
per piece. ∎

The most any strand unwinds in the saved rows is 0.974 turns: 1.3045 in the children's picture less 0.3304 in the
metatile, for the Theta supertile of 128 at level 1
(test: "turning: the most any strand unwinds"). That is under one turn, so
the lemma does not rule out one piece for these supertiles.

## 5. Cost, caching, neighbours

Per supertile, with n points on its strands:

- cutting and carrying the lines, and the test of §2 on each piece, in
  which a point is tested against the segments whose boxes share a grid
  cell with it;
- if the straight second piece passes, nothing else. The Delta supertile
  of 258 at level 1 (638 points) took 0.4 s of processor time on a
  Raspberry Pi 5;
- otherwise the triangulation and one sparse solve per extra knot. The
  crossings of the two ear clippings are the new vertices; in the saved
  rows a supertile with at most 228 points on its strands gets up to 7513
  vertices (the table above). The Psi supertile of 128 at level 1 (184
  points, 4799 vertices, 4 pieces) took 2.2 s.

The two times were measured once; the test "building takes under a
minute…" asserts the piece and vertex counts and only loose bounds on the
time.

Everything depends only on the type, the hand and the borders of the two
levels, as a cluster's mesh does, so one result per (type, level) serves
every supertile of that type, and levels whose borders repeat share it.

What a renderer would need: per vertex, a position per knot in place of
two, and per (type, level) which two knots the current t lies between. The
first knot is in the cluster's frame and the rest are in the hexagon's, the
two frames the page already places separately.

Neighbours need nothing new. In the first piece the outline moves as on
the page. In the later pieces the outline and the crossings are fixed, and
each supertile's strands start and end on them.

## 6. The other two candidates

**Chords of a convex cell.** Straight chords between points of the boundary
of a convex cell do not meet when their ends do not alternate, however the
points slide along the boundary. That is the whole proof of Lemma 3. It
does not give the motion by itself: a U-turn has both ends on one side of
the hexagon, where the chord lies along the side, and the children's lines
are not chords of the supertile.

**Lanes.** Points that move along parallel lines, in the same order on
each line at the start and at the end, keep that order throughout (the
one-direction step of Alamdari et al., [How to morph planar graph
drawings](https://doi.org/10.1137/16M1069171)). That would give one
straight piece, but it needs every line to be a graph over one direction in
both pictures. A U-turn that leaves a side at right angles is a graph only
over that side's direction, and the sides have three directions. The
general method chains such steps and needs a number of them that grows
with the number of points.

## 7. Depoked mode

The depoked morph is not a motion of a fixed set of lines. A depoked line
of the supertile is a run of composed lines joined at the pairs taken off.
On the page each composed line goes to its share of the depoked line, so
its end at a pair moves off the outline into the supertile, while the turn
that joined the pair, in the neighbour, goes to the side and fades. For
0 < t < 1 the two ends that were one point at t = 0 are apart. An isotopy
would have to pull each turn back through the edge it pokes through, which
moves a line from one supertile into the next; nested turns would have to
go in the order they were taken off. That is not built. The table in §1
measures the page's depoked morph as it is.

## Not done

- The page does not use any of this. A debug toggle would need a position
  per knot in the vertex buffers and the choice of knots per mesh in the
  worker's protocol, the renderer and the trail, which is not a small
  change, and the build takes too long to run on first view when more than
  two pieces are needed.
- The later pieces are jagged (figure, t = 0.7 to 0.9). The pictures
  between come from a triangulation with many thin triangles, and nothing
  in the construction asks for smooth lines.
- The isotopy on 258 at level 2 and above is not in the saved rows. Those
  are the first supertiles with circuits closed inside (§1).
- A proof that the mesh never folds and that a metatile's cubics never
  meet, for every combination. Both are hypotheses here.
