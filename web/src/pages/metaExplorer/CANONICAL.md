# Meta Explorer: where a hexagon sits over its children

`SPEC.md` draws every level-M supertile as a regular hexagon, a cell of the
level-M lattice, and lays the level-M lattice over the level-(M − 1) lattice
by a similarity z ↦ a·u·z + c. This file settles what c is. `canonical.ts`
computes it and `__tests__/canonical.test.ts` checks every statement below
that is marked **(test)**.

## The answer

There is exactly one placement of the level-M lattice over the level-(M − 1)
lattice that does not depend on a root, and it has a closed form.

Take a level-M supertile U. Its **cluster frame** is the frame of
`shape.ts`: the child in slot 1 at the origin, unturned, child side 1. In
that frame U's hexagon is the unturned hexagon of side 1 under

    z ↦ a·z + ζ(U)         children of hand +1
    z ↦ conj(a)·z + ω·conj(ζ(U))    children of hand −1

with ω = e^(iπ/3) and

    a  = 3/2 + √15/3 − i√3/6        |a|²  = 4 + √15
    a* = 3/2 − √15/3 − i√3/6        |a*|² = 4 − √15
    ζ(U) = (a − ω)/2 + ω·(a − a*)·conj(X(U))
    X(U) = ω^(−r_s) · ( κ_s + a*·ω·conj(X(parent of U)) )

Here s is the slot U fills in its parent, and r_s and κ_s are two numbers
per slot:

| slot s | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| r_s | 5 | 0 | 0 | 1 | 2 | 2 | 3 | 1 |
| P_s | −3 + 5ω | 0 | −2 − 2ω | 3 − 4ω | 5 − ω | 9 − 3ω | 6 + 2ω | 3 + 2ω |
| Q_s | 13 − 23ω | 0 | 12 + 6ω | −11 + 16ω | −21 + 3ω | −39 + 15ω | −26 − 8ω | −11 − 2ω |

    κ_s = P_s/4 + Q_s·√15/60

X(U) is a convergent series in the slots of U, its parent, its grandparent
and so on: each further ancestor is multiplied by |a*| = 0.356. Nothing
else enters: not the types, only the slots, and no root.

All the constants lie in the field Q(√15, √−3).

`Layout.pin`, which averaged over the 19 supertiles round the root, is
replaced by this on the branch. With the old rule two roots of one tiling
put the level-(L + 1) lattice up to 0.31 child sides apart (seed 7, roots
up to 30 tile sides apart, levels 1 to 4), and up to 0.17 from where this
rule puts it. With this one they agree to 1e-13.

## Words and symbols

- **Z[ω]**: the points a + b·ω with a, b integers; the lattice of
  `lattice.ts`. A **unit** is a power of ω.
- **Slot, link, chain, node, hand, frame of level L**: as in `SPEC.md`.
- **Drawing of depth n** of a type T: a supertile of type T, n levels deep,
  drawn as hexagon tiles of hand +1 on Z[ω]. Its frame is the frame of the
  tile reached by going down slot 1 at every level (slot 1 is a Delta in
  every type). `patches(n)` builds these in integers.
- **Offset** k_n(T, s) ∈ Z[ω] and **turn**: child s of a depth-n drawing of
  T is a depth-(n − 1) drawing; in the parent's frame it is turned by a unit
  and shifted by k_n(T, s).
- **λ** = 4 + √15, the leading eigenvalue of the 9 × 9 substitution matrix.
  1/λ = 4 − √15 and λ + 1/λ = 8.
- **τ** = −ω/2, the **anchor**: a point of every drawing's frame.
- **p(U)**: the cell of U in the level-M lattice. **C_U**: the placement of
  U's cluster frame in the frame of level M − 1 (`Placed.cluster`), a turn
  ρ_U (a unit) and a shift in Z[ω].
- **z***: z with √15 replaced by −√15. a* is a under this map.

By the mirror symmetry between levels (`SPEC.md`, "Handedness") it is
enough to treat children of hand +1. The other case is the mirror image; the
factor ω in the second formula above is there because `lattice.ts` calls a
hexagon of hand −1 unturned when it is the mirror image of an unturned
hexagon of hand +1 turned by 60° (`edgeEnds` starts edge 0 at corner 1).

## What the tables give, exactly

These are finite computations in integers. Each is a test, and each holds
for every depth by the induction given after the list.

**F1 (turns).** Child s is turned by ω^(r_s) at odd depth and by ω^(−r_s)
at even depth, for every parent type, with r_s as in the table. **(test)**

**F2 (corners).** Write c_n(T, j) for vertex j of the depth-n drawing of T.
Then c_(n+6) = 9·c_(n+4) − 9·c_(n+2) + c_n. The characteristic polynomial
is (x − 1)(x² − 8x + 1), with roots λ, 1 and 1/λ per two levels. **(test)**

