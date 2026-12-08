import { expect, test, type Page } from '@playwright/test';
import { Borders } from '../src/lib/hierarchy/borders';
import { linesOf } from '../src/lib/hierarchy/climb';
import { Climb } from '../src/lib/hierarchy/graph';
import { chainLinks } from '../src/pages/climb/model';

/**
 * Climb: tapping a tile's line lights the levels above with the counts the
 * library gives, a lit line opens a path drawn below, and the fixed seed
 * climbs one chain.
 */
test.use({
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const LONG = 120_000;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
  return errors;
}

/** Tap a point on the first drawn path of a class in a cell. */
async function tapLine(page: Page, type: string, level: number, cls: string): Promise<void> {
  const cell = page.locator(`[data-testid="lg-cell"][data-type="${type}"][data-level="${level}"]`);
  await cell.scrollIntoViewIfNeeded();
  const pt = await cell.evaluate((el, c) => {
    const path = el.querySelector(`path.${c}`) as SVGPathElement;
    const p = path.getPointAtLength(path.getTotalLength() * 0.5);
    const q = new DOMPoint(p.x, p.y).matrixTransform((el.querySelector('svg') as SVGSVGElement).getScreenCTM()!);
    return { x: q.x, y: q.y };
  }, cls);
  await page.mouse.click(pt.x, pt.y);
}

test('every parent: the column counts are the library\'s, and a lit line opens its path', async ({ page }) => {
  test.setTimeout(LONG * 2);
  const errors = watchErrors(page);
  await page.goto('climb.html?rule=023468&combo=110000001');
  await expect(page.getByTestId('lg-cell')).toHaveCount(45, { timeout: LONG });
  await tapLine(page, 'Delta', 0, 'lg-line');
  const start = page.getByTestId('cl-start');
  await expect(start).toHaveAttribute('data-type', 'Delta');
  await expect(page.getByTestId('cl-climbing')).toHaveCount(0, { timeout: LONG });
  const low = Number(await start.getAttribute('data-low'));

  const borders = new Borders([0, 2, 3, 4, 6, 8], '110000001');
  const climb = new Climb(borders, { level: 0, type: 'Delta', low }, { kind: 'all' }).climbTo(4);
  for (const l of climb.levels.slice(1)) {
    const head = page.locator(`[data-testid="lg-head"][data-level="${l.level}"] span`);
    await expect(head).toHaveAttribute('data-lines', String(l.lines.size));
    await expect(head).toHaveAttribute('data-closes', String(l.closes.size));
    await expect(head).toHaveAttribute('data-paths', String([...l.lines.values()].reduce((a, r) => a + r.paths, 0n)));
  }

  await tapLine(page, 'Psi', 2, 'is-on');
  const path = page.getByTestId('cl-path');
  await expect(path).toHaveAttribute('data-level', '2');
  await expect(page.getByTestId('cl-step')).toHaveCount(2);
  await expect(page.getByTestId('cl-view')).toHaveAttribute('data-type', 'Psi', { timeout: LONG });
  const index = Number(await path.getAttribute('data-index'));
  const paths = climb.paths(2, `Psi|${index}`);
  await expect(page.getByTestId('cl-path-index')).toHaveAttribute('data-of', String(paths));
  await page.getByTestId('cl-step').first().click();
  await expect(page.getByTestId('cl-view')).toHaveAttribute('data-level', '1');
  await page.getByTestId('cl-t').fill('1');
  expect(errors).toEqual([]);
});

test('fixed seed: one line a level, along the seeded chain', async ({ page }) => {
  test.setTimeout(LONG * 2);
  const errors = watchErrors(page);
  await page.goto('climb.html?rule=128&combo=010100000&mode=seed&seed=3');
  await expect(page.getByTestId('lg-cell')).toHaveCount(45, { timeout: LONG });
  await tapLine(page, 'Delta', 0, 'lg-line');
  await expect(page.getByTestId('cl-climbing')).toHaveCount(0, { timeout: LONG });
  const low = Number(await page.getByTestId('cl-start').getAttribute('data-low'));
  const borders = new Borders([1, 2, 8], '010100000');
  const climb = new Climb(borders, { level: 0, type: 'Delta', low }, { kind: 'chain', at: chainLinks('Delta', 3) }).climbTo(4);
  for (const l of climb.levels.slice(1)) {
    const [only] = l.lines.values();
    await expect(page.locator(`[data-testid="lg-cell"][data-type="${only.type}"][data-level="${l.level}"]`)).toHaveAttribute('data-lit', '1');
    await expect(page.locator(`[data-testid="lg-head"][data-level="${l.level}"] span`)).toHaveAttribute('data-lines', '1');
  }
  // the infinite line closes on no chain
  await expect(page.getByTestId('cl-fate')).toHaveAttribute('data-kind', 'never');
  expect(linesOf(borders, 0, 'Delta')).toContain(low);
  expect(errors).toEqual([]);
});
