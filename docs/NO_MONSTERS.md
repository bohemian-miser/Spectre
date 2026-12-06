# No monsters: the family count of every combination, and what a proof needs

**Subject.** Rule `023468` on the nine hexagon types, all 320 combinations.
A **family** is a foundational circuit together with its harmonics
([`FOUNDATIONS.md`](FOUNDATIONS.md) §1–2): a chain, or a nugget when it
has no harmonic. A **monster** is a circuit first born at some level that is
not a member of any family present at lower levels. The question is whether
every combination has a level N above which nothing is a monster, so that
its number of families is finite.

**Answer, in short.**

- **Counted, exactly to the level built.** Every combination has between 2
  and 12 families to level 9 (§2). The last new family appears at level 3
  to 7, never above floor + 4. Every closing at level 10 is a known word or
  a predicted harmonic.
- **Proved.**
  - The account of every chord.
  - The share of chords on infinite strands is the limit of the tails'
    share, and so at most the tails' share at level 10 (§3.1).
  - Every circuit has positive frequency, so families' shares summing to
    exactly 1 would rule out monsters (§3.2).
  - Circuits that straddle an infinite seam are copies of born circuits
    (§3.3).
  - A circuit first born at level n has at least C·μⁿ tiles (§3.4).
- **Not proved, for any combination.** That families are finite. §4 sets
  out a finite-state route. The routing of strands on crossing addresses
  looks like a finite machine: about 120 distinct residuals per level in
  140000001 through level 10, against pieces that grow 4.24 times a level
  (§4.3); §4.4 gives the combinations scanned so far. §4.5 proves that such
  a machine, once it repeats, makes everything above repeat.
- **What is missing.** A proof that the machine is closed under one
  substitution step. §4.7 makes that a finite check, through a fixed-point
  equation for where strands leave a supertile (Proposition 5), and runs it.
  The check does not pass on the classes read off the build. Those classes
  are deterministic and repeat every two levels at the top in 140000001.
  But they do not fix the exact routing: maps with the same structure down
  to level 3 still differ at levels 1 and 2. The machine, if it exists, has
  states hidden at the bottom, which a build to level 9 does not fix. In
  120000001 even the top has not settled by level 9.
- **Paired with its bottom, the machine nearly closes for 140000001
  (§4.8, §4.9).** Each map is paired with the map at the same place two
  levels up, which is a function from height 5 up. On routing built to level
  13, that machine passes every check that can be made: 12,640 exit-map
  equations with no mismatch, and every recurring state has a row and a
  base. What is not covered is the maps at height 5 that are new in the top
  two levels built. They fall from 30 at level 10 to 6 at level 13. Once
  they stop, the check is complete and closure is proved for 140000001.
  100000001, 110000001 and 120000001 still change at heights 6 and 7, so
  they need a higher base and more levels.

Each statement below is marked **proved** (a proof is written here),
**computed** (an exact computation to a stated level, with the script that
runs it), or **observed** (a regularity of the computed levels, not
proved).

Modules: [`machineClasses.ts`](../web/src/pages/foundations/machineClasses.ts),
[`routeStore.ts`](../web/src/pages/foundations/routeStore.ts),
[`machineClosure.ts`](../web/src/pages/foundations/machineClosure.ts)
(tests in `src/pages/foundations/__tests__/`).
Scripts: [`no-monsters-table.ts`](../web/circuit-classes/no-monsters-table.ts)
(the family table),
[`no-monsters-machine.ts`](../web/circuit-classes/no-monsters-machine.ts)
(the residual scan),
[`edge-machine.ts`](../web/circuit-classes/edge-machine.ts) (residuals,
refinement), [`no-monsters-closure.ts`](../web/circuit-classes/no-monsters-closure.ts)
(the closure check). Data: [`families.json`](../web/public/data/foundations/hex-023468/families.json),
`web/circuit-classes/data/no-monsters/machine-K9.jsonl`.

---

## 1. Definitions

These are the repository's, from `foundations.ts`. They are restated here
because the answer depends on them.

- **Circuit.** A cyclic tile word: per tile, its type, entry edge and exit
  edge, up to rotation and reversal (`wordKey`: the length and two 32-bit
  hashes).
- **Place.** One closing of a circuit, with its own child slots, at one
  level.
- **Birth.** A circuit is born at the lowest level at which any of its
  places closes. The same word closes again at every level above, across
  the seams of bigger supertiles.
- **Reading at level k.** The level-k supertiles the strand runs through,
  as type, slot and parent type, with types dropped at the top two levels.
  A backtrack A B A becomes A, and the result is cyclic and canonical.
- **Harmonic.** B, born at n + 2, is a harmonic of A, born at n, above
  floor f when:
  - they run through the same child slots (the same family of slots);
  - B read at k + 2 equals A read at k for every k from f to n − 1;
  - this holds for at least two levels.
- **Floor.** The lowest f in {1, 2, 3, 4} after which the top two levels
  built close nothing foundational. So the floor is chosen to make the top
  of the build clean. A higher floor also makes the test weaker: at floor
  4 a circuit born at 6 is compared at its top two levels only.
