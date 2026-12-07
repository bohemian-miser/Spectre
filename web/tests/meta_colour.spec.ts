import { expect, test, type Page } from '@playwright/test';

/**
 * Meta Explorer: what a line's colour says. A line on a closed circuit has
 * the circuit's colour; a line that never closes is thick and dark; a line
 * not worked out yet is dotted grey, and the worker goes on working it out.
 * The key under the canvas names only the kinds that are there.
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
const WHEEL = Math.log(1.0015) / Math.log(Math.sqrt(4 + Math.sqrt(15)));

interface Seg { cluster: string; line: number; open: boolean; unknown: boolean; colour: number[] | null }
interface Hook {
  camera: { level: number } | null; vertexCount: number; busy: boolean; working: number;
  stats(): { strands: number; open: number; closed: number; unknown: number };
  sample(n: number, kind?: string): Seg[];
}
const hook = <T>(page: Page, f: (h: Hook) => T): Promise<T> => page.evaluate(`(${f.toString()})(window.__metaExplorer)`) as Promise<T>;

async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => { const h = (window as never as { __metaExplorer?: Hook }).__metaExplorer; return !!h && h.camera !== null && h.vertexCount > 0 && !h.busy; }, null, { timeout: LONG });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
}

/** Each strand's colour, by supertile and line: 'open', 'unknown' or r,g,b. */
const colours = (page: Page): Promise<Record<string, string>> => hook(page, (h) => {
  const out: Record<string, string> = {};
  for (const g of h.sample(Infinity, 'strand')) out[`${g.cluster}|${g.line}`] = g.open ? 'open' : g.unknown ? 'unknown' : g.colour!.join(',');
  return out;
});

test('the infinite line: every line is known never to close, and nothing is left to work out', async ({ page }) => {
  test.setTimeout(LONG * 2);
  await page.goto('meta.html?rule=128&combo=010100000');
  await settled(page);
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (const out of [0, 1.3, 1.3]) {
    if (out) { await page.mouse.wheel(0, out / WHEEL); await settled(page); }
    const s = await hook(page, (h) => ({ ...h.stats(), working: h.working }));
    expect(s.strands).toBeGreaterThan(50);
    expect(s.open).toBe(s.strands);
    expect(s.closed).toBe(0);
    expect(s.unknown).toBe(0);
    expect(s.working).toBe(0);
    expect(new Set(Object.values(await colours(page)))).toEqual(new Set(['open']));
    await expect(page.getByTestId('mx-key')).toHaveText('Thick lines never close.');
    await expect(page.getByTestId('mx-working')).toHaveCount(0);
  }
});

test('023468 · 110000001: three kinds of line, counted and keyed, recoloured as they are worked out, and steady under a pan', async ({ page }) => {
  test.setTimeout(LONG * 4);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('meta.html?rule=023468&combo=110000001');
  await settled(page);
  const box = (await page.getByTestId('mx-canvas').boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 1.2 / WHEEL);
  await settled(page);
  // some of what is not closed by the climb is worked out within moments: wait for the first results
  await page.waitForFunction(() => { const h = (window as never as { __metaExplorer: Hook }).__metaExplorer; const s = h.stats(); return s.closed > 0 && (s.unknown === 0 || h.working > 0); }, null, { timeout: LONG });
  const s = await hook(page, (h) => ({ ...h.stats(), working: h.working }));
  expect(s.open + s.closed + s.unknown).toBe(s.strands);
  // nothing is called open here: this rule's borders grow, so no strand can be shown never to close
  expect(s.open).toBe(0);
  expect(s.closed).toBeGreaterThan(0);
  const now = await colours(page);
  const kinds = new Set(Object.values(now).map((c) => (c === 'open' || c === 'unknown' ? c : 'closed')));
  expect(kinds.has('closed')).toBe(true);
  expect(kinds.has('unknown')).toBe(s.unknown > 0);
  // the key names the kinds that are there and no others
  const key = [s.closed > 0 ? 'Each closed loop has its own colour.' : '', s.unknown > 0 ? 'Dotted grey lines are not worked out yet.' : ''].filter(Boolean).join(' ');
  await expect(page.getByTestId('mx-key')).toHaveText(key);
  if (s.working > 0) await expect(page.getByTestId('mx-working')).toHaveText(/^Working out [\d,]+ strands?…$/);
  else await expect(page.getByTestId('mx-working')).toHaveCount(0);
  console.log(`023468 at level 1.2: ${s.strands} strands, ${s.closed} on closed circuits, ${s.unknown} not worked out yet, ${s.working} being walked`);

  // a pan: every line still in view keeps the kind and colour it had, unless it has been worked out meanwhile
  await page.mouse.down();
  await page.mouse.move(x - 160, y + 70, { steps: 4 });
  await page.mouse.up();
  await settled(page);
  const after = await colours(page);
  let kept = 0, resolved = 0;
  for (const [k, c] of Object.entries(after)) {
    const was = now[k];
    if (was === undefined) continue;
    if (was === 'unknown' && c !== 'unknown') { resolved++; continue; }
    expect(c, k).toBe(was);
    kept++;
  }
  expect(kept).toBeGreaterThan(200);
  // a circuit is one colour: lines of one colour are many, colours are many
  const byColour = new Map<string, number>();
  for (const c of Object.values(after)) if (c !== 'open' && c !== 'unknown') byColour.set(c, (byColour.get(c) ?? 0) + 1);
  expect(byColour.size).toBeGreaterThan(5);
  console.log(`after a pan: ${kept} lines kept their colour, ${resolved} were worked out meanwhile, ${byColour.size} colours in view`);
  expect(errors).toEqual([]);
});
