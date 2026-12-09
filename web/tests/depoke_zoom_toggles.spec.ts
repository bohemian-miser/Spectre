import { expect, test, type Page } from '@playwright/test';
import { EPS, LONG, WHEEL, acrossLevels, capture, compare, expectSamePicture, settled } from './thresholdCheck';

/**
 * Meta (depoke): Simplify or Plain zoom, Curved or Straight lines, as on the
 * Meta Explorer, in the Depoked and the Raw mode, kept in the address.
 */
test.use({
  viewport: { width: 1100, height: 820 },
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

interface Hook { level: number; t: number; unit: number; vertexCount: number; depoke: boolean; plain: boolean; straight: boolean }
const snap = (page: Page): Promise<Hook> => page.evaluate(() => {
  const h = (window as never as { __metaExplorer: Hook }).__metaExplorer;
  return { level: h.level, t: h.t, unit: h.unit, vertexCount: h.vertexCount, depoke: h.depoke, plain: h.plain, straight: h.straight };
});
/**
 * The strands drawn, by child line (supertile, line and piece): how many
 * there are, the most segments one has, and how far, in pixels, a point of
 * one lies off the straight line between its two ends.
 */
const pieces = (page: Page): Promise<{ count: number; most: number; bend: number }> => page.evaluate(() => {
  const h = (window as never as { __metaExplorer: { unit: number; sample(n: number, kind?: string): { cluster: string; line: number; piece: number; at: number[] }[] } }).__metaExplorer;
  const by = new Map<string, number[][]>();
  for (const g of h.sample(Infinity, 'strand')) {
    const k = `${g.cluster}|${g.line}|${g.piece}`;
    const list = by.get(k);
    if (list) list.push(g.at); else by.set(k, [g.at]);
  }
  let most = 0, bend = 0;
  for (const segs of by.values()) {
    most = Math.max(most, segs.length);
    const [ax, ay] = segs[0], bx = segs[segs.length - 1][2], by_ = segs[segs.length - 1][3];
    const len = Math.hypot(bx - ax, by_ - ay);
    if (len === 0) continue;
    for (const s of segs) bend = Math.max(bend, Math.abs((bx - ax) * (s[3] - ay) - (by_ - ay) * (s[2] - ax)) / len * h.unit);
  }
  return { count: by.size, most, bend };
});
const shot = async (page: Page): Promise<Buffer> => page.getByTestId('mx-canvas').screenshot({ timeout: LONG });

async function open(page: Page, query = 'rule=258&combo=001010110'): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`depoke.html?${query}`);
  await expect(page.locator('[data-testid="dp-head"][data-level="5"]')).toHaveCount(1, { timeout: LONG });
  await expect(page.getByTestId('dp-building')).toHaveCount(0, { timeout: LONG });
  await page.addStyleTag({ content: '[data-testid=mx-host]:not(:fullscreen) { height: 360px !important; min-height: 0 !important; }' });
  await page.getByTestId('mx-canvas').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await settled(page);
  return errors;
}

/** The wheel over the middle of the canvas, by levels (Simplify) or by the same turn (Plain zoom). */
async function wheel(page: Page, levels: number): Promise<void> {
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, levels / WHEEL);
  await settled(page);
}

