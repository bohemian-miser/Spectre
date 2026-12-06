import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * The Ancestry page, driven: circuits of several combinations at their
 * lowest height and one above, the depth slider through every value, tiles
 * hovered, pan and zoom, height and circuit changed while the worker runs,
 * reload, back, a pasted address, a phone and the dark theme. After each
 * step the tiles, the legend and the summary have to agree, and at the full
 * height every tile has one address per hierarchy. A console error, a page
 * error or a failed request fails the test it happens in.
 *
 *   E2E_BASE_URL=http://localhost:8098/Spectre/ E2E_CHROMIUM=/usr/bin/chromium npx playwright test tests/ancestry.spec.ts --workers=1
 */

const at = (combo: string, level: number, tiles: number, rest = ''): string => `ancestry.html?rule=023468&combo=${combo}&level=${level}&tiles=${tiles}${rest}`;
const THE_57 = at('140000001', 5, 57);
const LONG = 240_000;
const SHOTS = process.env.E2E_SHOTS ?? '';

test.setTimeout(900_000);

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
const shot = async (page: Page, name: string): Promise<void> => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

interface Shown { total: number; alike: number; counted: number; height: number; depth: number; min: number; median: number; max: number }

/** Waits until the worker is done; returns what the summary says. */
async function settled(page: Page): Promise<Shown> {
  await expect(page.getByTestId('an-summary')).toBeVisible({ timeout: LONG });
  await expect(page.getByTestId('an-progress')).toHaveCount(0, { timeout: LONG });
  return summary(page);
}

async function summary(page: Page): Promise<Shown> {
  const s = page.getByTestId('an-summary');
  const height = Number(await attr(page.getByTestId('an-depth'), 'max'));
  return {
    total: num(await attr(s, 'data-total')), alike: num(await attr(s, 'data-alike')), counted: num(await attr(s, 'data-counted')), height, depth: num(await attr(s, 'data-depth')),
    min: num(await attr(s, 'data-min')), median: num(await attr(s, 'data-median')), max: num(await attr(s, 'data-max')),
  };
}

const tiles = (page: Page): Locator => page.locator('.an-tile');

/** The tiles' counts and colour steps, the legend and the summary agree. */
async function agrees(page: Page): Promise<Shown> {
  const s = await summary(page);
  const got = await tiles(page).evaluateAll((els) => els.map((e) => [Number(e.getAttribute('data-count')), Number(e.getAttribute('data-step'))]));
  expect(got.length).toBeGreaterThan(0);
  const counts = got.map(([c]) => c).sort((a, b) => a - b);
  const m = counts.length >> 1;
  expect(counts[0]).toBe(s.min);
  expect(counts[counts.length - 1]).toBe(s.max);
  expect(counts.length % 2 ? counts[m] : (counts[m - 1] + counts[m]) / 2).toBe(s.median);
  // a larger count never has a lighter colour; the ends of the scale are the ends of the counts
  const sorted = [...got].sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < sorted.length; i++) expect(sorted[i][1]).toBeGreaterThanOrEqual(sorted[i - 1][1]);
  if (s.min < s.max) {
    expect(sorted[0][1]).toBe(0);
    expect(sorted[sorted.length - 1][1]).toBe(6);
    await expect(page.getByTestId('an-legend-max')).toHaveText(s.max.toLocaleString('en-US'));
  } else {
    expect(new Set(got.map(([, st]) => st)).size).toBe(1);
    await expect(page.getByTestId('an-summary')).toContainText(', flat');
  }
  await expect(page.getByTestId('an-legend-min')).toHaveText(s.min.toLocaleString('en-US'));
  await expect(page.getByTestId('an-summary')).toContainText(`depth ${s.depth}: min ${s.min.toLocaleString('en-US')}`);
  // the placements are the hierarchies over the starts that read alike
  expect(s.total % s.alike).toBe(0);
  await expect(page.getByTestId('an-placements')).toHaveText((s.total / s.alike).toLocaleString('en-US'));
  if (s.counted < s.total) await expect(page.getByTestId('an-summary')).toContainText(`sample of ${s.counted.toLocaleString('en-US')}`);
  else expect(s.counted).toBe(s.total);
  expect(new URL(page.url()).searchParams.get('depth')).toBe(String(s.depth));
  return s;
}

