import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * The Families page, driven: the overview sorted and filtered against the
 * data it reads, combinations opened from the table, the picker and pasted
 * addresses, every family card against its combination's row, the links
 * into the Foundations, Harmonics, Repeats and Hierarchies pages followed,
 * the kinds across combinations opened and grouped both ways, back and
 * forward, reload, a phone's width and the dark theme. A console error, a
 * page error or a failed request fails the test it happens in.
 *
 *   E2E_BASE_URL=http://localhost:8099/Spectre/ E2E_CHROMIUM=/usr/bin/chromium npx playwright test tests/families_page.spec.ts --workers=1
 * Screenshots go to E2E_SHOTS when it is set.
 */

const LONG = 120_000;
test.setTimeout(300_000);

interface Row { combo: string; families: number; chains: number; nuggets: number; knownByBuilt: number; lastNew: number; weak: string[] }
interface Kinds { kinds: { n: number }[]; combos: Record<string, [number, number][]> }

let problems: string[] = [];
test.beforeEach(({ page }) => {
  problems = [];
  // the pages linked to that set no icon get the browser's request for /favicon.ico, outside the site, refused by the dev server
  page.on('console', (m) => { if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) problems.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
  page.on('requestfailed', (r) => { if (r.failure()?.errorText !== 'net::ERR_ABORTED') problems.push(`failed: ${r.url()} ${r.failure()?.errorText}`); });
});
test.afterEach(() => { expect(problems).toEqual([]); });

const shot = async (page: Page, name: string): Promise<void> => {
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: true });
};

async function rowsOf(request: APIRequestContext): Promise<Row[]> {
  return ((await (await request.get('data/foundations/hex-023468/families.json')).json()) as { rows: Row[] }).rows;
}

