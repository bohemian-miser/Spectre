import { expect, test, type Page } from '@playwright/test';
import { decodeWorldChain, matchingIndicesToCombo } from '../src/core';
import { hashToState } from '../src/lib/urlState';
import { SCALE, seededChain } from '../src/pages/metaExplorer';
import { explorerZoomLevel } from '../src/pages/metaExplorer/explorerLink';
import type { MetaHook } from '../src/pages/metaExplorer/view/metaView';

/**
 * Meta Explorer, "Open in Explorer": the link opens the Explorer on the same
 * rule, combination, place and zoom, and with a strand traced here it opens
 * tracing that strand. The link is read with the Explorer's own codec, and
 * then followed.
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
test.setTimeout(400_000);
const WHEEL = Math.log(1.0015) / Math.log(SCALE);
declare global { interface Window { __metaExplorer?: MetaHook } }

/** Circuits of this combination close inside level-2 supertiles: a few dozen tiles each. */
const QUERY = '?rule=023468&combo=020000000';

async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => { const h = window.__metaExplorer; return !!h && h.camera !== null && h.vertexCount > 0 && !h.busy; }, null, { timeout: LONG });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
}

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text()) && !m.location().url.endsWith('favicon.ico')) errors.push(m.text()); });
  await page.goto(`meta.html${QUERY}`);
  await settled(page);
  return errors;
}

/** The link's state, by the Explorer's codec, once the link is for the level shown. */
async function linkState(page: Page, traced: 'yes' | 'no') {
  const link = page.getByTestId('mx-open-explorer');
  await expect(link).toHaveAttribute('data-traced', traced, { timeout: LONG });
  const href = (await link.getAttribute('href'))!;
  return { href, title: (await link.getAttribute('title'))!, state: hashToState(href.slice(href.indexOf('#'))) };
}

test('Open in Explorer: the link is this rule, combination, tile and zoom, and the Explorer opens on it', async ({ page }) => {
  const errors = await open(page);
  const size = await page.evaluate(() => { const b = document.querySelector('[data-testid=mx-canvas]')!.getBoundingClientRect(); return { w: b.width, h: b.height, unit: window.__metaExplorer!.unit }; });
  const first = await linkState(page, 'no');
  expect(first.state.family).toBe('hex');
  expect(first.state.mode).toBe('infinite');
  expect(first.state.subset.join('')).toBe('023468');
  expect(matchingIndicesToCombo('hex', first.state.subset, first.state.matching)).toBe('020000000');
  expect(first.state.level).toBe(explorerZoomLevel(0, size.w, size.h, size.unit));
  expect(first.state.traceSeed).toBeUndefined();
  // the view opens on the page's first tile: the link's world is that tile and its ancestors
  const chain = seededChain('Delta', 7);
  const wc = decodeWorldChain(first.state.worldChain!)!;
  expect(wc.anchor).toBe('Delta');
  wc.steps.slice(0, 8).forEach((s, l) => expect([s.slot, s.parentType]).toEqual([chain.linkAt(l).slot, chain.linkAt(l).parent]));
  expect(first.title).toContain(`Explorer zoom level ${first.state.level}`);
  expect(first.title).toContain('the tile in the middle');

  // dragged a few tiles away, it is another tile of the same world
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 420, box.y + box.height * 0.6 - 90, { steps: 6 });
  await page.mouse.up();
  await settled(page);
  await expect.poll(async () => (await linkState(page, 'no')).href, { timeout: LONG }).not.toBe(first.href);
  const moved = await linkState(page, 'no');
  expect(decodeWorldChain(moved.state.worldChain!)!.steps.length).toBe(wc.steps.length);
  expect(moved.state.level).toBe(first.state.level);

  // zoomed out a level and a half, the zoom level is that much higher (to the nearest whole level)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 0.25 / WHEEL); await settled(page); }
  const level = await page.evaluate(() => window.__metaExplorer!.level + window.__metaExplorer!.t);
  expect(level).toBeCloseTo(1.5, 1);
  await expect.poll(async () => (await linkState(page, 'no')).state.level, { timeout: LONG }).toBe(explorerZoomLevel(level, size.w, size.h, size.unit));
  const out = await linkState(page, 'no');
  expect(out.state.level).toBeGreaterThan(first.state.level);
  expect(out.title).toContain('level 1 → 2');

  // and the Explorer opens there
  await page.getByTestId('mx-open-explorer').click();
  await expect(page.getByTestId('inf-instances')).not.toHaveText('0 instances', { timeout: LONG });
  const there = hashToState(new URL(page.url()).hash);
  expect(there.subset.join('')).toBe('023468');
  expect(matchingIndicesToCombo('hex', there.subset, there.matching)).toBe('020000000');
  expect(there.worldChain).toBe(out.state.worldChain);
  expect(there.level).toBe(out.state.level);
  await expect(page.getByTestId('inf-trace')).toHaveText('traced: tap a strand');
  expect(errors).toEqual([]);
});

