import { expect, test, type Page } from '@playwright/test';
import { SCALE } from '../src/pages/metaExplorer';
import type { MetaHook } from '../src/pages/metaExplorer/view/metaView';

/**
 * Meta Explorer, following a strand: a tap on a line starts a rainbow trail
 * there, the view follows its head, and both keep to the same strand
 * through level switches. The checks read `window.__metaExplorer`: the trail
 * and the strands as the floats the GPU has, and the head's place on screen.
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
test.setTimeout(300_000);
const WHEEL = Math.log(1.0015) / Math.log(SCALE);
declare global { interface Window { __metaExplorer?: MetaHook } }

const LINE = '?rule=128&combo=010100000';
const START = '?rule=023468&combo=110000001';

async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => { const h = window.__metaExplorer; return !!h && h.camera !== null && h.vertexCount > 0 && !h.busy; }, null, { timeout: LONG });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
}

async function open(page: Page, query: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text()) && !m.location().url.endsWith('favicon.ico')) errors.push(m.text()); });
  await page.goto(`meta.html${query}`);
  await settled(page);
  return errors;
}

interface Spot { x: number; y: number; fx: number; fy: number; key: string; index: number; loop: boolean }

/** A point on a drawn line near the middle of the canvas: where to click (page pixels), the same point in the level's frame, and the line a tap there picks. */
async function lineNearCentre(page: Page, kind: 'strand' | 'loop' = 'strand'): Promise<Spot> {
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  const spot = await page.evaluate(([k]) => {
    const h = window.__metaExplorer!;
    const w = document.querySelector<HTMLCanvasElement>('[data-testid=mx-canvas]')!.getBoundingClientRect();
    let best: { d: number; x: number; y: number; fx: number; fy: number } | null = null;
    for (const s of h.sample(Infinity, k as never)) {
      const fx = (s.at[0] + s.at[2]) / 2, fy = (s.at[1] + s.at[3]) / 2;
      const p = h.toCanvas(fx, fy);
      if (!p) continue;
      const d = Math.hypot(p.x - w.width / 2, p.y - w.height / 2);
      // clear of the middle itself, where two lines can meet
      if (d > 30 && (!best || d < best.d)) best = { d, x: p.x, y: p.y, fx, fy };
    }
    if (!best) return null;
    const hit = h.lineAt(best.x, best.y);
    return hit ? { x: best.x, y: best.y, fx: best.fx, fy: best.fy, key: hit.key, index: hit.index, loop: hit.loop } : null;
  }, [kind] as const);
  expect(spot).not.toBeNull();
  return { ...spot!, x: box.x + spot!.x, y: box.y + spot!.y };
}

interface TrailRead {
  trail: MetaHook['trail'];
  head: { x: number; y: number } | null;
  level: number;
  t: number;
  camera: { x: number; y: number };
  /** Trail segments, and how far the worst of their ends is from the nearest strand (or closed-circuit) segment drawn. */
  segments: number;
  offLine: number;
  /** The end of the trail with the least trail coordinate, in the level's frame. */
  first: { x: number; y: number } | null;
  tauSpan: number;
  /** The trail's drawn length, in sides of a hexagon of the level shown. */
  length: number;
  size: { w: number; h: number };
}

const read = (page: Page): Promise<TrailRead> => page.evaluate(() => {
  const h = window.__metaExplorer!;
  const w = document.querySelector<HTMLCanvasElement>('[data-testid=mx-canvas]')!.getBoundingClientRect();
  const lines = [...h.sample(Infinity, 'strand' as never), ...h.sample(Infinity, 'loop' as never)].map((s) => s.at);
  const segs = h.trailSegments();
  let offLine = 0, first: { x: number; y: number; tau: number } | null = null, lo = Infinity, hi = -Infinity, length = 0;
  for (const g of segs) {
    length += Math.hypot(g.at[2] - g.at[0], g.at[3] - g.at[1]);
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
      if (!first || g.tau[e] < first.tau) first = { x, y, tau: g.tau[e] };
      lo = Math.min(lo, g.tau[e]); hi = Math.max(hi, g.tau[e]);
    }
  }
  return { trail: h.trail, head: h.head(), level: h.level, t: h.t, camera: { x: h.camera!.x, y: h.camera!.y }, segments: segs.length, offLine, first, tauSpan: segs.length ? hi - lo : 0, length, size: { w: w.width, h: w.height } };
});

