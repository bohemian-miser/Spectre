/**
 * `AppShell` — the site-wide chrome (DESIGN.md §7.0).
 *
 * Every page entry wraps its page in this: a top bar with the Explorer, the
 * start page (`pages.html`, every page), the newest pages and the repo link,
 * and a footer with the repo, the start page and the
 * Smith–Myers–Kaplan–Goodman-Strauss paper. The current page is always in the
 * bar, added after "All pages" when it is not one of the newest.
 *
 * The shell is presentational only — no state, no data fetching — so pages stay
 * independently renderable in tests. On a narrow screen the newest pages scroll
 * sideways behind the two pinned links, starting scrolled to the current page.
 */

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import {
  ALL_PAGES,
  PAPER_TITLE,
  PAPER_URL,
  REPO_URL,
  PINNED_NAV,
  SITE_NAV,
  activeNavId,
  navHref,
  recentNav,
  type NavItem,
} from '../lib/siteNav';

export interface AppShellProps {
  /** Nav id to mark as current. Defaults to the current document path. */
  readonly active?: string | null;
  /** Deploy base; defaults to Vite's `BASE_URL` (`/Spectre/` in production). */
  readonly base?: string;
  /** Full-bleed pages (the explorer) opt out of the centered prose column. */
  readonly wide?: boolean;
  readonly children: ReactNode;
  readonly className?: string;
}

function NavLabel({ item }: { item: NavItem }): JSX.Element {
  return (
    <>
      <span className="long">{item.label}</span>
      <span className="short">{item.short}</span>
      {item.status === 'planned' && <em>soon</em>}
    </>
  );
}

function NavEntryLink(props: {
  item: NavItem;
  base: string;
  current: string | null;
}): JSX.Element {
  const { item, base, current } = props;
  if (item.status !== 'ready') {
    return (
      <span
        className="site-nav-link is-planned"
        title={`${item.blurb} (coming soon)`}
        aria-disabled="true"
        data-nav-id={item.id}
      >
        <NavLabel item={item} />
      </span>
    );
  }
  return (
    <a
      className={['site-nav-link', current === item.id ? 'is-active' : ''].filter(Boolean).join(' ')}
      href={navHref(item, base)}
      title={item.blurb}
      aria-current={current === item.id ? 'page' : undefined}
      data-nav-id={item.id}
    >
      <NavLabel item={item} />
    </a>
  );
}

function defaultBase(): string {
  // `import.meta.env` is defined by Vite (and by vitest's vite pipeline).
  const env = (import.meta as unknown as { env?: { BASE_URL?: string } }).env;
  return env?.BASE_URL ?? '/';
}

export function AppShell(props: AppShellProps): JSX.Element {
  const { active, base = defaultBase(), wide = false, children, className } = props;
  const current =
    active ?? (typeof window !== 'undefined' ? activeNavId(window.location.pathname) : null);
  const recentRef = useRef<HTMLUListElement>(null);
  const recent = recentNav(current);

  // On a narrow screen the newest pages scroll; bring the current one into view.
  useLayoutEffect(() => {
    const list = recentRef.current;
    const link = list?.querySelector<HTMLElement>('.site-nav-link.is-active');
    if (!list || !link || list.scrollWidth <= list.clientWidth) return;
    const right = link.offsetLeft + link.offsetWidth; // offsetParent is the list
    if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth;
  }, [current]);

  return (
    <div className={['site', wide ? 'is-wide' : '', className ?? ''].filter(Boolean).join(' ')}>
      <header className="site-header">
        <a className="site-brand" href={navHref(SITE_NAV[0], base)}>
          <svg className="site-brand-mark" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path
              d="M6.54 7.26 10.54 7.26 12.54 3.8 16 5.8 16 9.8 20 9.8 22 13.26 20 16.73 16 16.73 14 20.19 10 20.19 8 16.73 4 16.73 2 13.26Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          </svg>
          <span className="site-brand-name">Spectre tiles</span>
        </a>

        <nav className="site-nav" aria-label="Primary">
          <ul className="site-nav-pinned">
            {PINNED_NAV.map((item) => (
              <li key={item.id}>
                <NavEntryLink item={item} base={base} current={current} />
              </li>
            ))}
          </ul>
          <ul className="site-nav-recent" ref={recentRef}>
            {recent.map((item) => (
              <li key={item.id}>
                <NavEntryLink item={item} base={base} current={current} />
              </li>
            ))}
          </ul>
        </nav>

        <a
          className="site-repo"
          href={REPO_URL}
          rel="noreferrer noopener"
          title="Source on GitHub"
          aria-label="Source on GitHub"
        >
          <svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true">
            <path
              fill="currentColor"
              d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"
            />
          </svg>
        </a>
      </header>

      <main className="site-main">{children}</main>

      <footer className="site-footer">
        <span>
          Spectre tiling explorer ·{' '}
          <a href={navHref(ALL_PAGES, base)} data-footer-link="pages">
            {ALL_PAGES.label}
          </a>{' '}
          ·{' '}
          <a href={REPO_URL} rel="noreferrer noopener">
            source on GitHub
          </a>
        </span>
        <a href={PAPER_URL} rel="noreferrer noopener">
          {PAPER_TITLE}
        </a>
      </footer>
    </div>
  );
}

export default AppShell;
