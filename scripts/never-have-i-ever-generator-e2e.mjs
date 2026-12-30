#!/usr/bin/env node
/**
 * Browser contracts for /tools/never-have-i-ever-generator/:
 * no-repeat rounds, Copy/Share fallbacks, GA4 counts, adapter isolation,
 * cache-compatibility mixes, dual viewports, accessibility, and regression
 * of the other prompt-generators pages.
 */
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PAGE = '/tools/never-have-i-ever-generator/';
const CANONICAL = 'https://letsrandomize.org/tools/never-have-i-ever-generator/';
const BASELINE = 'c30cca6db9bebe3422cef6c26bcec8928701b72d';
const ARTIFACTS = process.env.NHIE_ARTIFACTS || '/opt/cursor/artifacts';
const COMBOS = [
  ['all', 100],
  ['general', 25],
  ['funny', 25],
  ['travel', 25],
  ['skills', 25]
];
const OTHER_PAGES = [
  ['/tools/truth-or-dare-generator/', 'truth_or_dare_generator'],
  ['/tools/would-you-rather-generator/', 'would_you_rather_generator'],
  ['/tools/random-question-generator/', 'random_question_generator'],
  ['/tools/random-noun-generator/', 'random_noun_generator'],
  ['/tools/random-adjective-generator/', 'random_adjective_generator'],
  ['/tools/random-card-picker/', 'random_card_picker'],
  ['/tools/random-decision-maker/', 'random_decision_maker']
];

function gitShow(rel) {
  return execFileSync('git', ['show', BASELINE + ':' + rel], { cwd: ROOT, encoding: 'utf8' });
}

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.svg')) return 'image/svg+xml';
  if (filePath.endsWith('.png')) return 'image/png';
  if (filePath.endsWith('.ico')) return 'image/x-icon';
  if (filePath.endsWith('.json')) return 'application/json';
  return 'application/octet-stream';
}

function startServer(overrides = {}) {
  const server = http.createServer((req, res) => {
    let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath.endsWith('/')) urlPath += 'index.html';
    if (Object.prototype.hasOwnProperty.call(overrides, urlPath)) {
      const body = overrides[urlPath];
      res.writeHead(200, { 'Content-Type': contentType(urlPath) });
      res.end(body);
      return;
    }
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

function loadGeneratorData() {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'assets/js/generator-data.js'), 'utf8'), context);
  return context.window.GeneratorData;
}

function poolFor(data, category) {
  const source = data.neverHaveIEver;
  if (category === 'all') return Object.keys(source).flatMap((name) => Array.from(source[name]));
  return Array.from(source[category]);
}

async function installSpies(page) {
  await page.evaluate(() => {
    window.__clipboard = [];
    window.__shareCalls = [];
    window.__gtagEvents = [];
    const originalGtag = window.gtag;
    window.gtag = function () {
      window.__gtagEvents.push(Array.from(arguments));
      if (typeof originalGtag === 'function') return originalGtag.apply(this, arguments);
    };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text) => { window.__clipboard.push(text); }
      }
    });
    navigator.share = async (payload) => {
      window.__shareCalls.push(payload);
    };
  });
}

async function currentPrompt(page) {
  return (await page.locator('#result-content').innerText()).trim();
}

async function generate(page) {
  await page.click('#generate-btn');
  await page.waitForSelector('#result-display', { state: 'visible' });
}

async function forceDisplayedFirstShuffle(page, displayed) {
  await page.evaluate((prompt) => {
    window.__originalShuffle = window.__originalShuffle || RandomEngine.randomShuffle.bind(RandomEngine);
    RandomEngine.randomShuffle = function (pool) {
      const copy = pool.slice();
      const idx = copy.indexOf(prompt);
      if (idx > 0) {
        const tmp = copy[0];
        copy[0] = copy[idx];
        copy[idx] = tmp;
      }
      return copy;
    };
  }, displayed);
}

async function restoreShuffle(page) {
  await page.evaluate(() => {
    if (window.__originalShuffle) RandomEngine.randomShuffle = window.__originalShuffle;
  });
}

async function drawRemainingRound(page, size) {
  return page.evaluate((roundSize) => {
    const drawn = [document.getElementById('result-content').textContent.trim()];
    for (let i = 1; i < roundSize; i += 1) {
      document.getElementById('generate-btn').click();
      drawn.push(document.getElementById('result-content').textContent.trim());
    }
    return drawn;
  }, size);
}

async function drawRounds(page, category, size) {
  return page.evaluate(({ category, size }) => {
    document.getElementById('prompt-category').value = category;
    document.getElementById('prompt-category').dispatchEvent(new Event('change'));
    const first = [];
    let noticeDuringFirst = false;
    for (let i = 0; i < size; i += 1) {
      document.getElementById('generate-btn').click();
      first.push(document.getElementById('result-content').textContent.trim());
      const notice = document.getElementById('nhie-deck-notice');
      if (notice && !notice.hidden) noticeDuringFirst = true;
    }
    const last = first[first.length - 1];
    document.getElementById('generate-btn').click();
    const notice = document.getElementById('nhie-deck-notice');
    const reshuffledFirst = document.getElementById('result-content').textContent.trim();
    const noticeText = notice ? notice.textContent : '';
    const noticeLive = notice ? notice.getAttribute('aria-live') : '';
    const second = [reshuffledFirst];
    let noticeDuringSecond = false;
    for (let i = 1; i < size; i += 1) {
      document.getElementById('generate-btn').click();
      second.push(document.getElementById('result-content').textContent.trim());
      if (notice && !notice.hidden) noticeDuringSecond = true;
    }
    return { first, second, last, reshuffledFirst, noticeDuringFirst, noticeDuringSecond, noticeText, noticeLive };
  }, { category, size });
}

