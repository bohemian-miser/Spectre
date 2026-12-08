import { expect, test, type Page } from '@playwright/test';
import { LONG, settled } from './thresholdCheck';

/**
 * Meta (depoke), Depoked mode far out: the canvas keeps drawing to level 16
 * with no full metatile built past the first levels; Raw that far out builds
 * the full metatiles with a progress bar, and ✕ stops it; and a mismatch
 * between the two ways of depoking a level is shown with its debug text.
 */
test.use({
  viewport: { width: 1100, height: 820 },
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

interface Hook { level: number; t: number; vertexCount: number; depoke: boolean; held(): Promise<{ raw: number; rawCrossings: number; depoked: number }> }
const hook = <R>(page: Page, f: (h: Hook) => R | Promise<R>): Promise<R> => page.evaluate(`(${f.toString()})(window.__metaExplorer)`) as Promise<R>;
const levelNow = (page: Page): Promise<number> => hook(page, (h) => h.level + h.t);

async function open(page: Page, query = 'rule=258&combo=001010110'): Promise<void> {
  await page.goto(`depoke.html?${query}`);
  // the grid of metatiles above is drawn first; the canvas is driven once it is
  await expect(page.locator('[data-testid="dp-head"][data-level="5"]')).toHaveCount(1, { timeout: LONG });
  await expect(page.getByTestId('dp-building')).toHaveCount(0, { timeout: LONG });
  await page.addStyleTag({ content: '[data-testid=mx-host]:not(:fullscreen) { height: 360px !important; min-height: 0 !important; }' });
  await page.getByTestId('mx-canvas').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await settled(page);
}

/** Out to a whole level with the zoom buttons, half a level a click. */
async function outTo(page: Page, level: number): Promise<void> {
  while ((await levelNow(page)) < level - 1e-6) {
    const want = Math.min(level, Math.floor((await levelNow(page)) * 2 + 1e-6) / 2 + 0.5);
    await page.getByTestId('mx-out').click();
    await page.waitForFunction((w) => { const h = (window as never as { __metaExplorer: Hook }).__metaExplorer; return h.level + h.t >= w - 1e-6; }, want, { timeout: LONG });
  }
  await settled(page);
}

test('Depoked to level 16: the canvas keeps drawing and no full metatile is built past the first levels', async ({ page }) => {
  test.setTimeout(LONG * 8);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await open(page);
  await outTo(page, 4);
  const low = await hook(page, (h) => h.held());
  const report: string[] = [];
  for (const L of [8, 12, 16]) {
    const started = Date.now();
    await outTo(page, L);
    const held = await hook(page, (h) => h.held());
    const drawn = await hook(page, (h) => ({ vertices: h.vertexCount, depoke: h.depoke }));
    report.push(`level ${L}: ${drawn.vertices} vertices; full borders held: ${held.raw} levels, ${held.rawCrossings} crossings; depoked levels ${held.depoked}; ${Date.now() - started} ms`);
    expect(drawn.depoke).toBe(true);
    expect(drawn.vertices).toBeGreaterThan(1000);
    // flat: nothing full is built as the zoom goes out
    expect(held.raw).toBe(low.raw);
    expect(held.rawCrossings).toBe(low.rawCrossings);
  }
  console.log(`held at level 4: ${low.raw} full levels (${low.rawCrossings} crossings)\n  ${report.join('\n  ')}`);
  expect(low.raw).toBeLessThanOrEqual(2);
  expect(errors).toEqual([]);
});

test('Raw far out: a progress bar while the full metatiles are built, and ✕ stops it and stays Depoked', async ({ page }) => {
  test.setTimeout(LONG * 4);
  await open(page);
  await outTo(page, 7);
  await page.getByTestId('dp-view-raw').click();
  const progress = page.getByTestId('dp-raw-progress');
  await expect(progress).toBeVisible({ timeout: LONG });
  expect(page.workers().some((w) => /rawBuild/.test(w.url()))).toBe(true);
  // it moves
  await expect.poll(async () => Number(await progress.getAttribute('data-level')) * 9 + Number(await progress.getAttribute('data-done')), { timeout: LONG }).toBeGreaterThan(9);
  await page.getByTestId('dp-raw-cancel').click();
  await expect(progress).toHaveCount(0);
  await expect(page.getByTestId('dp-view-depoked')).toHaveAttribute('aria-pressed', 'true');
  expect(await hook(page, (h) => h.depoke)).toBe(true);
  await expect.poll(() => page.workers().some((w) => /rawBuild/.test(w.url()))).toBe(false);
});

test('a level whose two depokings differ shows a warning and copies its debug text', async ({ page, context }) => {
  test.setTimeout(LONG * 2);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => { (window as never as { __depokeMismatchAt: number }).__depokeMismatchAt = 2; });
  await page.goto('depoke.html?rule=258&combo=001010110');
  const warning = page.getByTestId('dp-mismatch');
  await expect(warning).toBeVisible({ timeout: LONG });
  await expect(warning).toHaveAttribute('data-level', '2');
  await page.getByTestId('dp-copy-debug').click();
  await expect(page.getByTestId('dp-copy-debug')).toHaveText('Copied');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('rule 258 combo 001010110');
  expect(text).toContain('level 2');
  expect(text).toMatch(/build \S+/);
  expect(text).toMatch(/perEdge \[/);
});

test('no warning when the two depokings agree', async ({ page }) => {
  test.setTimeout(LONG * 2);
  await page.goto('depoke.html?rule=258&combo=001010110');
  await expect(page.locator('[data-testid="dp-head"][data-level="5"]')).toHaveCount(1, { timeout: LONG });
  await expect(page.getByTestId('dp-mismatch')).toHaveCount(0);
});
