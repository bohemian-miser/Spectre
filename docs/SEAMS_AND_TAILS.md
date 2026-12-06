# Seams and tails: the strands that birth by level does not see

**Subject.** The hexagon substitution with rule `023468`, all 320
combinations. The Foundations sweep ([`FOUNDATIONS.md`](FOUNDATIONS.md))
sees a strand when it closes inside a finite supertile. Two kinds of strand
are never seen that way:

1. a finite circuit that crosses an **infinite seam**, a line on the outline
   of a supertile at every level, so that no finite supertile holds it;
2. an **infinite strand**, which never closes.

This document classifies the infinite seams, checks the circuits across
them in level-5 patches of every combination, and says what is known
about infinite strands.
Each statement is marked **proved** (a proof is written here or cited),
**computed** (an exact computation, with the script that does it), or
**observed** (a regularity of the computed levels, not
proved).

## The answer

| question | answer | status |
|---|---|---|
| Kinds of infinite wall | 3 | computed (finite graph), legal: proved |
| Kinds of infinite vertex star | 3 | computed, legal: proved |
| Seam configurations a tiling can have | none, one bi-infinite wall, or one star with three walls | proved, given the limit shape (§2.4) |
| Share of tilings with an infinite seam | 0 | proved |
| Straddling circuits outside the born words | none | proved (§3.1); checked in all 320 combinations (§3.3) |
| Straddling circuits outside the sweep's families | none outside a family; 96 of the 1,870 straddling words (92 combinations) are words the sweep merges into another word's place | computed (§3.3, §3.4) |
| Share of chords on infinite strands | lim tails(L), at most tails(10) = 0.024 to 0.762 | proved (bound), computed (numbers) |
| That share is 0 | not proved for any combination | open |
| Infinite strands exist at all | not proved for any combination | open |
| Infinite strands along seams and on repeating ancestries | share 0 | proved |
| Strands kept open near each star, levels 2 to 8 | Gamma-Pi-Xi: 1 or 2 strands in all 320 combinations; Phi³: in 13; Psi³: in none | computed |

Code: [`src/pages/seams/`](../web/src/pages/seams/) (`seamKinds.ts`,
`seamPatches.ts`, `straddle.ts`; tests in `__tests__/seams.test.ts`).
Scripts: [`seam-kinds.ts`](../web/circuit-classes/seam-kinds.ts),
[`seam-straddlers.ts`](../web/circuit-classes/seam-straddlers.ts),
[`seams-summary.py`](../web/circuit-classes/seams-summary.py). Data:
`web/circuit-classes/data/seams/` and, for a catalogue page,
[`seams-tails.json`](../web/public/data/foundations/hex-023468/seams-tails.json).

---

## 1. Definitions

The tables are those of [`core/transducer.ts`](../web/src/core/transducer.ts):
`childType`, `edgeParts` (the child edges each parent edge is made of, in
order) and `gluedPairs` (the child edges glued inside a parent). Every
supertile is combinatorially a hexagon: six edges, each with a class, and
an edge of class +c is glued whole to one of class −c.

- **Ancestry** of a tile: its type, the slot and type of its parent, the
  parent's slot and type, and so on up. Each level up is a **link**.
- **Pair** (`core/seam.ts`): edge j of a level-n supertile of type T glued
  to edge jj of one of type U. One level up, with a near link for T, the
  pair either **meets** (both supertiles are children of the near parent)
  or becomes a pair one level up with a far link for U (`growPair`).
- **Infinite wall**: an infinite sequence of pairs, each grown from the
  last without meeting. In a tiling, a wall is a curve that lies on the
  outline of a supertile of every level on both sides.
- **Corner** c of a supertile: where its edge c − 1 ends and edge c starts.
  A link **keeps** the corner when the child's corner is a corner of the
  parent (`cornerUp`).
- **Infinite vertex star**: three supertiles round a point, each at a
  corner, each glued to the next along an edge at that corner, such that at
  every level up each corner is kept and each pair grows consistently
  (`starUp`).
- **Straddling circuit**: a closed strand that runs through supertiles on
  both sides of an infinite wall, so that no finite supertile holds it.
- **Tail** at level L: an arc of a level-L supertile's table. tails(L) is
  the share of chords on tails at level L, each type weighted by its
  frequency (the account of [`FOUNDATIONS.md`](FOUNDATIONS.md) §4).

---

## 2. Infinite seams

### 2.1 Walls

