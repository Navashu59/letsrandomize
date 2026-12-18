#!/usr/bin/env node
/**
 * Algorithm, UX, GA4, and SEO checks for /tools/random-number-generator/.
 * Blocks live GA4 hosts and reads window.dataLayer instead.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const ARTIFACTS = '/opt/cursor/artifacts';
const TITLE = 'Random Number Generator — Custom Range, No Repeats & Decimals';
const DESCRIPTION = 'Free online random number generator. Pick up to 1,000 whole numbers or decimals, avoid repeats within or across draws, sort, copy, and export your results.';
const OPENING = 'Use this free online random number generator to pick a single number or generate up to 1,000 whole numbers or decimals in a custom range, including negative values. Generate numbers without repeats within a batch or across multiple draws in the same round, sort your results, and copy or download the complete list as TXT or CSV. Randomization runs locally in your browser, with no sign-up required.';
const GA_HOST = /google-analytics\.com|googletagmanager\.com|analytics\.google\.com|doubleclick\.net|google\.com\/ccm\/collect|googlesyndication|googleadservices/i;
const POOL_EXHAUSTED = 'All 3 numbers in this round have been drawn';
const CAP_MESSAGE = '50,000-draw session limit reached for this round. Start a new round to continue.';
const STALE = 'Previous result. This summary describes the last valid draw, not the values that just failed.';

const EXPECTED_H2 = [
  'How to Use This Random Number Generator',
  'How to Generate Random Numbers Without Repeats',
  'Common Random Number Ranges and Presets',
  'Are Online Random Number Generators Truly Random?',
  'Number Limits, Precision, and Privacy',
  'Frequently Asked Questions',
  'Related Random Tools and Guides'
];

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.svg')) return 'image/svg+xml';
  if (filePath.endsWith('.png')) return 'image/png';
  if (filePath.endsWith('.ico')) return 'image/x-icon';
  return 'application/octet-stream';
}

function startServer() {
  const server = http.createServer((req, res) => {
    let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath.endsWith('/')) urlPath += 'index.html';
    const filePath = path.normalize(path.join(PUBLIC, urlPath));
    if (!filePath.startsWith(PUBLIC) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType(filePath) });
    fs.createReadStream(filePath).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, base: 'http://127.0.0.1:' + server.address().port }));
  });
}

async function gaEvents(page) {
  return page.evaluate(() => (window.dataLayer || []).map((entry) => Array.from(entry)));
}

function namedEvents(all, name) {
  return all.filter((args) => args[0] === 'event' && args[1] === name).map((args) => args[2] || {});
}

async function installGaGuard(page, bag) {
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (GA_HOST.test(url)) {
      bag.blocked.push(url);
      return route.abort();
    }
    return route.continue();
  });
}

async function spyClipboard(page) {
  await page.evaluate(() => {
    window.__copyCalls = [];
    const clipboard = navigator.clipboard || {};
    if (!navigator.clipboard) navigator.clipboard = clipboard;
    const orig = clipboard.writeText ? clipboard.writeText.bind(clipboard) : null;
    window.__origWriteText = orig;
    clipboard.writeText = (text) => {
      window.__copyCalls.push(String(text));
      return orig ? orig(text) : Promise.resolve();
    };
  });
}

async function clearLayer(page) {
  await page.evaluate(() => { if (window.dataLayer) window.dataLayer.length = 0; });
}

async function clearToasts(page) {
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((node) => node.remove()));
}

async function toastTexts(page) {
  return page.locator('.toast').allTextContents();
}

async function resetPage(page) {
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__rng && window.RandomEngine);
  await spyClipboard(page);
}

const { server, base } = await startServer();
fs.mkdirSync(ARTIFACTS, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  acceptDownloads: true
});
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
const page = await context.newPage();
page.setDefaultTimeout(120000);
const pageErrors = [];
const gaBag = { blocked: [] };
page.on('pageerror', (error) => pageErrors.push(error.message));
await installGaGuard(page, gaBag);

try {
  await page.goto(base + '/tools/random-number-generator/', { waitUntil: 'domcontentloaded' });
  await resetPage(page);
  assert.deepEqual(pageErrors, [], pageErrors.join('\n'));

  const unit = await page.evaluate(() => {
    const failures = [];
    const R = window.__rng;
    const orig = RandomEngine.randomInt;
    function fail(name, detail) { failures.push(name + (detail ? ': ' + detail : '')); }
    try {
      const p120 = R.parseBound('1.20');
      if (!p120.ok || p120.places !== 2 || p120.bi !== 120n) fail('parse 1.20');
      const negZero = R.parseBound('-0.00');
      if (!negZero.ok || negZero.bi !== 0n) fail('parse -0.00');
      if (R.parseBound('1e2').ok || R.parseBound('  ').ok || R.parseBound('1.').ok) fail('reject bad numbers');
      if (R.formatScaled(120, 2) !== '1.20') fail('format 1.20', R.formatScaled(120, 2));
      if (R.formatScaled(0, 2) !== '0.00' || R.formatScaled(-0, 2) !== '0.00') fail('format zero');
      if (R.formatScaled(-15, 1) !== '-1.5') fail('format -1.5', R.formatScaled(-15, 1));
      if (R.formatScaled(-3, 0) !== '-3' || R.formatScaled(0, 0) !== '0') fail('format whole');
      if (R.formatScaled(5, 1) !== '0.5') fail('format 0.5', R.formatScaled(5, 1));

      let grid = R.buildGrid('1', '1', 0);
      if (!grid.ok || grid.width !== 1) fail('min=max');
      grid = R.buildGrid('10', '1', 0);
      if (grid.ok || grid.reason !== 'order') fail('min>max');
      grid = R.buildGrid('-5', '-1', 0);
      if (!grid.ok || grid.width !== 5 || grid.minScaled !== -5) fail('negatives');
      grid = R.buildGrid('0', '4294967295', 0);
      if (!grid.ok || grid.width !== 4294967296) fail('exact 2^32', String(grid.width) + ' ' + grid.reason);
      grid = R.buildGrid('0', '4294967296', 0);
      if (grid.ok || grid.reason !== 'width') fail('over 2^32');
      grid = R.buildGrid('-1', '4294967294', 0);
      if (!grid.ok || grid.width !== 4294967296) fail('cross-zero 2^32 width');
      grid = R.buildGrid('9007199254740992', '9007199254740992', 0);
      if (grid.ok || grid.reason !== 'unsafe') fail('unsafe integer');
      grid = R.buildGrid('-9007199254740991', '-9007199254740991', 0);
      if (!grid.ok || grid.width !== 1) fail('min safe integer');
      grid = R.buildGrid('1.234', '2', 2);
      if (grid.ok || grid.reason !== 'precision') fail('decimal mismatch');
      grid = R.buildGrid('1.200', '1.200', 2);
      if (grid.ok || grid.reason !== 'precision') fail('extra trailing zero is still more places');
      grid = R.buildGrid('1.20', '1.25', 2);
      if (!grid.ok || grid.width !== 6) fail('1.20 grid', JSON.stringify(grid));
      grid = R.buildGrid('-1.5', '2.5', 1);
      if (!grid.ok || grid.minScaled !== -15 || grid.maxScaled !== 25) fail('negative decimals');
      grid = R.buildGrid('9007199254740.992', '9007199254740.992', 3);
      if (grid.ok || grid.reason !== 'unsafe') fail('scaled unsafe');

      RandomEngine.randomInt = (min) => min;
      const state = { range: 4, drawn: 0, swaps: new Map() };
      const offsets = R.drawOffsets(4, state);
      if (JSON.stringify(offsets) !== JSON.stringify([0, 3, 2, 1]) || state.drawn !== 4) fail('partial fisher-yates', JSON.stringify(offsets));
      if (state.swaps.size > 4) fail('map grew with the range');

      const seen = [];
      RandomEngine.randomInt = (min, max) => { seen.push([min, max]); return seen.length === 1 ? min : max; };
      const allowGrid = R.buildGrid('-2', '5', 0);
      const allow = R.takeSamples(allowGrid, 2, 'allow');
      if (JSON.stringify(allow) !== JSON.stringify([-2, 5])) fail('endpoints', JSON.stringify(allow));
      if (JSON.stringify(seen) !== JSON.stringify([[-2, 5], [-2, 5]])) fail('randomInt bounds', JSON.stringify(seen));

      RandomEngine.randomInt = orig;
      const same = R.takeSamples(R.buildGrid('7', '7', 0), 3, 'allow');
      if (same.some((n) => n !== 7)) fail('min=max samples');
      const cover = R.takeSamples(R.buildGrid('1', '5', 0), 5, 'batch');
      const coverSorted = cover.slice().sort((a, b) => a - b);
      if (JSON.stringify(coverSorted) !== JSON.stringify([1, 2, 3, 4, 5])) fail('batch cover', JSON.stringify(cover));
      const dec = R.buildGrid('-0.5', '0.5', 1);
      const decState = { range: dec.width, drawn: 0, swaps: new Map() };
      const decSamples = R.takeSamples(dec, dec.width, 'across', decState);
      const decText = decSamples.map((n) => R.formatScaled(n, 1));
      const expectedDec = ['-0.5', '-0.4', '-0.3', '-0.2', '-0.1', '0.0', '0.1', '0.2', '0.3', '0.4', '0.5'];
      if (decText.length !== expectedDec.length || expectedDec.some((v) => !decText.includes(v)) || decText.includes('-0.0')) {
        fail('decimal cover', decText.join(','));
      }

      const huge = R.buildGrid('0', '4294967295', 0);
      const t0 = performance.now();
      const big = R.takeSamples(huge, 1000, 'batch');
      const ms1000 = performance.now() - t0;
      if (ms1000 > 1500) fail('1000-item draw slow', String(Math.round(ms1000)));
      if (new Set(big).size !== 1000 || big.some((n) => n < 0 || n > 4294967295)) fail('1000-item uniqueness');

      const near = { range: 4294967296, drawn: 49900, swaps: new Map() };
      const t2 = performance.now();
      const nearOut = R.drawOffsets(100, near);
      const msNear = performance.now() - t2;
      if (msNear > 500) fail('near-exhaustion slow', String(Math.round(msNear)));
      if (nearOut.length !== 100 || near.drawn !== 50000) fail('near-exhaustion count');
      if (near.swaps.size > 50000) fail('near-exhaustion allocated the range');
      return { failures, ms1000: Math.round(ms1000), msNear: Math.round(msNear) };
    } finally {
      RandomEngine.randomInt = orig;
    }
  });
  assert.deepEqual(unit.failures, [], unit.failures.join('\n'));
  console.log('UNIT', unit.ms1000 + 'ms for 1,000 / ' + unit.msNear + 'ms near exhaustion');

  const head = await page.evaluate(() => {
    const outline = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((el) => [el.tagName, el.textContent.replace(/\s+/g, ' ').trim()]);
    const faqs = [...document.querySelectorAll('.faq-section .faq-item')].map((item) => ({
      q: item.querySelector('h3').textContent.replace(/\s+/g, ' ').trim(),
      a: item.querySelector('.faq-answer-inner').textContent.trim(),
      controls: item.querySelector('button').getAttribute('aria-controls'),
      expanded: item.querySelector('button').getAttribute('aria-expanded'),
      managed: item.closest('[data-faq-managed="page"]') ? 'page' : ''
    }));
    const blocks = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((node) => {
      const parsed = JSON.parse(node.textContent);
      return Array.isArray(parsed) ? parsed : [parsed];
    });
    const faqLd = blocks.find((block) => block['@type'] === 'FAQPage');
    const appLd = blocks.find((block) => Array.isArray(block['@type']) && block['@type'].includes('SoftwareApplication'));
    return {
      title: document.title,
      description: document.querySelector('meta[name="description"]').content,
      ogDescription: document.querySelector('meta[property="og:description"]').content,
      twitterDescription: document.querySelector('meta[name="twitter:description"]').content,
      ogTitle: document.querySelector('meta[property="og:title"]').content,
      opening: document.querySelector('#opening-answer').textContent.trim(),
      outline,
      faqs,
      faqLd: faqLd.mainEntity.map((item) => ({ q: item.name, a: item.acceptedAnswer.text })),
      types: appLd['@type'],
      dateModified: appLd.dateModified,
      h4: document.querySelectorAll('h4').length,
      removed: ['Coin Flip', 'Dice D6', 'D20 RPG', 'Random Year'].filter((label) => document.body.innerText.includes(label)),
      decimalsHidden: document.getElementById('decimals-group').hidden,
      reloadNote: document.getElementById('round-reload-note').textContent.trim()
    };
  });
  assert.equal(head.title, TITLE);
  assert.equal(head.ogTitle, TITLE);
  assert.equal(head.description, DESCRIPTION);
  assert.equal(head.ogDescription, DESCRIPTION);
  assert.equal(head.twitterDescription, DESCRIPTION);
  assert.equal(head.opening, OPENING);
  assert.equal(head.opening.includes('continuously across rounds'), false);
  assert.deepEqual(head.types, ['SoftwareApplication', 'WebApplication']);
  assert.equal(head.dateModified, '2026-12-17');
  assert.equal(head.h4, 0);
  assert.deepEqual(head.removed, []);
  assert.equal(head.decimalsHidden, true);
  assert.equal(await page.locator('#decimals-group').isVisible(), false);
  assert.equal(await page.locator('#round-restart').isVisible(), false);
  assert.equal(head.reloadNote, 'Continuous round progress resets if you reload this page.');
  assert.deepEqual(head.outline.filter((row) => row[0] === 'H2').map((row) => row[1]), EXPECTED_H2);
  assert.equal(head.outline.some((row) => row[0] === 'H3' && row[1] === 'Common Ranges and Task Examples'), true);
  assert.equal(head.outline.some((row) => row[0] === 'H3' && row[1] === 'Lottery Main Numbers'), true);
  assert.equal(head.outline.some((row) => row[0] === 'H3' && row[1] === 'Quick Ranges'), false);
  const taskRows = await page.locator('.content-section table.data-table tbody tr').evaluateAll((rows) => rows.map((row) => [...row.children].map((cell) => cell.textContent.trim())));
  assert.deepEqual(taskRows, [
    ['Single pick from 1 to 100', '1', '100', 'Whole numbers', '1', 'Allow repeats'],
    ['Batch raffle ticket draw without repeats', '1', '500', 'Whole numbers', '5', 'No repeats in each draw'],
    ['Negative-to-positive range', '-20', '20', 'Whole numbers', '10', 'Allow repeats'],
    ['Fixed-precision decimal sampling', '0.00', '1.00', 'Decimals (2 places)', '10', 'Allow repeats'],
    ['Continuous multi-click giveaway', '1', '50', 'Whole numbers', '1 or more per click', 'No repeats across draws']
  ]);
  const rangesCopy = await page.locator('.content-section').filter({ hasText: 'Common Random Number Ranges and Presets' }).innerText();
  assert.match(rangesCopy, /Quick ranges set only the minimum and maximum/);
  assert.match(rangesCopy, /leave Count, repeat mode, sort, number type, and decimal places alone/);
  assert.match(rangesCopy, /do not generate a result/);
  assert.match(rangesCopy, /Decimals \(2 places\)/);
  const limitsCopy = await page.locator('.content-section').filter({ hasText: 'Number Limits, Precision, and Privacy' }).innerText();
  assert.match(limitsCopy, /1 to 1,000/);
  assert.match(limitsCopy, /1,001/);
  assert.match(limitsCopy, /not clamped/);
  assert.match(limitsCopy, /4,294,967,296/);
  assert.match(limitsCopy, /1 to 6 places/);
  assert.match(limitsCopy, /50,000/);
  assert.match(limitsCopy, /reloading the page clears the round/);
  assert.match(limitsCopy, /Preview/);
  assert.match(limitsCopy, /50 numbers or fewer/);
  assert.match(limitsCopy, /Use Copy or Download for the full list/);
  assert.equal(head.faqs.length, 8);
  assert.deepEqual(head.faqs.map((item) => ({ q: item.q, a: item.a })), head.faqLd);
  head.faqs.forEach((item) => {
    assert.equal(item.expanded, 'false');
    assert.equal(item.managed, 'page');
    assert.equal(item.controls, item.controls);
  });
  assert.equal(head.outline[0][1], 'Random Number Generator');
  const home = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  const tools = fs.readFileSync(path.join(PUBLIC, 'tools/index.html'), 'utf8');
  assert.match(home, /Pick up to 1,000 whole numbers or decimals, skip repeats in one draw or across a round, and copy or download the list\./);
  assert.match(tools, /Draw up to 1,000 whole numbers or decimals in a range you choose, avoid repeats, sort the list, and export TXT or CSV\./);
  assert.equal(/Fisher|BigInt|CSPRNG|crypto\.getRandomValues/.test(home.match(/random-number-generator\/"[\s\S]*?<p>([\s\S]*?)<\/p>/)[1]), false);
  assert.equal(/Fisher|BigInt|CSPRNG|crypto\.getRandomValues/.test(tools.match(/random-number-generator\/"[\s\S]*?<p>([\s\S]*?)<\/p>/)[1]), false);

  await page.locator('#faq-q-3').click();
  assert.equal(await page.locator('#faq-q-3').getAttribute('aria-expanded'), 'true');
  assert.match(await page.locator('#faq-a-3').innerText(), /0\.00 to 1\.00 at 2 places/);
  await page.locator('#faq-q-5').click();
  assert.equal(await page.locator('#faq-q-5').getAttribute('aria-expanded'), 'true');
  assert.match(await page.locator('#faq-a-5').innerText(), /1 to 1,000/);

  await clearLayer(page);
  await page.locator('#num-min').fill('');
  await page.locator('#num-max').fill('');
  await page.locator('#num-count').fill('');
  await page.locator('#num-min').press('Enter');
  await page.waitForTimeout(50);
  assert.equal(await page.locator('#num-min').getAttribute('aria-invalid'), 'true');
  assert.equal(await page.locator('#num-count').getAttribute('aria-invalid'), 'true');
  assert.match(await page.locator('#num-min-error').innerText(), /Enter a minimum/);
  assert.match(await page.locator('#num-count-error').innerText(), /1 to 1,000/);
  assert.equal(await page.locator('#result-display').isVisible(), false);
  assert.equal(namedEvents(await gaEvents(page), 'tool_used').length, 0);
  assert.equal(await page.evaluate(() => window.__rng.getSessionCount()), 0);

  await page.locator('#num-min').fill('10');
  await page.locator('#num-max').fill('1');
  await page.locator('#num-count').fill('1');
  await page.locator('#generate-btn').click();
  assert.equal(await page.locator('#num-min').inputValue(), '10');
  assert.equal(await page.locator('#num-max').inputValue(), '1');
  assert.match(await page.locator('#num-max-error').innerText(), /greater than or equal/);
  assert.equal(await page.evaluate(() => window.__rng.getSessionCount()), 0);

  for (const [value, pattern] of [['0', /1 to 1,000/], ['1.5', /whole number/], ['1001', /does not raise/], ['1000', null]]) {
    await page.locator('#num-min').fill('1');
    await page.locator('#num-max').fill('1000');
    await page.locator('#num-count').fill(value);
    await page.locator('#num-repeat').selectOption('allow');
    await page.locator('#generate-btn').click();
    if (pattern) {
      assert.match(await page.locator('#num-count-error').innerText(), pattern, value);
      assert.equal(await page.evaluate(() => window.__rng.getSessionCount()), 0);
    }
  }
  assert.equal(await page.evaluate(() => window.__rng.getSessionCount()), 1);
  assert.equal(await page.locator('#result-display').isVisible(), true);

  await resetPage(page);
  await clearLayer(page);
  await page.locator('#num-min').fill('424242');
  await page.locator('#num-max').fill('424242');
  await page.locator('#num-count').fill('1');
  await page.locator('#generate-btn').click();
  await page.locator('#result-display').waitFor({ state: 'visible' });
  const quickEvents = await gaEvents(page);
  const quickUsed = namedEvents(quickEvents, 'tool_used');
  assert.equal(quickUsed.length, 1);
  assert.equal(quickUsed[0].tool_name, 'random_number_generator');
  assert.equal(JSON.stringify(quickEvents).includes('424242'), false);
  assert.equal(await page.locator('#result-copy-text').innerText(), '424242');
  assert.match(await page.locator('#result-summary').innerText(), /1 whole number, repeats allowed · 424242 to 424242 · Original order/);
  const sharedKey = await page.evaluate(() => localStorage.getItem('lr_history_' + location.pathname.replace(/\//g, '_')));
  assert.equal(sharedKey, null);

  await page.locator('#num-min').fill('');
  await clearLayer(page);
  const beforeInvalid = await page.evaluate(() => window.__rng.getSessionCount());
  await page.locator('#generate-btn').click();
  assert.equal(await page.evaluate(() => window.__rng.getSessionCount()), beforeInvalid);
  assert.equal(namedEvents(await gaEvents(page), 'tool_used').length, 0);
  assert.equal(await page.locator('#result-stale').innerText(), STALE);
  assert.match(await page.locator('#result-summary').innerText(), /424242 to 424242/);
  assert.equal(await page.locator('#result-copy-text').innerText(), '424242');

  await resetPage(page);
  await page.locator('#num-repeat').selectOption('batch');
  await page.locator('#num-min').fill('1');
  await page.locator('#num-max').fill('3');
  await page.locator('#num-count').fill('10');
  await page.locator('#generate-btn').click();
  assert.equal(await page.locator('#num-count').inputValue(), '10');
  assert.match(await page.locator('#num-count-error').innerText(), /only 3 unique/);
  assert.equal(await page.locator('#count-fix-btn').innerText(), 'Use maximum (3)');
  assert.equal(await page.evaluate(() => window.__rng.getSessionCount()), 0);
  await page.locator('#count-fix-btn').click();
  assert.equal(await page.locator('#num-count').inputValue(), '3');
  const fixed = (await page.locator('#result-copy-text').innerText()).split(', ').map(Number).sort((a, b) => a - b);
  assert.deepEqual(fixed, [1, 2, 3]);
  assert.equal(await page.evaluate(() => window.__rng.getSessionCount()), 1);

  await resetPage(page);
  await page.locator('#num-count').fill('7');
  await page.locator('#num-type').selectOption('decimal');
  await page.locator('#num-decimals').selectOption('4');
  await page.locator('#num-repeat').selectOption('batch');
  await page.locator('#num-sort').selectOption('desc');
  await page.locator('button[data-quick-max="20"]').click();
  assert.equal(await page.locator('#num-min').inputValue(), '1');
  assert.equal(await page.locator('#num-max').inputValue(), '20');
  assert.equal(await page.locator('#num-count').inputValue(), '7');
  assert.equal(await page.locator('#num-type').inputValue(), 'decimal');
  assert.equal(await page.locator('#num-decimals').inputValue(), '4');
  assert.equal(await page.locator('#num-repeat').inputValue(), 'batch');
  assert.equal(await page.locator('#num-sort').inputValue(), 'desc');
  assert.equal(await page.locator('#result-display').isVisible(), false);
  assert.equal(await page.evaluate(() => window.__rng.getSessionCount()), 0);
  assert.match(await page.locator('#preset-note').innerText(), /left as they are/);

  await page.locator('#num-type').selectOption('whole');
  await page.locator('details.rng-lottery summary').click();
  await page.locator('[data-lottery="powerball"]').click();
  assert.equal(await page.locator('#num-min').inputValue(), '1');
  assert.equal(await page.locator('#num-max').inputValue(), '69');
  assert.equal(await page.locator('#num-count').inputValue(), '5');
  assert.equal(await page.locator('#num-repeat').inputValue(), 'batch');
  assert.equal(await page.locator('#num-sort').inputValue(), 'asc');
  assert.equal(await page.locator('#num-type').inputValue(), 'whole');
  assert.equal(await page.locator('#result-display').isVisible(), false);
  assert.match(await page.locator('.rng-lottery').innerText(), /Main numbers only/);
  assert.match(await page.locator('.rng-lottery').innerText(), /do not improve your odds/);
  await page.locator('[data-lottery="mega"]').click();
  assert.equal(await page.locator('#num-max').inputValue(), '70');
  await page.locator('[data-lottery="euro"]').click();
  assert.equal(await page.locator('#num-max').inputValue(), '50');
  await page.locator('[data-lottery="lotto649"]').click();
  assert.equal(await page.locator('#num-max').inputValue(), '49');
  assert.equal(await page.locator('#num-count').inputValue(), '6');

  await resetPage(page);
  await page.locator('#num-type').selectOption('decimal');
  assert.equal(await page.locator('#decimals-group').isVisible(), true);
  assert.equal(await page.locator('#num-decimals').inputValue(), '2');
  await page.locator('#num-min').fill('1.234');
  await page.locator('#num-max').fill('2');
  await page.locator('#num-count').fill('1');
  await page.locator('#generate-btn').click();
  assert.match(await page.locator('#num-min-error').innerText(), /more decimal places than the 2/);
  assert.equal(await page.evaluate(() => window.__rng.getSessionCount()), 0);
  await page.locator('#num-min').fill('1.20');
  await page.locator('#num-max').fill('1.20');
  await page.locator('#generate-btn').click();
  assert.equal(await page.locator('#result-copy-text').innerText(), '1.20');
  await page.locator('#num-min').fill('-0');
  await page.locator('#num-max').fill('-0.0');
  await page.locator('#generate-btn').click();
  assert.equal(await page.locator('#result-copy-text').innerText(), '0.00');
  await page.locator('#num-min').fill('-1.5');
  await page.locator('#num-max').fill('0.5');
  await page.locator('#num-decimals').selectOption('1');
  await page.locator('#num-count').fill('21');
  await page.locator('#num-repeat').selectOption('batch');
  await page.locator('#generate-btn').click();
  const decValues = (await page.locator('#result-copy-text').innerText()).split(', ');
  assert.equal(new Set(decValues).size, 21);
  assert.equal(decValues.includes('-1.5'), true);
  assert.equal(decValues.includes('0.0'), true);
  assert.equal(decValues.includes('0.5'), true);
  assert.equal(decValues.includes('-0.0'), false);
  assert.equal(decValues.every((value) => /^-?\d+\.\d$/.test(value)), true);

  await resetPage(page);
  await page.evaluate(() => {
    window.__seq = [8, 3, 5, 1];
    RandomEngine.randomInt = (min, max) => {
      const next = window.__seq.shift();
      if (next < min || next > max) throw new Error('stub out of range ' + next);
      return next;
    };
  });
  await page.locator('#num-type').selectOption('whole');
  await page.locator('#num-min').fill('1');
  await page.locator('#num-max').fill('10');
  await page.locator('#num-count').fill('4');
  await page.locator('#num-repeat').selectOption('allow');
  await page.locator('#num-sort').selectOption('original');
  await clearLayer(page);
  await page.locator('#generate-btn').click();
  assert.equal(await page.locator('#result-copy-text').innerText(), '8, 3, 5, 1');
  const sessionAfterDraw = await page.evaluate(() => window.__rng.getSessionCount());
  await page.locator('#num-sort').selectOption('asc');
  assert.equal(await page.locator('#result-copy-text').innerText(), '1, 3, 5, 8');
  assert.match(await page.locator('#result-summary').innerText(), /Ascending/);
  await page.locator('#num-sort').selectOption('desc');
  assert.equal(await page.locator('#result-copy-text').innerText(), '8, 5, 3, 1');
  await page.locator('#num-sort').selectOption('original');
  assert.equal(await page.locator('#result-copy-text').innerText(), '8, 3, 5, 1');
  assert.equal(await page.evaluate(() => window.__rng.getSessionCount()), sessionAfterDraw);
  assert.equal(namedEvents(await gaEvents(page), 'tool_used').length, 1);

  await resetPage(page);
  await clearToasts(page);
  await page.locator('#generate-btn').click();
  await clearLayer(page);
  const beforeCopy = await page.evaluate(() => window.__copyCalls.length);
  await page.locator('#copy-result-btn').click();
  await page.waitForFunction((n) => window.__copyCalls.length > n && [...document.querySelectorAll('.toast')].some((node) => node.textContent === 'Copied to clipboard!'), beforeCopy);
  const comma = await page.evaluate(() => window.__copyCalls.at(-1));
  assert.equal(comma, await page.locator('#result-copy-text').innerText());
  assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked').length, 1);
  assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked')[0].copy_target, 'result-comma');
  assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked')[0].tool_name, 'random_number_generator');
  await clearToasts(page);
  const beforeLines = await page.evaluate(() => window.__copyCalls.length);
  await page.locator('#copy-lines-btn').click();
  await page.waitForFunction((n) => window.__copyCalls.length > n && [...document.querySelectorAll('.toast')].some((node) => node.textContent === 'Copied to clipboard!'), beforeLines);
  const lines = await page.evaluate(() => window.__copyCalls.at(-1));
  assert.equal(lines.includes('\n') || !lines.includes(', '), true);
  assert.deepEqual(lines.split('\n'), (await page.locator('#result-copy-text').innerText()).split(', '));
  assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked').length, 2);

  const [txt] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#download-txt-btn').click()
  ]);
  assert.match(txt.suggestedFilename(), /\.txt$/);
  assert.equal(fs.readFileSync(await txt.path(), 'utf8'), lines + '\n');
  const [csv] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#download-csv-btn').click()
  ]);
  assert.match(csv.suggestedFilename(), /\.csv$/);
  assert.equal(fs.readFileSync(await csv.path(), 'utf8'), 'number\n' + lines + '\n');
  assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked').length, 2);

  await page.evaluate(() => {
    window.__shareCalls = [];
    navigator.share = (data) => { window.__shareCalls.push(data); return Promise.resolve(); };
  });
  await clearToasts(page);
  const copiesBeforeShare = await page.evaluate(() => window.__copyCalls.length);
  const eventsBeforeShare = namedEvents(await gaEvents(page), 'copy_result_clicked').length;
  await page.locator('#share-btn').click();
  await page.waitForFunction(() => window.__shareCalls.length === 1 && [...document.querySelectorAll('.toast')].some((node) => node.textContent === 'Shared.'));
  assert.deepEqual(await toastTexts(page), ['Shared.']);
  assert.equal(await page.evaluate(() => window.__copyCalls.length), copiesBeforeShare);
  assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked').length, eventsBeforeShare);

  await page.evaluate(() => {
    navigator.share = () => Promise.reject(Object.assign(new Error('closed'), { name: 'AbortError' }));
  });
  await clearToasts(page);
  await page.locator('#share-btn').click();
  await page.waitForTimeout(100);
  assert.deepEqual(await toastTexts(page), []);
  assert.equal(await page.evaluate(() => window.__copyCalls.length), copiesBeforeShare);
  assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked').length, eventsBeforeShare);

  await page.locator('#num-count').fill('60');
  await page.locator('#num-min').fill('1');
  await page.locator('#num-max').fill('1000');
  await page.locator('#num-repeat').selectOption('allow');
  await page.locator('#generate-btn').click();
  await page.evaluate(() => { delete navigator.share; });
  await clearToasts(page);
  await clearLayer(page);
  await page.locator('#share-btn').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((node) => node.textContent === 'Copied the summary, result, and page link.'));
  const fallbackShare = await page.evaluate(() => window.__copyCalls.at(-1));
  assert.match(fallbackShare, /Use Copy or Download for the full list\./);
  assert.equal((fallbackShare.match(/\d+/g) || []).length < 60, true);
  assert.deepEqual(await toastTexts(page), ['Copied the summary, result, and page link.']);
  assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked').length, 0);

  await page.evaluate(() => {
    navigator.share = () => Promise.reject(Object.assign(new Error('nope'), { name: 'NotAllowedError' }));
  });
  await clearToasts(page);
  await page.locator('#share-btn').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((node) => node.textContent === 'Share failed. Copied the summary, result, and page link.'));
  assert.deepEqual(await toastTexts(page), ['Share failed. Copied the summary, result, and page link.']);
  assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked').length, 0);

  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('denied'));
    document.execCommand = (cmd) => { window.__exec = cmd; return false; };
  });
  await clearToasts(page);
  await clearLayer(page);
  await page.locator('#copy-result-btn').click();
  await page.waitForTimeout(80);
  assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked').length, 0);
  assert.match((await toastTexts(page)).join(' '), /Failed to copy/);
  await page.evaluate(() => { document.execCommand = () => true; });
  await clearToasts(page);
  await page.locator('#copy-lines-btn').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((node) => node.textContent === 'Copied to clipboard!'));
  assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked').length, 1);
  assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked')[0].copy_target, 'result-lines');

  await resetPage(page);
  await page.locator('#num-min').fill('1');
  await page.locator('#num-max').fill('100');
  await page.locator('#num-count').fill('1');
  await page.locator('#num-repeat').selectOption('across');
  await page.locator('#num-sort').selectOption('original');
  await page.locator('#num-type').selectOption('whole');
  await page.locator('#generate-btn').click();
  const firstPrize = await page.locator('#result-copy-text').innerText();
  assert.match(await page.locator('#round-remaining').innerText(), /Remaining: 99 of 100 · Drawn: 1/);
  assert.equal(await page.locator('#round-reset').isVisible(), true);
  assert.equal(await page.locator('#round-reset-confirm').isVisible(), false);
  assert.equal(await page.locator('#round-restart').isVisible(), false);
  assert.equal(await page.locator('#decimals-group').isVisible(), false);
  await page.locator('#num-count').fill('2');
  await page.locator('#generate-btn').click();
  const second = (await page.locator('#result-copy-text').innerText()).split(', ');
  assert.equal(second.length, 2);
  assert.equal(second.includes(firstPrize), false);
  assert.match(await page.locator('#round-remaining').innerText(), /Remaining: 97 of 100 · Drawn: 3/);
  assert.equal(await page.locator('#num-count').inputValue(), '2');
  await page.locator('#num-count').fill('1');
  await page.locator('#generate-btn').click();
  const third = await page.locator('#result-copy-text').innerText();
  assert.equal([firstPrize, ...second, third].filter((v, i, arr) => arr.indexOf(v) === i).length, 4);
  assert.match(await page.locator('#round-remaining').innerText(), /Drawn: 4/);
  const drawnBeforeSort = await page.evaluate(() => window.__rng.getRound().drawn);
  const sessionBeforeSort = await page.evaluate(() => window.__rng.getSessionCount());
  await clearLayer(page);
  await page.locator('#num-sort').selectOption('asc');
  await page.locator('#num-sort').selectOption('desc');
  await page.locator('#num-sort').selectOption('original');
  assert.equal(await page.evaluate(() => window.__rng.getRound().drawn), drawnBeforeSort);
  assert.equal(await page.evaluate(() => window.__rng.getSessionCount()), sessionBeforeSort);
  assert.equal(namedEvents(await gaEvents(page), 'tool_used').length, 0);

  await page.locator('button[data-quick-max="10"]').click();
  assert.equal(await page.locator('#round-banner').isVisible(), true);
  assert.match(await page.locator('#round-banner-text').innerText(), /start a new round/i);
  assert.equal(await page.evaluate(() => window.__rng.getRound().drawn), 4);
  assert.equal(await page.evaluate(() => window.__rng.getRound().width), 100);
  await clearLayer(page);
  await page.locator('#round-keep').click();
  assert.equal(await page.locator('#round-banner').isVisible(), false);
  assert.equal(await page.locator('#num-min').inputValue(), '1');
  assert.equal(await page.locator('#num-max').inputValue(), '100');
  assert.equal(await page.locator('#num-count').inputValue(), '1');
  assert.equal(await page.locator('#num-repeat').inputValue(), 'across');
  assert.equal(await page.evaluate(() => window.__rng.getRound().drawn), 4);
  assert.equal(namedEvents(await gaEvents(page), 'tool_used').length, 0);
  await page.locator('#generate-btn').click();
  assert.equal(await page.evaluate(() => window.__rng.getRound().width), 100);
  assert.equal(await page.evaluate(() => window.__rng.getRound().drawn), 5);

  await page.locator('details.rng-lottery summary').click();
  await page.locator('[data-lottery="powerball"]').click();
  assert.equal(await page.locator('#round-banner').isVisible(), true);
  assert.equal(await page.evaluate(() => window.__rng.getRound().drawn), 5);
  assert.equal(await page.locator('#num-repeat').inputValue(), 'batch');
  await page.locator('#round-keep').click();
  assert.equal(await page.locator('#num-repeat').inputValue(), 'across');
  assert.equal(await page.locator('#num-max').inputValue(), '100');
  assert.equal(await page.evaluate(() => window.__rng.getRound().drawn), 5);

  await page.locator('#num-max').fill('3');
  await page.locator('#num-count').fill('9');
  assert.equal(await page.locator('#round-banner').isVisible(), true);
  await clearLayer(page);
  await page.locator('#generate-btn').click();
  assert.match(await page.locator('#form-error').innerText(), /not changed/);
  assert.equal(await page.evaluate(() => window.__rng.getRound().drawn), 5);
  assert.equal(namedEvents(await gaEvents(page), 'tool_used').length, 0);
  await page.locator('#round-keep').click();
  assert.equal(await page.locator('#num-count').inputValue(), '9');
  assert.equal(await page.locator('#num-sort').inputValue(), 'asc');
  assert.equal(await page.locator('#num-max').inputValue(), '100');
  assert.equal(await page.locator('#num-repeat').inputValue(), 'across');

  await resetPage(page);
  await page.locator('#num-min').fill('1');
  await page.locator('#num-max').fill('3');
  await page.locator('#num-count').fill('1');
  await page.locator('#num-repeat').selectOption('across');
  for (let i = 0; i < 3; i++) await page.locator('#generate-btn').click();
  assert.match(await page.locator('#round-message').innerText(), new RegExp(POOL_EXHAUSTED));
  assert.equal(await page.locator('#round-restart').isVisible(), true);
  assert.equal(await page.locator('#round-reset-confirm').isVisible(), false);
  assert.equal((await page.locator('#round-message').innerText()).includes('50,000'), false);
  const sessionAtPool = await page.evaluate(() => window.__rng.getSessionCount());
  await page.locator('#generate-btn').click();
  assert.equal(await page.evaluate(() => window.__rng.getSessionCount()), sessionAtPool);
  assert.match(await page.locator('#num-count-error').innerText(), new RegExp(POOL_EXHAUSTED));
  assert.equal(await page.locator('#count-fix-wrap').isVisible(), false);
  await page.locator('#round-restart').click();
  assert.match(await page.locator('#round-remaining').innerText(), /Remaining: 3 of 3 · Drawn: 0/);
  await page.locator('#generate-btn').click();
  assert.equal(await page.evaluate(() => window.__rng.getSessionCount()), sessionAtPool + 1);

  await resetPage(page);
  await page.locator('#num-min').fill('1');
  await page.locator('#num-max').fill('60000');
  await page.locator('#num-count').fill('1000');
  await page.locator('#num-repeat').selectOption('across');
  const cap = await page.evaluate(() => {
    const started = performance.now();
    for (let i = 0; i < 50; i++) document.getElementById('generate-btn').click();
    return {
      ms: Math.round(performance.now() - started),
      session: window.__rng.getSessionCount(),
      drawn: window.__rng.getRound().drawn,
      message: document.getElementById('round-message').textContent
    };
  });
  assert.equal(cap.session, 50);
  assert.equal(cap.drawn, 50000);
  assert.equal(cap.message, CAP_MESSAGE);
  assert.equal(cap.ms < 20000, true, 'cap loop took ' + cap.ms + 'ms');
  console.log('CAP', cap.ms + 'ms');
  const beforeOverCap = cap.session;
  await page.locator('#num-count').fill('1');
  await page.locator('#generate-btn').click();
  assert.equal(await page.evaluate(() => window.__rng.getSessionCount()), beforeOverCap);
  assert.equal(await page.evaluate(() => window.__rng.getRound().drawn), 50000);
  assert.match(await page.locator('#num-count-error').innerText(), new RegExp(CAP_MESSAGE.replace(/[.]/g, '\\.')));
  assert.equal((await page.locator('#round-message').innerText()).includes('All 60,000'), false);
  assert.match(await page.locator('#round-remaining').innerText(), /Remaining: 10,000 of 60,000 · Drawn: 50,000/);
  assert.equal(await page.locator('#round-reset-confirm').isVisible(), false);
  await page.locator('#round-restart').click();
  assert.equal(await page.evaluate(() => window.__rng.getRound().drawn), 0);
  assert.match(await page.locator('#round-remaining').innerText(), /Remaining: 60,000 of 60,000 · Drawn: 0/);
  assert.equal(await page.locator('#round-reset-confirm').isVisible(), false);

  await resetPage(page);
  await page.evaluate(() => window.__rng.setHistoryCap(180));
  await page.locator('#num-min').fill('1');
  await page.locator('#num-max').fill('500');
  await page.locator('#num-count').fill('80');
  await page.locator('#num-repeat').selectOption('allow');
  await page.locator('#generate-btn').click();
  const preview = await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem(window.__rng.historyKey));
    return { preview: raw[0].preview, stored: raw[0].original.length, total: raw[0].totalCount };
  });
  assert.equal(preview.preview, true);
  assert.equal(preview.stored, 8);
  assert.equal(preview.total, 80);
  assert.match(await page.locator('#rng-history').innerText(), /Preview/);
  assert.match(await page.locator('#rng-history').innerText(), /does not hold the full list/);
  assert.equal(await page.locator('.rng-history-use').count(), 0);
  assert.equal(await page.locator('.rng-history-copy').innerText(), 'Copy preview');
  const beforePreview = await page.evaluate(() => ({
    session: window.__rng.getSessionCount(),
    draw: window.__rng.getLastDraw(),
    round: window.__rng.getRound(),
    min: document.getElementById('num-min').value,
    max: document.getElementById('num-max').value,
    count: document.getElementById('num-count').value,
    sort: document.getElementById('num-sort').value,
    repeat: document.getElementById('num-repeat').value,
    type: document.getElementById('num-type').value
  }));
  await clearToasts(page);
  await clearLayer(page);
  await page.locator('.rng-history-copy').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((node) => node.textContent === 'Copied to clipboard!'));
  const copiedPreview = await page.evaluate(() => window.__copyCalls.at(-1));
  const storedPreview = await page.evaluate(() => JSON.parse(localStorage.getItem(window.__rng.historyKey))[0].original.join(', '));
  assert.equal(copiedPreview, storedPreview);
  assert.equal(copiedPreview.split(', ').length, 8);
  assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked')[0].copy_target, 'history-preview');
  assert.deepEqual(await page.evaluate(() => ({
    session: window.__rng.getSessionCount(),
    draw: window.__rng.getLastDraw(),
    round: window.__rng.getRound(),
    min: document.getElementById('num-min').value,
    max: document.getElementById('num-max').value,
    count: document.getElementById('num-count').value,
    sort: document.getElementById('num-sort').value,
    repeat: document.getElementById('num-repeat').value,
    type: document.getElementById('num-type').value
  })), beforePreview);

  await resetPage(page);
  await page.locator('#num-count').fill('12');
  await page.locator('#num-min').fill('1');
  await page.locator('#num-max').fill('50');
  await page.locator('#num-repeat').selectOption('batch');
  await page.locator('#generate-btn').click();
  const fullList = await page.locator('#result-copy-text').innerText();
  await page.locator('.rng-history-expand').click();
  assert.equal(await page.locator('.rng-history-full').innerText(), fullList);
  const beforeHistory = await page.evaluate(() => ({
    session: window.__rng.getSessionCount(),
    draw: window.__rng.getLastDraw(),
    round: window.__rng.getRound(),
    count: document.getElementById('num-count').value
  }));
  await clearToasts(page);
  await page.locator('.rng-history-copy').first().click();
  await page.waitForFunction(() => window.__copyCalls.at(-1) === document.getElementById('result-copy-text').textContent);
  assert.equal(await page.evaluate(() => window.__copyCalls.at(-1)), fullList);
  assert.deepEqual(await page.evaluate(() => ({
    session: window.__rng.getSessionCount(),
    draw: window.__rng.getLastDraw(),
    round: window.__rng.getRound(),
    count: document.getElementById('num-count').value
  })), beforeHistory);
  await page.locator('#num-count').fill('1');
  for (let i = 0; i < 11; i++) await page.locator('#generate-btn').click();
  assert.equal(await page.locator('.rng-history-item').count(), 10);
  assert.equal(await page.locator('.rng-history-use').count(), 0);
  assert.equal(await page.evaluate(() => window.__rng.getSessionCount()), 12);
  await page.locator('#rng-clear-history').click();
  assert.match(await page.locator('#rng-history').innerText(), /No history yet/);
  assert.equal(await page.evaluate(() => localStorage.getItem(window.__rng.historyKey)), null);

  await page.locator('#num-repeat').selectOption('across');
  await page.locator('#num-count').fill('1');
  await page.locator('#num-max').fill('20');
  await page.locator('#generate-btn').click();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__rng);
  assert.equal(await page.evaluate(() => window.__rng.getRound()), null);
  assert.equal(await page.locator('.rng-history-item').count() > 0, true);
  assert.match(await page.locator('#round-reload-note').innerText(), /resets if you reload/);

  await resetPage(page);
  await page.evaluate(() => {
    window.__seq = [8, 3, 5, 1];
    RandomEngine.randomInt = (min, max) => {
      const next = window.__seq.shift();
      if (next < min || next > max) throw new Error('stub out of range ' + next);
      return next;
    };
  });
  await page.locator('#num-min').fill('1');
  await page.locator('#num-max').fill('10');
  await page.locator('#num-count').fill('4');
  await page.locator('#num-repeat').selectOption('allow');
  await page.locator('#num-sort').selectOption('asc');
  await page.locator('#generate-btn').click();
  assert.equal(await page.locator('#result-copy-text').innerText(), '1, 3, 5, 8');
  assert.match(await page.locator('#result-summary').innerText(), /Ascending/);
  const savedHistory = await page.evaluate(() => JSON.parse(localStorage.getItem(window.__rng.historyKey))[0]);
  assert.deepEqual(savedHistory.original, ['1', '3', '5', '8']);
  assert.match(savedHistory.summary, /Ascending/);
  assert.match(await page.locator('.rng-history-item').first().innerText(), /1, 3, 5, 8/);
  assert.match(await page.locator('.rng-history-item').first().innerText(), /Ascending/);
  await clearToasts(page);
  await page.locator('.rng-history-copy').first().click();
  await page.waitForFunction(() => window.__copyCalls.at(-1) === '1, 3, 5, 8');
  await page.locator('#num-sort').selectOption('desc');
  assert.equal(await page.locator('#result-copy-text').innerText(), '8, 5, 3, 1');
  const savedAfterSort = await page.evaluate(() => JSON.parse(localStorage.getItem(window.__rng.historyKey))[0]);
  assert.deepEqual(savedAfterSort.original, ['1', '3', '5', '8']);
  assert.match(savedAfterSort.summary, /Ascending/);
  assert.match(await page.locator('.rng-history-nums').first().innerText(), /1, 3, 5, 8/);
  assert.equal((await page.locator('.rng-history-nums').first().innerText()).includes('8, 5, 3, 1'), false);
  assert.equal(await page.locator('.rng-history-use').count(), 0);

  await resetPage(page);
  await page.locator('#num-min').fill('1');
  await page.locator('#num-max').fill('5');
  await page.locator('#num-count').fill('3');
  await page.locator('#num-repeat').selectOption('across');
  await page.locator('#num-sort').selectOption('original');
  await page.locator('#num-type').selectOption('whole');
  await page.locator('#generate-btn').click();
  assert.match(await page.locator('#round-remaining').innerText(), /Remaining: 2 of 5 · Drawn: 3/);
  const sessionBeforeKeep = await page.evaluate(() => window.__rng.getSessionCount());
  await page.locator('#num-max').fill('20');
  assert.equal(await page.locator('#round-banner').isVisible(), true);
  await page.locator('#num-count').fill('4');
  await page.locator('#num-sort').selectOption('desc');
  await page.locator('#round-keep').click();
  assert.equal(await page.locator('#round-banner').isVisible(), false);
  assert.equal(await page.locator('#num-min').inputValue(), '1');
  assert.equal(await page.locator('#num-max').inputValue(), '5');
  assert.equal(await page.locator('#num-type').inputValue(), 'whole');
  assert.equal(await page.locator('#num-repeat').inputValue(), 'across');
  assert.equal(await page.locator('#decimals-group').isVisible(), false);
  assert.equal(await page.locator('#num-count').inputValue(), '4');
  assert.equal(await page.locator('#num-sort').inputValue(), 'desc');
  assert.equal(await page.evaluate(() => window.__rng.getRound().drawn), 3);
  assert.equal(await page.evaluate(() => window.__rng.getSessionCount()), sessionBeforeKeep);
  await clearLayer(page);
  await page.locator('#generate-btn').click();
  assert.match(await page.locator('#num-count-error').innerText(), /only 2 numbers remain/);
  assert.equal(await page.locator('#count-fix-btn').innerText(), 'Draw remaining (2)');
  assert.equal(await page.locator('#num-count').inputValue(), '4');
  assert.equal(await page.evaluate(() => window.__rng.getRound().drawn), 3);
  assert.equal(await page.evaluate(() => window.__rng.getSessionCount()), sessionBeforeKeep);
  assert.equal(namedEvents(await gaEvents(page), 'tool_used').length, 0);

  await resetPage(page);
  await page.locator('#num-min').fill('1');
  await page.locator('#num-max').fill('5');
  await page.locator('#num-count').fill('1');
  await page.locator('#num-repeat').selectOption('across');
  await page.locator('#generate-btn').click();
  const drawnBeforeReset = await page.evaluate(() => window.__rng.getRound().drawn);
  await page.locator('#round-reset').click();
  assert.equal(await page.locator('#round-reset-confirm').isVisible(), true);
  assert.equal(await page.locator('#round-reset-yes').isVisible(), true);
  assert.equal(await page.locator('#round-reset-no').isVisible(), true);
  assert.equal(await page.evaluate(() => window.__rng.getRound().drawn), drawnBeforeReset);
  await page.locator('#round-reset-no').click();
  assert.equal(await page.locator('#round-reset-confirm').isVisible(), false);
  assert.equal(await page.locator('#round-reset').isVisible(), true);
  assert.equal(await page.evaluate(() => window.__rng.getRound().drawn), drawnBeforeReset);
  assert.match(await page.locator('#round-remaining').innerText(), /Remaining: 4 of 5 · Drawn: 1/);
  await page.locator('#round-reset').click();
  await page.locator('#round-reset-yes').click();
  assert.equal(await page.evaluate(() => window.__rng.getRound().drawn), 0);
  assert.match(await page.locator('#round-remaining').innerText(), /Remaining: 5 of 5 · Drawn: 0/);
  assert.equal(await page.locator('#round-reset-confirm').isVisible(), false);

  await resetPage(page);
  await page.locator('#num-count').fill('50');
  await page.locator('#num-min').fill('1');
  await page.locator('#num-max').fill('1000');
  await page.locator('#num-repeat').selectOption('allow');
  await page.locator('#generate-btn').click();
  await clearLayer(page);
  await clearToasts(page);
  await page.evaluate(() => {
    window.__shareCalls = [];
    navigator.share = (data) => { window.__shareCalls.push(data); return Promise.resolve(); };
  });
  await page.locator('#share-btn').click();
  await page.waitForFunction(() => window.__shareCalls.length === 1);
  const native50 = await page.evaluate(() => window.__shareCalls[0].text);
  const values50 = (await page.locator('#result-copy-text').innerText()).split(', ');
  assert.equal(values50.length, 50);
  await page.evaluate(() => { delete navigator.share; });
  await clearToasts(page);
  const copiesAt50 = await page.evaluate(() => window.__copyCalls.length);
  await page.locator('#share-btn').click();
  await page.waitForFunction((n) => window.__copyCalls.length > n, copiesAt50);
  const fallback50 = await page.evaluate(() => window.__copyCalls.at(-1));
  assert.equal(native50, fallback50);
  assert.equal(native50.includes(values50.join(', ')), true);
  assert.equal(native50.includes('Use Copy or Download for the full list.'), false);
  assert.equal(native50.includes(page.url()), true);
  assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked').length, 0);

  await page.locator('#num-count').fill('51');
  await page.locator('#generate-btn').click();
  await clearLayer(page);
  await clearToasts(page);
  await page.evaluate(() => {
    window.__shareCalls = [];
    navigator.share = (data) => { window.__shareCalls.push(data); return Promise.resolve(); };
  });
  await page.locator('#share-btn').click();
  await page.waitForFunction(() => window.__shareCalls.length === 1);
  const native51 = await page.evaluate(() => window.__shareCalls[0].text);
  const values51 = (await page.locator('#result-copy-text').innerText()).split(', ');
  assert.equal(values51.length, 51);
  await page.evaluate(() => { delete navigator.share; });
  await clearToasts(page);
  const copiesAt51 = await page.evaluate(() => window.__copyCalls.length);
  await page.locator('#share-btn').click();
  await page.waitForFunction((n) => window.__copyCalls.length > n, copiesAt51);
  const fallback51 = await page.evaluate(() => window.__copyCalls.at(-1));
  assert.equal(native51, fallback51);
  assert.equal(native51.includes(values51.slice(0, 8).join(', ') + ' … and 43 more.'), true);
  assert.equal(native51.includes('51 numbers total.'), true);
  assert.equal(native51.includes('Use Copy or Download for the full list.'), true);
  assert.equal(native51.includes(values51.join(', ')), false);
  assert.equal(native51.includes(page.url()), true);
  assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked').length, 0);

  await resetPage(page);
  await page.locator('#num-count').fill('1000');
  await page.locator('#num-min').fill('1');
  await page.locator('#num-max').fill('5000');
  await page.locator('#num-repeat').selectOption('batch');
  const batchStarted = Date.now();
  await page.locator('#generate-btn').click();
  const batchMs = Date.now() - batchStarted;
  assert.equal(batchMs < 5000, true, 'UI 1000 draw took ' + batchMs);
  const scroll = await page.locator('#result-scroll').evaluate((el) => ({
    scroll: el.scrollHeight,
    client: el.clientHeight,
    badges: el.querySelectorAll('.number-badge').length
  }));
  assert.equal(scroll.badges, 1000);
  assert.equal(scroll.scroll > scroll.client, true);
  await page.locator('#generator-card, .generator-card').first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(ARTIFACTS, 'rng-desktop-batch-1000.png') });
  console.log('BATCH_UI', batchMs + 'ms', scroll);

  await page.locator('#num-count').fill('6');
  await page.locator('#num-max').fill('50');
  await page.locator('#num-sort').selectOption('asc');
  await page.locator('#num-repeat').selectOption('batch');
  await page.locator('#generate-btn').click();
  await page.locator('#rng-history').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(ARTIFACTS, 'rng-history-sorted.png') });
  assert.equal(await page.locator('.rng-history-use').count(), 0);
  assert.match(await page.locator('.rng-history-item').first().innerText(), /Ascending/);

  await page.locator('#generate-btn').evaluate((el) => {
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  });
  await page.waitForFunction(() => {
    const rect = document.getElementById('generate-btn').getBoundingClientRect();
    const result = document.getElementById('result-display').getBoundingClientRect();
    return rect.top > 80 && rect.bottom < window.innerHeight && result.top >= rect.bottom - 1 && result.top < window.innerHeight;
  });
  await page.screenshot({ path: path.join(ARTIFACTS, 'rng-desktop-1280x800.png') });
  const desktopLayout = await page.evaluate(() => {
    const gen = document.getElementById('generate-btn');
    const result = document.getElementById('result-display');
    const form = document.getElementById('rng-form');
    const lottery = document.querySelector('details.rng-lottery');
    const presets = [...document.querySelectorAll('.preset-btn, details.rng-lottery')];
    const between = presets.filter((el) => (gen.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) && (el.compareDocumentPosition(result) & Node.DOCUMENT_POSITION_FOLLOWING));
    return {
      resultFollowsForm: form.nextElementSibling === result,
      generateIsLast: form.lastElementChild.id === 'generate-btn',
      between: between.length,
      lotteryAfter: (result.compareDocumentPosition(lottery) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    };
  });
  assert.equal(desktopLayout.resultFollowsForm, true);
  assert.equal(desktopLayout.generateIsLast, true);
  assert.equal(desktopLayout.between, 0);
  assert.equal(desktopLayout.lotteryAfter, true);

  await page.locator('#num-repeat').selectOption('across');
  await page.locator('#num-count').fill('1');
  await page.locator('#num-max').fill('40');
  await page.locator('#generate-btn').click();
  await page.locator('#round-reset').click();
  assert.equal(await page.locator('#round-reset-confirm').isVisible(), true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#round-panel').evaluate((el) => el.scrollIntoView({ block: 'start', inline: 'nearest' }));
  await page.waitForFunction(() => {
    const panel = document.getElementById('round-panel').getBoundingClientRect();
    const gen = document.getElementById('generate-btn').getBoundingClientRect();
    const result = document.getElementById('result-display').getBoundingClientRect();
    return panel.top < 160 && gen.top > panel.top && result.top > gen.bottom && result.top < 844;
  });
  await page.screenshot({ path: path.join(ARTIFACTS, 'rng-mobile-390x844.png') });
  const mobileLayout = await page.evaluate(() => {
    const gen = document.getElementById('generate-btn');
    const result = document.getElementById('result-display');
    const form = document.getElementById('rng-form');
    const presets = [...document.querySelectorAll('.preset-btn, details.rng-lottery')];
    const between = presets.filter((el) => (gen.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) && (el.compareDocumentPosition(result) & Node.DOCUMENT_POSITION_FOLLOWING));
    const genTop = gen.getBoundingClientRect().top;
    const resultTop = result.getBoundingClientRect().top;
    return {
      resultFollowsForm: form.nextElementSibling === result,
      between: between.length,
      resultBelowGenerate: resultTop > genTop,
      remaining: document.getElementById('round-remaining').textContent,
      confirm: !document.getElementById('round-reset-confirm').hidden
    };
  });
  assert.equal(mobileLayout.resultFollowsForm, true);
  assert.equal(mobileLayout.between, 0);
  assert.equal(mobileLayout.resultBelowGenerate, true);
  assert.equal(mobileLayout.confirm, true);
  assert.match(mobileLayout.remaining, /Remaining: 39 of 40 · Drawn: 1/);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  assert.equal(overflow, false);

  assert.equal(gaBag.blocked.length > 0, true);
  assert.deepEqual(pageErrors, []);

  const cryptoContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await cryptoContext.addInitScript(() => {
    const orig = Math.random;
    let calls = 0;
    Math.random = function() { calls += 1; return orig(); };
    Object.defineProperty(Math, '__randomCalls', { get() { return calls; } });
    const fake = {};
    try {
      Object.defineProperty(window, 'crypto', { configurable: true, get() { return fake; } });
    } catch (e) {
      try {
        Object.defineProperty(Crypto.prototype, 'getRandomValues', { configurable: true, writable: true, value: undefined });
      } catch (err) {}
    }
  });
  await cryptoContext.route('**/*', (route) => {
    if (GA_HOST.test(route.request().url())) return route.abort();
    return route.continue();
  });
  const cryptoPage = await cryptoContext.newPage();
  const cryptoErrors = [];
  cryptoPage.on('pageerror', (error) => cryptoErrors.push(error.message));
  await cryptoPage.goto(base + '/tools/random-number-generator/', { waitUntil: 'domcontentloaded' });
  const fallback = await cryptoPage.evaluate(() => {
    const before = Math.__randomCalls;
    document.getElementById('num-min').value = '1';
    document.getElementById('num-max').value = '6';
    document.getElementById('num-count').value = '4';
    document.getElementById('num-repeat').value = 'allow';
    document.getElementById('generate-btn').click();
    const values = document.getElementById('result-copy-text').textContent.split(', ').map(Number);
    return {
      cryptoType: typeof crypto.getRandomValues,
      calls: Math.__randomCalls - before,
      values,
      session: window.__rng.getSessionCount()
    };
  });
  assert.notEqual(fallback.cryptoType, 'function');
  assert.equal(fallback.calls > 0, true);
  assert.equal(fallback.values.length, 4);
  assert.equal(fallback.values.every((n) => n >= 1 && n <= 6), true);
  assert.equal(fallback.session, 1);
  assert.deepEqual(cryptoErrors, []);
  await cryptoContext.close();

  console.log(JSON.stringify({
    result: 'pass',
    unit,
    capMs: cap.ms,
    batchMs,
    blockedGa: gaBag.blocked.length,
    screenshots: [
      'rng-desktop-1280x800.png',
      'rng-mobile-390x844.png',
      'rng-desktop-batch-1000.png',
      'rng-history-sorted.png'
    ]
  }, null, 2));
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
