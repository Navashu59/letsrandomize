#!/usr/bin/env node
/**
 * Track A1 regression checks for /tools/random-card-picker/.
 * Covers FAQ consistency, button contrast, mobile table layout,
 * history heading semantics, dates/sitemap, and core draw behavior.
 */
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PAGE_PATH = path.join(PUBLIC, 'tools/random-card-picker/index.html');
const CONTENT_PATH = path.join(PUBLIC, '_content/tools_random-card-picker.json');
const SITEMAP_PATH = path.join(PUBLIC, 'sitemap.xml');
const SITEMAP_NOT_INDEXED_PATH = path.join(PUBLIC, 'sitemap-not-indexed.xml');
const PAGE_URL = '/tools/random-card-picker/';
const TITLE = 'Random Card Picker: Draw Random Playing Cards Online';
const DESCRIPTION = 'Draw 1 to 13 random playing cards from a 52-card deck, with optional jokers. Draw without replacement like a real deck, or return cards. Free, no signup.';
const H1 = 'Random Card Picker';
const FAQ_PRIVACY = 'Recent Results keeps up to 10 draws in this browser\'s localStorage, and each saved line is cut at 200 characters. Clear removes them. The deck itself is not stored, and Generate does not upload the card names. Hosting, analytics, and security providers may still receive technical request data.';
const DATE_PUBLISHED = '2026-02-28';
const DATE_MODIFIED = '2026-12-29';
const SITEMAP_NOT_INDEXED_SHA256 = 'e857cc792ffb5d17aa870ed35a6f957ffd8f2e9065fedcdaad4d4da366ddb1cf';
const FROZEN_SANDBOX_SHA256 = 'a0d40bbd76007d4525f98dcce1814cbb3cbfd8b94d4c469d4c78b87fbb9be4bc';
const SHARED_HASHES = {
  'public/assets/css/style.css': '7f36c5ec3802f6768445ed4fea8eca6e8f485d430769824521415d9f01b0729d',
  'public/assets/js/app.js': '208433a412e08e999e2fd4efb953b51c092b8fc3babce0a7f78a53e678049167',
  'public/assets/js/prompt-generators.js': 'aae14fd1ad1c25a9d797ae65d05ab6caf403e948221e7609ffe093821dbb8cf6'
};
const EXPECTED_H2 = [
  'How to Use This Random Card Picker',
  'Are Online Random Card Generators Truly Random?',
  'Drawing With vs. Without Replacement',
  'Card Drawing Probability Table',
  'What Can You Use a Random Card Picker For?',
  'The Standard 52-Card Deck Explained',
  'When to Use Another Randomizer',
  'Conclusion',
  'Frequently Asked Questions',
  'Related Generators'
];
const EXPECTED_PERCENTS = ['1.923%', '25%', '7.692%', '50%', '23.077%', '5.882%', '1.852%'];

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.svg')) return 'image/svg+xml';
  if (filePath.endsWith('.png')) return 'image/png';
  if (filePath.endsWith('.ico')) return 'image/x-icon';
  if (filePath.endsWith('.json')) return 'application/json; charset=utf-8';
  if (filePath.endsWith('.xml')) return 'application/xml; charset=utf-8';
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

function extractJsonLd(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((match) => {
    const parsed = JSON.parse(match[1]);
    return Array.isArray(parsed) ? parsed : [parsed];
  });
}

function visibleFaqs(html) {
  return [...html.matchAll(/<button class="faq-question">([\s\S]*?)<span class="faq-icon">[\s\S]*?<\/button><div class="faq-answer"><div class="faq-answer-inner">([\s\S]*?)<\/div><\/div>/g)].map((match) => ({
    question: match[1].replace(/\s+/g, ' ').trim(),
    answer: match[2].replace(/\s+/g, ' ').trim()
  }));
}

function lin(channel) {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance([r, g, b]) {
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(fg, bg) {
  const lighter = Math.max(luminance(fg), luminance(bg));
  const darker = Math.min(luminance(fg), luminance(bg));
  return (lighter + 0.05) / (darker + 0.05);
}

function parseRgb(value) {
  const match = String(value).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/);
  assert.ok(match, 'unparsed color ' + value);
  return {
    rgb: [Number(match[1]), Number(match[2]), Number(match[3])],
    alpha: match[4] === undefined ? 1 : Number(match[4])
  };
}

function composite(fg, bg) {
  const alpha = fg.alpha;
  return fg.rgb.map((channel, index) => Math.round(channel * alpha + bg[index] * (1 - alpha)));
}

async function effectiveColors(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    const style = getComputedStyle(el);
    function parse(value) {
      const match = String(value).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/);
      return {
        rgb: [Number(match[1]), Number(match[2]), Number(match[3])],
        alpha: match[4] === undefined ? 1 : Number(match[4])
      };
    }
    function compositeLocal(fg, bg) {
      return fg.rgb.map((channel, index) => Math.round(channel * fg.alpha + bg[index] * (1 - fg.alpha)));
    }
    let background = [255, 255, 255];
    const layers = [];
    let node = el;
    while (node && node.nodeType === 1) {
      layers.push(parse(getComputedStyle(node).backgroundColor));
      node = node.parentElement;
    }
    for (let i = layers.length - 1; i >= 0; i -= 1) {
      background = compositeLocal(layers[i], background);
    }
    const color = parse(style.color);
    return {
      fg: compositeLocal(color, background),
      bg: background,
      fontSize: style.fontSize,
      opacity: style.opacity
    };
  }, selector);
}

