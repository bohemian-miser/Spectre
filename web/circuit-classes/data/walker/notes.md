# The strand walker as a machine on addresses

Rule 023468, hexagons. Scripts in `web/circuit-classes/`, run from `web/` as
`nice node --max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/<script> -- <args>`.

- `walker-machine.ts`: the machine and the walk.
- `walker-table.ts 023468 <combo>`: prints the table (`table-023468-<combo>.txt`).
- `walker-chain.ts 023468 <combo> <level> Delta <family:level,...> [outDir]`: builds the renormalisation, walks each
  member with the machine, compares with the builder, then compares members (`chain-*.txt`, `walk-*.txt`).
- `walker-pokes.ts 023468 <combo> <name>=<type>:<level>:<address>:<edge> ...`: poke words, from the machine alone (`pokes-*.txt`).

Runs: 140000001 to level 8 once (250 MB rss, 36 s), 120000001 to level 7 (167 MB, 9 s). Nothing above level 8.

## 1. The neighbour step is a finite machine with marks on the tape

Tape: cell 0 holds the tile's type; cell k (1 to L) holds the type of the level-k supertile and the slot the
level-(k-1) one has in it. States and rows:

- STEP(e), on cell 0, entered by edge e: read type T, go to UP(PAIR[T][e]) on cell 1. 34 PAIR rows for a combination.
- UP(e), on cell k, reads (P, s). 426 rows, of two kinds:
  inside (230 rows): write (P, s'), go to DOWN(child(P, s'), e') on cell k-1;
  outside (196 rows): the edge is piece i of n of edge j of P. Write the mark i, go to UP(j) on cell k+1.
