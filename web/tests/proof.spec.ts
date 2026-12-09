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
  'metatiles', 'depoke', 'corner',
  'commute-depoke-left', 'commute-depoke-right', 'commute-corner-left', 'commute-corner-right', 'repeat',
  'inside', 'across', 'vertex', 'kept', 'corner-loop',
  'catalogue', 'infinite', 'depends-closes', 'depends-never',
];

const attr = (page: Page, name: string, a: string): Promise<string | null> => page.locator(`[data-testid=pf-film][data-name="${name}"]`).getAttribute(a);

for (const width of [1280, 400]) {
  test(`at ${width} px every animation renders and loops: depoke, corner circles, commutation, the three closings, kept circle, corner-loop, infinite and depends lines`, async ({ page }) => {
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
