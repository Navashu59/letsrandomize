#!/usr/bin/env node
/**
 * Regression tests for Spin the Wheel skip mode and My Lists save copy.
 * Serves public/ locally. Does not call production analytics.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, '..', 'public');
const { chromium } = await import('playwright');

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
    const filePath = path.join(PUBLIC, urlPath);
    if (!filePath.startsWith(PUBLIC) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType(filePath) });
    fs.createReadStream(filePath).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, base: 'http://127.0.0.1:' + server.address().port });
    });
  });
}

function linesOf(value) {
  return String(value).split('\n').map((line) => line.trim()).filter(Boolean);
}

const { server, base } = await startServer();
const chromePath = process.env.CHROME_PATH
  || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
const browser = await chromium.launch({
  headless: true,
  executablePath: chromePath
});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('pageerror', (err) => errors.push(String(err)));
page.on('console', (msg) => {
  if (msg.type() === 'error' && !/ERR_FAILED|net::ERR/.test(msg.text())) errors.push(msg.text());
});
await page.route('**/*', async (route) => {
  const url = route.request().url();
  if (/googletagmanager|google-analytics|googlesyndication|doubleclick|cloudflareinsights/.test(url)) {
    await route.abort();
    return;
  }
  await route.continue();
});

async function installHooks() {
  await page.evaluate(() => {
    window.__frames = [];
    window.__rafMode = 'fast';
    window.__rafClock = 1000;
    window.__rolls = [];
    window.requestAnimationFrame = function(cb) {
      if (window.__rafMode === 'hold') {
        window.__frames.push(cb);
        return 1;
      }
      queueMicrotask(function() {
        window.__rafClock += 10000;
        cb(window.__rafClock);
      });
      return 1;
    };
    const orig = window.RandomEngine.randomInt.bind(window.RandomEngine);
    window.RandomEngine.randomInt = function(min, max) {
      if (window.__rolls.length) {
        const value = window.__rolls.shift();
        return Math.max(min, Math.min(max, value));
      }
      return orig(min, max);
    };
    const origShuffle = window.RandomEngine.randomShuffle.bind(window.RandomEngine);
    window.RandomEngine.randomShuffle = function(arr) {
      if (window.__perm) {
        const perm = window.__perm;
        window.__perm = null;
        return perm.map(function(index) { return arr[index]; });
      }
      return origShuffle(arr);
    };
  });
}

async function queueRolls(rolls) {
  await page.evaluate((values) => { window.__rolls = values.slice(); }, rolls);
}

async function spinAndFinish() {
  await page.click('#spin-btn');
  await page.waitForFunction(() => document.getElementById('winner-display').style.display === 'block');
  await page.waitForTimeout(1600);
}

async function sampleSlice(angle) {
  return page.evaluate((theta) => {
    const c = document.getElementById('wheel-canvas');
    const ctx = c.getContext('2d');
    const cx = c.width / 2;
    const cy = c.height / 2;
    const radius = (cx - 8) * 0.55;
    const x = Math.round(cx + Math.cos(theta) * radius);
    const y = Math.round(cy + Math.sin(theta) * radius);
    const p = ctx.getImageData(x, y, 1, 1).data;
    const max = Math.max(p[0], p[1], p[2]);
    const min = Math.min(p[0], p[1], p[2]);
    return { spread: max - min, avg: (p[0] + p[1] + p[2]) / 3 };
  }, angle);
}

function assertMuted(sample, label) {
  assert.ok(sample.spread < 130, label + ' should be muted, got ' + JSON.stringify(sample));
}
function assertBright(sample, label) {
  assert.ok(sample.spread > 150, label + ' should stay bright, got ' + JSON.stringify(sample));
}

async function saveWithPrompt(response) {
  let settle;
  const dialogDone = new Promise((resolve, reject) => {
    settle = resolve;
    setTimeout(() => reject(new Error('save prompt did not appear')), 5000);
  });
  page.once('dialog', async (dialog) => {
    const message = dialog.message();
    if (response === null) await dialog.dismiss();
    else await dialog.accept(String(response));
    settle(message);
  });
  const clicked = page.click('.lr-lists-popover [data-act="save"]');
  const message = await dialogDone;
  await clicked;
  return message;
}

async function lists() {
  return page.evaluate(() => window.LRLists.store.getLists().map((list) => ({
    name: list.name,
    items: list.items.slice()
  })));
}

