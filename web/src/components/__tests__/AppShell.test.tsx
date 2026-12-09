// @vitest-environment jsdom
/**
 * Shell contract: the bar holds the explorer, all pages and the newest pages,
 * the current page is always in it and marked for a11y, and the footer links
 * all pages.
 */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AppShell } from '../AppShell';
import { REPO_URL, pagesNewestFirst } from '../../lib/siteNav';

afterEach(cleanup);

describe('AppShell', () => {
  it('shows the explorer, all pages and the five newest pages', () => {
    const { container } = render(
      <AppShell active="explorer" base="/Spectre/">
        <p>page</p>
      </AppShell>,
    );

    const ids = [...container.querySelectorAll('.site-nav [data-nav-id]')].map((n) =>
      n.getAttribute('data-nav-id'),
    );
    const recent = pagesNewestFirst()
      .slice(0, 5)
      .map((i) => i.id);
    expect(ids).toEqual(['explorer', 'pages', ...recent]);
    expect(recent).toEqual(['meta-attractor', 'circuits-gallery', 'attractors', 'stability', 'proof']);
    expect(container.querySelector('.site-more, .site-more-menu')).toBeNull();

    expect(container.querySelector('a[data-nav-id="explorer"]')?.getAttribute('href')).toBe('/Spectre/');
    expect(container.querySelector('a[data-nav-id="pages"]')?.getAttribute('href')).toBe(
      '/Spectre/pages.html',
    );
    expect(container.querySelector('a[data-nav-id="stability"]')?.getAttribute('href')).toBe(
      '/Spectre/stability.html',
    );
    // Older pages are reached through All pages, not the bar.
    expect(container.querySelector('.site-nav [data-nav-id="tails"]')).toBeNull();
  });

  it('adds the current page to the bar when it is not one of the newest', () => {
    const { container } = render(
      <AppShell active="tails" base="/Spectre/">
        <p>page</p>
      </AppShell>,
    );
    const links = [...container.querySelectorAll('.site-nav [data-nav-id]')];
    expect(links).toHaveLength(8);
    const tails = links[2];
    expect(tails.getAttribute('data-nav-id')).toBe('tails');
    expect(tails.getAttribute('href')).toBe('/Spectre/tails.html');
    expect(tails.getAttribute('aria-current')).toBe('page');
    expect(tails.classList.contains('is-active')).toBe(true);
  });

  it('links all pages from the footer', () => {
    const { container } = render(
      <AppShell active="routing" base="/Spectre/">
        <p>page</p>
      </AppShell>,
    );
    expect(container.querySelector('footer a[href="/Spectre/pages.html"]')?.textContent).toBe(
      'All pages',
    );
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
