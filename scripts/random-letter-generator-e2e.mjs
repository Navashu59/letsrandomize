#!/usr/bin/env node
/**
 * Focused product-contract checks for /tools/random-letter-generator/.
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
const CANONICAL = 'https://letsrandomize.org/tools/random-letter-generator/';
const PAGE = '/tools/random-letter-generator/';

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

function lettersFrom(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean);
}

async function historyCount(page) {
  return page.evaluate(() => {
    const key = 'lr_history_' + window.location.pathname.replace(/\//g, '_');
    try { return (JSON.parse(localStorage.getItem(key)) || []).length; } catch { return 0; }
  });
}

async function toolUsedCount(page) {
  return page.evaluate(() => {
    const layer = window.dataLayer || [];
    let count = 0;
    for (const entry of layer) {
      const arr = Array.from(entry);
      if (arr[0] === 'event' && arr[1] === 'tool_used') count += 1;
    }
    return count;
  });
}

async function generate(page) {
  await page.locator('#generate-btn').click();
}

async function resultLetters(page) {
  return lettersFrom(await page.locator('#result-content').innerText());
}

async function resetToolState(page) {
  await page.evaluate(() => {
    localStorage.clear();
    window.dataLayer = [];
    document.getElementById('result-display').style.display = 'none';
    document.getElementById('result-content').textContent = '';
    document.getElementById('letter-notice').hidden = true;
    document.getElementById('letter-notice').textContent = '';
  });
}

const { server, base } = await startServer();
const browser = await chromium.launch({ headless: true });

try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    permissions: ['clipboard-read', 'clipboard-write']
  });
  const page = await context.newPage();
  await page.goto(base + PAGE, { waitUntil: 'networkidle' });

  const notice = page.locator('#letter-notice');
  assert.equal(await notice.getAttribute('aria-live'), 'polite');
  assert.equal(await notice.getAttribute('role'), 'status');
  assert.equal(await page.isChecked('#letter-no-repeats'), false);

  await page.evaluate(() => {
    RandomEngine.randomInt = function (min) { return min; };
  });
  await page.fill('#letter-count', '5');
  await generate(page);
  assert.deepEqual(await resultLetters(page), ['A', 'A', 'A', 'A', 'A']);
  await page.evaluate(() => {
    delete RandomEngine.randomInt;
  });
  await page.reload({ waitUntil: 'networkidle' });

  await page.check('#letter-no-repeats');
  await page.fill('#letter-count', '26');
  await generate(page);
  let letters = await resultLetters(page);
  assert.equal(letters.length, 26);
  assert.equal(new Set(letters).size, 26);
  const firstBatch = letters.join(' ');
  await generate(page);
  letters = await resultLetters(page);
  assert.equal(letters.length, 26);
  assert.equal(new Set(letters).size, 26);
  assert.equal(typeof firstBatch, 'string');

  await page.selectOption('#letter-case', 'mixed');
  await generate(page);
  letters = await resultLetters(page);
  assert.equal(letters.length, 26);
  assert.equal(new Set(letters.map((ch) => ch.toUpperCase())).size, 26);

  const pools = [
    { filter: 'all', allowed: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', count: '12' },
    { filter: 'vowels', allowed: 'AEIOU', count: '5' },
    { filter: 'consonants', allowed: 'BCDFGHJKLMNPQRSTVWXYZ', count: '12' }
  ];
  await page.uncheck('#letter-no-repeats');
  await page.selectOption('#letter-case', 'upper');
  for (const pool of pools) {
    await page.selectOption('#letter-filter', pool.filter);
    await page.fill('#letter-count', pool.count);
    await generate(page);
    letters = await resultLetters(page);
    assert.equal(letters.length, Number(pool.count));
    assert.ok(letters.every((ch) => pool.allowed.includes(ch)));
  }

  await page.check('#letter-no-repeats');
  await page.selectOption('#letter-filter', 'vowels');
  await page.fill('#letter-count', '10');
  await generate(page);
  letters = await resultLetters(page);
  assert.equal(letters.length, 5);
  assert.equal(new Set(letters).size, 5);
  assert.equal(await page.inputValue('#letter-count'), '10');
  assert.match(await notice.innerText(), /requested 10 unique vowels/i);
  assert.match(await notice.innerText(), /only 5 exist/i);

  await page.selectOption('#letter-filter', 'consonants');
  await page.fill('#letter-count', '30');
  await generate(page);
  letters = await resultLetters(page);
  assert.equal(letters.length, 21);
  assert.equal(await page.inputValue('#letter-count'), '30');
  assert.match(await notice.innerText(), /requested 30 unique consonants/i);

  await page.selectOption('#letter-filter', 'all');
  await page.fill('#letter-count', '50');
  await generate(page);
  letters = await resultLetters(page);
  assert.equal(letters.length, 26);
  assert.equal(await page.inputValue('#letter-count'), '50');
  assert.match(await notice.innerText(), /requested 50 unique letters/i);

  await page.uncheck('#letter-no-repeats');
  for (const value of ['0', '-3']) {
    await page.fill('#letter-count', value);
    await generate(page);
    assert.equal((await resultLetters(page)).length, 1);
    assert.equal(await page.inputValue('#letter-count'), '1');
    assert.match(await notice.innerText(), /below 1/i);
  }
  for (const value of ['51', '1e2']) {
    await page.fill('#letter-count', value);
    await generate(page);
    assert.equal((await resultLetters(page)).length, 50);
    assert.equal(await page.inputValue('#letter-count'), '50');
    assert.match(await notice.innerText(), /above 50/i);
  }

  for (const value of ['', 'abc', '2.7']) {
    await resetToolState(page);
    await page.fill('#letter-count', value);
    const beforeHist = await historyCount(page);
    const beforeUsed = await toolUsedCount(page);
    await generate(page);
    assert.equal(await page.locator('#result-display').evaluate((el) => el.style.display !== 'none' && getComputedStyle(el).display !== 'none'), false);
    assert.equal((await page.locator('#result-content').innerText()).trim(), '');
    assert.equal(await historyCount(page), beforeHist);
    assert.equal(await toolUsedCount(page), beforeUsed);
    assert.match(await notice.innerText(), /whole number from 1 to 50/i);
  }

  await page.selectOption('#letter-filter', 'vowels');
  await page.selectOption('#letter-case', 'lower');
  await page.fill('#letter-count', '3');
  await generate(page);
  const generated = await page.locator('#result-content').innerText();
  await page.selectOption('#letter-filter', 'consonants');
  await page.selectOption('#letter-case', 'upper');
  await page.fill('#letter-count', '8');
  await page.check('#letter-no-repeats');
  await page.locator('[data-copy-target="result-content"]').click();
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), generated);
  assert.equal(await page.locator('.history-item span').first().innerText(), generated);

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
  assert.equal(nativeShare[0].text, 'Random letters: ' + generated);
  assert.equal(nativeShare[0].url, CANONICAL);
  assert.equal((await page.evaluate(() => window.__clipboardWrites)).length, 0);

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(150);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), ['Random letters: ' + generated + ' — ' + CANONICAL]);

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    navigator.share = async () => {
      const err = new Error('cancel');
      err.name = 'AbortError';
      throw err;
    };
  });
  const toastsBeforeAbort = await page.locator('.toast').allTextContents();
  await page.locator('#share-btn').click();
  await page.waitForTimeout(150);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), []);
  const abortToasts = await page.locator('.toast').allTextContents();
  assert.equal(abortToasts.filter((text) => /Copied|Shared/i.test(text)).length, toastsBeforeAbort.filter((text) => /Copied|Shared/i.test(text)).length);

  await page.evaluate(() => {
    window.__clipboardWrites = [];
    navigator.share = async () => { throw new Error('share failed'); };
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(150);
  assert.deepEqual(await page.evaluate(() => window.__clipboardWrites), ['Random letters: ' + generated + ' — ' + CANONICAL]);

  await page.evaluate(() => {
    window.__execCopies = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    navigator.clipboard.writeText = async () => { throw new Error('denied'); };
    const origExec = document.execCommand.bind(document);
    document.execCommand = (command, ...args) => {
      if (command === 'copy') {
        const active = document.activeElement;
        window.__execCopies.push(active && 'value' in active ? active.value : '');
        return true;
      }
      return origExec(command, ...args);
    };
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(150);
  assert.deepEqual(await page.evaluate(() => window.__execCopies), ['Random letters: ' + generated + ' — ' + CANONICAL]);
  assert.match((await page.locator('.toast').allTextContents()).join('\n'), /Copied the result and page link/);

  await page.evaluate(() => {
    window.__execCopies = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    document.execCommand = (command) => {
      if (command === 'copy') {
        const active = document.activeElement;
        window.__execCopies.push(active && 'value' in active ? active.value : '');
        return true;
      }
      return false;
    };
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(150);
  assert.deepEqual(await page.evaluate(() => window.__execCopies), ['Random letters: ' + generated + ' — ' + CANONICAL]);

  await page.evaluate(() => {
    document.body.querySelectorAll('.toast').forEach((el) => el.remove());
    document.execCommand = () => false;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => { throw new Error('denied'); } }
    });
  });
  await page.locator('#share-btn').click();
  await page.waitForTimeout(150);
  const failToasts = await page.locator('.toast').allTextContents();
  assert.ok(failToasts.some((text) => /Could not copy the result and page link/.test(text)));
  assert.equal(failToasts.some((text) => /Copied the result and page link/.test(text)), false);

  await context.close();
  console.log('Random letter generator regression tests passed.');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
