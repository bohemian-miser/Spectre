import { expect, test } from '@playwright/test';

/**
 * Strong harmonics: the edge view answers a hover, the matrix and the
 * circuit's counts appear, the 60 of 110000001 with pieces at level 2 is a
 * strong harmonic whose multiplied counts agree with the strand walked two
 * levels up, and the 303 of 140000001 with pieces at level 0 is not.
 */
const LONG = 120000;

test('the 60 of 110000001 is a strong harmonic at level 2', async ({ page }) => {
  test.setTimeout(LONG * 2);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !m.location().url.endsWith('favicon.ico')) errors.push(m.text()); });
  await page.goto('strong.html?combo=110000001&n=2&circuit=60@5');
  await expect(page.getByTestId('sh-verdict')).toHaveAttribute('data-strong', 'yes', { timeout: LONG });
  await expect(page.getByTestId('sh-matrix')).toHaveAttribute('data-lines', '107');
  await expect(page.getByTestId('sh-mv')).toHaveAttribute('data-sum', await page.getByTestId('sh-up').getAttribute('data-sum') ?? '');
  await expect(page.getByTestId('sh-compare')).toContainText('agree, line for line');
  await expect(page.getByTestId('sh-circuit')).toHaveAttribute('data-failing-tiles', '0');

  // hovering an edge of the tile highlights the same edge one and two levels up
  await page.getByTestId('sh-edge-2').hover({ force: true });
  await expect(page.getByTestId('sh-tile1')).toHaveAttribute('data-edge', '2');
  expect(Number(await page.getByTestId('sh-tile2').getAttribute('data-pieces'))).toBeGreaterThan(Number(await page.getByTestId('sh-tile1').getAttribute('data-pieces')));
  await expect(page.getByTestId('sh-edge-note')).toContainText('Edge 2');
  expect(errors).toEqual([]);
});

test('the 303 of 140000001 is not one at level 0, and its failing lines are drawn', async ({ page }) => {
  test.setTimeout(LONG * 2);
  await page.goto('strong.html?combo=140000001&n=0&circuit=303@4');
  await expect(page.getByTestId('sh-verdict')).toHaveAttribute('data-strong', 'no', { timeout: LONG });
  await expect(page.getByTestId('sh-matrix')).toHaveAttribute('data-lines', '17');
  expect(Number(await page.getByTestId('sh-circuit').getAttribute('data-failing-tiles'))).toBeGreaterThan(0);
  // switching the level of the pieces redraws the matrix
  await page.getByTestId('sh-n-1').click();
  await expect(page.getByTestId('sh-matrix')).toHaveAttribute('data-lines', '35', { timeout: LONG });
});
