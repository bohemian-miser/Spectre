# Harmonics as a crossing map, and chains that never end

Rule 023468 on the nine hexagon types. This page replaces the
floor-dependent definition of a harmonic ([`FOUNDATIONS.md`](FOUNDATIONS.md)
§1) with one that is a single finite object per combination: a map φ from
the crossings of a level-f supertile edge to the crossings of the same edge
two levels up. A circuit's harmonic is the strand φ sends it to. When the
arcs a chain uses, together with their neighbourhoods, form a finite set
that φ maps into itself, the chain goes on for ever. Its lengths then
satisfy a linear recurrence given by a finite integer matrix. Both are
checked by a script.

Each statement is marked **proved** (the argument is written here),
**computed** (an exact computation, with the script that does it) or
**sampled** (checked on the cases a computation met, not on all).

Module: [`web/src/pages/harmonicProof/`](../web/src/pages/harmonicProof/)
(tests in `__tests__/harmonicProof.test.ts`). Scripts:
[`harmonic-certificate.ts`](../web/circuit-classes/harmonic-certificate.ts)
(one chain),
[`harmonic-sweep.ts`](../web/circuit-classes/harmonic-sweep.ts)
(every foundational circuit of every combination),
[`harmonic-contraction.ts`](../web/circuit-classes/harmonic-contraction.ts)
(the one property of the substitution the matrix relies on).

<!-- RESULTS -->

## 1. Objects

**Pieces.** Fix a top supertile S of type T at level n. For f < n its
level-f pieces are its level-f supertiles, named by slot path from S. They
tile S as hexagons do, with the same adjacency as tiles of the same address
one level-n supertile further down: the substitution's combinatorics do not
depend on the level. `PieceGraph` finds the piece across each edge with the
neighbour algorithm of [`transducer.ts`](../web/src/core/transducer.ts).

**The level-k system.** Each type carries its level-k border (`period.ts`):
the crossings on each of its six edges, and for each crossing the one a
strand entering there leaves by, with the chords on the way. Strands of the
tiling, read at level k, are walks of this system: inside a piece, from a
crossing to its mate; across an edge, from crossing i of m to crossing
m - 1 - i of the piece across.

**σ².** A level-f piece of S with slot path p and the level-(f+2) piece of
σ²(S) (the level-(n+2) supertile of type T) with the same slot path have the
same type and the same neighbours. So the level-(f+2) system can be walked
on the pieces of S. That is how every computation below runs: nothing above
level f + 2 is built.

**Raw visits and the reading.** A strand's raw visits at level k are its
passes through level-k pieces in order, each with its entry and exit
crossing. Its **reading** at level k is the cyclic sequence of pieces with
backtracks X Y X → X removed until none is left: the cyclically reduced
closed walk in the adjacency graph of pieces. This is the repository's
reading with full slot paths in place of (type, slot, parent type) tokens.

## 2. Readings agree upward

**Lemma 1 (proved).** If a strand B in σ²(S) read at level j + 2 equals a
strand A in S read at level j (by slot path), the same holds at every level
from j up.

*Proof.* Map each level-j piece to its parent. Adjacent pieces go to
adjacent or equal parents, so this is a map of graphs that may collapse
edges, and a closed walk with a backtrack X Y X maps to one with a
backtrack or a repeated vertex, which merging removes. So the reduced walk
of the parents depends only on the reduced walk of the pieces. The parent
of a level-(j+2) piece of σ²(S) is the σ² image of the parent of the
level-j piece with the same path. ∎

So "B reads as A from level j up" needs checking at one level only, the
lowest. The repository's floor is then not a per-combination setting but a
measurement on each pair: the lowest level at which they agree. The
definition below goes further and does not use readings at all.

## 3. The crossing map

