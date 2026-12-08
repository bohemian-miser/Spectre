import { expect, test, type Page } from '@playwright/test';
import { HEX_TYPES } from '../src/core';
import { Borders } from '../src/lib/hierarchy/borders';
import { circuitsAt } from '../src/lib/hierarchy/catalogue';
import { depokedState } from '../src/lib/hierarchy/depoke';

/**
 * The Corner circles removed toggle on Climb and Build-up: it applies to the
 * depoked metatiles only, the numbers shown are the library's with
 * `corners: 'circles'`, and the address and the other controls keep it.
 */
test.use({
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const LONG = 240_000;
const WIDTHS = [1280, 400];
const A = { rule: '023468', combo: '110000001' };
const B = { rule: '258', combo: '001010110' };
const nums = (r: string): number[] => [...r].map(Number);
const CIRCLES = { corners: 'circles' } as const;
const nf = (n: number | bigint): string => n.toLocaleString('en-US');

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
  return errors;
}

const noSideways = async (page: Page, width: number): Promise<void> => {
  if (width <= 400) expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
};

/** The corners button's state: disabled or not, pressed or not. */
const corners = (page: Page, id: string) => ({
  off: async () => { await expect(page.getByTestId(id)).toBeDisabled(); await expect(page.getByTestId(id)).toHaveAttribute('aria-pressed', 'false'); },
  ready: async () => { await expect(page.getByTestId(id)).toBeEnabled(); await expect(page.getByTestId(id)).toHaveAttribute('aria-pressed', 'false'); },
  on: async () => { await expect(page.getByTestId(id)).toBeEnabled(); await expect(page.getByTestId(id)).toHaveAttribute('aria-pressed', 'true'); },
});

// Climb

/** Lines drawn in each cell of a level, by type. */
const cellLines = (page: Page, level: number): Promise<Record<string, number>> => page.evaluate((l) => {
  const out: Record<string, number> = {};
  for (const c of document.querySelectorAll(`[data-testid="lg-cell"][data-level="${l}"]`)) out[c.getAttribute('data-type')!] = Number(c.getAttribute('data-lines'));
  return out;
}, level);

const linesAt = (rule: string, combo: string, level: number, on: boolean): Record<string, number> => {
  const s = depokedState(nums(rule), combo, level, on ? CIRCLES : {});
  return Object.fromEntries(HEX_TYPES.map((T) => [T, s[T].mate.length / 2]));
};

async function climbFlow(page: Page, width: number, { rule, combo }: { rule: string; combo: string }): Promise<void> {
  const errors = watchErrors(page);
  await page.setViewportSize({ width, height: 900 });
  const L = 4;
  const plain = linesAt(rule, combo, L, false), circles = linesAt(rule, combo, L, true);
  expect(circles).not.toEqual(plain);

  await page.goto(`climb.html?rule=${rule}&combo=${combo}`);
  await expect(page.getByTestId('lg-cell')).toHaveCount(63, { timeout: LONG });
  await corners(page, 'cl-corners').off();
  await page.getByTestId('cl-depoked').click();
  await corners(page, 'cl-corners').ready();
  await expect.poll(() => cellLines(page, L), { timeout: LONG }).toEqual(plain);

  await page.getByTestId('cl-corners').click();
  await corners(page, 'cl-corners').on();
  await expect(page).toHaveURL(/corners=1/);
  await expect.poll(() => cellLines(page, L), { timeout: LONG }).toEqual(circles);
  await noSideways(page, width);

  await page.goto(`climb.html?rule=${rule}&combo=${combo}&depoke=1&corners=1`);
  await corners(page, 'cl-corners').on();
  await expect.poll(() => cellLines(page, L), { timeout: LONG }).toEqual(circles);
  await expect(page.getByTestId('cl-controls')).toBeVisible();
  await noSideways(page, width);
  await page.screenshot({ path: `out/corner_climb_${rule}_${width}.png` });

  await page.getByTestId('cl-corners').click();
  await corners(page, 'cl-corners').ready();
  await expect(page).not.toHaveURL(/corners=1/);
  await expect.poll(() => cellLines(page, L), { timeout: LONG }).toEqual(plain);
  await page.getByTestId('cl-raw').click();
  await corners(page, 'cl-corners').off();
  await expect(page).not.toHaveURL(/depoke=1|corners=1/);
  await noSideways(page, width);
  expect(errors).toEqual([]);
}

for (const width of WIDTHS) {
  test(`Climb ${A.rule} · ${A.combo} at ${width}: the toggle follows the library`, async ({ page }) => {
    test.setTimeout(LONG * 2);
    await climbFlow(page, width, A);
  });
  test(`Climb ${B.rule} · ${B.combo} at ${width}: the toggle follows the library`, async ({ page }) => {
    test.setTimeout(LONG * 2);
    await climbFlow(page, width, B);
  });

  test(`Climb at ${width}: every other control with the toggle on`, async ({ page }) => {
    test.setTimeout(LONG * 2);
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`climb.html?rule=${A.rule}&combo=${A.combo}&depoke=1&corners=1`);
    await expect.poll(() => cellLines(page, 4), { timeout: LONG }).toEqual(linesAt(A.rule, A.combo, 4, true));
    const still = async (): Promise<void> => { await corners(page, 'cl-corners').on(); await expect(page).toHaveURL(/corners=1/); await noSideways(page, width); };

    // a line to climb from
    const line = page.locator('[data-testid="lg-cell"][data-level="3"] path.lg-line').first();
    await line.scrollIntoViewIfNeeded();
    const pt = await line.evaluate((p: SVGPathElement) => {
      const m = p.getPointAtLength(p.getTotalLength() * 0.5);
      const q = new DOMPoint(m.x, m.y).matrixTransform((p.ownerSVGElement as SVGSVGElement).getScreenCTM()!);
      return { x: q.x, y: q.y };
    });
    await page.mouse.click(pt.x, pt.y);
    await expect(page.getByTestId('cl-start')).toBeVisible({ timeout: LONG });
    await expect(page.getByTestId('cl-climbing')).toHaveCount(0, { timeout: LONG });
    await still();

    await page.getByTestId('cl-mode-seed').click();
    await page.getByTestId('cl-seed').fill('2');
    await expect(page.getByTestId('cl-climbing')).toHaveCount(0, { timeout: LONG });
    await still();
    await page.getByTestId('cl-mode-all').click();
    await page.getByTestId('cl-size').fill('200');
    await expect(page.getByTestId('cl-climbing')).toHaveCount(0, { timeout: LONG });
    for (const f of await page.locator('[data-testid^="cl-filter-"]').all()) await f.click();
    await still();
    if (await page.getByTestId('cl-path-next').count() && await page.getByTestId('cl-path-next').isEnabled()) await page.getByTestId('cl-path-next').click();
    await page.getByTestId('cl-more').click();
    await expect(page.getByTestId('cl-more')).toBeEnabled({ timeout: LONG });
    await still();

    await page.getByTestId('cl-clear').click();
    await expect(page.getByTestId('cl-start')).toHaveCount(0);
    await still();

    // another combination, and back
    await page.getByTestId('cl-preset-line').click();
    await expect(page.getByTestId('cl-now')).toContainText('128');
    await expect.poll(() => cellLines(page, 3), { timeout: LONG }).toEqual(linesAt('128', '010100000', 3, true));
    await still();
    await page.getByTestId('cl-preset-start').click();
    await expect.poll(() => cellLines(page, 4), { timeout: LONG }).toEqual(linesAt(A.rule, A.combo, 4, true));
    await still();
    expect(errors).toEqual([]);
  });
}

