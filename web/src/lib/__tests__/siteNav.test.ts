/**
 * The nav model is the contract future pages register against, so it is worth
 * pinning: ids are unique, hrefs respect the deploy base, and the active-entry
 * resolution matches how the built site is served (`/Spectre/legacy.html`).
 */
import { describe, expect, it } from 'vitest';
import {
  PAPER_URL,
  REPO_URL,
  SITE_NAV,
  activeNavId,
  navHref,
  navItem,
  normalizeBase,
  readyNav,
} from '../siteNav';

describe('siteNav', () => {
  it('lists the destinations with unique ids', () => {
    expect(SITE_NAV.map((i) => i.id)).toEqual([
      'explorer',
      'tails',
      'classifications',
      'rules',
      'map',
      'supertiles',
      'topdown',
      'machine',
      'transducer',
      'walker',
      'lattice',
      'multiedge',
      'dimension',
      'centremap',
      'circuits',
      'corners',
      'shapes',
      'harmonics',
      'compare',
      'buildup',
      'foundations',
      'families',
      'period',
      'certificate',
      'strong',
      'routing',
      'line',
      'limit',
      'identify',
      'repeats',
      'pieces',
      'breakdowns',
      'hierarchies',
      'ancestry',
      'meta',
      'legacy',
    ]);
    expect(new Set(SITE_NAV.map((i) => i.id)).size).toBe(SITE_NAV.length);
  });

  it('ships every destination', () => {
    expect(readyNav().map((i) => i.id)).toEqual([
      'explorer',
      'tails',
      'classifications',
      'rules',
      'map',
      'supertiles',
      'topdown',
      'machine',
      'transducer',
      'walker',
      'lattice',
      'multiedge',
      'dimension',
      'centremap',
      'circuits',
      'corners',
      'shapes',
      'harmonics',
      'compare',
      'buildup',
      'foundations',
      'families',
      'period',
      'certificate',
      'strong',
      'routing',
      'line',
      'limit',
      'identify',
      'repeats',
      'pieces',
      'breakdowns',
      'hierarchies',
      'ancestry',
      'meta',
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
    expect(activeNavId('/Spectre/widgets.html')).toBeNull();
  });

  it('points at the real repo and paper', () => {
    expect(REPO_URL).toMatch(/^https:\/\/github\.com\//);
    expect(PAPER_URL).toMatch(/^https:\/\//);
  });
});
