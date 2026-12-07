# Repeating metatiles: independent check

Checked against `origin/main` at 2d18663 and the live page on 2026-12-07.

## What was checked

All 32 rows of rule 128 (every combination of rule 128 on the page): 6 settle at 3, 17 at 4 and 9 at 5 under Same. This includes 010100000 (the infinite line), 011100000, 000000000 and 000000001. Also checked: three combinations of 023468 (000000000, 041001100 and 141101101).

Scripts (in `web/sanity/`):

- `pairings.ts` prints each type's pairings at levels 0 to 8, read from `run()` + `edgePairs()`. It checks them three ways:
  - a walk through the actual tiles of `buildSystem('hex', L)`, with tiles glued by shared edge midpoints, chords taken from the level-0 pairing, and border crossings numbered by `crossingsOn`. This walk does not use `compose`. Run to level 4.
  - the Unfolder walk (`supertileStrands`). Each strand's first and last tile edges must be the border tiles of its two ends. Run to level 5.
  - `Unfolder.childPasses`. The far end must equal `mate`. Run to level 8.
- `derive.py` takes those pairings and works out p, the start of the period, Entry and Back to tile, under two relations:
  - **hand**: same pairings and same level parity. This is the page's Same.
  - **pairings**: same pairings, with parity ignored.
- `live.mjs` loads the live page under both toggles. It reads every cell of the 32 rows, and the `data-pairs`, `data-level` and outline of every thumbnail.

A level's pairing key is crossings per edge plus the sorted list of `edge.crossing-edge.crossing` pairs. Example: Gamma at level 1 of the line is `112411:0.0-3.1 1.0-2.0 2.1-3.0 3.2-3.3 4.0-5.0`.

## Results

- **Strands.** `edgePairs` agrees with the geometric walk, the Unfolder walk and `childPasses` for all 32 rows, all nine types and every level tested. There are no disagreements.
- **Stored data.** The levels stored in `repeating.json` are 1,755 type-level metatiles, and all 1,755 equal the recomputed pairings.
- **Live page.** Under both toggles, every p, Settled at, Checked to, Entry and Back cell equals the JSON. Every thumbnail shows the right pairings for its level (L0, then s to s+p−1). Odd levels are drawn with the outline flipped. There were no console errors.
- **Same against the page's own definitions.** For all 32 rows, the page's p, s, Entry and Back equal what `derive.py` gets from the hand relation.
- **Up to reflection against pairings only.** For all 32 rows, the page's Up to reflection p, s, Entry and Back equal what `derive.py` gets from pairings only.
- **023468.** None of the three combinations repeats under either relation by level 7, where `run` stops at its crossing cap. Crossings grow every level: Gamma has 4, 10 and 22 crossings at levels 0 to 2, and the page's JSON gives about 7.5e18 at level 30. A period needs equal crossing counts, so these combinations cannot repeat.

So the data and the rendering are faithful to the code. The page still misleads, for the four reasons below. Each one changes what a reader who checks by hand will see.

## 1. "Settled at" is p levels later than the start of the period

`find` reports s as the first level that matches the one p levels **down**. Entry reports the first level that matches the one p levels **up**. So the period actually begins at n = s − p, and the largest Entry is always s − p, never s.

000000001 under Same shows p = 2, Settled at 5 and Entry `3 2 2 2 1 1 2 1 0` (Gamma first). Gamma's pairings by level, with each distinct key given a letter:

```
Gamma  L0 A  L1 B  L2 C  L3 D  L4 D  L5 D ...   (D = 112411:0.0-5.0 1.0-2.0 2.1-3.0 3.1-3.2 3.3-4.0)
```

Gamma is periodic from level 3, and every other type is periodic by level 3 too. The page says "settled at 5", and with hand ignored it settles at 3 with p = 1.

Entry is correct as defined: it is the start of each type's periodic part. "Settled at" is the column that is off, by p.

## 2. "Back to tile" points at levels that are not drawn

`settled` searches levels max(1, s−p) to s−1 for Back. The thumbnails show levels s to s+p−1. So every Back number names a level that is not on the screen. The thumbnails do contain the same metatile, p levels later.

