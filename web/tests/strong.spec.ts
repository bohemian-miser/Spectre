import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Strong harmonics: the address opens a circuit, the combination picker and
 * the circuit thumbnails both change what is analysed, hovering a matrix row
 * lights its tiles, and a circuit of 128 · 000000000 passes with the sum
 * matching the walk. The metatile grid sits below the picker and follows
 * it: each metatile draws one line per strand crossing its supertile's
 * border, hovering one opens the supertile in a large view that zooms and
 * pans, and its edges carry their index and the picker's edge number. The
 * infinite tiling picks a circuit of 110000001 and the open line of
 * 128 · 010100000, and their lines are tested. Every base level is tested at once: 128 · 011100000
 * fails at tile level and passes from L1, and hovering a metatile line picks
 * out its strand in the large view.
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
  // every base level tested: the 57 fails at L0 and L1 and passes from L2, which opens
  await expect(page.getByTestId('sh-summary')).toHaveText('Strong harmonic from level 2: every line lifts at L2, L3, L4');
  await expect(page.getByTestId('sh-levels')).toHaveAttribute('data-shown', '2');
  await expect(verdict).toHaveAttribute('data-strong', 'yes');
  await expect(page.getByTestId('sh-k-0')).toHaveAttribute('data-strong', 'no');
  await expect(page.getByTestId('sh-k-1')).toHaveAttribute('data-strong', 'no');
  // tile-lines at L0: 17 rows, each labelled with an icon
  await page.getByTestId('sh-k-0').click();
  await expect(page).toHaveURL(/n=0/);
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

  // another circuit thumbnail changes the drawing, the counts and the address, and goes back to its first passing level
  const before = await page.getByTestId('sh-v-0').textContent();
  await page.locator('.sh-cchip[data-tiles="219"]').click();
  await expect(verdict).toHaveAttribute('data-tiles', '219');
  await expect(page.getByTestId('sh-levels')).toHaveAttribute('data-shown', '3');
  await expect(page).not.toHaveURL(/n=/);
  await page.getByTestId('sh-k-0').click();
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

  // the L1 chip: a bigger matrix, and the address keeps the level
  await page.getByTestId('sh-k-0').click();
  await expect(page.getByTestId('sh-levels')).toHaveAttribute('data-shown', '0');
  const tileLines = Number(await matrix.getAttribute('data-lines'));
  await page.getByTestId('sh-k-1').click();
  await expect(page.getByTestId('sh-levels')).toHaveAttribute('data-shown', '1');
  await expect(page).toHaveURL(/n=1/);
  expect(Number(await matrix.getAttribute('data-lines'))).toBeGreaterThan(tileLines);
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

/** Every metatile's level, lines, border crossings and strand pairs, and how many of its lines are drawn. */
async function metatiles(page: Page): Promise<{ id: string; lines: number; crossings: number; drawn: number; pairs: string }[]> {
  return page.evaluate(() => [...document.querySelectorAll<SVGSVGElement>('svg.metatile')].map((e) => ({
    id: `${e.dataset.type}${e.dataset.level}`,
    lines: Number(e.dataset.lines),
    crossings: Number(e.dataset.crossings),
    drawn: e.querySelectorAll('.metatile__line').length,
    pairs: e.dataset.pairs ?? '',
  })));
}

/** Hover a metatile, and wait for the large view to show its supertile. */
async function hoverMeta(page: Page, T: string, k: number): Promise<void> {
  await page.getByTestId(`mtg-${T}-${k}`).hover();
  const big = page.getByTestId('mtg-big');
  await expect(big).toHaveAttribute('data-type', T);
  await expect(big).toHaveAttribute('data-level', String(k));
}

