/**
 * Site navigation model (DESIGN.md §7.0 "Shell & navigation").
 *
 * Pure data + string helpers so the shell can be rendered and tested without a
 * DOM, and so a page that does not exist yet can still declare itself.
 *
 * DEVIATION FROM DESIGN.md §8.1 (documented in the stage-3 report): the site is
 * built as multiple Vite HTML entries rather than a `createHashRouter`, which
 * is why nav targets are `.html` files instead of `#/route` paths. The URL
 * *state* codec (§9.2) is untouched: the explorer still owns
 * `#/explorer?v=1&…` inside whichever document it is served from.
 */

export type NavStatus = 'ready' | 'planned';

export interface NavItem {
  /** Stable id; also what `AppShell active=` takes. */
  readonly id: string;
  readonly label: string;
  /** Compact label the top bar switches to when the full row will not fit. */
  readonly short: string;
  /**
   * Vite HTML entry, relative to the deploy base. `''` is the base itself
   * (`index.html`), which is the Explorer.
   */
  readonly entry: string;
  /** `planned` renders as a non-link placeholder until the page ships. */
  readonly status: NavStatus;
  /** Day the page's `<entry>.html` was first committed, `YYYY-MM-DD`. */
  readonly added: string;
  /** One sentence: what you can do or see on the page. */
  readonly blurb: string;
  /** Kept for reference; listed apart from the rest and never in the top bar. */
  readonly old?: boolean;
}

/**
 * The nav, in the order the pages were added. A new page goes at the end
 * (before the old ones) with the day its `<entry>.html` was first committed:
 * `git log --diff-filter=A --format=%as -- web/<entry>.html | tail -1`.
 */
