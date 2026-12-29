#!/usr/bin/env node
/**
 * SEO, dataset, product, copy/share, history, accessibility, and dual-viewport
 * checks for /tools/random-emoji-generator/.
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
const PAGE = '/tools/random-emoji-generator/';
const CANONICAL = 'https://letsrandomize.org/tools/random-emoji-generator/';
const TITLE = 'Random Emoji Generator — Pick & Copy Random Emojis | LetsRandomize';
const DESCRIPTION = 'Pick 1 to 20 random emojis by category with no-repeat control and one-click copy. Free, ad-free browser emoji picker for prompts, games, and captions.';
const H1 = 'Random Emoji Generator';
const GA_HOST = /google-analytics\.com|googletagmanager\.com|analytics\.google\.com|doubleclick\.net/i;
const BASELINE = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/random-emoji-generator-seo.json'), 'utf8'));
const TEXT_DEFAULT = ['🕷️', '🌶️', '⛷️', '⛸️', '♟️', '🏎️', '✈️', '🏔️', '🏖️', '🏝️', '🏞️', '🏟️', '🖥️', '✉️', '✂️', '🖊️'];
const CATEGORY_COUNTS = { smileys: 56, animals: 40, food: 40, activities: 40, travel: 40, objects: 40 };
const INVALID_COUNTS = ['', '0', '-3', '21', '2.5', '1e2', 'abc'];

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
  const start = html.indexOf('var EMOJI_DATA');
  const end = html.indexOf('var generateBtn');
  assert.ok(start !== -1 && end !== -1, 'EMOJI_DATA block missing');
  const ctx = {};
  vm.runInNewContext(html.slice(start, end) + '\nthis.EMOJI_DATA = EMOJI_DATA;', ctx);
  return ctx.EMOJI_DATA;
}

function lin(channel) {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(rgb) {
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
}

function parseRgb(value) {
  const m = String(value).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  assert.ok(m, 'expected rgb color, got ' + value);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function contrastRatio(fg, bg) {
  const L1 = luminance(fg);
  const L2 = luminance(bg);
  return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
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

async function resultEmojis(page) {
  return page.locator('#result-content .emoji-result').evaluateAll((nodes) => nodes.map((node) => node.textContent));
}

async function grantClipboard(context) {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
}

async function readClipboard(page) {
  return page.evaluate(() => navigator.clipboard.readText());
}

async function setCountRaw(page, value) {
  await page.evaluate((raw) => {
    const input = document.getElementById('emoji-count');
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
    const heroStops = [[17, 24, 39], [30, 58, 95], [6, 78, 59]];
    const bylineMin = Math.min(...heroStops.map((bg) => ratio(parse(byline.color), bg)));
    const authorMin = Math.min(...heroStops.map((bg) => ratio(parse(author.color), bg)));
    const timeMin = Math.min(...heroStops.map((bg) => ratio(parse(time.color), bg)));
    return {
      generate: ratio(parse(gen.color), parse(gen.backgroundColor)),
      clear: ratio(parse(clear.color), [255, 255, 255]),
      byline: Math.min(bylineMin, authorMin, timeMin)
    };
  });
}

const html = fs.readFileSync(path.join(PUBLIC, 'tools/random-emoji-generator/index.html'), 'utf8');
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
assert.equal((html.match(/true randomness/gi) || []).length, 0);
assert.equal((html.match(/cryptographic randomness/gi) || []).length, 0);
assert.equal((html.match(/uniformly distributed/gi) || []).length, 0);
assert.equal(html.includes('fancytextpaste.com'), false);
assert.equal(html.includes('window.crypto.getRandomValues()'), false);
assert.equal(/"@type"\s*:\s*"Article"/.test(html), false);
assert.equal(/<h3>Recent Results/.test(html), false);
assert.match(html, /<section class="history-panel" id="history-panel" aria-label="Recent results">/);
assert.match(html, /Emojis are selected randomly in your browser from the category you choose\./);

const firstH2 = html.search(/<h2\b/);
const firstH3 = html.search(/<h3\b/);
assert.ok(firstH2 !== -1 && (firstH3 === -1 || firstH2 < firstH3), 'orphan H3 before first H2');

const h2s = [...html.match(/<main[\s\S]*<\/main>/)[0].matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
assert.deepEqual(h2s, [
  'How to Use the Random Emoji Generator',
  'Categories in This Emoji Picker',
  'Popular Ways to Use Random Emojis',
  'Why Emojis Look Different Across Devices',
  'Frequently Asked Questions',
  'Related Generators'
]);

const schema = JSON.parse(seo.jsonLd[0]);
assert.equal(schema.some((node) => node['@type'] === 'Article'), false);
assert.equal(schema.find((node) => node['@type'] === 'SoftwareApplication').datePublished, '2026-02-14');
assert.equal(schema.find((node) => node['@type'] === 'SoftwareApplication').dateModified, '2026-12-29');
const faq = schema.find((node) => node['@type'] === 'FAQPage').mainEntity;
const visibleQuestions = [...html.matchAll(/<button class="faq-question">([\s\S]*?)<span class="faq-icon">/g)].map((m) => decodeSeoText(m[1]).trim());
const visibleAnswers = [...html.matchAll(/<div class="faq-answer-inner">([\s\S]*?)<\/div>/g)].map((m) => decodeSeoText(m[1]));
assert.equal(faq.length, 5);
assert.deepEqual(visibleQuestions, faq.map((item) => item.name));
assert.deepEqual(visibleAnswers, faq.map((item) => item.acceptedAnswer.text));
for (const item of faq) {
  assert.equal(/\s{2,}/.test(item.name + item.acceptedAnswer.text), false);
}

const card = generatorsHtml.match(/<a href="\/tools\/random-emoji-generator\/" class="card tool-card">[\s\S]*?<\/a>/)[0];
assert.equal(/symbols/i.test(card), false);
assert.match(card, /Generate random emojis across faces, animals, food, activities, travel, and objects\./);
assert.match(generatorsHtml, /"datePublished": "2026-06-02"/);
assert.match(sitemap, /<loc>https:\/\/letsrandomize.org\/tools\/random-emoji-generator\/<\/loc>\s*<lastmod>2026-12-29<\/lastmod>/);

const dataset = extractDataset(html);
assert.equal(dataset.length, 256);
assert.equal(new Set(dataset.map((item) => item.emoji)).size, 256);
for (const [category, count] of Object.entries(CATEGORY_COUNTS)) {
  assert.equal(dataset.filter((item) => item.category === category).length, count, category);
}
for (const item of dataset) {
  assert.equal(typeof item.name, 'string');
  assert.ok(item.name.trim().length > 0, 'empty name for ' + item.emoji);
  assert.ok(CATEGORY_COUNTS[item.category], 'bad category ' + item.category);
}
for (const emoji of TEXT_DEFAULT) {
  const found = dataset.find((item) => item.emoji === emoji);
  assert.ok(found, 'missing text-default emoji ' + emoji);
  assert.ok(found.emoji.includes('\uFE0F'), emoji + ' missing VS-16');
}
console.log('PASS SEO baseline, FAQ sync, and 256-emoji dataset integrity');

const { server, base } = await startServer();
const browser = await chromium.launch();

async function runViewport(width, height) {
  const context = await browser.newContext({ viewport: { width, height } });
  await grantClipboard(context);
  const page = await context.newPage();
  const errors = attachErrorCollectors(page);
  await page.route(GA_HOST, (route) => route.fulfill({ status: 204, body: '' }));
  await page.goto(base + PAGE, { waitUntil: 'networkidle' });

  let emojis = await resultEmojis(page);
  assert.equal(emojis.length, 5, width + ' initial preview count');
  assert.equal(new Set(emojis).size, 5, width + ' initial preview unique');
  assert.equal((await historyValues(page)).length, 0, width + ' initial history');
  assert.equal(await toolUsedCount(page), 0, width + ' initial tool_used');
  assert.equal(await page.locator('#emoji-unique').isChecked(), true);
  assert.equal(await page.inputValue('#emoji-count'), '5');
  assert.equal(await page.inputValue('#emoji-category'), 'all');

  const optionLabels = await page.$$eval('#emoji-category option', (opts) => opts.map((o) => o.textContent + '|' + o.value));
  assert.deepEqual(optionLabels, [
    'All Categories (256)|all',
    'Smileys & Faces (56)|smileys',
    'Animals (40)|animals',
    'Food (40)|food',
    'Activities (40)|activities',
    'Travel & Places (40)|travel',
    'Objects (40)|objects'
  ]);

  await page.selectOption('#emoji-category', 'animals');
  await page.locator('#emoji-unique').uncheck();
  for (const count of ['1', '3', '5', '10', '20']) {
    await page.locator('.preset-btn[data-count="' + count + '"]').click();
    assert.equal(await page.inputValue('#emoji-count'), count);
    assert.equal(await page.locator('.preset-btn[data-count="' + count + '"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.inputValue('#emoji-category'), 'animals');
    assert.equal(await page.locator('#emoji-unique').isChecked(), false);
  }
  assert.equal((await historyValues(page)).length, 0, width + ' presets must not write history');
  assert.equal(await toolUsedCount(page), 0, width + ' presets must not fire tool_used');

  await page.selectOption('#emoji-category', 'all');
  await page.locator('#emoji-unique').check();
  await page.locator('.preset-btn[data-count="5"]').click();
  await generate(page);
  emojis = await resultEmojis(page);
  const historyAfterGenerate = await historyValues(page);
  const usedAfterGenerate = await toolUsedCount(page);
  assert.equal(emojis.length, 5);
  assert.equal(historyAfterGenerate.length, 1);
  assert.equal(historyAfterGenerate[0], emojis.join(' '));
  assert.equal(usedAfterGenerate, 1);

  for (const raw of INVALID_COUNTS) {
    const before = await resultEmojis(page);
    const historyBefore = await historyValues(page);
    const usedBefore = await toolUsedCount(page);
    await setCountRaw(page, raw);
    await generate(page);
    assert.deepEqual(await resultEmojis(page), before, width + ' invalid ' + JSON.stringify(raw) + ' kept emojis');
    assert.deepEqual(await historyValues(page), historyBefore, width + ' invalid history');
    assert.equal(await toolUsedCount(page), usedBefore, width + ' invalid analytics');
    const notice = (await page.locator('#emoji-status').textContent()).trim();
    assert.ok(notice.length > 0, width + ' invalid notice for ' + JSON.stringify(raw));
    assert.equal(await page.locator('#emoji-status').getAttribute('role'), 'status');
  }

  await page.locator('.preset-btn[data-count="20"]').click();
  await page.locator('#emoji-unique').check();
  for (let i = 0; i < 8; i++) {
    await generate(page);
    const batch = await resultEmojis(page);
    assert.equal(batch.length, 20);
    assert.equal(new Set(batch).size, 20, width + ' no-repeat batch');
  }

  await page.locator('#emoji-unique').uncheck();
  await page.evaluate(() => {
    RandomEngine.randomInt = function() { return 0; };
    RandomEngine.randomPick = function(arr) { return arr[0]; };
  });
  await generate(page);
  const repeated = await resultEmojis(page);
  assert.equal(repeated.length, 20);
  assert.ok(new Set(repeated).size < 20, width + ' repeats allowed when No repeats is off');
  await page.reload({ waitUntil: 'networkidle' });

  const tiles = page.locator('#result-content .emoji-result');
  const tileCount = await tiles.count();
  assert.equal(tileCount, 5);
  for (let i = 0; i < tileCount; i++) {
    const tile = tiles.nth(i);
    assert.equal(await tile.evaluate((el) => el.tagName), 'BUTTON');
    const label = await tile.getAttribute('aria-label');
    const title = await tile.getAttribute('title');
    const text = await tile.textContent();
    assert.match(label, /^Copy .+ emoji$/);
    assert.match(title, / — click to copy$/);
    assert.equal(text.includes(label.replace(/^Copy /, '').replace(/ emoji$/, '')), false);
    assert.equal((await tile.innerText()).trim(), text);
  }

  await tiles.first().focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(100);
  const firstEmoji = await tiles.first().textContent();
  assert.equal(await readClipboard(page), firstEmoji);
  await tiles.nth(1).focus();
  await page.keyboard.press(' ');
  await page.waitForTimeout(100);
  const secondEmoji = await tiles.nth(1).textContent();
  assert.equal(await readClipboard(page), secondEmoji);

  await page.selectOption('#emoji-category', 'objects');
  await page.locator('.preset-btn[data-count="20"]').click();
  await page.locator('#emoji-unique').check();
  let sawVs16 = false;
  for (let i = 0; i < 12 && !sawVs16; i++) {
    await generate(page);
    const batch = await resultEmojis(page);
    const vs = batch.find((emoji) => TEXT_DEFAULT.includes(emoji));
    if (vs) {
      sawVs16 = true;
      const index = batch.indexOf(vs);
      await page.locator('#result-content .emoji-result').nth(index).click();
      await page.waitForTimeout(80);
      const copiedOne = await readClipboard(page);
      assert.equal(copiedOne, vs);
      assert.ok(copiedOne.includes('\uFE0F'));
      await page.locator('#copy-all-btn').click();
      await page.waitForTimeout(80);
      const copiedAll = await readClipboard(page);
      assert.equal(copiedAll, batch.join(' '));
      assert.ok(copiedAll.includes('\uFE0F'));
      const history = await historyValues(page);
      assert.equal(history[0], batch.join(' '));
      assert.ok(history[0].includes('\uFE0F'));
    }
  }
  assert.equal(sawVs16, true, width + ' expected a VS-16 emoji in objects draws');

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
  const shareBatch = await resultEmojis(page);
  const shareText = 'Random emojis: ' + shareBatch.join(' ') + ' — ' + CANONICAL;
  await page.locator('#share-btn').click();
  await page.waitForTimeout(120);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), [shareText]);
  assert.equal(await readClipboard(page), shareText);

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
      value: async () => { throw new Error('share failed'); }
    });
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(120);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), [shareText]);

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    navigator.clipboard.writeText = async () => { throw new Error('clipboard denied'); };
    document.execCommand = () => false;
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(120);
  const denied = (await page.locator('#emoji-status').textContent()).trim();
  assert.match(denied, /Could not share or copy/);
  assert.equal(errors.pageErrors.length, 0, width + ' clipboard denial page errors');

  await page.reload({ waitUntil: 'networkidle' });
  await grantClipboard(context);
  const beforeRapid = await historyValues(page);
  await page.locator('#generate-btn').click({ clickCount: 5, delay: 20 });
  await page.waitForTimeout(150);
  const afterRapid = await historyValues(page);
  assert.ok(afterRapid.length >= beforeRapid.length);
  assert.equal((await resultEmojis(page)).length, 5);

  const contrast = await contrastReport(page);
  assert.ok(contrast.generate >= 4.5, width + ' generate contrast ' + contrast.generate);
  assert.ok(contrast.clear >= 4.5, width + ' clear contrast ' + contrast.clear);
  assert.ok(contrast.byline >= 4.5, width + ' byline contrast ' + contrast.byline);

  await page.locator('.preset-btn[data-count="20"]').click();
  await generate(page);
  assert.ok((await overflowPx(page)) <= 0, width + ' horizontal overflow ' + (await overflowPx(page)));

  const historyBeforeReload = await historyValues(page);
  assert.ok(historyBeforeReload.length > 0);
  await page.reload({ waitUntil: 'networkidle' });
  assert.equal((await resultEmojis(page)).length, 5);
  assert.equal(new Set(await resultEmojis(page)).size, 5);
  assert.deepEqual(await historyValues(page), historyBeforeReload);
  assert.equal(await toolUsedCount(page), 0);
  await page.locator('.history-panel .clear-btn').click();
  await page.waitForFunction(() => document.querySelectorAll('#history-panel .history-item').length === 0);
  assert.equal((await historyValues(page)).length, 0);

  assert.deepEqual(errors.consoleErrors, [], width + ' console errors: ' + errors.consoleErrors.join(' | '));
  assert.deepEqual(errors.pageErrors, [], width + ' page errors: ' + errors.pageErrors.join(' | '));
  await context.close();
  console.log('PASS viewport ' + width + 'x' + height);
}

try {
  await runViewport(1280, 800);
  await runViewport(360, 780);

  const regression = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await grantClipboard(regression);
  const regressionPage = await regression.newPage();
  const regressionErrors = attachErrorCollectors(regressionPage);
  await regressionPage.route(GA_HOST, (route) => route.fulfill({ status: 204, body: '' }));
  await regressionPage.goto(base + PAGE, { waitUntil: 'networkidle' });

  await regressionPage.locator('#copy-all-btn').click();
  await regressionPage.waitForFunction(() => document.getElementById('copy-all-btn').textContent === 'Copied!');
  await regressionPage.waitForTimeout(200);
  await regressionPage.locator('#copy-all-btn').click();
  await regressionPage.waitForFunction(() => document.getElementById('copy-all-btn').textContent === 'Copied!');
  await regressionPage.waitForTimeout(1700);
  assert.equal(await regressionPage.locator('#copy-all-btn').textContent(), 'Copy All');
  assert.equal(await regressionPage.locator('#copy-all-btn').evaluate((el) => el.classList.contains('copied')), false);
  console.log('PASS rapid Copy All clicks restore Copy All and remove .copied');

  await regressionPage.locator('.preset-btn[data-count="5"]').click();
  await generate(regressionPage);
  const originalTiles = await resultEmojis(regressionPage);
  assert.equal(originalTiles.length, 5);
  const clickedIndex = 4;
  const clickedEmoji = originalTiles[clickedIndex];
  const clickedLabel = await regressionPage.locator('#result-content .emoji-result').nth(clickedIndex).getAttribute('aria-label');
  const clickedName = clickedLabel.replace(/^Copy /, '').replace(/ emoji$/, '');
  await regressionPage.evaluate(() => {
    window.__pendingCopies = [];
    navigator.clipboard.writeText = (text) => new Promise((resolve) => {
      window.__pendingCopies.push({ text: String(text), resolve });
    });
  });
  await regressionPage.locator('#result-content .emoji-result').nth(clickedIndex).click();
  await regressionPage.waitForFunction(() => (window.__pendingCopies || []).length === 1);
  await regressionPage.locator('.preset-btn[data-count="1"]').click();
  await generate(regressionPage);
  const regenerated = await resultEmojis(regressionPage);
  assert.equal(regenerated.length, 1);
  await regressionPage.evaluate(() => {
    window.__pendingCopies[0].resolve();
  });
  await regressionPage.waitForFunction((name) => document.getElementById('emoji-status').textContent === 'Copied ' + name + ' emoji.', clickedName);
  const statusAfterPending = (await regressionPage.locator('#emoji-status').textContent()).trim();
  assert.equal(statusAfterPending, 'Copied ' + clickedName + ' emoji.');
  assert.equal(statusAfterPending.includes('undefined'), false);
  if (regenerated[0] !== clickedEmoji) {
    const newLabel = await regressionPage.locator('#result-content .emoji-result').first().getAttribute('aria-label');
    const newName = newLabel.replace(/^Copy /, '').replace(/ emoji$/, '');
    assert.notEqual(statusAfterPending, 'Copied ' + newName + ' emoji.');
  }
  assert.deepEqual(regressionErrors.pageErrors, []);
  await regression.close();
  console.log('PASS pending single-emoji copy keeps the originally clicked name after a smaller regenerate');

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
  assert.equal((await resultEmojis(blockedPage)).length, 5);
  await blockedPage.locator('#generate-btn').click();
  assert.equal((await resultEmojis(blockedPage)).length, 5);
  await blockedPage.locator('#result-content .emoji-result').first().click();
  await blockedPage.locator('#copy-all-btn').click();
  await blockedPage.locator('#share-btn').click();
  await blockedPage.waitForTimeout(120);
  assert.deepEqual(blockedErrors.pageErrors, []);
  await blocked.close();
  console.log('PASS localStorage unavailable does not crash generation, copy, or share');

  const corrupt = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const corruptPage = await corrupt.newPage();
  const corruptErrors = attachErrorCollectors(corruptPage);
  await corruptPage.route(GA_HOST, (route) => route.fulfill({ status: 204, body: '' }));
  await corruptPage.goto(base + PAGE, { waitUntil: 'networkidle' });
  await corruptPage.evaluate(() => {
    localStorage.setItem('lr_history__tools_random-emoji-generator_', '{not-json');
  });
  await corruptPage.reload({ waitUntil: 'networkidle' });
  assert.equal((await resultEmojis(corruptPage)).length, 5);
  await corruptPage.locator('#generate-btn').click();
  assert.equal((await historyValues(corruptPage)).length, 1);
  assert.deepEqual(corruptErrors.pageErrors, []);
  await corrupt.close();
  console.log('PASS corrupted localStorage JSON does not crash generation');
} finally {
  await browser.close();
  server.close();
}

console.log('random-emoji-generator e2e passed');
