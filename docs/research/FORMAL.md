# Reduced states: definitions, theorems, gaps

This file states what the reduced metatiles of
`docs/research/depoke/DEPOKE.md` and `docs/research/corners/CORNERS.md`
prove about a combination, and what has to be checked for each claim.
Theorems of those files are cited as DT1 to DT4 and CT1 to CT5; MATHS.md is
`docs/research/repeating-substructures/MATHS.md` (PR #281).

Terms. A poke that wraps round a vertex (two corner arcs and a line passing
through the third supertile) is a **corner-loop**. CORNERS.md and the code
name it differently: the option is still `{ corners: 'rings' }`, and
`rings(state)` in `corners.ts` returns what this file calls circle layers.

| Claim | Status |
| --- | --- |
| A. S_{L+1} = F(S_L); one repeat is a repeat for ever | proved (CT4) |
| Gap 1. `sameState` compares everything F reads | yes, nothing missing |
| Non-stabilisation certificate | form given; no instance, no checker (Gap 2, OPEN) |
| B. Every circuit is caught once | proved for circuits off the singular boundary |
| C. Finite catalogue | proved where counts do not depend on the neighbour; Gap 4 fix stated, not built |
| D. Infinite strands from the climb graph | per tiling: proved. From the graph: one direction, plus hop-free cycles (Gaps 5, 6) |

## 0. Setting

**Tables.** `childType`, `gluedPairs`, `edgeParts` (`web/src/core`) give
the children of each of the nine types, the child edges glued inside a
parent, and the child edges each parent edge is made of. They do not depend
on the level.

**Edge atlas.** `adjacencies()` (`pages/harmonicProof/adjacency.ts`): the
101 ordered pairs (T.j | U.jj) of edges that lie against each other
somewhere. **Vertex atlas.** `vertexAtlas()` (`lib/hierarchy/corners.ts`):
the 45 triples of (type, corner) that meet at a vertex.

**State.** For each of the nine types a border: `perEdge` (crossings on
edges 0 to 5) and `mate` (a fixed-point-free involution on the border
positions), in border-position order (`Border`, `State` in
`pages/period/period.ts`). A `Border` also carries `chords`; it is not part
of the state. A state is **consistent** when every pair of the edge atlas
has the same number m of crossings on both edges; crossing i of one is then
the same point as crossing m − 1 − i of the other. |S| is the total number
of crossings.

**step.** `step(S)` (`period.ts`, built on `compose`) is the state of the
parents made of children with state S. `compose` also lists each parent's
routes (chains of child lines from border to border) and its circuits
(chains that close inside the parent).

**Tilings.** A tiling here is a tiling by the nine tile types together with
its level-L supertiles for every L, every finite patch of which occurs
inside some supertile. It is **regular** when every finite set of its tiles
lies in one supertile, and **singular** otherwise. Γ_L is the union of the
level-L supertile edges; Γ_{L+1} ⊆ Γ_L. The **singular boundary** is
Σ = ⋂ Γ_L, the points that are on a supertile edge at every level. Σ is
empty exactly when the tiling is regular.

**Strands.** In a tiling with a combination's chords drawn in every tile, a
strand is a maximal chain of chords joined across tile edges. It is a
**circuit** (closed, finitely many tile passes) or **infinite**.

**Moves.** Two moves act on a consistent state, each on all nine types at
once.

- Removing a removable orbit (DEPOKE.md D5, D6; `depokeStep`): two
  neighbouring crossings come off every edge of an edge class, when at every
  pair of the class that meets at least one side has a turn there.
- Removing a circle layer (CORNERS.md C7 to C9; `cornerStep`): the crossing
  nearest the vertex comes off every edge end of a corner class, when every
  corner of the class has its innermost corner arc. At every vertex of the
  class this deletes one circle of three arcs.

R(S) is the state when neither move applies
(`reduceAll(S, { corners: 'circles' })`, `depoke.ts`). A corner-loop removal
(a layer with two arcs and one join in some configuration) is not a move
here.

**Cited lemmas.**

- L1 (edge atlas). At every level, two supertiles lie against each other
  only as a pair of the edge atlas, and their edges match part for part
  (DEPOKE.md, "Which metatiles can lie across an edge").
- L2 (vertex atlas). CT1.
- L3 (moves keep strands). DT1 for an orbit, CT2 for a circle layer.
- L4 (confluence). R(S) does not depend on the order of moves: DT2, CT3.
- L5 (commutation). R(step(S′)) = R(step(S)) for S′ got from S by moves:
  DT3, CT4.

A hole in a cited proof: DT2 treats two orbits with one pair each on an
edge. In the edge class that meets itself (class 0, Psi.4) an orbit has two
pairs per edge, i and m − 2 − i. The written cases cover this while the four
pairs of two overlapping orbits fall into two separate places on the edge.
Within two crossings of the middle of the edge they do not, and that case
is not written out. **OPEN (proof)**; the tests "ends in the same metatiles
whichever end orbits are chosen from, and one orbit at a time" check it on
every combination computed.

## 1. S_L and F

**Definition.** S^full_L = step^L(base) is the full state of level L
(`baseState`, `step`). S_L = R(S^full_L). F = R ∘ step.

**Theorem A.** S_{L+1} = F(S_L) for every L, and F is a function of the
state alone.

Proof. S_{L+1} = R(step(S^full_L)) = R(step(R(S^full_L))) = F(S_L), the
middle equality being L5 with S = S^full_L and S′ = R(S). F is a function
by L4 and by the list below. ∎

**Corollary.** If S_{L0+p} = S_{L0} then S_{L+p} = S_L for every L ≥ L0.

Proof. Apply F to both sides L − L0 times. ∎

`DepokedLevels` (`depoke.ts`) builds S_L this way, and `repeat()` returns
(L0, p).

**What F reads.**

| Input | Read by | Part of the state |
| --- | --- | --- |
| `perEdge` of each type | `compose` (offsets, parent edge counts), `depokeStep` (`pairAt`, equal counts across a class), `rings`/`cornerStep` (`ringAt`) | yes |
| `mate` of each type | `compose` (routes, circuits), `turnAt`, the innermost-arc test in `casesOf`, `takeOff` | yes |
| `childType`, `gluedPairs`, `edgeParts` | `compose` | constant |
| edge atlas, through `edgeClasses()` | `depokeStep` | constant |
| vertex atlas, through `cornerClasses()` | `cornerStep` | constant |
| `chords` | `compose`, `takeOff`, and only to write the new `chords`; no branch tests it | no |
| order of moves (`order`, `limit`) | `depokeStep` | no effect on R (L4) |
| level, parity, hand | nothing | no |
| rule, combination | `baseState` only, so S_0 only | no |

The hand needs a sentence. A level is the mirror image of the one below.
The state is written in border positions, and `compose` reverses every
child edge on the parent's border and every glued pair, the same way at
every level, so the mirror is in the tables and not in the state. The drawn
picture of level L + p is the mirror of that of level L when p is odd; F
does not see it.

**What the equality test must compare.** For all nine types at once: the
six `perEdge` numbers and every entry of `mate`, exactly, in border
positions. Not sufficient: equal crossing counts, equal bundle pictures,
equality type by type at different levels, or equality up to a rotation or
reflection of the hexagon. For the last one the corollary would need
F(flip S) = flip F(S), which nothing here proves.

**Gap 1: verdict.** `sameState` (`pages/period/period.ts`; not in
`metaSame.ts`) is `sameBorder` on all nine types: `mate.length`, the six
`perEdge`, every `mate[i]`. That is the whole state. It leaves `chords`
out, which F does not read. So `sameState` misses nothing, and
S_{L0+p} = S_{L0} by `sameState` is a valid certificate for the corollary.

Two limits on what that certificate covers:

- It says nothing about tile counts, which are in `chords` and in
  `tileCount.ts` and never repeat. Theorem C handles them.
- `sameMeta` in `pages/metaExplorer/view/metaSame.ts` compares one type's
  pairing as text and equals `sameBorder` for one type (below 10^6
  crossings on a side). `mirrorMeta` in the same file is equality up to a
  flip and must not be used as a certificate.

**Remark (a fixed order is enough for a repeat).** With the order of moves
fixed, as in the code, `reduceAll ∘ step` is a deterministic function of
(`perEdge`, `mate`) whether or not L4 and L5 hold. The corollary then holds
for the states built from below by that function, by the same one-line
proof. L5 is what makes those states equal R(S^full_L); L3, applied move by
move, is what makes them describe the tiling's strands. This applies to
corner-loop removal too (`{ corners: 'rings' }`): its build from below is
autonomous and keeps strands (CT5), but it is not R of the full state and
depends on the order chosen, and `Settle.land` and the tile counts do not
follow it. That is why corner-loops are counted and not removed.

## 2. Outcomes, and certificates that a combination never repeats

**Lemma 2.1.** Either S_L repeats, or |S_L| is unbounded.

Proof. There are finitely many states with at most n crossings. If |S_L| ≤ n
for all L, two levels have the same state. ∎

**Outcomes.** For a combination and a bound K:

- **stable (L0, p)**: L0 is the least level whose state occurs again, p the
  least p ≥ 1 with S_{L0+p} = S_{L0}. Found by building S_0, …, S_{L0+p}.
  By the corollary this is a statement about every level.
- **proved-unstable (reason)**: a proof that |S_L| is unbounded. The reason
  is the certificate, in one of the forms below.
- **undecided-to-K**: S_0, …, S_K are pairwise different and no certificate
  is known. It says nothing about levels above K.

**Certificate N1 (a family with a recurrence).** Data: a level L1, a period
p, a family of consistent states S(w) indexed by w in a set Q ⊆ ℕ^m, a
vector δ ∈ ℕ^m with δ ≠ 0, such that

1. S_{L1} = S(w¹) for some w¹ ∈ Q,
2. Q + δ ⊆ Q,
3. F^p(S(w)) = S(w + δ) for every w ∈ Q,
4. |S(w)| is strictly increasing in each coordinate of w on which δ > 0.

Then S_{L1+jp} = S(w¹ + jδ) for every j, |S_L| is unbounded, and the
combination never repeats. Proof: induction on j with 2 and 3; then 4 and
Lemma 2.1. ∎

The intended family: one bundle picture Π (DEPOKE.md D9, `bundles`) with
widths w, S(w) being Π with bundle k drawn as w_k parallel lines. Π and w
determine the state. "Width + 2 per two levels on the corner bundles" is
then p = 2 and δ = 2 on those bundles.

Condition 3 is a statement about infinitely many states. The finite
computation that would prove it is a run of F^p on Π with symbolic widths:
`compose` and the two moves compare partial sums of widths along edges
(which bundle faces which, whether a nest of turns faces a nest at least as
deep, whether every corner of a class has an arc at depth d), and if every
comparison met is decided by a linear inequality in w, the output is Π with
widths affine in w. The certificate is the list of inequalities (which
defines Q), the affine map, and the check Q + δ ⊆ Q.

**Gap 2.** No such run exists in the code, and no combination has a
certificate. **OPEN**: that every comparison in F is linear in the widths
for a fixed Π (in particular that removing w nested turns or w nested
circle layers one at a time can be done as one symbolic step), and whether
any combination needs it. Under R, all 68 combinations computed are stable
(CORNERS.md: rule 258, 128 · 010100000, 15 · 000000000,
023468 · 110000001, 01234568 · 400420040). The only known instances of
growth are the depoked-only states D(S^full_L) of the last two, with bundle
pictures of period 2 and widths + 2 on 19 and 10 bundles to level 30. Under
depoking alone those two are undecided-to-30, not proved-unstable.

**What does not count.** Growth of |S_L| over the levels computed. A
repeating bundle picture. A crossing on a dense edge: MATHS.md T4 proves
that the full states never repeat from the exact linear law
c_{L+1} = E·c_L for crossings per edge kind, which is a certificate of
form N1 for `step`; R deletes crossings, so that law does not hold for F.

## 3. Theorem B: every circuit is caught

**B1 (one, two or three supertiles).** In any tiling and at any level L,
a point is in the interior of exactly one level-L supertile, or on an edge
shared by exactly two and not at a vertex, or at a vertex of exactly three.

Proof and check. Supertiles are glued edge to edge with parts matching
(L1), so an edge point that is not a vertex is on exactly two. For
vertices, take a level-L vertex v. The tiles round v lie in one supertile W
of some level N > L, with v in its interior. Go down from W one level at a
time. A point that is a vertex at level k is, at level k + 1, inside one
supertile, on an edge between two consecutive parts of it, or a vertex. In
each case the level-k supertiles round it are children of one, two or three
level-(k + 1) supertiles placed as in a single parent, a pair of the edge
atlas, or a configuration already found, and `Patch.vertices()` walks round
it. The walk throws unless it is back at its start after exactly three
supertiles. `vertexAtlas()` runs this for every pair of the edge atlas and
every configuration it finds until nothing new appears, without throwing,
and ends with 45 configurations. So the descent from W never meets a vertex
with two supertiles or with more than three. ∎

So the atlas does say three at every vertex of every level, and the
argument above is a proof given L1; it is CT1 with the top of the induction
made explicit (the descent starts inside one supertile, so no assumption
about vertices of the top level is used). The tests "has 45 configurations"
and "is the vertices of built supertiles at every level" compare the atlas
with vertices found by `neighbourOf` in level-5 supertiles; that is a
cross-check of the code, not part of the proof.

**Definitions.** For a tiling 𝒯 and a level L, the **level-L picture**
P_L(𝒯) has the metatile S_L(type of X) in every level-L supertile X, with
crossings identified across edges as in a consistent state. A strand of 𝒯
is **alive at level L** when it is a strand of P_L(𝒯). The build of level
L is: `step(S_{L−1})`, then the moves of R in turn (for L = 0, the moves on
the base state). A circuit is **caught at level L** when it is alive at
L − 1 (or L = 0) and one of these events of the build of level L removes
it:

| Event | Where | `CircuitKind` (`tileCount.ts`) |
| --- | --- | --- |
| I | closes among the children of one supertile | `inside` (`compose(...).circuits`) |
| E1 | lies in one supertile apart from neighbours' turns at pairs being removed; the joins close it | `joins` (`takeOff(...).closed`) |
| E2 | two turns facing each other across one edge, at a pair being removed | `turns` |
| V | three innermost arcs round one vertex, in a circle layer being removed | `corners` |

**B2.** For every tiling and level:

1. Two chords of 𝒯 are on one strand of P_L(𝒯) exactly when they are on
   one strand of 𝒯 that is alive at L. Each line of P_L is a stretch of one
   strand, and its two ends are points where that strand crosses Γ_L.
2. Every infinite strand is alive at every level.
3. A strand alive at L is alive at every lower level, so a circuit is
   caught at most once.
4. I, E1, E2 and V are the only ways a strand stops being alive.

Proof. Induction over the build. `compose` turns chains of child lines into
routes with the same ends, and a chain that closes among the children of
one parent is event I. Each move keeps every strand and deletes only
closed ones (L3): an orbit removal deletes turns against turns (E2) and
circuits closed by joins (E1), a circle-layer removal deletes the circles
of its class (V). The crossings kept are crossings of the full border, on
the strand of the line that ends there (DT4). ∎

**Theorem B.** A circuit C that does not meet the singular boundary Σ is
caught at exactly one level, at most the least L with C ∩ Γ_L = ∅, by
exactly one of I, E1, E2, V. In a regular tiling that is every circuit.

Proof. C meets Γ_0 in finitely many points and the sets C ∩ Γ_L decrease, so
if none is empty their intersection C ∩ Σ is not. Hence C ∩ Γ_L = ∅ for
some L. A strand alive at L has lines whose ends are on Γ_L (B2.1), so C is
not alive at L and was caught at or below L, once (B2.3), by one of the
four events (B2.4). ∎

The three places of B1 match the events: I is a circuit that the level-L
edges no longer cut, E1 and E2 are removals at a pair on an edge between
two supertiles, V is a removal at a vertex of three. B1 is what makes the
list complete at a vertex: there is no vertex with two or with four
supertiles to treat.

**Gap 3: circuits kept in S_L.** Three kinds of closed or looping pieces
stay in the reduced state, because the move that would remove them needs
its condition at every member of a class:

- a circle at a configuration g of a corner class in which some other
  corner has no arc (CORNERS.md, "Where it stops", 1);
- two turns facing each other at a pair of the edge atlas whose orbit is
  not removable because another pair of the class has no turn on either
  side;
- a corner-loop.

The first two are whole circuits of P_L(𝒯): one at every vertex with
configuration g, one at every edge with that pair. They are alive, not
lost, and Theorem B applies to them. Such a circuit is caught at the first
higher level at which its vertex or edge is inside a supertile (event I),
or earlier if the move's condition comes to hold one level up (E2 or V).
The catalogue therefore counts it once, at the level and under the type
where it is caught, which depends on the chain above it. It is a circuit
at level L in every tiling all the same.

Fix: report them per level as a separate list, "alive and closed", and do
not add them to the circuits caught. For circles the list is, per
configuration, the triples of arcs of equal depth round the vertex
(`inspectCorner(state, type, corner).views[k].circles`); for facing turns,
per pair of the edge atlas, the pairs where both sides have a turn. Both
are functions of S_L, so once S_L repeats the lists repeat. Not built.

A kept circuit that meets Σ (a circle round a vertex that is a supertile
vertex at every level) is never caught and stays alive for ever. Theorem B
excludes it; §5 returns to it.

A corner-loop is not a circuit: the strand goes on into the third
supertile. It changes nothing in Theorem B. Count per level: the
configurations with exactly two innermost arcs (`CornerCase.arcs`). The
class-wide count `rings(S, { joins: true }).length − rings(S).length` is 1
at levels 3 and 4 of 023468 · 110000001 and 0 for 258 · 001010110,
128 · 010100000 and 01234568 · 400420040 at their repeating levels
(computed once for this file; not in the tests).

## 4. Theorem C: the catalogue is finite

**Definitions.** The **count** of a line of S_L in a supertile X is the
number of tile passes of its stretch of strand (B2.1), including
neighbours' turns it has taken in (`tileCount.ts`). Counts are
**neighbour-independent** at a level when the count is the same for every
supertile of the type, in every tiling. v_L is then the vector of counts
over the lines of S_L (`linesIn`, `vectorOf` in `catalogue.ts`).

**Lemma 4.1.** While counts are neighbour-independent, there are an integer
matrix A_L and, for each circuit event e of the build of level L + 1, an
integer row w_e, both functions of S_L alone, with v_{L+1} = A_L·v_L and
count(e) = w_e·v_L.

Proof. A route's count is the sum of its child lines' counts
(`tilesComposed`). A line after a move has the counts of the lines joined
and of the turns taken in; a circuit has the sum of its lines' counts
(`tilesThrough`). Which lines are summed is decided by `compose(S_L)` and
by the moves of R on `step(S_L)`, both functions of S_L. `levelMap` computes
A_L and the w_e with unit vectors. ∎

**Theorem C.** Let the combination be stable (L0, p) with counts
neighbour-independent at every level. Then:

1. For L > L0 the events of the build of level L + p are those of level L,
   one for one: same kind, same type or configuration, same lines joined.
2. With B = A_{L0+p−1} ⋯ A_{L0}, the count of the event corresponding to e
   at level L + jp is w_e·M·B^j·v_{L0}, M the product of the A between L0
   and L − 1.
3. Let k be the least number with B^k·v_{L0} a combination of B^i·v_{L0},
   i < k (`krylov`); k is at most the number of lines of S_{L0}. Every
   event's counts satisfy that one integer recurrence of order k in j.

So the catalogue is: the events of levels 0 to L0 with their counts, the
events of levels L0 + 1 to L0 + p as classes, k initial counts per class,
and one recurrence (`catalogue`, `classCount`).

Proof. 1: the build of level L depends on S_{L−1} only, and
S_{L+p−1} = S_{L−1} for L − 1 ≥ L0. 2: Lemma 4.1 and A_{L+p} = A_L for
L ≥ L0. 3: a linear form applied to B^j·v satisfies every linear relation
among the B^j·v. ∎

By Theorem B, in a regular tiling every circuit is one of the catalogue's
events at one level. The catalogue lists events per type, per pair of the
edge atlas and per configuration. It does not say how many of each a
tiling has per tile; that needs the frequencies of types, pairs and
configurations and is not computed.

**How neighbour-independence is checked.** `TILES.same` throws
`NeighbourDependent` when two neighbours hold turns of different counts at
one pair. `linear(n).same` takes the first neighbour's without checking, so
A_L alone proves nothing about the others. The difference between two
neighbours' counts at a pair is a linear form of v_L, so over j it
satisfies the recurrence of part 3; if it is 0 for j = 0, …, k − 1 it is 0
for every j. Hence: `verify(borders, cat, L0 + k·p)` returning null,
without a throw, proves neighbour-independence at every level.

**Gap 4: counts that depend on the neighbour.** In 01234568 · 400420040 a
turn taken in at level 1 has different counts in different neighbours, so
`depokedTiles` throws and CORNERS.md has "no count". The pairing S_L and
Theorem C part 1 are unaffected: the classes exist, only their counts are
missing.

Fix: counts per configuration. A line's stretch at level L stays within K
supertiles of its own, K the largest number of steps (`WholeStep`) in the
build of any level (DT4; bounded once S_L repeats), and the children of the
supertiles within K of X include every supertile within K of a child of X.
So the count is a function of (line, the patch of supertiles within K of
X). Such patches are finitely many and the same at every level, by the
argument of B1 with radius K in place of a vertex. Index v_L by (patch,
line). Lemma 4.1 holds with the same proof, a turn taken in being read
from the neighbour the patch gives, and Theorem C follows with classes
indexed by patch as well. For K = 1 the patches are a supertile with its
six neighbours, the supertile and each two consecutive neighbours being a
configuration of the vertex atlas.

Not built: the atlas of patches for K ≥ 1 does not exist in the code, and
which 6-tuples of neighbours occur is not determined by the vertex atlas
alone. **OPEN (computation)**. What exists is exact for one tiling:
`circuitTilesInTiling` counts a circuit with the supertiles that actually
lie across each edge.

## 5. Theorem D: infinite strands

**The climb in a tiling.** Let ℓ be a line of S_L in a supertile X of 𝒯,
X a child of P. up(ℓ) is what the build of level L + 1 makes of it (`ups`
in `climb.ts`, `Settle.land` in `settle.ts`):

- **closes**: ℓ is on a circuit caught at level L + 1 (I, E1, E2 or V);
- a line of P, when its route stays in P;
- a line of another level-(L + 1) supertile, reached by **hops**: the route
  is a turn that P gives up at a removed pair, and it becomes part of a
  line of the supertile that lies across that edge in 𝒯, or of one further
  on if that one gives its line up in a later step.

The **climb** of ℓ is ℓ, up(ℓ), up(up(ℓ)), … until it closes. A step is
**carried** when it has no hop and the route is the single child line ℓ
with both ends kept on P's border (MATHS.md T7); otherwise it is
**growing**. stretch(up(ℓ)) ⊇ stretch(ℓ), with equality exactly for a
carried step, and a growing step adds at least one tile pass.

**Theorem D1 (one tiling).** For a line ℓ of P_L(𝒯):

1. If the climb closes, the strand of ℓ is a circuit.
2. If the strand is infinite, the climb never closes.
3. If the climb never closes and has infinitely many growing steps, the
   strand is infinite.
4. If the climb never closes and has finitely many growing steps, then from
   some level on ℓ's stretch is one fixed line of each ancestor of one
   supertile, with both ends on Σ. This happens only in a singular tiling.
5. In a regular tiling the strand is infinite if and only if the climb
   never closes.

Proof. 1 and 2 are B2. 3: the stretches are nested arcs of one strand with
unboundedly many tile passes, and an arc of a circuit has fewer passes than
the circuit. 4: after the last growing step every step is carried, so
there are no hops, the supertiles are the ancestors of one supertile, and
the two end crossings are on Γ_L for every L. 5: from 2, 3 and 4. ∎

**The graph.** Let the combination be stable (L0, p). up at level L is a
function of S_L and of which supertiles lie across the edges hopped
(`Settle` is built from `step(S_L)` and the moves). So the levels fold:
nodes are (L if L < L0, else L mod p; type; line), and each node has, for
each link (slot, parent) its type can have and each hop sequence, an edge
to a node of the next level or to **closes**. `Fates` (`fates.ts`) builds
this graph, G⁺, with `stepsUp` (`graph.ts`). It is finite. Mark each edge
carried or growing.

**The hop relation, and Gap 5.** The exact relation is the one of the
tiling: a hop across edge e of P goes to the supertile that lies there.
`Climb` with a chain does exactly this, through `neighbourOf`.

G⁺ takes, for every hop, every (U, jj) with (P.e | U.jj) in the edge atlas
(`DepokePair.cases`), and for every node every link in `parentsOf(type)`.
Each single hop and each single link does occur: the hops range over the
101 pairs that occur, not over the 264 with matching edge classes. What G⁺
gets wrong is combinations. A path of the true graph G must be the climb of
one line in one tiling, and G⁺ forgets what earlier steps fixed:

- H1 (edge atlas). Each hop is a pair of the edge atlas. G⁺ has this.
- H2 (vertex atlas). Two hops in one level, X → U across X.e and U → V
  across the edge of U next to the one it was entered by: X, U and V meet
  at a vertex, so their three corners there are a configuration of the
  vertex atlas. G⁺ takes every V of the edge atlas.
- H3 (the adjacency lifts). After a hop X → U across (X.e | U.e′), the next
  link (s′, Q′) of U must put a supertile of X's type against that edge.
  Either `gluedPairs(Q′)` glues (s′, e′) to some (s, e) with
  `childType(Q′, s)` the type of X; or (s′, e′) is part i of n of edge jj
  of Q′, and some pair (Q.j | Q′.jj) of the edge atlas has
  `edgeParts(Q, j)[n − 1 − i]` = (s, e) with `childType(Q, s)` the type of
  X. In the second case the supertile across Q′.jj is restricted to those
  Q: a hop across Q′.jj at that level goes to one of them, and the
  restriction lifts again at the next link. G⁺ takes every link of U.

H1 to H3 are computed from the two atlases and the tables. With nodes
(level class, type, line, the restriction pending on each edge) they define
a finite graph G° with G ⊆ G° ⊆ G⁺.

**OPEN.** Whether G° = G. A path constrains a patch that can be larger than
the three supertiles of a vertex (hops across edges that are not next to
each other; restrictions left behind at lower levels), and I have no proof
that conditions on pairs and triples make such a patch occur. A graph that
is exact by construction needs the patch atlas of Gap 4.

**Theorem D2 (what G⁺ proves).** G ⊆ G⁺, so:

1. If every path from a node closes (`always`), the line's strand is a
   circuit in every tiling, caught within `within` levels.
2. If no path from a node reaches closes (`never`), the climb closes in no
   tiling, and the strand is infinite in every regular tiling.
3. If G⁺ has no cycle of non-closing edges containing a growing edge, then
   in every regular tiling every strand is a circuit.
4. A cycle of non-closing edges that contains a growing edge and has no
   hops proves an infinite strand: in every tiling in which some supertile
   of the node's type has the links of the cycle above it for ever, the
   strand of the node's line is infinite.
5. `depends` means only that G⁺ has a closing path and a non-closing one.

Proof. 1, 2: a climb is a path of G⁺; D1. 3: an infinite strand of a
regular tiling gives an infinite non-closing path with infinitely many
growing steps (D1.2, D1.4); the edges it uses infinitely often lie on
cycles, one of them through a growing edge. 4: any sequence of links with
matching types is the chain of a supertile in some tiling; a landing with
no hops is the only landing of its link and does not depend on the
neighbours (`Settle.land` returns either one landing with no hop or one per
neighbour); so the climb in that tiling follows the cycle, and D1.3
applies. ∎

For the exact graph G the statement asked for holds in this form:
**infinite strands exist in some regular tiling only if, and in some tiling
if, G has a cycle of non-closing edges containing a growing edge.** The
"if" is D1.3 on a tiling realising the cycle. With G⁺ in place of G the
"only if" stays true (D2.3) and the "if" needs the cycle realised: by D2.4
when it has no hops, otherwise by running `Climb` in chain mode on a chain
that follows it.

**Gap 6: a cycle that avoids closes is not enough.** `Fates.escape` returns
any non-closing cycle. A cycle of carried edges exists wherever a line is
handed up unchanged along some links for ever: a corner arc of the child
at a corner, a turn on an edge that stays on the border. Its line is a
bounded stretch. It proves nothing about infinite strands (D1.4), and with
it an arc of a kept circle of Gap 3 can be reported as "depends, with an
escape".
Fix: mark edges carried or growing (`down(...).length === 1` and no hops is
carried) and accept an escape only if its cycle has a growing edge.

**Fates.** With the growing mark, per line: closes on every chain (D2.1);
never closes (D2.2); depends. A `depends` whose non-closing cycles are all
carried is a circuit in every regular tiling. A `depends` or `never`
decided through G⁺ with hops is an upper bound on what can happen until
Gap 5 is closed.

**The singular boundary.** D1.4 is the case of a point on supertile edges
at every level. A strand that crosses Σ is cut there into stretches whose
climbs are all eventually carried; the climb does not say whether they join
into a circuit or an infinite strand. A circuit can do this (a kept circle
round a vertex of Σ). So can, as far as anything here shows, an infinite
strand that runs along Σ in bounded stretches. **OPEN**: decide strands
that cross Σ. The data needed is finite per singular tiling shape (the
pairs of the edge atlas and configurations of the vertex atlas that can
stay on the border for ever, and the crossings of S_L on them), but no
statement is proved.

**Computed for this file** (once, with `Fates.of`, `stepsUp`, `down` on
`new Borders(rule, combo, { depoked: true, corners: 'circles' })`; not in
the tests):

| Combination | Stable | Lines at the two repeating levels | Fates | Escape cycles with a growing edge | Of those, without hops |
| --- | --- | --- | --- | --- | --- |
| 258 · 001010110 | (1, 2) | 14, 14 | all never | | |
| 128 · 010100000 | (0, 2) | 14, 14 | all never | | |
| 023468 · 110000001 | (3, 2) | 26, 30 | all depends | 26, 30 (all) | 12, 12 |
| 01234568 · 400420040 | (2, 2) | 10, 17 | depends 9, 12; always 1, 5 | 9, 12 (all) | 8, 10 |

So in the first two every strand alive at the repeating levels is infinite
in every regular tiling (D2.2), and the last two have infinite strands
(D2.4). No escape returned was a carried cycle in these four.

## 6. Proof obligations

Once, for the substitution:

1. Edge atlas exact, parts matching (L1): test "a level-k edge has a kind…"
   (`depoke.test.ts`).
2. Vertex atlas: `vertexAtlas()` ends without throwing, with 45
   configurations (B1); tests "has 45 configurations", "is the vertices of
   built supertiles at every level" (`corners.test.ts`).
3. `sameState` compares everything F reads (§1, done by reading the code).
   A test that would hold it in place: `reduceAll(step(S))` is unchanged
   when every `chords` of S is replaced. Not written.
4. The written proofs L3, L4, L5, with the one case of DT2 marked OPEN in
   §0.

For each combination, for "stable (L0, p)" to be a theorem:

5. S_0, …, S_{L0+p} built from below, and `sameState(S_{L0+p}, S_{L0})`.
   Given 1 to 4 this is all Theorem A needs.
6. As a guard on 4 and on the code, at every level up to L0 + p: the same
   state with moves in the other order and one at a time (`order: 'down'`,
   `limit: 1`, circle layers first), and, as far up as the full states can
   be built (about level 7), R(S^full_L) = S_L (`fromFull`,
   `sameFromBelow`). These verify instances of L4 and L5. If L0 + p is
   above the reach of the full states, the last check is partial and the
   claim rests on the proof.

For the catalogue (Theorem C):

7. `verify(borders, cat, L0 + k·p)` returns null without throwing, k the
   length of `cat.recurrence`. If it throws `NeighbourDependent`, the
   classes stand and the counts wait for Gap 4.
8. The lists of Gap 3 (kept circles, kept facing turns) and the corner-loop
   count, reported beside the catalogue and not added to it.

For fates (Theorem D):

9. `Fates` on levels to L0 + p, with each edge marked carried or growing.
10. `always` and `never` are theorems as they stand (D2.1, D2.2).
11. "Has infinite strands": a non-closing cycle with a growing edge and no
    hops (D2.4), or a chain-mode `Climb` that follows a cycle with hops.
    "Has none in a regular tiling": no non-closing cycle with a growing
    edge in G⁺ (D2.3).
12. Every statement about circuits and fates is for strands that do not
    cross Σ, unless D1.3 applies.

For "proved-unstable": a certificate N1 with its four conditions checked
(§2). None exists.

## Open

1. DT2 for the edge class that meets itself, near the middle crossing (§0).
2. Non-stabilisation: that F is affine in bundle widths on a fixed picture,
   a checker for N1, and whether the depoked-only growth of
   023468 · 110000001 and 01234568 · 400420040 has such a certificate (§2).
3. The patch atlas for radius K ≥ 1, and with it neighbour-dependent tile
   counts (Gap 4, §4).
4. Whether the hop conditions H1 to H3 are sufficient, G° = G (Gap 5, §5).
5. Strands that cross the singular boundary Σ (§5).
6. Whether equality up to a flip can serve as a certificate, that is
   whether F commutes with `flipped` (§1).
7. An order of corner-loop removals that commutes with substitution
   (CORNERS.md, Open).
