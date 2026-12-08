# Repeating substructures: definitions and proofs

A combination whose metatiles do not repeat may still contain a set of
strands that does: lines that decompose into lines of the same set at
every level, with the same picture every p levels once everything else is
deleted. This file defines such a set, proves what it gives, and reports
what a first computation finds. `web/src/pages/substructure/maths.ts`
computes every object defined here; `__tests__/maths.test.ts` checks every
number quoted. The last part, "Long lines", drops closure and compares
only the widest lines of a metatile with those two levels down.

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
from level n₁ ≥ n** when the restricted metatiles of the carried marking
at level n₁ + p equal those at level n₁, for all nine types (`sameState`:
same crossings per edge, same pairs).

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

## What a closed marking gives

**T1. Closure passes up.** If M is closed then M⁺ is closed.

Proof. (mate) A parent line is a chain of child lines; consecutive ones
are joined at two crossings that lie on glued child edges, and glued child
edges meet. By (meet) at level n the two joined crossings are both marked
or both unmarked, and by (mate) so are the two ends of each child line. So
every crossing along the chain agrees with the first, including the
parent line's two ends. (meet) When two level-(n + 1) edges meet, their
parts meet part for part in reverse order (`adjacency.ts`), and each such
pair of parts is itself a pair of level-n edges that meet. `compose`
writes a parent edge as its parts in order, each reversed, so position P
of one parent edge and position m − 1 − P of the other are a pair of
level-n crossings that meet, and (meet) at level n applies. ∎

**T2. The restricted metatiles are a chord system.** If M is closed then
`step` applies to the restricted borders R(M) and

    R(M⁺) = step(R(M)),

for the crossings per edge, the pairing and the tiles passed.

Proof. `compose` uses three things. The parent's border: each parent edge
is its parts in order, each reversed; the marked crossings of the parent
edge are the marked crossings of the parts in the same order, so
renumbering commutes with it. The glued pairs: crossing i of one edge
against crossing m − 1 − i of the other; by (meet) the marked crossings on
the two sides are mirror images, so there are equally many (c, say) and
the marked crossing of rank r on one side is against the marked crossing
of rank c − 1 − r on the other, which is the same rule applied to the
restricted edges. The children's pairings: restricted by (mate). So a
route followed through the restricted children visits the same child
lines as the route through the full children that starts at the same
marked crossing. ∎

T2 has no hypothesis about unmarked crossings lying between marked ones.
Interleaving is harmless.

**T3. Repeating once is repeating forever.** If a closed M repeats with
period p from level n₁ (D5), then its restricted metatiles at levels k and
k + p are equal for every k ≥ n₁. A closed M repeats for some n₁ and p
exactly when the number of marked crossings stays bounded over all later
levels.

Proof. By T1 and T2 the restricted borders of consecutive levels are
related by `step`, a function. Equal borders at n₁ and n₁ + p give equal
borders at n₁ + 1 and n₁ + p + 1, and so on. If the counts are bounded
there are finitely many possible borders, so two levels agree. If M
repeats, the counts are periodic. ∎

**The reduced tile.** Let M repeat with period p from level n₁. Give each
type T the hexagon with the lines of R(M) at level n₁. Strands are
disjoint curves, so the pairing has no two lines that separate each
other's ends (the test checks this for every border it builds) and the
lines can be drawn as disjoint chords: it is a tile with several
crossings per edge. Substitute it by the same tables. By T2 its level-k
metatile is the restricted metatile of level n₁ + k, so the pictures
recur every p levels for ever, and every line of every level is a chain
of child lines with no end inside the supertile: at each glued edge a
marked crossing is against a marked crossing. Each strand of the reduced
tiling is a marked strand of the original tiling, with the reduced tile in
the place of the level-n₁ supertile. If M is growing (D8) the lines get
longer without bound, as the infinite line's do; if M is stationary, T6
says what the strands are.

**What fails without (meet).** Take a family of lines per type and level
that satisfies only the downward half: every family line at level n + p
is a chain of family lines at level n, and the restricted pictures at n
and n + p agree.

- `step` is not defined on the restricted borders. Two glued edges can
  carry different numbers of family crossings, or the same number with
  rank r on one side lying against an unmarked crossing. A family line in
  a child that is not part of a family line of the parent ends at a glued
  edge. The reduced tiling has loose ends.
- Agreement at n and n + p does not give agreement at n + 2p. Two
  consecutive child lines are joined because their ends are at positions
  i and m − 1 − i of the full edge. Rank within the family carries that
  from one period to the next only when the family crossings on the two
  sides are mirror images, which is (meet). Otherwise the picture has to
  be checked again at every period, and I know no finite check.

**T4. Bounded means sparse.** A closed marking of level n repeats (for
some n₁, p) exactly when none of its crossings lies on a dense edge.

Proof. A level-(n + k) edge of kind x is made of level-n edges, E^k[x, y]
of them of kind y, with E = `partsMatrix()`. Its marked crossings under
M⁺ᵏ are the marked crossings of those level-n edges, so their number is
Σ_y E^k[x, y]·c(y), where c(y) is the number of marked crossings on edge
kind y at level n. This is bounded in k for every x exactly when c(y) = 0
for every dense y. T3 turns bounded into repeating. ∎