**F3 (offsets).** Measure offsets between anchors: k′_n(T, s) = k_n(T, s) −
τ·(1 − turn). Then k′_(n+4) = 8·k′_(n+2) − k′_n. **(test)** So k′_n splits
uniquely as k′_n = g_n + h_n with g_(n+2) = λ·g_n and h_(n+2) = h_n/λ.

**F4 (one level).** g_(n+1) = a·ω·conj(g_n) and h_(n+1) = a*·ω·conj(h_n).
**(test, n = 1; `constants()` throws otherwise)**. The other n follow from
F3, because a·ω·conj(a·ω·conj(g)) = |a|²·g = λ·g, and likewise for a*.

**F5.** κ_s = h_1(T, s) does not depend on T, and has the values in the
table. **(test)**

*Why a finite check is enough.* Given the turns of F1, placing children
along the glued edges makes c_(n+1) a linear function of c_n: c_(n+1) = M·c_n
at odd n + 1 and conj(M)·c_n at even n + 1, for one 54 × 54 matrix M over
Z[ω]. Define ĉ_n by this recursion from the regular hexagon ĉ_0. Two levels
are the fixed matrix B = conj(M)·M, so F2 for ĉ at n = 0 and 1 gives F2 at
every n. Every pair of glued child edges has to coincide at both ends; with
the turns fixed that is a linear condition on ĉ_n, the same one for all n
of one parity. It holds for n ≤ 7 (`patches(8)` throws if it fails), and
every ĉ_n is a combination of ĉ_0, ĉ_2, ĉ_4 or of ĉ_1, ĉ_3, ĉ_5, so it holds
for all n. A drawing in which every glued pair coincides is the drawing, so
ĉ_n = c_n and F1 holds at every depth. Offsets are linear in corners, so
each k_n sequence of one parity has the roots λ, 1 and 1/λ too, and F3 says
its constant part is τ·(1 − turn); one instance of the recurrence per parity
fixes that.

The recursion on corners is conjugate-linear from one level to the next.
For such a map only |a| is determined; the argument of a depends on how the
frames of consecutive levels are chosen. Two levels together are λ times a
unit, whatever the choice. This is why a is not an algebraic integer
(a + a* = 3 − i/√3) although every offset is an integer point.

## Theorem 1: the formula gives the lattice

*For every level M ≥ 1 and every tiling there is a constant c with*

    C_U(ζ(U)) = a·u·p(U) + c      for every level-M supertile U,

*u a unit. Children of hand −1: the mirror image.*

**Proof.** Take two level-M supertiles and a common ancestor W, n levels
above them. Let s_0, s_1, …, s_(n−1) be the slots from U up to W.

In the frame of level M − 1, W is a drawing of depth n + 1 and U's cluster
is a depth-1 drawing inside it. Going down from W, link i places a drawing
of depth i + 1 inside one of depth i + 2. So the anchor of U's cluster,
measured from W's anchor in W's frame, is

    Q(U) = Σ_i R_i · k′_(i+2)(s_i),     R_i = the product of the turns of links i + 1, …, n − 1.

In the frame of level M the same supertiles are hexagons of hand −1, the
mirror image of a drawing of depth n in which U is a tile. Mirrored, link i
places depth i inside depth i + 1; by F1 its turn is the inverse of the
turn at depth i + 2, so after mirroring back the turns are the same R_i:

    conj(P(U)) = Σ_i R_i · conj(k′_(i+1)(s_i)),

where P(U) is the anchor of U's hexagon measured from W's. Subtract a·ω
times the second from the first. By F4 the growing parts cancel term by
term and the shrinking parts leave

    Q(U) − a·ω·conj(P(U)) = (a* − a)·ω · Σ_i R_i · conj(h_(i+1)(s_i)).

Let ρ be the product of all n turns, U's turn in W's frame, so that
R_i = ρ divided by the turns of links 0 to i. With F4, h_(i+1) = (z ↦
a*·ω·conj(z)) applied i times to κ, and the sum is ρ·conj(X_n(U)), where
X_n(U) is the recursion for X stopped at W. The rest of the recursion,
X(U) − X_n(U), is the product of the turns of links 0 to n − 1 times a
quantity that depends on W alone; multiplied by ρ and conjugated it is the
same for every U inside W. So

    Q(U) + ρ·(a − a*)·ω·conj(X(U)) = a·ω·conj(P(U)) + (a constant of W).

Q(U) is C_U(τ) up to that constant and ρ is the turn of C_U. The anchor of
U's hexagon is its centre plus its turn times conj(τ), and in mirrored
coordinates that turn is ρ again. Moving this term to the left gives
C_U(τ − a·ω·conj(τ) + (a − a*)·ω·conj(X(U))) = a·ω·conj(centre of U) +
constant, and τ − a·ω·conj(τ) = (a − ω)/2. ∎

