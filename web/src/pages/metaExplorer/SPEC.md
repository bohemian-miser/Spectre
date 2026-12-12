# Meta Explorer: geometry

The page shows the hexagon tiling one level at a time. At level L every
level-L supertile is a **metatile**: a regular hexagon with one line per
strand through the supertile. Zooming out morphs each level-(L + 1)
supertile, a cluster of seven or eight level-L hexagons, into its own
hexagon. This file says exactly what is drawn for every camera, and
`web/src/pages/metaExplorer/` computes it. The modules have no UI and no
state beyond caches.

## Words

- **Chain**: one tile and all its ancestors, as a type and then a
  (slot, parent type) link per level. It has no top; links are asked for as
  needed. The chain fixes which tiling is shown and where its frames sit.
- **Node**: a supertile near the chain: its links upward until its ancestors
  are the chain's.
- **Hand**: +1 if a supertile's edges 0 to 5 run anticlockwise, −1 if
  clockwise. Tiles have hand +1.
- **Frame of level L**: coordinates in which the chain's level-L supertile is
  the hexagon centred at the origin, unturned, with side 1.
- **Cluster**: the children of one level-(L + 1) supertile, drawn as level-L
  hexagons.

## 1. Layouts

### One level

The level-L supertiles meet edge to edge exactly as regular hexagons do, at
every level. So the level-L layout is the hexagon lattice: each supertile has
a cell (integers) and a turn (a multiple of 60°). The chain's supertile is
the cell at the origin, turn 0. The supertile across edge j of a placed one
goes in the cell that edge faces, turned so that the edge it meets faces
back (`layout.ts`). Which supertile is across an edge comes from the
substitution tables alone (`address.ts`, the neighbour algorithm of
`core/transducer.ts`).

Everything in a layout is an integer, so a layout has no rounding and does
not depend on the order it was built in.

### Handedness

A child edge meets its parent's border reversed, so the hand flips at every
level: `handAt(L) = (−1)^L`, for every supertile of the level. All frames
keep the orientation of the tiles; no frame is mirrored. A level-L metatile
with hand −1 is the flipped metatile: its edge j faces direction `turn − j`
and its vertices run clockwise. Crossing i of an edge is always
(i + 1)/(n + 1) of the way from vertex j to vertex j + 1, so on a flipped
metatile the crossings run the other way round, which is the way the real
border runs.

The hand is not stored per supertile. It is checked: the layouts close up
only with this rule, and the drawn supertiles of `buildSystem('hex', k)`
have their edges in the order `handAt(k)` says.

### The scale between levels

The substitution is not a similarity on hexagons: a Gamma has seven children
and the other types eight, and every supertile becomes a hexagon of one
size. One number is used:

    SCALE = √(4 + √15) ≈ 2.80588

4 + √15 is the mean number of children, so a level-(L + 1) hexagon of side
SCALE has the mean area of a cluster. Any other number makes the two layouts
drift apart with distance; with this one a supertile's hexagon stays near its
children everywhere.

The level-(L + 1) frame lies over the level-L frame by a similarity

    z ↦ a·u·z + c            (complex numbers; `Layout.sim`)

- a = 3/2 + √15/3 − i·√3/6 when the children have hand +1, and its conjugate
  when they have hand −1. |a| = SCALE and its angle is ∓5.905°. This is the
  limit of the substitution's own inflation, read off the supertiles' key
  points.
- u is a power of e^(iπ/3): the turn of the chain's cluster in the level-L
  frame.
- c puts the hexagon of the chain's level-(L + 1) supertile at the point of
  its own cluster that its address gives (`canonical.ts`,
  `centreInCluster`). The same rule then holds for every supertile of the
  level, so `sim` is the same map whichever supertile the chain is rooted
  at.

`CANONICAL.md` has the formula, the proof that it is the only placement
that does not depend on a root, and the bounds: no hexagon is more than
1.134 child sides from the mean of its children's centres, at any distance
and any level.

### Switching level

At the end of the morph from L to L + 1 the picture, in the level-L frame, is
the level-(L + 1) metatile view under `sim`. The camera then reads the same
picture in the level-(L + 1) frame. Nothing moves on screen.

`sim` turns as well as scales: the level-(L + 1) frame's axes are turned
against the level-L frame's by the angle of a·u. `Camera` and `frameAt` work
in the frame's own axes, so a renderer that draws them unturned shows the
picture turning at every switch. The page draws the level-L frame turned by
the sum of those angles over the levels below (`view/engine.ts`, `turn`),
and gives the anchored camera the anchor's place on screen in the frame's
axes (`view/track.ts`, `frameOffset`). `debug/frames.ts` draws unturned.