const lines = async (page: Page): Promise<number> => page.evaluate(() => window.__metaExplorer?.trail?.lines ?? 0);
/** What the trail is doing, from the hook: nothing on the page says it in words. */
const doing = async (page: Page): Promise<string> => page.evaluate(() => {
  const t = window.__metaExplorer?.trail;
  return !t ? 'none' : t.status !== 'walking' ? t.status : !t.here ? 'elsewhere' : t.offscreen ? 'offscreen' : 'walking';
});
const levelShown = async (page: Page): Promise<number> => page.evaluate(() => Math.floor(window.__metaExplorer!.camera!.level));
const untilLines = (page: Page, n: number): Promise<unknown> => page.waitForFunction((want) => (window.__metaExplorer?.trail?.lines ?? 0) >= want, n, { timeout: LONG });

/** The colour of the canvas at a point of the page. */
async function pixel(page: Page, x: number, y: number): Promise<[number, number, number]> {
  const shot = await page.screenshot({ clip: { x: Math.round(x) - 1, y: Math.round(y) - 1, width: 3, height: 3 } });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 3; c.height = 3;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(1, 1, 1, 1).data;
    return [d[0], d[1], d[2]] as [number, number, number];
  }, shot.toString('base64'));
}

for (const [name, query] of [['128 · 010100000', LINE], ['023468 · 110000001', START]] as const) {
  test(`${name}: a tap starts a trail on the tapped line and the view follows its head`, async ({ page }) => {
    const errors = await open(page, query);
    expect(await doing(page)).toBe('none');
    await expect(page.getByTestId('mx-trace')).toHaveCount(0);
    await expect(page.getByTestId('mx-follow')).toBeChecked();
    await expect(page.getByTestId('mx-trace-clear')).toBeDisabled();
    const spot = await lineNearCentre(page);
    await page.mouse.click(spot.x, spot.y);
    await untilLines(page, 6);
    await expect.poll(() => doing(page)).toBe('walking');
    expect(await levelShown(page)).toBe(0);
    await expect(page.getByTestId('mx-trace-clear')).toBeEnabled();
    const r = await read(page);
    expect(r.trail!.status).toBe('walking');
    expect(r.segments).toBeGreaterThan(5);
    // the trail is drawn from strand geometry: every end of it lies on a drawn strand
    expect(r.offLine).toBeLessThan(1e-3);
    // it starts at the tap
    expect(Math.hypot(r.first!.x - spot.fx, r.first!.y - spot.fy)).toBeLessThan(0.05);
    // the view catches the head up and keeps it near the middle
    await expect.poll(async () => { const q = await read(page); return Math.hypot(q.head!.x - q.size.w / 2, q.head!.y - q.size.h / 2); }, { timeout: LONG }).toBeLessThan(100);
    const moved = await read(page);
    expect(Math.hypot(moved.camera.x - spot.fx, moved.camera.y - spot.fy)).toBeGreaterThan(2);
    expect(errors).toEqual([]);
  });

  test(`${name}: the trail and the view keep to the strand through level switches`, async ({ page }) => {
    const errors = await open(page, query);
    // slow, so that the head's own travel between two readings is small
    await page.getByTestId('mx-pace').fill('3');
    await expect(page.getByTestId('mx-pace-value')).toHaveText('3 lines/s');
    const spot = await lineNearCentre(page);
    await page.mouse.click(spot.x, spot.y);
    await untilLines(page, 2);
    const box = (await page.getByTestId('mx-canvas').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const top = query === LINE ? 2.4 : 1.4;
    test.setTimeout(900_000);
    const steps = Math.round(top / 0.2);
    const seen = new Set<number>();
    let worstOff = 0;
    // walking: zoom out through the levels and back
    for (const dir of [1, -1]) {
      for (let i = 0; i < steps; i++) {
        await page.mouse.wheel(0, (dir * 0.2) / WHEEL);
        await settled(page);
        const r = await read(page);
        seen.add(r.level);
        expect(r.trail!.status).toBe('walking');
        expect(r.segments).toBeGreaterThan(0);
        // still strand geometry, at every level and every stage of the morph
        expect(r.offLine).toBeLessThan(1e-3);
        expect(r.head).not.toBeNull();
        worstOff = Math.max(worstOff, Math.hypot(r.head!.x - r.size.w / 2, r.head!.y - r.size.h / 2));
      }
    }
    expect([...seen].sort()).toEqual(query === LINE ? [0, 1, 2] : [0, 1]);
    // the view keeps the head near the middle the whole way
    expect(worstOff).toBeLessThan(200);
    await expect.poll(() => doing(page)).toBe('walking');
    expect(await levelShown(page)).toBe(0);

    // held still (a pointer down pauses the walk and the pan), the head is one point of the picture:
    // zooming about it in tenths of a level moves it a few pixels a step, and no further at a level switch
    await expect.poll(async () => { const q = await read(page); return Math.hypot(q.head!.x - q.size.w / 2, q.head!.y - q.size.h / 2); }, { timeout: LONG }).toBeLessThan(60);
    const start = await read(page);
    await page.mouse.move(box.x + start.head!.x, box.y + start.head!.y);
    await page.mouse.down();
    await page.waitForTimeout(800);
    const fine = Math.round(top / 0.1);
    let last = (await read(page)).head!;
    const held = (await read(page)).trail!.lines;
    let worstStep = 0, worstSwitch = 0, level = 0, switches = 0, worstOwn = 0, furthest = 0;
    // the zoom is about the pointer, so a head that has drifted d px from it is carried d × (the step's scale − 1) by the zoom alone
    const carried = Math.pow(SCALE, 0.1) - 1;
    for (const dir of [1, -1]) {
      for (let i = 0; i < fine; i++) {
        await page.mouse.wheel(0, (dir * 0.1) / WHEEL);
        await settled(page);
        const r = await read(page);
        expect(r.offLine).toBeLessThan(1e-3);
        const step = Math.hypot(r.head!.x - last.x, r.head!.y - last.y);
        const away = Math.max(Math.hypot(last.x - start.head!.x, last.y - start.head!.y), Math.hypot(r.head!.x - start.head!.x, r.head!.y - start.head!.y));
        furthest = Math.max(furthest, away);
        if (r.level === level) worstOwn = Math.max(worstOwn, step - away * carried);
        if (r.level !== level) { worstSwitch = Math.max(worstSwitch, step); switches++; } else worstStep = Math.max(worstStep, step);
        level = r.level; last = r.head!;
      }
    }
    expect((await read(page)).trail!.lines).toBe(held);
    expect(switches).toBe(query === LINE ? 4 : 2);
    console.log(`${name}: head moves at most ${worstStep.toFixed(2)} px a step inside a level (${worstOwn.toFixed(2)} px beyond what the zoom carries it, up to ${furthest.toFixed(0)} px from the pointer), ${worstSwitch.toFixed(2)} px across a level switch`);
    expect(worstOwn).toBeLessThan(40);
    expect(worstSwitch).toBeLessThan(worstStep + 3);
    await page.mouse.move(box.x + 5, box.y + box.height - 5);
    await page.mouse.up();
    expect(errors).toEqual([]);
  });
}

test('Follow off: the view stays, the tapped line is coloured, and Clear takes the trail away', async ({ page }) => {
  const errors = await open(page, LINE);
  await page.getByTestId('mx-follow').uncheck();
  const spot = await lineNearCentre(page);
  const before = await read(page);
  await page.mouse.click(spot.x, spot.y);
  await untilLines(page, 3);
  await settled(page);
  const r = await read(page);
  expect(r.camera).toEqual(before.camera);
  expect(r.offLine).toBeLessThan(1e-3);
  expect(['walking', 'offscreen']).toContain(await doing(page));
  expect(await levelShown(page)).toBe(0);
  // a pixel of the trail: saturated, where the plain line was not
  const at = await page.evaluate(() => {
    const h = window.__metaExplorer!;
    const g = h.trailSegments();
    const s = g[Math.floor(g.length / 2)];
    const p = h.toCanvas((s.at[0] + s.at[2]) / 2, (s.at[1] + s.at[3]) / 2)!;
    const b = document.querySelector<HTMLCanvasElement>('[data-testid=mx-canvas]')!.getBoundingClientRect();
    return { x: b.left + p.x, y: b.top + p.y };
  });
  const lit = await pixel(page, at.x, at.y);
  expect(Math.max(...lit) - Math.min(...lit)).toBeGreaterThan(90);
  // with Follow off the walk stops where it leaves the view
  await page.waitForFunction(() => window.__metaExplorer?.trail?.offscreen === true, null, { timeout: LONG });
  const stopped = await lines(page);
  await page.waitForTimeout(700);
  expect(await lines(page)).toBe(stopped);
  expect(await doing(page)).toBe('offscreen');
  await page.getByTestId('mx-trace-clear').click();
  await expect.poll(() => doing(page)).toBe('none');
  await settled(page);
  expect((await read(page)).segments).toBe(0);
  const plain = await pixel(page, at.x, at.y);
  expect(Math.max(...plain) - Math.min(...plain)).toBeLessThan(40);
  expect(errors).toEqual([]);
});

test('a pointer held down pauses the walk; Hold, Full speed and Damping do what they say', async ({ page }) => {
  const errors = await open(page, LINE);
  const spot = await lineNearCentre(page);
  await page.mouse.click(spot.x, spot.y);
  await untilLines(page, 4);
  // held: no walking, and the drag moves the view
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.7);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height * 0.7 + 40, { steps: 4 });
  await page.waitForTimeout(300);
  const held = await lines(page);
  await page.waitForTimeout(800);
  expect(await lines(page)).toBe(held);
  const away = await read(page);
  expect(Math.hypot(away.head!.x - away.size.w / 2, away.head!.y - away.size.h / 2)).toBeGreaterThan(40);
  await page.mouse.up();
  await untilLines(page, held + 6);
  // released: the view comes back to the head
  await expect.poll(async () => { const r = await read(page); return Math.hypot(r.head!.x - r.size.w / 2, r.head!.y - r.size.h / 2); }, { timeout: LONG }).toBeLessThan(140);

  // Hold: the trail is cut to that many lines behind the head (a line is at most about 1.3 sides long)
  const whole = await read(page);
  expect(whole.length).toBeGreaterThan(5 * 1.3 + 1.5);
  await page.getByTestId('mx-hold').fill('5');
  await untilLines(page, (await lines(page)) + 8);
  const short = await read(page);
  expect(short.length).toBeLessThan(5 * 1.3 + 1.5);
  expect(short.length).toBeGreaterThan(1.5);
  expect(short.offLine).toBeLessThan(1e-3);
  await page.getByTestId('mx-hold').fill('0');

  // Full speed: many times the default pace
  await page.getByTestId('mx-damping').fill('-1');
  const from = await lines(page);
  await page.getByTestId('mx-pace-full').check();
  await expect(page.getByTestId('mx-pace')).toHaveCount(0);
  await page.waitForTimeout(1500);
  await page.getByTestId('mx-pace-full').uncheck();
  const fast = (await lines(page)) - from;
  expect(fast).toBeGreaterThan(24 * 1.5 * 2);
  await expect(page.getByTestId('mx-pace-value')).toHaveText('24 lines/s');
  // with Follow off the view comes to rest, and what is loaded then is what the trail is drawn over
  await page.getByTestId('mx-follow').uncheck();
  await settled(page);
  const after = await read(page);
  expect(after.trail!.status).toBe('walking');
  expect(after.offLine).toBeLessThan(1e-3);
  expect(errors).toEqual([]);
});

