// @vitest-environment jsdom
/**
 * Shell contract: every destination is present, live ones are links, unbuilt
 * ones are inert placeholders, and the current page is marked for a11y.
 */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AppShell } from '../AppShell';
import { REPO_URL } from '../../lib/siteNav';

afterEach(cleanup);

describe('AppShell', () => {
  it('renders the whole nav, linking only the pages that exist', () => {
    const { container } = render(
      <AppShell active="explorer" base="/Spectre/">
        <p>page</p>
      </AppShell>,
    );

    const ids = [...container.querySelectorAll('[data-nav-id]')].map((n) =>
      n.getAttribute('data-nav-id'),
    );
    expect(ids).toEqual(['explorer', 'tails', 'classifications', 'rules', 'map', 'supertiles', 'topdown', 'machine', 'transducer', 'walker', 'lattice', 'multiedge', 'dimension', 'centremap', 'circuits', 'corners', 'shapes', 'harmonics', 'compare', 'buildup', 'foundations', 'families', 'period', 'certificate', 'strong', 'routing', 'line', 'limit', 'identify', 'repeats', 'pieces', 'breakdowns', 'hierarchies', 'ancestry', 'meta', 'legacy']);

    const legacy = container.querySelector('a[data-nav-id="legacy"]');
    expect(legacy?.getAttribute('href')).toBe('/Spectre/legacy.html');

    // All seven destinations are live links now that the strand machine shipped too.
    const tails = container.querySelector('a[data-nav-id="tails"]');
    expect(tails?.getAttribute('href')).toBe('/Spectre/tails.html');
    const classifications = container.querySelector('a[data-nav-id="classifications"]');
    expect(classifications?.getAttribute('href')).toBe('/Spectre/classifications.html');
    const map = container.querySelector('a[data-nav-id="map"]');
    expect(map?.getAttribute('href')).toBe('/Spectre/map.html');
    const supertiles = container.querySelector('a[data-nav-id="supertiles"]');
    expect(supertiles?.getAttribute('href')).toBe('/Spectre/supertiles.html');
    const machine = container.querySelector('a[data-nav-id="machine"]');
    expect(machine?.getAttribute('href')).toBe('/Spectre/machine.html');
  });

  it('marks the active entry and keeps the repo + paper links', () => {
    const { container } = render(
      <AppShell active="legacy" base="/Spectre/">
        <p>page</p>
      </AppShell>,
    );
    expect(
      container.querySelector('[data-nav-id="legacy"]')?.getAttribute('aria-current'),
    ).toBe('page');
    expect(container.querySelector('[data-nav-id="explorer"]')?.getAttribute('aria-current')).toBe(
      null,
    );
    const hrefs = [...container.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain(REPO_URL);
    expect(hrefs.some((h) => h?.includes('arxiv'))).toBe(true);
  });

  it('renders its children inside <main>', () => {
    const { container } = render(
      <AppShell active="explorer">
        <p id="child">page</p>
      </AppShell>,
    );
    expect(container.querySelector('main#child, main #child')).not.toBeNull();
  });
});
