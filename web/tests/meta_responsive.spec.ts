import { expect, test, type Page } from '@playwright/test';

/**
 * Meta Explorer: the view answers the wheel and the drag at once while a
 * level is being built. A build runs in the worker; it must never hold the
 * camera.
 */
// These tests are about the picture, not the page's layout: the canvas is held to a height at which the whole
// page is on one screen, so nothing scrolls between a click on a control and the next wheel event.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style');
      s.textContent = '[data-testid=mx-host]:not(:fullscreen) { height: 340px !important; min-height: 0 !important; }';
      document.head.append(s);
    });
  });
});

test.use({
  viewport: { width: 1100, height: 820 },
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const LONG = 120_000;
const WHEEL = Math.log(1.0015) / Math.log(Math.sqrt(4 + Math.sqrt(15)));

interface Hook { camera: { level: number; x: number; y: number } | null; vertexCount: number; busy: boolean; building: number | null }
const hook = <T>(page: Page, f: (h: Hook) => T): Promise<T> => page.evaluate(`(${f.toString()})(window.__metaExplorer)`) as Promise<T>;

async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => { const h = (window as never as { __metaExplorer?: Hook }).__metaExplorer; return !!h && h.camera !== null && h.vertexCount > 0 && !h.busy; }, null, { timeout: LONG * 3 });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
}

test('zooming back in is answered at once while a higher level is still being built', async ({ page }) => {
  test.setTimeout(LONG * 6);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('meta.html?rule=023468&combo=110000001');
  await settled(page);
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  // out to level 4.5, with level 5 built and ready behind it
  for (let i = 0; i < 9; i++) { await page.mouse.wheel(0, 0.5 / WHEEL); await settled(page); }
  expect(await hook(page, (h) => h.camera!.level)).toBeCloseTo(4.5, 4);
  // on out: level 5 is entered at once, and level 6, with some 7,000 crossings a supertile, starts building behind it: seconds a mesh
  await page.mouse.wheel(0, 1 / WHEEL);
  await page.waitForFunction(() => { const h = (window as never as { __metaExplorer: Hook }).__metaExplorer; return h.camera!.level > 5.4 && h.busy; }, null, { timeout: LONG });
  // well into the build
  await page.waitForTimeout(1500);
  const out = await hook(page, (h) => h.camera!.level);
  const before = await page.getByTestId('mx-canvas').screenshot();
  // straight back in, with the cursor somewhere else, so the anchor has to move too
  await page.mouse.move(x - 140, y + 60);
  const started = Date.now();
  await page.mouse.wheel(0, -0.6 / WHEEL);
  await page.waitForFunction((was) => (window as never as { __metaExplorer: Hook }).__metaExplorer.camera!.level < was - 0.3, out, { timeout: 5000 });
  const took = Date.now() - started;
  const then = await hook(page, (h) => ({ level: h.camera!.level, busy: h.busy }));
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
  const after = await page.getByTestId('mx-canvas').screenshot();
  console.log(`zoomed in from ${out.toFixed(2)} to ${then.level.toFixed(2)} in ${took} ms; the worker was ${then.busy ? 'still building' : 'idle'}`);
  expect(took).toBeLessThan(500);
  // the build was still going when the view answered
  expect(then.busy).toBe(true);
  await expect(page.getByTestId('mx-readout')).toHaveText(/^level 4 → 5, /);
  expect(before.equals(after)).toBe(false);
  // a drag is answered too
  const c0 = await hook(page, (h) => ({ x: h.camera!.x, y: h.camera!.y }));
  await page.mouse.down();
  await page.mouse.move(x - 140 + 200, y + 60 - 90, { steps: 3 });
  await page.mouse.up();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
  const c1 = await hook(page, (h) => ({ x: h.camera!.x, y: h.camera!.y }));
  expect(Math.hypot(c1.x - c0.x, c1.y - c0.y)).toBeGreaterThan(0.5);
  // the level it was left at is not disturbed when the worker catches up with the anchor
  await page.waitForFunction(() => !(window as never as { __metaExplorer: Hook }).__metaExplorer.busy, null, { timeout: LONG * 4 }).catch(() => undefined);
  expect(await hook(page, (h) => h.camera!.level)).toBeCloseTo(then.level, 4);
  expect(errors).toEqual([]);
});
