import { expect, test, type Page } from '@playwright/test';
import type { MetaHook } from '../src/pages/metaExplorer/view/metaView';

/**
 * Climb with the Meta Explorer's view: the grid opens with levels up to 6
 * and a button after the last heading builds the next; a path picked on
 * the grid opens the view on a tiling whose supertiles are the path's,
 * centred on the start line, with the path's line lit. Zooming out morphs
 * level by level, and the lit line is the same picture either side of each
 * whole level (the check of `meta_threshold.spec.ts`, on the trail).
 */
declare global { interface Window { __metaExplorer?: MetaHook } }

test.use({
  viewport: { width: 1100, height: 900 },
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const LONG = 120_000;
const SCALE = Math.sqrt(4 + Math.sqrt(15));
const WHEEL = Math.log(1.0015) / Math.log(SCALE);
/** How far either side of the whole level, in levels. */
const EPS = 1e-5;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
  return errors;
}

async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => { const h = window.__metaExplorer; return !!h && h.camera !== null && h.vertexCount > 0 && !h.busy && h.trailSegments().length > 0; }, null, { timeout: LONG });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
}

/** Tap a point on the first drawn path of a class in a cell of the grid. */
async function tapLine(page: Page, cell: string, cls: string): Promise<void> {
  const at = page.locator(cell).first();
  await at.scrollIntoViewIfNeeded();
  const pt = await at.evaluate((el, c) => {
    const path = el.querySelector(`path.${c}`) as SVGPathElement;
    const p = path.getPointAtLength(path.getTotalLength() * 0.5);
    const q = new DOMPoint(p.x, p.y).matrixTransform((el.querySelector('svg') as SVGSVGElement).getScreenCTM()!);
    return { x: q.x, y: q.y };
  }, cls);
  await page.mouse.click(pt.x, pt.y);
}

interface Lit { readonly level: number; readonly segs: number[][]; readonly marked: number[][]; readonly w: number; readonly h: number; readonly offLine: number }

/** The trail as drawn, in canvas pixels: every segment, those of the marked line, and how far the worst end is from a drawn line. */
const capture = (page: Page): Promise<Lit> => page.evaluate((scaleBase) => {
  const h = window.__metaExplorer!;
  const box = document.querySelector('[data-testid=mx-canvas]')!.getBoundingClientRect();
  const cam = h.camera!, turn = h.turn, scale = h.unit * Math.pow(scaleBase, -h.t);
  const put = (x: number, y: number): [number, number] => {
    const dx = (x - cam.x) * scale, dy = (y - cam.y) * scale;
    return [box.width / 2 + Math.cos(turn) * dx - Math.sin(turn) * dy, box.height / 2 - (Math.sin(turn) * dx + Math.cos(turn) * dy)];
  };
  const mark = h.trail!.mark;
  const lines = [...h.sample(Infinity, 'strand' as never), ...h.sample(Infinity, 'loop' as never)].map((s) => s.at);
  const segs: number[][] = [], marked: number[][] = [];
  let offLine = 0;
  for (const g of h.trailSegments()) {
    const s = [...put(g.at[0], g.at[1]), ...put(g.at[2], g.at[3])];
    segs.push(s);
    if (mark && g.tau[0] >= mark[0] - 1e-6 && g.tau[1] <= mark[1] + 1e-6 && g.tau[1] >= mark[0] - 1e-6 && g.tau[0] <= mark[1] + 1e-6) marked.push(s);
    for (const e of [0, 1]) {
      const x = g.at[2 * e], y = g.at[2 * e + 1];
      let best = Infinity;
      for (const l of lines) {
        const dx = l[2] - l[0], dy = l[3] - l[1], len = dx * dx + dy * dy;
        const u = len > 0 ? Math.max(0, Math.min(1, ((x - l[0]) * dx + (y - l[1]) * dy) / len)) : 0;
        best = Math.min(best, Math.hypot(x - l[0] - u * dx, y - l[1] - u * dy));
        if (best < 1e-5) break;
      }
      offLine = Math.max(offLine, best);
    }
  }
  return { level: cam.level, segs, marked, w: box.width, h: box.height, offLine };
}, SCALE);

const toSegment = (px: number, py: number, s: number[]): number => {
  const dx = s[2] - s[0], dy = s[3] - s[1], len = dx * dx + dy * dy;
  const u = len > 0 ? Math.max(0, Math.min(1, ((px - s[0]) * dx + (py - s[1]) * dy) / len)) : 0;
  return Math.hypot(px - s[0] - u * dx, py - s[1] - u * dy);
};

/** The furthest an end of a trail segment inside the canvas on one side is from the trail on the other, both ways; and how many ends were compared. */
function gap(a: Lit, b: Lit): { gap: number; ends: number } {
  const inside = (x: number, y: number): boolean => x > 30 && y > 60 && x < a.w - 30 && y < a.h - 30;
  let worst = 0, ends = 0;
  for (const [from, to] of [[a, b], [b, a]] as const) {
    for (const s of from.segs) for (const [x, y] of [[s[0], s[1]], [s[2], s[3]]]) {
      if (!inside(x, y)) continue;
      ends++;
      let best = Infinity;
      for (const t of to.segs) best = Math.min(best, toSegment(x, y, t));
      worst = Math.max(worst, best);
    }
  }
  return { gap: worst, ends };
}

