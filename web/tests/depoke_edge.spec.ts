import { expect, test } from '@playwright/test';
import { HEX_TYPES } from '../src/core';
import { depokedState } from '../src/lib/hierarchy/depoke';
import { inspectEdge } from '../src/lib/hierarchy/edgeInspect';
import { LONG } from './thresholdCheck';

/**
 * Meta (depoke): the side inspector of the opened metatile. On the stable
 * metatiles of 258 · 001010110 at level 4, every side of every type shows
 * the library's neighbours, pokes, circles and crossings joined the same
 * way, and no poke that every neighbour makes is left.
 */
test.use({
  viewport: { width: 1280, height: 900 },
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const RULE = [2, 5, 8], COMBO = '001010110', LEVEL = 4;

test('the side inspector on the stable level-4 metatiles of 258 · 001010110 shows the library\'s counts', async ({ page }) => {
  test.setTimeout(LONG * 3);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`depoke.html?rule=258&combo=${COMBO}`);
  await expect(page.locator(`[data-testid="dp-head"][data-level="${LEVEL}"]`)).toHaveCount(1, { timeout: LONG });
  await page.getByTestId('dp-stable').click();
  const stable = depokedState(RULE, COMBO, LEVEL);
  let removable = 0;
  for (const T of HEX_TYPES) {
    await page.locator(`[data-testid="lg-cell"][data-type="${T}"][data-level="${LEVEL}"]`).click();
    await expect(page.getByTestId('dp-focus')).toHaveAttribute('data-type', T);
    for (let j = 0; j < 6; j++) {
      const x = inspectEdge(stable, T, j);
      const button = page.getByTestId(`dp-side-${j}`);
      if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
      const edge = page.getByTestId('dp-edge');
      await expect(edge).toHaveAttribute('data-side', String(j));
      await expect(edge).toHaveAttribute('data-m', String(x.m));
      await expect(edge).toHaveAttribute('data-neighbours', String(x.neighbours.length));
      await expect(edge).toHaveAttribute('data-pokes', String(x.neighbours.reduce((n, g) => n + g.pokes.length, 0)));
      await expect(edge).toHaveAttribute('data-circles', String(x.neighbours.reduce((n, g) => n + g.circles.length, 0)));
      await expect(edge).toHaveAttribute('data-unique', String(x.unique.filter(Boolean).length));
      await expect(edge).toHaveAttribute('data-removable', String(x.removable));
      await expect(page.getByTestId('dp-glued')).toHaveCount(x.neighbours.length);
      await expect(page.getByTestId('dp-join-row')).toHaveCount(x.m);
      await expect(page.locator('[data-testid="dp-join-row"][data-unique="yes"]')).toHaveCount(x.unique.filter(Boolean).length);
      await expect(page.getByTestId('dp-family')).toHaveCount(x.families.length);
      removable += Number(await edge.getAttribute('data-removable'));
    }
  }
  expect(removable).toBe(0);
  expect(errors).toEqual([]);
});

test('tapping a side of the opened hexagon picks it', async ({ page }) => {
  test.setTimeout(LONG * 2);
  await page.goto(`depoke.html?rule=258&combo=${COMBO}`);
  await expect(page.locator('[data-testid="dp-head"][data-level="2"]')).toHaveCount(1, { timeout: LONG });
  await page.locator('[data-testid="lg-cell"][data-type="Gamma"][data-level="2"]').click();
  const big = page.locator('.dp-big svg');
  await big.scrollIntoViewIfNeeded();
  const b = (await big.boundingBox())!;
  for (const j of [0, 3, 5]) {
    // the middle of side j, at 0.8 of the way out: the drawing is 2.24 units across, y up
    const a = ((j + 0.5) * Math.PI) / 3;
    await page.mouse.click(b.x + b.width / 2 + (0.8 * Math.cos(a) * b.width) / 2.24, b.y + b.height / 2 - (0.8 * Math.sin(a) * b.height) / 2.24);
    await expect(page.getByTestId('dp-edge')).toHaveAttribute('data-side', String(j));
    await expect(page.getByTestId(`dp-side-${j}`)).toHaveAttribute('aria-pressed', 'true');
  }
});