## 2. The morph parameter

The camera has a **level**, a real number ℓ ≥ 0. L = ⌊ℓ⌋ is the morph being
shown and t = ℓ − L how far along it is. Only levels L and L + 1 are
involved.

    pixels per level-L unit = unit · SCALE^(−t)

`unit` is the side of a level-L hexagon in pixels at t = 0. At t = 1 the
level-(L + 1) hexagon, SCALE level-L units wide a side, is `unit` pixels: as
big as the level-L hexagon was when the morph began. So t is linear in the
logarithm of the zoom, and one level is a zoom factor of SCALE.

Every point drawn has a position at t = 0 (`from`) and at t = 1 (`to`), both
in the level-L frame, and

    position(t) = (1 − t)·from + t·to

Nothing else depends on t except the opacity of what fades. A renderer needs
two position attributes per vertex and one uniform.

## 3. The border

Edge J of a level-(L + 1) supertile is a chain of child edges (`edgeParts`).
Its points are the child corners along it and the crossings on it.

At t = 0 they are where the level-L view has them: corners on lattice
points, and each child edge's crossings evenly along that edge.

At t = 1:

- the two ends of the chain are the hexagon's corners J and J + 1;
- the n crossings are evenly along the side, crossing k at (k + 1)/(n + 1).
  The metatile view requires this;
- a child corner strictly inside the chain has g crossings before it. It goes
  in gap g, between crossings g − 1 and g. When r corners share a gap they
  are spread evenly inside it.

So the correspondence is by crossing count, not by length. Length cannot be
used: the crossings must end evenly spaced, and a child corner has to stay
between the crossings either side of it or strands would change which child
edge they cross. With no crossings on an edge the rule gives the corners
evenly, which is by length.

Between t = 0 and t = 1 an edge is the polyline through its points. A child
edge with crossings is straight at both ends of the morph and slightly bent
in between, because its crossings are evenly spaced along it at t = 0 and
evenly spaced along the whole side at t = 1.

**One function for both sides.** Each border point is computed from the two
lattice points at the ends of its edge and a fraction. The two supertiles
sharing the edge see it in opposite directions, so the fraction is always
taken from the lower end in a fixed order on lattice points
(`crossingOn`, `inGap`). Both get the same floats, at t = 0, at t = 1 and so
at every t.

**Corners.** A corner of a supertile is a lattice point at both levels. Three
supertiles meet there, and all three compute it from the same integers.

## 4. The interior

### Mesh

Each child is a fan of triangles from its centre to the points round its
rim: its six corners, and the crossings on those of its edges that are on
the supertile's border.

At t = 1, a child corner or centre inside the supertile is placed at the
mean of its neighbours (corners joined by a child edge, and a centre with
its six corners), with the border points fixed. This is a Tutte embedding
into the convex hexagon, so the t = 1 mesh has no folded triangle. Crossings
are left out of the averaging; they subdivide border edges of triangles that
are already placed.

Every vertex moves on a straight line, so a triangle's signed area is a
quadratic in t and its minimum over [0, 1] has a closed form
(`check.leastArea`). The tests evaluate it for every triangle: no triangle
folds at any t, for all nine types, both hands, the three 023468
combinations at levels 0→1 to 2→3 and the line at 0→1 to 3→4. This is a
check, not a proof for every combination: the border corners' places at
t = 1 depend on the crossing counts.

The mesh is the interior map. `fromMaterial` takes a point of the level-L
view to where it is at time t; `toMaterial` goes back.

### Strands

A strand through the supertile is a run of child lines, joined at crossings
on edges between children. At t = 0 it is drawn as those lines. At t = 1 it
is the supertile's own line. The point a share s of the way along the run,
by length, goes to the point a share s of the way along that line, by
length. Its two ends are border crossings, and are set to the border's own
floats, so a strand that crosses into the next supertile meets the strand
there at one point at every t.

Strands are not carried by the mesh. The mesh cannot take a run of child
lines onto a line that was drawn without regard to the children. The tests
check, at sampled t, that every strand point is inside its supertile's
outline; this is not proved.

`docs/research/isotopy/ISOTOPY.md` measures where this rule makes a strand
cross itself or a fading circuit, and gives a motion in which no lines
meet (`isotopy/`). The page does not use it.

### The line on a metatile

A line is a cubic from one crossing to another that leaves each side at a
right angle (`curves.ts`). Each control point is its end moved inward along
the side's normal by a share of the distance between the ends:

| sides apart | share |
| --- | --- |
| 0 (U-turn) | 2/3 |
| 1 | 0.444 |
| 2 | 0.357 |
| 3 (opposite) | 1/3 |

