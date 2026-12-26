#!/usr/bin/env node
/**
 * Fail-closed & abnormal-scenario browser E2E test for /pro/ and Pro surfaces.
 * Covers Desktop (1440x900) and Simulated Mobile (390x844) with GA4 aborted.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.resolve(__dirname, '../public');
const GA4_RE = /google-analytics\.com|googletagmanager\.com|analytics\.google\.com|stats\.g\.doubleclick\.net/i;

function mime(p) {
  if (p.endsWith('.html')) return 'text/html; charset=utf-8';
  if (p.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (p.endsWith('.css')) return 'text/css; charset=utf-8';
  if (p.endsWith('.svg')) return 'image/svg+xml';
  if (p.endsWith('.png')) return 'image/png';
  if (p.endsWith('.json')) return 'application/json';
  return 'application/octet-stream';
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  let filePath = path.join(PUBLIC, urlPath);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }
  if (!fs.existsSync(filePath)) {
    res.writeHead(404);
    return res.end('Not Found');
  }
  res.writeHead(200, { 'Content-Type': mime(filePath) });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;

async function inspectCtas(page) {
  return page.evaluate(() => {
    const isVisible = (el) => {
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    return [...document.querySelectorAll('[data-sandbox-cta]')].map((el) => ({
      loc: el.getAttribute('data-sandbox-cta'),
      text: el.textContent.trim(),
      visible: isVisible(el),
      hiddenAttr: el.hasAttribute('hidden'),
      ariaDisabled: el.getAttribute('aria-disabled'),
      tabIndex: el.tabIndex
    }));
  });
}

const viewports = [
  { tag: 'desktop', vp: { width: 1440, height: 900 } },
  { tag: 'simulated_mobile', vp: { width: 390, height: 844 } }
];

const results = [];
function record(name, pass, detail = '') {
  results.push({ name, pass, detail });
  console.log((pass ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
}

const browser = await chromium.launch({ headless: true });
try {
  for (const { tag, vp } of viewports) {
    // 1. Normal enabled:false + new version loaded
    {
      const ctx = await browser.newContext({ viewport: vp });
      await ctx.route(GA4_RE, (r) => r.abort());
      const page = await ctx.newPage();
      const loadedUrls = [];
      page.on('response', (resp) => { if (resp.url().includes('/assets/')) loadedUrls.push(resp.url()); });
      await page.goto(base + '/pro/', { waitUntil: 'networkidle' });
      const ctas = await inspectCtas(page);
      const allHidden = ctas.length === 4 && ctas.every((c) => !c.visible && c.hiddenAttr && c.ariaDisabled === 'true' && c.tabIndex === -1);
      const newVerLoaded = loadedUrls.some((u) => u.includes('app.js?v=20261226')) && loadedUrls.some((u) => u.includes('pro-preview.js?v=20261226')) && loadedUrls.some((u) => u.includes('pro-page.css?v=20261225'));
      record(`${tag}: normal enabled:false hides all 4 CTAs (incl. modal)`, allHidden, JSON.stringify(ctas.map(c => c.visible)));
      record(`${tag}: new asset version ?v=20261226 loaded`, newVerLoaded, loadedUrls.filter(u => u.includes('20261225') || u.includes('20261226')).length + ' assets');
      await ctx.close();
    }

    // 2. Delayed pro-config.js (350ms) -> zero flash before & after
    {
      const ctx = await browser.newContext({ viewport: vp });
      await ctx.route(GA4_RE, (r) => r.abort());
      await ctx.route('**/assets/js/pro-config.js*', async (route) => {
        await new Promise((r) => setTimeout(r, 350));
        await route.continue();
      });
      const page = await ctx.newPage();
      await page.goto(base + '/pro/', { waitUntil: 'domcontentloaded' });
      const beforeCtas = await inspectCtas(page);
      await page.waitForLoadState('networkidle');
      const afterCtas = await inspectCtas(page);
      const pass = beforeCtas.every((c) => !c.visible) && afterCtas.every((c) => !c.visible);
      record(`${tag}: delayed pro-config.js zero flash`, pass, `before=${beforeCtas.filter(c=>c.visible).length} after=${afterCtas.filter(c=>c.visible).length}`);
      await ctx.close();
    }

    // 3. pro-config.js HTTP 500
    {
      const ctx = await browser.newContext({ viewport: vp });
      await ctx.route(GA4_RE, (r) => r.abort());
      await ctx.route('**/assets/js/pro-config.js*', (r) => r.fulfill({ status: 500, body: 'err' }));
      const page = await ctx.newPage();
      await page.goto(base + '/pro/', { waitUntil: 'networkidle' });
      const ctas = await inspectCtas(page);
      record(`${tag}: pro-config.js HTTP 500 keeps all 4 CTAs hidden`, ctas.every((c) => !c.visible && c.hiddenAttr));
      await ctx.close();
    }

    // 4. Malformed pro-config.js (string "true" & syntax error)
    for (const [label, body] of [
      ['string_enabled_true', 'window.LR_PRO_CONFIG={enabled:"true",surfaces:{proPage:true}};'],
      ['syntax_error', 'window.LR_PRO_CONFIG={{{BROKEN']
    ]) {
      const ctx = await browser.newContext({ viewport: vp });
      await ctx.route(GA4_RE, (r) => r.abort());
      await ctx.route('**/assets/js/pro-config.js*', (r) => r.fulfill({ contentType: 'application/javascript', body }));
      const page = await ctx.newPage();
      await page.goto(base + '/pro/', { waitUntil: 'networkidle' });
      const ctas = await inspectCtas(page);
      record(`${tag}: malformed config (${label}) keeps all 4 CTAs hidden`, ctas.every((c) => !c.visible && c.hiddenAttr));
      await ctx.close();
    }

    // 5. Init JS (app.js & pro-preview.js) HTTP 500
    {
      const ctx = await browser.newContext({ viewport: vp });
      await ctx.route(GA4_RE, (r) => r.abort());
      await ctx.route('**/assets/js/app.js*', (r) => r.fulfill({ status: 500, body: '' }));
      await ctx.route('**/assets/js/pro-preview.js*', (r) => r.fulfill({ status: 500, body: '' }));
      const page = await ctx.newPage();
      await page.goto(base + '/pro/', { waitUntil: 'networkidle' });
      const ctas = await inspectCtas(page);
      record(`${tag}: init JS HTTP 500 keeps all 4 CTAs hidden`, ctas.every((c) => !c.visible && c.hiddenAttr && c.tabIndex === -1));
      await ctx.close();
    }

    // 6. Simulated stale app.js (without LRProPreview.boot)
    {
      const ctx = await browser.newContext({ viewport: vp });
      await ctx.route(GA4_RE, (r) => r.abort());
      await ctx.route('**/assets/js/app.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: '/* simulated stale 12689B app.js without LRProPreview.boot */ window.__STALE_APP=true;' }));
      const page = await ctx.newPage();
      await page.goto(base + '/pro/', { waitUntil: 'networkidle' });
      const ctas = await inspectCtas(page);
      record(`${tag}: simulated stale app.js keeps all 4 CTAs hidden`, ctas.every((c) => !c.visible && c.hiddenAttr && c.tabIndex === -1));
      await ctx.close();
    }

    // 7. LOCAL_SIMULATION enabled:true (explicitly NOT prod invite_only!)
    {
      const ctx = await browser.newContext({ viewport: vp });
      await ctx.route(GA4_RE, (r) => r.abort());
      await ctx.route('**/assets/js/pro-config.js*', (r) => r.fulfill({
        contentType: 'application/javascript',
        body: 'window.LR_PRO_CONFIG={enabled:true,phase1Gate:true,surfaces:{nav:true,home:true,tools:true,proPage:true,sandbox:true},dismissDays:14};'
      }));
      const page = await ctx.newPage();
      await page.goto(base + '/pro/', { waitUntil: 'networkidle' });
      const beforeModal = await inspectCtas(page);
      const mainVisible = beforeModal.filter((c) => c.visible).length === 3 && beforeModal.every((c) => !c.hiddenAttr && c.ariaDisabled === null && c.tabIndex === 0);
      await page.click('[data-open-handoff]');
      await page.waitForTimeout(150);
      const afterModal = await inspectCtas(page);
      const modalVisible = afterModal.filter((c) => c.visible).length === 4;
      record(`${tag}: [LOCAL_SIMULATION] enabled:true reveals 3 page CTAs + modal CTA`, mainVisible && modalVisible, `beforeModal=${beforeModal.filter(c=>c.visible).length}, afterModal=${afterModal.filter(c=>c.visible).length}`);
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((r) => !r.pass);
console.log(`SUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length > 0) process.exit(1);
