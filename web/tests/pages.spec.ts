import { test, expect } from '@playwright/test';
import { SITE_NAV, pagesNewestFirst } from '../src/lib/siteNav';

/** All pages: every page listed newest first, and the links go to the pages. */

test('lists every page newest first, and a link opens its page', async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('pages.html');

  await expect(page.getByRole('heading', { level: 1, name: 'All pages' })).toBeVisible();
  const rows = page.locator('.ap-row');
  await expect(rows).toHaveCount(SITE_NAV.length);

  const ids = await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-page-id')));
  const dates = await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-added') ?? ''));
  expect(new Set(ids)).toEqual(new Set(SITE_NAV.map((i) => i.id)));
  // Newest first, then the old pages under their own heading.
  expect(ids).toEqual([...pagesNewestFirst().map((i) => i.id), 'legacy']);
  const dated = dates.slice(0, -1);
  expect(dated).toEqual([...dated].sort().reverse());

  const newest = new Date(`${pagesNewestFirst()[0].added}T00:00:00Z`);
  const month = newest.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  await expect(page.locator('.ap-month h2').first()).toHaveText(month);
  await expect(page.locator('.ap-month h2').last()).toHaveText('Old');
  await expect(page.locator('a[data-nav-id="pages"]')).toHaveAttribute('aria-current', 'page');

  await page.locator('.ap-row a', { hasText: 'Routing matrices' }).click();
  await expect(page).toHaveURL(/routing\.html/);
  await expect(page.locator('a[data-nav-id="routing"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('rt-verdict')).toHaveAttribute('data-combo', '110000001', { timeout: 60000 });
  expect(errors).toEqual([]);
});

test('an older page is shown as current in the top bar', async ({ page }) => {
  await page.goto('tails.html');
  const tails = page.locator('nav a[data-nav-id="tails"]');
  await expect(tails).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('nav a[data-nav-id="pages"]')).toBeVisible();
  await expect(page.locator('footer a', { hasText: 'All pages' })).toHaveAttribute('href', /pages\.html$/);
});