async function assertContrast(page, selector, label) {
  const colors = await effectiveColors(page, selector);
  const ratio = contrast(colors.fg, colors.bg);
  assert.ok(ratio >= 4.5, label + ' contrast ' + ratio.toFixed(2) + ' < 4.5 (' + JSON.stringify(colors) + ')');
  assert.equal(colors.opacity, '1', label + ' opacity should stay fully opaque');
  return ratio;
}

async function checkButtonStates(page, selector, label) {
  const button = page.locator(selector);
  await button.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  await page.evaluate((sel) => document.querySelector(sel).blur(), selector);
  await assertContrast(page, selector, label + ' default');

  await button.hover({ force: true });
  await assertContrast(page, selector, label + ' hover');

  await button.focus();
  await assertContrast(page, selector, label + ' focus');

  await page.keyboard.press('Tab');
  await button.focus();
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    el.focus();
  }, selector);
  await assertContrast(page, selector, label + ' focus-visible');

  const box = await button.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await assertContrast(page, selector, label + ' active');
  await page.mouse.up();

  await page.evaluate((sel) => {
    document.querySelector(sel).disabled = true;
  }, selector);
  await button.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  await assertContrast(page, selector, label + ' disabled');
  await button.hover({ force: true });
  await assertContrast(page, selector, label + ' disabled hover');
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    el.focus();
  }, selector);
  await assertContrast(page, selector, label + ' disabled focus');
  await page.evaluate((sel) => {
    document.querySelector(sel).disabled = false;
  }, selector);
}

function sitemapLastmod(xml, loc) {
  const escaped = loc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = xml.match(new RegExp('<loc>' + escaped + '</loc>\\s*<lastmod>([^<]+)</lastmod>'));
  assert.ok(match, 'missing sitemap entry for ' + loc);
  return match[1];
}

