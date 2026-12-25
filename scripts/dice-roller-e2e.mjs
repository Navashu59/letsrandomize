#!/usr/bin/env node
/**
 * UX, modifier, history, copy, date, and mobile checks for /tools/dice-roller/.
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const ARTIFACTS = process.env.DICE_E2E_ARTIFACTS_DIR || process.env.ARTIFACTS_DIR || path.join(os.tmpdir(), 'dice-roller-e2e-artifacts');
const TITLE = 'Dice Roller Online — Roll D4, D6, D8, D10, D12, D20';
const DESCRIPTION = 'Roll dice online with D4, D6, D8, D10, D12, and D20 options. Roll 1-10 dice at once, add modifiers, and track your roll history. Free online dice roller.';
const DATE_MODIFIED = '2026-12-25';
const TAP_SELECTORS = [
  '#dice-type',
  '#dice-count',
  '#dice-modifier',
  '#roll-btn',
  '.copy-btn',
  '.history-panel .clear-btn',
  '.faq-question',
  '.mobile-menu-btn'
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

async function spyClipboard(page) {
  await page.evaluate(() => {
    window.__copyCalls = [];
    const clipboard = navigator.clipboard || {};
    if (!navigator.clipboard) navigator.clipboard = clipboard;
    const orig = clipboard.writeText ? clipboard.writeText.bind(clipboard) : null;
    clipboard.writeText = (text) => {
      window.__copyCalls.push(String(text));
      return orig ? orig(text) : Promise.resolve();
    };
  });
}

async function stubDice(page, value) {
  await page.evaluate((face) => {
    if (!window.__origRandomInt) window.__origRandomInt = RandomEngine.randomInt;
    RandomEngine.randomInt = function () { return face; };
  }, value);
}

async function restoreDice(page) {
  await page.evaluate(() => {
    if (window.__origRandomInt) RandomEngine.randomInt = window.__origRandomInt;
  });
}

async function setModifier(page, raw) {
  await page.evaluate((value) => {
    const input = document.getElementById('dice-modifier');
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, raw);
}

async function roll(page) {
  await page.locator('#roll-btn').click();
  await page.locator('#result-display').waitFor({ state: 'visible', timeout: 10000 });
}

async function snapshot(page) {
  return page.evaluate(() => {
    const historyItem = document.querySelector('#history-panel .history-item');
    return {
      modifier: document.getElementById('dice-modifier').value,
      total: document.getElementById('roll-total').textContent.trim(),
      breakdown: document.getElementById('roll-breakdown').textContent.trim(),
      copyText: document.getElementById('result-content').textContent.trim(),
      history: historyItem ? historyItem.textContent.replace(/\s+/g, ' ').trim() : '',
      faces: document.querySelectorAll('#dice-visual .die-face').length,
      copies: (window.__copyCalls || []).slice()
    };
  });
}

function expectedBreakdown(count, sides, rolls, modifier) {
  const notation = count + 'd' + sides;
  const modStr = modifier > 0 ? '+' + modifier : (modifier < 0 ? String(modifier) : '');
  let text = notation + modStr + ' = [' + rolls.join(', ') + ']';
  if (modifier !== 0) text += ' ' + (modifier > 0 ? '+' : '') + modifier;
  text += ' = ' + (rolls.reduce((sum, n) => sum + n, 0) + modifier);
  return text;
}

async function assertConsistentRoll(page, { count, sides, face, rawModifier, expectedModifier }) {
  await page.selectOption('#dice-type', String(sides));
  await page.selectOption('#dice-count', String(count));
  await stubDice(page, face);
  await setModifier(page, rawModifier);
  await roll(page);
  const state = await snapshot(page);
  const rolls = Array.from({ length: count }, () => face);
  const breakdown = expectedBreakdown(count, sides, rolls, expectedModifier);
  const total = String(face * count + expectedModifier);
  assert.equal(state.modifier, String(expectedModifier), 'UI modifier for ' + JSON.stringify(rawModifier));
  assert.equal(state.faces, count, 'die faces for count ' + count);
  assert.equal(state.total, total, 'total for modifier ' + JSON.stringify(rawModifier));
  assert.equal(state.breakdown, breakdown, 'breakdown for modifier ' + JSON.stringify(rawModifier));
  assert.equal(state.copyText, breakdown, 'copy source for modifier ' + JSON.stringify(rawModifier));
  assert.equal(state.history.includes(breakdown), true, 'history for modifier ' + JSON.stringify(rawModifier) + ': ' + state.history);
  await page.locator('.copy-btn').click();
  const copied = await page.evaluate(() => (window.__copyCalls || []).slice(-1)[0] || '');
  assert.equal(copied, breakdown, 'clipboard for modifier ' + JSON.stringify(rawModifier));
}

async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

async function tapTargets(page) {
  return page.evaluate((selectors) => {
    return selectors.flatMap((selector) => {
      return [...document.querySelectorAll(selector)].map((node) => {
        const style = getComputedStyle(node);
        const rect = node.getBoundingClientRect();
        return {
          selector,
          display: style.display,
          visibility: style.visibility,
          w: rect.width,
          h: rect.height
        };
      });
    });
  }, TAP_SELECTORS);
}

async function assertLayout(page, width) {
  const extra = await overflow(page);
  assert.ok(extra <= 1, width + 'px horizontal overflow ' + extra);
  const targets = await tapTargets(page);
  for (const target of targets) {
    if (target.display === 'none' || target.visibility === 'hidden' || (target.w === 0 && target.h === 0)) continue;
    assert.ok(target.h >= 44, width + 'px tap height ' + JSON.stringify(target));
    assert.ok(target.w >= 44, width + 'px tap width ' + JSON.stringify(target));
  }
}

async function openPage(browser, base, viewport) {
  const context = await browser.newContext({
    viewport,
    isMobile: viewport.width < 800,
    hasTouch: viewport.width < 800
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(base + '/tools/dice-roller/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.App && window.RandomEngine);
  await spyClipboard(page);
  return { context, page, errors };
}

async function runFlow(page, width) {
  const counts = await page.locator('#dice-count option').evaluateAll((nodes) => nodes.map((node) => node.value));
  assert.deepEqual(counts, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
  const types = await page.locator('#dice-type option').evaluateAll((nodes) => nodes.map((node) => node.value));
  assert.deepEqual(types, ['4', '6', '8', '10', '12', '20']);
  assert.equal(await page.locator('#dice-type option[value="100"]').count(), 0);

  const head = await page.evaluate(() => {
    const blocks = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((node) => {
      const parsed = JSON.parse(node.textContent);
      return Array.isArray(parsed) ? parsed : [parsed];
    });
    const app = blocks.find((block) => block['@type'] === 'SoftwareApplication');
    const article = blocks.find((block) => block['@type'] === 'Article');
    return {
      title: document.title,
      description: document.querySelector('meta[name="description"]').content,
      h1: document.querySelector('h1').textContent.trim(),
      topDate: document.querySelector('.eeat-byline time').getAttribute('datetime'),
      topText: document.querySelector('.eeat-byline time').textContent.trim(),
      bottomDate: document.querySelector('.author-byline time').getAttribute('datetime'),
      bottomText: document.querySelector('.author-byline time').textContent.trim(),
      appHasPublished: Object.prototype.hasOwnProperty.call(app, 'datePublished'),
      appModified: app.dateModified,
      articleHasPublished: Object.prototype.hasOwnProperty.call(article, 'datePublished'),
      articleModified: article.dateModified
    };
  });
  assert.equal(head.title, TITLE);
  assert.equal(head.description, DESCRIPTION);
  assert.equal(head.h1, 'Dice Roller Online');
  assert.equal(head.topDate, DATE_MODIFIED);
  assert.equal(head.bottomDate, DATE_MODIFIED);
  assert.equal(head.appHasPublished, false);
  assert.equal(head.articleHasPublished, false);
  assert.equal(head.appModified, DATE_MODIFIED);
  assert.equal(head.articleModified, DATE_MODIFIED);
  assert.match(head.topText, /Dec 25, 2026/);
  assert.match(head.bottomText, /Dec 25, 2026/);

  for (const count of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    await assertConsistentRoll(page, {
      count,
      sides: 6,
      face: 4,
      rawModifier: '0',
      expectedModifier: 0
    });
  }

  const modifierCases = [
    { raw: '', expected: 0 },
    { raw: '3.7', expected: 3 },
    { raw: '-2.9', expected: -2 },
    { raw: 'abc', expected: 0 },
    { raw: '++5', expected: 0 },
    { raw: '-100', expected: -100 },
    { raw: '100', expected: 100 },
    { raw: '999', expected: 100 },
    { raw: '-500', expected: -100 }
  ];
  for (const testCase of modifierCases) {
    await assertConsistentRoll(page, {
      count: 2,
      sides: 6,
      face: 5,
      rawModifier: testCase.raw,
      expectedModifier: testCase.expected
    });
  }

  await page.selectOption('#dice-count', '7');
  await stubDice(page, 3);
  await setModifier(page, '4');
  await roll(page);
  await assertLayout(page, width);
  await page.selectOption('#dice-count', '10');
  await roll(page);
  await assertLayout(page, width);

  await restoreDice(page);
  const unstubbedCases = [
    { sides: 4, count: 1, modifier: 0 },
    { sides: 6, count: 7, modifier: 5 },
    { sides: 20, count: 9, modifier: -3 },
    { sides: 6, count: 10, modifier: 0 }
  ];
  for (const testCase of unstubbedCases) {
    await assertUnstubbedRoll(page, testCase);
  }
}

async function assertUnstubbedRoll(page, { sides, count, modifier }) {
  await restoreDice(page);
  const engineLive = await page.evaluate(() => Boolean(window.__origRandomInt) && RandomEngine.randomInt === window.__origRandomInt);
  assert.equal(engineLive, true, 'RandomEngine.randomInt should be unstubbed');
  await page.selectOption('#dice-type', String(sides));
  await page.selectOption('#dice-count', String(count));
  await setModifier(page, String(modifier));
  await roll(page);
  const state = await page.evaluate(() => {
    const historyItem = document.querySelector('#history-panel .history-item');
    return {
      faces: [...document.querySelectorAll('#dice-visual .die-face')].map((node) => Number(node.textContent.trim())),
      total: document.getElementById('roll-total').textContent.trim(),
      breakdown: document.getElementById('roll-breakdown').textContent.trim(),
      copyText: document.getElementById('result-content').textContent.trim(),
      history: historyItem ? historyItem.textContent.replace(/\s+/g, ' ').trim() : '',
      modifier: document.getElementById('dice-modifier').value
    };
  });
  assert.equal(state.faces.length, count, 'unstubbed face count');
  for (const face of state.faces) {
    assert.equal(Number.isInteger(face), true, 'unstubbed face is integer: ' + face);
    assert.ok(face >= 1 && face <= sides, 'unstubbed face in range: ' + face);
  }
  const sum = state.faces.reduce((total, face) => total + face, 0);
  const breakdown = expectedBreakdown(count, sides, state.faces, modifier);
  assert.equal(state.modifier, String(modifier));
  assert.equal(state.total, String(sum + modifier), 'unstubbed total');
  assert.equal(state.breakdown, breakdown, 'unstubbed breakdown');
  assert.equal(state.copyText, breakdown, 'unstubbed copy source');
  assert.equal(state.history.includes(breakdown), true, 'unstubbed history: ' + state.history);
  await page.locator('.copy-btn').click();
  const copied = await page.evaluate(() => (window.__copyCalls || []).slice(-1)[0] || '');
  assert.equal(copied, breakdown, 'unstubbed clipboard');
}

const sitemap = fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8');
assert.match(sitemap, /<loc>https:\/\/letsrandomize\.org\/tools\/dice-roller\/<\/loc>\s*<lastmod>2026-12-25<\/lastmod>/);

const { server, base } = await startServer();
fs.mkdirSync(ARTIFACTS, { recursive: true });
const browser = await chromium.launch({ headless: true });
const failures = [];

try {
  for (const viewport of [
    { width: 1280, height: 800, name: 'desktop-1280' },
    { width: 390, height: 844, name: 'mobile-390' },
    { width: 360, height: 800, name: 'mobile-360' }
  ]) {
    const { context, page, errors } = await openPage(browser, base, viewport);
    try {
      await runFlow(page, viewport.width);
      await page.screenshot({
        path: path.join(ARTIFACTS, 'dice-roller-' + viewport.name + '.png'),
        fullPage: false
      });
      assert.deepEqual(errors, [], viewport.name + ' page errors: ' + errors.join('; '));
      console.log('ok  ' + viewport.name);
    } catch (error) {
      failures.push(viewport.name + ': ' + error.message);
      console.error('FAIL ' + viewport.name);
      console.error(error);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}

if (failures.length) {
  console.error(JSON.stringify({ result: 'fail', failures }, null, 2));
  process.exit(1);
}
console.log(JSON.stringify({ result: 'pass', viewports: ['1280', '390', '360'] }));
