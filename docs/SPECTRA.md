# Spectra: eigenvalues, diffraction and the dimension of every circuit

The [Spectra page](https://bohemian-miser.github.io/Spectre/spectra.html)
applies three standard tools for substitution tilings to the Spectre tiling
and its strands: the eigenvalues of the substitution matrix, the diffraction
of the tiling's points, and the eigenvalues of the matrix the
[depoked metatiles](research/depoke/DEPOKE.md) give for the strands. Every
number below is printed by

    cd web
    NODE_OPTIONS=--max-old-space-size=6000 node_modules/.bin/vite-node circuit-classes/spectra-report.ts

Code: `web/src/lib/spectra/` (exact polynomials and Q(√15) in `poly.ts` and
`quadratic.ts`, the tiling in `substitution.ts`, the circuits in
`circuitSpectrum.ts`, drawn patches in `geometry.ts`, Fourier sums in
`diffraction.ts`), the page in `web/src/pages/SpectraPage.tsx`. Tests:
`web/src/lib/spectra/__tests__/`.

## The substitution matrix

M[T][U] is the number of children of type U in a supertile of type T
(`SUPER_RULES`; Gamma's slot 2 is empty).

    det(xI − M) = x⁹ − 8x⁸ + 8x⁶ − x⁵ = (x − 1)x⁵(x + 1)(x² − 8x + 1)

From level 5 on, every tile count is a fixed combination of (4 + √15)ⁿ,
(4 − √15)ⁿ, 1 and (−1)ⁿ. The left eigenvector for 4 + √15, solved exactly in
Q(√15), is the frequency of each type:

| Type | Frequency | ≈ |
| --- | --- | --- |
| Gamma | 4 − √15 | 0.12702 |
| Delta | 4 − √15 | 0.12702 |
| Theta | 31 − 8√15 | 0.01613 |
| Lambda | 31 − 8√15 | 0.01613 |
| Xi | −58 + 15√15 | 0.09475 |
| Pi | −58 + 15√15 | 0.09475 |
| Sigma | 4 − √15 | 0.12702 |
| Phi | −54 + 14√15 | 0.22177 |
| Psi | 97 − 25√15 | 0.17542 |

Tests: Cayley–Hamilton for the characteristic polynomial; e_Delta Mⁿ equal
to the types counted in the drawn hexagon Delta supertile for n = 0 to 5;
fM = (4 + √15)f exactly.

## Diffraction

One point per Spectre of the level-n Delta supertile (the image of the
tile's own origin), and I(k) = |Σⱼ exp(−2πi k·xⱼ)|² / N on a grid of k. At a
Bragg peak I/N grows in proportion to N, so I/N² settles to a constant. The
brightest maxima at level 5 (34649 Spectres), each climbed to its top, and
the same peak at level 3 (the substitution reflects at every level, so
levels two apart are compared):

| kx | ky | I/N², level 3 | level 5 |
| --- | --- | --- | --- |
| 1.1527 | 0.0244 | 0.1932 | 0.1914 |
| −0.9745 | 0.6343 | 0.1973 | 0.1918 |
| 0.1782 | 0.6587 | 0.1734 | 0.1714 |
| −0.2159 | 0.6965 | 0.1318 | 0.1244 |
| −0.5873 | 0.5521 | 0.0392 | 0.0352 |
| 0.3838 | 0.3963 | 0.0377 | 0.0316 |
| −1.1403 | 0.2273 | 0.0296 | 0.0250 |
| 0.3961 | 0.6480 | 0.0110 | 0.0118 |

The median I/N over the grid is 0.082. Baake, Gähler, Mazáč and Sadun
proved that the diffraction is pure point and that the tiling is
[a cut-and-project set](https://arxiv.org/abs/2411.15503) from a
four-dimensional lattice with a window whose boundary is fractal.

Test: a square lattice gives I/N = N at integer k and 0 between.

## The circuits' matrix

When a combination's depoked metatiles repeat (level n₀ + p has those of
level n₀), the tile counts of their lines at levels n₀ + jp are Bʲv for an
integer matrix B (`catalogue.ts`). The line counts satisfy the minimal
polynomial of B on v; each circuit class's counts satisfy the shortest
divisor of it that they can (`minimalDivisor`). If ρ is that divisor's
largest root, a class grows by g = ρ^(1/p) per level, while widths grow by
√(4 + √15). So the dimension of its circuits is

    D = 2 ln g / ln(4 + √15).

Polynomials are factored over the integers. The search for linear and
quadratic factors is complete, so a remaining cubic is irreducible.

For every combination of rules 15, 128 and 258 the depoked metatiles
repeat. Grouped by the factors with roots other than 0 and ±1:

| Kind | Line factors | Circuit factors | g | D | Combinations | For example |
| --- | --- | --- | --- | --- | --- | --- |
| fractal | (x² − 34x + 1)(x² − 10x + 1) | (x² − 34x + 1) | 5.8284 | 1.7086 | 128: 1, 258: 1 | 128 · 011100000 |
| fractal | (x³ − 3x² − 15x − 1) | (x³ − 3x² − 15x − 1) | 5.6745 | 1.6826 | 128: 4, 258: 4 | 128 · 000000000 |
| filling | (x² − 62x + 1)(x² − 10x + 1) | · | 1 | 0 | 128: 6, 258: 4 | 128 · 000010000 |
| filling | (x² − 62x + 1) | · | 1 | 0 | 258: 2 | 258 · 001100110 |
| bounded | · | · | 1 | 0 | 15: 4, 128: 21, 258: 53 | 15 · 000000000 |

- **fractal**: circuits grow. The x² − 34x + 1 classes have period 2, and
  their root is (1 + √2)⁴, so g = 3 + 2√2. The cubic is irreducible, with
  discriminant 14580 = 2²·3⁶·5, which is not a square.
- **filling**: circuits keep their size, and the line counts have the root
  (4 + √15)² per two levels, the growth of the area. The strands that never
  close fill the plane. 128 · 010100000, the line of
  [FASS_THEOREM.md](FASS_THEOREM.md), is in the first filling group.
- **bounded**: every line keeps its size, so there are finitely many circuit
  sizes, as [CIRCUITS_15.md](CIRCUITS_15.md) found for rule 15.

The tiling's matrix has roots 4 ± √15, ±1 and 0 only. The cubic, (1 + √2)⁴
and (√2 + √3)², the root of x² − 10x + 1, come from the strands.

Rules containing class 0 (01346, 03456, 023468, 01234568) did not repeat
by level 16 in any combination tried. Their bundles of parallel lines round
corners keep widening (DEPOKE.md).

### Measured on drawn patches

The largest circuit of the drawn hexagon Delta supertile, built tile by
tile and traced, with R its radius of gyration. Measured D is
ln(L/L′)/ln(R/R′) against the last level with a larger circuit.

| Combination | Level | Largest circuit | R | Measured D | D |
| --- | --- | --- | --- | --- | --- |
| 128 · 000000000 | 4 | 149 | 9.89 | 1.711 | 1.6826 |
| 128 · 000000000 | 5 | 834 | 27.28 | 1.698 | 1.6826 |
| 128 · 000000000 | 6 | 4740 | 76.40 | 1.687 | 1.6826 |
| 258 · 000000110 | 4 | 168 | 9.83 | 1.642 | 1.6826 |
| 258 · 000000110 | 5 | 928 | 27.13 | 1.683 | 1.6826 |
| 258 · 000000110 | 6 | 5315 | 76.44 | 1.685 | 1.6826 |
| 128 · 011100000 | 5 | 2958 | 53.69 | 1.671 | 1.7086 |

Test: the largest circuits of 128 · 000000000 at levels 2 to 6 have 6, 27,
149, 834 and 4740 tiles, and satisfy the class's recurrence
x⁴ − 4x³ − 12x² + 14x + 1 = (x − 1)(x³ − 3x² − 15x − 1).

The page also fits the slope of the circularly averaged diffraction of the
largest circuit's crossings, which falls off like |k|^−D between the
circuit's size and its spacing. At level 6 the fitted slopes are −1.69,
−2.16 and −1.48 for the three combinations above. The range of scales is
little more than a decade, so this agrees only roughly.

## Open

- A proof of D as a Hausdorff dimension: the lines of the repeating
  metatiles as the pieces of a graph-directed construction (Mauldin and
  Williams), with B saying which pieces make up which.
- Rules with class 0: a matrix over bundles with widths as weights, whose
  growth would be polynomial.
- Circuits per tile of each class, from the frequencies above, and the
  share of tiles on circuits of each size.
- Diffraction of the tiles on one class of circuits, or on the lines that
  never close: Bragg peaks there would make that set a cut-and-project set
  of its own.
- Winding number and enclosed area of each class, exactly.
