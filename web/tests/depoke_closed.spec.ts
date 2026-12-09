import { expect, test, type Page } from '@playwright/test';
import { Borders } from '../src/lib/hierarchy/borders';
import { circuitsAt } from '../src/lib/hierarchy/catalogue';
import { LONG, settled } from './thresholdCheck';

/**
 * Meta (depoke), Circuits closed: zooming the board out a level adds the
 * circuits closing at that level (`circuitsAt` on the depoked build), one
 * entry per shape with its tile counts; zooming in keeps them, Clear empties
 * the list and so does another combination.
 */
test.use({
  viewport: { width: 1200, height: 860 },
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

interface Hook { level: number; t: number }
const levelNow = (page: Page): Promise<number> => page.evaluate(() => { const h = (window as never as { __metaExplorer?: Hook }).__metaExplorer; return h ? h.level + h.t : -1; });

interface Panel { total: number; upto: string; waiting: string; entries: { times: number; sizes: string[] }[] }
const panel = (page: Page): Promise<Panel> => page.getByTestId('dp-closed').evaluate((el: HTMLElement) => ({
  total: Number(el.dataset.total),
  upto: el.dataset.upto ?? '',
  waiting: el.dataset.waiting ?? '',
  entries: [...el.querySelectorAll<HTMLElement>('[data-testid=dp-closed-entry]')].map((e) => ({ times: Number(e.dataset.times), sizes: (e.dataset.sizes ?? '').split(' ').filter(Boolean) })),
}));

/** Every tile count listed, as `tiles@level`. */
const sizesOf = (p: Panel): Set<string> => new Set(p.entries.flatMap((e) => e.sizes));

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`depoke.html?${query}`);
  await expect(page.getByTestId('mx-canvas')).toHaveCount(1, { timeout: LONG });
  await page.addStyleTag({ content: '[data-testid=mx-host]:not(:fullscreen) { height: 360px !important; min-height: 0 !important; }' });
  await page.getByTestId('dp-closed').scrollIntoViewIfNeeded();
  await settled(page);
}

/** Out to a whole level with the zoom button, then until the panel has that level's circuits. */
async function outTo(page: Page, level: number): Promise<Panel> {
  while ((await levelNow(page)) < level - 1e-6) {
    await page.getByTestId('mx-out').click();
    await page.waitForTimeout(300);
  }
  await expect(page.getByTestId('dp-closed')).toHaveAttribute('data-upto', String(level), { timeout: LONG * 2 });
  await expect(page.getByTestId('dp-closed')).toHaveAttribute('data-waiting', '', { timeout: LONG * 2 });
  return panel(page);
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(`${m.text()} ${m.location().url}`)) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

/** The library's circuits closing at levels 0 to `top`, as the panel's total counts them. */
function expected(rule: string, combo: string, top: number, corners: boolean): number[] {
  const b = new Borders([...rule].map(Number), combo, { depoked: true, ...(corners && { corners: 'circles' as const }) });
  return Array.from({ length: top + 1 }, (_, l) => circuitsAt(b, l).length);
}

test('01234568 · 240123444, corner circles removed: each level out adds its circuits, with their tile counts', async ({ page }) => {
  test.setTimeout(LONG * 10);
  const errors = watchErrors(page);
  await open(page, 'rule=01234568&combo=240123444&corners=1');
  const perLevel = expected('01234568', '240123444', 4, true);
  const want: Record<number, string[]> = { 1: ['3@1'], 2: ['30@2'], 3: ['60@3', '462@3', '663@3'], 4: ['3882@4', '5466@4'] };
  let last = 0;
  for (let L = 1; L <= 4; L++) {
    const p = await outTo(page, L);
    const sizes = sizesOf(p);
    for (const s of want[L]) expect(sizes, `level ${L}: ${[...sizes].join(' ')}`).toContain(s);
    expect(p.total).toBe(perLevel.slice(0, L + 1).reduce((a, x) => a + x, 0));
    expect(p.entries.reduce((a, e) => a + e.times, 0)).toBe(p.total);
    expect(p.total).toBeGreaterThan(last);
    last = p.total;
  }
  // in again: nothing is taken off
  const before = await panel(page);
  while ((await levelNow(page)) > 1e-6) { await page.getByTestId('mx-in').click(); await page.waitForTimeout(300); }
  await page.waitForTimeout(1000);
  expect(await panel(page)).toEqual(before);
  // Clear empties it, and the next level out fills it again from there
  await page.getByTestId('dp-closed-clear').click();
  await expect(page.getByTestId('dp-closed')).toHaveAttribute('data-total', '0');
  await expect(page.getByTestId('dp-closed-entry')).toHaveCount(0);
  const again = await outTo(page, 1);
  expect(again.total).toBe(perLevel[1]);
  expect(sizesOf(again)).toContain('3@1');
  // another combination: empty
  await page.getByTestId('dp-preset-start').click();
  await expect(page.getByTestId('dp-closed')).toHaveAttribute('data-upto', /^0?$/, { timeout: LONG });
  await expect.poll(async () => (await panel(page)).total, { timeout: LONG }).toBe(expected('258', '001010110', 0, true)[0]);
  expect(errors).toEqual([]);
});

test('258 · 001010110: the totals follow the library level by level, and an entry opens the circuit viewer', async ({ page }) => {
  test.setTimeout(LONG * 10);
  const errors = watchErrors(page);
  await open(page, 'rule=258&combo=001010110');
  const perLevel = expected('258', '001010110', 4, false);
  for (let L = 1; L <= 4; L++) {
    const p = await outTo(page, L);
    expect(p.total).toBe(perLevel.slice(0, L + 1).reduce((a, x) => a + x, 0));
  }
  const link = page.getByTestId('dp-closed-link').first();
  await expect(link).toHaveCount(1, { timeout: LONG * 2 });
  expect(await link.getAttribute('href')).toMatch(/circuit\.html\?rule=258&combo=001010110&/);
  expect(errors).toEqual([]);
});
