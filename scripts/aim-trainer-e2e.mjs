#!/usr/bin/env node
/**
 * Aim Trainer Playwright E2E checks.
 * PR #21 P0+P1 requirements:
 *   - Configurable engines / artifacts
 *   - Static layout across 6 viewports
 *   - Native mouse gameplay
 *   - Emulated mobile native touch (Chromium/WebKit only)
 *   - Security (XSS / corrupt localStorage) + GA4 isolation
 *   - Screenshots + structured JSON report
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');

const ARTIFACTS = process.env.AIM_E2E_ARTIFACTS || path.join(os.tmpdir(), 'aim-trainer-e2e-artifacts');
const REQUESTED_ENGINES = (process.env.AIM_E2E_ENGINES || 'chromium').split(',').map((s) => s.trim()).filter(Boolean);

const LAUNCHERS = { chromium, firefox, webkit };

const STANDARD_VIEWPORTS = [
  { name: '1280x800', width: 1280, height: 800 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '430x932', width: 430, height: 932 },
  { name: '390x844', width: 390, height: 844 },
  { name: '360x800', width: 360, height: 800 }
];

const BASE_VIEWPORT = { width: 1280, height: 800 };

let anyFailure = false;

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
  const { viewport, hasTouch = false, isMobile = false, seedLocalStorage } = opts;
  const context = await browser.newContext({ viewport, hasTouch, isMobile });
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

  if (seedLocalStorage) {
    await page.addInitScript((data) => {
      for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v);
    }, seedLocalStorage);
  }

  await page.goto(base + '/tools/aim-trainer/', { waitUntil: 'load', timeout: 45000 });
  await page.waitForTimeout(250);

  try {
    const out = await fn(page, { errors, context });
    assert.deepStrictEqual(errors, [], 'page/console errors: ' + errors.join(' | '));
    return out;
  } finally {
    await context.close();
  }
}

function centerOf(box) {
  return [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)];
}

async function nativeClick(page, selector) {
  const box = await page.locator(selector).first().boundingBox();
  assert.ok(box, `${selector} not visible`);
  const [x, y] = centerOf(box);
  await page.mouse.click(x, y);
}

async function nativeClickTarget(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const rect = await page.locator('.aim-target').first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  });
  assert.ok(rect && rect.width > 0, 'active target not visible');
  const [x, y] = centerOf(rect);
  await page.mouse.click(x, y);
}

async function tapCenter(page, selector) {
  const box = await page.locator(selector).first().boundingBox();
  assert.ok(box, `${selector} not visible`);
  const [x, y] = centerOf(box);
  await page.touchscreen.tap(x, y);
}

async function tapTarget(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const rect = await page.locator('.aim-target').first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  });
  assert.ok(rect && rect.width > 0, 'active target not visible');
  const [x, y] = centerOf(rect);
  await page.touchscreen.tap(x, y);
}

async function completeClassicRoundWithMouse(page) {
  await nativeClick(page, '.aim-start-target');
  for (let i = 0; i < 30; i++) {
    const target = page.locator('.aim-target').first();
    await target.waitFor({ state: 'visible', timeout: 5000 });
    const prevProg = await page.locator('#liveProgress').innerText();
    await nativeClickTarget(page);
    if (i < 29) {
      await page.waitForFunction(
        (prev) => document.getElementById('liveProgress')?.textContent !== prev,
        prevProg,
        { timeout: 5000 }
      );
    }
  }
  await page.locator('#results').waitFor({ state: 'visible', timeout: 10000 });
}

async function completeClassicRoundWithTouch(page) {
  await tapCenter(page, '.aim-start-target');
  for (let i = 0; i < 30; i++) {
    const target = page.locator('.aim-target').first();
    await target.waitFor({ state: 'visible', timeout: 5000 });
    const prevProg = await page.locator('#liveProgress').innerText();
    await tapTarget(page);
    if (i < 29) {
      await page.waitForFunction(
        (prev) => document.getElementById('liveProgress')?.textContent !== prev,
        prevProg,
        { timeout: 5000 }
      );
    }
  }
  await page.locator('#results').waitFor({ state: 'visible', timeout: 10000 });
}

async function sectionAStaticLayout(browser, base, engineName, report) {
  report.staticLayout[engineName] = { status: 'PASS', viewports: {} };

  for (const vp of STANDARD_VIEWPORTS) {
    try {
      await withPage(browser, base, { viewport: vp }, async (page) => {
        if (engineName === 'chromium') {
          if (vp.name === '1280x800') {
            await page.screenshot({ path: path.join(ARTIFACTS, 'aim-desktop-1280x800.png'), fullPage: false });
          } else if (vp.name === '360x800') {
            await page.screenshot({ path: path.join(ARTIFACTS, 'aim-mobile-360x800.png'), fullPage: false });
          }
        }

        const arenaBox = await page.locator('#arena').boundingBox();
        assert.ok(arenaBox, `${vp.name}: #arena not found`);
        assert.ok(arenaBox.y >= 0 && (arenaBox.y + arenaBox.height) <= vp.height + 2, `${vp.name}: #arena not fully above the fold`);

        const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
        assert.ok(noOverflow, `${vp.name}: horizontal overflow detected`);

        for (const id of ['#liveProgress', '#liveHits', '#liveMisses', '#liveAccuracy', '#liveAvgTime']) {
          assert.ok(await page.locator(id).isVisible().catch(() => false), `${vp.name}: ${id} not visible`);
        }

        if (vp.width <= 430) {
          assert.ok(arenaBox.height >= 240, `${vp.name}: #arena height < 240`);

          const stdButtonBoxes = await page.locator('.aim-toolbar-standard button').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }));
          assert.ok(stdButtonBoxes.length > 0, `${vp.name}: no standard toolbar buttons found`);
          for (const b of stdButtonBoxes) {
            assert.ok(b.height >= 44, `${vp.name}: standard toolbar button height < 44`);
          }

          const modeBoxes = await page.locator('.aim-mode-btn').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }));
          assert.ok(modeBoxes.length > 0, `${vp.name}: no mode buttons found`);
          for (const b of modeBoxes) {
            assert.ok(b.height >= 44, `${vp.name}: mode button height < 44`);
          }

          const startBox = await page.locator('.aim-start-target').boundingBox();
          assert.ok(startBox && startBox.height >= 44, `${vp.name}: .aim-start-target height < 44`);
        }

        const bodyText = await page.evaluate(() => document.body.textContent || '');
        assert.ok(bodyText.includes('Avg Hit Time'), `${vp.name}: HUD missing "Avg Hit Time"`);
        assert.ok(!/\bAvg Time\b/.test(bodyText), `${vp.name}: HUD shows old "Avg Time" label`);
        assert.ok(!/\banonymous\b/i.test(bodyText), `${vp.name}: body text contains "anonymous"`);
      });

      report.staticLayout[engineName].viewports[vp.name] = 'PASS';
    } catch (err) {
      anyFailure = true;
      report.staticLayout[engineName].viewports[vp.name] = 'FAIL';
      report.staticLayout[engineName].status = 'FAIL';
      report.staticLayout[engineName].error = err.message;
    }
  }
}

async function sectionBNativeMouse(browser, base, engineName, report) {
  report.nativeMouseGameplay[engineName] = { status: 'PASS' };

  try {
    // Per-mode START caption and desktop #modeDesc verification across all 4 modes.
    await withPage(browser, base, { viewport: BASE_VIEWPORT }, async (page) => {
      const expectedModeDesc = {
        classic: 'Classic: 30 static targets (60 px). No time limit per target. Balanced test of mouse accuracy and target speed.',
        precision: 'Precision: 30 small static targets (30 px). No time limit per target. Focuses on fine cursor control.',
        speed: 'Speed: 30 targets (60 px), 1 second per target. When time runs out, the next target appears.',
        moving: 'Moving Targets: 20 moving targets (50 px), 3 seconds per target. When time runs out, the next target appears.'
      };
      const expectedCaption = {
        classic: ['30 targets per round · No time limit', 'Start target is not scored · Esc or Stop anytime'],
        precision: ['30 small targets per round · No time limit', 'Start target is not scored · Esc or Stop anytime'],
        speed: ['30 targets per round · 1 second per target', 'When time runs out, the next target appears · Start not scored'],
        moving: ['20 targets per round · 3 seconds per target', 'When time runs out, the next target appears · Start not scored']
      };
      for (const key of ['classic', 'precision', 'speed', 'moving']) {
        await nativeClick(page, '.aim-mode-btn[data-mode="' + key + '"]');
        await page.locator('.aim-start-caption').waitFor({ state: 'visible', timeout: 5000 });
        const modeDesc = ((await page.locator('#modeDesc').textContent()) || '').trim();
        assert.equal(modeDesc, expectedModeDesc[key], key + ' #modeDesc mismatch');
        const caption = (await page.locator('.aim-start-caption').innerText()).trim();
        assert.ok(caption.includes(expectedCaption[key][0]), key + ' caption primary missing');
        assert.ok(caption.includes(expectedCaption[key][1]), key + ' caption secondary missing');
        assert.ok(!caption.includes('Click Start'), key + ' caption must not contain Click Start');
        const arenaBox = await page.locator('#arena').boundingBox();
        const captionBox = await page.locator('.aim-start-caption').boundingBox();
        const startBox = await page.locator('#aim-start-target').boundingBox();
        assert.ok(arenaBox && captionBox && startBox, key + ' missing bounding boxes');
        assert.ok(captionBox.y >= startBox.y + startBox.height, key + ' caption overlaps start target');
        assert.ok(captionBox.y + captionBox.height <= arenaBox.y + arenaBox.height, key + ' caption overflows arena');
      }
    });

    // Rapid double-click on .aim-start-target must spawn only one active target.
    await withPage(browser, base, { viewport: BASE_VIEWPORT }, async (page) => {
      const box = await page.locator('.aim-start-target').boundingBox();
      assert.ok(box, '.aim-start-target not found');
      const [x, y] = centerOf(box);
      await page.mouse.click(x, y);
      await page.mouse.click(x, y);
      await page.waitForTimeout(100);
      await page.locator('.aim-target').first().waitFor({ state: 'visible', timeout: 5000 });
      const count = await page.locator('.aim-target').count();
      assert.equal(count, 1, 'double-click spawned more than one active target');
    });

    // Complete a 30-target Classic round, check PB banner, persistence, and #10C.
    await withPage(browser, base, { viewport: BASE_VIEWPORT }, async (page) => {
      await nativeClick(page, '.aim-mode-btn[data-mode="classic"]');
      await completeClassicRoundWithMouse(page);

      const pb = page.locator('#res-pb');
      await pb.waitFor({ state: 'visible', timeout: 5000 });
      const pbText = await pb.innerText();
      assert.match(pbText, /Personal Best:/);
      assert.match(pbText, /accuracy\)/);
      assert.doesNotMatch(pbText, /Best Accuracy:/);

      if (engineName === 'chromium') {
        await page.locator('#results').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(ARTIFACTS, 'aim-results.png'), fullPage: false });
      }

      const before = await page.evaluate(() => localStorage.getItem('aimTrainer_v2'));
      await page.reload({ waitUntil: 'load' });
      const after = await page.evaluate(() => localStorage.getItem('aimTrainer_v2'));
      assert.ok(after, 'PB / history not persisted after reload');
      const afterObj = JSON.parse(after);
      assert.ok(afterObj.bestScore && Object.keys(afterObj.bestScore).length > 0, 'PB not persisted');

      // #10C: switching mode after a finished round hides #results.
      await nativeClick(page, '.aim-mode-btn[data-mode="precision"]');
      assert.equal(await page.locator('#results').isHidden(), true, '#results not hidden after mode switch');
    });

    // #10A: Escape stops a Classic round cleanly.
    await withPage(browser, base, { viewport: BASE_VIEWPORT }, async (page) => {
      await nativeClick(page, '.aim-mode-btn[data-mode="classic"]');
      await nativeClick(page, '.aim-start-target');
      await page.locator('.aim-target').first().waitFor({ state: 'visible', timeout: 5000 });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
      assert.equal(await page.locator('.aim-target').count(), 0, 'Escape did not clear active target');
      assert.equal(await page.locator('.aim-start-target').isVisible(), true, 'Start button not visible after Escape');
    });

    // #10B: switching to Precision mid-round in Classic shows the switched-modes abort banner.
    await withPage(browser, base, { viewport: BASE_VIEWPORT }, async (page) => {
      await nativeClick(page, '.aim-mode-btn[data-mode="classic"]');
      await nativeClick(page, '.aim-start-target');
      await page.locator('.aim-target').first().waitFor({ state: 'visible', timeout: 5000 });
      await nativeClick(page, '.aim-mode-btn[data-mode="precision"]');
      await page.locator('#aim-banner').waitFor({ state: 'visible', timeout: 5000 });
      const text = await page.locator('#aim-banner').innerText();
      assert.match(text, /switched modes/i);
      assert.doesNotMatch(text, /window focus, size, or view changed/i);
    });

    // #10D: blur while running aborts and must not save a new PB.
    await withPage(browser, base, { viewport: BASE_VIEWPORT }, async (page) => {
      await nativeClick(page, '.aim-mode-btn[data-mode="classic"]');
      const beforeV2raw = await page.evaluate(() => localStorage.getItem('aimTrainer_v2'));
      const beforeV2 = JSON.parse(beforeV2raw || '{}');

      await nativeClick(page, '.aim-start-target');
      await page.locator('.aim-target').first().waitFor({ state: 'visible', timeout: 5000 });
      await nativeClickTarget(page);
      await nativeClickTarget(page);

      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      await page.locator('#aim-banner').waitFor({ state: 'visible', timeout: 5000 });

      const afterV2raw = await page.evaluate(() => localStorage.getItem('aimTrainer_v2'));
      const afterV2 = JSON.parse(afterV2raw || '{}');
      assert.deepStrictEqual(afterV2.bestScore || {}, beforeV2.bestScore || {}, 'blur abort incorrectly wrote a new PB');
    });

    // Focus Mode: enter, play a few targets, exit cleanly.
    await withPage(browser, base, { viewport: BASE_VIEWPORT }, async (page) => {
      await nativeClick(page, '.aim-toolbar-standard [data-focus-toggle]');
      await page.waitForTimeout(150);
      assert.equal(await page.locator('#aim-workspace').evaluate((el) => el.classList.contains('is-focus')), true, 'focus class not applied');

      if (engineName === 'chromium') {
        await page.screenshot({ path: path.join(ARTIFACTS, 'aim-focus-mode.png'), fullPage: false });
      }

      await nativeClick(page, '.aim-start-target');
      await page.locator('.aim-target').first().waitFor({ state: 'visible', timeout: 5000 });
      await nativeClickTarget(page);
      await nativeClickTarget(page);

      const standardFocus = page.locator('.aim-toolbar-standard [data-focus-toggle]');
      if (await standardFocus.isVisible().catch(() => false)) {
        await nativeClick(page, '.aim-toolbar-standard [data-focus-toggle]');
      } else {
        await nativeClick(page, '.aim-focus-hud [data-focus-toggle]');
      }
      await page.waitForTimeout(150);
      assert.equal(await page.locator('#aim-workspace').evaluate((el) => el.classList.contains('is-focus')), false, 'focus class not removed');
    });
  } catch (err) {
    anyFailure = true;
    report.nativeMouseGameplay[engineName].status = 'FAIL';
    report.nativeMouseGameplay[engineName].error = err.message;
  }
}

async function sectionCEmulatedMobileTouch(browser, base, engineName, report) {
  if (engineName !== 'chromium' && engineName !== 'webkit') {
    report.emulatedMobileTouch[engineName] = { status: 'NOT_APPLICABLE_TOUCH', note: 'Touch gameplay not tested on Firefox' };
    return;
  }

  report.emulatedMobileTouch[engineName] = { status: 'PASS' };
  const mobileViewport = { width: 390, height: 844 };

  try {
    // Complete a 30-target Classic round with native touch.
    await withPage(browser, base, { viewport: mobileViewport, hasTouch: true, isMobile: engineName === 'chromium' }, async (page) => {
      if (engineName === 'chromium') {
        await page.screenshot({ path: path.join(ARTIFACTS, 'aim-mobile-390x844.png'), fullPage: false });
      }

      await tapCenter(page, '.aim-mode-btn[data-mode="classic"]');
      const arenaBox = await page.locator('#arena').boundingBox();
      assert.ok(arenaBox && arenaBox.y >= 0 && (arenaBox.y + arenaBox.height) <= 846, '#arena not fully visible on 390x844');

      await completeClassicRoundWithTouch(page);

      const pb = page.locator('#res-pb');
      await pb.waitFor({ state: 'visible', timeout: 5000 });
      const v2raw = await page.evaluate(() => localStorage.getItem('aimTrainer_v2'));
      const v2 = JSON.parse(v2raw || '{}');
      assert.ok(v2.bestScore && Object.keys(v2.bestScore).length > 0, 'mobile touch PB not saved');
    });

    // Detail 3C: address-bar / viewport resize behavior.
    await withPage(browser, base, { viewport: mobileViewport, hasTouch: true, isMobile: engineName === 'chromium' }, async (page) => {
      await tapCenter(page, '.aim-mode-btn[data-mode="classic"]');
      await tapCenter(page, '.aim-start-target');
      await page.locator('.aim-target').first().waitFor({ state: 'visible', timeout: 5000 });

      await page.setViewportSize({ width: 390, height: 784 });
      await page.waitForTimeout(400);
      assert.equal(await page.locator('#aim-banner').isHidden(), true, 'round falsely aborted on height-only resize');
      assert.ok((await page.locator('.aim-target').count()) > 0, 'no active target after height-only resize');

      await page.setViewportSize({ width: 700, height: 784 });
      await page.waitForTimeout(400);
      await page.locator('#aim-banner').waitFor({ state: 'visible', timeout: 5000 });
    });

    // Focus Mode via touch.
    await withPage(browser, base, { viewport: mobileViewport, hasTouch: true, isMobile: engineName === 'chromium' }, async (page) => {
      await tapCenter(page, '.aim-toolbar-standard [data-focus-toggle]');
      await page.waitForTimeout(150);
      assert.equal(await page.locator('#aim-workspace').evaluate((el) => el.classList.contains('is-focus')), true, 'focus class not applied');

      await tapCenter(page, '.aim-start-target');
      await page.locator('.aim-target').first().waitFor({ state: 'visible', timeout: 5000 });
      await tapTarget(page);
      await tapTarget(page);

      const standardFocus = page.locator('.aim-toolbar-standard [data-focus-toggle]');
      if (await standardFocus.isVisible().catch(() => false)) {
        await tapCenter(page, '.aim-toolbar-standard [data-focus-toggle]');
      } else {
        await tapCenter(page, '.aim-focus-hud [data-focus-toggle]');
      }
      await page.waitForTimeout(150);
      assert.equal(await page.locator('#aim-workspace').evaluate((el) => el.classList.contains('is-focus')), false, 'focus class not removed');
    });
  } catch (err) {
    anyFailure = true;
    report.emulatedMobileTouch[engineName].status = 'FAIL';
    report.emulatedMobileTouch[engineName].error = err.message;
  }
}

async function sectionDSecurityAndGa4(browser, base, report) {
  report.securityAndGa4 = { status: 'PASS' };

  const seedLocalStorage = {
    aimHistory: JSON.stringify([
      {
        mode: 'classic',
        score: '<img src=x onerror=window.__xssFired=true>',
        acc: '<img src=x onerror=window.__xssFired=true>',
        avg: 250,
        ts: '2026-01-01'
      }
    ]),
    aimTrainer_v2: JSON.stringify({
      schemaVersion: 2,
      prefs: { soundEnabled: false, lastMode: 'classic' },
      recentRuns: { 'v2:classic-v2:classic:mouse:standard:800x400': 'corrupt-not-array' },
      bestScore: { 'v2:classic-v2:classic:mouse:standard:800x400': { score: 99999 } },
      bestEffectiveAtt: {}
    })
  };

  try {
    await withPage(browser, base, { viewport: BASE_VIEWPORT, seedLocalStorage }, async (page) => {
      const xssFired = await page.evaluate(() => window.__xssFired);
      assert.equal(xssFired, undefined, 'XSS payload fired from corrupted localStorage');

      await nativeClick(page, '.aim-mode-btn[data-mode="classic"]');
      await completeClassicRoundWithMouse(page);

      const v2raw = await page.evaluate(() => localStorage.getItem('aimTrainer_v2'));
      const v2 = JSON.parse(v2raw || '{}');
      assert.ok(v2.bestScore, 'bestScore missing after round on corrupt storage');
      const scores = Object.values(v2.bestScore)
        .map((e) => e && e.score)
        .filter((s) => typeof s === 'number');
      assert.ok(scores.length > 0, 'no valid numeric score saved');
      assert.ok(scores.every((s) => s !== 99999), 'corrupt seeded PB leaked through');

      const recentStr = JSON.stringify(v2.recentRuns || {});
      assert.ok(!recentStr.includes('corrupt-not-array'), 'corrupt recentRuns not sanitized');

      // GA4 data isolation checks (convert Arguments tuples pushed by gtag).
      const rawEvents = await page.evaluate(() =>
        (window.dataLayer || []).map((e) => (e && typeof e.length === 'number' ? Array.from(e) : e))
      );
      const events = rawEvents.map((e) => {
        if (Array.isArray(e)) return { name: e[1], params: e[2] || {} };
        if (e && typeof e === 'object') {
          const { event, event_callback, send_to, ...rest } = e;
          return { name: event, params: rest };
        }
        return { name: undefined, params: {} };
      });

      assert.ok(events.some((e) => e.name === 'test_started'), 'test_started dataLayer event missing');
      const completed = events.find((e) => e.name === 'test_completed');
      assert.ok(completed, 'test_completed dataLayer event missing');

      const payload = completed.params;
      report.securityAndGa4.capturedEvents = events.filter((e) => e.name === 'test_started' || e.name === 'test_completed');
      const allowed = new Set([
        'tool_name',
        'play_mode',
        'input_class',
        'arena_context',
        'scoring_version',
        'score_bucket',
        'page_path',
        'page_location',
        'experiment_phase',
        'is_returning_browser',
        'returning_browser'
      ]);

      for (const key of Object.keys(payload)) {
        assert.ok(allowed.has(key), `test_completed has disallowed field: ${key}`);
      }

      assert.equal(payload.score, undefined, 'numeric score leaked in GA4 payload');
      assert.equal(payload.hitTimes, undefined, 'hitTimes leaked in GA4 payload');
      assert.equal(payload.clicks, undefined, 'clicks leaked in GA4 payload');

      const payloadStr = JSON.stringify(payload).toLowerCase();
      assert.ok(!payloadStr.includes('hittimes'), 'hitTimes string in GA4 payload');
      assert.ok(!payloadStr.includes('"clicks"'), 'clicks string in GA4 payload');
      assert.ok(!payloadStr.includes('pb') && !payloadStr.includes('bestscore') && !payloadStr.includes('history'), 'PB history leaked in GA4 payload');
    });
  } catch (err) {
    anyFailure = true;
    report.securityAndGa4.status = 'FAIL';
    report.securityAndGa4.error = err.message;
  }
}

async function main() {
  fs.mkdirSync(ARTIFACTS, { recursive: true });

  const { server, base } = await startServer();
  const report = {
    staticLayout: {},
    nativeMouseGameplay: {},
    emulatedMobileTouch: {},
    securityAndGa4: null,
    syntheticEventsUsed: false,
    realPhoneTested: false,
    blocked: []
  };

  try {
    for (const engineName of REQUESTED_ENGINES) {
      const launcher = LAUNCHERS[engineName];
      if (!launcher) {
        anyFailure = true;
        report.blocked.push({ engine: engineName, error: 'Unknown engine name' });
        console.log(`BLOCKED: ${engineName}`);
        continue;
      }

      let browser;
      try {
        browser = await launcher.launch({ headless: true });
      } catch (err) {
        anyFailure = true;
        report.blocked.push({ engine: engineName, error: err.message });
        console.log(`BLOCKED: ${engineName}`);
        continue;
      }

      try {
        await sectionAStaticLayout(browser, base, engineName, report);
        await sectionBNativeMouse(browser, base, engineName, report);
        await sectionCEmulatedMobileTouch(browser, base, engineName, report);
        if (engineName === 'chromium') {
          await sectionDSecurityAndGa4(browser, base, report);
        }
      } finally {
        await browser.close();
      }
    }
  } finally {
    server.close();
  }

  fs.writeFileSync(path.join(ARTIFACTS, 'aim-trainer-e2e-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));

  if (anyFailure || report.blocked.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
