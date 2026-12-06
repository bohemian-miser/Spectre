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
  // a row per level of the stack, from the tile up
  await expect(page.getByTestId('hy-stack').locator('.hy-row')).toHaveCount(height + 1);
  const worked = num(await attr(page.getByTestId('hy-worked'), 'data-worked'));
  expect(worked).toBeLessThanOrEqual(total);
  expect(num(await attr(page.getByTestId('hy-outcomes'), 'data-worked'))).toBe(worked);
  // only circuits made are cards
  await expect(page.getByTestId('hy-outcomes').locator('[data-kind="ring"]')).toHaveCount(0);
  for (const n of await strandCards(page).evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-hierarchies'))))) expect(n).toBeLessThanOrEqual(worked);
  if (await page.getByTestId('hy-unknown').count()) expect(num(await attr(page.getByTestId('hy-unknown'), 'data-hierarchies'))).toBeLessThanOrEqual(worked);
  await placementsAgree(page);
}

/** The hierarchies on the circuit cards and the not-known block, added up, less the ones counted on two (a hierarchy whose base tile has two strands giving two things). */
async function outcomesSum(page: Page): Promise<number> {
  const cards = await strandCards(page).evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-hierarchies'))));
  let sum = cards.reduce((a, b) => a + b, 0);
  if (await page.getByTestId('hy-unknown').count()) sum += num(await attr(page.getByTestId('hy-unknown'), 'data-hierarchies'));
  if (await page.getByTestId('hy-overlap').count()) sum -= num(await attr(page.getByTestId('hy-overlap'), 'data-extra'));
  return sum;
}

/** The placements are the hierarchies over the start tiles, on the count; each hierarchy worked out gives one thing, so the cards and blocks add up to them. */

async function placementsAgree(page: Page): Promise<number> {
  const count = page.getByTestId('hy-count');
  await expect(count).toHaveAttribute('data-starts', /\d/);
  const total = num(await attr(count, 'data-total')), k = num(await attr(count, 'data-starts'));
  expect(total % k).toBe(0);
  expect(num(await attr(count, 'data-placements'))).toBe(total / k);
  await expect(count).toContainText(`${(total / k).toLocaleString('en-US')} placement`);
  await expect(count).toContainText(`found from ${k} start tile`);
  const all = num(await attr(page.getByTestId('hy-worked'), 'data-worked')) === total;
  // every hierarchy worked out is on the cards or not known, once for each thing it gives
  expect(await outcomesSum(page)).toBe(num(await attr(page.getByTestId('hy-worked'), 'data-worked')));
  if (all) expect(await outcomesSum(page)).toBe(total);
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
    ['another nested row', () => page.getByTestId('hy-row-4').click()],
    ['the strands not known', () => page.getByTestId('hy-unknown-pick').click()],
  ];
  for (const [name, step] of steps) {
    await step();
    expect(await layersShown(page), `after ${name}`).toBe('1');
    await expect(page.getByTestId('hy-layers-1'), `after ${name}`).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('hy-removed-name'), `after ${name}`).toContainText('L1 as the tile');
  }
  await page.getByTestId('hy-layers-2').click();
  expect(await layersShown(page)).toBe('2');
  await expect(page.getByTestId('hy-removed-name')).toContainText('L2 as the tile');
  // what was picked belonged to the other layer
  await expect(page.getByTestId('hy-picked')).toHaveCount(0);
  await expect(page).not.toHaveURL(/only=/);
  // two levels up nothing comes out for the 57 here, so only the steps that need no card
  for (const [name, step] of steps.slice(2, 6)) {
    await step();
    expect(await layersShown(page), `after ${name}`).toBe('2');
  }
});

/** A straight piece longer than this shows as one. */
const STRAIGHT = 6;


