import { expect, test, type Page } from '@playwright/test';
import { depokedCircuits } from '../src/lib/hierarchy/tileCount';
import { LONG, settled } from './thresholdCheck';

/**
 * Meta (depoke), Depoked mode: a tapped circuit shows its tiles fully
 * expanded and the level it closes at, the library's count
 * (`depokedCircuits`), and Open in Explorer opens the Explorer tracing it,
 * with the same number of tiles.
 */
test.use({
  viewport: { width: 1100, height: 820 },
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const RULE = [2, 5, 8], COMBO = '001010110';

interface Hook {
  level: number; t: number;
  trail: { id: number } | null;
  sample(n: number, kind?: string): { at: [number, number, number, number]; open?: boolean }[];
  toCanvas(x: number, y: number): { x: number; y: number } | null;
}

/** The middles of the drawn strands of closed circuits, nearest the canvas's centre first, in canvas pixels. */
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

async function board(page: Page, level: number, query = `rule=258&combo=${COMBO}`): Promise<void> {
  await page.goto(`depoke.html?${query}`);
  await page.addStyleTag({ content: '[data-testid=mx-host]:not(:fullscreen) { height: 420px !important; min-height: 0 !important; }' });
  await page.getByTestId('mx-canvas').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await settled(page);
  for (let k = 0; k < 2 * level; k++) await page.getByTestId('mx-out').click();
  await page.waitForFunction((l) => { const h = (window as never as { __metaExplorer: Hook }).__metaExplorer; return h.level + h.t >= l - 1e-6; }, level, { timeout: LONG });
  await settled(page);
  await page.getByTestId('mx-follow').uncheck();
  await page.getByTestId('mx-canvas').evaluate((el) => el.scrollIntoView({ block: 'center' }));
}

/** Tap drawn lines near the middle until one is on a closed circuit; its stat. */
async function tapCircuit(page: Page): Promise<{ tiles: bigint; closes: number; text: string }> {
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  for (const spot of (await spots(page)).slice(0, 12)) {
    await page.mouse.click(box.x + spot.x, box.y + spot.y);
    const stat = page.getByTestId('dp-circuit');
    try {
      await expect(stat).toBeVisible({ timeout: 20_000 });
      await expect(stat).not.toHaveAttribute('data-kind', 'climbing', { timeout: LONG });
    } catch { continue; }
    if ((await stat.getAttribute('data-kind')) !== 'closed') continue;
    return { tiles: BigInt((await stat.getAttribute('data-tiles'))!), closes: Number(await stat.getAttribute('data-closes')), text: await page.getByTestId('dp-circuit-text').innerText() };
  }
  throw new Error('no closed circuit near the middle');
}

test('Depoked: a tapped circuit shows the library\'s tile count and the level it closes at', async ({ page }) => {
  test.setTimeout(LONG * 4);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await board(page, 2);
  const c = await tapCircuit(page);
  const library = depokedCircuits(RULE, COMBO, c.closes).map((x) => x.tiles);
  console.log(`tapped: ${c.text}; circuits closing at L${c.closes}: ${[...new Set(library.map(String))].join(', ')}`);
  expect(library).toContain(c.tiles);
  expect(c.text).toContain(c.tiles.toLocaleString('en-US'));
  expect(c.text).toContain(`closes at L${c.closes}`);
  expect(errors).toEqual([]);
});

test('Depoked: Open in Explorer traces the tapped circuit, with the same number of tiles', async ({ page }) => {
  test.setTimeout(LONG * 5);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // the circuits that close near the middle at level 2 are a few tiles: small enough for the Explorer to walk round
  await board(page, 2);
  const c = await tapCircuit(page);
  const link = page.getByTestId('dp-open-explorer');
  await expect(link).toBeVisible({ timeout: LONG });
  await link.click();
  await expect(page.getByTestId('inf-instances')).not.toHaveText('0 instances', { timeout: LONG });
  await expect(page.getByTestId('inf-trace')).toContainText('closed circuit', { timeout: LONG });
  await expect(page.getByTestId('inf-shapes')).toContainText(`${c.tiles.toLocaleString('en-US')} tiles`);
  expect(errors).toEqual([]);
});

test('Depoked: a tapped circuit where the possible neighbours\' turns differ in tiles still gets a number', async ({ page }) => {
  // in 01234568 · 400420040 two neighbours that can lie across one pair hold turns of 7 and 4 tiles from level 1 on;
  // the board's tiling says which one does
  test.setTimeout(LONG * 4);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await board(page, 2, 'rule=01234568&combo=400420040');
  const c = await tapCircuit(page);
  expect(c.tiles).toBeGreaterThan(0n);
  expect(c.text).toContain(`${c.tiles.toLocaleString('en-US')} tiles`);
  expect(c.text).not.toContain('depends');
  expect(errors).toEqual([]);
});
