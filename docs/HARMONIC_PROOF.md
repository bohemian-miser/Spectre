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

## Results in short

- **Definition (§3).** B is the harmonic of A when B = φ(A): the strand
  that walks every level-f arc of A again at level f + 2, through the
  crossings φ picks, with excursions that come back. φ is one finite table
  per combination. f is the lowest level at which a certificate exists, so
  it is computed, not chosen to make the build look settled. Agreement of
  readings from f up follows (Theorem 1), and agreement at one level implies
  agreement at every level above (Lemma 1).
- **Chains are infinite, with exact recurrences (§4), proved given Lemma
  C.** Lemma C is a property of the substitution alone, computed over
  supertiles, not proved for all patches. The certificate is Σ, φ, the image
  matrix and its minimal polynomial.

| combination | f | symbols | chains certified | two-level growth (minimal polynomial less x^k (x - 1)) | against the build |
|---|---|---|---|---|---|
| 000000000 | 0 | 544 | 9, 27, 15, 75 | x² - 20x + 1 (10 + 3√11) | every member to level 8 |
| 140000001 | 2 | 4,192 | 303, 2,079, 57, 447 | x³ - 50x² + x - 9 (squares of the roots of x³ - 8x² + 7x - 3) | every member to level 9, and the level-10 to 12 values of FOUNDATIONS §3 |
| 110000001 | 3 | 7,742 | 60 (and the 57 into the same chain), 2,244 | x² - 56x + 31 (28 + √753) | every member to level 15 of the GPU census |
| 120000001 | none | | none | | the obstruction is in §7 |

- **What R is.** R is not a rewrite of readings. It is φ on crossings, plus
  the excursions the walk makes, which are bounded by 3 pieces. Read as a
  substitution, it acts on symbols (a level-f arc and its radius-6 patch).
  The certified combinations use 544 to 7,742 of them.
- **Where it fails.** In 120000001 a circuit's own back-and-forth pokes
  come in another order in its harmonic. An arc-by-arc map cannot follow
  that. A finite description there has to treat a whole meander round a
  corner as one symbol.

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

1. B is a circuit and closes in the level-(n+2) T, in none of its
   children and through the same child slots as A. As a word it may also
   close lower somewhere else; the 516 of 120000001 in §7 is such a case;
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
gives every level above. Every walk stays inside S's pieces (a walk that
would leave them does not count as a simulation), so B lies in the
level-(n+2) T. It passes through every piece A does, so it is not inside
one child of that T. ∎

**Definition (harmonic).** Fix f and φ for the combination. For A born at
n ≥ f + 2, B is **the harmonic** of A when every raw level-f visit of A is
simulated and B is the strand of Theorem 1. (n ≥ f + 2 makes the two agree
on at least two levels. At n = f + 1 they only share their child slots,
and spurious partners appear.) Nothing in this depends on which circuits the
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

**Lemma C (sampled).** For every piece x and its ancestor Y two levels up,
the pieces within 6 of x lie under pieces within 2 of Y. Checked for every
piece of a level-5 supertile of each type whose radius-6 ball lies inside
it ([`harmonic-contraction.ts`](../web/circuit-classes/harmonic-contraction.ts)),
not proved for all. Since the substitution decides how the children of a patch meet,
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

## 5. What did not work, and what grows

These were tried first and fail.