function relativeLuminance(hex) {
  const value = hex.replace('#', '');
  const rgb = [0, 2, 4].map((offset) => {
    const channel = parseInt(value.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrastRatio(foreground, background) {
  const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background));
  const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

async function assertShareNotBareUrl(page) {
  const prompt = await currentPrompt(page);
  await page.evaluate(() => {
    window.__shareCalls = [];
    window.__clipboard = [];
    delete navigator.share;
  });
  await page.click('#share-btn');
  await page.waitForTimeout(80);
  const clipboard = await page.evaluate(() => window.__clipboard.slice());
  const manualVisible = await page.locator('#nhie-manual-copy-wrap').count()
    ? await page.locator('#nhie-manual-copy-wrap').isVisible()
    : false;
  const manualValue = manualVisible ? await page.inputValue('#nhie-manual-copy') : '';
  const payload = clipboard[clipboard.length - 1] || manualValue;
  assert.ok(payload, 'share fallback produced no prompt+URL payload');
  assert.notEqual(payload, CANONICAL, 'share must not copy a bare canonical URL');
  assert.equal(payload.includes(prompt), true, 'share fallback must include the current prompt');
  assert.equal(payload.includes(CANONICAL), true, 'share fallback must include the canonical URL');
  assert.equal(payload.includes('?'), false);
  assert.equal(payload.includes('#'), false);
}

async function runViewport(browser, base, data, width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    permissions: ['clipboard-read', 'clipboard-write']
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.goto(base + PAGE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#generate-btn');
  await installSpies(page);

  assert.equal(await page.locator('#copy-btn').isVisible(), false, 'Copy stays hidden before Generate');
  assert.equal(await page.locator('#share-btn').isVisible(), false, 'Share stays hidden before Generate');
  await page.evaluate(() => {
    document.getElementById('share-btn').click();
    document.getElementById('copy-btn').click();
  });
  assert.equal((await page.evaluate(() => window.__shareCalls.length)), 0, 'pre-Generate Share must ignore direct trigger');
  assert.equal((await page.evaluate(() => window.__clipboard.length)), 0, 'pre-Generate Copy must ignore direct trigger');
  assert.equal(await page.locator('#nhie-no-repeat').isChecked(), true);
  assert.equal(await page.locator('#nhie-no-repeat-help').innerText(), 'Each statement appears once before the deck reshuffles.');
  assert.equal(await page.locator('label.checkbox-label').innerText(), 'No repeats in this round');
  const sourceBefore = await page.evaluate(() => JSON.stringify(window.GeneratorData.neverHaveIEver));

  for (const [category, size] of COMBOS) {
    const round = await drawRounds(page, category, size);
    const expected = poolFor(data, category).slice().sort();
    assert.equal(round.noticeDuringFirst, false, category + ' notice hidden during round');
    assert.deepEqual(round.first.slice().sort(), expected, category + ' full-round set');
    assert.equal(new Set(round.first).size, size, category + ' unique within round');
    assert.equal(round.noticeText, 'All ' + size + ' statements shown — deck reshuffled');
    assert.equal(round.noticeLive, 'polite');
    if (size > 1) assert.notEqual(round.reshuffledFirst, round.last, category + ' reshuffle avoids immediate repeat');
    assert.equal(round.noticeDuringSecond, false, category + ' notice hidden after reshuffle draw');
    assert.deepEqual(round.second.slice().sort(), expected, category + ' reshuffled round set');
  }

  const sourceAfter = await page.evaluate(() => JSON.stringify(window.GeneratorData.neverHaveIEver));
  assert.equal(sourceAfter, sourceBefore, 'no-repeat draws must not mutate source data');

  await page.selectOption('#prompt-category', 'travel');
  await generate(page);
  const travelPrompt = await currentPrompt(page);
  const toolUsedBeforeFilter = await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'tool_used').length);
  await page.selectOption('#prompt-category', 'skills');
  assert.equal(await page.locator('#nhie-filter-notice').innerText(), 'Category changed. The statement above was from Travel. Generate a new one for the current category.');
  assert.equal(await currentPrompt(page), travelPrompt);
  await page.click('#copy-btn');
  await page.waitForFunction(() => window.__clipboard.length > 0);
  assert.equal(await page.evaluate(() => window.__clipboard[window.__clipboard.length - 1]), travelPrompt);
  await page.selectOption('#prompt-category', 'travel');
  assert.equal(await page.locator('#nhie-filter-notice').isVisible(), false, 'switching back hides the filter notice');
  assert.equal(await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'tool_used').length), toolUsedBeforeFilter);

  await page.selectOption('#prompt-category', 'funny');
  await generate(page);
  await page.locator('#nhie-no-repeat').uncheck();
  assert.equal(await page.locator('#nhie-deck-notice').isVisible(), false);
  const toggleEvents = await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'tool_used').length);
  await page.locator('#nhie-no-repeat').check();
  assert.equal(await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'tool_used').length), toggleEvents);

  await page.click('.clear-btn');
  assert.equal(await page.locator('.history-item').count(), 0);
  await generate(page);
  assert.ok((await currentPrompt(page)).length > 0);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await installSpies(page);
  assert.equal(await page.locator('#result-display').isVisible(), false);
  assert.equal(await page.locator('#nhie-no-repeat').isChecked(), true);
  await generate(page);

  await page.evaluate(() => {
    window.__clipboard = [];
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
  });
  const copyPrompt = await currentPrompt(page);
  await page.click('#copy-btn');
  await page.waitForFunction(() => window.__clipboard.length === 1);
  assert.equal(await page.evaluate(() => window.__clipboard[0]), copyPrompt);
  const copyEvents = await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'));
  assert.equal(copyEvents.length, 1);
  assert.equal(copyEvents[0][2].tool_name, 'never_have_i_ever_generator');
  assert.equal(copyEvents[0][2].copy_target, 'result-content');

  await page.evaluate(() => {
    window.__shareCalls = [];
    window.__clipboard = [];
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
  });
  const sharePrompt = await currentPrompt(page);
  await page.click('#share-btn');
  await page.waitForFunction(() => window.__shareCalls.length === 1);
  const nativePayload = await page.evaluate(() => window.__shareCalls[0]);
  assert.equal(nativePayload.text, sharePrompt);
  assert.equal(nativePayload.url, CANONICAL);
  assert.equal((await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'))).length, 0);

  await page.evaluate(() => {
    window.__clipboard = [];
    window.__toasts = [];
    const originalToast = App.showToast;
    App.showToast = function (message, type) {
      window.__toasts.push({ message, type: type || 'success' });
      return originalToast.call(App, message, type);
    };
    navigator.share = async () => {
      const err = new Error('Share canceled');
      err.name = 'AbortError';
      throw err;
    };
  });
  await page.click('#share-btn');
  await page.waitForTimeout(80);
  assert.equal((await page.evaluate(() => window.__clipboard.length)), 0, 'AbortError must not copy');
  assert.equal((await page.evaluate(() => window.__toasts.some((toast) => toast.type === 'error'))), false);
  assert.equal(await page.locator('#nhie-manual-copy-wrap').isVisible(), false);

  await page.evaluate(() => {
    window.__clipboard = [];
    navigator.share = function () { throw new Error('share threw'); };
  });
  const syncPrompt = await currentPrompt(page);
  await page.click('#share-btn');
  await page.waitForFunction(() => window.__clipboard.length === 1);
  assert.equal(await page.evaluate(() => window.__clipboard[0]), syncPrompt + '\n\n' + CANONICAL);

  await page.evaluate(() => {
    window.__clipboard = [];
    navigator.share = () => Promise.reject(new Error('share failed'));
  });
  const rejectPrompt = await currentPrompt(page);
  await page.click('#share-btn');
  await page.waitForFunction(() => window.__clipboard.length === 1);
  assert.equal(await page.evaluate(() => window.__clipboard[0]), rejectPrompt + '\n\n' + CANONICAL);
  assert.equal((await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'))).length, 0);

  await page.evaluate(() => {
    window.__clipboard = [];
    delete navigator.share;
  });
  const fallbackPrompt = await currentPrompt(page);
  await page.click('#share-btn');
  await page.waitForFunction(() => window.__clipboard.length === 1);
  assert.equal(await page.evaluate(() => window.__clipboard[0]), fallbackPrompt + '\n\n' + CANONICAL);

  await page.evaluate(() => {
    window.__clipboard = [];
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => { throw new Error('denied'); } }
    });
    document.execCommand = () => false;
  });
  const failedCopyPrompt = await currentPrompt(page);
  await page.click('#copy-btn');
  await page.waitForSelector('#nhie-manual-copy-wrap', { state: 'visible' });
  assert.equal(await page.inputValue('#nhie-manual-copy'), failedCopyPrompt);
  assert.equal((await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'))).length, 0);

  await generate(page);
  assert.equal(await page.locator('#nhie-manual-copy-wrap').isVisible(), false);

  await installSpies(page);
  await page.evaluate(() => {
    window.__resolveCopy = null;
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text) => new Promise((resolve) => {
          window.__resolveCopy = () => {
            window.__clipboard.push(text);
            resolve();
          };
        })
      }
    });
  });
  const pendingCopy = await currentPrompt(page);
  await page.click('#copy-btn');
  await page.waitForFunction(() => typeof window.__resolveCopy === 'function');
  await generate(page);
  await page.evaluate(() => window.__resolveCopy());
  await page.waitForFunction(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked').length === 1);
  assert.equal(await page.evaluate(() => window.__clipboard[0]), pendingCopy);

  await page.evaluate(() => {
    window.__clipboard = [];
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
    window.__rejectCopy = null;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => new Promise((_, reject) => { window.__rejectCopy = reject; }) }
    });
    document.execCommand = () => false;
  });
  const lateCopyPrompt = await currentPrompt(page);
  await page.click('#copy-btn');
  await page.waitForFunction(() => typeof window.__rejectCopy === 'function');
  await generate(page);
  const promptAfterLateCopyGenerate = await currentPrompt(page);
  await page.evaluate(() => {
    window.__execCommandCalls = 0;
    document.execCommand = () => {
      window.__execCommandCalls += 1;
      return false;
    };
  });
  await page.evaluate(() => window.__rejectCopy(new Error('denied')));
  await page.waitForTimeout(50);
  assert.equal(await page.locator('#nhie-manual-copy-wrap').isVisible(), false, 'stale copy failure after regenerate must not show the manual box');
  assert.equal(await currentPrompt(page), promptAfterLateCopyGenerate);
  assert.equal(await page.evaluate(() => window.__execCommandCalls), 0, 'stale copy failure after regenerate must not start execCommand');
  assert.equal((await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'))).length, 0);
  void lateCopyPrompt;

  await generate(page);
  await installSpies(page);
  await page.evaluate(() => {
    window.__shareCalls = [];
    window.__rejectShare = null;
    navigator.share = (payload) => {
      window.__shareCalls.push(payload);
      return new Promise((_, reject) => { window.__rejectShare = reject; });
    };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => { throw new Error('denied'); } }
    });
    document.execCommand = () => false;
  });
  const lateSharePrompt = await currentPrompt(page);
  const shareClick = page.click('#share-btn');
  await page.waitForFunction(() => typeof window.__rejectShare === 'function');
  await generate(page);
  const promptAfterLateShareGenerate = await currentPrompt(page);
  await page.evaluate(() => {
    window.__clipboard = [];
    window.__execCommandCalls = 0;
    document.execCommand = () => {
      window.__execCommandCalls += 1;
      return false;
    };
  });
  await page.evaluate(() => window.__rejectShare(new Error('share failed')));
  await shareClick;
  await page.waitForTimeout(50);
  assert.equal((await page.evaluate(() => window.__clipboard.length)), 0, 'stale native Share failure after regenerate must not start fallback copy');
  assert.equal(await page.evaluate(() => window.__execCommandCalls), 0, 'stale native Share failure after regenerate must not start execCommand');
  assert.equal(await page.locator('#nhie-manual-copy-wrap').isVisible(), false, 'stale native Share failure after regenerate must not show the manual box');
  assert.equal(await currentPrompt(page), promptAfterLateShareGenerate);
  assert.equal((await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'))).length, 0);
  void lateSharePrompt;

  await page.goto(base + PAGE + '?utm_source=test&x=1#round', { waitUntil: 'domcontentloaded' });
  await installSpies(page);
  await generate(page);
  await page.click('#share-btn');
  await page.waitForFunction(() => window.__shareCalls.length === 1);
  assert.equal((await page.evaluate(() => window.__shareCalls[0].url)), CANONICAL);

  await page.goto(base + PAGE, { waitUntil: 'domcontentloaded' });
  await installSpies(page);
  await generate(page);
  await page.evaluate(() => {
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
  });
  await page.click('#copy-btn');
  await page.waitForFunction(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked').length === 1);
  await page.click('#share-btn');
  await page.waitForFunction(() => window.__shareCalls.length === 1);
  const ga4Order = await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[0] === 'event').map((entry) => entry[1]));
  assert.deepEqual(ga4Order, ['copy_result_clicked'], 'Share must not add copy_result_clicked after a successful Copy');

  await generate(page);
  await page.evaluate(() => {
    window.__clipboardWrites = [];
    window.__shareCalls = [];
    window.__rejectCopy = null;
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text) => new Promise((resolve, reject) => {
          window.__clipboardWrites.push(text);
          window.__rejectCopy = () => reject(new Error('denied'));
          window.__resolveCopy = () => resolve();
        })
      }
    });
    document.execCommand = () => false;
    navigator.share = async (payload) => { window.__shareCalls.push(payload); };
  });
  await page.click('#copy-btn');
  await page.waitForFunction(() => typeof window.__rejectCopy === 'function');
  await generate(page);
  await page.click('#share-btn');
  await page.waitForFunction(() => window.__shareCalls.length === 1);
  const uiAfterShare = await page.evaluate(() => ({
    hidden: document.getElementById('nhie-manual-copy-wrap').hidden,
    value: document.getElementById('nhie-manual-copy').value,
    label: document.getElementById('nhie-manual-copy-label').textContent
  }));
  await page.evaluate(() => window.__rejectCopy());
  await page.waitForTimeout(50);
  assert.equal(await page.locator('#nhie-manual-copy-wrap').isVisible(), uiAfterShare.hidden === false);
  assert.equal(await page.inputValue('#nhie-manual-copy'), uiAfterShare.value);
  assert.equal(await page.locator('#nhie-manual-copy-label').innerText(), uiAfterShare.label);
  assert.equal((await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'))).length, 0);

  await generate(page);
  await page.evaluate(() => {
    window.__clipboard = [];
    window.__rejectShareFallback = null;
    window.__shareCalls = [];
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
    delete navigator.share;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text) => {
          if (!window.__rejectShareFallback && String(text).includes('\n\n')) {
            return new Promise((_, reject) => {
              window.__rejectShareFallback = () => reject(new Error('denied'));
            });
          }
          window.__clipboard.push(text);
          return Promise.resolve();
        }
      }
    });
    document.execCommand = () => false;
  });
  await page.click('#share-btn');
  await page.waitForFunction(() => typeof window.__rejectShareFallback === 'function');
  await generate(page);
  const newerCopyPrompt = await currentPrompt(page);
  await page.click('#copy-btn');
  await page.waitForFunction((prompt) => window.__clipboard.includes(prompt), newerCopyPrompt);
  const uiAfterCopy = await page.evaluate(() => ({
    hidden: document.getElementById('nhie-manual-copy-wrap').hidden,
    value: document.getElementById('nhie-manual-copy').value
  }));
  await page.evaluate(() => window.__rejectShareFallback());
  await page.waitForTimeout(50);
  assert.equal(await page.locator('#nhie-manual-copy-wrap').isVisible(), uiAfterCopy.hidden === false);
  assert.equal(await page.inputValue('#nhie-manual-copy'), uiAfterCopy.value);
  assert.equal((await page.evaluate((prompt) => window.__clipboard.includes(prompt), newerCopyPrompt)), true);
  assert.equal((await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'))).length, 1);

  async function assertStaleNativeShareDoesNotFallback(withRegenerate) {
    await page.goto(base + PAGE, { waitUntil: 'domcontentloaded' });
    await installSpies(page);
    await generate(page);
    await page.evaluate(() => {
      window.__clipboard = [];
      window.__shareCalls = [];
      window.__rejectShare = null;
      window.__gtagEvents = [];
      window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
      navigator.share = (payload) => {
        window.__shareCalls.push(payload);
        return new Promise((_, reject) => { window.__rejectShare = reject; });
      };
    });
    const pendingShare = page.click('#share-btn');
    await page.waitForFunction(() => typeof window.__rejectShare === 'function');
    if (withRegenerate) await generate(page);
    const copyPromptNow = await currentPrompt(page);
    await page.click('#copy-btn');
    await page.waitForFunction((prompt) => window.__clipboard.includes(prompt), copyPromptNow);
    const clipboardAfterCopy = await page.evaluate(() => window.__clipboard.slice());
    const uiAfterNewerCopy = await page.evaluate(() => ({
      hidden: document.getElementById('nhie-manual-copy-wrap').hidden,
      value: document.getElementById('nhie-manual-copy').value
    }));
    await page.evaluate(() => window.__rejectShare(new Error('share failed')));
    await pendingShare;
    await page.waitForTimeout(50);
    assert.deepEqual(await page.evaluate(() => window.__clipboard.slice()), clipboardAfterCopy, 'stale native Share must not start fallback copy');
    assert.equal(await page.locator('#nhie-manual-copy-wrap').isVisible(), uiAfterNewerCopy.hidden === false);
    assert.equal(await page.inputValue('#nhie-manual-copy'), uiAfterNewerCopy.value);
    assert.equal((await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'))).length, 1);
  }
  await assertStaleNativeShareDoesNotFallback(false);
  await assertStaleNativeShareDoesNotFallback(true);

  await page.goto(base + PAGE, { waitUntil: 'domcontentloaded' });
  await installSpies(page);
  await generate(page);
  await page.evaluate(() => {
    window.__clipboard = [];
    window.__shareCalls = [];
    window.__rejectShare = null;
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
    navigator.share = (payload) => {
      window.__shareCalls.push(payload);
      return new Promise((_, reject) => { window.__rejectShare = reject; });
    };
  });
  const firstSharePrompt = await currentPrompt(page);
  const firstShareClick = page.click('#share-btn');
  await page.waitForFunction(() => typeof window.__rejectShare === 'function');
  await generate(page);
  const secondSharePrompt = await currentPrompt(page);
  await page.evaluate(() => {
    window.__rejectShareFirst = window.__rejectShare;
    window.__rejectShare = null;
    navigator.share = (payload) => {
      window.__shareCalls.push(payload);
      return new Promise((_, reject) => { window.__rejectShare = reject; });
    };
  });
  const secondShareClick = page.click('#share-btn');
  await page.waitForFunction(() => window.__shareCalls.length === 2);
  assert.equal((await page.evaluate(() => window.__shareCalls[0].text)), firstSharePrompt);
  assert.equal((await page.evaluate(() => window.__shareCalls[1].text)), secondSharePrompt);
  await page.evaluate(() => window.__rejectShareFirst(new Error('share failed')));
  await firstShareClick;
  await page.waitForTimeout(50);
  assert.equal((await page.evaluate(() => window.__clipboard.length)), 0, 'stale Share must not copy after a newer Share starts');
  assert.equal(await page.locator('#nhie-manual-copy-wrap').isVisible(), false);
  await page.evaluate(() => window.__rejectShare(new Error('share failed')));
  await secondShareClick;
  await page.waitForFunction(() => window.__clipboard.length === 1);
  assert.equal(await page.evaluate(() => window.__clipboard[0]), secondSharePrompt + '\n\n' + CANONICAL);
  assert.equal((await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'))).length, 0);

  await page.goto(base + PAGE, { waitUntil: 'domcontentloaded' });
  await installSpies(page);
  await generate(page);
  await page.evaluate(() => {
    window.__clipboard = [];
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
    window.__rejectCopy = null;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text) => new Promise((resolve, reject) => {
          window.__pendingCopyText = text;
          window.__rejectCopy = () => reject(new Error('denied'));
          window.__resolveCopy = () => {
            window.__clipboard.push(text);
            resolve();
          };
        })
      }
    });
    document.execCommand = () => false;
  });
  const firstCopyPrompt = await currentPrompt(page);
  await page.click('#copy-btn');
  await page.waitForFunction(() => typeof window.__rejectCopy === 'function');
  await generate(page);
  const secondCopyPrompt = await currentPrompt(page);
  await page.evaluate(() => {
    window.__rejectCopyFirst = window.__rejectCopy;
    window.__rejectCopy = null;
  });
  await page.click('#copy-btn');
  await page.waitForFunction((prompt) => window.__pendingCopyText === prompt, secondCopyPrompt);
  await page.evaluate(() => window.__rejectCopyFirst());
  await page.waitForTimeout(50);
  assert.equal(await page.locator('#nhie-manual-copy-wrap').isVisible(), false, 'stale Copy failure must not show the manual box after a newer Copy');
  await page.evaluate(() => window.__resolveCopy());
  await page.waitForFunction(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked').length === 1);
  assert.equal(await page.evaluate(() => window.__clipboard[window.__clipboard.length - 1]), secondCopyPrompt);
  assert.equal((await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'))).length, 1);
  void firstCopyPrompt;

  await page.goto(base + PAGE, { waitUntil: 'domcontentloaded' });
  await installSpies(page);
  await page.selectOption('#prompt-category', 'skills');
  await generate(page);
  const displayedBeforeFilter = await currentPrompt(page);
  await forceDisplayedFirstShuffle(page, displayedBeforeFilter);
  await page.selectOption('#prompt-category', 'all');
  await generate(page);
  const firstAfterFilter = await currentPrompt(page);
  assert.notEqual(firstAfterFilter, displayedBeforeFilter, 'filter switch must avoid the prompt still on screen');
  const allPool = poolFor(data, 'all');
  const filterRound = await drawRemainingRound(page, allPool.length);
  assert.equal(filterRound[0], firstAfterFilter);
  assert.equal(new Set(filterRound).size, allPool.length);
  assert.deepEqual(filterRound.slice().sort(), allPool.slice().sort());
  await restoreShuffle(page);

  await page.goto(base + PAGE, { waitUntil: 'domcontentloaded' });
  await installSpies(page);
  await page.selectOption('#prompt-category', 'travel');
  await generate(page);
  const displayedBeforeToggle = await currentPrompt(page);
  await page.locator('#nhie-no-repeat').uncheck();
  await page.locator('#nhie-no-repeat').check();
  await forceDisplayedFirstShuffle(page, displayedBeforeToggle);
  await generate(page);
  const firstAfterToggle = await currentPrompt(page);
  assert.notEqual(firstAfterToggle, displayedBeforeToggle, 're-enabling No-Repeat must avoid the prompt still on screen');
  const travelPool = poolFor(data, 'travel');
  const toggleRound = await drawRemainingRound(page, travelPool.length);
  assert.equal(toggleRound[0], firstAfterToggle);
  assert.equal(new Set(toggleRound).size, travelPool.length);
  assert.deepEqual(toggleRound.slice().sort(), travelPool.slice().sort());
  await restoreShuffle(page);

  await page.evaluate(() => {
    window.LetsRandomizeNeverHaveIEver.draw = function () { throw new Error('draw failed'); };
  });
  const historyBefore = await page.locator('.history-item').count();
  const toolUsedBefore = await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'tool_used').length);
  await generate(page);
  assert.equal(await page.locator('#nhie-no-repeat').count(), 0, 'draw adapter throw removes No-Repeat UI');
  assert.equal(await page.locator('.history-item').count(), Math.min(historyBefore + 1, 10));
  assert.equal(await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'tool_used').length), toolUsedBefore + 1);

  await page.goto(base + PAGE, { waitUntil: 'domcontentloaded' });
  await installSpies(page);
  await generate(page);
  await page.evaluate(() => {
    window.LetsRandomizeNeverHaveIEver.afterGenerate = function () { throw new Error('afterGenerate failed'); };
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
  });
  const historyHook = await page.locator('.history-item').count();
  await generate(page);
  assert.equal(await page.locator('.history-item').count(), Math.min(historyHook + 1, 10));
  assert.equal(await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'tool_used').length), 1);

  await page.goto(base + PAGE, { waitUntil: 'domcontentloaded' });
  await installSpies(page);
  await generate(page);
  await page.evaluate(() => {
    window.__clipboard = [];
    window.__shareCalls = [];
    navigator.share = async (payload) => { window.__shareCalls.push(payload); };
    window.LetsRandomizeNeverHaveIEver.share = function () { throw new Error('share adapter failed'); };
  });
  const adapterThrowPrompt = await currentPrompt(page);
  await page.click('#share-btn');
  await page.waitForSelector('#nhie-manual-copy-wrap', { state: 'visible' });
  assert.equal((await page.evaluate(() => window.__shareCalls.length)), 0, 'share adapter throw must not start a second native share');
  assert.equal((await page.evaluate(() => window.__clipboard.length)), 0, 'share adapter throw must not write the clipboard');
  assert.equal(await page.inputValue('#nhie-manual-copy'), adapterThrowPrompt + '\n\n' + CANONICAL);

  await page.goto(base + PAGE, { waitUntil: 'domcontentloaded' });
  await installSpies(page);
  await page.selectOption('#prompt-category', 'general');
  const generalPool = poolFor(data, 'general');
  await page.evaluate((size) => {
    for (let i = 0; i < size; i += 1) document.getElementById('generate-btn').click();
  }, generalPool.length);
  const lastGeneral = await currentPrompt(page);
  await page.evaluate((displayed) => {
    RandomEngine.randomShuffle = function (pool) {
      const copy = pool.slice();
      const idx = copy.indexOf(displayed);
      if (idx > 0) {
        const tmp = copy[0];
        copy[0] = copy[idx];
        copy[idx] = tmp;
      } else if (idx === -1 && copy.length > 1) {
        copy[0] = displayed;
      }
      return copy;
    };
  }, lastGeneral);
  await generate(page);
  const swappedFirst = await currentPrompt(page);
  assert.notEqual(swappedFirst, lastGeneral, 'reshuffle must swap rather than repeat the displayed prompt');
  const forcedRound = [swappedFirst];
  const rest = await page.evaluate((size) => {
    const drawn = [];
    for (let i = 1; i < size; i += 1) {
      document.getElementById('generate-btn').click();
      drawn.push(document.getElementById('result-content').textContent.trim());
    }
    return drawn;
  }, generalPool.length);
  forcedRound.push(...rest);
  assert.deepEqual(forcedRound.slice().sort(), generalPool.slice().sort(), 'swap-on-reshuffle must not drop items');

  await page.locator('#nhie-no-repeat').focus();
  const toggleFocus = await page.evaluate(() => {
    const el = document.getElementById('nhie-no-repeat');
    const style = getComputedStyle(el);
    return { outline: style.outlineStyle, width: style.outlineWidth, shadow: style.boxShadow };
  });
  assert.equal(toggleFocus.outline !== 'none' || toggleFocus.shadow !== 'none', true, 'No-Repeat toggle focus must be visible');
  await page.locator('#prompt-category').focus();
  const selectFocus = await page.evaluate(() => {
    const el = document.getElementById('prompt-category');
    const style = getComputedStyle(el);
    return { outline: style.outlineStyle, width: style.outlineWidth, border: style.borderColor, shadow: style.boxShadow };
  });
  assert.equal(
    selectFocus.outline !== 'none' || selectFocus.shadow !== 'none' || selectFocus.border !== 'rgb(209, 213, 219)',
    true,
    'category select focus must be visible'
  );
  const helpColor = await page.locator('#nhie-no-repeat-help').evaluate((el) => getComputedStyle(el).color);
  assert.equal(helpColor, 'rgb(75, 85, 99)');
  assert.ok(contrastRatio('#4b5563', '#ffffff') >= 4.5, 'help text contrast');
  assert.equal(await page.locator('#nhie-deck-notice').getAttribute('aria-live'), 'polite');

  fs.mkdirSync(ARTIFACTS, { recursive: true });
  await page.goto(base + PAGE, { waitUntil: 'domcontentloaded' });
  await generate(page);
  const shot = path.join(ARTIFACTS, width === 1440 ? 'nhie-desktop-1440x900.png' : 'nhie-mobile-390x844.png');
  await page.screenshot({ path: shot, fullPage: false });
  const overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) <= document.documentElement.clientWidth + 1);
  assert.equal(overflow, true, width + ' horizontal overflow');
  assert.equal(errors.length, 0, errors.join(' | '));
  await context.close();
}