The shares make the cubic a circular arc when the ends are symmetric. A
U-turn is close to a half circle standing on its side. Lines of metatiles
that share a side join smoothly at t = 0 and at t = 1. At level 0 the same
rule draws a tile's chords.

This differs from the Strong harmonics metatile, whose lines bow toward the
centre and often cross each other. Lines here are not proved never to cross.

## 5. Fading

| drawn thing | opacity |
| --- | --- |
| strand through the supertile | 1 |
| supertile edge | 1 |
| child edge inside the supertile | 1 − t |
| circuit closed inside the supertile | 1 − t |

A child line is on exactly one strand through the supertile or one circuit
closed inside it, so the last row covers every line that is not on a strand.
A circuit is carried by the mesh: each of its points keeps its place in its
triangle.

## 6. Camera

`Camera` is (level, x, y): the level and the centre of the view in the
level-L frame. `frameAt(tiling, camera, width, height, unit)` is the picture.
It depends on nothing else.

**The point under the cursor** at time t is a point of the picture; its
**material point** is where the mesh takes it back to at t = 0. `zoomTo`
keeps the material point under the anchor fixed. Between levels a material
point of level L becomes a material point of level L + 1 by going to t = 1
and through `sim` (`materialUp`), and back the same way (`materialDown`).

**Panning** changes x and y at a fixed level; frames and levels are not
involved.

**Long zooms.** One level-L unit is SCALE^k units k levels down, so a centre
carried up k levels and back is only good to rounding × SCALE^k: about 35
levels lose a whole tile. `AnchoredCamera` keeps the anchor's material point
at the lowest level visited, that point carried up to each level since, and
the anchor's place on screen. Zooming changes the level and how much of that
list is used; panning changes the anchor's place on screen. Zooming out any
number of levels and back gives the same camera bit for bit.

**Reach.** A layout is built outward from the chain's supertile, so the cost
of a view grows with its distance from the chain at that level. The page
therefore moves the root: once the view's centre is 40 units from the
chain's supertile, the chain is swapped for the one through the supertile
under the camera, one level below the level shown (`chainThrough`,
`view/reroot.ts`). The frames are laid over each other the same way whatever
the root (CANONICAL.md), so each level's new frame is the old one moved by a
lattice motion, in whole numbers, and nothing drawn moves (tested to
1e-9 px). The camera's anchors, the view's turn and the names circuits are
coloured by are carried over with those motions. Coordinates near the camera
stay small at any distance, which is also what keeps the GPU's 32-bit floats
exact enough.

## 7. Edge cases

- **Mirrored supertiles.** Every odd level. Handled by the hand, above.
- **U-turns.** Both ends on one side: the loop above.
- **Edges with no crossings.** Child corners spread evenly.
- **Tiles with one or two chords.** No special case; a tile's border has 2
  or 4 crossings.
- **Strands that never close, or close above the view.** A strand is drawn
  the same either way. `strandId` climbs to find the supertile a strand
  closes in and reports it open if it has not closed within the climb.
- **What is loaded.** `MorphLevel.near(x, y, radius)` builds and keeps the
  supertiles round a point; `MetaTiling.keep(lo, hi)` drops other levels.
- **Precision.** Each level has its own frame centred on the chain, so
  coordinates near the view are small at any level. Nothing is multiplied by
  SCALE^L.
- **A chain that runs along an edge for ever** describes a tiling with
  nothing across that edge. `across` returns null after 64 levels of
  climbing and the layout leaves those cells empty.
- **Growing borders.** Under rule 023468 a supertile has about 80 crossings
  at level 3, 330 at level 4, 1,400 at level 5 and 5,800 at level 6, and a
  view costs in proportion. Under the line's rule the borders repeat from level 1.

## The infinite line

Rule 128 with combination 010100000 has one strand, through every tile. The
test `infinite line: continuous, no fade, only simplifies` zooms from level 0
to level 100 on two chains, one that repeats every two levels and one with
no period, and at every level checks:

- no circuit closes in any supertile type;
- every child line is on a strand through its supertile, and every line
  drawn has opacity 1;
- at every crossing of an edge between two supertiles in view the two
  strands end at the same floats, at t = 0, ¼, ½, ¾ and 1;
- a supertile never has more lines than its children had, the view has
  fewer, and the lines in view turn less in all;
- the work per level (supertiles built, points, time, levels held, links of
  the chain read) is the same at level 100 as at level 2;
- zooming back in gives the same frame at every level sampled on the way
  out.

