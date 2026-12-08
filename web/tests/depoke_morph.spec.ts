import { expect, test, type Page } from '@playwright/test';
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

/** Ends of drawn segments, in canvas pixels, that no other drawn segment ends at; ends near the rim are left out. */
const looseEnds = (page: Page): Promise<{ level: number; ends: number; loose: number[][] }> => page.evaluate(() => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const h = (window as any).__metaExplorer;
  const box = document.querySelector('[data-testid=mx-canvas]')!.getBoundingClientRect();
  const pts: number[][] = [];
  for (const kind of ['strand', 'turn', 'loop']) {
    let list: any[] = [];
    try { list = h.sample(Infinity, kind); } catch { continue; }
    for (const g of list) {
      if (g.opacity < 0.5) continue;
      const a = h.toCanvas(g.at[0], g.at[1]), b = h.toCanvas(g.at[2], g.at[3]);
      if (!a || !b || Math.hypot(b.x - a.x, b.y - a.y) < 1e-3) continue;
      pts.push([a.x, a.y], [b.x, b.y]);
    }
  }
  const cell = (x: number, y: number): string => `${Math.floor(x)},${Math.floor(y)}`;
  const grid = new Map<string, number[]>();
  pts.forEach(([x, y], i) => { const k = cell(x, y); const l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]); });
  const loose: number[][] = [];
  let ends = 0;
  pts.forEach(([x, y], i) => {
    if (x < 40 || y < 40 || x > box.width - 40 || y > box.height - 40) return;
    ends++;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const j of grid.get(cell(x + dx, y + dy)) ?? []) if (j !== i && Math.hypot(pts[j][0] - x, pts[j][1] - y) < 0.5) return;
    }
    loose.push([Math.round(x), Math.round(y)]);
  });
  return { level: h.level + h.t, ends, loose };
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
    const r = await looseEnds(page);
    console.log(`level ${r.level.toFixed(3)}: ${r.ends} segment ends, ${r.loose.length} loose${r.loose.length ? ` (${r.loose.slice(0, 6).map((p) => p.join(',')).join(' ')})` : ''}`);
    expect(Math.abs(r.level - (L + t))).toBeLessThan(1e-3);
    expect(r.ends).toBeGreaterThan(100);
    if (r.loose.length > 0) found.push(`${L} + ${t}: ${r.loose.length}`);
    if (r.loose.length > 0) await page.getByTestId('mx-canvas').screenshot({ path: test.info().outputPath(`loose-${L}-${t}.png`) });
  }
  expect(found, 'loose line ends between levels').toEqual([]);
  expect(errors).toEqual([]);
});
