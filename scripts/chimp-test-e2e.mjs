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

async function waitAnswering(page, timeout = 10000) {
  await page.waitForFunction(() => {
    const result = document.getElementById('result-screen');
    if (result && result.style.display === 'block') return true;
    const hidden = document.querySelectorAll('.chimp-cell.hidden').length;
    const wrong = document.querySelectorAll('.chimp-cell.wrong').length;
    const showing = document.querySelectorAll('.chimp-cell.showing').length;
    return hidden > 0 && wrong === 0 && showing === 0;
  }, null, { timeout });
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
  await waitAnswering(page);
  if (await resultVisible(page)) return;
  const beforeStrikes = await page.locator('#strikes-display').textContent();
  await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.chimp-cell.hidden')];
    const wrong = cells.find((c) => String(c.dataset.num) !== '1') || cells[cells.length - 1];
    if (!wrong) throw new Error('no wrong cell, hidden=' + cells.length);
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
  }
}

async function clickInOrder(page) {
  await waitAnswering(page);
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

function attachHooks(context, { fast = false, record = false } = {}) {
  return context.addInitScript(({ fast, record }) => {
    window.__fast = fast;
    window.__chimpTimeouts = [];
    const origSet = window.setTimeout;
    const origClear = window.clearTimeout;
    window.setTimeout = function (fn, delay) {
      if (typeof fn !== 'function') return origSet.apply(this, arguments);
      const requested = typeof delay === 'number' ? delay : 0;
      const ms = window.__fast ? Math.min(requested, 8) : requested;
      if (!record) return origSet(fn, ms);
      const rec = { fn: fn, delay: requested, cleared: false, fired: false };
      window.__chimpTimeouts.push(rec);
      rec.id = origSet(function () {
        rec.fired = true;
        fn();
      }, ms);
      return rec.id;
    };
    window.clearTimeout = function (id) {
      if (record) {
        window.__chimpTimeouts.forEach((rec) => {
          if (rec.id === id) rec.cleared = true;
        });
      }
      return origClear(id);
    };
  }, { fast, record });
}

function attachFastTimers(context) {
  return attachHooks(context, { fast: true });
}

async function gameSnapshot(page) {
  return page.evaluate(() => {
    const hidden = [...document.querySelectorAll('.chimp-cell.hidden')].map((c) => c.dataset.num);
    const showing = [...document.querySelectorAll('.chimp-cell.showing')].map((c) => c.textContent);
    const history = [...document.querySelectorAll('#history-list .h-entry')].map((e) => e.textContent);
    return {
      level: document.getElementById('level-display').textContent,
      strikes: document.getElementById('strikes-display').textContent,
      hidden: hidden.join(','),
      showing: showing.join(','),
      found: document.querySelectorAll('.chimp-cell.found').length,
      cellCount: document.querySelectorAll('.chimp-cell').length,
      result: document.getElementById('result-screen').style.display,
      game: document.getElementById('game-screen').style.display,
      history: history.join('|'),
      stored: localStorage.getItem('chimp_history'),
      answering: hidden.length > 0 && showing.length === 0 && document.getElementById('result-screen').style.display !== 'block'
    };
  });
}

async function assertNumbersWaitForVisibility(page) {
  const result = await page.evaluate(async () => {
    const allVisible = () => {
      const cells = [...document.querySelectorAll('#chimp-grid .chimp-cell')];
      if (cells.length !== 64) return false;
      const header = document.querySelector('.site-header');
      const topMin = header ? header.getBoundingClientRect().bottom : 0;
      return cells.every((cell) => {
        const r = cell.getBoundingClientRect();
        return r.width >= 8 && r.height >= 8 && r.top >= topMin - 1 && r.bottom <= window.innerHeight + 1 && r.left >= -1 && r.right <= window.innerWidth + 1;
      });
    };
    let showedBeforeVisible = false;
    let sawBlank = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 8000) {
      const showing = document.querySelectorAll('.chimp-cell.showing').length;
      const cells = document.querySelectorAll('#chimp-grid .chimp-cell').length;
      const visible = allVisible();
      if (cells === 64 && showing === 0) sawBlank = true;
      if (showing > 0 && !visible) showedBeforeVisible = true;
      if (showing > 0 && visible) return { showedBeforeVisible, sawBlank, showing };
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    return {
      showedBeforeVisible,
      sawBlank,
      showing: document.querySelectorAll('.chimp-cell.showing').length,
      timeout: true
    };
  });
  assert.equal(result.timeout, undefined, 'timed out waiting for visible numbers');
  assert.equal(result.showedBeforeVisible, false, 'numbers were visible before the board was fully in view');
  assert.equal(result.sawBlank, true, 'expected a blank 64-cell board before numbers');
  assert.ok(result.showing > 0);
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

await test('desktop: stale miss/restart callbacks cannot rewrite a new game', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await attachHooks(context, { fast: true, record: true });
  const page = await context.newPage();
  await page.goto(url);
  await page.locator('#start-btn').click();
  await waitHidden(page);
  await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.chimp-cell.hidden')];
    const wrong = cells.filter((c) => String(c.dataset.num) !== '1');
    wrong[0].click();
    wrong[1].click();
    if (wrong[2]) wrong[2].click();
  });
  assert.equal((await page.locator('#strikes-display').textContent()).trim(), '1 / 3');
  await page.evaluate(() => {
    window.__staleFns = window.__chimpTimeouts.map((rec) => rec.fn);
  });
  await page.waitForFunction(() => {
    const strikes = document.getElementById('strikes-display').textContent.trim();
    const hidden = document.querySelectorAll('.chimp-cell.hidden').length;
    const wrong = document.querySelectorAll('.chimp-cell.wrong').length;
    return strikes === '1 / 3' && hidden > 0 && wrong === 0;
  }, null, { timeout: 10000 });
  for (let i = 0; i < 2; i++) await clickWrong(page);
  await waitResult(page);
  await page.locator('#retry-btn').click();
  await waitHidden(page);
  const before = await gameSnapshot(page);
  assert.equal(before.level.trim(), '4');
  assert.equal(before.strikes.trim(), '0 / 3');
  assert.equal(before.answering, true);
  const invoked = await page.evaluate(() => {
    const fns = window.__staleFns || [];
    let ran = 0;
    fns.forEach((fn) => {
      try { fn(); ran++; } catch (e) {}
    });
    return { ran, stored: fns.length };
  });
  assert.ok(invoked.stored > 0, 'expected captured callbacks from the old miss/restart');
  assert.equal(invoked.ran, invoked.stored);
  const after = await gameSnapshot(page);
  assert.deepEqual(after, before);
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

await test('desktop: numbers wait for a visible board, then 1500 ms display', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto(url);
  const visibility = assertNumbersWaitForVisibility(page);
  await page.locator('#start-btn').click();
  await visibility;
  const t0 = Date.now();
  await waitHidden(page);
  const elapsed = Date.now() - t0;
  assert.ok(elapsed >= 1350, 'level 4 viewing time stolen: ' + elapsed);
  assert.ok(elapsed <= 1900, 'level 4 hide too slow: ' + elapsed);
  const snap = await boardSnapshot(page);
  assert.equal(snap.colCount, 8);
  assert.equal(snap.cellCount, 64);
  await context.close();
});

