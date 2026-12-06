import { expect, test } from '@playwright/test';

/**
 * The Certificate page: the six steps for 140000001's 57, with the numbers
 * the certificate pins, then the picker switched to 000000000 and to a
 * combination with no certificate drawn.
 */
test('walks through the 57 of 140000001 and its recurrence', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !m.location().url.endsWith('favicon.ico')) errors.push(m.text()); });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('certificate.html');

  // 1: the substitution matrix, Delta's counts and the factor x^2 - 8x + 1
  await expect(page.getByTestId('ce-matrix')).toBeVisible();
  await expect(page.getByTestId('ce-counts').locator('tbody tr')).toHaveCount(7);
  await expect(page.getByTestId('ce-charpoly')).toContainText('x² − 8x + 1');

  // 2: the circuit in its pieces, three arcs
  await expect(page.getByTestId('ce-circuit')).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId('ce-arcs').locator('tbody tr')).toHaveCount(3);

  // 3: one symbol and its image
  await expect(page.getByTestId('ce-symbol')).toBeVisible();
  await expect(page.getByTestId('ce-image')).toBeVisible();
  expect(Number(await page.getByTestId('ce-kids').getAttribute('data-count'))).toBeGreaterThan(1);
  await expect(page.getByTestId('ce-mrows').locator('tbody tr')).toHaveCount(3);

  // 4: the members' lengths against the build
  const members = page.getByTestId('ce-members');
  await expect(members).toContainText('3,090');
  await expect(members).toContainText('153,327');
  await expect(members).toContainText('7,662,954');

  // 5: the minimal polynomial and its check, every row agreeing
  await expect(page.getByTestId('ce-minpoly')).toContainText('x³ − 50x² + x − 9');
  const checks = page.getByTestId('ce-checks').locator('tbody tr');
  expect(await checks.count()).toBeGreaterThan(0);
  await expect(page.getByTestId('ce-checks').locator('.ce-bad')).toHaveCount(0);

  // 6: the 69 and the 5,181 of 120000001
  await expect(page.getByTestId('ce-strip-a')).toHaveAttribute('data-count', '9');
  expect(Number(await page.getByTestId('ce-strip-b').getAttribute('data-count'))).toBeGreaterThan(9);
  expect(errors).toEqual([]);
});

test('the picker switches the example, and says when none is drawn', async ({ page }) => {
  await page.goto('certificate.html?combo=000000000');
  await expect(page.getByTestId('ce-minpoly')).toContainText('x² − 20x + 1', { timeout: 30000 });
  await expect(page.getByTestId('ce-members')).toContainText('3,789');
  await page.goto('certificate.html?combo=010100000');
  await expect(page.getByTestId('ce-missing')).toBeVisible();
});
