import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { AttractorIndex, Inventory } from '../src/pages/attractors/data';
import type { ComboGallery } from '../src/pages/circuitsGallery/gallery';
import { shapeGroups } from '../src/pages/circuitsGallery/groups';

/**
 * Circuits gallery: one tile per circuit class of the inventory, every
 * control changes what is shown (attractor, rule, sort, level, one-offs,
 * a typed combination, the big view and its steps), the links reach their
 * sections, and nothing is logged as an error. At desktop and phone widths.
 */
const read = (f: string): unknown => JSON.parse(readFileSync(resolve(__dirname, '../public/data', f), 'utf8'));
const index = read('attractors/index.json') as AttractorIndex;
const inventory = read('attractors/inventory.json') as Inventory[];
const gallery = read('circuits-gallery/gallery.json') as { attractors: { n: number; gallery: ComboGallery | null }[] };
const CLASSES = inventory.reduce((s, x) => s + x.classes.length, 0);
/** Cards of an attractor, in cycle order: counts with one outline together (`shapeGroups`), each with its largest count and its classes. */
function cardsOf(g: ComboGallery, j = 0): { tiles: string; counts: string[]; copies: number }[] {
  const counts = [...new Set(g.classes.map((c) => c.counts[j]))];
  const group = shapeGroups(counts, g.near ?? []);
  const keys = [...new Set(counts.map((n) => group.get(n)!))];
  return keys.map((k) => {
    const mine = counts.filter((n) => group.get(n) === k).sort((x, y) => Number(x) - Number(y));
    return { tiles: mine[mine.length - 1], counts: mine, copies: g.classes.filter((c) => mine.includes(c.counts[j])).length };
  });
}
const largest = <T extends { tiles: string; copies: number }>(cs: T[]): T[] => [...cs].sort((x, y) => Number(y.tiles) - Number(x.tiles) || x.copies - y.copies);
const shapesOf = (g: ComboGallery, j = 0): string[] => cardsOf(g, j).map((c) => c.tiles);
const SHAPES = gallery.attractors.reduce((s, x) => s + (x.gallery ? cardsOf(x.gallery).length : 0), 0);
const OUT = 'out/circuits-gallery';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) errors.push(`${r.status()} ${r.url()}`); });
  return errors;
}

const tilesOf = (page: Page): Promise<string[]> => page.getByTestId('cg-tile').evaluateAll((ts) => ts.map((t) => t.getAttribute('data-tiles')!));

