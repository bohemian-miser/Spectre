import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { AttractorIndex, Inventory } from '../src/pages/attractors/data';

/**
 * Meta attractor: every attractor picked, its metatiles drawn per state and
 * one of each state opened, the explorer on each rule's combination, both
 * zoom modes and both line styles, zooming, reload and back; no console
 * error, page error or failed request.
 */
const data = (f: string): unknown => JSON.parse(readFileSync(resolve(__dirname, '../public/data/attractors', f), 'utf8'));
const index = data('index.json') as AttractorIndex;
const inventory = data('inventory.json') as Inventory[];
const OUT = process.env.SHOTS ?? 'out/meta-attractor';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`page error: ${String(e)}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('requestfailed', (r) => { if (!/net::ERR_ABORTED/.test(r.failure()?.errorText ?? '')) errors.push(`failed: ${r.url()} ${r.failure()?.errorText}`); });
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  return errors;
}

const canvasDone = (page: Page): Promise<void> => expect(page.getByTestId('mx-host')).toHaveAttribute('data-busy', 'false', { timeout: 60_000 });

/** The readout's level once it has stopped moving. */
async function settledLevel(page: Page): Promise<number> {
  const r = page.getByTestId('mx-readout');
  let last = '';
  for (let i = 0; i < 40; i++) {
    const now = (await r.getAttribute('data-level')) ?? '';
    if (now === last) return Number(now);
    last = now;
    await page.waitForTimeout(250);
  }
  return Number(last);
}

const pixels = (l: Locator): Promise<Buffer> => l.screenshot();

test('meta attractor: every attractor, its metatiles, the explorer, zoom, reload and back', async ({ page }) => {
  test.setTimeout(600_000);
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('meta-attractor.html');
  await expect(page.getByTestId('ma-pick')).toHaveCount(index.attractors.length);
  await canvasDone(page);
  await page.screenshot({ path: `${OUT}/start.png`, fullPage: true });

  for (const a of index.attractors) {
    const inv = inventory.find((x) => x.n === a.n)!;
    await page.locator(`[data-testid="ma-pick"][data-n="${a.n}"]`).click();
    await expect(page.locator(`[data-testid="ma-pick"][data-n="${a.n}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('ma-tiles')).toHaveAttribute('data-n', String(a.n));
    expect(new URL(page.url()).searchParams.get('a')).toBe(String(a.n));

    // the nine metatiles of each state, with as many lines as the inventory lists
    await expect(page.getByTestId('ma-state')).toHaveCount(a.p);
    for (let k = 0; k < a.p; k++) {
      const tiles = page.locator(`[data-testid="ma-tile"][data-k="${k}"]`);
      await expect(tiles).toHaveCount(9);
      const lines = await tiles.evaluateAll((ts) => ts.reduce((s, t) => s + Number(t.getAttribute('data-lines')), 0));
      expect(lines).toBe(inv.lines.filter((l) => l.state === k).length);
      await expect(page.locator(`[data-testid="ma-state"][data-k="${k}"]`)).toHaveAttribute('data-crossings', String(a.states[k].crossings));
    }

    // one metatile of each state opened large, with a side inspected
    for (let k = 0; k < a.p; k++) {
      const tile = page.locator(`[data-testid="ma-tile"][data-k="${k}"]`).nth((a.n + k * 4) % 9);
      const type = (await tile.getAttribute('data-type'))!;
      await tile.click();
      const focus = page.getByTestId('ma-focus');
      await expect(focus).toHaveAttribute('data-type', type);
      await expect(focus).toHaveAttribute('data-k', String(k));
      await expect(focus).toHaveAttribute('data-lines', (await tile.getAttribute('data-lines'))!);
      await expect(focus.getByTestId('ma-focus-count')).toHaveText(`${await tile.getAttribute('data-lines')} lines`);
      await focus.getByTestId('dp-side-1').click();
      await expect(focus.getByTestId('dp-side-mark')).toHaveCount(1);
      await expect(page.getByTestId('dp-glued').first()).toBeVisible();
      await focus.screenshot({ path: `${OUT}/a${a.n}-state${k}-${type}.png` });
      await focus.getByTestId('ma-focus-close').click();
      await expect(focus).toHaveCount(0);
    }

    // the explorer on each rule's combination
    const board = page.getByTestId('ma-board');
    await expect(page.getByTestId('ma-rule')).toHaveCount(inv.reps.length);
    for (const rep of inv.reps) {
      await page.locator(`[data-testid="ma-rule"][data-rule="${rep.rule}"]`).click();
      await expect(board).toHaveAttribute('data-rule', rep.rule);
      await expect(board).toHaveAttribute('data-combo', rep.combo);
      await expect(page.getByTestId('mx-host')).toHaveAttribute('data-combo', rep.combo);
      await expect(page.getByTestId('mx-host')).toHaveAttribute('data-corners', 'yes');
      await expect(page.getByTestId('ma-combo')).toHaveText(`${rep.rule}·${rep.combo}`);
      await expect(page.getByTestId('ma-from')).toHaveText(`in the cycle from level ${rep.L0}`);
      expect(new URL(page.url()).searchParams.get('rule')).toBe(rep.rule);
      await canvasDone(page);
      await board.screenshot({ path: `${OUT}/a${a.n}-${rep.rule}.png` });
    }
  }

  // the zoom modes and line styles, on attractor A
  await page.locator('[data-testid="ma-pick"][data-n="0"]').click();
  await page.locator('[data-testid="ma-rule"][data-rule="023468"]').click();
  await canvasDone(page);
  const canvas = page.getByTestId('mx-canvas');
  const start = await settledLevel(page);
  await page.getByTestId('mx-out').click();
  await page.getByTestId('mx-out').click();
  const out = await settledLevel(page);
  expect(out).toBeGreaterThan(start);
  await expect(page.getByTestId('ma-level')).toHaveAttribute('data-level', String(Math.floor(out + 1e-7)));
  const L = Math.floor(out + 1e-7);
  await expect(page.getByTestId('ma-level')).toHaveAttribute('data-state', String((L + 1) % 2));
  await page.getByTestId('ma-board').screenshot({ path: `${OUT}/zoom-out.png` });
  await page.getByTestId('mx-in').click();
  expect(await settledLevel(page)).toBeLessThan(out);
  await page.getByTestId('ma-board').screenshot({ path: `${OUT}/zoom-in.png` });

  // plain zoom holds the level and scales the picture
  await page.getByTestId('mx-zoom-plain').click();
  await expect(page.getByTestId('mx-zoom-plain')).toHaveAttribute('aria-pressed', 'true');
  expect(new URL(page.url()).searchParams.get('zoom')).toBe('plain');
  const held = await settledLevel(page);
  const before = await pixels(canvas);
  await page.getByTestId('mx-in').click();
  await page.waitForTimeout(800);
  expect(await settledLevel(page)).toBe(held);
  expect((await pixels(canvas)).equals(before)).toBe(false);
  await page.getByTestId('ma-board').screenshot({ path: `${OUT}/plain-in.png` });
  await page.getByTestId('mx-zoom-simplify').click();
  await expect(page.getByTestId('mx-zoom-simplify')).toHaveAttribute('aria-pressed', 'true');
  expect(new URL(page.url()).searchParams.get('zoom')).toBeNull();

  // straight lines change the picture
  await page.getByTestId('ma-board-reset').click();
  await canvasDone(page);
  await page.waitForTimeout(800);
  const curved = await pixels(canvas);
  await page.getByTestId('mx-lines-straight').click();
  await expect(page.getByTestId('mx-lines-straight')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(800);
  expect((await pixels(canvas)).equals(curved)).toBe(false);
  expect(new URL(page.url()).searchParams.get('lines')).toBe('straight');
  await page.getByTestId('ma-board').screenshot({ path: `${OUT}/straight.png` });

  // reload keeps the attractor, the rule and the line style
  await page.locator('[data-testid="ma-pick"][data-n="2"]').click();
  await page.locator(`[data-testid="ma-rule"][data-rule="${inventory[2].reps[1].rule}"]`).click();
  await page.reload();
  await expect(page.locator('[data-testid="ma-pick"][data-n="2"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('ma-board')).toHaveAttribute('data-rule', inventory[2].reps[1].rule);
  await expect(page.getByTestId('mx-lines-straight')).toHaveAttribute('aria-pressed', 'true');
  await canvasDone(page);
  await page.screenshot({ path: `${OUT}/reloaded.png`, fullPage: true });

  // back: the rule picked before, then the attractor before
  await page.goBack();
  await expect(page.getByTestId('ma-board')).toHaveAttribute('data-rule', inventory[2].reps[0].rule);
  await expect(page.locator('[data-testid="ma-pick"][data-n="2"]')).toHaveAttribute('aria-pressed', 'true');
  await page.goBack();
  await expect(page.locator('[data-testid="ma-pick"][data-n="0"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('ma-board')).toHaveAttribute('data-rule', '023468');
  await canvasDone(page);
  await page.screenshot({ path: `${OUT}/back.png`, fullPage: true });

  expect(errors).toEqual([]);
});

test('meta attractor at phone width: no sideways scroll', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 400, height: 860 });
  await page.goto('meta-attractor.html?a=7');
  await expect(page.getByTestId('ma-tiles')).toHaveAttribute('data-n', '7');
  await canvasDone(page);
  await page.locator('[data-testid="ma-tile"][data-k="1"]').first().click();
  await expect(page.getByTestId('ma-focus')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
  await page.screenshot({ path: `${OUT}/phone.png`, fullPage: true });
  expect(errors).toEqual([]);
});
