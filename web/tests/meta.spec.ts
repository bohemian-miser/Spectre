import { expect, test, type Page } from '@playwright/test';
import { Borders, MetaTiling, SCALE, frameAt, seededChain, type Camera } from '../src/pages/metaExplorer';
import { lineSamples } from '../src/pages/metaExplorer/view/engine';
import type { MetaHook } from '../src/pages/metaExplorer/view/metaView';
import type { SegmentSample } from '../src/pages/metaExplorer/view/sample';

/**
 * Meta Explorer: the page draws the module's geometry with WebGL, and every
 * control drives it. The checks read `window.__metaExplorer`, which gives
 * the positions worked out from the floats the GPU has, and compare them
 * with the module run here, in Node, for the same camera; and they read the
 * canvas's pixels where those positions say a line is.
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
const WHEEL = Math.log(1.0015) / Math.log(SCALE);
declare global { interface Window { __metaExplorer?: MetaHook } }

interface Snap { camera: Camera; turn: number; L: number; t: number; unit: number; curveUnit: number; straight: boolean; plain: boolean; vertexCount: number; instanceCount: number; meshCount: number; rule: string; combo: string; stats: ReturnType<MetaHook['stats']>; building: number | null }

const snap = (page: Page): Promise<Snap> => page.evaluate(() => {
  const h = window.__metaExplorer!;
  return { camera: h.camera!, turn: h.turn, L: h.level, t: h.t, unit: h.unit, curveUnit: h.curveUnit, straight: h.straight, plain: h.plain, vertexCount: h.vertexCount, instanceCount: h.instanceCount, meshCount: h.meshCount, rule: h.rule, combo: h.combo, stats: h.stats(), building: h.building };
});
const sample = (page: Page, n: number, kind?: string): Promise<SegmentSample[]> =>
  page.evaluate(([count, k]) => window.__metaExplorer!.sample(count === -1 ? Infinity : (count as number), (k ?? undefined) as never), [n, kind ?? null] as const);

async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => { const h = window.__metaExplorer; return !!h && h.camera !== null && h.vertexCount > 0 && !h.busy; }, null, { timeout: LONG });
  // two frames, so that what was last sent is drawn
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
}

async function open(page: Page, query = ''): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text()) && !m.location().url.endsWith('favicon.ico')) errors.push(m.text()); });
  await page.goto(`meta.html${query}`);
  await settled(page);
  return errors;
}

/** The middle of the canvas, where the wheel is turned. */
async function centre(page: Page, fx = 0.5, fy = 0.5): Promise<{ x: number; y: number; w: number; h: number }> {
  const b = (await page.getByTestId('mx-canvas').boundingBox())!;
  return { x: b.x + b.width * fx, y: b.y + b.height * fy, w: b.width, h: b.height };
}

/** Wheel by a number of levels in steps, waiting for each to be drawn. */
async function wheel(page: Page, levels: number, steps: number): Promise<void> {
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, levels / steps / WHEEL);
    await settled(page);
  }
}

interface Pixels { at(x: number, y: number): [number, number, number]; differs(o: Pixels): boolean; readonly w: number; readonly h: number; readonly rgba: number[] }

/** The canvas's pixels, as the browser shows them. `differs` leaves out the strips the tools and the key lie over. */
async function pixels(page: Page): Promise<Pixels> {
  const raw = await page.getByTestId('mx-canvas').screenshot();
  const data = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    return { w: img.width, h: img.height, rgba: Array.from(g.getImageData(0, 0, img.width, img.height).data) };
  }, raw.toString('base64'));
  return {
    ...data,
    differs: (o) => {
      if (o.w !== data.w || o.h !== data.h) return true;
      for (let i = 4 * data.w * 50; i < 4 * data.w * (data.h - 70); i++) if (data.rgba[i] !== o.rgba[i]) return true;
      return false;
    },
    at: (x, y) => { const i = 4 * (Math.floor(y) * data.w + Math.floor(x)); return [data.rgba[i], data.rgba[i + 1], data.rgba[i + 2]]; },
  };
}

/** Where a point of the camera's frame is on the canvas, in pixels from its top left. */
function toScreen(s: Snap, w: number, h: number, x: number, y: number): [number, number] {
  const scale = s.unit * Math.pow(SCALE, -s.t);
  const dx = (x - s.camera.x) * scale, dy = (y - s.camera.y) * scale;
  return [w / 2 + Math.cos(s.turn) * dx - Math.sin(s.turn) * dy, h / 2 - (Math.sin(s.turn) * dx + Math.cos(s.turn) * dy)];
}
const inView = (s: Snap, w: number, h: number, x: number, y: number): boolean => {
  const [px, py] = toScreen(s, w, h, x, y);
  return px >= 0 && py >= 0 && px <= w && py <= h;
};

const moduleFrame = (s: Snap, w: number, h: number) =>
  frameAt(new MetaTiling(seededChain('Delta', 7), new Borders([...s.rule].map(Number), s.combo), s.straight ? 1 : lineSamples(s.curveUnit), s.straight), s.camera, w, h, s.unit);