A consequence for whole rules. Every dense edge has class 0 or 5 (test).
A rule that uses neither class has all its level-0 crossings on sparse
edges; the marking of every crossing is closed, so by T4 its metatiles
repeat, whatever the combination. Rule 128 is such a rule. A rule that
uses class 0 or 5 has a crossing on a dense edge at level 0, so its
counts are unbounded.

**T5. The largest marking of a level.** The closed markings of level n
are exactly the unions of components. So unions and intersections of
closed markings are closed, and the union S*ₙ of the components lying
wholly on sparse edges is the largest marking of level n that repeats. It
is unique. (S*ₙ)⁺ ⊆ S*ₙ₊₁.

Proof. A closed marking containing a crossing contains its mate and
everything it meets, hence its component; a union of components
satisfies (mate) and (meet). The rest is T4, and T1 for the inclusion. ∎

There need not be a largest one over all base levels. In both rules with
growing crossings computed below, S*ₙ₊₁ is larger than (S*ₙ)⁺ at every
level reached, and the number of crossings in S*ₙ grows with n.

**T6. Stationary markings are circuits.** Let M be closed, repeating and
stationary, with no line longer than L tiles at any level. In a tiling in
which every finite set of tiles lies in one supertile, every marked
strand is a closed circuit, of at most 8·q·L tiles where q is the most
lines M has in one type.

Proof. Take a marked crossing x on a level-n supertile and a connected
run of its strand through x. The run lies in a level-N supertile W. The
part of the strand inside W through x is either a line of W or closes
inside W. If it is a line of W, the chain argument of T1 makes it a line
of the marking at level N, so it has at most L tiles. So a run of more
than L tiles lies on a circuit. A circuit closing at level N is a chain
of marked lines of the children of one supertile. ∎

I have not treated tilings with two half-planes of supertiles meeting
along an infinite line of edges; T6 may fail along such a line.

## Algorithm

Input: a rule, a combination, a top level N. Write C_n for the number of
crossings on the nine borders of level n.

1. Build the borders of levels 0 to N with `step`. Time and memory are
   proportional to C_0 + … + C_N.
2. At level N, join each crossing to its mate and to the crossings it
   meets (union-find, `components`). Each crossing has one mate and its
   edge meets at most 4 others (test), so this is at most 5·C_N unions.
3. Drop every component with a crossing on a dense edge. What is left is
   S*_N.
4. To tell stationary from growing, do steps 2 and 3 at each base level
   n ≤ N, carry the component labels up to N (`carry`) and record each
   component's longest line per level (`longest`). Time is proportional
   to (N + 1)·(C_0 + … + C_N). A component is proved stationary when its
   restricted borders, tiles passed included, come back (T2: everything
   later is then a function of a state already seen).

There is no search over subsets or over lower levels: by T5 the answer at
a level is one partition, and S*_N already contains (S*ₙ)⁺ᴺ⁻ⁿ for every
n < N. Starting high is right: one pass at N covers every base level
below it.

The cost is linear in C_N, and C_N itself is the limit. In the two rules
below it grows by a factor of about 4.2 per level (tables), so each level
costs about four times the one before. I see no way to find S*_N without
the full level-N borders, because whether a crossing on a sparse edge
survives depends on where its line and the lines it meets end.

## Computed

Everything here is asserted in `web/src/pages/substructure/__tests__/maths.test.ts`
(`npx vitest run src/pages/substructure`; the last level of each table
for 023468 and 15 needs `SUBSTRUCTURE_DEEP=1`, which takes a few minutes).

### Edges

Of the 54 edge kinds (type.edge), 44 are sparse. The 10 dense ones:

    Delta.2  Sigma.2  Phi.2  Psi.2      class −5
    Pi.1  Phi.3  Psi.1  Psi.3           class 5
    Phi.4  Psi.4                        class 0

Sparse was decided by following a column of E^k until it repeated; dense
by an entry passing 10⁹. A second test confirms it another way: an edge
is dense exactly when it is a part, at some depth, of an edge that
contains two copies of itself at some depth.

### Rule 128

| | |
| --- | --- |
| Combinations | 32 |
| Crossings on dense edges, levels 0 to 14, any combination | 0 |
| S*ₙ, levels 0 to 14, any combination | every crossing |
| Combinations whose longest line grows at every level to 14 | 11 |
| Combinations whose borders, tiles passed included, come back by level 14 | 21 |

So under rule 128 the largest repeating marking is everything, as T4
says it must be. The 21 are stationary: every strand is a circuit (T6).
The 11 growing ones are 000000000, 001000000, 010000000, 011000000 (six
components each at level 6) and 000010000, 000100000, 001010000,
001100000, 010010000, 010100000, 011100000 (one component each).

For 010100000, the infinite line, levels 0 to 9: one component at every
level, holding all 28 crossings at level 0 and all 54 from level 1; the
borders at levels 1 and 3 are equal and those at 1 and 2 are not; the
longest line passes 1, 9, 83, 667, 5265, 41465, 326467, 2570283,
20235809, 159316201 tiles. The infinite line is that component. Nothing
smaller is closed: by T5 a closed marking is a union of components and
there is one.