**Computed** (`wallGraph`). Of the 264 pairs of edges with opposite classes,
27 lie on some infinite wall: they are the largest set in which every pair
has a step to another pair of the set. A wall is an infinite path in this
graph. A path in a finite graph ends in a strongly connected component
with a cycle and stays there, so the kinds of wall are the components with
a cycle. There are four. Two of them are the same wall seen from opposite
sides, which leaves three kinds of wall:

| wall | pairs (near side first) | period |
|---|---|---|
| A | Gamma.5 \| Xi.3 and Gamma.0 \| Pi.3, alternating | 2 |
| B | Xi.2 \| Pi.4 and its flip, alternating | 2 |
| C | 13 pairs: Psi.2\|Psi.1, Psi.4\|Psi.4, Psi.3\|Sigma.2, Psi.4\|Phi.4, Psi.3\|Delta.2, Psi.2\|Pi.1, Phi.3\|Phi.2 and their flips | 55 steps inside, cycles of many lengths |

The other 8 pairs on walls (Delta.2\|Phi.3, Xi.4\|Phi.4, Pi.2\|Pi.1,
Phi.2\|Xi.1 and their flips) each have one step, into A or B, and wall C
has steps out to them: a wall can run along C for any number of levels
and then settle in A or B. A and B have one way on at each level. C has
97 steps from its 13 pairs, 55 of them staying inside, so different
sequences of links give different walls of kind C, uncountably many.

**Proved: the walls are legal.** Each of the 27 pairs also meets along
some other sequence of links (`meetingOf`, tested): two tiles glued like
that occur inside a finite supertile. A level-n wall pair is the n-fold
inflation of the same pair of tiles, so it occurs inside a finite supertile
too.

### 2.2 Corners and stars

**Computed** (`cornerGraph`, `starGraph`). Only five corners can be kept at
every level: Gamma 0, Pi 4, Xi 3, Phi 3 and Psi 2. Of the 334 stars of
three supertiles at a level, six are kept at every level, in three
components, each a star listed in its two orientations (each level mirrors
the last):

| star | supertiles round the point | walls between them |
|---|---|---|
| Gamma-Pi-Xi | Gamma at corner 0, Pi at 4, Xi at 3 | A, B, A |
| Phi³ | three Phis at corner 3 | C (Phi.3 \| Phi.2) three times |
| Psi³ | three Psis at corner 2 | C (Psi.2 \| Psi.1) three times |

**Proved: the stars are legal.** Each occurs among the tiles of a level-4
supertile, found by walking from a tile across its two corner edges with
the transducer (`starsAtLevel0`, tested), so each is the inflation of a
legal star of tiles.

### 2.3 Measure zero

**Proposition 1 (proved).** The tilings with an infinite seam have measure
zero for the frequency measure.

*Proof.* If the supertiles S_n of the tile at the origin do not cover the
plane, some point z lies outside every S_n, at distance d from the origin,
so the origin is within d of the outline of every S_n. The share of tiles
of a level-n supertile within distance d of its outline is at most
c(d) · (outline edges) / (tiles). The outline edges obey the linear map
`edgeParts` on (type, edge) counts, whose characteristic polynomial is
x⁴⁵ (x − 1)³ (x + 1)⁴ (x² − 4x − 1) (computed exactly), so they grow like
(2 + √5)ⁿ. The tiles grow like (4 + √15)ⁿ. The share goes to 0 for each d,
and the union over d of a countable family of null events is null. ∎

The same argument corrects one step of
[`NO_MONSTERS.md`](NO_MONSTERS.md) Proposition 1 (on branch `no-monsters`).
The intersection of the events "on a tail at level L" is "on an infinite
strand" only when the origin's supertiles cover the plane. On a tiling
with a seam, a finite circuit across the seam is on a tail at every level.
That happens on a null set, so the proposition stands as stated almost
everywhere.

### 2.4 Which seam configurations a tiling can have

**Proposition 2 (proved, given the limit shape).** In a tiling with an
infinite seam, the plane is either two infinite supertiles glued along one
bi-infinite wall, or three glued round one infinite vertex star, along
three walls that are rays from the star's point.

*Argument.* Let U be the union of a tile's supertiles S_n. The part of the
outline of S_n that stays on the outline of every S_m (m > n) is a union of
its edges, and kept edges are rays or lines of the walls. Two kept edges of
S_n that share no corner are about diam(S_m) apart within S_m as m grows,
because the outlines converge to the limit shape
([`LIMIT_SHAPE.md`](LIMIT_SHAPE.md)), whose non-adjacent sides are disjoint.
That cannot happen for edges at a fixed distance in the plane. So U keeps
either one edge or two edges at one kept corner, and at most one corner,
because two kept corners would be a fixed distance apart while the edge
between them grows. Every vertex of the tiling by supertiles of a level has
three supertiles round it, so a kept corner is a star. ∎

