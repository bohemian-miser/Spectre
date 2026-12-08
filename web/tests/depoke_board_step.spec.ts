import { expect, test, type Page } from '@playwright/test';
import { LONG, WHEEL, pixelDiff, settled } from './thresholdCheck';

/**
 * Meta (depoke): in Depoked mode the stepper steps the board too. Each
 * iteration draws a different picture, and Undo, Run to stable and Reset
 * come back to the same ones.
 */
test.use({
  viewport: { width: 1100, height: 820 },
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const COMBO = '001010110';
type Hook = { depokeStep: { iteration: number; top: number }; vertexCount: number };
const hook = (page: Page): Promise<{ iteration: number | null; vertices: number }> => page.evaluate(() => {
  const h = (window as never as { __metaExplorer: Hook }).__metaExplorer;
  return { iteration: Number.isFinite(h.depokeStep.iteration) ? h.depokeStep.iteration : null, vertices: h.vertexCount };
});

async function board(page: Page): Promise<void> {
  await page.addStyleTag({ content: '[data-testid=mx-host]:not(:fullscreen) { height: 340px !important; min-height: 0 !important; }' });
  await page.getByTestId('dp-board').scrollIntoViewIfNeeded();
  await settled(page);
}

/** After a step, once the step has played and the new meshes are drawn. */
async function stepped(page: Page, iteration: number | null): Promise<void> {
  await page.waitForFunction((k) => {
    const h = (window as never as { __metaExplorer: Hook }).__metaExplorer;
    return (Number.isFinite(h.depokeStep.iteration) ? h.depokeStep.iteration : null) === k;
  }, iteration);
  await page.waitForTimeout(1500);
  await settled(page);
}

test('Depoked: Next, Undo, Run to stable and Reset step the board with the grid', async ({ page }) => {
  test.setTimeout(LONG * 4);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`depoke.html?rule=258&combo=${COMBO}`);
  await expect(page.locator('[data-testid="dp-head"][data-level="4"]')).toHaveCount(1, { timeout: LONG });
  await board(page);
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 2 / WHEEL);
  await settled(page);
  const boardEl = page.getByTestId('dp-board');
  // opened, the board is stable until the stepper is used
  await expect(boardEl).toHaveAttribute('data-iteration', 'stable');
  const shot = async (): Promise<string> => (await page.getByTestId('mx-canvas').screenshot()).toString('base64');

  // Next: the board follows the grid to iteration 1 (and the view settles on a whole level)
  await page.getByTestId('dp-next').click();
  await expect(boardEl).toHaveAttribute('data-iteration', '1');
  await stepped(page, 1);
  const one = await hook(page);
  const a = await shot();

  await page.getByTestId('dp-undo').click();
  await expect(boardEl).toHaveAttribute('data-iteration', '0');
  await stepped(page, 0);
  const zero = await hook(page);
  const b = await shot();
  expect(zero.vertices).not.toBe(one.vertices);
  expect((await pixelDiff(page, a, b)).changed).toBeGreaterThan(100);

  await page.getByTestId('dp-stable').click();
  await expect(boardEl).toHaveAttribute('data-iteration', 'stable');
  await stepped(page, null);
  await page.getByTestId('dp-reset').click();
  await expect(boardEl).toHaveAttribute('data-iteration', '0');
  await stepped(page, 0);
  expect((await hook(page)).vertices).toBe(zero.vertices);
  expect(errors).toEqual([]);
});