### 023468 · 110000001

| Level n | Crossings | On sparse edges | In S*ₙ | Components | Longest line in S*ₙ (tiles) |
| --- | --- | --- | --- | --- | --- |
| 0 | 34 | 32 | 0 | 0 | |
| 1 | 70 | 60 | 0 | 0 | |
| 2 | 214 | 172 | 0 | 0 | |
| 3 | 814 | 636 | 192 | 10 | 71 |
| 4 | 3366 | 2612 | 1342 | 66 | 71 |
| 5 | 14166 | 10972 | 6312 | 313 | 71 |
| 6 | 59926 | 46396 | 29874 | 1388 | 1488 |
| 7 | 253758 | 196444 | 129832 | 5957 | 1488 |

A non-empty repeating marking exists from level 3. Each component of
each base level was carried to the top level: none has a longer line at
any later level than at its base. S*₃ is proved stationary: its
restricted borders, tiles passed included, at levels 4 and 6 are equal.
For the higher base levels the run is too short to see a return, and the
statement is only that no line grew in the levels computed (one level,
for base 6 in the deep run; none for the top level itself).

### Rule 15, all four combinations

000000000:

| Level n | Crossings | On sparse edges | In S*ₙ | Components | Longest line in S*ₙ (tiles) |
| --- | --- | --- | --- | --- | --- |
| 0 | 20 | 12 | 0 | 0 | |
| 1 | 126 | 94 | 68 | 11 | 2 |
| 2 | 584 | 448 | 368 | 57 | 2 |
| 3 | 2534 | 1958 | 1648 | 257 | 2 |
| 4 | 10784 | 8344 | 7060 | 1099 | 2 |
| 5 | 45742 | 35406 | 29996 | 4671 | 2 |
| 6 | 193816 | 150032 | 127144 | 19797 | 2 |

The other three, levels 0 to 5:

| Combination | In S*ₙ | Longest line in S*ₙ |
| --- | --- | --- |
| 000010000 | 0, 34, 368, 1648, 7060, 29996 | 0, 2, 5, 5, 5, 5 |
| 000000010 | 0, 38, 330, 1610, 7022, 29958 | 0, 2, 4, 4, 4, 4 |
| 000010010 | 0, 30, 330, 1610, 7022, 29958 | 0, 2, 4, 4, 4, 4 |

In all four, no component of any base level has a longer line at a later
level. For 000000000, S*₁ and S*₂ are proved stationary (restricted
borders with tiles passed return with period 2, from levels 2 and 3).

### Checks of the theorems on this data

For every base level in the tables and every later level: the carried
marking is closed (T1); `step` of the restricted borders equals the
restricted borders one level up, tiles passed included (T2); striking
out (`largestClosed`) and components give the same S*ₙ (T5).

## Reading of the results

A closed, repeating set of strands exists in both rules whose crossings
grow, at every level from 3 (023468 · 110000001) or 1 (rule 15), and it
holds half to two thirds of all crossings at the top level computed. Every part of it found so far is
stationary: lines of at most 2 to 5 tiles under rule 15, at most 1488
under 023468 · 110000001. By T6 these are closed circuits that straddle
supertile edges. They give reduced tiles that repeat, and the reduced
tiling zooms out for ever, but what it shows is the same bounded
circuits at every scale. Nothing found in these two rules grows the way
the infinite line does.

That is a statement about levels up to 7 and 6. A growing component
could first appear at a higher base level; S*ₙ gains new components at
every level computed.

## Open

- Whether a rule using class 0 or 5 can have a growing component at all.
  A strand of one never crosses a dense edge of any level from its base
  level up; I have no proof that this forces it to close.
- Types refined by context (a type together with its slot and parent
  type, to some depth) would allow markings that differ between copies
  of one type. T1 to T5 go through with the refined edge kinds. I expect
  the dense edges to stay dense under any finite refinement, since a
  dense edge keeps containing more copies of each of its refined kinds,
  but I have not proved it or computed it.
- The downward-only families of "What fails without (meet)": a line
  whose chain of children repeats in shape while its neighbours do not.
  The definitions here exclude it. Detecting one needs a different
  invariant from border positions, for instance the sequence of slots
  and edges the line passes (`follow.ts`), and I have no theorem for it.

## Long lines: a looser reading

The definitions above ask for a set closed across edges. This part asks
less: do the few longest lines of a type's metatile at level n look like
the few longest at level n − 2, whatever the short lines do. Crossing
counts may grow. `web/src/pages/substructure/longLines.ts`, `poked.ts` and
`report.ts` compute everything here. The numbers are saved in
`__tests__/long-lines.json` (written by
`web/circuit-classes/long-lines-report.ts`) and
`__tests__/longLines.test.ts` recomputes them.

Four combinations are compared: 01234568 · 400420040, 023468 · 110000001,
15 · 000000000 and 258 · 000000000. All four rules use class 0 or 5, so
all four put crossings on dense edges and none can repeat in full (T4).

