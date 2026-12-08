import { expect, test } from '@playwright/test';
import { LONG, acrossLevels, expectSamePicture, settled } from './thresholdCheck';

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
    const { report, worst } = await acrossLevels(page, levels, fx, fy);
    console.log(`${name}, cursor ${fx}, ${fy}\n  ${report.join('\n  ')}`);
    expectSamePicture(worst);
  });
}