const pct = (x: number): string => `${(100 * x).toFixed(1)}%`;
const overviewRows = (page: Page) => page.getByTestId('fm-row');
const combosShown = (page: Page): Promise<string[]> => overviewRows(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-combo') ?? ''));

async function overview(page: Page, search = ''): Promise<void> {
  await page.goto(`families.html${search}`);
  await expect(page.getByTestId('fm-rows')).toBeVisible({ timeout: LONG });
}

/** Opens a combination and checks its cards against its row of the data. */
async function checkCombo(page: Page, row: Row): Promise<void> {
  const combo = page.getByTestId('fm-combo');
  await expect(combo).toHaveAttribute('data-combo', row.combo, { timeout: LONG });
  await expect(page.getByTestId('fm-tab-combo')).toHaveText(row.combo);
  const cards = page.getByTestId('fm-card');
  await expect(cards).toHaveCount(row.families);
  await expect(page.locator('[data-testid="fm-card"][data-nugget="1"]')).toHaveCount(row.nuggets);
  await expect(page.getByTestId('fm-summary')).toContainText(`Chains / nuggets${row.chains} / ${row.nuggets}`);
  // the cards' shares add up to the share known, as the summary says
  const shares = await cards.evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-share'))));
  expect(Math.abs(shares.reduce((a, b) => a + b, 0) - row.knownByBuilt)).toBeLessThan(1e-6);
  // every card has its ring or a drawing, and its kind
  await expect(cards.locator('[data-testid="fm-ring"], .fd-glyph:not(.fd-glyph-wait)')).toHaveCount(row.families, { timeout: LONG });
  for (const k of await cards.evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')))) expect(k).toMatch(/^\d+$/);
  if (row.weak.length) for (const w of row.weak) await expect(page.getByTestId('fm-weak')).toContainText(w);
  else await expect(page.getByTestId('fm-weak')).toHaveCount(0);
}

test('the overview lists every combination as the data has it, sorts and filters, and keeps both in the address', async ({ page, request }) => {
  const rows = await rowsOf(request);
  await overview(page);
  await expect(overviewRows(page)).toHaveCount(320);
  await expect(page.getByTestId('fm-total-families')).toHaveText(rows.reduce((a, r) => a + r.families, 0).toLocaleString('en-US'));
  // each row's numbers are its row of the data
  const shown = await overviewRows(page).evaluateAll((els) => els.map((e) => [e.getAttribute('data-combo'), Number(e.getAttribute('data-families')), Number(e.getAttribute('data-chains')), Number(e.getAttribute('data-nuggets')), Number(e.getAttribute('data-known'))]));
  expect(shown).toEqual(rows.map((r) => [r.combo, r.families, r.chains, r.nuggets, r.knownByBuilt]));
  await expect(overviewRows(page).first()).toContainText(pct(rows[0].knownByBuilt));
  await shot(page, 'overview');

  // the share known, least first, then most first
  await page.getByTestId('fm-sort-known').click();
  const least = [...rows].sort((a, b) => a.knownByBuilt - b.knownByBuilt || a.combo.localeCompare(b.combo));
  expect((await combosShown(page)).slice(0, 5)).toEqual(least.slice(0, 5).map((r) => r.combo));
  await expect(page).toHaveURL(/sort=known/);
  await page.getByTestId('fm-sort-known').click();
  expect(Number(await overviewRows(page).first().getAttribute('data-known'))).toBe(least[least.length - 1].knownByBuilt);
  // families, most first
  await page.getByTestId('fm-sort-families').click();
  const most = Math.max(...rows.map((r) => r.families));
  expect(Number(await overviewRows(page).first().getAttribute('data-families'))).toBe(most);
  // status: the two combinations computed furthest come first
  await page.getByTestId('fm-sort-status').click();
  expect((await combosShown(page)).slice(0, 2).sort()).toEqual(['110000001', '111000001']);

  // flagged only, then digits too
  const flagged = rows.filter((r) => r.weak.length);
  await page.getByTestId('fm-flagged').click();
  await expect(overviewRows(page)).toHaveCount(flagged.length);
  await expect(page.getByTestId('fm-count')).toHaveText(`${flagged.length} of 320`);
  for (const f of await overviewRows(page).getByTestId('fm-flags').allTextContents()) expect(Number(f.trim())).toBeGreaterThan(0);
  await page.getByTestId('fm-search').fill('10');
  const both = flagged.filter((r) => r.combo.startsWith('10'));
  await expect(overviewRows(page)).toHaveCount(both.length);
  await shot(page, 'overview-filtered');

  // a reload keeps the sort and the filters
  await page.reload();
  await expect(overviewRows(page)).toHaveCount(both.length);
  await expect(page.getByTestId('fm-flagged')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-search')).toHaveValue('10');
  await expect(page.getByTestId('fm-sort-status')).toHaveClass(/fd-sorted/);

  // status filter: computed to 15 is two combinations, proved none to offer
  await page.getByTestId('fm-search').fill('');
  await page.getByTestId('fm-flagged').click();
  await expect(page.getByTestId('fm-state').locator('option')).toHaveText(['any', 'computed']);
  await page.getByTestId('fm-state').selectOption('computed');
  await expect(overviewRows(page)).toHaveCount(320);
});

test('combinations open from the table, the picker and a pasted address, with a card per family', async ({ page, request }) => {
  const rows = await rowsOf(request);
  const byCombo = new Map(rows.map((r) => [r.combo, r]));
  const random = rows[Math.floor(Math.random() * rows.length)];
  await overview(page);

  // from the table
  await page.getByTestId('fm-search').fill('140000001');
  await overviewRows(page).first().click();
  await expect(page).toHaveURL(/\?combo=140000001$/);
  await checkCombo(page, byCombo.get('140000001')!);
  await expect(page.getByTestId('fm-card').filter({ hasText: '57 tiles' }).getByTestId('fm-members')).toContainText('3,090');
  await shot(page, 'combo-140000001');

  // back is the overview as it was, forward the combination
  await page.goBack();
  await expect(page.getByTestId('fm-search')).toHaveValue('140000001');
  await expect(overviewRows(page)).toHaveCount(1);
  await page.goForward();
  await checkCombo(page, byCombo.get('140000001')!);

  // pasted addresses
  for (const c of ['110000001', '120000001', '100000001', '000000000', random.combo]) {
    await page.goto(`families.html?combo=${c}`);
    await checkCombo(page, byCombo.get(c)!);
    await shot(page, `combo-${c}`);
  }
  await page.goto('families.html?combo=110000001');
  await expect(page.getByTestId('fm-combo-status')).toHaveText('computed to level 15');
  await expect(page.getByTestId('fm-card').first().locator('.fm-state')).toHaveText('computed to level 15');
  await page.goto('families.html?combo=000000000');
  await expect(page.getByTestId('fm-combo-status')).toHaveText('computed to level 10');

  // the picker: step the last tile on, then open
  await page.getByLabel('Next combination').click();
  const code = (await page.getByTestId('combo-code').getAttribute('data-code')) ?? '';
  const picked = code.split('-')[1];
  expect(picked).not.toBe('000000000');
  await page.getByTestId('shapes-combo-add').click();
  await checkCombo(page, byCombo.get(picked)!);

  // a family named in the address is the one outlined; choosing another moves it
  await page.goto('families.html?combo=140000001&family=2');
  await expect(page.locator('[data-testid="fm-card"].fd-card-on')).toHaveAttribute('data-id', '2');
  await page.getByTestId('fm-card').first().getByTestId('fm-ring').click();
  await expect(page).toHaveURL(/family=0/);
  await expect(page.locator('[data-testid="fm-card"].fd-card-on')).toHaveAttribute('data-id', '0');
  // a combination the rule does not have says so
  await page.goto('families.html?combo=zzzzzzzzz');
  await expect(page.getByTestId('fm-error')).toContainText('No families for zzzzzzzzz');
  problems = problems.filter((p) => !p.includes('zzzzzzzzz'));
});

test('each card links into Foundations, Harmonics, Repeats and Hierarchies on its own circuit', async ({ page, request }) => {
  await page.goto('families.html?combo=140000001');
  const card = page.getByTestId('fm-card').filter({ hasText: '57 tiles' });
  await expect(card).toHaveCount(1, { timeout: LONG });
  const links = Object.fromEntries(await card.locator('.fd-links a').evaluateAll((els) => els.map((e) => [e.textContent, (e as HTMLAnchorElement).href])));
  expect(Object.keys(links)).toEqual(['Foundations', 'Harmonics', 'Repeats', 'Hierarchies']);
  for (const href of Object.values(links)) expect((await request.get(href)).status()).toBe(200);
  expect(links.Foundations).toMatch(/foundations\.html\?combo=140000001&circuit=2$/);
  expect(links.Harmonics).toMatch(/harmonics\.html\?rule=023468&combo=140000001&level=\d+&c=5-57$/);
  expect(links.Repeats).toMatch(/repeats\.html\?rule=023468&combo=140000001&level=5&tiles=57$/);
  expect(links.Hierarchies).toMatch(/hierarchies\.html\?rule=023468&combo=140000001&level=5&tiles=57$/);

  await card.getByRole('link', { name: 'Foundations' }).click();
  await expect(page.locator('.fd-card-on')).toHaveAttribute('data-circuit', '2', { timeout: LONG });
  await expect(page.locator('.fd-card-on')).toContainText('57 tiles');
  await page.goBack();
  await expect(card).toBeVisible({ timeout: LONG });

  await card.getByRole('link', { name: 'Hierarchies' }).click();
  await expect(page.getByTestId('hy-count')).toHaveText('160 placements found from 3 start tiles · 5 levels high', { timeout: LONG });
  await page.goBack();
  await card.getByRole('link', { name: 'Repeats' }).click();
  await expect(page.getByTestId('rp-word')).toBeVisible({ timeout: LONG });
  await page.goBack();
  await card.getByRole('link', { name: 'Harmonics' }).click();
  await expect(page).toHaveURL(/harmonics\.html\?.*c=5-57/);
  await expect(page.locator('h1')).toBeVisible({ timeout: LONG });
});

test('kinds across combinations: as many as the data has, opened to their combinations, and grouped by template', async ({ page, request }) => {
  const kinds = (await (await request.get('data/families/hex-023468-kinds.json')).json()) as Kinds;
  const combosOf = new Map<number, Set<string>>();
  for (const [c, list] of Object.entries(kinds.combos)) for (const [, k] of list) (combosOf.get(k) ?? combosOf.set(k, new Set()).get(k)!).add(c);
  const widest = Math.max(...[...combosOf.values()].map((s) => s.size));

  await page.goto('families.html?combo=140000001');
  // a card's kind leads to that kind, open
  const card = page.getByTestId('fm-card').filter({ hasText: '57 tiles' });
  const kind = Number(await card.getAttribute('data-kind'));
  await expect(card.getByTestId('fm-kind-link')).toHaveText(combosOf.get(kind)!.size === 1 ? 'this combination only' : `in ${combosOf.get(kind)!.size} combinations`);
  await card.getByTestId('fm-kind-link').click();
  await expect(page).toHaveURL(new RegExp(`view=kinds&kind=${kind}$`));
  const open = page.locator(`[data-testid="fm-kind"][data-key="${kind}"]`);
  await expect(open.getByTestId('fm-kind-combo')).toHaveCount(combosOf.get(kind)!.size);
  await shot(page, 'kind-of-the-57');

  await page.getByTestId('fm-tab-kinds').click();
  const groups = page.getByTestId('fm-kind');
  await expect(page.getByTestId('fm-kinds')).toHaveAttribute('data-groups', String(kinds.kinds.length));
  await expect(groups.first()).toHaveAttribute('data-combos', String(widest));
  await expect(groups).toHaveCount(60);
  await page.getByTestId('fm-more').click();
  await expect(groups).toHaveCount(120);
  await shot(page, 'kinds');

  // the widest kind open: each of its combinations leads to the family
  await groups.first().locator('.fm-kind-head').click();
  const chips = groups.first().getByTestId('fm-kind-combo');
  // a combination once, with how many of its families have this ring
  await expect(chips).toHaveCount(Number(await groups.first().getAttribute('data-combos')));
  const perChip = await chips.evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-n'))));
  expect(perChip.reduce((a, b) => a + b, 0)).toBe(Number(await groups.first().getAttribute('data-families')));
  const target = (await chips.nth(3).textContent())!.trim();
  const key = (await groups.first().getAttribute('data-key')) ?? '';
  await chips.nth(3).click();
  await expect(page.getByTestId('fm-combo')).toHaveAttribute('data-combo', target, { timeout: LONG });
  await expect(page.locator('[data-testid="fm-card"].fd-card-on')).toHaveAttribute('data-kind', key);
  await page.goBack();
  await expect(page.getByTestId('fm-kinds')).toBeVisible();
  await expect(page.locator('.fm-kind-open')).toHaveCount(1);

  // by template: fewer groups, every family still counted once
  await page.getByTestId('fm-by').selectOption('template');
  await expect(page).toHaveURL(/by=template/);
  const nTemplates = Number(await page.getByTestId('fm-kinds').getAttribute('data-groups'));
  expect(nTemplates).toBeLessThan(kinds.kinds.length);
  await page.reload();
  await expect(page.getByTestId('fm-by')).toHaveValue('template');
  await expect(page.getByTestId('fm-kinds')).toHaveAttribute('data-groups', String(nTemplates));
  await groups.first().locator('.fm-kind-head').click();
  await expect(groups.first().getByTestId('fm-kind-combo').first()).toBeVisible();
  await shot(page, 'kinds-by-template');
});

test('a phone’s width scrolls no wider than the screen, and the dark theme draws', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const q of ['', '?combo=140000001', '?view=kinds']) {
    await page.goto(`families.html${q}`);
    await expect(page.locator('[data-testid="fm-rows"], [data-testid="fm-cards"], [data-testid="fm-kinds"]').first()).toBeVisible({ timeout: LONG });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide, q).toBeLessThanOrEqual(0);
    await shot(page, `phone${q.replace(/[?=]/g, '-') || '-overview'}`);
  }
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('families.html?combo=110000001');
  await expect(page.getByTestId('fm-ring').first()).toBeVisible({ timeout: LONG });
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).not.toBe('rgb(246, 244, 239)');
  await shot(page, 'dark-110000001');
});

test('a result dropped into the status file shows without touching the page: a proof, and words the sweep missed', async ({ page, request }) => {
  const status = await (await request.get('data/families/hex-023468-status.json')).json();
  status.combos['000000001'] = { ...status.default, missedWords: 1 };
  status.families['140000001/2'] = { state: 'proved', source: 'docs/EXAMPLE.md' };
  await page.route('**/data/families/hex-023468-status.json', (r) => r.fulfill({ json: status }));
  await overview(page, '?q=00000000');
  await expect(page.locator('[data-combo="000000001"]').getByTestId('fm-missed')).toHaveText('+1?');
  await expect(page.locator('[data-combo="000000000"]').getByTestId('fm-missed')).toHaveCount(0);
  await overviewRows(page).filter({ hasText: '000000001' }).click();
  await expect(page.getByTestId('fm-summary')).toContainText('Words missed1');
  await page.goto('families.html?combo=140000001');
  await expect(page.getByTestId('fm-summary')).toContainText('Words missednot yet counted');
  await expect(page.locator('[data-testid="fm-card"][data-id="2"] .fm-state')).toHaveText('proved');
  await expect(page.locator('[data-testid="fm-card"][data-id="0"] .fm-state')).toHaveText('computed to level 10');
});