### Definitions

**D9. Two rankings.** A line's **tiles** is the number of tiles its strand
passes inside the supertile. Its **span** is the distance between its two
ends on the regular hexagon of side 1, crossing k of n on an edge placed
(k + 1)/(n + 1) of the way along it, as the Meta Explorer draws it.

**D10. Picture, and the top-k match.** The picture of a set of lines is
the border restricted to them (D4): how many of their ends are on each
edge and which end is joined to which, in order round the hexagon. Two
levels **match to k** under a ranking when, for every k′ ≤ k at which both
levels have a strict gap between line k′ and line k′ + 1, the k′ longest
lines have the same picture (`topMatch`). Ties are never split.

**D11. Through lines.** A through line joins two different edges. It is a
**corner line** when the edges are next to each other and a **crosser**
otherwise. The **skeleton** of a metatile is the number of through lines
per pair of edges (`skeleton`).

**D12. Found again.** The through lines of level n − 2 found again at
level n are the k widest, k the top-k match by span among through lines
only (`recurrence`). The **move** of an end is the change in its place
along its edge between the two levels.

**D13. Pieces.** The pieces of a level-n line d levels down are the lines
of the level-(n − d) supertiles its strand passes, in order
(`Decomposer.pieces`).

**D14. Poked and free.** A crossing x on edge j of a type T is **poked**
when every type that can lie across that edge sends a strand entering
there straight back through the same edge, all to the same crossing of T.
Otherwise it is **free**. The **poked metatile** joins free crossings:
follow T's line from a free crossing; at a poked crossing step to where
the poke returns and go on; stop at the next free crossing (`poked`).

### Proved

**T7. Carried lines.** A line's tiles are the sum of its pieces' tiles. A
child line with both ends on the parent's border is a line of the parent
with the same tiles and a smaller span.

Proof. `compose` builds a parent line as a chain of child lines and adds
their tiles. A chain of one child line is that line; the child edge is a
part of the parent edge, so the two ends are closer together on the
parent's hexagon than on the child's. ∎

So a tile count that is the longest at one level appears again at every
later level on shorter and shorter lines near the border. In
01234568 · 400420040 the longest line of level 4 passes 528 tiles; lines
of 528 tiles are the second and third widest through lines of Gamma at
level 5.

**T8. The skeleton is the picture.** Two metatiles with the same skeleton
have the same picture of through lines.

Proof. Strands do not cross. Take two through lines with ends x before y
on edge a, in border order. The line from x cuts the hexagon in two, and y
is on the side that runs on from x round the border to x's other end. The
line from y stays on that side, so its other end comes no later round the
border than x's other end: on an edge no further from a, and if on the
same edge, before it. So along edge a the ends going to the edge five
steps on come first, then four steps on, down to one step on, and lines
between the same two edges are nested. The counts fix everything. ∎

So the layout of bundles of parallel through lines, widths ignored, is
the set of edge pairs with a line, and the widths are the skeleton. The
top-k match among through lines compares skeletons of the k widest.

**Pokes.** By D14 a strand that enters a T at a free crossing follows
the poked line to its other end in every tiling, leaving T only for the
pokes, which do not depend on the neighbour. A poked line counts the
tiles passed inside T.

### 01234568 · 400420040

![Metatiles of 01234568 · 400420040, levels 5 to 8, with the through lines found again from two levels down in red](long-lines-01234568.svg)

Every through line is drawn; red ones are found again from two levels
down (D12). Level 5 and level 7 show the same crossers in the same
places, and so do levels 6 and 8. Odd and even levels differ.

| Level n | Crossings | On dense edges | Longest line (tiles) | Lines per type | Through lines per type | k by span, n − 2 | k by tiles, n − 2 | k by span, n − 1 | Through lines found again from n − 2 | Largest move of an end |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 54 | 10 | 1 | 3 | 3 |  |  |  |  |  |
| 1 | 196 | 42 | 8 | 10 to 11 | 6 to 9 |  |  | 0 |  |  |
| 2 | 798 | 178 | 51 | 39 to 45 | 7 to 10 | 0 to 1 | 0 | 0 | 0 to 1 | 0.3889 |
| 3 | 3348 | 754 | 133 | 162 to 189 | 10 to 14 | 0 to 1 | 0 | 0 | 0 to 1 | 0.5778 |
| 4 | 14150 | 3194 | 528 | 683 to 799 | 17 to 22 | 1 | 2 | 0 | 1 to 6 | 0.4301 |
| 5 | 59908 | 13530 | 2479 | 2890 to 3383 | 20 to 26 | 5 to 7 | 2 | 0 | 4 to 8 | 0.0507 |
| 6 | 253742 | 57314 | 10131 | 12239 to 14329 | 27 to 34 | 7 to 30 | 16 to 18 | 0 | 5 to 16 | 0.0200 |
| 7 | 1074836 | 242786 | 49321 | 51842 to 60697 | 30 to 38 | 32 to 123 | 74 to 86 | 0 | 10 to 18 | 0.0035 |
| 8 | 4553046 | 1028458 | 201714 | 219603 to 257115 | 37 to 46 | 149 to 520 | 320 to 374 | 0 | 15 to 26 | 0.0011 |

