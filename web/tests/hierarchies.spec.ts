import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * The Hierarchies page, driven: every control, in the sequences a reader
 * uses them, with what each one may and may not change checked after every
 * step. A console error, a page error or a failed request fails the test it
 * happens in.
 *
 * The page works circuits out in a worker, slowly on a small machine, so
 * the waits are long. Run against a dev server with
 *   E2E_BASE_URL=http://localhost:8096/Spectre/ E2E_CHROMIUM=/usr/bin/chromium npx playwright test tests/hierarchies.spec.ts --workers=1
 */

const THE_57 = 'hierarchies.html?rule=023468&combo=140000001&level=5&tiles=57';
const LONG = 120_000;

test.setTimeout(300_000);

let problems: string[] = [];
test.beforeEach(({ page }) => {
  problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
  page.on('requestfailed', (r) => { if (r.failure()?.errorText !== 'net::ERR_ABORTED') problems.push(`failed: ${r.url()} ${r.failure()?.errorText}`); });
});
test.afterEach(() => { expect(problems).toEqual([]); });

const num = (s: string | null): number => Number((s ?? '').replace(/,/g, ''));
const attr = async (l: Locator, name: string): Promise<string> => (await l.getAttribute(name)) ?? '';

/** Waits until the hierarchies are listed and the worker rests; returns how many there are. */
async function settled(page: Page): Promise<number> {
  await expect(page.getByTestId('hy-count')).toHaveAttribute('data-total', /\d+/, { timeout: LONG });
  await expect(page.getByTestId('hy-stop')).toHaveCount(0, { timeout: LONG });
  return num(await attr(page.getByTestId('hy-count'), 'data-total'));
}

const text = (page: Page): Promise<string> => attr(page.getByTestId('hy-one'), 'data-text');
const place = async (page: Page): Promise<number> => num(await attr(page.getByTestId('hy-one'), 'data-at'));
const layersShown = (page: Page): Promise<string> => attr(page.getByTestId('hy-outcomes'), 'data-layers');
const cells = (t: string): string[] => t.match(/../g) ?? [];
const strandCards = (page: Page): Locator => page.getByTestId('hy-strands').getByTestId('hy-card');

/** The counts on screen that have to agree. */
async function countsAgree(page: Page): Promise<void> {
  const total = await settled(page);
  const height = num(await attr(page.getByTestId('hy-count'), 'data-height'));
  await expect(page.getByTestId('hy-which')).toHaveText(new RegExp(`^Hierarchy [\\d,]+ of ${total.toLocaleString('en-US')}$`));
  // every hierarchy has as many levels as the height says
  expect((await text(page)).length).toBe(2 * height);
  // the choices of level 1 are the whole list
  if (await page.getByTestId('hy-picker').count()) {
    await expect(page.locator('[data-testid^="hy-level-"][data-testid$="-at"]')).toHaveCount(height);
    const options = await page.getByTestId('hy-level-1').locator('option').allTextContents();
    expect(options.map((o) => num(/\(([\d,]+)\)/.exec(o)![1])).reduce((a, b) => a + b, 0)).toBe(total);
  }
  const worked = num(await attr(page.getByTestId('hy-worked'), 'data-worked'));
  expect(worked).toBeLessThanOrEqual(total);
  expect(num(await attr(page.getByTestId('hy-outcomes'), 'data-worked'))).toBe(worked);
  // only circuits made are cards
  await expect(page.getByTestId('hy-outcomes').locator('[data-kind="ring"]')).toHaveCount(0);
  for (const n of await strandCards(page).evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-hierarchies'))))) expect(n).toBeLessThanOrEqual(worked);
  if (await page.getByTestId('hy-unknown').count()) expect(num(await attr(page.getByTestId('hy-unknown'), 'data-hierarchies'))).toBeLessThanOrEqual(worked);
  await placementsAgree(page);
}

/** The placements are the hierarchies over the start tiles, on the count and on every card; exactly, once every result is worked out. */
async function placementsAgree(page: Page): Promise<number> {
  const count = page.getByTestId('hy-count');
  await expect(count).toHaveAttribute('data-starts', /\d/);
  const total = num(await attr(count, 'data-total')), k = num(await attr(count, 'data-starts'));
  expect(total % k).toBe(0);
  expect(num(await attr(count, 'data-placements'))).toBe(total / k);
  await expect(count).toContainText(`${(total / k).toLocaleString('en-US')} placement`);
  await expect(count).toContainText(`found from ${k} start tile`);
  const all = num(await attr(page.getByTestId('hy-worked'), 'data-worked')) === total;
  // every placement worked out is on one circuit card or in the not-known line, unless the page says some give more than one circuit
  if (all && !(await page.getByTestId('hy-overlap').count())) {
    const cards = await strandCards(page).evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-placements'))));
    const unknown = await page.getByTestId('hy-unknown').count() ? num(await attr(page.getByTestId('hy-unknown'), 'data-placements')) : 0;
    const inside = await strandCards(page).count() + unknown ? 0 : total / k;
    expect(cards.reduce((a, b) => a + b, 0) + unknown + inside).toBe(total / k);
  }
  for (const [n, p] of await page.getByTestId('hy-card').evaluateAll((els) => els.map((e) => [Number(e.getAttribute('data-hierarchies')), Number(e.getAttribute('data-placements'))]))) {
    expect(p).toBe(Math.round(n / k));
    if (all) expect(n % k).toBe(0);
  }
  return k;
}

test('the 57: the counts on screen agree, and nothing that leaves the top is listed as a result', async ({ page }) => {
  await page.goto(THE_57);
  expect(await settled(page)).toBe(480);
  await expect(page.getByTestId('hy-count')).toHaveText('160 placements found from 3 start tiles · 5 levels high');
  await expect(page.getByTestId('hy-worked')).toHaveText('results from all 160');
  await countsAgree(page);
  await expect(page.getByTestId('hy-outcomes').locator('[data-kind="open"]')).toHaveCount(0);
  await expect(page.getByTestId('hy-outcomes').getByTestId('hy-card').filter({ hasText: 'leaves the top' })).toHaveCount(0);
  await expect(page.getByTestId('hy-unknown')).toContainText('not known at 5 levels');
  await expect(page.getByTestId('hy-up')).toHaveText('Look 6 levels high');
  await page.getByTestId('hy-layers-2').click();
  await countsAgree(page);
});

test('one list of circuits, for this combination; choosing one never changes the combination', async ({ page }) => {
  await page.goto(THE_57);
  await settled(page);
  await expect(page.getByTestId('hy-circuits')).toHaveAttribute('data-done', 'true', { timeout: LONG });
  await expect(page.locator('.hy .length-chips')).toHaveCount(1);
  const chips = await page.getByTestId('hy-found').locator('button').evaluateAll((els) => els.map((e) => e.getAttribute('data-tiles')));
  expect(new Set(chips).size).toBe(chips.length);
  expect(chips).toEqual(['57', '60', '303', '2079']);
  const code = await attr(page.getByTestId('combo-code'), 'data-code');
  for (const tiles of ['60', '57']) {
    await page.getByTestId('hy-found').locator(`[data-tiles="${tiles}"]`).click();
    await expect(page.getByTestId('hy-circuit')).toHaveText(`${tiles} tiles · 023468 · 140000001`);
    await expect(page.getByTestId('hy-circuits')).toHaveAttribute('data-combo', '140000001');
    await expect(page.getByTestId('combo-code')).toHaveAttribute('data-code', code);
    await expect(page.getByTestId('hy-found').locator('[aria-pressed="true"]')).toHaveText(tiles);
    await countsAgree(page);
  }
  expect(await settled(page)).toBe(480);
});

test('another combination shows its own circuits and its own results', async ({ page }) => {
  await page.goto(THE_57);
  await settled(page);
  for (let i = 0; i < 5; i++) await page.getByLabel('Next combination').click();
  const code = await attr(page.getByTestId('combo-code'), 'data-code');
  const combo = code.split('-')[1];
  expect(combo).not.toBe('140000001');
  await page.getByTestId('shapes-combo-add').click();
  await expect(page.getByTestId('hy-circuits')).toHaveAttribute('data-combo', combo);
  await expect(page.getByTestId('hy-circuits')).toHaveAttribute('data-done', 'true', { timeout: LONG });
  // the smallest circuit of the new combination is shown, and nothing of the old one
  const first = page.getByTestId('hy-found').locator('button').first();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('hy-circuit')).toContainText(`· ${combo}`);
  await expect(page.getByTestId('hy-circuit')).toContainText(`${await first.textContent()} tile`);
  await countsAgree(page);
  // back in the browser is the 57 again, forward the new combination
  await page.goBack();
  await expect(page.getByTestId('hy-circuit')).toHaveText('57 tiles · 023468 · 140000001');
  await expect(page.getByTestId('hy-circuits')).toHaveAttribute('data-combo', '140000001');
  expect(await settled(page)).toBe(480);
  await page.goForward();
  await expect(page.getByTestId('hy-circuit')).toContainText(`· ${combo}`);
  await countsAgree(page);
});

