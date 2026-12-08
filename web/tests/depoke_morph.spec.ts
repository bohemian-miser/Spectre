import { expect, test } from '@playwright/test';
import { looseEnds } from './looseEnds';
import { LONG, WHEEL, settled } from './thresholdCheck';

/**
 * Meta (depoke), Depoked mode, between two whole levels: every line drawn
 * is one curve. Where a pair is taken off, the U-turn given up shrinks
 * into the depoked line joined across the side, so no line has a loose
 * end inside the picture.
 */
test.use({
  viewport: { width: 1100, height: 820 },
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

test('Depoked: between levels every line is one curve', async ({ page }) => {
  test.setTimeout(LONG * 4);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('depoke.html?rule=258&combo=001010110');
  await page.addStyleTag({ content: '[data-testid=mx-host]:not(:fullscreen) { height: 600px !important; min-height: 0 !important; }' });
  await page.getByTestId('mx-canvas').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await settled(page);
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  let level = 0;
  const found: string[] = [];
  for (const L of [1, 2]) for (const t of [0.25, 0.5, 0.75]) {
    await page.mouse.wheel(0, (L + t - level) / WHEEL);
    level = L + t;
    await settled(page);
    const r = await looseEnds(page, 'lines');
    console.log(`level ${r.level.toFixed(3)}: ${r.ends} segment ends, ${r.loose.length} loose${r.loose.length ? ` (${r.loose.slice(0, 6).map((p) => p.join(',')).join(' ')})` : ''}`);
    expect(Math.abs(r.level - (L + t))).toBeLessThan(1e-3);
    expect(r.ends).toBeGreaterThan(100);
    if (r.loose.length > 0) found.push(`${L} + ${t}: ${r.loose.length}`);
    if (r.loose.length > 0) await page.getByTestId('mx-canvas').screenshot({ path: test.info().outputPath(`loose-${L}-${t}.png`) });
  }
  expect(found, 'loose line ends between levels').toEqual([]);
  expect(errors).toEqual([]);
});