The proof uses a common ancestor. A chain that runs along an edge for ever
has supertiles with no common ancestor across that edge; `across` returns
null there and the page draws nothing across it, so the case does not
arise.

**(test)** For the page's chain (seed 7), seeds 5 and 11 and the infinite
line's chain, at levels 0 to 6 and for every supertile within 16 cells:
`sim(p.at)` equals `C_U(ζ(U))` to 1e-9, and the hexagons of two neighbours,
each computed from its own address, are exactly one lattice step apart.

## Theorem 2: there is no other

*Let h give every level-M supertile a point of its cluster frame, bounded,
such that the points C_U(h(U)) are the level-M lattice under a similarity.
Then h(U) = ζ(U) + δ/ρ_U for one vector δ. If h(U) is a continuous function
of U's address, δ = 0.*

**Proof.** The points are ξ·p(U) + c′ for some ξ. Both h and ζ are bounded,
so (ξ − a·u)·p(U) is bounded over the whole lattice and ξ = a·u. Then
C_U(h(U)) − C_U(ζ(U)) = c′ − c = δ. For the second part: for every k there
are two supertiles in the tiling whose addresses agree in their lowest k
links and whose turns ρ differ (below). Then h − ζ differs between them by
at least |δ|, and by continuity by as little as we like. ∎

*Turns are equidistributed.* Count the supertiles of each type inside a
large one with weight ρ^q, q = 1, …, 5. The counts obey the substitution
matrix with each child weighted by ω^(±q·r_s). Over two levels that matrix
has spectral radius 4 + √15 for q = 1 and 5, and 1 for q = 2, 3, 4, against
(4 + √15)² for the plain count. **(test: below 10 against 62)** So the
weighted counts are of the order of the square root of the plain count, and
every type occurs in every turn equally often.

The same fact gives the description by averages. For any reference point
m_T of the cluster frame chosen per type (the mean of the children's
centres, say), the mean of C_U(ζ(U)) − C_U(m_T) over the supertiles inside
a large supertile tends to 0, and another δ would make it tend to δ. So the
canonical lattice is the one whose mean offset from the clusters is zero,
whichever reference point is used. **(test)** Over the level-1 descendants
of a level-2 to level-5 supertile the mean is 0.279, 0.067, 0.0095, 0.0080
child sides for 7, 63, 496, 3,905 supertiles: under 0.75/√(their number).

## Theorem 3: bounds

|X(U)| ≤ max|κ_s| / (1 − |a*|) = 0.392/0.644 = 0.610, so

    |ζ(U) − (a − ω)/2| ≤ |a − a*| · 0.610 = 1.575 child sides,

for every supertile at every level, at any distance. **(test)**

The values X takes for a type are the attractor of the maps
z ↦ ω^(−r_s)·(κ_s + a*·ω·conj(z)), restricted to the slots that hold that
type. Enumerating every address 7 links long (16.9 million) and bounding
the rest by 0.0012 gives |X| ≤ 0.576, and the hexagon's centre is from the
mean of its children's centres by at most

| Gamma | Delta | Theta | Lambda | Xi | Pi | Sigma | Phi | Psi |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1.134 | 0.631 | 0.453 | 0.632 | 0.764 | 0.764 | 0.782 | 0.519 | 0.764 |

child sides; each is attained to within 0.0012. A Gamma is worst because
its seven children leave slot 2 empty. For one type the centre ranges over
a set of radius 0.13 (Theta, Lambda) to 0.37 (Gamma, Delta, Sigma) about
its mean; this is the 0.42 that was measured.

**Levels compose with no drift.** Each level's similarity is exact and
involves only its own two levels, so the level-M lattice in the frame of
level 0 is the product of M similarities and is again the same from every
root. Two consecutive levels have linear parts a·u and conj(a)·u′, so the
level-(M + 2) lattice is the level-M lattice scaled by exactly 4 + √15 and
turned by a multiple of 60°. Let D be the most a hexagon's centre can be
from the centre of one of its children; D ≤ 4.24 from the bound above and
D ≤ 3.184 by the enumeration. A tile is then within

    D·(1 + |a| + … + |a|^(M−1)) < D·|a|^M / (|a| − 1)

of the centre of its level-M hexagon, whose side is |a|^M: within 2.35
hexagon sides at every level, 1.77 by the enumeration. **(test, M to
24)**

**The morph.** A cluster's `to` picture relative to its `from` picture is
fixed by ζ(U) alone. The fold check of `SPEC.md` §4 is therefore a question
about each type over the range of ζ, not over the supertiles that happen to
be near a root. **(test)** For each type, at the twelve extreme values of X
among 300 addresses, no triangle folds at any t for 023468 · 110000001 and
the line at levels 0→1 to 2→3; the least area is 0.007. This is still a
check at sampled placements, not a proof over the whole range.