test('one height at a time: a level up lists more hierarchies, all of that height, from a sample that can be stopped and finished', async ({ page }) => {
  await page.goto(THE_57);
  await settled(page);
  const before = await text(page);
  await page.getByTestId('hy-up').click();
  await expect(page.getByTestId('hy-count')).toHaveAttribute('data-height', '6', { timeout: LONG });
  expect(await settled(page)).toBe(6288);
  await expect(page.getByTestId('hy-height-6')).toHaveAttribute('aria-pressed', 'true');
  // the hierarchy shown is the one shown before, one level taller
  expect(await text(page)).toHaveLength(12);
  expect(await text(page)).toContain(before);
  await page.getByTestId('hy-by-levels').click();
  await expect(page.getByTestId('hy-picker')).not.toContainText('ends');
  await expect(page.getByTestId('hy-worked')).toHaveText('results from 1,000 of 2,096');
  await countsAgree(page);

  await page.getByTestId('hy-more').click();
  await expect(page.getByTestId('hy-stop')).toBeVisible();
  await page.getByTestId('hy-stop').click();
  await expect(page.getByTestId('hy-more')).toBeVisible({ timeout: LONG });
  const stoppedAt = num(await attr(page.getByTestId('hy-worked'), 'data-worked'));
  expect(stoppedAt).toBeGreaterThan(3000);
  expect(stoppedAt).toBeLessThan(6288);
  await countsAgree(page);
  await page.getByTestId('hy-more').click();
  await expect(page.getByTestId('hy-worked')).toHaveText('results from all 2,096', { timeout: LONG });
  await countsAgree(page);

  await page.getByTestId('hy-height-5').click();
  await expect(page.getByTestId('hy-count')).toHaveAttribute('data-height', '5', { timeout: LONG });
  expect(await settled(page)).toBe(480);
  expect(await text(page)).toBe(before);
});

test('only the layer control changes the layers forgotten', async ({ page }) => {
  await page.goto(`${THE_57}&height=6`);
  await settled(page);
  expect(await layersShown(page)).toBe('1');
  const steps: [string, () => Promise<unknown>][] = [
    ['a card', () => strandCards(page).first().locator('button').click()],
    ['the next hierarchy with it', () => page.getByTestId('hy-next-picked').click()],
    ['the next hierarchy', () => page.getByTestId('hy-next-all').click()],
    ['a nested row', () => page.getByTestId('hy-row-2').click()],
    ['a nested option', () => page.getByTestId('hy-options').locator('button[aria-pressed="false"]').first().click()],
    ['the chooser by level', () => page.getByTestId('hy-by-levels').click()],
    ['level 3 of the picker', () => page.getByLabel('Level 3: next').click()],
    ['the nested chooser', () => page.getByTestId('hy-by-nested').click()],
    ['the strands not known', () => page.getByTestId('hy-unknown-pick').click()],
  ];
  for (const [name, step] of steps) {
    await step();
    expect(await layersShown(page), `after ${name}`).toBe('1');
    await expect(page.getByTestId('hy-layers-1'), `after ${name}`).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('hy-removed'), `after ${name}`).toContainText('bottom layer forgotten');
  }
  await page.getByTestId('hy-layers-2').click();
  expect(await layersShown(page)).toBe('2');
  await expect(page.getByTestId('hy-removed')).toContainText('bottom 2 layers forgotten');
  // what was picked belonged to the other layer
  await expect(page.getByTestId('hy-picked')).toHaveCount(0);
  await expect(page).not.toHaveURL(/only=/);
  for (const [name, step] of steps) {
    await step();
    expect(await layersShown(page), `after ${name}`).toBe('2');
  }
});