The k columns give the smallest and largest value over the nine types.
The match with level n − 1 is 0 at every level by both rankings: the
period is 2, never 1.

Per type, the largest k matching level n − 2 by span and by tiles, and
the through lines found again:

| Type | span, L4 | span, L5 | span, L6 | span, L7 | span, L8 | tiles, L4 | tiles, L5 | tiles, L6 | tiles, L7 | tiles, L8 | again, L4 | again, L5 | again, L6 | again, L7 | again, L8 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Gamma | 1 | 5 | 28 | 94 | 492 | 2 | 2 | 16 | 74 | 320 | 1 of 8 | 4 of 12 | 12 of 18 | 14 of 22 | 22 of 28 |
| Delta | 1 | 6 | 26 | 101 | 471 | 2 | 2 | 18 | 86 | 374 | 1 of 8 | 5 of 13 | 11 of 18 | 15 of 23 | 21 of 28 |
| Theta | 1 | 7 | 27 | 114 | 483 | 2 | 2 | 18 | 86 | 374 | 6 of 8 | 5 of 10 | 16 of 18 | 15 of 20 | 26 of 28 |
| Lambda | 1 | 6 | 28 | 32 | 501 | 2 | 2 | 18 | 86 | 374 | 1 of 8 | 5 of 12 | 11 of 18 | 11 of 22 | 21 of 28 |
| Xi | 1 | 6 | 29 | 107 | 502 | 2 | 2 | 18 | 86 | 374 | 3 of 7 | 5 of 11 | 13 of 17 | 15 of 21 | 23 of 27 |
| Pi | 1 | 6 | 30 | 123 | 520 | 2 | 2 | 18 | 86 | 374 | 1 of 7 | 7 of 13 | 11 of 17 | 17 of 23 | 21 of 27 |
| Sigma | 1 | 6 | 26 | 101 | 471 | 2 | 2 | 18 | 86 | 374 | 1 of 10 | 5 of 14 | 13 of 22 | 17 of 26 | 25 of 34 |
| Phi | 1 | 6 | 26 | 33 | 454 | 2 | 2 | 18 | 86 | 374 | 1 of 8 | 5 of 11 | 11 of 18 | 10 of 21 | 21 of 28 |
| Psi | 1 | 5 | 7 | 111 | 149 | 2 | 2 | 18 | 86 | 374 | 1 of 7 | 8 of 12 | 5 of 17 | 18 of 22 | 15 of 27 |

Both rankings match to at least 1 from level 4 in every type, and to at
least 5 by span from level 5. The matched k grows with the level because
the picture gains lines without losing any, as the next table shows.

Crossers per type as pair:count, then the number of corner lines:

| Type | L2 | L3 | L4 | L5 | L6 | L7 | L8 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Gamma | 13:1; 7 | 02:1 35:1; 10 | 13:1; 17 | 02:1 35:1; 20 | 13:1; 27 | 02:1 35:1; 30 | 13:1; 37 |
| Delta | 04:1; 7 | 02:2 24:1; 10 | 04:1; 17 | 02:2 24:1; 20 | 04:1; 27 | 02:2 24:1; 30 | 04:1; 37 |
| Theta | 04:1; 7 | 02:2 24:2; 6 | 04:1; 17 | 02:2 24:2; 16 | 04:1; 27 | 02:2 24:2; 26 | 04:1; 37 |
| Lambda | 04:1; 7 | 02:2 24:1; 9 | 04:1; 17 | 02:2 24:1; 19 | 04:1; 27 | 02:2 24:1; 29 | 04:1; 37 |
| Xi | 14:1; 6 | 02:1 24:2; 8 | 14:1; 16 | 02:1 24:2; 18 | 14:1; 26 | 02:1 24:2; 28 | 14:1; 36 |
| Pi | 14:1; 6 | 02:1 24:1; 11 | 14:1; 16 | 02:1 24:1; 21 | 14:1; 26 | 02:1 24:1; 31 | 14:1; 36 |
| Sigma | 04:1; 9 | 02:1 24:1 25:1; 11 | 04:1; 21 | 02:1 24:1 25:1; 23 | 04:1; 33 | 02:1 24:1 25:1; 35 | 04:1; 45 |
| Phi | 04:1; 7 | 02:2 24:1; 8 | 04:1; 17 | 02:2 24:1; 18 | 04:1; 27 | 02:2 24:1; 28 | 04:1; 37 |
| Psi | 14:1; 6 | 02:1 24:1; 10 | 14:1; 16 | 02:1 24:1; 20 | 14:1; 26 | 02:1 24:1; 30 | 14:1; 36 |

From level 4 to level 8, in every type, the crossers of level n are those
of level n − 2, pair for pair, and every corner that has lines has
exactly two more (test). In widths: w(n) = w(n − 2) + 2 on corner pairs
and w(n) = w(n − 2) on crossers. The growth is additive; the matrix is
the identity and the constant is 2 per corner pair. Each type has one
crosser at even levels and two to four at odd levels. These are the big
lines of the picture.