- **Foundational, chain, nugget.** A circuit is foundational when it is
  not a harmonic of anything. A foundational circuit with harmonics starts
  a chain; one without is a nugget. The family count is the number of
  foundational circuits.
- **Border (or boundary state) S_K.** For each type T, the crossings of a
  level-K supertile of type T, in order round its six edges, and for each
  one the crossing a strand entering there leaves by
  ([`period.ts`](../web/src/pages/period/period.ts)).
  - One fixed step F gives S_(K+1) from S_K, using `childType`, `gluedPairs`
    and `edgeParts` only.
  - The circuits born at level K + 1 in type T are the closed walks of
    F's gluing.
  - In 023468 the crossings grow by 2 + √5 = 4.236 a level. So S_K is not
    eventually periodic in the sense of
    [`EVERY_OTHER_LEVEL.md`](EVERY_OTHER_LEVEL.md), and that page's
    argument does not apply as it stands.

How much the count depends on the floor: lowering the floor by one makes
families appear at level 9 in some combinations (140000001: 12 families at
floor 1 against 5 at floor 2; 120000001: 12 at floor 2 against 7 at floor
3). The floor staying where it is, at every level, is part of the
conjecture (observed, [`FOUNDATIONS.md`](FOUNDATIONS.md) §8).

---

## 2. The count per combination

**Computed** from the foundations sweep's output at level 9, with level 10
built (`no-monsters-table.ts`; nothing new was built). Per combination:

- the floor and the number of families (chains and nuggets);
- the last level a new family appears at;
- the exact share of chords still on tails at levels 9 and 10, so
  1 − tails(10) is the exact share on circuits of the known families by
  level 10, since every closing at 10 is known or predicted;
- the certified infinite lines;
- the Foundations page's forecast limit;
- flags.

The whole table is in
[`families.json`](../web/public/data/foundations/hex-023468/families.json).

There are 2,468 families in all: 1,309 chains and 1,159 nuggets.

| families | combinations |
|---|---|
| 2 | 2 |
| 3 | 1 |
| 4 | 8 |
| 5 | 27 |
| 6 | 53 |
| 7 | 62 |
| 8 | 57 |
| 9 | 49 |
| 10 | 33 |
| 11 | 21 |
| 12 | 7 |

| last new family at level | combinations |
|---|---|
| 3 | 20 |
| 4 | 117 |
| 5 | 75 |
| 6 | 89 |
| 7 | 19 |

The floor is 1 in 132 combinations, 2 in 86, 3 in 85 and 4 in 17.

The exact share of chords on circuits of the known families by level 10
has a median of 0.953. It is below 0.9 in 25 combinations and lowest in
100000001 (0.238), whose two chains grow almost as fast as the supertiles.
None of that remainder is unaccounted for at level 10: it is still on
tails, and the share of every circuit closing above 10 is at most what is
on tails there.

### The weakest cases

A combination is flagged for any of the following:

- a new family at floor + 4, the latest the data allow;
- a new family at level 7, two below the last classified;
- over half the chords still open at level 10;
- tails shrinking by more than 0.85 a level;
- a forecast limit off 100% by more than half a percent;
- a chain not forecast;
- a missed harmonic prediction.

33 combinations are flagged:

| combination | floor | families | last new | open at 10 | tails ratio | forecast limit | flags |
|---|---|---|---|---|---|---|---|
| 100000001 | 1 | 2 | 5 | 0.762 | 0.959 | 100.6% | floor + 4; over half open; slow tails; limit |
| 101000001 | 1 | 3 | 5 | 0.739 | 0.958 | 99.4% | floor + 4; over half open; slow tails; limit |
| 140000001 | 2 | 5 | 6 | 0.508 | 0.901 | 99.5% | floor + 4; over half open; slow tails; limit |
| 011001100 | 2 | 4 | 6 | 0.650 | 0.936 | 100.4% | floor + 4; over half open; slow tails |
| 111000100 | 2 | 4 | 6 | 0.650 | 0.936 | 100.3% | floor + 4; over half open; slow tails |
| 111001101 | 2 | 4 | 6 | 0.650 | 0.936 | 100.3% | floor + 4; over half open; slow tails |
| 031001001 | 4 | 9 | 7 | 0.135 | 0.655 | 100.3% | level 7; a chain not forecast; 1 missed |
| 120000001 | 3 | 7 | 7 | 0.137 | 0.650 | 100.0% | floor + 4; level 7; 1 missed |
| 121000001 | 3 | 8 | 7 | 0.134 | 0.650 | 100.0% | floor + 4; level 7; 1 missed |
| 110000001 | 3 | 6 | 5 | 0.456 | 0.947 | 63.3% | slow tails; limit; a chain not forecast |
| 111000001 | 3 | 7 | 5 | 0.435 | 0.947 | 64.9% | slow tails; limit; a chain not forecast |
| 020001001 | 2 | 2 | 4 | 0.654 | 0.936 | 100.2% | over half open; slow tails |
| 110000101 | 2 | 5 | 6 | 0.499 | 0.935 | 100.3% | floor + 4; slow tails |
| 111000101 | 2 | 5 | 6 | 0.477 | 0.935 | 100.3% | floor + 4; slow tails |
| 111001100 | 2 | 5 | 6 | 0.477 | 0.935 | 100.3% | floor + 4; slow tails |
| 141000001 | 2 | 6 | 6 | 0.494 | 0.900 | 99.5% | floor + 4; slow tails |
| 011001001 | 3 | 9 | 6 | 0.095 | 0.607 | 100.0% | 1 missed |