/**
 * The longest straight piece of any passing strand, in screen pixels. A strand
 * curves through every tile; it may be drawn tile centre to tile centre only
 * while a tile is too small on screen for that to show.
 */
async function longestStraight(page: Page): Promise<number> {
  return page.getByTestId('hy-left').evaluate((svg) => {
    const scale = Number(svg.getAttribute('data-scale'));
    let longest = 0;
    for (const path of svg.querySelectorAll('[data-testid="hy-passing"]')) {
      for (const sub of (path.getAttribute('d') ?? '').split('M')) {
        if (!sub.includes('L')) continue;
        const n = (sub.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
        for (let i = 2; i + 1 < n.length; i += 2) longest = Math.max(longest, Math.hypot(n[i] - n[i - 2], n[i + 1] - n[i - 1]) * scale);
      }
    }
    return longest;
  });
}
/** A straight piece longer than this shows as one. */
const STRAIGHT = 6;

/** Whether box `inner` lies inside box `outer`, give or take `slack` pixels. */
function inside(inner: { x: number; y: number; width: number; height: number }, outer: { x: number; y: number; width: number; height: number }, slack = 3): boolean {
  return inner.x >= outer.x - slack && inner.y >= outer.y - slack && inner.x + inner.width <= outer.x + outer.width + slack && inner.y + inner.height <= outer.y + outer.height + slack;
}

test('a picked card is visibly picked, shows its strand whole over the ring, and unpicks on a second click', async ({ page }) => {
  await page.goto(`${THE_57}&height=6`);
  await settled(page);
  const cards = strandCards(page);
  const n = await cards.count();
  expect(n).toBeGreaterThan(1);
  for (let i = 0; i < n; i++) {
    const card = cards.nth(i);
    const key = await attr(card, 'data-key');
    const name = (await card.locator('.hy-card__name').textContent())!;
    await card.locator('button').click();
    await expect(card.locator('button')).toHaveAttribute('aria-pressed', 'true');
    await expect(cards.locator('button[aria-pressed="true"]')).toHaveCount(1);
    // the pick is stated, with how many hierarchies have it, and the one shown is one of them
    const bar = page.getByTestId('hy-picked');
    await expect(bar).toContainText(`${name}: ${(await attr(card, 'data-placements')).replace(/\B(?=(\d{3})+$)/g, ',')} placements (${(await attr(card, 'data-hierarchies')).replace(/\B(?=(\d{3})+$)/g, ',')} hierarchies)`);
    await expect(bar).toHaveAttribute('data-here', 'true');
    await expect(page).toHaveURL(new RegExp(`only=${key}`));
    // the strand is drawn whole, at a size that can be read, with the ring's supertiles in the picture
    const left = page.getByTestId('hy-left');
    await expect(left).toHaveAttribute('data-focus', key);
    const strand = left.locator('.hy-passing.is-picked');
    await expect(strand).toHaveCount(1);
    await expect(async () => {
      const frame = (await left.boundingBox())!;
      const box = (await strand.boundingBox())!;
      expect(inside(box, frame)).toBe(true);
      expect(Math.max(box.width / frame.width, box.height / frame.height)).toBeGreaterThan(0.5);
      for (const hex of await left.locator('.hy-super').all()) expect(inside((await hex.boundingBox())!, frame)).toBe(true);
    }).toPass({ timeout: 10_000 });
    expect(await left.locator('.hy-super').count()).toBeGreaterThan(0);
    expect(await longestStraight(page)).toBeLessThan(STRAIGHT);
    // only the picked strand is drawn, and no loop through the supertiles' centres
    await expect(left.getByTestId('hy-passing')).toHaveCount(1);
    await expect(left.locator('.hy-ring__strand')).toHaveCount(0);
    // a second click unpicks
    await card.locator('button').click();
    await expect(card.locator('button')).toHaveAttribute('aria-pressed', 'false');
    await expect(bar).toHaveCount(0);
    await expect(left).toHaveAttribute('data-focus', '');
    await expect(page).not.toHaveURL(/only=/);
  }
  // the picture pans and zooms
  const left = page.getByTestId('hy-left');
  const hex = left.locator('.hy-super').first();
  const was = (await hex.boundingBox())!;
  await page.getByTestId('hy-removed').getByRole('button', { name: /zoom in/i }).click();
  await expect.poll(async () => (await hex.boundingBox())!.width).toBeGreaterThan(was.width * 1.1);
  const frame = (await left.boundingBox())!;
  const zoomed = (await hex.boundingBox())!;
  await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2);
  await page.mouse.down();
  await page.mouse.move(frame.x + frame.width / 2 + 80, frame.y + frame.height / 2 + 40, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await hex.boundingBox())!.x).toBeGreaterThan(zoomed.x + 40);

  // Clear unpicks as well, and stepping among the hierarchies with the thing stays among them
  await cards.first().locator('button').click();
  const bar = page.getByTestId('hy-picked');
  const first = await place(page);
  await page.getByTestId('hy-next-picked').click();
  await expect.poll(() => place(page)).not.toBe(first);
  await expect(bar).toHaveAttribute('data-here', 'true');
  await expect(bar).toContainText('this is number 2');
  await page.getByTestId('hy-prev-picked').click();
  await expect.poll(() => place(page)).toBe(first);
  // a hierarchy chosen elsewhere may not have it, and the page says so
  await page.getByTestId('hy-clear').click();
  await expect(bar).toHaveCount(0);
  await expect(cards.locator('button[aria-pressed="true"]')).toHaveCount(0);
});