The step "non-adjacent sides of the limit shape are disjoint" is read from
the limit shape's outline, computed to level 7, and is not proved here.

---

## 3. Circuits across seams

### 3.1 They are copies of born circuits

**Proposition 3 (proved;** [`NO_MONSTERS.md`](NO_MONSTERS.md) §3.3, checked
here). A finite circuit of any tiling in the hull, including one that
crosses an infinite seam, has the tile word of a circuit that closes inside
some finite supertile.

*Proof.* A finite patch of a tiling in the hull occurs inside some finite
supertile. A strand is decided tile by tile by the pairing, so a circuit
in a patch is a circuit with the same word in every copy of the patch. ∎

The argument holds. For the tilings of §2 it is also direct: a level-n
star or wall pair is the n-fold inflation of a configuration of tiles that
occurs inside a level-k supertile (k = 4 for the stars, 1 to 3 for the wall
pairs, `meetingOf`), so a circuit inside the level-n patch is a circuit
inside a level-(n + k) supertile.

So a straddling circuit adds no circuit that a complete census of born
circuits would miss, and its share is 0 (Proposition 1). It does not
follow that it lies in a family of the sweep's table. That needs the
census to be complete, which is the question of
[`NO_MONSTERS.md`](NO_MONSTERS.md), and §3.4 shows the census merges some
words.

### 3.2 The check

**Computed** (`seam-straddlers.ts`). For each combination:

- the level-5 patch of each star (three supertiles) and of each of the 10
  wall pairs on a cycle of walls (two supertiles) is walked arc by arc
  through the level-5 tables (`walkPatch`). Glued edges meet crossing for
  crossing in reverse order, as a parent's children do. The test welds a
  parent's eight children by `gluedPairs` and gets exactly the circuits
  born in the parent;
- each closed walk through two or more supertiles is a straddling circuit,
  and its tile word is read as the sweep reads a born circuit (`walkKey`,
  the `wordKey` of `foundations.ts`);
- the word is looked up among every word born inside single supertiles up
  to level 8, from a build keyed by word (§3.4), and named through the
  Foundations sweep's classification at level 9: the place it first closes
  in, the sweep's circuit for that place, and the foundational circuit at
  the root of its chain.

### 3.3 Results

**Computed**, all 320 combinations, patches at level 5, words to level 8:

- 1,870 distinct straddling words, summed over combinations, 2 to 8 per
  patch;
- every one is born inside a single supertile by level 8: there is no
  straddling word outside the born words;
- every one closes in a place the sweep classified, so the sweep counts
  every one in a family of its table (a merged word, §3.4, in the family
  of the word its place is read as). 35 combinations meet 2 families along
  their seams, 158 meet 3, 43 meet 4, 78 meet 5 and 6 meet 6 (671 chains and
  471 nuggets in all);
- the largest is the 21,705-tile harmonic of the 447 in 140000001 (Psi³
  star), born at level 8.

The circuits along seams are the small, early ones and the seam chains. In
140000001 they are the 57 and the 447 and their harmonics (3,090, 21,705);
in 100000001 the 57 and the 60 and theirs. The families met most often are
the 6-tile nugget born at level 3 (126 combinations), the 6-tile chain at 4
(80), the 12-tile nugget at 4 (56) and the 66- and 84-tile chains at 4 (42
each).

No straddling circuit is a monster: none is outside the born words, and
none is outside the families of the sweep, with the proviso of §3.4 that
96 of them are words the sweep does not list on their own.

### 3.4 The sweep merges words that close in one place

The sweep's build (`buildShapes` in `foundations.ts`) keeps one walk per
supertile type and **place**, keyed by level, length, family and cycle of
child slots (`bornKey`), and counts the copies under that key. Two
different words that close in one place are one walk in that build: the
second word is never read, and its copies count towards the first. The
sweep then names each place by one copy's word.

**Computed.** In 000000001 the 15-tile word `15:zb7t8m:1npnevp`, three
times round a period of five tiles, first closes at level 4, in Gamma
places 01, 14 and others that also hold the 15-tile circuit born at level
3. It is no circuit of the sweep: its copies are counted under the other
word. Every star and wall patch of 000000001 has it as a straddling
circuit. A build that keys each walk by place and word (`seam-straddlers.ts`,
walks up to 200,000 tiles) finds it, and finds every straddling word born
by level 8.

**Computed**, all 320 combinations, words to level 8 (walks up to 200,000
tiles):