test('023468 · 110000001: a circuit that closes is walked once round and then drawn in one colour', async ({ page }) => {
  test.setTimeout(600_000);
  const errors = await open(page, START);
  // circuits of this combination first close inside level-4 supertiles: at level 3 they are the fading loops
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 16; i++) { await page.mouse.wheel(0, 0.2 / WHEEL); await settled(page); }
  const at = await read(page);
  expect(at.level).toBe(3);
  await page.getByTestId('mx-pace-full').check();
  const spot = await lineNearCentre(page, 'loop');
  expect(spot.loop).toBe(true);
  await page.mouse.click(spot.x, spot.y);
  await page.waitForFunction(() => window.__metaExplorer?.trail?.status === 'closed', null, { timeout: LONG });
  await expect.poll(() => doing(page), { timeout: LONG }).toBe('closed');
  expect(await levelShown(page)).toBe(3);
  await settled(page);
  const r = await read(page);
  expect(r.offLine).toBeLessThan(1e-3);
  // the whole lap is lit: its trail coordinates run over every line of it
  expect(r.tauSpan).toBeCloseTo(r.trail!.lines, 4);
  const count = r.trail!.lines;
  await page.waitForTimeout(600);
  expect(await lines(page)).toBe(count);
  // a level up the circuit has no line: nothing is drawn of it
  for (let i = 0; i < 5; i++) { await page.mouse.wheel(0, 0.2 / WHEEL); await settled(page); }
  const up = await read(page);
  expect(up.level).toBe(4);
  expect(up.segments).toBe(0);
  expect(errors).toEqual([]);
});