async function runAdapterMissing(browser, base) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.route('**/tools/never-have-i-ever-generator/', async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    body = body.replace(/<script>\s*\(function \(\) \{\s*'use strict';[\s\S]*?<\/script>\s*<\/body>/, '</body>');
    await route.fulfill({ response, body, headers: { ...response.headers(), 'content-type': 'text/html; charset=utf-8' } });
  });
  await page.goto(base + PAGE, { waitUntil: 'domcontentloaded' });
  await installSpies(page);
  assert.equal(await page.locator('#nhie-no-repeat').count(), 0, 'No-Repeat UI stays hidden if the page script does not initialize');
  assert.equal(await page.locator('#copy-btn').getAttribute('data-copy-target'), 'result-content');
  await generate(page);
  const prompt = await currentPrompt(page);
  await page.evaluate(() => {
    window.__shareCalls = [];
    window.__clipboard = [];
    navigator.share = async (payload) => { window.__shareCalls.push(payload); };
  });
  await page.click('#share-btn');
  await page.waitForTimeout(80);
  const clipboard = await page.evaluate(() => window.__clipboard.slice());
  const manualVisible = await page.locator('#nhie-manual-copy-wrap').isVisible();
  assert.equal((await page.evaluate(() => window.__shareCalls.length)), 0, 'missing adapter must not call native share');
  if (clipboard.length) {
    assert.equal(clipboard[0], prompt + '\n\n' + CANONICAL);
    assert.notEqual(clipboard[0], CANONICAL);
  } else {
    assert.equal(manualVisible, true);
    assert.equal(await page.inputValue('#nhie-manual-copy'), prompt + '\n\n' + CANONICAL);
  }
  await context.close();
}