- DOWN(T, e), on cell k, reads the mark i and takes piece n-1-i of edge e of T: (s, e'). Write (T, s), go to
  DOWN(child(T, s), e') on cell k-1. On cell 0 it writes T and becomes STEP(e). 196 rows.

6 STEP states, 6 UP states, 54 DOWN states, marks 0 to 4 (an edge has 2 to 5 pieces). The UP and DOWN rows are
`locateChildEdge` and `edgeParts` of `src/core/transducer.ts`; they do not depend on the combination or the level.

The carry state on the way up is the edge alone. Where along the edge is not in the state: it is the marks left on
cells 1 to h-1, one digit per level, which is the crossing's address in the subdivision of the supertile edge
(the name proposed at the end of `../submachine/notes.md`). A machine that may not write marks needs that whole
address in its state, and the address has as many digits as the carry is high, so its state set grows with the level.

The same step without marks, as a one-pass transducer reading the address from the tile upward and holding back
output (Tatham's construction, `buildTransducer`), has 243 states and 1,926 transitions; 241 classes when states
with equal rows are merged.

Checked: the tape machine reproduces these circuits tile for tile (address, type and entry edge of every tile equal
to the renormalisation's `readVisits`): 140000001 Delta family 07: 57@5, 447@6, 3090@7, 21705@8; family 147: 303@4,
14679@6; 120000001 Delta family 13: 516@5, 23988@7. The one-pass transducer gives the same next tile on every step
of all eight (0 differences). The pieces of an edge numbered the same on both sides of every seam crossed (the walk
throws otherwise). The builder uses the same substitution tables (`edgeParts`, `gluedPairs`) with another algorithm
(bottom-up gluing of tables). The check against drawn geometry is in section 6.

## 2. What each circuit uses

Height of a step: the cell where UP turns into DOWN (1 = the next tile is in the same level-1 supertile).
`walk-<combo>-<family>-L<level>.txt` has the height of every step in walk order and the count of every row fired.

| circuit | PAIR / UP / DOWN rows fired (of 34 / 426 / 196) | steps by height 1, 2, ... |
|---|---|---|
| 57@5 | 17 / 36 / 12 | 42 12 0 1 2 |
| 447@6 | 30 / 179 / 65 | 321 75 36 0 5 10 |
| 3090@7 | 34 / 315 / 131 | 2214 534 162 117 0 21 42 |
| 21705@8 | 34 / 366 / 159 | 15543 3747 1164 552 444 0 85 170 |
| 303@4 | 31 / 244 / 89 | 216 48 18 21 |
| 14679@6 | 34 / 414 / 188 | 10510 2532 796 332 226 283 |
| 516@5 (120000001) | 30 / 185 / 74 | 369 90 24 11 22 |
| 23988@7 (120000001) | 34 / 413 / 182 | 17253 4080 1578 687 165 75 150 |

Family 07, a circuit closing at level n: top-height steps 2, 10, 42, 170 (each 4 times the last plus 2), height n-1
half of that (1, 5, 21, 85), height n-2 none.

## 3. Machine sizes per circuit

Three machines. Rows of the tape machine fired: table above. No two of its states merge: a DOWN state writes its own
type, so states of different types differ, and states of one type have different pieces.

| circuit | one-pass transducer: states used / transitions used / classes after merging | tile-set acceptor states, by level 0 up (total) |
|---|---|---|
| 57@5 | 37 / 68 / 37 | 14 3 1 2 2 1 (23) |
| 447@6 | 88 / 275 / 88 | 35 19 5 1 2 2 1 (65) |
| 3090@7 | 136 / 629 / 136 | 45 49 18 5 1 2 2 1 (123) |
| 21705@8 | 165 / 995 / 165 | 48 81 65 20 5 1 2 2 1 (225) |
| 303@4 | 102 / 348 / 102 | 28 23 9 3 1 (64) |
| 14679@6 | 190 / 1194 / 190 | 48 83 73 30 9 3 1 (247) |
| 516@5 | 89 / 302 / 89 | 32 17 4 4 2 1 (60) |
| 23988@7 | 174 / 1059 / 174 | 47 55 35 18 6 4 2 1 (168) |

Merging here is partition refinement over the transitions the circuit uses, a transition not used counting as
different from any used one. It merges nothing; a merge that treats unused transitions as free was not tried.

Tile-set acceptor: the smallest automaton that reads an address from the top down, then the entry edge, and
accepts exactly the circuit's tiles. A state at level m is a class of level-m supertiles the circuit meets in the
same tiles by the same edges. The neighbour machine is the same for every circuit; this acceptor and one start
tile are what is particular to a circuit. Its size grows 23, 65, 123, 225 while the tiles grow 57, 447, 3090, 21705.
Read from the top, family 07 has 1 2 2 1 states at the top four levels in all four members and 5 at the fifth in
three. States of the 21705 also in the 3090 at the same level: 45/48, 49/81, 18/65, 4/20, then none.

## 4. Along the chains

Passes and pokes. A visit to a level-m supertile is a pass when it leaves by another edge than it entered by, a
poke when by the same edge.

Family 07 at level n-2: 3 passes in every member, through supertiles 752, 060, 070 by edges 1 and 2, of 19, 107,
522, 3428 tiles; pokes 0, 12, 60, 252. The ends of the pass through 752, as edge then position digits from level
n-2 down to 1, counted along the supertile's own edge:

| member | on edge 2 | on edge 1 |
|---|---|---|
| 57@5 | 01 | 32 |
| 447@6 | 002 | 001 |
| 3090@7 | 1101 | 0002 |
| 21705@8 | 11002 | 01101 |

Two levels up the edge-2 address gains the prefix 11 in both pairs (01 to 1101, 002 to 11002). The edge-1 address
does not follow a prefix rule (32 to 0002, 001 to 01101). Two pairs do not show a period.

A poke in the height sequence: the two crossings of a poke have the same height in every poke counted (checked at
every level of all eight circuits), so a poke of a level-m supertile is a sub-word h w h with every letter of w at
most m and h above m. The converse fails low down: in the 21705, visits with equal heights in and out against pokes
are 253/252 at level 6, 681/597 at level 4, 2112/996 at level 2, 3846/597 at level 1.

Poke words (`pokes-*.txt`; a word is the poke's tiles by type, entry and exit edge, either direction). The
counts here are poke visits summed over levels: a stretch that is a poke of a level-4, a level-5 and a level-6
supertile counts three times. Section 5 counts stretches.

| circuit | pokes at levels 1 to n-1 | distinct words | not in the smaller circuits listed before it |
|---|---|---|---|
| 57@5 | 5 | 3 | 3 |
| 447@6 | 64 | 7 | 5 |
| 3090@7 | 516 | 11 | 5 |
| 21705@8 | 3764 | 16 | 6 |
| 303@4 | 35 | 7 | 3 |
| 14679@6 | 2381 | 23 | 8 |
| 516@5 (120000001) | 91 | 10 | 10 |
| 23988@7 (120000001) | 3411 | 21 | 14 |

Poke lengths in 140000001: 4, 5, 10, 15 (two words), 19, 48, 107, 116, 128, 185, 522, 703, 845, shared by families
07 and 147. The 107-tile and 522-tile words are the level n-2 passes of the 447 and the 3090 (same tile sequence, section 5),
and are poke visits 39 and 8 times in the 21705. At level 1 there is one poke word (5 tiles), at level 2 three, at level 3 five.
For the two-supertile families (07, 13) both top visits count as pokes; the table includes them.

Rows between consecutive members of family 07: UP rows new 150, 136, 51; DOWN rows new 55, 66, 28; 7 UP rows and
2 DOWN rows of the 57 are not used by the 447, none is dropped after that. Counts of a row used by both grow by
factors from 2 to 17 (447 to 3090) and 3 to 17 (3090 to 21705), so the counts are not one multiple of the smaller
member's.

Is the height sequence of one member a substitution of the smaller one's?
- Dropping the low letters does not line members up: the crossings of A above height f and of B above f + gap
  differ in number for every f (447 against 21705: 447/2415, 126/1251, 51/699, 15/255, 15/255, 10/170).
- A map sending each height of A to one fixed word, B being the image of A read round: none exists for 447 to
  3090, 447 to 21705, 3090 to 21705, 303 to 14679, 516 to 23988 (search complete, both directions, every rotation).
  For 57 to 447 and 57 to 3090 a map exists but says nothing: the 57's two top letters occur once each and their
  images hold 131 of 447 and 2774 of 3090 letters.
- With the tile (type, entry, exit, height) as symbol, 38 to 49 symbols: none found, search cut off at 3e7 nodes.
- Kept visits (backtracks cancelled) agree two levels apart from A's level 2 up in 140000001 (57 and 3090, 447
  and 21705, 303 and 14679) and from level 3 up in 120000001 (516 and 23988), and differ below: the floors of
  `docs/FOUNDATIONS.md`. One level apart they agree at the top three levels only.

## 5. The visit grammar (`walker-grammar.ts`, `grammar-*.txt`)

Definitions. A stretch of the walk that is one visit to a supertile is a node; a stretch that is a visit at
several levels (the same tiles seen from bigger supertiles) is one node. Its word is its tiles in order, each as
(type, entry edge, exit edge). Two words are the same when the tile sequences are equal, read in either direction;
addresses are not part of the word. A word's rule is the words of the visits one level below its lowest level.
A word is a poke word when some occurrence is a poke at some level.

The same tiles always had the same rule in 140000001 (six circuits, 51,197 nodes, 0 clashes). In 120000001 one
word (w49, 376 tiles) is cut two ways (6 occurrences against the rule kept).

| circuit | nodes | words | words above tile level | new above tile level |
|---|---|---|---|---|
| 57@5 | 74 | 19 | 7 | 7 |
| 447@6 | 569 | 35 | 18 | 13 |
| 3090@7 | 3929 | 40 | 23 | 7 |
| 21705@8 | 27593 | 45 | 28 | 7 |
| 303@4 (after family 07) | 388 | 37 | 20 | 3 |
| 14679@6 (after family 07 and the 303) | 18669 | 53 | 36 | 10 |
| 516@5 (120000001) | 665 | 37 | 20 | 20 |
| 23988@7 (120000001) | 30875 | 52 | 35 | 17 |

So the 21705 is 28 rules over 17 tile letters. The 7 new words of the 3090 are w37 (31 tiles), w38 (48), w39 (116),
w40 (128), w41 (522, the skeleton pass), w42 (1552, the larger of the two top visits) and the circuit; of the 21705:
w44 (185), w45 (362), w46 (703), w47 (845), w48 (3428, the pass), w49 (10663) and the circuit.

Checked (`walker-grammar-check.py`, `grammar-check-*.txt`):
- Every word of family 07 longer than 19 tiles is a string over 8 words of at most 19 tiles (w16 19 tiles, w24 w25
  w26 4, w30 10, w31 11, w32 w33 15) and one tile (Xi entered 2 left 3). Family 13: 9 words and one tile.
- Each circuit of families 07 and 13 is one word three times (57 = 3 x 19, 447 = 3 x 149, 3090 = 3 x 1030,
  21705 = 3 x 7235, 516 = 3 x 172, 23988 = 3 x 7996).
- The skeleton passes w16 (19), w34 (107), w41 (522), w48 (3428) occur, as stretches, 3, 9, 54, 366 times from the
  member they are the pass of: w16 3 9 54 366, w34 3 9 54, w41 3 9, w48 3.
- Words are shared across families of one combination, and across levels the other way round than the chain
  suggests: the 14679 (level 6, family 147) uses w44, w45, w46, w47, which family 07 first has at level 8.
  The 303 needs 3 words family 07 does not have, the 14679 another 10.

Decomposition of each poke word into older words: its rule, in `grammar-<combo>.txt`, drawn in
`pics/<family>-parts-w<id>-<tiles>.png`. Leftover is the single tiles in a rule: 0 or 1 or 2 in every rule above
level 1 (in family 07 the tile Xi 2>3, and a Theta in the two 15-tile level-2 words). Example: w41 (522) = w34 w16 w32 w24 w24' w37 t w25 w24' w33
w24 w24' w32' w16' w34' w24 w24' w32' w16' w30' w26 w16 w33 w24 w24' w33' w24 w24' w38 (' = read backwards).

The rule for new words: not found.
- No new word's rule is an old word's rule with symbols renamed: rule lengths differ (w34 13 symbols, w41 30).
- A map sending each base symbol to a fixed string, a larger word being the image of a smaller word of the member
  before: for 34 pairs in family 07, 10 maps exist and all are of the empty kind, one or two symbols that occur
  once taking 18/21 to 379/382 of the image (for the passes: w34 to w41 keeps 7 of 8 symbols and sends w30 to a
  48-symbol string). None for w41 to w48 (complete). Searches cut off at 3e6 nodes are marked in the file.
- Counts do not identify a word's ancestor: every word occurs 3 times (or 6, 12) in the member it is first met in.

Prediction test, rules read from the 57, 447, 3090 only, against the 21705:

| statement from the first three | 21705 |
|---|---|
| circuit is one word three times | yes |
| no base word or tile beyond the 8 + 1 | yes |
| 7 new words above tile level (as the 3090 had) | 7 |
| top-height steps 4 x 42 + 2 = 170, height n-1 85, height n-2 none | 170, 85, 0 |
| level n-2: 3 passes, pokes 4 x 60 + 12 = 252 | 3, 252 |
| w34 occurs 54 times, w41 9 times (the pass sequence 3, 9, 54) | 54, 9 |
| the new words themselves, their lengths, the counts of the small words | not predicted |

Prediction for family 07 at level 9 (153,327 tiles by `docs/FOUNDATIONS.md`; not built here): one word of 51,109
tiles three times; written in the same 8 words and one tile; 7 new words above tile level; top-height steps 682,
height 8 341, height 7 none; at level 7 three passes and 1020 pokes; w48 occurs 9 times, w41 54, w34 366. The new
pass's length and the new words are not predicted. Family 147 at level 8: no rule appeared from two members; the
only statement is that it will be written in the words above plus few new ones.

## 6. Pictures (`walker-geo.ts`, `walker-pics.py`, `pics/`)

Tiles are the hexagons placed by the substitution's own transforms (`buildSystem`), supertile outlines run along
tile edges. This is a check of the machine against drawn geometry: in all eight circuits every step's two tiles
share the edge the machine crosses (0 failures in 64,785 steps, largest gap 1e-12 of a tile edge), and for all 54
poke words drawn the tile edge entered lies on the supertile edge the machine names.

- `<family>-words-{small,medium,large,huge}`: every poke word, one scale per sheet, turned and mirrored so the
  word reads from the green tile edge on the left to the blue on the right; red is the supertile edge poked
  through. Counts in the titles are stretches (this section's count), not the visit counts of section 4.
- `<family>-context-<member>`: the member, visits two levels below its top; passes dark, pokes by word.
- `<family>-parts-w<id>-<tiles>`: a word's tiles coloured by the word of the visit one level down.

## Not reached

- The rule that makes a member's 7 new words from the older ones (section 5). Whether 7 a level continues is open.
- A rule for the edge addresses of the skeleton's ends past four members.
- Merging transducer states with unused transitions free.
