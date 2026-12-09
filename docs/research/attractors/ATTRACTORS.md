# Attractors: the cycles the reduced metatiles fall into

Page: [`attractors.html`](https://bohemian-miser.github.io/Spectre/attractors.html);
every circuit class drawn: [`circuits-gallery.html`](https://bohemian-miser.github.io/Spectre/circuits-gallery.html)
([`circuits-gallery.ts`](../../../web/circuit-classes/circuits-gallery.ts)).
Scripts: [`attractor-sweep.ts`](../../../web/circuit-classes/attractor-sweep.ts)
(per combination; rule 01234568 runs on Actions, `.github/workflows/attractor-sweep.yml`),
[`attractor-index.ts`](../../../web/circuit-classes/attractor-index.ts) and
[`attractor-inventory.ts`](../../../web/circuit-classes/attractor-inventory.ts).
Data: `web/public/data/attractors/` (`index.json`, `inventory.json`, and
`01234568/<d0><d1>.bin.gz`, 4 bytes a combination: attractor, L0, phase).

## Claim

The reduced levels (depoked, whole corner circles taken off; FORMAL.md §1)
of every one of the 1,953,569 combinations of the seven hexagon rules
repeat by level 7, and they fall into exactly **13 distinct cycles**.

A cycle is keyed by every type's `perEdge` and `mate`, exactly what
`sameState` compares, with the period-2 cycles keyed by their states in a
fixed rotation and the phase (which state the combination has at even
levels) kept separately (`src/lib/hierarchy/attractor.ts`). Keys are
compared across rules: `step` and the reduction read neither the rule nor
the combination, and the nine metatile types are the same for every rule,
so one state has one future whichever rule reached it. Every shard's
states were re-hashed and compared key for key in the gather; no two keys
share a hash.

| # | p | crossings | 15 | 128 | 258 | 01346 | 03456 | 023468 | 01234568 | circuit classes | lines | growth per level |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 (A) | 2 | 20 ↔ 34 | | | | 4 | 11 | 229 | 1,193,000 | 24 | 27 | √(10+3√11) ≈ 4.4665 |
| 1 (B) | 2 | 48 ↔ 28 | | | | 3 | 5 | 78 | 669,064 | 32 | 38 | √(10+3√11) |
| 2 | 2 | 50 ↔ 54 | | | | 1 | | 6 | 52,664 | 6 | 52 | √(28+√753) ≈ 7.4459 |
| 3 | 2 | 60 ↔ 52 | | | | | | 4 | 17,961 | 6 | 56 | √(28+√753) |
| 4 | 1 | 58 | | | | | | | 12,860 | 4 | 29 | root of x³−8x²+7x−3 ≈ 7.0699 |
| 5 | 2 | 64 ↔ 96 | | | | | | 1 | 4,712 | 6 | 80 | √(28+√753) |
| 6 | 2 | 64 ↔ 80 | | | | | | 2 | 1,699 | 8 | 72 | 7.0699 (x³−50x²+x−9 per period) |
| 7 | 2 | 114 ↔ 106 | | | | | | | 987 | 19 | 110 | √(28+√753) |
| 8 | 1 | 104 | | | | | | | 178 | 4 | 52 | 7.0699 |
| 9 | 1 | 0 | 4 | 21 | 53 | | | | | 0 | 0 | none |
| 10 | 2 | 28 ↔ 28 | | 6 | 6 | | | | | 0 | 28 | lines only: 4+√15 |
| 11 | 1 | 28 | | 4 | 4 | | | | | 8 | 14 | root of x³−3x²−15x−1 ≈ 5.6745 |
| 12 | 2 | 46 ↔ 36 | | 1 | 1 | | | | | 24 | 41 | 3+2√2 |

Per rule: 15 has 1 attractor, 128 and 258 have 4, 01346 3, 03456 2,
023468 6, 01234568 9. The rules split in two: those with edge class 0
(01346, 03456, 023468, 01234568) reach only #0 to #8, those without it
(15, 128, 258) only #9 to #12. A and B together take 95.3 % of all
combinations (1,862,394).

No two attractors have the same period and crossings per state, and a
symmetry of the hexagon keeps both, so identifying states up to symmetry
would give the same 13.

## A and B are single exact states across rules

Attractor A (crossings 20 ↔ 34) is one pair of states, the same pairing in
every type, in 01346, 03456, 023468 and 01234568; so is B (28 ↔ 48). The
crude fingerprint by level summaries got the counts wrong (A: 229 of 320 in
023468, not 137), because a combination reaches the cycle at L0 from 0 to 7
and the transient levels were read as part of the tail.

The "fixed point at 28 crossings" of 128 and 258 is two attractors: #11 is
a true fixed point (4 combinations each), and #10 (6 each) is a period-2
cycle of two different pairings with identical crossings on every edge,
which the level summaries cannot tell apart.

## Circuit inventory

Per attractor, over one period: the circuit classes of the catalogue
(`catalogue.ts`; one class per circuit closing at levels L0 + 1 + r + jp)
and the fate of every line of the cycle's states (`fates.ts`). Both depend
on the cycle's states only; each was computed from the first combination of
every rule that reaches the attractor, and every representative gave the
same classes (step, kind, type, edge or corner configuration) and the same
fates. Every representative's counts were checked against the levels built
(`verify`).

- **141 circuit classes** in all. A has 24: 22 corner circles closing from
  state 0 to state 1, in two tile-count sequences of 11 classes each, then
  one circuit closed by joins in Gamma and one corner circle round
  Gamma.2 Sigma.5 Delta.5 from state 1 to state 0. B has 32.
- Every attractor but #9 has infinite strands (a line that closes on no
  chain, or a growing cycle without hops); #9 is the empty state, where
  every strand closes. #10 has no circuits at all: all 28 lines close on no
  chain.
- Tile counts of a class depend on the transient (the counts in
  03456·000000000 and 023468·000000000, both in A, differ); the growth per
  period does not: it is the dominant root of the period map, the same for
  every combination in the attractor. A and B share x² − 20x + 1 per period;
  #2, #3, #5 and #7 share x² − 56x + 31; #4, #6 and #8 share the cubic
  x³ − 8x² + 7x − 3 per level.

## Harmonics

The harmonic of HARMONICS.md, "the same circuit two levels up", is a circuit
class of a period-2 attractor read one period apart. In 023468·000100000
(attractor A, L0 = 1) the catalogue gives exactly the walker's sizes: 9 and
18 close at level 1 (the transient), and the classes from level 2 on are
15 → 276 → 5523, 66 → 1272 → 25356, 162 → 3258 → 65016 and
441 → 8784 → 175221. The 441 and 8784 triangles of HARMONICS.md are one
class, and so are 162 and 3258. Every attractor reached by 023468 has
period 2, which is why its harmonics come two levels apart.

The strong harmonics of `strong-harmonics/023468.json` do not all live in A
or B: 000000000 and 120000001 are in A (#0), 100000001 and 110000001 (and
111000001, the other above-the-build combination) in #3, 140000001 in #6.

Family kinds of 023468 (`families/hex-023468-kinds.json`): of 1,038 kinds,
1,032 occur in the combinations of one attractor only. The 6 shared across
attractors are small (median 9 tiles; the others' median is 660). The
attractor fixes the circuits closing in the repeating levels (4 distinct
count sequences for A and B, 2 for #2, #3, #5); a combination's other
families come from its transient levels.

## Reproducing

```
cd web
node --max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/attractor-sweep.ts -- 023468   # each small rule
gh workflow run attractor-sweep.yml                                                                        # rule 01234568, about 3 ms a combination
# download the artifacts into circuit-classes/data/attractors/, then
node node_modules/.bin/vite-node circuit-classes/attractor-index.ts
node node_modules/.bin/vite-node circuit-classes/attractor-inventory.ts
```