test('the strands not known can be shown, and are one click from a level up', async ({ page }) => {
  await page.goto(THE_57);
  await settled(page);
  const unknown = page.getByTestId('hy-unknown');
  const many = num(await attr(unknown, 'data-hierarchies'));
  await page.getByTestId('hy-unknown-pick').click();
  await expect(page.getByTestId('hy-unknown-pick')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('hy-picked')).toContainText(`leaves the top supertile: ${Math.round(many / 3)} placements (${many} hierarchies)`);
  await expect(page.getByTestId('hy-picked')).toHaveAttribute('data-here', 'true');
  await expect(page.getByTestId('hy-left')).toHaveAttribute('data-focus', 'open');
  await page.getByTestId('hy-unknown-pick').click();
  await expect(page.getByTestId('hy-picked')).toHaveCount(0);
});

test('the level picker keeps the levels below, and the levels above where a hierarchy still has them', async ({ page }) => {
  await page.goto(`${THE_57}&height=6&by=levels`);
  const total = await settled(page);
  await page.getByTestId('hy-place-all').fill('2600');
  await expect.poll(() => place(page)).toBe(2601);
  for (const level of [2, 3, 4, 5, 6, 3, 2]) {
    const before = cells(await text(page));
    const control = page.getByTestId(`hy-level-${level}`);
    const choices = await control.locator('option').count();
    const next = page.getByLabel(`Level ${level}: next`);
    if (choices < 2) { await expect(next).toBeDisabled(); continue; }
    await next.click();
    await expect.poll(async () => cells(await text(page))[level - 1]).not.toBe(before[level - 1]);
    const after = cells(await text(page));
    expect(after).toHaveLength(6);
    expect(after.slice(0, level - 1), `levels below ${level}`).toEqual(before.slice(0, level - 1));
    for (let above = level + 1; above <= 6; above++) {
      if (after[above - 1] === before[above - 1]) continue;
      // a level above changed only if the hierarchy could not keep it
      const offered = await page.getByTestId(`hy-level-${above}`).locator('option').evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value));
      expect(offered, `level ${above} after stepping level ${level}`).not.toContain(before[above - 1]);
      break;
    }
    await expect(page.getByTestId('hy-which')).toHaveText(new RegExp(`of ${total.toLocaleString('en-US')}$`));
    await expect(page.getByTestId(`hy-level-${level}`).locator('select')).toHaveValue(after[level - 1]);
  }
  // back a step
  const at3 = cells(await text(page))[2];
  await page.getByLabel('Level 3: next').click();
  await expect.poll(async () => cells(await text(page))[2]).not.toBe(at3);
  await page.getByLabel('Level 3: previous').click();
  await expect.poll(async () => cells(await text(page))[2]).toBe(at3);
  // the list of a level
  const select = page.getByTestId('hy-level-3').locator('select');
  const values = await select.locator('option').evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value));
  const other = values.find((v) => v !== at3)!;
  const below = cells(await text(page)).slice(0, 2);
  await select.selectOption(other);
  await expect.poll(async () => cells(await text(page))[2]).toBe(other);
  expect(cells(await text(page)).slice(0, 2)).toEqual(below);
  await expect(select).toHaveValue(other);
  await countsAgree(page);
});

test('the nested chooser opens a level from its row or its supertile and takes a choice', async ({ page }) => {
  await page.goto(`${THE_57}&height=6&by=nested`);
  await settled(page);
  const options = page.getByTestId('hy-options');
  for (const level of [3, 6, 1]) {
    await page.getByTestId(`hy-row-${level}`).click();
    await expect(options).toHaveAttribute('data-level', String(level));
    await expect(page.getByTestId(`hy-row-${level}`)).toHaveAttribute('aria-pressed', 'true');
    await expect(options.locator('button[aria-pressed="true"]')).toHaveCount(1);
  }
  await page.locator('.hy-nested__region[data-level="2"]').click({ force: true });
  await expect(options).toHaveAttribute('data-level', '2');
  const before = cells(await text(page));
  const other = options.locator('button[aria-pressed="false"]').first();
  const cell = await attr(other, 'data-cell');
  await other.click();
  await expect.poll(async () => cells(await text(page))[1]).toBe(cell);
  expect(cells(await text(page))[0]).toBe(before[0]);
  await expect(options.locator(`[data-cell="${cell}"]`)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('hy-row-2')).toContainText(/level 2/);
  await expect(page.getByTestId('hy-stack').locator('.hy-row:not(.is-tile)')).toHaveCount(6);
});

test('the list is stepped by place: before, after, by the slider and any one', async ({ page }) => {
  await page.goto(THE_57);
  const total = await settled(page);
  expect(await place(page)).toBe(1);
  await page.getByTestId('hy-next-all').click();
  await expect(page.getByTestId('hy-which')).toHaveText(`Hierarchy 2 of ${total}`);
  await page.getByTestId('hy-prev-all').click();
  await page.getByTestId('hy-prev-all').click();
  await expect(page.getByTestId('hy-which')).toHaveText(`Hierarchy ${total} of ${total}`);
  await page.getByTestId('hy-next-all').click();
  await expect(page.getByTestId('hy-which')).toHaveText(`Hierarchy 1 of ${total}`);
  await page.getByTestId('hy-place-all').fill('239');
  await expect(page.getByTestId('hy-which')).toHaveText(`Hierarchy 240 of ${total}`);
  const seen = new Set<number>();
  for (let i = 0; i < 4; i++) { await page.getByTestId('hy-any-all').click(); seen.add(await place(page)); }
  expect(seen.size).toBeGreaterThan(1);
  await expect(page.getByTestId('hy-spelt')).toContainText(' in ');
});

