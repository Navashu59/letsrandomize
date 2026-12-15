#!/usr/bin/env node
/**
 * AdSense removal regression test.
 * Loads every public HTML page via a local static server and verifies:
 *   - No request to AdSense / Google ads hosts.
 *   - No .ad-slot or ins.adsbygoogle elements in the DOM.
 *   - window.adsbygoogle is never defined.
 * GA4 endpoints are blocked so the test stays isolated from production analytics.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', 'public');

const AD_PATTERNS = [
  /pagead2\.googlesyndication\.com/,
  /googlesyndication\.com/,
  /doubleclick\.net/,
  /googleadservices\.com/,
  /adservice\.google\.com/,
];

const GA_PATTERNS = [
  /googletagmanager\.com\/gtag\/js/,
  /google-analytics\.com/,
  /analytics\.google\.com/,
  /\/g\/collect/,
];

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const filePath = path.join(ROOT, reqPath === '/' ? 'index.html' : reqPath);
      const resolved = path.resolve(filePath);
      if (!resolved.startsWith(path.resolve(ROOT))) {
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
              res.writeHead(200, { 'Content-Type': 'text/html' });
              res.end(data2);
            }
          });
          return;
        }
        const ext = path.extname(resolved);
        const ct = {
          '.html': 'text/html',
          '.css': 'text/css',
          '.js': 'application/javascript',
          '.svg': 'image/svg+xml',
          '.json': 'application/json',
        }[ext] || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': ct });
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

function collectHtmlRoutes(dir, base) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectHtmlRoutes(full, base));
    } else if (entry.isFile() && entry.name.endsWith('.html')) {
      const rel = '/' + path.relative(base, full).replace(/\\/g, '/');
      out.push(rel.replace(/\/index\.html$/, '/'));
    }
  }
  return out;
}

async function main() {
  const { server, url } = await startServer();
  let failed = false;
  const routes = collectHtmlRoutes(ROOT, ROOT).sort();
  const adRequests = [];
  const gaRequests = [];

  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();

  await page.route('**/*', async (route) => {
    const reqUrl = route.request().url();
    if (AD_PATTERNS.some((re) => re.test(reqUrl))) {
      adRequests.push(reqUrl);
      return route.abort();
    }
    if (GA_PATTERNS.some((re) => re.test(reqUrl))) {
      gaRequests.push(reqUrl);
      return route.abort();
    }
    return route.continue();
  });

  for (const route of routes) {
    try {
      await page.goto(`${url}${route}`, { waitUntil: 'load', timeout: 15000 });
      const adElements = await page.locator('.ad-slot, ins.adsbygoogle').count();
      assert.strictEqual(adElements, 0, `${route}: found ${adElements} ad element(s)`);
      const hasGlobal = await page.evaluate(() => typeof window.adsbygoogle !== 'undefined');
      assert.strictEqual(hasGlobal, false, `${route}: window.adsbygoogle is defined`);
    } catch (err) {
      console.error(`FAIL ${route}: ${err.message}`);
      failed = true;
    }
  }

  await context.close();
  await browser.close();
  server.close();

  assert.strictEqual(
    adRequests.length,
    0,
    `AdSense/ads requests observed: ${adRequests.length}\n${adRequests.join('\n')}`,
  );
  console.log(
    `AdSense regression passed: ${routes.length} pages, ${adRequests.length} ad requests, ${gaRequests.length} GA4 requests blocked.`,
  );
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