/** Hovers tile `t`: its count and list are shown, and the list adds up to the hierarchies counted. */
async function hover(page: Page, t: number): Promise<number> {
  const tile = tiles(page).nth(t);
  await tile.hover({ force: true });
  await expect(page.getByTestId('an-hover')).toHaveAttribute('data-tile', String(t));
  const c = num(await attr(tile, 'data-count'));
  await expect(page.getByTestId('an-hover-count')).toHaveText(c.toLocaleString('en-US'));
  const items = await page.getByTestId('an-hover-list').locator('li').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-hierarchies'))));
  const s = await summary(page);
  expect(items.reduce((a, b) => a + b, 0)).toBe(s.counted);
  if (c <= 8) expect(items).toHaveLength(c);
  return c;
}

/** The tile furthest from the middle of the circuit, and the one nearest it along the strand's order halfway round. */
async function cornerAndSide(page: Page): Promise<[number, number]> {
  const boxes = await tiles(page).evaluateAll((els) => els.map((e) => { const b = (e as SVGGraphicsElement).getBBox(); return [b.x + b.width / 2, b.y + b.height / 2]; }));
  const cx = boxes.reduce((a, b) => a + b[0], 0) / boxes.length, cy = boxes.reduce((a, b) => a + b[1], 0) / boxes.length;
  let far = 0;
  boxes.forEach((b, i) => { if (Math.hypot(b[0] - cx, b[1] - cy) > Math.hypot(boxes[far][0] - cx, boxes[far][1] - cy)) far = i; });
  return [far, boxes.length >> 1];
}

/** Moves the depth slider to `d` with the keyboard. */
async function depthTo(page: Page, d: number): Promise<void> {
  const slider = page.getByTestId('an-depth');
  await slider.focus();
  await page.keyboard.press('Home');
  for (let i = 1; i < d; i++) await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('an-depth-value')).toHaveText(String(d));
}

/** Every depth from 1 to the height in turn, checked; flat at the height with one address per hierarchy counted. Returns the min and max per depth. */
async function everyDepth(page: Page, name: string): Promise<[number, number][]> {
  const s = await settled(page);
  const out: [number, number][] = [];
  const [corner, side] = await cornerAndSide(page);
  for (let d = 1; d <= s.height; d++) {
    await depthTo(page, d);
    const now = await agrees(page);
    out.push([now.min, now.max]);
    if (d === 1 || d === s.height) { await hover(page, corner); await hover(page, side); }
  }
  const top = await agrees(page);
  expect(top.min).toBe(top.counted);
  expect(top.max).toBe(top.counted);
  await expect(page.getByTestId('an-summary')).toContainText('flat: one address per hierarchy');
  await shot(page, `${name}-top`);
  return out;
}

test('the 57: every depth at the lowest height and one up, flat at the top', async ({ page }) => {
  await page.goto(THE_57);
  expect(await settled(page)).toMatchObject({ total: 480, alike: 3, height: 5 });
  await expect(page.getByTestId('an-summary')).toContainText('160 placements × 3 start tiles, threefold: 480 hierarchies 5 levels high');
  await expect(page.getByTestId('an-height-5')).toHaveAttribute('aria-pressed', 'true');
  expect(await everyDepth(page, '57-5')).toEqual([[1, 1], [2, 2], [15, 15], [59, 59], [480, 480]]);
  await depthTo(page, 2);
  const [corner] = await cornerAndSide(page);
  await hover(page, corner);
  await shot(page, '57-5-corner-hover');
  await page.getByTestId('an-height-6').click();
  expect(await settled(page)).toMatchObject({ total: 6288, counted: 6288, height: 6, depth: 2 });
  await expect(page.getByTestId('an-summary')).toContainText('2,096 placements × 3 start tiles, threefold: 6,288 hierarchies 6 levels high');
  expect(new URL(page.url()).searchParams.get('height')).toBe('6');
  expect(await everyDepth(page, '57-6')).toEqual([[1, 1], [2, 2], [19, 19], [134, 134], [786, 786], [6288, 6288]]);
  // the site's menu links here
  await expect(page.locator('a[href$="ancestry.html"]').first()).toBeAttached();
});

