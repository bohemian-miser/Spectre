import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { AttractorIndex, Inventory } from '../src/pages/attractors/data';

/**
 * Attractors: the summary and every card agree with the data, each card's
 * controls change what it shows, the look-up finds small-rule and packed
 * combinations and builds their levels to the cycle, and nothing is logged
 * as an error. At desktop and phone widths.
 */
const data = (f: string): unknown => JSON.parse(readFileSync(resolve(__dirname, '../public/data/attractors', f), 'utf8'));
const index = data('index.json') as AttractorIndex;
const inventory = data('inventory.json') as Inventory[];
const OUT = 'out/attractors';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text()) && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) errors.push(`${r.status()} ${r.url()}`); });
  return errors;
}

for (const width of [1280, 400]) {
  test(`attractors page at ${width}px: cards, controls and look-up`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('attractors.html');
    const total = page.getByTestId('at-total');
    await expect(total).toHaveAttribute('data-attractors', String(index.attractors.length));
    await expect(total).toHaveAttribute('data-combos', String(index.rules.reduce((s, r) => s + r.swept, 0)));
    await expect(page.getByTestId('at-row')).toHaveCount(index.attractors.length);
    await expect(page.getByTestId('at-card')).toHaveCount(index.attractors.length);
    await page.screenshot({ path: `${OUT}-${width}-start.png` });
    if (width <= 400) expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);

    // every card, opened from the summary
    for (const a of index.attractors) {
      const inv = inventory.find((x) => x.n === a.n)!;
      await page.getByTestId('at-open').nth(a.n).click();
      const card = page.locator(`[data-testid="at-card"][data-n="${a.n}"]`);
      await expect(card).toHaveAttribute('open', '');
      expect(page.url()).toContain(`#a${a.n}`);
      const grid = card.getByTestId('at-grid');
      await expect(grid.getByTestId('lg-head')).toHaveCount(a.p);
      // lines drawn per state: as many as the inventory lists
      for (let k = 0; k < a.p; k++) {
        const drawn = await grid.locator(`[data-testid="lg-cell"][data-level="${k}"]`).evaluateAll((cs) => cs.reduce((s, c) => s + Number(c.getAttribute('data-lines')), 0));
        expect(drawn).toBe(inv.lines.filter((l) => l.state === k).length);
      }
      await expect(card.getByTestId('at-rule')).toHaveCount(Object.keys(a.rules).length);
      for (const [r, t] of Object.entries(a.rules)) await expect(card.locator(`[data-testid="at-rule"][data-rule="${r}"]`)).toHaveAttribute('data-count', String(t.n));

      // colour by fate lights the always lines and marks the never lines
      const lit = (): Promise<[number, number]> => grid.getByTestId('lg-cell').evaluateAll((cs) => cs.reduce<[number, number]>((s, c) => [s[0] + Number(c.getAttribute('data-lit')), s[1] + Number(c.getAttribute('data-below'))], [0, 0]));
      expect(await lit()).toEqual([0, 0]);
      await card.getByTestId('at-by-fate').check();
      expect(await lit()).toEqual([inv.lines.filter((l) => l.fate === 'always').length, inv.lines.filter((l) => l.fate === 'never').length]);
      await card.getByTestId('at-by-fate').uncheck();
      expect(await lit()).toEqual([0, 0]);

      // each representative's counts
      if (inv.classes.length) {
        for (const [i, rep] of inv.reps.entries()) {
          await card.getByTestId('at-rep').selectOption(String(i));
          await expect(card.getByTestId('at-circuits')).toHaveAttribute('data-rep', `${rep.rule}.${rep.combo}`);
          const firsts = await card.getByTestId('at-circuit').evaluateAll((rs) => rs.map((r) => r.getAttribute('data-first')));
          expect(new Set(firsts)).toEqual(new Set(rep.counts.map((c) => c[0])));
        }
      } else {
        await expect(card.getByTestId('at-rep')).toHaveCount(0);
      }

      // the list of lines
      if (inv.lines.length) {
        await card.getByTestId('at-show-lines').click();
        await expect(card.getByTestId('at-lines')).toHaveAttribute('data-count', String(inv.lines.length));
        await expect(card.getByTestId('at-lines').locator('tbody tr')).toHaveCount(inv.lines.length);
        await card.getByTestId('at-show-lines').click();
        await expect(card.getByTestId('at-lines')).toHaveCount(0);
      }
      if (a.n === 0) await card.screenshot({ path: `${OUT}-${width}-card0.png` });
      if (width <= 400) expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
    }

    // look-up: a small rule from its list, a packed rule from its chunk, and bad input
    const input = page.getByTestId('at-lookup-input');
    const cases: [string, string][] = [['023468', '000100000'], ['128', '000010000'], ['01234568', '000000000'], ['01234568', '240123444']];
    for (const [rule, combo] of cases) {
      await input.fill(`${rule}·${combo}`);
      const found = page.getByTestId('at-found');
      const want = rule === '01234568'
        ? (() => { for (const a of index.attractors) if (a.rules[rule]?.first === combo) return a.n; return null; })()
        : index.combos[rule][combo][0];
      if (want !== null) await expect(found).toHaveAttribute('data-n', String(want));
      else await expect(found).not.toHaveAttribute('data-n', '');
      const n = Number(await found.getAttribute('data-n')), L0 = Number(await found.getAttribute('data-l0'));
      const a = index.attractors[n];
      expect(a.rules[rule]).toBeTruthy();
      // the levels built here reach the cycle at L0 and come back at L0 + p
      const heads = page.getByTestId('at-transient').getByTestId('at-transient-level');
      await expect(heads).toHaveCount(L0 + a.p + 1);
      const states = await heads.evaluateAll((hs) => hs.map((h) => Number(h.getAttribute('data-state'))));
      for (let l = 0; l <= L0 + a.p; l++) if (l >= L0) expect(states[l]).toBeGreaterThanOrEqual(0);
      expect(states[L0 + a.p]).toBe(states[L0]);
      expect(page.url()).toContain('q=');
      await page.getByTestId('at-found-link').click();
      await expect(page.locator(`[data-testid="at-card"][data-n="${n}"]`)).toHaveAttribute('open', '');
      if (rule === '023468') await page.getByTestId('at-lookup').screenshot({ path: `${OUT}-${width}-lookup.png` });
    }
    for (const bad of ['023468', '023468·99', '7·000', '023468·900000000']) {
      await input.fill(bad);
      await expect(page.getByTestId('at-lookup-error')).toBeVisible();
      await expect(page.getByTestId('at-found')).toHaveCount(0);
    }
    await input.fill('');
    await expect(page.getByTestId('at-lookup-error')).toHaveCount(0);

    // reloading with a query and a card in the address keeps both
    await page.goto('attractors.html?q=03456%C2%B7000000000#a1');
    await expect(page.getByTestId('at-found')).toHaveAttribute('data-n', String(index.combos['03456']['000000000'][0]));
    await expect(page.locator('[data-testid="at-card"][data-n="1"]')).toHaveAttribute('open', '');
    if (width <= 400) expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
    expect(errors).toEqual([]);
  });
}
