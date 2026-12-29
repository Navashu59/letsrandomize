#!/usr/bin/env node
/**
 * Product, calendar, clipboard, share, history, and visual checks for
 * /tools/random-date-generator/. Calendar cases stub RandomEngine.randomInt
 * so inclusive bounds, leap days, DST windows, and year edges stay exact.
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
const PAGE = '/tools/random-date-generator/';
const CANONICAL = 'https://letsrandomize.org/tools/random-date-generator/';
const TITLE = 'Random Date Generator — Generate Random Dates';
const DESCRIPTION = 'Generate up to 50 random dates in a custom range. Choose YYYY-MM-DD or other formats, show weekdays, and sort your results. Free and ad-free.';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TIMEZONES = ['America/New_York', 'UTC', 'Asia/Tokyo'];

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

function utcDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  assert.ok(match, 'bad iso ' + iso);
  const date = new Date(0);
  date.setUTCFullYear(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  date.setUTCHours(0, 0, 0, 0);
  return date;
}

function dayIndex(iso) {
  return Math.floor(utcDate(iso).getTime() / 86400000);
}

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function pad4(n) {
  return String(n).padStart(4, '0');
}

function formatVisibleDate(iso) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  assert.ok(match, 'expected YYYY-MM-DD, got ' + iso);
  return months[Number(match[2]) - 1] + ' ' + Number(match[3]) + ', ' + match[1];
}

function formatIso(iso, fmt, weekday) {
  const date = utcDate(iso);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const prefix = weekday ? DAYS[date.getUTCDay()] + ', ' : '';
  if (fmt === 'mm/dd/yyyy') return prefix + pad2(month + 1) + '/' + pad2(day) + '/' + pad4(year);
  if (fmt === 'dd/mm/yyyy') return prefix + pad2(day) + '/' + pad2(month + 1) + '/' + pad4(year);
  if (fmt === 'yyyy-mm-dd') return prefix + pad4(year) + '-' + pad2(month + 1) + '-' + pad2(day);
  return prefix + MONTHS[month] + ' ' + day + ', ' + year;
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
  const hi = Math.max(L1, L2);
  const lo = Math.min(L1, L2);
  return (hi + 0.05) / (lo + 0.05);
}

async function resultLines(page) {
  return page.locator('#result-content .result-list-item').evaluateAll((nodes) =>
    nodes.map((node) => node.childNodes[node.childNodes.length - 1].textContent.trim())
  );
}

async function historyValues(page) {
  return page.evaluate(() => {
    const key = 'lr_history_' + window.location.pathname.replace(/\//g, '_');
    try { return (JSON.parse(localStorage.getItem(key)) || []).map((item) => item.value); } catch { return []; }
  });
}

async function eventCounts(page) {
  return page.evaluate(() => {
    const layer = window.dataLayer || [];
    let toolUsed = 0;
    for (const entry of layer) {
      const arr = Array.from(entry);
      if (arr[0] === 'event' && arr[1] === 'tool_used') toolUsed += 1;
    }
    return { toolUsed };
  });
}

async function attachErrorCollectors(page) {
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  return errors;
}

async function setRange(page, from, to, count) {
  await page.evaluate(({ from, to, count }) => {
    document.getElementById('date-from').value = from;
    document.getElementById('date-to').value = to;
    if (count != null) document.getElementById('date-count').value = String(count);
  }, { from, to, count });
}

async function stubDays(page, indexes) {
  await page.evaluate((values) => {
    window.__randQueue = values.slice();
    window.__randCalls = [];
    if (!window.__origRandomInt) window.__origRandomInt = RandomEngine.randomInt.bind(RandomEngine);
    RandomEngine.randomInt = function(min, max) {
      window.__randCalls.push([min, max]);
      if (!window.__randQueue.length) return min;
      return window.__randQueue.shift();
    };
  }, indexes);
}

async function restoreRandom(page) {
  await page.evaluate(() => {
    if (window.__origRandomInt) RandomEngine.randomInt = window.__origRandomInt;
  });
}

async function generate(page) {
  await page.locator('#generate-btn').click();
}

async function forgeDate(page, id, value) {
  await page.evaluate(({ id, value }) => {
    const el = document.getElementById(id);
    el.type = 'text';
    el.value = value;
  }, { id, value });
}

async function heroBackgroundSamples(page) {
  const boxes = await page.evaluate(() => {
    const hero = document.querySelector('.tool-hero');
    const nodes = [
      document.querySelector('.tool-hero .eeat-byline .author'),
      document.querySelector('.tool-hero .eeat-byline time'),
      document.querySelector('.tool-hero .eeat-byline .sep')
    ];
    const rect = hero.getBoundingClientRect();
    const samples = nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return {
        x: Math.round(box.left + Math.min(8, Math.max(1, box.width / 2)) - rect.left),
        y: Math.round(box.top + box.height / 2 - rect.top)
      };
    });
    for (const node of nodes) node.style.visibility = 'hidden';
    return samples;
  });
  const heroShot = await page.locator('.tool-hero').screenshot();
  await page.evaluate(() => {
    for (const node of document.querySelectorAll('.tool-hero .eeat-byline .author, .tool-hero .eeat-byline time, .tool-hero .eeat-byline .sep')) {
      node.style.visibility = '';
    }
  });
  const decoded = await page.evaluate(async (bytes) => {
    const blob = new Blob([new Uint8Array(bytes)], { type: 'image/png' });
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    return { width: canvas.width, height: canvas.height, data: Array.from(ctx.getImageData(0, 0, canvas.width, canvas.height).data) };
  }, [...heroShot]);
  return boxes.map((sample) => {
    const x = Math.min(Math.max(sample.x, 0), decoded.width - 1);
    const y = Math.min(Math.max(sample.y, 0), decoded.height - 1);
    const idx = (decoded.width * y + x) * 4;
    return [decoded.data[idx], decoded.data[idx + 1], decoded.data[idx + 2]];
  });
}

async function checkContrast(page) {
  const colors = await page.evaluate(() => {
    const byline = document.querySelector('.tool-hero .eeat-byline');
    const author = document.querySelector('.tool-hero .eeat-byline .author');
    const time = document.querySelector('.tool-hero .eeat-byline time');
    const sep = document.querySelector('.tool-hero .eeat-byline .sep');
    const btn = document.getElementById('generate-btn');
    const clearBtn = document.querySelector('.history-panel .clear-btn');
    const history = document.querySelector('.history-panel');
    return {
      byline: getComputedStyle(byline).color,
      author: getComputedStyle(author).color,
      time: getComputedStyle(time).color,
      sep: getComputedStyle(sep).color,
      btnBg: getComputedStyle(btn).backgroundColor,
      btnFg: getComputedStyle(btn).color,
      clearFg: getComputedStyle(clearBtn).color,
      clearBg: getComputedStyle(history).backgroundColor
    };
  });
  const heroStops = [[17, 24, 39], [30, 58, 95], [6, 78, 59]];
  for (const stop of heroStops) {
    for (const key of ['byline', 'author', 'time', 'sep']) {
      const ratio = contrastRatio(parseRgb(colors[key]), stop);
      assert.ok(ratio >= 7, key + ' contrast ' + ratio + ' against ' + stop.join(','));
    }
  }

  const sampledBackgrounds = await heroBackgroundSamples(page);
  for (const bg of sampledBackgrounds) {
    for (const key of ['byline', 'author', 'time', 'sep']) {
      const ratio = contrastRatio(parseRgb(colors[key]), bg);
      assert.ok(ratio >= 7, key + ' pixel contrast ' + ratio + ' against ' + bg.join(','));
    }
  }

  const btnRatio = contrastRatio(parseRgb(colors.btnFg), parseRgb(colors.btnBg));
  assert.ok(btnRatio >= 4.5, 'generate button contrast ' + btnRatio);
  const clearRatio = contrastRatio(parseRgb(colors.clearFg), parseRgb(colors.clearBg));
  assert.ok(clearRatio >= 4.5, 'clear button contrast ' + clearRatio);
}

async function assertNoOverflow(page) {
  const overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) <= document.documentElement.clientWidth + 1);
  assert.equal(overflow, true);
}

const { server, base } = await startServer();
const browser = await chromium.launch({ headless: true });

try {
  const html = fs.readFileSync(path.join(PUBLIC, 'tools/random-date-generator/index.html'), 'utf8');
  assert.equal((html.match(/<title>([\s\S]*?)<\/title>/) || [])[1], TITLE);
  assert.equal((html.match(/<meta name="description" content="([^"]*)"/) || [])[1], DESCRIPTION);
  assert.equal((html.match(/<meta property="og:description" content="([^"]*)"/) || [])[1], DESCRIPTION);
  assert.equal((html.match(/<meta name="twitter:description" content="([^"]*)"/) || [])[1], DESCRIPTION);
  assert.match(html, /<h1>Random Date Generator<\/h1>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/letsrandomize.org\/tools\/random-date-generator\/">/);
  const jsonLd = JSON.parse((html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || [])[1] || 'null');
  const software = jsonLd.find((node) => node['@type'] === 'SoftwareApplication');
  assert.equal(software.datePublished, '2026-02-14');
  assert.match(software.dateModified, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(software.dateModified >= software.datePublished, 'dateModified must be on or after datePublished');
  const heroTime = (html.match(/<time datetime="([^"]+)">Updated ([^<]+)<\/time>/) || []);
  assert.equal(heroTime[1], software.dateModified);
  const formattedModified = formatVisibleDate(software.dateModified);
  assert.equal(heroTime[2], formattedModified);
  const bottomByline = (html.match(/<div class="author-byline">[\s\S]*?<\/div>\s*<\/div>/) || [''])[0];
  assert.equal(bottomByline.includes('Updated ' + formattedModified), true);
  assert.equal(software.description, 'Generate up to 50 random dates from 0001-01-01 through 9999-12-31 with multiple date formats, weekday labels, and chronological sorting.');
  assert.doesNotMatch(html, /"@type":"Article"/);
  assert.doesNotMatch(html, /data-copy-target="result-content"/);
  assert.doesNotMatch(html, /<h3>Recent Results/);
  assert.match(html, /<div class="history-header">Recent Results/);
  assert.match(html, /id="date-from"[^>]*min="0001-01-01"[^>]*max="9999-12-31"/);
  assert.match(html, /id="date-to"[^>]*min="0001-01-01"[^>]*max="9999-12-31"/);
  const h2s = [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
  assert.deepEqual(h2s, [
    'How to Use the Random Date Generator',
    'Date Formats, Weekdays, and Sorting',
    'Common Uses for Random Dates',
    'How Random Dates Are Selected',
    'Frequently Asked Questions',
    'Related Generators',
    'Further Reading'
  ]);
  const related = (html.match(/<section class="related-section">[\s\S]*?<\/section>/) || [''])[0];
  assert.doesNotMatch(related, /Password Generator/);
  assert.match(related, /\/tools\/random-number-generator\//);
  assert.match(related, /\/tools\/list-randomizer\//);
  assert.match(related, /\/tools\/random-name-generator\//);
  assert.match(related, /\/tools\/spin-the-wheel\//);
  const sitemap = fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8');
  const sitemapLastmod = (sitemap.match(/<loc>https:\/\/letsrandomize.org\/tools\/random-date-generator\/<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/) || [])[1];
  assert.equal(sitemapLastmod, software.dateModified);

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    permissions: ['clipboard-read', 'clipboard-write'],
    timezoneId: 'UTC'
  });
  const page = await context.newPage();
  const errors = await attachErrorCollectors(page);
  await page.goto(base + PAGE, { waitUntil: 'networkidle' });

  const actionsBox = await page.locator('#result-display').evaluate((el) => {
    const actions = el.querySelector('.result-actions');
    const content = el.querySelector('#result-content');
    return Boolean(actions && content && (actions.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING));
  });
  assert.equal(actionsBox, true);

  await setRange(page, '2024-06-10', '2024-06-12', 1);
  await stubDays(page, [dayIndex('2024-06-10')]);
  await generate(page);
  assert.deepEqual(await resultLines(page), [formatIso('2024-06-10', 'mm/dd/yyyy', true)]);
  await stubDays(page, [dayIndex('2024-06-12')]);
  await generate(page);
  assert.deepEqual(await resultLines(page), [formatIso('2024-06-12', 'mm/dd/yyyy', true)]);
  const calls = await page.evaluate(() => window.__randCalls);
  assert.deepEqual(calls.at(-1), [dayIndex('2024-06-10'), dayIndex('2024-06-12')]);

  await restoreRandom(page);
  await setRange(page, '2024-06-10', '2024-06-12', 50);
  await generate(page);
  const realBatch = await resultLines(page);
  assert.equal(realBatch.length, 50);
  const allowed = new Set(['2024-06-10', '2024-06-11', '2024-06-12'].map((iso) => formatIso(iso, 'mm/dd/yyyy', true)));
  assert.ok(realBatch.every((line) => allowed.has(line)));
  console.log('PASS inclusive start and end dates with stubbed bounds and real generation');

  await setRange(page, '2024-02-29', '2024-02-29', 50);
  await generate(page);
  const oneDay = await resultLines(page);
  assert.equal(oneDay.length, 50);
  assert.ok(oneDay.every((line) => line === formatIso('2024-02-29', 'mm/dd/yyyy', true)));
  console.log('PASS one-day range returns 50 repeats of the same date');

  await stubDays(page, [dayIndex('2024-02-28'), dayIndex('2024-02-29'), dayIndex('2024-03-01')]);
  await setRange(page, '2024-02-28', '2024-03-01', 5);
  await page.evaluate(() => {
    window.__randQueue = [19781, 19782, 19783, 19782, 19781];
  });
  await generate(page);
  assert.deepEqual(await resultLines(page), [
    formatIso('2024-02-28', 'mm/dd/yyyy', true),
    formatIso('2024-02-29', 'mm/dd/yyyy', true),
    formatIso('2024-03-01', 'mm/dd/yyyy', true),
    formatIso('2024-02-29', 'mm/dd/yyyy', true),
    formatIso('2024-02-28', 'mm/dd/yyyy', true)
  ]);

  await stubDays(page, [dayIndex('2025-02-28'), dayIndex('2025-03-01'), dayIndex('2025-02-28'), dayIndex('2025-03-01'), dayIndex('2025-03-01')]);
  await setRange(page, '2025-02-28', '2025-03-01', 5);
  await generate(page);
  const nonLeap = await resultLines(page);
  assert.equal(nonLeap.includes(formatIso('2025-02-28', 'mm/dd/yyyy', true)), true);
  assert.equal(nonLeap.some((line) => line.includes('02/29/2025')), false);
  console.log('PASS leap-year and non-leap February boundaries');

  await stubDays(page, [dayIndex('2024-12-31'), dayIndex('2025-01-01')]);
  await setRange(page, '2024-12-31', '2025-01-01', 5);
  await page.evaluate(() => { window.__randQueue = [20088, 20089, 20088, 20089, 20089]; });
  await generate(page);
  assert.deepEqual(await resultLines(page), [
    formatIso('2024-12-31', 'mm/dd/yyyy', true),
    formatIso('2025-01-01', 'mm/dd/yyyy', true),
    formatIso('2024-12-31', 'mm/dd/yyyy', true),
    formatIso('2025-01-01', 'mm/dd/yyyy', true),
    formatIso('2025-01-01', 'mm/dd/yyyy', true)
  ]);
  console.log('PASS month and year rollover');

  await stubDays(page, [dayIndex('0001-01-01')]);
  await setRange(page, '0001-01-01', '0001-01-01', 1);
  await generate(page);
  assert.deepEqual(await resultLines(page), [formatIso('0001-01-01', 'mm/dd/yyyy', true)]);
  await page.selectOption('#date-format', 'yyyy-mm-dd');
  await stubDays(page, [dayIndex('0001-01-01')]);
  await generate(page);
  assert.deepEqual(await resultLines(page), ['Monday, 0001-01-01']);

  await stubDays(page, [dayIndex('0099-06-15')]);
  await setRange(page, '0099-06-15', '0099-06-15', 1);
  await generate(page);
  assert.deepEqual(await resultLines(page), ['Monday, 0099-06-15']);

  await stubDays(page, [dayIndex('9999-12-31')]);
  await setRange(page, '9999-12-31', '9999-12-31', 1);
  await generate(page);
  assert.deepEqual(await resultLines(page), ['Friday, 9999-12-31']);
  console.log('PASS 0001, 0099, and 9999 year boundaries with padded numeric years');

  await page.selectOption('#date-format', 'mm/dd/yyyy');
  await page.locator('#date-weekday').uncheck();
  await stubDays(page, [dayIndex('2026-04-03')]);
  await setRange(page, '2026-04-03', '2026-04-03', 1);
  await generate(page);
  assert.deepEqual(await resultLines(page), ['04/03/2026']);
  await page.selectOption('#date-format', 'dd/mm/yyyy');
  await stubDays(page, [dayIndex('2026-04-03')]);
  await generate(page);
  assert.deepEqual(await resultLines(page), ['03/04/2026']);
  await page.selectOption('#date-format', 'yyyy-mm-dd');
  await stubDays(page, [dayIndex('2026-04-03')]);
  await generate(page);
  assert.deepEqual(await resultLines(page), ['2026-04-03']);
  await page.selectOption('#date-format', 'long');
  await stubDays(page, [dayIndex('2026-04-03')]);
  await generate(page);
  assert.deepEqual(await resultLines(page), ['April 3, 2026']);
  await page.locator('#date-weekday').check();
  await stubDays(page, [dayIndex('2026-04-03')]);
  await generate(page);
  assert.deepEqual(await resultLines(page), ['Friday, April 3, 2026']);
  console.log('PASS all four formats and weekday toggle');

  await page.selectOption('#date-format', 'yyyy-mm-dd');
  await page.locator('#date-sort').check();
  await setRange(page, '2024-06-10', '2024-06-12', 5);
  await stubDays(page, [dayIndex('2024-06-12'), dayIndex('2024-06-10'), dayIndex('2024-06-11'), dayIndex('2024-06-12'), dayIndex('2024-06-10')]);
  await generate(page);
  assert.deepEqual(await resultLines(page), [
    'Monday, 2024-06-10',
    'Monday, 2024-06-10',
    'Tuesday, 2024-06-11',
    'Wednesday, 2024-06-12',
    'Wednesday, 2024-06-12'
  ]);
  await page.locator('#date-sort').uncheck();
  console.log('PASS chronological sorting by integer calendar day');

  await restoreRandom(page);
  await page.selectOption('#date-format', 'yyyy-mm-dd');
  await page.locator('#date-weekday').check();
  for (const tz of TIMEZONES) {
    const tzContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      timezoneId: tz
    });
    const tzPage = await tzContext.newPage();
    const tzErrors = await attachErrorCollectors(tzPage);
    await tzPage.goto(base + PAGE, { waitUntil: 'networkidle' });
    await tzPage.selectOption('#date-format', 'yyyy-mm-dd');
    for (const [from, to, days] of [
      ['2026-03-07', '2026-03-09', ['2026-03-07', '2026-03-08', '2026-03-09']],
      ['2026-10-31', '2026-11-02', ['2026-10-31', '2026-11-01', '2026-11-02']]
    ]) {
      await setRange(tzPage, from, to, 5);
      await stubDays(tzPage, days.concat(days.slice(0, 2)).map(dayIndex));
      await generate(tzPage);
      assert.deepEqual(await resultLines(tzPage), days.concat(days.slice(0, 2)).map((iso) => formatIso(iso, 'yyyy-mm-dd', true)));
      await restoreRandom(tzPage);
      await setRange(tzPage, from, to, 50);
      await generate(tzPage);
      const batch = await resultLines(tzPage);
      const allowedTz = new Set(days.map((iso) => formatIso(iso, 'yyyy-mm-dd', true)));
      assert.equal(batch.length, 50);
      assert.ok(batch.every((line) => allowedTz.has(line)), tz + ' produced an out-of-range DST date');
    }
    assert.equal(tzErrors.length, 0, tzErrors.join(' | '));
    await tzContext.close();
  }
  console.log('PASS DST spring-forward and fall-back across America/New_York, UTC, and Asia/Tokyo');

  await page.evaluate(() => {
    localStorage.clear();
    window.dataLayer = [];
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.selectOption('#date-format', 'yyyy-mm-dd');
  await setRange(page, '2024-06-10', '2024-06-12', 5);
  await generate(page);
  const prior = await resultLines(page);
  const histPrior = await historyValues(page);
  const eventsPrior = await eventCounts(page);
  assert.equal(prior.length, 5);
  assert.equal(histPrior.length, 1);
  assert.equal(eventsPrior.toolUsed, 1);

  async function assertRejected() {
    await generate(page);
    assert.deepEqual(await resultLines(page), prior);
    assert.deepEqual(await historyValues(page), histPrior);
    assert.deepEqual(await eventCounts(page), eventsPrior);
    assert.equal(await page.locator('#date-notice').evaluate((el) => el.hidden), false);
    assert.ok((await page.locator('#date-notice').innerText()).length > 0);
  }

  await setRange(page, '', '', 5);
  await assertRejected();
  await page.reload({ waitUntil: 'networkidle' });
  await page.selectOption('#date-format', 'yyyy-mm-dd');
  await setRange(page, '2024-06-10', '2024-06-12', 5);
  await generate(page);
  const prior2 = await resultLines(page);
  const hist2 = await historyValues(page);
  const events2 = await eventCounts(page);

  async function assertRejected2() {
    await generate(page);
    assert.deepEqual(await resultLines(page), prior2);
    assert.deepEqual(await historyValues(page), hist2);
    assert.deepEqual(await eventCounts(page), events2);
    assert.equal(await page.locator('#date-notice').evaluate((el) => el.hidden), false);
  }

  await forgeDate(page, 'date-from', '2026-02-30');
  await forgeDate(page, 'date-to', '2026-03-01');
  await assertRejected2();
  await forgeDate(page, 'date-from', '0000-01-01');
  await forgeDate(page, 'date-to', '2026-03-01');
  await assertRejected2();
  await forgeDate(page, 'date-from', '2026-01-01');
  await forgeDate(page, 'date-to', '10000-01-01');
  await assertRejected2();
  await page.evaluate(() => {
    document.getElementById('date-from').type = 'date';
    document.getElementById('date-to').type = 'date';
  });
  await setRange(page, '2024-06-12', '2024-06-10', 5);
  await assertRejected2();
  await setRange(page, '2024-06-10', '2024-06-12', 5);
  await page.evaluate(() => {
    const select = document.getElementById('date-count');
    const option = document.createElement('option');
    option.value = '3';
    option.textContent = '3';
    select.appendChild(option);
    select.value = '3';
  });
  await assertRejected2();
  console.log('PASS invalid dates, reversed range, and forged count keep the prior result');

  await page.reload({ waitUntil: 'networkidle' });
  await page.selectOption('#date-format', 'yyyy-mm-dd');
  await setRange(page, '2024-06-10', '2024-06-12', 5);
  await stubDays(page, [dayIndex('2024-06-11'), dayIndex('2024-06-10'), dayIndex('2024-06-12'), dayIndex('2024-06-11'), dayIndex('2024-06-10')]);
  await generate(page);
  const copiedSource = await resultLines(page);
  await page.selectOption('#date-format', 'long');
  await page.selectOption('#date-count', '10');
  await page.locator('#copy-all-btn').click();
  await page.waitForTimeout(150);
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(copied, copiedSource.join('\n'));
  assert.equal(/^\d+\s/.test(copied), false);
  assert.equal(copied.includes('\n1'), false);
  const actionsAbove = await page.evaluate(() => {
    const actions = document.querySelector('#result-display .result-actions');
    const content = document.getElementById('result-content');
    return actions.getBoundingClientRect().bottom <= content.getBoundingClientRect().top + 1;
  });
  assert.equal(actionsAbove, true);
  console.log('PASS Copy All uses the last successful batch and sits above the result list');

  await page.evaluate(() => {
    window.__shareCalls = [];
    window.__clipboardWrites = [];
    const orig = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = async (text) => {
      window.__clipboardWrites.push(String(text));
      return orig(text);
    };
    navigator.share = async (data) => { window.__shareCalls.push(data); };
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(150);
  const nativeShare = await page.evaluate(() => window.__shareCalls);
  assert.equal(nativeShare.length, 1);
  assert.equal(nativeShare[0].title, 'Random Dates');
  assert.equal(nativeShare[0].text, 'Random dates:\n' + copiedSource.join('\n'));
  assert.equal(nativeShare[0].url, CANONICAL);
  assert.equal((await page.evaluate(() => window.__clipboardWrites)).length, 0);

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    navigator.share = async () => {
      const err = new Error('cancel');
      err.name = 'AbortError';
      throw err;
    };
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(150);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), []);

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    navigator.share = async () => { throw new Error('share failed'); };
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(150);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), [copiedSource.join('\n') + '\n\n' + CANONICAL]);

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(150);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), [copiedSource.join('\n') + '\n\n' + CANONICAL]);
  console.log('PASS Share native, cancel, failure, and unsupported fallback');

  async function buttonLabel(selector) {
    return page.locator(selector).innerText();
  }
  async function waitForLabel(selector, label) {
    await page.waitForFunction(
      ({ selector, label }) => document.querySelector(selector).textContent === label,
      { selector, label }
    );
  }

  await page.locator('#copy-all-btn').click();
  await waitForLabel('#copy-all-btn', 'Copied!');
  await page.locator('#copy-all-btn').click();
  await page.locator('#copy-all-btn').click();
  await page.waitForTimeout(1700);
  assert.equal(await buttonLabel('#copy-all-btn'), 'Copy All');
  assert.equal(await page.locator('#copy-all-btn').evaluate((el) => el.classList.contains('copied')), false);

  await page.locator('#share-btn').click();
  await waitForLabel('#share-btn', 'Copied!');
  await page.locator('#share-btn').click();
  await page.locator('#share-btn').click();
  await page.waitForTimeout(1700);
  assert.equal(await buttonLabel('#share-btn'), 'Share');

  await page.locator('#copy-all-btn').click();
  await waitForLabel('#copy-all-btn', 'Copied!');
  await page.locator('#share-btn').click();
  await waitForLabel('#share-btn', 'Copied!');
  await generate(page);
  assert.equal(await buttonLabel('#copy-all-btn'), 'Copy All');
  assert.equal(await buttonLabel('#share-btn'), 'Share');
  console.log('PASS rapid Copy All and Share restore default labels; generate resets copied state');

  await page.evaluate(() => {
    window.__execCopyCalls = 0;
    window.__origExecCommand = document.execCommand.bind(document);
    document.execCommand = function(cmd) {
      if (String(cmd).toLowerCase() === 'copy') window.__execCopyCalls += 1;
      return window.__origExecCommand(cmd);
    };
    window.__origClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
  });
  await page.locator('#copy-all-btn').click();
  await waitForLabel('#copy-all-btn', 'Copied!');
  assert.ok((await page.evaluate(() => window.__execCopyCalls)) >= 1);
  await page.waitForTimeout(1700);

  await page.evaluate(() => {
    window.__execCopyCalls = 0;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => { throw new Error('clipboard denied'); } }
    });
  });
  await page.locator('#copy-all-btn').click();
  await waitForLabel('#copy-all-btn', 'Copied!');
  assert.ok((await page.evaluate(() => window.__execCopyCalls)) >= 1);
  await page.waitForTimeout(1700);

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    document.execCommand = function() { return false; };
  });
  await page.locator('#copy-all-btn').click();
  await page.waitForTimeout(200);
  assert.equal(await buttonLabel('#copy-all-btn'), 'Copy All');
  assert.equal(await page.locator('#copy-all-btn').evaluate((el) => el.classList.contains('copied')), false);
  await page.evaluate(() => {
    document.execCommand = window.__origExecCommand;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: window.__origClipboard });
  });
  console.log('PASS clipboard missing or writeText rejection falls back; total copy failure does not show Copied!');

  await page.evaluate(() => localStorage.clear());
  await page.selectOption('#date-format', 'long');
  await page.locator('#date-weekday').check();
  await setRange(page, '9998-09-30', '9998-09-30', 50);
  await generate(page);
  const longestLine = formatIso('9998-09-30', 'long', true);
  assert.equal(longestLine, 'Wednesday, September 30, 9998');
  assert.equal(longestLine.length, 29);
  const longestBatch = await resultLines(page);
  assert.equal(longestBatch.length, 50);
  assert.ok(longestBatch.every((line) => line === longestLine));
  const history = await historyValues(page);
  const expectedHistory = Array(50).fill(longestLine).join(', ');
  assert.equal(history[0], expectedHistory);
  assert.equal(history[0].length, 1548);
  assert.ok(history[0].length < 2000);
  assert.equal(history[0].includes('Wednesday, September 30, 9998'), true);
  const currentResult = await resultLines(page);
  await page.locator('.history-panel .clear-btn').click();
  assert.deepEqual(await historyValues(page), []);
  assert.deepEqual(await resultLines(page), currentResult);
  console.log('PASS 50 longest weekday dates stay intact in history and Clear keeps the current result');

  await page.evaluate(() => { window.dataLayer = []; });
  await setRange(page, '2024-01-01', '2024-01-02', 1);
  await generate(page);
  assert.equal((await eventCounts(page)).toolUsed, 1);
  await setRange(page, '2024-01-02', '2024-01-01', 1);
  await generate(page);
  assert.equal((await eventCounts(page)).toolUsed, 1);
  console.log('PASS tool_used fires on valid generation and not on invalid input');

  await checkContrast(page);
  await assertNoOverflow(page);
  assert.equal(errors.length, 0, errors.join(' | '));
  console.log('PASS contrast, overflow, and desktop console checks');
  await context.close();

  const mobile = await browser.newContext({ viewport: { width: 360, height: 780 }, timezoneId: 'America/New_York' });
  const mobilePage = await mobile.newPage();
  const mobileErrors = await attachErrorCollectors(mobilePage);
  await mobilePage.goto(base + PAGE, { waitUntil: 'networkidle' });
  await generate(mobilePage);
  assert.equal((await resultLines(mobilePage)).length, 5);
  const mobileActionsAbove = await mobilePage.evaluate(() => {
    const actions = document.querySelector('#result-display .result-actions');
    const content = document.getElementById('result-content');
    return actions.getBoundingClientRect().bottom <= content.getBoundingClientRect().top + 1;
  });
  assert.equal(mobileActionsAbove, true);
  await checkContrast(mobilePage);
  await assertNoOverflow(mobilePage);
  assert.equal(mobileErrors.length, 0, mobileErrors.join(' | '));
  console.log('PASS mobile 360x780 layout, contrast, and console checks');
  await mobile.close();

  console.log('random-date-generator-e2e passed');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
