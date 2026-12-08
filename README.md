# Spectre

## [Live site: bohemian-miser.github.io/Spectre](https://bohemian-miser.github.io/Spectre/)

<a href="https://bohemian-miser.github.io/Spectre/map.html"><img src="docs/screenshots/hero-fass.png" alt="A single strand traced through a hexagon tiling, coloured by distance along it" width="100%"></a>

<sub>A strand from the infinite line in <a href="docs/FASS_THEOREM.md">FASS_THEOREM.md</a> (hexagons, rule <code>128</code>), coloured by distance along it.</sub>

Playing with the spectre tiling. You mark some of the edges, a line goes through each marked edge, and each tile joins up the lines coming into it. Then you see what happens: closed circuits, lines that go on forever, or both.

Mostly vibe coded and plagiarised from https://cs.uwaterloo.ca/~csk/spectre/app.html. I've included the original version of this under `web_orig`.

## Screenshots

<table>
<tr>
<td width="50%"><a href="https://bohemian-miser.github.io/Spectre/#/explorer?v=1&f=spectre&lv=3&e=2578&c=0100101100"><img src="docs/screenshots/explorer.png" alt="Explorer showing a level-3 supertile with rule 2578"></a><br>Explorer, level 3 supertile, rule <code>2578</code></td>
<td width="50%"><a href="https://bohemian-miser.github.io/Spectre/#/explorer?v=1&md=infinite&e=2578&c=0100101100&lv=4"><img src="docs/screenshots/explorer-infinite.png" alt="Explorer in infinite mode"></a><br>Explorer in infinite mode</td>
</tr>
<tr>
<td><a href="https://bohemian-miser.github.io/Spectre/map.html#/map?seed=1&z=5&ln=1&e=2578&c=0100101100"><img src="docs/screenshots/hero-trace.png" alt="One strand traced on the infinite map"></a><br>One strand traced on the infinite map</td>
<td><a href="https://bohemian-miser.github.io/Spectre/map.html#/map?seed=1&z=36&ln=1&e=2578&c=0100101100"><img src="docs/screenshots/map-close.png" alt="Infinite map zoomed in"></a><br>Infinite map, zoomed in</td>
</tr>
<tr>
<td><a href="https://bohemian-miser.github.io/Spectre/supertiles.html#/supertiles?lv=3&gap=0.35&ln=1&c=2578-0100101100"><img src="docs/screenshots/supertiles.png" alt="A Delta supertile split into its eight children"></a><br>A Delta supertile split into its eight children</td>
<td><a href="https://bohemian-miser.github.io/Spectre/tails.html"><img src="docs/screenshots/tails.png" alt="The Tails Problem page"></a><br>The Tails Problem</td>
</tr>
<tr>
<td><a href="https://bohemian-miser.github.io/Spectre/classifications.html"><img src="docs/screenshots/classifications.png" alt="Classifications page: every combination as a dot, coloured by pattern class"></a><br>Classifications</td>
<td><a href="https://bohemian-miser.github.io/Spectre/machine.html"><img src="docs/screenshots/machine.png" alt="Strand machine page"></a><br>Strand machine</td>
</tr>
</table>

Each screenshot links to the same view on the site.

## The rules

The Spectre proof sorts tiles into nine types: Gamma, Delta, Theta, Lambda, Xi, Pi, Sigma, Phi and Psi. Gamma is a pair of Spectres (the "Mystic"), so it's split into Gamma1 and Gamma2, giving ten tile types.

Each tile's 14 edges are grouped into seams (about six per tile). A seam is where two tiles meet, and it has a class from 0 to 8. A `3` seam always meets a `-3` seam. Class 7 only shows up inside the Mystic, so the site labels it `7(M)`.

1. Pick a set of classes, e.g. `{2, 5, 7, 8}`.
2. Every seam of a picked class gets one crossing point, where a line passes from one tile to the next. Both tiles have to agree where on the seam it is.
3. Inside each tile, join the crossings up in pairs. Every crossing joins exactly one other one, so no junctions. A tile with 4 crossings has 3 ways to do this, and each tile type picks one. That choice is the combination string, e.g. `2578-0100101100`.
4. Follow the lines. Each one either closes into a circuit or keeps going.

If a tile type ends up with an odd number of crossings, one line has nothing to pair with and you get a tail. Only odd/even matters, so this is a mod 2 problem. Of the 512 possible sets, 8 work:

```
∅   {1,5}   {0,1,3,6}   {0,3,5,6}   {1,2,7,8}   {2,5,7,8}   {0,2,3,6,7,8}   {0,1,2,3,5,6,7,8}
```

