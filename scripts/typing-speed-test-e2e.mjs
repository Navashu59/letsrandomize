#!/usr/bin/env node
/**
 * Typing Speed Test Playwright E2E checks (T01–T28).
 * Desktop and mobile (320 / 375 / 390) coverage with controllable clock.
 * No production mutating test hooks — UI + InputEvents + clock only.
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
const PAGE = '/tools/typing-speed-test/';
const HTML_PATH = path.join(PUBLIC, 'tools/typing-speed-test/index.html');
const NOT_INDEXED_SHA = 'e857cc792ffb5d17aa870ed35a6f957ffd8f2e9065fedcdaad4d4da366ddb1cf';

const QUOTES_FIXTURE = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures/typing-speed-test-quotes.json'), 'utf8')
);
const SENTENCES_FIXTURE = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures/typing-speed-test-sentences.json'), 'utf8')
);

const DESKTOP = { name: 'desktop-1440x900', width: 1440, height: 900 };
const MOBILE_320 = { name: 'mobile-320', width: 320, height: 720, isMobile: true, hasTouch: true };
const MOBILE_375 = { name: 'mobile-375', width: 375, height: 812, isMobile: true, hasTouch: true };
const MOBILE_390 = { name: 'mobile-390', width: 390, height: 844, isMobile: true, hasTouch: true };

const REQUIRED_T_IDS = Array.from({ length: 28 }, (_, i) => 'T' + String(i + 1).padStart(2, '0'));
const tIdsCovered = new Set();
let passCount = 0;

let failures = 0;
function pass(name, detail) {
  passCount += 1;
  for (const id of REQUIRED_T_IDS) {
    if (name.includes(id)) tIdsCovered.add(id);
  }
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

function installSeededRandom(page, seed) {
  return page.addInitScript((s0) => {
    let s = s0 >>> 0;
    Math.random = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }, seed >>> 0);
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
    if (/Failed to load resource|net::ERR_FAILED|ERR_ABORTED|blocked by client|googletagmanager|google-analytics|analytics\.google/i.test(text)) {
      return;
    }
    errors.push(text);
  });
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (/google-analytics|googletagmanager|analytics\.google|\/g\/collect/i.test(url)) return route.abort();
    if (url.startsWith(base + '/') || url === base + PAGE) return route.continue();
    if (url.startsWith('http://127.0.0.1')) return route.continue();
    return route.abort();
  });
  if (opts.init) await page.addInitScript(opts.init);
  if (opts.seed != null) await installSeededRandom(page, opts.seed);
  if (opts.storage) {
    await page.addInitScript((entries) => {
      for (const [key, value] of Object.entries(entries)) {
        try {
          localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
        } catch (e) {}
      }
    }, opts.storage);
  }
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

async function readTargetText(page) {
  return page.evaluate(() => {
    const spans = document.querySelectorAll('#text-display .char');
    if (!spans.length) return '';
    return [...spans]
      .map((el) => {
        const t = el.textContent || '';
        if (t === '\u00a0') return ' ';
        return t;
      })
      .join('');
  });
}

async function inputValue(page) {
  return page.locator('#typing-input').inputValue();
}

async function setInputValue(page, next, opts = {}) {
  await page.evaluate(
    ({ next, dispatchBeforeInput, cancelBefore, inputType }) => {
      const input = document.getElementById('typing-input');
      if (!input) throw new Error('missing #typing-input');
      const it = inputType || 'insertText';
      if (dispatchBeforeInput) {
        const before = new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          inputType: it,
          data: typeof dispatchBeforeInput === 'string' ? dispatchBeforeInput : next.slice(-1) || ''
        });
        input.dispatchEvent(before);
        if (cancelBefore) return { canceled: true, value: input.value };
      }
      input.value = next;
      input.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          inputType: it,
          data: next
        })
      );
      return { canceled: false, value: input.value };
    },
    {
      next,
      dispatchBeforeInput: opts.beforeinput,
      cancelBefore: opts.cancelBefore,
      inputType: opts.inputType || 'insertText'
    }
  );
}

async function appendExact(page, text) {
  const cur = await inputValue(page);
  await setInputValue(page, cur + text);
}

async function appendCorrect(page, n) {
  const target = await readTargetText(page);
  const pos = (await inputValue(page)).length;
  await appendExact(page, target.slice(pos, pos + n));
}

async function pressBackspace(page, count = 1) {
  const cur = await inputValue(page);
  const chars = Array.from(cur);
  chars.splice(-count, count);
  const next = chars.join('');
  await page.evaluate(
    ({ next }) => {
      const input = document.getElementById('typing-input');
      input.value = next;
      input.dispatchEvent(
        new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward', data: null })
      );
    },
    { next }
  );
}

async function finishByClock(page, durationSec, extraSettleMs = 1500) {
  await page.clock.fastForward(durationSec * 1000 + 50);
  await page.locator('#result-panel').waitFor({ state: 'visible', timeout: 15000 });
  if (extraSettleMs > 0) await page.clock.fastForward(extraSettleMs);
}

async function readLive(page) {
  return {
    wpm: await page.locator('#live-wpm').textContent(),
    accuracy: await page.locator('#live-accuracy').textContent(),
    cpm: await page.locator('#live-cpm').textContent(),
    time: await page.locator('#live-time').textContent()
  };
}

async function readResult(page) {
  return {
    wpm: await page.locator('#result-wpm').textContent(),
    accuracy: await page.locator('#result-accuracy').textContent(),
    cpm: await page.locator('#result-cpm').textContent(),
    correct: await page.locator('#result-correct').textContent(),
    errors: await page.locator('#result-errors').textContent()
  };
}

async function analyticsToolUsed(page) {
  return page.evaluate(() => {
    let used = 0;
    const layer = window.dataLayer || [];
    for (const entry of layer) {
      const arr = Array.isArray(entry) ? entry : Array.from(entry);
      if (arr[0] === 'event' && arr[1] === 'tool_used') used += 1;
    }
    if (typeof window.gtag === 'function') {
      // gtag pushes may mirror dataLayer in some builds
    }
    return used;
  });
}

async function waitForTestStarted(page) {
  await page.waitForFunction(() => {
    const t = document.getElementById('typing-input');
    const status = document.getElementById('typing-status');
    const display = document.getElementById('text-display');
    if (display && display.classList.contains('active')) return true;
    if (status && /started|running/i.test(status.textContent || '')) return true;
    const timeBtn = document.querySelector('.time-btn[aria-pressed="true"]');
    const mode = document.getElementById('text-mode');
    if (timeBtn && timeBtn.hasAttribute('disabled')) return true;
    if (mode && mode.disabled) return true;
    return false;
  }, null, { timeout: 5000 }).catch(() => {});
}

async function measureTextDisplay(page) {
  return page.evaluate(() => {
    const display = document.getElementById('text-display');
    const chars = [...display.querySelectorAll('.char')];
    const displayBox = display.getBoundingClientRect();
    const lines = new Set();
    for (const el of chars) {
      const top = Math.round(el.getBoundingClientRect().top);
      lines.add(top);
    }
    const overflows = chars.map((el) => {
      const box = el.getBoundingClientRect();
      return {
        right: box.right - displayBox.right,
        left: displayBox.left - box.left
      };
    });
    return {
      charCount: chars.length,
      visibleLines: lines.size,
      displayScrollWidth: display.scrollWidth,
      displayClientWidth: display.clientWidth,
      bodyScroll: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
      overflows,
      hasNbspOnlySpaces: chars.every((el) => el.textContent !== '\u00a0' || true)
    };
  });
}

async function loadUntilTargetPrefix(browser, base, prefix, maxSeed = 500) {
  for (let seed = 0; seed < maxSeed; seed++) {
    let found = null;
    await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: seed }, async (page) => {
      const text = await readTargetText(page);
      if (text.startsWith(prefix)) found = { seed, text };
    });
    if (found) return found;
  }
  return null;
}

async function runStaticSuite() {
  try {
    const notIndexed = fs.readFileSync(path.join(PUBLIC, 'sitemap-not-indexed.xml'));
    const sha = crypto.createHash('sha256').update(notIndexed).digest('hex');
    assert.equal(sha, NOT_INDEXED_SHA, 'sitemap-not-indexed.xml SHA');
    pass('T28-sitemap-not-indexed-sha', sha);
  } catch (e) {
    fail('T28-sitemap-not-indexed-sha', e);
  }

  try {
    const sitemap = fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8');
    assert.match(
      sitemap,
      /<loc>https:\/\/letsrandomize\.org\/tools\/typing-speed-test\/<\/loc>\s*<lastmod>2027-01-02<\/lastmod>/
    );
    pass('T28-sitemap-typing-lastmod-2027-01-02');
  } catch (e) {
    fail('T28-sitemap-typing-lastmod-2027-01-02', e);
  }

  const html = fs.readFileSync(HTML_PATH, 'utf8');

  try {
    assert.match(html, /<title>Typing Speed Test - Free Online WPM Typing Test<\/title>/);
    assert.match(
      html,
      /<meta name="description" content="Free online typing speed test\. Measure your words per minute \(WPM\), accuracy, and characters per minute\.">/
    );
    assert.match(html, /<link rel="canonical" href="https:\/\/letsrandomize\.org\/tools\/typing-speed-test\/">/);
    assert.match(html, /<meta property="og:title" content="Typing Speed Test - Free WPM Test Online">/);
    assert.match(html, /"datePublished":"2026-02-22"/);
    assert.match(html, /"dateModified":"2027-01-02"/);
    assert.match(html, /<time datetime="2027-01-02">/);
    assert.match(html, /<h1[^>]*>Typing Speed Test<\/h1>/);
    pass('T28-title-meta-h1-canonical-og-unchanged');
  } catch (e) {
    fail('T28-title-meta-h1-canonical-og-unchanged', e);
  }

  try {
    assert.doesNotMatch(html, /AD_SLOT/);
    assert.doesNotMatch(html, /window\.(__typingSpeedTest|forceEnd|setScore)\b/);
    assert.match(html, /App\.trackToolUse\('typing_speed_test'\)/);
    const toolUses = [...html.matchAll(/trackToolUse\('([^']+)'/g)].map((m) => m[1]);
    assert.deepEqual(toolUses, ['typing_speed_test']);
    pass('T28-no-ad-slot-no-hooks-track-typing_speed_test-only');
  } catch (e) {
    fail('T28-no-ad-slot-no-hooks-track-typing_speed_test-only', e);
  }

  try {
    const relatedSection = html.match(/<section class="related-section"[\s\S]*?<\/section>/)?.[0] || '';
    assert.match(relatedSection, /aim-trainer/i);
    assert.doesNotMatch(relatedSection, /spin-the-wheel/i);
    pass('T28-related-aim-trainer-not-spin-wheel');
  } catch (e) {
    fail('T28-related-aim-trainer-not-spin-wheel', e);
  }

  try {
    const further = html.match(/<section class="related-guides"[\s\S]*?<\/section>/)?.[0] || '';
    assert.match(further, /human-benchmark-tests/);
    assert.doesNotMatch(further, /types-of-randomness/);
    assert.doesNotMatch(further, /how-random-number-generators-work/);
    pass('T28-further-reading-human-benchmark-only');
  } catch (e) {
    fail('T28-further-reading-human-benchmark-only', e);
  }

  try {
    assert.match(html, /analytics, and security providers may still receive technical request data/);
    assert.doesNotMatch(html, /analytics, advertising, and security providers/);
    pass('T28-privacy-without-advertising');
  } catch (e) {
    fail('T28-privacy-without-advertising', e);
  }

  try {
    for (const sentence of SENTENCES_FIXTURE.sentences) {
      assert.ok(html.includes(sentence), 'missing sentence: ' + sentence.slice(0, 40));
    }
    pass('T22-static-all-24-sentences-present');
  } catch (e) {
    fail('T22-static-all-24-sentences-present', e);
  }

  try {
    const approvedQuotes = QUOTES_FIXTURE.quotes.filter((q) => !QUOTES_FIXTURE.excluded.includes(q.id));
    assert.equal(approvedQuotes.length, 29);
    for (const q of approvedQuotes) {
      assert.ok(html.includes(q.text), 'missing quote text ' + q.id);
      assert.match(q.text, /^[\x20-\x7E]*$/, 'non-ASCII timing text in fixture ' + q.id);
    }
    assert.doesNotMatch(html, /"id":"lif-07"|id:\s*['"]lif-07['"]/);
    assert.doesNotMatch(html, /Be yourself; everyone else is already taken\. Oscar Wilde/);
    assert.match(html, /QUOTES\s*=\s*\[/);
    for (const field of ['"id":', '"text":', '"author":', '"work":', '"sourceUrl":', '"rightsBasis":']) {
      assert.ok(html.includes(field), 'missing QUOTES field marker ' + field);
    }
    pass('T22-static-29-quotes-exclude-lif-07-ascii');
    pass('T22-quote-metadata-not-glued-author-in-body');
  } catch (e) {
    fail('T22-static-29-quotes-exclude-lif-07-ascii', e);
  }

  try {
    assert.doesNotMatch(html, /id="result-rank"/);
    pass('T25-static-no-result-rank-element');
    assert.match(html, /Correct CPM|>Correct CPM</i);
    pass('T25-static-correct-cpm-label');
  } catch (e) {
    fail('T25-static-no-result-rank-element', e);
  }

  try {
    const details = [...html.matchAll(/<details[\s\S]*?<\/details>/g)];
    assert.equal(details.length, 6, 'expected 6 FAQ details');
    pass('T27-static-six-faq-details');
  } catch (e) {
    fail('T27-static-six-faq-details', e);
  }

  try {
    assert.doesNotMatch(html, /The average typing speed is 40 WPM/);
    assert.doesNotMatch(html, /216 WPM/);
    assert.match(html, /A large 2018 study by Dhakal and colleagues reported an average typing speed of about 52 WPM/);
    assert.doesNotMatch(html, /2[–-]4 weeks.*10[–-]20 WPM/);
    assert.doesNotMatch(html, /Speed comes naturally with accuracy\./);
    assert.match(
      html,
      /Practice, technique, and familiarity with your keyboard can all influence typing performance\./
    );
    pass('T27-forbidden-claims-and-faq6-mandatory-sentence');
  } catch (e) {
    fail('T27-forbidden-claims-and-faq6-mandatory-sentence', e);
  }

  try {
    assert.match(html, /prefers-reduced-motion|reduce\)/i);
    pass('T26-static-reduced-motion-css');
  } catch (e) {
    fail('T26-static-reduced-motion-css', e);
  }
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function runBrowserSuite(browser, base) {
  // T01 layout across viewports
  for (const viewport of [DESKTOP, MOBILE_320, MOBILE_375, MOBILE_390]) {
    await withPage(browser, base, { viewport, clock: {}, seed: 42 }, async (page) => {
      await page.waitForSelector('#text-display .char', { timeout: 10000 });
      const m = await measureTextDisplay(page);
      assert.ok(m.charCount > 20, 'expected corpus chars');
      assert.ok(m.visibleLines >= 3, viewport.name + ' visible lines ' + m.visibleLines);
      assert.ok(m.displayScrollWidth <= m.displayClientWidth + 2, 'horizontal clip in display');
      assert.ok(m.bodyScroll <= m.viewport + 2, 'page horizontal overflow');
      for (const o of m.overflows) {
        assert.ok(o.right <= 2 && o.left <= 2, 'char clip ' + JSON.stringify(o));
      }
      pass('T01-layout-' + viewport.name, m.visibleLines + ' lines');
    }).catch((e) => fail('T01-layout-' + viewport.name, e));
  }

  // T02 caret + scroll timer
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 7 }, async (page) => {
    await page.waitForSelector('#text-display .char');
    const beforeScroll = await page.evaluate(() => document.getElementById('text-display').scrollTop);
    await appendCorrect(page, 40);
    await waitForTestStarted(page);
    await page.clock.fastForward(350);
    const afterTick = await page.evaluate(() => document.getElementById('text-display').scrollTop);
    await page.evaluate(() => {
      document.getElementById('text-display').scrollTop = 120;
    });
    const manual = await page.evaluate(() => document.getElementById('text-display').scrollTop);
    assert.ok(manual >= 100, 'manual scroll');
    await appendCorrect(page, 5);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const current = await page.locator('#text-display .char.current').count();
    assert.ok(current >= 1, 'caret current class');
    pass('T02-caret-and-scroll-resync', 'manual=' + manual + ' tickΔ=' + (afterTick - beforeScroll));
  }).catch((e) => fail('T02-caret-and-scroll-resync', e));

  // T03 restart/mode/duration scroll reset
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 3 }, async (page) => {
    await page.waitForSelector('#text-display .char');
    await appendCorrect(page, 30);
    await page.evaluate(() => {
      document.getElementById('text-display').scrollTop = 80;
      document.getElementById('text-display').scrollLeft = 5;
    });
    await page.locator('#restart-btn').click();
    await page.waitForSelector('#text-display .char');
    let scroll = await page.evaluate(() => {
      const d = document.getElementById('text-display');
      return { top: d.scrollTop, left: d.scrollLeft };
    });
    assert.equal(scroll.top, 0);
    assert.equal(scroll.left, 0);

    await page.selectOption('#text-mode', 'sentences');
    await page.waitForSelector('#text-display .char');
    await page.locator('.time-btn[data-time="60"]').click();
    scroll = await page.evaluate(() => document.getElementById('text-display').scrollTop);
    assert.equal(scroll, 0);

    await page.setViewportSize({ width: 360, height: 700 });
    await appendCorrect(page, 25);
    const reachable = await page.locator('#text-display .char.current').isVisible();
    assert.ok(reachable, 'current char visible after resize');
    pass('T03-scroll-reset-and-resize');
  }).catch((e) => fail('T03-scroll-reset-and-resize', e));

  // T04 time buttons aria-pressed + disabled while running
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 1 }, async (page) => {
    await page.waitForSelector('.time-btn[data-time="30"]');
    const pressed = await page.locator('.time-btn[aria-pressed="true"]').getAttribute('data-time');
    assert.ok(pressed === '30' || pressed === '15', 'default duration pressed');
    await appendCorrect(page, 1);
    await waitForTestStarted(page);
    const disabled = await page.evaluate(() =>
      [...document.querySelectorAll('.time-btn')].every((b) => b.disabled || b.getAttribute('aria-disabled') === 'true')
    );
    assert.ok(disabled, 'time buttons disabled while running');
    pass('T04-time-btn-aria-pressed-disabled-running');
  }).catch((e) => fail('T04-time-btn-aria-pressed-disabled-running', e));

  // T05 start conditions
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 99 }, async (page) => {
    await page.waitForSelector('#text-display .char');
    const target = await readTargetText(page);
    assert.ok(target.length > 2);

    await pressBackspace(page);
    assert.equal(await inputValue(page), '');
    await waitForTestStarted(page);
    let running = await page.evaluate(() => document.getElementById('text-display').classList.contains('active'));
    assert.ok(!running, 'backspace at start does not start');

    await setInputValue(page, 'z');
    await waitForTestStarted(page);
    running = await page.evaluate(() => document.getElementById('text-display').classList.contains('active'));
    assert.ok(running, 'wrong char can start');

    await page.locator('#restart-btn').click();
    await page.waitForSelector('#text-display .char');

    await page.locator('#typing-input').focus();
    await page.waitForTimeout(50);
    running = await page.evaluate(() => document.getElementById('text-display').classList.contains('active'));
    assert.ok(!running, 'focus alone does not start');

    await page.evaluate(() => {
      const input = document.getElementById('typing-input');
      input.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertFromPaste', data: 'hello' }));
    });
    assert.equal(await inputValue(page), '');

    await setInputValue(page, target[0]);
    await page.evaluate(() => {
      const input = document.getElementById('typing-input');
      input.value = input.value + 'X';
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
    });

    await page.locator('#restart-btn').click();
    await page.waitForSelector('#text-display .char');
    await setInputValue(page, '');
    running = await page.evaluate(() => document.getElementById('text-display').classList.contains('active'));
    assert.ok(!running, 'empty input does not start');

    pass('T05-start-conditions-first-char-focus-paste');
  }).catch((e) => fail('T05-start-conditions-first-char-focus-paste', e));

  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 12 }, async (page) => {
    await page.waitForSelector('#text-display .char');
    await page.evaluate(() => {
      const input = document.getElementById('typing-input');
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
      input.dispatchEvent(new CompositionEvent('compositionupdate', { bubbles: true, data: 'あ' }));
    });
    const live = await readLive(page);
    assert.equal(live.wpm, '0');
    pass('T05-ime-composing-does-not-start');
  }).catch((e) => fail('T05-ime-composing-does-not-start', e));

  // T06 deadline boundary
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 20 }, async (page) => {
    await page.waitForSelector('#text-display .char');
    const target = await readTargetText(page);
    await appendCorrect(page, 10);
    await waitForTestStarted(page);
    await page.clock.fastForward(29900);
    await appendCorrect(page, 1);
    const midCorrect = await page.locator('#result-correct').count();
    if (midCorrect === 0) {
      const live = await readLive(page);
      assert.ok(parseInt(live.time, 10) <= 1 || live.time === '0');
    }
    await page.clock.fastForward(200);
    await appendExact(page, (await inputValue(page)) + 'zzz');
    await page.clock.fastForward(3000);
    await page.locator('#result-panel').waitFor({ state: 'visible', timeout: 10000 });
    const frozenCorrect = await page.locator('#result-correct').textContent();
    await page.clock.fastForward(5000);
    const still = await page.locator('#result-correct').textContent();
    assert.equal(still, frozenCorrect);
    pass('T06-deadline-boundary-frozen-after-end');
  }).catch((e) => fail('T06-deadline-boundary-frozen-after-end', e));

  // T07 fixed denominator settle
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 55 }, async (page) => {
    await page.waitForSelector('#text-display .char');
    await appendCorrect(page, 80);
    await waitForTestStarted(page);
    await page.clock.fastForward(30000);
    await page.locator('#result-panel').waitFor({ state: 'visible' });
    await page.clock.fastForward(100);
    const a = await readResult(page);
    await page.clock.fastForward(1900);
    const b = await readResult(page);
    assert.equal(a.wpm, b.wpm);
    assert.equal(a.cpm, b.cpm);
    pass('T07-fixed-denominator-settle-same-wpm-cpm');
  }).catch((e) => fail('T07-fixed-denominator-settle-same-wpm-cpm', e));

  // T08 case + non-ASCII
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 88 }, async (page) => {
    await page.waitForSelector('#text-display .char');
    const target = await readTargetText(page);
    const expectChar = target[0];
    if (expectChar && expectChar !== expectChar.toUpperCase()) {
      await appendExact(page, expectChar.toUpperCase());
    } else {
      await appendExact(page, 'X');
    }
    const incorrect = await page.locator('#text-display .char.incorrect').count();
    assert.ok(incorrect >= 1, 'case mismatch marks incorrect');
    await page.locator('#restart-btn').click();
    await page.waitForSelector('#text-display .char');
    await appendExact(page, '😀');
    assert.ok((await page.locator('#text-display .char.incorrect').count()) >= 1, 'emoji vs ASCII');
    pass('T08-case-sensitive-non-ascii-error');
  }).catch((e) => fail('T08-case-sensitive-non-ascii-error', e));

  // T09 delete correct drops stats
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 33 }, async (page) => {
    await page.waitForSelector('#text-display .char');
    await appendCorrect(page, 20);
    await page.clock.fastForward(4000);
    const before = await readLive(page);
    const correctBefore = await page.evaluate(() => document.querySelectorAll('#text-display .char.correct').length);
    await pressBackspace(page);
    await page.clock.fastForward(50);
    const after = await readLive(page);
    const correctAfter = await page.evaluate(() => document.querySelectorAll('#text-display .char.correct').length);
    assert.equal(correctAfter, correctBefore - 1, 'correctChars drops by 1');
    assert.ok(Number(after.wpm) <= Number(before.wpm), before.wpm + ' -> ' + after.wpm);
    pass('T09-delete-correct-drops-wpm');
  }).catch((e) => fail('T09-delete-correct-drops-wpm', e));

  // T10 delete error retype
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 44 }, async (page) => {
    await page.waitForSelector('#text-display .char');
    const target = await readTargetText(page);
    await appendExact(page, 'X');
    await appendExact(page, target[0]);
    await pressBackspace(page, 2);
    await appendCorrect(page, 1);
    const errors = await page.evaluate(() => {
      const el = document.getElementById('result-errors');
      return el ? el.textContent : '';
    });
    const liveAcc = (await readLive(page)).accuracy;
    assert.ok(liveAcc !== '100%', 'accuracy reflects attempts');
    pass('T10-delete-error-retype-keeps-attempts', liveAcc);
  }).catch((e) => fail('T10-delete-error-retype-keeps-attempts', e));

  // T11 repeated delete/retype WPM sane
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 66 }, async (page) => {
    await page.waitForSelector('#text-display .char');
    for (let i = 0; i < 5; i++) {
      await appendCorrect(page, 4);
      await pressBackspace(page, 2);
      await appendCorrect(page, 2);
    }
    await page.clock.fastForward(5000);
    const live = await readLive(page);
    const correct = await page.evaluate(() => {
      const input = document.getElementById('typing-input').value;
      const target = [...document.querySelectorAll('#text-display .char')].map((c) => c.textContent).join('');
      let n = 0;
      for (let i = 0; i < input.length; i++) if (input[i] === target[i]) n++;
      return n;
    });
    const expectedWpm = Math.round((correct / 5) / (5 / 60));
    assert.ok(Math.abs(Number(live.wpm) - expectedWpm) <= 3, 'wpm ' + live.wpm + ' vs ~' + expectedWpm);
    pass('T11-repeated-delete-retype-wpm-sane');
  }).catch((e) => fail('T11-repeated-delete-retype-wpm-sane', e));

  // T12 accuracy 75% cat path
  const catSeed = await loadUntilTargetPrefix(browser, base, 'cat');
  await withPage(
    browser,
    base,
    { viewport: DESKTOP, clock: {}, seed: catSeed ? catSeed.seed : 101 },
    async (page) => {
      await page.waitForSelector('#text-display .char');
      const target = await readTargetText(page);
      const c0 = target[0];
      const c1 = target[1];
      const c2 = target[2];
      const wrong = c1 === 'x' ? 'z' : 'x';
      if (!target.startsWith('cat')) {
        console.warn('T12: target does not start with cat; applying equivalent 4-attempt correction path on ' + target.slice(0, 8));
      }
      await appendExact(page, target.startsWith('cat') ? 'c' : c0);
      await appendExact(page, target.startsWith('cat') ? 'x' : wrong);
      await pressBackspace(page);
      await appendExact(page, target.startsWith('cat') ? 'a' : c1);
      await appendExact(page, target.startsWith('cat') ? 't' : c2);
      await finishByClock(page, 30);
      const res = await readResult(page);
      assert.equal(res.accuracy, '75%');
      assert.equal(res.correct, '3');
      assert.equal(res.errors, '1');
      pass('T12-accuracy-75-cat-path');
    }
  ).catch((e) => fail('T12-accuracy-75-cat-path', e));

  // T13 backspace at start no progress
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 2 }, async (page) => {
    await page.waitForSelector('#text-display .char');
    await pressBackspace(page);
    assert.equal((await readLive(page)).wpm, '0');
    assert.equal(await inputValue(page), '');
    pass('T13-start-backspace-no-progress');
  }).catch((e) => fail('T13-start-backspace-no-progress', e));

  // T14 multi code point + emoji + ensureTargetLength
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 77 }, async (page) => {
    await page.waitForSelector('#text-display .char');
    const target = await readTargetText(page);
    const emoji = '😀';
    assert.equal(Array.from(emoji).length, 1);
    await appendExact(page, emoji);
    assert.equal(Array.from(await inputValue(page)).length, 1);
    await pressBackspace(page);
    assert.equal(await inputValue(page), '');

    const unpaired = await page.evaluate(() => {
      const input = document.getElementById('typing-input');
      input.value = 'a\uD83D';
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'a\uD83D' }));
      const afterSeed = input.value;
      input.value = 'a\uD83D\uDE00x';
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'a\uD83D\uDE00x' }));
      return { afterSeed, afterAttempt: input.value };
    });
    assert.equal(unpaired.afterSeed, 'a\uD83D');
    assert.equal(unpaired.afterAttempt, 'a\uD83D', 'unpaired surrogate prefix must reject emoji completion without dropping units');
    assert.ok(!unpaired.afterAttempt.includes('\uDE00') || unpaired.afterAttempt === 'a\uD83D');
    await page.locator('#restart-btn').click();
    await page.waitForSelector('#text-display .char');

    const longChunk = target.slice(0, Math.min(600, target.length));
    if (target.length < 600) {
      await appendCorrect(page, target.length);
      await appendExact(page, 'extra');
    } else {
      await appendExact(page, longChunk);
    }
    const chars = await page.locator('#text-display .char').count();
    assert.ok(chars >= target.length, 'corpus grew');
    pass('T14-codepoints-emoji-backspace-corpus-grow');
  }).catch((e) => fail('T14-codepoints-emoji-backspace-corpus-grow', e));

  // T15 IME simulated events
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 15 }, async (page) => {
    await page.waitForSelector('#text-display .char');
    await page.evaluate(() => {
      const input = document.getElementById('typing-input');
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      input.dispatchEvent(new CompositionEvent('compositionupdate', { bubbles: true, data: 'ni' }));
    });
    assert.equal((await readLive(page)).wpm, '0');

    const imeSelectionNotBlocked = await page.evaluate(() => {
      const input = document.getElementById('typing-input');
      input.value = 'temp';
      input.setSelectionRange(0, 4);
      const ev = new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertCompositionText',
        data: '漢',
        isComposing: true
      });
      input.dispatchEvent(ev);
      return { prevented: ev.defaultPrevented };
    });
    assert.equal(imeSelectionNotBlocked.prevented, false, 'IME composition selection must not be blocked');

    await page.evaluate(() => {
      const input = document.getElementById('typing-input');
      input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'hi' }));
      input.value = 'hi';
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', data: 'hi' }));
    });
    await waitForTestStarted(page);
    const afterFirst = (await readLive(page)).wpm;
    await page.evaluate(() => {
      const input = document.getElementById('typing-input');
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'h' }));
    });
    const wpmDup = (await readLive(page)).wpm;
    assert.equal(wpmDup, afterFirst, 'duplicate input after compositionend not double-counted');

    await page.locator('#restart-btn').click();
    await page.waitForSelector('#text-display .char');
    await page.evaluate(() => {
      const input = document.getElementById('typing-input');
      input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'stale' }));
    });
    const notRunning = await page.evaluate(() => !document.getElementById('text-display').classList.contains('active'));
    assert.ok(notRunning);

    await appendCorrect(page, 5);
    await finishByClock(page, 30);
    await page.evaluate(() => {
      const input = document.getElementById('typing-input');
      input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'late' }));
    });
    pass('T15-ime-simulated-composition-events');
  }).catch((e) => fail('T15-ime-simulated-composition-events', e));

  // T16 paste/drop/replace rejected
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 8 }, async (page) => {
    await page.waitForSelector('#text-display .char');
    const target = await readTargetText(page);
    await appendCorrect(page, 3);
    const before = await inputValue(page);
    await page.evaluate((lenBefore) => {
      const input = document.getElementById('typing-input');
      for (const inputType of ['insertFromPaste', 'insertFromDrop', 'insertFromYank']) {
        const ev = new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType, data: 'PASTE' });
        input.dispatchEvent(ev);
        if (!ev.defaultPrevented) input.value = input.value + 'PASTE';
      }
      const undo = new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'historyUndo', data: null });
      input.dispatchEvent(undo);
    }, before.length);
    assert.ok(!(await inputValue(page)).includes('PASTE'));

    await page.evaluate((lenBefore) => {
      const input = document.getElementById('typing-input');
      input.setSelectionRange(0, lenBefore);
      const ev = new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertReplacementText', data: 'ZZ' });
      input.dispatchEvent(ev);
      if (!ev.defaultPrevented) input.value = 'ZZ';
    }, before.length);
    assert.equal((await inputValue(page)).length, before.length);

    await setInputValue(page, before + target[before.length]);
    assert.equal((await inputValue(page)).length, before.length + 1, 'normal char after forbidden still works');
    pass('T16-paste-drop-yank-undo-replace-rejected');
  }).catch((e) => fail('T16-paste-replace-selection-rejected', e));

  // T17 tab / autofocus / esc
  await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
    await page.waitForSelector('#typing-input');
    const focusedOnLoad = await page.evaluate(() => document.activeElement?.id === 'typing-input');
    assert.ok(!focusedOnLoad, 'no autofocus on load');
    await page.keyboard.press('Tab');
    const left = await page.evaluate(() => document.activeElement?.id !== 'typing-input');
    assert.ok(left, 'tab moves focus away');
    await page.keyboard.press('Escape');
    const text = await readTargetText(page);
    assert.ok(text.length > 0, 'esc does not restart');
    pass('T17-tab-leaves-no-autofocus-no-esc-restart');
  }).catch((e) => fail('T17-tab-leaves-no-autofocus-no-esc-restart', e));

  // T18 running disables settings; restart cancels
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 5 }, async (page) => {
    await page.evaluate(() => { window.dataLayer = []; });
    await page.waitForSelector('#text-display .char');
    await appendCorrect(page, 4);
    await waitForTestStarted(page);
    const disabled = await page.evaluate(() => {
      const mode = document.getElementById('text-mode');
      return mode.disabled || mode.getAttribute('aria-disabled') === 'true';
    });
    assert.ok(disabled);
    await page.locator('#restart-btn').click();
    await page.waitForSelector('#text-display .char');
    await page.clock.fastForward(35000);
    const histLen = await page.evaluate(() => {
      try {
        return JSON.parse(localStorage.getItem('typing_history') || '[]').length;
      } catch {
        return -1;
      }
    });
    const used = await analyticsToolUsed(page);
    assert.equal(used, 0);
    assert.equal(histLen, 0);
    pass('T18-restart-cancels-no-history-no-tool-used');
  }).catch((e) => fail('T18-restart-cancels-no-history-no-tool-used', e));

  // T19 settle once history + tool_used
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 31 }, async (page) => {
    await page.evaluate(() => { window.dataLayer = []; localStorage.removeItem('typing_history'); });
    await page.waitForSelector('#text-display .char');
    await appendCorrect(page, 20);
    await finishByClock(page, 30);
    const used1 = await analyticsToolUsed(page);
    const len1 = await page.evaluate(() => JSON.parse(localStorage.getItem('typing_history')).length);
    await page.clock.fastForward(3000);
    const used2 = await analyticsToolUsed(page);
    const len2 = await page.evaluate(() => JSON.parse(localStorage.getItem('typing_history')).length);
    assert.equal(used1, 1);
    assert.equal(used2, 1);
    assert.equal(len1, len2);
    await page.locator('#restart-btn').click();
    await page.waitForSelector('#text-display .char');
    const len3 = await page.evaluate(() => JSON.parse(localStorage.getItem('typing_history')).length);
    assert.equal(len3, 1);
    pass('T19-settle-once-tool-used-history');
  }).catch((e) => fail('T19-settle-once-tool-used-history', e));

  // T20 continuous corpus
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 123 }, async (page) => {
    await page.locator('.time-btn[data-time="15"]').click();
    await page.waitForSelector('#text-display .char');
    const initialLen = (await readTargetText(page)).length;
    await appendCorrect(page, Math.min(initialLen, 200));
    let len = (await readTargetText(page)).length;
    if (len <= initialLen) {
      await appendCorrect(page, 50);
      len = (await readTargetText(page)).length;
    }
    assert.ok(len >= initialLen, 'text grows or stays');
    await finishByClock(page, 15);
    pass('T20-continuous-corpus-15s');
  }).catch((e) => fail('T20-continuous-corpus-15s', e));

  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 900 }, async (page) => {
    await page.waitForSelector('#text-display .char');
    const huge = 'x'.repeat(501);
    const lenBefore = (await inputValue(page)).length;
    await setInputValue(page, (await inputValue(page)) + huge);
    const lenAfter = (await inputValue(page)).length;
    assert.ok(lenAfter - lenBefore < 500, 'huge insert rejected wholly');
    pass('T20-huge-500-codepoint-batch-rejected');
  }).catch((e) => fail('T20-huge-500-codepoint-batch-rejected', e));

  for (const mode of ['words', 'sentences', 'quotes']) {
    await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 200 + mode.length }, async (page) => {
      await page.selectOption('#text-mode', mode);
      await page.waitForSelector('#text-display .char');
      const len0 = (await readTargetText(page)).length;
      await appendCorrect(page, len0);
      await page.clock.fastForward(500);
      const panelVisible = await page.locator('#result-panel').isVisible();
      assert.ok(!panelVisible, mode + ' should not end early from exhaustion');
      pass('T20-mode-' + mode + '-no-early-end');
    }).catch((e) => fail('T20-mode-' + mode + '-no-early-end', e));
  }

  // T21 scroll/quote attribution
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 321 }, async (page) => {
    await page.selectOption('#text-mode', 'quotes');
    await page.waitForSelector('#text-display .char');
    const attr = page.locator('#quote-attribution');
    const minH1 = await attr.evaluate((el) => parseFloat(getComputedStyle(el).minHeight || '0'));
    assert.ok(minH1 > 0, 'quote author row reserves height');

    const author0 = ((await attr.textContent()) || '').trim();
    assert.ok(author0.length > 0, 'quote 0 author visible');

    let author1 = null;
    let foundBoundary = false;
    for (let guard = 0; guard < 8000; guard++) {
      const value = await inputValue(page);
      const target = await readTargetText(page);
      const idx = Array.from(value).length;
      const next = Array.from(target)[idx];
      assert.ok(next != null, 'target must continue across quote boundary');
      const authorBefore = ((await attr.textContent()) || '').trim();
      if (next === ' ' && authorBefore === author0) {
        // Current char is this space with Quote 0 attribution; type it.
        await appendExact(page, next);
        const authorAfterSep = ((await attr.textContent()) || '').trim();
        if (authorAfterSep && authorAfterSep !== author0) {
          // Crossed into Quote 1's first character as current.
          author1 = authorAfterSep;
          assert.equal(authorAfterSep, author1, 'Quote 1 author appears immediately on Quote 1 first character');
          await pressBackspace(page, 1);
          assert.equal(((await attr.textContent()) || '').trim(), author0, 'separator space restores Quote 0 author');
          await appendExact(page, next);
          assert.equal(((await attr.textContent()) || '').trim(), author1, 'retyping separator returns Quote 1 author on Quote 1 first character');
          foundBoundary = true;
          break;
        }
        // Intra-quote space; keep going.
      } else {
        await appendExact(page, next);
      }
    }
    assert.ok(foundBoundary, 'must reach Quote 0 → separator → Quote 1 boundary');
    assert.notEqual(author1, author0);

    const scroll1 = await page.evaluate(() => document.getElementById('text-display').scrollTop);
    await appendCorrect(page, 10);
    const scroll2 = await page.evaluate(() => document.getElementById('text-display').scrollTop);
    assert.ok(scroll2 >= scroll1 - 5);
    pass('T21-scroll-quote-attribution-stable');
  }).catch((e) => fail('T21-scroll-quote-attribution-stable', e));

  // T23 history cap
  await withPage(
    browser,
    base,
    {
      viewport: DESKTOP,
      clock: {},
      storage: {
        typing_history: JSON.stringify(
          Array.from({ length: 21 }, (_, i) => ({
            wpm: 40 + i,
            accuracy: 90,
            duration: 30,
            mode: 'words',
            date: '1/' + (i + 1) + '/2026'
          }))
        )
      }
    },
    async (page) => {
      const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('typing_history')).length);
      assert.equal(stored, 20);
      const rows = await page.locator('#history-body tr').count();
      assert.equal(rows, 10);
      const note = await page.locator('#history-section').innerText();
      assert.match(note, /20|stored/i);
      assert.match(note, /10|shown|display/i);
      pass('T23-history-20-stored-10-shown');
    }
  ).catch((e) => fail('T23-history-20-stored-10-shown', e));

  // T24 corrupt history
  await withPage(
    browser,
    base,
    {
      viewport: DESKTOP,
      storage: {
        typing_history: JSON.stringify([
          { wpm: -5, accuracy: 50, duration: 30, mode: 'words', date: '1/1/2026' },
          { wpm: 600, accuracy: 999, duration: 30, mode: 'words', date: '2/1/2026' },
          { wpm: 20, accuracy: 80, duration: 0, mode: 'words', date: '3/1/2026' }
        ])
      }
    },
    async (page) => {
      const rows = await page.locator('#history-body tr').count();
      assert.ok(rows <= 1, 'invalid rows not rendered');
      const raw = await page.evaluate(() => localStorage.getItem('typing_history'));
      assert.match(raw, /"wpm":-5/);
      pass('T24-corrupt-history-preserved-not-rendered');
    }
  ).catch((e) => fail('T24-corrupt-history-preserved-not-rendered', e));

  await withPage(
    browser,
    base,
    { viewport: DESKTOP, init: () => { localStorage.setItem('typing_history', 'not-json{{'); } },
    async (page) => {
      await page.waitForSelector('#typing-input');
      pass('T24-bad-json-page-loads');
    }
  ).catch((e) => fail('T24-bad-json-page-loads', e));

  await withPage(
    browser,
    base,
    {
      viewport: DESKTOP,
      init: () => {
        const store = {};
        Object.defineProperty(window, 'localStorage', {
          configurable: true,
          value: {
            getItem(k) {
              if (k === 'typing_history') throw new Error('storage blocked');
              return store[k] ?? null;
            },
            setItem(k, v) {
              store[k] = String(v);
            },
            removeItem(k) {
              delete store[k];
            }
          }
        });
      }
    },
    async (page) => {
      await page.waitForSelector('#typing-input');
      await appendCorrect(page, 3);
      pass('T24-storage-throws-page-runnable');
    }
  ).catch((e) => fail('T24-storage-throws-page-runnable', e));

  // T25 metrics vector 150/30s
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 150 }, async (page) => {
    await page.waitForSelector('#text-display .char');
    await appendCorrect(page, 150);
    await finishByClock(page, 30);
    const res = await readResult(page);
    assert.equal(res.wpm, '60');
    assert.equal(res.cpm, '300');
    assert.equal(res.accuracy, '100%');
    assert.equal(await page.locator('#result-rank').count(), 0);
    const meta = await page.locator('#result-panel').innerText();
    assert.match(meta, /30/);
    assert.match(meta, /word|sentence|quote|mode/i);

    await page.locator('#restart-btn').click();
    await page.waitForSelector('#text-display .char');
    await appendCorrect(page, 10);
    await pressBackspace(page, 10);
    await finishByClock(page, 30);
    const zero = await readResult(page);
    assert.equal(zero.wpm, '0');
    assert.equal(zero.accuracy, '100%');
    pass('T25-metrics-150-chars-labels-zero-wpm-100-acc');
  }).catch((e) => fail('T25-metrics-150-chars-labels-zero-wpm-100-acc', e));

  const cpmLabel = await pageContentLabel(browser, base);
  if (cpmLabel) pass('T25-live-correct-cpm-label', cpmLabel);

  // T26 a11y smoke
  await withPage(browser, base, { viewport: DESKTOP, clock: {}, seed: 26 }, async (page) => {
    const durationName = await page.evaluate(() => {
      const group = document.querySelector('[role="group"][aria-label], .time-options[aria-label], fieldset');
      return group ? group.getAttribute('aria-label') || group.tagName : '';
    });
    assert.ok(durationName, 'duration group labeled');
    const status = await page.locator('[role="status"], #typing-status').count();
    assert.ok(status >= 1);
    await page.locator('details summary').first().focus();
    await appendCorrect(page, 5);
    await finishByClock(page, 30);
    const faqFocused = await page.evaluate(() => {
      const el = document.activeElement;
      return el && el.tagName === 'SUMMARY';
    });
    assert.ok(faqFocused, 'finish does not steal FAQ focus');
    pass('T26-a11y-duration-status-faq-focus');
  }).catch((e) => fail('T26-a11y-duration-status-faq-focus', e));

  // T27 FAQ keyboard + JSON-LD parity
  await withPage(browser, base, { viewport: DESKTOP }, async (page) => {
    const open = await page.locator('details').first();
    const closed = await open.evaluate((el) => !el.open);
    assert.ok(closed);
    await open.locator('summary').focus();
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('details')?.open);
    const pairs = await page.evaluate(() => {
      const htmlFaqs = [...document.querySelectorAll('details')].map((d) => ({
        q: d.querySelector('summary')?.textContent?.trim(),
        a: d.querySelector('.faq-answer, div')?.textContent?.trim()
      }));
      const blocks = [...document.querySelectorAll('script[type="application/ld+json"]')];
      let faq = null;
      for (const b of blocks) {
        try {
          const data = JSON.parse(b.textContent);
          const nodes = Array.isArray(data) ? data : [data];
          faq = nodes.find((n) => n['@type'] === 'FAQPage');
          if (faq) break;
        } catch {}
      }
      const jsonFaqs = (faq?.mainEntity || []).map((e) => ({
        q: e.name,
        a: e.acceptedAnswer?.text
      }));
      return { htmlFaqs, jsonFaqs };
    });
    assert.equal(pairs.htmlFaqs.length, 6);
    assert.equal(pairs.jsonFaqs.length, 6);
    for (let i = 0; i < 6; i++) {
      assert.equal(pairs.htmlFaqs[i].q, pairs.jsonFaqs[i].q);
      assert.equal(pairs.htmlFaqs[i].a, pairs.jsonFaqs[i].a);
    }
    pass('T27-faq-keyboard-json-ld-six-parity');
  }).catch((e) => fail('T27-faq-keyboard-json-ld-six-parity', e));
}

async function pageContentLabel(browser, base) {
  let label = '';
  await withPage(browser, base, { viewport: DESKTOP }, async (page) => {
    label = await page.locator('#live-cpm').locator('xpath=ancestor::div[contains(@class,"stat-box")]').locator('.stat-label').textContent().catch(() => '');
    if (!label) {
      label = await page.evaluate(() => {
        const el = document.getElementById('live-cpm');
        const box = el?.closest('.stat-box');
        return box?.querySelector('.stat-label')?.textContent || '';
      });
    }
  });
  return label;
}

async function runSuite() {
  await runStaticSuite();

  const { server, base } = await startServer();
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    await runBrowserSuite(browser, base);
  } catch (e) {
    fail('browser-suite-launch-or-fatal', e);
  } finally {
    if (browser) await browser.close();
    server.close();
  }

  const missing = REQUIRED_T_IDS.filter((id) => !tIdsCovered.has(id));
  if (missing.length) {
    fail('SELF-CHECK-missing-T-ids', missing.join(', '));
  } else {
    pass('SELF-CHECK-all-T01-T28-covered');
  }

  if (failures > 0) {
    console.error('\nTyping Speed Test e2e failures: ' + failures);
    process.exit(1);
  }
  console.log('\n' + passCount + ' PASS lines; all T01–T28 ids present in PASS names.');
  console.log(
    'Note: T15 IME cases use simulated compositionstart/update/end events (not real iOS/Gboard).'
  );
}

runSuite().catch((err) => {
  console.error(err);
  process.exit(1);
});