Bundles in the strict sense, consecutive crossings joined to consecutive
crossings, do not compress the metatile: at level 8 there are 1358540
bundles for 2276523 lines, and the ratio is 0.60 from level 4. Their
layout does not repeat.

The widest through line of each type, its pieces two levels down, and
what it meets across the edges at its two ends (summed over the nine
types and every type that can lie across):

| Level | Tiles | Pieces two levels down | Pieces that join two edges | Pieces among the 3 widest of their metatile | Share of the tiles those carry | Lines met across its two ends | Of those, U-turns | Most tiles a met line passes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 3 | 133 | 57 | 35 | 17 | 52% | 31 | 31 | 1 |
| 4 | 528 | 97 | 16 | 10 | 60% | 30 | 30 | 1 |
| 5 | 2479 | 360 | 30 | 10 | 37% | 31 | 31 | 1 |
| 6 | 10131 | 559 | 22 | 7 | 36% | 30 | 30 | 1 |
| 7 | 49321 | 1944 | 40 | 10 | 30% | 31 | 31 | 1 |
| 8 | 201714 | 2869 | 28 | 7 | 35% | 30 | 30 | 1 |

Closed marking (S*ₙ, T5) and poked metatiles:

| Level n | In S*ₙ | Components | Longest line in S*ₙ | Free crossings, all types | Longest poked line (tiles) | Most pokes on one line | Bundles / lines |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 0 | 0 |  | 54 | 1 | 0 | 27 / 27 |
| 1 | 0 | 0 |  | 130 | 14 | 5 | 76 / 98 |
| 2 | 112 | 12 | 20 | 138 | 88 | 14 | 266 / 399 |
| 3 | 710 | 74 | 11 | 216 | 258 | 29 | 1030 / 1674 |
| 4 | 5462 | 369 | 507 | 320 | 1553 | 91 | 4252 / 7075 |
| 5 | 29986 | 1640 | 794 | 398 | 5057 | 183 | 17906 / 29954 |
| 6 | 145604 | 7071 | 10110 | 502 | 30654 | 476 | 75740 / 126871 |
| 7 | 656702 | 30088 | 15089 | 580 | 100498 | 953 | 320734 / 537418 |
| 8 | 2881050 | 127647 | 201693 | 684 | 611083 | 2401 | 1358540 / 2276523 |

What the tables say:

1. **Top-k match.** Yes, with period 2, from level 4, and by both
   rankings. The widest lines also keep their places: the largest move of
   an end among the lines found again is 0.43 at level 4, then 0.05,
   0.02, 0.0035 and 0.0011 at levels 5 to 8.
2. **Self-reproduction.** No. The widest line of level 8 has 2869 pieces
   two levels down. 28 of them join two edges, 7 are among the three
   widest of their own metatile, and those carry 35% of its tiles. Most
   of a big line's length is in short pieces. The big lines are not made
   of big lines.
3. **Continuation.** A wide line never meets a wide line. Across each
   end, every type that can lie there answers with a U-turn of one tile
   (test: 564 of 564 over levels 3 to 8 for the three widest through
   lines of each type). The strand comes straight back into the same
   supertile and goes on along another of its lines.
4. **Lengths.** The longest line grows by 18.6 and 19.9 over two levels
   at odd levels (133 → 2479 → 49321) and by 19.2 and 19.9 at even ones
   (528 → 10131 → 201714), close to the square of
   the growth of the crossing count (4.236 per level, 17.9 over two) and
   far from the growth of the tile count (62 over two, the square of
   λ in `CANONICAL.md`).
5. **Closed marking.** S*ₙ is not empty from level 2 and holds lines of
   up to 201693 tiles at level 8, but no component has a longer line at
   any later level (test). 27 of the 44 sparse edge kinds are never part
   of a larger edge (test). A component that lies on those has no
   crossing on any border one level up, so all its strands close inside
   the next supertile. The component with the longest line of S*₄ (507
   tiles) is of that kind (test).
6. **Free crossings** grow by a constant, not a factor: 320, 398, 502,
   580, 684 over all types at levels 4 to 8, 182 more every two levels, while
   crossings grow 18-fold. The poked metatile does not repeat.

So the shapes match because the skeleton has period 2 exactly, apart
from two more corner lines per corner, and the wide lines settle to fixed
places. That is a statement about the picture. It is not a closed
substructure (D2), and it is not a substitution on the wide lines alone
(point 2). What carries a wide line from level n to level n + 2 is the
whole neighbourhood of short lines it is made of.

### 023468 · 110000001

