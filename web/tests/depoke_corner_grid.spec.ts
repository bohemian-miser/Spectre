import { expect, test, type Page } from '@playwright/test';
import { HEX_TYPES } from '../src/core';
import { depokeSteps, depokedState } from '../src/lib/hierarchy/depoke';
import { depokedCircuits } from '../src/lib/hierarchy/tileCount';
import { sameBorder } from '../src/pages/period/period';

/**
 * Meta (depoke) with corner circles removed, on 023468 · 110000001: the
 * grid's iterations take the pokes off first, every level together, then
 * the corner circles; Run to stable ends on the library's metatiles; and
 * tapping a corner arc lights its circle in the three metatiles round the
 * vertex.
 */
test.use({
  viewport: { width: 1280, height: 1000 },
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const RULE = [0, 2, 3, 4, 6, 8], COMBO = '110000001', C = { corners: 'circles' } as const;
const LEVELS = [0, 1, 2, 3, 4, 5];
const LONG = 240_000;

/** By level: the library's steps, as runs of poke steps and corner steps in turn, pokes first. */
const runsOf = (level: number): number[] => {
  const kinds = depokeSteps(RULE, COMBO, level, 'Delta', C).map((s) => (s.corners ? 'c' : 'p'));
  const out: number[] = [0];
  let kind = 'p';
  for (const k of kinds) {
    if (k !== kind) { out.push(0); kind = k; }
    out[out.length - 1]++;
  }
  return out;
};

const head = (page: Page, level: number) => page.locator(`[data-testid="dp-head"][data-level="${level}"]`);

test('the iterations: pokes on every level, then corner circles, to the library\'s metatiles', async ({ page }) => {
  test.setTimeout(LONG * 4);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`depoke.html?rule=023468&combo=${COMBO}&corners=1`, { timeout: LONG });
  await expect(head(page, 5)).toHaveCount(1, { timeout: LONG });
  await expect(page.getByTestId('dp-building')).toHaveCount(0, { timeout: LONG });

  const runs = LEVELS.map(runsOf);
  const phases = Math.max(...runs.map((r) => r.length));
  const lengths = Array.from({ length: phases }, (_, i) => Math.max(...runs.map((r) => r[i] ?? 0)));
  const total = lengths.reduce((a, b) => a + b, 0);
  expect(runs[4]).toEqual([4, 4]);
  expect(depokeSteps(RULE, COMBO, 4, 'Delta', C).length).toBe(8);
  await expect(head(page, 4)).toHaveAttribute('data-steps', '8');
  const iter = page.getByTestId('dp-iter');
  await expect(iter).toHaveAttribute('data-steps', String(total));

  // every iteration is of one kind on every level, pokes first
  let k = 0;
  for (let i = 0; i < phases; i++) {
    const kind = i % 2 ? 'corner' : 'poke';
    for (let n = 0; n < lengths[i]; n++, k++) {
      await expect(iter).toHaveAttribute('data-iter', String(k));
      await expect(iter).toHaveAttribute('data-kind', kind);
      await expect(iter).toContainText(`iteration ${k} of ${total} · ${kind === 'corner' ? 'corner circles' : 'pokes'}`);
      for (const l of LEVELS) {
        const h = await head(page, l).getAttribute('data-kind');
        expect([kind, 'none'], `level ${l} at iteration ${k}`).toContain(h);
      }
      await page.getByTestId('dp-next').click();
    }
  }
  await expect(iter).toHaveAttribute('data-iter', String(total));
  await expect(iter).toHaveAttribute('data-stable', 'yes');
  for (const l of LEVELS) {
    const want = HEX_TYPES.reduce((n, T) => n + depokedState(RULE, COMBO, l, C)[T].mate.length, 0);
    await expect(head(page, l)).toHaveAttribute('data-crossings', String(want), { timeout: LONG });
    if (l >= 1) expect([52, 60]).toContain(want);
  }
  await expect(head(page, 4)).toHaveAttribute('data-crossings', '60');

  // Run to stable from the start lands on the same
  await page.getByTestId('dp-reset').click();
  await page.getByTestId('dp-stable').click();
  await expect(iter).toHaveAttribute('data-iter', String(total));
  await expect(head(page, 4)).toHaveAttribute('data-crossings', '60');
  await expect(head(page, 3)).toHaveAttribute('data-crossings', '52');
  // the levels repeat with period 2 from level 3: level 5's metatiles are level 3's, and the cell says which earlier one it equals
  for (const T of HEX_TYPES) {
    expect(sameBorder(depokedState(RULE, COMBO, 5, C)[T], depokedState(RULE, COMBO, 3, C)[T])).toBe(true);
    await expect(page.locator(`[data-testid="lg-cell"][data-type="${T}"][data-level="5"] .lg-caption`)).toHaveText(/^same as .*L[13]$/);
  }
  expect(errors).toEqual([]);
});

test('tapping a corner arc lights its circle in the three metatiles round the vertex', async ({ page }) => {
  test.setTimeout(LONG * 4);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`depoke.html?rule=023468&combo=${COMBO}&corners=1`, { timeout: LONG });
  await expect(head(page, 5)).toHaveCount(1, { timeout: LONG });
  await expect(page.getByTestId('dp-building')).toHaveCount(0, { timeout: LONG });
  const iter = page.getByTestId('dp-iter');
  // to the first corner step
  for (let k = 0; ; k++) {
    if ((await iter.getAttribute('data-kind')) === 'corner') break;
    expect(k).toBeLessThan(10);
    await page.getByTestId('dp-next').click();
    await expect(iter).toHaveAttribute('data-iter', String(k + 1));
  }
  await expect(head(page, 4)).toHaveAttribute('data-kind', 'corner');
  // the arcs about to go are marked before Next
  const marks = page.locator('[data-testid="lg-cell"][data-level="4"] .dp-corner__arc');
  await expect(marks.first()).toBeVisible({ timeout: LONG });

  // tap marked arcs until one whose circle is in three different metatiles
  const count = await marks.count();
  let found = false;
  for (let i = 0; i < count && !found; i++) {
    const at = await marks.nth(i).evaluate((el) => {
      const p = el as SVGPathElement, m = p.getPointAtLength(p.getTotalLength() / 2), ctm = p.getScreenCTM()!;
      return { x: m.x * ctm.a + m.y * ctm.c + ctm.e, y: m.x * ctm.b + m.y * ctm.d + ctm.f };
    });
    await page.mouse.click(at.x, at.y);
    const info = page.getByTestId('dp-circle');
    await expect(info).toBeVisible();
    const arcs = page.locator('[data-testid="dp-circle-arc"]');
    const cells = await arcs.evaluateAll((xs) => [...new Set(xs.map((x) => `${x.closest('[data-testid="lg-cell"]')?.getAttribute('data-type')}|${x.closest('[data-testid="lg-cell"]')?.getAttribute('data-level')}`))]);
    if ((await arcs.count()) !== 3 || cells.length !== 3) continue;
    found = true;
    expect(cells.every((c) => c.endsWith('|4'))).toBe(true);
    await expect(info).toHaveAttribute('data-fate', 'next');
    await expect(info).toContainText('corner class');
    const tiles = BigInt((await info.getAttribute('data-tiles'))!);
    const circles = [0, 1, 2, 3, 4].flatMap((l) => depokedCircuits(RULE, COMBO, l, C).filter((x) => x.kind === 'corners').map((x) => x.tiles));
    expect(circles).toContain(tiles);
  }
  expect(found, 'a marked arc whose circle is in three cells').toBe(true);
  // the circle belongs to the iteration it was tapped at: Run to stable drops it
  await page.getByTestId('dp-stable').click();
  await expect(iter).toHaveAttribute('data-stable', 'yes');
  await expect(page.getByTestId('dp-circle')).toHaveCount(0);
  await expect(page.locator('[data-testid="dp-circle-arc"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});