The other 16 are floor-4 combinations whose last family appears at level 7
(floor + 3), all with tails under 0.11 at level 10: 000001100, 020001100,
021001100, 040001001, 041001001, 100000100, 100001100, 100001101,
120000100, 120000101, 120001100, 120001101, 121000100, 121000101,
121001100, 121001101.

Where the evidence is weakest:

- **100000001, 101000001, 140000001, 141000001, and the 0.936 group.**
  Over half the chords are still open at level 10, and the tails shrink by
  only 0.90 to 0.96 a level. Whatever closes above the build is a large
  share here. The account says how much, not what.
- **120000001, 121000001.** The last new family is at level 7, at floor +
  4, and the 8,454-tile nugget of 120000001 has no chain to explain it
  ([`FOUNDATIONS.md`](FOUNDATIONS.md) §6). With the floor one lower, 12
  families appear and the last at level 9.
- **110000001, 111000001.** The Foundations page's limit is 63% to 65%
  because the chain of the 60 has a share ratio above 1. The GPU census to
  level 15 finds only chain members, and an account from its per-type
  counts leaves about 2 × 10⁻⁶ open
  ([`ABOVE_THE_BUILD.md`](ABOVE_THE_BUILD.md) on branch `gpu-level-step`).
  That account still extrapolates fitted recurrences.
- **The floor-4 group.** A floor of 4 compares a circuit born at 7 with one
  born at 5 at only levels 4 and 5, so "harmonic" there is a weak
  statement.

---

## 3. What is proved

### 3.1 The share on infinite strands

Weight each type by its Perron–Frobenius frequency, as the account does.
Let tails(L) be the share of chords on arcs of the level-L tables (strands
not yet closed at level L).

**Proposition 1.** The share of chords on infinite strands equals
lim tails(L) as L → ∞, and is at most tails(L) for every L.

*Proof.* A chord lies on a closed circuit exactly when its strand closes
inside some finite supertile containing it, that is, when it stops being on
a tail at some level. The events "on a tail at level L" decrease in L, and
their intersection is "on an infinite strand". The share is a frequency in
the uniquely ergodic hull, so it is continuous along decreasing
intersections. ∎

