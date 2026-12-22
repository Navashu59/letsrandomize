#!/usr/bin/env node
/**
 * P0 regression checks for /tools/reaction-time-test/.
 * Standalone Playwright/Node script. Does not modify package.json.
 *
 * Playwright results are simulated-environment results.
 * Real-device testing is NOT EXECUTED by this script.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PAGE_PATH = '/tools/reaction-time-test/';
const HTML_FILE = path.join(PUBLIC, 'tools/reaction-time-test/index.html');
const VISUAL_KEY = 'rt_results_visual_v1';
const LEGACY_KEY = 'rt_results';
const LEGACY_SEED = [111, 222, 333];
const GUIDE_HREF = '/guides/reaction-time-scores/';

const BANNED_COPY = [
  /faster than approximately/i,
  /How You Compare/i,
  /getPercentile/,
  /getRating/,
  /Incredible!/,
  /Above Average/,
  /Below Average/,
  /Keep Practicing!/,
  /Average Reaction Time by Age/i,
  /150-180ms/i,
  /150–180ms/i,
  /Usain Bolt/i,
  /accurate to within a few milliseconds/i,
  /under 150ms is exceptional/i,
  /under 170ms is exceptional/i,
  /average benchmarks/i,
  /Professional gamers typically react/i,
  /Professional esports players/i,
  /compare against the human average/i,
  /compare to human averages/i,
  /compare to averages/i,
];

const results = [];

function record(name, status, detail = '') {
  results.push({ name, status, detail });
  const suffix = detail ? ' — ' + detail : '';
  console.log(status + ': ' + name + suffix);
}

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const filePath = path.join(PUBLIC, reqPath === '/' ? 'index.html' : reqPath);
      const resolved = path.resolve(filePath);
      if (!resolved.startsWith(path.resolve(PUBLIC))) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      fs.readFile(resolved, (err, data) => {
        if (err) {
          const index = path.join(resolved, 'index.html');
          fs.readFile(index, (err2, data2) => {
            if (err2) {
              res.writeHead(404);
              res.end('Not found');
            } else {
              res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
              res.end(data2);
            }
          });
          return;
        }
        const ext = path.extname(resolved);
        const ct = {
          '.html': 'text/html; charset=utf-8',
          '.css': 'text/css',
          '.js': 'application/javascript',
          '.svg': 'image/svg+xml',
          '.json': 'application/json',
          '.png': 'image/png',
          '.ico': 'image/x-icon',
        }[ext] || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': ct });
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, base: 'http://127.0.0.1:' + server.address().port }));
  });
}

function extractFaqFromHtml(html) {
  const items = [...html.matchAll(/<button class="faq-q"[^>]*>([\s\S]*?)<\/button>\s*<div class="faq-a">([\s\S]*?)<\/div>/g)];
  return items.map((match) => ({
    q: match[1].replace(/<[^>]+>/g, '').trim(),
    a: match[2].replace(/<[^>]+>/g, '').trim(),
  }));
}

function extractFaqFromSchema(html) {
  const scripts = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  for (const script of scripts) {
    const parsed = JSON.parse(script[1]);
    const blocks = Array.isArray(parsed) ? parsed : [parsed];
    const faq = blocks.find((block) => block['@type'] === 'FAQPage');
    if (faq) {
      return faq.mainEntity.map((item) => ({
        q: item.name,
        a: item.acceptedAnswer.text,
      }));
    }
  }
  return [];
}

async function withPage(browser, base, viewport, fn) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const failedLocal = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('requestfailed', (req) => {
    const url = req.url();
    if (url.startsWith(base)) failedLocal.push(url + ' ' + (req.failure()?.errorText || ''));
  });
  page.on('response', (res) => {
    const url = res.url();
    if (url.startsWith(base) && res.status() >= 400) {
      failedLocal.push(url + ' HTTP ' + res.status());
    }
  });

  await page.route(/google-analytics|googletagmanager|analytics\.google|\/g\/collect|googlesyndication|doubleclick|googleadservices|cloudflareinsights/, (route) => route.abort());

  try {
    await fn(page, { consoleErrors, pageErrors, failedLocal });
  } finally {
    await context.close();
  }
}

async function seedLegacy(page) {
  await page.addInitScript((seed) => {
    localStorage.setItem('rt_results', JSON.stringify(seed));
  }, LEGACY_SEED);
}

async function completeVisualTrial(page, method) {
  const area = page.locator('#rt-area');
  await area.click();
  await page.waitForFunction(() => document.getElementById('rt-area').classList.contains('rt-area--waiting'), null, { timeout: 3000 });
  await page.waitForFunction(() => document.getElementById('rt-area').classList.contains('rt-area--ready'), null, { timeout: 8000 });
  if (method === 'space') {
    await page.keyboard.press('Space');
  } else {
    await area.click();
  }
  await page.waitForFunction(() => document.getElementById('rt-area').classList.contains('rt-area--result'), null, { timeout: 3000 });
  const ms = Number(await page.locator('#rt-time').textContent());
  assert.ok(Number.isFinite(ms) && ms >= 0, 'recorded reaction time should be a finite millisecond value');
  return ms;
}

async function readStorage(page) {
  return page.evaluate(() => ({
    visual: localStorage.getItem('rt_results_visual_v1'),
    legacy: localStorage.getItem('rt_results'),
  }));
}

function parseArray(raw) {
  if (raw == null) return null;
  const parsed = JSON.parse(raw);
  assert.ok(Array.isArray(parsed), 'stored value should be an array');
  return parsed;
}

async function run() {
  const html = fs.readFileSync(HTML_FILE, 'utf8');

  try {
    for (const pattern of BANNED_COPY) {
      assert.doesNotMatch(html, pattern, 'banned copy still present: ' + pattern);
    }
    assert.match(html, /href="\/guides\/reaction-time-scores\/"/);
    assert.match(html, /onclick="handleClick\(\)"/);
    assert.doesNotMatch(html, /pointerdown/);
    assert.match(html, /rt_results_visual_v1/);
    assert.doesNotMatch(html, /localStorage\.setItem\('rt_results'/);
    assert.doesNotMatch(html, /localStorage\.removeItem\('rt_results'\)/);
    assert.match(html, /trackTestStarted\('reaction_time_test'\)/);
    assert.match(html, /trackTestCompleted\('reaction_time_test'/);
    record('HTML/Schema unsourced claims removed and visual storage key present', 'PASS');
  } catch (err) {
    record('HTML/Schema unsourced claims removed and visual storage key present', 'FAIL', err.message);
  }

  try {
    const visible = extractFaqFromHtml(html);
    const schema = extractFaqFromSchema(html);
    assert.equal(visible.length, 6);
    assert.deepEqual(visible, schema);
    const title = html.match(/<title>([^<]+)<\/title>/)[1];
    const meta = html.match(/<meta name="description" content="([^"]+)"/)[1];
    const ogTitle = html.match(/<meta property="og:title" content="([^"]+)"/)[1];
    const ogDesc = html.match(/<meta property="og:description" content="([^"]+)"/)[1];
    const twTitle = html.match(/<meta name="twitter:title" content="([^"]+)"/)[1];
    const twDesc = html.match(/<meta name="twitter:description" content="([^"]+)"/)[1];
    assert.equal(ogTitle, title);
    assert.equal(twTitle, title);
    assert.equal(ogDesc, meta);
    assert.equal(twDesc, meta);
    record('FAQ HTML matches FAQ Schema and Title/Meta/OG/Twitter are synced', 'PASS');
  } catch (err) {
    record('FAQ HTML matches FAQ Schema and Title/Meta/OG/Twitter are synced', 'FAIL', err.message);
  }

  const { server, base } = await startServer();
  const browser = await chromium.launch({ headless: true });

  try {
    await withPage(browser, base, { width: 1280, height: 800 }, async (page, logs) => {
      await seedLegacy(page);
      await page.goto(base + PAGE_PATH, { waitUntil: 'networkidle' });

      const audioBtn = page.locator('.rt-mode-btn[data-mode="audio"]');
      assert.equal(await audioBtn.isDisabled(), true);
      assert.match(await audioBtn.textContent(), /paused/i);
      assert.match(await page.locator('#rt-audio-note').textContent(), /Audio mode is paused/);

      const clickMs = await completeVisualTrial(page, 'click');
      let stored = await readStorage(page);
      assert.equal(stored.legacy, JSON.stringify(LEGACY_SEED), 'legacy rt_results must stay untouched');
      const visualAfterClick = parseArray(stored.visual);
      assert.equal(visualAfterClick.length, 1);
      assert.equal(visualAfterClick[0], clickMs);
      assert.equal(await page.locator('#stat-current').textContent(), String(clickMs));
      assert.equal(await page.locator('#stat-attempts').textContent(), '1');
      assert.equal(await page.locator('#stat-avg').textContent(), String(clickMs));
      assert.equal(await page.locator('#stat-best').textContent(), String(clickMs));
      assert.equal(await page.locator('#rt-rating').isVisible(), false);
      assert.equal(await page.locator('#rt-percentile').count(), 0);
      assert.match(await page.locator('#rt-legacy-note').textContent(), /kept separately/);

      const spaceMs = await completeVisualTrial(page, 'space');
      stored = await readStorage(page);
      assert.equal(stored.legacy, JSON.stringify(LEGACY_SEED));
      const visualAfterSpace = parseArray(stored.visual);
      assert.equal(visualAfterSpace.length, 2);
      assert.equal(visualAfterSpace[1], spaceMs);
      const expectedAvg = Math.round((clickMs + spaceMs) / 2);
      assert.equal(await page.locator('#stat-avg').textContent(), String(expectedAvg));
      assert.equal(await page.locator('#stat-attempts').textContent(), '2');
      assert.ok(!visualAfterSpace.includes(111) && !visualAfterSpace.includes(222) && !visualAfterSpace.includes(333));

      await page.locator('#rt-area').click();
      await page.waitForFunction(() => document.getElementById('rt-area').classList.contains('rt-area--waiting'));
      await page.evaluate(() => window.setMode('audio'));
      await page.waitForFunction(() => document.getElementById('rt-area').classList.contains('rt-area--idle'));
      const afterCancel = await page.locator('#rt-area').getAttribute('class');
      assert.ok(!afterCancel.includes('rt-area--ready'), 'cancelled audio switch must not leak a green ready state');
      stored = await readStorage(page);
      assert.equal(parseArray(stored.visual).length, 2, 'cancelled trial must not save a score');
      assert.equal(stored.legacy, JSON.stringify(LEGACY_SEED));

      await page.evaluate(() => window.setMode('audio'));
      await page.locator('#rt-area').click();
      await page.waitForFunction(() => document.getElementById('rt-area').classList.contains('rt-area--waiting'));
      const waitingTitle = await page.locator('#rt-title').textContent();
      assert.equal(waitingTitle, 'Wait for it...');
      await page.waitForFunction(() => document.getElementById('rt-area').classList.contains('rt-area--ready'), null, { timeout: 8000 });
      const readyClass = await page.locator('#rt-area').getAttribute('class');
      const readyTitle = await page.locator('#rt-title').textContent();
      assert.match(readyClass, /rt-area--ready/);
      assert.equal(readyTitle, 'CLICK NOW!');
      await page.locator('#rt-area').click();
      await page.waitForFunction(() => document.getElementById('rt-area').classList.contains('rt-area--result'));

      stored = await readStorage(page);
      assert.equal(stored.legacy, JSON.stringify(LEGACY_SEED));
      assert.equal(parseArray(stored.visual).length, 3);

      await page.locator('button:has-text("Reset Visual Stats")').click();
      stored = await readStorage(page);
      assert.equal(stored.visual, null);
      assert.equal(stored.legacy, JSON.stringify(LEGACY_SEED), 'reset must not delete legacy rt_results');

      const events = await page.evaluate(() => (window.dataLayer || []).map((entry) => Array.from(entry)));
      const completed = events.filter((entry) => entry[0] === 'event' && entry[1] === 'test_completed');
      const toolUsed = events.filter((entry) => entry[0] === 'event' && entry[1] === 'tool_used');
      assert.ok(completed.length >= 3, 'existing test_completed events should still fire');
      assert.ok(toolUsed.length >= 3, 'existing tool_used events should still fire');
      assert.equal(completed[0][2].tool_name, 'reaction_time_test');

      const guideLinks = await page.locator('a[href="/guides/reaction-time-scores/"]').count();
      assert.ok(guideLinks >= 1);

      const localFailures = logs.failedLocal.filter((item) => !/favicon|apple-touch-icon/.test(item));
      assert.deepEqual(logs.pageErrors, []);
      assert.deepEqual(localFailures, []);
      const unexpectedConsole = logs.consoleErrors.filter((text) => !/Failed to load resource|net::ERR_FAILED|googletagmanager|google-analytics/.test(text));
      assert.deepEqual(unexpectedConsole, []);

      record('Desktop visual click/Space flow, legacy isolation, audio pause, GA4 compatibility', 'PASS');
    });
  } catch (err) {
    record('Desktop visual click/Space flow, legacy isolation, audio pause, GA4 compatibility', 'FAIL', err.message);
  }

  try {
    await withPage(browser, base, { width: 390, height: 844 }, async (page, logs) => {
      await seedLegacy(page);
      await page.goto(base + PAGE_PATH, { waitUntil: 'networkidle' });
      assert.equal(await page.locator('.rt-mode-btn[data-mode="audio"]').isDisabled(), true);
      const ms = await completeVisualTrial(page, 'click');
      const stored = await readStorage(page);
      assert.equal(stored.legacy, JSON.stringify(LEGACY_SEED));
      assert.deepEqual(parseArray(stored.visual), [ms]);
      assert.equal(await page.locator('#rt-stats').isVisible(), true);
      const localFailures = logs.failedLocal.filter((item) => !/favicon|apple-touch-icon/.test(item));
      assert.deepEqual(logs.pageErrors, []);
      assert.deepEqual(localFailures, []);
      record('Simulated mobile viewport visual interaction and local resource check', 'PASS');
    });
  } catch (err) {
    record('Simulated mobile viewport visual interaction and local resource check', 'FAIL', err.message);
  }

  await browser.close();
  server.close();

  record('Real-device / physical mobile testing', 'NOT EXECUTED', 'Playwright desktop + simulated mobile only');

  const failed = results.filter((item) => item.status === 'FAIL');
  console.log('\nSummary');
  for (const item of results) {
    console.log('- ' + item.status + ': ' + item.name + (item.detail ? ' (' + item.detail + ')' : ''));
  }
  if (failed.length) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
