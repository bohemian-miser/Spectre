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
  // each hierarchy worked out leaves one ring, so the ring cards add up to the hierarchies worked out
  const worked = num(await attr(page.getByTestId('hy-worked'), 'data-worked'));
  expect(worked).toBeLessThanOrEqual(total);
  expect(num(await attr(page.getByTestId('hy-outcomes'), 'data-worked'))).toBe(worked);
  const rings = await page.getByTestId('hy-rings').getByTestId('hy-card').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-hierarchies'))));
  expect(rings.reduce((a, b) => a + b, 0)).toBe(worked);
  for (const n of await strandCards(page).evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-hierarchies'))))) expect(n).toBeLessThanOrEqual(worked);
  if (await page.getByTestId('hy-unknown').count()) expect(num(await attr(page.getByTestId('hy-unknown'), 'data-hierarchies'))).toBeLessThanOrEqual(worked);
}

test('the 57: the counts on screen agree, and nothing that leaves the top is listed as a result', async ({ page }) => {
  await page.goto(THE_57);
  expect(await settled(page)).toBe(480);
  await expect(page.getByTestId('hy-count')).toHaveText('480 hierarchies 5 levels high');
  await expect(page.getByTestId('hy-worked')).toHaveText('results from all 480');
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
  await page.getByTestId('hy-combo').locator('summary').click();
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
  await expect(page.getByTestId('hy-picker')).not.toContainText('ends');
  await expect(page.getByTestId('hy-worked')).toHaveText('results from 3,000 of 6,288');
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
  await expect(page.getByTestId('hy-worked')).toHaveText('results from all 6,288', { timeout: LONG });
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
    ['level 3 of the picker', () => page.getByLabel('Level 3: next').click()],
    ['the nested chooser', () => page.getByTestId('hy-by-nested').click()],
    ['a nested row', () => page.getByTestId('hy-row-2').click()],
    ['a nested option', () => page.getByTestId('hy-options').locator('button[aria-pressed="false"]').first().click()],
    ['the chooser by level', () => page.getByTestId('hy-by-levels').click()],
    ['the strands not known', () => page.getByTestId('hy-unknown-pick').click()],
  ];
  for (const [name, step] of steps) {
    await step();
    expect(await layersShown(page), `after ${name}`).toBe('1');
    await expect(page.getByTestId('hy-layers-1'), `after ${name}`).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('hy-seen-up'), `after ${name}`).toHaveText('level-1 supertiles');
  }
  await page.getByTestId('hy-layers-2').click();
  expect(await layersShown(page)).toBe('2');
  await expect(page.getByTestId('hy-seen-up')).toHaveText('level-2 supertiles');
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
  return page.getByTestId('hy-view').evaluate((svg) => {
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
    await expect(bar).toContainText(`${name}: ${(await attr(card, 'data-hierarchies')).replace(/\B(?=(\d{3})+$)/g, ',')} hierarchies`);
    await expect(bar).toHaveAttribute('data-here', 'true');
    await expect(page).toHaveURL(new RegExp(`only=${key}`));
    // the picture turns to the supertiles, and the strand is drawn whole, at a size that can be read, with the supertiles passed through
    const left = page.getByTestId('hy-view');
    await expect(left).toHaveAttribute('data-pick', key);
    await expect(left).toHaveAttribute('data-level', '1');
    const strand = left.locator('.hy-strong');
    await expect(strand).toHaveCount(1);
    await expect(strand).toHaveAttribute('data-key', key);
    await expect(async () => {
      const frame = (await left.boundingBox())!;
      const box = (await strand.boundingBox())!;
      expect(inside(box, frame)).toBe(true);
      expect(Math.max(box.width / frame.width, box.height / frame.height)).toBeGreaterThan(0.5);
      expect(inside((await left.getByTestId('hy-through-shade').boundingBox())!, frame)).toBe(true);
    }).toPass({ timeout: 10_000 });
    expect(await longestStraight(page)).toBeLessThan(STRAIGHT);
    // a second click unpicks
    await card.locator('button').click();
    await expect(card.locator('button')).toHaveAttribute('aria-pressed', 'false');
    await expect(bar).toHaveCount(0);
    await expect(left).toHaveAttribute('data-pick', '');
    await expect(left.locator('.hy-strong')).toHaveCount(0);
    await expect(page).not.toHaveURL(/only=/);
  }
  // the picture pans and zooms
  const left = page.getByTestId('hy-view');
  const hex = left.getByTestId('hy-through-shade');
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
  await expect(page.getByTestId('hy-picked')).toContainText(`leaves the top supertile: ${many} hierarchies`);
  await expect(page.getByTestId('hy-picked')).toHaveAttribute('data-here', 'true');
  await expect(page.getByTestId('hy-view')).toHaveAttribute('data-pick', 'open');
  await page.getByTestId('hy-unknown-pick').click();
  await expect(page.getByTestId('hy-picked')).toHaveCount(0);
});