test('a circuit traced here opens traced in the Explorer, with the same number of tiles', async ({ page }) => {
  const errors = await open(page);
  await page.getByTestId('mx-pace-full').check();
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  /** Tap a line of a closed circuit near the middle and wait for the walk to come round: the circuit's tiles. */
  const traceCircuit = async (): Promise<number> => {
    const spot = await page.evaluate(() => {
      const h = window.__metaExplorer!;
      const w = document.querySelector<HTMLCanvasElement>('[data-testid=mx-canvas]')!.getBoundingClientRect();
      let best: { d: number; x: number; y: number } | null = null;
      for (const s of h.sample(Infinity, 'strand' as never)) {
        if (s.open) continue;
        const p = h.toCanvas((s.at[0] + s.at[2]) / 2, (s.at[1] + s.at[3]) / 2);
        if (!p) continue;
        const d = Math.hypot(p.x - w.width / 2, p.y - w.height / 2);
        if (d > 30 && (!best || d < best.d)) best = { d, x: p.x, y: p.y };
      }
      return best;
    });
    expect(spot).not.toBeNull();
    await page.mouse.click(box.x + spot!.x, box.y + spot!.y);
    await page.waitForFunction(() => window.__metaExplorer?.trail?.status === 'closed', null, { timeout: LONG });
    return page.evaluate(() => window.__metaExplorer!.trail!.lines);
  };
  const first = await traceCircuit();
  expect(first).toBeGreaterThan(2);
  expect(await page.evaluate(() => { const t = (window as never as { __metaExplorer: { trail: { status: string; lines: number } | null } }).__metaExplorer.trail; return t ? `${t.status} ${t.lines}` : 'none'; })).toBe(`closed ${first}`);

  const traced = await linkState(page, 'yes');
  expect(traced.state.traceSeed).toBeDefined();
  expect(traced.title).toContain('traces the strand');
  expect(traced.state.subset.join('')).toBe('023468');

  // Clear takes the trace out of the link; tapping the line again puts it back
  await page.getByTestId('mx-trace-clear').click();
  expect((await linkState(page, 'no')).state.traceSeed).toBeUndefined();
  await settled(page);
  const tiles = await traceCircuit();
  expect((await linkState(page, 'yes')).state.traceSeed).toBeDefined();

  await page.getByTestId('mx-open-explorer').click();
  await expect(page.getByTestId('inf-instances')).not.toHaveText('0 instances', { timeout: LONG });
  // the Explorer walks the strand from the link's seed and closes it: the same circuit, tile for tile
  await expect(page.getByTestId('inf-trace')).toContainText('closed circuit', { timeout: LONG });
  await expect(page.getByTestId('inf-shapes')).toContainText(`${tiles.toLocaleString('en-US')} tiles`);
  expect(errors).toEqual([]);

});