async function runMidInitThrow(browser, base) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const original = Node.prototype.insertBefore;
    Node.prototype.insertBefore = function (node, child) {
      if (node && node.id === 'nhie-no-repeat-wrap') throw new Error('forced mid-init throw');
      return original.call(this, node, child);
    };
  });
  await page.goto(base + PAGE, { waitUntil: 'domcontentloaded' });
  await installSpies(page);
  assert.equal(await page.evaluate(() => window.LetsRandomizeNeverHaveIEver == null), true);
  assert.equal(await page.locator('#nhie-no-repeat').count(), 0);
  assert.equal(await page.locator('#copy-btn').getAttribute('data-copy-target'), 'result-content');
  await generate(page);
  await page.click('#copy-btn');
  await page.waitForFunction(() => window.__clipboard.length === 1);
  assert.equal(await page.evaluate(() => window.__clipboard[0]), await currentPrompt(page));
  await page.evaluate(() => {
    window.__clipboard = [];
    delete navigator.share;
  });
  await assertShareNotBareUrl(page);
  await context.close();
}

async function runCacheMix(browser, label, overrides) {
  const { server, base } = await startServer(overrides);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  try {
    await page.goto(base + PAGE + '?utm_source=cache#mix', { waitUntil: 'domcontentloaded' });
    await installSpies(page);
    await generate(page);
    const prompt = await currentPrompt(page);
    assert.ok(prompt.length > 0, label + ' generate');
    await page.evaluate(() => {
      window.__clipboard = [];
      window.__shareCalls = [];
      delete navigator.share;
    });
    await page.click('#share-btn');
    await page.waitForTimeout(100);
    const clipboard = await page.evaluate(() => window.__clipboard.slice());
    const manualCount = await page.locator('#nhie-manual-copy').count();
    const manualVisible = manualCount ? await page.locator('#nhie-manual-copy-wrap').isVisible() : false;
    const manualValue = manualVisible ? await page.inputValue('#nhie-manual-copy') : '';
    const payload = clipboard[clipboard.length - 1] || manualValue;
    assert.ok(payload, label + ' share produced no payload');
    assert.notEqual(payload, CANONICAL, label + ' must not copy a bare URL');
    assert.notEqual(payload, page.url(), label + ' must not copy window.location.href');
    assert.equal(payload.includes(prompt), true, label + ' payload must include the prompt');
    assert.equal(payload.includes('https://letsrandomize.org/tools/never-have-i-ever-generator/'), true, label + ' payload must include canonical URL');
    console.log(JSON.stringify({ cache: label, result: 'pass', payloadPreview: payload.slice(0, 80) }));
  } finally {
    await context.close();
    server.close();
  }
}

