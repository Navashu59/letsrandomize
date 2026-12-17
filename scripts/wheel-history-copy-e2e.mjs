import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  return 'application/octet-stream';
}

function startServer() {
  const server = http.createServer((req, res) => {
    let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath.endsWith('/')) urlPath += 'index.html';
    const filePath = path.join(PUBLIC, urlPath.replace(/^\//, ''));
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404); res.end('missing'); return; }
      res.writeHead(200, { 'content-type': contentType(filePath) });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function blockGa(page) {
  await page.route('**/*', async (route) => {
    const u = route.request().url();
    if (/google-analytics|googletagmanager|gtag\/js|collect\?|analytics\.google/.test(u)) {
      await route.abort();
      return;
    }
    await route.continue();
  });
  await page.addInitScript(() => {
    window.__gaEvents = [];
    const orig = window.gtag;
    window.gtag = function() {
      window.__gaEvents.push(Array.from(arguments));
      if (typeof orig === 'function') return orig.apply(this, arguments);
    };
  });
}

function assert(cond, msg) { if (!cond) throw new Error(msg); }

function eventNames(pageEvents) {
  return pageEvents
    .filter(a => a[0] === 'event')
    .map(a => ({ name: a[1], params: a[2] || {} }));
}

async function run(browser, base, label, contextOpts) {
  const context = await browser.newContext({
    ...contextOpts,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  const page = await context.newPage();
  await blockGa(page);
  await page.goto(base + '/tools/spin-the-wheel/', { waitUntil: 'domcontentloaded' });
  // clear history
  await page.evaluate(() => localStorage.removeItem('lr_history__tools_spin-the-wheel_'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await blockGa(page);

  const copyAll = page.locator('#copy-history-btn');
  assert(await copyAll.isDisabled(), 'Copy all disabled when empty');
  const note = await page.locator('.history-scope-note').innerText();
  assert(/up to 10/i.test(note), 'scope note missing');

  await page.fill('#wheel-entries', 'Alpha\nBeta\nGamma\nDelta');
  // spin a few times via JS API path if needed — click Spin
  for (let i = 0; i < 3; i++) {
    await page.click('#spin-btn');
    await page.waitForSelector('#winner-display', { state: 'visible' });
    await page.waitForTimeout(200);
  }
  await page.waitForFunction(() => document.querySelectorAll('#history-panel .history-item').length >= 1);
  assert(!(await copyAll.isDisabled()), 'Copy all enabled with history');

  // Copy Result tracking
  await page.evaluate(() => { window.__gaEvents = []; });
  await page.click('#copy-winner-btn');
  await page.waitForTimeout(200);
  const ev1 = eventNames(await page.evaluate(() => window.__gaEvents));
  const clicked = ev1.filter(e => e.name === 'copy_result_clicked');
  const succeeded = ev1.filter(e => e.name === 'copy_result_succeeded');
  assert(clicked.length === 1, 'copy_result_clicked once, got ' + clicked.length);
  assert(succeeded.length === 1, 'copy_result_succeeded once, got ' + succeeded.length);
  assert(!JSON.stringify(clicked[0].params).includes('Alpha'), 'no winner PII in click params');
  assert(clicked[0].params.copy_surface === 'result_button', 'copy_surface result_button');

  // Copy all
  await page.evaluate(() => { window.__gaEvents = []; });
  const expected = await page.locator('#history-panel .history-item > span').allTextContents();
  await copyAll.click();
  await page.waitForTimeout(200);
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  assert(clip === expected.map(s => s.trim()).join('\n'), 'clipboard order mismatch:\n' + clip + '\nvs\n' + expected.join('\n'));
  const ev2 = eventNames(await page.evaluate(() => window.__gaEvents));
  assert(ev2.filter(e => e.name === 'copy_all_clicked').length === 1, 'copy_all_clicked');
  assert(ev2.filter(e => e.name === 'copy_all_succeeded').length === 1, 'copy_all_succeeded');
  assert(!JSON.stringify(ev2).match(/Alpha|Beta|Gamma|Delta/), 'no winner names in GA payload');

  // Clear disables copy all
  await page.click('#history-panel .clear-btn');
  await page.waitForTimeout(100);
  assert(await copyAll.isDisabled(), 'Copy all disabled after clear');
  const emptyClipAttempt = await page.evaluate(() => window.__gaEvents = []);
  await copyAll.click({ force: true }).catch(() => {});
  await page.waitForTimeout(100);
  const ev3 = eventNames(await page.evaluate(() => window.__gaEvents));
  assert(ev3.filter(e => e.name === 'copy_all_clicked').length === 0, 'no copy_all when disabled');

  // Persistence still 10 max / reload keeps history: add one then reload
  await page.fill('#wheel-entries', 'One\nTwo\nThree');
  await page.click('#spin-btn');
  await page.waitForSelector('#winner-display', { state: 'visible' });
  const before = await page.evaluate(() => localStorage.getItem('lr_history__tools_spin-the-wheel_'));
  assert(!!before, 'history persisted');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await blockGa(page);
  const afterCount = await page.locator('#history-panel .history-item').count();
  assert(afterCount >= 1, 'history survives reload');

  await context.close();
  return { label, ok: true };
}

const server = await startServer();
const port = server.address().port;
const base = 'http://127.0.0.1:' + port;
const browser = await chromium.launch({ headless: true });
try {
  const results = [];
  results.push(await run(browser, base, 'desktop', { viewport: { width: 1280, height: 800 } }));
  results.push(await run(browser, base, 'mobile', { ...devices['Pixel 7'] }));
  console.log(JSON.stringify({ passed: results.length, results }, null, 2));
  console.log('wheel history copy e2e passed');
} finally {
  await browser.close();
  server.close();
}