| Level n | Crossings | On dense edges | Longest line (tiles) | Lines per type | Through lines per type | k by span, n − 2 | k by tiles, n − 2 | k by span, n − 1 | Through lines found again from n − 2 | Largest move of an end |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 34 | 2 | 1 | 1 to 3 | 1 to 3 |  |  |  |  |  |
| 1 | 70 | 10 | 5 | 3 to 5 | 2 to 5 |  |  | 0 |  |  |
| 2 | 214 | 42 | 19 | 11 to 13 | 4 to 10 | 0 to 1 | 0 | 0 | 0 to 1 | 0.2500 |
| 3 | 814 | 178 | 124 | 41 to 47 | 8 to 11 | 0 to 3 | 0 to 1 | 0 | 0 to 3 | 0.2727 |
| 4 | 3366 | 754 | 740 | 163 to 191 | 8 to 15 | 0 | 1 to 2 | 0 to 2 | 0 |  |
| 5 | 14166 | 3194 | 3247 | 685 to 801 | 15 to 18 | 1 | 0 to 2 | 0 to 2 | 1 | 0.0717 |
| 6 | 59926 | 13530 | 18782 | 2891 to 3385 | 18 to 25 | 2 to 3 | 1 to 3 | 0 to 2 | 2 to 3 | 0.0313 |
| 7 | 253758 | 57314 | 163858 | 12241 to 14331 | 28 to 33 | 1 | 1 | 0 to 1 | 1 | 0.1387 |
| 8 | 1074854 | 242786 | 550931 | 51843 to 60699 | 39 to 52 | 0 to 3 | 0 to 2 | 1 | 0 to 3 | 0.5845 |

| Type | span, L4 | span, L5 | span, L6 | span, L7 | span, L8 | tiles, L4 | tiles, L5 | tiles, L6 | tiles, L7 | tiles, L8 | again, L4 | again, L5 | again, L6 | again, L7 | again, L8 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Gamma | 0 | 1 | 2 | 1 | 0 | 1 | 2 | 1 | 1 | 0 | 0 of 7 | 1 of 11 | 2 of 8 | 1 of 16 | 0 of 18 |
| Delta | 0 | 1 | 2 | 1 | 1 | 2 | 0 | 3 | 1 | 0 | 0 of 8 | 1 of 10 | 2 of 9 | 1 of 15 | 1 of 19 |
| Theta | 0 | 1 | 3 | 1 | 3 | 2 | 0 | 2 | 1 | 0 | 0 of 8 | 1 of 11 | 3 of 15 | 1 of 18 | 3 of 25 |
| Lambda | 0 | 1 | 3 | 1 | 1 | 2 | 0 | 2 | 1 | 0 | 0 of 6 | 1 of 9 | 3 of 11 | 1 of 16 | 1 of 21 |
| Xi | 0 | 1 | 3 | 1 | 0 | 2 | 0 | 2 | 1 | 0 | 0 of 6 | 1 of 10 | 3 of 13 | 1 of 17 | 0 of 23 |
| Pi | 0 | 1 | 3 | 1 | 0 | 2 | 0 | 2 | 1 | 0 | 0 of 4 | 1 of 8 | 3 of 9 | 1 of 15 | 0 of 19 |
| Sigma | 0 | 1 | 2 | 1 | 0 | 2 | 0 | 3 | 1 | 0 | 0 of 10 | 1 of 11 | 2 of 11 | 1 of 18 | 0 of 23 |
| Phi | 0 | 1 | 3 | 1 | 1 | 2 | 0 | 2 | 1 | 0 | 0 of 6 | 1 of 10 | 3 of 13 | 1 of 17 | 1 of 23 |
| Psi | 0 | 1 | 3 | 1 | 0 | 2 | 0 | 2 | 1 | 2 | 0 of 4 | 1 of 9 | 3 of 11 | 1 of 16 | 0 of 21 |

| Type | L2 | L3 | L4 | L5 | L6 | L7 | L8 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Gamma | 35:1; 6 | 02:2; 9 | none; 8 | 02:1; 15 | none; 18 | 02:2 25:1 35:1; 24 | 02:1 35:1; 40 |
| Delta | 02:1 35:1; 6 | 02:1; 9 | 02:1; 8 | 02:1 24:1; 13 | 02:1; 18 | 02:3 24:1 25:1; 24 | 02:2 24:1; 40 |
| Theta | 02:1 25:1; 6 | 02:1; 10 | 02:1 24:1; 13 | 02:1 24:1; 16 | 02:1 24:1; 23 | 02:3 24:2 25:1; 27 | 02:2 24:2; 43 |
| Lambda | 02:1 35:1; 4 | 02:1; 8 | 02:1; 10 | 02:1 24:1; 14 | 02:1; 20 | 02:3 24:1 25:1; 25 | 02:2 24:1; 40 |
| Xi | 25:1; 5 | 02:1; 9 | 24:1; 12 | 02:1 24:1; 15 | 24:1; 22 | 02:2 24:2 25:1; 26 | 02:1 24:2; 40 |
| Pi | 35:1; 3 | 02:1; 7 | none; 9 | 02:1 24:1; 13 | none; 19 | 02:2 24:1 25:1; 24 | 02:1 24:1; 37 |
| Sigma | 02:1 35:1; 8 | 25:1; 10 | 02:1; 10 | 24:1 25:1; 16 | 02:1; 22 | 02:1 24:1 25:3; 28 | 02:1 24:1 25:1; 49 |
| Phi | 02:1 35:1; 4 | 02:1; 9 | 02:1; 12 | 02:1 24:1; 15 | 02:1; 22 | 02:3 24:1 25:1; 26 | 02:2 24:1; 40 |
| Psi | 35:1; 3 | 02:1; 8 | none; 11 | 02:1 24:1; 14 | none; 21 | 02:2 24:1 25:1; 25 | 02:1 24:1; 37 |

