import { expect, test, type Page } from '@playwright/test';

/**
 * Strong harmonics: the address opens a circuit, the combination picker and
 * the circuit thumbnails both change what is analysed, hovering a matrix row
 * lights its tiles, hovering a tile edge lights the same edge two levels up,
 * and a circuit of 128 · 000000000 passes with the sum matching the walk.
 * The edge view sits below the picker and follows it: the hexagons over the
 * level-1 and level-2 supertiles draw one line per strand crossing the border.
 */
const LONG = 60000;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !m.location().url.endsWith('favicon.ico')) errors.push(m.text()); });
  return errors;
}

test('the default circuit, its tile-line matrix, and the pickers', async ({ page }) => {
  test.setTimeout(LONG * 3);
  const errors = watchErrors(page);
  await page.goto('strong.html');
  const verdict = page.getByTestId('sh-verdict');
  await expect(verdict).toHaveAttribute('data-tiles', '57', { timeout: LONG });
  await expect(page).toHaveURL(/rule=023468&combo=110000001&level=5&tiles=57/);
  // tile-lines by default: 17 rows, each labelled with an icon
  const matrix = page.getByTestId('sh-matrix');
  await expect(matrix).toHaveAttribute('data-lines', '17');
  await expect(matrix.locator('tbody .sh-mm__row .sh-icon')).toHaveCount(17);
  await expect(matrix.locator('thead .sh-icon')).toHaveCount(17);
  await expect(verdict).toHaveAttribute('data-strong', 'no');
  expect(Number(await page.getByTestId('sh-circuit').getAttribute('data-failing-tiles'))).toBeGreaterThan(0);
  await expect(page.locator('tr[data-bad="yes"]').first()).toBeVisible();

  // hovering a used row lights its tiles and says why it fails
  await page.getByTestId('sh-row-0').hover();
  await expect(page.getByTestId('sh-circuit')).toHaveAttribute('data-hover-tiles', '3');
  await expect(page.getByTestId('sh-hover')).toContainText('comes out on edge');

  // hovering a tile edge lights the same edge one and two levels up
  await page.getByTestId('sh-edge-0').hover();
  await expect(page.getByTestId('sh-tile1')).toHaveAttribute('data-edge', '0');
  expect(Number(await page.getByTestId('sh-tile2').getAttribute('data-pieces'))).toBeGreaterThan(Number(await page.getByTestId('sh-tile1').getAttribute('data-pieces')));
  await expect(page.getByTestId('sh-matched')).toHaveCount(1);

  // another circuit thumbnail changes the drawing, the counts and the address
  const before = await page.getByTestId('sh-v-0').textContent();
  await page.locator('.sh-cchip[data-tiles="219"]').click();
  await expect(verdict).toHaveAttribute('data-tiles', '219');
  await expect(page.getByTestId('sh-circuit')).toHaveAttribute('data-tiles', '219');
  await expect(page).toHaveURL(/tiles=219/);
  expect(await page.getByTestId('sh-v-0').textContent()).not.toBe(before);

  // the combination picker changes the circuits offered and everything below
  await page.getByRole('button', { name: 'Theta: next pairing' }).click();
  await page.getByTestId('shapes-combo-add').click();
  const circuits = page.getByTestId('sh-circuits');
  await expect(circuits).not.toHaveAttribute('data-combo', '110000001', { timeout: LONG });
  const combo = await circuits.getAttribute('data-combo');
  await expect(page).toHaveURL(new RegExp(`combo=${combo}`));
  const first = await page.locator('.sh-cchip.is-active').getAttribute('data-tiles');
  await expect(verdict).toHaveAttribute('data-tiles', first ?? '');

  // level-1 pieces: a bigger matrix
  await page.getByTestId('sh-n-1').click();
  expect(Number(await matrix.getAttribute('data-lines'))).toBeGreaterThan(17);
  expect(errors).toEqual([]);
});