export const SITE_NAV: readonly NavItem[] = Object.freeze([
  {
    id: 'explorer',
    label: 'Explorer',
    short: 'Explorer',
    entry: '',
    status: 'ready',
    added: '2025-09-29',
    blurb: 'Pick an edge rule and see the loops it draws on a Spectre tiling.',
  },
  {
    id: 'tails',
    label: 'The Tails Problem',
    short: 'Tails',
    entry: 'tails.html',
    status: 'ready',
    added: '2026-08-03',
    blurb: 'Step through why only eight sets of seams close into loops on the Spectre tiling.',
  },
  {
    id: 'map',
    label: 'Infinite Map',
    short: 'Map',
    entry: 'map.html',
    status: 'ready',
    added: '2026-08-04',
    blurb: 'Pan and zoom across a Spectre tiling that never ends.',
  },
  {
    id: 'supertiles',
    label: 'Supertiles',
    short: 'Supertiles',
    entry: 'supertiles.html',
    status: 'ready',
    added: '2026-08-28',
    blurb: 'Pull a supertile apart into the smaller tiles it is built from, one level at a time.',
  },
  {
    id: 'machine',
    label: 'Strand machine',
    short: 'Machine',
    entry: 'machine.html',
    status: 'ready',
    added: '2026-09-19',
    blurb: 'Walk a strand one tile at a time and see which joins the edge labels allow.',
  },
  {
    id: 'classifications',
    label: 'Classifications',
    short: 'Classes',
    entry: 'classifications.html',
    status: 'ready',
    added: '2026-09-27',
    blurb: 'See every edge-rule combination sorted by the kind of pattern it draws.',
  },
  {
    id: 'rules',
    label: 'Rules & isomorphism',
    short: 'Rules',
    entry: 'rules.html',
    status: 'ready',
    added: '2026-09-27',
    blurb: 'See which edge rules on the different tile shapes draw the same patterns.',
  },
  {
    id: 'lattice',
    label: 'Flow lattice',
    short: 'Lattice',
    entry: 'lattice.html',
    status: 'ready',
    added: '2026-10-17',
    blurb: 'Give each hexagon edge a direction, then click a point in the lattice to draw its circuit.',
  },
  {
    id: 'multiedge',
    label: 'Multi-edge',
    short: 'Multi-edge',
    entry: 'multiedge.html',
    status: 'ready',
    added: '2026-10-23',
    blurb: 'Draw circuits on the hexagons when an edge can carry any number of strands.',
  },
  {
    id: 'dimension',
    label: 'Dimension',
    short: 'Dimension',
    entry: 'dimension.html',
    status: 'ready',
    added: '2026-10-24',
    blurb: "See how fast each rule's strands grow as the supertile level goes up.",
  },
  {
    id: 'centremap',
    label: 'Centre map',
    short: 'Centres',
    entry: 'centremap.html',
    status: 'ready',
    added: '2026-10-25',
    blurb: 'Compare combinations by where the centres of their circuits fall.',
  },
  {
    id: 'transducer',
    label: 'Neighbour machine',
    short: 'Neighbours',
    entry: 'transducer.html',
    status: 'ready',
    added: '2026-10-25',
    blurb: "Step through a machine that finds a tile's neighbour from the tile's address alone.",
  },
  {
    id: 'circuits',
    label: 'Circuits',
    short: 'Circuits',
    entry: 'circuits.html',
    status: 'ready',
    added: '2026-10-25',
    blurb: 'Pick a rule and see every kind of circuit it makes, grouped into families.',
  },
  {
    id: 'walker',
    label: 'Circuit walker',
    short: 'Walker',
    entry: 'walker.html',
    status: 'ready',
    added: '2026-10-27',
    blurb: 'Walk a strand across the hexagon tiling, tile by tile, until it closes into a circuit.',
  },
  {
    id: 'corners',
    label: 'Corners',
    short: 'Corners',
    entry: 'corners.html',
    status: 'ready',
    added: '2026-10-28',
    blurb: 'See how many sides a circuit has, counted from its corners and from polygons fitted to it.',
  },
  {
    id: 'shapes',
    label: 'Shapes',
    short: 'Shapes',
    entry: 'shapes.html',
    status: 'ready',
    added: '2026-10-28',
    blurb: 'Group circuits by shape, however they are turned or mirrored.',
  },
  {
    id: 'topdown',
    label: 'Top-down',
    short: 'Top-down',
    entry: 'topdown.html',
    status: 'ready',
    added: '2026-10-29',
    blurb: 'Select part of a tiling and replace each tile with its supertile, one level at a time.',
  },
  {
    id: 'harmonics',
    label: 'Harmonics',
    short: 'Harmonics',
    entry: 'harmonics.html',
    status: 'ready',
    added: '2026-10-29',
    blurb: 'See which circuits of a combination become the same circuit two levels up.',
  },
  {
    id: 'compare',
    label: 'Compare',
    short: 'Compare',
    entry: 'compare.html',
    status: 'ready',
    added: '2026-10-29',
    blurb: 'Put two circuits side by side and compare their shapes level by level.',
  },
  {
    id: 'buildup',
    label: 'Build-up',
    short: 'Build-up',
    entry: 'buildup.html',
    status: 'ready',
    added: '2026-10-30',
    blurb: "Build a combination's supertiles one level at a time and see which circuits close at each.",
  },
  {
    id: 'period',
    label: 'Every other level',
    short: 'Period',
    entry: 'period.html',
    status: 'ready',
    added: '2026-10-30',
    blurb: 'Compare supertile borders level by level and see where they repeat every second level.',
  },
  {
    id: 'foundations',
    label: 'Foundations',
    short: 'Foundations',
    entry: 'foundations.html',
    status: 'ready',
    added: '2026-10-30',
    blurb: 'For each combination of rule 023468, see its smallest circuits and the bigger ones grown from them.',
  },
  {
    id: 'limit',
    label: 'Limit shape',
    short: 'Limit',
    entry: 'limit.html',
    status: 'ready',
    added: '2026-10-30',
    blurb: 'Watch supertile outlines shrink level by level towards one fractal shape.',
  },
  {
    id: 'line',
    label: 'The infinite line',
    short: 'Line',
    entry: 'line.html',
    status: 'ready',
    added: '2026-10-31',
    blurb: 'Follow a step-by-step proof that one rule draws a single strand through the whole tiling.',
  },
  {
    id: 'identify',
    label: 'Identify a strand',
    short: 'Identify',
    entry: 'identify.html',
    status: 'ready',
    added: '2026-10-31',
    blurb: 'Pick a tile and follow its strand up the levels to the circuit it closes into.',
  },
  {
    id: 'repeats',
    label: 'Repeats',
    short: 'Repeats',
    entry: 'repeats.html',
    status: 'ready',
    added: '2026-11-29',
    blurb: 'See a circuit written as a sequence of turns and cut into its longest repeated stretches.',
  },
  {
    id: 'breakdowns',
    label: 'Breakdowns',
    short: 'Breakdowns',
    entry: 'breakdowns.html',
    status: 'ready',
    added: '2026-11-30',
    blurb: "Sort a rule's circuits by their symmetry and by how they split into repeated pieces.",
  },
  {
    id: 'pieces',
    label: 'Pieces',
    short: 'Pieces',
    entry: 'pieces.html',
    status: 'ready',
    added: '2026-11-30',
    blurb: "Cut one combination's circuits into pieces and see which pieces they share.",
  },
  {
    id: 'hierarchies',
    label: 'Hierarchies',
    short: 'Hierarchies',
    entry: 'hierarchies.html',
    status: 'ready',
    added: '2026-12-05',
    blurb: 'See every stack of supertiles a circuit can sit in, and what is left when you remove the bottom layers.',
  },
  {
    id: 'families',
    label: 'Families',
    short: 'Families',
    entry: 'families.html',
    status: 'ready',
    added: '2026-12-06',
    blurb: 'For each combination of rule 023468, see its families of circuits and what is known about each.',
  },
  {
    id: 'ancestry',
    label: 'Ancestry',
    short: 'Ancestry',
    entry: 'ancestry.html',
    status: 'ready',
    added: '2026-12-06',
    blurb: "Colour a circuit's tiles by how many different ways each one is built from supertiles.",
  },
  {
    id: 'certificate',
    label: 'Certificate',
    short: 'Certificate',
    entry: 'certificate.html',
    status: 'ready',
    added: '2026-12-06',
    blurb: 'Work through how a chain of ever-larger circuits gets the formula that predicts its growth.',
  },
  {
    id: 'strong',
    label: 'Strong harmonics',
    short: 'Strong',
    entry: 'strong.html',
    status: 'ready',
    added: '2026-12-06',
    blurb: 'Pick a circuit and check, tile by tile, whether its strand comes out in the right place two levels up.',
  },
  {
    id: 'routing',
    label: 'Routing matrices',
    short: 'Routing',
    entry: 'routing.html',
    status: 'ready',
    added: '2026-12-06',
    blurb: 'See which edge a strand leaves a supertile by, for each edge it enters on.',
  },
  {
    id: 'meta',
    label: 'Meta Explorer',
    short: 'Meta',
    entry: 'meta.html',
    status: 'ready',
    added: '2026-12-07',
    blurb: 'Zoom out through the hexagon tiling and watch each cluster of hexagons become one hexagon.',
  },
  {
    id: 'repeating',
    label: 'Repeating metatiles',
    short: 'Repeating',
    entry: 'repeating.html',
    status: 'ready',
    added: '2026-12-07',
    blurb: 'List the combinations whose nine metatiles come back every p levels, with the period and the level it starts at.',
  },
  {
    id: 'climb',
    label: 'Climb',
    short: 'Climb',
    entry: 'climb.html',
    status: 'ready',
    added: '2026-12-08',
    blurb: 'Pick a line of a metatile and light up every line it is part of in the levels above, over every parent or along one chain.',
  },
  {
    id: 'depoke',
    label: 'Meta (depoke)',
    short: 'Depoke',
    entry: 'depoke.html',
    status: 'ready',
    added: '2026-12-08',
    blurb: 'Step through taking the pokes out of the metatiles, then see the whole tiling drawn from what is left.',
  },
  {
    id: 'spectra',
    label: 'Spectra',
    short: 'Spectra',
    entry: 'spectra.html',
    status: 'ready',
    added: '2026-12-08',
    blurb: 'Eigenvalues of the substitution, diffraction of the tiling, and the exact growth rate and dimension of every circuit.',
  },
  {
    id: 'proof',
    label: 'Proof',
    short: 'Proof',
    entry: 'proof.html',
    status: 'ready',
    added: '2026-12-09',
    blurb: 'The whole argument in short looping films: metatiles, depoking, corner circles, commutation, where circuits close, and infinite lines.',
  },
  {
    id: 'stability',
    label: 'Stability',
    short: 'Stability',
    entry: 'stability.html',
    status: 'ready',
    added: '2026-12-09',
    blurb: 'For every hexagon combination, how many levels its reduced metatiles take to repeat.',
  },
  {
    id: 'attractors',
    label: 'Attractors',
    short: 'Attractors',
    entry: 'attractors.html',
    status: 'ready',
    added: '2026-12-09',
    blurb: 'The 13 cycles the reduced metatiles of all 1,953,569 hexagon combinations fall into, each drawn with its circuits and line fates; look up any combination.',
  },
  {
    id: 'circuits-gallery',
    label: 'Circuits gallery',
    short: 'Gallery',
    entry: 'circuits-gallery.html',
    status: 'ready',
    added: '2026-12-09',
    blurb: 'Every one of the 141 circuit classes of the attractors, drawn in the tiling and in its reduced metatiles; type a combination to draw its own.',
  },
  {
    id: 'meta-attractor',
    label: 'Meta attractor',
    short: 'Meta attractor',
    entry: 'meta-attractor.html',
    status: 'ready',
    added: '2026-12-09',
    blurb: 'Pick one of the 13 attractors: its metatiles, each opened large, and the depoked tiling of a combination that reaches it.',
  },
  {
    id: 'legacy',
    label: 'Legacy p5 app',
    short: 'Legacy',
    entry: 'legacy.html',
    status: 'ready',
    added: '2026-08-03',
    blurb: 'The first version of the explorer, as it was before the rebuild.',
    old: true,
  },
] as const);

