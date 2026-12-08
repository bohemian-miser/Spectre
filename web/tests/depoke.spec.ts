import { expect, test, type Page } from '@playwright/test';
import { HEX_TYPES } from '../src/core';
import { Borders } from '../src/lib/hierarchy/borders';
import { depokeSteps } from '../src/lib/hierarchy/depoke';
import { LONG, WHEEL, acrossLevels, expectSamePicture, pixelDiff, settled } from './thresholdCheck';

/**
 * Meta (depoke): the stepper's counts are the library's after each Next,
 * Undo and Run to stable; the board's Raw and Depoked modes draw different
 * pictures; and in Depoked mode the picture is the same either side of a
 * whole level.
 */
test.use({
  viewport: { width: 1100, height: 820 },
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const RULE = [2, 5, 8], COMBO = '001010110', LEVELS = [0, 1, 2, 3, 4, 5];

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
  return errors;
}

/** The library's crossings of a level after k steps, every type together, and its steps to stable. */
function library(level: number): { steps: number; after: (k: number) => number } {
  const raw = new Borders(RULE, COMBO).state(level);
  const steps = HEX_TYPES.map((T) => depokeSteps(RULE, COMBO, level, T));
  return {
    steps: steps[0].length,
    after: (k) => HEX_TYPES.reduce((n, T, t) => n + (k === 0 || steps[t].length === 0 ? raw[T].mate.length : steps[t][Math.min(k, steps[t].length) - 1].state.mate.length), 0),
  };
}

test('stepping 258 · 001010110: Next, Undo and Run to stable give the library\'s counts', async ({ page }) => {
  test.setTimeout(LONG * 2);
  const errors = watchErrors(page);
  await page.goto(`depoke.html?rule=258&combo=${COMBO}`);
  const head5 = page.locator('[data-testid="dp-head"][data-level="5"]');
  await expect(head5).toHaveCount(1, { timeout: LONG });
  const L5 = library(5), steps = Math.max(...LEVELS.map((l) => library(l).steps));
  const iter = page.getByTestId('dp-iter'), next = page.getByTestId('dp-next');
  await expect(iter).toHaveAttribute('data-iter', '0');
  await expect(iter).toHaveAttribute('data-steps', String(steps));
  await expect(head5).toHaveAttribute('data-crossings', String(L5.after(0)));

  let at = 0;
  for (let click = 1; click <= 3; click++) {
    if (at < steps) {
      await next.click();
      at++;
    } else await expect(next).toBeDisabled();
    await expect(iter).toHaveAttribute('data-iter', String(at));
    await expect(iter).toContainText(`iteration ${at} of ${steps}`);
    await expect(head5).toHaveAttribute('data-crossings', String(L5.after(at)));
  }
  await page.getByTestId('dp-undo').click();
  at--;
  await expect(iter).toHaveAttribute('data-iter', String(at));
  await expect(head5).toHaveAttribute('data-crossings', String(L5.after(at)));
  const row5 = page.locator('[data-testid="dp-stat"][data-level="5"]');
  await expect(row5).toHaveAttribute('data-raw', String(L5.after(0)));
  await expect(row5).toHaveAttribute('data-now', String(L5.after(at)));

  await page.getByTestId('dp-stable').click();
  await expect(iter).toHaveAttribute('data-iter', String(steps));
  await expect(iter).toHaveAttribute('data-stable', 'yes');
  await expect(iter).toContainText('(stable)');
  await expect(head5).toHaveAttribute('data-crossings', String(L5.after(L5.steps)));
  await expect(row5).toHaveAttribute('data-stable', String(L5.after(L5.steps)));
  await expect(row5).toHaveAttribute('data-steps', String(L5.steps));
  expect(errors).toEqual([]);
});

/** The board in view, held to a height at which nothing scrolls between a control and the next wheel event. */
async function board(page: Page): Promise<void> {
  await page.addStyleTag({ content: '[data-testid=mx-host]:not(:fullscreen) { height: 340px !important; min-height: 0 !important; }' });
  await page.getByTestId('dp-board').scrollIntoViewIfNeeded();
  await settled(page);
}

test('the board: Raw and Depoked draw different pictures', async ({ page }) => {
  test.setTimeout(LONG * 3);
  const errors = watchErrors(page);
  await page.goto(`depoke.html?rule=258&combo=${COMBO}`);
  await board(page);
  // at level 0 the depoked tiles are the tiles; two and a half levels out the supertiles differ
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 2.5 / WHEEL);
  await settled(page);
  const hook = (): Promise<{ depoke: boolean; vertices: number }> => page.evaluate(() => { const h = (window as never as { __metaExplorer: { depoke: boolean; vertexCount: number } }).__metaExplorer; return { depoke: h.depoke, vertices: h.vertexCount }; });
  const depoked = await hook();
  expect(depoked.depoke).toBe(true);
  const a = (await page.getByTestId('mx-canvas').screenshot()).toString('base64');
  await page.getByTestId('dp-view-raw').click();
  await page.waitForFunction(() => !(window as never as { __metaExplorer: { depoke: boolean } }).__metaExplorer.depoke);
  await settled(page);
  const raw = await hook();
  const b = (await page.getByTestId('mx-canvas').screenshot()).toString('base64');
  expect(raw.vertices).not.toBe(depoked.vertices);
  const px = await pixelDiff(page, a, b);
  expect(px.changed).toBeGreaterThan(100);
  await page.getByTestId('dp-view-depoked').click();
  await page.waitForFunction(() => (window as never as { __metaExplorer: { depoke: boolean } }).__metaExplorer.depoke);
  await settled(page);
  expect((await hook()).vertices).toBe(depoked.vertices);
  expect(errors).toEqual([]);
});

for (const [name, query] of [['258 · 001010110', 'rule=258&combo=001010110'], ['023468 · 110000001', 'rule=023468&combo=110000001']] as const) {
  test(`Depoked: the picture is the same either side of a whole level, ${name}`, async ({ page }) => {
    test.setTimeout(LONG * 4);
    await page.goto(`depoke.html?${query}`);
    await board(page);
    const { report, worst } = await acrossLevels(page, [1, 2], 0.5, 0.5);
    console.log(`Depoked ${name}\n  ${report.join('\n  ')}`);
    expectSamePicture(worst);
  });
}
