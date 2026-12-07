import { expect, test, type Page } from '@playwright/test';

/**
 * Meta Explorer, far from the first tile. Panning any distance at any level
 * and zooming in from there must simply work: nothing refused, no blank
 * canvas, no cracks, and no more work per pan than near the start. The
 * numbers the GPU gets stay small however far the camera goes.
 */
// These tests are about the picture, not the page's layout: the canvas is held to a height at which the whole
// page is on one screen, so nothing scrolls between a click on a control and the next wheel event.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style');
      s.textContent = '[data-testid=mx-host]:not(:fullscreen) { height: 340px !important; min-height: 0 !important; }';
      document.head.append(s);
    });
  });
});

test.use({
  viewport: { width: 1100, height: 820 },
  launchOptions: {
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const LONG = 120_000;
const SCALE = Math.sqrt(4 + Math.sqrt(15));
const WHEEL = Math.log(1.0015) / Math.log(SCALE);
/** A hexagon cell is this many units from the next. */
const CELL = Math.sqrt(3);

interface Seg { cluster: string; kind: string; at: number[]; from: number[]; to: number[] }
interface Hook {
  camera: { level: number; x: number; y: number } | null; turn: number; t: number; unit: number; vertexCount: number; instanceCount: number; busy: boolean; far: boolean;
  builds: Record<number, { instances: number }>;
  sample(n: number, kind?: string): Seg[];
}
const hook = <T>(page: Page, f: (h: Hook) => T): Promise<T> => page.evaluate(`(${f.toString()})(window.__metaExplorer)`) as Promise<T>;

async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => { const h = (window as never as { __metaExplorer?: Hook }).__metaExplorer; return !!h && h.camera !== null && h.vertexCount > 0 && !h.busy; }, null, { timeout: LONG });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
}

/** Drag the picture by (dx, dy) pixels in steps of at most 450. */
async function drag(page: Page, x: number, y: number, dx: number, dy: number): Promise<void> {
  const n = Math.ceil(Math.hypot(dx, dy) / 450);
  for (let i = 0; i < n; i++) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / n, y + dy / n, { steps: 3 });
    await page.mouse.up();
    await settled(page);
  }
  await page.mouse.move(x, y);
}

/** What is on the canvas: lines in every part of it, every outline point in view shared with a neighbour, and the size of the numbers. */
const picture = (page: Page): Promise<{ parts: number; seen: number; shared: number; largest: number; camera: number; far: boolean; level: number }> => page.evaluate((scaleBase) => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const h = (window as any).__metaExplorer;
  const box = (document.querySelector('[data-testid=mx-canvas]') as HTMLElement).getBoundingClientRect();
  const cam = h.camera, turn: number = h.turn ?? 0, scale = h.unit * Math.pow(scaleBase, -h.t);
  const put = (x: number, y: number): [number, number] => {
    const dx = (x - cam.x) * scale, dy = (y - cam.y) * scale;
    return [box.width / 2 + Math.cos(turn) * dx - Math.sin(turn) * dy, box.height / 2 - (Math.sin(turn) * dx + Math.cos(turn) * dy)];
  };
  const parts = new Set<string>();
  let largest = 0;
  // every sixth by quarter of the canvas has something drawn in it: a line or a hexagon edge
  for (const g of h.sample(Infinity)) {
    for (const [wx, wy] of [[g.at[0], g.at[1]], [(g.at[0] + g.at[2]) / 2, (g.at[1] + g.at[3]) / 2]]) {
      const [x, y] = put(wx, wy);
      if (x >= 0 && y >= 0 && x < box.width && y < box.height) parts.add(`${Math.floor((x / box.width) * 6)},${Math.floor((y / box.height) * 4)}`);
    }
    largest = Math.max(largest, Math.abs(g.at[0]), Math.abs(g.at[1]));
  }
  const cell = (v: number): number => Math.round(v * 2e4);
  const owners = new Map<string, Set<string>>();
  const outline = h.sample(Infinity, 'outline');
  for (const g of outline) for (const [x, y] of [[g.at[0], g.at[1]], [g.at[2], g.at[3]]]) {
    const k = `${cell(x)},${cell(y)}`;
    const set = owners.get(k);
    if (set) set.add(g.cluster); else owners.set(k, new Set([g.cluster]));
  }
  let seen = 0, shared = 0;
  for (const g of outline) for (const [x, y] of [[g.at[0], g.at[1]], [g.at[2], g.at[3]]]) {
    const [sx, sy] = put(x, y);
    if (sx < 0 || sy < 0 || sx > box.width || sy > box.height) continue;
    seen++;
    const who = new Set<string>();
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const o of owners.get(`${cell(x) + dx},${cell(y) + dy}`) ?? []) who.add(o);
    if (who.size >= 2) shared++;
  }
  return { parts: parts.size, seen, shared, largest, camera: Math.hypot(cam.x, cam.y), far: !!h.far, level: cam.level };
}, SCALE);

