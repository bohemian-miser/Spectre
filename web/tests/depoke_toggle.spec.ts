import { expect, test, type Page } from '@playwright/test';
import { HEX_TYPES } from '../src/core';
import { Borders } from '../src/lib/hierarchy/borders';
import { depokedLines, depokedState } from '../src/lib/hierarchy/depoke';
import { Fates } from '../src/lib/hierarchy/fates';
import { circuitsAt } from '../src/lib/hierarchy/catalogue';

/**
 * The Raw / Depoked toggle on Climb and Build-up: the counts shown change
 * to the depoke library's, and the address keeps the choice.
 */
test.use({
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const LONG = 180_000;
const RULE = [2, 5, 8];
const COMBO = '001010110';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
  return errors;
}

/** Lines drawn in each cell of a level, by type. */
const cellLines = (page: Page, level: number): Promise<Record<string, number>> => page.evaluate((l) => {
  const out: Record<string, number> = {};
  for (const c of document.querySelectorAll(`[data-testid="lg-cell"][data-level="${l}"]`)) out[c.getAttribute('data-type')!] = Number(c.getAttribute('data-lines'));
  return out;
}, level);

test('Climb: Depoked draws the depoked metatiles, climbs on them, and says how many full lines a line is', async ({ page }) => {
  test.setTimeout(LONG * 2);
  const errors = watchErrors(page);
  await page.goto(`climb.html?rule=258&combo=${COMBO}`);
  await expect(page.getByTestId('lg-cell')).toHaveCount(63, { timeout: LONG });
  const full = new Borders(RULE, COMBO);
  const raw = await cellLines(page, 4);
  for (const T of HEX_TYPES) expect(raw[T]).toBe(full.state(4)[T].mate.length / 2);

  await page.getByTestId('cl-depoked').click();
  await expect(page.getByTestId('cl-depoked')).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/depoke=1/);
  await expect(page.getByTestId('lg-cell')).toHaveCount(63, { timeout: LONG });
  const want = depokedState(RULE, COMBO, 4);
  await expect.poll(() => cellLines(page, 4), { timeout: LONG }).toEqual(Object.fromEntries(HEX_TYPES.map((T) => [T, want[T].mate.length / 2])));
  const lines = await cellLines(page, 4);
  expect(2 * Object.values(lines).reduce((a, b) => a + b, 0)).toBe(48);

  // a line of L1: its fate is the one the depoked borders give, and it stands for the full lines depokedLines sends to it
  const cell = page.locator('[data-testid="lg-cell"][data-type="Phi"][data-level="1"]');
  await cell.scrollIntoViewIfNeeded();
  const pt = await cell.evaluate((el) => {
    const path = el.querySelector('path.lg-line') as SVGPathElement;
    const p = path.getPointAtLength(path.getTotalLength() * 0.5);
    const q = new DOMPoint(p.x, p.y).matrixTransform((el.querySelector('svg') as SVGSVGElement).getScreenCTM()!);
    return { x: q.x, y: q.y };
  });
  await page.mouse.click(pt.x, pt.y);
  const start = page.getByTestId('cl-start');
  await expect(start).toHaveAttribute('data-type', 'Phi', { timeout: LONG });
  await expect(page.getByTestId('cl-climbing')).toHaveCount(0, { timeout: LONG });
  const low = Number(await start.getAttribute('data-low'));
  const { into } = depokedLines(RULE, COMBO, 1, 'Phi');
  const stands = [...into].filter((x) => x === low).length / 2;
  await expect(page.getByTestId('cl-full')).toHaveAttribute('data-lines', String(stands), { timeout: LONG });
  const borders = new Borders(RULE, COMBO, { depoked: true });
  for (let l = 1; !borders.repeat(); l++) borders.state(l);
  await expect(page.getByTestId('cl-fate')).toHaveAttribute('data-kind', Fates.of(borders)!.fate(1, 'Phi', low).kind);

  // back to the full metatiles
  await page.getByTestId('cl-raw').click();
  await expect(page).not.toHaveURL(/depoke=1/);
  await expect.poll(() => cellLines(page, 4), { timeout: LONG }).toEqual(raw);
  expect(errors).toEqual([]);
});

test('Build-up: Depoked builds the depoked levels with their circuits, and lists every circuit once they repeat', async ({ page }) => {
  test.setTimeout(LONG * 2);
  const errors = watchErrors(page);
  const combo = '011010110';
  await page.goto(`buildup.html?rule=258&combo=${combo}&level=4&depoke=1`);
  await expect(page.getByTestId('bu-depoked')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('bu-dp-status')).toHaveAttribute('data-built', '6', { timeout: LONG });
  // each level's chips are the circuits the library closes there
  const borders = new Borders(RULE, combo, { depoked: true });
  for (let k = 0; k <= 6; k++) {
    const sizes = new Map<string, number>();
    for (const c of circuitsAt(borders, k)) sizes.set(`${c.kind}|${c.tiles}`, (sizes.get(`${c.kind}|${c.tiles}`) ?? 0) + 1);
    const chips = page.locator(`[data-testid="bu-rung"][data-level="${k}"] [data-testid="bu-rung-chips"] span`);
    await expect(chips).toHaveCount(sizes.size);
  }
  // the catalogue: where the depoked metatiles repeat, checked against the levels built
  for (let l = 1; !borders.repeat(); l++) borders.state(l);
  const r = borders.repeat()!;
  const cat = page.getByTestId('bu-dp-catalogue');
  await expect(cat).toHaveAttribute('data-start', String(r.start), { timeout: LONG });
  await expect(cat).toHaveAttribute('data-period', String(r.length));
  await expect(cat).toHaveAttribute('data-failed', '');
  // build further: the catalogue is checked to the new top
  await page.getByTestId('bu-dp-target').fill('12');
  await page.getByTestId('bu-dp-build').click();
  await expect(page.getByTestId('bu-dp-status')).toHaveAttribute('data-built', '12', { timeout: LONG });
  await expect(cat).toHaveAttribute('data-checked', '12');
  await expect(cat).toHaveAttribute('data-failed', '');

  await page.getByTestId('bu-raw').click();
  await expect(page.getByTestId('bu-depoked-work')).toHaveCount(0);
  await expect(page.locator('[data-testid="bu-rung"][data-level="4"]')).toHaveCount(1, { timeout: LONG });
  await expect(page).not.toHaveURL(/depoke=1/);
  expect(errors).toEqual([]);
});

test('Build-up: a combination whose depoked metatiles do not repeat says so', async ({ page }) => {
  test.setTimeout(LONG);
  await page.goto('buildup.html?rule=023468&combo=110000001&level=6&depoke=1');
  await expect(page.getByTestId('bu-dp-status')).toHaveAttribute('data-built', '6', { timeout: LONG });
  await expect(page.getByTestId('bu-dp-norepeat')).toContainText('have not repeated by level 6');
});