for (const width of [1280, 400]) {
  test(`circuits gallery at ${width}px: every control`, async ({ page }) => {
    test.setTimeout(300_000);
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('circuits-gallery.html');
    await expect(page.getByTestId('cg-tile')).toHaveCount(SHAPES);
    expect(CLASSES).toBe(141);
    const status = page.getByTestId('cg-status');
    await expect(status).toHaveAttribute('data-classes', '141');
    await expect(status).toHaveAttribute('data-shapes', String(SHAPES));
    await expect(status).toContainText(`141 circuit classes · ${SHAPES} shapes`);
    await expect(page.getByTestId('cg-section')).toHaveCount(index.attractors.length);
    // every section: its classes, with the representative's counts, drawn once scrolled to
    for (const a of inventory) {
      const sec = page.locator(`[data-testid="cg-section"][data-n="${a.n}"]`);
      await expect(sec).toHaveAttribute('data-classes', String(a.classes.length));
      const g = gallery.attractors.find((x) => x.n === a.n)!.gallery;
      if (!g) continue;
      // largest first, each card as many classes as have its count
      const want = largest(cardsOf(g));
      expect(await sec.getByTestId('cg-tile').evaluateAll((ts) => ts.map((t) => t.getAttribute('data-tiles')))).toEqual(want.map((c) => c.tiles));
      expect(await sec.getByTestId('cg-tile').evaluateAll((ts) => ts.map((t) => Number(t.getAttribute('data-copies'))))).toEqual(want.map((c) => c.copies));
      // drawn as they come near the screen
      const cards = shapesOf(g).length;
      for (let i = 0; i < cards; i += 3) await sec.getByTestId('cg-tile').nth(i).scrollIntoViewIfNeeded();
      await sec.getByTestId('cg-tile').last().scrollIntoViewIfNeeded();
      await expect(sec.getByTestId('cg-circuit')).toHaveCount(cards);
      await expect(sec.getByTestId('cg-form')).toHaveCount(cards);
      for (const lit of await sec.getByTestId('cg-form').evaluateAll((fs) => fs.map((f) => Number(f.getAttribute('data-lit'))))) expect(lit).toBeGreaterThan(0);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${OUT}-${width}-start.png` });
    if (width <= 400) expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);

    // attractor filter
    // a card's classes, listed and hidden
    const a0 = page.locator('[data-testid="cg-section"][data-n="0"]');
    await a0.scrollIntoViewIfNeeded();
    // the 15- and 27-tile triangles are one shape: 11 corner circles of 15 tiles and one of 27
    const card15 = a0.locator('[data-testid="cg-tile"][data-counts="15 27"]');
    await expect(card15.getByTestId('cg-copies')).toHaveText(' ×12');
    await card15.getByTestId('cg-list').click();
    await expect(card15.getByTestId('cg-members').locator('li')).toHaveCount(12);
    await expect(card15.getByTestId('cg-members')).toContainText('Gamma.0 Xi.0 Delta.2');
    await page.screenshot({ path: `${OUT}-${width}-listed.png` });
    await card15.getByTestId('cg-list').click();
    await expect(card15.getByTestId('cg-members')).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 0));

    await page.getByTestId('cg-attractor').selectOption('7');
    await expect(page.getByTestId('cg-section')).toHaveCount(1);
    await expect(page.getByTestId('cg-tile')).toHaveCount(cardsOf(gallery.attractors.find((x) => x.n === 7)!.gallery!).length);
    await expect(status).toContainText(`19 circuit classes · ${cardsOf(gallery.attractors.find((x) => x.n === 7)!.gallery!).length} shapes`);
    expect(page.url()).toContain('a=7');
    // one period up: each tile its second count, a level higher
    const g7 = gallery.attractors.find((x) => x.n === 7)!.gallery!;
    await page.getByTestId('cg-level-up').click();
    expect(await tilesOf(page)).toEqual(largest(cardsOf(g7, 1)).map((c) => c.tiles));
    const topTiles = (await tilesOf(page))[0];
    const top = g7.classes.find((c) => c.counts[1] === topTiles)!;
    await expect(page.getByTestId('cg-tile').first()).toHaveAttribute('data-level', String(top.first + g7.p));
    await expect(page.getByTestId('cg-wait')).toHaveCount(0);
    await page.screenshot({ path: `${OUT}-${width}-up.png` });
    await page.getByTestId('cg-level-first').click();
    // one-offs
    await page.getByTestId('cg-oneoffs').check();
    const oneOffCards = new Set(g7.oneOffs.map((o) => o.tiles)).size;
    await expect(page.locator('[data-testid="cg-tile"][data-oneoff="1"]')).toHaveCount(oneOffCards);
    expect(await page.getByTestId('cg-tile').count()).toBeGreaterThan(cardsOf(g7).length);
    await expect(status).toContainText(`${g7.oneOffs.length} one-offs`);
    await page.getByTestId('cg-oneoffs').uncheck();
    // #3, the 023468 attractor of 110000001, with its one-offs
    await page.getByTestId('cg-attractor').selectOption('3');
    await page.getByTestId('cg-oneoffs').check();
    await expect(page.getByTestId('cg-wait')).toHaveCount(0);
    await page.screenshot({ path: `${OUT}-${width}-a3.png`, fullPage: true });
    await page.getByTestId('cg-oneoffs').uncheck();
    await page.getByTestId('cg-attractor').selectOption('7');
    // sort by tiles, by level
    await page.getByTestId('cg-attractor').selectOption('all');
    // cycle order: the cards in the order their first class comes
    await page.getByTestId('cg-sort').selectOption('cycle');
    const g0 = gallery.attractors[0].gallery!;
    expect(await a0.getByTestId('cg-tile').evaluateAll((ts) => ts.map((t) => t.getAttribute('data-tiles')))).toEqual(shapesOf(g0));
    await page.getByTestId('cg-sort').selectOption('tiles');
    const sec0 = page.locator('[data-testid="cg-section"][data-n="6"]');
    const byTiles = (await sec0.getByTestId('cg-tile').evaluateAll((ts) => ts.map((t) => Number(t.getAttribute('data-tiles')))));
    expect(byTiles).toEqual([...byTiles].sort((x, y) => x - y));
    await page.getByTestId('cg-sort').selectOption('level');
    const byLevel = await sec0.getByTestId('cg-tile').evaluateAll((ts) => ts.map((t) => Number(t.getAttribute('data-level'))));
    expect(byLevel).toEqual([...byLevel].sort((x, y) => x - y));
    await page.getByTestId('cg-sort').selectOption('largest');
    // rule filter: 128 feeds #9 to #12
    await page.getByTestId('cg-rule').selectOption('128');
    expect(await page.getByTestId('cg-section').evaluateAll((s) => s.map((x) => Number(x.getAttribute('data-n'))))).toEqual([9, 10, 11, 12]);
    await expect(page.getByTestId('cg-tile')).toHaveCount([11, 12].reduce((s, n) => s + cardsOf(gallery.attractors.find((x) => x.n === n)!.gallery!).length, 0));
    await page.getByTestId('cg-rule').selectOption('all');

    // big view, stepping a period up and back
    const c0 = g0.classes.find((c) => c.counts[0] === '15')!, p0 = g0.p;
    const first = card15.getByTestId('cg-open');
    await first.click();
    const big = page.getByTestId('cg-big');
    await expect(big).toHaveAttribute('data-tiles', c0.counts[0]);
    await expect(big.getByTestId('cg-members').locator('li')).toHaveCount(12);
    // the circuit's lines in circuit.html, taken down a level on zooming in
    const mini = big.getByTestId('cg-mini');
    await expect(mini).toHaveAttribute('src', /circuit\.html\?.*corners=circles.*embed=1/);
    const frame = page.frameLocator('[data-testid="cg-mini"]');
    const lv = frame.getByTestId('cv-level');
    await expect(lv).toHaveAttribute('data-high', /\d/, { timeout: 30_000 });
    const before = Number(await lv.getAttribute('data-level'));
    const box = (await mini.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let k = 0; k < 6; k++) await page.mouse.wheel(0, -400);
    await expect.poll(async () => Number(await lv.getAttribute('data-level')), { timeout: 30_000 }).toBeLessThan(before);
    await expect(big.getByTestId('cg-circuit')).toBeVisible();
    await expect(big.getByTestId('cg-explorer')).toHaveAttribute('href', /#\/explorer/);
    await page.screenshot({ path: `${OUT}-${width}-big.png` });
    await big.getByTestId('cg-step-1').click();
    await expect(big).toHaveAttribute('data-tiles', c0.counts[1]);
    await expect(big).toHaveAttribute('data-level', String(c0.first + p0));
    await expect(big.getByTestId('cg-circuit')).toBeVisible();
    await big.getByTestId('cg-step-0').click();
    await expect(big).toHaveAttribute('data-tiles', c0.counts[0]);
    await page.keyboard.press('Escape');
    await expect(big).toHaveCount(0);
    await first.click();
    await page.getByTestId('cg-close').click();
    await expect(big).toHaveCount(0);

    // a typed combination: its attractor alone, its own counts and drawings
    await page.getByTestId('cg-combo').fill('023468·000100000');
    await expect(status).toHaveAttribute('data-custom-n', '0', { timeout: 60_000 });
    await expect(status).toHaveAttribute('data-done', '1', { timeout: 240_000 });
    await expect(page.getByTestId('cg-section')).toHaveCount(1);
    expect(await tilesOf(page)).toContain('66');
    await page.locator('[data-testid="cg-tile"][data-tiles="66"]').first().scrollIntoViewIfNeeded();
    await expect(page.locator('[data-testid="cg-tile"][data-tiles="66"]').first().getByTestId('cg-circuit')).toBeVisible();
    await page.screenshot({ path: `${OUT}-${width}-combo.png` });
    await page.getByTestId('cg-combo').fill('023468·9');
    await expect(status).toContainText('digits');
    await page.getByTestId('cg-combo').fill('');
    await expect(page.getByTestId('cg-tile')).toHaveCount(SHAPES);
    expect(errors).toEqual([]);
  });
}

test('links: attractors cards and families reach the gallery', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('attractors.html#a1');
  await page.locator('[data-testid="at-card"][data-n="1"]').getByTestId('at-gallery').click();
  await expect(page).toHaveURL(/circuits-gallery\.html#a1$/);
  await expect(page.locator('[data-testid="cg-section"][data-n="1"]')).toBeInViewport();
  await page.goto('families.html');
  await page.getByTestId('fm-gallery').click();
  await expect(page).toHaveURL(/circuits-gallery\.html$/);
  expect(errors).toEqual([]);
});