| born words the sweep merges into another word's place | combinations |
|---|---|
| 0 | 196 |
| 1 | 91 |
| 2 | 28 |
| 3 | 5 |

The merged words are small and early: 6 tiles at level 4 (80
combinations), 3 tiles at level 1 (36), 6 at 1 (18), 15 at 4 (10), 12 at 3
(10), and 8 more of 42 to 114 tiles at levels 4 and 5. Of the 1,870
straddling words, 96 (in 92 combinations) are merged words: the 6-tile
word at level 4 in 80 combinations, the 15-tile word at level 4 in 10, and
6 of 60 to 114 tiles at level 5. Each is listed per combination in
`seams-tails.json` (`merged`, with the sweep circuit it is read as).

The family table of [`NO_MONSTERS.md`](NO_MONSTERS.md) counts places'
names, so it can under-count distinct circuits where words are merged. A
merged word has the same length, level and slots as the word it is merged
with, and its copies are already in the account, so the shares do not
change. What changes is the count of circuits and which ones are
foundational.

---

## 4. Infinite strands

### 4.1 Their share

**Proposition 4 (proved;** [`NO_MONSTERS.md`](NO_MONSTERS.md) Proposition 1,
with §2.3 above). The share of chords on infinite strands equals
lim tails(L) and is at most tails(L) for every L.

**Computed** (exact integers, the Foundations sweep at level 10). tails(10)
is 0.024 to 0.762:

| combination | tails(9) | tails(10) | tails(10)/tails(9) |
|---|---|---|---|
| 100000001 | 0.795 | 0.762 | 0.959 |
| 101000001 | 0.771 | 0.739 | 0.958 |
| 020001001 | 0.699 | 0.654 | 0.936 |
| 011001100 | 0.695 | 0.650 | 0.936 |
| 111000100 | 0.694 | 0.650 | 0.936 |
| 111001101 | 0.694 | 0.650 | 0.936 |
| 140000001 | 0.564 | 0.508 | 0.900 |
| 110000101 | 0.533 | 0.499 | 0.935 |
| 141000001 | 0.548 | 0.494 | 0.900 |
| 111000101 | 0.510 | 0.477 | 0.935 |
| lowest: 000100101 and others | | 0.024 | 0.602 |

Every combination's numbers are in `seams-tails.json` (`tails`).

So the exact statement is: in 100000001 at most 76.2% of the chords are on
infinite strands. That bound is not small, and a smaller one needs levels
above 10 or a proof.

**Observed.** tails(L + 1)/tails(L) settles by level 10, at 0.60 to 0.96.
If it stays below 1, the share is 0. Nothing proves that it does.

### 4.2 Kinds whose share is 0

**Proposition 5 (proved).** Strands of a tiling with an infinite seam, and
strands whose tiles have an eventually periodic ancestry, take a share 0
of the chords.

*Proof.* The first set of tilings is null (Proposition 1). For the second,
the ancestry of the origin is a Markov chain on (type, link) with the
placement weights of `fates/placements.ts`. Theta and Lambda have one
placement each (slot 3 of a Gamma, slot 6 of a Sigma), every other type
several, so every cycle of links passes through a link of weight w < 1,
and the cycle repeats k times with probability at most w^k → 0. There are
countably many cycles and starting levels. ∎

This covers the **certified lines** of [`TAIL_FATES.md`](TAIL_FATES.md):
strands along a repeating ancestry, found in 10 of the 17 combinations run
there, with shares 1.5 × 10⁻⁸ to 5.5 × 10⁻⁷ at the top level built. Those
shares are what one level's copies along the cycle carry. In the limit
they are 0.

A certified line is not proved infinite. Its certificate checks that both
ends move one turn further out along the same pattern for three turns, and
[`TAIL_FATES.md`](TAIL_FATES.md) gives a case (110000001) where two turns
held and the third failed.

### 4.3 Strands near the stars