await test('desktop: display time reaches the 400 ms minimum', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await attachHooks(context, { fast: true });
  const page = await context.newPage();
  await page.goto(url);
  await page.locator('#start-btn').click();
  for (let level = 4; level <= 14; level++) {
    await clickInOrder(page);
  }
  await page.evaluate(() => { window.__fast = false; });
  await waitShowing(page);
  const t0 = Date.now();
  await waitHidden(page);
  const elapsed = Date.now() - t0;
  assert.ok(elapsed >= 320, '400 ms minimum stolen: ' + elapsed);
  assert.ok(elapsed <= 700, '400 ms minimum too slow: ' + elapsed);
  const level = (await page.locator('#level-display').textContent()).trim();
  assert.equal(level, '15');
  await context.close();
});

await test('tiny viewport: numbers stay hidden and answering is locked', async () => {
  const context = await browser.newContext({ viewport: { width: 200, height: 160 } });
  const page = await context.newPage();
  await page.goto(url);
  await page.locator('#start-btn').click();
  await page.waitForFunction(() => document.querySelectorAll('#chimp-grid .chimp-cell').length === 64, null, { timeout: 5000 });
  await page.waitForTimeout(500);
  const state = await page.evaluate(() => {
    document.querySelectorAll('.chimp-cell').forEach((cell) => cell.click());
    return {
      showing: document.querySelectorAll('.chimp-cell.showing').length,
      hidden: document.querySelectorAll('.chimp-cell.hidden').length,
      cells: document.querySelectorAll('.chimp-cell').length,
      strikes: document.getElementById('strikes-display').textContent
    };
  });
  assert.equal(state.cells, 64);
  assert.equal(state.showing, 0);
  assert.equal(state.hidden, 0);
  assert.equal(state.strikes.trim(), '0 / 3');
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
    const visibility = assertNumbersWaitForVisibility(page);
    await page.locator('#start-btn').click();
    await visibility;
    const snap = await boardSnapshot(page);
    assert.equal(snap.colCount, 8, phone.name + ' columns');
    assert.equal(snap.cellCount, 64, phone.name + ' cells');
    const hidden = snap.cells.filter((c) => !c.inView);
    assert.equal(hidden.length, 0, phone.name + ' offscreen cells: ' + hidden.length);
    const tooSmall = snap.cells.filter((c) => c.w < 28 || c.h < 28);
    assert.equal(tooSmall.length, 0, phone.name + ' cells too small for touch');
    if (phone.name === '320x568') {
      const t0 = Date.now();
      await waitHidden(page);
      const elapsed = Date.now() - t0;
      assert.ok(elapsed >= 1350, phone.name + ' viewing time stolen: ' + elapsed);
      assert.ok(elapsed <= 1900, phone.name + ' hide too slow: ' + elapsed);
    } else {
      await waitHidden(page);
    }
    if (phone.name === '390x844') {
      await page.locator('.chimp-cell.hidden[data-num="1"]').tap();
      const found = await page.evaluate(() => document.querySelectorAll('.chimp-cell.found').length);
      assert.equal(found, 1, 'mobile tap on 1 should count as a normal answer');
      const box = await page.locator('.chimp-cell.hidden[data-num="2"]').boundingBox();
      assert.ok(box, 'number 2 should still be tappable');
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      const found2 = await page.evaluate(() => document.querySelectorAll('.chimp-cell.found').length);
      assert.equal(found2, 2, 'coordinate touch on 2 should count as a normal answer');
    } else {
      await page.locator('.chimp-cell.hidden[data-num="1"]').tap();
      const found = await page.evaluate(() => document.querySelectorAll('.chimp-cell.found').length);
      assert.equal(found, 1, phone.name + ' tap on 1 should count as a normal answer');
    }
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