function runStaticChecks() {
  const html = fs.readFileSync(PAGE_PATH, 'utf8');
  const content = JSON.parse(fs.readFileSync(CONTENT_PATH, 'utf8'));
  const sitemap = fs.readFileSync(SITEMAP_PATH, 'utf8');
  const sitemapNotIndexed = fs.readFileSync(SITEMAP_NOT_INDEXED_PATH, 'utf8');

  assert.equal(html.includes('advertising'), false, 'card picker HTML still mentions advertising');
  assert.equal(JSON.stringify(content).includes('advertising'), false, 'content JSON still mentions advertising');
  assert.equal(html.includes(FAQ_PRIVACY), true);
  assert.equal(content.faq.find((item) => item.question === 'Are my draws saved?').answer, FAQ_PRIVACY);

  const visible = visibleFaqs(html);
  const faqLd = extractJsonLd(html).find((block) => block['@type'] === 'FAQPage');
  assert.ok(faqLd, 'FAQPage JSON-LD missing');
  const schemaFaqs = faqLd.mainEntity.map((item) => ({
    question: item.name,
    answer: item.acceptedAnswer.text
  }));
  const contentFaqs = content.faq.map((item) => ({ question: item.question, answer: item.answer }));
  assert.deepEqual(visible, schemaFaqs);
  assert.deepEqual(visible, contentFaqs);
  assert.equal(visible.find((item) => item.question === 'Are my draws saved?').answer, FAQ_PRIVACY);

  const blocks = extractJsonLd(html);
  const webPage = blocks.find((block) => block['@type'] === 'WebPage');
  const article = blocks.find((block) => block['@type'] === 'Article');
  assert.equal(webPage.datePublished, DATE_PUBLISHED);
  assert.equal(article.datePublished, DATE_PUBLISHED);
  assert.equal(webPage.dateModified, DATE_MODIFIED);
  assert.equal(article.dateModified, DATE_MODIFIED);
  assert.match(html, /<time datetime="2026-12-29">Updated Dec 29, 2026<\/time>/);
  assert.equal(sitemapLastmod(sitemap, 'https://letsrandomize.org/tools/random-card-picker/'), DATE_MODIFIED);
  assert.equal(sha256(SITEMAP_NOT_INDEXED_PATH), SITEMAP_NOT_INDEXED_SHA256);
  assert.equal(sitemapLastmod(sitemapNotIndexed, 'https://letsrandomize.org/tools/random-card-picker/'), '2026-03-04');

  assert.match(html, new RegExp('<title>' + TITLE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '</title>'));
  assert.match(html, new RegExp('<meta content="' + DESCRIPTION.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '" name="description"/>'));
  assert.match(html, /<h1>Random Card Picker<\/h1>/);
  const h2s = [...html.matchAll(/<h2(?:\s[^>]*)?>([\s\S]*?)<\/h2>/g)].map((match) => match[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
  assert.deepEqual(h2s, EXPECTED_H2);

  const firstH2 = html.search(/<h2[\s>]/);
  const firstH3 = html.search(/<h3[\s>]/);
  assert.ok(firstH2 !== -1 && firstH3 !== -1 && firstH3 > firstH2, 'orphan h3 appears before the first h2');
  assert.equal(/<h3>\s*Recent Results/.test(html), false);
  assert.match(html, /<section class="history-panel" id="history-panel" aria-labelledby="recent-results-title">/);
  assert.match(html, /<p class="history-title" id="recent-results-title">Recent Results<\/p>/);
  assert.match(html, /<button class="clear-btn" id="clear-history-btn" type="button">Clear<\/button>/);
  assert.match(html, /<table class="decision-tool-table">/);
  assert.match(html, /<th scope="col">Percent<\/th>/);

  for (const [rel, expected] of Object.entries(SHARED_HASHES)) {
    assert.equal(sha256(path.join(ROOT, rel)), expected, rel + ' was modified');
  }
  assert.equal(sha256(path.join(ROOT, 'public/pro-preview-sandbox/app/index.html')), FROZEN_SANDBOX_SHA256);
  console.log('PASS static FAQ, dates, sitemap, headings, and frozen shared files');
}

async function collectPageErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  return errors;
}

async function runBrowserChecks() {
  const { server, base } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const desktop = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await desktop.newPage();
    const errors = await collectPageErrors(page);
    await page.goto(base + PAGE_URL, { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });

    const outline = await page.evaluate(() => [...document.querySelectorAll('h1,h2,h3')].map((node) => [node.tagName, node.textContent.replace(/\s+/g, ' ').trim()]));
    assert.equal(outline[0][0], 'H1');
    assert.equal(outline[0][1], H1);
    assert.equal(outline[1][0], 'H2');
    assert.equal(outline.some((item) => item[0] === 'H3' && /Recent Results/.test(item[1])), false);
    assert.equal(await page.locator('#history-panel h1, #history-panel h2, #history-panel h3').count(), 0);
    assert.equal(await page.locator('#clear-history-btn').innerText(), 'Clear');
    assert.equal(await page.locator('#recent-results-title').innerText(), 'Recent Results');

    await checkButtonStates(page, '#generate-btn', 'Generate desktop');
    await checkButtonStates(page, '#clear-history-btn', 'Clear desktop');
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });

    assert.equal(await page.locator('#deck-status').innerText(), '52 cards remaining in this deck.');
    await page.click('#generate-btn');
    await page.waitForSelector('#result-display:not([style*="display:none"]) .playing-card');
    assert.equal(await page.locator('.playing-card').count(), 1);
    assert.equal(await page.locator('#deck-status').innerText(), '51 cards remaining in this deck.');
    assert.equal(await page.locator('.history-item').count(), 1);
    await assertContrast(page, '#generate-btn', 'Generate after draw');
    await assertContrast(page, '#clear-history-btn', 'Clear after draw');

    await page.check('#include-jokers');
    assert.equal(await page.locator('#deck-status').innerText(), '54 cards remaining in this deck.');
    await page.click('#generate-btn');
    await page.waitForFunction(() => document.querySelectorAll('.playing-card').length === 1);
    assert.equal(await page.locator('#deck-status').innerText(), '53 cards remaining in this deck.');

    await page.click('#reset-deck');
    assert.equal(await page.locator('#deck-status').innerText(), '54 cards remaining in this deck.');
    await page.uncheck('#include-jokers');
    assert.equal(await page.locator('#deck-status').innerText(), '52 cards remaining in this deck.');

    await page.fill('#result-count', '5');
    await page.click('#generate-btn');
    await page.waitForFunction(() => document.querySelectorAll('.playing-card').length === 5);
    const names = await page.locator('.playing-card').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')));
    assert.equal(new Set(names).size, 5);
    assert.equal(await page.locator('#deck-status').innerText(), '47 cards remaining in this deck.');

    await page.click('#clear-history-btn');
    await page.waitForFunction(() => document.querySelector('.history-empty'));
    assert.equal(await page.locator('.history-item').count(), 0);
    assert.match(await page.locator('.history-list').innerText(), /No history yet/);
    await assertContrast(page, '#clear-history-btn', 'Clear after clearing history');

    await page.click('#generate-btn');
    await page.waitForSelector('.history-item');
    await page.click('#clear-history-btn');
    await page.waitForFunction(() => document.querySelector('.history-empty'));

    assert.equal(errors.length, 0, 'desktop console/page errors: ' + errors.join(' | '));
    await desktop.close();
    console.log('PASS desktop contrast, headings, draw, jokers, reset, history, and clear');

    for (const width of [360, 320]) {
      const mobile = await browser.newContext({
        viewport: { width, height: 740 },
        isMobile: true,
        hasTouch: true
      });
      const mobilePage = await mobile.newPage();
      const mobileErrors = await collectPageErrors(mobilePage);
      await mobilePage.goto(base + PAGE_URL, { waitUntil: 'networkidle' });
      await checkButtonStates(mobilePage, '#generate-btn', 'Generate ' + width);
      await checkButtonStates(mobilePage, '#clear-history-btn', 'Clear ' + width);
      await mobilePage.evaluate(() => localStorage.clear());
      await mobilePage.reload({ waitUntil: 'networkidle' });

      await mobilePage.click('#generate-btn');
      await mobilePage.waitForSelector('.playing-card');
      await assertContrast(mobilePage, '#generate-btn', 'Generate ' + width + ' after draw');
      await mobilePage.locator('#clear-history-btn').tap();
      await mobilePage.waitForFunction(() => document.querySelector('.history-empty'));
      await assertContrast(mobilePage, '#clear-history-btn', 'Clear ' + width + ' after tap');

      const layout = await mobilePage.evaluate((percents) => {
        const table = document.querySelector('table.decision-tool-table');
        const wrap = document.querySelector('.decision-tool-table-wrap');
        const percentHeader = [...table.querySelectorAll('th')].some((node) => node.textContent.trim() === 'Percent');
        const cells = [...table.querySelectorAll('tbody tr')].map((row) => {
          const percent = row.querySelector('td:last-child');
          const rect = percent.getBoundingClientRect();
          const style = getComputedStyle(percent);
          return {
            text: percent.textContent.replace(/\s+/g, ' ').trim(),
            left: rect.left,
            right: rect.right,
            width: rect.width,
            height: rect.height,
            fontSize: parseFloat(style.fontSize),
            display: style.display,
            visibility: style.visibility
          };
        });
        return {
          tag: table.tagName,
          percentHeader,
          wrapOverflowX: getComputedStyle(wrap).overflowX,
          pageScrollWidth: document.documentElement.scrollWidth,
          pageClientWidth: document.documentElement.clientWidth,
          bodyScrollWidth: document.body.scrollWidth,
          cells,
          expected: percents
        };
      }, EXPECTED_PERCENTS);

      assert.equal(layout.tag, 'TABLE');
      assert.equal(layout.percentHeader, true);
      assert.ok(layout.pageScrollWidth <= layout.pageClientWidth, width + 'px page overflow ' + layout.pageScrollWidth + '>' + layout.pageClientWidth);
      assert.ok(layout.bodyScrollWidth <= width, width + 'px body overflow');
      assert.equal(layout.cells.length, EXPECTED_PERCENTS.length);
      for (const [index, cell] of layout.cells.entries()) {
        assert.match(cell.text, new RegExp(EXPECTED_PERCENTS[index].replace('%', '\\%')));
        assert.ok(cell.width > 0 && cell.height > 0, width + 'px Percent cell collapsed');
        assert.ok(cell.left >= 0 && cell.right <= width + 0.5, width + 'px Percent clipped: ' + JSON.stringify(cell));
        assert.ok(cell.fontSize >= 14, width + 'px Percent font too small: ' + cell.fontSize);
        assert.notEqual(cell.visibility, 'hidden');
        assert.notEqual(cell.display, 'none');
      }

      await mobilePage.locator('table.decision-tool-table').scrollIntoViewIfNeeded();
      assert.equal(mobileErrors.length, 0, width + 'px console/page errors: ' + mobileErrors.join(' | '));
      await mobile.close();
      console.log('PASS mobile ' + width + 'px contrast, Percent visibility, and zero page overflow');
    }
  } finally {
    await browser.close();
    server.close();
  }
}

runStaticChecks();
await runBrowserChecks();
console.log('random-card-picker-a1 passed');
