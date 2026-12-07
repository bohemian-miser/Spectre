import { expect, test, type Page } from '@playwright/test';

/**
 * Meta Explorer: zooming out, moving, and zooming back in, over and over,
 * as a person does it (without waiting for the page between gestures),
 * always ends with the level drawn. A view that stays blank is a bug.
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

const SCALE = Math.sqrt(4 + Math.sqrt(15));
const WHEEL = Math.log(1.0015) / Math.log(SCALE);

interface Hook { camera: { level: number; x: number; y: number } | null; vertexCount: number; instanceCount: number; busy: boolean; debug?: () => unknown }
interface Now { level: number | null; busy: boolean; vertices: number; instances: number; debug: unknown }
const now = (page: Page): Promise<Now> => page.evaluate(() => {
  const h = (window as never as { __metaExplorer: Hook }).__metaExplorer;
  return { level: h.camera?.level ?? null, busy: h.busy, vertices: h.vertexCount, instances: h.instanceCount, debug: h.debug ? h.debug() : null };
});

/** Pixels of the canvas's middle that are not its background. */
async function ink(page: Page): Promise<number> {
  const raw = await page.getByTestId('mx-canvas').screenshot();
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    const at = (x: number, y: number): number[] => { const i = 4 * (y * img.width + x); return [d[i], d[i + 1], d[i + 2]]; };
    const back = at(3, img.height - 4);
    let n = 0;
    for (let y = Math.floor(img.height * 0.25); y < img.height * 0.75; y++) for (let x = Math.floor(img.width * 0.25); x < img.width * 0.75; x++) {
      const p = at(x, y);
      if (Math.abs(p[0] - back[0]) + Math.abs(p[1] - back[1]) + Math.abs(p[2] - back[2]) > 60) n++;
    }
    return n;
  }, raw.toString('base64'));
}

/** Wait until the page says it is done, or 90 s: then whatever it is, is what a person is left with. */
async function rest(page: Page): Promise<void> {
  await page.waitForFunction(() => { const h = (window as never as { __metaExplorer?: Hook }).__metaExplorer; return !!h && !h.busy; }, null, { timeout: 90_000 }).catch(() => undefined);
  await page.waitForTimeout(400);
}

for (const [name, query] of [['the infinite line', '?rule=128&combo=010100000'], ['023468 · 110000001', '']] as const) {
  test(`across level 3, over the edge of level 4 and straight back, then in to level 2: level 2 is drawn each time: ${name}`, async ({ page }) => {
    test.setTimeout(1_500_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`meta.html${query}`);
    await rest(page);
    const box = (await page.getByTestId('mx-canvas').boundingBox())!;
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    // gestures as they come from a hand: none waits for the page
    const wheel = async (levels: number, events = 6): Promise<void> => {
      for (let i = 0; i < events; i++) { await page.mouse.wheel(0, levels / events / WHEEL); await page.waitForTimeout(25); }
    };
    const across = async (dx: number, dy: number): Promise<void> => {
      await page.mouse.move(cx - dx / 2, cy - dy / 2);
      await page.mouse.down();
      await page.mouse.move(cx + dx / 2, cy + dy / 2, { steps: 3 });
      await page.mouse.up();
      await page.mouse.move(cx, cy);
    };
    for (const step of [1.3, 1.3, 1.25]) { await wheel(step); await rest(page); }
    const blank: string[] = [];
    for (let round = 1; round <= 4; round++) {
      // move, and while that is being answered go just over into level 4 and come straight back
      for (let i = 0; i < 3; i++) {
        await across(round % 2 ? -0.8 * box.width : 0.7 * box.width, round % 2 ? 0.5 * box.height : -0.6 * box.height);
        await wheel(0.3, 2);
        await page.waitForTimeout(50);
        await wheel(-0.3, 2);
        await page.waitForTimeout(50);
      }
      await wheel(-1.3);
      await rest(page);
      const s = await now(page), n = await ink(page);
      console.log(`${name}, round ${round}: level ${s.level?.toFixed(2)}, ${s.instances} supertiles, ${s.vertices} vertices, ${n} pixels with ink${s.busy ? ', still busy after 90 s' : ''}`);
      if (s.busy || s.instances === 0 || s.vertices === 0 || n < 200) blank.push(`round ${round}: level ${s.level?.toFixed(2)}, busy ${s.busy}, ${s.instances} supertiles, ${s.vertices} vertices, ${n} pixels with ink; ${JSON.stringify(s.debug)}`);
      expect(Math.floor(s.level ?? -1)).toBe(2);
      await wheel(1.3);
      await rest(page);
    }
    expect(blank).toEqual([]);
    expect(errors).toEqual([]);
  });
}
