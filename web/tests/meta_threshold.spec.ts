import { expect, test, type Page } from '@playwright/test';

/**
 * Meta Explorer, at the threshold between two levels. The last frame of the
 * morph from L to L + 1 and the first frame of the morph from L + 1 to L + 2
 * must be the same picture: the same lines in the same places, the same
 * hexagon edges, the same colours.
 *
 * The wheel is turned in the browser to just under a whole level and then
 * just over it, with the cursor in several places. Either side, the page's
 * hook gives every drawn segment from the floats the GPU has; they are put
 * on screen here the way the vertex shader does it, and matched:
 *
 *  - camera: each line drawn before has a line after with both ends within
 *    0.5 px of its own, and the other way round;
 *  - resample: along the whole of each matched line the two polylines are
 *    within 0.5 px of each other;
 *  - set: the same number of lines either side, none unmatched;
 *  - edges: the hexagon edges either side lie on each other;
 *  - style: a matched line is open on both sides or closed on both, in the
 *    same colour.
 *
 * and two screenshots either side are compared pixel by pixel.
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
/** How far either side of the whole level, in levels. */
const EPS = 1e-5;

interface Line { readonly xy: number[]; readonly open: boolean; readonly colour: string }
interface Side { readonly level: number; readonly lines: Line[]; readonly edges: number[][]; readonly w: number; readonly h: number }

async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => { const h = (window as never as { __metaExplorer?: { camera: unknown; vertexCount: number; busy: boolean } }).__metaExplorer; return !!h && h.camera !== null && h.vertexCount > 0 && !h.busy; }, null, { timeout: LONG });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
}

/** Everything drawn at full or nearly full opacity, in canvas pixels: lines split into the pieces the level draws them in, and edge segments. */
const capture = (page: Page): Promise<Side> => page.evaluate((scaleBase) => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const h = (window as any).__metaExplorer;
  const cv = document.querySelector('[data-testid=mx-canvas]') as HTMLCanvasElement;
  const box = cv.getBoundingClientRect();
  const cam = h.camera, turn: number = h.turn ?? 0, scale = h.unit * Math.pow(scaleBase, -h.t);
  const put = (x: number, y: number): [number, number] => {
    const dx = (x - cam.x) * scale, dy = (y - cam.y) * scale;
    return [box.width / 2 + Math.cos(turn) * dx - Math.sin(turn) * dy, box.height / 2 - (Math.sin(turn) * dx + Math.cos(turn) * dy)];
  };
  const near = (x: number, y: number): boolean => x > -40 && y > -40 && x < box.width + 40 && y < box.height + 40;
  const lines: any[] = [];
  // just under a whole level a line is a whole strand; just over, it is one child line: `samples` segments of its strand or circuit
  const whole = h.t > 0.5;
  for (const kind of ['strand', 'loop']) {
    const by = new Map<string, any[]>();
    for (const g of h.sample(Infinity, kind)) {
      if (g.opacity < 0.5) continue;
      const k = `${g.cluster}|${g.line}`;
      const list = by.get(k);
      if (list) list.push(g); else by.set(k, [g]);
    }
    for (const segs of by.values()) {
      // the child lines: by the hook's piece number, or (before it had one) every `samples` segments
      const parts: any[][] = [];
      if (whole) parts.push(segs);
      else if (segs[0].piece === undefined) for (let at = 0; at < segs.length; at += h.samples) parts.push(segs.slice(at, at + h.samples));
      else for (const g of segs) { if (parts.length && parts[parts.length - 1][0].piece === g.piece) parts[parts.length - 1].push(g); else parts.push([g]); }
      for (const part of parts) {
        const xy: number[] = [...put(part[0].at[0], part[0].at[1])];
        for (const g of part) xy.push(...put(g.at[2], g.at[3]));
        if (!near(xy[0], xy[1]) && !near(xy[xy.length - 2], xy[xy.length - 1])) continue;
        lines.push({ xy, open: part[0].open, colour: part[0].colour ? part[0].colour.join(',') : part[0].open ? 'open' : '?' });
      }
    }
  }
  const edges: number[][] = [];
  for (const kind of ['inner', 'outline']) for (const g of h.sample(Infinity, kind)) {
    if (g.opacity < 0.5) continue;
    const a = put(g.at[0], g.at[1]), b = put(g.at[2], g.at[3]);
    if (near(a[0], a[1]) || near(b[0], b[1])) edges.push([a[0], a[1], b[0], b[1]]);
  }
  return { level: cam.level, lines, edges, w: box.width, h: box.height };
}, SCALE);