Class 4 is never in any of them. The full explanation is on [the Tails Problem page](https://bohemian-miser.github.io/Spectre/tails.html) and in [`docs/EXPLAINER_COPY.md`](docs/EXPLAINER_COPY.md).

The open question: you can have [a fixed number | an infinite number] of infinite lines and [a fixed number | an infinite number] of circuits of unique lengths. Work out which combinations of lines between edges give each of these and which aren't possible.

## Pages

* **Explorer** (`/`) - the main thing. Build supertiles, pick which edges join up, and watch the circuits light up. Tick **Region colours** to fill every region between the strands with its own colour, on the rooted patch and in infinite mode alike (in infinite mode a region keeps its colour as you pan). Tick **Dual graph** to see the dual of the strands on a rooted patch: one node per region, one edge wherever a strand separates two regions, with each node coloured by how many strands deep it sits (the dual is a tree whenever there are no junctions or dead ends). Switch it to infinite mode and tap a strand to follow it. It colours the line in a rainbow as far as the tiles on screen go, and keeps going as you pan.
* **Infinite Map** (`/map.html`) - one endless tiling per seed, expanded around the camera. Same tap-to-colour trick, plus seed and instance-budget controls. Works for all four tile families (Tile(1,1), Hexagons, Turtles in Hats, Hats in Turtles) via the family selector or `f=` in the URL. **Region colours** fills the regions between the strands, same as the Explorer. Auto-follow rides the traced strand with a smoothed camera, the Damping slider sets how floaty it is, and Record video saves the canvas to a WebM/MP4 file.
* **The Tails Problem** (`/tails.html`) - an explainer for the edge-matching stuff and why some tiles end up with tails.
* **Classifications** (`/classifications.html`) - every combination of every rule (over 600,000) as one dot, sorted into triangle fractals, infinite lines, chaotic thin circuits, space-filling hybrids and bounded loops. Pick the axes from the measurements, hover a dot to draw that combination, click to pin it. Method and scripts in [`web/circuit-classes/`](web/circuit-classes/).
* **Rules & isomorphism** (`/rules.html`) - how the rules of Tile(1,1), the hexagons and the hexagon-matching Spectre labels line up, with combination counts per rule and where the combinations are the same patterns.
* **Supertiles** (`/supertiles.html`) - pull a supertile of hexagons or spectres apart into the pieces it's made of. Tick **Circuits** to trace its strands under any rule; click a strand to pick its circuit and see which pieces it crosses.
* **Strand machine** (`/machine.html`) - walk a strand one tile at a time and see which joins the labels allow vs which the tiling actually uses.
* **Neighbour machine** (`/transducer.html`) - a tile's position is its slot path, and crossing an edge is a lookup in the substitution rules carried up and down that path. The page animates the lookups on the rules, lets you walk tile to tile, and shows the finite-state machine that does the same crossing in one pass (after [Tatham](https://www.chiark.greenend.org.uk/~sgtatham/quasiblog/aperiodic-transducers/)). A rule and combination on top walk a strand, ending in the supertile's boundary state, which is what the deep orbit iterates.
* **Every other level** (`/period.html`) - a supertile from outside is its border: its crossings, and which one a strand entering at each leaves by. The page builds every type's border level by level and finds where they start repeating; an animation builds a supertile from its pieces two levels down, pulls its routes tight and sets the result beside the same type two levels down, and saves as a GIF.
* **The infinite line** (`/line.html`) - the proof that rule `128` with combination `010100000` makes one strand through the whole hexagon tiling, a claim at a time: level 3 has level 1's borders, so no circuit ever closes, a Psi supertile is one strand at every level, each Psi child's strand is the middle of its parent's, and a chain of them fills the plane. Every table and figure is computed when the page loads.
* **Limit shape** (`/limit.html`) - a supertile's outline scaled down by the growth of a level, from hexagons and from Spectres, laid over the same four key points. An animation turns one start's outline into the other's at any level (and saves as a GIF); tables show the two closing in, and a section on Tile(a,b) with complex a and b finds the tile whose key points are already the limit's.
* **Spectra** (`/spectra.html`) - the eigenvalues of the substitution matrix and the exact frequency of each type, the diffraction of the Spectre tiling with its Bragg peaks, and, for every combination of rules 15, 128 and 258, the exact recurrence of each class of circuits from the depoked metatiles, its growth per level and its dimension, checked against circuits traced on drawn patches. Notes in [`docs/SPECTRA.md`](docs/SPECTRA.md).
* **Legacy app** (`/legacy.html`) - the original p5 version. It lets you draw on each of the 10 flavours of tile, has better navigation, and you can change the colours.

## Results so far

Edge selection `15` has a **fixed, finite** set of circuits and no infinite line at all. Every circuit is a loop of 3, 6 or 9 segments, and up to congruence there are only five distinct circuits across all four of its combinations. Two steps are finite checks rather than theorems and are flagged as such, so read it as a strong conditional result rather than a closed one. Write-up in [`docs/CIRCUITS_15.md`](docs/CIRCUITS_15.md), exact-arithmetic scripts in [`web/sel15-proof/`](web/sel15-proof/), and a Lean 4 check of the combinatorial core in [`lean/`](lean/).

The infinite line is now proved. Selection `128` on hexagons with combination `010100000`, and selection `1278` on Tile(1,1) with `0101000000`, make the Psi supertile's strands a single self-avoiding arc through every tile at every level, and along a chain of nested Psi supertiles that exhausts the plane those arcs grow at both ends into one bi-infinite curve. Every supertile is a combinatorial hexagon whose six edges compose from its children's edges by a fixed table, so the strand routing is a fixed operator; non-overlap of the pieces at every level comes from a covering-space argument rather than a per-level check. Write-up in [`docs/FASS_THEOREM.md`](docs/FASS_THEOREM.md), scripts in [`web/fass-theorem/`](web/fass-theorem/), and the combinatorial core machine-checked in Lean 4 in [`lean/FASS/`](lean/FASS/). The earlier proof plan and evidence are in [`docs/FASS_PROOF.md`](docs/FASS_PROOF.md) and [`docs/FASS_1278.md`](docs/FASS_1278.md).

The strand half of the hexagon proof is a finite computation on the supertiles' borders: for `128`/`010100000` every type's border at level 3 is its border at level 1, and since one level's borders are made from the last level's by the same rule every time, they alternate for ever. No circuit closes in the levels that decide all the others, the Psi's two crossings are joined by one route through every tile, and Psi children whose crossings are welded inside give the chain. Write-up in [`docs/EVERY_OTHER_LEVEL.md`](docs/EVERY_OTHER_LEVEL.md), computed for any combination on the [Every other level](https://bohemian-miser.github.io/Spectre/period.html) page.

Where the triangles go: only rules that contain class 0 make them, rules that differ by `15` put their circuits in the same places, and each placement is "every supertile, of every type, at every odd (or every even) level closes a circuit through its children 0, 1, 3, 4, 6, 7". The last part is exact on the hexagons up to level 9, from the FASS routing operator. Write-up in [`docs/PLACEMENTS.md`](docs/PLACEMENTS.md).

Scaled down level after level, the supertiles from hexagons and from Spectres settle on one shape: two outlines per level (Gamma's and everyone else's), key points that close in by 4 − √15 a level, and outlines that close in by 1/λ, towards a fractal curve of dimension about 1.40. The hexagon start is nearer the limit at every level than the Spectre, the hat, the Turtle or any simple Tile(1,b) tried; the one Tile(1,b) with the limit's key points crosses itself. Write-up in [`docs/LIMIT_SHAPE.md`](docs/LIMIT_SHAPE.md), computed on the [Limit shape](https://bohemian-miser.github.io/Spectre/limit.html) page.

Past level 7: [`docs/DEEP_ORBIT.md`](docs/DEEP_ORBIT.md) follows a combination's strands supertile by supertile, exactly, to level 11 and beyond (7 billion tiles), at the cost of the boundary rather than the area, for every family and rule. It sorts the pairings of a rule into classes that are the same pattern above a given level, and says which of a set of look-alikes is the odd one out. Hexagon `023468-111000100` and its five relatives turn out to be space-filling circuits born every other level from level 6 on, which no rooted patch could show.

What the nested triangles share: a circuit read at level k is the sequence of level-k supertiles it runs through, and the triangle two levels up reads at level k + 2 exactly as the smaller one reads at level k, down to the tiles in the base combination and down to loops round junctions in the walker's default. The Harmonics page reads any combination into its lineages and lines a circuit up with its fundamental, and the Compare page takes any two circuits by name, draws them, compares their Fourier terms and reads them level by level. Lineages, the walker's forks along them, and a rule that cuts the walker's search for a harmonic, in [`docs/HARMONICS.md`](docs/HARMONICS.md).

The original intuition, kept for the record: I'm pretty sure I can make either an infinite line but haven't got a solid proof yet. I think I'd need to rework the generator to do a kind of substitution thing instead of the standard spectre algorithm and then I could show that you make a long line/circuit, and when you substitue all the tiles for the next superset you maintain all the paths (like a standard infinite line proof, like the hilbert curve).

I plan on integrating some cool edge stuff from my [blog](https://substack.com/@theharderthanobsidiantower/p-156511066).

## Running it

```bash
cd web
npm install
npm run dev     # http://localhost:8081/Spectre/
npm test
```

`npm run build && npm run preview` serves the built version. It needs the `/Spectre/` base path, so a plain static server at the root won't find the assets.

## Lingo

* 'Thumbs' - the editable tiles at the top of the page. Short for 'Thumbnails'.

## TODO list

* Do everything in shaders so it's nippy af.
* Click on a tile to bring up a large drawable window instead of having all of them at the top all the time.
* Put labels on the thumbnail boxes.
* Remove the duplicate Gamma colour boxes.
* Clean up the ui .. a lot.
* make quads, ids, and edge dots off by default.
* Make 'Show all edge numbers' only turn on/off the edge labels, not the joiner edges
* Add another checkbox for all joiner edges and put it with the joiner edges text
* Fix hexagons and 0-edges they don't need the same treatment as the other shapes.
* Colour choice for lines.
* Download a template, edit as svg and re-upload.
* analysis time in bottom
* graph showing the lines between thumbs