test('loads and draws, with no console errors', async ({ page }) => {
  test.setTimeout(LONG * 2);
  const errors = await open(page);
  const s = await snap(page);
  expect(s.rule).toBe('023468');
  expect(s.combo).toBe('110000001');
  expect(s.camera).toEqual({ level: 0, x: 0, y: 0 });
  expect(s.vertexCount).toBeGreaterThan(1000);
  await expect(page.getByTestId('mx-readout')).toHaveText('level 0 → 1, 0%');
  await expect(page.getByTestId('mx-now')).toHaveText('023468 · 110000001');
  await expect(page).toHaveURL(/rule=023468&combo=110000001/);
  // the site's menu lists the page
  await expect(page.locator('.site-header')).toContainText('Meta');

  // the canvas has lines where the hook says strands are
  const c = await centre(page);
  const px = await pixels(page);
  const back = px.at(3, c.h - 60);
  let on = 0, tried = 0;
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  const mids: [number, number][] = [];
  const dotted: boolean[] = [];
  for (const g of await sample(page, -1, 'strand')) {
    const [x, y] = toScreen(s, c.w, c.h, (g.at[0] + g.at[2]) / 2, (g.at[1] + g.at[3]) / 2);
    if (x >= 5 && y >= 5 && x <= c.w - 5 && y <= c.h - 5) { mids.push([x, y]); dotted.push(!!(g as { unknown?: boolean }).unknown); }
  }
  // only where the canvas itself is on top: the zoom buttons and the follow row lie over part of it
  const clear = await page.evaluate(([pts, left, top]) => (pts as [number, number][]).map(([x, y]) => document.elementFromPoint((left as number) + x, (top as number) + y)?.getAttribute('data-testid') === 'mx-canvas'), [mids, box.x, box.y] as const);
  mids.forEach(([x, y], i) => {
    if (!clear[i]) return;
    tried++;
    // a line not worked out yet is dotted: its ink is within a dot's width of the point, not always on it
    const reach = dotted[i] ? 3 : 0;
    let ink = false;
    for (let dy = -reach; dy <= reach && !ink; dy++) for (let dx = -reach; dx <= reach && !ink; dx++) {
      const p = px.at(x + dx, y + dy);
      if (Math.abs(p[0] - back[0]) + Math.abs(p[1] - back[1]) + Math.abs(p[2] - back[2]) > 60) ink = true;
    }
    if (ink) on++;
  });
  expect(tried).toBeGreaterThan(20);
  expect(on).toBe(tried);
  expect(errors).toEqual([]);
});

test('the infinite line: zoom out through six levels and it stays one line, nothing fading', async ({ page }) => {
  test.setTimeout(LONG * 4);
  const errors = await open(page);
  await page.getByTestId('mx-preset-line').click();
  await expect(page.getByTestId('mx-host')).toHaveAttribute('data-combo', '010100000');
  await settled(page);
  const c = await centre(page, 0.55, 0.5);
  await page.mouse.move(c.x, c.y);
  const counts: number[] = [], instances: number[] = [];
  let last = -1;
  for (let step = 0; step <= 26; step++) {
    if (step > 0) await wheel(page, 0.25, 1);
    const s = await snap(page);
    expect(s.combo).toBe('010100000');
    expect(s.camera.level).toBeGreaterThan(last);
    last = s.camera.level;
    expect(s.camera.level).toBeCloseTo(step * 0.25, 5);
    await expect(page.getByTestId('mx-readout')).toHaveText(`level ${s.L} → ${s.L + 1}, ${Math.min(99, Math.floor(s.t * 100 + 1e-7))}%`);
    // every strand is open, none is a closed loop, and no line is drawn at less than full opacity
    expect(s.stats.strands).toBeGreaterThan(50);
    expect(s.stats.open).toBe(s.stats.strands);
    expect(s.stats.closed).toBe(0);
    expect(s.stats.fading).toBe(0);
    expect(s.stats.minLineOpacity).toBe(1);
    // worked out in the page, from every strand segment drawn: all open and at full opacity, no circuit closed inside
    // a supertile, and inside the view every end of a strand piece meets exactly one other end
    const line = await page.evaluate((scaleBase) => {
      const h = window.__metaExplorer!, cam = h.camera!, turn = h.turn, scale = h.unit * Math.pow(scaleBase, -h.t);
      const box = (document.querySelector('[data-testid=mx-canvas]') as HTMLElement).getBoundingClientRect();
      const strands = h.sample(Infinity, 'strand');
      const first = new Map<string, typeof strands[number]>(), last = new Map<string, typeof strands[number]>();
      for (const g of strands) { const k = `${g.cluster}|${g.line}`; if (!first.has(k)) first.set(k, g); last.set(k, g); }
      const pts: [number, number][] = [];
      for (const g of first.values()) pts.push([g.at[0], g.at[1]]);
      for (const g of last.values()) pts.push([g.at[2], g.at[3]]);
      const ends = new Map<string, number>();
      const key = (x: number, y: number): string => `${Math.round(x * 5e3)},${Math.round(y * 5e3)}`;
      for (const [x, y] of pts) ends.set(key(x, y), (ends.get(key(x, y)) ?? 0) + 1);
      let seen = 0, joined = 0;
      for (const [x, y] of pts) {
        const dx = (x - cam.x) * scale, dy = (y - cam.y) * scale;
        const sx = box.width / 2 + Math.cos(turn) * dx - Math.sin(turn) * dy, sy = box.height / 2 - (Math.sin(turn) * dx + Math.cos(turn) * dy);
        if (sx < 0 || sy < 0 || sx > box.width || sy > box.height) continue;
        seen++;
        let n = 0;
        for (const ex of [-1, 0, 1]) for (const ey of [-1, 0, 1]) n += ends.get(`${Math.round(x * 5e3) + ex},${Math.round(y * 5e3) + ey}`) ?? 0;
        if (n === 2) joined++;
      }
      return { segments: strands.length, allOpen: strands.every((g) => g.open && g.opacity === 1), loops: h.sample(Infinity, 'loop').length, seen, joined };
    }, SCALE);
    expect(line.segments).toBeGreaterThan(500);
    expect(line.allOpen).toBe(true);
    expect(line.loops).toBe(0);
    counts.push(s.vertexCount); instances.push(s.instanceCount);
    const seen = line.seen, joined = line.joined;
    expect(seen).toBeGreaterThan(4);
    expect(joined).toBe(seen);
  }
  expect(last).toBeGreaterThan(6.4);
  // the hint says only what is on screen: no closed loops here
  await expect(page.getByTestId('mx-key')).toHaveText('Thick lines never close.');
  // the work does not grow with the level
  expect(Math.max(...counts)).toBeLessThan(250_000);
  expect(Math.max(...counts.slice(8)) / Math.min(...counts.slice(8))).toBeLessThan(1.5);
  expect(Math.max(...instances)).toBeLessThan(200);
  expect(errors).toEqual([]);
});