/** Distance from a point to a polyline (x, y per point). */
function toPolyline(px: number, py: number, xy: number[]): number {
  let best = Infinity;
  for (let i = 0; i + 3 < xy.length; i += 2) {
    const ax = xy[i], ay = xy[i + 1], bx = xy[i + 2], by = xy[i + 3];
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const u = len > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(px - ax - u * dx, py - ay - u * dy));
  }
  return best;
}

interface Verdict { lines: number; after: number; unmatched: number; endJump: number; curveGap: number; edgeGap: number; edges: number; styleChanged: number }

function compare(a: Side, b: Side): Verdict {
  const inside = (x: number, y: number): boolean => x > 30 && y > 60 && x < a.w - 30 && y < a.h - 80;
  const both = (l: Line): boolean => inside(l.xy[0], l.xy[1]) && inside(l.xy[l.xy.length - 2], l.xy[l.xy.length - 1]);
  const ends = (l: Line): [number, number, number, number] => [l.xy[0], l.xy[1], l.xy[l.xy.length - 2], l.xy[l.xy.length - 1]];
  let unmatched = 0, endJump = 0, curveGap = 0, styleChanged = 0, lines = 0;
  const pair = (from: Side, to: Side, count: boolean): void => {
    for (const l of from.lines) {
      if (!both(l)) continue;
      if (count) lines++;
      const [x1, y1, x2, y2] = ends(l);
      let best = Infinity, hit: Line | null = null;
      for (const m of to.lines) {
        const [u1, v1, u2, v2] = ends(m);
        const d = Math.min(Math.max(Math.hypot(x1 - u1, y1 - v1), Math.hypot(x2 - u2, y2 - v2)), Math.max(Math.hypot(x1 - u2, y1 - v2), Math.hypot(x2 - u1, y2 - v1)));
        if (d < best) { best = d; hit = m; }
      }
      endJump = Math.max(endJump, best);
      if (!hit || best > 0.5) { unmatched++; continue; }
      for (let i = 0; i < l.xy.length; i += 2) curveGap = Math.max(curveGap, toPolyline(l.xy[i], l.xy[i + 1], hit.xy));
      if (l.open !== hit.open || (l.colour !== '?' && hit.colour !== '?' && l.colour !== hit.colour)) styleChanged++;
    }
  };
  pair(a, b, true);
  pair(b, a, false);
  const after = b.lines.filter(both).length;
  // edges: every end of an edge segment on one side lies on an edge of the other
  let edgeGap = 0, edges = 0;
  const lay = (from: number[][], to: number[][]): void => {
    for (const e of from) for (const [x, y] of [[e[0], e[1]], [e[2], e[3]]]) {
      if (!inside(x, y)) continue;
      edges++;
      let best = Infinity;
      for (const f of to) best = Math.min(best, toPolyline(x, y, f));
      edgeGap = Math.max(edgeGap, best);
    }
  };
  lay(a.edges, b.edges);
  lay(b.edges, a.edges);
  return { lines, after, unmatched, endJump, curveGap, edgeGap, edges, styleChanged };
}

/** Pixels that differ between two screenshots of the canvas, away from the tools and the key, and the pixels with ink in the first. */
const pixelDiff = (page: Page, a: string, b: string): Promise<{ changed: number; ink: number }> => page.evaluate(async ([x, y]) => {
  const load = async (b64: string) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    return { w: img.width, h: img.height, d: g.getImageData(0, 0, img.width, img.height).data };
  };
  const A = await load(x), B = await load(y);
  let changed = 0, ink = 0;
  for (let i = 4 * A.w * 60; i < 4 * A.w * (A.h - 80); i += 4) {
    if (Math.abs(A.d[i] - B.d[i]) + Math.abs(A.d[i + 1] - B.d[i + 1]) + Math.abs(A.d[i + 2] - B.d[i + 2]) > 90) changed++;
    if (A.d[i] + A.d[i + 1] + A.d[i + 2] < 600) ink++;
  }
  return { changed, ink };
}, [a, b] as const);

const CASES = [
  ['the infinite line', '?rule=128&combo=010100000', [1, 2, 3]],
  ['023468 · 110000001', '?rule=023468&combo=110000001', [1, 2, 3]],
] as const;
const CURSORS = [[0.5, 0.5], [0.22, 0.3], [0.8, 0.72]] as const;