test('a reload, a pasted address and a broken address', async ({ page }) => {
  await page.goto(`${THE_57}&height=6`);
  await settled(page);
  await page.getByTestId('hy-layers-2').click();
  await strandCards(page).first().locator('button').click();
  await page.getByTestId('hy-next-picked').click();
  await page.getByTestId('hy-by-levels').click();
  const state = { text: await text(page), key: await attr(page.getByTestId('hy-picked'), 'data-key'), url: page.url() };
  expect(state.url).toMatch(/height=6.*layers=2.*by=levels.*only=/);

  await page.reload();
  await settled(page);
  expect(await text(page)).toBe(state.text);
  expect(await layersShown(page)).toBe('2');
  await expect(page.getByTestId('hy-picker')).toBeVisible();
  await expect(page.getByTestId('hy-picked')).toHaveAttribute('data-key', state.key);
  await expect(page.getByTestId('hy-picked')).toHaveAttribute('data-here', 'true');
  await expect(page.locator(`[data-testid="hy-card"][data-key="${state.key}"] button`)).toHaveAttribute('aria-pressed', 'true');
  expect(page.url()).toBe(state.url);

  await page.goto('hierarchies.html?rule=023468&combo=zzz&level=99&tiles=-1&h=99&height=77&layers=5&only=%3Cb%3E');
  expect(await settled(page)).toBe(480);
  await expect(page.getByTestId('hy-circuit')).toHaveText('57 tiles · 023468 · 140000001');
  await countsAgree(page);

  await page.goto('hierarchies.html?rule=023468&combo=000000000&level=4&tiles=28');
  await expect(page.getByTestId('hy-error')).toContainText('no circuit of 28 tiles', { timeout: LONG });
  await expect(page.getByTestId('hy-found').locator('button')).not.toHaveCount(0);
  await page.getByTestId('hy-found').locator('[data-tiles="27"]').click();
  await countsAgree(page);
});

test('where harmonics are exact, the path left runs through the circuit two levels up', async ({ page }) => {
  await page.goto('hierarchies.html?rule=023468&combo=000000000&level=4&tiles=513&layers=2');
  await settled(page);
  await countsAgree(page);
  await expect(page.getByTestId('hy-removed')).toContainText('bottom 2 layers forgotten: path of 27 steps over 24 supertiles');
  await expect(strandCards(page).filter({ hasText: /^27 tiles/ })).toHaveCount(1);
  // the 27 itself fits in one level-2 supertile
  await page.getByTestId('hy-found').locator('[data-tiles="27"]').click();
  await settled(page);
  await expect(page.getByTestId('hy-none')).toHaveText('inside one supertile');
  await countsAgree(page);
});

test('other circuits: the 60, the 447 with the walk stopped and started again, the 516 of 120000001', async ({ page }) => {
  await page.goto('hierarchies.html?rule=023468&combo=140000001&level=3&tiles=60');
  expect(await settled(page)).toBe(9);
  await countsAgree(page);
  expect(await placementsAgree(page)).toBe(1);
  await page.getByTestId('hy-up').click();
  await expect(page.getByTestId('hy-count')).toHaveAttribute('data-height', '4', { timeout: LONG });
  expect(await settled(page)).toBeGreaterThan(9);
  await countsAgree(page);

  await page.goto('hierarchies.html?rule=023468&combo=140000001&level=6&tiles=447&height=7');
  await expect(page.getByTestId('hy-progress')).toBeVisible({ timeout: LONG });
  await page.getByTestId('hy-stop').click();
  await expect(page.getByTestId('hy-stopped')).toBeVisible({ timeout: LONG });
  await expect(page.getByTestId('hy-count')).toHaveText('–');
  await page.getByTestId('hy-again').click();
  await settled(page);
  await countsAgree(page);
  // one layer under the 447 is the 57, in every hierarchy
  const the57 = strandCards(page).filter({ hasText: /^57 tiles/ });
  expect(await attr(the57, 'data-hierarchies')).toBe(await attr(page.getByTestId('hy-outcomes'), 'data-worked'));

  await page.goto('hierarchies.html?rule=023468&combo=120000001&level=5&tiles=516');
  await settled(page);
  await countsAgree(page);
  expect(await placementsAgree(page)).toBe(3);
  await expect(page.getByTestId('hy-circuits')).toHaveAttribute('data-combo', '120000001');
});

test('the links to Repeats open the same circuit', async ({ page }) => {
  await page.goto(`${THE_57}&height=6`);
  await settled(page);
  const card = strandCards(page).filter({ hasText: /^303 tiles/ });
  await expect(card.getByTestId('hy-address')).toHaveAttribute('href', /^https?:\/\/\S+$/, { timeout: LONG });
  await expect(page.getByTestId('hy-one').getByTestId('hy-address')).toHaveAttribute('href', /^https?:\/\/\S+$/, { timeout: LONG });
  await expect(page.getByTestId('hy-repeats-own')).toHaveAttribute('href', /repeats\.html\?rule=023468&combo=140000001&level=5&tiles=57$/);
  await card.getByTestId('hy-repeats').click();
  await expect(page.getByTestId('repeats-page')).toBeVisible({ timeout: LONG });
  await expect(page).toHaveURL(/tiles=303/);
  await expect(page.getByTestId('rp-word')).toBeVisible({ timeout: LONG });
});

test('a phone-wide window has no sideways scroll, and the dark theme draws', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(`${THE_57}&height=6`);
  await settled(page);
  const wide = (): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await wide()).toBeLessThanOrEqual(0);
  await strandCards(page).first().locator('button').click();
  await page.getByTestId('hy-by-nested').click();
  expect(await wide()).toBeLessThanOrEqual(0);
  await page.getByTestId('hy-by-levels').click();
  await page.getByTestId('hy-layers-2').click();
  expect(await wide()).toBeLessThanOrEqual(0);
  // dark: the page is darker than its text
  const lum = (rgb: string): number => { const [r, g, b] = rgb.match(/[\d.]+/g)!.map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const colours = await page.evaluate(() => { const s = getComputedStyle(document.body); return [s.backgroundColor, s.color]; });
  expect(lum(colours[0])).toBeLessThan(lum(colours[1]));
  await countsAgree(page);
});