One thing asked for does not hold line by line. A line made of a single
child line stays a single line, and it can bend more: when the child is
crossed between opposite edges and those lie on supertile edges two apart,
the line goes from straight to a sixth of a turn. The test bounds the gain
at that.

## Following a strand

A tap on a line starts a **trail** there (`follow.ts`). The trail has a
start, a head, and the lines between; the head walks on at a pace, and with
Follow on the view pans to keep it in the middle. It is the Explorer's
follow: a rainbow from the tail to the head, Hold for the longest trail
kept, a drag pauses it, the zoom stays with the wheel.

- **Line and position.** A line is a strand through one level-L supertile,
  walked from border position a to b. A position is a line and the
  parameter u of its curve, 0 at a and 1 at b.
- **The walk** (`next`). A line leaves by crossing i of the n on an edge;
  the supertile across that edge (`across`) has it as crossing n − 1 − i,
  and the line goes on to that crossing's mate. Nothing else moves the
  head, at any level.
- **Up and down.** A child line is piece k of one strand of its parent
  (`MorphLine.pieces`), and `along` gives, for each point of the strand, the
  parameter of the parent's line it morphs to. `up` reads the parent's
  parameter there; `down` inverts it. So a position at t = 1 of one morph
  and its `up` at t = 0 of the next are the same point of the same curve,
  drawn with different segments: they differ by the drawing tolerance
  (`CURVE_TOLERANCE`), and the head does not move on screen at a level
  switch. A line on a circuit that closes inside its parent has no line a
  level up; `up` is null and nothing of the trail is drawn above.
- **The trail's lines** are recorded at the highest level shown since the
  tap. A line of a lower level is on the trail if its parent's line is, as
  far as the part of the parent that is lit covers it (`litIn`). The start
  is kept at the level tapped, and the head and the tail at the level last
  walked; another level gets them carried up or down a level at a time,
  kept until they move, so zooming out and back gives the same trail. A
  walk at level L reads the borders and clusters of level L and above
  only.
- **Ending.** The head is back at the start once it is on the start's line
  again at or past the start, having been off that line: the circuit is
  closed, its lines are recorded once round and drawn in one colour. Where
  the tiling has nothing across an edge the walk ends. Otherwise it goes
  on.
- **The pace** is in lines a second of the level shown, times SCALE^t, so
  the speed on screen does not change by much at a level switch.
- **Drawing.** The trail's segments are segments of the supertiles' own
  strands (`view/followEngine.ts`), cut at the start and the head and placed
  by the same two maps; the shader mixes them by t as it does the strands.

- **The cached metatiles.** With the panel open, each metatile in it
  draws the lines the trail passes through, in at least one supertile of
  its type and level, in the trail's colour, and the rest faded
  (`Trail.linesByLevel`). They are found from the top: at the record's
  level they are the record's lines, and above it the lines those are
  pieces of. Below, a line the trail covers end to end is taken apart into
  its child lines by the substitution alone (the route through its
  parent); one it covers only in part, at the head or the tail, by its lit
  runs (`litIn`). A level past the panel's last column is lit in the
  column it repeats (`shownLevel`).

The view cannot follow past the reach of the layouts (§6, Reach): the pan
stops there, and the walk with it once its head's supertile is not laid
out.

## Opening the view in the Explorer

`explorerLink.ts` builds the Explorer's link for a view. The Explorer's
infinite view takes its world as a tile and that tile's first ancestors
(`wc=`), with the tile at the origin, where its view opens; so the link's
world is a tile of this tiling and the 32 links above it, read off the
chain (`worldChainOf`).

- **Which tile.** The one under the middle of the view: the view's centre
  as a material point, taken down level by level (`materialDown`) to level 0
  (`MetaEngine.tileUnder`). Each level down is SCALE times further from the
  first tile; past `TILE_REACH` sides the descent stops and the link opens
  on a tile of the lowest supertile found.
- **Which zoom.** The Explorer's link has whole zoom levels, level n
  fitting 7.87^n tiles in the window. The link takes the level nearest the
  number of tiles in view (`explorerZoomLevel`).
- **A traced strand.** The trail's start, taken down to a line of a tile
  (`Trail.startAt(0)`), opens as the Explorer's trace seed (`ts=`): the
  world is that tile, and the seed is a point of the chord between the
  midpoints of the two edges, nearer the edge the line leaves by, then the
  midpoint of the edge it entered by (`traceSeedOf`).

Above 32 levels the Explorer draws its own ancestors, so the two tilings are
the same only inside that supertile.

## Drawing resolution

