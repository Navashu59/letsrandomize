#!/usr/bin/env node
/**
 * Aim Trainer Playwright checks across Chromium / Firefox / WebKit and 6 viewports.
 * Blocks production GA4. Simulated viewports are not physical-device tests.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const ARTIFACTS = '/opt/cursor/artifacts';
const TITLE = 'Aim Trainer – Free Online Aim Test & Mouse Accuracy';
const H1 = 'Aim Trainer – Free Online Aim & Mouse Accuracy Test';
const DESCRIPTION = 'Test and improve your mouse aim with four free browser training modes. Measure your accuracy, target speed, and personal best. No download or signup.';
const VIEWPORTS = [
  { name: '1280x800', width: 1280, height: 800 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '360x800', width: 360, height: 800 },
  { name: '390x844', width: 390, height: 844 },
  { name: '430x932', width: 430, height: 932 }
];
const ENGINES = [
  ['chromium', chromium],
  ['firefox', firefox],
  ['webkit', webkit]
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

async function withPage(browser, base, viewport, fn) {
  const context = await browser.newContext({ viewport, hasTouch: viewport.width < 500 });
  const page = await context.newPage();
  const errors = [];
  const blockedGa = [];
  const finishedExternal = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (/Failed to load resource|googletagmanager|google-analytics|ERR_FAILED/i.test(text)) return;
    errors.push(text);
  });
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (/google-analytics|googletagmanager|analytics\.google|\/g\/collect/.test(url)) {
      blockedGa.push(url);
      return route.fulfill({ status: 204, body: '' });
    }
    if (url.startsWith(base + '/')) return route.continue();
    return route.abort();
  });
  await page.goto(base + '/tools/aim-trainer/', { waitUntil: 'load', timeout: 45000 });
  await page.waitForTimeout(250);
  try {
    await fn(page, { errors, blockedGa, finishedExternal, context });
    assert.deepEqual(errors, [], 'console/page errors: ' + errors.join(' | '));
    assert.ok(blockedGa.length >= 1, 'expected GA4 requests to be intercepted');
  } finally {
    await context.close();
  }
}

async function pointer(page, x, y, extra = {}) {
  await page.evaluate(({ x, y, extra }) => {
    const arena = document.getElementById('arena');
    arena.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: extra.button == null ? 0 : extra.button,
      isPrimary: extra.isPrimary !== false,
      pointerId: extra.pointerId || 1,
      pointerType: extra.pointerType || 'mouse',
      clientX: x,
      clientY: y
    }));
    arena.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true,
      pointerId: extra.pointerId || 1,
      pointerType: extra.pointerType || 'mouse',
      clientX: x,
      clientY: y
    }));
  }, { x, y, extra });
}

async function clickStart(page) {
  const box = await page.locator('#aim-start-target').boundingBox();
  assert.ok(box, 'START target missing');
  await pointer(page, box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForSelector('.aim-target', { timeout: 5000 });
  await page.waitForTimeout(40);
}

async function hitCurrentTarget(page) {
  await page.waitForSelector('.aim-target', { timeout: 5000 });
  await page.waitForTimeout(30);
  const box = await page.locator('.aim-target').boundingBox();
  assert.ok(box, 'active target missing');
  await pointer(page, box.x + box.width / 2, box.y + box.height / 2);
}

async function completeRound(page, n) {
  await clickStart(page);
  for (let i = 0; i < n; i++) {
    await hitCurrentTarget(page);
  }
  await page.waitForSelector('#results:not([hidden])', { timeout: 8000 });
}

async function overflowOk(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
}

async function runEngine(name, launcher, base, report) {
  let browser;
  try {
    browser = await launcher.launch({ headless: true });
  } catch (err) {
    const message = String(err.message || err);
    const missing = /Executable doesn't exist|Please run the following command to download new browsers|browserType\.launch: .*ENOENT/i.test(message);
    if (!missing) throw err;
    console.error('SKIP ' + name + ': browser engine is not installed on this host — ' + message.split('\n')[0]);
    report.engines[name] = { available: false, skipped: true, error: message };
    return;
  }
  report.engines[name] = { available: true, viewports: {} };
  try {
    for (const vp of VIEWPORTS) {
      await withPage(browser, base, vp, async (page) => {
        assert.equal(await page.title(), TITLE);
        assert.equal(await page.locator('h1').innerText(), H1);
        assert.equal(await overflowOk(page), true, vp.name + ' horizontal overflow');
        const startVisible = await page.locator('#aim-start-target').isVisible();
        assert.equal(startVisible, true, vp.name + ' START visible');
        const startBox = await page.locator('#aim-start-target').boundingBox();
        assert.ok(startBox && startBox.y >= 0 && startBox.y + startBox.height <= vp.height + 1, vp.name + ' START not fully in first viewport');
        const modeBox = await page.locator('.aim-mode-btn').first().boundingBox();
        assert.ok(modeBox.height >= 44 && modeBox.width >= 44, vp.name + ' mode button < 44px');
        report.engines[name].viewports[vp.name] = 'pass';
      });
    }

    await withPage(browser, base, { width: 1280, height: 800 }, async (page, ctx) => {
      const desc = await page.locator('meta[name="description"]').getAttribute('content');
      assert.equal(desc, DESCRIPTION);
      const h2 = await page.locator('h2').allInnerTexts();
      assert.ok(h2.includes('How to Use This 2D Aim Trainer'));
      assert.ok(h2.includes('Aim Training Modes'));
      assert.ok(h2.includes('Frequently Asked Questions'));
      const schema = await page.locator('script[type="application/ld+json"]').innerText();
      assert.ok(schema.includes('FAQPage'));
      assert.ok(!schema.includes('AggregateRating'));

      await clickStart(page);
      const started = await page.evaluate(() => (window.dataLayer || []).some((e) => Array.from(e)[1] === 'test_started'));
      assert.equal(started, true);
      const hitsBefore = await page.locator('#liveHits').innerText();
      assert.equal(hitsBefore, '0', 'START click must not score');

      const target = await page.locator('.aim-target').boundingBox();
      await pointer(page, target.x + target.width / 2, target.y + target.height / 2, { button: 2 });
      assert.equal(await page.locator('#liveHits').innerText(), '0', 'right click ignored');
      await pointer(page, target.x + target.width / 2, target.y + target.height / 2, { isPrimary: false, pointerId: 2 });
      assert.equal(await page.locator('#liveHits').innerText(), '0', 'non-primary ignored');

      await hitCurrentTarget(page);
      assert.equal(await page.locator('#liveHits').innerText(), '1');

      const missBox = await page.locator('#arena').boundingBox();
      await pointer(page, missBox.x + 8, missBox.y + 8);
      assert.equal(await page.locator('#liveMisses').innerText(), '1');

      await page.locator('.aim-toolbar-standard [data-stop]').click();
      await page.waitForSelector('#aim-banner:not([hidden])');
      const completed = await page.evaluate(() => (window.dataLayer || []).some((e) => Array.from(e)[1] === 'test_completed'));
      assert.equal(completed, false, 'Stop must not fire test_completed');

      await page.locator('.aim-toolbar-standard [data-restart]').click();
      await clickStart(page);
      await page.locator('.aim-mode-btn[data-mode="speed"]').click();
      await page.waitForSelector('#aim-start-target');

      await page.locator('.aim-toolbar-standard [data-sound-toggle]').click();
      assert.equal(await page.locator('.aim-toolbar-standard [data-sound-toggle]').innerText(), 'Sound: On');
      const soundPref = await page.evaluate(() => JSON.parse(localStorage.getItem('aimTrainer_v2') || '{}').prefs.soundEnabled);
      assert.equal(soundPref, true);

      await page.evaluate(() => {
        localStorage.setItem('aimHistory', JSON.stringify([{ mode: 'tracking', score: 9, acc: 70, avg: 410, ts: 1 }]));
        localStorage.setItem('aimTrainer_v2', '{bad');
      });
      await page.reload({ waitUntil: 'load' });
      await completeRound(page, 30);
      assert.equal(await page.locator('#resScore').innerText() !== '', true);
      const v2 = await page.evaluate(() => JSON.parse(localStorage.getItem('aimTrainer_v2')));
      assert.equal(v2.schemaVersion, 2);
      const legacy = await page.evaluate(() => localStorage.getItem('aimHistory'));
      assert.ok(legacy.includes('tracking'));
      assert.ok(await page.locator('#legacy-archive').innerText().then((t) => t.includes('Legacy v1')));

      const events = await page.evaluate(() => (window.dataLayer || []).map((e) => Array.from(e)));
      const completedEvents = events.filter((e) => e[0] === 'event' && e[1] === 'test_completed');
      assert.equal(completedEvents.length, 1);
      const payload = completedEvents[0][2] || {};
      assert.ok(payload.score_bucket);
      assert.equal(payload.scoring_version, 'v2');
      assert.equal(payload.score, undefined);
      assert.equal(JSON.stringify(payload).includes('hitTimes'), false);

      await page.evaluate(() => {
        window.__shareCalls = [];
        navigator.share = async () => {
          window.__shareCalls.push('share');
          const err = new Error('cancel');
          err.name = 'AbortError';
          throw err;
        };
      });
      await page.locator('#shareBtn').click();
      await page.waitForTimeout(100);
      assert.equal(await page.locator('#share-status').innerText(), 'Share canceled');

      await page.evaluate(() => {
        navigator.share = undefined;
        navigator.clipboard.writeText = async () => {};
      });
      await page.locator('#shareBtn').click();
      await page.waitForTimeout(100);
      assert.equal(await page.locator('#share-status').innerText(), 'Result Copied!');

      await page.locator('.aim-toolbar-standard [data-focus-toggle]').click();
      await page.waitForTimeout(200);
      assert.equal(await page.locator('#aim-workspace').evaluate((el) => el.classList.contains('is-focus')), true);
      if (name === 'chromium') {
        fs.mkdirSync(ARTIFACTS, { recursive: true });
        await page.screenshot({ path: path.join(ARTIFACTS, 'desktop-1280x800-focus.png'), fullPage: false });
      }
      await page.locator('.aim-focus-hud [data-focus-toggle]').click();
      await page.waitForTimeout(150);
      assert.equal(await page.locator('#aim-workspace').evaluate((el) => el.classList.contains('is-focus')), false);

      await page.locator('.aim-mode-btn[data-mode="moving"]').click();
      await clickStart(page);
      const bounds = await page.evaluate(async () => {
        const arena = document.getElementById('arena');
        const samples = [];
        const start = performance.now();
        while (performance.now() - start < 1200) {
          const t = arena.querySelector('.aim-target');
          if (t) {
            const r = t.getBoundingClientRect();
            const a = arena.getBoundingClientRect();
            samples.push({
              left: r.left - a.left,
              top: r.top - a.top,
              right: r.right - a.left,
              bottom: r.bottom - a.top,
              aw: a.width,
              ah: a.height
            });
          }
          await new Promise((res) => requestAnimationFrame(res));
        }
        return samples;
      });
      assert.ok(bounds.length > 5);
      for (const s of bounds) {
        assert.ok(s.left >= -1 && s.top >= -1 && s.right <= s.aw + 1 && s.bottom <= s.ah + 1, 'moving target escaped arena');
      }
      await page.locator('.aim-toolbar-standard [data-stop]').click();

      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      report.engines[name].functional = 'pass';
      void ctx;
    });

    if (name === 'chromium') {
      fs.mkdirSync(ARTIFACTS, { recursive: true });
      await withPage(browser, base, { width: 1280, height: 800 }, async (page) => {
        await page.screenshot({ path: path.join(ARTIFACTS, 'desktop-1280x800-initial.png'), fullPage: false });
        await completeRound(page, 30);
        await page.locator('#results').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(ARTIFACTS, 'desktop-1280x800-results.png'), fullPage: false });
      });
      await withPage(browser, base, { width: 390, height: 844 }, async (page) => {
        await page.screenshot({ path: path.join(ARTIFACTS, 'mobile-390x844-initial.png'), fullPage: false });
        await page.locator('.aim-toolbar-standard [data-focus-toggle]').click();
        await page.waitForTimeout(200);
        await page.screenshot({ path: path.join(ARTIFACTS, 'mobile-390x844-focus.png'), fullPage: false });
        await page.locator('.aim-focus-hud [data-focus-toggle]').click();
        await completeRound(page, 30);
        await page.locator('#results').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(ARTIFACTS, 'mobile-390x844-results.png'), fullPage: false });
      });
    }
  } finally {
    await browser.close();
  }
}

async function main() {
  const { server, base } = await startServer();
  const report = { engines: {}, screenshots: [] };
  fs.mkdirSync(ARTIFACTS, { recursive: true });
  for (const file of [
    'desktop-1280x800-initial.png',
    'desktop-1280x800-focus.png',
    'desktop-1280x800-results.png',
    'mobile-390x844-initial.png',
    'mobile-390x844-focus.png',
    'mobile-390x844-results.png'
  ]) {
    const p = path.join(ARTIFACTS, file);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  try {
    for (const [name, launcher] of ENGINES) {
      await runEngine(name, launcher, base, report);
    }
  } finally {
    server.close();
  }
  const expected = [
    'desktop-1280x800-initial.png',
    'desktop-1280x800-focus.png',
    'desktop-1280x800-results.png',
    'mobile-390x844-initial.png',
    'mobile-390x844-focus.png',
    'mobile-390x844-results.png'
  ];
  report.screenshots = expected.map((file) => {
    const p = path.join(ARTIFACTS, file);
    return { file: p, exists: fs.existsSync(p) };
  });
  console.log(JSON.stringify(report, null, 2));
  const engines = Object.values(report.engines);
  const available = engines.filter((e) => e.available);
  const failed = available.some((e) => e.functional !== 'pass' || Object.values(e.viewports || {}).some((v) => v !== 'pass'));
  const missingScreenshots = report.screenshots.filter((s) => !s.exists);
  if (available.length === 0) {
    console.error('All tested browser engines failed or were unavailable.');
    process.exit(1);
  }
  if (failed) process.exit(1);
  if (missingScreenshots.length) {
    console.error('Missing expected screenshots: ' + missingScreenshots.map((s) => s.file).join(', '));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