test('a long strand is drawn curved through the tiles wherever a tile is big enough to see', async ({ page }) => {
  // the 57 seven levels high, in a hierarchy with the 14,679 through two of the ring's three supertiles
  await page.goto(`${THE_57}&height=7&h=75560037660407`);
  await settled(page);
  const left = page.getByTestId('hy-left');
  const long = left.locator('[data-testid="hy-passing"][data-key^="14679."]');
  await expect(long).toHaveCount(1);
  // nothing picked: the ring fills the picture, and the strand crosses its supertiles as a strand
  const tile = async (): Promise<number> => Number(await left.getAttribute('data-scale')) * Number(await left.getAttribute('data-tile'));
  expect(await tile()).toBeGreaterThan(40);
  await expect(long).toHaveAttribute('data-fine', 'true');
  expect(await long.getAttribute('d')).toContain('C');
  expect(await longestStraight(page)).toBeLessThan(STRAIGHT);
  // picked: the whole of it, with tiles too small for a curve to show
  await page.getByTestId('hy-through').locator('[data-key^="14679."]').click();
  await expect(left).toHaveAttribute('data-focus', /^14679\./);
  await expect.poll(tile).toBeLessThan(5);
  expect(await longestStraight(page)).toBeLessThan(STRAIGHT);
  // zoomed in on the picked strand, and panned: curved again, in whatever part is in view
  const zoom = page.getByTestId('hy-removed').getByRole('button', { name: /zoom in/i });
  for (let i = 0; i < 12; i++) await zoom.click();
  await expect.poll(tile).toBeGreaterThan(20);
  await expect(long).toHaveAttribute('data-fine', 'true');
  expect(await longestStraight(page)).toBeLessThan(STRAIGHT);
  const frame = (await left.boundingBox())!;
  for (let i = 0; i < 3; i++) {
    await page.mouse.move(frame.x + frame.width * 0.8, frame.y + frame.height * 0.8);
    await page.mouse.down();
    await page.mouse.move(frame.x + frame.width * 0.2, frame.y + frame.height * 0.2, { steps: 5 });
    await page.mouse.up();
    expect(await longestStraight(page)).toBeLessThan(STRAIGHT);
    expect(await long.getAttribute('d')).toContain('C');
  }
  // the cards' small pictures: a straight piece there is under a pixel or two
  const thumbs = await page.locator('.hy-card .hy-thumb').evaluateAll((els) => els.map((svg) => {
    const path = svg.querySelector('path');
    const box = (svg as SVGSVGElement).viewBox?.baseVal;
    if (!path || !box) return 0;
    const scale = Math.min(svg.clientWidth / box.width, svg.clientHeight / box.height);
    let longest = 0;
    for (const sub of (path.getAttribute('d') ?? '').split('M')) {
      if (!sub.includes('L')) continue;
      const n = (sub.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
      for (let i = 2; i + 1 < n.length; i += 2) longest = Math.max(longest, Math.hypot(n[i] - n[i - 2], n[i + 1] - n[i - 1]) * scale);
    }
    return longest;
  }));
  expect(thumbs.length).toBeGreaterThan(3);
  for (const t of thumbs) expect(t).toBeLessThan(STRAIGHT);
});

/** The ancestor stacks diagram: per line part, its colour, whether strong, its stacks and the levels it joins. */
const flowLines = (page: Page): Promise<{ tone: string; strong: boolean; stacks: number; line: string }[]> =>
  page.getByTestId('hy-flow').locator('.wk-flow__line').evaluateAll((els) => els.map((e) => ({ tone: e.getAttribute('data-tone') ?? '', strong: e.getAttribute('data-strong') === 'true', stacks: Number(e.getAttribute('data-stacks')), line: e.parentElement!.getAttribute('data-line') ?? '' })));
/** The types of the hierarchy shown, from the tile up, as the line under the chooser spells them. */
const spelledTypes = async (page: Page): Promise<string> => ((await page.getByTestId('hy-spelt').textContent()) ?? '').split(' in ').map((c) => c.split('·')[0]).join(' ');
const pathTypes = (page: Page): Promise<string> => attr(page.getByTestId('hy-flow-path'), 'data-types');

test('the ancestor stacks: lines in the cards\' colours or grey, a picked card\'s stacks strong, the hierarchy shown marked', async ({ page }) => {
  for (const [address, layers] of [[THE_57, 1], [`${THE_57}&height=6`, 1], [`${THE_57}&height=6&layers=2`, 2], ['hierarchies.html?rule=023468&combo=120000001&level=5&tiles=516', 1]] as const) {
    await page.goto(address);
    await settled(page);
    expect(await layersShown(page)).toBe(String(layers));
    // only the path until every stack is asked for
    await expect(page.getByTestId('hy-flow').locator('.wk-flow__line')).toHaveCount(0);
    await page.getByTestId('hy-all').check();
    const worked = num(await attr(page.getByTestId('hy-worked'), 'data-worked'));
    const tones = new Set(['var(--muted)', ...await page.getByTestId('hy-strands').getByTestId('hy-card').evaluateAll((els) => els.map((e) => (e as HTMLElement).style.getPropertyValue('--tone')))]);
    const lines = await flowLines(page);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(tones.has(l.tone)).toBe(true);
    expect(lines.filter((l) => l.strong)).toEqual([]);
    // every hierarchy worked out leaves the tile once
    expect(lines.filter((l) => l.line.startsWith('0 ')).reduce((a, l) => a + l.stacks, 0)).toBe(worked);
    expect(await pathTypes(page)).toBe(await spelledTypes(page));
    // each card picked: its hierarchies strong, the rest faint; unpicked: all faint
    const cards = page.getByTestId('hy-card');
    for (let i = 0; i < await cards.count(); i++) {
      const card = cards.nth(i);
      await card.locator('button').click();
      await expect(card.locator('button')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => (await flowLines(page)).filter((l) => l.strong && l.line.startsWith('0 ')).reduce((a, l) => a + l.stacks, 0)).toBe(num(await attr(card, 'data-hierarchies')));
      await expect(page.getByTestId('hy-flow')).toHaveClass(/has-strong/);
      // a circuit's stacks are drawn in its card's colour
      if (await attr(card, 'data-kind') === 'circuit') {
        const own = await card.evaluate((e) => (e as HTMLElement).style.getPropertyValue('--tone'));
        expect(new Set((await flowLines(page)).filter((l) => l.strong).map((l) => l.tone))).toEqual(new Set([own]));
      }
      // the hierarchy shown is one with it, and the path is on it
      await expect(page.getByTestId('hy-picked')).toHaveAttribute('data-here', 'true');
      expect(await pathTypes(page)).toBe(await spelledTypes(page));
      await card.locator('button').click();
      await expect.poll(async () => (await flowLines(page)).filter((l) => l.strong).length).toBe(0);
    }
  }
});

test('the marked path moves with the chooser, and a line or dot clicked chooses a hierarchy through it', async ({ page }) => {
  await page.goto(`${THE_57}&height=6&by=levels&all=1`);
  await settled(page);
  const glance = page.getByTestId('hy-glance');
  /** Steps the first level from `from` up (then down) that has another choice. */
  const stepLevel = (from: number) => async (): Promise<void> => {
    const height = (await text(page)).length / 2;
    for (const level of [...Array.from({ length: height - from + 1 }, (_, i) => from + i), ...Array.from({ length: from - 1 }, (_, i) => from - 1 - i)]) {
      const next = page.getByTestId(`hy-level-${level}`).getByRole('button', { name: /next/ });
      if (await next.isEnabled()) { await next.click(); return; }
    }
    throw new Error('no level has a choice');
  };
  for (const step of [() => page.getByTestId('hy-next-all').click(), stepLevel(1), stepLevel(4), stepLevel(6), () => page.getByTestId('hy-any-all').click()]) {
    const was = { text: await text(page), glance: await glance.innerHTML() };
    await step();
    await expect.poll(() => text(page)).not.toBe(was.text);
    expect(await pathTypes(page)).toBe(await spelledTypes(page));
    // the little picture follows, outlining the level-1 and level-2 supertiles; it changes with them
    await expect(glance).toHaveAttribute('data-text', await text(page));
    if (cells(await text(page)).slice(0, 2).join('') !== cells(was.text).slice(0, 2).join('')) await expect.poll(() => glance.innerHTML()).not.toBe(was.glance);
    expect((await attr(page.getByTestId('hy-glance-1'), 'd')).length).toBeGreaterThan(0);
    expect((await attr(page.getByTestId('hy-glance-2'), 'd')).length).toBeGreaterThan(0);
  }
  // a line off the path: the hierarchy shown goes through it
  const path = (await pathTypes(page)).split(' ');
  const off = (await flowLines(page)).find((l) => { const [k, from, to] = l.line.split(' '); return Number(k) >= 2 && path[Number(k)] === from && path[Number(k) + 1] !== to; })!;
  expect(off).toBeTruthy();
  const [k, from, to] = off.line.split(' ');
  await page.getByTestId('hy-flow').locator(`[data-line="${off.line}"] .wk-flow__hit`).dispatchEvent('click');
  await expect.poll(async () => (await pathTypes(page)).split(' ').slice(Number(k), Number(k) + 2).join(' ')).toBe(`${from} ${to}`);
  expect(await pathTypes(page)).toBe(await spelledTypes(page));
  // the levels below the line are kept
  expect((await pathTypes(page)).split(' ').slice(0, Number(k) + 1)).toEqual(path.slice(0, Number(k) + 1));
  // a dot
  const dot = await page.getByTestId('hy-flow').locator('[data-dot^="5 "]').evaluateAll((els, now) => els.map((e) => e.getAttribute('data-dot')!).find((d) => d.split(' ')[1] !== now), (await pathTypes(page)).split(' ')[5]);
  await page.getByTestId('hy-flow').locator(`[data-dot="${dot}"]`).dispatchEvent('click');
  await expect.poll(async () => (await pathTypes(page)).split(' ')[5]).toBe(dot!.split(' ')[1]);
  expect(await pathTypes(page)).toBe(await spelledTypes(page));
});

test('the circuit cards and the not-known line add up to the placements: the 57 at 5 and 6 levels, the 516', async ({ page }) => {
  const addUp = async (placements: number): Promise<void> => {
    await expect(page.getByTestId('hy-count')).toHaveAttribute('data-placements', String(placements));
    for (const layers of ['1', '2']) {
      await page.getByTestId(`hy-layers-${layers}`).click();
      const cards = await strandCards(page).evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-placements'))));
      const unknown = num(await attr(page.getByTestId('hy-unknown'), 'data-placements'));
      // a placement that gives two circuits is on both cards, and the page says how many there are
      const overlap = page.getByTestId('hy-overlap');
      const extra = await overlap.count() ? num(await attr(overlap, 'data-extra')) : 0;
      if (extra) await expect(overlap).toContainText('give more than one circuit, counted on each');
      expect(cards.reduce((a, b) => a + b, 0) + unknown - extra).toBe(placements);
      await expect(page.getByTestId('hy-unknown')).toContainText(`${unknown.toLocaleString('en-US')} not known`);
    }
  };
  await page.goto(THE_57);
  await settled(page);
  await addUp(160);
  await page.getByTestId('hy-layers-1').click();
  await page.getByTestId('hy-height-6').click();
  await expect(page.getByTestId('hy-count')).toHaveAttribute('data-height', '6', { timeout: LONG });
  await settled(page);
  await page.getByTestId('hy-more').click();
  await expect(page.getByTestId('hy-worked')).toHaveText('results from all 2,096', { timeout: LONG });
  await addUp(2096);
  await page.goto('hierarchies.html?rule=023468&combo=120000001&level=5&tiles=516');
  await settled(page);
  await addUp(45);
});

test('each circuit card picked moves the chooser, the path and the pictures to a hierarchy that gives it', async ({ page }) => {
  for (const layers of ['1', '2']) {
    await page.goto(`${THE_57}&height=6&layers=${layers}`);
    await settled(page);
    await expect(page.getByTestId('hy-stack')).toBeVisible();
    const cards = strandCards(page);
    const n = await cards.count();
    expect(n).toBeGreaterThan(1);
    const seen = new Set<string>();
    for (let i = 0; i < n; i++) {
      const card = cards.nth(i);
      const key = await attr(card, 'data-key');
      const was = await text(page);
      await card.locator('button').click();
      await expect(card.locator('button')).toHaveAttribute('aria-pressed', 'true');
      // the hierarchy shown gives the circuit picked, and every view follows it
      await expect(page.getByTestId('hy-picked')).toHaveAttribute('data-here', 'true');
      const now = await text(page);
      expect(seen.has(now), `card ${i} shows a hierarchy of its own`).toBe(false);
      seen.add(now);
      if (i > 0) expect(now).not.toBe(was);
      expect(await pathTypes(page)).toBe(await spelledTypes(page));
      await expect(page.getByTestId('hy-glance')).toHaveAttribute('data-text', now);
      await expect(page.getByTestId('hy-left')).toHaveAttribute('data-focus', key);
      await expect(page.getByTestId('hy-left').getByTestId('hy-passing')).toHaveAttribute('data-key', key);
      await expect(page.getByTestId('hy-nested')).toBeVisible();
    }
  }
});

test('colour is off unless asked for: grey tiles, ink circuits, the picked one in the accent', async ({ page }) => {
  await page.goto(`${THE_57}&height=6&all=1`);
  await settled(page);
  await expect(page.getByTestId('hy-colour')).not.toBeChecked();
  const cardTones = (): Promise<string[]> => strandCards(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).style.getPropertyValue('--tone')));
  expect(new Set(await cardTones())).toEqual(new Set(['var(--text)']));
  await expect(page.getByTestId('hy-picture').locator('.hy-tiles:not(.is-muted)')).toHaveCount(0);
  await expect(page.getByTestId('hy-left').locator('.hy-super:not(.is-muted)')).toHaveCount(0);
  for (const fill of await page.getByTestId('hy-flow').locator('.wk-flow__dot').evaluateAll((els) => els.map((e) => e.getAttribute('fill')))) expect(fill).toBe('var(--panel-2)');
  await strandCards(page).nth(1).locator('button').click();
  expect(await cardTones()).toEqual(['var(--muted)', 'var(--accent)', ...Array((await strandCards(page).count()) - 2).fill('var(--muted)')]);
  expect(new Set((await flowLines(page)).filter((l) => l.strong).map((l) => l.tone))).toEqual(new Set(['var(--accent)']));
  // on, and kept in the address
  await page.getByTestId('hy-colour').check();
  await expect(page).toHaveURL(/colour=1/);
  for (const t of await cardTones()) expect(t).toMatch(/^hsl/);
  expect(await page.getByTestId('hy-picture').locator('.hy-tiles:not(.is-muted)').count()).toBeGreaterThan(0);
  await page.reload();
  await settled(page);
  await expect(page.getByTestId('hy-colour')).toBeChecked();
  await page.getByTestId('hy-colour').uncheck();
  await expect(page).not.toHaveURL(/colour=/);
});

