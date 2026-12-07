/**
 * All pages: every page in `SITE_NAV`, newest first, under a heading per month,
 * with the old ones at the bottom. Dates come from `NavItem.added`.
 */
import { navHref, oldPages, pagesNewestFirst, type NavItem } from '../lib/siteNav';
import '../styles/pages.css';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const parts = (day: string) => day.split('-').map(Number);
const monthOf = (day: string) => {
  const [y, m] = parts(day);
  return `${MONTHS[m - 1]} ${y}`;
};
/** `6 Dec`, or `3 Aug 2026` where no month heading gives the year. */
const dayOf = (day: string, withYear: boolean) => {
  const [y, m, d] = parts(day);
  return `${d} ${MONTHS[m - 1].slice(0, 3)}${withYear ? ` ${y}` : ''}`;
};

function byMonth(items: readonly NavItem[]): [string, NavItem[]][] {
  const groups: [string, NavItem[]][] = [];
  for (const item of items) {
    const month = monthOf(item.added);
    const last = groups[groups.length - 1];
    if (last && last[0] === month) last[1].push(item);
    else groups.push([month, [item]]);
  }
  return groups;
}

function Rows(props: { items: readonly NavItem[]; base: string; withYear?: boolean }): JSX.Element {
  const { items, base, withYear = false } = props;
  return (
    <ol className="ap-list">
      {items.map((item) => (
        <li key={item.id} className="ap-row" data-page-id={item.id} data-added={item.added}>
          <time className="ap-date" dateTime={item.added}>
            {dayOf(item.added, withYear)}
          </time>
          <div className="ap-text">
            <a className="ap-name" href={navHref(item, base)}>
              {item.label}
            </a>
            <p className="ap-blurb">{item.blurb}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function AllPagesPage({ base = '/' }: { base?: string }): JSX.Element {
  return (
    <div className="ap-page">
      <h1>All pages</h1>
      <p className="ap-intro">Newest first, by the day each page was added.</p>
      {byMonth(pagesNewestFirst()).map(([month, items]) => (
        <section key={month} className="ap-month">
          <h2>{month}</h2>
          <Rows items={items} base={base} />
        </section>
      ))}
      <section className="ap-month">
        <h2>Old</h2>
        <Rows items={oldPages()} base={base} withYear />
      </section>
    </div>
  );
}
