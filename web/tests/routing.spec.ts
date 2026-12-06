import { expect, test } from '@playwright/test';

/**
 * Routing matrices: every control drives the page. The combination picker
 * changes the verdict, both tables and the address; the level toggle changes
 * the pair table; "Compose" swaps the blocks for the two-level routing run
 * through the pieces of a level-4 supertile and the real one four levels up;
 * hovering a cell draws its strand on the supertile.
 */
const LONG = 60000;

test('the routing matrices answer every control', async ({ page }) => {
  test.setTimeout(LONG * 3);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !m.location().url.endsWith('favicon.ico') && !/favicon/.test(m.text())) errors.push(m.text()); });
  await page.goto('routing.html');
  const verdict = page.getByTestId('rt-verdict');
  await expect(verdict).toHaveAttribute('data-combo', '110000001', { timeout: LONG });
  await expect(verdict).toHaveAttribute('data-crossed', '34');
  await expect(verdict).toHaveAttribute('data-same', '15');
  await expect(page).toHaveURL(/rule=023468&combo=110000001&k=2/);

  // tables labelled with icons: 9 type rows, 15 edge-pair columns
  const pairs = page.getByTestId('rt-pairs-k');
  await expect(pairs.locator('tbody th .hexicon')).toHaveCount(9);
  await expect(pairs.locator('thead th .hexicon')).toHaveCount(15);
  await expect(page.getByTestId('rt-card-Gamma').locator('tbody th .hexicon')).toHaveCount(12);

  // hovering a pair cell draws the strands on the level-2 supertile
  await pairs.locator('td.is-on, td.is-off').first().hover();
  await expect(page.getByTestId('rt-pic-a-svg')).toHaveAttribute('data-level', '2');
  expect(Number(await page.getByTestId('rt-pic-a-svg').getAttribute('data-strand-tiles'))).toBeGreaterThan(0);

  // the level toggle redraws the pair table one level up
  const differ2 = await pairs.getAttribute('data-differ');
  await page.getByTestId('rt-k-1').click();
  await expect(pairs).toHaveAttribute('data-level', '1');
  await expect(page).toHaveURL(/k=1/);
  await expect(page.getByTestId('rt-unmatched')).toContainText('no crossing on the supertile edge');
  expect(await pairs.getAttribute('data-differ')).not.toBe(differ2);

  // hovering a route cell draws its strand
  await page.getByTestId('rt-Gamma-2-2-3').hover();
  await expect(page.getByTestId('rt-pic-b-svg')).toHaveAttribute('data-type', 'Gamma');
  await expect(page.getByTestId('rt-pic-b')).toContainText('enters on edge 2');

  // "Compose" runs the two-level routing through the pieces, beside the real strand four levels up
  await page.getByTestId('rt-compose').click();
  await expect(page.getByTestId('rt-blocks')).toHaveAttribute('data-compose', '1');
  await expect(page.getByTestId('rt-Theta-4')).toBeVisible();
  await expect(page.getByTestId('rt-agree')).toHaveAttribute('data-compose-same', '27');
  await expect(page.getByTestId('rt-agree')).toContainText('does not compose');
  await expect(page).toHaveURL(/compose=1/);
  await page.getByTestId('rt-Theta-through').locator('td.is-on, td.is-off').first().hover();
  await expect(page.getByTestId('rt-pic-b-svg')).toHaveAttribute('data-level', '2');
  expect(Number(await page.getByTestId('rt-pic-b-svg').getAttribute('data-strand-tiles'))).toBeGreaterThan(0);
  await page.getByTestId('rt-Theta-4').locator('td.is-on, td.is-off').first().hover();
  await expect(page.getByTestId('rt-pic-b-svg')).toHaveAttribute('data-level', '4');

  // the combination picker changes everything below it
  await page.getByRole('button', { name: 'Theta: next pairing' }).click();
  await page.getByTestId('shapes-combo-add').click();
  await expect(verdict).toHaveAttribute('data-combo', '120000001', { timeout: LONG });
  await expect(verdict).toHaveAttribute('data-same', '19');
  await expect(page.getByTestId('rt-agree')).toHaveAttribute('data-compose-same', '30');
  await expect(page).toHaveURL(/combo=120000001/);

  // the sweep covers every combination
  await expect(page.getByTestId('rt-sweep')).toHaveAttribute('data-total', '320');
  await expect(page.getByTestId('rt-sweep-note')).toHaveAttribute('data-composes', '148');
  expect(errors).toEqual([]);
});

test('a combination where routing composes says so', async ({ page }) => {
  await page.goto('routing.html?rule=023468&combo=000001001&k=2&compose=1');
  await expect(page.getByTestId('rt-agree')).toHaveAttribute('data-compose-same', '34', { timeout: LONG });
  await expect(page.getByTestId('rt-agree')).toContainText('here routing composes');
  await expect(page.locator('[data-testid$="-through"] td.is-off')).toHaveCount(0);
});

test('fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('routing.html?rule=023468&combo=140000001&k=2');
  await expect(page.getByTestId('rt-verdict')).toHaveAttribute('data-combo', '140000001', { timeout: LONG });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