try {
  await page.goto(base + '/tools/spin-the-wheel/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.getElementById('wheel-canvas').width > 0);
  await installHooks();
  await page.locator('#sound-chk').uncheck();

  // Consecutive skips, then every name skipped, then restore.
  await page.fill('#wheel-entries', 'Test A\nTest B\nTest C');
  await page.locator('#skip-winner-chk').check();
  assert.equal(await page.locator('#remove-winner-chk').isChecked(), false);
  const winners = [];
  for (let i = 0; i < 3; i++) {
    await queueRolls([0]);
    await spinAndFinish();
    winners.push(await page.locator('#winner-name').textContent());
  }
  assert.deepEqual(winners, ['Test A', 'Test B', 'Test C']);
  assert.equal(linesOf(await page.inputValue('#wheel-entries')).join('|'), 'Test A|Test B|Test C');
  assert.match(await page.locator('#entry-count').textContent(), /3 skipped/);
  await page.click('#spin-btn');
  await page.waitForTimeout(50);
  const blockedToast = await page.locator('.toast').last().textContent();
  assert.match(blockedToast, /Every name is skipped/);
  assert.equal(await page.locator('#winner-name').textContent(), 'Test C');
  await page.click('#restore-skipped-btn');
  assert.doesNotMatch(await page.locator('#entry-count').textContent(), /skipped/);
  assert.equal(await page.locator('#restore-skipped-btn').isHidden(), true);
  await queueRolls([0]);
  await spinAndFinish();
  assert.equal(await page.locator('#winner-name').textContent(), 'Test A');
  assert.match(await page.locator('#entry-count').textContent(), /1 skipped/);

  // Idle mode switch still changes the next spin. Remove stays distinct from skip.
  await page.fill('#wheel-entries', 'Test A\nTest B\nTest C');
  await page.locator('#remove-winner-chk').check();
  assert.equal(await page.locator('#skip-winner-chk').isChecked(), false);
  await queueRolls([2]);
  await spinAndFinish();
  assert.equal(await page.locator('#winner-name').textContent(), 'Test C');
  assert.match(await page.locator('#winner-note').textContent(), /Removed from the wheel/);
  assert.equal(linesOf(await page.inputValue('#wheel-entries')).join('|'), 'Test A|Test B');

  // Duplicate names: skip the second Sam, not the first, and not every Sam.
  await page.locator('#skip-winner-chk').check();
  await page.fill('#wheel-entries', 'Sam\nSam\nJo');
  await queueRolls([1]);
  await spinAndFinish();
  assert.equal(await page.locator('#winner-name').textContent(), 'Sam');
  assert.match(await page.locator('#entry-count').textContent(), /1 skipped/);
  assert.equal(linesOf(await page.inputValue('#wheel-entries')).join('|'), 'Sam|Sam|Jo');
  const top = await sampleSlice(-Math.PI / 2);
  const previous = await sampleSlice(-Math.PI / 2 - (2 * Math.PI / 3));
  const next = await sampleSlice(-Math.PI / 2 + (2 * Math.PI / 3));
  assertMuted(top, 'winning second Sam');
  assertBright(previous, 'first Sam');
  assertBright(next, 'Jo');

  // Shuffle carries the skipped duplicate with that entry.
  // Permutation [1, 2, 0] moves the skipped second Sam into the first slot.
  await page.evaluate(() => { window.__perm = [1, 2, 0]; });
  await page.click('#shuffle-btn');
  await page.waitForTimeout(50);
  assert.equal(linesOf(await page.inputValue('#wheel-entries')).join('|'), 'Sam|Jo|Sam');
  const slice0 = await sampleSlice(Math.PI / 3);
  const slice1 = await sampleSlice(Math.PI);
  const slice2 = await sampleSlice(5 * Math.PI / 3);
  assertMuted(slice0, 'shuffled skipped Sam');
  assertBright(slice1, 'Jo after shuffle');
  assertBright(slice2, 'other Sam after shuffle');

  // Remove deletes the winning duplicate, leaving the other line with the same name.
  await page.locator('#remove-winner-chk').check();
  await page.fill('#wheel-entries', 'Sam\n\nSam\nJo');
  await queueRolls([1]);
  await spinAndFinish();
  assert.equal(await page.inputValue('#wheel-entries'), 'Sam\n\nJo');

  // During a spin, mode switches and list edits cannot change the decision.
  await page.fill('#wheel-entries', 'Test A\nTest B\nTest C');
  await page.locator('#skip-winner-chk').check();
  await page.evaluate(() => { window.__rafMode = 'hold'; window.__frames = []; window.__rolls = [1]; });
  await page.click('#spin-btn');
  const locked = await page.evaluate(() => ({
    readOnly: document.getElementById('wheel-entries').readOnly,
    skipDisabled: document.getElementById('skip-winner-chk').disabled,
    removeDisabled: document.getElementById('remove-winner-chk').disabled,
    addDisabled: document.getElementById('add-option-btn').disabled,
    dedupDisabled: document.getElementById('dedup-btn').disabled,
    clearDisabled: document.getElementById('clear-all-btn').disabled,
    shuffleDisabled: document.getElementById('shuffle-btn').disabled,
    restoreDisabled: document.getElementById('restore-skipped-btn').disabled,
    saveDisabled: document.querySelector('[data-lr-action="save"]').disabled,
    pickerDisabled: document.querySelector('[data-lr-action="picker"]').disabled,
    fullscreenDisabled: document.getElementById('fullscreen-btn').disabled
  }));
  assert.equal(locked.readOnly, true, 'textarea stays read-only during a spin');
  assert.equal(locked.skipDisabled && locked.removeDisabled, true, 'mode checkboxes lock during a spin');
  assert.equal(locked.addDisabled && locked.dedupDisabled && locked.clearDisabled && locked.shuffleDisabled, true, 'list toolbar locks during a spin');
  assert.equal(locked.restoreDisabled, true);
  assert.equal(locked.saveDisabled && locked.pickerDisabled, true, 'My Lists actions lock during a spin');
  assert.equal(locked.fullscreenDisabled, true);
  const tampered = await page.evaluate(() => {
    const box = document.getElementById('wheel-entries');
    const before = box.value;
    box.readOnly = false;
    box.value = 'Hacked\nNames';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    const remove = document.getElementById('remove-winner-chk');
    remove.disabled = false;
    remove.checked = true;
    remove.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('skip-winner-chk').checked = false;
    document.getElementById('skip-winner-chk').dispatchEvent(new Event('change', { bubbles: true }));
    return {
      value: box.value,
      same: box.value === before,
      remove: document.getElementById('remove-winner-chk').checked,
      skip: document.getElementById('skip-winner-chk').checked
    };
  });
  assert.equal(tampered.same, true, 'editing the list during a spin is reverted');
  assert.equal(tampered.remove, false);
  assert.equal(tampered.skip, true);
  await page.evaluate(() => {
    window.__rafMode = 'fast';
    window.__rafClock = 1000;
    const frames = window.__frames.splice(0);
    frames.forEach((cb) => cb(1000));
  });
  await page.waitForFunction(() => document.getElementById('wheel-entries').readOnly === false);
  await page.waitForTimeout(1600);
  assert.equal(linesOf(await page.inputValue('#wheel-entries')).join('|'), 'Test A|Test B|Test C');
  assert.match(await page.locator('#winner-note').textContent(), /skipped next time/);
  assert.equal(await page.locator('#winner-name').textContent(), 'Test B');
  assert.match(await page.locator('#entry-count').textContent(), /1 skipped/);
  const unlocked = await page.evaluate(() => ({
    add: document.getElementById('add-option-btn').disabled,
    save: document.querySelector('[data-lr-action="save"]').disabled
  }));
  assert.equal(unlocked.add, false);
  assert.equal(unlocked.save, false);

  // Fullscreen uses the same lock and the same captured result.
  await page.fill('#wheel-entries', 'Test A\nTest B\nTest C');
  await page.locator('#remove-winner-chk').check();
  await page.click('#fullscreen-btn');
  await page.waitForSelector('#fullscreen-overlay.active');
  await page.evaluate(() => { window.__rafMode = 'hold'; window.__frames = []; window.__rolls = [0]; });
  await page.click('#fs-spin-btn');
  const fsLocked = await page.evaluate(() => ({
    fsDisabled: document.getElementById('fs-spin-btn').disabled,
    readOnly: document.getElementById('wheel-entries').readOnly,
    shuffleDisabled: document.getElementById('shuffle-btn').disabled,
    removeDisabled: document.getElementById('remove-winner-chk').disabled,
    overlay: document.getElementById('fullscreen-overlay').classList.contains('active')
  }));
  assert.equal(fsLocked.overlay, true);
  assert.equal(fsLocked.fsDisabled, true);
  assert.equal(fsLocked.readOnly && fsLocked.shuffleDisabled && fsLocked.removeDisabled, true);
  await page.evaluate(() => {
    const skip = document.getElementById('skip-winner-chk');
    skip.disabled = false;
    skip.checked = true;
    skip.dispatchEvent(new Event('change', { bubbles: true }));
    window.__rafMode = 'fast';
    window.__rafClock = 1000;
    window.__frames.splice(0).forEach((cb) => cb(1000));
  });
  await page.waitForFunction(() => document.getElementById('fs-winner').textContent === 'Test A');
  await page.waitForTimeout(1600);
  assert.equal(linesOf(await page.inputValue('#wheel-entries')).join('|'), 'Test B|Test C');
  assert.match(await page.locator('#winner-note').textContent(), /Removed from the wheel/);
  await page.click('#fullscreen-close-btn');
  assert.equal(await page.locator('#fullscreen-overlay').evaluate((el) => el.classList.contains('active')), false);

  // My Lists: save changes, save as new, same name, and cancel.
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-lr-action="save"]');
  await installHooks();
  await page.fill('#wheel-entries', 'Ann\nBea');
  await page.click('[data-lr-action="save"]');
  await page.fill('.lr-lists-popover input', 'Roster');
  await page.click('.lr-lists-popover [data-act="save"]');
  await page.waitForSelector('.lr-lists-source-bar');
  let stored = await lists();
  assert.equal(stored.length, 1);
  assert.deepEqual(stored[0].items, ['Ann', 'Bea']);

  await page.fill('#wheel-entries', 'Ann\nBea\nCy');
  await page.click('[data-src="save-changes"]');
  await page.waitForTimeout(100);
  stored = await lists();
  assert.equal(stored.length, 1);
  assert.equal(stored[0].name, 'Roster');
  assert.deepEqual(stored[0].items, ['Ann', 'Bea', 'Cy']);

  await page.fill('#wheel-entries', 'Ann\nBea\nCy\nDee');
  await page.click('[data-lr-action="save"]');
  await page.waitForSelector('[data-act="cancel"]');
  await page.click('[data-act="cancel"]');
  await page.waitForTimeout(50);
  stored = await lists();
  assert.equal(stored.length, 1);
  assert.deepEqual(stored[0].items, ['Ann', 'Bea', 'Cy']);
  assert.equal(linesOf(await page.inputValue('#wheel-entries')).join('|'), 'Ann|Bea|Cy|Dee');

  await page.click('[data-src="save-as"]');
  await page.waitForSelector('.lr-lists-popover h4');
  assert.match(await page.locator('.lr-lists-popover').innerText(), /stays unchanged/);
  assert.equal(await page.locator('.lr-lists-popover input').inputValue(), 'Roster copy');
  await page.click('.lr-lists-popover [data-act="save"]');
  await page.waitForTimeout(100);
  stored = await lists();
  const original = stored.find((list) => list.name === 'Roster');
  const copy = stored.find((list) => list.name === 'Roster copy');
  assert.deepEqual(original.items, ['Ann', 'Bea', 'Cy']);
  assert.deepEqual(copy.items, ['Ann', 'Bea', 'Cy', 'Dee']);

  await page.evaluate(() => sessionStorage.clear());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-lr-action="save"]');
  await page.fill('#wheel-entries', 'Ann\nBea\nExtra');
  await page.click('[data-lr-action="save"]');
  await page.fill('.lr-lists-popover input', 'Roster');
  const dismissed = await saveWithPrompt(null);
  assert.match(dismissed, /already exists/);
  await page.waitForTimeout(50);
  stored = await lists();
  assert.equal(stored.filter((list) => list.name === 'Roster').length, 1);
  assert.deepEqual(stored.find((list) => list.name === 'Roster').items, ['Ann', 'Bea', 'Cy']);
  assert.equal(await page.locator('.lr-lists-popover').count(), 1);

  const blank = await saveWithPrompt('');
  assert.match(blank, /already exists/);
  await page.waitForTimeout(100);
  stored = await lists();
  assert.deepEqual(stored.find((list) => list.name === 'Roster').items, ['Ann', 'Bea', 'Cy']);
  assert.deepEqual(stored.find((list) => list.name === 'Roster (2)').items, ['Ann', 'Bea', 'Extra']);

  await page.evaluate(() => sessionStorage.clear());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-lr-action="save"]');
  await page.fill('#wheel-entries', 'Replaced\nNames');
  await page.click('[data-lr-action="save"]');
  await page.fill('.lr-lists-popover input', 'Roster (2)');
  const replace = await saveWithPrompt('REPLACE');
  assert.match(replace, /already exists/);
  await page.waitForTimeout(100);
  stored = await lists();
  assert.deepEqual(stored.find((list) => list.name === 'Roster').items, ['Ann', 'Bea', 'Cy']);
  assert.deepEqual(stored.find((list) => list.name === 'Roster (2)').items, ['Replaced', 'Names']);

  // Skip hint tells users that skips only last for the current page.
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-lr-action="save"]');
  await page.waitForFunction(() => document.getElementById('wheel-canvas').width > 0);
  await installHooks();
  await page.locator('#sound-chk').uncheck();
  assert.equal(await page.locator('#skip-hint').isVisible(), false, 'skip hint hidden until skip is checked');
  await page.locator('#skip-winner-chk').check();
  assert.equal(await page.locator('#skip-hint').isVisible(), true, 'skip hint visible when skip is checked');
  assert.equal(
    (await page.locator('#skip-hint').textContent()).trim(),
    "Skipped names stay visible but won't be picked again until restored. Skips reset when you reload the page and are not saved to My Lists."
  );

  // Skipped entries are not written into saved lists.
  await page.fill('#wheel-entries', 'Ann\nBea\nCy\nDee');
  await queueRolls([1]);
  await spinAndFinish();
  assert.equal(await page.locator('#winner-name').textContent(), 'Bea');
  await queueRolls([1]);
  await spinAndFinish();
  assert.match(await page.locator('#entry-count').textContent(), /2 skipped/);
  // Save while skips are active: the new list must contain every entry, skipped ones included.
  await page.click('[data-lr-action="save"]');
  await page.fill('.lr-lists-popover input', 'Saved Snapshot');
  await page.click('.lr-lists-popover [data-act="save"]');
  await page.waitForSelector('.lr-lists-source-bar');
  await page.waitForTimeout(100);
  assert.match(await page.locator('#entry-count').textContent(), /2 skipped/, 'skips stay active after saving');
  const skipStored = await lists();
  assert.equal(skipStored.length, 1);
  assert.equal(skipStored[0].name, 'Saved Snapshot');
  assert.deepEqual(skipStored[0].items, ['Ann', 'Bea', 'Cy', 'Dee'], 'saved list keeps skipped entries');
  const rawLists = JSON.parse(await page.evaluate(() => localStorage.getItem('lr_lists_v1')));
  assert.deepEqual(rawLists.lists[0].items, ['Ann', 'Bea', 'Cy', 'Dee']);
  const skipListKeys = Object.keys(rawLists.lists[0]);
  assert.equal(skipListKeys.some((key) => /skip/i.test(key)), false, 'saved list has no skip field');
  const storageText = await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage));
  assert.doesNotMatch(storageText, /skip/i, 'browser storage does not record skip state');

  // Reloading the page resets skip state.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.getElementById('wheel-canvas').width > 0);
  await page.waitForSelector('[data-lr-action="save"]');
  await installHooks();
  await page.locator('#sound-chk').uncheck();
  assert.equal(await page.locator('#skip-winner-chk').isChecked(), false, 'skip mode is off after reload');
  assert.doesNotMatch(await page.locator('#entry-count').textContent(), /skipped/, 'no skipped count after reload');
  assert.equal(await page.locator('#restore-skipped-btn').isHidden(), true);
  await page.fill('#wheel-entries', 'Ann\nBea\nCy\nDee');
  await page.locator('#skip-winner-chk').check();
  const afterReloadWinners = [];
  for (let i = 0; i < 2; i++) {
    await queueRolls([0]);
    await spinAndFinish();
    afterReloadWinners.push(await page.locator('#winner-name').textContent());
  }
  assert.deepEqual(afterReloadWinners, ['Ann', 'Bea'], 'previously skipped entries are eligible again after reload');
  const storageAfterReload = await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage));
  assert.doesNotMatch(storageAfterReload, /skip/i);

  if (errors.length) throw new Error('page errors:\n' + errors.join('\n'));
  console.log('wheel skip and My Lists save regression tests passed');
} finally {
  await browser.close();
  server.close();
}
