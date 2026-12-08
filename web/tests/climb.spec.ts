import { expect, test, type Page } from '@playwright/test';
import { Borders } from '../src/lib/hierarchy/borders';
import { linesOf, piecesBelow } from '../src/lib/hierarchy/climb';
import { Fates } from '../src/lib/hierarchy/fates';
import type { EndKind } from '../src/lib/hierarchy/graph';
import { Climb } from '../src/lib/hierarchy/graph';
import { chainLinks } from '../src/pages/climb/model';

/**
 * Climb: tapping a tile's line lights the levels above with the counts the
 * library gives, a lit line opens a path in the Meta Explorer's view below, and the fixed seed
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
  await expect(page.getByTestId('lg-cell')).toHaveCount(63, { timeout: LONG });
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
  await expect(page.getByTestId('mx-canvas')).toHaveCount(1, { timeout: LONG });
  const index = Number(await path.getAttribute('data-index'));
  // whole paths through it: paths to it times ways on from it, up to the top built
  const whole = new Climb(borders, { level: 0, type: 'Delta', low }, { kind: 'all' }).climbTo(6);
  const paths = whole.paths(2, `Psi|${index}`) * whole.onward('all').get(2)!.get(`Psi|${index}`)!;
  await expect(page.getByTestId('cl-path-index')).toHaveAttribute('data-of', String(paths));
  // the first whole path: its steps run from the start up to where it ends
  const p0 = whole.wholePath(2, `Psi|${index}`, 0n, false, 'all', whole.onward('all'));
  await expect(page.getByTestId('cl-step')).toHaveCount(p0.steps.length, { timeout: LONG });
  // a step zooms the view to its level
  await page.waitForFunction(() => { const h = (window as never as { __metaExplorer?: { camera: unknown; busy: boolean } }).__metaExplorer; return !!h && h.camera !== null && !h.busy; }, null, { timeout: LONG });
  await page.getByTestId('cl-step').first().click();
  await expect(page.getByTestId('mx-readout')).toHaveText(/^level 1 → 2/, { timeout: LONG });
  expect(errors).toEqual([]);
});

test('fixed seed: one line a level, along the seeded chain', async ({ page }) => {
  test.setTimeout(LONG * 2);
  const errors = watchErrors(page);
  await page.goto('climb.html?rule=128&combo=010100000&mode=seed&seed=3');
  await expect(page.getByTestId('lg-cell')).toHaveCount(63, { timeout: LONG });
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

/** Each column heading's counts, as the page shows them. */
const heads = (page: Page): Promise<Record<number, { lines: string; closes: string; paths: string }>> => page.evaluate(() => {
  const out: Record<number, { lines: string; closes: string; paths: string }> = {};
  for (const h of document.querySelectorAll('[data-testid="lg-head"]')) {
    const s = h.querySelector('span')!;
    out[Number(h.getAttribute('data-level'))] = { lines: s.getAttribute('data-lines')!, closes: s.getAttribute('data-closes')!, paths: s.getAttribute('data-paths')! };
  }
  return out;
});

/** The counts the library gives for the paths that end in a kind: lines on such a path, closings, and paths to those lines. */
function expected(climb: Climb, kind: EndKind, never: (t: never, l: number) => boolean = () => false): Record<number, { lines: string; closes: string; paths: string }> {
  const on = climb.onward(kind, never as never);
  const out: Record<number, { lines: string; closes: string; paths: string }> = {};
  for (const l of climb.levels.slice(1)) {
    const lines = [...l.lines].filter(([k]) => on.get(l.level)!.get(k)! > 0n);
    out[l.level] = { lines: String(lines.length), closes: String(kind === 'all' || kind === 'closes' ? l.closes.size : 0), paths: String(lines.reduce((a, [, r]) => a + r.paths, 0n)) };
  }
  return out;
}

/** Per cell below a picked line: the lines lit as pieces and the count shown. */
const piecesShown = (page: Page): Promise<Record<string, { below: string; pieces: string }>> => page.evaluate(() => {
  const out: Record<string, { below: string; pieces: string }> = {};
  for (const c of document.querySelectorAll('[data-testid="lg-cell"]')) {
    if (c.getAttribute('data-below') === '0') continue;
    out[`${c.getAttribute('data-type')}|${c.getAttribute('data-level')}`] = { below: c.getAttribute('data-below')!, pieces: c.getAttribute('data-pieces')! };
  }
  return out;
});

function piecesExpected(borders: Borders, level: number, type: string, low: number): Record<string, { below: string; pieces: string }> {
  const out: Record<string, { below: string; pieces: string }> = {};
  for (const [l, lines] of piecesBelow(borders, level, type as never, low)) {
    const byType = new Map<string, { n: number; count: bigint }>();
    for (const x of lines.values()) { const t = byType.get(x.type) ?? { n: 0, count: 0n }; t.n++; t.count += x.count; byType.set(x.type, t); }
    for (const [t, v] of byType) out[`${t}|${l}`] = { below: String(v.n), pieces: String(v.count) };
  }
  return out;
}

