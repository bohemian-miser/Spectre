import { expect, test, type Page } from '@playwright/test';

/**
 * Meta Explorer: the combination picker keeps its size whatever the zoom,
 * and can be folded to one line, which the canvas then takes.
 */
test.use({
  viewport: { width: 1100, height: 820 },
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const LONG = 120_000;
const WHEEL = Math.log(1.0015) / Math.log(Math.sqrt(4 + Math.sqrt(15)));

async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => { const h = (window as never as { __metaExplorer?: { camera: unknown; vertexCount: number; busy: boolean } }).__metaExplorer; return !!h && h.camera !== null && h.vertexCount > 0 && !h.busy; }, null, { timeout: LONG });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
}

const size = async (page: Page, id: string): Promise<{ w: number; h: number }> => {
  const b = (await page.getByTestId(id).boundingBox())!;
  return { w: Math.round(b.width), h: Math.round(b.height) };
};

test('the picker is the same size at level 12 as at level 0, with the cache panel open', async ({ page }) => {
  test.setTimeout(LONG * 4);
  await page.goto('meta.html?rule=128&combo=010100000');
  await settled(page);
  await page.getByTestId('mx-cache-toggle').click();
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await settled(page);
  const before = { bar: await size(page, 'combo-bar'), canvas: await size(page, 'mx-canvas'), doc: await page.evaluate(() => document.documentElement.scrollWidth) };
  const sizes: string[] = [];
  for (let i = 0; i < 24; i++) {
    await page.mouse.wheel(0, 0.5 / WHEEL);
    await settled(page);
    // every level's column in the panel, where the panel offers to hide some
    const all = page.getByTestId('mx-cache-all');
    if ((await all.count()) && !(await all.isChecked())) { await all.check(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); }
    if (i % 4 === 3) { const s = await size(page, 'combo-bar'); sizes.push(`level ${(i + 1) / 2}: ${s.w}×${s.h}`); }
  }
  const level = await page.evaluate(() => (window as never as { __metaExplorer: { camera: { level: number } } }).__metaExplorer.camera.level);
  expect(level).toBeGreaterThan(11.9);
  const after = { bar: await size(page, 'combo-bar'), canvas: await size(page, 'mx-canvas'), doc: await page.evaluate(() => document.documentElement.scrollWidth) };
  console.log(`picker ${before.bar.w}×${before.bar.h} at level 0; ${sizes.join(', ')}; page width ${before.doc} then ${after.doc}`);
  expect.soft(after.bar, 'the picker\'s size').toEqual(before.bar);
  expect.soft(after.canvas, 'the canvas\'s size').toEqual(before.canvas);
  expect.soft(after.doc, 'the page\'s width').toBe(before.doc);
});

test('the picker folds to one line, the canvas keeps its size, and the choice is remembered', async ({ page }) => {
  test.setTimeout(LONG * 2);
  await page.goto('meta.html');
  await settled(page);
  const toggle = page.getByTestId('mx-tiles-toggle');
  await expect(toggle).toHaveText('Hide tiles');
  await expect(page.getByTestId('combo-tiles')).toBeVisible();
  const open = { bar: await size(page, 'mx-combo'), canvas: await size(page, 'mx-canvas') };
  await toggle.click();
  await expect(toggle).toHaveText('Show tiles');
  await expect(page.getByTestId('combo-tiles')).toHaveCount(0);
  // one line is left: the code and the steppers
  await expect(page.getByTestId('combo-code')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next combination' })).toBeVisible();
  await settled(page);
  const folded = { bar: await size(page, 'mx-combo'), canvas: await size(page, 'mx-canvas') };
  expect(folded.bar.h).toBeLessThan(70);
  expect(open.bar.h - folded.bar.h).toBeGreaterThan(100);
  // the canvas is nearly the window's height, with the picker open or folded
  expect(folded.canvas.h).toBe(open.canvas.h);
  expect(open.canvas.h).toBeGreaterThanOrEqual(Math.floor(0.85 * page.viewportSize()!.height));
  // stepping still works folded, and redraws
  const host = page.getByTestId('mx-host');
  const before = await host.getAttribute('data-combo');
  await page.getByRole('button', { name: 'Next combination' }).click();
  await expect.poll(async () => host.getAttribute('data-combo')).not.toBe(before);
  // remembered across a reload
  await page.reload();
  await settled(page);
  await expect(page.getByTestId('mx-tiles-toggle')).toHaveText('Show tiles');
  await expect(page.getByTestId('combo-tiles')).toHaveCount(0);
  await page.getByTestId('mx-tiles-toggle').click();
  await expect(page.getByTestId('combo-tiles')).toBeVisible();
  expect((await size(page, 'mx-canvas')).h).toBe(open.canvas.h);
});

test('Full screen: the canvas fills the screen with its tools on it, and Esc is offered', async ({ page }) => {
  test.setTimeout(LONG * 2);
  await page.goto('meta.html?rule=128&combo=010100000');
  await settled(page);
  const before = await size(page, 'mx-canvas');
  await page.getByTestId('mx-full').click();
  await expect(page.getByTestId('mx-full')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('mx-full-hint')).toHaveText('Esc to leave');
  expect(await page.evaluate(() => document.fullscreenElement?.getAttribute('data-testid'))).toBe('mx-host');
  await settled(page);
  const view = page.viewportSize()!;
  const filled = await size(page, 'mx-canvas');
  expect(filled.w).toBeGreaterThanOrEqual(view.width);
  expect(filled.h).toBeGreaterThanOrEqual(view.height);
  // drawn at the new size, and the tools are still there
  expect(await page.evaluate(() => { const c = document.querySelector('[data-testid=mx-canvas]') as HTMLCanvasElement; return c.width >= c.clientWidth && c.height >= c.clientHeight; })).toBe(true);
  for (const id of ['mx-in', 'mx-out', 'mx-readout', 'mx-follow']) await expect(page.getByTestId(id)).toBeVisible();
  await page.getByTestId('mx-out').click();
  await settled(page);
  await expect(page.getByTestId('mx-readout')).toHaveText(/level 0 → 1, 50%/);
  await page.getByTestId('mx-full').click();
  await expect(page.getByTestId('mx-full')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('mx-full-hint')).toHaveCount(0);
  await settled(page);
  expect(await size(page, 'mx-canvas')).toEqual(before);

  // refused: the page says so and stays as it is
  await page.evaluate(() => { Element.prototype.requestFullscreen = () => Promise.reject(new Error('refused')); });
  await page.getByTestId('mx-full').click();
  await expect(page.getByTestId('mx-full-failed')).toHaveText('Full screen is not available here.');
  await expect(page.getByTestId('mx-full')).toHaveAttribute('aria-pressed', 'false');
});
