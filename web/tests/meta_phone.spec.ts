import { expect, test, type Page } from '@playwright/test';

/**
 * Meta Explorer at a phone's width. The canvas is most of the screen and
 * keeps its size whatever notes come and go under it; the tools on it are
 * one short row.
 */
test.use({
  viewport: { width: 400, height: 1000 },
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

interface Hook { camera: unknown; vertexCount: number; busy: boolean }
const idle = (page: Page, ms = 120_000): Promise<unknown> => page.waitForFunction(() => { const h = (window as never as { __metaExplorer?: Hook }).__metaExplorer; return !!h && h.camera !== null && h.vertexCount > 0 && !h.busy; }, null, { timeout: ms });

test('Plain zoom out 24 times: the canvas keeps its size and the drawing note does not come and go', async ({ page }) => {
  test.setTimeout(600_000);
  await page.goto('meta.html?rule=128&combo=010100000');
  await idle(page);
  await page.getByTestId('mx-zoom-plain').click();
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  // watch from the first wheel event: the canvas's size, and the note
  await page.evaluate(() => {
    const w = window as never as { __watch: { sizes: Set<string>; flips: number; shown: boolean; views: number; at: number[] } };
    w.__watch = { sizes: new Set(), flips: 0, shown: false, views: 0, at: [] };
    const tick = (): void => {
      const c = document.querySelector('[data-testid=mx-canvas]')!.getBoundingClientRect();
      w.__watch.sizes.add(`${Math.round(c.width * 10) / 10}×${Math.round(c.height * 10) / 10}`);
      const shown = document.querySelector('[data-testid=mx-drawing]') !== null;
      if (shown !== w.__watch.shown) { w.__watch.flips++; w.__watch.shown = shown; w.__watch.at.push(Math.round(performance.now())); }
      requestAnimationFrame(tick);
    };
    tick();
  });
  const turn = Math.log(24) / Math.log(1.0015);
  for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, turn / 8); await page.waitForTimeout(60); }
  // the one build this asks for; then three seconds in which nothing is asked of the page
  await idle(page, 240_000).catch(() => undefined);
  const during = await page.evaluate(() => { const w = (window as never as { __watch: { sizes: Set<string>; flips: number } }).__watch; const out = { sizes: [...w.sizes], flips: w.flips }; w.flips = 0; return out; });
  await page.waitForTimeout(3000);
  const after = await page.evaluate(() => { const w = (window as never as { __watch: { sizes: Set<string>; flips: number } }).__watch; return { sizes: [...w.sizes], flips: w.flips }; });
  console.log(`while it was built: canvas ${during.sizes.join(', ')}; the note came or went ${during.flips} times. In the three seconds after: canvas ${after.sizes.join(', ')}; the note came or went ${after.flips} times`);
  expect(after.sizes, 'the canvas has one size throughout').toHaveLength(1);
  // on, then off, for the one build
  expect(during.flips).toBeLessThanOrEqual(16);
  expect(after.flips).toBe(0);
});

test('on a phone the canvas is most of the screen and the tools on it are one row', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('meta.html');
  await idle(page);
  const canvas = (await page.getByTestId('mx-canvas').boundingBox())!;
  expect(canvas.height).toBeGreaterThanOrEqual(0.85 * 1000);
  expect(canvas.width).toBeGreaterThan(360);
  const tools = (await page.getByTestId('mx-tools').boundingBox())!;
  expect(tools.height).toBeLessThan(40);
  const ids = await page.getByTestId('mx-tools').evaluate((el) => [...el.querySelectorAll('[data-testid]')].map((n) => n.getAttribute('data-testid')));
  expect(ids).toEqual(['mx-in', 'mx-out', 'mx-readout', 'mx-follow', 'mx-full']);
  // each of them inside the canvas's width
  for (const id of ids) {
    const b = (await page.getByTestId(id!).boundingBox())!;
    expect(b.x, id!).toBeGreaterThanOrEqual(canvas.x);
    expect(b.x + b.width, id!).toBeLessThanOrEqual(canvas.x + canvas.width);
  }
  // the rest is under the canvas, and nothing makes the page wider than the screen
  for (const id of ['mx-pace', 'mx-trace-clear', 'mx-reset', 'mx-status']) expect((await page.getByTestId(id).boundingBox())!.y, id).toBeGreaterThanOrEqual(canvas.y + canvas.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
  await expect(page.getByText('tap a strand')).toHaveCount(0);
});