test('mid-morph the GPU has the module\'s points, strictly between their ends, and neighbours share their borders', async ({ page }) => {
  test.setTimeout(LONG * 3);
  const errors = await open(page);
  const c = await centre(page, 0.4, 0.6);
  await page.mouse.move(c.x, c.y);
  await wheel(page, 1.4, 4);
  const s = await snap(page);
  expect(s.L).toBe(1);
  expect(s.t).toBeGreaterThan(0.3);
  expect(s.t).toBeLessThan(0.5);

  // every vertex is (1 − t)·from + t·to, and is neither end
  const all = await sample(page, -1);
  expect(all.length).toBeGreaterThan(5000);
  let moved = 0, offLine = 0, atAnEnd = 0, wrongOpacity = 0;
  for (const g of all) {
    for (let i = 0; i < 4; i++) {
      if (Math.abs(g.at[i] - (g.from[i] * (1 - s.t) + g.to[i] * s.t)) > 1e-9) offLine++;
      if (Math.abs(g.to[i] - g.from[i]) > 1e-3) {
        moved++;
        if (!(g.at[i] > Math.min(g.from[i], g.to[i]) && g.at[i] < Math.max(g.from[i], g.to[i]))) atAnEnd++;
      }
    }
    if (g.opacity !== (g.kind === 'inner' ? 1 - s.t : 1)) wrongOpacity++;
  }
  expect(moved).toBeGreaterThan(10000);
  expect(offLine).toBe(0);
  expect(atAnEnd).toBe(0);
  expect(wrongOpacity).toBe(0);
  expect(new Set(all.map((g) => g.kind))).toEqual(new Set(['inner', 'outline', 'strand']));

  // the module, run here for the same camera
  const frame = moduleFrame(s, c.w, c.h);
  expect(frame.level).toBe(s.L);
  expect(frame.t).toBe(s.t);
  const mine = new Map<string, SegmentSample[]>();
  for (const g of all) {
    if (g.kind !== 'strand' && g.kind !== 'outline') continue;
    const k = g.kind === 'strand' ? `${g.cluster}|s${g.line}` : `${g.cluster}|o`;
    const list = mine.get(k);
    if (list) list.push(g); else mine.set(k, [g]);
  }
  let worst = 0, lines = 0, points = 0, missing = 0;
  const nth = new Map<string, number>();
  for (const l of frame.lines) {
    if (!l.ends) continue;
    const n = nth.get(l.cluster) ?? 0;
    nth.set(l.cluster, n + 1);
    const segs = mine.get(`${l.cluster}|s${n}`);
    if (!segs || segs.length !== l.xy.length / 2 - 1) { missing++; continue; }
    segs.forEach((g, i) => {
      worst = Math.max(worst,
        Math.hypot(g.at[0] - s.camera.x - l.xy[2 * i], g.at[1] - s.camera.y - l.xy[2 * i + 1]),
        Math.hypot(g.at[2] - s.camera.x - l.xy[2 * i + 2], g.at[3] - s.camera.y - l.xy[2 * i + 3]));
      points += 2;
    });
    lines++;
  }
  const edgeAt = new Map<string, number>();
  for (const e of frame.outline) {
    const segs = mine.get(`${e.cluster}|o`)!;
    let at = edgeAt.get(e.cluster) ?? 0;
    for (let i = 0; i + 2 < e.xy.length; i += 2, at++) {
      worst = Math.max(worst, Math.hypot(segs[at].at[0] - s.camera.x - e.xy[i], segs[at].at[1] - s.camera.y - e.xy[i + 1]), Math.hypot(segs[at].at[2] - s.camera.x - e.xy[i + 2], segs[at].at[3] - s.camera.y - e.xy[i + 3]));
      points += 2;
    }
    edgeAt.set(e.cluster, at);
  }
  expect(missing).toBe(0);
  expect(lines).toBeGreaterThan(100);
  expect(points).toBeGreaterThan(5000);
  // the GPU's floats are single precision: a few millionths of a hexagon side, a thousandth of a pixel
  expect(worst).toBeLessThan(2e-5);

  // no cracks: every outline point in view is also an outline point of a neighbouring supertile
  const cell = (v: number): number => Math.round(v * 2e4);
  const owners = new Map<string, Set<string>>();
  const outline = all.filter((g) => g.kind === 'outline');
  for (const g of outline) for (const [x, y] of [[g.at[0], g.at[1]], [g.at[2], g.at[3]]]) {
    const k = `${cell(x)},${cell(y)}`;
    const set = owners.get(k);
    if (set) set.add(g.cluster); else owners.set(k, new Set([g.cluster]));
  }
  let seen = 0, shared = 0;
  for (const g of outline) for (const [x, y] of [[g.at[0], g.at[1]], [g.at[2], g.at[3]]]) {
    if (!inView(s, c.w, c.h, x, y)) continue;
    seen++;
    const who = new Set<string>();
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const o of owners.get(`${cell(x) + dx},${cell(y) + dy}`) ?? []) who.add(o);
    if (who.size >= 2) shared++;
  }
  expect(seen).toBeGreaterThan(300);
  expect(shared).toBe(seen);
  expect(errors).toEqual([]);
});