test('the layers forgotten are greyed in the chooser, the path and the small picture, and follow Forget', async ({ page }) => {
  await page.goto(`${THE_57}&height=6`);
  await settled(page);
  for (const layers of [1, 2]) {
    await page.getByTestId(`hy-layers-${layers}`).click();
    for (const level of [0, 1, 2, 3]) await expect(page.getByTestId(`hy-row-${level}`)).toHaveAttribute('data-forgotten', String(level <= layers));
    const greyed = await page.getByTestId('hy-flow-path').locator('circle').evaluateAll((els) => els.map((e) => e.classList.contains('is-forgotten')));
    expect(greyed).toEqual(greyed.map((_, k) => k < layers));
    await expect(page.getByTestId('hy-glance-1')).toHaveAttribute('data-forgotten', String(layers >= 2));
    await page.getByTestId('hy-by-levels').click();
    for (const level of [1, 2, 3]) await expect(page.getByTestId(`hy-level-${level}`)).toHaveAttribute('data-forgotten', String(level <= layers));
    await page.getByTestId('hy-by-nested').click();
  }
});

test('every view of the hierarchy reaches its top level, at each height and with either Forget', async ({ page }) => {
  for (const [address, heights] of [[THE_57, [5, 6, 7]], ['hierarchies.html?rule=023468&combo=120000001&level=5&tiles=516', [5, 6]]] as const) {
    for (const height of heights) {
      await page.goto(`${address}&height=${height}`);
      await settled(page);
      await expect(page.getByTestId('hy-count')).toHaveAttribute('data-height', String(height));
      for (const layers of ['1', '2']) {
        await page.getByTestId(`hy-layers-${layers}`).click();
        expect((await text(page)).length / 2).toBe(height);
        // the nested picture, its rows, the ancestor stacks path and the chooser by level all go up to the height
        await expect(page.getByTestId('hy-nested')).toHaveAttribute('data-top', String(height));
        await expect(page.getByTestId(`hy-row-${height}`)).toBeVisible();
        expect((await pathTypes(page)).split(' ')).toHaveLength(height + 1);
        await page.getByTestId('hy-by-levels').click();
        await expect(page.getByTestId(`hy-level-${height}`)).toBeVisible();
        await expect(page.getByTestId(`hy-level-${height + 1}`)).toHaveCount(0);
        await page.getByTestId('hy-by-nested').click();
      }
    }
  }
});