for (const mode of ['Depoked', 'Raw'] as const) {
  test(`${mode}: each toggle changes the canvas and is kept in the address`, async ({ page }) => {
    test.setTimeout(LONG * 4);
    const errors = await open(page);
    if (mode === 'Raw') {
      await page.getByTestId('dp-view-raw').click();
      await expect(page.getByTestId('dp-view-raw')).toHaveAttribute('aria-pressed', 'true', { timeout: LONG });
    }
    await expect.poll(async () => (await snap(page)).depoke).toBe(mode === 'Depoked');
    await wheel(page, 1.4);
    const curved = await snap(page), curvedShot = await shot(page), curvedPieces = await pieces(page);
    expect(curvedPieces.bend).toBeGreaterThan(1);

    // Straight: one segment a child line, a different picture, the camera kept
    await page.getByTestId('mx-lines-straight').click();
    await expect(page).toHaveURL(/lines=straight/);
    await expect.poll(async () => (await snap(page)).vertexCount, { timeout: LONG }).toBeLessThan(curved.vertexCount);
    await settled(page);
    const straight = await snap(page), straightPieces = await pieces(page);
    console.log(`${mode}: curved ${curved.vertexCount} vertices, ${JSON.stringify(curvedPieces)}; straight ${straight.vertexCount} vertices, ${JSON.stringify(straightPieces)}`);
    expect(straight.straight).toBe(true);
    expect(straightPieces.count).toBeGreaterThan(50);
    expect(straightPieces.most).toBe(1);
    expect(straightPieces.bend).toBeLessThan(0.01);
    expect(straight.level + straight.t).toBeCloseTo(curved.level + curved.t, 6);
    expect((await shot(page)).equals(curvedShot)).toBe(false);

    // Plain zoom: the wheel scales the picture and the level stays
    await page.getByTestId('mx-zoom-plain').click();
    await expect(page).toHaveURL(/zoom=plain/);
    await expect.poll(async () => (await snap(page)).plain).toBe(true);
    const before = await snap(page), beforeShot = await shot(page);
    await wheel(page, 0.5);
    const after = await snap(page);
    expect(after.level).toBe(before.level);
    expect(after.t).toBe(before.t);
    expect(after.unit).toBeLessThan(before.unit * 0.8);
    expect((await shot(page)).equals(beforeShot)).toBe(false);
    // the zoom buttons scale too
    await page.getByTestId('mx-out').click();
    await settled(page);
    expect((await snap(page)).unit).toBeLessThan(after.unit * 0.95);
    expect((await snap(page)).level).toBe(before.level);

    // the address opens the page as it was left
    await page.reload();
    await settled(page);
    await expect(page.getByTestId('mx-zoom-plain')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('mx-lines-straight')).toHaveAttribute('aria-pressed', 'true');
    expect(await snap(page)).toMatchObject({ plain: true, straight: true });

    // and back: Simplify morphs again, Curved brings the curves back
    await page.getByTestId('mx-zoom-simplify').click();
    await page.getByTestId('mx-lines-curved').click();
    await expect(page).not.toHaveURL(/zoom=|lines=/);
    await expect.poll(async () => (await snap(page)).straight).toBe(false);
    const level0 = (await snap(page)).level + (await snap(page)).t;
    await wheel(page, 0.6);
    const s = await snap(page);
    expect(s.plain).toBe(false);
    expect(s.level + s.t).toBeCloseTo(level0 + 0.6, 3);
    expect(errors).toEqual([]);
  });
}

test('Depoked, Plain zoom: switching to it moves nothing, and a plain-zoomed picture crosses whole levels without a jump', async ({ page }) => {
  test.setTimeout(LONG * 6);
  const errors = await open(page);
  // just under level 1, with Simplify; then Plain zoom on: the same picture
  await wheel(page, 1 - EPS);
  const a = await capture(page);
  await page.getByTestId('mx-zoom-plain').click();
  await expect.poll(async () => (await snap(page)).plain).toBe(true);
  await settled(page);
  const b = await capture(page);
  const v = compare(a, b);
  expect(v.lines).toBeGreaterThan(3);
  expect(v.unmatched).toBe(0);
  expect(v.endJump).toBeLessThan(0.5);

  // magnified by Plain zoom, then Simplify across levels 2 and 3 from level 0
  await page.reload();
  await settled(page);
  await expect(page.getByTestId('mx-zoom-plain')).toHaveAttribute('aria-pressed', 'true');
  await wheel(page, -0.3);
  const unit = (await snap(page)).unit;
  await page.getByTestId('mx-zoom-simplify').click();
  await expect.poll(async () => (await snap(page)).plain).toBe(false);
  await settled(page);
  expect((await snap(page)).level).toBe(0);
  const { report, worst } = await acrossLevels(page, [1, 2, 3], 0.5, 0.5);
  console.log(`Depoked, plain-zoomed to ${unit.toFixed(1)} px a side\n  ${report.join('\n  ')}`);
  expectSamePicture(worst);
  expect(errors).toEqual([]);
});

test('Depoked, Straight: whole levels crossed without a jump', async ({ page }) => {
  test.setTimeout(LONG * 6);
  const errors = await open(page, 'rule=258&combo=001010110&lines=straight');
  expect((await snap(page)).straight).toBe(true);
  const { report, worst } = await acrossLevels(page, [1, 2, 3], 0.22, 0.3);
  console.log(`Depoked, straight\n  ${report.join('\n  ')}`);
  expectSamePicture(worst);
  expect(errors).toEqual([]);
});