for (const [name, query, switches] of [['the infinite line', '?rule=128&combo=010100000', [1, 2, 3, 4]], ['023468 · 110000001', '?rule=023468&combo=110000001', [1, 2]]] as const) {
  test(`nothing jumps at a level switch: ${name}`, async ({ page }) => {
    test.setTimeout(LONG * 4);
    const errors = await open(page, query);
    const c = await centre(page, 0.62, 0.4);
    await page.mouse.move(c.x, c.y);
    let level = 0;
    const to = async (target: number): Promise<void> => { await page.mouse.wheel(0, (target - level) / WHEEL); level = target; await settled(page); };
    const shot = async (): Promise<string> => (await page.getByTestId('mx-canvas').screenshot()).toString('base64');
    for (const L of switches) {
      await to(L - 0.00002);
      const before = await snap(page), a = await shot();
      await to(L + 0.00002);
      const after = await snap(page), b = await shot();
      expect(before.L).toBe(L - 1);
      expect(after.L).toBe(L);
      // the frames differ by a turn, and the view is turned to match
      expect(Math.abs(Math.sin(after.turn - before.turn))).toBeGreaterThan(0.05);
      // compared in the page: the two pictures, and the old picture under the middle of every strand segment of the new level
      const d = await page.evaluate(async ([x, y, scaleBase]) => {
        const load = async (b64: string) => {
          const img = new Image();
          img.src = `data:image/png;base64,${b64}`;
          await img.decode();
          const cv = document.createElement('canvas');
          cv.width = img.width; cv.height = img.height;
          const g = cv.getContext('2d')!;
          g.drawImage(img, 0, 0);
          return { w: img.width, h: img.height, d: g.getImageData(0, 0, img.width, img.height).data };
        };
        const A = await load(x as string), B = await load(y as string);
        let moved = 0, ink = 0;
        for (let i = 4 * A.w * 50; i < 4 * A.w * (A.h - 70); i += 4) {
          if (Math.abs(A.d[i] - B.d[i]) + Math.abs(A.d[i + 1] - B.d[i + 1]) + Math.abs(A.d[i + 2] - B.d[i + 2]) > 90) moved++;
          if (A.d[i] + A.d[i + 1] + A.d[i + 2] < 600) ink++;
        }
        const h = window.__metaExplorer!, cam = h.camera!, scale = h.unit * Math.pow(scaleBase as number, -h.t), turn = h.turn;
        const at = (P: typeof A, px: number, py: number): number[] => { const i = 4 * (Math.floor(py) * P.w + Math.floor(px)); return [P.d[i], P.d[i + 1], P.d[i + 2]]; };
        let tried = 0, same = 0;
        for (const g of h.sample(Infinity, 'strand')) {
          const dx = ((g.at[0] + g.at[2]) / 2 - cam.x) * scale, dy = ((g.at[1] + g.at[3]) / 2 - cam.y) * scale;
          const px = A.w / 2 + Math.cos(turn) * dx - Math.sin(turn) * dy, py = A.h / 2 - (Math.sin(turn) * dx + Math.cos(turn) * dy);
          if (px < 5 || py < 55 || px > A.w - 5 || py > A.h - 75) continue;
          tried++;
          // within a pixel: the two levels draw one curve through different vertices (SPEC, "Drawing resolution")
          const q = at(B, px, py);
          let hit = false;
          for (const ex of [-1, 0, 1]) for (const ey of [-1, 0, 1]) {
            const p = at(A, px + ex, py + ey);
            if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]) < 120) hit = true;
          }
          if (hit) same++;
        }
        return { moved, ink, tried, same };
      }, [a, b, SCALE] as const);
      expect(d.ink).toBeGreaterThan(5000);
      // a turned picture would change about twice its ink; what changes here is the anti-aliased rims of lines
      expect(d.moved).toBeLessThan(0.2 * d.ink);
      // every line of the new level was there before, in the same colour
      expect(d.tried).toBeGreaterThan(40);
      expect(d.same / d.tried).toBeGreaterThan(0.995);
    }
    expect(errors).toEqual([]);
  });
}

test('drag pans; wheeling out and back returns to the same camera', async ({ page }) => {
  test.setTimeout(LONG * 3);
  const errors = await open(page);
  const c = await centre(page, 0.6, 0.45);
  await page.mouse.move(c.x, c.y);
  await wheel(page, 0.3, 1);
  const a = await snap(page);
  const before = await pixels(page);

  // pan: the camera moves by the drag, in the level's units, and nothing else changes
  await page.mouse.down();
  await page.mouse.move(c.x - 180, c.y + 70, { steps: 5 });
  await page.mouse.up();
  await settled(page);
  const b = await snap(page);
  const scale = a.unit * Math.pow(SCALE, -a.t);
  expect(b.camera.level).toBe(a.camera.level);
  expect(b.camera.x - a.camera.x).toBeCloseTo(180 / scale, 5);
  expect(b.camera.y - a.camera.y).toBeCloseTo(70 / scale, 5);
  expect(before.differs(await pixels(page))).toBe(true);

  // zoom out more than three levels about the cursor and back in by the same wheel steps
  await page.mouse.move(c.x, c.y);
  await wheel(page, 0.01, 1);
  const start = await snap(page);
  const picture = await pixels(page);
  const way: Camera[] = [];
  for (let i = 0; i < 7; i++) { await wheel(page, 0.5, 1); way.push((await snap(page)).camera); }
  expect(way[6].level).toBeGreaterThan(start.camera.level + 3.4);
  for (let i = 6; i >= 0; i--) {
    expect((await snap(page)).camera).toEqual(way[i]);
    await page.mouse.wheel(0, -0.5 / WHEEL);
    await settled(page);
  }
  const end = await snap(page);
  expect(end.camera).toEqual(start.camera);
  expect(picture.differs(await pixels(page))).toBe(false);
  expect(errors).toEqual([]);
});

