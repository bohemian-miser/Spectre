import { expect, test, type Page } from '@playwright/test';

/**
 * Proof: every animation is drawn and loops, at a desktop width and a
 * phone's. `?speed=8` runs the films' clocks eight times faster.
 */
test.use({
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const FILMS = [
  'metatiles', 'depoke', 'depoke-next', 'depoke-chain', 'corner', 'corner-graph',
  'commute-depoke-left', 'commute-depoke-right', 'commute-corner-left', 'commute-corner-right', 'repeat',
  'inside', 'across', 'vertex', 'kept',
  'catalogue', 'infinite', 'depends-closes', 'depends-never',
];

const attr = (page: Page, name: string, a: string): Promise<string | null> => page.locator(`[data-testid=pf-film][data-name="${name}"]`).getAttribute(a);

/** The commutation films' lengths before they were slowed (8.4 s and 10.8 s), each side. */
const COMMUTE_MS_BEFORE: Record<string, number> = { 'commute-depoke-left': 8400, 'commute-depoke-right': 8400, 'commute-corner-left': 10800, 'commute-corner-right': 10800 };

test('depoke draws two rows of the counts its caption gives, runs forward through its stages; commutation plays at a third of the speed', async ({ page }) => {
  test.setTimeout(600_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.install();
  await page.goto('proof.html');
  const film = page.locator('[data-testid=pf-film][data-name="depoke"]');
  await expect(film).toBeVisible({ timeout: 300_000 });
  await film.scrollIntoViewIfNeeded();
  const clip = page.locator('[data-testid=pf-clip][data-name="depoke"]');
  const facts = JSON.parse((await clip.getAttribute('data-facts'))!) as { top: number; bottom: number; label: string };
  console.log('depoke', JSON.stringify(facts));
  expect(facts.top).toBeGreaterThanOrEqual(4);
  expect(facts.bottom).toBeGreaterThanOrEqual(4);
  await expect(clip.getByTestId('pf-caption')).toContainText(`the ${facts.top} ${facts.label} sides`);
  await expect(clip.getByTestId('pf-caption')).toContainText(`the ${facts.bottom} `);

  await page.clock.pauseAt(Date.now() + 1000);
  const ms = Number(await film.getAttribute('data-ms'));
  // go to the start of a loop
  const l0 = await film.getAttribute('data-loops');
  for (let g = 0; g < 1000 && (await film.getAttribute('data-loops')) === l0; g++) await page.clock.runFor(50);
  const loop = await film.getAttribute('data-loops');
  const stages: string[] = [];
  let counted = false;
  for (let t = 0; t < ms; t += 100) {
    if ((await film.getAttribute('data-loops')) !== loop) break;
    const s = (await film.getAttribute('data-stage'))!;
    if (stages[stages.length - 1] !== s) stages.push(s);
    if (s === 'line up' && !counted) {
      // lined up: the filled hexagons are the metatiles, in a row above the edge and a row below
      const ys = await film.locator('path[data-fill]').evaluateAll((ps) => ps.map((p) => { const b = (p as SVGGraphicsElement).getBBox(); return b.y + b.height / 2; }));
      expect(ys.filter((y) => y < 0).length, 'top row').toBe(facts.top);
      expect(ys.filter((y) => y > 0).length, 'bottom row').toBe(facts.bottom);
      counted = true;
    }
    await page.clock.runFor(100);
  }
  expect(counted, 'rows counted while lined up').toBe(true);
  expect(stages).toEqual(['meet', 'line up', 'join']);

  for (const [name, before] of Object.entries(COMMUTE_MS_BEFORE)) {
    const f = page.locator(`[data-testid=pf-film][data-name="${name}"]`);
    await expect(f).toBeVisible({ timeout: 300_000 });
    expect(Number(await f.getAttribute('data-ms')), name).toBe(3 * before);
  }
  expect(errors).toEqual([]);
});

test('corner circles: every configuration the caption lists, three filled metatiles round the vertex in each', async ({ page }) => {
  test.setTimeout(600_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.clock.install();
  await page.goto('proof.html');
  const film = page.locator('[data-testid=pf-film][data-name="corner"]');
  await expect(film).toBeVisible({ timeout: 300_000 });
  await film.scrollIntoViewIfNeeded();
  const clip = page.locator('[data-testid=pf-clip][data-name="corner"]');
  const configs = (JSON.parse((await clip.getAttribute('data-facts'))!) as { configs: string[] }).configs;
  await page.clock.pauseAt(Date.now() + 1000);
  const ms = Number(await film.getAttribute('data-ms'));
  const notes = new Set<string>();
  for (let t = 0; t < ms; t += 100) {
    const note = (await film.getByTestId('pf-note').textContent())!;
    if (configs.includes(note) && (await film.locator('path[opacity]').count()) === 0) {
      // held: one configuration, its three metatiles filled
      expect(await film.locator('path[data-fill]').count(), note).toBe(3);
      notes.add(note);
    }
    await page.clock.runFor(100);
  }
  expect([...notes].sort()).toEqual([...configs].sort());
});

for (const width of [1280, 400]) {
  test(`at ${width} px every animation renders and loops: depoke, corner circles, commutation, the three closings, kept circle, infinite and depends lines`, async ({ page }) => {
    test.setTimeout(900_000);
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('proof.html?speed=8');
    await expect(page.getByRole('heading', { name: 'Proof', level: 1 })).toBeVisible();
    // every film worked out
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=pf-clip]')].every((c) => c.getAttribute('data-state') !== 'working'), null, { timeout: 600_000 });
    const states = await page.locator('[data-testid=pf-clip]').evaluateAll((cs) => cs.map((c) => `${c.getAttribute('data-name')}:${c.getAttribute('data-state')}`));
    console.log(states.join(' '));
    expect(states.filter((s) => !s.endsWith(':ready'))).toEqual([]);

    for (const name of FILMS) {
      const film = page.locator(`[data-testid=pf-film][data-name="${name}"]`);
      await film.scrollIntoViewIfNeeded();
      await expect(film).toBeVisible();
      if (name === 'metatiles') await expect(film.getByTestId('mx-canvas')).toBeVisible();
      else if (name === 'repeat') expect(await film.locator('svg').count()).toBeGreaterThan(9);
      else if (name === 'corner-graph') expect(await film.locator('.pf-cg__side').count(), 'a box per side').toBeGreaterThanOrEqual(2);
      else {
        const d = await film.locator('path').evaluateAll((ps) => ps.map((p) => p.getAttribute('d') ?? '').filter((x) => x.length > 0).length);
        expect(d, `${name} draws paths`).toBeGreaterThanOrEqual(2);
      }
      // let it draw on screen before reading where it is
      await page.waitForTimeout(400);
      const shots = Number(await attr(page, name, 'data-shots'));
      const loops0 = Number(await attr(page, name, 'data-loops'));
      const seen = new Set<string>();
      const until = Date.now() + 120_000;
      let loops = loops0;
      while (Date.now() < until) {
        seen.add((await attr(page, name, 'data-shot'))!);
        loops = Number(await attr(page, name, 'data-loops'));
        if (loops > loops0 && seen.size >= Math.min(2, shots)) break;
        await page.waitForTimeout(150);
      }
      console.log(`${name}: ${shots} shots, saw ${seen.size}, loops ${loops0} → ${loops}`);
      expect(seen.size, `${name} moves through its shots`).toBeGreaterThanOrEqual(Math.min(2, shots));
      expect(loops, `${name} loops`).toBeGreaterThan(loops0);
      await film.screenshot({ path: `out/proof-${width}-${name}.png` });
    }

    // equal both ways round
    for (const kind of ['depoke', 'corner']) await expect(page.locator(`[data-testid=pf-pair][data-kind=${kind}]`)).toHaveAttribute('data-equal', 'yes');
    // every film links to a live page
    const links = await page.getByTestId('pf-link').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    expect(links.length).toBe(FILMS.length);
    for (const l of links) expect(l).toMatch(/\/(depoke|climb|circuit|meta)\.html\?rule=\d+&combo=\d{9}/);
    // nothing wider than the page
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `out/proof-${width}.png`, fullPage: true });
    expect(errors).toEqual([]);
  });
}
