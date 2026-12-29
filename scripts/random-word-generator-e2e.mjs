#!/usr/bin/env node
/**
 * Product, clipboard, share, history, integrity, and visual checks for
 * /tools/random-word-generator/.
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
const PAGE = '/tools/random-word-generator/';
const CANONICAL = 'https://letsrandomize.org/tools/random-word-generator/';
const TITLE = 'Random Word Generator – Pick Words by Type &amp; Length';
const DESCRIPTION = 'Generate up to 20 random English words with no repeats in each batch. Filter by word type and length, then copy your list. Free and ad-free.';
const NOTICE_PARTIAL = /Only (?:1 unique word matches your filters\. Showing 1|\d+ unique words match your filters\. Showing all \d+)\. Try a wider length range or "Any" word type\./;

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

async function resultWords(page) {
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
    let repeat = 0;
    for (const entry of layer) {
      const arr = Array.from(entry);
      if (arr[0] === 'event' && arr[1] === 'tool_used') toolUsed += 1;
      if (arr[0] === 'event' && arr[1] === 'repeat_tool_use') repeat += 1;
    }
    return { toolUsed, repeat };
  });
}

async function generate(page) {
  await page.locator('#generate-btn').click();
}

async function setFilters(page, { type, count, min, max }) {
  if (type) await page.selectOption('#word-type', type);
  if (count) await page.selectOption('#word-count', String(count));
  if (min !== undefined) await page.fill('#word-min-len', String(min));
  if (max !== undefined) await page.fill('#word-max-len', String(max));
}

async function snapshotWords(page) {
  return page.evaluate(() => JSON.stringify(RandomEngine.WORDS));
}

async function uniquePool(page, type, min, max) {
  return page.evaluate(({ type, min, max }) => {
    const nouns = RandomEngine.WORDS.nouns;
    const verbs = RandomEngine.WORDS.verbs;
    const adjectives = RandomEngine.WORDS.adjectives;
    const source = type === 'noun' ? nouns : type === 'verb' ? verbs : type === 'adjective' ? adjectives : nouns.concat(verbs, adjectives);
    const seen = new Set();
    const out = [];
    for (const word of source) {
      if (word.length < min || word.length > max || seen.has(word)) continue;
      seen.add(word);
      out.push(word);
    }
    return out;
  }, { type, min, max });
}

async function attachErrorCollectors(page) {
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  return errors;
}

async function checkContrast(page) {
  const colors = await page.evaluate(() => {
    const byline = document.querySelector('.tool-hero .eeat-byline');
    const author = document.querySelector('.tool-hero .eeat-byline .author');
    const time = document.querySelector('.tool-hero .eeat-byline time');
    const btn = document.getElementById('generate-btn');
    return {
      byline: getComputedStyle(byline).color,
      author: getComputedStyle(author).color,
      time: getComputedStyle(time).color,
      btnBg: getComputedStyle(btn).backgroundColor,
      btnFg: getComputedStyle(btn).color
    };
  });
  const heroStops = [[17, 24, 39], [30, 58, 95], [6, 78, 59]];
  for (const stop of heroStops) {
    assert.ok(contrastRatio(parseRgb(colors.byline), stop) >= 4.5, 'byline contrast ' + contrastRatio(parseRgb(colors.byline), stop));
    assert.ok(contrastRatio(parseRgb(colors.author), stop) >= 4.5, 'author contrast ' + contrastRatio(parseRgb(colors.author), stop));
    assert.ok(contrastRatio(parseRgb(colors.time), stop) >= 4.5, 'time contrast ' + contrastRatio(parseRgb(colors.time), stop));
  }
  const btnRatio = contrastRatio(parseRgb(colors.btnFg), parseRgb(colors.btnBg));
  assert.ok(btnRatio >= 4.5, 'generate button contrast ' + btnRatio);
}

const { server, base } = await startServer();
const browser = await chromium.launch({ headless: true });

try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    permissions: ['clipboard-read', 'clipboard-write']
  });
  const page = await context.newPage();
  const errors = await attachErrorCollectors(page);
  await page.goto(base + PAGE, { waitUntil: 'networkidle' });

  const html = fs.readFileSync(path.join(PUBLIC, 'tools/random-word-generator/index.html'), 'utf8');
  assert.equal((html.match(/<title>([\s\S]*?)<\/title>/) || [])[1], TITLE);
  assert.equal((html.match(/<meta name="description" content="([^"]*)"/) || [])[1], DESCRIPTION);
  assert.match(html, /<h1>Random Word Generator<\/h1>/);
  assert.match(html, /<h2>Further Reading<\/h2>/);
  assert.doesNotMatch(html, /<h3>Recent Results/);
  const pageScripts = [...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*application\/ld\+json)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join('\n');
  assert.equal(pageScripts.includes('Math.random'), false, 'page inline script does not call Math.random() directly');
  assert.match(html, /The generator uses the browser's Web Crypto API when available, with a Math\.random\(\) fallback for environments that do not support it\./);
  assert.match(html, /For a random character password, use our <a href="\/tools\/random-password-generator\/">Random Password Generator<\/a>\. For a passphrase, use a dedicated generator with a large word list\./);

  const wordsBefore = await snapshotWords(page);

  await setFilters(page, { type: 'any', count: 20, min: 1, max: 20 });
  await generate(page);
  let words = await resultWords(page);
  assert.equal(words.length, 20);
  assert.equal(new Set(words).size, 20);
  const anyPool = await uniquePool(page, 'any', 1, 20);
  assert.equal(anyPool.length, 365);
  assert.ok(words.every((word) => anyPool.includes(word)));
  assert.equal(anyPool.filter((word) => word === 'door').length, 1);
  for (const overlap of ['work', 'right', 'change', 'light', 'dance', 'love']) {
    assert.equal(anyPool.filter((word) => word === overlap).length, 1);
  }

  await setFilters(page, { type: 'noun', count: 20, min: 1, max: 20 });
  await generate(page);
  words = await resultWords(page);
  assert.equal(words.length, 20);
  assert.equal(new Set(words).size, 20);
  const nounPool = await uniquePool(page, 'noun', 1, 20);
  assert.equal(nounPool.length, 140);
  assert.ok(words.every((word) => nounPool.includes(word)));

  await setFilters(page, { type: 'verb', count: 10, min: 4, max: 6 });
  await generate(page);
  words = await resultWords(page);
  const verbPool = await uniquePool(page, 'verb', 4, 6);
  assert.equal(words.length, 10);
  assert.equal(new Set(words).size, 10);
  assert.ok(words.every((word) => verbPool.includes(word) && word.length >= 4 && word.length <= 6));

  await setFilters(page, { type: 'adjective', count: 5, min: 1, max: 20 });
  await generate(page);
  words = await resultWords(page);
  const adjPool = await uniquePool(page, 'adjective', 1, 20);
  assert.equal(adjPool.length, 98);
  assert.equal(words.length, 5);
  assert.ok(words.every((word) => adjPool.includes(word)));
  console.log('PASS type and length filters, cross-POS dedup, and single-batch no-repeat');

  await page.evaluate(() => {
    localStorage.clear();
    window.dataLayer = [];
  });
  await page.reload({ waitUntil: 'networkidle' });

  await setFilters(page, { type: 'any', count: 5, min: 1, max: 20 });
  await generate(page);
  const firstSuccess = await resultWords(page);
  assert.equal(firstSuccess.length, 5);

  await setFilters(page, { type: 'any', count: 3, min: 11, max: 11 });
  await generate(page);
  words = await resultWords(page);
  assert.deepEqual(words, ['information']);
  assert.match(await page.locator('#word-notice').innerText(), NOTICE_PARTIAL);
  assert.match(await page.locator('#word-notice').innerText(), /Only 1 unique word matches your filters\. Showing 1\./);

  await setFilters(page, { type: 'any', count: 5, min: 10, max: 11 });
  await generate(page);
  words = await resultWords(page);
  assert.equal(words.length, 3);
  assert.equal(new Set(words).size, 3);
  assert.ok(words.every((word) => ['government', 'information', 'understand'].includes(word)));
  assert.match(await page.locator('#word-notice').innerText(), /Only 3 unique words match your filters\. Showing all 3\./);

  const beforeZero = await resultWords(page);
  const histBeforeZero = await historyValues(page);
  const eventsBeforeZero = await eventCounts(page);
  await setFilters(page, { type: 'adjective', count: 5, min: 11, max: 11 });
  await generate(page);
  assert.deepEqual(await resultWords(page), beforeZero);
  assert.deepEqual(await historyValues(page), histBeforeZero);
  assert.deepEqual(await eventCounts(page), eventsBeforeZero);
  assert.match(await page.locator('#word-notice').innerText(), /No unique words match your filters/);
  console.log('PASS narrow-filter tiers for full, partial, and zero matches');

  const prior = await resultWords(page);
  const histPrior = await historyValues(page);
  const eventsPrior = await eventCounts(page);
  for (const bad of [
    { min: '3.5', max: '8' },
    { min: '0', max: '8' },
    { min: '1', max: '21' },
    { min: '8', max: '3' }
  ]) {
    await setFilters(page, { min: bad.min, max: bad.max });
    await generate(page);
    assert.deepEqual(await resultWords(page), prior);
    assert.deepEqual(await historyValues(page), histPrior);
    assert.deepEqual(await eventCounts(page), eventsPrior);
    assert.equal(await page.locator('#word-notice').evaluate((el) => el.classList.contains('is-error')), true);
    assert.ok((await page.locator('#word-notice').innerText()).length > 0);
  }

  await page.fill('#word-max-len', '20');
  await page.locator('#word-min-len').click({ clickCount: 3 });
  await page.keyboard.press('Backspace');
  await page.locator('#word-min-len').pressSequentially('5e');
  const badInputState = await page.locator('#word-min-len').evaluate((el) => ({
    value: el.value,
    badInput: el.validity.badInput
  }));
  assert.equal(badInputState.value, '');
  assert.equal(badInputState.badInput, true);
  const priorBadInput = await resultWords(page);
  const histBadInput = await historyValues(page);
  const eventsBadInput = await eventCounts(page);
  await generate(page);
  assert.deepEqual(await resultWords(page), priorBadInput);
  assert.deepEqual(await historyValues(page), histBadInput);
  assert.deepEqual(await eventCounts(page), eventsBadInput);
  assert.equal(await page.locator('#word-notice').evaluate((el) => el.classList.contains('is-error')), true);
  assert.match(await page.locator('#word-notice').innerText(), /whole number from 1 to 20/);
  console.log('PASS number-input badInput is rejected without replacing the prior result');

  await page.fill('#word-min-len', '');
  await page.fill('#word-max-len', '');
  await page.selectOption('#word-count', '5');
  await page.selectOption('#word-type', 'any');
  await generate(page);
  words = await resultWords(page);
  assert.equal(words.length, 5);
  assert.equal(await page.locator('#word-notice').evaluate((el) => el.hidden || el.textContent === ''), true);
  console.log('PASS invalid length inputs keep the prior result; empty uses defaults');

  await setFilters(page, { type: 'noun', count: 5, min: 4, max: 6 });
  await generate(page);
  const copiedSource = await resultWords(page);
  await setFilters(page, { type: 'verb', count: 10, min: 8, max: 11 });
  await page.locator('#copy-all-btn').click();
  await page.waitForTimeout(150);
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(copied, copiedSource.join('\n'));
  assert.equal(copied.includes('\n1'), false);
  assert.deepEqual(copied.split('\n'), copiedSource);
  console.log('PASS Copy All uses the last successful generation');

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
  assert.equal(nativeShare[0].text, copiedSource.join('\n'));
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
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), [copiedSource.join('\n') + '\n' + CANONICAL]);

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(150);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), [copiedSource.join('\n') + '\n' + CANONICAL]);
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

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  });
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
  assert.equal(await page.locator('#share-btn').evaluate((el) => el.classList.contains('copied')), false);

  await page.locator('#copy-all-btn').click();
  await waitForLabel('#copy-all-btn', 'Copied!');
  await page.locator('#share-btn').click();
  await waitForLabel('#share-btn', 'Copied!');
  await generate(page);
  assert.equal(await buttonLabel('#copy-all-btn'), 'Copy All');
  assert.equal(await buttonLabel('#share-btn'), 'Share');
  assert.equal(await page.locator('#copy-all-btn').evaluate((el) => el.classList.contains('copied')), false);
  assert.equal(await page.locator('#share-btn').evaluate((el) => el.classList.contains('copied')), false);
  console.log('PASS rapid Copy All and Share fallback restore default labels; generate resets copied state');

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
  assert.equal(await buttonLabel('#copy-all-btn'), 'Copy All');

  await page.evaluate(() => {
    window.__execCopyCalls = 0;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => { throw new Error('clipboard denied'); }
      }
    });
  });
  await page.locator('#copy-all-btn').click();
  await waitForLabel('#copy-all-btn', 'Copied!');
  assert.ok((await page.evaluate(() => window.__execCopyCalls)) >= 1);
  await page.waitForTimeout(1700);
  assert.equal(await buttonLabel('#copy-all-btn'), 'Copy All');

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
  console.log('PASS clipboard missing or writeText rejection falls back to execCommand; total copy failure does not show Copied!');

  await page.evaluate(() => {
    const original = RandomEngine.randomPick.bind(RandomEngine);
    RandomEngine.randomPick = function(arr) {
      return arr.slice().sort((a, b) => b.length - a.length || a.localeCompare(b))[0];
    };
    window.__restorePick = original;
  });
  await page.evaluate(() => localStorage.clear());
  await setFilters(page, { type: 'any', count: 20, min: 1, max: 20 });
  await generate(page);
  words = await resultWords(page);
  const longest = (await uniquePool(page, 'any', 1, 20)).slice().sort((a, b) => b.length - a.length || a.localeCompare(b)).slice(0, 20);
  assert.deepEqual(words, longest);
  const history = await historyValues(page);
  assert.equal(history[0], longest.join(', '));
  assert.ok(history[0].length >= 208, 'history length ' + history[0].length);
  assert.equal(history[0].includes('…') || history[0].length === 200, false);
  const currentResult = await resultWords(page);
  await page.locator('.history-panel .clear-btn').click();
  assert.deepEqual(await historyValues(page), []);
  assert.deepEqual(await resultWords(page), currentResult);
  await page.evaluate(() => { RandomEngine.randomPick = window.__restorePick; });
  console.log('PASS 20 longest words stay intact in history and Clear keeps the current result');

  assert.equal(await snapshotWords(page), wordsBefore);
  await checkContrast(page);
  assert.equal(errors.length, 0, errors.join(' | '));
  console.log('PASS integrity, contrast, and desktop console checks');
  await context.close();

  const mobile = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const mobilePage = await mobile.newPage();
  const mobileErrors = await attachErrorCollectors(mobilePage);
  await mobilePage.goto(base + PAGE, { waitUntil: 'networkidle' });
  await generate(mobilePage);
  assert.equal((await resultWords(mobilePage)).length, 5);
  await checkContrast(mobilePage);
  const overflow = await mobilePage.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) <= document.documentElement.clientWidth + 1);
  assert.equal(overflow, true);
  assert.equal(mobileErrors.length, 0, mobileErrors.join(' | '));
  console.log('PASS mobile 360x780 layout, contrast, and console checks');
  await mobile.close();

  console.log('random-word-generator-e2e passed');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
