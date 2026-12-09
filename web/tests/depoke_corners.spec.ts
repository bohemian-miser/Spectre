import { expect, test, type Page } from '@playwright/test';
import { HEX_TYPES } from '../src/core';
import { depokeSteps, depokedState } from '../src/lib/hierarchy/depoke';
import { depokedCircuits } from '../src/lib/hierarchy/tileCount';
import { sameBorder } from '../src/pages/period/period';
import { looseEnds } from './looseEnds';
import { LONG, WHEEL, settled } from './thresholdCheck';

/**
 * Meta (depoke), Corner circles removed: the stepper's steps, the focus
 * panel, the board's levels and a tapped circuit's tiles are the library's
 * with `{ corners: 'circles' }`; the toggle is in the address; and every
 * other control still works with it on. At desktop and phone widths.
 */
test.use({
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const RULE = [0, 2, 3, 4, 6, 8], COMBO = '110000001', QUERY = `rule=023468&combo=${COMBO}`;
const C = { corners: 'circles' } as const;
const WIDTHS = [1280, 400];

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
  return errors;
}

const noSideways = async (page: Page, width: number): Promise<void> => {
  if (width <= 400) expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
};

const head = (page: Page, level: number) => page.locator(`[data-testid="dp-head"][data-level="${level}"]`);

/** The library's corner removals of a level: by type, by step. */
const library = (level: number) => Object.fromEntries(HEX_TYPES.map((T) => [T, depokeSteps(RULE, COMBO, level, T, C)])) as Record<(typeof HEX_TYPES)[number], ReturnType<typeof depokeSteps>>;

const cellAttr = (page: Page, level: number, attr: string): Promise<Record<string, number>> => page.evaluate(([l, a]) => {
  const out: Record<string, number> = {};
  for (const c of document.querySelectorAll(`[data-testid="lg-cell"][data-level="${l}"]`)) out[c.getAttribute('data-type')!] = Number(c.getAttribute(a));
  return out;
}, [String(level), attr]);

interface Hook {
  level: number; t: number; corners: boolean;
  cached: { level: number; type: string; perEdge: number[] }[];
  sample(n: number, kind?: string): { at: [number, number, number, number]; to: [number, number, number, number]; open?: boolean }[];
  toCanvas(x: number, y: number): { x: number; y: number } | null;
}

for (const width of WIDTHS) {
  test.describe(`width ${width}`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('the toggle, the stepper at a corner step and the focus panel', async ({ page }) => {
      test.setTimeout(LONG * 3);
      const errors = watchErrors(page);
      await page.goto(`depoke.html?${QUERY}`);
      const button = page.getByTestId('dp-corners');
      await expect(head(page, 2)).toHaveCount(1, { timeout: LONG });
      await expect(button).toBeEnabled();
      await expect(button).toHaveAttribute('aria-pressed', 'false');
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await expect(page).toHaveURL(/corners=1/);
      const lib = library(2), steps = lib.Delta.length;
      await expect(head(page, 2)).toHaveAttribute('data-steps', String(steps), { timeout: LONG });
      await noSideways(page, width);

      // step to the first corner step
      const iter = page.getByTestId('dp-iter');
      let k = 0;
      while ((await iter.getAttribute('data-kind')) !== 'corner') {
        expect(k).toBeLessThan(steps);
        await page.getByTestId('dp-next').click();
        k++;
        await expect(iter).toHaveAttribute('data-iter', String(k));
      }
      // the iterations take every level's pokes off first: level 2's own step is its first corner step
      await expect(head(page, 2)).toHaveAttribute('data-kind', 'corner');
      const j = Number(await head(page, 2).getAttribute('data-at'));
      expect(lib.Delta[j].corners).toBeDefined();
      expect(lib.Delta[j - 1].corners).toBeUndefined();
      const want = HEX_TYPES.map((T) => lib[T][j].corners!.length);
      await expect(head(page, 2)).toHaveAttribute('data-corners', String(want.reduce((a, b) => a + b, 0)));
      await expect(head(page, 2)).toHaveAttribute('data-pairs', '0');
      // the morph ends, then the cells mark the arcs: one lit line for each
      await expect.poll(() => cellAttr(page, 2, 'data-lit'), { timeout: LONG }).toEqual(Object.fromEntries(HEX_TYPES.map((T, i) => [T, want[i]])));
      await expect(page.locator('[data-testid="lg-cell"][data-level="2"] .dp-corner__arc').first()).toBeVisible();
      await noSideways(page, width);
      await page.getByTestId('dp-grid').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `out/corners-stepper-${width}.png` });

      // the focus panel on a type that has corner arcs
      const T = HEX_TYPES.find((x, i) => want[i] > 0)!;
      await page.locator(`[data-testid="lg-cell"][data-type="${T}"][data-level="2"]`).click();
      const removals = lib[T][j].corners!;
      await expect(page.getByTestId('dp-pair')).toHaveAttribute('data-of', String(removals.length));
      await expect(page.getByTestId('dp-pair-kind')).toHaveAttribute('data-kind', 'corner');
      for (let i = 0; i < removals.length; i++) {
        await expect(page.getByTestId('dp-pair')).toHaveAttribute('data-index', String(i));
        await expect(page.getByTestId('dp-pair-kind')).toHaveText(`Corner ${removals[i].corner}: its arc and the arcs of the two supertiles round the vertex close a circle.`);
        await expect(page.getByTestId('dp-case')).toHaveCount(removals[i].cases.length);
        await expect(page.getByTestId('dp-case-tile')).toHaveCount(2 * removals[i].cases.length);
        if (i + 1 < removals.length) await page.getByTestId('dp-pair-next').click();
      }
      await page.getByTestId('dp-focus').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `out/corners-focus-${width}.png` });
      await noSideways(page, width);
      await page.getByTestId('dp-focus-close').click();

      // to the end: the lines of each type are the library's
      await page.getByTestId('dp-stable').click();
      await expect(iter).toHaveAttribute('data-stable', 'yes', { timeout: LONG });
      const stable = depokedState(RULE, COMBO, 2, C);
      await expect.poll(() => cellAttr(page, 2, 'data-lines'), { timeout: LONG }).toEqual(Object.fromEntries(HEX_TYPES.map((x) => [x, stable[x].mate.length / 2])));
      expect(errors).toEqual([]);
    });

    test('with the toggle on from the address: reload, off, Raw', async ({ page }) => {
      test.setTimeout(LONG * 3);
      const errors = watchErrors(page);
      await page.goto(`depoke.html?${QUERY}&corners=1`);
      const button = page.getByTestId('dp-corners');
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await expect(head(page, 3)).toHaveCount(1, { timeout: LONG });
      await page.getByTestId('dp-stable').click();
      const crossings = (level: number, o: object): number => HEX_TYPES.reduce((n, T) => n + depokedState(RULE, COMBO, level, o)[T].mate.length, 0);
      await expect(head(page, 3)).toHaveAttribute('data-crossings', String(crossings(3, C)), { timeout: LONG });
      expect(crossings(3, C)).toBe(52);
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', 'false');
      await expect(page).not.toHaveURL(/corners=1/);
      // the grid was stable, so it stays stable with the toggle off
      await expect(head(page, 3)).toHaveCount(1, { timeout: LONG });
      await expect(page.getByTestId('dp-iter')).toHaveAttribute('data-stable', 'yes', { timeout: LONG });
      await expect(head(page, 3)).toHaveAttribute('data-crossings', String(crossings(3, {})), { timeout: LONG });
      expect(crossings(3, {})).toBe(128);
      // Raw: the button cannot be used
      await page.getByTestId('dp-view-raw').click();
      await expect(page.getByTestId('dp-view-raw')).toHaveAttribute('aria-pressed', 'true', { timeout: LONG });
      await expect(button).toBeDisabled();
      // on again from the address
      await page.goto(`depoke.html?${QUERY}&corners=1`);
      await expect(page.getByTestId('dp-corners')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('dp-corners')).toBeEnabled();
      await noSideways(page, width);
      expect(errors).toEqual([]);
    });

    test('the board: every whole level has the library\'s crossings, and a tapped circuit its tiles', async ({ page }) => {
      test.setTimeout(LONG * 8);
      const errors = watchErrors(page);
      await page.goto(`depoke.html?${QUERY}&corners=1`);
      await page.addStyleTag({ content: '[data-testid=mx-host]:not(:fullscreen) { height: 420px !important; min-height: 0 !important; }' });
      await page.getByTestId('mx-canvas').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await settled(page);
      const lib: string[] = [];
      for (let level = 1; level <= 7; level++) {
        for (let k = 0; k < 2; k++) await page.getByTestId('mx-out').click();
        await page.waitForFunction((l) => { const h = (window as never as { __metaExplorer: Hook }).__metaExplorer; return h.level + h.t >= l - 1e-6; }, level, { timeout: LONG });
        await settled(page);
        const state = depokedState(RULE, COMBO, level, C);
        const records = (await page.evaluate(() => (window as never as { __metaExplorer: Hook }).__metaExplorer.cached)).filter((r) => r.level === level);
        for (const r of records) expect(r.perEdge, `${r.type} at level ${level}`).toEqual([...state[r.type as (typeof HEX_TYPES)[number]].perEdge]);
        const sum = records.reduce((n, r) => n + r.perEdge.reduce((a, b) => a + b, 0), 0);
        if (records.length === HEX_TYPES.length) expect([52, 60]).toContain(sum);
        lib.push(`level ${level}: ${records.length} types drawn, ${sum} crossings; library ${HEX_TYPES.reduce((n, T) => n + state[T].mate.length, 0)}`);
        if (level === 3) expect(HEX_TYPES.reduce((n, T) => n + state[T].mate.length, 0)).toBe(52);
      }
      console.log(lib.join('\n'));
      await noSideways(page, width);

      // between levels 1 and 2 a corner arc shrinks into its vertex
      for (let k = 0; k < 11; k++) await page.getByTestId('mx-in').click();
      await page.waitForFunction(() => { const h = (window as never as { __metaExplorer: Hook }).__metaExplorer; return Math.abs(h.level + h.t - 1.5) < 1e-6; }, null, { timeout: LONG });
      await settled(page);
      await page.getByTestId('mx-canvas').screenshot({ path: `out/corners-board-${width}.png` });

      // tapped lines that close: their tiles are one of the library's circuits closing there (a circle round a vertex is counted when it is one)
      for (let k = 0; k < 2; k++) await page.getByTestId('mx-out').click();
      await page.waitForFunction(() => { const h = (window as never as { __metaExplorer: Hook }).__metaExplorer; return h.level + h.t >= 2 - 1e-6; }, null, { timeout: LONG });
      await settled(page);
      await page.getByTestId('mx-follow').uncheck();
      await page.getByTestId('mx-canvas').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const box = (await page.getByTestId('mx-canvas').boundingBox())!;
      const spots = await page.evaluate(() => {
        const h = (window as never as { __metaExplorer: Hook }).__metaExplorer;
        const w = document.querySelector('[data-testid=mx-canvas]')!.getBoundingClientRect();
        const out: { d: number; x: number; y: number; arc: boolean }[] = [];
        for (const kind of ['loop', 'strand']) for (const s of h.sample(Infinity, kind)) {
          if (s.open) continue;
          const p = h.toCanvas((s.at[0] + s.at[2]) / 2, (s.at[1] + s.at[3]) / 2);
          if (!p || p.x < 30 || p.y < 30 || p.x > w.width - 30 || p.y > w.height - 30) continue;
          out.push({ d: Math.hypot(p.x - w.width / 2, p.y - w.height / 2), x: p.x, y: p.y, arc: kind === 'loop' && Math.hypot(s.to[2] - s.to[0], s.to[3] - s.to[1]) < 1e-9 });
        }
        return out.sort((a, b) => Number(b.arc) - Number(a.arc) || a.d - b.d);
      });
      const found: string[] = [];
      let closed = 0, corner = 0;
      // spread over the lines in view, so that several supertiles are tried
      const tried = spots.filter((_, i) => i % Math.max(1, Math.floor(spots.length / 12)) === 0).slice(0, 12);
      for (const spot of tried) {
        await page.mouse.click(box.x + spot.x, box.y + spot.y);
        const stat = page.getByTestId('dp-circuit');
        // the line shown can still be the previous tap's, then climbing, then this one's: read the three
        // attributes at once, and only when two reads a moment apart agree and it is not climbing
        const read = (): Promise<string> => stat.evaluate((e) => ['data-kind', 'data-tiles', 'data-closes'].map((a) => e.getAttribute(a) ?? '').join('|'));
        let snap = '';
        try {
          await expect(stat).toBeVisible({ timeout: 20_000 });
          await expect.poll(async () => {
            const a = await read();
            await page.waitForTimeout(1000);
            const b = await read();
            snap = a;
            return a === b && !a.startsWith('climbing|');
          }, { timeout: LONG }).toBe(true);
        } catch { continue; }
        const [kind, tilesText, closesText] = snap.split('|');
        if (kind !== 'closed') continue;
        expect(closesText, `the level a ${tilesText}-tile circuit closes at`).not.toBe('');
        const tiles = BigInt(tilesText), at = Number(closesText);
        const circuits = depokedCircuits(RULE, COMBO, at, C);
        expect(circuits.map((x) => x.tiles)).toContain(tiles);
        closed++;
        const isCorner = circuits.some((x) => x.kind === 'corners' && x.tiles === tiles);
        if (isCorner) corner++;
        found.push(`${tiles} closes at L${at}${isCorner ? ' (corner circle)' : ''}`);
      }
      console.log(`tapped: ${found.join('; ')}`);
      console.log(`${closed} closed, ${corner} of them circles round a vertex`);
      expect(closed).toBeGreaterThan(0);
      expect(errors).toEqual([]);
    });

    test('every other control works with the toggle on', async ({ page }) => {
      test.setTimeout(LONG * 4);
      const errors = watchErrors(page);
      await page.goto(`depoke.html?${QUERY}&corners=1`);
      await expect(head(page, 2)).toHaveCount(1, { timeout: LONG });
      const iter = page.getByTestId('dp-iter');
      await page.getByTestId('dp-next').click();
      await expect(iter).toHaveAttribute('data-iter', '1');
      await page.getByTestId('dp-undo').click();
      await expect(iter).toHaveAttribute('data-iter', '0');
      await page.getByTestId('dp-next').click();
      await page.getByTestId('dp-reset').click();
      await expect(iter).toHaveAttribute('data-iter', '0');
      await page.getByTestId('dp-stable').click();
      await expect(iter).toHaveAttribute('data-stable', 'yes', { timeout: LONG });
      await page.getByTestId('dp-size').fill('150');
      await page.getByTestId('dp-more').click();
      await expect(head(page, 6)).toHaveCount(1, { timeout: LONG });
      // the focus panel and its side inspector
      await page.locator('[data-testid="lg-cell"][data-level="2"]').first().click();
      await page.getByTestId('dp-side-1').click();
      await expect(page.getByTestId('dp-edge')).toHaveAttribute('data-side', '1');
      await page.getByTestId('dp-focus-close').click();
      // combinations
      await page.getByTestId('dp-preset-start').click();
      await expect(page.getByTestId('dp-now')).toContainText('258');
      await expect(page).toHaveURL(/corners=1/);
      await expect(head(page, 3)).toHaveCount(1, { timeout: LONG });
      await page.getByTestId('dp-preset-line').click();
      await expect(page.getByTestId('dp-now')).toContainText('128');
      await expect(head(page, 2)).toHaveCount(1, { timeout: LONG });
      const nextCombo = page.getByRole('button', { name: 'Next combination' });
      if (await nextCombo.isEnabled()) await nextCombo.click();
      await page.goto(`depoke.html?${QUERY}&corners=1`);
      await expect(head(page, 2)).toHaveCount(1, { timeout: LONG });
      // the board's controls
      await page.addStyleTag({ content: '[data-testid=mx-host]:not(:fullscreen) { height: 360px !important; min-height: 0 !important; }' });
      await page.getByTestId('mx-canvas').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await settled(page);
      await page.getByTestId('mx-zoom-plain').click();
      await page.getByTestId('mx-zoom-simplify').click();
      await page.getByTestId('mx-lines-straight').click();
      await settled(page);
      await page.getByTestId('mx-lines-curved').click();
      await settled(page);
      await page.getByTestId('mx-out').click();
      await page.getByTestId('mx-in').click();
      await page.getByTestId('dp-board-reset').click();
      await page.getByTestId('mx-follow').check();
      await page.getByTestId('mx-follow').uncheck();
      await settled(page);
      await page.getByTestId('dp-next').click();
      await page.waitForTimeout(1500);
      await settled(page);
      await expect(page.getByTestId('dp-corners')).toHaveAttribute('aria-pressed', 'true');
      await noSideways(page, width);
      expect(errors).toEqual([]);
    });

    test('the grid marks the cells that repeat an earlier level, from the combined states', async ({ page }) => {
      test.setTimeout(LONG * 4);
      const errors = watchErrors(page);
      for (const [rule, combo] of [['023468', '110000001'], ['01234568', '400420040']] as const) {
        const digits = [...rule].map(Number);
        await page.goto(`depoke.html?rule=${rule}&combo=${combo}&corners=1`);
        await expect(head(page, 5)).toHaveCount(1, { timeout: LONG });
        for (const l of [6, 7]) {
          await page.getByTestId('dp-more').click();
          await expect(head(page, l)).toHaveCount(1, { timeout: LONG });
        }
        await page.getByTestId('dp-stable').click();
        await expect(page.getByTestId('dp-iter')).toHaveAttribute('data-stable', 'yes', { timeout: LONG });
        const marked: string[] = [];
        for (let l = 2; l <= 7; l++) for (const T of HEX_TYPES) {
          const cell = page.locator(`[data-testid="lg-cell"][data-type="${T}"][data-level="${l}"]`);
          const shows = (await cell.locator('.lg-caption').count()) > 0;
          const same = [1, 2].some((back) => l - back >= 0 && sameBorder(depokedState(digits, combo, l, C)[T], depokedState(digits, combo, l - back, C)[T]));
          // a cell that equals the level one or two down is marked; the grid also marks cells that equal an earlier level or another type
          if (same) expect(shows, `${rule} ${T} level ${l} repeats an earlier level`).toBe(true);
          if (shows) marked.push(`${T}${l}`);
        }
        console.log(`${rule} · ${combo}: marked ${marked.join(' ')}`);
        const levelsMarked = (l: number) => HEX_TYPES.some((T) => [1, 2].some((back) => sameBorder(depokedState(digits, combo, l, C)[T], depokedState(digits, combo, l - back, C)[T])));
        console.log(`${rule}: levels repeating one or two down: ${[2, 3, 4, 5, 6, 7].filter(levelsMarked).join(' ')}`);
      }
      expect(errors).toEqual([]);
    });

    test('the board between levels 1 and 8 has no loose line end, with the toggle on', async ({ page }) => {
      test.setTimeout(LONG * 10);
      const errors = watchErrors(page);
      for (const query of [QUERY, 'rule=01234568&combo=400420040']) {
        await page.goto(`depoke.html?${query}&corners=1`);
        await page.addStyleTag({ content: '[data-testid=mx-host]:not(:fullscreen) { height: 520px !important; min-height: 0 !important; }' });
        await page.getByTestId('mx-canvas').evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settled(page);
        const box = (await page.getByTestId('mx-canvas').boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        const found: string[] = [];
        for (let L = 1; L <= 7; L++) for (const t of [0.25, 0.75]) {
          // a wheel turned before the board takes it is lost: turn it again by what is left
          for (let k = 0; k < 3; k++) {
            const level = await page.evaluate(() => { const h = (window as never as { __metaExplorer: Hook }).__metaExplorer; return h.level + h.t; });
            if (Math.abs(level - (L + t)) < 1e-6) break;
            await page.mouse.wheel(0, (L + t - level) / WHEEL);
            await settled(page);
          }
          const r = await looseEnds(page, 'lines');
          console.log(`${query} level ${r.level.toFixed(3)}: ${r.ends} segment ends, ${r.loose.length} loose`);
          expect(Math.abs(r.level - (L + t))).toBeLessThan(1e-3);
          if (r.loose.length > 0) found.push(`${L} + ${t}: ${r.loose.length}`);
        }
        expect(found, `loose line ends between levels, ${query}`).toEqual([]);
      }
      expect(errors).toEqual([]);
    });
  });
}
