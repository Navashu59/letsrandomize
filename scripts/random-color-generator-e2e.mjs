#!/usr/bin/env node
/**
 * Product, accessibility, copy/share, history, spacebar, and mobile checks
 * for /tools/random-color-generator/.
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
const PAGE = '/tools/random-color-generator/';
const GA_HOST = /google-analytics\.com|googletagmanager\.com|analytics\.google\.com|doubleclick\.net/i;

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

function eventsFrom(layer) {
  return (layer || []).filter((entry) => entry && entry[0] === 'event').map((entry) => ({ name: entry[1], params: entry[2] || {} }));
}

async function readEvents(page) {
  return eventsFrom(await page.evaluate(() => (window.dataLayer || []).map((item) => Array.from(item))));
}

async function snapshot(page) {
  return page.evaluate(() => {
    const history = [...document.querySelectorAll('#history-panel .history-item span')].map((el) => el.textContent);
    const swatches = [...document.querySelectorAll('.palette-swatch, #main-swatch')].filter((el) => el.offsetParent !== null || el.id === 'main-swatch');
    return {
      mode: document.getElementById('color-mode').value,
      size: document.getElementById('color-count').value,
      format: document.getElementById('color-format').value,
      pendingHidden: document.getElementById('pending-note').hidden,
      status: document.getElementById('tool-status').textContent,
      counter: document.getElementById('color-session').textContent,
      history,
      hexes: [...document.querySelectorAll('.palette-swatch')].map((el) => el.textContent.trim()).filter((text) => /^#[0-9A-F]{6}$/.test(text)),
      singleHex: document.getElementById('single-hex').textContent,
      singleVisible: document.getElementById('single-swatch').style.display !== 'none',
      paletteVisible: document.getElementById('palette-display').style.display !== 'none',
      formatVisible: document.getElementById('palette-toolbar').style.display !== 'none',
      copyAllVisible: document.getElementById('copy-all-btn').style.display !== 'none',
      copyAllLabel: document.getElementById('copy-all-btn').textContent,
      unlockDisabled: document.getElementById('unlock-all-btn').disabled,
      locks: [...document.querySelectorAll('#palette-grid .lock-btn, #single-lock-btn')].filter((el) => el.id === 'single-lock-btn' ? document.getElementById('single-swatch').style.display !== 'none' : true).map((el) => el.getAttribute('aria-pressed')),
      toast: !!document.querySelector('.toast-container .toast'),
      labels: [...document.querySelectorAll('.palette-label')].map((el) => el.textContent)
    };
  });
}

async function stubChannels(page, values) {
  await page.evaluate((queue) => {
    window.__colorQueue = queue.slice();
    RandomEngine.randomInt = function(min, max) {
      if (!window.__colorQueue.length) return min;
      const next = window.__colorQueue.shift();
      return Math.max(min, Math.min(max, next));
    };
  }, values);
}

async function grantClipboard(context) {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
}

async function readClipboard(page) {
  return page.evaluate(() => navigator.clipboard.readText());
}

function contrastFromPage() {
  function lin(c) {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function lum(rgb) {
    return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  }
  function parse(color) {
    const m = String(color).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
    return null;
  }
  function ratio(a, b) {
    const L1 = lum(a);
    const L2 = lum(b);
    return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
  }
  const gen = getComputedStyle(document.getElementById('generate-btn'));
  const clear = getComputedStyle(document.querySelector('.history-panel .clear-btn'));
  const counter = getComputedStyle(document.getElementById('color-session'));
  const byline = getComputedStyle(document.querySelector('.tool-hero .eeat-byline'));
  const hero = getComputedStyle(document.querySelector('.tool-hero'));
  return {
    generate: ratio(parse(gen.color), parse(gen.backgroundColor)),
    clear: ratio(parse(clear.color), [255, 255, 255]),
    counter: ratio(parse(counter.color), [255, 255, 255]),
    byline: ratio(parse(byline.color), parse(hero.backgroundColor) || [17, 24, 39])
  };
}

const { server, base } = await startServer();
const browser = await chromium.launch();

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await grantClipboard(context);
  const page = await context.newPage();
  await page.route(GA_HOST, (route) => route.abort());
  await page.goto(base + PAGE, { waitUntil: 'networkidle' });

  let state = await snapshot(page);
  assert.equal(state.hexes.length, 5, 'initial palette should show 5 swatches');
  assert.equal(state.history.length, 0, 'initial auto-generate must not write history');
  assert.equal(state.counter, 'Generated 0 times on this page');
  assert.equal((await readEvents(page)).filter((e) => e.name === 'tool_used').length, 0);
  assert.equal(state.toast, false);
  assert.equal(await page.evaluate(() => document.activeElement === document.body || document.activeElement === document.documentElement), true);

  const sizeOptions = await page.$$eval('#color-count option', (opts) => opts.map((o) => o.value));
  assert.deepEqual(sizeOptions, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);

  await page.selectOption('#color-mode', 'pastel');
  await page.selectOption('#color-count', '3');
  state = await snapshot(page);
  assert.equal(state.pendingHidden, false);
  assert.equal(state.hexes.length, 5, 'changing settings must not regenerate');
  await page.click('#generate-btn');
  state = await snapshot(page);
  assert.equal(state.hexes.length, 3);
  assert.equal(state.pendingHidden, true);
  assert.equal(state.counter, 'Generated 1 times on this page');
  assert.equal(state.history.length, 1);
  assert.equal((await readEvents(page)).filter((e) => e.name === 'tool_used').length, 1);

  const beforeFormat = state.hexes.slice();
  await page.selectOption('#color-format', 'rgb');
  state = await snapshot(page);
  assert.deepEqual(state.hexes, beforeFormat);
  assert.match(state.labels[0], /^rgb\(/);
  assert.equal(state.copyAllLabel, 'Copy all RGB');
  await page.selectOption('#color-format', 'hex');

  await page.click('#generate-btn');
  const lockedBefore = (await snapshot(page)).hexes.slice();
  await page.locator('#palette-grid .lock-btn').nth(0).click();
  await page.locator('#palette-grid .lock-btn').nth(2).click();
  await page.click('#generate-btn');
  state = await snapshot(page);
  assert.equal(state.hexes[0], lockedBefore[0]);
  assert.equal(state.hexes[2], lockedBefore[2]);
  assert.equal(state.locks[0], 'true');
  assert.equal(state.locks[2], 'true');

  await page.selectOption('#color-mode', 'cool');
  await page.click('#generate-btn');
  state = await snapshot(page);
  assert.equal(state.hexes[0], lockedBefore[0], 'locked colors stay after Mode change');
  assert.equal(state.hexes[2], lockedBefore[2]);

  await page.selectOption('#color-count', '6');
  await page.click('#generate-btn');
  state = await snapshot(page);
  assert.equal(state.hexes.length, 6);
  assert.equal(state.hexes[0], lockedBefore[0]);
  assert.equal(state.hexes[2], lockedBefore[2]);

  await page.selectOption('#color-count', '3');
  await page.click('#generate-btn');
  state = await snapshot(page);
  assert.equal(state.hexes.length, 3);
  assert.equal(state.hexes[0], lockedBefore[0]);
  assert.equal(state.hexes[1], lockedBefore[2], 'shrink keeps locked colors in relative order');

  const beforeReject = await snapshot(page);
  const eventsBeforeReject = (await readEvents(page)).filter((e) => e.name === 'tool_used').length;
  await page.selectOption('#color-count', '1');
  await page.click('#generate-btn');
  state = await snapshot(page);
  assert.equal(state.hexes.length, 3);
  assert.deepEqual(state.hexes, beforeReject.hexes);
  assert.match(state.status, /Unlock colors or pick a larger size/);
  assert.equal(state.history.length, beforeReject.history.length);
  assert.equal((await readEvents(page)).filter((e) => e.name === 'tool_used').length, eventsBeforeReject);

  await page.selectOption('#color-count', '3');
  await page.click('.preset-btn[data-preset-mode="any"]');
  state = await snapshot(page);
  assert.equal(state.mode, 'cool');
  assert.equal(state.size, '3');
  assert.deepEqual(state.hexes, beforeReject.hexes);
  assert.match(state.status, /Unlock colors or pick a larger size/);

  await page.locator('#palette-grid .lock-btn').nth(2).click();
  const allLockedHexes = (await snapshot(page)).hexes.slice();
  const eventsBeforeAllLocked = (await readEvents(page)).filter((e) => e.name === 'tool_used').length;
  const historyBeforeAllLocked = (await snapshot(page)).history.length;
  await page.click('#generate-btn');
  state = await snapshot(page);
  assert.deepEqual(state.hexes, allLockedHexes);
  assert.match(state.status, /All colors are locked/);
  assert.equal(state.history.length, historyBeforeAllLocked);
  assert.equal((await readEvents(page)).filter((e) => e.name === 'tool_used').length, eventsBeforeAllLocked);

  await page.selectOption('#color-count', '5');
  await page.click('#generate-btn');
  state = await snapshot(page);
  assert.equal(state.hexes.length, 5);
  assert.equal(state.hexes[0], allLockedHexes[0]);
  assert.equal(state.hexes[1], allLockedHexes[1]);
  assert.equal(state.hexes[2], allLockedHexes[2]);

  await page.click('#unlock-all-btn');
  state = await snapshot(page);
  assert.equal(state.unlockDisabled, true);
  assert.deepEqual(state.locks.filter((v) => v === 'true'), []);
  const afterUnlock = state.hexes.slice();
  assert.deepEqual(state.hexes, afterUnlock);

  await stubChannels(page, [10, 20, 30, 10, 20, 30, 40, 50, 60, 70, 80, 90, 11, 21, 31]);
  await page.selectOption('#color-count', '2');
  await page.click('#generate-btn');
  state = await snapshot(page);
  assert.equal(state.hexes[0], state.hexes[1], 'duplicate HEX values are allowed');
  await page.locator('#palette-grid .lock-btn').nth(0).click();
  const dupLocked = state.hexes[0];
  await stubChannels(page, [12, 22, 32, 13, 23, 33]);
  await page.click('#generate-btn');
  state = await snapshot(page);
  assert.equal(state.hexes[0], dupLocked);
  assert.equal(state.locks[0], 'true');
  assert.equal(state.locks[1], 'false');

  await page.click('#unlock-all-btn');
  await page.selectOption('#color-format', 'hsl');
  await page.click('#copy-all-btn');
  await page.waitForFunction(() => document.getElementById('copy-all-btn').textContent === 'Copied!');
  const copiedAll = await readClipboard(page);
  state = await snapshot(page);
  assert.equal(copiedAll, state.labels.join(', '));
  assert.doesNotMatch(copiedAll, /;/);
  const copyEvents = (await readEvents(page)).filter((e) => e.name === 'copy_result_clicked');
  assert.ok(copyEvents.length >= 1);
  assert.equal(JSON.stringify(copyEvents).includes(state.hexes[0]), false);

  await page.locator('.palette-swatch').first().click();
  await page.waitForFunction(() => /Copied/.test(document.querySelector('.palette-swatch').textContent) || document.getElementById('tool-status').textContent === 'Copied.');
  assert.equal(await readClipboard(page), state.hexes[0]);

  await page.selectOption('#color-count', '1');
  await page.click('#generate-btn');
  state = await snapshot(page);
  assert.equal(state.singleVisible, true);
  assert.equal(state.formatVisible, false);
  assert.equal(state.copyAllVisible, false);
  assert.match(await page.locator('#single-hex').textContent(), /^#[0-9A-F]{6}$/);
  assert.match(await page.locator('#single-rgb').textContent(), /^rgb\(/);
  assert.match(await page.locator('#single-hsl').textContent(), /^hsl\(/);
  await page.click('#main-swatch');
  assert.equal(await readClipboard(page), await page.locator('#single-hex').textContent());
  await page.click('#copy-single-rgb');
  assert.equal(await readClipboard(page), await page.locator('#single-rgb').textContent());
  await page.selectOption('#color-count', '4');
  await page.click('#generate-btn');
  state = await snapshot(page);
  assert.equal(state.format, 'hsl', 'palette format choice is restored from memory');
  assert.equal(state.formatVisible, true);
  assert.equal(state.copyAllVisible, true);

  const currentSwatches = (await snapshot(page)).hexes.slice();
  await page.click('.history-panel .clear-btn');
  state = await snapshot(page);
  assert.equal(state.history.length, 0);
  assert.deepEqual(state.hexes, currentSwatches);

  await page.evaluate(() => {
    window.__shareCalls = [];
    navigator.share = async (payload) => { window.__shareCalls.push(payload); };
  });
  await page.click('#share-btn');
  await page.waitForFunction(() => document.getElementById('tool-status').textContent === 'Shared.');
  const sharePayload = await page.evaluate(() => window.__shareCalls[0]);
  assert.equal(sharePayload.url, 'https://letsrandomize.org/tools/random-color-generator/');
  assert.match(sharePayload.text, /Random palette:/);

  await page.evaluate(() => {
    navigator.share = async () => { const err = new Error('cancel'); err.name = 'AbortError'; throw err; };
  });
  await page.evaluate(() => { document.getElementById('tool-status').textContent = ''; });
  await page.click('#share-btn');
  await page.waitForTimeout(150);
  assert.equal((await snapshot(page)).status, '');

  await page.evaluate(() => {
    navigator.share = async () => { throw new Error('share failed'); };
  });
  await page.click('#share-btn');
  await page.waitForFunction(() => /Share failed\. Copied/.test(document.getElementById('tool-status').textContent));
  assert.match(await readClipboard(page), /letsrandomize\.org\/tools\/random-color-generator\//);

  await page.evaluate(() => {
    navigator.share = undefined;
    const original = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = () => Promise.reject(new Error('no clipboard'));
    document.execCommand = () => false;
    window.__restoreClipboard = original;
  });
  await page.click('#share-btn');
  await page.waitForFunction(() => /Could not copy/.test(document.getElementById('tool-status').textContent));

  await page.evaluate(() => {
    navigator.clipboard.writeText = window.__restoreClipboard;
    document.execCommand = Document.prototype.execCommand;
  });

  await page.evaluate(() => {
    const original = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = (text) => new Promise((resolve) => setTimeout(() => original(text).then(resolve), 250));
  });
  await page.click('#copy-all-btn');
  await page.click('#generate-btn');
  await page.waitForTimeout(400);
  assert.notEqual((await snapshot(page)).status, 'Copied.');

  await page.reload({ waitUntil: 'networkidle' });
  const countBeforeSpace = (await snapshot(page)).counter;
  await page.keyboard.press('Space');
  await page.waitForFunction((prev) => document.getElementById('color-session').textContent !== prev, countBeforeSpace);

  await page.focus('#generate-btn');
  const afterButtonFocus = (await snapshot(page)).counter;
  await page.keyboard.press('Space');
  await page.waitForTimeout(100);
  assert.notEqual((await snapshot(page)).counter, afterButtonFocus, 'Space on Generate should use native button activation once');

  await page.evaluate(() => document.getElementById('color-mode').focus());
  const beforeSelectSpace = (await snapshot(page)).counter;
  await page.keyboard.press('Space');
  await page.waitForTimeout(80);
  assert.equal((await snapshot(page)).counter, beforeSelectSpace);

  await page.evaluate(() => document.body.focus());
  const beforeMods = (await snapshot(page)).counter;
  await page.keyboard.down('Shift');
  await page.keyboard.press('Space');
  await page.keyboard.up('Shift');
  await page.keyboard.down('Control');
  await page.keyboard.press('Space');
  await page.keyboard.up('Control');
  await page.keyboard.down('Alt');
  await page.keyboard.press('Space');
  await page.keyboard.up('Alt');
  await page.keyboard.down('Meta');
  await page.keyboard.press('Space');
  await page.keyboard.up('Meta');
  await page.evaluate(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', repeat: true, bubbles: true }));
  });
  await page.waitForTimeout(80);
  assert.equal((await snapshot(page)).counter, beforeMods);

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(50);
  const beforeProse = (await snapshot(page)).counter;
  await page.keyboard.press('Space');
  await page.waitForTimeout(80);
  assert.equal((await snapshot(page)).counter, beforeProse, 'Space must not generate while reading prose');

  await page.evaluate(() => window.scrollTo(0, 0));
  const contrast = await page.evaluate(contrastFromPage);
  assert.ok(contrast.generate >= 4.5, 'generate contrast ' + contrast.generate);
  assert.ok(contrast.clear >= 4.5, 'clear contrast ' + contrast.clear);
  assert.ok(contrast.counter >= 4.5, 'counter contrast ' + contrast.counter);
  assert.ok(contrast.byline >= 4.5, 'byline contrast ' + contrast.byline);

  await stubChannels(page, [0, 0, 0, 255, 255, 255, 16, 16, 16, 240, 240, 240, 30, 30, 30]);
  await page.selectOption('#color-count', '5');
  await page.click('#generate-btn');
  const swatchContrast = await page.evaluate(() => {
    return [...document.querySelectorAll('.palette-swatch')].map((el) => {
      const style = getComputedStyle(el);
      return { color: style.color, bg: style.backgroundColor, hex: el.textContent.trim() };
    });
  });
  assert.equal(swatchContrast[0].hex, '#000000');
  assert.match(swatchContrast[0].color, /255,\s*255,\s*255/);
  assert.equal(swatchContrast[1].hex, '#FFFFFF');
  assert.match(swatchContrast[1].color, /0,\s*0,\s*0/);

  await page.locator('.palette-swatch').first().focus();
  await page.keyboard.press('Enter');
  assert.equal(await readClipboard(page), '#000000');

  for (const mode of ['any', 'pastel', 'dark', 'warm', 'cool']) {
    await page.selectOption('#color-mode', mode);
    await page.click('#generate-btn');
    const hexes = (await snapshot(page)).hexes;
    const ranges = await page.evaluate((currentMode) => window.RandomColorMath.MODE_RANGES[currentMode], mode);
    for (const hex of hexes) {
      const rgb = await page.evaluate((value) => window.RandomColorMath.hexToRgb(value), hex);
      assert.ok(rgb.r >= ranges.r[0] && rgb.r <= ranges.r[1], mode + ' R ' + hex);
      assert.ok(rgb.g >= ranges.g[0] && rgb.g <= ranges.g[1], mode + ' G ' + hex);
      assert.ok(rgb.b >= ranges.b[0] && rgb.b <= ranges.b[1], mode + ' B ' + hex);
    }
  }

  await page.evaluate(() => {
    const select = document.getElementById('color-count');
    const opt = document.createElement('option');
    opt.value = '99';
    opt.textContent = '99';
    select.appendChild(opt);
    select.value = '99';
  });
  const beforeInvalid = (await snapshot(page)).hexes.slice();
  await page.click('#generate-btn');
  state = await snapshot(page);
  assert.deepEqual(state.hexes, beforeInvalid);
  assert.match(state.status, /1 to 10/);

  for (const width of [320, 360]) {
    const mobile = await browser.newContext({ viewport: { width, height: 720 } });
    const mobilePage = await mobile.newPage();
    await mobilePage.route(GA_HOST, (route) => route.abort());
    await mobilePage.goto(base + PAGE, { waitUntil: 'networkidle' });
    await mobilePage.selectOption('#color-count', '10');
    await mobilePage.click('#generate-btn');
    const layout = await mobilePage.evaluate(() => {
      const tables = [...document.querySelectorAll('.data-table')];
      const clipped = tables.some((table) => table.scrollWidth > table.clientWidth + 2 && getComputedStyle(table).display !== 'block');
      const overflow = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) > document.documentElement.clientWidth + 1;
      const toast = !!document.querySelector('.toast');
      const swatches = document.querySelectorAll('.palette-swatch').length;
      const tableText = tables.map((table) => table.innerText.replace(/\s+/g, ' ').trim());
      return { tableCount: tables.length, clipped, overflow, toast, swatches, tableText, spaceHint: getComputedStyle(document.querySelector('.space-hint')).display };
    });
    assert.equal(layout.tableCount, 4);
    assert.equal(layout.swatches, 10);
    assert.equal(layout.overflow, false, width + ' page overflow');
    assert.equal(layout.toast, false);
    assert.equal(layout.spaceHint, 'none');
    for (const text of layout.tableText) {
      assert.ok(text.length > 20, width + ' table text missing');
      assert.doesNotMatch(text, /\uFFFD/);
    }
    await mobile.close();
  }

  await page.reload({ waitUntil: 'networkidle' });
  await stubChannels(page, [255, 0, 0]);
  await page.selectOption('#color-count', '1');
  await page.click('#generate-btn');
  assert.equal((await page.locator('#main-swatch').textContent()).trim(), '#FF0000');
  await page.click('#main-swatch');
  await page.waitForFunction(() => document.getElementById('main-swatch').textContent === 'Copied!');
  await stubChannels(page, [0, 0, 255]);
  await page.click('#generate-btn');
  assert.equal((await page.locator('#single-hex').textContent()).trim(), '#0000FF');
  await page.waitForTimeout(1700);
  assert.equal((await page.locator('#main-swatch').textContent()).trim(), '#0000FF', 'regenerate must keep the new HEX after copied-state timeout');

  await page.reload({ waitUntil: 'networkidle' });
  await page.click('#copy-all-btn');
  await page.waitForFunction(() => document.getElementById('copy-all-btn').textContent === 'Copied!');
  await page.selectOption('#color-format', 'rgb');
  assert.equal(await page.locator('#copy-all-btn').textContent(), 'Copy all RGB');
  await page.waitForTimeout(1700);
  assert.equal(await page.locator('#copy-all-btn').textContent(), 'Copy all RGB', 'format switch must keep Copy all RGB after copied-state timeout');
  await page.click('#copy-all-btn');
  await page.waitForFunction(() => document.getElementById('copy-all-btn').textContent === 'Copied!');
  await page.selectOption('#color-format', 'hsl');
  assert.equal(await page.locator('#copy-all-btn').textContent(), 'Copy all HSL');
  await page.waitForTimeout(1700);
  assert.equal(await page.locator('#copy-all-btn').textContent(), 'Copy all HSL', 'format switch must keep Copy all HSL after copied-state timeout');

  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#palette-grid .lock-btn').nth(0).click();
  await page.locator('#palette-grid .lock-btn').nth(1).click();
  const beforePresetReject = await snapshot(page);
  const eventsBeforePresetReject = (await readEvents(page)).filter((e) => e.name === 'tool_used').length;
  await page.selectOption('#color-mode', 'warm');
  assert.equal((await snapshot(page)).pendingHidden, false);
  await page.click('.preset-btn[data-preset-mode="any"][data-preset-size="1"]');
  state = await snapshot(page);
  assert.match(state.status, /Unlock colors or pick a larger size/);
  assert.equal(state.mode, 'warm');
  assert.equal(state.pendingHidden, false);
  assert.deepEqual(state.hexes, beforePresetReject.hexes);
  assert.deepEqual(state.locks, beforePresetReject.locks);
  assert.equal(state.history.length, beforePresetReject.history.length);
  assert.equal(state.counter, beforePresetReject.counter);
  assert.equal((await readEvents(page)).filter((e) => e.name === 'tool_used').length, eventsBeforePresetReject);

  await page.reload({ waitUntil: 'networkidle' });
  await page.selectOption('#color-count', '1');
  await page.click('#generate-btn');
  const singleCopyButtons = [
    { id: 'copy-single-hex', label: 'Copy HEX' },
    { id: 'copy-single-rgb', label: 'Copy RGB' },
    { id: 'copy-single-hsl', label: 'Copy HSL' }
  ];
  for (const trigger of ['lock', 'generate']) {
    for (const button of singleCopyButtons) {
      await page.click('#' + button.id);
      await page.waitForFunction((id) => document.getElementById(id).textContent === 'Copied!', button.id);
      if (trigger === 'lock') await page.click('#single-lock-btn');
      else await page.click('#generate-btn');
      assert.equal(await page.locator('#' + button.id).textContent(), button.label, button.id + ' must restore immediately after ' + trigger);
      await page.waitForTimeout(1700);
      assert.equal(await page.locator('#' + button.id).textContent(), button.label, button.id + ' must stay restored after ' + trigger);
      if (trigger === 'lock' && (await page.locator('#single-lock-btn').getAttribute('aria-pressed')) === 'true') {
        await page.click('#single-lock-btn');
      }
    }
  }

  await context.close();
  console.log('random-color-generator e2e passed');
} finally {
  await browser.close();
  server.close();
}
