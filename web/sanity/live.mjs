// Read the live repeating page's cells and thumbnail pairings for the given combos.
import { chromium } from '/home/dog/projects/Spectre-decisions/web/node_modules/playwright/index.mjs';
const [url, combos] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/home/dog/.cache/ms-playwright/chromium_headless_shell-1234/chrome-linux/headless_shell' });
const page = await browser.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
const out = {};
for (const cmp of ['same', 'mirror']) {
  await page.goto(`${url}${cmp === 'mirror' ? '?cmp=mirror' : ''}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid=rp-row]');
  out[cmp] = await page.evaluate((combos) => {
    const heads = [...document.querySelectorAll('.rp-table thead th')].map((h) => h.childNodes[0].textContent.trim());
    return {
      heads,
      key: [...document.querySelectorAll('.rp-key li')].map((x) => x.textContent),
      counts: document.querySelector('[data-testid=rp-count]').textContent,
      rows: [...document.querySelectorAll('[data-testid=rp-row]')].filter((r) => r.dataset.rule === '128' && combos.includes(r.dataset.combo)).map((r) => {
        const td = [...r.querySelectorAll('td')];
        return {
          combo: r.dataset.combo,
          p: td[2].textContent, s: td[3].textContent, checked: td[4].textContent, proved: td[5].textContent,
          entry: [...td[6].querySelectorAll('.rp-strip > span')].map((x) => x.textContent).join(''),
          back: [...td[7].querySelectorAll('.rp-strip > span')].map((x) => x.textContent).join(''),
          backBadge: !!td[7].querySelector('[data-testid=rp-back]'),
          thumbs: [...td[8].querySelectorAll('[data-testid=rp-thumb-level]')].map((lv) => ({
            level: lv.dataset.level,
            label: lv.querySelector('.rp-thumbs__label').textContent,
            svgs: [...lv.querySelectorAll('svg.metatile')].map((s) => ({ type: s.dataset.type, k: s.dataset.level, pairs: s.dataset.pairs, poly: s.querySelector('polygon').getAttribute('points') })),
          })),
        };
      }),
    };
  }, combos.split(','));
}
console.log(JSON.stringify({ errors, ...out }));
await browser.close();