## Why no rule per type works

By Theorem 2 any bounded rule that makes the hexagons tile is ζ up to one
shift of the whole lattice. ζ takes infinitely many values on supertiles of
one type and one turn: a Delta in slot 1 has X = a*·ω·conj(X(parent)), as
many values as its parent has, and stacking Deltas in slot 1 k deep
multiplies X by |a*|^k. A rule that reads the type, or any bounded
neighbourhood, takes finitely many values. So none tiles.

What a neighbourhood does give: the k lowest links fix ζ to within
1.575·0.356^k child sides, and |a*| = 1/|a|, so the error is of the order
of 1 over the radius of the level-k ancestor. The offset is determined by
the surroundings out to radius R to within about 1/R, never exactly.

X(U) is the internal coordinate of a cut-and-project description. The pair
(anchor of U's cluster in level M − 1, anchor of U's hexagon in level M)
lies in a lattice of rank 4, F3 and F4 say the first is a·ω·conj of the
second plus (a* − a)·ω·ρ·conj(X), and X stays in a bounded window per type.

## Address to position

For a supertile U of level M and any choice of root:

1. The cluster placement C_U is a lattice motion, integers, found by the
   layout's walk from the root (`Placed.cluster`).
2. X(U) comes from U's own links: `internal(linksAbove(chain, M, node))`. It
   reads `TERMS` = 40 links; the rest change it by less than 1e-18. A child's
   X follows from its parent's in one step (`internalOfChild`). For a chain
   with a period X has a closed form in Q(√15, √−3) **(test)**.
3. The hexagon, in the frame of level M − 1, is C_U after
   `hexagonInCluster(X, childHand)`. **(test)**

`canonicalSim(chain, M)` is step 3 for the chain's own supertile, and is
what `Layout.sim` now is. `positionOf(chain, M)` is the product down to
level 0: the centre of the level-M hexagon holding the chain's tile, in that
tile's frame. It reads the slots of the chain up to level M + 40.

Changing the root changes every frame by a lattice motion and changes no
picture. **(test)** With roots 30 cells apart at level 0, and 5 cells apart
at level 2, the similarity between levels and the positions of shared
hexagons in one common frame agree to 1e-9 at levels 1 to 7, for all four
chains. `chainThrough(chain, level, node)` is the chain rooted at another
supertile.

## Review of the module

1. **`Layout.pin`** made `sim` depend on the root, and its test only
   checked that the 19-supertile average was zero. Replaced.
2. **`SPEC.md`, "The scale between levels"**: "c is chosen so that…" and
   "That this stays bounded at any distance is not proved here" are
   replaced by this file. The 1.6 child sides measured there is 1.134 with
   the canonical shift, attained.
3. **`SPEC.md`, "Reach"**: re-basing no longer moves c. The camera can
   re-root the chain on the supertile under it whenever it likes;
   coordinates change by `Placed.at` of the new root at each level, and the
   levels above where the two chains join do not change at all.
4. **`Shape.turn`** is found by a least-squares fit of corners. It is 0 for
   every type and both hands **(test)**: the linear part is a or conj(a)
   turned as the chain's cluster is. The fit can go. `Shape.mx`, `Shape.my`
   are now used by tests only.
5. **`INFLATION`** was checked against its own modulus and angle. It is now
   derived from the tables **(test)**.
6. **Hand −1 in `lattice.ts`**: an unturned hexagon of hand −1 has vertex j
   at angle 60°·(1 − j), not −60°·j. The module is consistent about it, but
   "mirror the formula for the other hand" needs the extra turn, as in
   `centreInCluster`.
7. **`line.test.ts`** asserted at least 7 clusters within 2.6 hexagon sides
   of the origin. A disc of that radius centred on a hexagon corner holds 6
   centres, so 7 held only for where the old shift happened to put the
   origin. The assertion is now 6. The same test bounded the links read by
   level + 30; the similarity reads 40, and the bound is level + TERMS + 4.
8. **Folding** (`SPEC.md` §4). The Tutte step gives a valid picture at
   t = 1 and the lattice gives one at t = 0. Between them there is no
   theorem, only `leastArea` per triangle, and the cases are not finite:
   the picture depends on ζ. See "The morph" above for the test added.
9. **`layout.test.ts`**, "level L + 1 lies over level L": its 19-supertile
   average is removed and its bound is now 1.134.

## For the page

- `Layout.sim` is canonical; nothing else in the module changes.
- A renderer that places hexagons per instance can use
  `C_U ∘ hexagonInCluster(X(U), childHand)` in place of `toXf(sim, p)`. It
  needs no `sim` and no root.
- To pan without a limit, re-root with `chainThrough` when the camera is
  far from the root and move the camera by the new root's `at`. No picture
  changes, so there is nothing to hide.