| attempt | what happens |
|---|---|
| φ on every arc of every type (a total simulation), f = 0 to 4 | none exists at any f. A total φ would give every circuit born above f a harmonic, nuggets included |
| a neighbour across one edge sending the strand straight back (pokes of depth 1), the same for every neighbour type | fails on the 303's arcs: the level-4 walks wind round corners through two or three pieces (17, 11, 10, 17, ... in the 14679) |
| a reading token by token (σ² of A's reading, rewritten locally) | the reading does not pin B: at level 2 the 57 of level 5 reads the same as the 57, the 447 and the 3,090 of level 7 |
| φ without the constraint from edges that meet an edge of their own kind reversed | φ then disagrees across those edges, and the matrix counts a closed concatenation of walks that is not a strand (732,816 for the 303's second member instead of 734,256) |

What grows from level to level is the walk of a simulation measured in
child crossings, as [`FOUNDATIONS.md`](FOUNDATIONS.md) §3 found for single
arcs. What does not grow is everything the certificate uses: crossings at
level f and f + 2, excursions of depth at most 3, patches of radius 6. The
growth sits in the matrix, as powers.

## 6. The edge machine

The edge machine of [`NO_MONSTERS.md`](NO_MONSTERS.md) §4 (branch
`no-monsters`) names a crossing by its address in the edge substitution and
finds about 98 classes of residual map from level 4 up. φ acts at the
bottom of such an address. A crossing of a level-k edge, k ≥ f, is a
sequence of pieces down to a level-f edge and a crossing there. Applying φ
to that last crossing, and keeping the pieces above, gives a crossing of
the level-(k+2) edge with the same pieces. For edges this is "push two
digits under the address", which is how the hexmachine finds chains by
pushing Psi.0 under a tile's address (kb note of 2026-11-30). That suggests
taking "the same circuit two levels up" in the machine to be B = φ(A), and
the machine's residual classes as states for a proof that the symbols of
§4 close for every circuit at once rather than chain by chain. Neither is
done here.

## 7. Four combinations

**Computed** with
[`harmonic-sweep.ts`](../web/circuit-classes/harmonic-sweep.ts): one φ per
combination, solved over the symbols of every chain the foundations sweep
found, and closed. Lengths are those the matrix gives for the next three
members, against the harmonics the build closes (FOUNDATIONS §2 to level 9;
the level-10 and 11 values of §3 where they exist).

### 000000000: f = 0, 544 symbols

| chain | members by the matrix | in the build |
|---|---|---|
| 9 at 2 | 189, 3,789, 75,609 | 189, 3,789, 75,609 |
| 27 at 2 | 513, 10,215, 203,769 | 513, 10,215, 203,769 |
| 15 at 4 | 321, 6,423, 128,157 | 321, 6,423 |
| 75 at 4 | 1,479, 29,487, 588,243 | 1,479, 29,487 |

Minimal polynomial of every chain: x^k (x - 1)(x² - 20x + 1). The growth
over two levels is 10 + 3√11 = 19.95. Excursions reach depth 2. (At f = 1 the same chains close with 536 symbols; the sweep takes the lowest f.)

### 140000001: f = 2, 4,192 symbols

| chain | members by the matrix | in the build or predicted (FOUNDATIONS §2, §3) |
|---|---|---|
| 303 at 4 | 14,679, 734,256, 36,701,253 | 14,679, 734,256, 36,701,253 (level 10) |
| 2,079 at 5 | 103,851, 5,191,191, 259,474,518 | 103,851, 5,191,191, 259,474,518 (level 11) |
| 57 at 5 | 3,090, 153,327, 7,662,954 | 3,090, 153,327, 7,662,954 (level 11) |
| 447 at 6 | 21,705, 1,083,894, 54,176,298 | 21,705, 1,083,894 (level 10), 54,176,298 (level 12) |

Every chain has minimal polynomial x²(x - 1)(x³ - 50x² + x - 9). The roots
of x³ - 50x² + x - 9 are the squares of the roots of x³ - 8x² + 7x - 3, the
one-level cubic of FOUNDATIONS §3: with e1 = 8, e2 = 7, e3 = 3 for the
cubic, the squares have e1² - 2e2 = 50, e2² - 2e1e3 = 1 and e3² = 9. The
factor x - 1 is the c(n mod 2) of that recurrence seen two levels at a
time. So the recurrence fitted in FOUNDATIONS §3 is now proved for these
four chains (given Lemma C), and for every member, not only to level 12:

    s(k + 4) = 51 s(k + 3) - 51 s(k + 2) + 10 s(k + 1) - 9 s(k),  k ≥ 2

with s(k) the member born at the root's level + 2k. Continuing the 303's
chain: 1,834,460,910 at level 12 (as found from the level-11 tables in
FOUNDATIONS §3), then 91,692,952,956 at 14 and 4,583,143,498,572 at 16.
The members to level 8 were also walked with φ and counted symbol by
symbol: they match M^k v exactly.

### 110000001: f = 3, 7,742 symbols

| root | members by the matrix | GPU census ([`ABOVE_THE_BUILD.md`](https://github.com/bohemian-miser/Spectre/blob/gpu-level-step/docs/ABOVE_THE_BUILD.md), branch `gpu-level-step`) |
|---|---|---|
| 60 at 5 | 1,662, 130,434, 7,261,917, 402,626,814, 22,321,985,073 | 1,662, 130,434, 7,261,917, 402,626,814, 22,321,985,073 (level 15) |
| 57 at 5 | the same strand as the 60's, 1,662 at level 7 | the build calls 2,244 the 57's harmonic |
| 2,244 at 7 | 101,271, 5,592,396, 310,031,859, 17,188,416,912, then 952,940,356,527 at 17 | 101,271, 5,592,396, 310,031,859, 17,188,416,912 (level 15) |

Both chains have minimal polynomial x^k (x - 1)(x² - 56x + 31). The
growth over two levels is 28 + √753 = 55.4408…, the rate a kb note of
2026-11-28 could not name from five terms. It is below the chords' growth
(4 + √15)² = 61.98, so each chain's share of chords shrinks by
(28 + √753)/(4 + √15)² = 0.8945 every two levels and the sum converges.
The Foundations page leaves the 60's chain unforecast because its first
step has a share ratio of 1.27. That step (60 to 1,662) is the transient
the factor x^k carries, and every step after it is exact.

The 57 and the 60 read alike at level 3. Every one of the 50 solutions of
φ over the 57's own arcs sends it to the 1,662. So under this definition
the 57 and the 60 have one harmonic between them, and the 2,244 at level 7
is the root of its own chain, with a certificate of its own. The
repository pairs the 57 with the 2,244 by the readings of §1. The two
definitions disagree here and nowhere else in §7.

### 120000001: no certificate, and why

No φ exists at f = 1 to 4 for the four chains together, and none at f = 3
for the 69 or the 516 alone. That still holds with the supertile buried
two levels down, so that walks may leave it, and with excursions allowed to
depth 5. At f = 4 the 69 closes (50 symbols) but goes to a 516-tile strand
at level 7 and grows by exactly 6 every two levels. That is the weak
agreement on one level that the condition f ≤ n - 2 excludes, not the
build's 5,181.

The reason shows in the raw visits (computed,
[`harmonic-raw-visits.ts`](../web/circuit-classes/harmonic-raw-visits.ts); pieces by slot path):

    69 at level 5, read at 3:     00 07 00 07 15 07 15 00 15
    5,181 at level 7, read at 5:  00 15 00 15 ... 00 07 00 15 ... 07 15 07 ...

Both run round one corner where three pieces meet, and both read the same
once backtracks are cancelled. But the 69 itself pokes back and forth
(00 07 00 07), and the 5,181 makes its pokes in another order, starting
towards 15 where the 69 starts towards 07. A crossing map simulates A arc
by arc, in A's order, so it cannot produce B here. What corresponds is a
whole meander of A round the corner to a whole meander of B. A finite
description has to take a run round a corner or along a seam as one
symbol, as the edge machine's residual classes do (§6). Only 120000001
has been looked at this closely. Whether the same reason is behind the
other failures of §8 is not checked.

## 8. Every combination: the sweep

`harmonic-sweep.ts` runs each combination of 023468 in turn, starting from
the 33 that [`NO_MONSTERS.md`](NO_MONSTERS.md) §2 flags. For each, f runs
from 0 to 4. At each f, every chain root of the foundations sweep born at
f + 2 or above takes part, so that it agrees with its harmonic on at least
two levels. The first f at which all of them close under one φ is kept.
One line per combination goes to
`web/circuit-classes/data/harmonic-proof/023468.jsonl`.
[`harmonic-sweep-summary.ts`](../web/circuit-classes/harmonic-sweep-summary.ts)
prints the tables: combinations by f, chains certified, members that agree
or differ with the build, the distinct minimal polynomials, and the first
reason for each combination with none.

A combination takes from 11 seconds to about 11 minutes, mostly in arc
consistency over thousands of symbols, and the heavy-job lock is shared
with other work on this machine. When this page was written the sweep had
done 000000000, 140000001, 110000001 and 120000001 (§7) and was still
running. Its results are not in this page. Run the summary for the state
of the file.

## 9. What is proved, computed and open

Proved:

- Lemma 1: agreement of readings at one level implies it at every level
  above.
- Theorem 1: if every level-f arc of A is simulated, φ(A) is a circuit born
  two levels up in the same place, reading as A from level f up.
- Theorem 2, given Lemma C: a closed set of simulated symbols makes every
  chain starting in it infinite, with count vectors M^k v and lengths
  satisfying the minimal polynomial of v under M, a monic integer
  polynomial.

Computed (exact integers, scripts above):

- the certificates of §7 and §8: Σ closed, every symbol simulated, φ
  agreeing across every edge, the minimal polynomial checked coordinate by
  coordinate;
- the members to level 8 walked and counted against M^k v (140000001).

Sampled:

- Lemma C, over every piece of a level-5 supertile of each type whose
  radius-6 ball lies inside it (16,585 to 18,760 pieces a type): the pieces
  within 6 of a piece lie under pieces within 2 of its ancestor two levels
  up. A proof needs every configuration of a piece, its ball and its
  ancestors to occur there, which is the standard closure of patches under
  the substitution and is not done here.
- That every occurrence of a symbol has the same image: 7,048 second
  occurrences compared in 140000001, none differing. Lemma C makes this a
  consequence, so it is a check of the code, not of the mathematics.

Open:

1. **Lemma C as a proof.** A finite computation in principle (the patches
   of radius 6 closed under two-level deflation), not done.
2. **φ is not unique.** The solver takes the first solution its search
   finds. In 140000001 and 000000000 every solution tried gives the
   harmonics of the build. 110000001 (§8) shows where the choice matters.
3. **No monsters is not shown.** Theorem 2 runs forward: every member of a
   certified chain exists. It does not say that every circuit born from
   some level up is a member of a certified chain. That needs the
   converse: every circuit born at n + 2 is φ of one born at n, from a
   level on. Whether φ maps onto the circuits born above f + 4 is the
   statement to prove next, and the edge machine's classes (§6) are the
   states to prove it with.
4. **Every combination.** The sweep of §8 had finished four combinations when this was written. A combination with no certificate is open, not refuted: per-arc simulation may be the wrong unit there (§7, 120000001).

## 10. Reproducing

```bash
cd web
# one chain: closure, phi, matrix, minimal polynomial, lengths, members walked against M^k v
R=6 KC=2 NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/harmonic-certificate.ts -- 140000001 6 2 303@4
R=6 K=5 NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/harmonic-certificate.ts -- 110000001 7 3 60@5
R=6 K=5 NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/harmonic-certificate.ts -- 110000001 7 3 2244@7
# every chain of some combinations, one phi each (appends to data/harmonic-proof/023468.jsonl)
NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/harmonic-sweep.ts -- 023468 000000000,140000001
node_modules/.bin/vite-node circuit-classes/harmonic-sweep-summary.ts -- 023468
# Lemma C, sampled
node_modules/.bin/vite-node circuit-classes/harmonic-contraction.ts -- 5 6
# a pair's raw visits side by side
node_modules/.bin/vite-node circuit-classes/harmonic-raw-visits.ts -- 120000001 7 3 69@5 5181@7
npx vitest run src/pages/harmonicProof
```

Times on the Raspberry Pi: 000000000 in 11 s, 140000001 in 5.5 minutes,
110000001 in 11 minutes, most of it arc consistency. Nothing above level 7
is built. Every longer member is a walk of the level-(f+2) borders.