for (const [level, size] of [[3, 60], [5, 303], [5, 2079]] as const) {
  test(`the ${size} of 140000001: every depth at the lowest height and one up`, async ({ page }) => {
    await page.goto(at('140000001', level, size));
    const low = await settled(page);
    await everyDepth(page, `${size}-${low.height}`);
    await page.getByTestId(`an-height-${low.height + 1}`).click();
    const up = await settled(page);
    expect(up.height).toBe(low.height + 1);
    expect(up.total).toBeGreaterThan(low.total);
    await everyDepth(page, `${size}-${up.height}`);
  });
}

test('the 447 up to level 6, the 516 of 120000001 and the 27 of 000000000', async ({ page }) => {
  await page.goto(at('140000001', 6, 447));
  expect(await settled(page)).toMatchObject({ total: 480, height: 6 });
  await everyDepth(page, '447-6');
  // eight levels high is counted over a sample, and says so
  await page.getByTestId('an-height-8').click();
  const sampled = await settled(page);
  expect(sampled).toMatchObject({ height: 8, alike: 3 });
  expect(sampled.counted).toBeLessThan(sampled.total);
  await expect(page.getByTestId('an-summary')).toContainText(`counted over a sample of ${sampled.counted.toLocaleString('en-US')} hierarchies`);
  await everyDepth(page, '447-8');
  await page.goto(at('120000001', 5, 516));
  expect(await settled(page)).toMatchObject({ total: 135, height: 5 });
  const d516 = await everyDepth(page, '516-5');
  expect(d516[2]).toEqual([6, 7]);
  await page.goto(at('000000000', 5, 27));
  expect(await settled(page)).toMatchObject({ total: 9, alike: 1, height: 2 });
  await expect(page.getByTestId('an-summary')).toContainText('9 placements 2 levels high');
  const d27 = await everyDepth(page, '27-2');
  // the corners are built in more ways than the sides
  expect(d27[0]).toEqual([1, 3]);
  await depthTo(page, 1);
  const [corner, side] = await cornerAndSide(page);
  expect(await hover(page, corner)).toBeGreaterThan(1);
  expect(await hover(page, side)).toBe(1);
  await hover(page, corner);
  await shot(page, '27-corner-hover');
});

test('a random combination', async ({ page }) => {
  await page.goto(THE_57);
  await settled(page);
  let found = 0;
  for (let i = 0; i < 6 && !found; i++) {
    await page.getByRole('button', { name: 'Random' }).click();
    await page.getByTestId('shapes-combo-level').selectOption('4');
    await page.getByTestId('shapes-combo-add').click();
    await expect(page.getByTestId('an-circuits')).toHaveAttribute('data-done', 'true', { timeout: LONG });
    found = await page.getByTestId('an-circuits').locator('.length-chip').count();
  }
  expect(found).toBeGreaterThan(0);
  const combo = await attr(page.getByTestId('an-circuits'), 'data-combo');
  await expect(page.getByTestId('an-circuits').locator('.length-chip').first()).toHaveAttribute('aria-pressed', 'true');
  expect(new URL(page.url()).searchParams.get('combo')).toBe(combo);
  await expect(page.getByTestId('an-summary').or(page.getByTestId('an-error'))).toBeVisible({ timeout: LONG });
  if (await page.getByTestId('an-error').count()) return;
  await everyDepth(page, `random-${combo}`);
});

