import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { readRows, shownRows, DEFAULT_FILTERS, type Filters, type StabilityIndex } from '../src/pages/stability/data';

/**
 * Stability: every control changes the table as the data says it should,
 * a row opens its levels, the links open their pages on that combination,
 * and nothing is logged as an error. At desktop and phone widths.
 */
const index = JSON.parse(readFileSync(resolve(__dirname, '../public/data/stability/index.json'), 'utf8')) as StabilityIndex;
const all = readRows(index);
const OUT = 'out/stability';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
  return errors;
}

/** The rows the page shows, in order (as many as it has drawn). */
const shown = (page: Page): Promise<string[]> => page.locator('[data-testid="st-row"]').evaluateAll((rs) => rs.map((r) => `${r.getAttribute('data-rule')}.${r.getAttribute('data-combo')}`));
const want = (f: Partial<Filters>): string[] => shownRows(all, { ...DEFAULT_FILTERS, ...f }).slice(0, 500).map((r) => `${r.rule}.${r.combo}`);

for (const width of [1280, 400]) {
  test(`stability page at ${width}px: filters, sorting, levels and links`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('stability.html');
    const total = page.getByTestId('st-total');
    await expect(total).toBeVisible();
    const sums = index.rules.reduce((a, r) => ({ total: a.total + r.total, stable: a.stable + r.outcomes.stable, undecided: a.undecided + r.outcomes.undecided }), { total: 0, stable: 0, undecided: 0 });
    await expect(total).toHaveAttribute('data-total', String(sums.total));
    await expect(total).toHaveAttribute('data-stable', String(sums.stable));
    await expect(total).toHaveAttribute('data-undecided', String(sums.undecided));
    await expect(page.getByTestId('st-rule')).toHaveCount(index.rules.length);
    await page.screenshot({ path: `${OUT}-${width}-start.png`, fullPage: false });
    if (width <= 400) expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);

    // default: every row, L0 descending
    expect(await page.getByTestId('st-shown').getAttribute('data-count')).toBe(String(all.length));
    expect(await shown(page)).toEqual(want({}));

    // each sort key, both ways
    for (const key of ['rule', 'combo', 'outcome', 'L0', 'p', 'crossings', 'cornerLoops', 'loopsAbove0', 'keptCircles', 'facingTurns', 'catalogue', 'verify', 'always', 'never', 'depends', 'infinite', 'commute'] as const) {
      await page.getByTestId(`st-sort-${key}`).click();
      const t = page.getByTestId('st-table');
      const first = await t.getAttribute('data-desc') === 'true';
      expect(await t.getAttribute('data-sort')).toBe(key);
      expect(await shown(page)).toEqual(want({ sort: key, desc: first }));
      await page.getByTestId(`st-sort-${key}`).click();
      expect(await shown(page)).toEqual(want({ sort: key, desc: !first }));
    }
    const sorted = { sort: 'commute' as const, desc: (await page.getByTestId('st-table').getAttribute('data-desc')) === 'true' };

    // each rule, then each outcome, then the two checkboxes and the combination box
    for (const r of index.rules) {
      await page.getByTestId('st-filter-rule').selectOption(r.rule);
      expect(await shown(page)).toEqual(want({ ...sorted, rule: r.rule }));
      expect(page.url()).toContain(`rule=${r.rule}`);
    }
    await page.getByTestId('st-filter-rule').selectOption('all');
    for (const o of ['stable', 'unstable', 'undecided', 'all'] as const) {
      await page.getByTestId('st-filter-outcome').selectOption(o);
      expect(await shown(page)).toEqual(want({ ...sorted, outcome: o }));
    }
    await page.getByTestId('st-filter-loops').check();
    expect(await shown(page)).toEqual(want({ ...sorted, loops: true }));
    await page.getByTestId('st-filter-loops').uncheck();
    await page.getByTestId('st-filter-flagged').check();
    expect(await shown(page)).toEqual(want({ ...sorted, flagged: true }));
    await page.getByTestId('st-filter-flagged').uncheck();
    await page.getByTestId('st-filter-combo').fill('0001');
    expect(await shown(page)).toEqual(want({ ...sorted, text: '0001' }));
    await page.getByTestId('st-filter-combo').fill('');

    // any combination of a packed rule can be looked up: one that is listed agrees with its row, one that is not is found too
    for (const r of index.rules.filter((x) => x.packed)) {
      const listed = all.find((x) => x.rule === r.rule && x.L0 !== null)!;
      const box = page.locator(`[data-testid="st-lookup"][data-rule="${r.rule}"]`);
      await box.getByTestId('st-lookup-combo').fill(listed.combo);
      await expect(box.getByTestId('st-lookup-found')).toHaveAttribute('data-l0', String(listed.L0));
      await expect(box.getByTestId('st-lookup-found')).toHaveAttribute('data-p', String(listed.p));
      const other = [...listed.combo].reverse().join('');
      await box.getByTestId('st-lookup-combo').fill(other);
      await expect(box.getByTestId('st-lookup-found')).toBeVisible();
      await page.screenshot({ path: `${OUT}-${width}-lookup.png`, fullPage: false });
      await box.getByTestId('st-lookup-combo').fill('12');
      await expect(box.getByTestId('st-lookup-found')).toHaveCount(0);
      await box.getByTestId('st-lookup-combo').fill('');
    }

    // a rule clicked in the summary filters the table
    await page.locator('[data-testid="st-rule"] button').first().click();
    expect(await page.getByTestId('st-filter-rule').inputValue()).toBe(index.rules[0].rule);
    await page.getByTestId('st-filter-rule').selectOption('all');

    // the address keeps the filters
    await page.getByTestId('st-filter-outcome').selectOption('stable');
    await page.reload();
    expect(await page.getByTestId('st-filter-outcome').inputValue()).toBe('stable');
    await page.getByTestId('st-filter-outcome').selectOption('all');

    // show more, when there are more rows than drawn
    if (all.length > 500) {
      await page.getByTestId('st-more').click();
      await expect(page.getByTestId('st-row')).toHaveCount(Math.min(1000, all.length));
    }

    // open a row with the most levels: its levels come from the rule's file
    const deep = [...all].sort((a, b) => b.levels - a.levels)[0];
    await page.getByTestId('st-filter-combo').fill(deep.combo);
    await page.getByTestId('st-filter-rule').selectOption(deep.rule);
    const row = page.locator(`[data-testid="st-row"][data-combo="${deep.combo}"]`);
    await row.getByTestId('st-open').click();
    await expect(page.getByTestId('st-levels')).toHaveAttribute('data-count', String(deep.levels));
    await page.screenshot({ path: `${OUT}-${width}-levels.png`, fullPage: false });
    await row.getByTestId('st-open').click();
    await expect(page.getByTestId('st-levels')).toHaveCount(0);

    // the three links open their pages on this combination
    for (const [id, path] of [['st-link-depoke', 'depoke.html'], ['st-link-climb', 'climb.html'], ['st-link-buildup', 'buildup.html']] as const) {
      const href = await row.getByTestId(id).getAttribute('href');
      expect(href).toContain(`${path}?rule=${deep.rule}&combo=${deep.combo}`);
      expect(href).toContain('corners=1');
      const res = await page.request.get(href!);
      expect(res.status()).toBe(200);
    }
    await row.getByTestId('st-link-depoke').click();
    await page.waitForURL(/depoke\.html/);
    expect(page.url()).toContain(`combo=${deep.combo}`);
    await page.waitForTimeout(3000);
    await page.screenshot({ path: `${OUT}-${width}-depoke.png`, fullPage: false });
    expect(errors).toEqual([]);
  });
}