const CASES = [
  ['128 · 010100000', 'rule=128&combo=010100000'],
  ['023468 · 110000001', 'rule=023468&combo=110000001'],
] as const;

for (const [name, query] of CASES) {
  test(`${name}: a path picked on the grid opens the Meta view on its chain, and zooming out morphs with the lit line in place`, async ({ page }) => {
    test.setTimeout(LONG * 6);
    const errors = watchErrors(page);
    await page.goto(`climb.html?${query}`);
    // the levels arrive one at a time from the worker, up to level 6; the button after the last heading builds the next
    await expect(page.getByTestId('lg-head')).toHaveCount(7, { timeout: LONG });
    await expect(page.getByTestId('cl-building')).toHaveCount(0, { timeout: LONG });
    const more = page.getByTestId('cl-more');
    await expect(more).toHaveText('+ L7');
    await more.click();
    await expect(page.getByTestId('lg-head')).toHaveCount(8, { timeout: LONG });
    await expect(page.locator('[data-testid="lg-head"][data-level="7"]')).toHaveCount(1);
    await expect(more).toHaveText('+ L8', { timeout: LONG });

    await tapLine(page, '[data-testid="lg-cell"][data-type="Delta"][data-level="0"]', 'lg-line');
    await expect(page.getByTestId('cl-climbing')).toHaveCount(0, { timeout: LONG });
    // the highest level with a lit line, from 2 up
    const top = await page.evaluate(() => {
      const lit = [...document.querySelectorAll('[data-testid="lg-cell"]')].filter((c) => c.getAttribute('data-lit') !== '0').map((c) => Number(c.getAttribute('data-level')));
      return Math.max(...lit);
    });
    expect(top).toBeGreaterThanOrEqual(2);
    const end = Math.min(top, 3);
    await tapLine(page, `[data-testid="lg-cell"][data-level="${end}"]:not([data-lit="0"])`, 'is-on');
    await expect(page.getByTestId('cl-path')).toHaveAttribute('data-level', String(end));
    await expect(page.getByTestId('mx-canvas')).toHaveCount(1, { timeout: LONG });
    await settled(page);

    // it opens at the start line's level, the start line marked and in the middle of the view
    const first = await capture(page);
    expect(Math.floor(first.level)).toBe(0);
    await expect(page.getByTestId('mx-readout')).toHaveText(/^level 0 → 1/);
    expect(first.marked.length).toBeGreaterThan(0);
    expect(first.segs.length).toBeGreaterThan(first.marked.length);
    expect(first.offLine).toBeLessThan(1e-3);
    const centre = Math.min(...first.marked.flatMap((s) => [Math.hypot(s[0] - first.w / 2, s[1] - first.h / 2), Math.hypot(s[2] - first.w / 2, s[3] - first.h / 2)]));
    expect(centre).toBeLessThan(first.w / 10);
    expect(await page.evaluate(() => window.__metaExplorer!.trail!.status)).toBe('end');

    // zoom out through whole levels: the level changes, and either side of each the lit line is where it was
    await page.getByTestId('mx-host').scrollIntoViewIfNeeded();
    const box = (await page.getByTestId('mx-canvas').boundingBox())!;
    expect(box.y + box.height / 2).toBeLessThan(900);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    let level = 0;
    const to = async (target: number): Promise<void> => { await page.mouse.wheel(0, (target - level) / WHEEL); level = target; await settled(page); };
    const report: string[] = [];
    for (const L of [1, 2, 3]) {
      await to(L - EPS);
      const a = await capture(page);
      await to(L + EPS);
      const b = await capture(page);
      expect(Math.floor(a.level)).toBe(L - 1);
      expect(Math.floor(b.level)).toBe(L);
      await expect(page.getByTestId('mx-readout')).toHaveText(new RegExp(`^level ${L} → ${L + 1}`));
      const g = gap(a, b);
      report.push(`level ${L}: ${a.segs.length} → ${b.segs.length} trail segments, ${g.ends} ends compared, ${g.gap.toFixed(3)} px apart`);
      expect(g.ends).toBeGreaterThan(4);
      expect(g.gap).toBeLessThan(0.5);
      expect(a.offLine).toBeLessThan(1e-3);
      expect(b.offLine).toBeLessThan(1e-3);
    }
    console.log(`${name}\n  ${report.join('\n  ')}`);
    // and back down
    await to(0.5);
    expect(Math.floor((await capture(page)).level)).toBe(0);

    // the next path: the same page and view, a new chain
    const marker = await page.evaluate(() => { (window as never as { marker: number }).marker = 1; return 1; });
    const next = page.getByTestId('cl-path-next');
    if (await next.isEnabled()) {
      const before = await page.evaluate(() => window.__metaExplorer!.trail!.id);
      await next.click();
      await expect(page.getByTestId('cl-path-index')).toHaveAttribute('data-index', '1');
      await page.waitForFunction((id) => { const t = window.__metaExplorer?.trail; return !!t && t.id !== id; }, before, { timeout: LONG }).catch(() => undefined);
      await settled(page);
      const again = await capture(page);
      expect(Math.floor(again.level)).toBe(0);
      expect(again.marked.length).toBeGreaterThan(0);
      expect(await page.evaluate(() => (window as never as { marker: number }).marker)).toBe(marker);
    }
    expect(errors).toEqual([]);
  });
}
