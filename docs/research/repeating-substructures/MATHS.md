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