/** Curved lines with the cursor in each place, then straight lines with it in the second. */
const RUNS = [...CURSORS.map((at) => [at, false] as const), [CURSORS[1], true] as const];

for (const [name, query, levels] of CASES) for (const [[fx, fy], straight] of RUNS) {
  test(`the picture is the same either side of a whole level: ${name}, ${straight ? 'straight lines, ' : ''}cursor at ${fx}, ${fy}`, async ({ page }) => {
    test.setTimeout(LONG * 4);
    await page.goto(`meta.html${query}`);
    await settled(page);
    if (straight) {
      await page.getByTestId('mx-lines-straight').click();
      await page.waitForFunction(() => (window as never as { __metaExplorer: { straight: boolean } }).__metaExplorer.straight);
      await settled(page);
    }
    const box = (await page.getByTestId('mx-canvas').boundingBox())!;
    await page.mouse.move(box.x + box.width * fx, box.y + box.height * fy);
    let level = 0;
    const to = async (target: number): Promise<void> => { await page.mouse.wheel(0, (target - level) / WHEEL); level = target; await settled(page); };
    const shot = async (): Promise<string> => (await page.getByTestId('mx-canvas').screenshot()).toString('base64');
    const report: string[] = [];
    const worst: Verdict & { changed: number } = { lines: 0, after: 0, unmatched: 0, endJump: 0, curveGap: 0, edgeGap: 0, edges: 0, styleChanged: 0, changed: 0 };
    for (const L of levels) {
      await to(L - EPS);
      const a = await capture(page), sa = await shot();
      await to(L + EPS);
      const b = await capture(page), sb = await shot();
      expect(Math.floor(a.level)).toBe(L - 1);
      expect(Math.floor(b.level)).toBe(L);
      const v = compare(a, b), px = await pixelDiff(page, sa, sb);
      const kinds = [
        v.endJump > 0.5 ? `camera (line ends move ${v.endJump.toFixed(2)} px)` : '',
        v.curveGap > 0.5 ? `resample (curves ${v.curveGap.toFixed(2)} px apart)` : '',
        // a line with an end on the rim of the region compared can count on one side only; one without a partner is what matters
        v.unmatched > 0 || Math.abs(v.lines - v.after) > 2 ? `set (${v.lines} lines before, ${v.after} after, ${v.unmatched} unmatched)` : '',
        v.edgeGap > 0.5 ? `edges (${v.edgeGap.toFixed(2)} px apart)` : '',
        v.styleChanged > 0 ? `style (${v.styleChanged} lines change colour or width)` : '',
      ].filter(Boolean);
      report.push(`level ${L}: ${v.lines} lines, ${v.edges} edge ends; line ends ${v.endJump.toFixed(3)} px, curves ${v.curveGap.toFixed(3)} px, edges ${v.edgeGap.toFixed(3)} px; pixels changed ${px.changed} of ${px.ink} with ink; ${kinds.length ? `JUMPS: ${kinds.join('; ')}` : 'same picture'}`);
      expect.soft(v.lines, `level ${L}: lines in view`).toBeGreaterThan(3);
      expect.soft(v.edges, `level ${L}: edge ends in view`).toBeGreaterThan(20);
      worst.endJump = Math.max(worst.endJump, v.endJump); worst.curveGap = Math.max(worst.curveGap, v.curveGap); worst.edgeGap = Math.max(worst.edgeGap, v.edgeGap);
      worst.unmatched += v.unmatched + Math.max(0, Math.abs(v.lines - v.after) - 2); worst.styleChanged += v.styleChanged;
      worst.changed = Math.max(worst.changed, px.changed / Math.max(1, px.ink));
    }
    console.log(`${name}, cursor ${fx}, ${fy}\n  ${report.join('\n  ')}`);
    expect.soft(worst.endJump, 'camera: line ends either side of the threshold, px').toBeLessThan(0.5);
    expect.soft(worst.curveGap, 'resample: matched curves either side, px').toBeLessThan(0.5);
    expect.soft(worst.unmatched, 'set: lines drawn on one side only').toBe(0);
    expect.soft(worst.edgeGap, 'edges: hexagon edges either side, px').toBeLessThan(0.5);
    expect.soft(worst.styleChanged, 'style: lines whose colour or width changes').toBe(0);
    // a turned or shifted picture changes more pixels than it has ink; redrawn anti-aliased rims change a few per cent
    expect.soft(worst.changed, 'pixels changed, as a share of the pixels with ink').toBeLessThan(0.2);
  });
}
