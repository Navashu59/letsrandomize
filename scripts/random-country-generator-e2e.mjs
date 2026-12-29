#!/usr/bin/env node
/**
 * Dataset, SEO, product, copy/share, history, accessibility, privacy, and
 * dual-viewport checks for /tools/random-country-generator/.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PAGE = '/tools/random-country-generator/';
const CANONICAL = 'https://letsrandomize.org/tools/random-country-generator/';
const TITLE = 'Random Country Generator — Pick 1–20 Countries by Continent';
const DESCRIPTION = 'Choose from 196 country entries, pick 1–20 by continent, and copy flags, capitals, and approximate population figures. Free and ad-free.';
const H1 = 'Random Country Generator';
const FILTER_NOTICE = 'Filter changed — click Generate Country to apply.';
const GA_HOST = /google-analytics\.com|googletagmanager\.com|analytics\.google\.com|doubleclick\.net/i;
const BASELINE = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/random-country-generator-seo.json'), 'utf8'));
const CONTINENT_COUNTS = { Africa: 54, Asia: 48, Europe: 45, 'North America': 23, 'South America': 12, Oceania: 14 };
const INVALID_COUNTS = ['', '0', '-1', '2.5', '21', 'abc', '1e2'];
const INCLUSION = 'This generator uses a curated list of 196 country entries: 193 United Nations member states, the two UN non-member observer states (the Holy See and the State of Palestine), and Taiwan, China as a separate entry for geographic selection. The Holy See is represented by the Vatican City entry in this generator. Dependent territories are not included.';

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

function decodeSeoText(value) {
  return String(value)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function extractSeo(html) {
  const title = (html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '';
  const description = (html.match(/<meta\s+name="description"\s+content="([^"]*)"/i) || [])[1] || '';
  const canonical = (html.match(/<link\s+rel="canonical"\s+href="([^"]*)"/i) || [])[1] || '';
  const h1 = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
  const jsonLd = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map((m) => m[1].trim());
  return { title, description, canonical, h1, jsonLd };
}

function extractDataset(html) {
  const start = html.indexOf('var COUNTRIES');
  const end = html.indexOf('var generateBtn');
  assert.ok(start !== -1 && end !== -1, 'COUNTRIES block missing');
  const ctx = {};
  vm.runInNewContext(html.slice(start, end) + '\nthis.COUNTRIES = COUNTRIES;', ctx);
  return ctx.COUNTRIES;
}

const UNPAIRED_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const LONG_COUNTRY_NAMES = [
  'Saint Vincent and the Grenadines',
  'Bosnia and Herzegovina',
  'Central African Republic',
  'United Arab Emirates',
  'Antigua and Barbuda',
  'Trinidad and Tobago',
  'Sao Tome and Principe'
];

function extractHistoryLine(html) {
  const start = html.indexOf('function continentLabel');
  const end = html.indexOf('function escapeHtml');
  assert.ok(start !== -1 && end !== -1, 'historyLine block missing');
  const ctx = {};
  vm.runInNewContext(html.slice(start, end) + '\nthis.historyLine = historyLine;', ctx);
  return ctx.historyLine;
}

function continentLabelForTest(value) {
  return value === 'all' ? 'All Continents' : value;
}

function historyPrefix(actual, requested, continent, capped) {
  return capped
    ? (actual + ' countries (requested ' + requested + ', ' + continentLabelForTest(continent) + '): ')
    : (actual + ' countries (' + continentLabelForTest(continent) + '): ');
}

function assertBoundedHistory(line, items, requested, actual, continent, capped, label) {
  assert.equal(typeof line, 'string', label + ' history type');
  assert.ok(line.length <= 200, label + ' history UTF-16 length ' + line.length);
  assert.equal(UNPAIRED_SURROGATE.test(line), false, label + ' unpaired UTF-16 surrogate');
  if (items.length === 1 && !capped) {
    assert.equal(line, items[0].f + ' ' + items[0].n + ' (' + items[0].cap + ')', label + ' single-country history');
    return;
  }
  const prefix = historyPrefix(actual, requested, continent, capped);
  assert.ok(line.startsWith(prefix), label + ' history prefix: ' + line);
  let rest = line.slice(prefix.length);
  const more = rest.match(/, \+(\d+) more$/) || rest.match(/, \+ (\d+) more$/);
  let shownCount = items.length;
  if (more) {
    shownCount = items.length - Number(more[1]);
    rest = rest.slice(0, more.index);
    assert.equal(Number(more[1]), items.length - shownCount, label + ' + N more count');
  }
  assert.ok(shownCount >= 1 && shownCount <= items.length, label + ' shown count ' + shownCount);
  const expectedShown = items.slice(0, shownCount).map((item) => item.f + ' ' + item.n).join(', ');
  assert.equal(rest, expectedShown, label + ' complete country tokens only');
  for (const item of items.slice(0, shownCount)) {
    assert.ok(line.includes(item.n), label + ' complete name ' + item.n);
    assert.ok(line.includes(item.f + ' ' + item.n), label + ' complete flag+name ' + item.n);
  }
  if (shownCount < items.length) {
    assert.ok(more, label + ' missing + N more');
    assert.equal(Number(more[1]), items.length - shownCount, label + ' remainder');
  } else {
    assert.equal(more, null, label + ' unexpected + N more');
  }
}

function longestCountries(dataset, count, continent) {
  const pool = continent && continent !== 'all' ? dataset.filter((item) => item.co === continent) : dataset.slice();
  return pool
    .slice()
    .sort((a, b) => (b.f + ' ' + b.n).length - (a.f + ' ' + a.n).length || a.n.localeCompare(b.n))
    .slice(0, count);
}

async function forceShuffleOrder(page, ids) {
  await page.evaluate((order) => {
    RandomEngine.randomShuffle = function(pool) {
      const byId = {};
      pool.forEach((item) => { byId[item.id] = item; });
      const picked = [];
      order.forEach((id) => { if (byId[id]) picked.push(byId[id]); });
      pool.forEach((item) => { if (order.indexOf(item.id) === -1) picked.push(item); });
      return picked;
    };
  }, ids);
}

async function assertCopyAndShareContainAll(page, countries, label) {
  await page.evaluate(() => {
    window.__clipboardWrites = [];
    const orig = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = async (text) => {
      window.__clipboardWrites.push(String(text));
      return orig(text);
    };
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  });
  const expected = countries.map(formatCountry).join('\n\n');
  await page.locator('#copy-all-btn').click();
  await page.waitForTimeout(80);
  const copied = await readClipboard(page);
  assert.equal(copied, expected, label + ' Copy All full batch');
  for (const country of countries) {
    assert.ok(copied.includes(country.n), label + ' Copy All includes ' + country.n);
  }
  await page.locator('#share-btn').click();
  await page.waitForTimeout(120);
  const writes = await page.evaluate(() => window.__clipboardWrites);
  const shared = writes[writes.length - 1];
  assert.equal(shared, expected + '\n\n' + CANONICAL, label + ' Share full batch');
  for (const country of countries) {
    assert.ok(shared.includes(country.n), label + ' Share includes ' + country.n);
  }
}

function isFlagEmoji(value) {
  const points = [...String(value)].map((ch) => ch.codePointAt(0));
  return points.length === 2 && points.every((cp) => cp >= 0x1F1E6 && cp <= 0x1F1FF);
}

function eventsFrom(layer) {
  return (layer || []).filter((entry) => entry && entry[0] === 'event').map((entry) => ({ name: entry[1], params: entry[2] || {} }));
}

async function readEvents(page) {
  return eventsFrom(await page.evaluate(() => (window.dataLayer || []).map((item) => Array.from(item))));
}

async function toolUsedCount(page) {
  return (await readEvents(page)).filter((event) => event.name === 'tool_used').length;
}

async function historyValues(page) {
  return page.evaluate(() => [...document.querySelectorAll('#history-panel .history-item span')].map((el) => el.textContent));
}

async function resultCards(page) {
  return page.locator('#result-content .country-card').evaluateAll((nodes) => nodes.map((node) => ({
    id: node.getAttribute('data-country-id'),
    name: (node.querySelector('.country-name') || {}).textContent || '',
    capital: ((node.querySelector('.country-info-item strong') || {}).textContent || ''),
    copyButtons: node.querySelectorAll('.country-copy').length
  })));
}

async function grantClipboard(context) {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
}

async function readClipboard(page) {
  return page.evaluate(() => navigator.clipboard.readText());
}

async function setCountRaw(page, value) {
  await page.evaluate((raw) => {
    const input = document.getElementById('country-count');
    input.value = raw;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

async function generate(page) {
  await page.locator('#generate-btn').click();
}

function attachErrorCollectors(page) {
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  return { consoleErrors, pageErrors };
}

async function overflowPx(page) {
  return page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth);
}

async function contrastReport(page) {
  return page.evaluate(() => {
    function lin(c) {
      c /= 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    }
    function lum(rgb) {
      return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
    }
    function parse(color) {
      const m = String(color).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
    }
    function ratio(a, b) {
      const L1 = lum(a);
      const L2 = lum(b);
      return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    }
    const gen = getComputedStyle(document.getElementById('generate-btn'));
    const clear = getComputedStyle(document.querySelector('.history-panel .clear-btn'));
    const byline = getComputedStyle(document.querySelector('.tool-hero .eeat-byline'));
    const author = getComputedStyle(document.querySelector('.tool-hero .eeat-byline .author'));
    const time = getComputedStyle(document.querySelector('.tool-hero .eeat-byline time'));
    const sep = getComputedStyle(document.querySelector('.tool-hero .eeat-byline .sep'));
    const heroBg = parse(getComputedStyle(document.querySelector('.tool-hero')).backgroundColor);
    const guide = document.querySelector('.related-guides a.guide-link');
    const guideStrong = guide.querySelector('strong');
    const guideBg = parse(getComputedStyle(guide).backgroundColor);
    const guidesPanelBg = parse(getComputedStyle(document.querySelector('.related-guides')).backgroundColor);
    return {
      generate: ratio(parse(gen.color), parse(gen.backgroundColor)),
      generateBg: gen.backgroundColor,
      clear: ratio(parse(clear.color), [255, 255, 255]),
      byline: Math.min(
        ratio(parse(byline.color), heroBg),
        ratio(parse(author.color), heroBg),
        ratio(parse(time.color), heroBg),
        ratio(parse(sep.color), heroBg)
      ),
      guideWhite: ratio(parse(getComputedStyle(guideStrong).color), guideBg),
      guidePanel: ratio(parse(getComputedStyle(guideStrong).color), guidesPanelBg)
    };
  });
}

function formatCountry(country) {
  const capitalLine = country.capitalNote
    ? ('Capital: ' + country.cap + ' — ' + country.capitalNote)
    : ('Capital: ' + country.cap);
  return country.f + ' ' + country.n + '\n' + capitalLine + '\nContinent: ' + country.co + '\nPopulation: ' + country.pop + ' (2024 est.)';
}

const html = fs.readFileSync(path.join(PUBLIC, 'tools/random-country-generator/index.html'), 'utf8');
const generatorsHtml = fs.readFileSync(path.join(PUBLIC, 'generators/index.html'), 'utf8');
const sitemap = fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8');
const seo = extractSeo(html);

assert.equal(decodeSeoText(seo.title), TITLE);
assert.equal(seo.description, DESCRIPTION);
assert.equal(seo.canonical, CANONICAL);
assert.deepEqual(seo.h1, [H1]);
assert.deepEqual(seo, BASELINE);
assert.match(html, /datePublished":"2026-02-14"/);
assert.match(html, /dateModified":"2026-12-29"/);
assert.match(html, /datetime="2026-12-29">Updated Dec 29, 2026/);
assert.match(html, /Updated Dec 29, 2026/);
assert.equal((html.match(/advertising/gi) || []).length, 0);
assert.equal((html.match(/No tracking/gi) || []).length, 0);
assert.equal((html.match(/true randomness/gi) || []).length, 0);
assert.equal((html.match(/cryptographic randomness/gi) || []).length, 0);
assert.equal(/"@type"\s*:\s*"Article"/.test(html), false);
assert.equal(/<h3>Recent Countries/.test(html), false);
assert.match(html, /<section class="history-panel" id="history-panel" aria-label="Recent countries">/);
assert.match(html, new RegExp(INCLUSION.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
assert.match(html, /Population figures are approximate 2024 estimates, primarily based on the United Nations World Population Prospects 2024/);
assert.match(html, /Each entry in the selected pool has an equal chance of being selected/);
assert.equal(html.includes('innerText'), false);

const firstH2 = html.search(/<h2\b/);
const firstH3 = html.search(/<h3\b/);
assert.ok(firstH2 !== -1 && (firstH3 === -1 || firstH2 < firstH3), 'orphan H3 before first H2');

const mainHtml = html.match(/<main[\s\S]*<\/main>/)[0];
const h2s = [...mainHtml.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
assert.deepEqual(h2s, [
  'How to Use the Random Country Generator',
  'What Is Included in the 196-Entry Dataset',
  'Practical Ways to Use a Random Country Picker',
  'Frequently Asked Questions',
  'Related Tools',
  'Further Reading'
]);
const practicalH3 = [...mainHtml.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
assert.ok(practicalH3.includes('Classroom and Geography Activities'));
assert.ok(practicalH3.includes('Travel Inspiration'));
assert.ok(practicalH3.includes('Trivia and Group Games'));

const schema = JSON.parse(seo.jsonLd[0]);
assert.equal(schema.some((node) => node['@type'] === 'Article'), false);
assert.equal(schema.find((node) => node['@type'] === 'SoftwareApplication').datePublished, '2026-02-14');
assert.equal(schema.find((node) => node['@type'] === 'SoftwareApplication').dateModified, '2026-12-29');
assert.equal(schema.find((node) => node['@type'] === 'SoftwareApplication').aggregateRating, undefined);
const faq = schema.find((node) => node['@type'] === 'FAQPage').mainEntity;
const visibleQuestions = [...html.matchAll(/<button class="faq-question">([\s\S]*?)<span class="faq-icon">/g)].map((m) => decodeSeoText(m[1]).trim());
const visibleAnswers = [...html.matchAll(/<div class="faq-answer-inner">([\s\S]*?)<\/div>/g)].map((m) => decodeSeoText(m[1]));
assert.equal(faq.length, 5);
assert.deepEqual(visibleQuestions, faq.map((item) => item.name));
assert.deepEqual(visibleAnswers, faq.map((item) => item.acceptedAnswer.text));
for (const item of faq) {
  assert.equal(/\s{2,}/.test(item.name + item.acceptedAnswer.text), false);
}

const card = generatorsHtml.match(/<a href="\/tools\/random-country-generator\/" class="card tool-card">[\s\S]*?<\/a>/)[0];
assert.match(card, /Pick 1 to 20 random countries by continent from 196 entries with flags, capitals, and 2024 population estimates\./);
assert.match(generatorsHtml, /"datePublished": "2026-06-02"/);
assert.match(sitemap, /<loc>https:\/\/letsrandomize.org\/tools\/random-country-generator\/<\/loc>\s*<lastmod>2026-12-29<\/lastmod>/);

const dataset = extractDataset(html);
assert.equal(dataset.length, 196);
assert.equal(new Set(dataset.map((item) => item.id)).size, 196);
assert.equal(new Set(dataset.map((item) => item.n)).size, 196);
assert.equal(new Set(dataset.map((item) => item.f)).size, 196);
for (const [continent, count] of Object.entries(CONTINENT_COUNTS)) {
  assert.equal(dataset.filter((item) => item.co === continent).length, count, continent);
}
assert.equal(Object.values(CONTINENT_COUNTS).reduce((a, b) => a + b, 0), 196);
for (const item of dataset) {
  assert.equal(typeof item.id, 'string');
  assert.ok(item.id.trim());
  assert.equal(typeof item.n, 'string');
  assert.ok(item.n.trim());
  assert.equal(isFlagEmoji(item.f), true, item.n + ' flag');
  assert.equal(typeof item.cap, 'string');
  assert.ok(item.cap.trim());
  assert.ok(CONTINENT_COUNTS[item.co], 'bad continent ' + item.co);
  assert.equal(typeof item.pop, 'string');
  assert.ok(item.pop.trim());
  assert.equal(item.popYear, 2024);
  assert.equal(typeof item.popSource, 'string');
  assert.ok(item.popSource.trim());
}
const taiwan = dataset.find((item) => item.n === 'Taiwan, China');
assert.ok(taiwan);
assert.equal(taiwan.co, 'Asia');
assert.equal(taiwan.cap, 'Taipei');
assert.equal(taiwan.f, '🇹🇼');
assert.equal(taiwan.sourceName, 'China, Taiwan Province of China');
assert.equal(dataset.some((item) => item.n === 'Taiwan'), false);
const cyprus = dataset.find((item) => item.n === 'Cyprus');
assert.equal(cyprus.co, 'Europe');
const svg = dataset.find((item) => item.n === 'Saint Vincent and the Grenadines');
assert.ok(svg);
assert.equal(dataset.some((item) => item.n === 'Saint Vincent'), false);
const usa = dataset.find((item) => item.n === 'United States');
assert.equal(usa.cap, 'Washington, D.C.');
const sriLanka = dataset.find((item) => item.n === 'Sri Lanka');
assert.equal(sriLanka.cap, 'Sri Jayawardenepura Kotte');
assert.equal(sriLanka.capitalNote, 'Administrative capital (Colombo is the largest city and commercial center)');
assert.equal(dataset.find((item) => item.n === 'South Africa').capitalNote, 'Administrative capital (Cape Town: legislative; Bloemfontein: judicial)');
assert.equal(dataset.find((item) => item.n === 'Bolivia').capitalNote, 'Constitutional capital (La Paz is the seat of government)');
assert.equal(dataset.find((item) => item.n === 'Netherlands').capitalNote, 'Capital (The Hague is the seat of government)');
assert.equal(dataset.find((item) => item.n === 'Vatican City').co, 'Europe');
assert.equal(dataset.find((item) => item.n === 'Palestine').co, 'Asia');
console.log('PASS SEO baseline, FAQ sync, and 196-country dataset integrity');

const historyLine = extractHistoryLine(html);
const newZealand = dataset.find((item) => item.n === 'New Zealand');
assert.ok(newZealand);
assertBoundedHistory(
  historyLine([newZealand], 1, 1, 'all', false),
  [newZealand],
  1,
  1,
  'all',
  false,
  'single-country uncapped'
);
assert.equal(historyLine([newZealand], 1, 1, 'all', false), newZealand.f + ' ' + newZealand.n + ' (' + newZealand.cap + ')');

const longNamed = LONG_COUNTRY_NAMES.map((name) => {
  const item = dataset.find((entry) => entry.n === name);
  assert.ok(item, 'missing long country ' + name);
  return item;
});
const longestTwenty = longestCountries(dataset, 20, 'all');
assert.equal(longestTwenty.length, 20);
for (const name of LONG_COUNTRY_NAMES) {
  assert.ok(longestTwenty.some((item) => item.n === name) || longNamed.some((item) => item.n === name), name);
}
const longBatch = longNamed.concat(longestTwenty.filter((item) => !LONG_COUNTRY_NAMES.includes(item.n))).slice(0, 20);
assert.equal(longBatch.length, 20);
assertBoundedHistory(historyLine(longBatch, 20, 20, 'all', false), longBatch, 20, 20, 'all', false, 'direct long-name 20-country batch');
assert.match(historyLine(longBatch, 20, 20, 'all', false), /^20 countries \(All Continents\): /);
assert.match(historyLine(longBatch, 20, 20, 'all', false), /, \+\d+ more$/);

const southAmericaLong = longestCountries(dataset, 12, 'South America');
assert.equal(southAmericaLong.length, 12);
assertBoundedHistory(
  historyLine(southAmericaLong, 20, 12, 'South America', true),
  southAmericaLong,
  20,
  12,
  'South America',
  true,
  'direct South America cap'
);
assert.match(historyLine(southAmericaLong, 20, 12, 'South America', true), /^12 countries \(requested 20, South America\): /);
console.log('PASS historyLine stays within 200 UTF-16 units for long names and capped batches');

const { server, base } = await startServer();
const browser = await chromium.launch();

async function runViewport(width, height) {
  const context = await browser.newContext({ viewport: { width, height } });
  await grantClipboard(context);
  const page = await context.newPage();
  const errors = attachErrorCollectors(page);
  const outbound = [];
  page.on('request', (req) => {
    outbound.push({ url: req.url(), postData: req.postData() || '' });
  });
  await page.route(GA_HOST, (route) => route.fulfill({ status: 204, body: '' }));
  await page.goto(base + PAGE, { waitUntil: 'networkidle' });

  let cards = await resultCards(page);
  assert.equal(cards.length, 1, width + ' initial preview count');
  assert.equal(await page.locator('#sample-preview').isVisible(), true, width + ' sample preview badge');
  assert.equal((await historyValues(page)).length, 0, width + ' initial history');
  assert.equal(await toolUsedCount(page), 0, width + ' initial tool_used');
  assert.equal(await page.locator('#country-unique').isChecked(), true);
  assert.equal(await page.inputValue('#country-count'), '1');
  assert.equal(await page.inputValue('#continent-filter'), 'all');

  const optionLabels = await page.$$eval('#continent-filter option', (opts) => opts.map((o) => o.textContent + '|' + o.value));
  assert.deepEqual(optionLabels, [
    'All Continents (196)|all',
    'Africa (54)|Africa',
    'Asia (48)|Asia',
    'Europe (45)|Europe',
    'North America (23)|North America',
    'South America (12)|South America',
    'Oceania (14)|Oceania'
  ]);

  const previewName = cards[0].name;
  await page.selectOption('#continent-filter', 'Asia');
  assert.equal((await page.locator('#country-status').textContent()).trim(), FILTER_NOTICE);
  assert.equal((await resultCards(page))[0].name, previewName);
  assert.equal((await historyValues(page)).length, 0);
  assert.equal(await toolUsedCount(page), 0);
  await page.selectOption('#continent-filter', 'all');
  assert.equal((await page.locator('#country-status').textContent()).trim(), '');

  await page.locator('#country-unique').uncheck();
  assert.equal((await page.locator('#country-status').textContent()).trim(), FILTER_NOTICE);
  await page.locator('#country-unique').check();
  assert.equal((await page.locator('#country-status').textContent()).trim(), '');

  for (const count of ['1', '3', '5', '10', '20']) {
    await page.locator('.preset-btn[data-count="' + count + '"]').click();
    assert.equal(await page.inputValue('#country-count'), count);
    assert.equal(await page.locator('.preset-btn[data-count="' + count + '"]').getAttribute('aria-pressed'), 'true');
  }
  assert.equal((await page.locator('#country-status').textContent()).trim(), FILTER_NOTICE);
  await page.locator('.preset-btn[data-count="1"]').click();
  assert.equal((await page.locator('#country-status').textContent()).trim(), '');
  assert.equal((await historyValues(page)).length, 0, width + ' presets must not write history');
  assert.equal(await toolUsedCount(page), 0, width + ' presets must not fire tool_used');

  await generate(page);
  cards = await resultCards(page);
  assert.equal(cards.length, 1);
  assert.equal(await page.locator('#sample-preview').isVisible(), false);
  assert.equal((await historyValues(page)).length, 1);
  assert.equal(await toolUsedCount(page), 1);
  assert.equal((await page.locator('#country-status').textContent()).trim(), '');

  const generatedNames = cards.map((item) => item.name);
  const generatedCaps = cards.map((item) => item.capital);
  const leaked = outbound.filter((req) => {
    const blob = req.url + '\n' + req.postData;
    return generatedNames.concat(generatedCaps).some((value) => value && blob.includes(value));
  });
  assert.deepEqual(leaked, [], width + ' country names/capitals leaked into network requests');
  const events = await readEvents(page);
  const eventBlob = JSON.stringify(events);
  for (const value of generatedNames.concat(generatedCaps)) {
    assert.equal(eventBlob.includes(value), false, width + ' analytics leaked ' + value);
  }

  for (const raw of INVALID_COUNTS) {
    const before = await resultCards(page);
    const historyBefore = await historyValues(page);
    const usedBefore = await toolUsedCount(page);
    await setCountRaw(page, raw);
    await generate(page);
    assert.deepEqual(await resultCards(page), before, width + ' invalid ' + JSON.stringify(raw) + ' kept results');
    assert.deepEqual(await historyValues(page), historyBefore, width + ' invalid history');
    assert.equal(await toolUsedCount(page), usedBefore, width + ' invalid analytics');
    const notice = (await page.locator('#country-status').textContent()).trim();
    assert.ok(notice.length > 0, width + ' invalid notice for ' + JSON.stringify(raw));
    assert.equal(await page.locator('#country-status').getAttribute('role'), 'status');
    assert.equal(await page.locator('#country-count').getAttribute('aria-invalid'), 'true');
  }

  await page.locator('.preset-btn[data-count="1"]').click();
  const historyBeforeEnter = (await historyValues(page)).length;
  await page.locator('#country-count').press('Enter');
  await page.waitForTimeout(50);
  assert.equal((await historyValues(page)).length, historyBeforeEnter + 1, width + ' Enter generates once');

  await page.selectOption('#continent-filter', 'South America');
  await page.locator('.preset-btn[data-count="20"]').click();
  await page.locator('#country-unique').check();
  await generate(page);
  cards = await resultCards(page);
  assert.equal(cards.length, 12, width + ' South America cap');
  assert.equal(new Set(cards.map((item) => item.id)).size, 12);
  assert.match((await page.locator('#country-status').textContent()).trim(), /South America has 12 country entries\. Showing all 12 without repeats\./);
  assert.match((await historyValues(page))[0], /^12 countries \(requested 20, South America\): /);

  await page.selectOption('#continent-filter', 'Oceania');
  await generate(page);
  cards = await resultCards(page);
  assert.equal(cards.length, 14, width + ' Oceania cap');
  assert.equal(new Set(cards.map((item) => item.id)).size, 14);
  assert.match((await historyValues(page))[0], /^14 countries \(requested 20, Oceania\): /);

  await page.selectOption('#continent-filter', 'all');
  await page.locator('.preset-btn[data-count="20"]').click();
  await page.locator('#country-unique').check();
  await generate(page);
  cards = await resultCards(page);
  assert.equal(cards.length, 20);
  assert.equal(new Set(cards.map((item) => item.id)).size, 20, width + ' no-repeat batch');

  await page.locator('#country-unique').uncheck();
  await page.evaluate(() => {
    RandomEngine.randomPick = function(arr) { return arr[0]; };
  });
  await generate(page);
  const repeated = await resultCards(page);
  assert.equal(repeated.length, 20);
  assert.ok(new Set(repeated.map((item) => item.id)).size < 20, width + ' repeats allowed when No repeats is off');
  await page.reload({ waitUntil: 'networkidle' });

  await generate(page);
  cards = await resultCards(page);
  assert.equal(cards[0].copyButtons, 1);
  const firstId = cards[0].id;
  const firstCountry = dataset.find((item) => item.id === firstId);
  await page.locator('#result-content .country-copy').first().click();
  await page.waitForTimeout(80);
  assert.equal(await readClipboard(page), formatCountry(firstCountry));

  await page.locator('.preset-btn[data-count="3"]').click();
  await generate(page);
  cards = await resultCards(page);
  const batchCountries = cards.map((item) => dataset.find((entry) => entry.id === item.id));
  await page.locator('#copy-all-btn').click();
  await page.waitForTimeout(80);
  assert.equal(await readClipboard(page), batchCountries.map(formatCountry).join('\n\n'));

  await page.evaluate(() => {
    window.__shareCalls = [];
    window.__clipboardWrites = [];
    const orig = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = async (text) => {
      window.__clipboardWrites.push(String(text));
      return orig(text);
    };
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  });
  const shareCards = await resultCards(page);
  const shareCountries = shareCards.map((item) => dataset.find((entry) => entry.id === item.id));
  const formatted = shareCountries.map(formatCountry).join('\n\n');
  const shareText = formatted + '\n\n' + CANONICAL;
  await page.locator('#share-btn').click();
  await page.waitForTimeout(120);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), [shareText]);
  assert.equal(await readClipboard(page), shareText);

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    window.__shareCalls = [];
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: async (payload) => {
        window.__shareCalls.push(payload);
      }
    });
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(80);
  const nativeShare = await page.evaluate(() => window.__shareCalls);
  assert.equal(nativeShare.length, 1);
  assert.equal(nativeShare[0].title, 'Random Country Generator');
  assert.equal(nativeShare[0].text, formatted);
  assert.equal(nativeShare[0].url, CANONICAL);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), []);

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: async () => {
        const err = new Error('cancel');
        err.name = 'AbortError';
        throw err;
      }
    });
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(120);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), []);

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: async () => {
        const err = new Error('denied');
        err.name = 'NotAllowedError';
        throw err;
      }
    });
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(120);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), [shareText]);

  await page.evaluate(() => {
    window.__shareCalls = [];
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: () => new Promise((resolve) => {
        window.__shareCalls.push('pending');
        window.__resolveShare = resolve;
      })
    });
  });
  await page.locator('#share-btn').click();
  await page.locator('#share-btn').click();
  await page.waitForTimeout(50);
  assert.equal((await page.evaluate(() => window.__shareCalls)).length, 1, width + ' share double-click lock');
  await page.evaluate(() => window.__resolveShare());
  await page.waitForTimeout(50);

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    navigator.clipboard.writeText = async () => { throw new Error('clipboard denied'); };
    document.execCommand = () => false;
  });
  await page.locator('#copy-all-btn').click();
  await page.waitForTimeout(120);
  assert.equal(await page.locator('#manual-copy-wrap').isVisible(), true);
  assert.equal(await page.inputValue('#manual-copy'), formatted);
  assert.equal(await page.locator('#manual-copy').evaluate((el) => el.hasAttribute('readonly')), true);
  const denied = (await page.locator('#country-status').textContent()).trim();
  assert.match(denied, /manually/i);
  assert.equal(errors.pageErrors.length, 0, width + ' clipboard denial page errors');

  await page.reload({ waitUntil: 'networkidle' });
  await grantClipboard(context);
  await generate(page);
  const contrast = await contrastReport(page);
  assert.ok(contrast.generate >= 4.5, width + ' generate contrast ' + contrast.generate);
  assert.ok(contrast.clear >= 4.5, width + ' clear contrast ' + contrast.clear);
  assert.ok(contrast.byline >= 4.5, width + ' byline contrast ' + contrast.byline);
  assert.ok(contrast.guideWhite >= 4.5, width + ' guide contrast ' + contrast.guideWhite);
  assert.ok(contrast.guidePanel >= 4.5, width + ' guide panel contrast ' + contrast.guidePanel);

  await page.locator('.preset-btn[data-count="20"]').click();
  await generate(page);
  assert.ok((await overflowPx(page)) <= 0, width + ' horizontal overflow ' + (await overflowPx(page)));

  const historyBeforeReload = await historyValues(page);
  assert.ok(historyBeforeReload.length > 0);
  await page.reload({ waitUntil: 'networkidle' });
  assert.equal((await resultCards(page)).length, 1);
  assert.deepEqual(await historyValues(page), historyBeforeReload);
  assert.equal(await toolUsedCount(page), 0);
  await page.locator('.history-panel .clear-btn').click();
  await page.waitForFunction(() => document.querySelectorAll('#history-panel .history-item').length === 0);
  assert.equal((await historyValues(page)).length, 0);
  assert.equal((await resultCards(page)).length, 1);
  await page.locator('#copy-all-btn').click();
  await page.waitForTimeout(80);
  assert.ok((await readClipboard(page)).includes('Capital:'));
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(80);

  assert.deepEqual(errors.consoleErrors, [], width + ' console errors: ' + errors.consoleErrors.join(' | '));
  assert.deepEqual(errors.pageErrors, [], width + ' page errors: ' + errors.pageErrors.join(' | '));
  await context.close();
  console.log('PASS viewport ' + width + 'x' + height);
}

try {
  await runViewport(1280, 800);
  await runViewport(360, 780);

  for (const vp of [{ width: 390, height: 844 }, { width: 430, height: 932 }]) {
    const context = await browser.newContext({ viewport: vp });
    const page = await context.newPage();
    const errors = attachErrorCollectors(page);
    await page.route(GA_HOST, (route) => route.fulfill({ status: 204, body: '' }));
    await page.goto(base + PAGE, { waitUntil: 'networkidle' });
    await page.locator('.preset-btn[data-count="20"]').click();
    await generate(page);
    assert.ok((await overflowPx(page)) <= 0, vp.width + ' overflow');
    assert.deepEqual(errors.pageErrors, []);
    await context.close();
    console.log('PASS overflow ' + vp.width + 'x' + vp.height);
  }

  const regression = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await grantClipboard(regression);
  const regressionPage = await regression.newPage();
  const regressionErrors = attachErrorCollectors(regressionPage);
  await regressionPage.route(GA_HOST, (route) => route.fulfill({ status: 204, body: '' }));
  await regressionPage.goto(base + PAGE, { waitUntil: 'networkidle' });
  await generate(regressionPage);

  await regressionPage.locator('#copy-all-btn').click();
  await regressionPage.waitForFunction(() => document.getElementById('copy-all-btn').textContent === 'Copied!');
  await regressionPage.waitForTimeout(200);
  await regressionPage.locator('#copy-all-btn').click();
  await regressionPage.waitForFunction(() => document.getElementById('copy-all-btn').textContent === 'Copied!');
  await regressionPage.waitForTimeout(1700);
  assert.equal(await regressionPage.locator('#copy-all-btn').textContent(), 'Copy All');
  assert.equal(await regressionPage.locator('#copy-all-btn').evaluate((el) => el.classList.contains('copied')), false);

  const copyBtn = regressionPage.locator('#result-content .country-copy').first();
  await copyBtn.click();
  await regressionPage.waitForFunction(() => document.querySelector('#result-content .country-copy').textContent === 'Copied!');
  await copyBtn.click();
  await regressionPage.waitForTimeout(1700);
  assert.equal(await regressionPage.locator('#result-content .country-copy').first().textContent(), 'Copy');
  console.log('PASS rapid Copy and Copy All clicks restore default labels');

  await regressionPage.locator('.preset-btn[data-count="5"]').click();
  await generate(regressionPage);
  const originalCards = await resultCards(regressionPage);
  assert.equal(originalCards.length, 5);
  const clicked = dataset.find((item) => item.id === originalCards[4].id);
  await regressionPage.evaluate(() => {
    window.__pendingCopies = [];
    navigator.clipboard.writeText = (text) => new Promise((resolve) => {
      window.__pendingCopies.push({ text: String(text), resolve });
    });
  });
  await regressionPage.locator('#result-content .country-copy').nth(4).click();
  await regressionPage.waitForFunction(() => (window.__pendingCopies || []).length === 1);
  await regressionPage.locator('.preset-btn[data-count="1"]').click();
  await generate(regressionPage);
  const regenerated = await resultCards(regressionPage);
  assert.equal(regenerated.length, 1);
  await regressionPage.evaluate(() => {
    window.__pendingCopies[0].resolve();
  });
  await regressionPage.waitForFunction((name) => document.getElementById('country-status').textContent === 'Copied ' + name + '.', clicked.n);
  const pendingText = await regressionPage.evaluate(() => window.__pendingCopies[0].text);
  assert.equal(pendingText, formatCountry(clicked));
  assert.equal((await regressionPage.locator('#country-status').textContent()).includes('undefined'), false);
  if (regenerated[0].id !== clicked.id) {
    assert.notEqual((await regressionPage.locator('#country-status').textContent()).trim(), 'Copied ' + regenerated[0].name + '.');
  }
  assert.deepEqual(regressionErrors.pageErrors, []);
  await regression.close();
  console.log('PASS pending card copy keeps the originally clicked country after a smaller regenerate');

  const blocked = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const blockedPage = await blocked.newPage();
  const blockedErrors = attachErrorCollectors(blockedPage);
  await blockedPage.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new Error('localStorage blocked'); }
    });
  });
  await blockedPage.route(GA_HOST, (route) => route.fulfill({ status: 204, body: '' }));
  await blockedPage.goto(base + PAGE, { waitUntil: 'networkidle' });
  assert.equal((await resultCards(blockedPage)).length, 1);
  for (let i = 0; i < 12; i++) await blockedPage.locator('#generate-btn').click();
  assert.equal((await resultCards(blockedPage)).length, 1);
  assert.ok((await historyValues(blockedPage)).length <= 10);
  assert.ok((await historyValues(blockedPage)).length > 0);
  await blockedPage.locator('#result-content .country-copy').first().click();
  await blockedPage.locator('#copy-all-btn').click();
  await blockedPage.locator('#share-btn').click();
  await blockedPage.waitForTimeout(120);
  assert.deepEqual(blockedErrors.pageErrors, []);
  await blocked.close();
  console.log('PASS localStorage unavailable uses in-memory history and does not crash');

  const corrupt = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const corruptPage = await corrupt.newPage();
  const corruptErrors = attachErrorCollectors(corruptPage);
  await corruptPage.route(GA_HOST, (route) => route.fulfill({ status: 204, body: '' }));
  await corruptPage.goto(base + PAGE, { waitUntil: 'networkidle' });
  await corruptPage.evaluate(() => {
    localStorage.setItem('lr_history__tools_random-country-generator_', '{not-json');
  });
  await corruptPage.reload({ waitUntil: 'networkidle' });
  assert.equal((await resultCards(corruptPage)).length, 1);
  await corruptPage.locator('#generate-btn').click();
  assert.equal((await historyValues(corruptPage)).length, 1);
  assert.deepEqual(corruptErrors.pageErrors, []);
  await corrupt.close();
  console.log('PASS corrupted localStorage JSON does not crash generation');

  const legacy = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const legacyPage = await legacy.newPage();
  const legacyErrors = attachErrorCollectors(legacyPage);
  await legacyPage.route(GA_HOST, (route) => route.fulfill({ status: 204, body: '' }));
  await legacyPage.goto(base + PAGE, { waitUntil: 'networkidle' });
  await legacyPage.evaluate(() => {
    localStorage.setItem('lr_history__tools_random-country-generator_', JSON.stringify([
      { value: '🇳🇿 New Zealand (Wellington)', time: new Date().toISOString() }
    ]));
  });
  await legacyPage.reload({ waitUntil: 'networkidle' });
  assert.deepEqual(await historyValues(legacyPage), ['🇳🇿 New Zealand (Wellington)']);
  await legacyPage.locator('#generate-btn').click();
  assert.equal((await historyValues(legacyPage)).length, 2);
  assert.deepEqual(legacyErrors.pageErrors, []);
  await legacy.close();
  console.log('PASS legacy single-country history entries still render');

  const historyContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await grantClipboard(historyContext);
  const historyPage = await historyContext.newPage();
  const historyErrors = attachErrorCollectors(historyPage);
  await historyPage.route(GA_HOST, (route) => route.fulfill({ status: 204, body: '' }));
  await historyPage.goto(base + PAGE, { waitUntil: 'networkidle' });

  await historyPage.locator('.preset-btn[data-count="20"]').click();
  await historyPage.locator('#country-unique').check();
  await historyPage.selectOption('#continent-filter', 'all');
  await generate(historyPage);
  let historyCards = await resultCards(historyPage);
  assert.equal(historyCards.length, 20, '20-country All Continents cards');
  let historyCountries = historyCards.map((item) => dataset.find((entry) => entry.id === item.id));
  assert.equal(historyCountries.every(Boolean), true);
  assertBoundedHistory((await historyValues(historyPage))[0], historyCountries, 20, 20, 'all', false, '20-country All Continents history');
  assert.equal(historyCards.map((item) => item.name).join('|'), historyCountries.map((item) => item.n).join('|'));
  await assertCopyAndShareContainAll(historyPage, historyCountries, '20-country All Continents');

  await forceShuffleOrder(historyPage, longBatch.map((item) => item.id));
  await generate(historyPage);
  historyCards = await resultCards(historyPage);
  assert.equal(historyCards.length, 20, 'long-name batch cards');
  historyCountries = historyCards.map((item) => dataset.find((entry) => entry.id === item.id));
  assert.deepEqual(historyCountries.map((item) => item.n), longBatch.map((item) => item.n));
  for (const name of LONG_COUNTRY_NAMES) {
    assert.ok(historyCountries.some((item) => item.n === name), 'long-name batch includes ' + name);
  }
  assertBoundedHistory((await historyValues(historyPage))[0], historyCountries, 20, 20, 'all', false, 'long-name 20-country history');
  assert.match((await historyValues(historyPage))[0], /, \+\d+ more$/);
  await assertCopyAndShareContainAll(historyPage, historyCountries, 'long-name 20-country');

  await historyPage.selectOption('#continent-filter', 'South America');
  await historyPage.locator('.preset-btn[data-count="20"]').click();
  await historyPage.locator('#country-unique').check();
  await forceShuffleOrder(historyPage, southAmericaLong.map((item) => item.id));
  await generate(historyPage);
  historyCards = await resultCards(historyPage);
  assert.equal(historyCards.length, 12, 'South America cap cards');
  historyCountries = historyCards.map((item) => dataset.find((entry) => entry.id === item.id));
  assert.equal(historyCountries.length, 12);
  assertBoundedHistory((await historyValues(historyPage))[0], historyCountries, 20, 12, 'South America', true, 'South America cap history');
  assert.match((await historyValues(historyPage))[0], /^12 countries \(requested 20, South America\): /);
  await assertCopyAndShareContainAll(historyPage, historyCountries, 'South America cap');

  assert.deepEqual(historyErrors.pageErrors, []);
  await historyContext.close();
  console.log('PASS history summaries stay <= 200 UTF-16 units while Copy All and Share keep full batches');
} finally {
  await browser.close();
  server.close();
}

console.log('random-country-generator e2e passed');