**Computed** (`seam-straddlers.ts`, `near`). A star is a fixed point of
the substitution (each level's star contains the last at its point), so
the first 12 crossings of each wall, counted from the star's point, are
the same crossings at every level. For each level n from 2 to 8, the
strands through them are walked in the level-n star patch, and those that
leave the patch are still open at n.

| star | combinations with a strand through the first 12 wall crossings still open at level 8 | growth of the longest a level (square root of two levels) |
|---|---|---|
| Gamma-Pi-Xi | 320 (one strand in 307, two in 13) | 4.45 to 7.44, median 4.47 |
| Phi³ | 13 (three strands in 11, six in 2) | 6.90 to 7.43, median 7.27 |
| Psi³ | 0 (all close by level 5) | |

In the Gamma-Pi-Xi star the longest such strand alternates between growing
by about 1.33 and about 15 a level (000000000: 39, 325, 433, 6,427, 8,569,
128,161, 170,881 tiles at levels 2 to 8), about 4.47 a level over two
levels. That is near the walls' own growth, 2 + √5 = 4.24, and far below
the tiles' 7.87. It looks like a strand running along walls A and B.

The 13 combinations with two such strands are exactly the 13 whose tails
shrink slowest (tails(10)/tails(9) from 0.90 to 0.96: 100000001, 101000001,
020001001, 011001100, 110000001, 110000101, 111000001, 111000100,
111000101, 111001100, 111001101, 140000001, 141000001). There the second
strand grows by 6.46 (110000001, 111000001), 7.07 (140000001, 141000001)
or 7.43 to 7.44 a level, the growth of their chains: the seam chains still
growing along the walls. The same 13 are the ones with open strands at the
Phi³ star. The combinations where tails go slowly are the ones where a
strand near a star stays open and grows like a chain.

A strand open at every level is an infinite strand of the star's tiling.
Open at level 8 is all that is computed. So every combination has a strand
through the first crossings of the Gamma-Pi-Xi star that no level up to 8
closes, a candidate infinite strand of that star's tiling in every
combination. Its share is 0 whatever it is (Proposition 5).

### 4.4 What is not proved

- **That the share is 0, for any combination.** Proposition 4 reduces it
  to lim tails(L) = 0. The exact data stop at level 10, the decay is
  geometric only as far as the build reads, and a bound from finite data
  cannot reach 0. A proof needs the routing at every level, which is the
  finite-state machine of [`NO_MONSTERS.md`](NO_MONSTERS.md) §4. With that
  machine, tails(t, L) would satisfy a linear recurrence whose dominant
  root, against 4 + √15, decides the limit.
- **That infinite strands exist, for any combination.** If circuits of
  every length occur, compactness of the hull gives a tiling whose origin
  strand is longer than any bound in both directions, so infinite. That
  circuits of every length occur is the chain going on for ever, observed
  to level 9 in every combination (to 12 in 140000001, to 15 in 110000001
  and 111000001 on the GPU), not proved. No
  certificate here or in [`TAIL_FATES.md`](TAIL_FATES.md) is a proof.
- **That there are finitely many kinds of infinite strand.** It would
  follow from the machine of [`NO_MONSTERS.md`](NO_MONSTERS.md) §4.5.

Whatever the infinite strands of a combination are, their share is the
limit above. Strands along seams and along repeating ancestries contribute
nothing to it. A positive share would need infinite strands through
almost every ancestry, and none is known.

---

## 5. What is proved, computed and open

Proved:

- The tilings with an infinite seam have measure 0 (§2.3).
- The walls and stars found are legal (§2.1, §2.2).
- A straddling circuit has the word of a born circuit (§3.1).
- The share on infinite strands is lim tails(L) ≤ tails(L) (§4.1).
- Strands along seams or along repeating ancestries take share 0 (§4.2).

Proved, given that non-adjacent sides of the limit shape are disjoint:

- A tiling has no seam, one bi-infinite wall, or one star with three walls
  (§2.4).

Computed:

- 3 kinds of wall, 5 kept corners, 3 kinds of star (§2).
- The straddling circuits of the level-5 star and wall patches of all 320
  combinations, all born by level 8, named by place, sweep circuit and
  family (§3.3).
- The words the sweep merges (§3.4).
- tails(10), and the star strands open to level 8 (§4).

Open:

1. lim tails(L) = 0 for any combination (§4.4).
2. Existence of infinite strands in any combination (§4.4).
3. Finitely many kinds of infinite strand.
4. Disjointness of non-adjacent sides of the limit shape, for §2.4.
5. The family table with words, not places, as circuits (§3.4): the sweep
   rerun with a build keyed by word, at least for walks of moderate length.

---

## 6. Reproducing

```bash
cd web
node_modules/.bin/vite-node circuit-classes/seam-kinds.ts -- circuit-classes/data/seams/kinds-023468.json
NODE_OPTIONS=--max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/seam-straddlers.ts -- 023468 5 8 all
python3 circuit-classes/seams-summary.py 023468
npx vitest run src/pages/seams
```

`seam-kinds.ts` takes a second. `seam-straddlers.ts` takes 8 to 30 s a
combination (a build to level 8 keyed by word, 13 patches and the star
patches at levels 2 to 8), and resumes where it stopped.