test('the buttons, the edges toggle and the picker each change the picture', async ({ page }) => {
  test.setTimeout(LONG * 3);
  const errors = await open(page);
  const level = (): Promise<number> => page.evaluate(() => window.__metaExplorer!.camera!.level);

  // zoom buttons, about the centre
  await page.getByTestId('mx-out').click();
  await expect.poll(level, { timeout: LONG }).toBeCloseTo(0.5, 9);
  await settled(page);
  await expect(page.getByTestId('mx-readout')).toHaveText('level 0 → 1, 50%');
  await page.getByTestId('mx-out').click();
  await page.getByTestId('mx-out').click();
  await expect.poll(level, { timeout: LONG }).toBeCloseTo(1.5, 9);
  await page.getByTestId('mx-in').click();
  await expect.poll(level, { timeout: LONG }).toBeCloseTo(1, 9);
  await settled(page);
  await expect(page.getByTestId('mx-readout')).toHaveText('level 1 → 2, 0%');

  // the hexagon edges
  const withEdges = await snap(page);
  const p0 = await pixels(page);
  await page.getByTestId('mx-edges').uncheck();
  await settled(page);
  const without = await snap(page);
  expect(without.vertexCount).toBeLessThan(withEdges.vertexCount);
  expect(new Set((await sample(page, -1)).map((g) => g.kind))).toEqual(new Set(['strand']));
  const p1 = await pixels(page);
  expect(p0.differs(p1)).toBe(true);
  await page.getByTestId('mx-edges').check();
  await settled(page);
  expect((await snap(page)).vertexCount).toBe(withEdges.vertexCount);
  expect(p0.differs(await pixels(page))).toBe(false);

  // reset goes back to the first tile
  const c = await centre(page);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + 120, c.y - 60, { steps: 4 });
  await page.mouse.up();
  await page.getByTestId('mx-reset').click();
  await expect.poll(async () => (await snap(page)).camera, { timeout: LONG }).toEqual({ level: 0, x: 0, y: 0 });
  await settled(page);
  const home = await pixels(page);
  const lines0 = (await sample(page, 300, 'strand')).map((g) => g.at);

  // another combination from the picker: other lines
  await page.getByRole('button', { name: 'Theta: next pairing' }).click();
  await expect(page.getByTestId('mx-host')).toHaveAttribute('data-combo', '120000001');
  await expect(page).toHaveURL(/combo=120000001/);
  await settled(page);
  const s = await snap(page);
  expect(s.combo).toBe('120000001');
  expect(s.camera).toEqual({ level: 0, x: 0, y: 0 });
  expect((await sample(page, 300, 'strand')).map((g) => g.at)).not.toEqual(lines0);
  expect(home.differs(await pixels(page))).toBe(true);
  // and what is drawn is that combination's frame
  const frame = moduleFrame(s, c.w, c.h);
  const strands = await sample(page, -1, 'strand');
  const firstOf = new Map<string, SegmentSample>();
  for (const g of strands) if (!firstOf.has(`${g.cluster}|${g.line}`)) firstOf.set(`${g.cluster}|${g.line}`, g);
  const nth = new Map<string, number>();
  let checked = 0, off = 0;
  for (const l of frame.lines) {
    if (!l.ends) continue;
    const n = nth.get(l.cluster) ?? 0;
    nth.set(l.cluster, n + 1);
    const g = firstOf.get(`${l.cluster}|${n}`)!;
    off = Math.max(off, Math.hypot(g.at[0] - s.camera.x - l.xy[0], g.at[1] - s.camera.y - l.xy[1]));
    checked++;
  }
  expect(checked).toBeGreaterThan(40);
  expect(off).toBeLessThan(2e-5);
  expect(errors).toEqual([]);
});

test('the picker is the Explorer\'s, inline, and every change redraws at once', async ({ page }) => {
  test.setTimeout(LONG * 3);
  const errors = await open(page);
  const host = page.getByTestId('mx-host');
  const bar = page.getByTestId('mx-combo');
  await expect(bar.getByTestId('combo-bar')).toBeVisible();
  await expect(bar.getByTestId('combo-code')).toHaveAttribute('data-code', /023468/);
  await expect(bar.getByTestId('combo-tiles').locator('button, [role=button], svg').first()).toBeVisible();
  const seen = new Set<string>();
  const pictures: Pixels[] = [];
  const look = async (): Promise<void> => {
    await settled(page);
    const s = await snap(page);
    expect(s.combo).toBe(await host.getAttribute('data-combo'));
    expect(s.rule).toBe(await host.getAttribute('data-rule'));
    expect(s.camera).toEqual({ level: 0, x: 0, y: 0 });
    seen.add(`${s.rule}.${s.combo}`);
    pictures.push(await pixels(page));
  };
  await look();
  // a tile's pairing
  await page.getByRole('button', { name: 'Theta: next pairing' }).click();
  await expect(host).toHaveAttribute('data-combo', '120000001');
  await look();
  // the next combination of the rule, then a random one, then back one
  const code = async (): Promise<string> => (await bar.getByTestId('combo-code').getAttribute('data-code'))!;
  const before = await code();
  await bar.getByRole('button', { name: 'Next combination' }).click();
  await expect.poll(code).not.toBe(before);
  await look();
  await bar.getByRole('button', { name: 'Random' }).click();
  await look();
  await bar.getByRole('button', { name: 'Previous combination' }).click();
  await look();
  expect(seen.size).toBeGreaterThanOrEqual(4);
  for (let i = 1; i < pictures.length; i++) expect(pictures[i].differs(pictures[i - 1])).toBe(true);
  await expect(page).toHaveURL(new RegExp(`combo=${await host.getAttribute('data-combo')}`));
  // the preset sits beside it and sets the picker too
  await page.getByTestId('mx-preset-line').click();
  await expect(host).toHaveAttribute('data-combo', '010100000');
  await expect(bar.getByTestId('combo-code')).toHaveAttribute('data-code', /128/);
  await look();
  expect(errors).toEqual([]);
});

