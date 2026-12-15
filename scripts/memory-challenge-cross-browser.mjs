#!/usr/bin/env node
/**
 * Cross-browser smoke for Memory Challenge attribution fixes.
 * Always aborts or fulfills GA4/GTM locally — never sends to G-M7ZMBBB3WB.
 */
import { chromium, firefox, webkit, devices } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const pub = path.join(root, 'public');
const shotDir = path.join(root, 'artifacts', 'screenshots');
const reportDir = path.join(root, 'artifacts', 'reports');
fs.mkdirSync(shotDir, { recursive: true });
fs.mkdirSync(reportDir, { recursive: true });

const GA_ANY_RE = /google-analytics\.com|googletagmanager\.com|analytics\.google\.com/;
const GA_COLLECT_RE = /google-analytics\.com\/(?:g\/)?collect|analytics\.google\.com\/(?:g\/)?collect/;
const GA_SCRIPT_RE = /googletagmanager\.com\/gtag\/js|google-analytics\.com\/analytics\.js/;
const results = {
  browsers: {},
  unblockedCollect: [],
  unblockedScript: [],
  blockedGa: [],
  blockedCollect: [],
  blockedScript: [],
  leakDetector: {}
};

function isGaCollect(url) {
  return GA_COLLECT_RE.test(url) || /\/g\/collect/.test(url);
}
function isGaScript(url) {
  return GA_SCRIPT_RE.test(url);
}

