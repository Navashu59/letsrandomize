#!/usr/bin/env node
/**
 * Fail-closed checks for the Pages /pro/ stub and remaining Pro surfaces.
 * The formal sales page is served by the production Worker, not this stub.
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

const viewports = [
  { tag: 'desktop', vp: { width: 1440, height: 900 } },
  { tag: 'simulated_mobile', vp: { width: 390, height: 844 } }
];

const results = [];
function record(name, pass, detail = '') {
  results.push({ name, pass, detail });
  console.log((pass ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
}

async function inspectStub(page) {
  return page.evaluate(() => {
    const html = document.documentElement.outerHTML;
    return {
      robots: (document.querySelector('meta[name="robots"]') && document.querySelector('meta[name="robots"]').content) || '',
      canonical: (document.querySelector('link[rel="canonical"]') && document.querySelector('link[rel="canonical"]').href) || '',
      stale: /Coming soon|Planned \$7\.35|Planned price|No Stripe|Cloud sync is coming soon/.test(html),
      sandboxCtas: document.querySelectorAll('[data-sandbox-cta]').length,
      host: location.hostname,
      href: location.href
    };
  });
}

const browser = await chromium.launch({ headless: true });
try {
  for (const { tag, vp } of viewports) {
    {
      const ctx = await browser.newContext({ viewport: vp });
      await ctx.route(GA4_RE, (r) => r.abort());
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(String(error)));
      await page.goto(base + '/pro/', { waitUntil: 'networkidle' });
      const stub = await inspectStub(page);
      record(
        `${tag}: Pages /pro/ stub stays on localhost, noindex, canonical, and has no stale preview copy`,
        stub.host === '127.0.0.1' && stub.robots.includes('noindex') && stub.canonical === 'https://letsrandomize.org/pro/' && !stub.stale && stub.sandboxCtas === 0 && errors.length === 0,
        JSON.stringify({ stub, errors })
      );
      await ctx.close();
    }

    {
      const ctx = await browser.newContext({ viewport: vp });
      await ctx.route(GA4_RE, (r) => r.abort());
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(String(error)));
      await page.goto(base + '/', { waitUntil: 'networkidle' });
      const home = await page.evaluate(() => ({
        section: !!document.getElementById('lr-pro-home'),
        stale: /Coming soon · Free interactive preview|Planned price: \$7\.35\/month|Cloud sync is coming soon/.test(document.documentElement.outerHTML)
      }));
      record(
        `${tag}: homepage missing #lr-pro-home does not throw and stale Coming soon copy is gone`,
        !home.section && !home.stale && errors.length === 0,
        JSON.stringify({ home, errors })
      );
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
