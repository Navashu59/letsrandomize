#!/usr/bin/env node
/**
 * CPS Test Playwright E2E checks (C01–C20).
 * Desktop 1440×900 and mobile 375×812 coverage with controllable clock.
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
const PAGE = '/tools/cps-test/';
const NOT_INDEXED_SHA = 'e857cc792ffb5d17aa870ed35a6f957ffd8f2e9065fedcdaad4d4da366ddb1cf';

const DESKTOP = { name: 'desktop-1440x900', width: 1440, height: 900 };
const MOBILE = { name: 'mobile-375x812', width: 375, height: 812, isMobile: true, hasTouch: true };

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

async function getState(page) {
  return page.evaluate(() => window.__cpsTest.getState());
}

async function areaBox(page) {
  const box = await page.locator('#cps-area').boundingBox();
  assert.ok(box, '#cps-area missing');
  return box;
}

async function dispatchPointer(page, opts) {
  const box = await areaBox(page);
  const x = opts.x != null ? opts.x : Math.round(box.x + box.width / 2);
  const y = opts.y != null ? opts.y : Math.round(box.y + box.height / 2);
  await page.evaluate(({ x, y, pointerType, button, isPrimary, pointerId }) => {
    const el = document.getElementById('cps-area');
    const ev = new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      pointerType,
      button,
      buttons: button === 0 ? 1 : (button === 1 ? 4 : 2),
      isPrimary,
      pointerId,
      view: window
    });
    el.dispatchEvent(ev);
  }, {
    x,
    y,
    pointerType: opts.pointerType || 'mouse',
    button: opts.button == null ? 0 : opts.button,
    isPrimary: opts.isPrimary !== false,
    pointerId: opts.pointerId || 1
  });
}

async function mouseClickArea(page) {
  await dispatchPointer(page, { pointerType: 'mouse', button: 0, isPrimary: true });
}

async function completeRunWithClicks(page, clicks, durationSec) {
  await page.locator('.cps-timer-btn[data-dur="' + durationSec + '"]').click();
  await mouseClickArea(page);
  for (let i = 1; i < clicks; i++) await mouseClickArea(page);
  await page.clock.fastForward(durationSec * 1000 + 20);
  await page.waitForFunction(() => window.__cpsTest.getState().state === 'finished');
}

async function runSuite() {
  const notIndexed = fs.readFileSync(path.join(PUBLIC, 'sitemap-not-indexed.xml'));
  const sha = crypto.createHash('sha256').update(notIndexed).digest('hex');
  assert.equal(sha, NOT_INDEXED_SHA, 'sitemap-not-indexed.xml SHA mismatch');
  pass('C20-sitemap-not-indexed-sha', sha);

  const sitemap = fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8');
  assert.match(sitemap, /<loc>https:\/\/letsrandomize\.org\/tools\/cps-test\/<\/loc>\s*<lastmod>2027-01-02<\/lastmod>/);
  pass('C20-sitemap-cps-lastmod');

  const { server, base } = await startServer();
  const browser = await chromium.launch({ headless: true });

  try {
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

    // C01/C02/C05: first click starts, half-open cutoff, fixed-duration CPS rounding
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => { window.dataLayer = []; });
      await page.locator('.cps-timer-btn[data-dur="1"]').click();
      await mouseClickArea(page);
      let st = await getState(page);
      assert.equal(st.state, 'running');
      assert.equal(st.clickCount, 1);
      assert.equal(st.duration, 1);
      assert.ok(st.endTime > st.startTime);

      await mouseClickArea(page);
      await mouseClickArea(page);
      st = await getState(page);
      assert.equal(st.clickCount, 3);

      // (a) Early settlement before endTime cannot occur.
      await page.clock.fastForward(400);
      st = await getState(page);
      assert.equal(st.state, 'running');
      assert.equal(st.historyLength, 0);
      assert.equal(st.lastCompleted, null);
      let events = await analyticsCounts(page);
      assert.equal(events.completed, 0);
      assert.equal(events.used, 0);

      // (b) Normal cutoff settles once accurately.
      await page.clock.fastForward(700);
      st = await getState(page);
      assert.equal(st.state, 'finished');
      assert.equal(st.clickCount, 3);
      assert.equal(st.historyLength, 1);
      assert.equal(st.lastCompleted.clicks, 3);
      assert.equal(st.lastCompleted.cps, 3);
      assert.equal(await page.evaluate(() => window.__cpsTest.getState().roundCps(3 / 1)), 3);
      events = await analyticsCounts(page);
      assert.equal(events.completed, 1);
      assert.equal(events.used, 1);
      assert.equal(await page.evaluate(() => typeof window.__cpsTest.forceEnd), 'undefined');

      // (c) Duplicate settlement after cutoff produces no extra records/events.
      const scoreBefore = await page.locator('#cps-result-score').textContent();
      await page.clock.fastForward(2000);
      await mouseClickArea(page);
      st = await getState(page);
      assert.equal(st.state, 'finished');
      assert.equal(st.clickCount, 3);
      assert.equal(st.historyLength, 1);
      assert.equal(await page.locator('#cps-result-score').textContent(), scoreBefore);
      assert.match(await page.locator('#cps-result-details').textContent(), /Try Again/);
      events = await analyticsCounts(page);
      assert.equal(events.completed, 1);
      assert.equal(events.used, 1);
      pass('C01-C02-C05-timing-cutoff-rounding');
    }).catch((e) => fail('C01-C02-C05-timing-cutoff-rounding', e));

    // Exact cutoff: input at now === endTime before the 50ms timer callback fires.
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.locator('.cps-timer-btn[data-dur="1"]').click();
      await mouseClickArea(page);
      await mouseClickArea(page);
      let st = await getState(page);
      assert.equal(st.state, 'running');
      assert.equal(st.clickCount, 2);
      await page.evaluate(() => {
        const end = window.__cpsTest.getState().endTime;
        window.__origNow = performance.now.bind(performance);
        performance.now = () => end;
      });
      await mouseClickArea(page);
      st = await getState(page);
      assert.equal(st.state, 'finished');
      assert.equal(st.clickCount, 2);
      assert.equal(st.lastCompleted.clicks, 2);
      await page.evaluate(() => {
        if (window.__origNow) performance.now = window.__origNow;
      });
      pass('C02-exact-endTime-cutoff-before-timer');
    }).catch((e) => fail('C02-exact-endTime-cutoff-before-timer', e));

    // Background / delayed timer cutoff still ends once (no forceEnd hook).
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => { window.dataLayer = []; });
      await page.locator('.cps-timer-btn[data-dur="1"]').click();
      await mouseClickArea(page);
      await page.clock.fastForward(1500);
      let st = await getState(page);
      assert.equal(st.state, 'finished');
      assert.equal(st.historyLength, 1);
      await page.clock.fastForward(3000);
      await mouseClickArea(page);
      st = await getState(page);
      assert.equal(st.state, 'finished');
      assert.equal(st.historyLength, 1);
      const events = await analyticsCounts(page);
      assert.equal(events.completed, 1);
      assert.equal(events.used, 1);
      pass('C01-delayed-timer-idempotent-end');
    }).catch((e) => fail('C01-delayed-timer-idempotent-end', e));

    // C03/C04: Try Again + duration switching rules
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await completeRunWithClicks(page, 5, 1);
      assert.equal((await getState(page)).state, 'finished');
      assert.equal(await page.locator('#try-again-btn').isVisible(), true);

      // Same duration while finished keeps result.
      await page.locator('.cps-timer-btn[data-dur="1"]').click();
      assert.equal((await getState(page)).state, 'finished');
      assert.equal(await page.locator('#cps-result').isVisible(), true);

      // Different duration resets to ready, keeps history.
      await page.locator('.cps-timer-btn[data-dur="5"]').click();
      let st = await getState(page);
      assert.equal(st.state, 'ready');
      assert.equal(st.duration, 5);
      assert.equal(st.historyLength, 1);
      assert.equal(await page.locator('#dur-label').textContent(), '5 seconds');
      assert.ok(await page.locator('#dur-label').count());

      await completeRunWithClicks(page, 2, 5);
      await page.locator('#try-again-btn').click();
      st = await getState(page);
      assert.equal(st.state, 'ready');
      assert.equal(st.historyLength, 2);
      pass('C03-C04-try-again-duration-rules');
    }).catch((e) => fail('C03-C04-try-again-duration-rules', e));

    // Running duration buttons do not interrupt
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.locator('.cps-timer-btn[data-dur="5"]').click();
      await mouseClickArea(page);
      assert.equal((await getState(page)).state, 'running');
      await page.locator('.cps-timer-btn[data-dur="1"]').evaluate((btn) => btn.click());
      const st = await getState(page);
      assert.equal(st.state, 'running');
      assert.equal(st.duration, 5);
      assert.equal(await page.locator('.cps-timer-btn[data-dur="1"]').isDisabled(), true);
      pass('C04-running-duration-locked');
    }).catch((e) => fail('C04-running-duration-locked', e));

    // C06–C09: pointer filters, keyboard lock, mixed rejection, touch/pen
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.locator('.cps-timer-btn[data-dur="5"]').click();

      // Right / middle / non-primary ignored before start.
      await dispatchPointer(page, { pointerType: 'mouse', button: 2, isPrimary: true });
      await dispatchPointer(page, { pointerType: 'mouse', button: 1, isPrimary: true });
      await dispatchPointer(page, { pointerType: 'mouse', button: 0, isPrimary: false });
      assert.equal((await getState(page)).state, 'ready');

      await dispatchPointer(page, { pointerType: 'mouse', button: 0, isPrimary: true });
      assert.equal((await getState(page)).lockedInput, 'mouse');
      assert.equal((await getState(page)).clickCount, 1);

      // Chorded secondary while running ignored.
      await dispatchPointer(page, { pointerType: 'mouse', button: 2, isPrimary: true });
      assert.equal((await getState(page)).clickCount, 1);

      // Mixed keyboard rejected while mouse-locked.
      await page.locator('#cps-area').focus();
      await page.keyboard.down(' ');
      await page.keyboard.up(' ');
      assert.equal((await getState(page)).clickCount, 1);

      await mouseClickArea(page);
      assert.equal((await getState(page)).clickCount, 2);
      pass('C06-C09-mouse-filters-and-mixed-reject');
    }).catch((e) => fail('C06-C09-mouse-filters-and-mixed-reject', e));

    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.locator('.cps-timer-btn[data-dur="1"]').click();
      await page.locator('#cps-area').focus();
      await page.keyboard.press(' ');
      assert.equal((await getState(page)).lockedInput, 'keyboard:space');
      assert.equal((await getState(page)).clickCount, 1);

      // Enter must not stack into a space-locked run.
      await page.keyboard.press('Enter');
      assert.equal((await getState(page)).clickCount, 1);

      // Genuine repeat:true keydown must be ignored.
      await page.evaluate(() => {
        document.getElementById('cps-area').dispatchEvent(new KeyboardEvent('keydown', {
          key: ' ',
          repeat: true,
          bubbles: true,
          cancelable: true
        }));
      });
      assert.equal((await getState(page)).clickCount, 1);

      await page.keyboard.press(' ');
      assert.equal((await getState(page)).clickCount, 2);

      // Focus leave: Space outside the click area must not count.
      await page.evaluate(() => document.body.setAttribute('tabindex', '-1'));
      await page.locator('body').focus();
      await page.keyboard.press(' ');
      assert.equal((await getState(page)).clickCount, 2);

      await page.locator('#cps-area').focus();
      await page.keyboard.press(' ');
      assert.equal((await getState(page)).clickCount, 3);

      // Keyboard ripple centered (not 0,0).
      const ripplePos = await page.evaluate(() => {
        const area = document.getElementById('cps-area');
        const ripple = area.querySelector('.cps-ripple');
        if (!ripple) return null;
        return { left: parseFloat(ripple.style.left), top: parseFloat(ripple.style.top), w: area.clientWidth, h: area.clientHeight };
      });
      assert.ok(ripplePos);
      assert.ok(Math.abs(ripplePos.left - (ripplePos.w / 2 - 20)) < 2);
      assert.ok(Math.abs(ripplePos.top - (ripplePos.h / 2 - 20)) < 2);

      await page.clock.fastForward(1100);
      assert.equal((await getState(page)).lastCompleted.inputType, 'keyboard');
      assert.match(await page.locator('#cps-result-input').textContent(), /Keyboard/);
      pass('C07-C08-keyboard-lock-focus-ripple');
    }).catch((e) => fail('C07-C08-keyboard-lock-focus-ripple', e));

    await withPage(browser, base, { viewport: MOBILE, clock: {} }, async (page) => {
      await page.locator('.cps-timer-btn[data-dur="1"]').click();
      const style = await page.locator('#cps-area').evaluate((el) => getComputedStyle(el).touchAction);
      assert.match(style, /manipulation/);
      await dispatchPointer(page, { pointerType: 'touch', button: 0, isPrimary: true, pointerId: 11 });
      assert.equal((await getState(page)).lockedInput, 'touch');
      await dispatchPointer(page, { pointerType: 'touch', button: 0, isPrimary: false, pointerId: 12 });
      assert.equal((await getState(page)).clickCount, 1);
      await dispatchPointer(page, { pointerType: 'mouse', button: 0, isPrimary: true, pointerId: 13 });
      assert.equal((await getState(page)).clickCount, 1);
      await dispatchPointer(page, { pointerType: 'touch', button: 0, isPrimary: true, pointerId: 11 });
      assert.equal((await getState(page)).clickCount, 2);
      await page.clock.fastForward(1100);
      assert.equal((await getState(page)).lastCompleted.inputType, 'touch');
      assert.match(await page.locator('#cps-result-input').textContent(), /Touch/);
      pass('C09-touch-primary-lock');
    }).catch((e) => fail('C09-touch-primary-lock', e));

    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.locator('.cps-timer-btn[data-dur="1"]').click();
      await dispatchPointer(page, { pointerType: 'pen', button: 0, isPrimary: true, pointerId: 21 });
      assert.equal((await getState(page)).lockedInput, 'pen');
      await dispatchPointer(page, { pointerType: 'pen', button: 5, isPrimary: true, pointerId: 21 });
      assert.equal((await getState(page)).clickCount, 1);
      await dispatchPointer(page, { pointerType: 'pen', button: 0, isPrimary: true, pointerId: 21 });
      assert.equal((await getState(page)).clickCount, 2);
      await page.clock.fastForward(1100);
      assert.equal((await getState(page)).lastCompleted.inputType, 'pen');
      pass('C09-pen-primary-lock');
    }).catch((e) => fail('C09-pen-primary-lock', e));

    // C10/C11: bands, rounding boundary 6.97 -> 7.0, bar alignment, mobile label bounds
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      const helper = await page.evaluate(() => {
        const api = window.__cpsTest.getState();
        return {
          round: api.roundCps(6.97),
          band697: api.getBand(api.roundCps(6.97)),
          band0: api.getBand(0),
          band4: api.getBand(4),
          band7: api.getBand(7),
          band10: api.getBand(10),
          band14: api.getBand(14),
          p0: api.markerPercentForCps(0),
          p4: api.markerPercentForCps(4),
          p7: api.markerPercentForCps(7),
          p10: api.markerPercentForCps(10),
          p14: api.markerPercentForCps(14),
          p20: api.markerPercentForCps(20),
          p25: api.markerPercentForCps(25)
        };
      });
      assert.equal(helper.round, 7);
      assert.equal(helper.band697, 'Level 3');
      assert.equal(helper.band0, 'Level 1');
      assert.equal(helper.band4, 'Level 2');
      assert.equal(helper.band7, 'Level 3');
      assert.equal(helper.band10, 'Level 4');
      assert.equal(helper.band14, 'Level 5');
      assert.equal(helper.p0, 0);
      assert.equal(helper.p4, 20);
      assert.equal(helper.p7, 40);
      assert.equal(helper.p10, 60);
      assert.equal(helper.p14, 80);
      assert.equal(helper.p20, 100);
      assert.equal(helper.p25, 100);

      assert.match(await page.locator('h2', { hasText: 'CPS Score Bands' }).textContent(), /CPS Score Bands/);
      assert.match(await page.locator('.cps-rank-bar__title').textContent(), /Latest Score Band/);
      assert.match(await page.locator('.cps-disclaimer').textContent(), /not verified population averages/);

      // Seed a finished run via storage reload path for marker.
      await page.evaluate(() => {
        localStorage.setItem('cps_history', JSON.stringify([
          { cps: 7, clicks: 7, duration: 1, timestamp: Date.now(), inputType: 'mouse' }
        ]));
      });
      await page.reload({ waitUntil: 'load' });
      await page.clock.install({ time: new Date('2027-01-02T12:00:00Z') });
      const marker = await page.evaluate(() => {
        const el = document.getElementById('rank-marker');
        const track = el.parentElement.getBoundingClientRect();
        const mark = el.getBoundingClientRect();
        return {
          left: el.style.left,
          label: el.getAttribute('data-cps'),
          visible: el.classList.contains('is-visible'),
          overflowX: getComputedStyle(el.parentElement).overflowX,
          markCenter: mark.left + mark.width / 2,
          trackLeft: track.left,
          trackRight: track.right
        };
      });
      assert.equal(marker.left, '40%');
      assert.equal(marker.label, '7 CPS');
      assert.equal(marker.visible, true);
      assert.notEqual(marker.overflowX, 'hidden');
      pass('C10-C11-bands-bar-alignment');
    }).catch((e) => fail('C10-C11-bands-bar-alignment', e));

    await withPage(browser, base, { viewport: MOBILE, clock: {} }, async (page) => {
      await page.evaluate(() => {
        localStorage.setItem('cps_history', JSON.stringify([
          { cps: 19.5, clicks: 20, duration: 1, timestamp: Date.now() }
        ]));
      });
      await page.reload({ waitUntil: 'load' });
      const bounds = await page.evaluate(() => {
        const el = document.getElementById('rank-marker');
        const labelWidth = 90;
        const track = el.parentElement.getBoundingClientRect();
        const leftPct = parseFloat(el.style.left);
        const center = track.left + (leftPct / 100) * track.width;
        // Approximate label bounds using edge anchoring rules.
        const edge = el.getAttribute('data-edge');
        let labelLeft = center - labelWidth / 2;
        let labelRight = center + labelWidth / 2;
        if (edge === 'right') {
          labelRight = track.right;
          labelLeft = labelRight - labelWidth;
        } else if (edge === 'left') {
          labelLeft = track.left;
          labelRight = labelLeft + labelWidth;
        }
        return {
          trackLeft: track.left,
          trackRight: track.right,
          labelLeft,
          labelRight,
          viewport: window.innerWidth
        };
      });
      assert.ok(bounds.labelLeft >= -1, 'label overflows left');
      assert.ok(bounds.labelRight <= bounds.viewport + 1, 'label overflows viewport');
      pass('C11-mobile-label-bounds');
    }).catch((e) => fail('C11-mobile-label-bounds', e));

    // C12–C14: history 20/21, corrupt storage, Reset All honesty
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      const records = [];
      for (let i = 0; i < 21; i++) {
        records.push({ cps: i + 1, clicks: i + 1, duration: 1, timestamp: 1000 + i, inputType: 'mouse' });
      }
      await page.evaluate((rows) => localStorage.setItem('cps_history', JSON.stringify(rows)), records);
      await page.reload({ waitUntil: 'load' });
      const st = await getState(page);
      assert.equal(st.historyLength, 20);
      assert.equal(st.lastCompleted.cps, 21);
      assert.equal(await page.locator('#stat-tests').textContent(), '20');
      const chips = await page.locator('#history-chips .cps-history__chip').count();
      assert.equal(chips, 10);
      assert.match(await page.locator('#cps-stats-note').textContent(), /latest 20 completed tests/);
      // Latest (not average) on bar.
      assert.equal((await getState(page)).markerCps, '21 CPS');
      pass('C12-history-20-of-21-latest-bar');
    }).catch((e) => fail('C12-history-20-of-21-latest-bar', e));

    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => localStorage.setItem('cps_history', '{not-json'));
      await page.reload({ waitUntil: 'load' });
      assert.equal((await getState(page)).historyWritable, false);
      assert.equal(await page.evaluate(() => localStorage.getItem('cps_history')), '{not-json');
      await completeRunWithClicks(page, 2, 1);
      assert.equal(await page.evaluate(() => localStorage.getItem('cps_history')), '{not-json');
      await page.locator('#reset-btn').click();
      assert.equal(await page.evaluate(() => localStorage.getItem('cps_history')), '{not-json');
      assert.match(await page.locator('#cps-notice').textContent(), /could not be safely modified or removed/);
      assert.equal(await page.locator('#cps-stats').isVisible(), false);
      pass('C13-C14-corrupt-storage-reset-honesty');
    }).catch((e) => fail('C13-C14-corrupt-storage-reset-honesty', e));

    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => {
        localStorage.setItem('cps_history', JSON.stringify([
          { cps: 5, clicks: 5, duration: 1, timestamp: Date.now(), inputType: 'constructor' }
        ]));
      });
      await page.reload({ waitUntil: 'load' });
      await page.clock.install({ time: new Date('2027-01-02T12:00:00Z') });
      assert.equal((await getState(page)).historyWritable, false);
      assert.equal((await getState(page)).historyLength, 0);
      pass('C13-inputType-allowlist-rejects-prototype-keys');
    }).catch((e) => fail('C13-inputType-allowlist-rejects-prototype-keys', e));

    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await completeRunWithClicks(page, 3, 1);
      assert.ok(await page.evaluate(() => !!localStorage.getItem('cps_history')));
      await page.locator('#reset-btn').click();
      assert.equal(await page.evaluate(() => localStorage.getItem('cps_history')), null);
      assert.equal(await page.locator('#cps-notice').isVisible(), false);
      assert.equal((await getState(page)).markerVisible, false);
      assert.equal((await getState(page)).state, 'ready');
      pass('C14-reset-all-clears-writable-history');
    }).catch((e) => fail('C14-reset-all-clears-writable-history', e));

    // C15–C18: share contract + async safety
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (t) => { window.__copied.push(t); } }
        });
        navigator.share = undefined;
      });
      assert.equal(await page.locator('#share-btn').isDisabled(), true);
      await completeRunWithClicks(page, 4, 1);
      const text = await page.evaluate(async () => {
        document.getElementById('share-btn').click();
        await new Promise((r) => setTimeout(r, 20));
        return window.__copied[0];
      });
      assert.equal(text, 'My click speed: 4 CPS (4 clicks in 1 second, mouse). Try it: https://letsrandomize.org/tools/cps-test/');
      pass('C15-share-latest-format');
    }).catch((e) => fail('C15-share-latest-format', e));

    await withPage(browser, base, {
      viewport: DESKTOP,
      clock: {},
      init: () => {
        localStorage.setItem('cps_history', JSON.stringify([
          { cps: 8.4, clicks: 42, duration: 5, timestamp: Date.now() }
        ]));
      }
    }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (t) => { window.__copied.push(t); } }
        });
        navigator.share = undefined;
      });
      assert.equal(await page.locator('#share-btn').isDisabled(), false);
      await page.locator('#share-btn').click();
      await page.waitForFunction(() => (window.__copied || []).length === 1);
      assert.equal(
        await page.evaluate(() => window.__copied[0]),
        'My click speed: 8.4 CPS (42 clicks in 5 seconds). Try it: https://letsrandomize.org/tools/cps-test/'
      );

      await page.locator('.cps-timer-btn[data-dur="1"]').click();
      await mouseClickArea(page);
      assert.equal(await page.locator('#share-btn').isDisabled(), true);
      pass('C16-reload-share-and-running-disabled');
    }).catch((e) => fail('C16-reload-share-and-running-disabled', e));

    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (t) => { window.__copied.push(t); } }
        });
        navigator.share = async () => {
          const err = new Error('canceled');
          err.name = 'AbortError';
          throw err;
        };
      });
      await completeRunWithClicks(page, 2, 1);
      await page.locator('#share-btn').click();
      await page.waitForTimeout(200);
      assert.deepEqual(await page.evaluate(() => window.__copied), []);
      assert.doesNotMatch(await page.locator('#share-btn').textContent(), /Copied/);
      pass('C17-share-cancel-no-copy');
    }).catch((e) => fail('C17-share-cancel-no-copy', e));

    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: (t) => new Promise((resolve) => {
              window.__resolveCopy = () => { window.__copied.push(t); resolve(); };
            })
          }
        });
        navigator.share = undefined;
      });
      await completeRunWithClicks(page, 2, 1);
      await page.locator('#share-btn').click();
      await page.locator('#try-again-btn').click();
      await page.evaluate(() => window.__resolveCopy && window.__resolveCopy());
      await page.waitForTimeout(50);
      assert.doesNotMatch(await page.locator('#share-btn').textContent(), /Copied/);
      pass('C18-stale-share-invalidated-on-try-again');
    }).catch((e) => fail('C18-stale-share-invalidated-on-try-again', e));

    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        window.__copyCalls = 0;
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: (t) => {
              window.__copyCalls += 1;
              if (window.__copyCalls === 1) {
                window.__copied.push(t);
                return Promise.resolve();
              }
              return Promise.reject(new Error('copy failed'));
            }
          }
        });
        navigator.share = undefined;
      });
      await completeRunWithClicks(page, 2, 1);
      await page.locator('#share-btn').click();
      await page.waitForFunction(() => document.getElementById('share-btn').textContent === 'Copied!');
      await page.locator('#share-btn').click();
      await page.waitForFunction(() => /could not copy automatically|Share Score/i.test(document.getElementById('share-btn').textContent + document.getElementById('cps-notice').textContent));
      assert.doesNotMatch(await page.locator('#share-btn').textContent(), /Copied/);
      assert.match(await page.locator('#cps-notice').textContent(), /Could not copy automatically\. Please try again\./);
      pass('C18-rapid-reclick-clears-copied-on-failure');
    }).catch((e) => fail('C18-rapid-reclick-clears-copied-on-failure', e));

    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (t) => { window.__copied.push(t); } }
        });
        navigator.share = undefined;
      });
      await completeRunWithClicks(page, 2, 1);
      await page.locator('#share-btn').click();
      await page.waitForFunction(() => document.getElementById('share-btn').textContent === 'Copied!');
      await page.evaluate(() => {
        navigator.share = async () => {
          const err = new Error('canceled');
          err.name = 'AbortError';
          throw err;
        };
      });
      await page.locator('#share-btn').click();
      await page.waitForTimeout(200);
      assert.equal(await page.evaluate(() => window.__copied.length), 1);
      assert.match(await page.locator('#share-btn').textContent(), /Share Score/);
      assert.doesNotMatch(await page.locator('#share-btn').textContent(), /Copied/);
      pass('C18-copied-then-cancel-clears-copied');
    }).catch((e) => fail('C18-copied-then-cancel-clears-copied', e));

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
      await completeRunWithClicks(page, 3, 1);
      await page.locator('#share-btn').click();
      await page.waitForFunction(() => (window.__copied || []).length === 1);
      assert.match(
        await page.evaluate(() => window.__copied[0]),
        /My click speed: 3 CPS \(3 clicks in 1 second, mouse\)\. Try it: https:\/\/letsrandomize\.org\/tools\/cps-test\//
      );
      pass('C18-native-share-non-cancel-falls-back-to-full-copy');
    }).catch((e) => fail('C18-native-share-non-cancel-falls-back-to-full-copy', e));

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
      await completeRunWithClicks(page, 2, 1);
      const firstScore = await page.locator('#cps-result-score').textContent();
      await page.locator('#share-btn').click();
      await page.locator('#try-again-btn').click();
      await mouseClickArea(page);
      assert.equal((await getState(page)).state, 'running');
      assert.equal(await page.locator('#share-btn').isDisabled(), true);
      await page.evaluate(() => window.__rejectShare && window.__rejectShare());
      await page.waitForTimeout(100);
      assert.deepEqual(await page.evaluate(() => window.__copied), []);
      assert.equal(await page.locator('#share-btn').isDisabled(), true);
      assert.doesNotMatch(await page.locator('#share-btn').textContent(), /Copied/);
      assert.notEqual(firstScore, null);
      pass('C18-stale-native-share-failure-after-new-run-no-fallback');
    }).catch((e) => fail('C18-stale-native-share-failure-after-new-run-no-fallback', e));

    await withPage(browser, base, {
      viewport: DESKTOP,
      clock: {},
      init: () => {
        localStorage.setItem('cps_history', JSON.stringify([
          { cps: 8.4, clicks: 42, duration: 5, timestamp: Date.now(), inputType: 'mouse' }
        ]));
      }
    }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: (t) => new Promise((resolve) => {
              window.__resolveCopy = () => { window.__copied.push(t); resolve(); };
            })
          }
        });
        navigator.share = undefined;
      });
      assert.equal((await getState(page)).state, 'ready');
      await page.locator('#share-btn').click();
      await mouseClickArea(page);
      assert.equal((await getState(page)).state, 'running');
      await page.evaluate(() => window.__resolveCopy && window.__resolveCopy());
      await page.waitForTimeout(50);
      assert.doesNotMatch(await page.locator('#share-btn').textContent(), /Copied/);
      pass('C18-ready-startRun-invalidates-pending-share');
    }).catch((e) => fail('C18-ready-startRun-invalidates-pending-share', e));

    await withPage(browser, base, {
      viewport: DESKTOP,
      clock: {},
      init: () => {
        localStorage.setItem('cps_history', JSON.stringify([
          { cps: 8.4, clicks: 42, duration: 5, timestamp: Date.now(), inputType: 'mouse' }
        ]));
      }
    }, async (page) => {
      await page.evaluate(() => {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: (t) => new Promise((resolve) => {
              window.__resolveCopy = () => { window.__copied.push(t); resolve(); };
            })
          }
        });
        navigator.share = undefined;
      });
      assert.equal((await getState(page)).state, 'ready');
      await page.locator('#share-btn').click();
      await page.locator('.cps-timer-btn[data-dur="1"]').click();
      assert.equal((await getState(page)).duration, 1);
      await page.evaluate(() => window.__resolveCopy && window.__resolveCopy());
      await page.waitForTimeout(50);
      assert.doesNotMatch(await page.locator('#share-btn').textContent(), /Copied/);
      pass('C18-ready-setDuration-invalidates-pending-share');
    }).catch((e) => fail('C18-ready-setDuration-invalidates-pending-share', e));

    // C19: hover contrast + singular/plural + how-to copy
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await page.locator('.cps-timer-btn[data-dur="1"]').click();
      assert.equal(await page.locator('#dur-label').textContent(), '1 second');
      await page.hover('.cps-timer-btn[data-dur="10"]');
      await page.hover('.cps-timer-btn--active');
      await page.waitForTimeout(300);
      const contrast = await page.locator('.cps-timer-btn--active').evaluate((btn) => {
        const style = getComputedStyle(btn);
        return { color: style.color, bg: style.backgroundColor };
      });
      // Active button text stays light (not green-on-green).
      const color = contrast.color.match(/\d+/g).map(Number);
      const bg = contrast.bg.match(/\d+/g).map(Number);
      assert.ok(color[0] > 200 && color[1] > 200 && color[2] > 200, 'active duration text should stay light on hover: ' + contrast.color + ' on ' + contrast.bg);
      assert.ok(bg[1] > bg[0] && bg[1] > 80, 'active hover background should remain green: ' + contrast.bg);
      function channel(c) {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      }
      const lum = 0.2126 * channel(color[0]) + 0.7152 * channel(color[1]) + 0.0722 * channel(color[2]);
      const lumBg = 0.2126 * channel(bg[0]) + 0.7152 * channel(bg[1]) + 0.0722 * channel(bg[2]);
      const ratio = (Math.max(lum, lumBg) + 0.05) / (Math.min(lum, lumBg) + 0.05);
      assert.ok(ratio >= 4.5, 'active duration hover contrast should meet WCAG AA, got ' + ratio.toFixed(2));
      // Explicit CSS contract: active:hover keeps white text on the darkened green.
      const ruleOk = await page.evaluate(() => {
        let found = false;
        for (const sheet of document.styleSheets) {
          let rules;
          try { rules = sheet.cssRules; } catch { continue; }
          for (const rule of rules || []) {
            if (rule.selectorText && /cps-timer-btn--active:hover/.test(rule.selectorText)) {
              const white = /#fff|#ffffff|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)/i.test(rule.style.color);
              const darkGreen = /#047857|rgb\(\s*4\s*,\s*120\s*,\s*87\s*\)/i.test(rule.cssText + ' ' + rule.style.backgroundColor + ' ' + rule.style.background);
              if (white && darkGreen) found = true;
            }
          }
        }
        return found;
      });
      assert.equal(ruleOk, true, 'missing active duration hover contrast rule');
      assert.match(await page.locator('#cps-subtitle').innerHTML(), /id="dur-label"/);

      const howto = await page.locator('.cps-content-section').nth(0).innerText();
      assert.match(howto, /primary mouse button/i);
      assert.match(howto, /Try Again/);
      assert.doesNotMatch(howto, /stays green/i);
      pass('C19-contrast-plural-howto');
    }).catch((e) => fail('C19-contrast-plural-howto', e));

    // C20: FAQPage 1:1 parity + scope constraints
    await withPage(browser, base, { viewport: DESKTOP }, async (page) => {
      const payload = await page.evaluate(() => {
        const raw = document.querySelector('script[type="application/ld+json"]').textContent;
        const nodes = JSON.parse(raw);
        const faq = nodes.find((n) => n['@type'] === 'FAQPage');
        const visible = [...document.querySelectorAll('.faq-item')].map((item) => ({
          q: item.querySelector('.faq-q').childNodes[0].textContent.trim(),
          a: item.querySelector('.faq-a').textContent.trim()
        }));
        const schema = faq.mainEntity.map((item) => ({
          q: item.name,
          a: item.acceptedAnswer.text
        }));
        const further = [...document.querySelectorAll('.related-guides a')].map((a) => a.getAttribute('href'));
        const title = document.title;
        const desc = document.querySelector('meta[name="description"]').getAttribute('content');
        const h1 = document.querySelector('h1').textContent.trim();
        const canonical = document.querySelector('link[rel="canonical"]').getAttribute('href');
        const author = document.querySelector('.eeat-byline .author').textContent;
        const date = document.querySelector('.eeat-byline time').getAttribute('datetime');
        const banned = document.body.innerText;
        return { visible, schema, further, title, desc, h1, canonical, author, date, banned };
      });

      assert.equal(payload.visible.length, 7);
      assert.equal(payload.schema.length, 7);
      for (let i = 0; i < 7; i++) {
        assert.equal(payload.visible[i].q, payload.schema[i].q, 'FAQ Q mismatch at ' + i);
        assert.equal(payload.visible[i].a, payload.schema[i].a, 'FAQ A mismatch at ' + i);
      }
      assert.deepEqual(payload.further, ['/guides/human-benchmark-tests/']);
      assert.equal(payload.title, 'CPS Test - Click Speed Test | Clicks Per Second Counter');
      assert.equal(payload.desc, 'Free CPS test to measure clicks per second. Click fast, see your score, and compare 1, 5, 10, or 30 second attempts.');
      assert.equal(payload.h1, 'CPS Test — Click Speed Test');
      assert.equal(payload.canonical, 'https://letsrandomize.org/tools/cps-test/');
      assert.match(payload.author, /Sam Parker/);
      assert.equal(payload.date, '2027-01-02');
      assert.doesNotMatch(payload.banned, /world record/i);
      assert.doesNotMatch(payload.banned, /50–100\+|50-100\+/);
      assert.doesNotMatch(payload.banned, /1000Hz|responsive sensor|measures real human clicking speed/i);
      assert.doesNotMatch(payload.banned, /types-of-randomness|how-random-number-generators-work/);
      assert.match(payload.banned, /does not verify whether a score was achieved manually/);
      pass('C20-faq-schema-parity-and-scope');
    }).catch((e) => fail('C20-faq-schema-parity-and-scope', e));

    // Finished state: no new ripples; Reset All clears ripples
    await withPage(browser, base, { viewport: DESKTOP, clock: {} }, async (page) => {
      await completeRunWithClicks(page, 3, 1);
      const before = await page.locator('#cps-area .cps-ripple').count();
      await mouseClickArea(page);
      const after = await page.locator('#cps-area .cps-ripple').count();
      assert.equal(after, before);
      // Rapid clicks then reset
      await page.locator('#try-again-btn').click();
      for (let i = 0; i < 15; i++) await mouseClickArea(page);
      await page.locator('#reset-btn').click();
      assert.equal(await page.locator('#cps-area .cps-ripple').count(), 0);
      pass('C08-ripple-finished-and-reset-cleanup');
    }).catch((e) => fail('C08-ripple-finished-and-reset-cleanup', e));

  } finally {
    await browser.close();
    server.close();
  }

  if (failures > 0) {
    console.error('\nCPS Test e2e failures: ' + failures);
    process.exit(1);
  }
  console.log('\nAll CPS Test e2e checks passed.');
}

runSuite().catch((err) => {
  console.error(err);
  process.exit(1);
});