test('a passing circuit of 128 · 000000000 opened from the address', async ({ page }) => {
  test.setTimeout(LONG * 2);
  const errors = watchErrors(page);
  await page.goto('strong.html?rule=128&combo=000000000&level=5&tiles=149');
  const verdict = page.getByTestId('sh-verdict');
  await expect(verdict).toHaveAttribute('data-tiles', '149', { timeout: LONG });
  await expect(verdict).toHaveAttribute('data-strong', 'yes');
  await expect(page.getByTestId('sh-circuit')).toHaveAttribute('data-failing-tiles', '0');
  await expect(page.getByTestId('sh-up')).toHaveAttribute('data-mismatches', '0');
  await expect(page.getByTestId('sh-compare')).toContainText('matches the strand walked');
  expect(errors).toEqual([]);
});

test('a failing circuit of 140000001 opened from the address', async ({ page }) => {
  test.setTimeout(LONG * 2);
  await page.goto('strong.html?rule=023468&combo=140000001&level=5&tiles=303');
  const verdict = page.getByTestId('sh-verdict');
  await expect(verdict).toHaveAttribute('data-tiles', '303', { timeout: LONG });
  await expect(verdict).toHaveAttribute('data-strong', 'no');
  await expect(page.getByTestId('sh-verdict-line')).toContainText('12 of 17');
  expect(Number(await page.getByTestId('sh-circuit').getAttribute('data-failing-tiles'))).toBeGreaterThan(0);
});

/** The hexagon's lines, and the border crossings of the level-k supertile they stand for. */
async function hexCounts(page: Page, k: number): Promise<{ lines: number; crossings: number; drawn: number; pairs: string }> {
  const hex = page.getByTestId(`sh-hex${k}`);
  return {
    lines: Number(await hex.getAttribute('data-lines')),
    crossings: Number(await hex.getAttribute('data-crossings')),
    drawn: await page.getByTestId(`sh-hex${k}-line`).count(),
    pairs: (await hex.getAttribute('data-pairs')) ?? '',
  };
}

test('the edge view follows the picker, and its hexagons answer a hover', async ({ page }) => {
  test.setTimeout(LONG * 3);
  const errors = watchErrors(page);
  await page.goto('strong.html');
  await expect(page.getByTestId('sh-verdict')).toHaveAttribute('data-tiles', '57', { timeout: LONG });
  // the edge view comes after the circuit picker
  const order = await page.evaluate(() => {
    const a = document.querySelector('[data-testid="sh-circuits"]')!, b = document.querySelector('[data-testid="sh-edge-view"]')!;
    return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
  });
  expect(order).toBeTruthy();
  const view = page.getByTestId('sh-edge-view');
  await expect(view).toHaveAttribute('data-combo', '110000001');
  const before = await hexCounts(page, 2);
  expect(before.drawn).toBe(before.lines);
  expect(2 * before.lines).toBe(before.crossings);
  expect(Number(await page.getByTestId('sh-tile2').getAttribute('data-strands'))).toBeGreaterThanOrEqual(before.lines);

  // hovering a side lights the same edge in the pictures, and hovering an edge lights the side
  await page.getByTestId('sh-hex1-side-3').hover();
  await expect(page.getByTestId('sh-tile2')).toHaveAttribute('data-edge', '3');
  await expect(page.getByTestId('sh-hex2')).toHaveAttribute('data-edge', '3');
  // a supertile edge zigzags, so hover the middle of its line rather than the middle of its box
  await page.getByTestId('sh-tile2').scrollIntoViewIfNeeded();
  const at = await page.getByTestId('sh-medge2-4').locator('.stp-medge__line').evaluate((p: SVGPathElement) => {
    const q = p.getPointAtLength(p.getTotalLength() / 2), m = p.getScreenCTM()!;
    return { x: m.a * q.x + m.c * q.y + m.e, y: m.b * q.x + m.d * q.y + m.f };
  });
  await page.mouse.move(at.x, at.y);
  await expect(page.getByTestId('sh-hex1')).toHaveAttribute('data-edge', '4');
  await expect(page.getByTestId('sh-hex1-side-4')).toHaveClass(/is-on/);

  // another combination redraws the strands
  await page.getByRole('button', { name: 'Theta: next pairing' }).click();
  await page.getByTestId('shapes-combo-add').click();
  await expect(view).not.toHaveAttribute('data-combo', '110000001', { timeout: LONG });
  const after = await hexCounts(page, 2);
  expect(after.drawn).toBe(after.lines);
  expect(2 * after.lines).toBe(after.crossings);
  expect(after.pairs).not.toBe(before.pairs);
  expect(errors).toEqual([]);
});