/** The start page that lists every page above. Not itself in `SITE_NAV`. */
export const ALL_PAGES: NavItem = Object.freeze({
  id: 'pages',
  label: 'All pages',
  short: 'All pages',
  entry: 'pages.html',
  status: 'ready',
  added: '2026-12-06',
  blurb: 'Every page on the site, newest first.',
});

/** How many of the newest pages the top bar shows. */
export const RECENT_COUNT = 5;

export const REPO_URL = 'https://github.com/bohemian-miser/Spectre';

/** Smith, Myers, Kaplan & Goodman-Strauss, "A chiral aperiodic monotile". */
export const PAPER_URL = 'https://arxiv.org/abs/2305.17743';
export const PAPER_TITLE = 'Smith, Myers, Kaplan & Goodman-Strauss — “A chiral aperiodic monotile”';

/** Normalize a deploy base (`import.meta.env.BASE_URL`) to a trailing slash. */
export function normalizeBase(base: string): string {
  if (!base) return '/';
  return base.endsWith('/') ? base : `${base}/`;
}

/** Absolute href for a nav item under a deploy base (`/Spectre/` in prod). */
export function navHref(item: NavItem, base = '/'): string {
  return `${normalizeBase(base)}${item.entry}`;
}

export function navItem(id: string): NavItem | undefined {
  if (id === ALL_PAGES.id) return ALL_PAGES;
  return SITE_NAV.find((i) => i.id === id);
}