| Level | Tiles | Pieces two levels down | Pieces that join two edges | Pieces among the 3 widest of their metatile | Share of the tiles those carry | Lines met across its two ends | Of those, U-turns | Most tiles a met line passes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 3 | 40 | 11 | 10 | 9 | 90% | 33 | 16 | 5 |
| 4 | 156 to 222 | 23 to 29 | 17 to 20 | 8 to 9 | 51 to 62% | 29 | 29 | 4 |
| 5 | 3247 | 140 | 39 | 21 | 56% | 33 | 16 | 5 |
| 6 | 16014 | 301 to 302 | 29 to 31 | 15 | 16% | 29 | 29 | 4 |
| 7 | 115056 to 163858 | 891 to 1344 | 36 to 59 | 14 to 21 | 31 to 32% | 33 | 16 | 4 |
| 8 | 414537 | 1578 | 31 | 7 | 21% | 33 | 33 | 4 |

| Level n | In S*ₙ | Components | Longest line in S*ₙ | Free crossings, all types | Longest poked line (tiles) | Most pokes on one line | Bundles / lines |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 0 | 0 |  | 34 | 1 | 0 | 17 / 17 |
| 1 | 0 | 0 |  | 60 | 9 | 1 | 31 / 35 |
| 2 | 0 | 0 |  | 114 | 56 | 4 | 89 / 107 |
| 3 | 192 | 10 | 71 | 178 | 301 | 12 | 354 / 407 |
| 4 | 1342 | 66 | 71 | 196 | 1368 | 29 | 1487 / 1683 |
| 5 | 6312 | 313 | 71 | 294 | 13467 | 93 | 6287 / 7083 |
| 6 | 29874 | 1388 | 1488 | 378 | 76487 | 309 | 26616 / 29963 |
| 7 | 129832 | 5957 | 1488 | 540 | 678168 | 962 | 112731 / 126879 |
| 8 | 584522 | 25330 | 59492 | 772 | 2386134 | 2612 | 477520 / 537427 |

The match is weak and does not settle. Level 6 matches level 4 to 2 or 3
by span, level 7 matches level 5 to 1, and level 8 matches level 6 to
between 0 and 3. The crossers of level n equal those of level n − 2 only
at level 6 (and at level 3 in six types). The widest lines meet short
lines across the edge, of at most 19 tiles, mostly U-turns (500 of 592)
but not all, and never a wide line.

The longest line inside S*ₙ is 71, 71, 71, 1488, 1488, 59492 tiles at
levels 3 to 8, while the longest line of the metatile is 124, 740, 3247,
18782, 163858, 550931. There is no conflict with the first part: its
1488 was the longest line that belongs to a closed marking on sparse
edges at levels 6 and 7, not the longest line of the metatile. S*ₙ gains
longer lines as n grows; what the first part shows is that no component
of S*ₙ has a longer line once carried to a later level.

[`HARMONIC_PROOF.md`](../../HARMONIC_PROOF.md) already has the
period-2 structure of this combination in the form that survives: a map
φ from the crossings of level f to those of level f + 2 under which an
arc with its neighbourhood (a symbol, 7,742 of them at f = 3) is walked
again with excursions that come back, and a matrix on symbols with
two-level growth 28 + √753. The pokes of point 3 are those excursions.
`solve` of `harmonicProof/simulation.ts`, which asks for one φ per type
with no neighbourhood, finds none for f = 0 to 3 in either this
combination or 01234568 · 400420040 (run once, not in the tests: it takes
minutes). The neighbourhood is needed.

### 15 · 000000000 and 258 · 000000000

No line passes more than 2 tiles at any level from 1 (test, to level 6).
A type has at most three through lines, each of one tile, in the same
pairs at every level from 1; everything else is U-turns. The poked metatile is
the same at every level from 1 (test). There are no long lines to
compare: every strand is a circuit of a few tiles.

### For the climb

- Rank by span, not by tiles, to find what the eye sees. Many of the
  longest lines by tiles are U-turns.
- Compare skeletons (T8). In 01234568 · 400420040 the law is exact from
  level 4: same crossers, two more lines per corner.
- A wide line's end is always poked or meets a short line. A climb that
  follows a wide line across an edge will be sent back; the unit to
  follow is the poked line (D14), whose free ends are few (684 in all
  nine types at level 8, against 4553046 crossings).
- A finite description needs symbols with neighbourhoods, as in
  `HARMONIC_PROOF.md`. 01234568 · 400420040 has no certificate there yet;
  its skeleton law and one-tile pokes suggest it is a good candidate.

### Not done

- Whether the skeleton law has a proof. I have only the computation.
- The cache panel of the Meta Explorer does not yet highlight chosen
  lines on main; the figure is a static file written by
  `web/circuit-classes/long-lines-figure.ts`.