test('a picked card is visibly picked, is drawn on the right at tile scale, and unpicks on a second click', async ({ page }) => {
  await page.goto(`${THE_57}&height=6`);
  await settled(page);
  const cards = strandCards(page);
  const n = await cards.count();
  expect(n).toBeGreaterThan(1);
  const right = page.getByTestId('hy-shifted');
  for (let i = 0; i < n; i++) {
    const card = cards.nth(i);
    const key = await attr(card, 'data-key');
    const name = (await card.locator('.hy-card__name').textContent())!;
    await card.locator('button').click();
    await expect(card.locator('button')).toHaveAttribute('aria-pressed', 'true');
    await expect(cards.locator('button[aria-pressed="true"]')).toHaveCount(1);
    // the pick is stated, with how many hierarchies have it, and the one shown is one of them
    const bar = page.getByTestId('hy-picked');
    await expect(bar).toContainText(`${name}: ${num(await attr(card, 'data-hierarchies')).toLocaleString('en-US')} hierarchies`);
    await expect(bar).toHaveAttribute('data-here', 'true');
    await expect(page).toHaveURL(new RegExp(`only=${key}`));
    // the right is the card's circuit: as many tiles as the card says, the supertiles the 57 ran through among them
    await expect(right).toHaveAttribute('data-key', key);
    await expect(right).toHaveAttribute('data-tiles', String(num(name.split(' ')[0])));
    await expect(page.getByTestId('hy-removed-name')).toHaveText(`from L1, L1 as the tile: ${name}`);
    expect(await right.getByTestId('hy-shifted-base').count()).toBeGreaterThan(0);
    // a second click unpicks
    await card.locator('button').click();
    await expect(card.locator('button')).toHaveAttribute('aria-pressed', 'false');
    await expect(bar).toHaveCount(0);
    await expect(page).not.toHaveURL(/only=/);
  }
  // the picture pans and zooms
  const hex = right.getByTestId('hy-shifted-base').first();
  const was = (await hex.boundingBox())!;
  await page.getByTestId('hy-removed').getByRole('button', { name: /zoom in/i }).click();
  await expect.poll(async () => (await hex.boundingBox())!.width).toBeGreaterThan(was.width * 1.1);
  const frame = (await right.boundingBox())!;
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
  const numberOf = async (): Promise<number> => num(/this is number ([\d,]+)/.exec((await bar.textContent()) ?? '')![1]);
  const before = await numberOf();
  await page.getByTestId('hy-next-picked').click();
  await expect.poll(() => place(page)).not.toBe(first);
  await expect(bar).toHaveAttribute('data-here', 'true');
  expect(await numberOf()).toBe(before + 1);
  await page.getByTestId('hy-prev-picked').click();
  await expect.poll(() => place(page)).toBe(first);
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
  await expect(page.getByTestId('hy-picked')).toContainText(`leaves the top supertile: ${many.toLocaleString('en-US')} hierarchies`);
  await expect(page.getByTestId('hy-picked')).toHaveAttribute('data-here', 'true');
  await page.getByTestId('hy-unknown-pick').click();
  await expect(page.getByTestId('hy-picked')).toHaveCount(0);
});


