import { expect, test, type Page } from '@playwright/test';
import { LONG, settled } from './thresholdCheck';
import { looseEnds } from './looseEnds';

/**
 * Meta (depoke), Depoked mode: a tap on a drawn line starts a trail on that
 * line, and with Follow on the trail grows along the lines drawn, at a
 * whole level and on through a level switch.
 */
test.use({
  viewport: { width: 1100, height: 820 },
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

interface Hook {
  level: number; t: number; busy: boolean;
  trail: { id: number } | null;
  sample(n: number, kind?: string): { at: [number, number, number, number]; opacity: number }[];
  trailSegments(): { at: [number, number, number, number] }[];
  toCanvas(x: number, y: number): { x: number; y: number } | null;
  lineAt(x: number, y: number): unknown;
}

/**
 * The trail as it is drawn now, and how far each of its points (every
 * segment's ends and middle, on screen) is from the nearest drawn line, in
 * pixels. Points off the canvas are left out.
 */
const onLines = (page: Page): Promise<{ level: number; length: number; points: number; worst: number; off: number }> => page.evaluate(() => {
  const h = (window as never as { __metaExplorer: Hook }).__metaExplorer;
  const w = document.querySelector('[data-testid=mx-canvas]')!.getBoundingClientRect();
  const drawn: number[][] = [];
  for (const kind of ['strand', 'loop', 'bridge', 'turn', 'loopBridge']) {
    let list: ReturnType<Hook['sample']> = [];
    try { list = h.sample(Infinity, kind); } catch { continue; }
    for (const g of list) {
      if (g.opacity < 0.5) continue;
      const a = h.toCanvas(g.at[0], g.at[1]), b = h.toCanvas(g.at[2], g.at[3]);
      if (a && b) drawn.push([a.x, a.y, b.x, b.y]);
    }
  }
  const toSeg = (x: number, y: number, s: number[]): number => {
    const dx = s[2] - s[0], dy = s[3] - s[1], len = dx * dx + dy * dy;
    const u = len > 0 ? Math.max(0, Math.min(1, ((x - s[0]) * dx + (y - s[1]) * dy) / len)) : 0;
    return Math.hypot(x - s[0] - u * dx, y - s[1] - u * dy);
  };
  let length = 0, points = 0, worst = 0, off = 0;
  for (const g of h.trailSegments()) {
    const a = h.toCanvas(g.at[0], g.at[1]), b = h.toCanvas(g.at[2], g.at[3]);
    if (!a || !b) continue;
    length += Math.hypot(b.x - a.x, b.y - a.y);
    for (const [x, y] of [[a.x, a.y], [(a.x + b.x) / 2, (a.y + b.y) / 2], [b.x, b.y]]) {
      if (x < 20 || y < 20 || x > w.width - 20 || y > w.height - 20) continue;
      points++;
      let best = Infinity;
      for (const s of drawn) best = Math.min(best, toSeg(x, y, s));
      worst = Math.max(worst, best);
      if (best > 1.5) off++;
    }
  }
  return { level: h.level + h.t, length, points, worst, off };
});

test('Depoked: a tapped line is traced on the drawn line, and Follow keeps to it through a level switch', async ({ page }) => {
  test.setTimeout(LONG * 4);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('depoke.html?rule=258&combo=001010110');
  await page.addStyleTag({ content: '[data-testid=mx-host]:not(:fullscreen) { height: 420px !important; min-height: 0 !important; }' });
  await page.getByTestId('mx-canvas').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await settled(page);
  // out to level 2: the zoom buttons go half a level at a time
  for (let k = 0; k < 4; k++) await page.getByTestId('mx-out').click();
  await page.waitForFunction(() => { const h = (window as never as { __metaExplorer: Hook }).__metaExplorer; return h.level + h.t >= 2 - 1e-6; }, null, { timeout: LONG });
  await settled(page);
  await page.getByTestId('mx-follow').uncheck();

  // a drawn line near the middle; the grid above has grown since, so the canvas is brought back into view
  await page.getByTestId('mx-canvas').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(820);
  const spot = await page.evaluate(() => {
    const h = (window as never as { __metaExplorer: Hook }).__metaExplorer;
    const w = document.querySelector('[data-testid=mx-canvas]')!.getBoundingClientRect();
    let best: { d: number; x: number; y: number } | null = null;
    for (const s of h.sample(Infinity, 'strand')) {
      const p = h.toCanvas((s.at[0] + s.at[2]) / 2, (s.at[1] + s.at[3]) / 2);
      if (!p) continue;
      const d = Math.hypot(p.x - w.width / 2, p.y - w.height / 2);
      if (d > 30 && (!best || d < best.d)) best = { d, x: p.x, y: p.y };
    }
    return best;
  });
  expect(spot).not.toBeNull();
  await page.mouse.click(box.x + spot!.x, box.y + spot!.y);
  await expect.poll(() => page.evaluate(() => !!(window as never as { __metaExplorer: Hook }).__metaExplorer.trail), { timeout: LONG }).toBe(true);

  // Follow on: the trail grows, on the lines drawn
  await page.getByTestId('mx-follow').check();
  await page.waitForTimeout(4000);
  const a = await onLines(page);
  await page.waitForTimeout(4000);
  const b = await onLines(page);
  console.log(`level ${a.level.toFixed(2)}: ${a.points} trail points, ${a.off} off the drawn lines, worst ${a.worst.toFixed(2)} px; trail ${a.length.toFixed(0)} → ${b.length.toFixed(0)} px`);
  expect(a.points).toBeGreaterThan(10);
  expect(b.length).toBeGreaterThan(a.length);
  expect.soft(a.off, 'trail points more than 1.5 px from every drawn line').toBe(0);
  expect.soft(b.off, 'trail points more than 1.5 px from every drawn line, later').toBe(0);

  // through a level switch
  await page.getByTestId('mx-out').click();
  await page.getByTestId('mx-out').click();
  await page.waitForFunction(() => { const h = (window as never as { __metaExplorer: Hook }).__metaExplorer; return h.level + h.t >= 3 - 1e-6; }, null, { timeout: LONG });
  await page.waitForTimeout(3000);
  const c = await onLines(page);
  console.log(`level ${c.level.toFixed(2)}: ${c.points} trail points, ${c.off} off the drawn lines, worst ${c.worst.toFixed(2)} px`);
  expect(c.points).toBeGreaterThan(5);
  expect.soft(c.off, 'trail points off the drawn lines after the level switch').toBe(0);
  expect(errors).toEqual([]);
});

test('Depoked: the trail is one line at the level walked and at the levels below', async ({ page }) => {
  test.setTimeout(LONG * 4);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('depoke.html?rule=258&combo=001010110');
  await page.addStyleTag({ content: '[data-testid=mx-host]:not(:fullscreen) { height: 520px !important; min-height: 0 !important; }' });
  await page.getByTestId('mx-canvas').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await settled(page);
  const level = (): Promise<number> => page.evaluate(() => { const h = (window as never as { __metaExplorer: Hook }).__metaExplorer; return h.level + h.t; });
  // the zoom buttons glide half a level at a time; each click is waited out before the next
  const zoomTo = async (target: number): Promise<void> => {
    for (let at = Math.round(2 * (await level())) / 2; Math.abs(at - target) > 1e-3; ) {
      at += at < target ? 0.5 : -0.5;
      await page.getByTestId(at > (await level()) ? 'mx-out' : 'mx-in').click();
      await page.waitForFunction((x) => { const h = (window as never as { __metaExplorer: Hook }).__metaExplorer; return Math.abs(h.level + h.t - x) < 1e-3; }, at, { timeout: LONG });
    }
    await settled(page);
  };
  await zoomTo(2);
  await page.getByTestId('mx-follow').uncheck();
  await page.getByTestId('mx-canvas').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  const spot = await page.evaluate(() => {
    const h = (window as never as { __metaExplorer: Hook }).__metaExplorer;
    const w = document.querySelector('[data-testid=mx-canvas]')!.getBoundingClientRect();
    let best: { d: number; x: number; y: number } | null = null;
    for (const s of h.sample(Infinity, 'strand')) {
      const p = h.toCanvas((s.at[0] + s.at[2]) / 2, (s.at[1] + s.at[3]) / 2);
      if (!p) continue;
      const d = Math.hypot(p.x - w.width / 2, p.y - w.height / 2);
      if (d > 30 && (!best || d < best.d)) best = { d, x: p.x, y: p.y };
    }
    return best;
  });
  await page.mouse.click(box.x + spot!.x, box.y + spot!.y);
  await expect.poll(() => page.evaluate(() => !!(window as never as { __metaExplorer: Hook }).__metaExplorer.trail), { timeout: LONG }).toBe(true);
  // walked at level 2 for a while, then the view is held still
  await page.getByTestId('mx-follow').check();
  await page.waitForTimeout(6000);
  await page.getByTestId('mx-follow').uncheck();
  const found: string[] = [];
  for (const L of [2, 1, 0]) {
    await zoomTo(L);
    await page.waitForTimeout(1500);
    const r = await looseEnds(page, 'trail');
    console.log(`level ${r.level.toFixed(2)}: ${r.ends} trail segment ends, ${r.loose.length} loose${r.loose.length ? ` (${r.loose.slice(0, 6).map((p) => p.join(',')).join(' ')})` : ''}`);
    if (r.loose.length > 0) {
      found.push(`level ${L}: ${r.loose.length}`);
      await page.getByTestId('mx-canvas').screenshot({ path: test.info().outputPath(`trail-${L}.png`) });
    }
    expect(r.ends, 'trail segment ends on screen').toBeGreaterThan(0);
  }
  expect(found, 'places the trail is broken').toEqual([]);
  expect(errors).toEqual([]);
});