test('128 · 010100000, fixed seed: the infinite line\'s path is under Never closes, not under Closes; its pieces below are the library\'s', async ({ page }) => {
  test.setTimeout(LONG * 2);
  const errors = watchErrors(page);
  await page.goto('climb.html?rule=128&combo=010100000&mode=seed&seed=3');
  await expect(page.getByTestId('lg-cell')).toHaveCount(63, { timeout: LONG });
  await tapLine(page, 'Delta', 0, 'lg-line');
  await expect(page.getByTestId('cl-climbing')).toHaveCount(0, { timeout: LONG });
  await expect(page.getByTestId('cl-fate')).toHaveAttribute('data-kind', 'never');
  const low = Number(await page.getByTestId('cl-start').getAttribute('data-low'));
  const borders = new Borders([1, 2, 8], '010100000');
  const climb = new Climb(borders, { level: 0, type: 'Delta', low }, { kind: 'chain', at: chainLinks('Delta', 3) }).climbTo(6);
  const fates = Fates.of(borders)!;
  const never = (t: never, l: number): boolean => fates.fate(climb.top, t, l).kind === 'never';
  // the borders repeat here, so Stays open is split
  await expect(page.getByTestId('cl-filter-never')).toBeVisible({ timeout: LONG });
  await expect(page.getByTestId('cl-filter-open')).toHaveCount(0);
  await page.getByTestId('cl-filter-closes').click();
  expect(await heads(page)).toMatchObject(expected(climb, 'closes'));
  for (let l = 1; l <= 6; l++) expect((await heads(page))[l].lines).toBe('0');
  await page.getByTestId('cl-filter-sofar').click();
  expect(await heads(page)).toMatchObject(expected(climb, 'sofar', never));
  await page.getByTestId('cl-filter-never').click();
  expect(await heads(page)).toMatchObject(expected(climb, 'never', never));
  for (let l = 1; l <= 6; l++) expect((await heads(page))[l].lines).toBe('1');
  // the line it is part of at L4: its one path, and what it is made of below
  await tapLine(page, (await page.locator('[data-testid="lg-cell"][data-level="4"]:not([data-lit="0"])').getAttribute('data-type'))!, 4, 'is-on');
  await expect(page.getByTestId('cl-path-index')).toHaveAttribute('data-of', '1', { timeout: LONG });
  const end = page.getByTestId('cl-path');
  const T = (await end.getAttribute('data-type'))!, at = Number(await end.getAttribute('data-index'));
  await expect.poll(() => piecesShown(page), { timeout: LONG }).toEqual(piecesExpected(borders, 4, T, at));
  // the climbed line at L2 is one of the L4 line's pieces there
  const l2 = [...climb.levels[2].lines.values()][0];
  expect([...piecesBelow(borders, 4, T as never, at).get(2)!.keys()]).toContain(`${l2.type}|${l2.low}`);
  // the borders repeat every two levels from L1, so the same line two levels up has the same pieces two levels further up
  expect([2, 3, 4].map((l) => borders.id(l + 2))).toEqual([2, 3, 4].map((l) => borders.id(l)));
  const at2 = [...piecesBelow(borders, 4, T as never, at).get(2)!.values()];
  const at4 = [...piecesBelow(borders, 6, T as never, at).get(4)!.values()];
  expect(at4).toEqual(at2);
  expect(errors).toEqual([]);
});

test('023468 · 110000001: Closes lists the paths that close, the others are open, and a new level updates both', async ({ page }) => {
  test.setTimeout(LONG * 3);
  const errors = watchErrors(page);
  await page.goto('climb.html?rule=023468&combo=110000001');
  await expect(page.getByTestId('lg-cell')).toHaveCount(63, { timeout: LONG });
  await tapLine(page, 'Delta', 0, 'lg-line');
  await expect(page.getByTestId('cl-climbing')).toHaveCount(0, { timeout: LONG });
  const low = Number(await page.getByTestId('cl-start').getAttribute('data-low'));
  const borders = new Borders([0, 2, 3, 4, 6, 8], '110000001');
  const climb = new Climb(borders, { level: 0, type: 'Delta', low }, { kind: 'all' }).climbTo(6);
  await expect.poll(async () => (await heads(page))[1].lines, { timeout: LONG }).toBe(expected(climb, 'all')[1].lines);
  await page.getByTestId('cl-filter-closes').click();
  const closes = expected(climb, 'closes');
  expect(Object.values(closes).some((c) => c.closes !== '0')).toBe(true);
  expect(await heads(page)).toMatchObject(closes);
  const fates = Fates.of(borders);
  const openKind = fates ? 'sofar' : 'open';
  const never = (t: never, l: number): boolean => !!fates && fates.fate(climb.top, t, l).kind === 'never';
  await page.getByTestId(`cl-filter-${openKind}`).click();
  expect(await heads(page)).toMatchObject(expected(climb, openKind, never));
  // under Closes, a closing picked steps only through its paths
  await page.getByTestId('cl-filter-closes').click();
  const cell = page.locator('[data-testid="lg-cell"].is-closes').first();
  const cl = Number(await cell.getAttribute('data-level')), ct = (await cell.getAttribute('data-type'))!;
  await cell.getByTestId('lg-closes').click();
  const circuit = Number(await page.getByTestId('cl-path').getAttribute('data-index'));
  await expect(page.getByTestId('cl-path-index')).toHaveAttribute('data-of', String(climb.paths(cl, `${ct}|${circuit}`, true)), { timeout: LONG });
  // a new level: paths open at L6 may close at L7
  await page.getByTestId('cl-more').click();
  await expect(page.getByTestId('cl-climbing')).toHaveCount(0, { timeout: LONG });
  climb.climbTo(7);
  await expect.poll(async () => (await heads(page))[7]?.closes, { timeout: LONG }).toBe(expected(climb, 'closes')[7].closes);
  expect(await heads(page)).toMatchObject(expected(climb, 'closes'));
  // pieces of a line picked at L3
  await page.getByTestId('cl-filter-all').click();
  await page.getByTestId('cl-clear').click();
  await tapLine(page, 'Psi', 3, 'lg-line');
  const s = page.getByTestId('cl-start');
  await expect(s).toHaveAttribute('data-level', '3');
  await expect.poll(() => piecesShown(page), { timeout: LONG }).toEqual(piecesExpected(borders, 3, 'Psi', Number(await s.getAttribute('data-low'))));
  expect(errors).toEqual([]);
});
