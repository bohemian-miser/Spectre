# Depoking: moving U-turns across supertile edges

In 258 · 001010110 the full metatiles never repeat: crossings grow about
4.24-fold per level. Zoomed out, a strand runs along a supertile edge and
crosses it back and forth. Each excursion into the neighbour is a U-turn
there, joining two crossings that are next to each other on the edge. This
file defines the operation that takes such a U-turn out of the neighbour
and closes the line on the near side instead, proves what it preserves,
and reports what is left when it is repeated until nothing changes.

Result in one paragraph. For all 64 combinations of rule 258 the depoked
metatiles repeat with period 1 or 2 from level 3 at the latest, with 38
to 78 crossings over the nine types where the full ones have 821094 at
level 7. For 258 · 001010110 they have 48 crossings at every level from 1
and period 2. For 023468 · 110000001 and 01234568 · 400420040 they do not
repeat: crossings grow by a constant every two levels, all of it in
bundles of parallel lines round corners, and the metatiles with each bundle
drawn as one line repeat with period 2. The proposal's neighbour test
needs one change to be a consistent rule (D5 against D8), and corners are
not handled.

Code: `web/src/lib/hierarchy/depoke.ts`. Tests:
`web/src/lib/hierarchy/__tests__/depoke.test.ts`
(`npx vitest run src/lib/hierarchy/__tests__/depoke.test.ts`; the saved
rows are recomputed to level 4, or to every level with `DEPOKE_DEEP=1`).
Saved numbers: `web/src/lib/hierarchy/__tests__/depoke.jsonl`, written by

    cd web
    NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/depoke-report.ts -- out.jsonl 8 258:001010110 128:010100000 023468:110000001 01234568:400420040
    NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/depoke-report.ts -- out.jsonl 7 258:all

Every number below is in that file or asserted in the test; the test name
is given where it is not a table entry.

## Definitions