Lines are curves. `MetaTiling.samples` sets how many segments each child
line is drawn with: one number for all, or a rule per line (`Samples` in
`cluster.ts`). The page uses `lineSamples(unit)` (`view/engine.ts`): as many
segments as keep the polyline within 0.2 px of the cubic at both ends of the
morph, so a short U-turn takes one or two and a line across a hexagon about
twenty-five. `MorphLine.starts` says where each child line begins. A strand of K child lines has K × samples segments at
the end of its morph and `samples` at the start of the next, so the two
polylines of one curve differ by their sampling error at a level switch.
The tests compare points on the curves.

## Modules

| file | what it gives |
| --- | --- |
| `address.ts` | `Chain` (`chainFrom`, `periodicChain`, `seededChain`), `Node`, `across`, `childOf`, `parentOf` |
| `lattice.ts` | the hexagon lattice in integers: points, motions, `edgeEnds`, `crossingOn`, `inGap` |
| `borders.ts` | `Borders(rule, combination)`: `state(level)`, `composition(level, type)`, `lines`, `circuits` |
| `shape.ts` | `SCALE`, `INFLATION`, `handAt`, `clusterShape(type, hand)`, `Sim` |
| `canonical.ts` | `canonicalSim`, `internal`, `centreInCluster`, `hexagonInCluster`, `positionOf`, `chainThrough`: a hexagon's place from its address (`CANONICAL.md`) |
| `layout.ts` | `Layout(chain, level)`: `within(x, y, radius)`, `byKey`, `byCell`, `sim` |
| `curves.ts` | `lineShape`, `linePoint` |
| `cluster.ts` | `buildCluster` → `MorphCluster`: `from`, `to`, `tris`, `sides`, `crossings`, `cells`, `inner`, `strands`, `loops`; `carry` |
| `tiling.ts` | `MetaTiling(chain, borders, samples)`: `tiles(level, …)`, `morph(level)` → `MorphLevel` (`near`, `sim`, `back`), `keep` |
| `scene.ts` | `Camera`, `split`, `scaleAt`, `fadeAt`, `frameAt`, `fromMaterial`, `toMaterial`, `zoomTo`, `pan`; `AnchoredCamera` with `anchored`, `resolve`, `zoomAnchored`, `panAnchored`, `reanchor` |
| `strandId.ts` | `strandId`: the circuit a line belongs to, or open |
| `follow.ts` | `next`, `up`, `down`, `seat`, `posAt`; `Trail`: `advance`, `headAt`, `litIn`, `linesByLevel`, `hold`, `status` |
| `explorerLink.ts` | `worldChainOf`, `explorerZoomLevel`, `traceSeedOf`, `metaExplorerHref`: the view as a link to the Explorer |
| `check.ts` | `leastArea`, `leastMeshArea`, `outlineAt`, `inside` |
| `line.ts` | the infinite line's rule, combination and a chain |
| `debug/frames.ts` | writes SVG frames |
| `isotopy/` | `buildIsotopy`: a supertile's lines moved with none ever meeting; `firstContact`: whether lines moving in straight lines ever touch (ISOTOPY.md) |
| `debug/isotopyFrames.ts` | writes one supertile's morph, as drawn and as an isotopy, as a strip of SVG panels |

The page (`pages/MetaExplorerPage.tsx`) draws with the files in `view/`:

| file | what it gives |
| --- | --- |
| `view/local.ts` | `localCluster`: one cluster per (type, level) in the type's own frames; `fromXf`, `toXf`: the two maps that place it |
| `view/engine.ts` | `MetaEngine`: packed meshes, placed instances with colours, the anchored camera's tracks, the view's turn, the limits |
| `view/same.ts` | `fingerprint`, `same`, `groupSame`: which cached clusters are the same |
| `view/track.ts` | `resolveTrack`: the module's camera inside one level, from a track |
| `view/reroot.ts` | `rerootAt`: the chain through another supertile, and the lattice motion of each level's frame |
| `view/sample.ts` | the vertex shader's arithmetic on the CPU, for the tests |
| `view/followEngine.ts` | `Follower`: the trail over the engine's meshes, as segments to draw and the head per level |
| `view/meta.worker.ts`, `view/protocol.ts` | the engine in a worker |
| `view/glRenderer.ts` | WebGL2: both position sets as attributes, t as a uniform, one instance per supertile |
| `view/metaView.ts` | input, camera, frame loop, `window.__metaExplorer` |

A cluster's `from` and `to` are placed by different maps (`local.ts`), since
a hexagon's offset from its children differs from one supertile to the next.
`near(x, y, radius)` and `Layout.within` do not return when no supertile's
centre is within `radius`; callers pass at least 2·SCALE.

## Not done

- Only the hexagon tiles. The Spectre, Hat and Turtle shapes are not drawn.
