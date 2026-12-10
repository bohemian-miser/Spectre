/**
 * The nav model is the contract future pages register against, so it is worth
 * pinning: ids are unique, hrefs respect the deploy base, and the active-entry
 * resolution matches how the built site is served (`/Spectre/legacy.html`).
 */
import { describe, expect, it } from 'vitest';
import {
  PAPER_URL,
  REPO_URL,
  ALL_PAGES,
  SITE_NAV,
  activeNavId,
  navHref,
  navItem,
  normalizeBase,
  oldPages,
  pagesNewestFirst,
  readyNav,
  topNav,
} from '../siteNav';

describe('siteNav', () => {
  it('lists the destinations in the order they were added, with unique ids', () => {
    expect(SITE_NAV.map((i) => i.id)).toEqual([
      'explorer',
      'tails',
      'map',
      'supertiles',
      'machine',
      'classifications',
      'rules',
      'lattice',
      'multiedge',
      'dimension',
      'centremap',
      'transducer',
      'circuits',
      'walker',
      'corners',
      'shapes',
      'topdown',
      'harmonics',
      'compare',
      'buildup',
      'period',
      'foundations',
      'limit',
      'line',
      'identify',
      'repeats',
      'breakdowns',
      'pieces',
      'hierarchies',
      'families',
      'ancestry',
      'certificate',
      'strong',
      'routing',
      'meta',
      'repeating',
      'climb',
      'depoke',
      'spectra',
      'proof',
      'stability',
      'attractors',
      'circuits-gallery',
      'meta-attractor',
      'legacy',
    ]);
    expect(new Set(SITE_NAV.map((i) => i.id)).size).toBe(SITE_NAV.length);
  });

  it('ships every destination', () => {
    expect(readyNav().map((i) => i.id)).toEqual([
      'explorer',
      'tails',
      'map',
      'supertiles',
      'machine',
      'classifications',
      'rules',
      'lattice',
      'multiedge',
      'dimension',
      'centremap',
      'transducer',
      'circuits',
      'walker',
      'corners',
      'shapes',
      'topdown',
      'harmonics',
      'compare',
      'buildup',
      'period',
      'foundations',
      'limit',
      'line',
      'identify',
      'repeats',
      'breakdowns',
      'pieces',
      'hierarchies',
      'families',
      'ancestry',
      'certificate',
      'strong',
      'routing',
      'meta',
      'repeating',
      'climb',
      'depoke',
      'spectra',
      'proof',
      'stability',
      'attractors',
      'circuits-gallery',
      'meta-attractor',
      'legacy',
    ]);
  });

  it('builds hrefs under the deploy base', () => {
    expect(normalizeBase('/Spectre')).toBe('/Spectre/');
    expect(normalizeBase('')).toBe('/');
    expect(navHref(navItem('explorer')!, '/Spectre/')).toBe('/Spectre/');
    expect(navHref(navItem('legacy')!, '/Spectre/')).toBe('/Spectre/legacy.html');
    expect(navHref(navItem('legacy')!, '/')).toBe('/legacy.html');
    // Missing trailing slash must not concatenate into `/Spectrelegacy.html`.
    expect(navHref(navItem('legacy')!, '/Spectre')).toBe('/Spectre/legacy.html');
  });

  it('resolves the active entry from a document path', () => {
    expect(activeNavId('/Spectre/')).toBe('explorer');
    expect(activeNavId('/')).toBe('explorer');
    expect(activeNavId('/Spectre/index.html')).toBe('explorer');
    expect(activeNavId('/Spectre/legacy.html')).toBe('legacy');
    expect(activeNavId('/Spectre/map.html')).toBe('map');
    expect(activeNavId('/Spectre/supertiles.html')).toBe('supertiles');
    expect(activeNavId('/Spectre/topdown.html')).toBe('topdown');
    expect(activeNavId('/Spectre/machine.html')).toBe('machine');
    expect(activeNavId('/Spectre/lattice.html')).toBe('lattice');
    expect(activeNavId('/Spectre/multiedge.html')).toBe('multiedge');
    expect(activeNavId('/Spectre/pages.html')).toBe('pages');
    expect(activeNavId('/Spectre/widgets.html')).toBeNull();
  });

  it('dates every page, in the order the list is in', () => {
    for (const item of SITE_NAV) expect(item.added).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const dated = SITE_NAV.filter((i) => !i.old).map((i) => i.added);
    expect(dated).toEqual([...dated].sort());
  });

  it('lists the pages newest first, with the old ones apart', () => {
    const newest = pagesNewestFirst();
    expect(newest.slice(0, 4).map((i) => i.id)).toEqual(['meta-attractor', 'circuits-gallery', 'attractors', 'stability']);
    expect(newest[newest.length - 1].id).toBe('explorer');
    expect(newest.map((i) => i.id)).not.toContain('legacy');
    expect(oldPages().map((i) => i.id)).toEqual(['legacy']);
    expect(newest.length + oldPages().length).toBe(SITE_NAV.length);
  });

  it('puts the explorer, all pages and the five newest in the top bar', () => {
    const recent = pagesNewestFirst().slice(0, 5).map((i) => i.id);
    expect(topNav('explorer').map((i) => i.id)).toEqual(['explorer', 'pages', ...recent]);
    expect(topNav('proof').map((i) => i.id)).toEqual(['explorer', 'pages', ...recent]);
    expect(topNav('pages').map((i) => i.id)).toEqual(['explorer', 'pages', ...recent]);
    // An older page goes first after the pinned links so it can be marked active.
    expect(topNav('tails').map((i) => i.id)).toEqual(['explorer', 'pages', 'tails', ...recent]);
    expect(topNav('legacy').map((i) => i.id)).toEqual(['explorer', 'pages', 'legacy', ...recent]);
    expect(topNav(null).map((i) => i.id)).toEqual(['explorer', 'pages', ...recent]);
    expect(navHref(ALL_PAGES, '/Spectre/')).toBe('/Spectre/pages.html');
  });

  it('points at the real repo and paper', () => {
    expect(REPO_URL).toMatch(/^https:\/\/github\.com\//);
    expect(PAPER_URL).toMatch(/^https:\/\//);
  });
});
