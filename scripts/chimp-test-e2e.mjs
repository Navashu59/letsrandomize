#!/usr/bin/env node
/**
 * Gameplay and layout contracts for /tools/chimp-test/.
 * Viewport checks are browser simulations, not physical phones.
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
const PAGE = '/tools/chimp-test/';
const BASE_SCORE_COPY = '3 is the base score when the starting level of 4 is not completed.';
const PHONES = [
  { name: '320x568', width: 320, height: 568 },
  { name: '375x667', width: 375, height: 667 },
  { name: '390x844', width: 390, height: 844 },
  { name: '430x932', width: 430, height: 932 }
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

async function waitHidden(page, timeout = 10000) {
  await page.waitForFunction(() => document.querySelectorAll('.chimp-cell.hidden').length > 0, null, { timeout });
}

async function waitShowing(page, timeout = 10000) {
  await page.waitForFunction(() => document.querySelectorAll('.chimp-cell.showing').length > 0, null, { timeout });
}

async function waitResult(page, timeout = 10000) {
  await page.waitForFunction(() => {
    const el = document.getElementById('result-screen');
    return el && el.style.display === 'block';
  }, null, { timeout });
}

async function resultVisible(page) {
  return page.evaluate(() => {
    const el = document.getElementById('result-screen');
    return !!(el && el.style.display === 'block');
  });
}

async function clickWrong(page) {
  await waitHidden(page);
  const beforeStrikes = await page.locator('#strikes-display').textContent();
  await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.chimp-cell.hidden')];
    const wrong = cells.find((c) => String(c.dataset.num) !== '1') || cells[cells.length - 1];
    if (!wrong) throw new Error('no wrong cell');
    wrong.click();
  });
  await page.waitForFunction((prev) => {
    const el = document.getElementById('result-screen');
    if (el && el.style.display === 'block') return true;
    return document.getElementById('strikes-display').textContent !== prev;
  }, beforeStrikes, { timeout: 10000 });
  if (await resultVisible(page)) return;
  const strikesNow = (await page.locator('#strikes-display').textContent()).trim();
  if (strikesNow.startsWith('3')) {
    await waitResult(page);
    return;
  }
  await waitShowing(page);
  await waitHidden(page);
}

async function clickInOrder(page) {
  await waitHidden(page);
  await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.chimp-cell.hidden')]
      .sort((a, b) => Number(a.dataset.num) - Number(b.dataset.num));
    for (const cell of cells) cell.click();
  });
}

async function boardSnapshot(page) {
  return page.evaluate(() => {
    const grid = document.getElementById('chimp-grid');
    const header = document.querySelector('.site-header');
    const topMin = header ? header.getBoundingClientRect().bottom : 0;
    const cols = getComputedStyle(grid).gridTemplateColumns.split(/\s+/).filter(Boolean);
    const cells = [...grid.querySelectorAll('.chimp-cell')];
    return {
      colCount: cols.length,
      cellCount: cells.length,
      cells: cells.map((cell) => {
        const r = cell.getBoundingClientRect();
        return {
          w: r.width,
          h: r.height,
          inView: r.top >= topMin - 1 && r.bottom <= window.innerHeight + 1 && r.left >= -1 && r.right <= window.innerWidth + 1
        };
      })
    };
  });
}

function attachFastTimers(context) {
  return context.addInitScript(() => {
    const orig = window.setTimeout;
    window.setTimeout = function (fn, delay) {
      const ms = typeof delay === 'number' ? delay : 0;
      return orig(fn, Math.min(ms, 8));
    };
  });
}

const { server, base } = await startServer();
const browser = await chromium.launch({ headless: true });
const url = base + PAGE;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log('ok  ' + name);
  } catch (err) {
    failed++;
    console.error('FAIL  ' + name);
    console.error(err && err.stack ? err.stack : err);
  }
}

await test('desktop: extra clicks after a miss add only one strike', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto(url);
  await page.locator('#start-btn').click();
  await waitHidden(page);
  const strikes = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.chimp-cell.hidden')];
    const wrong = cells.filter((c) => String(c.dataset.num) !== '1');
    wrong[0].click();
    wrong[1].click();
    if (wrong[2]) wrong[2].click();
    return document.getElementById('strikes-display').textContent;
  });
  assert.equal(strikes.trim(), '1 / 3');
  await context.close();
});

await test('desktop: three misses then Try Again is not rewritten by old timers', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await attachFastTimers(context);
  const page = await context.newPage();
  await page.goto(url);
  await page.locator('#start-btn').click();
  for (let i = 0; i < 3; i++) await clickWrong(page);
  await waitResult(page);
  await page.locator('#retry-btn').click();
  await waitShowing(page);
  await page.waitForTimeout(400);
  const state = await page.evaluate(() => ({
    resultHidden: document.getElementById('result-screen').style.display === 'none',
    gameVisible: document.getElementById('game-screen').style.display === 'block',
    level: document.getElementById('level-display').textContent,
    strikes: document.getElementById('strikes-display').textContent,
    cellCount: document.querySelectorAll('.chimp-cell').length
  }));
  assert.equal(state.resultHidden, true);
  assert.equal(state.gameVisible, true);
  assert.equal(state.level.trim(), '4');
  assert.equal(state.strikes.trim(), '0 / 3');
  assert.equal(state.cellCount, 64);
  await context.close();
});

await test('desktop: score 3 shows base-score sentence; later score 4 does not keep it', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await attachFastTimers(context);
  const page = await context.newPage();
  await page.goto(url);
  await page.locator('#start-btn').click();
  for (let i = 0; i < 3; i++) await clickWrong(page);
  await waitResult(page);
  const first = await page.evaluate(() => ({
    score: document.getElementById('final-score').textContent,
    note: document.getElementById('base-score-note').textContent,
    hidden: document.getElementById('base-score-note').hidden,
    rank: document.getElementById('final-rank').textContent
  }));
  assert.equal(first.score.trim(), '3');
  assert.equal(first.note.trim(), BASE_SCORE_COPY);
  assert.equal(first.hidden, false);
  assert.equal(first.rank.trim(), 'Keep Practicing');

  await page.locator('#retry-btn').click();
  await clickInOrder(page);
  for (let i = 0; i < 3; i++) await clickWrong(page);
  await waitResult(page);
  const second = await page.evaluate(() => ({
    score: document.getElementById('final-score').textContent,
    note: document.getElementById('base-score-note').textContent,
    hidden: document.getElementById('base-score-note').hidden,
    rank: document.getElementById('final-rank').textContent
  }));
  assert.equal(second.score.trim(), '4');
  assert.equal(second.note.trim(), '');
  assert.equal(second.hidden, true);
  assert.equal(second.rank.trim(), 'Level 4');
  await context.close();
});

await test('desktop: existing history keeps scores and uses new labels', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(() => {
    localStorage.setItem('chimp_history', JSON.stringify([
      { score: 12, date: '1/1/2026' },
      { score: 9, date: '1/1/2026' },
      { score: 7, date: '1/1/2026' },
      { score: 5, date: '1/1/2026' },
      { score: 4, date: '1/1/2026' },
      { score: 3, date: '1/1/2026' }
    ]));
  });
  const page = await context.newPage();
  await page.goto(url);
  const lines = await page.locator('#history-list .h-entry span:first-child').allTextContents();
  assert.deepEqual(lines.map((t) => t.replace(/\s+/g, ' ').trim()), [
    '12 numbers — Level 12+',
    '9 numbers — Level 9–11',
    '7 numbers — Level 7–8',
    '5 numbers — Level 5–6',
    '4 numbers — Level 4',
    '3 numbers — Keep Practicing'
  ]);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('chimp_history')));
  assert.deepEqual(stored.map((h) => h.score), [12, 9, 7, 5, 4, 3]);
  await context.close();
});

await test('desktop: completing level 64 ends as a completion with score 64', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await attachFastTimers(context);
  const page = await context.newPage();
  await page.goto(url);
  await page.locator('#start-btn').click();
  for (let level = 4; level <= 64; level++) {
    await clickInOrder(page);
  }
  await waitResult(page);
  const result = await page.evaluate(() => ({
    heading: document.querySelector('#result-screen h2').textContent,
    score: document.getElementById('final-score').textContent,
    rank: document.getElementById('final-rank').textContent,
    noteHidden: document.getElementById('base-score-note').hidden,
    gameHidden: document.getElementById('game-screen').style.display === 'none'
  }));
  assert.equal(result.heading.trim(), 'Game Over');
  assert.equal(result.score.trim(), '64');
  assert.equal(result.rank.trim(), 'Level 12+');
  assert.equal(result.noteHidden, true);
  assert.equal(result.gameHidden, true);
  await page.waitForTimeout(250);
  const still = await page.evaluate(() => ({
    score: document.getElementById('final-score').textContent,
    gameHidden: document.getElementById('game-screen').style.display === 'none',
    cellCount: document.querySelectorAll('#chimp-grid .chimp-cell').length
  }));
  assert.equal(still.score.trim(), '64');
  assert.equal(still.gameHidden, true);
  await context.close();
});

await test('desktop: display timer starts after the board is visible', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto(url);
  await page.locator('#start-btn').click();
  await waitShowing(page);
  await page.waitForFunction(() => {
    const cells = [...document.querySelectorAll('.chimp-cell.showing')];
    if (!cells.length) return false;
    const header = document.querySelector('.site-header');
    const topMin = header ? header.getBoundingClientRect().bottom : 0;
    return cells.every((c) => {
      const r = c.getBoundingClientRect();
      return r.top >= topMin - 1 && r.bottom <= window.innerHeight + 1;
    });
  });
  const t0 = Date.now();
  await waitHidden(page);
  const elapsed = Date.now() - t0;
  assert.ok(elapsed >= 1350, 'viewing time stolen: ' + elapsed);
  assert.ok(elapsed <= 1900, 'hide too slow: ' + elapsed);
  const snap = await boardSnapshot(page);
  assert.equal(snap.colCount, 8);
  assert.equal(snap.cellCount, 64);
  await context.close();
});

for (const phone of PHONES) {
  await test('viewport simulation ' + phone.name + ': 8×8 board visible and operable', async () => {
    const context = await browser.newContext({
      viewport: { width: phone.width, height: phone.height },
      isMobile: true,
      hasTouch: true
    });
    const page = await context.newPage();
    await page.goto(url);
    await page.locator('#start-btn').click();
    await waitShowing(page);
    await page.waitForFunction(() => {
      const grid = document.getElementById('chimp-grid');
      const header = document.querySelector('.site-header');
      if (!grid || grid.querySelectorAll('.chimp-cell.showing').length === 0) return false;
      const topMin = header ? header.getBoundingClientRect().bottom : 0;
      return [...grid.querySelectorAll('.chimp-cell')].every((cell) => {
        const r = cell.getBoundingClientRect();
        return r.width >= 8 && r.height >= 8 && r.top >= topMin - 1 && r.bottom <= window.innerHeight + 1 && r.left >= -1 && r.right <= window.innerWidth + 1;
      });
    }, null, { timeout: 8000 });
    const snap = await boardSnapshot(page);
    assert.equal(snap.colCount, 8, phone.name + ' columns');
    assert.equal(snap.cellCount, 64, phone.name + ' cells');
    const hidden = snap.cells.filter((c) => !c.inView);
    assert.equal(hidden.length, 0, phone.name + ' offscreen cells: ' + hidden.length);
    const tooSmall = snap.cells.filter((c) => c.w < 28 || c.h < 28);
    assert.equal(tooSmall.length, 0, phone.name + ' cells too small for touch');
    await waitHidden(page);
    const tap = await page.evaluate(() => {
      const cell = document.querySelector('.chimp-cell.hidden');
      if (!cell) return { ok: false };
      const r = cell.getBoundingClientRect();
      cell.click();
      return { ok: true, w: r.width, h: r.height, strikes: document.getElementById('strikes-display').textContent };
    });
    assert.equal(tap.ok, true);
    assert.ok(tap.w >= 28 && tap.h >= 28);
    assert.match(tap.strikes, /1 \/ 3|0 \/ 3/);
    await context.close();
  });
}

await browser.close();
server.close();

if (failed) {
  console.error(failed + ' chimp-test e2e check(s) failed');
  process.exit(1);
}
console.log('chimp-test e2e checks passed');