/**
 * Which nav entry a document path belongs to. `/Spectre/`, `/Spectre/index.html`
 * and `/` all resolve to the explorer; unknown paths return `null` so the shell
 * simply highlights nothing (the dev gallery, for instance).
 */
export function activeNavId(pathname: string): string | null {
  const file = pathname.split('/').pop() ?? '';
  if (file === '' || file === 'index.html') return 'explorer';
  if (file === ALL_PAGES.entry) return ALL_PAGES.id;
  const hit = SITE_NAV.find((i) => i.entry !== '' && i.entry === file);
  return hit ? hit.id : null;
}

/** Nav entries that are live, in nav order — what the shell links to. */
export function readyNav(): readonly NavItem[] {
  return SITE_NAV.filter((i) => i.status === 'ready');
}

/**
 * Live pages other than the old ones, newest first. Pages added on the same day
 * keep their `SITE_NAV` order, reversed, so the later one comes first.
 */
export function pagesNewestFirst(): readonly NavItem[] {
  return readyNav()
    .map((item, i) => ({ item, i }))
    .filter(({ item }) => !item.old)
    .sort((a, b) => (a.item.added === b.item.added ? b.i - a.i : a.item.added < b.item.added ? 1 : -1))
    .map(({ item }) => item);
}

/** The old pages, kept at the bottom of the start page. */
export function oldPages(): readonly NavItem[] {
  return readyNav().filter((i) => i.old);
}

/** The two links the top bar always starts with. */
export const PINNED_NAV: readonly NavItem[] = Object.freeze([SITE_NAV[0], ALL_PAGES]);

/**
 * The top bar after the pinned links: the `RECENT_COUNT` newest pages. When the
 * current page is not one of them it goes first, so it can be shown as active
 * and is in view without scrolling on a phone.
 */
export function recentNav(current: string | null): readonly NavItem[] {
  const pinned = new Set(PINNED_NAV.map((i) => i.id));
  const recent = pagesNewestFirst()
    .filter((i) => !pinned.has(i.id))
    .slice(0, RECENT_COUNT);
  const extra = current ? navItem(current) : undefined;
  if (!extra || extra.status !== 'ready' || pinned.has(extra.id) || recent.includes(extra)) return recent;
  return [extra, ...recent];
}

/** The whole top bar: the pinned links, then `recentNav`. */
export function topNav(current: string | null): readonly NavItem[] {
  return [...PINNED_NAV, ...recentNav(current)];
}