test('pan, zoom, and a change of height or circuit while the worker runs', async ({ page }) => {
  await page.goto(`${THE_57}&depth=3`);
  await settled(page);
  const g = page.getByTestId('an-picture').locator('g').first();
  const before = await attr(g, 'transform');
  await page.getByTestId('an-picture').scrollIntoViewIfNeeded();
  const frame = (await page.getByTestId('an-picture').boundingBox())!;
  await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2);
  await page.mouse.wheel(0, -400);
  await expect.poll(() => attr(g, 'transform')).not.toBe(before);
  const zoomed = await attr(g, 'transform');
  await page.mouse.down();
  await page.mouse.move(frame.x + frame.width / 2 + 90, frame.y + frame.height / 2 + 50, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => attr(g, 'transform')).not.toBe(zoomed);
  await agrees(page);
  await shot(page, '57-zoomed');
  const panned = await attr(g, 'transform');
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(() => attr(g, 'transform')).not.toBe(panned);
  await page.getByRole('button', { name: 'Fit to view' }).click();
  await expect.poll(() => attr(g, 'transform')).toBe(before);

  // seven levels high is slow: change to six while it works
  await page.getByTestId('an-height-7').click();
  await expect(page.getByTestId('an-progress')).toBeVisible();
  await page.getByTestId('an-height-6').click();
  expect(await settled(page)).toMatchObject({ total: 6288, height: 6, depth: 3 });
  await agrees(page);
  // the 2,079 one level up, left for the 60 while it works
  await page.getByTestId('an-circuits').locator('[data-tiles="2079"]').click();
  await expect(page.getByTestId('an-progress')).toBeVisible();
  await page.getByTestId('an-circuits').locator('[data-tiles="60"]').click();
  expect(await settled(page)).toMatchObject({ total: 9, height: 3 });
  expect(new URL(page.url()).searchParams.get('tiles')).toBe('60');
  await agrees(page);
});

test('reload, back and a pasted address', async ({ page }) => {
  await page.goto(THE_57);
  await settled(page);
  await page.getByTestId('an-height-6').click();
  await settled(page);
  await depthTo(page, 4);
  await page.reload();
  expect(await settled(page)).toMatchObject({ total: 6288, height: 6, depth: 4 });
  await agrees(page);
  await page.getByTestId('an-circuits').locator('[data-tiles="60"]').click();
  expect(await settled(page)).toMatchObject({ total: 9, height: 3 });
  await page.goBack();
  expect(await settled(page)).toMatchObject({ total: 6288, height: 6, depth: 4 });
  await expect(page.getByTestId('an-circuits').locator('[data-tiles="57"]')).toHaveAttribute('aria-pressed', 'true');
  await page.goForward();
  expect(await settled(page)).toMatchObject({ total: 9, height: 3 });
  // pasted: a depth above the height is held to it
  await page.goto(at('140000001', 3, 60, '&height=4&depth=9'));
  expect(await settled(page)).toMatchObject({ total: 71, height: 4, depth: 4 });
  await agrees(page);
  expect(new URL(page.url()).searchParams.get('depth')).toBe('4');
  // nonsense falls back to the 57
  await page.goto('ancestry.html?rule=zz&tiles=-3&depth=x');
  expect(await settled(page)).toMatchObject({ total: 480, height: 5, depth: 1 });
});

test('a phone in the dark', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(at('000000000', 5, 27, '&height=3&depth=1'));
  expect(await settled(page)).toMatchObject({ total: 71, height: 3, depth: 1 });
  await agrees(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe('rgb(18, 22, 28)');
  // the lightest step on a light surface is the darkest on a dark one
  const low = tiles(page).and(page.locator('[data-step="0"]')).first();
  expect(await low.evaluate((e) => getComputedStyle(e).fill)).toBe('rgb(14, 61, 126)');
  await tiles(page).and(page.locator('[data-step="6"]')).first().tap({ force: true }).catch(async () => { await tiles(page).and(page.locator('[data-step="6"]')).first().click({ force: true }); });
  await expect(page.getByTestId('an-hover-count')).toHaveText('3');
  await shot(page, 'phone-dark');
});
