import { expect, test, type Page } from '@playwright/test';
import { CircuitExpansion, type Depth } from '../src/lib/hierarchy/expandCircuit';
import { readCircuit } from '../src/pages/circuit/circuitUrl';
import { LONG, settled } from './thresholdCheck';

/**
 * circuit.html: a large circuit tapped on Meta (depoke) opens in the
 * viewer; Expand, Auto, Cancel and Undo change the level and segments, and
 * every count shown is the library's (`expandCircuit.ts`) for the circuit
 * in the URL.
 */
test.use({
  viewport: { width: 1100, height: 820 },
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const COMBO = '001010110';
/** Zoomed out this far, the circuits near the middle close several levels up. */
const LEVEL = 6;

interface Hook {
  level: number; t: number;
  sample(n: number, kind?: string): { at: [number, number, number, number]; open?: boolean }[];
  toCanvas(x: number, y: number): { x: number; y: number } | null;
}

const spots = (page: Page): Promise<{ x: number; y: number }[]> => page.evaluate(() => {
  const h = (window as never as { __metaExplorer: Hook }).__metaExplorer;
  const w = document.querySelector('[data-testid=mx-canvas]')!.getBoundingClientRect();
  const out: { d: number; x: number; y: number }[] = [];
  for (const s of h.sample(Infinity, 'strand')) {
    if (s.open) continue;
    const p = h.toCanvas((s.at[0] + s.at[2]) / 2, (s.at[1] + s.at[3]) / 2);
    if (!p || p.x < 30 || p.y < 30 || p.x > w.width - 30 || p.y > w.height - 30) continue;
    out.push({ d: Math.hypot(p.x - w.width / 2, p.y - w.height / 2), x: p.x, y: p.y });
  }
  return out.sort((a, b) => a.d - b.d).map(({ x, y }) => ({ x, y }));
});

/**
 * On Meta (depoke) zoomed out to `LEVEL`, tap lines near the middle until one
 * is on a circuit closing at L5 or above, with room for three expansions and
 * Auto; its View circuit link. (Depoked, 258 · 001010110 closes only
 * 3-tile circuits, at every level.)
 */
async function tapLarge(page: Page): Promise<string> {
  await page.goto(`depoke.html?rule=258&combo=${COMBO}`);
  await page.addStyleTag({ content: '[data-testid=mx-host]:not(:fullscreen) { height: 420px !important; min-height: 0 !important; }' });
  await page.getByTestId('mx-canvas').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await settled(page);
  for (let k = 0; k < 2 * LEVEL; k++) await page.getByTestId('mx-out').click();
  await page.waitForFunction((l) => { const h = (window as never as { __metaExplorer: Hook }).__metaExplorer; return h.level + h.t >= l - 1e-6; }, LEVEL, { timeout: LONG });
  await settled(page);
  await page.getByTestId('mx-follow').uncheck();
  await page.getByTestId('mx-canvas').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  for (const spot of (await spots(page)).slice(0, 16)) {
    await page.mouse.click(box.x + spot.x, box.y + spot.y);
    const stat = page.getByTestId('dp-circuit');
    try {
      await expect(stat).toBeVisible({ timeout: 20_000 });
      await expect(stat).not.toHaveAttribute('data-kind', 'climbing', { timeout: LONG });
    } catch { continue; }
    if ((await stat.getAttribute('data-kind')) !== 'closed' || Number(await stat.getAttribute('data-closes')) < 5) continue;
    return (await page.getByTestId('dp-view-circuit').getAttribute('href'))!;
  }
  throw new Error('no large closed circuit near the middle');
}

const counters = async (page: Page): Promise<{ level: number; segments: number; depths: number }> => ({
  level: Number(await page.getByTestId('cv-level').getAttribute('data-level')),
  segments: Number(await page.getByTestId('cv-segments').getAttribute('data-n')),
  depths: await page.getByTestId('cv-thumb').count(),
});

test('a tapped circuit opens in the viewer; Expand, Auto, Cancel and Undo match the library', async ({ page }) => {
  test.setTimeout(LONG * 6);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const href = await tapLarge(page);
  const ref = readCircuit(href.slice(href.indexOf('?')))!;
  expect(ref).not.toBeNull();

  // the library's depths for the same circuit
  const x = new CircuitExpansion(ref);
  const lib: Depth[] = [x.first];
  for (let k = 0; k < 3; k++) lib.push((await x.expand(lib[lib.length - 1]))!);

  await page.goto(href);
  const tiles = page.getByTestId('cv-tiles');
  await expect(tiles).toHaveAttribute('data-n', String(x.tiles()), { timeout: LONG });
  await expect(page.getByTestId('cv-segments')).toHaveAttribute('data-n', String(lib[0].pieces.length));
  await expect(page.getByTestId('cv-level')).toHaveAttribute('data-level', String(ref.level));
  await expect(page.getByTestId('cv-now')).toContainText(`closes at L${ref.level + 1}`);

  for (let k = 1; k <= 3; k++) {
    await page.getByTestId('cv-expand').click();
    await expect(page.getByTestId('cv-thumb')).toHaveCount(k + 1, { timeout: LONG });
    await expect(page.getByTestId('cv-segments')).toHaveAttribute('data-n', String(lib[k].pieces.length));
    await expect(page.getByTestId('cv-level')).toHaveAttribute('data-level', String(lib[k].level));
    await expect(page.getByTestId('cv-expand')).toBeEnabled({ timeout: LONG });
  }
  // the tiles are the same circuit's at every depth
  await expect(tiles).toHaveAttribute('data-n', String(x.tiles()));

  // Auto goes on by itself; Cancel stops it
  const before = await counters(page);
  await page.getByTestId('cv-auto').click();
  await expect(page.getByTestId('cv-auto')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await counters(page)).depths, { timeout: LONG }).toBeGreaterThan(before.depths);
  // a small circuit can reach the tiles first, which ends Auto and leaves nothing to cancel
  if (await page.getByTestId('cv-cancel').isEnabled()) await page.getByTestId('cv-cancel').click();
  await expect(page.getByTestId('cv-auto')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('cv-expand')).toBeEnabled({ timeout: LONG });
  const stopped = await counters(page);
  await page.waitForTimeout(3000);
  expect(await counters(page)).toEqual(stopped);
  expect(stopped.level).toBeLessThan(before.level);
  expect(stopped.segments).toBeGreaterThanOrEqual(before.segments);

  // Undo goes back one depth, to the counts it had
  let lastLib = lib[lib.length - 1];
  while (lastLib.level > stopped.level + 1) { lastLib = (await x.expand(lastLib))!; lib.push(lastLib); }
  await page.getByTestId('cv-undo').click();
  await expect(page.getByTestId('cv-thumb')).toHaveCount(stopped.depths - 1);
  await expect(page.getByTestId('cv-level')).toHaveAttribute('data-level', String(stopped.level + 1));
  await expect(page.getByTestId('cv-segments')).toHaveAttribute('data-n', String(lastLib.pieces.length));

  // the exact test on the depoked lines says where the circuit is harmonic from
  await expect(page.getByTestId('cv-exact')).toContainText(/harmonic from L\d+|fails at/);
  expect(errors).toEqual([]);
});

test('a link to no circuit says so', async ({ page }) => {
  await page.goto('circuit.html?rule=258');
  await expect(page.getByTestId('cv-none')).toBeVisible();
});