- 000000000 under Same: Back is Xi 2, Pi 2, Psi 2, but the thumbnails show L3 and L4. Under Up to reflection: Back is 1, but the thumbnails show L2.
- 000000001 under Same: Back is Psi 4, but the thumbnails show L5 and L6. Psi's pairing is `100001:0.0-5.0` at every level from 0 to 8.

The window also starts at level 1 at the lowest. A type whose level-0 tile is already in the cycle (Entry 0, as for Psi in every row) gets Back ≥ 1 instead of 0.

## 3. Same requires the hand to match, so every odd period doubles

Hand is `handAt(L)` = (−1)^L. It is the mirroring that the substitution applies at every level, and it is the same for every combination and every type. Requiring it adds nothing about the combination. It only rules out odd periods.

| | Same (hand) | pairings only |
|---|---|---|
| rows with p = 1 | 0 | 25 |
| rows with p = 2 | 32 | 7 |

000000000 is the plainest case. From level 1 on, every type has the same pairing key at every level (Gamma, Delta, Theta, Lambda, Sigma and Phi: `ABBBBBBBB`; Xi, Pi and Psi: `AAAAAAAAA`). Yet the page reports p = 2 and settled at 3.

The 7 rows with pairings period 2 really alternate, for example the line 010100000 (Gamma: `ABCBCBCBC`). These are 000010000, 000100000, 001010000, 001100000, 010010000, 010100000 and 011100000.

The edge labels j are the same at every level (`edgeNumber`), and crossings are numbered in border order. So equal pairings mean equal metatiles up to that same per-level mirror. Pairings only is therefore the comparison that says something about the combination.

The thumbnails take hand into account: odd levels are drawn with flipped corners (`cornersAt`). Under pairings only, the two thumbnails of a p = 1 row would look like mirror images of each other even though they are the same metatile.

## 4. "Up to reflection" is marked not proved, but it is

For all 32 rows, Up to reflection gives the same answer as pairings only. In each of these rows the whole border set at level n equals the one at level n+p. That is exactly the proof given for Same: `step` is a function of the borders alone. So "no: holds to level N" understates it.

The relation also allows any of the six reflections, while only the per-level mirror is needed. On rule 128 this makes no difference, but on another rule it could match metatiles whose edge labels differ.

## Smaller points

- **Combo digits and column order.** Digits of the combination are in `leafOrder('hex')` order: Delta, Theta, Lambda, Xi, Pi, Sigma, Phi, Psi, Gamma. The Entry and Back strips and the thumbnails are in `HEX_TYPES` order: Gamma, Delta, …, Psi. In 000000001 the trailing 1 is Gamma's option, and Gamma is the first column.
- **Checked to.** This is the depth of the sweep (at least 10, and at least s + 3p). It says nothing once a row is proved.
- **Key wording.** "first level from which its metatile matches the one p levels up" (Entry) and "matches the one at L − p" (Settled at) use opposite directions in adjacent lines of the key.

## Recommended fixes

1. Report the start of the period as n = s − p (the lowest level whose borders equal level n + p's, which is `findPeriod` in `period.ts`). Label it "Periodic from", draw the thumbnails for n to n+p−1, and make the key say "every level from n matches the one p levels up". Then max(Entry) = n.
2. Search Back in the levels drawn: per type, the first L in [n, n+p) that matches level 0, and 0 when the type's Entry is 0 and its level-0 tile is in the cycle. Alternatively keep [n, n+p) and draw exactly those levels, as in fix 1.
3. Make pairings only (same crossings per edge and same pairs, hand ignored) the main comparison and drop the hand condition from Same. Draw every thumbnail in one hand (`cornersAt(T, 0)` or `hexCorners(T, 2)` for all levels) so that equal pairings look equal. If the hand-aware period is kept, label it as such and note that it is always even.
4. Replace Up to reflection with pairings only, which is proved by the border argument, or restrict it to the per-level mirror. If the six-reflection relation stays, prove a row whenever its borders repeat, rather than marking every row as not proved.
5. Show the combination with its digits labelled by type, or in `HEX_TYPES` order, so that the strips line up with it.
6. Add tests that pin these numbers: 000000000 has pairings p = 1 from level 1; 000000001 has period start 3 and Psi Back 0 or 1, not 4; the line has p = 2 from level 1.