test('the level picker keeps the levels below, and the levels above where a hierarchy still has them', async ({ page }) => {
  await page.goto(`${THE_57}&height=6`);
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
  await page.getByTestId('hy-by-nested').click();
  const state = { text: await text(page), key: await attr(page.getByTestId('hy-picked'), 'data-key'), url: page.url() };
  expect(state.url).toMatch(/height=6.*layers=2.*by=nested.*only=/);

  await page.reload();
  await settled(page);
  expect(await text(page)).toBe(state.text);
  expect(await layersShown(page)).toBe('2');
  await expect(page.getByTestId('hy-stack')).toBeVisible();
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

test('where harmonics are exact, the ring left is itself the circuit two levels up', async ({ page }) => {
  await page.goto('hierarchies.html?rule=023468&combo=000000000&level=4&tiles=513&layers=2');
  await settled(page);
  await countsAgree(page);
  const ring = page.getByTestId('hy-rings').getByTestId('hy-card');
  await expect(ring).toHaveCount(1);
  await expect(ring).toContainText('passes through 24 supertiles, 27 steps');
  await expect(page.getByTestId('hy-through').locator('.is-ring')).toContainText('passes through 24 supertiles, 27 steps');
  await expect(ring).toContainText('itself a circuit');
  await expect(strandCards(page).filter({ hasText: /^27 tiles/ })).toHaveCount(1);
  // the 27 itself fits in one level-2 supertile
  await page.getByTestId('hy-found').locator('[data-tiles="27"]').click();
  await settled(page);
  await expect(page.getByTestId('hy-rings').getByTestId('hy-card')).toContainText('inside one supertile');
  await page.getByTestId('hy-seen-up').click();
  await expect(page.getByTestId('hy-none')).toHaveText('inside one supertile');
  // drawn as tiles instead
  await expect(page.getByTestId('hy-view')).toHaveAttribute('data-level', '0');
  await countsAgree(page);
});

test('other circuits: the 60, the 447 with the walk stopped and started again, the 516 of 120000001', async ({ page }) => {
  await page.goto('hierarchies.html?rule=023468&combo=140000001&level=3&tiles=60');
  expect(await settled(page)).toBe(9);
  await countsAgree(page);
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
  const left = page.getByTestId('hy-view');
  const long = left.locator('[data-testid="hy-passing"][data-key^="14679."]');
  const tile = async (): Promise<number> => Number(await left.getAttribute('data-scale')) * Number(await left.getAttribute('data-tile'));
  // picked: the whole of it, with tiles too small for a curve to show
  await page.getByTestId('hy-through').locator('[data-key^="14679."]').click();
  await expect(left).toHaveAttribute('data-pick', /^14679\./);
  await expect(long).toHaveCount(1);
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

/** The X-ray outlines of a picture, by level, as boxes relative to the picture. */
async function outlines(page: Page, view: string): Promise<Record<string, number[]>> {
  return page.getByTestId(view).evaluate((svg) => {
    const o = svg.getBoundingClientRect();
    return Object.fromEntries([...svg.querySelectorAll('[data-testid="hy-xray"]')].map((p) => {
      const b = p.getBoundingClientRect();
      return [p.getAttribute('data-level')!, [b.x - o.x, b.y - o.y, b.width, b.height].map(Math.round)];
    }));
  });
}

/** The faint strands of a picture, key to colour; the strong ones' keys; the strand cards' colours. */
async function strands(page: Page, view = 'hy-view'): Promise<{ faint: Record<string, string>; strong: string[]; cards: string[] }> {
  return page.evaluate((id) => {
    const v = document.querySelector(`[data-testid="${id}"]`)!;
    return {
      faint: Object.fromEntries([...v.querySelectorAll('.hy-faint')].map((p) => [p.getAttribute('data-key')!, p.getAttribute('data-tone')!])),
      strong: [...v.querySelectorAll('.hy-strong')].map((p) => p.getAttribute('data-key')!),
      cards: [...document.querySelectorAll('[data-testid="hy-strands"] [data-testid="hy-card"]')].map((c) => c.getAttribute('data-tone')!),
    };
  }, view);
}

for (const layout of ['a', 'b', 'c'] as const) {
  test(`layout ${layout}: the circuit on top, an outline per level, the same hierarchy after a switch and a reload`, async ({ page }) => {
    await page.goto(`${THE_57}&height=6&layout=${layout}`);
    await settled(page);
    await expect(page.getByTestId('hierarchies-page')).toHaveAttribute('data-layout', layout);
    await expect(page.getByTestId(`hy-layout-${layout}`)).toBeVisible();
    // the circuit shown on top is the one chosen
    const chip = await page.getByTestId('hy-found').locator('[aria-pressed="true"]').textContent();
    await expect(page.getByTestId('hy-circuit')).toHaveText(`${chip} tiles · 023468 · 140000001`);
    await expect(page.getByTestId('hy-head-picture')).toBeVisible();
    const view = layout === 'b' ? 'hy-view-after' : 'hy-view';
    await expect(page.getByTestId(view).getByTestId('hy-xray')).toHaveCount(6);
    // the circuit itself is drawn strong, and only it
    expect((await strands(page, view)).strong).toHaveLength(1);
    // a level changed, then another layout: the same hierarchy, height and layers
    await page.getByLabel('Level 3: next').click();
    const t = await text(page);
    await page.getByTestId('hy-layers-2').click();
    for (const other of ['a', 'b', 'c'].filter((l) => l !== layout)) {
      await page.getByTestId(`hy-layout-${other}-pick`).click();
      await expect(page.getByTestId('hierarchies-page')).toHaveAttribute('data-layout', other);
      expect(await text(page)).toBe(t);
      expect(await layersShown(page)).toBe('2');
      await expect(page.getByTestId('hy-count')).toHaveAttribute('data-height', '6');
      await expect(page).toHaveURL(new RegExp(`layout=${other}`));
    }
    await page.getByTestId(`hy-layout-${layout}-pick`).click();
    await page.reload();
    await settled(page);
    await expect(page.getByTestId('hierarchies-page')).toHaveAttribute('data-layout', layout);
    expect(await text(page)).toBe(t);
    // remembered without the address saying
    await page.goto(THE_57);
    await settled(page);
    await expect(page.getByTestId('hierarchies-page')).toHaveAttribute('data-layout', layout);
  });
}

test('half and half: the circuit stays put while levels change, and the level stepped or hovered is lit', async ({ page }) => {
  await page.goto(`${THE_57}&height=6&layout=a`);
  await settled(page);
  const circuit = page.getByTestId('hy-view').getByTestId('hy-circuit-strand');
  /** The circuit's place in the picture (clicking a control may scroll the page). */
  const where = async (): Promise<{ x: number; y: number }> => { const a = (await circuit.boundingBox())!, v = (await page.getByTestId('hy-view').boundingBox())!; return { x: a.x - v.x, y: a.y - v.y }; };
  const at = await where();
  for (const level of [2, 3, 5]) {
    const before = await text(page);
    await page.getByLabel(`Level ${level}: next`).click();
    await expect.poll(() => text(page)).not.toBe(before);
    const now = await where();
    expect(Math.abs(now.x - at.x) + Math.abs(now.y - at.y)).toBeLessThan(2);
    await expect(page.getByTestId('hy-view').locator('.hy-xray.is-lit')).toHaveAttribute('data-level', String(level));
    // the levels below the one changed are where they were
    await expect(page.getByTestId('hy-view').getByTestId('hy-xray')).toHaveCount(6);
  }
  await page.getByTestId('hy-level-4').hover();
  await expect(page.getByTestId('hy-view').locator('.hy-xray.is-lit')).toHaveAttribute('data-level', '4');
  await expect(page.getByTestId('hy-level-4')).toHaveClass(/is-lit/);
});

test('before and after: a level changed moves in the picture, the levels above it kept stay where they were, the pictures pan together', async ({ page }) => {
  await page.goto(`${THE_57}&height=6&layout=b`);
  await settled(page);
  for (const level of [3, 2]) {
    await page.getByLabel(`Level ${level}: next`).click();
    await expect(page.getByTestId('hy-layout-b')).toHaveAttribute('data-changed', String(level));
    const was = await attr(page.getByTestId('hy-before'), 'data-text');
    const now = await text(page);
    expect(was).not.toBe(now);
    expect(was.slice(0, 2 * (level - 1))).toBe(now.slice(0, 2 * (level - 1)));
    await expect(page).toHaveURL(new RegExp(`was=${was}`));
    const [b, a] = [await outlines(page, 'hy-view-before'), await outlines(page, 'hy-view-after')];
    // every level above the change that both keep, with the same levels above it, is drawn in one place in both
    for (let l = level + 1; l <= 6; l++) if (was.slice(2 * (l - 1)) === now.slice(2 * (l - 1))) expect(a[l], `level ${l}`).toEqual(b[l]);
    // the level changed is marked in both, and differs
    for (const v of ['hy-view-before', 'hy-view-after']) await expect(page.getByTestId(v).locator('.hy-xray.is-marked')).toHaveAttribute('data-level', String(level));
    const ds = await page.locator(`[data-testid^="hy-view-"] [data-testid="hy-xray"][data-level="${level}"]`).evaluateAll((els) => els.map((e) => e.getAttribute('d')));
    expect(ds[0]).not.toBe(ds[1]);
  }
  // what differs between the two is marked under them
  for (const chip of await page.locator('.hy-chip[data-diff="true"]').all()) await expect(chip).toContainText(/only (before|after)/);
  // panning one pans the other
  const before = page.getByTestId('hy-view-before');
  await before.scrollIntoViewIfNeeded();
  const a0 = await outlines(page, 'hy-view-after');
  const box = (await before.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 + 30, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await outlines(page, 'hy-view-after'))['6'][0]).toBeCloseTo(a0['6'][0] - 60, -1);
  // in turn: one picture, flipped between the two
  await page.getByTestId('hy-flip').click();
  await expect(page.getByTestId('hy-after')).toBeVisible();
  await expect(page.getByTestId('hy-before')).toHaveCount(0);
  await page.getByTestId('hy-flip-before').click();
  await expect(page.getByTestId('hy-before')).toBeVisible();
  await expect(page.getByTestId('hy-after')).toHaveCount(0);
  await page.getByTestId('hy-side').click();
  await expect(page.getByTestId('hy-before')).toBeVisible();
  await expect(page.getByTestId('hy-after')).toBeVisible();
});

test('level by level: a row per level with its supertile and what forgetting up to it leaves', async ({ page }) => {
  await page.goto(`${THE_57}&height=6&layout=c`);
  await settled(page);
  await expect(page.getByTestId('hy-level-rows').locator('li')).toHaveCount(6);
  for (let l = 1; l <= 6; l++) {
    await expect(page.getByTestId(`hy-levelpic-${l}`)).toBeVisible();
    await expect(page.getByTestId(`hy-rowc-${l}-left`)).toContainText(/passes through|inside one supertile/);
  }
  const before = await text(page);
  await page.getByLabel('Level 4: next').click();
  await expect.poll(() => text(page)).not.toBe(before);
  expect((await text(page)).slice(0, 6)).toBe(before.slice(0, 6));
  // a result of forgetting two levels, picked from its row, is drawn strong among the supertiles two levels up
  const chip = page.getByTestId('hy-rowc-2-left').locator('button.hy-chip').first();
  const key = await attr(chip, 'data-key');
  await chip.click();
  expect(await layersShown(page)).toBe('2');
  await expect(page.getByTestId('hy-view')).toHaveAttribute('data-level', '2');
  await expect.poll(async () => (await strands(page)).strong).toEqual([key]);
});

test('the faint strands are coloured by circuit: the colours stay put and the strong one moves as the cards are picked', async ({ page }) => {
  await page.goto(`${THE_57}&height=6&layers=2&layout=a`);
  await settled(page);
  const cards = strandCards(page);
  const n = await cards.count();
  expect(n).toBeGreaterThan(1);
  let last: Record<string, string> | null = null, lastText = '';
  for (let i = 0; i < n; i++) {
    const card = cards.nth(i);
    const key = await attr(card, 'data-key');
    await card.locator('button').click();
    await expect(page.getByTestId('hy-view')).toHaveAttribute('data-pick', key);
    await expect(page.getByTestId('hy-view')).toHaveAttribute('data-level', '2');
    const s = await strands(page);
    // exactly that circuit is strong, in its card's colour
    expect(s.strong).toEqual([key]);
    await expect(page.getByTestId('hy-view').locator('.hy-strong')).toHaveAttribute('data-tone', await attr(card, 'data-tone'));
    // every faint strand is in one of the cards' colours, or grey
    expect(Object.keys(s.faint).length).toBeGreaterThan(0);
    for (const [k, tone] of Object.entries(s.faint)) expect([...s.cards, 'var(--muted)'], `faint ${k}`).toContain(tone);
    // in the same hierarchy, picking another card changes no faint colour
    const t = await text(page);
    if (last && t === lastText) expect(s.faint).toEqual(last);
    last = s.faint; lastText = t;
  }
  // the tiles: the circuit strong, and the strands round it coloured by the circuit they close into
  await page.getByTestId('hy-seen-tiles').click();
  await expect(page.getByTestId('hy-view')).toHaveAttribute('data-level', '0');
  const s = await strands(page);
  expect(s.strong.length).toBeGreaterThanOrEqual(1);
  expect(new Set(Object.values(s.faint).filter((t) => t !== 'var(--muted)')).size).toBe(Object.values(s.faint).filter((t) => t !== 'var(--muted)').length);
});
