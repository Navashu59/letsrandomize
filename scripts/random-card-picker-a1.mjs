#!/usr/bin/env node
/**
 * Track A1 regression for /tools/random-card-picker/:
 * FAQ 3-way consistency, Generate/Clear contrast, mobile probability table,
 * Recent Results semantics, dates/sitemap, and core draw/history behavior.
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
const PAGE_REL = 'public/tools/random-card-picker/index.html';
const PAGE_PATH = path.join(ROOT, PAGE_REL);
const CONTENT_PATH = path.join(PUBLIC, '_content/tools_random-card-picker.json');
const SITEMAP_PATH = path.join(PUBLIC, 'sitemap.xml');
const SITEMAP_NOT_INDEXED_PATH = path.join(PUBLIC, 'sitemap-not-indexed.xml');
const FROZEN_SANDBOX_PATH = path.join(PUBLIC, 'pro-preview-sandbox/app/index.html');
const PAGE_URL = '/tools/random-card-picker/';
const TITLE = 'Random Card Picker: Draw Random Playing Cards Online';
const DESCRIPTION = 'Draw 1 to 13 random playing cards from a 52-card deck, with optional jokers. Draw without replacement like a real deck, or return cards. Free, no signup.';
const H1 = 'Random Card Picker';
const FAQ_PRIVACY = 'Recent Results keeps up to 10 draws in this browser\'s localStorage, and each saved line is cut at 200 characters. Clear removes them. The deck itself is not stored, and Generate does not upload the card names. Hosting, analytics, and security providers may still receive technical request data.';
const OLD_PRIVACY = 'Hosting, analytics, advertising, and security providers may still receive technical request data.';
const DATE_PUBLISHED = '2026-02-28';
const DATE_MODIFIED = '2026-12-29';
const SITEMAP_NOT_INDEXED_SHA = 'e857cc792ffb5d17aa870ed35a6f957ffd8f2e9065fedcdaad4d4da366ddb1cf';
const FROZEN_SANDBOX_SHA = 'a0d40bbd76007d4525f98dcce1814cbb3cbfd8b94d4c469d4c78b87fbb9be4bc';
const PERCENTS = ['1.923%', '25%', '7.692%', '50%', '23.077%', '5.882%', '1.852%'];
const H2S = [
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

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.svg')) return 'image/svg+xml';
  if (filePath.endsWith('.json')) return 'application/json';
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

function extractJsonLd(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((match) => {
    const parsed = JSON.parse(match[1]);
    return Array.isArray(parsed) ? parsed : [parsed];
  });
}

function visibleFaq(html) {
  return [...html.matchAll(/<div class="faq-item"><button class="faq-question">([\s\S]*?)<span class="faq-icon">[\s\S]*?<div class="faq-answer-inner">([\s\S]*?)<\/div><\/div><\/div>/g)].map((match) => ({
    question: match[1].replace(/\s+/g, ' ').trim(),
    answer: match[2].replace(/\s+/g, ' ').trim()
  }));
}

function parseRgb(value) {
  const match = String(value).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/);
  if (!match) return null;
  return {
    r: Number(match[1]),
    g: Number(match[2]),
    b: Number(match[3]),
    a: match[4] === undefined ? 1 : Number(match[4])
  };
}

function channel(value) {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(rgb) {
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

function contrastRatio(fg, bg) {
  const lighter = Math.max(luminance(fg), luminance(bg));
  const darker = Math.min(luminance(fg), luminance(bg));
  return (lighter + 0.05) / (darker + 0.05);
}

function composite(fg, bg) {
  const alpha = fg.a;
  return {
    r: Math.round(fg.r * alpha + bg.r * (1 - alpha)),
    g: Math.round(fg.g * alpha + bg.g * (1 - alpha)),
    b: Math.round(fg.b * alpha + bg.b * (1 - alpha)),
    a: 1
  };
}

async function measureContrast(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return { missing: true, selector: sel };
    const cs = getComputedStyle(el);
    const backgrounds = [];
    let node = el;
    while (node && node.nodeType === 1) {
      backgrounds.push(getComputedStyle(node).backgroundColor);
      node = node.parentElement;
    }
    return {
      missing: false,
      selector: sel,
      color: cs.color,
      backgroundColor: cs.backgroundColor,
      opacity: cs.opacity,
      backgrounds,
      fontSize: cs.fontSize,
      disabled: !!el.disabled
    };
  }, selector).then((sample) => {
    if (sample.missing) return sample;
    let bg = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = sample.backgrounds.length - 1; i >= 0; i--) {
      const layer = parseRgb(sample.backgrounds[i]);
      if (!layer) continue;
      bg = layer.a < 1 ? composite(layer, bg) : layer;
    }
    const fgRaw = parseRgb(sample.color);
    const opacity = Number(sample.opacity);
    const fg = fgRaw ? { ...fgRaw, a: (fgRaw.a ?? 1) * (Number.isFinite(opacity) ? opacity : 1) } : null;
    const painted = fg ? (fg.a < 1 ? composite(fg, bg) : fg) : null;
    return {
      ...sample,
      ratio: painted ? contrastRatio(painted, bg) : 0,
      fg: painted,
      bg
    };
  });
}

async function assertButtonContrast(page, selector, stateName) {
  const sample = await measureContrast(page, selector);
  assert.equal(sample.missing, false, selector + ' missing in ' + stateName);
  assert.ok(sample.ratio >= 4.5, selector + ' ' + stateName + ' contrast ' + sample.ratio.toFixed(2) + ' < 4.5 (' + sample.color + ' on ' + sample.backgroundColor + ', opacity ' + sample.opacity + ')');
  return sample;
}

function runStaticChecks() {
  const html = fs.readFileSync(PAGE_PATH, 'utf8');
  const content = JSON.parse(fs.readFileSync(CONTENT_PATH, 'utf8'));
  const sitemap = fs.readFileSync(SITEMAP_PATH, 'utf8');
  const faqVisible = visibleFaq(html);
  const blocks = extractJsonLd(html);
  const faqLd = blocks.find((block) => block['@type'] === 'FAQPage');
  const webPage = blocks.find((block) => block['@type'] === 'WebPage');
  const article = blocks.find((block) => block['@type'] === 'Article');

  assert.equal(html.includes(OLD_PRIVACY), false, 'visible/JSON-LD HTML still mentions advertising providers');
  assert.equal(JSON.stringify(content).includes('advertising'), false, 'content JSON still mentions advertising');
  assert.equal(faqVisible.length, 7);
  assert.equal(faqLd.mainEntity.length, 7);
  assert.equal(content.faq.length, 7);

  for (let i = 0; i < 7; i++) {
    assert.equal(faqVisible[i].question, faqLd.mainEntity[i].name);
    assert.equal(faqVisible[i].answer, faqLd.mainEntity[i].acceptedAnswer.text);
    assert.equal(faqVisible[i].question, content.faq[i].question);
    assert.equal(faqVisible[i].answer, content.faq[i].answer);
  }
  assert.equal(faqVisible[5].answer, FAQ_PRIVACY);
  assert.equal(faqLd.mainEntity[5].acceptedAnswer.text, FAQ_PRIVACY);
  assert.equal(content.faq[5].answer, FAQ_PRIVACY);

  assert.match(html, new RegExp('<title>' + TITLE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '</title>'));
  assert.equal(html.includes('<meta content="' + DESCRIPTION + '" name="description"/>'), true);
  assert.match(html, /<h1>Random Card Picker<\/h1>/);
  for (const heading of H2S) {
    assert.equal(html.includes('<h2>' + heading + '</h2>') || html.includes('<h2 class="section-title">' + heading + '</h2>'), true, 'missing H2: ' + heading);
  }

  assert.equal(webPage.datePublished, DATE_PUBLISHED);
  assert.equal(article.datePublished, DATE_PUBLISHED);
  assert.equal(webPage.dateModified, DATE_MODIFIED);
  assert.equal(article.dateModified, DATE_MODIFIED);
  assert.match(html, /<time datetime="2026-12-29">Updated Dec 29, 2026<\/time>/);
  assert.match(sitemap, /<loc>https:\/\/letsrandomize.org\/tools\/random-card-picker\/<\/loc>\s*<lastmod>2026-12-29<\/lastmod>/);
  assert.equal(sha256(SITEMAP_NOT_INDEXED_PATH), SITEMAP_NOT_INDEXED_SHA);
  assert.equal(sha256(FROZEN_SANDBOX_PATH), FROZEN_SANDBOX_SHA);

  assert.equal(/<h3>\s*Recent Results/.test(html), false);
  assert.match(html, /<section class="history-panel" id="history-panel" aria-labelledby="recent-results-heading">/);
  assert.match(html, /<p class="history-heading" id="recent-results-heading">Recent Results<\/p>/);
  assert.match(html, /<button class="clear-btn" id="clear-history-btn" type="button">Clear<\/button>/);
  const firstH2 = html.indexOf('<h2>');
  const firstH3 = html.indexOf('<h3>');
  assert.ok(firstH2 !== -1 && firstH3 !== -1 && firstH3 > firstH2, 'orphan H3 appears before the first H2');
  console.log('PASS static FAQ, dates, sitemap, headings, and frozen files');
}

async function checkContrastStates(page, viewportName) {
  const generate = '#generate-btn';
  const clear = '#clear-history-btn';
  await page.locator(generate).scrollIntoViewIfNeeded();
  await assertButtonContrast(page, generate, viewportName + ' Generate default');
  await assertButtonContrast(page, clear, viewportName + ' Clear default');

  await page.hover(generate);
  await assertButtonContrast(page, generate, viewportName + ' Generate hover');
  await page.hover(clear);
  await assertButtonContrast(page, clear, viewportName + ' Clear hover');

  await page.focus(generate);
  await assertButtonContrast(page, generate, viewportName + ' Generate focus');
  await page.focus(clear);
  await assertButtonContrast(page, clear, viewportName + ' Clear focus');

  const genBox = await page.locator(generate).boundingBox();
  await page.mouse.move(genBox.x + genBox.width / 2, genBox.y + genBox.height / 2);
  await page.mouse.down();
  await assertButtonContrast(page, generate, viewportName + ' Generate active');
  await page.mouse.move(0, 0);
  await page.mouse.up();

  const clearBox = await page.locator(clear).boundingBox();
  await page.mouse.move(clearBox.x + clearBox.width / 2, clearBox.y + clearBox.height / 2);
  await page.mouse.down();
  await assertButtonContrast(page, clear, viewportName + ' Clear active');
  await page.mouse.move(0, 0);
  await page.mouse.up();

  await page.evaluate(() => {
    document.getElementById('generate-btn').disabled = true;
    document.getElementById('clear-history-btn').disabled = true;
  });
  await assertButtonContrast(page, generate, viewportName + ' Generate disabled');
  await assertButtonContrast(page, clear, viewportName + ' Clear disabled');
  await page.evaluate(() => {
    document.getElementById('generate-btn').disabled = false;
    document.getElementById('clear-history-btn').disabled = false;
  });
}

async function checkMobileTable(page, width) {
  await page.setViewportSize({ width, height: 800 });
  await page.locator('.decision-tool-table').scrollIntoViewIfNeeded();
  const report = await page.evaluate((percents) => {
    const table = document.querySelector('table.decision-tool-table');
    const percentCells = [...table.querySelectorAll('tbody td[data-label="Percent"]')];
    const overflow = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth;
    return {
      tag: table && table.tagName,
      percentHeader: table.querySelector('thead th:last-child')?.textContent.trim(),
      values: percentCells.map((cell) => cell.textContent.trim()),
      visible: percentCells.map((cell) => {
        const rect = cell.getBoundingClientRect();
        const cs = getComputedStyle(cell);
        return {
          text: cell.textContent.trim(),
          width: rect.width,
          height: rect.height,
          fontSize: parseFloat(cs.fontSize),
          display: cs.display,
          visibility: cs.visibility,
          inViewportX: rect.left >= -1 && rect.right <= window.innerWidth + 1
        };
      }),
      overflow
    };
  }, PERCENTS);

  assert.equal(report.tag, 'TABLE');
  assert.equal(report.percentHeader, 'Percent');
  assert.deepEqual(report.values, PERCENTS);
  assert.ok(report.overflow <= 1, width + 'px page overflow ' + report.overflow);
  for (const cell of report.visible) {
    assert.ok(cell.width > 0 && cell.height > 0, width + 'px Percent cell not rendered: ' + cell.text);
    assert.equal(cell.visibility, 'visible');
    assert.ok(cell.fontSize >= 14, width + 'px Percent font too small: ' + cell.fontSize);
    assert.equal(cell.inViewportX, true, width + 'px Percent clipped: ' + JSON.stringify(cell));
  }
}

async function runBrowserChecks(base) {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  try {
    const desktop = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await desktop.newPage();
    page.on('pageerror', (err) => errors.push(String(err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    await page.goto(base + PAGE_URL, { waitUntil: 'networkidle' });

    const outline = await page.evaluate(() => {
      const headings = [...document.querySelectorAll('h1,h2,h3')].map((el) => ({
        tag: el.tagName,
        text: el.textContent.replace(/\s+/g, ' ').trim()
      }));
      const firstH2 = headings.findIndex((item) => item.tag === 'H2');
      const orphanH3 = headings.slice(0, firstH2).filter((item) => item.tag === 'H3');
      const history = document.getElementById('history-panel');
      const title = document.getElementById('recent-results-heading');
      const clear = document.getElementById('clear-history-btn');
      return {
        title: document.title,
        description: document.querySelector('meta[name="description"]').content,
        h1: document.querySelector('h1').textContent.trim(),
        h2s: [...document.querySelectorAll('h2')].map((el) => el.textContent.trim()),
        orphanH3,
        historyTag: history && history.tagName,
        labelledBy: history && history.getAttribute('aria-labelledby'),
        titleText: title && title.textContent.trim(),
        titleTag: title && title.tagName,
        clearText: clear && clear.textContent.trim(),
        clearInHeading: !!(clear && clear.closest('h1,h2,h3,h4,h5,h6')),
        remaining: document.getElementById('deck-status')?.textContent || ''
      };
    });
    assert.equal(outline.title, TITLE);
    assert.equal(outline.description, DESCRIPTION);
    assert.equal(outline.h1, H1);
    assert.deepEqual(outline.h2s, H2S);
    assert.deepEqual(outline.orphanH3, []);
    assert.equal(outline.historyTag, 'SECTION');
    assert.equal(outline.labelledBy, 'recent-results-heading');
    assert.equal(outline.titleText, 'Recent Results');
    assert.equal(outline.titleTag, 'P');
    assert.equal(outline.clearText, 'Clear');
    assert.equal(outline.clearInHeading, false);
    assert.match(outline.remaining, /52 cards remaining/);

    await checkContrastStates(page, 'desktop');

    await page.click('#generate-btn');
    await page.waitForSelector('#result-display:not([style*="display:none"])');
    await page.waitForSelector('.playing-card');
    const afterDraw = await page.evaluate(() => ({
      cards: document.querySelectorAll('.playing-card').length,
      remaining: document.getElementById('deck-status').textContent,
      history: document.querySelectorAll('#history-panel .history-item').length,
      copy: document.getElementById('card-copy-text').textContent.trim()
    }));
    assert.equal(afterDraw.cards, 1);
    assert.match(afterDraw.remaining, /51 cards remaining/);
    assert.equal(afterDraw.history, 1);
    assert.ok(afterDraw.copy.length > 0);
    await checkContrastStates(page, 'desktop-after-generate');

    await page.click('#reset-deck');
    await page.waitForFunction(() => document.getElementById('deck-status').textContent.includes('52 cards remaining'));

    await page.check('#include-jokers');
    await page.waitForFunction(() => document.getElementById('deck-status').textContent.includes('54 cards remaining'));
    await page.click('#generate-btn');
    await page.waitForFunction(() => document.getElementById('deck-status').textContent.includes('53 cards remaining'));
    await page.uncheck('#include-jokers');
    await page.waitForFunction(() => document.getElementById('deck-status').textContent.includes('52 cards remaining'));

    await page.click('#clear-history-btn');
    await page.waitForFunction(() => document.querySelectorAll('#history-panel .history-item').length === 0);
    const emptyHistory = await page.locator('#history-panel .history-empty').textContent();
    assert.match(emptyHistory, /No history yet/);
    console.log('PASS desktop core draw, jokers, reset, history, and contrast');
    await desktop.close();

    for (const width of [360, 320]) {
      const mobile = await browser.newContext({
        viewport: { width, height: 800 },
        isMobile: true,
        hasTouch: true
      });
      const mobilePage = await mobile.newPage();
      mobilePage.on('pageerror', (err) => errors.push(width + ': ' + String(err)));
      mobilePage.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(width + ': ' + msg.text());
      });
      await mobilePage.goto(base + PAGE_URL, { waitUntil: 'networkidle' });
      await checkMobileTable(mobilePage, width);
      await checkContrastStates(mobilePage, width + 'px');
      await mobilePage.locator('#generate-btn').tap();
      await mobilePage.waitForSelector('.playing-card');
      await checkContrastStates(mobilePage, width + 'px-after-tap');
      await mobilePage.locator('#clear-history-btn').tap();
      await mobilePage.waitForFunction(() => document.querySelectorAll('#history-panel .history-item').length === 0);
      await assertButtonContrast(mobilePage, '#clear-history-btn', width + 'px Clear after tap');
      await assertButtonContrast(mobilePage, '#generate-btn', width + 'px Generate after tap');
      const overflow = await mobilePage.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth);
      assert.ok(overflow <= 1, width + 'px overflow after interaction ' + overflow);
      console.log('PASS ' + width + 'px table, contrast, tap, and overflow');
      await mobile.close();
    }

    assert.equal(errors.length, 0, errors.join(' | '));
  } finally {
    await browser.close();
  }
}

const { server, base } = await startServer();
try {
  runStaticChecks();
  await runBrowserChecks(base);
  console.log('random-card-picker-a1 passed');
} finally {
  server.close();
}