test('the metatile grid follows the picker, and a hovered metatile opens its supertile to zoom and pan', async ({ page }) => {
  test.setTimeout(LONG * 4);
  const errors = watchErrors(page);
  await page.goto('strong.html');
  await expect(page.getByTestId('sh-verdict')).toHaveAttribute('data-tiles', '57', { timeout: LONG });
  // the grid comes straight after the circuit picker, above the circuit and the matrix
  const order = await page.evaluate(() => {
    const at = (id: string) => document.querySelector(`[data-testid="${id}"]`)!;
    const after = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    return after(at('sh-circuits'), at('mtg')) && after(at('mtg'), at('sh-verdict')) && after(at('mtg'), at('sh-matrix'));
  });
  expect(order).toBe(true);
  const grid = page.getByTestId('mtg');
  await expect(grid).toHaveAttribute('data-combo', '023468.110000001');
  // nine rows, and at levels 1 to 3 one line per two border crossings
  const before = await metatiles(page);
  expect(before).toHaveLength(27);
  for (const m of before) { expect(m.drawn).toBe(m.lines); expect(2 * m.lines).toBe(m.crossings); }
  expect(before.filter((m) => m.id.endsWith('3')).every((m) => m.lines > 30)).toBe(true);
  // the circuit's strands are thick
  expect(await page.locator('.metatile__line.is-bold').count()).toBeGreaterThan(0);

  // each edge's number is the one in the picker's circle by that edge
  for (const T of ['Delta', 'Gamma']) {
    const picker = await page.locator(`.combo-tile[data-tile="${T}"] .combo-tile-num`).allTextContents();
    for (const id of [`mtg-tile-${T}`, `mtg-meta-${T}-1`, `mtg-meta-${T}-3`]) {
      const nums = await Promise.all([0, 1, 2, 3, 4, 5].map((j) => page.getByTestId(`${id}-num-${j}`).getAttribute('data-number')));
      expect(nums).toEqual(picker);
    }
  }
  expect(await page.getByTestId('mtg-meta-Delta-1-num-0').getAttribute('data-number')).toBe('3');

  // hovering a metatile shows its supertile with the same strands; another metatile changes it; leaving hides it
  await hoverMeta(page, 'Delta', 1);
  await expect(page.getByTestId('mtg-big')).toHaveAttribute('data-strands', String(before.find((m) => m.id === 'Delta1')!.lines));
  await hoverMeta(page, 'Gamma', 2);
  await hoverMeta(page, 'Sigma', 3);
  await expect(page.getByTestId('mtg-big')).toHaveAttribute('data-strands', String(before.find((m) => m.id === 'Sigma3')!.lines));
  await page.mouse.move(2, 300);
  await expect(page.getByTestId('mtg-big')).toHaveCount(0);

  // the mouse can move from the metatile into the view, and there zoom, pan and use the buttons
  await hoverMeta(page, 'Theta', 3);
  const cell = (await page.getByTestId('mtg-Theta-3').boundingBox())!;
  const view = (await page.getByTestId('mtg-zoom').boundingBox())!;
  const from = { x: cell.x + cell.width / 2, y: cell.y + cell.height / 2 }, to = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.waitForTimeout(400);
  await expect(page.getByTestId('mtg-big')).toHaveAttribute('data-type', 'Theta');
  const zoom = page.getByTestId('mtg-zoom');
  await expect(zoom).toHaveAttribute('data-zoom', '1.000');
  await page.mouse.wheel(0, -400);
  await expect(zoom).not.toHaveAttribute('data-zoom', '1.000');
  const z = Number(await zoom.getAttribute('data-zoom'));
  expect(z).toBeGreaterThan(1.5);
  const x0 = Number(await zoom.getAttribute('data-x'));
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + 40, { steps: 6 });
  await page.mouse.up();
  expect(Number(await zoom.getAttribute('data-x'))).toBeCloseTo(x0 + 60, 0);
  await page.getByTestId('mtg-zoom-in').click();
  expect(Number(await zoom.getAttribute('data-zoom'))).toBeCloseTo(z * 1.5, 2);
  await page.getByTestId('mtg-zoom-fit').click();
  await expect(zoom).toHaveAttribute('data-zoom', '1.000');
  await expect(page.getByTestId('mtg-big')).toHaveCount(1);

  // an edge hovered in the view lights the metatile's side, and the other way round
  const at = await page.getByTestId('mtg-big-edge-2').locator('.stp-medge__line').evaluate((p: SVGPathElement) => {
    const q = p.getPointAtLength(p.getTotalLength() / 2), m = p.getScreenCTM()!;
    return { x: m.a * q.x + m.c * q.y + m.e, y: m.b * q.x + m.d * q.y + m.f };
  });
  await page.mouse.move(at.x, at.y);
  await expect(page.getByTestId('mtg-meta-Theta-3')).toHaveAttribute('data-edge', '2');
  await page.mouse.move(2, 300);
  await expect(page.getByTestId('mtg-big')).toHaveCount(0);
  await page.getByTestId('mtg-Delta-2').hover();
  await page.getByTestId('mtg-meta-Delta-2-side-4').locator('.metatile-side__hit').hover();
  await expect(page.getByTestId('mtg-big-pic')).toHaveAttribute('data-edge', '4');
  await page.mouse.move(2, 300);

  // three other combinations: the strands change, the count rule holds, and the big view follows
  let last = before;
  for (const name of ['Theta: next pairing', 'Delta: next pairing', 'Gamma: next pairing']) {
    const combo = await grid.getAttribute('data-combo');
    await page.getByRole('button', { name }).click();
    await page.getByTestId('shapes-combo-add').click();
    await expect(grid).not.toHaveAttribute('data-combo', combo ?? '', { timeout: LONG });
    const now = await metatiles(page);
    for (const m of now) { expect(m.drawn).toBe(m.lines); expect(2 * m.lines).toBe(m.crossings); }
    expect(now.filter((m, i) => m.pairs !== last[i].pairs).length).toBeGreaterThan(0);
    last = now;
    await hoverMeta(page, 'Phi', 3);
    await expect(page.getByTestId('mtg-big')).toHaveAttribute('data-strands', String(now.find((m) => m.id === 'Phi3')!.lines));
    await page.mouse.move(2, 300);
    await expect(page.getByTestId('mtg-big')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

/** Tap points spiralling out from the picker's centre until the page's strand note satisfies `done`. */
async function tapUntil(page: Page, done: (closed: string | null) => boolean): Promise<void> {
  const view = page.getByTestId('sh-picker').locator('.map-viewport');
  const box = (await view.boundingBox())!;
  const note = page.getByTestId('sh-strand-note');
  for (let i = 0; i < 60; i++) {
    const r = 6 * i, a = i * 2.4;
    const x = box.width / 2 + r * Math.cos(a), y = box.height / 2 + r * Math.sin(a);
    if (y < 44 || y > box.height - 4 || x < 4 || x > box.width - 4) continue;
    await view.click({ position: { x, y } });
    await page.waitForTimeout(400);
    if ((await note.count()) && done(await note.getAttribute('data-closed'))) return;
  }
  throw new Error('no tap picked such a strand');
}

/** Points of the picker's canvas drawn in a strong colour (closed circuits; open strands are drawn white), with that colour. */
async function colouredPoints(page: Page): Promise<{ x: number; y: number; rgb: number[] }[]> {
  const view = page.getByTestId('sh-picker').locator('.map-viewport');
  const png = (await view.screenshot()).toString('base64');
  return page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(img.width, img.height);
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    const out: { x: number; y: number; rgb: number[] }[] = [];
    for (let y = 50; y < img.height - 10; y += 7) for (let x = 10; x < img.width - 10; x += 7) {
      const i = 4 * (y * img.width + x), rgb = [d[i], d[i + 1], d[i + 2]];
      if (Math.max(...rgb) - Math.min(...rgb) > 140) out.push({ x, y, rgb });
    }
    return out;
  }, png);
}

test('the infinite tiling picks a circuit of 110000001 and the open line of 128 · 010100000', async ({ page }) => {
  test.setTimeout(LONG * 5);
  const errors = watchErrors(page);
  const picker = page.getByTestId('sh-picker');
  const note = page.getByTestId('sh-strand-note');
  const verdict = page.getByTestId('sh-verdict');

  // a closed strand: the Strong page tests its circuit, drawn in the colour the tiling gives it
  await page.goto('strong.html');
  await expect(verdict).toHaveAttribute('data-tiles', '57', { timeout: LONG });
  await page.getByTestId('sh-pick-tiling').click();
  await expect(picker).toHaveAttribute('data-mode', /webgl|canvas2d/, { timeout: LONG });
  await page.getByTestId('tools-follow').uncheck();
  // it opens on the widest view whose circuits are all found and coloured; zoom in on one and tap it
  await expect(picker).not.toHaveAttribute('data-found', '0', { timeout: LONG });
  const points = await colouredPoints(page);
  expect(points.length).toBeGreaterThan(20);
  const box0 = (await picker.locator('.map-viewport').boundingBox())!;
  let hit: { rgb: number[] } | null = null;
  for (const p of points.filter((_, i) => i % Math.ceil(points.length / 12) === 0)) {
    await page.mouse.move(box0.x + p.x, box0.y + p.y);
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -300);
    await page.waitForTimeout(300);
    await page.mouse.click(box0.x + p.x, box0.y + p.y);
    await page.waitForTimeout(600);
    if ((await note.count()) && (await note.getAttribute('data-closed')) === 'yes') { hit = p; break; }
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 300);
    await page.waitForTimeout(300);
  }
  expect(hit).not.toBeNull();
  // following, the walk runs round the circuit and closes
  await page.getByTestId('tools-follow').check();
  await expect(picker).toHaveAttribute('data-trace', 'closed', { timeout: LONG });
  const tiles = await note.getAttribute('data-tiles');
  await expect(picker).toHaveAttribute('data-steps', tiles!);
  await expect(verdict).toHaveAttribute('data-tiles', tiles!);
  await expect(verdict).toHaveAttribute('data-open', 'no');
  await expect(page.locator('.sh-cchip.is-active')).toHaveAttribute('data-tiles', tiles!);
  await expect(page.getByTestId('mtg')).toHaveAttribute('data-used', 'yes');
  expect(await page.locator('.metatile__halo').count()).toBeGreaterThan(0);
  const swatch = await page.locator('.sh-swatch').evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await page.locator('.metatile__halo').first().evaluate((e) => getComputedStyle(e).stroke)).toBe(swatch);
  // the circuit tapped was drawn in the tiling in that colour
  const [r, g, b] = swatch.match(/\d+/g)!.map(Number);
  expect(Math.max(Math.abs(r - hit!.rgb[0]), Math.abs(g - hit!.rgb[1]), Math.abs(b - hit!.rgb[2]))).toBeLessThan(60);
  await expect(page).toHaveURL(/strand=(\d\.)*\de\d/);

  // 128 · 010100000: zoom out far past a level-4 patch and back, pan, and pick its open line
  await page.goto('strong.html?rule=128&combo=010100000&level=5');
  await expect(page.getByTestId('sh-circuits')).toHaveAttribute('data-count', '0', { timeout: LONG });
  await page.getByTestId('sh-pick-tiling').click();
  await expect(picker).toHaveAttribute('data-mode', /webgl|canvas2d/, { timeout: LONG });
  await expect(picker).toHaveAttribute('data-scale', /\d/);
  const view = picker.locator('.map-viewport');
  const box = (await view.boundingBox())!;
  const scale = async () => Number(await picker.getAttribute('data-scale'));
  const start = await scale();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 30; i++) await page.mouse.wheel(0, 400);
  await expect.poll(scale).toBeLessThan(start / 200);
  for (let i = 0; i < 30; i++) await page.mouse.wheel(0, -400);
  await expect.poll(scale).toBeGreaterThan(start / 2);
  const cx = await picker.getAttribute('data-cx');
  await page.mouse.move(box.x + 200, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 140, { steps: 8 });
  await page.mouse.up();
  await expect(picker).not.toHaveAttribute('data-cx', cx!);

  await tapUntil(page, (c) => c === 'no');
  await expect(note).toContainText(/^Open strand: first [\d,]+ tiles walked, does not close by level 5\.$/);
  await expect(verdict).toHaveAttribute('data-open', 'yes');
  expect(Number(await verdict.getAttribute('data-tiles'))).toBe(Number(await note.getAttribute('data-tiles')));
  await expect(page.getByTestId('sh-verdict-line')).toContainText('of the stretch');
  expect(await page.locator('.metatile__line.is-bold').count()).toBeGreaterThan(0);
  expect(await page.locator('.metatile__halo').count()).toBe(0);
  // follow carries the camera along the line with no input; off, the camera stays
  const at = await picker.getAttribute('data-cx');
  await expect.poll(async () => picker.getAttribute('data-cx'), { timeout: LONG }).not.toBe(at);
  await page.getByTestId('tools-follow').uncheck();
  await page.waitForTimeout(500);
  const still = await picker.getAttribute('data-cx');
  await page.waitForTimeout(1500);
  await expect(picker).toHaveAttribute('data-cx', still!);

  // the address names the strand, and opens it again
  const url = page.url();
  await page.reload();
  await expect(note).toHaveAttribute('data-closed', 'no', { timeout: LONG });
  expect(page.url()).toBe(url);
  await page.getByTestId('sh-pick-tiling').click();
  await expect(picker).toBeVisible();
  await page.getByTestId('sh-picker-close').click();
  await expect(picker).toHaveCount(0);
  expect(errors).toEqual([]);
});

