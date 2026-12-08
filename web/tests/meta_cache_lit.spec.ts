import { expect, test, type Page } from '@playwright/test';
import type { MetaHook } from '../src/pages/metaExplorer/view/metaView';

/**
 * Meta Explorer, the cached metatiles while a strand is traced: the lines
 * of each metatile the trail passes through are drawn in the trail's
 * colour, the rest faded, in every column down to the tiles.
 */
test.use({
  viewport: { width: 1100, height: 820 },
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});
const LONG = 120_000;
test.setTimeout(400_000);
declare global { interface Window { __metaExplorer?: MetaHook } }

async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => { const h = window.__metaExplorer; return !!h && h.camera !== null && h.vertexCount > 0 && !h.busy; }, null, { timeout: LONG });
}

/** Lit lines in the panel: in all, and per column. */
const litCounts = (page: Page): Promise<{ total: string | null; byLevel: Record<string, number>; drawn: number }> => page.evaluate(() => {
  const root = document.querySelector<HTMLElement>('[data-testid=mx-cache]');
  const byLevel: Record<string, number> = {};
  for (const f of document.querySelectorAll<HTMLElement>('[data-testid=mx-cached]')) {
    const n = Number(f.dataset.lit || 0);
    byLevel[f.dataset.level!] = (byLevel[f.dataset.level!] ?? 0) + n;
  }
  return { total: root?.dataset.lit ?? null, byLevel, drawn: document.querySelectorAll('[data-testid=mx-cache] .mx-tile__lit').length };
});

async function tapLine(page: Page): Promise<void> {
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  const spot = await page.evaluate(() => {
    const h = window.__metaExplorer!;
    const w = document.querySelector<HTMLCanvasElement>('[data-testid=mx-canvas]')!.getBoundingClientRect();
    let best: { d: number; x: number; y: number } | null = null;
    for (const s of h.sample(Infinity, 'strand' as never)) {
      const p = h.toCanvas((s.at[0] + s.at[2]) / 2, (s.at[1] + s.at[3]) / 2);
      if (!p) continue;
      const d = Math.hypot(p.x - w.width / 2, p.y - w.height / 2);
      if (d > 30 && (!best || d < best.d)) best = { d, x: p.x, y: p.y };
    }
    return best;
  });
  expect(spot).not.toBeNull();
  await page.mouse.click(box.x + spot!.x, box.y + spot!.y);
}

for (const [name, query] of [['128 · 010100000', '?rule=128&combo=010100000'], ['023468 · 110000001', '?rule=023468&combo=110000001']] as const) {
  test(`${name}: tracing a strand lights the lines it passes through in every column of the cache`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
    await page.goto(`meta.html${query}`);
    await settled(page);
    await page.getByTestId('mx-cache-toggle').click();
    await expect(page.getByTestId('mx-cache')).toBeVisible();
    // nothing traced: no line is lit or faded
    expect((await litCounts(page)).total).toBe('');
    await expect(page.locator('[data-testid=mx-cache] .metatile__line.is-faded')).toHaveCount(0);

    await page.getByTestId('mx-pace').fill('4');
    await tapLine(page);
    await page.waitForFunction(() => (window.__metaExplorer?.trail?.lines ?? 0) >= 2, null, { timeout: LONG });
    await expect.poll(async () => Number((await litCounts(page)).total), { timeout: LONG }).toBeGreaterThan(0);
    const first = await litCounts(page);
    // the tiles are lit, and the panel's count is the lit paths drawn
    expect(first.byLevel['0']).toBeGreaterThan(0);
    expect(first.drawn).toBeGreaterThan(0);
    await expect(page.locator('[data-testid=mx-cache] .metatile__line.is-faded').first()).toBeVisible();
    const colour = await page.locator('[data-testid=mx-cache] .mx-tile__lit').first().evaluate((el) => getComputedStyle(el).stroke);
    const accent = await page.evaluate(() => { const s = document.createElement('span'); s.style.color = 'var(--accent)'; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; });
    expect(colour).toBe(accent);

    // the trail grows: so does what is lit
    await page.getByTestId('mx-pace-full').check();
    await expect.poll(async () => Number((await litCounts(page)).total), { timeout: LONG }).toBeGreaterThan(Number(first.total));

    // zoomed out to level 2 (each button is half a level), the trail is walked there and the column above lights as well
    await page.getByTestId('mx-pace-full').uncheck();
    for (let i = 0; i < 4; i++) await page.getByTestId('mx-out').click();
    await page.waitForFunction(() => (window.__metaExplorer?.camera?.level ?? 0) > 1.99, null, { timeout: LONG });
    await settled(page);
    await expect.poll(async () => (await litCounts(page)).byLevel['3'] ?? 0, { timeout: LONG }).toBeGreaterThan(0);

    await page.getByTestId('mx-trace-clear').click();
    await expect.poll(async () => (await litCounts(page)).total, { timeout: LONG }).toBe('');
    await expect(page.locator('[data-testid=mx-cache] .metatile__line.is-faded')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
