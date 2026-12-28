#!/usr/bin/env node
/**
 * Core product contracts for /tools/coin-flip-simulator/.
 * Uses a deterministic crypto.getRandomValues stub so batch counts,
 * streaks, copy, reset, and in-flight flip races stay exact.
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
const PAGE = '/tools/coin-flip-simulator/';
const FLIP_MS = 600;
const MAJORITY_NOTE = 'The coin shows the side that came up more often in this batch (Heads on a tie).';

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

function headsTails(bits) {
  const heads = bits.filter((bit) => bit === 0).length;
  return { heads, tails: bits.length - heads, total: bits.length };
}

function batchLine(count, heads, tails) {
  return count + ' Coins Flipped: ' + heads + ' Heads (' + ((heads / count) * 100).toFixed(1) + '%), ' + tails + ' Tails (' + ((tails / count) * 100).toFixed(1) + '%)';
}

function historyLine(count, heads, tails) {
  return 'Flipped ' + count + ': ' + heads + ' Heads / ' + tails + ' Tails';
}

async function setBits(page, bits) {
  await page.evaluate((next) => {
    window.__coinBits = next.slice();
    window.__coinBitIndex = 0;
  }, bits);
}

async function snapshot(page) {
  return page.evaluate(() => {
    const history = [...document.querySelectorAll('#history-panel .history-item span')].map((el) => el.textContent);
    const copyBtn = document.querySelector('[data-copy-target="result-content"]');
    return {
      result: document.getElementById('result-content').textContent,
      resultVisible: document.getElementById('result-display').style.display !== 'none',
      coin: document.getElementById('coin-display').textContent,
      flipping: document.getElementById('coin-display').classList.contains('flipping'),
      caption: document.getElementById('multi-results').textContent,
      captionVisible: document.getElementById('multi-results').style.display !== 'none',
      total: document.getElementById('stat-total').textContent,
      heads: document.getElementById('stat-heads').textContent,
      tails: document.getElementById('stat-tails').textContent,
      headsPct: document.getElementById('stat-heads-pct').textContent,
      tailsPct: document.getElementById('stat-tails-pct').textContent,
      streak: document.getElementById('stat-streak').textContent,
      history,
      flipDisabled: document.getElementById('flip-btn').disabled,
      ariaBusy: document.getElementById('flip-btn').getAttribute('aria-busy'),
      copyLabel: copyBtn ? copyBtn.textContent : '',
      copyCopied: copyBtn ? copyBtn.classList.contains('copied') : false,
      copies: (window.__copyCalls || []).slice()
    };
  });
}

async function waitForIdleFlip(page) {
  await page.waitForFunction(() => {
    const btn = document.getElementById('flip-btn');
    return btn && !btn.disabled && document.getElementById('result-display').style.display !== 'none';
  }, null, { timeout: 5000 });
}

async function flip(page, count, bits) {
  await setBits(page, bits);
  await page.selectOption('#flip-count', String(count));
  await page.click('#flip-btn');
  await waitForIdleFlip(page);
}

const { server, base } = await startServer();
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  permissions: ['clipboard-read', 'clipboard-write']
});

await context.addInitScript(() => {
  window.__coinBits = [];
  window.__coinBitIndex = 0;
  window.__copyCalls = [];
  const original = crypto.getRandomValues.bind(crypto);
  crypto.getRandomValues = function (arr) {
    if (!window.__coinBits.length) return original(arr);
    for (let i = 0; i < arr.length; i++) {
      const bit = window.__coinBits[window.__coinBitIndex] ?? 0;
      window.__coinBitIndex += 1;
      arr[i] = bit;
    }
    return arr;
  };
  const clipboard = navigator.clipboard || {};
  if (!navigator.clipboard) navigator.clipboard = clipboard;
  const origWrite = clipboard.writeText ? clipboard.writeText.bind(clipboard) : null;
  clipboard.writeText = (text) => {
    window.__copyCalls.push(String(text));
    return origWrite ? origWrite(text) : Promise.resolve();
  };
});

const page = await context.newPage();
const errors = [];
page.on('pageerror', (err) => errors.push(String(err)));
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});

try {
  await page.goto(base + PAGE, { waitUntil: 'networkidle' });

  // 1. Single-batch count and percentage calculation
  const batchA = [0, 0, 0, 0, 1, 1, 1, 1, 1, 1];
  const a = headsTails(batchA);
  await flip(page, 10, batchA);
  let state = await snapshot(page);
  assert.equal(state.result, batchLine(10, a.heads, a.tails));
  assert.equal(state.heads, String(a.heads));
  assert.equal(state.tails, String(a.tails));
  assert.equal(state.total, '10');
  assert.equal(state.headsPct, '40.0');
  assert.equal(state.tailsPct, '60.0');
  assert.equal(state.caption, MAJORITY_NOTE);
  assert.equal(state.captionVisible, true);
  console.log('PASS single-batch counts and percentages');

  // 6. Copy matches the current batch line
  await page.click('[data-copy-target="result-content"]');
  await page.waitForFunction(() => (window.__copyCalls || []).length > 0);
  state = await snapshot(page);
  assert.equal(state.copies.at(-1), batchLine(10, a.heads, a.tails));
  console.log('PASS copy matches current batch');

  // 2 + 3. Cumulative stats and multi-batch history
  const batchB = [0, 0, 1, 1, 1, 1, 1, 1, 1, 1];
  const b = headsTails(batchB);
  await flip(page, 10, batchB);
  state = await snapshot(page);
  assert.equal(state.result, batchLine(10, b.heads, b.tails));
  assert.equal(state.total, '20');
  assert.equal(state.heads, String(a.heads + b.heads));
  assert.equal(state.tails, String(a.tails + b.tails));
  assert.equal(state.headsPct, (((a.heads + b.heads) / 20) * 100).toFixed(1));
  assert.equal(state.tailsPct, (((a.tails + b.tails) / 20) * 100).toFixed(1));
  assert.deepEqual(state.history, [
    historyLine(10, b.heads, b.tails),
    historyLine(10, a.heads, a.tails)
  ]);
  console.log('PASS cumulative stats across batches');
  console.log('PASS multi-batch history recording');

  // 4. Cross-batch streak tracking
  await page.click('#reset-stats-btn');
  await flip(page, 1, [0]);
  state = await snapshot(page);
  assert.equal(state.result, 'Heads');
  assert.equal(state.streak, '1');
  await flip(page, 10, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  state = await snapshot(page);
  assert.equal(state.streak, '11');
  await flip(page, 1, [1]);
  state = await snapshot(page);
  assert.equal(state.result, 'Tails');
  assert.equal(state.streak, '1');
  await flip(page, 10, [1, 1, 1, 0, 0, 0, 0, 0, 0, 0]);
  state = await snapshot(page);
  // Last three of previous? After Tails single, then 3 Tails + 7 Heads: streak continues through the 3 Tails then resets on first Heads.
  assert.equal(state.streak, '7');
  console.log('PASS cross-batch streak tracking');

  // 5. Tie display/state handling
  await page.click('#reset-stats-btn');
  const tieBits = [0, 1, 0, 1, 0, 1, 0, 1, 0, 1];
  await flip(page, 10, tieBits);
  state = await snapshot(page);
  assert.equal(state.result, batchLine(10, 5, 5));
  assert.equal(state.coin, 'H');
  assert.equal(state.caption, MAJORITY_NOTE);
  assert.equal(state.history[0], historyLine(10, 5, 5));
  console.log('PASS tie shows Heads and full batch counts');

  // 7a. Normal Reset Stats preserves completed history
  const historyBeforeReset = (await snapshot(page)).history;
  assert.ok(historyBeforeReset.length > 0);
  await page.click('[data-copy-target="result-content"]');
  await page.waitForFunction(() => document.querySelector('[data-copy-target="result-content"]').classList.contains('copied'));
  await page.click('#reset-stats-btn');
  state = await snapshot(page);
  assert.equal(state.total, '0');
  assert.equal(state.heads, '0');
  assert.equal(state.tails, '0');
  assert.equal(state.streak, '0');
  assert.equal(state.resultVisible, false);
  assert.equal(state.result, '');
  assert.equal(state.coin, '?');
  assert.deepEqual(state.history, historyBeforeReset);
  assert.equal(state.copyLabel, 'Copy');
  assert.equal(state.copyCopied, false);
  assert.equal(state.flipDisabled, false);
  console.log('PASS normal Reset Stats clears stats, result, and Copy state while preserving history');

  // 7b. Reset during an active flip animation
  await setBits(page, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  await page.selectOption('#flip-count', '10');
  await page.click('#flip-btn');
  state = await snapshot(page);
  assert.equal(state.flipDisabled, true);
  assert.equal(state.ariaBusy, 'true');
  assert.equal(state.flipping, true);
  await page.click('#reset-stats-btn');
  await page.waitForTimeout(FLIP_MS + 250);
  state = await snapshot(page);
  assert.equal(state.total, '0');
  assert.equal(state.heads, '0');
  assert.equal(state.tails, '0');
  assert.equal(state.streak, '0');
  assert.equal(state.resultVisible, false);
  assert.equal(state.result, '');
  assert.equal(state.coin, '?');
  assert.equal(state.flipping, false);
  assert.deepEqual(state.history, historyBeforeReset);
  assert.equal(state.flipDisabled, false);
  console.log('PASS reset during active flip cancels the batch and preserves prior history');

  // Independent history Clear still empties completed results
  await page.click('.history-panel .clear-btn');
  state = await snapshot(page);
  assert.deepEqual(state.history, []);
  console.log('PASS history Clear button empties completed history');

  // Lightweight 100-coin batch verification
  const batch100 = Array.from({ length: 100 }, (_, i) => (i < 37 ? 0 : 1));
  const c = headsTails(batch100);
  await flip(page, 100, batch100);
  state = await snapshot(page);
  assert.equal(state.result, batchLine(100, c.heads, c.tails));
  assert.equal(state.total, '100');
  assert.equal(state.heads, '37');
  assert.equal(state.tails, '63');
  assert.equal(state.headsPct, '37.0');
  assert.equal(state.tailsPct, '63.0');
  assert.deepEqual(state.history, [historyLine(100, 37, 63)]);
  console.log('PASS 100-coin batch counts, percentages, and history');

  // 7c. Rapid repeated clicks during an active flip
  await page.click('#reset-stats-btn');
  await setBits(page, [0, 0, 0, 0, 1, 1, 1, 1, 1, 1]);
  await page.selectOption('#flip-count', '10');
  await page.evaluate(() => {
    const btn = document.getElementById('flip-btn');
    btn.click();
    btn.click();
    btn.click();
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  await waitForIdleFlip(page);
  await page.waitForTimeout(FLIP_MS + 250);
  state = await snapshot(page);
  assert.equal(state.total, '10');
  assert.equal(state.heads, '4');
  assert.equal(state.tails, '6');
  assert.equal(state.result, batchLine(10, 4, 6));
  assert.equal(state.history[0], historyLine(10, 4, 6));
  assert.equal(state.history.filter((line) => line === historyLine(10, 4, 6)).length, 1);
  console.log('PASS rapid repeated clicks apply only one batch');

  assert.equal(errors.length, 0, errors.join(' | '));
  console.log('coin-flip-simulator-e2e passed');
} finally {
  await context.close();
  await browser.close();
  server.close();
}