test('the stack lists the levels from the tile up, opens a level from its row or its supertile, and takes a choice', async ({ page }) => {
  await page.goto(`${THE_57}&height=6`);
  await settled(page);
  const options = page.getByTestId('hy-options');
  // a row per level, L0 the tile's type and its slot in L1, up to L6 with no slot
  await expect(page.getByTestId('hy-stack').locator('.hy-row')).toHaveCount(7);
  expect(await spelledTypes(page)).toBe(await page.getByTestId('hy-stack').locator('.hy-row').evaluateAll((els) => els.map((e) => e.getAttribute('data-type')).reverse().join(' ')));
  await expect(page.getByTestId('hy-row-6')).toBeDisabled();
  // the open row is the lowest one kept, then any row clicked
  await expect(page.getByTestId('hy-row-1')).toHaveAttribute('aria-pressed', 'true');
  for (const row of [3, 5, 0]) {
    await page.getByTestId(`hy-row-${row}`).click();
    await expect(options).toHaveAttribute('data-level', String(row + 1));
    await expect(page.getByTestId(`hy-row-${row}`)).toHaveAttribute('aria-pressed', 'true');
    await expect(options.locator('button[aria-pressed="true"]')).toHaveCount(1);
  }
  await page.getByTestId('hy-nested').locator('.hy-nested__region[data-level="2"]').click({ force: true });
  await expect(options).toHaveAttribute('data-level', '3');
  await page.getByTestId('hy-row-1').click();
  const before = cells(await text(page));
  const other = options.locator('button[aria-pressed="false"]').first();
  const cell = await attr(other, 'data-cell');
  await other.click();
  await expect.poll(async () => cells(await text(page))[1]).toBe(cell);
  expect(cells(await text(page))[0]).toBe(before[0]);
  await expect(options.locator(`[data-cell="${cell}"]`)).toHaveAttribute('aria-pressed', 'true');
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
  await strandCards(page).first().locator('button').click();
  await page.getByTestId('hy-next-picked').click();
  const state = { text: await text(page), key: await attr(page.getByTestId('hy-picked'), 'data-key'), url: page.url() };
  expect(state.url).toMatch(/height=6.*layers=1.*only=/);

  await page.reload();
  await settled(page);
  expect(await text(page)).toBe(state.text);
  expect(await layersShown(page)).toBe('1');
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

test('the 513 with two levels dropped: both strands through the L2 tile, the 27 and a 9', async ({ page }) => {
  await page.goto('hierarchies.html?rule=023468&combo=000000000&level=4&tiles=513&layers=2');
  await settled(page);
  await countsAgree(page);
  // dropping the bottom two levels of the 513's stack: the L2 tile has two strands, the 27 and a 9, and both are shown
  await expect(strandCards(page).filter({ hasText: /^27 tiles/ })).toHaveCount(1);
  await expect(page.getByTestId('hy-removed-name')).toHaveText('from L2, L2 as the tile: 27 tiles and 9 tiles');
  await expect(page.getByTestId('hy-shifted').locator('.hy-shifted__strand')).toHaveCount(2);
  await expect(page.getByTestId('hy-overlap')).toBeVisible();
  // the 27 itself sits two levels high: its L2 tile is the top, so its strands leave it
  await page.getByTestId('hy-found').locator('[data-tiles="27"]').click();
  await settled(page);
  await expect(page.getByTestId('hy-none')).toHaveText('leaves the top supertile');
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
  // the strand into the L1 base tile by the 447's edge in decides; for most hierarchies it leaves the top
  await expect(page.getByTestId('hy-unknown')).toBeVisible();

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
  await page.getByTestId('hy-row-3').click();
  expect(await wide()).toBeLessThanOrEqual(0);
  await page.getByTestId('hy-layers-2').click();
  expect(await wide()).toBeLessThanOrEqual(0);
  // dark: the page is darker than its text
  const lum = (rgb: string): number => { const [r, g, b] = rgb.match(/[\d.]+/g)!.map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const colours = await page.evaluate(() => { const s = getComputedStyle(document.body); return [s.backgroundColor, s.color]; });
  expect(lum(colours[0])).toBeLessThan(lum(colours[1]));
  await countsAgree(page);
});

test('a long strand is drawn curved through its tiles on the right, and on the cards', async ({ page }) => {
  await page.goto(`${THE_57}&height=7`);
  await settled(page);
  const card = strandCards(page).filter({ hasText: /^14,679 tiles/ });
  await card.locator('button').click();
  const right = page.getByTestId('hy-shifted');
  await expect(right).toHaveAttribute('data-key', /^14679\./);
  await expect(right).toHaveAttribute('data-tiles', '14679');
  expect(await right.locator('.hy-shifted__strand').getAttribute('d')).toContain('C');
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
    // folded away, and only the path until every stack is asked for
    await expect(page.getByTestId('hy-flow')).toBeVisible();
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
  await page.goto(`${THE_57}&height=6&all=1`);
  await settled(page);
  /** Takes another place for the first row from `from` up that has one. */
  const stepRow = (from: number) => async (): Promise<void> => {
    const height = (await text(page)).length / 2;
    for (let row = from; row < height; row++) {
      await page.getByTestId(`hy-row-${row}`).click();
      const other = page.getByTestId('hy-options').locator('button[aria-pressed="false"]');
      if (await other.count()) { await other.first().click(); return; }
    }
    throw new Error('no level has a choice');
  };
  for (const step of [() => page.getByTestId('hy-next-all').click(), stepRow(1), stepRow(3), stepRow(5), () => page.getByTestId('hy-any-all').click()]) {
    const was = await text(page);
    await step();
    await expect.poll(() => text(page)).not.toBe(was);
    expect(await pathTypes(page)).toBe(await spelledTypes(page));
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

test('the circuit cards and the blocks beside them add up to the hierarchies: the 57 at 5 and 6 levels, the 516', async ({ page }) => {
  const addUp = async (hierarchies: number): Promise<void> => {
    await expect(page.getByTestId('hy-count')).toHaveAttribute('data-total', String(hierarchies));
    for (const layers of ['1', '2']) {
      await page.getByTestId(`hy-layers-${layers}`).click();
      // each placement gives one thing, so they add up exactly
      expect(await outcomesSum(page)).toBe(hierarchies);
      if (await page.getByTestId('hy-unknown').count()) await expect(page.getByTestId('hy-unknown')).toContainText(`${num(await attr(page.getByTestId('hy-unknown'), 'data-hierarchies')).toLocaleString('en-US')} hierarchies`);
    }
  };
  await page.goto(THE_57);
  await settled(page);
  await addUp(480);
  await page.getByTestId('hy-layers-1').click();
  await page.getByTestId('hy-height-6').click();
  await expect(page.getByTestId('hy-count')).toHaveAttribute('data-height', '6', { timeout: LONG });
  await settled(page);
  await page.getByTestId('hy-more').click();
  await expect(page.getByTestId('hy-worked')).toHaveText('results from all 2,096', { timeout: LONG });
  await addUp(6288);
  await page.goto('hierarchies.html?rule=023468&combo=120000001&level=5&tiles=516');
  await settled(page);
  await addUp(135);
});

test('each circuit card picked moves the chooser, the path and the pictures to a hierarchy that gives it', async ({ page }) => {
  for (const layers of ['1']) {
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
      const views = async (): Promise<string[]> => [await page.getByTestId('hy-picture').innerHTML(), await page.getByTestId('hy-stack').innerHTML(), await page.getByTestId('hy-removed').innerHTML()];
      const before = await views();
      await card.locator('button').click();
      await expect(card.locator('button')).toHaveAttribute('aria-pressed', 'true');
      // the hierarchy shown gives the circuit picked, and every view follows it
      await expect(page.getByTestId('hy-picked')).toHaveAttribute('data-here', 'true');
      const now = await text(page);
      expect(seen.has(now), `card ${i} shows a hierarchy of its own`).toBe(false);
      seen.add(now);
      if (i > 0) expect(now).not.toBe(was);
      expect(await pathTypes(page)).toBe(await spelledTypes(page));
      await expect(page.getByTestId('hy-shifted')).toHaveAttribute('data-key', key);
      await expect(page.getByTestId('hy-shifted')).toHaveAttribute('data-tiles', String(num((await card.locator('.hy-card__name').textContent())!.split(' ')[0])));
      // the fewest rows change, and those are the ones highlighted
      if (now !== was) {
        const differ = (await page.getByTestId('hy-stack').locator('.hy-row').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))).filter(Boolean);
        const lit = await page.getByTestId('hy-stack').locator('.hy-row[data-changed="true"]').count();
        expect(lit, `rows lit after card ${i}`).toBeGreaterThan(0);
        expect(lit).toBeLessThan(differ.length);
        for (let k = 0; 2 * k < now.length; k++) {
          const row = (t: string): string => (k ? t[2 * k - 2] : '') + t[2 * k + 1];
          await expect(page.getByTestId(`hy-row-${k}`)).toHaveAttribute('data-changed', String(row(now) !== row(was)));
        }
      }
      // left, middle and right all change together
      if (now !== was) {
        const after = await views();
        for (const [j, side] of ['left', 'middle', 'right'].entries()) expect(after[j], `${side} after card ${i}`).not.toBe(before[j]);
      }
    }
  }
});

test('circuits in their colours everywhere; tile-type colours only when asked for, kept in the address', async ({ page }) => {
  await page.goto(`${THE_57}&height=6&all=1`);
  await settled(page);
  const cardTones = (): Promise<string[]> => strandCards(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).style.getPropertyValue('--tone')));
  for (const t of await cardTones()) expect(t).toMatch(/^hsl/);
  // a circuit picked: its stacks strong in its card's colour, and the right drawn in it
  await strandCards(page).nth(1).locator('button').click();
  const own = (await cardTones())[1];
  expect(new Set((await flowLines(page)).filter((l) => l.strong).map((l) => l.tone))).toEqual(new Set([own]));
  expect(await page.getByTestId('hy-shifted').evaluate((e) => (e as HTMLElement).style.getPropertyValue('--tone'))).toBe(own);
  // no tile backgrounds in the pictures, only faint outlines of the supertiles left
  await expect(page.getByTestId('hy-picture').locator('.hy-tiles')).toHaveCount(0);
  await expect(page.getByTestId('hy-shifted').locator('.hy-base, .hy-shifted__tiles')).toHaveCount(0);
  await expect(page.getByTestId('hy-picture-supertiles')).toHaveClass(/hy-faint/);
  // tile types grey until asked for
  await expect(page.getByTestId('hy-colour')).not.toBeChecked();
  for (const fill of await page.getByTestId('hy-flow').locator('.wk-flow__dot').evaluateAll((els) => els.map((e) => e.getAttribute('fill')))) expect(fill).toBe('var(--panel-2)');
  await expect(page.getByTestId('hy-stack').locator('.hy-row__dot')).toHaveCount(0);
  await page.getByTestId('hy-colour').check();
  await expect(page).toHaveURL(/colour=1/);
  for (const fill of await page.getByTestId('hy-flow').locator('.wk-flow__dot').evaluateAll((els) => els.map((e) => e.getAttribute('fill')))) expect(fill).not.toBe('var(--panel-2)');
  await expect(page.getByTestId('hy-stack').locator('.hy-row__dot')).toHaveCount(7);
  await page.reload();
  await settled(page);
  await expect(page.getByTestId('hy-colour')).toBeChecked();
  await page.getByTestId('hy-colour').uncheck();
  await expect(page).not.toHaveURL(/colour=/);
});

test('forgetting greys the bottom of the stack: the tile, then L1 too, and the next type up is the tile', async ({ page }) => {
  await page.goto(`${THE_57}&height=6`);
  await settled(page);
  for (const layers of [1, 2]) {
    await page.getByTestId(`hy-layers-${layers}`).click();
    for (const row of [0, 1, 2, 3]) await expect(page.getByTestId(`hy-row-${row}`)).toHaveAttribute('data-forgotten', String(row < layers));
    await expect(page.getByTestId(`hy-row-${layers}`)).toHaveClass(/is-base/);
    // the type of the first row kept is the tile on the right
    await expect(page.getByTestId('hy-removed-name')).toContainText(`L${layers} as the tile`);
    // two small maps: the full stack with L0 as the tile, the shifted one with L1 or L2 as the tile, the same row lit in both
    await expect(page.getByTestId('hy-nested').locator('.is-tile')).toHaveAttribute('data-level', '0');
    await expect(page.getByTestId('hy-nested-shifted')).toHaveAttribute('data-from', String(layers));
    await expect(page.getByTestId('hy-nested-shifted').locator('.is-tile')).toHaveAttribute('data-level', String(layers));
    await expect(page.getByTestId('hy-nested-shifted').locator('.hy-nested__region')).toHaveCount(7 - layers);
    const lit = await page.getByTestId('hy-nested').locator('.is-open').getAttribute('data-level');
    await expect(page.getByTestId('hy-nested-shifted').locator('.is-open')).toHaveAttribute('data-level', lit!);
    await expect(page.getByTestId('hy-nested').locator('.is-forgotten')).toHaveCount(layers);
    const greyed = await page.getByTestId('hy-flow-path').locator('circle').evaluateAll((els) => els.map((e) => e.classList.contains('is-forgotten')));
    expect(greyed).toEqual(greyed.map((_, k) => k < layers));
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
        // the nested picture, its rows and the ancestor stacks path all go up to the height
        await expect(page.getByTestId('hy-nested')).toHaveAttribute('data-top', String(height));
        await expect(page.getByTestId('hy-nested-shifted')).toHaveAttribute('data-top', String(height));
        await expect(page.getByTestId(`hy-row-${height}`)).toBeVisible();
        await expect(page.getByTestId(`hy-row-${height + 1}`)).toHaveCount(0);
        expect((await pathTypes(page)).split(' ')).toHaveLength(height + 1);
      }
    }
  }
});