tails(L) is exact (integer counts) to level 10 for every combination. At
level 10 it is 0.035 to 0.762 (§2), so Proposition 1 bounds the share on
infinite strands only by those numbers. That it is 0 is observed (the
tails' share falls at every level, by a ratio that has settled), not proved.

### 3.2 Every circuit has positive frequency

**Proposition 2.** If a circuit W closes in a level-n supertile of type T,
then W occurs with frequency at least (density of level-n supertiles of
type T) > 0, and the share of chords on W is positive.

*Proof.* Every level-n supertile of type T is identical, so each contains a
copy of W. These supertiles occur with positive density. ∎

**Corollary.** Let the known families' limit shares be computed exactly. If
they sum to exactly 1, then no other circuit exists, monster or not: a
circuit outside the known families would take a positive share.

So the measure is a real route to "no monsters", not only a check that
they are rare. It needs the chain shares in closed form, that is, the
chain recurrences of [`FOUNDATIONS.md`](FOUNDATIONS.md) §3 proved at every
level. That is the same missing step as §4. The Foundations page's limit
(99.5% to 100.5% in 315 combinations) is a forecast by geometric
continuation. It is not this computation.

### 3.3 Circuits across an infinite seam

A tiling of the plane with this substitution can have an infinite seam: a
line that lies on the boundary of a supertile at every level, so that a
circuit crossing it lies in no finite supertile and is never born.

**Proposition 3.** Every finite circuit of any tiling in the hull,
including one that crosses an infinite seam, has the word of a circuit
that is born at some finite level.

*Proof.* Every finite patch of a tiling in the hull is a patch of some
finite supertile (the hull of a primitive substitution is the closure of
the translates of supertile patches). A strand is decided tile by tile by
the pairing, so a closed strand through a finite patch is closed in every
copy of that patch, with the same word. ∎

So circuits across infinite seams add no families. Infinite seams matter
only for infinite strands. Both are worked on in their own right on branch
`seams-tails`; this section keeps only what the family count needs.

### 3.4 A late new word is large

**Proposition 4.** There are constants C > 0 and μ = (4 + √15)^(1/2) ≈
2.806 such that a circuit word first born at level n (its lowest birth over
every placement) has at least C·μⁿ tiles.

*Proof sketch (standard).* Level-k supertiles contain a ball of radius
≈ a·μᵏ and have diameter ≤ b·μᵏ. A patch of diameter less than a·μᵏ lies
in the corona of one level-k supertile, meaning that supertile and the ones
it touches. That corona is the k-th substitution image of a tile's corona.
There are finitely many legal tile coronas, and each occurs inside a
supertile of level ≤ c. So the patch lies in a supertile of level ≤ k + c.
∎

The constants a, b, c are not computed here, so the proposition gives no
number. It says only that a monster cannot be a small circuit appearing
late: anything first born at a high level is large, of the size of its
supertile.

---

## 4. The finite-state route

### 4.1 Why the borders are not enough

[`EVERY_OTHER_LEVEL.md`](EVERY_OTHER_LEVEL.md) proves its strand statements
for rule 128 because there S_(n+2) = S_n: the borders stop growing. Here
they grow 4.24 times a level, so a finite state has to be a quotient of the
border.

The obstruction to the obvious quotients is the run of a strand along a
seam. Inside a level-(K + 1) supertile, a strand that runs along the weld
between two children alternates:

- a poke of one child (an arc of its table with both ends on the welded
  edge);
- a poke of the other.

The run is the orbit of a point under two involutions of the weld's
crossings. A closed run is a circuit. This is a meander of two non-crossing
matchings, and both matchings are self-similar.

The chain members' long passes along seams are such runs:

- 4,066 of the 4,085 visits of the 14,679 of 140000001 enter and leave by
  one edge (`2026-11-29` note);
- the longest route of an arc one level down grows 3.8 times a level.

A quotient that names single arcs therefore cannot be finite
([`FOUNDATIONS.md`](FOUNDATIONS.md) §3). Any finite quotient has to name
whole runs.

### 4.2 Addresses and residuals

Every supertile edge is a fixed concatenation of child edges (table B), so
a crossing on edge j of a level-K supertile has an **address**: the piece
of B it lies in, the piece of that piece, and so on down to level 1. For
two pieces u, v at level m that strands join, the **residual** is the
partial map the strands make from u's crossings to v's. Its transitions are
the residuals of the sub-piece pairs at level m − 1, labelled by the two
digits ([`edge-machine.ts`](../web/circuit-classes/edge-machine.ts)).

The routing at every level is a finite transducer on addresses (the
**edge machine**) exactly when the residuals fall into finitely many
classes under "same edge types, same labelled transitions into the same
classes". The seam runs are then not a problem but part of the machine: a
run's residual is a class like any other.

### 4.3 140000001 to level 10

**Computed** (exact borders, `edge-machine.ts`). Distinct residuals at each
piece level m, top supertile at level 10:

| m | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| pieces | 19,286,962 | 4,553,046 | 1,074,836 | 253,742 | 59,908 | 14,150 | 3,348 | 798 | 196 | 54 |
| distinct residuals | 39 | 80 | 118 | 120 | 121 | 121 | 116 | 106 | 126 | 188 |

The builds to 8 and 9 give the same counts at the same m wherever m has at
least four levels above it. The pieces grow 4.24 times a level; the
distinct residuals stay near 120.

Refining the residuals by their transitions (`refine`, depth d), and
counting classes only where the depth-d signature reaches no level below 3:

- 98 classes at level 7 (d = 3 and 4) and at level 8 (d = 3, 4 and 5);
  one more depth splits nothing there, while at level 6, depth 4 reaches
  level 2 and splits 98 classes into 113;
- 96 of the 98 level-7 classes are level-8 classes, read to depth 3.

The top residuals repeat as well. Take the residual of a level-7 supertile
between each pair of its edges, every type, and the same residual of a
level-9 supertile, and refine them together ignoring levels below 4
([`no-monsters-top.ts`](../web/circuit-classes/no-monsters-top.ts)). All
188 pairs agree at every depth that can be checked (1 to 3). This is the
top tuple τ of §4.5 coming back after two levels, as far as the build can
see.

**Observed.** The routing of 140000001 is read off its build as a machine
of about 98 states from level 4 up. Levels 1 to 3 are transient: the
classes reaching them split further. This is evidence, not proof. A class
could split at a depth the build does not reach, and level 10 leaves only
two or three levels to compare. §4.7 shows that these classes are the
machine's skeleton: they do not fix the exact routing.

Read off a level-8 build (levels below 4 ignored, depth 3), they form a
deterministic machine (`no-monsters-build-machine.ts`). Checked against a
level-9 build it has not seen, it gives each level-9 residual's moves
correctly: 258 residuals with a row are classes of the machine with the same
moves. The 56 that are not all lie at level 8, one below the new build's
top, where the level-8 build has only its top.

### 4.4 Every combination at level 9

**Computed**, and still running when this was written
(`no-monsters-machine.ts`, top supertile at level 9; summary by
[`no-monsters-machine-summary.ts`](../web/circuit-classes/no-monsters-machine-summary.ts)
into [`machine.json`](../web/public/data/foundations/hex-023468/machine.json)).
In a level-9 build, the piece levels with at least three levels above them
are 3 to 6. Across those levels:

- the pieces grow 17.94 times every two levels;
- a finite machine of period 2 gives distinct-residual counts that repeat
  two levels apart (ratio 1);
- a routing with no finite machine of this kind gives counts that grow
  with the pieces.

First 22 combinations, in order from 000000000, plus 140000001 and
110000001:

| largest ratio of distinct residuals two levels apart (5/3, 6/4) | combinations |
|---|---|
| under 1.10 | 17 |
| 1.10 to 1.25 | 2 |
| 1.25 to 1.50 | 3 |
| 1.50 to 2.00 | 1 (110000001: 72, 79, 122, 116 at levels 3 to 6) |
| 2 or more | 0 |

- Eight repeat exactly two levels apart. For 000000000 the counts at
  levels 3 to 6 are 81, 102, 81, 102; 000000001 has 96, 84, 105, 85, 105.
- The largest count at any of levels 3 to 6 is 110 among the first 22 and
  122 in 110000001.
- The ratios above 1.1 come from level 3 to level 5 in combinations of
  floor 3 or 4, where the low levels are still transient (as in §4.3).

So far no combination shows growth anywhere near the pieces'. That is
evidence for a finite machine everywhere checked, from levels 3 to 6 of a
level-9 build. It is not proof: §4.3 shows that in 140000001 counts at a
level settle only once four levels sit above it.

The machine read off a level-9 build has not settled in any of these
(`settledAt` null). Ignoring levels below 3 leaves at most three depths to
refine, and levels 3 and 4 are still transient in most combinations. Read
§4.3's settled classes as the evidence for 140000001, and the counts above
as the evidence elsewhere.

### 4.5 Theorem: a machine that repeats decides every level

**Hypothesis (M).** There are a finite machine Q (states with edge types,
transitions labelled by digit pairs, and base maps at level m0) and a K0
such that, for every K ≥ K0 and every type T, every residual of S_K(T) at a
piece level m ≥ m0 is the unfolding of a state of Q, with the residuals
below m0 fixed.

Under (M), S_K is the unfolding U(τ_K, K) of its **top tuple** τ_K: the
states of its top residuals, one per type and pair of edges. There are
finitely many top tuples.

**Hypothesis (Φ).** τ_(K+1) depends only on τ_K: τ_(K+1) = Φ(τ_K) for
K ≥ K0.

**Theorem.** Under (M) and (Φ) there are p and N such that, for every
K ≥ N, τ_(K+p) = τ_K. For every K ≥ N and every depth d ≤ K − m0, the
supertiles of levels K and K + p are identical when read to depth d from
the top.

*Proof.* Φ is a map on a finite set, so its orbit from τ_(K0) is
eventually periodic. Unfolding from the top to depth d reads only τ and the
transitions of Q, never K, as long as it stays above level m0. ∎

**What follows, with a proof sketch only.** A circuit born at K + 1 is a
closed walk of child routes and welds. Read to depth d, it is a cycle of
the routing among depth-d pieces, which by the theorem is the same at K + 1
and K + 1 + p. Suppose the closed walks over such a cycle are counted by a
finite recursion on the return maps of Q's states, as for orbits of an
automaton transformation on the levels of a tree. Then:

- the circuits born at level n fall into finitely many shapes u·vᵏ·w (paths
  in a finite graph);
- a member born at n + p reads as its predecessor born at n down to the
  levels where the two differ, which stay a fixed number of levels from
  the bottom;
- the families are finite, with a computable N;
- chain lengths satisfy linear recurrences, whose roots are eigenvalues of
  the machine's weighted transition matrix. That would explain why the
  growth rate 7.0699… of 140000001 (a root of x³ − 8x² + 7x − 3) lies
  outside Q(√3, √5): it comes from the machine, not from the tiling's
  substitution matrix.

The return maps being finite is itself a closure property of Q, the same
kind of statement as (Φ).

The theorem extends the argument of
[`EVERY_OTHER_LEVEL.md`](EVERY_OTHER_LEVEL.md). There the whole border
repeats; here only its finite quotient does.

### 4.6 What is missing

Neither (M) nor (Φ) is proved for any combination of 023468. Both are
statements about every level, and a finite build only supports them. They
would follow from one finite check: **Q is closed under F.** That means
gluing children whose borders are unfoldings of Q's states, along G, gives
a parent whose top residuals are again states of Q, with transitions
consistent with Q's, independently of the depth of the unfolding.

The check is finite in principle:

- the parent's residuals are compositions of Q's states with the welds,
  which are themselves synchronous maps (a weld reverses each digit);
- deciding whether a composite state equals a state of Q is a
  bisimulation on finite graphs.

The composition includes the seam runs, which iterate two involutions until
the strand leaves the weld, an unbounded number of times. §4.7 turns that
iteration into a fixed-point equation, which makes the closure a finite
check, and runs the check.

A self-similar seam meander of this kind is exactly where algebraic growth
rates outside the tiling's field come from: the eigenvalues of a periodic
Rauzy-type path. That fits the cubic of 140000001.

### 4.7 The closure check, built and run

**Exit maps.** Inside a level-(K + 1) supertile of type T, let E(s.e → s2.e2)
send each crossing of child s's edge e to the crossing of child s2's border
edge e2 by which the strand entering child s there leaves T. Let M_s be child
s's own routing and rev the reversal across a weld. Then

    E(s.e → s2.e2) = M_s(e → e2)                         if s2 = s and e2 is on T's border
                   ∪ ⋃_f  M_s(e → f) ; rev ; E(s3.f3 → s2.e2)    over edges f of s welded to s3.f3

**Proposition 5 (proved).** The exit maps are the only solution of this
system on every crossing that lies on a route. The parent's own routing one
level down is E between the child edges its edges are made of.

*Proof.* Follow a route back from its exit. At the last crossing the
equation's first term fixes E. At each earlier crossing the second term
gives the value at the next one. Crossings on circuits are on no route and
take no part. The second statement is the definition of the parent's
border (`period.ts`). ∎

The seam runs are inside the equation, as the E on its right-hand side:
nothing is iterated.

**The finite check.** Name every map by its depth-d class. Fix a base
height hb, and suppose two things.

1. The classes form a deterministic machine above hb: each class has one
   row of moves, and one exact map at hb.
2. For every equation, the two sides unfold through the rows with the same
   moves at every depth, and their exact maps at hb agree, checked
   coinductively over pairs of sets of terms.

Then, by induction on height from hb, the equations hold at every height.
By Proposition 5, children that are the machine's unfoldings of a top tuple
give a parent that is again one. With the top tuple's period, that is (M)
and (Φ) for every level.

`checkClosure` in
[`machineClosure.ts`](../web/src/pages/foundations/machineClosure.ts) runs
the check (tests in `machineClosure.test.ts`).
[`no-monsters-closure.ts`](../web/circuit-classes/no-monsters-closure.ts)
does the rest:

- it builds the routing to level 9;
- it builds the exit maps of the level-8 and level-9 supertiles (one of each
  parity);
- it interns every map with its sub-maps
  ([`routeStore.ts`](../web/src/pages/foundations/routeStore.ts),
  [`exit-maps.ts`](../web/circuit-classes/exit-maps.ts)).

The parent's routing one level down came out as the very exit-map nodes, as
Proposition 5 says: 58 of 58 at level 7.

**Computed: the check does not pass, and why.** 140000001, depth d = 3,
base height hb = 7, routing to level 9:

| | |
|---|---|
| top tuple, level 9 against level 7 | 188 of 188 routings in the same class |
| classes with rows | 152; 2 classes with two different rows |
| classes reachable from the top tuple | 102, of which 4 have no row |
| classes with two different exact maps at hb | 90 |
| equations | 3,160 |
| pairs explored | 218 |
| move mismatches | 65 |
| exact-map mismatches | 66 |

So the classes of §4.3, about 98 from level 4, are deterministic and
periodic at the top. They are not the machine the routing is an unfolding
of. A class read to depth d does not fix the exact map at a given height.
For each height h and depth d, the table below shows the classes, the maps,
and how many maps share a class with a different map (routing and exit maps
of the level-8 and level-9 supertiles together):

| depth d | h = 5 | h = 6 | h = 7 | h = 8 |
|---|---|---|---|---|
| 1 | 88 / 437 (349) | 92 / 341 (249) | 172 / 287 (115) | 140 / 167 (27) |
| 3 | 350 / 437 (87) | 113 / 341 (228) | 197 / 287 (90) | 152 / 167 (15) |
| 4 | 437 / 437 | 289 / 341 (52) | 199 / 287 (88) | 154 / 167 (13) |
| 5 | 437 / 437 | 341 / 341 | 272 / 287 (15) | 154 / 167 (13) |
| 6 | 437 / 437 | 341 / 341 | 287 / 287 | 167 / 167 |

At every height the class fixes the map only once it reads down to level
2 or 1. Two maps with the same structure in every level above that still
differ in how their sub-pieces at the lowest levels connect.

This is not a contradiction with a finite machine. A machine can have two
states whose moves look alike at every depth and that differ only in what
they put out at the bottom. Such states are invisible to classes read from
above, and finitely many levels do not fix them: the smallest machine
consistent with a build is underdetermined. What the check shows is that
the classes of §4.3 are a projection of the machine, its skeleton. They
cannot stand in for it in a proof, and the hidden part sits exactly at the
bottom levels.

**120000001.** On the same run:

| | |
|---|---|
| exact-map mismatches | 27 |
| classes reachable from the top tuple without a row | 124 |
| top tuple, level 9 against level 7 | 0 of 184 routings in the same class |

The top tuple is not yet periodic by level 9. With the classes of §4.3
(`no-monsters-top.ts`, levels below 4 ignored), the top routings of levels
7 and 9 agree to depth 2 at most (100 of 184), levels 6 and 9 (a period of 3) to depth 1 or 2 for 53, and levels 7 and 8 to depth 1 for only 32.
140000001's agree to depth 3. This is the combination whose last family
appears at level 7 (§2) and where the crossing map φ of
[`HARMONIC_PROOF.md`](https://github.com/bohemian-miser/Spectre/blob/harmonic-proof/docs/HARMONIC_PROOF.md)
fails. Its routing is still settling at the top of the build.

**φ and the residual classes.**

- **What φ is.** φ is a map on the crossings of level-f edges. Its symbols
  are a level-f arc with its radius-6 patch, a bottom-local object.
- **What the residual classes are.** They are read from the top: one
  residual is everything the strands do between two pieces of a supertile's
  edges, a whole meander included.
- **Neither refines the other.** The classes forget the bottom, which the
  table above shows is where the routing's hidden state is. The symbols
  forget the top, which is where 120000001's meanders round a corner need a
  whole run as one unit.
- **What a finite description would be.** On this evidence, the product of
  the two: a residual class at the top, carrying a φ-like state for the
  bottom levels. The closure check of this section would run unchanged on
  such a product machine. Building the product, a skeleton class split by
  its bottom behaviour, is the next step. It is not done.

### 4.8 The paired machine

**The routing two levels up, map by map.**
[`no-monsters-shift.ts`](../web/circuit-classes/no-monsters-shift.ts)
walks every type's routing at level K beside the same routing at K + 2,
sub-map by sub-map along the same path of pieces. Computed for 140000001:

| | K = 6 against 8 | K = 7 against 9 |
|---|---|---|
| places where the two trees' moves part, by height of the lower map | 10 at 2, 49 at 3, 4 at 4 | 10 at 2, 49 at 3, 4 at 4 |
| maps at height ≥ 5 with more than one partner two levels up | 0 | 0 |

So from height 5 up, the map at a place fixes the map at the same place two
levels up. Where the two routings differ, they differ at the same heights
and in the same places of the lower tree for both K. This is the
harmonic's floor seen on the whole routing: B is A with every tile grown
into a level-2 supertile, except in the bottom levels.

**The machine.**
[`no-monsters-paired.ts`](../web/circuit-classes/no-monsters-paired.ts)
builds it:

- **States.** A state is a set of maps paired two levels apart, at
  heights ≥ 5 (union-find). It pairs a residual class with its bottom: the
  state's map at height 5 or 6 is its exact base. This pairing plays the
  part of φ, but on whole maps between pieces, so a meander along a seam or
  round a corner is one unit.
- **Pairs.** Pairs come from every type's routing (levels K and K + 2, for
  K = P − 2 to P) and from the exit maps (levels P − 1 and P against P + 1
  and P + 2).
- **The check.** `machineOf` and `checkClosure` run unchanged, with two
  refinements: a base at each parity, and a chain of two maps counted as a
  move only when its composition is not empty.

Computed, P = 7 (routing to level 9), base heights 5 and 6:

| | 140000001 | 100000001 | 110000001 | 120000001 |
|---|---|---|---|---|
| states | 974 | 1,126 | 979 | 512 |
| places where paired trees part, at heights ≥ 5 | 0 | 64 at 6 | 110 at 6, 60 at 7 | 35 at 6 |
| nondeterministic states | 0 | 88 | 208 | 46 |
| states with two exact bases | 0 | 0 | 10 | 11 |
| exit-map equations | 6,320 | 7,079 | 6,583 | 5,832 |
| move mismatches | 0 | 98 | 85 | 13 |
| exact-map mismatches | 0 | 63 | 134 | 37 |
| states reachable from the top tuple, repeating from depth | 3 (period 1) | 3 (period 2) | 4 (period 1) | 3 (period 1) |
| recurring states seen only at the base heights (5 or 6) | 24 (5 of them with no row) | 45 | 13 | 6 |

**140000001: the check passes on everything a level-9 routing shows.** The
machine is deterministic and every state has one base. All 6,320
equations hold through it, with no move mismatch and no exact-map
mismatch. The states reachable from the top repeat, and each recurring
state has a base.

What is not covered:

- **Five recurring states have only been seen at height 5.** They are the
  base and have no row of moves. For K ≥ 10 they sit above the base, where
  their moves are not known.
- **598 pairs of the coinduction meet a state without a row** for the same
  reason.
- **So this is not yet a proof.** It is a certificate with one gap, and the
  gap is closed by seeing those states one period higher, at height 7. That
  needs the routing to level 10 (exit maps of the level-10 supertiles).
  This is the one build that would decide 140000001.
- **The base cannot be moved down instead.** At base height 4 the transient
  bottom breaks it: 1 nondeterministic state and 50 exact-map mismatches.

**The other three.** Their routings two levels apart still part at heights
6 or 7, so their transient bottom reaches higher than 140000001's. That
fits floors of 3 (110000001, 120000001), or a last family at floor + 4
(100000001). With the base at 5 the machine is not deterministic. The
base would have to be at 7 or 8, and the routing to level 9 leaves too few
levels above that to pair anything. They need routing to level 11 or 12.

### 4.9 140000001 one, two and three levels higher

Run on a SaladCloud box from the branch as it stands, using CPU only (8
cores and 54 GB, then 16 cores and 32 GB after a pre-emption moved it).
The box was up for about 1 hour 30 minutes in all, including its 30-minute
linger, at $0.25 an hour. The results are copied to
`web/circuit-classes/data/no-monsters/box/`. Maps are paired two levels
apart at every level from the base up, routing and exit maps alike
(`no-monsters-paired.ts`). Every exit-map equation of every level from 6
up is checked.

| routing to level | equations | move or exact-map mismatches | nondeterministic states | states with two bases | recurring states without a row or base | states met in the check only at height 5 (no row) | time, memory |
|---|---|---|---|---|---|---|---|
| 10 | 7,900 | 0 | 0 | 0 | 0 | 132 | 11 s, 0.4 GB |
| 12 | 11,060 | 0 | 0 | 0 | 0 | 50 | 3 min, 3.5 GB |
| 13 | 12,640 | 0 | 0 | 0 | 0 | 26 | 6 min, 13.5 GB |

Routing two levels up stays a function from height 5 up at level 10, with
the trees parting only at heights 2 to 4, in the same 63 places as at
levels 8 and 9.

**What is left is exactly the newest maps at the base.** A state met in
the check with no row is a map that has only been seen at height 5. It is
new in the top two levels built, so nothing two levels higher exists yet
to pair it with. The count of distinct exact maps at height 5, under every
routing and exit map of a level-k supertile, is computed
(`no-monsters-bottom.ts`, to level 13):

| level k | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 |
|---|---|---|---|---|---|---|---|---|
| maps at height 5 | 122 | 180 | 305 | 381 | 403 | 425 | 431 | 433 |
| new at this level | 122 | 120 | 149 | 102 | 30 | 30 | 20 | 6 |

A finite machine with its base at height 5 has finitely many maps there,
so this count has to stop growing. It is slowing (30, 30, 20, 6), and it
has not stopped by level 13. Once it stops at some level k₀, every map at
height 5 has been seen two levels up as well. A run with routing to k₀ + 2
then has no state without a row, and the check of §4.7 is complete. That
would be a proof that every level of 140000001's routing is an unfolding of
the machine.

**Status.**

- **Computed.** On every level built (to 13), the paired machine is
  consistent: deterministic, one base per state, and every exit-map
  equation through it holds.
- **The gap.** The states met in the check without a row fall from 132 to
  50 to 26 with the routing to levels 10, 12 and 13. The new maps at
  height 5 fall to 6 at level 13.
- **Not proved.** That no new map appears at height 5 after level 13.
  Routing to level 14 needs about 4 times the memory of level 13 (13.5 GB),
  so about 55 GB, more than these boxes had.

---

## 5. Open

1. **The paired machine of §4.8 for 140000001, to the level where no
   new map appears at height 5** (§4.9: 6 new at level 13). Routing to 14
   needs about 55 GB. If the new maps stop by 14 or 15, the check is
   complete and closure is proved for 140000001. For 100000001, 110000001 and
   120000001 the same check needs the base at 7 or 8, so routing to 11 or
   12. With closure, (M) and (Φ) hold, §4.5 applies, and
   the family count and the last new level are computed rather than
   observed. The first candidates:
   - 140000001, whose top already repeats;
   - 000000000, whose distinct residuals alternate exactly (81, 102, 81,
     102 at levels 3 to 6) and whose harmonics are exact address shifts
     (`2026-12-05` note).
2. **The return-map recursion** of §4.5, turned from a sketch into a
   statement about the repository's harmonics. The machine's notion of
   "the same circuit p levels up" has to be shown to agree with the
   readings of §1 from the floor up, or the repository's definition
   replaced by the machine's.
3. **The floor.** That it does not rise with the level is part of the
   conjecture. Under §4.5 it would follow (the levels where a member and
   its predecessor differ stay a fixed distance from the bottom).
4. **Infinite strands.** Their share is lim tails(L) (Proposition 1). It is
   observed to be 0, and the certified lines take under 10⁻⁶ at level 10.
   That there are finitely many kinds of infinite strand would follow from
   the machine. It is not shown.
5. **The constants of Proposition 4**, which would turn "a late monster is
   large" into a number of tiles.
6. **120000001**, whose top tuple has not settled by level 9 (§4.7): a
   build to 11 or 12 would show whether it settles, and with what period.
7. **More levels** for the residual scan. Level 10 for one combination takes
   about 20 minutes and 2 GB here; level 12 needs about 16 times the memory
   (a CPU machine with 64 GB, no GPU).

---

## 6. Reproducing

```bash
cd web
node_modules/.bin/vite-node circuit-classes/no-monsters-table.ts -- 023468
NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/no-monsters-machine.ts -- 9 3 all
node_modules/.bin/vite-node circuit-classes/no-monsters-machine-summary.ts
NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/no-monsters-top.ts -- 140000001 7 2 4
NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/no-monsters-closure.ts -- 140000001 8 3 7
NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/no-monsters-exits.ts -- 140000001 7 3
npx vitest run src/pages/foundations/__tests__/machineClasses.test.ts src/pages/foundations/__tests__/machineClosure.test.ts
```

The table takes seconds, from the sweep's committed output. The scan at
level 9 takes about 45 s a combination (4 hours for all 320) and resumes
where it stopped.
