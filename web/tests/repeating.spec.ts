import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { backToTiles, someBack, type RepeatingData } from '../src/pages/repeating/data';

/**
 * Repeating metatiles: the count matches the data, every repeating
 * combination has a row, and each of the first three rows' links opens its
 * page on that rule and combination.
 */
test.use({
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const LONG = 120_000;
const data = JSON.parse(readFileSync(resolve(__dirname, '../public/data/repeating/repeating.json'), 'utf8')) as RepeatingData;
const all = data.rules.flatMap((r) => r.rows.map((x) => ({ rule: r.rule, ...x })));
const repeating = all.filter((x) => x.same);
const total = data.rules.reduce((a, r) => a + r.total, 0);

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
  return errors;
}

test('the counts, the rows, and both toggles match the data', async ({ page }) => {
  test.setTimeout(LONG * 2);
  const errors = watchErrors(page);
  await page.goto('repeating.html');
  const count = page.getByTestId('rp-count');
  await expect(count).toHaveAttribute('data-same', String(repeating.length), { timeout: LONG });
  await expect(count).toHaveAttribute('data-total', String(total));
  await expect(count).toHaveAttribute('data-mirror', String(all.filter((x) => x.mirror).length));
  await expect(count).toHaveAttribute('data-same-back', String(all.filter((x) => backToTiles(x.same)).length));
  await expect(count).toHaveAttribute('data-mirror-only', String(all.filter((x) => x.mirror && !x.same).length));
  for (const r of data.rules) {
    await expect(page.getByTestId(`rp-rule-${r.rule}`)).toHaveAttribute('data-same', String(r.rows.filter((x) => x.same).length));
  }
  const rows = page.getByTestId('rp-row');
  await expect(rows).toHaveCount(repeating.length);
  for (let i = 0; i < repeating.length; i++) {
    const v = repeating[i].same!;
    await expect(rows.nth(i)).toHaveAttribute('data-combo', repeating[i].combo);
    await expect(rows.nth(i)).toHaveAttribute('data-p', String(v.p));
    await expect(rows.nth(i)).toHaveAttribute('data-from', String(v.from));
    await expect(rows.nth(i)).toHaveAttribute('data-proved', 'true');
    await expect(rows.nth(i).getByTestId('rp-entry')).toHaveAttribute('data-entry', v.entry.join(','));
    await expect(rows.nth(i).getByTestId('rp-back-strip')).toHaveAttribute('data-back', v.back.map((b) => b ?? '').join(','));
    await expect(rows.nth(i).getByTestId('rp-thumb-level')).toHaveCount(v.from === 0 ? v.p : 1 + v.p);
    await expect(rows.nth(i).getByTestId('rp-digits').locator('.rp-digit').last()).toHaveAttribute('data-type', 'Gamma');
  }

  // up to reflection: other periods, and the table says so
  await page.getByTestId('rp-cmp-mirror').click();
  await expect(page).toHaveURL(/cmp=mirror/);
  const mirrored = all.filter((x) => x.mirror);
  await expect(rows).toHaveCount(mirrored.length);
  for (let i = 0; i < mirrored.length; i++) {
    await expect(rows.nth(i)).toHaveAttribute('data-p', String(mirrored[i].mirror!.p));
    await expect(rows.nth(i)).toHaveAttribute('data-proved', String(mirrored[i].mirror!.proved));
  }

  // filters
  await page.getByTestId('rp-only-some').click();
  await expect(rows).toHaveCount(all.filter((x) => someBack(x.mirror)).length);
  await page.getByTestId('rp-only-back').click();
  await expect(page).toHaveURL(/only=back/);
  await expect(page.getByTestId('rp-shown')).toHaveAttribute('data-count', String(all.filter((x) => backToTiles(x.mirror)).length));
  await page.getByTestId('rp-cmp-same').click();
  await page.getByTestId('rp-only-all').click();
  await expect(rows).toHaveCount(repeating.length);
  await expect(page).not.toHaveURL(/cmp=|only=/);
  expect(errors).toEqual([]);
});

for (const i of [0, 1, 2]) {
  test(`row ${i}: each link opens its page on the row's combination`, async ({ page }) => {
    test.skip(i >= repeating.length, 'fewer rows');
    test.setTimeout(LONG * 3);
    const { rule, combo } = repeating[i];
    await page.goto('repeating.html');
    const row = page.getByTestId('rp-row').nth(i);
    await expect(row).toHaveAttribute('data-combo', combo, { timeout: LONG });

    await row.getByTestId('rp-link-meta').click();
    await expect(page).toHaveURL(new RegExp(`meta\\.html\\?rule=${rule}&combo=${combo}`));
    await page.waitForFunction(([r, c]) => {
      const h = (window as unknown as { __metaExplorer?: { rule: string; combo: string; vertexCount: number } }).__metaExplorer;
      return !!h && h.rule === r && h.combo === c && h.vertexCount > 0;
    }, [rule, combo] as const, { timeout: LONG });
    await page.goBack();

    await page.getByTestId('rp-row').nth(i).getByTestId('rp-link-strong').click();
    await expect(page).toHaveURL(new RegExp(`strong\\.html\\?rule=${rule}&combo=${combo}`), { timeout: LONG });
    await expect(page.getByTestId('sh-circuits')).toHaveAttribute('data-combo', combo, { timeout: LONG });
    await expect(page.getByTestId('combo-code')).toHaveAttribute('data-code', new RegExp(`${rule}.*${combo}`));
    await page.goBack();

    await page.getByTestId('rp-row').nth(i).getByTestId('rp-link-explorer').click();
    await expect(page).toHaveURL(/#\/explorer\?/);
    await expect(page.getByTestId('combo-code')).toHaveAttribute('data-code', new RegExp(`${rule}.*${combo}`), { timeout: LONG });
  });
}