test('023468 keeps zooming out past level 4: no cap, a note while a level is built', async ({ page }) => {
  test.setTimeout(LONG * 6);
  const errors = await open(page);
  const c = await centre(page);
  await page.mouse.move(c.x, c.y);
  let building = false;
  const watch = async (): Promise<void> => { if (await page.getByTestId('mx-building').count()) building = true; };
  const levels: number[] = [];
  for (let i = 0; i < 10; i++) {
    await page.mouse.wheel(0, 0.5 / WHEEL);
    await watch();
    await settled(page);
    levels.push((await snap(page)).camera.level);
  }
  // each wheel step arrives: nothing stops it at level 4
  expect(levels[levels.length - 1]).toBeCloseTo(5, 5);
  for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeGreaterThan(levels[i - 1]);
  const s = await snap(page);
  expect(s.L).toBe(4);
  expect(s.building).toBeNull();
  expect(s.vertexCount).toBeGreaterThan(100_000);
  await expect(page.getByTestId('mx-readout')).toHaveText(/^level 4 → 5, /);
  await expect(page.getByTestId('mx-building')).toHaveCount(0);
  // circuits close inside supertiles on the way and fade; the hint names both kinds
  expect(s.stats.fading).toBeGreaterThan(0);
  expect(s.stats.minLineOpacity).toBeCloseTo(1 - s.t, 12);
  expect(s.stats.closed).toBeGreaterThan(0);
  await expect(page.getByTestId('mx-key')).toContainText('Each closed loop has its own colour.');
  // a zoom into a level that is not built yet waits there, on the last level's picture, under a note naming the level
  await page.mouse.wheel(0, 0.2 / WHEEL);
  const note = page.getByTestId('mx-building');
  const shown = await note.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false);
  if (shown || building) console.log('the building note was seen');
  if (shown && (await note.count())) {
    const text = await note.textContent().catch(() => null);
    if (text) expect(text).toMatch(/^Building level \d+…$/);
    expect((await snap(page)).vertexCount).toBeGreaterThan(0);
  }
  await settled(page);
  expect((await snap(page)).camera.level).toBeCloseTo(5.2, 5);
  expect((await snap(page)).L).toBe(5);
  expect(errors).toEqual([]);
});

/** How far the module's frame for this camera is from the strands the page has, and how many lines were compared. */
async function againstModule(page: Page, s: Snap, w: number, h: number): Promise<{ worst: number; lines: number; missing: number }> {
  const frame = moduleFrame(s, w, h);
  const mine = new Map<string, SegmentSample[]>();
  for (const g of await sample(page, -1, 'strand')) {
    const k = `${g.cluster}|${g.line}`;
    const list = mine.get(k);
    if (list) list.push(g); else mine.set(k, [g]);
  }
  let worst = 0, lines = 0, missing = 0;
  const nth = new Map<string, number>();
  for (const l of frame.lines) {
    if (!l.ends) continue;
    const n = nth.get(l.cluster) ?? 0;
    nth.set(l.cluster, n + 1);
    const segs = mine.get(`${l.cluster}|${n}`);
    if (!segs || segs.length !== l.xy.length / 2 - 1) { missing++; continue; }
    segs.forEach((g, i) => {
      worst = Math.max(worst, Math.hypot(g.at[0] - s.camera.x - l.xy[2 * i], g.at[1] - s.camera.y - l.xy[2 * i + 1]), Math.hypot(g.at[2] - s.camera.x - l.xy[2 * i + 2], g.at[3] - s.camera.y - l.xy[2 * i + 3]));
    });
    lines++;
  }
  return { worst, lines, missing };
}