async function runOtherPages(browser, base) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  for (const [url, toolName] of OTHER_PAGES) {
    await page.goto(base + url, { waitUntil: 'domcontentloaded' });
    await installSpies(page);
    await page.click('#generate-btn');
    await page.waitForSelector('#result-display', { state: 'visible' });
    const text = (await page.locator('#result-content').innerText()).trim();
    assert.ok(text.length > 0, url + ' generated empty');
    const toolUsed = await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'tool_used'));
    assert.equal(toolUsed.length, 1, url + ' tool_used');
    assert.equal(toolUsed[0][2].tool_name, toolName);
    if (await page.locator('[data-copy-target]').count()) {
      await page.click('[data-copy-target]');
      await page.waitForTimeout(50);
      const copied = await page.evaluate(() => window.__clipboard[window.__clipboard.length - 1]);
      assert.ok(copied && copied.length > 0, url + ' copy');
    } else if (await page.locator('#copy-btn').count()) {
      await page.click('#copy-btn');
      await page.waitForTimeout(50);
    }
    await page.evaluate(() => {
      window.__shareCalls = [];
      navigator.share = async (payload) => { window.__shareCalls.push(payload); };
    });
    if (await page.locator('#share-btn').count()) {
      await page.click('#share-btn');
      await page.waitForTimeout(50);
      const shareCalls = await page.evaluate(() => window.__shareCalls);
      assert.equal(shareCalls.length, 1, url + ' share');
    }
    assert.equal(await page.locator('#nhie-no-repeat').count(), 0, url + ' must not gain NHIE controls');
  }
  await context.close();
}

async function main() {
  const data = loadGeneratorData();
  const { server, base } = await startServer();
  const browser = await chromium.launch({ headless: true });
  const oldHtml = gitShow('public/tools/never-have-i-ever-generator/index.html');
  const oldPromptJs = gitShow('public/assets/js/prompt-generators.js');
  const oldDataJs = gitShow('public/assets/js/generator-data.js');
  try {
    await runViewport(browser, base, data, 1440, 900);
    await runViewport(browser, base, data, 390, 844);
    await runAdapterMissing(browser, base);
    await runMidInitThrow(browser, base);
    await runCacheMix(browser, 'old-html-new-js', {
      '/tools/never-have-i-ever-generator/index.html': oldHtml
    });
    await runCacheMix(browser, 'new-html-old-js', {
      '/assets/js/prompt-generators.js': oldPromptJs,
      '/assets/js/generator-data.js': oldDataJs
    });
    await runOtherPages(browser, base);
    console.log(JSON.stringify({ result: 'pass', viewports: ['1440x900', '390x844'] }, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
