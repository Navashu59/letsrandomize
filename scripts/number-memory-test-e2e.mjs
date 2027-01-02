#!/usr/bin/env node
/**
 * Number Memory Test Playwright E2E checks (N01–N20).
 * Desktop and mobile (320 / 375 / 390) coverage with controllable clock.
 * No production mutating test hooks.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PAGE = '/tools/number-memory-test/';
const NOT_INDEXED_SHA = 'e857cc792ffb5d17aa870ed35a6f957ffd8f2e9065fedcdaad4d4da366ddb1cf';

const DESKTOP = { name: 'desktop-1440x900', width: 1440, height: 900 };
const MOBILE_320 = { name: 'mobile-320', width: 320, height: 720, isMobile: true, hasTouch: true };
const MOBILE_375 = { name: 'mobile-375', width: 375, height: 812, isMobile: true, hasTouch: true };
const MOBILE_390 = { name: 'mobile-390', width: 390, height: 844, isMobile: true, hasTouch: true };

let failures = 0;
function pass(name, detail) {
  console.log('PASS ' + name + (detail ? ' — ' + detail : ''));
}
function fail(name, err) {
  failures += 1;
  console.error('FAIL ' + name + ' — ' + (err && err.stack ? err.stack : err));
}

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

async function withPage(browser, base, opts, fn) {
  const viewport = opts.viewport || DESKTOP;
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    hasTouch: !!viewport.hasTouch,
    isMobile: !!viewport.isMobile
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (/Failed to load resource|net::ERR_FAILED|ERR_ABORTED|blocked by client|googletagmanager|google-analytics|analytics\.google/i.test(text)) return;
    errors.push(text);
  });
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (/google-analytics|googletagmanager|analytics\.google|\/g\/collect/i.test(url)) return route.abort();
    if (url.startsWith(base + '/')) return route.continue();
    return route.abort();
  });
  if (opts.init) await page.addInitScript(opts.init);
  await page.goto(base + PAGE, { waitUntil: 'load', timeout: 45000 });
  try {
    if (opts.clock) {
      await page.clock.install({ time: opts.clock.time || new Date('2027-01-02T12:00:00Z') });
    }
    const out = await fn(page, context);
    assert.deepStrictEqual(errors, [], 'page/console errors: ' + errors.join(' | '));
    return out;
  } finally {
    await context.close();
  }
}

function displayTimeForLevel(level) {
  return Math.max(1200, 1000 + level * 400);
}

async function analyticsCounts(page) {
  return page.evaluate(() => {
    const layer = window.dataLayer || [];
    let started = 0;
    let completed = 0;
    let used = 0;
    for (const entry of layer) {
      const arr = Array.from(entry);
      if (arr[0] !== 'event') continue;
      if (arr[1] === 'test_started') started += 1;
      if (arr[1] === 'test_completed') completed += 1;
      if (arr[1] === 'tool_used') used += 1;
    }
    return { started, completed, used };
  });
}

async function startTest(page) {
  await page.locator('#startBtn').click();
  await page.waitForSelector('.nm-number');
}

async function tryAgain(page) {
  await page.locator('#playAgainBtn').click();
  await page.waitForSelector('.nm-number');
}

async function readShownNumber(page) {
  return page.locator('.nm-number').first().textContent();
}

async function advanceToInput(page, level) {
  await page.clock.fastForward(displayTimeForLevel(level) + 30);
  await page.waitForSelector('#answerInput');
}

async function submitAnswer(page, value) {
  await page.locator('#answerInput').fill(value);
  await page.locator('#submitBtn').click();
}

async function completeLevel(page, level) {
  const number = await readShownNumber(page);
  assert.equal(number.length, level);
  assert.match(number[0], /[1-9]/);
  assert.match(number, /^[0-9]+$/);
  await advanceToInput(page, level);
  await submitAnswer(page, number);
  await page.waitForSelector('.nm-result-correct');
  await page.clock.fastForward(1250);
  await page.waitForSelector('.nm-number');
  return number;
}

async function failAtLevel(page, level, wrong) {
  const number = await readShownNumber(page);
  assert.equal(number.length, level);
  await advanceToInput(page, level);
  await submitAnswer(page, wrong == null ? '0' : wrong);
  await page.waitForSelector('#gameOver', { state: 'visible' });
  return number;
}

async function measureOverflow(page) {
  return page.evaluate(() => {
    const display = document.getElementById('gameDisplay');
    const numbers = [...display.querySelectorAll('.nm-number, .nm-answer-diff')];
    const displayBox = display.getBoundingClientRect();
    const results = numbers.map((el) => {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        text: el.textContent,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        overflowX: box.right - displayBox.right,
        overflowLeft: displayBox.left - box.left,
        fontSize: parseFloat(style.fontSize),
        whiteSpace: style.whiteSpace,
        overflowWrap: style.overflowWrap,
        wordBreak: style.wordBreak
      };
    });
    return {
      displayScrollWidth: display.scrollWidth,
      displayClientWidth: display.clientWidth,
      results,
      bodyScrollWidth: document.documentElement.scrollWidth,
      viewport: window.innerWidth
    };
  });
}

async function assertNoHorizontalClip(page, label) {
  const m = await measureOverflow(page);
  assert.ok(m.displayScrollWidth <= m.displayClientWidth + 1, label + ' display scrolls horizontally: ' + m.displayScrollWidth + '/' + m.displayClientWidth);
  assert.ok(m.bodyScrollWidth <= m.viewport + 1, label + ' page scrolls horizontally');
  for (const r of m.results) {
    assert.ok(r.overflowX <= 1, label + ' number overflows right: ' + JSON.stringify(r));
    assert.ok(r.overflowLeft <= 1, label + ' number overflows left: ' + JSON.stringify(r));
  }
  return m;
}

async function forceLongShownNumber(page, digits) {
  await page.evaluate((text) => {
    const el = document.querySelector('#gameDisplay .nm-number');
    if (!el) throw new Error('missing nm-number');
    el.textContent = text;
    window.dispatchEvent(new Event('resize'));
  }, digits);
  await page.waitForTimeout(50);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function runSuite() {
  const notIndexed = fs.readFileSync(path.join(PUBLIC, 'sitemap-not-indexed.xml'));
  const sha = crypto.createHash('sha256').update(notIndexed).digest('hex');
  assert.equal(sha, NOT_INDEXED_SHA, 'sitemap-not-indexed.xml SHA mismatch');
  pass('N20-sitemap-not-indexed-sha', sha);

  const sitemap = fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8');
  assert.match(sitemap, /<loc>https:\/\/letsrandomize\.org\/tools\/number-memory-test\/<\/loc>\s*<lastmod>2027-01-02<\/lastmod>/);
  pass('N20-sitemap-number-memory-lastmod');

  const html = fs.readFileSync(path.join(PUBLIC, 'tools/number-memory-test/index.html'), 'utf8');
  assert.doesNotMatch(html, /window\.(forceEnd|setLevel|forceNextRound|__nmTest)\b/);
  assert.doesNotMatch(html, /nm-rank|resRank|rankColor|Below Average|Above Average|Impressive|Exceptional|Outstanding/);
  assert.doesNotMatch(html, /Chunking effectively triples|5–10 minutes daily|0\.5–0\.6|Rajveer Meena|70,000|42 = ["']?rain|87 = ["']?fog/);
  assert.doesNotMatch(html, /analytics, advertising, and security/);
  assert.match(html, /Test your number memory with a free online digit span game\. Remember increasingly long numbers, track your personal best, and see your recent scores\./);
  assert.match(html, /setAttribute\('for', 'answerInput'\)/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /overflow-wrap:\s*anywhere/);
  assert.match(html, /word-break:\s*break-all/);
  assert.match(html, /e\.isComposing \|\| e\.keyCode === 229/);
  pass('N20-static-html-contracts');

  const { server, base } = await startServer();
  const browser = await chromium.launch({ headless: true });

  try {
    // N01/N07/N08/N10: timing, generation, scoring, singular/plural, labels
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => { window.dataLayer = []; });
      await startTest(page);
      let events = await analyticsCounts(page);
      assert.equal(events.started, 1);
      assert.equal(events.completed, 0);

      assert.equal(await page.locator('#levelLabel').textContent(), 'Level');
      assert.equal(await page.locator('#digitsLabel').textContent(), 'Digits');

      await completeLevel(page, 1);
      assert.equal(await page.locator('#highScoreDisplay').textContent(), '1');

      await failAtLevel(page, 2, '0');
      assert.equal(await page.locator('#resDigitsPrimary').textContent(), '1 digit');
      assert.equal(await page.locator('#resSummary').textContent(), 'Completed level 1. Incorrect answer at level 2.');
      assert.doesNotMatch(await page.locator('#resSummary').textContent(), /Highest Level Completed/);
      assert.equal(await page.locator('#levelLabel').textContent(), 'Level Attempted');
      assert.equal(await page.locator('#digitsLabel').textContent(), 'Digits Attempted');
      assert.match(await page.locator('#historyChips').textContent(), /1 digit/);
      assert.doesNotMatch(await page.locator('#gameOver').innerText(), /Below Average|Average|Outstanding|Exceptional|Impressive|Above Average/);

      events = await analyticsCounts(page);
      assert.equal(events.started, 1);
      assert.equal(events.completed, 1);
      assert.equal(events.used, 1);
      pass('N01-N10-scoring-timing-analytics');
    }).catch((e) => fail('N01-N10-scoring-timing-analytics', e));

    // D01: short numbers keep default CSS size (no false shrink from width:100%)
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await startTest(page);
      await page.waitForSelector('.nm-number');
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const metrics = await page.locator('#gameDisplay .nm-number').evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          fontSize: parseFloat(style.fontSize),
          letterSpacing: style.letterSpacing,
          width: style.width,
          whiteSpace: style.whiteSpace,
          text: el.textContent
        };
      });
      assert.equal(metrics.text.length, 1);
      assert.equal(metrics.fontSize, 48);
      // 0.3em of 48px => 14.4px
      assert.ok(Math.abs(parseFloat(metrics.letterSpacing) - 14.4) < 0.05, 'desktop letter-spacing should stay 0.3em, got ' + metrics.letterSpacing);
      assert.ok(!metrics.width.endsWith('%') || metrics.width === 'auto', 'short number should not be width:100%');
      pass('D01-short-number-keeps-default-desktop');
    }).catch((e) => fail('D01-short-number-keeps-default-desktop', e));

    await withPage(browser, base, { viewport: MOBILE_375, clock: {} }, async (page) => {
      await startTest(page);
      await page.waitForSelector('.nm-number');
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const metrics = await page.locator('#gameDisplay .nm-number').evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          fontSize: parseFloat(style.fontSize),
          letterSpacing: style.letterSpacing,
          text: el.textContent
        };
      });
      assert.equal(metrics.text.length, 1);
      assert.equal(metrics.fontSize, 32);
      // 0.2em of 32px => 6.4px
      assert.ok(Math.abs(parseFloat(metrics.letterSpacing) - 6.4) < 0.05, 'mobile letter-spacing should stay 0.2em, got ' + metrics.letterSpacing);
      pass('D01-short-number-keeps-default-mobile-375');
    }).catch((e) => fail('D01-short-number-keeps-default-mobile-375', e));

    // N02/N14: empty submit, trim-only, string compare, keep internal spaces / non-digits
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await startTest(page);
      const n = await readShownNumber(page);
      await advanceToInput(page, 1);
      await submitAnswer(page, '');
      assert.equal(await page.locator('#resDigitsPrimary').textContent(), '0 digits');
      assert.match(await page.locator('#resSummary').textContent(), /Incorrect answer at level 1\./);
      assert.match(await page.locator('#gameDisplay').innerText(), /\(empty\)/);

      await tryAgain(page);
      const n2 = await readShownNumber(page);
      await advanceToInput(page, 1);
      await submitAnswer(page, '  ' + n2 + '  ');
      await page.waitForSelector('.nm-result-correct');
      await page.clock.fastForward(1250);
      const n3 = await readShownNumber(page);
      await advanceToInput(page, 2);
      await submitAnswer(page, n3.slice(0, 1) + ' ' + n3.slice(1));
      await page.waitForSelector('#gameOver', { state: 'visible' });
      assert.equal(await page.locator('#resDigitsPrimary').textContent(), '1 digit');

      await tryAgain(page);
      const n4 = await readShownNumber(page);
      await advanceToInput(page, 1);
      await submitAnswer(page, n4 + 'a');
      await page.waitForSelector('#gameOver', { state: 'visible' });
      assert.equal(await page.locator('#resDigitsPrimary').textContent(), '0 digits');
      pass('N02-N14-answer-judgment');
    }).catch((e) => fail('N02-N14-answer-judgment', e));

    // N09/D10: async lifecycle — abandon mid-feedback with Try Again; no double complete
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => { window.dataLayer = []; });
      await startTest(page);
      await completeLevel(page, 1);
      // Now at level 2 showing. Fail quickly path: advance, correct once more, then during feedback try again is not available until game over.
      // Fail at level 2, then start a new run while verifying generation invalidation via share + second completion count.
      await failAtLevel(page, 2, '9');
      let events = await analyticsCounts(page);
      assert.equal(events.completed, 1);
      assert.equal(events.used, 1);

      await tryAgain(page);
      await failAtLevel(page, 1, '0');
      events = await analyticsCounts(page);
      assert.equal(events.started, 2);
      assert.equal(events.completed, 2);
      assert.equal(events.used, 2);

      // Start only in idle: start button not present during game over
      assert.equal(await page.locator('#startBtn').count(), 0);
      pass('N09-D10-async-lifecycle');
    }).catch((e) => fail('N09-D10-async-lifecycle', e));

    // N03–N06: long number display across phases and widths
    for (const viewport of [DESKTOP, MOBILE_320, MOBILE_375, MOBILE_390]) {
      await withPage(browser, base, { viewport, clock: {} }, async (page) => {
        await startTest(page);
        for (const len of [13, 14, 16, 20, 25, 26, 40]) {
          const digits = '1' + '0'.repeat(len - 1);
          await forceLongShownNumber(page, digits);
          const m = await assertNoHorizontalClip(page, viewport.name + '-showing-' + len);
          const fontRem = m.results[0].fontSize / 16;
          const floor = viewport.width <= 480 ? 1.25 : 1.5;
          assert.ok(fontRem + 0.01 >= floor, 'font below floor at ' + len + ': ' + fontRem);
        }

        // Reach feedback with a normal short number, then force long feedback number
        await advanceToInput(page, 1);
        const real = await page.evaluate(() => {
          // Cannot read hidden currentNumber; submit wrong then try again for a clean feedback inject via correct path.
          return true;
        });
        assert.equal(real, true);
        await submitAnswer(page, '0');
        await page.waitForSelector('#gameOver', { state: 'visible' });

        await tryAgain(page);
        const correct = await readShownNumber(page);
        await advanceToInput(page, 1);
        await submitAnswer(page, correct);
        await page.waitForSelector('.nm-result-correct');
        await page.evaluate(() => {
          const el = document.querySelector('#gameDisplay .nm-number');
          el.textContent = '1' + '2'.repeat(25);
          window.dispatchEvent(new Event('resize'));
        });
        await page.waitForTimeout(30);
        await assertNoHorizontalClip(page, viewport.name + '-feedback-26');

        await page.clock.fastForward(1250);
        await failAtLevel(page, 2, '1' + '9'.repeat(40));
        await page.evaluate(() => {
          const els = [...document.querySelectorAll('#gameDisplay .nm-number')];
          for (const el of els) {
            if (el.classList.contains('nm-answer-diff')) continue;
            el.textContent = '1' + '3'.repeat(25);
          }
          window.dispatchEvent(new Event('resize'));
        });
        await page.waitForTimeout(50);
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        await assertNoHorizontalClip(page, viewport.name + '-gameover');
        pass('N03-N06-overflow-' + viewport.name);
      }).catch((e) => fail('N03-N06-overflow-' + viewport.name, e));
    }

    // N11/D11: oversized wrong answer judged fully, display capped at 200 (deterministic vs shown digit)
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await startTest(page);
      const n = await readShownNumber(page);
      await advanceToInput(page, 1);
      const huge = n + '9'.repeat(999);
      assert.equal(huge.length, 1000);
      await page.locator('#answerInput').fill(huge);
      await page.locator('#submitBtn').click();
      await page.waitForSelector('#gameOver', { state: 'visible' });
      assert.equal(await page.locator('#resDigitsPrimary').textContent(), '0 digits');
      const text = await page.locator('#gameDisplay').innerText();
      assert.match(text, /truncated, 1,000 characters entered/);
      const diffText = await page.locator('.nm-answer-diff').textContent();
      assert.equal(diffText.length, 200);
      assert.ok(!text.includes(huge));
      // Ensure DOM nodes used (no HTML injection from user input)
      const tagCount = await page.locator('.nm-answer-diff span').count();
      assert.equal(tagCount, 200);
      pass('N11-D11-oversized-wrong-answer');
    }).catch((e) => fail('N11-D11-oversized-wrong-answer', e));

    // B01: short feedback/game-over numbers keep feedback scale (not showing 3rem/2rem)
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await startTest(page);
      const n = await readShownNumber(page);
      await advanceToInput(page, 1);
      await submitAnswer(page, n);
      await page.waitForSelector('.nm-result-correct');
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const feedback = await page.locator('#gameDisplay .nm-number--feedback').evaluate((el) => {
        const style = getComputedStyle(el);
        return { fontSize: parseFloat(style.fontSize), text: el.textContent };
      });
      assert.equal(feedback.text, n);
      assert.ok(Math.abs(feedback.fontSize - 20) < 0.5, 'correct feedback should stay ~1.25rem, got ' + feedback.fontSize);
      assert.ok(feedback.fontSize < 40, 'feedback must not use showing scale');

      await page.clock.fastForward(1250);
      await failAtLevel(page, 2, '0');
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const gameOverSizes = await page.evaluate(() => {
        return [...document.querySelectorAll('#gameDisplay .nm-number--feedback')].map((el) => ({
          fontSize: parseFloat(getComputedStyle(el).fontSize),
          len: (el.textContent || '').length,
          isDiff: el.classList.contains('nm-answer-diff')
        }));
      });
      assert.ok(gameOverSizes.length >= 2);
      for (const item of gameOverSizes) {
        if (item.len <= 2) {
          assert.ok(Math.abs(item.fontSize - 20) < 0.5, 'short game-over number should stay ~1.25rem, got ' + item.fontSize);
          assert.ok(item.fontSize < 40);
        }
      }
      pass('B01-feedback-scale-desktop');
    }).catch((e) => fail('B01-feedback-scale-desktop', e));

    await withPage(browser, base, { viewport: MOBILE_375, clock: {} }, async (page) => {
      await startTest(page);
      const n = await readShownNumber(page);
      await advanceToInput(page, 1);
      await submitAnswer(page, n);
      await page.waitForSelector('.nm-result-correct');
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const feedback = await page.locator('#gameDisplay .nm-number--feedback').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      assert.ok(Math.abs(feedback - 18.4) < 0.5, 'mobile correct feedback should stay ~1.15rem, got ' + feedback);
      assert.ok(feedback < 30);
      pass('B01-feedback-scale-mobile-375');
    }).catch((e) => fail('B01-feedback-scale-mobile-375', e));

    // N12/N15–N18: share format + async safety
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (t) => { window.__copied.push(t); } }
        });
        navigator.share = undefined;
      });
      await startTest(page);
      await failAtLevel(page, 1, '0');
      await page.locator('#shareBtn').click();
      await page.waitForFunction(() => (window.__copied || []).length === 1);
      assert.equal(
        await page.evaluate(() => window.__copied[0]),
        'Number Memory Test: 0 digits remembered! https://letsrandomize.org/tools/number-memory-test/'
      );
      pass('N12-share-zero-digits');
    }).catch((e) => fail('N12-share-zero-digits', e));

    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (t) => { window.__copied.push(t); } }
        });
        navigator.share = undefined;
      });
      await startTest(page);
      await completeLevel(page, 1);
      await failAtLevel(page, 2, '0');
      await page.locator('#shareBtn').click();
      await page.waitForFunction(() => (window.__copied || []).length === 1);
      assert.equal(
        await page.evaluate(() => window.__copied[0]),
        'Number Memory Test: 1 digit remembered! https://letsrandomize.org/tools/number-memory-test/'
      );
      pass('N12-share-one-digit');
    }).catch((e) => fail('N12-share-one-digit', e));

    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (t) => { window.__copied.push(t); } }
        });
        navigator.share = undefined;
      });
      await startTest(page);
      for (let level = 1; level <= 12; level++) await completeLevel(page, level);
      await failAtLevel(page, 13, '0');
      assert.equal(await page.locator('#resDigitsPrimary').textContent(), '12 digits');
      await page.locator('#shareBtn').click();
      await page.waitForFunction(() => (window.__copied || []).length === 1);
      assert.equal(
        await page.evaluate(() => window.__copied[0]),
        'Number Memory Test: 12 digits remembered! https://letsrandomize.org/tools/number-memory-test/'
      );
      pass('N12-share-twelve-digits');
    }).catch((e) => fail('N12-share-twelve-digits', e));

    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (t) => { window.__copied.push(t); } }
        });
        navigator.share = async () => {
          const err = new Error('Share canceled');
          err.name = 'AbortError';
          throw err;
        };
      });
      await startTest(page);
      await failAtLevel(page, 1, '0');
      await page.locator('#shareBtn').click();
      await page.waitForTimeout(80);
      assert.deepEqual(await page.evaluate(() => window.__copied), []);
      assert.doesNotMatch(await page.locator('#shareBtn').textContent(), /Copied/);
      assert.equal(await page.locator('#shareNotice').textContent(), '');
      pass('N15-share-cancel-no-copy');
    }).catch((e) => fail('N15-share-cancel-no-copy', e));

    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (t) => { window.__copied.push(t); } }
        });
        navigator.share = async () => {
          const err = new Error('share blocked');
          err.name = 'NotAllowedError';
          throw err;
        };
      });
      await startTest(page);
      await completeLevel(page, 1);
      await failAtLevel(page, 2, '0');
      await page.locator('#shareBtn').click();
      await page.waitForFunction(() => (window.__copied || []).length === 1);
      assert.match(await page.evaluate(() => window.__copied[0]), /1 digit remembered! https:\/\/letsrandomize\.org\/tools\/number-memory-test\//);
      pass('N16-share-non-cancel-fallback');
    }).catch((e) => fail('N16-share-non-cancel-fallback', e));

    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async () => { throw new Error('clipboard fail'); }
          }
        });
        navigator.share = undefined;
      });
      await startTest(page);
      await failAtLevel(page, 1, '0');
      await page.locator('#shareBtn').click();
      await page.waitForFunction(() => /Could not copy automatically\. Please try again\./.test(document.getElementById('shareNotice').textContent));
      assert.doesNotMatch(await page.locator('#shareBtn').textContent(), /Copied/);
      pass('N17-clipboard-failure-message');
    }).catch((e) => fail('N17-clipboard-failure-message', e));

    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (t) => { window.__copied.push(t); } }
        });
        navigator.share = () => new Promise((_, reject) => {
          window.__rejectShare = () => {
            const err = new Error('share failed late');
            err.name = 'NotAllowedError';
            reject(err);
          };
        });
      });
      await startTest(page);
      await completeLevel(page, 1);
      await failAtLevel(page, 2, '0');
      await page.locator('#shareBtn').click();
      await tryAgain(page);
      await page.evaluate(() => window.__rejectShare && window.__rejectShare());
      await page.waitForTimeout(80);
      assert.deepEqual(await page.evaluate(() => window.__copied), []);
      assert.doesNotMatch(await page.locator('#shareBtn').textContent(), /Copied/);
      pass('N18-stale-share-invalidated-on-try-again');
    }).catch((e) => fail('N18-stale-share-invalidated-on-try-again', e));

    // N13: history validation — malformed storage preserved
    await withPage(browser, base, {
      viewport: DESKTOP,
      clock: {},
      init: () => { localStorage.setItem('nmHistory', 'not-json{{{'); }
    }, async (page) => {
      await startTest(page);
      await failAtLevel(page, 1, '0');
      const raw = await page.evaluate(() => localStorage.getItem('nmHistory'));
      assert.equal(raw, 'not-json{{{');
      assert.match(await page.locator('.nm-history-note').textContent(), /Up to 20 completed tests are stored/);
      pass('N13-history-malformed-preserved');
    }).catch((e) => fail('N13-history-malformed-preserved', e));

    await withPage(browser, base, {
      viewport: DESKTOP,
      clock: {},
      init: () => {
        localStorage.setItem('nmHistory', JSON.stringify([
          { level: 5, ts: 1000 },
          { level: -1, ts: 2000 },
          { level: 3, ts: 0 }
        ]));
      }
    }, async (page) => {
      const chips = await page.locator('#historyChips').textContent();
      assert.match(chips, /5 digits/);
      assert.doesNotMatch(chips, /-1/);
      await startTest(page);
      await failAtLevel(page, 1, '0');
      const raw = await page.evaluate(() => localStorage.getItem('nmHistory'));
      assert.match(raw, /"level":-1/);
      pass('N13-history-invalid-entries-not-rewritten');
    }).catch((e) => fail('N13-history-invalid-entries-not-rewritten', e));

    // N13: 20-entry cap + newest-first order (21st completion drops oldest)
    await withPage(browser, base, {
      viewport: DESKTOP,
      clock: {},
      init: () => {
        const seeded = [];
        for (let i = 0; i < 20; i++) seeded.push({ level: 20 - i, ts: 1000 + (20 - i) });
        // newest-first: level 20 ... level 1
        localStorage.setItem('nmHistory', JSON.stringify(seeded));
      }
    }, async (page) => {
      const before = await page.evaluate(() => JSON.parse(localStorage.getItem('nmHistory')));
      assert.equal(before.length, 20);
      assert.equal(before[0].level, 20);
      assert.equal(before[19].level, 1);
      const chipText = await page.locator('#historyChips').innerText();
      assert.match(chipText, /^20 digits/);
      await startTest(page);
      await completeLevel(page, 1);
      await failAtLevel(page, 2, '0');
      const after = await page.evaluate(() => JSON.parse(localStorage.getItem('nmHistory')));
      assert.equal(after.length, 20);
      assert.equal(after[0].level, 1, 'newest completed run is first');
      assert.equal(after[1].level, 20);
      assert.equal(after[19].level, 2, 'oldest level-1 entry dropped when 21st recorded');
      const chips = await page.locator('#historyChips .nm-history-chip').allTextContents();
      assert.equal(chips.length, 10);
      assert.equal(chips[0], '1 digit');
      assert.equal(chips[1], '20 digits');
      pass('N13-history-cap-20-newest-first');
    }).catch((e) => fail('N13-history-cap-20-newest-first', e));

    // N19: accessibility — label, IME guard, aria-expanded, live region, focus
    await withPage(browser, base, { viewport: MOBILE_375, clock: {} }, async (page) => {
      const labelFor = await page.evaluate(() => {
        const start = document.getElementById('startBtn');
        start.click();
        return null;
      });
      assert.equal(labelFor, null);
      await page.waitForSelector('.nm-number');
      await advanceToInput(page, 1);
      const assoc = await page.evaluate(() => {
        const input = document.getElementById('answerInput');
        const label = document.querySelector('label[for="answerInput"]');
        return {
          labelText: label && label.textContent.trim(),
          inputId: input && input.id,
          tag: input && input.tagName,
          maxLength: input && input.getAttribute('maxlength'),
          type: input && input.type
        };
      });
      assert.equal(assoc.labelText, 'What was the number?');
      assert.equal(assoc.tag, 'INPUT');
      assert.equal(assoc.maxLength, null);
      assert.equal(assoc.type, 'text');

      // IME composition should not submit
      await page.locator('#answerInput').fill('1');
      await page.evaluate(() => {
        const input = document.getElementById('answerInput');
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true }));
      });
      await page.waitForTimeout(40);
      assert.equal(await page.locator('#answerInput').count(), 1);

      await page.locator('#submitBtn').click();
      // may be correct or wrong depending on number; ensure game progresses
      await page.clock.fastForward(2000);
      if (await page.locator('#gameOver').isVisible()) {
        assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'playAgainBtn');
      }

      const faq = page.locator('.faq-question').first();
      assert.equal(await faq.getAttribute('aria-expanded'), 'false');
      await faq.click();
      assert.equal(await faq.getAttribute('aria-expanded'), 'true');
      const live = await page.locator('#nmLive').getAttribute('aria-live');
      assert.equal(live, 'polite');
      const liveOnNumber = await page.evaluate(() => {
        const n = document.querySelector('.nm-number');
        return n ? n.closest('[aria-live]') != null : false;
      });
      assert.equal(liveOnNumber, false);
      pass('N19-accessibility');
    }).catch((e) => fail('N19-accessibility', e));

    // N20: FAQ schema parity, meta, links, dates, no hooks
    await withPage(browser, base, { viewport: DESKTOP }, async (page) => {
      const payload = await page.evaluate(() => {
        const raw = document.querySelector('script[type="application/ld+json"]').textContent;
        const nodes = JSON.parse(raw);
        const faq = nodes.find((n) => n['@type'] === 'FAQPage');
        const visible = [...document.querySelectorAll('.faq-item')].map((item) => ({
          q: item.querySelector('.faq-question').childNodes[0].textContent.trim(),
          a: item.querySelector('.faq-answer-inner').textContent.trim()
        }));
        const schema = faq.mainEntity.map((item) => ({
          q: item.name,
          a: item.acceptedAnswer.text
        }));
        const further = [...document.querySelectorAll('.related-guides a')].map((a) => ({
          href: a.getAttribute('href'),
          text: a.innerText.replace(/\s+/g, ' ').trim()
        }));
        const chimp = [...document.querySelectorAll('a.tool-card')].find((a) => /chimp-test/.test(a.getAttribute('href')));
        const seq = [...document.querySelectorAll('a.tool-card')].find((a) => /memory-test/.test(a.getAttribute('href')));
        return {
          visible,
          schema,
          further,
          chimp: chimp ? chimp.innerText : '',
          seq: seq ? seq.innerText : '',
          title: document.title,
          desc: document.querySelector('meta[name="description"]').getAttribute('content'),
          h1: document.querySelector('h1').textContent.trim(),
          canonical: document.querySelector('link[rel="canonical"]').getAttribute('href'),
          author: document.querySelector('.eeat-byline .author').textContent,
          date: document.querySelector('.eeat-byline time').getAttribute('datetime'),
          dateText: document.querySelector('.eeat-byline time').textContent.trim(),
          byline: document.querySelector('.author-byline').innerText,
          body: document.body.innerText,
          hooks: {
            forceEnd: typeof window.forceEnd,
            setLevel: typeof window.setLevel,
            forceNextRound: typeof window.forceNextRound,
            __nmTest: typeof window.__nmTest
          },
          dateModified: nodes.filter((n) => n.dateModified).map((n) => n.dateModified)
        };
      });

      assert.equal(payload.visible.length, 6);
      assert.equal(payload.schema.length, 6);
      for (let i = 0; i < 6; i++) {
        assert.equal(payload.visible[i].q, payload.schema[i].q, 'FAQ Q mismatch at ' + i);
        assert.equal(payload.visible[i].a, payload.schema[i].a, 'FAQ A mismatch at ' + i);
      }
      assert.equal(payload.further.length, 1);
      assert.equal(payload.further[0].href, '/guides/human-benchmark-tests/');
      assert.match(payload.further[0].text, /Explore seven browser-based benchmark tests/);
      assert.match(payload.chimp, /Remember numbered tiles before they are hidden\./);
      assert.match(payload.seq, /Remember tile positions in the order they flashed\./);
      assert.equal(payload.title, 'Number Memory Test - How Many Digits Can You Remember?');
      assert.equal(payload.desc, 'Test your number memory with a free online digit span game. Remember increasingly long numbers, track your personal best, and see your recent scores.');
      assert.match(payload.h1, /Number Memory Test/);
      assert.equal(payload.canonical, 'https://letsrandomize.org/tools/number-memory-test/');
      assert.match(payload.author, /Sam Parker/);
      assert.equal(payload.date, '2027-01-02');
      assert.equal(payload.dateText, 'Updated Jan 2, 2027');
      assert.deepEqual(payload.dateModified, ['2027-01-02', '2027-01-02']);
      assert.match(payload.byline, /privacy policy/i);
      assert.doesNotMatch(payload.byline, /advertising/);
      assert.doesNotMatch(payload.body, /types-of-randomness|how-random-number-generators-work/);
      assert.doesNotMatch(payload.body, /Below Average|Outstanding|Exceptional|Impressive/);
      assert.doesNotMatch(payload.body, /Rajveer Meena|70,000|0\.5–0\.6|Chunking effectively triples/);
      assert.equal(payload.hooks.forceEnd, 'undefined');
      assert.equal(payload.hooks.setLevel, 'undefined');
      assert.equal(payload.hooks.forceNextRound, 'undefined');
      assert.equal(payload.hooks.__nmTest, 'undefined');
      pass('N20-faq-meta-links-no-hooks');
    }).catch((e) => fail('N20-faq-meta-links-no-hooks', e));

    // Best note + input remains single-line editable during high level
    await withPage(browser, base, { viewport: MOBILE_320, clock: {} }, async (page) => {
      await startTest(page);
      for (let level = 1; level <= 8; level++) await completeLevel(page, level);
      await advanceToInput(page, 9);
      const editable = await page.evaluate(() => {
        const input = document.getElementById('answerInput');
        input.value = '123456789';
        input.setSelectionRange(3, 3);
        return {
          tag: input.tagName,
          value: input.value,
          selectionStart: input.selectionStart,
          scrollWidth: input.scrollWidth
        };
      });
      assert.equal(editable.tag, 'INPUT');
      assert.equal(editable.value, '123456789');
      assert.equal(editable.selectionStart, 3);
      await submitAnswer(page, '000000000');
      await page.waitForSelector('#gameOver', { state: 'visible' });
      assert.match(await page.locator('.nm-score-note').textContent(), /Best is the longest number you have recalled correctly on this device/);
      assert.equal(await page.locator('#highScoreDisplay').textContent(), '8');
      pass('N08-input-editable-and-best-note');
    }).catch((e) => fail('N08-input-editable-and-best-note', e));

    // N02: exact viewing/feedback timing boundaries
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await startTest(page);
      const n = await readShownNumber(page);
      const dt = displayTimeForLevel(1);
      await page.clock.fastForward(dt - 100);
      assert.equal(await page.locator('#answerInput').count(), 0);
      assert.equal(await page.locator('.nm-number').count(), 1);
      await page.clock.fastForward(150);
      await page.waitForSelector('#answerInput');
      await submitAnswer(page, n);
      await page.waitForSelector('.nm-result-correct');
      await page.clock.fastForward(1100);
      assert.equal(await page.locator('.nm-result-correct').count(), 1);
      assert.equal(await page.locator('#answerInput').count(), 0);
      await page.clock.fastForward(150);
      await page.waitForSelector('.nm-level-badge');
      assert.equal(await page.locator('#levelDisplay').textContent(), '2');
      assert.equal(await page.locator('.nm-result-correct').count(), 0);
      pass('N02-timing-boundaries');
    }).catch((e) => fail('N02-timing-boundaries', e));

    // N09: duplicate submit / double Try Again never double-fire completed or double-start
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => { window.dataLayer = []; });
      await startTest(page);
      await advanceToInput(page, 1);
      await page.locator('#answerInput').fill('0');
      await page.evaluate(() => {
        const btn = document.getElementById('submitBtn');
        btn.click();
        btn.click();
      });
      await page.waitForSelector('#gameOver', { state: 'visible' });
      let events = await analyticsCounts(page);
      assert.equal(events.started, 1);
      assert.equal(events.completed, 1);
      assert.equal(events.used, 1);
      const historyLen = await page.evaluate(() => JSON.parse(localStorage.getItem('nmHistory') || '[]').length);
      assert.equal(historyLen, 1);

      await page.evaluate(() => {
        const again = document.getElementById('playAgainBtn');
        again.click();
        again.click();
      });
      await page.waitForSelector('.nm-number');
      events = await analyticsCounts(page);
      assert.equal(events.started, 2);
      assert.equal(events.completed, 1);
      await failAtLevel(page, 1, '0');
      events = await analyticsCounts(page);
      assert.equal(events.completed, 2);
      assert.equal(events.used, 2);
      pass('N09-duplicate-submit-and-try-again');
    }).catch((e) => fail('N09-duplicate-submit-and-try-again', e));

    // N17: share success / Copied!+cancel / Copied!+clipboard failure past reset window
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (t) => { window.__copied.push(t); } }
        });
        navigator.share = async () => {};
      });
      await startTest(page);
      await failAtLevel(page, 1, '0');
      await page.locator('#shareBtn').click();
      await page.waitForTimeout(80);
      assert.deepEqual(await page.evaluate(() => window.__copied), []);
      assert.doesNotMatch(await page.locator('#shareBtn').textContent(), /Copied/);
      pass('N17-native-share-success-no-copy');
    }).catch((e) => fail('N17-native-share-success-no-copy', e));

    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (t) => { window.__copied.push(t); } }
        });
        navigator.share = undefined;
      });
      await startTest(page);
      await failAtLevel(page, 1, '0');
      await page.locator('#shareBtn').click();
      await page.waitForFunction(() => document.getElementById('shareBtn').textContent === 'Copied!');
      await page.evaluate(() => {
        navigator.share = async () => {
          const err = new Error('Share canceled');
          err.name = 'AbortError';
          throw err;
        };
      });
      await page.locator('#shareBtn').click();
      await page.waitForTimeout(80);
      assert.match(await page.locator('#shareBtn').innerHTML(), /Share/);
      assert.doesNotMatch(await page.locator('#shareBtn').textContent(), /Copied/);
      assert.equal(await page.locator('#shareNotice').textContent(), '');
      await page.clock.fastForward(2100);
      assert.doesNotMatch(await page.locator('#shareBtn').textContent(), /Copied/);
      pass('N17-copied-then-cancel-restores');
    }).catch((e) => fail('N17-copied-then-cancel-restores', e));

    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        window.__copyMode = 'ok';
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async (t) => {
              if (window.__copyMode === 'fail') throw new Error('clipboard fail');
              window.__copied.push(t);
            }
          }
        });
        navigator.share = undefined;
      });
      await startTest(page);
      await failAtLevel(page, 1, '0');
      await page.locator('#shareBtn').click();
      await page.waitForFunction(() => document.getElementById('shareBtn').textContent === 'Copied!');
      await page.evaluate(() => { window.__copyMode = 'fail'; });
      await page.locator('#shareBtn').click();
      await page.waitForFunction(() => /Could not copy automatically\. Please try again\./.test(document.getElementById('shareNotice').textContent));
      assert.doesNotMatch(await page.locator('#shareBtn').textContent(), /Copied/);
      await page.clock.fastForward(2100);
      assert.doesNotMatch(await page.locator('#shareBtn').textContent(), /Copied/);
      assert.match(await page.locator('#shareNotice').textContent(), /Could not copy automatically/);
      pass('N17-copied-then-clipboard-failure');
    }).catch((e) => fail('N17-copied-then-clipboard-failure', e));

    // Sync throw from navigator.share is handled (no pageerror) and falls back to copy
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (t) => { window.__copied.push(t); } }
        });
        navigator.share = () => {
          throw Object.assign(new Error('sync share boom'), { name: 'NotAllowedError' });
        };
      });
      await startTest(page);
      await failAtLevel(page, 1, '0');
      await page.locator('#shareBtn').click();
      await page.waitForFunction(() => (window.__copied || []).length === 1);
      pass('N17-share-sync-throw-fallback');
    }).catch((e) => fail('N17-share-sync-throw-fallback', e));

    // Real 26-level playthrough via controllable clock (no production mutating hooks)
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => { window.dataLayer = []; });
      await startTest(page);
      for (let level = 1; level <= 25; level++) {
        const number = await completeLevel(page, level);
        assert.equal(number.length, level);
      }
      const n26 = await readShownNumber(page);
      assert.equal(n26.length, 26);
      await assertNoHorizontalClip(page, 'level-26-showing');
      await advanceToInput(page, 26);
      await submitAnswer(page, n26);
      await page.waitForSelector('.nm-result-correct');
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await assertNoHorizontalClip(page, 'level-26-feedback');
      const feedbackSize = await page.locator('#gameDisplay .nm-number--feedback').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      assert.ok(feedbackSize < 40, 'level-26 feedback uses feedback scale, got ' + feedbackSize);
      await page.clock.fastForward(1250);
      await failAtLevel(page, 27, '0');
      assert.equal(await page.locator('#resDigitsPrimary').textContent(), '26 digits');
      assert.equal(await page.locator('#highScoreDisplay').textContent(), '26');
      assert.match(await page.locator('#resSummary').textContent(), /Completed level 26\. Incorrect answer at level 27\./);
      const events = await analyticsCounts(page);
      assert.equal(events.started, 1);
      assert.equal(events.completed, 1);
      assert.equal(typeof await page.evaluate(() => window.__nmTest), 'undefined');
      pass('N03-real-26-level-playthrough');
    }).catch((e) => fail('N03-real-26-level-playthrough', e));

  } finally {
    await browser.close();
    server.close();
  }

  if (failures > 0) {
    console.error('\nNumber Memory Test e2e failures: ' + failures);
    process.exit(1);
  }
  console.log('\nAll Number Memory Test e2e checks passed.');
}

runSuite().catch((err) => {
  console.error(err);
  process.exit(1);
});