The setting is `period.ts`, as in
`docs/research/repeating-substructures/MATHS.md` (PR #281). The
**metatile** of a type T at level n is its border: the crossings on each
of its six edges (`perEdge`) and the pairing `mate`. A **line** is a
crossing and its mate. `step` makes the level-(n + 1) metatiles from the
level-n ones.

**D1. Meet.** Edge j of a T **meets** edge jj of a U when the two can lie
against each other somewhere in the tiling: the list is `adjacencies()`.
Both edges then carry the same number m of crossings, and crossing i of
the first is the same point as crossing m − 1 − i of the second.

**D2. Pair, turn.** A **pair** (T, j, i) is crossings i and i + 1 of edge
j of T. T **has a turn** at the pair when the two crossings are mates: one
line that leaves by the edge and comes straight back, with nothing between
its ends.

**D3. Orbit.** When T.j meets U.jj, the pair (T, j, i) and the pair
(U, jj, m − 2 − i) are the same two points. The **orbit** of a pair is
every pair identified with it through any chain of edges that meet.

**D4. Edge class.** The edges reached from one edge through chains of
edges that meet (`edgeClasses()`). An orbit has one or two pairs on each
edge of one class. It has two when the edge occurs both ways round in the
class: an edge that meets itself, or a chain of odd length back to it.

**D5. Removable.** An orbit is **removable** when, for every two edges of
its class that meet, at least one of the two types has a turn at the
orbit's pair there.

**D6. Removing an orbit.** The two crossings of the orbit's pair are
deleted from every edge of the class and the rest renumbered in order. A
type with a turn there loses that line (the turn is **given up**). A type
without one has the two lines that ended at the pair joined into one (the
turn is **taken in**). If a joined line closes on itself, it is a circuit
**closed inside the type**.

**D7. Step, depoked metatiles.** A **step** removes a set of removable
orbits no two of which share a crossing: along each edge class from the
first crossing of its first edge, each removable orbit not touching one
already chosen (`depokeStep`). D(S) is the state when steps are repeated
until no orbit is removable (`depokeAll`). The **depoked metatiles** of
level n are D(Sₙ), Sₙ the full level-n metatiles.

**D8. Certain poke.** The condition as proposed, one type and one edge at
a time: a pair (T, j, i) at which T has no turn and every type that can
lie across edge j has one (`certainPokes`).

**D9. Bundle.** Two lines are parallel when their ends are next to each
other at both ends: crossings p and p + 1 of one edge joined to crossings
q and q − 1 of one edge. A **bundle** is a maximal run of parallel lines;
the **bundle picture** keeps one line per bundle (`bundles`).

## Which metatiles can lie across an edge

Level-n edges have kinds inherited from the tiles. A level-n supertile of
type T has six edges; edge j is made of level-(n − 1) edges listed by
`edgeParts(T, j)`, the same list at every level. So the kind of a level-n
edge is (T, j), and it has the class number of the tile edge (T, j)
(`edgeClass`): ±1, ±2, ±3, ±4, ±5, ±6, ±8 or 0.

The possible neighbours across an edge are not all the edges of the
opposite class. 264 ordered pairs of edge kinds have opposite classes; 101
of them meet (test: "is fewer than the pairs with opposite edge classes").
For example Gamma.0 (class −1) meets Delta.3, Lambda.3 and Pi.3 but not
Sigma.3, which is also class 1.

`adjacencies()` is exact at every level. Test ("a level-k edge has a
kind…"): every tile of the level-5 supertile of each of the nine types is
enumerated by address, its neighbour across each edge found with
`neighbourOf` (the transducer's neighbour algorithm, which does not use
`adjacencies()`), and the two tiles' level-k ancestors and the ancestors'
edges read off for k = 0 to 4. At k = 0, 1 and 2 the pairs (type, edge)
against (type, edge) that occur are exactly the 101 of `adjacencies()`;
at k = 3 and 4 the patch is too small to show all of them, and every pair
that occurs is one of the 101. The same list at every level is what the
substitution gives: two level-n edges that lie against each other are
made of level-(n − 1) edges that lie against each other part for part.

There are 13 edge classes (D4). In 7 of them every edge meets every edge
of the opposite sign; in the other 6 it does not (test: "has 13 edge
classes"). Only the class-0 one has an edge both ways round: Psi.4 meets
itself.

## The step, and the choices in it

**Why the orbit condition (D5) and not the certain poke (D8).** D8 looks at
one type T and its neighbours. If T takes the turn in, each neighbour U
has to give it up, in every place U occurs, or U has two different
metatiles depending on what lies across the edge. U can also lie against
other types. Each of those must then take the turn in or hold a turn
itself. That is D5: the condition that the change can be made to every
type at once. D8 holds wherever D5 removes a pair as a join (test:
"removes a pair as a join only where every type across the edge has a
turn"). The converse fails, though rarely:

- In the full metatiles of all 68 combinations computed, at every level,
  every certain poke is in a removable orbit (`blocked` is 0 in every
  saved row).
- In 023468 · 110000001 one certain poke is left in the depoked metatiles
  at levels 4, 6 and 8 (`certainLeft`), and its orbit is not removable.
  Taking it in would give its neighbour two metatiles.
- In rule 258 none is left in any combination at any level to 7
  (`certainLeft` is 0), nor at level 12 (test: "all 64 combinations").
  For rule 258, D5 and the proposal agree.

**Simultaneous or one at a time.** Both give the same D(S) (T2). A step
removes as many orbits as it can so that the number of steps is small
enough to show one by one: 2 for 258 · 001010110 at every level from 2.
Removing one orbit at a time (`limit: 1`) is tested to end in the same
metatiles.

**Two orbits that share a crossing.** Crossings i, i + 1, i + 2 with both
(i, i + 1) and (i + 1, i + 2) removable: a strand that goes in, out and in
again. Removing either pair leaves the same metatiles (T2, case 2). A step
takes the first and skips the second, so a chain of such pairs loses every
second one in a step.

**An orbit with two pairs sharing a crossing.** In the class-0 edge class
an orbit holds pairs (i, i + 1) and (m − 2 − i, m − 1 − i) on each edge.
When m is odd and i = (m − 3)/2 they share the middle crossing. If the
orbit is removable, each type has a turn at exactly one of the two (a type
with neither would need a neighbour with both), and that pair is the one
removed from it.

**The two lines are the same line.** If the two lines to be joined at a
pair are one line, the type has a turn there, and D6 removes it. Whether
that is a circuit depends on the neighbour: against a type that also has
the turn it is a closed circuit of the two turns; against a type that
takes it in it is part of that type's line. `DepokePair.cases` lists, for
each type that can lie across, whether it has the turn. A circuit closed
by joins alone, inside one type whatever the neighbours, is listed in
`DepokeIteration.closed` with its lines.

**Corners.** Two crossings next to each other round a vertex are on
different edges and face two different neighbours. A strand that goes
round the vertex passes through both, and a third tile is at the vertex.
The test would need every arrangement of three types round a vertex, which
`adjacencies()` does not give. A step never removes a pair across a
vertex. This is what is left over in 023468 and 01234568 (below).

## Theorems

**T1. A step keeps every strand.** Take any tiling by level-n supertiles
and a state S whose edges meet as in D1. After removing a removable orbit:

- two lines of the new metatiles are on one strand exactly when the lines
  they are made of were on one strand;
- a strand is closed after exactly when it was closed before, and endless
  exactly when it was endless;
- the strands that disappear are closed: a turn against a turn (two
  lines), or a circuit closed inside a type.

Proof. Every place where two supertiles lie against each other is a
meeting of D1 (previous section), so at the orbit's pair one of the two
has a turn. If only one has, the strand there runs: a line x of the other
tile, across the first crossing, the turn, back across the second
crossing, a line y of the other tile. Removing the orbit deletes the turn
and joins x to y: the same strand, shorter by the turn. If both have a
turn, the two turns are a closed strand, and it is deleted. Nothing else
changes. A join can close a strand only if the strand was closed. An
endless strand passes infinitely many lines; each new line is made of
finitely many old ones, so it still passes infinitely many. ∎

Test ("keeps every strand"): supertiles three levels up are cut into
their level-n pieces and the full strands of the patch found by walking.
For every piece far enough from the outside of the patch, the full lines
sent to one depoked line (`depokedLines`) lie on one strand of the patch,
and lines sent to a closed circuit lie on a strand that does not reach
the outside.

Where a circuit closes does move. A circuit that crosses a level-n edge
only as turns taken in is, after depoking, closed inside one level-n
supertile, where before it closed at a higher level. So circuits per
level, counted with `compose` on depoked metatiles, differ from those on
full metatiles; the circuits themselves are the same.

**T2. D(S) does not depend on the order.** Removing removable orbits in
any order, one or many at a time, until none is left, ends in the same
metatiles.

Proof. Take two removable orbits O₁, O₂ of S.

Case 1: no crossing in common. Removing O₁ changes no line that ends at a
crossing of O₂'s pair unless that line also ends at O₁'s pair, and a turn
at O₂'s pair does not. So every turn at O₂'s pair is still there and O₂
is still removable. The two removals act on different crossings, so they
commute.

Case 2: a crossing in common, pairs (i, i + 1) and (i + 1, i + 2) in one
edge's numbering. A type cannot have both turns. For two edges that meet,
if one type has the first turn the other must have the second (O₂ is
removable), and so on round the class: every type has exactly one of the
two. A type with the first turn has a line L ending at i + 2. Removing O₁
deletes the turn and leaves L ending at the one crossing kept. Removing O₂
joins the turn to L, which leaves L ending at the one crossing kept. The
same for a type with the second turn. So the two removals give equal
metatiles.

Each removal lowers the number of crossings, so removal ends. With the two
cases, any two removals from one state can be completed to a common state;
by Newman's lemma the end state is unique. ∎

Tests: "ends in the same metatiles whichever end orbits are chosen from,
and one orbit at a time", and `sameOtherOrder` in every saved row.

**T3. Depoking commutes with substitution.** For every state S with edges
meeting as in D1, and S′ got from S by any number of steps,

    D(step(S′)) = D(step(S)).

In particular D(Sₙ₊₁) = D(step(D(Sₙ))): the depoked metatiles of each
level are made from those of the level below, by `step` and then steps of
D7. They are a substitution system of their own, and the full metatiles
are not needed to build them.

Proof. It is enough to show that for a removable orbit O of S, step(S
without O) is step(S) with some removable orbits removed; T2 then gives
the same end state.

A parent edge is its parts in order (`edgeParts`), each a child edge with
its crossings reversed. Mark, on every parent edge, the two crossings of
O's pair in each part whose child edge is in O's class. When two parent
edges meet, their parts meet part for part in reverse order and each pair
of parts is a meeting of child edges; O is closed under meetings, so the
marked crossings of the two parent edges are the same points. The marked
pairs are therefore whole orbits of level n + 1. Each is removable: at a
meeting of parent edges the two parts meet, one of the two children has a
turn at the pair, and a child's line with both ends on the parent's border
is a line of the parent.

Removing them from step(S) gives step(S without O). On the parent's
border the same crossings are gone. Inside the parent, a glued pair of
child edges is a meeting: where one child had the turn, the parent's
strand went from the other child's line x through the turn to its line y,
and now goes from x to y directly; where both had it, a circuit of the
parent is gone. Every route keeps its two ends. ∎

Tests: "commutes with substitution" (after every step, not only the
last), `sameFromBelow` in every saved row: levels 0 to 8 of the four
combinations in the first report command and levels 0 to 7 of all 64
combinations of rule 258.

**T4. What `step` on depoked metatiles means.** By T1 and T3 the depoked
metatiles are a chord system for the same strands: a line of D(Sₙ)(T) is
a stretch of one strand, it enters and leaves T at the line's two ends,
and between them it leaves T only through turns taken in. A turn taken in
at step k was a line of the neighbour's metatile after k − 1 steps, which
may itself contain turns taken in from further out. So a depoked line
stays within k supertiles of T, k the number of steps. It is not confined
to T.

## Computed

### 258 · 001010110

| Level | Full crossings | Depoked crossings | Steps | Orbits | Certain pokes | = n − 1 | = n − 2 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 30 | 30 | 0 | 0 | 0 |  |  |
| 1 | 142 | 48 | 1 | 14 | 34 | no |  |
| 2 | 602 | 48 | 2 | 74 | 127 | no | no |
| 3 | 2550 | 48 | 2 | 328 | 540 | no | yes |
| 4 | 10802 | 48 | 2 | 1404 | 2283 | no | yes |
| 5 | 45758 | 48 | 2 | 5962 | 9672 | no | yes |
| 6 | 193834 | 48 | 2 | 25270 | 40967 | no | yes |
| 7 | 821094 | 48 | 2 | 107060 | 173540 | no | yes |

Steps: steps of D7 from the full metatiles. Orbits: orbits removed.
Certain pokes: D8 on the full metatiles; none is outside a removable
orbit. "= n − 1", "= n − 2": the depoked metatiles equal those one and two
levels down (`sameState`).

Period 2 from level 1, never 1. 48 crossings are 24 lines over the nine
types, two to four per type.

What the full metatiles look like (test: "from level 2 no line of a full
metatile crosses it"):

| Level | Full lines | Joining two edges | Of those, edges not neighbours | Depoked lines | Joining two edges | Most full lines in one depoked line |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | 15 | 15 | 8 | 15 | 15 | 1 |
| 1 | 71 | 43 | 13 | 24 | 24 | 5 |
| 2 | 301 | 55 | 0 | 24 | 24 | 14 |
| 3 | 1275 | 57 | 0 | 24 | 24 | 57 |
| 4 | 5401 | 55 | 0 | 24 | 24 | 233 |
| 5 | 22879 | 57 | 0 | 24 | 24 | 989 |
| 6 | 96917 | 55 | 0 | 24 | 24 | 4181 |

From level 2 a full metatile has no line between edges that are not
neighbours, and 55 or 57 lines over the nine types that join two
neighbouring edges. Everything else is a turn. All 24 depoked lines join
two edges. A depoked line that crosses the supertile is a strand that runs
along the border in short lines, leaving and re-entering through
neighbours' turns: 4181 full lines in one depoked line at level 6. Two
thirds of the full lines are turns given up to neighbours.

### All 64 combinations of rule 258

| Period | Crossings | Combinations | Repeats from level |
| --- | --- | --- | --- |
| 1 | 38 | 32 | 1 to 2 |
| 1 | 48 | 4 | 1 |
| 1 | 70 | 5 | 1 to 3 |
| 1 | 78 | 16 | 1 to 2 |
| 2 | 48 | 6 | 1 |
| 2 | 56, 66 | 1 | 1 |

Period and level of first repeat are found on depoked metatiles built to
level 12 from below (test: "all 64 combinations of rule 258"). Crossings
are those of level 12; the one combination with period 2 and 66 crossings
alternates 56 and 66. Levels 0 to 7 were also depoked from the full
metatiles (821094 crossings at level 7) and agree with the build from
below at every level (`sameFromBelow`).

| Most steps at any level 0 to 7 | Combinations |
| --- | --- |
| 1 | 11 |
| 2 | 48 |
| 3 | 4 |
| 4 | 1 |

Over the 64 combinations and levels 0 to 7: certain pokes outside a removable orbit, 0; certain pokes left after depoking, 0; circuits closed inside a type by joins, 396050.

### Checks

| Level | 128 full | depoked | steps | 023468 full | depoked | steps | 01234568 full | depoked | steps |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 28 | 28 | 0 | 34 | 34 | 0 | 54 | 54 | 0 |
| 1 | 54 | 28 | 1 | 70 | 52 | 1 | 196 | 46 | 4 |
| 2 | 54 | 28 | 1 | 214 | 60 | 2 | 798 | 84 | 3 |
| 3 | 54 | 28 | 1 | 814 | 128 | 3 | 3348 | 132 | 3 |
| 4 | 54 | 28 | 1 | 3366 | 144 | 4 | 14150 | 124 | 5 |
| 5 | 54 | 28 | 1 | 14166 | 204 | 5 | 59908 | 172 | 5 |
| 6 | 54 | 28 | 1 | 59926 | 220 | 6 | 253742 | 164 | 7 |
| 7 | 54 | 28 | 1 | 253758 | 280 | 7 | 1074836 | 212 | 7 |
| 8 | 54 | 28 | 1 | 1074854 | 296 | 8 | 4553046 | 204 | 9 |

- **128 · 010100000** is not left untouched. Its full metatiles have 54
  crossings from level 1 and repeat with period 2; 5 orbits are removable
  at every level from 1 and the depoked metatiles have 28 crossings, also
  with period 2 (from level 0). By T1 its endless line is still there, as
  a line of the depoked metatiles.
- **023468 · 110000001** and **01234568 · 400420040** do not repeat to
  level 30 (test). Their depoked crossings grow by 76 and by 40 every two
  levels, against 320, 398, 502, 580, 684 free crossings at levels 4 to 8
  for the pokes of PR #281 on 01234568 · 400420040, which follow U-turns
  of any width one type at a time. The number of steps grows with the
  level.

### Bundles

For the two combinations that do not repeat, the bundle pictures (D9) of
the depoked metatiles do, with period 2: from level 3 for
023468 · 110000001 (40 bundles at odd levels, 37 at even) and from level
2 for 01234568 · 400420040 (39 bundles). Test, to level 30: each level's
bundle picture equals the one two levels down, and each bundle is as wide
as two levels down or two lines wider. The bundles that grow all join two
neighbouring edges (`gainOffCorner2` is 0 in every saved row): 19 bundles
gain two lines every two levels in 023468 · 110000001 and 10 in
01234568 · 400420040 (`widthGain2` is 38 and 20).

So in these two the depoked metatile at level n is a fixed picture of
period 2 with widths that grow by 2 per two levels on corner bundles. The
bundle picture is a picture only: bundles were merged one type at a time,
and it has not been shown that the merged metatiles are closed under
`step`.

## Where the proposal needed changing, and where it stops

1. The possible neighbours are fewer than the metatiles with a matching
   edge class: 101 pairs of 264. Using the class would test neighbours
   that never occur and remove less.
2. Testing one type against its neighbours (D8) is not enough to change
   the metatiles consistently; the orbit condition (D5) is. In rule 258
   the two agree on every case computed. In 023468 · 110000001 one pair
   per even level is a certain poke that cannot be taken in.
3. Corners are not handled, and that is the whole of what is left growing
   in 023468 · 110000001 and 01234568 · 400420040: lines round a corner,
   two more per corner bundle every two levels.
4. Depoking does not leave rule 128 alone.
5. A depoked line is not confined to its supertile (T4), and its tile
   count is only that of the type's own lines in it. The `chords` of
   `depokedState`, built from below, leave out the turns given up between
   children at every level and are smaller again.
6. Circuits close at a lower level after depoking than before (after
   T1), so per-level circuit counts on depoked metatiles are not those of
   the full ones.

## Interface

`web/src/lib/hierarchy/depoke.ts`:

- `depokeSteps(rule, combo, level, type)`: the iterations from the full
  metatile. Each has the metatile after the step (`state`), the pairs
  removed (`edge`, `i`, `kind` turn or join, the two `lines`, and `cases`:
  each type that can lie across, its edge, its pair and whether it has the
  turn), circuits closed, and maps between positions before and after
  (`from`, `into`).
- `depokedState(rule, combo, level)`: all nine depoked metatiles, built
  from the level below (T3). The same type as a full state.
- `depokedLines(rule, combo, level, type)`: for each crossing of the full
  metatile, the depoked line its line is part of, −1 for a turn given up,
  −2 for a closed circuit; and the full position of each depoked crossing.
- `depokedBuild(rule, combo, level)`: the steps from `step` of the depoked
  level below to this level.
- `depokeStep`, `depokeAll`, `certainPokes`, `removableOrbits`, `bundles`,
  `edgeClasses`: the pieces the above are made of.

`web/src/lib/hierarchy/edgeInspect.ts`:

- `inspectEdge(state, type, edge)`: one side of a type's metatile against
  every (type, side) of `adjacencies()` that can lie across it, glued with
  the crossings matched. Per neighbour: what its line through each
  crossing does (back to the side at another crossing, or out by another
  side), its pokes (pairs it closes with a U-turn where the type does not;
  `every` when every neighbour does, which is D8), and the circles closed
  across the side. Over all neighbours: the crossings every neighbour
  joins the same way, and per family of nested U-turns how many ways the
  neighbours join its crossings.

## Figures

Each figure is one level of 258 · 001010110, written by
`web/circuit-classes/depoke-figure.ts` (`… -- 258 001010110 4 out.svg`;
levels 5 to 7 rendered to PNG with `rsvg-convert -w 2400`). For each type:
the full metatile, the depoked one, and the first 108 crossings of the
type's fullest edge laid out in a row. A full line has the colour of the
depoked line it becomes part of; red lines are turns given up; grey arcs
outside the hexagon and below the row are turns taken in.

![Level 4](depoke-258-001010110-L4.svg)

![Level 5](depoke-258-001010110-L5.png)

![Level 6](depoke-258-001010110-L6.png)

![Level 7](depoke-258-001010110-L7.png)

At these levels the lines of a full metatile lie within a hair of the
border, which is the observation the proposal started from. The rows show
the pattern: coloured arcs with red turns inside them, each joined to the
next by a grey turn below. The
depoked metatiles of levels 4 and 6 are equal, and so are those of levels
5 and 7.

## Open

- Corners: the same test over the arrangements of types round a vertex.
  The lines left growing in 023468 and 01234568 are of this kind. Done in
  `docs/research/corners/CORNERS.md`: with the circles round vertices
  removed as well, both repeat with period 2.
- Whether the bundle pictures are closed under `step` with widths as
  weights.
- Other rules. Only rule 258, 128 · 010100000, 15 · 000000000,
  023468 · 110000001 and 01234568 · 400420040 were run.