/** The view's centre and the largest coordinate drawn stay within this many units of the origin, wherever the camera is. */
const NEAR = 70;

function sound(p: Awaited<ReturnType<typeof picture>>, where: string): void {
  expect.soft(p.far, `${where}: refused as too far`).toBe(false);
  expect.soft(p.parts, `${where}: parts of the canvas with something drawn, of 24`).toBe(24);
  expect.soft(p.seen, `${where}: outline points in view`).toBeGreaterThan(40);
  expect.soft(p.shared, `${where}: outline points shared with a neighbour`).toBe(p.seen);
  expect.soft(p.camera, `${where}: the camera's distance from the origin of its frame`).toBeLessThan(NEAR);
  expect.soft(p.largest, `${where}: the largest coordinate drawn`).toBeLessThan(NEAR + 60);
}

// the deepest level each is taken out to: 023468's borders grow fourfold a level, and level 6 of it takes minutes to build
for (const [name, query, deepest] of [['the infinite line', '?rule=128&combo=010100000', 6], ['023468 · 110000001', '?rule=023468&combo=110000001', 3]] as const) {
  test(`pan 50 cells at level 0 and 20 at level 3: ${name}`, async ({ page }) => {
    test.setTimeout(LONG * 6);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`meta.html${query}`);
    await settled(page);
    const box = (await page.getByTestId('mx-canvas').boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const unit = await hook(page, (h) => h.unit);
    // 50 cells at level 0, in ten legs; the work of the first legs against the last
    const cost: number[] = [];
    for (let leg = 0; leg < 10; leg++) {
      const before = await hook(page, (h) => h.builds[0]?.instances ?? 0);
      await drag(page, x, y, -5 * CELL * unit * 0.8, 5 * CELL * unit * 0.6);
      cost.push((await hook(page, (h) => h.builds[0]?.instances ?? 0)) - before);
      if (leg === 4 || leg === 9) sound(await picture(page), `level 0 after ${(leg + 1) * 5} cells`);
    }
    await expect(page.getByTestId('mx-far')).toHaveCount(0);
    const early = Math.max(...cost.slice(0, 3)), late = Math.max(...cost.slice(7));
    console.log(`${name}: placing supertiles per 5 cells of pan, ms: ${cost.map((c) => c.toFixed(0)).join(' ')}`);
    expect.soft(late, 'work per pan far out, against near the start').toBeLessThan(3 * early + 150);
    expect.soft(await hook(page, (h) => h.instanceCount)).toBeLessThan(250);
    // out to level 3 and 20 cells there
    await page.mouse.wheel(0, 3 / WHEEL);
    await settled(page);
    sound(await picture(page), 'level 3 from far out');
    await drag(page, x, y, 20 * CELL * unit * 0.7, -20 * CELL * unit * 0.7);
    sound(await picture(page), 'level 3 after 20 cells');
    // and back in to level 0 from there: 20 cells at level 3 is some 440 at level 0
    for (let i = 0; i < 6; i++) {
      await page.mouse.wheel(0, -0.5 / WHEEL);
      await settled(page);
    }
    const end = await picture(page);
    expect.soft(end.level, 'zooming in from far out reaches level 0').toBeLessThan(1e-5);
    sound(end, 'level 0 after zooming in far out');
    await expect.soft(page.getByTestId('mx-far')).toHaveCount(0);
    // further: 20 cells at level 6 is some 17,000 units at level 0
    if (deepest < 6) { expect(errors).toEqual([]); return; }
    await page.mouse.wheel(0, 6 / WHEEL);
    await settled(page);
    await drag(page, x, y, -20 * CELL * unit * 0.6, -20 * CELL * unit * 0.8);
    sound(await picture(page), 'level 6 after 20 cells');
    for (let i = 0; i < 12; i++) {
      await page.mouse.wheel(0, -0.5 / WHEEL);
      await settled(page);
    }
    const deep = await picture(page);
    expect.soft(deep.level, 'zooming in from 20 cells out at level 6 reaches level 0').toBeLessThan(1e-5);
    sound(deep, 'level 0 after zooming in from level 6');
    await expect.soft(page.getByTestId('mx-far')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

/** The ends of every line segment and hexagon edge on the canvas, in pixels. */
const dots = (page: Page): Promise<{ roots: number; xy: number[] }> => page.evaluate((scaleBase) => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const h = (window as any).__metaExplorer;
  const box = (document.querySelector('[data-testid=mx-canvas]') as HTMLElement).getBoundingClientRect();
  const cam = h.camera, turn: number = h.turn ?? 0, scale = h.unit * Math.pow(scaleBase, -h.t);
  const xy: number[] = [];
  for (const g of h.sample(Infinity)) {
    if (g.opacity < 0.05) continue;
    const dx = (g.at[0] - cam.x) * scale, dy = (g.at[1] - cam.y) * scale;
    const x = box.width / 2 + Math.cos(turn) * dx - Math.sin(turn) * dy, y = box.height / 2 - (Math.sin(turn) * dx + Math.cos(turn) * dy);
    if (x > -400 && y > -400 && x < box.width + 400 && y < box.height + 400) xy.push(x, y);
  }
  return { roots: h.roots ?? 0, xy };
}, SCALE);

for (const [name, query] of [['the infinite line', '?rule=128&combo=010100000'], ['023468 · 110000001', '?rule=023468&combo=110000001']] as const) {
  test(`a long drag across several moves of the root: nothing jumps: ${name}`, async ({ page }) => {
    test.setTimeout(LONG * 6);
    await page.goto(`meta.html${query}`);
    await settled(page);
    const box = (await page.getByTestId('mx-canvas').boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, 1.5 / WHEEL);
    await settled(page);
    const STEP = [-310, 140] as const;
    let before = await dots(page);
    let moves = 0, worst = 0, compared = 0, lost = 0;
    for (let i = 0; i < 70 && moves < 3; i++) {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + STEP[0], y + STEP[1], { steps: 2 });
      await page.mouse.up();
      await settled(page);
      const after = await dots(page);
      if (after.roots !== before.roots) {
        moves++;
        // across a move of the root, everything is where the drag alone would put it
        const grid = new Map<string, number[]>();
        for (let k = 0; k < after.xy.length; k += 2) {
          const key = `${Math.floor(after.xy[k])},${Math.floor(after.xy[k + 1])}`;
          const list = grid.get(key);
          if (list) list.push(after.xy[k], after.xy[k + 1]); else grid.set(key, [after.xy[k], after.xy[k + 1]]);
        }
        for (let k = 0; k < before.xy.length; k += 2) {
          const px = before.xy[k] + STEP[0], py = before.xy[k + 1] + STEP[1];
          if (px < 40 || py < 60 || px > box.width - 40 || py > box.height - 80) continue;
          compared++;
          let best = Infinity;
          for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
            const list = grid.get(`${Math.floor(px) + a},${Math.floor(py) + b}`);
            if (list) for (let m = 0; m < list.length; m += 2) best = Math.min(best, Math.hypot(list[m] - px, list[m + 1] - py));
          }
          if (best > 0.5) lost++; else worst = Math.max(worst, best);
        }
      }
      before = after;
    }
    console.log(`${name}: ${moves} moves of the root during the drag; ${compared} points compared across them, ${lost} moved more than half a pixel, the rest at most ${worst.toFixed(4)} px`);
    expect(moves).toBe(3);
    expect(compared).toBeGreaterThan(1000);
    expect(lost).toBe(0);
    expect(worst).toBeLessThan(0.05);
  });
}