// Build-up

const KIND: Record<string, string> = { inside: 'inside a supertile', joins: 'closed by joins while depoking', turns: 'two turns across an edge', corners: 'three arcs round a corner' };

/** The circuits listed for the level shown, as `kind|tiles|copies`, sorted. */
const listed = async (page: Page): Promise<string[]> => {
  const texts = await page.locator('[data-testid="bu-dp-level-circuits"] li').allTextContents();
  return texts.map((t) => {
    const m = /^([\d,]+) tiles ×([\d,]+), (.*?) \(/.exec(t)!;
    const kind = Object.keys(KIND).find((k) => KIND[k] === m[3])!;
    return `${kind}|${m[1].replace(/,/g, '')}|${m[2].replace(/,/g, '')}`;
  }).sort();
};

const expected = (b: Borders, level: number): string[] => {
  const by = new Map<string, number>();
  for (const c of circuitsAt(b, level)) by.set(`${c.kind}|${c.tiles}`, (by.get(`${c.kind}|${c.tiles}`) ?? 0) + 1);
  return [...by].map(([k, n]) => `${k}|${n}`).sort();
};

const TOP = 8;

/** The depoked levels built to TOP, the circuits of `level`, the crossings of level 4 and the repeat, as the library has them. */
async function buildupShows(page: Page, b: Borders, level: number): Promise<void> {
  await expect(page.getByTestId('bu-dp-status')).toHaveAttribute('data-built', String(TOP), { timeout: LONG });
  await pickRung(page, level);
  await expect(page.getByTestId('bu-level')).toHaveText(`Level ${level}`);
  await expect.poll(() => listed(page), { timeout: LONG }).toEqual(expected(b, level));
  const crossings = HEX_TYPES.reduce((a, T) => a + b.state(4)[T].mate.length, 0);
  await expect(page.locator('[data-testid="bu-rung"][data-level="4"]')).toContainText(`${nf(crossings)} crossings`);
  const r = b.repeat();
  if (r) {
    const cat = page.getByTestId('bu-dp-catalogue');
    await expect(cat).toHaveAttribute('data-start', String(r.start), { timeout: LONG });
    await expect(cat).toHaveAttribute('data-period', String(r.length));
    await expect(cat).toHaveAttribute('data-failed', '');
    await expect(page.getByTestId('bu-dp-norepeat')).toHaveCount(0);
  } else {
    await expect(page.getByTestId('bu-dp-norepeat')).toBeVisible({ timeout: LONG });
    await expect(page.getByTestId('bu-dp-catalogue')).toHaveCount(0);
  }
}

/** The ladder scrolls sideways on a phone, so the rung is clicked in the page, not at a point on the screen. */
const pickRung = (page: Page, level: number): Promise<void> => page.locator(`[data-testid="bu-rung"][data-level="${level}"] .bu-rung-head`).evaluate((el) => (el as HTMLElement).click());

async function buildTo(page: Page): Promise<void> {
  await page.getByTestId('bu-dp-target').fill(String(TOP));
  await page.getByTestId('bu-dp-build').click();
}

function borders(rule: string, combo: string, on: boolean): Borders {
  const b = new Borders(nums(rule), combo, { depoked: true, corners: on ? 'circles' : undefined });
  for (let l = 1; l <= TOP; l++) b.state(l);
  return b;
}

async function buildupFlow(page: Page, width: number, { rule, combo }: { rule: string; combo: string }, level: number): Promise<void> {
  const errors = watchErrors(page);
  await page.setViewportSize({ width, height: 900 });
  const plain = borders(rule, combo, false), circles = borders(rule, combo, true);
  expect(expected(circles, level)).not.toEqual(expected(plain, level));

  await page.goto(`buildup.html?rule=${rule}&combo=${combo}&level=${level}`);
  await corners(page, 'bu-corners').off();
  await page.getByTestId('bu-depoked').click();
  await corners(page, 'bu-corners').ready();
  await buildTo(page);
  await buildupShows(page, plain, level);

  await page.getByTestId('bu-corners').click();
  await corners(page, 'bu-corners').on();
  await expect(page).toHaveURL(/corners=1/);
  await buildupShows(page, circles, level);
  await noSideways(page, width);

  await page.goto(`buildup.html?rule=${rule}&combo=${combo}&level=${level}&depoke=1&corners=1`);
  await corners(page, 'bu-corners').on();
  await buildTo(page);
  await buildupShows(page, circles, level);
  await noSideways(page, width);
  await page.screenshot({ path: `out/corner_buildup_${rule}_${width}.png` });

  await page.getByTestId('bu-corners').click();
  await corners(page, 'bu-corners').ready();
  await expect(page).not.toHaveURL(/corners=1/);
  await expect.poll(() => listed(page), { timeout: LONG }).toEqual(expected(plain, level));
  await page.getByTestId('bu-raw').click();
  await corners(page, 'bu-corners').off();
  await expect(page).not.toHaveURL(/depoke=1|corners=1/);
  await noSideways(page, width);
  expect(errors).toEqual([]);
}

for (const width of WIDTHS) {
  test(`Build-up ${A.rule} · ${A.combo} at ${width}: the toggle follows the library`, async ({ page }) => {
    test.setTimeout(LONG * 3);
    await buildupFlow(page, width, A, 2);
  });
  test(`Build-up ${B.rule} · ${B.combo} at ${width}: the toggle follows the library`, async ({ page }) => {
    test.setTimeout(LONG * 3);
    await buildupFlow(page, width, B, 1);
  });

  test(`Build-up at ${width}: every other control with the toggle on`, async ({ page }) => {
    test.setTimeout(LONG * 3);
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height: 900 });
    const b = borders(A.rule, A.combo, true);
    await page.goto(`buildup.html?rule=${A.rule}&combo=${A.combo}&level=2&depoke=1&corners=1`);
    await buildTo(page);
    await buildupShows(page, b, 2);
    const still = async (): Promise<void> => { await corners(page, 'bu-corners').on(); await expect(page).toHaveURL(/corners=1/); await noSideways(page, width); };

    for (const l of [0, 3, 5, 2]) {
      await pickRung(page, l);
      await expect(page.getByTestId('bu-level')).toHaveText(l === 0 ? 'Tiles' : `Level ${l}`);
      await still();
    }
    await page.getByTestId('bu-next').click();
    await expect(page.getByTestId('bu-dp-status')).toHaveAttribute('data-built', '9', { timeout: LONG });
    await page.getByTestId('bu-dp-grid').locator('path').first().click({ force: true });
    await still();
    await page.getByTestId('bu-dp-target').fill('10');
    await page.getByTestId('bu-dp-build').click();
    await expect(page.getByTestId('bu-dp-status')).toHaveAttribute('data-built', '10', { timeout: LONG });
    await still();

    // the combination picker: the same combination built again
    await page.locator('details.bu-about summary').click();
    await page.locator('details', { hasText: 'Combination' }).locator('summary').first().click();
    await page.getByTestId('shapes-combo-add').click();
    await pickRung(page, 2);
    await expect.poll(() => listed(page), { timeout: LONG }).toEqual(expected(b, 2));
    await still();
    expect(errors).toEqual([]);
  });
}