/** Move the mouse onto the middle of an SVG path (a curve's bounding box centre can miss it). */
async function hoverPath(page: Page, path: Locator): Promise<void> {
  const at = await path.evaluate((p: SVGPathElement) => {
    const q = p.getPointAtLength(p.getTotalLength() / 2), m = p.getScreenCTM()!;
    return { x: m.a * q.x + m.c * q.y + m.e, y: m.b * q.x + m.d * q.y + m.f };
  });
  await page.mouse.move(at.x, at.y);
}

test('128 · 011100000: strong from L1, and a metatile line lights its one-tile strand', async ({ page }) => {
  test.setTimeout(LONG * 3);
  const errors = watchErrors(page);
  await page.goto('strong.html?rule=128&combo=011100000&level=5&tiles=2958');
  const levels = page.getByTestId('sh-levels');
  await expect(levels).toHaveAttribute('data-first-pass', '1', { timeout: LONG });
  await expect(page.getByTestId('sh-summary')).toHaveText(/^Strong harmonic from level 1: every line lifts at L1, L2/);
  await expect(page.getByTestId('sh-k-0')).toHaveAttribute('data-strong', 'no');
  await expect(page.getByTestId('sh-k-2')).toHaveAttribute('data-strong', 'yes');
  await expect(page.getByTestId('sh-k-2')).toHaveAttribute('data-same', '9');
  // the detail opens at the first passing level
  await expect(levels).toHaveAttribute('data-shown', '1');
  const verdict = page.getByTestId('sh-verdict');
  await expect(verdict).toHaveAttribute('data-tiles', '2958');
  await expect(verdict).toHaveAttribute('data-strong', 'yes');
  await expect(page.getByTestId('sh-circuit')).toHaveAttribute('data-failing-tiles', '0');
  // tile level on a click: it fails, red tiles
  await page.getByTestId('sh-k-0').click();
  await expect(verdict).toHaveAttribute('data-strong', 'no');
  expect(Number(await page.getByTestId('sh-circuit').getAttribute('data-failing-tiles'))).toBeGreaterThan(0);

  // the 3 -> 4 line of the Lambda L3 metatile: a strand of one tile, ringed
  await hoverMeta(page, 'Lambda', 3);
  await hoverPath(page, page.getByTestId('mtg-meta-Lambda-3-hit-3.0-4.0'));
  const big = page.getByTestId('mtg-big');
  await expect(big).toHaveAttribute('data-line', '3.0-4.0');
  await expect(big).toHaveAttribute('data-line-tiles', '1');
  await expect(page.getByTestId('mtg-big-pic-hot')).toHaveAttribute('data-tiles', '1');
  const mark = page.getByTestId('mtg-big-pic-mark');
  await expect(mark).toHaveCount(1);
  await expect(mark).toHaveAttribute('data-path', '2.2.2');
  await expect(mark).toHaveAttribute('data-type', 'Xi');
  const r = (await mark.boundingBox())!;
  expect(r.width).toBeGreaterThan(10);
  // every other strand is faded
  const faded = await page.locator('[data-testid="mtg-big-pic"] .stp__strand.is-faded').count();
  expect(faded).toBeGreaterThan(Number(await big.getAttribute('data-strands')) - 2);
  // L1 and L2 lines light their strands too
  for (const k of [1, 2]) {
    await page.mouse.move(2, 300);
    await expect(big).toHaveCount(0);
    await hoverMeta(page, 'Gamma', k);
    await hoverPath(page, page.getByTestId(`mtg-meta-Gamma-${k}`).locator('.metatile__hit').first());
    await expect(big).not.toHaveAttribute('data-line', '');
    expect(Number(await big.getAttribute('data-line-tiles'))).toBeGreaterThan(0);
    await expect(page.getByTestId('mtg-big-pic-hot')).toHaveCount(1);
  }
  expect(errors).toEqual([]);
});