test('Plain zoom holds the level and the morph: the wheel only scales, panning fills in, and Simplify resumes without a jump', async ({ page }) => {
  test.setTimeout(LONG * 8);
  const errors = await open(page, '?rule=128&combo=010100000');
  const c = await centre(page, 0.45, 0.55);
  await page.mouse.move(c.x, c.y);
  await wheel(page, 1.4, 4);
  const a = await snap(page);
  const marks = (await sample(page, 400, 'strand')).map((g) => ({ k: `${g.cluster}|${g.line}|${g.segment}`, at: g.at }));
  await page.getByTestId('mx-zoom-plain').click();
  await expect(page.getByTestId('mx-zoom-plain')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(c.x, c.y);
  await settled(page);
  expect((await snap(page)).plain).toBe(true);

  // the wheel: the same level, the same t, the same points; only the size changes
  for (const turn of [400, 400, -1100]) {
    const before = await snap(page);
    await page.mouse.wheel(0, turn);
    await settled(page);
    const s = await snap(page);
    expect(s.camera.level).toBe(a.camera.level);
    expect(s.t).toBe(a.t);
    expect(s.unit / before.unit).toBeCloseTo(Math.pow(1.0015, -turn), 6);
    // in the page: the marked segments, found again by supertile, line and segment, are where they were
    const { same, found } = await page.evaluate((wanted) => {
      const now = new Map(window.__metaExplorer!.sample(Infinity, 'strand').map((g) => [`${g.cluster}|${g.line}|${g.segment}`, g.at]));
      let same = 0, found = 0;
      for (const m of wanted) {
        const at = now.get(m.k);
        if (!at) continue;
        found++;
        if (at.every((v, i) => v === m.at[i])) same++;
      }
      return { same, found };
    }, marks);
    // a magnified picture is drawn with finer curves, so only the unmagnified ones are compared point for point
    if (s.curveUnit === a.curveUnit) { expect(found).toBeGreaterThan(100); expect(same).toBe(found); }
    await expect(page.getByTestId('mx-readout')).toHaveText(`level ${a.L} → ${a.L + 1}, ${Math.min(99, Math.floor(a.t * 100 + 1e-7))}%`);
    // what is drawn is still the module's frame for that level and t, at the new size (checked once: it is a large frame)
    if (turn === 400 && s.unit > a.unit * 0.5) {
      const m = await againstModule(page, s, c.w, c.h);
      expect(m.missing).toBe(0);
      expect(m.lines).toBeGreaterThan(30);
      expect(m.worst).toBeLessThan(2e-5);
    }
  }
  // zoomed out to less than half size, then panned: no part of the canvas is left without lines
  await page.mouse.wheel(0, 900);
  await settled(page);
  const far = await snap(page);
  expect(far.unit).toBeLessThan(a.unit * 0.45);
  expect(far.instanceCount).toBeGreaterThan(a.instanceCount);
  for (let i = 0; i < 3; i++) {
    await page.mouse.down();
    await page.mouse.move(c.x - 320, c.y - 150, { steps: 4 });
    await page.mouse.up();
    await page.mouse.move(c.x, c.y);
  }
  await settled(page);
  const panned = await snap(page);
  expect(panned.camera.level).toBe(a.camera.level);
  expect(Math.hypot(panned.camera.x - far.camera.x, panned.camera.y - far.camera.y)).toBeGreaterThan(5);
  const cells = await page.evaluate((scaleBase) => {
    const h = window.__metaExplorer!, cam = h.camera!, turn = h.turn, scale = h.unit * Math.pow(scaleBase, -h.t);
    const box = (document.querySelector('[data-testid=mx-canvas]') as HTMLElement).getBoundingClientRect();
    const seen = new Set<string>();
    for (const g of h.sample(Infinity, 'strand')) {
      const dx = (g.at[0] - cam.x) * scale, dy = (g.at[1] - cam.y) * scale;
      const x = box.width / 2 + Math.cos(turn) * dx - Math.sin(turn) * dy, y = box.height / 2 - (Math.sin(turn) * dx + Math.cos(turn) * dy);
      if (x >= 0 && y >= 0 && x < box.width && y < box.height) seen.add(`${Math.floor((x / box.width) * 6)},${Math.floor((y / box.height) * 4)}`);
    }
    return seen.size;
  }, SCALE);
  expect(cells).toBe(24);

  // back to Simplify: the same picture, and the wheel morphs again from there
  const held = await snap(page), picture = await pixels(page);
  await page.getByTestId('mx-zoom-simplify').click();
  await page.mouse.move(c.x, c.y);
  await settled(page);
  const resumed = await snap(page);
  expect(resumed.plain).toBe(false);
  expect(resumed.camera).toEqual(held.camera);
  expect(resumed.unit).toBe(held.unit);
  expect(picture.differs(await pixels(page))).toBe(false);
  await wheel(page, 0.3, 1);
  const on = await snap(page);
  expect(on.camera.level).toBeCloseTo(held.camera.level + 0.3, 5);
  expect(on.unit).toBe(held.unit);
  expect(errors).toEqual([]);
});


test('the cache panel stops at the first column that is an earlier one, and says how it repeats from there', async ({ page }) => {
  test.setTimeout(LONG * 5);
  const errors = await open(page, '?rule=128&combo=010100000');
  const c = await centre(page);
  await page.mouse.move(c.x, c.y);
  await wheel(page, 3.2, 7);
  await page.getByTestId('mx-cache-toggle').click();
  const panel = page.getByTestId('mx-cache');
  const tiles = page.getByTestId('mx-cached');
  const heads = page.getByTestId('mx-cache-head');
  const read = () => tiles.evaluateAll((els) => els.map((e) => ({ key: e.getAttribute('data-key')!, type: e.getAttribute('data-type')!, level: Number(e.getAttribute('data-level')), kind: e.getAttribute('data-kind')!, sameAs: e.getAttribute('data-same-as')!, original: e.getAttribute('data-original')!, pairs: e.getAttribute('data-pairs')!, text: e.textContent ?? '' })));
  // the infinite line: L3 is L1 again, so the table is the tile and L1 to L3
  await expect(panel).toHaveAttribute('data-repeat-level', '3', { timeout: LONG });
  await expect(panel).toHaveAttribute('data-repeat-same', '1');
  await expect(heads).toHaveText(['tile', 'L1', 'L2', 'L3: same as L1']);
  await expect(page.getByTestId('mx-cache-repeat')).toHaveText('From here it repeats every 2 levels.');
  await expect(page.getByTestId('mx-cache-all')).toHaveCount(0);
  expect(await tiles.count()).toBe(9 * 4);
  const list = await read();
  const by = new Map(list.map((t) => [t.key, t]));
  for (const t of list.filter((x) => x.level === 3)) {
    // every type of the last column has the pairing its type had at L1, and is labelled with the earliest of its kind
    const l1 = list.find((x) => x.level === 1 && x.type === t.type)!;
    expect(t.pairs).toBe(l1.pairs);
    expect(t.kind).toBe('same');
    const first = by.get(t.sameAs)!;
    expect(first.level).toBeLessThanOrEqual(1);
    expect(first.original).toBe('yes');
    expect(t.text).toContain(`same as ${first.level === 0 ? 'tile' : `L${first.level}`}`);
  }
  // ten levels on, the table is the same four columns: no copies added
  await page.mouse.move(c.x, c.y);
  await wheel(page, 7, 14);
  expect((await snap(page)).camera.level).toBeGreaterThan(10);
  await expect(heads).toHaveText(['tile', 'L1', 'L2', 'L3: same as L1']);
  expect(await tiles.count()).toBe(9 * 4);

  // 128 · 000000000: every type is the same from L1 on, so it stops at L2
  await page.goto('meta.html?rule=128&combo=000000000');
  await settled(page);
  const now = await centre(page);
  await page.mouse.move(now.x, now.y);
  await wheel(page, 2.2, 5);
  await page.getByTestId('mx-cache-toggle').click();
  await expect(page.getByTestId('mx-cache')).toHaveAttribute('data-repeat-level', '2', { timeout: LONG });
  await expect(page.getByTestId('mx-cache-head')).toHaveText(['tile', 'L1', 'L2: same as L1']);
  await expect(page.getByTestId('mx-cache-repeat')).toHaveText('From here it repeats every level.');

  // 023468 · 110000001: nothing repeats, so every level built is a column
  await page.goto('meta.html?rule=023468&combo=110000001');
  await settled(page);
  const here = await centre(page);
  await page.mouse.move(here.x, here.y);
  await wheel(page, 2.2, 5);
  await page.getByTestId('mx-cache-toggle').click();
  const grows = page.getByTestId('mx-cache');
  await expect.poll(async () => Number(await grows.getAttribute('data-columns')), { timeout: LONG }).toBeGreaterThanOrEqual(4);
  await expect(grows).toHaveAttribute('data-repeat-level', '');
  await expect(page.getByTestId('mx-cache-repeat')).toHaveCount(0);
  await expect(page.getByTestId('mx-cache-sum')).toContainText('each compared with every other');
  await expect(page.getByTestId('mx-cache-head').first()).toHaveText('tile');
  const before = Number(await grows.getAttribute('data-columns'));
  await page.mouse.move(here.x, here.y);
  await wheel(page, 1, 2);
  await expect.poll(async () => Number(await grows.getAttribute('data-columns')), { timeout: LONG }).toBeGreaterThan(before);
  expect(errors).toEqual([]);
});

test('Straight draws every line as straight segments, through the morph, and Curved brings the curves back', async ({ page }) => {
  test.setTimeout(LONG * 4);
  const errors = await open(page);
  const c = await centre(page);
  await page.mouse.move(c.x, c.y);
  await wheel(page, 1.4, 4);
  const curved = await pixels(page);
  const curvedCount = (await snap(page)).vertexCount;
  await page.getByTestId('mx-lines-straight').click();
  await expect.poll(async () => (await snap(page)).straight).toBe(true);
  await expect.poll(async () => (await snap(page)).vertexCount, { timeout: LONG }).toBeLessThan(curvedCount / 2);
  await page.mouse.move(c.x, c.y);
  await settled(page);
  expect(curved.differs(await pixels(page))).toBe(true);
  for (const step of [0, 0.35, 0.35, 0.5]) {
    if (step) await wheel(page, step, 1);
    const s = await snap(page);
    // one segment a child line: no curve is sampled
    const pieces = new Map<string, number>();
    for (const g of await sample(page, -1, 'strand')) pieces.set(`${g.cluster}|${g.line}|${g.piece}`, (pieces.get(`${g.cluster}|${g.line}|${g.piece}`) ?? 0) + 1);
    expect(pieces.size).toBeGreaterThan(200);
    expect([...pieces.values()].every((n) => n === 1)).toBe(true);
    const m = await againstModule(page, s, c.w, c.h);
    expect(m.missing).toBe(0);
    expect(m.lines).toBeGreaterThan(50);
    expect(m.worst).toBeLessThan(2e-5);
  }
  expect((await snap(page)).camera.level).toBeCloseTo(2.6, 5);
  // the camera is kept when the style changes, and the curves come back as they were
  const before = await snap(page);
  await page.getByTestId('mx-lines-curved').click();
  await expect.poll(async () => (await snap(page)).vertexCount, { timeout: LONG }).toBeGreaterThan(before.vertexCount * 2);
  await settled(page);
  const after = await snap(page);
  expect(after.straight).toBe(false);
  expect(after.camera).toEqual(before.camera);
  const m = await againstModule(page, after, c.w, c.h);
  expect(m.missing).toBe(0);
  expect(m.worst).toBeLessThan(2e-5);
  expect(errors).toEqual([]);
});

// last in the file: it draws tens of thousands of supertiles, and a browser drawing in software can be slow to start the next test after it
test.describe('Plain zoom, far out', () => {
  // a small window: the supertiles in view grow with its area and with the square of the zoom, and CI draws them in software
  test.use({ viewport: { width: 560, height: 520 } });

  test('Plain zoom has no end: out to a fortieth of the size, drawn as it arrives and counted, and back', async ({ page }) => {
    test.setTimeout(LONG * 8);
    const errors = await open(page, '?rule=128&combo=010100000');
    const c = await centre(page);
    await page.mouse.move(c.x, c.y);
    await wheel(page, 0.2, 1);
    const a = await snap(page);
    await page.getByTestId('mx-zoom-plain').click();
    // in a window this small the click may have scrolled the page: find the canvas again
    await page.getByTestId('mx-canvas').scrollIntoViewIfNeeded();
    const now = await centre(page);
    await page.mouse.move(now.x, now.y);
    await settled(page);
    expect((await snap(page)).plain).toBe(true);
    // the count is on screen only while the view fills: note every value it shows
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as never as { __drawing: string[] }).__drawing = seen;
      new MutationObserver(() => {
        const el = document.querySelector('[data-testid=mx-drawing]');
        if (el?.textContent && seen[seen.length - 1] !== el.textContent) seen.push(el.textContent);
      }).observe(document.querySelector('[data-testid=mx-controls]')!, { childList: true, subtree: true, characterData: true });
    });
    await page.mouse.wheel(0, Math.log(40) / Math.log(1.0015));
    const note = page.getByTestId('mx-drawing');
    await expect.poll(async () => (await snap(page)).unit, { timeout: LONG }).toBeLessThan(a.unit / 39);
    await settled(page);
    const tiny = await snap(page);
    // not refused: the size asked for, the level and the morph as they were, and everything the view takes in
    expect(tiny.unit).toBeCloseTo(a.unit / 40, 4);
    expect(tiny.camera.level).toBe(a.camera.level);
    expect(tiny.t).toBe(a.t);
    expect(tiny.instanceCount).toBeGreaterThan(40 * a.instanceCount);
    const shown = await page.evaluate(() => (window as never as { __drawing: string[] }).__drawing);
    expect(shown.length).toBeGreaterThan(1);
    for (const text of shown) expect(text).toMatch(/^Drawing [\d,]+ supertiles…$/);
    const counts = shown.map((text) => Number(text.replace(/[^\d]/g, '')));
    // it counts up, and ends short of or at what is drawn
    expect(counts[counts.length - 1]).toBeGreaterThan(counts[0]);
    expect(counts[counts.length - 1]).toBeLessThanOrEqual(tiny.instanceCount);
    await expect(note).toHaveCount(0);
    await expect(page.getByTestId('mx-zoom-end')).toHaveCount(0);
    console.log(`Plain zoom at a fortieth, ${c.w}×${c.h} canvas: ${tiny.instanceCount} supertiles (${a.instanceCount} at full size), ${tiny.vertexCount} vertices a frame`);
    // and back in, past the page's own size
    await page.mouse.wheel(0, -Math.log(60) / Math.log(1.0015));
    await settled(page);
    const big = await snap(page);
    expect(big.unit).toBeCloseTo(a.unit * 1.5, 3);
    expect(big.instanceCount).toBeLessThan(a.instanceCount + 5);
    expect(big.camera.level).toBe(a.camera.level);
    expect(errors).toEqual([]);
  });
});