function mime(p) {
  if (p.endsWith('.html')) return 'text/html; charset=utf-8';
  if (p.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (p.endsWith('.css')) return 'text/css; charset=utf-8';
  return 'application/octet-stream';
}

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      if (urlPath.endsWith('/')) urlPath += 'index.html';
      const filePath = path.join(pub, urlPath.replace(/^\//, ''));
      if (!filePath.startsWith(pub)) { res.writeHead(403); res.end('forbidden'); return; }
      fs.readFile(filePath, (err, data) => {
        if (err) { res.writeHead(404); res.end('not found'); return; }
        res.writeHead(200, { 'Content-Type': mime(filePath), 'Cache-Control': 'no-store' });
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, base: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

async function installGaFirewall(context, mode = 'abort') {
  await context.route(/googlesyndication\.com|doubleclick\.net|googleadservices\.com|adservice\.google\.com/, async (route) => {
    await route.abort();
  });
  await context.route(GA_ANY_RE, async (route) => {
    const url = route.request().url();
    const collect = isGaCollect(url);
    const script = isGaScript(url);
    if (mode === 'abort') {
      results.blockedGa.push(url);
      if (collect) results.blockedCollect.push(url);
      if (script) results.blockedScript.push(url);
      await route.abort();
      return;
    }
    if (script) {
      await route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: 'window.dataLayer=window.dataLayer||[];window.gtag=window.gtag||function(){window.dataLayer.push(arguments);};'
      });
      return;
    }
    // A locally fulfilled 204 no-cors collect may emit requestfailed instead
    // of requestfinished on the pinned browser; use 200 for this probe.
    await route.fulfill({ status: 200, contentType: 'text/plain', body: 'ok' });
  });
  context.on('requestfinished', (req) => {
    const url = req.url();
    if (!GA_ANY_RE.test(url)) return;
    if (isGaCollect(url)) results.unblockedCollect.push(url);
    if (isGaScript(url)) results.unblockedScript.push(url);
  });
}

async function ensureCellUnobscured(page, index) {
  const loc = page.locator(`.mem-cell[data-index="${index}"]`).first();
  await loc.waitFor({ state: 'visible', timeout: 15000 });
  await loc.scrollIntoViewIfNeeded();
  await page.evaluate((idx) => {
    const el = document.querySelector(`.mem-cell[data-index="${idx}"]`);
    if (!el) return;
    const header = document.querySelector('.site-header');
    const hh = header ? header.getBoundingClientRect().height : 0;
    const rect = el.getBoundingClientRect();
    const margin = 16;
    if (rect.top < hh + margin) {
      window.scrollTo(0, Math.max(0, window.scrollY + rect.top - hh - margin));
    }
  }, index);
}

async function clickMemCell(page, index, opts = {}) {
  await ensureCellUnobscured(page, index);
  const livesBefore = opts.expectLifeLoss
    ? await page.locator('#livesDisplay .mem-heart:not(.mem-heart--lost)').count()
    : null;
  await page.locator(`.mem-cell[data-index="${index}"]`).click({ timeout: 10000 });
  if (!opts.expectLifeLoss) return;
  await page.waitForFunction((prev) => {
    const resultsEl = document.getElementById('results');
    const visible = resultsEl && resultsEl.style.display !== 'none' && resultsEl.offsetParent !== null;
    const lives = document.querySelectorAll('#livesDisplay .mem-heart:not(.mem-heart--lost)').length;
    const status = (document.getElementById('statusText') || {}).textContent || '';
    return visible || lives < prev || /Wrong|Game Over|Practice complete|Challenge complete|Rematch/i.test(status);
  }, livesBefore, { timeout: 8000 });
}

async function smoke(browserType, name, base, device) {
  const entry = { name, ok: true, checks: [], error: null };
  const browser = await browserType.launch({ headless: true });
  try {
    const context = await browser.newContext(device || { viewport: { width: 1280, height: 800 } });
    await installGaFirewall(context, 'abort');
    const page = await context.newPage();
    const seed = 0x00c0ffee;
    const hash = '#c=1.' + seed.toString(36) + '.2.1.0';

    await page.goto(base + '/tools/memory-test/' + hash, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#challengeBanner.is-visible', { timeout: 15000 });
    const open1 = await page.evaluate((s) => {
      const fp = window.LRShare.challengeFingerprint(s, 0);
      return parseInt(localStorage.getItem('lr_chal_open_' + fp) || '0', 10);
    }, seed);
    entry.checks.push({ name: 'unique-open', ok: open1 === 1 });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#challengeBanner.is-visible', { timeout: 15000 });
    const open2 = await page.evaluate((s) => {
      const fp = window.LRShare.challengeFingerprint(s, 0);
      return parseInt(localStorage.getItem('lr_chal_open_' + fp) || '0', 10);
    }, seed);
    entry.checks.push({ name: 'refresh-repeat-open', ok: open2 === 2 });

    await page.click('.mem-start-area');
    for (let life = 0; life < 3; life++) {
      await page.waitForFunction(() => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
      const seq = await page.evaluate(({ seed, len }) => {
        const rng = window.LRShare.mulberry32(seed >>> 0);
        const sequence = [];
        for (let n = 0; n < len; n++) {
          const available = [];
          for (let i = 0; i < 16; i++) {
            if (sequence.indexOf(i) === -1 || sequence.length >= 16) available.push(i);
          }
          sequence.push(available[Math.floor(rng() * available.length)]);
        }
        return sequence;
      }, { seed, len: 1 });
      await clickMemCell(page, seq[0] === 0 ? 1 : 0, { expectLifeLoss: true });
    }
    await page.waitForSelector('#results', { state: 'visible', timeout: 15000 });
    const done = await page.evaluate((s) => window.LRShare.hasChallengeCompleted(s, 0), seed);
    entry.checks.push({ name: 'fair-complete-marked', ok: !!done });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#challengeBanner.is-visible', { timeout: 15000 });
    const practiceBoot = await page.evaluate(() => ({
      title: (document.querySelector('.lr-banner-title') || {}).textContent || '',
      start: (document.querySelector('.mem-start-title') || {}).textContent || ''
    }));
    entry.checks.push({ name: 'reload-practice-only', ok: /practice/i.test(practiceBoot.title) && /practice/i.test(practiceBoot.start) });

    await page.screenshot({
      path: path.join(shotDir, `${name}-challenge-reload-practice.png`),
      fullPage: false
    });

    await page.goto(base + '/tools/reaction-time-test/', { waitUntil: 'domcontentloaded' });
    const cross = await page.evaluate(() => {
      window.__gaEvents = [];
      const orig = window.gtag;
      window.gtag = function () {
        window.__gaEvents.push(Array.from(arguments));
        if (typeof orig === 'function') return orig.apply(this, arguments);
      };
      const cleared = !window.LRAnalytics.hasActiveShareEntry();
      window.LRAnalytics.trackTestStarted();
      window.LRAnalytics.trackTestCompleted(null, 200, {});
      const polluted = (window.__gaEvents || []).some((a) => a[0] === 'event' && a[2] && a[2].share_entry === 'yes');
      return { cleared, polluted };
    });
    entry.checks.push({ name: 'cross-tool-no-share-entry', ok: cross.cleared && !cross.polluted });

    await page.screenshot({
      path: path.join(shotDir, `${name}-reaction-after-challenge.png`),
      fullPage: false
    });

    entry.ok = entry.checks.every((c) => c.ok);
  } catch (e) {
    entry.ok = false;
    entry.error = String(e && e.message ? e.message : e);
  } finally {
    await browser.close();
  }
  results.browsers[name] = entry;
  console.log((entry.ok ? 'PASS' : 'FAIL') + ' - ' + name + (entry.error ? ': ' + entry.error : ''));
  entry.checks.forEach((c) => console.log('  ' + (c.ok ? 'PASS' : 'FAIL') + ' - ' + c.name));
}

async function proveLeakDetector(base) {
  const browser = await chromium.launch({ headless: true });
  const beforeCollect = results.unblockedCollect.length;
  const beforeScript = results.unblockedScript.length;
  const isProbeScript = (url) =>
    isGaScript(url) && /[?&]id=G-M7ZMBBB3WB(?:&|$)/.test(url);
  const collectUrl =
    'https://www.google-analytics.com/g/collect?v=2&tid=G-M7ZMBBB3WB&en=page_view&_probe=1';
  try {
    const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
    await installGaFirewall(context, 'fulfill-requestfinished-probe');
    const page = await context.newPage();
    const scriptFinishedPromise = context.waitForEvent('requestfinished', {
      predicate: (req) => isProbeScript(req.url()),
      timeout: 15000
    });
    await Promise.all([
      scriptFinishedPromise,
      page.goto(base + '/tools/memory-test/', { waitUntil: 'domcontentloaded' })
    ]);

    const collectFinishedPromise = context.waitForEvent('requestfinished', {
      predicate: (req) => req.url() === collectUrl,
      timeout: 15000
    });
    await Promise.all([
      collectFinishedPromise,
      page.evaluate(async (url) => {
        // Use a bounded local request for deterministic fulfillment. The
        // requestfinished promise, not fetch resolution, is the event barrier.
        await fetch(url, { mode: 'no-cors', cache: 'no-store', keepalive: true });
      }, collectUrl)
    ]);
    await context.close();
  } finally {
    await browser.close();
  }
  const probeCollect = results.unblockedCollect.slice(beforeCollect).filter((url) => url === collectUrl);
  const probeScript = results.unblockedScript.slice(beforeScript).filter(isProbeScript);
  results.leakDetector = {
    probeUnblockedCollect: probeCollect.length,
    probeUnblockedScript: probeScript.length,
    wouldFailZeroCheck: probeCollect.length > 0 && probeScript.length > 0
  };
  results.unblockedCollect = results.unblockedCollect.slice(0, beforeCollect);
  results.unblockedScript = results.unblockedScript.slice(0, beforeScript);
  console.log(
    (results.leakDetector.wouldFailZeroCheck ? 'PASS' : 'FAIL') +
      ' - ga4-requestfinished-leak-detector: collect=' +
      results.leakDetector.probeUnblockedCollect +
      ' script=' +
      results.leakDetector.probeUnblockedScript
  );
}

async function main() {
  const { server, base } = await startServer();
  console.log('Serving', base);

  if (process.argv.includes('--m2-only')) {
    try {
      await proveLeakDetector(base);
      if (!results.leakDetector.wouldFailZeroCheck) process.exitCode = 1;
    } finally {
      server.close();
    }
    return;
  }

  await smoke(chromium, 'chromium-desktop', base, { viewport: { width: 1280, height: 800 } });
  await smoke(chromium, 'chromium-pixel7', base, devices['Pixel 7']);
  await smoke(chromium, 'chromium-iphone13', base, devices['iPhone 13']);
  await smoke(firefox, 'firefox-desktop', base, { viewport: { width: 1280, height: 800 } });
  await smoke(webkit, 'webkit-desktop', base, { viewport: { width: 1280, height: 800 } });
  await proveLeakDetector(base);

  results.zeroUnblockedCollect =
    results.unblockedCollect.length === 0 && results.unblockedScript.length === 0;
  results.abortSawGaTraffic = results.blockedGa.length > 0;
  console.log(
    (results.zeroUnblockedCollect ? 'PASS' : 'FAIL') +
      ' - ga4-zero-unblocked: collect=' +
      results.unblockedCollect.length +
      ' script=' +
      results.unblockedScript.length
  );
  console.log(
    (results.abortSawGaTraffic ? 'PASS' : 'FAIL') +
      ' - ga4-abort-saw-traffic: blocked_ga=' +
      results.blockedGa.length +
      ' blocked_script=' +
      results.blockedScript.length
  );

  fs.writeFileSync(path.join(reportDir, 'cross-browser-report.json'), JSON.stringify(results, null, 2));
  server.close();

  const failed = Object.values(results.browsers).filter((b) => !b.ok);
  const leakOk = results.leakDetector.wouldFailZeroCheck;
  console.log('\nCross-browser summary:', Object.keys(results.browsers).length - failed.length, 'passed,', failed.length, 'failed');
  if (failed.length || !results.zeroUnblockedCollect || !results.abortSawGaTraffic || !leakOk) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