test('128 · 010100000: following goes on past where the root has to move, with the trail still on the line', async ({ page }) => {
  test.setTimeout(900_000);
  const errors = await open(page, LINE);
  // out to level 2, where a line is a longer step, and at full speed
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 2.3 / (Math.log(1.0015) / Math.log(Math.sqrt(4 + Math.sqrt(15)))));
  await settled(page);
  await page.getByTestId('mx-pace-full').check();
  const spot = await lineNearCentre(page);
  await page.mouse.click(spot.x, spot.y);
  await untilLines(page, 6);
  const roots = (): Promise<number> => page.evaluate(() => window.__metaExplorer!.roots);
  expect(await roots()).toBe(0);
  // the view follows the head until the root has moved under it three times: some 120 units, where it used to stop at 3,000
  const seen: { roots: number; lines: number; camera: number; offLine: number; head: number }[] = [];
  for (let want = 1; want <= 3; want++) {
    await page.waitForFunction((n) => window.__metaExplorer!.roots >= n, want, { timeout: 280_000 });
    await page.waitForFunction(() => { const h = window.__metaExplorer!; return h.trailSegments().length > 0 && h.head() !== null; }, null, { timeout: LONG });
    const r = await read(page);
    seen.push({ roots: await roots(), lines: r.trail!.lines, camera: Math.hypot(r.camera.x, r.camera.y), offLine: r.offLine, head: Math.hypot(r.head!.x - r.size.w / 2, r.head!.y - r.size.h / 2) });
    expect(r.trail!.status).toBe('walking');
    // the trail, in the new frames, still lies on the drawn line, and the camera is back near the frame's origin
    expect(r.segments).toBeGreaterThan(5);
    expect(r.offLine).toBeLessThan(1e-3);
    // (the root moves when the camera is 40 out; the walk goes on at full speed while this is read)
    expect(Math.hypot(r.camera.x, r.camera.y)).toBeLessThan(90);
  }
  console.log(`following the line across moves of the root: ${JSON.stringify(seen)}`);
  // and it is still going: more lines after the last move; at the usual pace the view catches the head up again
  const after = seen[2].lines;
  await untilLines(page, after + 20);
  await page.getByTestId('mx-pace-full').uncheck();
  // (read lightly: the full reading measures thousands of trail segments against every line, and holds the page up while it does)
  const ahead = (): Promise<number> => page.evaluate(() => {
    const h = window.__metaExplorer!, head = h.head();
    const w = document.querySelector<HTMLCanvasElement>('[data-testid=mx-canvas]')!.getBoundingClientRect();
    return head ? Math.hypot(head.x - w.width / 2, head.y - w.height / 2) : Infinity;
  });
  await expect.poll(ahead, { timeout: LONG * 2, intervals: [500] }).toBeLessThan(160);
  expect(seen[2].lines).toBeGreaterThan(seen[0].lines);
  await expect(page.getByTestId('mx-far')).toHaveCount(0);
  expect(errors).toEqual([]);
});
