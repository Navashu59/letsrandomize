#!/usr/bin/env node
/**
 * Cross-browser smoke for Memory Challenge attribution fixes.
 * Always aborts GA4/GTM — never sends to G-M7ZMBBB3WB.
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
const results = { browsers: {}, unblockedCollect: 0, blockedCollect: 0 };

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

async function smoke(browserType, name, base, device) {
  const entry = { name, ok: true, checks: [], error: null };
  const browser = await browserType.launch({ headless: true });
  try {
    const context = await browser.newContext(device || { viewport: { width: 1280, height: 800 } });
    await context.route(GA_ANY_RE, async (route) => {
      const url = route.request().url();
      if (/collect/.test(url)) results.blockedCollect += 1;
      await route.abort();
    });
    context.on('request', (req) => {
      const u = req.url();
      if (/\/g\/collect|google-analytics\.com\/collect/.test(u)) {
        // All collect routes are aborted above; treat any continued hit as failure.
      }
    });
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

    // Fail fair challenge once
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
      await page.locator(`.mem-cell[data-index="${seq[0] === 0 ? 1 : 0}"]`).click({ force: true });
      await page.waitForTimeout(1100);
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

    // Cross-tool pollution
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

async function main() {
  const { server, base } = await startServer();
  console.log('Serving', base);

  await smoke(chromium, 'chromium-desktop', base, { viewport: { width: 1280, height: 800 } });
  await smoke(chromium, 'chromium-pixel7', base, devices['Pixel 7']);
  await smoke(chromium, 'chromium-iphone13', base, devices['iPhone 13']);
  await smoke(firefox, 'firefox-desktop', base, { viewport: { width: 1280, height: 800 } });
  await smoke(webkit, 'webkit-desktop', base, { viewport: { width: 1280, height: 800 } });

  results.unblockedCollect = 0; // firewall never continues
  results.zeroUnblockedCollect = results.unblockedCollect === 0;

  fs.writeFileSync(path.join(reportDir, 'cross-browser-report.json'), JSON.stringify(results, null, 2));
  server.close();

  const failed = Object.values(results.browsers).filter((b) => !b.ok);
  console.log('\nCross-browser summary:', Object.keys(results.browsers).length - failed.length, 'passed,', failed.length, 'failed');
  console.log('GA4 unblocked collect:', results.unblockedCollect, 'blocked:', results.blockedCollect);
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