test('forgetting shifts the stack down and follows every strand through the new base tile', async ({ page }) => {
  // forget 1: the L1 Phi is the tile; forget 2: the L2 type is
  for (const [h, one, two, reach] of [['755600670417', '303 tiles', '60 tiles', 5], ['755600071711', '2,079 tiles', '303 tiles', 6]] as const) {
    await page.goto(`${THE_57}&height=6&h=${h}`);
    await settled(page);
    await expect(page.getByTestId('hy-removed-name')).toHaveText(`from L1, L1 as the tile: ${one}`);
    await expect(page.getByTestId('hy-shifted')).toHaveAttribute('data-tiles', String(num(one.split(' ')[0])));
    await expect(page.getByTestId('hy-base-note')).toContainText(`through the L1 Phi: ${one}`);
    // the level the circuit spreads up to is marked, its supertiles drawn, and the rows all hierarchies share are marked
    await expect(page.getByTestId(`hy-row-${reach}`)).toHaveAttribute('data-reach', 'true');
    await expect(page.getByTestId('hy-shifted-level')).toHaveCount(3);
    await expect(page.getByTestId('hy-row-0')).toHaveAttribute('data-fixed', 'true');
    await page.getByTestId('hy-layers-2').click();
    await expect(page.getByTestId('hy-removed-name')).toHaveText(`from L2, L2 as the tile: ${two}`);
  }
  // here both strands through the Phi leave the top: not known, though the 2,079 runs through two of the supertiles left
  await page.goto(`${THE_57}&height=6&h=755600170107`);
  await settled(page);
  await expect(page.getByTestId('hy-shifted')).toHaveCount(0);
  await expect(page.getByTestId('hy-none')).toHaveText('leaves the top supertile');
  await expect(page.getByTestId('hy-base-note')).toHaveAttribute('data-results', 'open open');
});

test('what is not known is a block among the cards, as large as one', async ({ page }) => {
  await page.goto(`${THE_57}&height=6`);
  await settled(page);
  const unknown = page.getByTestId('hy-unknown');
  await expect(page.getByTestId('hy-strands').getByTestId('hy-unknown')).toBeVisible();
  const card = (await strandCards(page).first().boundingBox())!, box = (await unknown.boundingBox())!;
  expect(box.height).toBeGreaterThan(card.height * 0.6);
  const size = async (sel: string, l: typeof unknown): Promise<string> => l.locator(sel).first().evaluate((e) => getComputedStyle(e).fontSize);
  expect(await size('.hy-card__n b', unknown)).toBe(await size('.hy-card__n b', strandCards(page).first()));
});
