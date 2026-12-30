#!/usr/bin/env node
/**
 * Product, copy/share, anti-repeat, FAQ, accessibility, SEO, and dual-viewport
 * checks for /tools/random-quote-generator/.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { canonicalQuoteSetSha256 } from './random-quote-generator-data-check.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PAGE = '/tools/random-quote-generator/';
const CANONICAL = 'https://letsrandomize.org/tools/random-quote-generator/';
const TITLE = 'Random Quote Generator — Inspirational &amp; Funny Quotes';
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/data/random-quote-generator-quotes.json'), 'utf8'));
const LINCOLN = DATA.quotes.find((q) => q.quote_id === 'mot-08');
const THOREAU = DATA.quotes.find((q) => q.quote_id === 'mot-01');
const ROOSEVELT = DATA.quotes.find((q) => q.quote_id === 'mot-05');
const WILDE = DATA.quotes.find((q) => q.quote_id === 'fun-01');
const WOOSTER = DATA.quotes.find((q) => q.quote_id === 'fun-08');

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

function displayAuthor(quote) {
  return quote.speaker ? quote.author + ' (spoken by ' + quote.speaker + ')' : quote.author;
}

function formatCopyText(quote) {
  let line = '"' + quote.text + '" — ' + displayAuthor(quote);
  if (quote.work) line += ' (' + quote.work + ')';
  return line;
}

function formatAttribution(quote) {
  if (quote.speaker && quote.work) {
    return '— ' + quote.author + ', spoken by ' + quote.speaker + ' in ' + quote.work;
  }
  if (quote.work) return '— ' + quote.author + ', ' + quote.work;
  return '— ' + quote.author;
}

async function contrastRatio(page, selector) {
  return page.evaluate((sel) => {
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
    const el = document.querySelector(sel);
    const style = getComputedStyle(el);
    const fg = parse(style.color);
    let bg = parse(style.backgroundColor);
    if (!bg || style.backgroundColor === 'rgba(0, 0, 0, 0)' || style.backgroundColor === 'transparent') {
      bg = [255, 255, 255];
    }
    const L1 = lum(fg);
    const L2 = lum(bg);
    return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
  }, selector);
}

async function overflowPx(page) {
  return page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth);
}

function eventsFrom(layer) {
  return (layer || []).filter((e) => e && e[0] === 'event').map((e) => ({ name: e[1], params: e[2] || {} }));
}

async function readEvents(page) {
  return eventsFrom(await page.evaluate(() => (window.dataLayer || []).map((x) => Array.from(x))));
}

async function currentQuoteFromPage(page) {
  const text = (await page.locator('#quote-text').textContent()).replace(/^"|"$/g, '');
  return DATA.quotes.find((quote) => quote.text === text);
}

async function forceQuote(page, quoteId) {
  await page.evaluate((id) => {
    const quotes = JSON.parse(document.getElementById('random-quote-display-data').textContent);
    const quote = quotes.find((item) => item.quote_id === id);
    window.__forcedQuote = quote;
    if (!window.__randomPickPatched) {
      const original = RandomEngine.randomPick;
      RandomEngine.randomPick = function(pool) {
        if (window.__forcedQuote && pool.some((item) => item.quote_id === window.__forcedQuote.quote_id)) {
          return pool.find((item) => item.quote_id === window.__forcedQuote.quote_id);
        }
        return original.call(this, pool);
      };
      window.__randomPickPatched = true;
    }
  }, quoteId);
}

async function generateForced(page, quoteId) {
  await forceQuote(page, quoteId);
  const shown = await currentQuoteFromPage(page);
  if (shown && shown.quote_id === quoteId) {
    await page.evaluate(() => { window.__forcedQuote = null; });
    await page.locator('#generate-btn').click();
    await forceQuote(page, quoteId);
  }
  await page.locator('#generate-btn').click();
}

async function runViewport(browser, base, width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    permissions: ['clipboard-read', 'clipboard-write']
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  await page.goto(base + PAGE, { waitUntil: 'networkidle' });

  assert.equal(await page.title(), 'Random Quote Generator — Inspirational & Funny Quotes');
  assert.equal(await page.locator('h1').textContent(), 'Random Quote Generator');
  assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), CANONICAL);
  assert.equal(await page.locator('#quote-status').getAttribute('aria-live'), 'polite');
  assert.equal(await page.locator('#copy-btn').getAttribute('data-copy-target'), null);
  assert.equal(await page.locator('#result-display').isVisible(), false);

  const generateContrast = await contrastRatio(page, '#generate-btn');
  assert.ok(generateContrast >= 4.5, width + ' generate contrast ' + generateContrast);

  await page.locator('#generate-btn').click();
  await page.locator('#result-display').waitFor({ state: 'visible' });
  const first = await currentQuoteFromPage(page);
  assert.ok(first, width + ' generated quote missing from SSOT');
  assert.equal((await page.locator('#quote-author').textContent()).trim(), formatAttribution(first));
  if (first.speaker) {
    assert.match(await page.locator('#quote-author').textContent(), new RegExp(first.author.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.equal((await page.locator('#quote-author').textContent()).includes('— ' + first.speaker + ','), false);
  }

  const copyIdle = await contrastRatio(page, '#copy-btn');
  assert.ok(copyIdle >= 4.5, width + ' copy idle contrast ' + copyIdle);
  const shareIdle = await contrastRatio(page, '#share-btn');
  assert.ok(shareIdle >= 4.5, width + ' share idle contrast ' + shareIdle);
  await page.locator('#copy-btn').focus();
  const copyFocus = await contrastRatio(page, '#copy-btn');
  assert.ok(copyFocus >= 4.5, width + ' copy focus-visible contrast ' + copyFocus);
  await page.locator('#share-btn').focus();
  const shareFocus = await contrastRatio(page, '#share-btn');
  assert.ok(shareFocus >= 4.5, width + ' share focus-visible contrast ' + shareFocus);

  await page.locator('#copy-btn').hover();
  await page.waitForTimeout(50);
  const copyHoverBeforeCopy = await contrastRatio(page, '#copy-btn');
  assert.ok(copyHoverBeforeCopy >= 4.5, width + ' copy hover contrast ' + copyHoverBeforeCopy);
  await page.locator('#share-btn').hover();
  await page.waitForTimeout(50);
  const shareHoverBeforeCopy = await contrastRatio(page, '#share-btn');
  assert.ok(shareHoverBeforeCopy >= 4.5, width + ' share hover contrast ' + shareHoverBeforeCopy);

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    const orig = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = async (text) => {
      window.__clipboardWrites.push(String(text));
      return orig(text);
    };
  });
  await page.evaluate(() => { window.dataLayer = []; });
  await page.locator('#copy-btn').click();
  await page.waitForTimeout(80);
  const copied = await page.evaluate(() => window.__clipboardWrites.slice(-1)[0]);
  assert.equal(copied, formatCopyText(first));
  assert.equal(/\n|\t/.test(copied), false);
  const copyEvents = (await readEvents(page)).filter((e) => e.name === 'copy_result_clicked');
  assert.equal(copyEvents.length, 1, width + ' copy_result_clicked count ' + copyEvents.length);
  assert.equal(copyEvents[0].params.tool_name, 'random_quote_generator');
  assert.equal(copyEvents[0].params.copy_target, 'quote-result');

  await page.mouse.move(0, 0);
  await page.waitForTimeout(50);
  const copiedIdle = await contrastRatio(page, '#copy-btn');
  assert.ok(copiedIdle >= 4.5, width + ' copied contrast ' + copiedIdle);
  await page.locator('#copy-btn').hover();
  await page.waitForTimeout(250);
  const copyHover = await contrastRatio(page, '#copy-btn');
  assert.ok(copyHover >= 4.5, width + ' copy hover contrast ' + copyHover);
  const copiedContrast = await contrastRatio(page, '#copy-btn');
  assert.ok(copiedContrast >= 4.5, width + ' copied/hover contrast ' + copiedContrast);
  await page.locator('#copy-btn').focus();
  const copiedFocus = await contrastRatio(page, '#copy-btn');
  assert.ok(copiedFocus >= 4.5, width + ' copied focus-visible contrast ' + copiedFocus);
  await page.locator('#share-btn').hover();
  await page.waitForTimeout(250);
  const shareHover = await contrastRatio(page, '#share-btn');
  assert.ok(shareHover >= 4.5, width + ' share hover contrast ' + shareHover);

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(80);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), [formatCopyText(first) + '\n\n' + CANONICAL]);

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    window.__sharePayload = null;
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: async (payload) => {
        window.__sharePayload = payload;
        const err = new Error('cancel');
        err.name = 'AbortError';
        throw err;
      }
    });
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(80);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), []);
  const sharePayload = await page.evaluate(() => window.__sharePayload);
  assert.equal(sharePayload && sharePayload.url, CANONICAL);
  assert.equal(sharePayload.text, formatCopyText(first));

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: async () => { throw new Error('share failed'); }
    });
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(80);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), [formatCopyText(first) + '\n\n' + CANONICAL]);

  await page.evaluate(() => {
    window.dataLayer = [];
    navigator.clipboard.writeText = async () => {
      const err = new Error('denied');
      err.name = 'NotAllowedError';
      throw err;
    };
    document.execCommand = () => false;
  });
  await page.locator('#copy-btn').click();
  await page.waitForTimeout(80);
  assert.equal(await page.locator('#manual-copy-wrap').isVisible(), true);
  assert.equal(await page.inputValue('#manual-copy'), formatCopyText(first));
  assert.equal((await readEvents(page)).filter((e) => e.name === 'copy_result_clicked').length, 0);

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    navigator.clipboard.writeText = async () => {
      const err = new Error('denied');
      err.name = 'NotAllowedError';
      throw err;
    };
    document.execCommand = () => false;
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(80);
  assert.equal(await page.locator('#manual-copy-wrap').isVisible(), true);
  assert.equal(await page.inputValue('#manual-copy'), formatCopyText(first) + '\n\n' + CANONICAL);

  await page.evaluate(() => {
    window.__seen = [];
    const original = RandomEngine.randomPick;
    RandomEngine.randomPick = function(pool) {
      window.__lastPoolSize = pool.length;
      const picked = original.call(this, pool);
      window.__seen.push(picked.quote_id);
      return picked;
    };
  });
  await page.selectOption('#quote-category', 'motivational');
  const ids = [];
  for (let i = 0; i < 12; i += 1) {
    await page.locator('#generate-btn').click();
    const quote = await currentQuoteFromPage(page);
    ids.push(quote.quote_id);
    if (i > 0) assert.notEqual(ids[i], ids[i - 1], width + ' immediate repeat ' + ids[i]);
  }
  const lastBeforeClear = ids[ids.length - 1];
  await page.locator('#clear-history-btn').click();
  await page.locator('#generate-btn').click();
  const afterClear = await currentQuoteFromPage(page);
  assert.notEqual(afterClear.quote_id, lastBeforeClear, width + ' clear history reset anti-repeat');

  await page.selectOption('#quote-category', 'all');
  await page.locator('#generate-btn').click();
  const allFirst = await currentQuoteFromPage(page);
  await page.locator('#generate-btn').click();
  const allSecond = await currentQuoteFromPage(page);
  assert.notEqual(allSecond.quote_id, allFirst.quote_id, width + ' All category immediate repeat');

  await page.selectOption('#quote-category', 'motivational');
  await generateForced(page, 'mot-08');
  assert.equal((await page.locator('#quote-text').textContent()).includes(LINCOLN.text), true);
  const lincolnBox = await page.locator('#quote-text').evaluate((el) => ({
    overflowX: el.scrollWidth - el.clientWidth,
    overflowY: el.scrollHeight - el.clientHeight
  }));
  assert.ok(lincolnBox.overflowX <= 1, width + ' lincoln horizontal overflow ' + lincolnBox.overflowX);
  const historyText = await page.locator('.history-item span').first().textContent();
  assert.equal(historyText.includes(LINCOLN.text), true, width + ' history clipped Lincoln');
  const historyOverflow = await page.locator('.history-item span').first().evaluate((el) => el.scrollWidth - el.clientWidth);
  assert.ok(historyOverflow <= 1, width + ' history overflow ' + historyOverflow);

  await generateForced(page, 'mot-01');
  assert.equal((await page.locator('#quote-text').textContent()).includes(THOREAU.text), true);
  const thoreauOverflow = await page.locator('#quote-text').evaluate((el) => el.scrollWidth - el.clientWidth);
  assert.ok(thoreauOverflow <= 1, width + ' thoreau overflow ' + thoreauOverflow);

  await generateForced(page, 'mot-05');
  assert.equal((await page.locator('#quote-text').textContent()).includes(ROOSEVELT.text), true);
  const rooseveltOverflow = await page.locator('#quote-text').evaluate((el) => el.scrollWidth - el.clientWidth);
  assert.ok(rooseveltOverflow <= 1, width + ' roosevelt overflow ' + rooseveltOverflow);
  const rooseveltHistory = await page.locator('.history-item span').first().textContent();
  assert.equal(rooseveltHistory.includes(ROOSEVELT.text), true, width + ' history clipped Roosevelt');
  const rooseveltHistoryOverflow = await page.locator('.history-item span').first().evaluate((el) => el.scrollWidth - el.clientWidth);
  assert.ok(rooseveltHistoryOverflow <= 1, width + ' roosevelt history overflow ' + rooseveltHistoryOverflow);
  assert.ok(await overflowPx(page) <= 0, width + ' roosevelt page overflow ' + await overflowPx(page));

  await page.selectOption('#quote-category', 'funny');
  await generateForced(page, 'fun-01');
  const wildeAttr = (await page.locator('#quote-author').textContent()).trim();
  assert.equal(wildeAttr, formatAttribution(WILDE));
  assert.match(wildeAttr, /Oscar Wilde/);
  assert.match(wildeAttr, /Lord Darlington/);
  assert.match(wildeAttr, /Lady Windermere/);

  await generateForced(page, 'fun-08');
  const woosterAttr = (await page.locator('#quote-author').textContent()).trim();
  assert.equal(woosterAttr, formatAttribution(WOOSTER));
  assert.match(woosterAttr, /P\. G\. Wodehouse/);
  assert.match(woosterAttr, /Bertie Wooster/);
  assert.match(woosterAttr, /My Man Jeeves/);
  assert.equal(woosterAttr.includes('— Bertie Wooster,'), false);

  const firstFaq = page.locator('.faq-question').first();
  assert.equal(await firstFaq.getAttribute('aria-expanded'), 'false');
  assert.equal(await firstFaq.getAttribute('aria-controls'), 'faq-panel-1');
  await firstFaq.focus();
  await page.keyboard.press('Enter');
  assert.equal(await firstFaq.getAttribute('aria-expanded'), 'true');
  assert.ok(await page.locator('#faq-panel-1').evaluate((el) => el.style.maxHeight && el.style.maxHeight !== '0px'));
  await page.keyboard.press('Escape');
  assert.equal(await firstFaq.getAttribute('aria-expanded'), 'false');
  await firstFaq.click();
  assert.equal(await firstFaq.getAttribute('aria-expanded'), 'true');
  await firstFaq.click();
  assert.equal(await firstFaq.getAttribute('aria-expanded'), 'false');
  await firstFaq.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  const faqOutline = await firstFaq.evaluate((el) => {
    const style = getComputedStyle(el);
    return { width: style.outlineWidth, style: style.outlineStyle, focused: el === document.activeElement };
  });
  assert.equal(faqOutline.focused, true, width + ' FAQ focus');
  assert.notEqual(faqOutline.width, '0px', width + ' FAQ focus outline ' + JSON.stringify(faqOutline));
  const faqItemOverflow = await page.locator('.faq-item').first().evaluate((el) => getComputedStyle(el).overflow);
  assert.equal(faqItemOverflow, 'visible', width + ' FAQ item overflow ' + faqItemOverflow);

  for (const selector of ['#generate-btn', '#copy-btn', '#share-btn', '#clear-history-btn', '.faq-question', '.mobile-menu-btn']) {
    await page.locator(selector).first().focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(50);
    const outline = await page.locator(selector).first().evaluate((el) => getComputedStyle(el).outlineWidth);
    if (await page.locator(selector).first().evaluate((el) => el === document.activeElement)) {
      assert.notEqual(outline, '0px', width + ' ' + selector + ' focus outline ' + outline);
    }
  }

  if (width <= 768) {
    await page.locator('.mobile-menu-btn').focus();
    const menuOutline = await page.locator('.mobile-menu-btn').evaluate((el) => getComputedStyle(el).outlineWidth);
    await page.keyboard.press('Shift+Tab');
    await page.locator('.mobile-menu-btn').focus();
    const menuOutlineFocused = await page.locator('.mobile-menu-btn').evaluate((el) => {
      el.focus();
      return getComputedStyle(el).outlineWidth;
    });
    assert.notEqual(menuOutlineFocused, '0px', width + ' mobile menu focus ' + menuOutline + '/' + menuOutlineFocused);
  }

  assert.ok(await overflowPx(page) <= 0, width + ' page overflow ' + await overflowPx(page));
  assert.equal(pageErrors.length, 0, width + ' page errors ' + pageErrors.join('; '));
  await context.close();
}

async function main() {
  const html = fs.readFileSync(path.join(PUBLIC, 'tools/random-quote-generator/index.html'), 'utf8');
  assert.equal(html.includes(TITLE), true);
  assert.equal(html.includes('"@type":"Article"'), false);
  assert.equal(html.includes('50+'), false);
  assert.match(html, /"datePublished":"2026-02-15"/);
  assert.match(html, /"dateModified":"2026-12-30"/);
  assert.match(html, /<time datetime="2026-12-30">Updated Dec 30, 2026<\/time>/);
  const schema = JSON.parse((html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || [])[1]);
  assert.deepEqual(schema.map((node) => node['@type']), ['SoftwareApplication', 'BreadcrumbList', 'FAQPage']);
  const faqVisible = [...html.matchAll(/<div class="faq-answer-inner">([\s\S]*?)<\/div>/g)].map((m) => m[1]);
  const faqSchema = schema.find((node) => node['@type'] === 'FAQPage').mainEntity.map((q) => q.acceptedAnswer.text);
  assert.deepEqual(faqVisible, faqSchema);
  assert.match(DATA.contentQualityApproval.approved_quote_set_sha256, /^[0-9a-f]{64}$/);
  assert.equal(canonicalQuoteSetSha256(DATA.quotes), DATA.contentQualityApproval.approved_quote_set_sha256);

  const sitemap = fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8');
  assert.match(sitemap, /random-quote-generator\/<\/loc>\s*<lastmod>2026-12-30<\/lastmod>/);

  const { server, base } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewport(browser, base, 1440, 900);
    await runViewport(browser, base, 390, 844);
    console.log(JSON.stringify({ result: 'pass', quotes: 32, viewports: ['1440x900', '390x844'] }, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