Write m_k(T, j) for the number of crossings on edge j of a level-k T. A
**crossing map** from level f is a choice φ(T, j)[i] ∈ [0, m_(f+2)(T, j))
for crossings i of edge j of a level-f T, such that wherever edge j of a T
meets edge j' of a U in the tiling (the closure of the glued pairs under
the edge substitution, `adjacency.ts`, 101 ordered pairs),

    φ(T, j)[i] = m_(f+2) - 1 - φ(U, j')[m_f - 1 - i].

So φ is a map of points on edges, the same from either side.

**Simulation of an arc.** Let a raw visit of a strand at level f pass
through piece X from crossing p to crossing q. In the level-(f+2) system
on the same pieces, start at φ(p) entering X and walk. The arc is
**simulated** if the walk leaves X through φ(q) at a moment when its
reading, from the start, is X alone, and on the way gets no more than d
pieces from X (here d = 3). Everything the walk does before that, it does
in excursions out of X and back.

**Theorem 1 (proved).** Let A be a circuit born in a level-n T, n ≥ f + 1,
and suppose every raw level-f visit of A is simulated. Let B be the strand
of the level-(n+2) T through φ of A's first crossing. Then:

1. B is a circuit, it lies in the level-(n+2) T, and it is born there, in
   the same child slots as A;
2. B read at level j + 2 equals A read at level j for every j ≥ f;
3. B's raw level-(f+2) visits are the walks of the simulations of A's
   visits, one after another, so its length is the sum of their chords.

*Proof.* The simulation of A's i-th visit leaves X_i through φ(q_i).
Across that edge it enters X_(i+1) through the crossing φ(p_(i+1)), since
q_i and p_(i+1) are one point and φ agrees from both sides. That is where
the simulation of the next visit starts. A strand is determined by any one
of its crossings, so B is the concatenation of the simulations and comes
back to φ(p_1) after the last: a circuit. Each simulation is a closed walk
at X_i followed by one step to X_(i+1), so B's level-(f+2) walk reduces to
the reduction of X_1 X_2 ... X_m, which is A's reading at level f. Lemma 1
gives every level above. Every walk stays inside S's pieces, so B lies in
the level-(n+2) T. It passes through every piece A does, so it is not
inside one child of that T, and it is born at level n + 2. ∎

**Definition (harmonic).** Fix f and φ for the combination. B is **the
harmonic** of A when every raw level-f visit of A is simulated and B is
the strand of Theorem 1. Nothing in this depends on which circuits the
build closes or on the top levels being clean. f and φ are fixed by the
certificate of §4: f is the lowest level at which one exists.

This is the rewrite R of the task, made exact: σ² acts on pieces by slot
path, and R acts on crossings, one crossing at a time, plus the excursions
the simulation walks. It cannot be a rewrite of readings token by token.
The excursions are where B's extra length is, and a reading cancels them.

## 4. Chains and their matrix

A **symbol** is a level-f arc (type, p < q) together with the patch of
pieces around its piece to graph radius R: every piece within R, its type,
and which edge of which meets which (`patch.ts`). The simulation walk of a
symbol reads nothing outside radius d + 1, so whether a symbol is
simulated depends only on the symbol when R ≥ d + 1.

The **image** of a symbol: take the walk of its simulation (level-(f+2)
visits of pieces within d of X) and take each visit two levels down. Each
level-(f+2) arc splits into level-f arcs inside σ²(S) (`twoDown`), each
again with its patch. Count them by symbol.

**Lemma C (computed, sampled over supertiles).** For every piece x and its
ancestor Y two levels up, the pieces within 6 of x lie under pieces within
2 of Y. Since the substitution decides how the children of a patch meet,
the radius-6 patch of x is then a function of the radius-3 patch of Y and
x's two slots.

With d = 3 and R = 6 the image of a symbol is then a function of the
symbol: the walk stays within 3 of X, and the radius-6 patch of each child
lies under the radius-3 patch of a piece within 3 of X, which is inside
the radius-6 patch of X.

**Theorem 2 (proved, given Lemma C).** Let Σ be a finite set of symbols,
each simulated, whose images use only symbols of Σ, and let A be a circuit
whose raw level-f visits are symbols of Σ, with count vector v. Then A has
a harmonic, the harmonic has a harmonic, and so on for ever: a chain
A_0 = A, A_1, A_2, ... born at n, n + 2, n + 4, .... The count vector of
A_k is M^k v, M the image matrix, and its length is l · M^k v, l the chords
of each symbol's arc. So the lengths satisfy the recurrence of the minimal
polynomial of v under M, a monic integer polynomial whose roots are
eigenvalues of M.

*Proof.* By induction on k. A_k's visits are symbols of Σ, all simulated,
so Theorem 1 gives A_(k+1), whose raw level-f visits are the images of
A_k's visits, one occurrence for each. By Lemma C each image depends only
on its symbol, so A_(k+1)'s count vector is M times A_k's, and its visits
are again symbols of Σ. The minimal polynomial of v under an integer matrix
has rational coefficients. It is monic and divides the characteristic
polynomial, so by Gauss's lemma its coefficients are integers. ∎

**The certificate** for a chain is Σ, φ on every crossing Σ's arcs use, the
images, and the minimal polynomial. `close` in
[`symbols.ts`](../web/src/pages/harmonicProof/symbols.ts) builds it from A.
It takes A's symbols, solves φ on all of them by arc consistency
([`csp.ts`](../web/src/pages/harmonicProof/csp.ts)), computes the images,
and repeats with the new symbols until none appears. `minimalPolynomial` in
[`krylov.ts`](../web/src/pages/harmonicProof/krylov.ts) finds the degree
modulo a prime, solves over the rationals and checks the identity
M^d v = Σ c_i M^i v on every coordinate in exact integers. Every second
occurrence of a symbol met while closing is recomputed and compared with
the first.
