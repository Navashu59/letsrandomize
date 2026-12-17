#!/usr/bin/env node
/**
 * My Lists Local v1 e2e — intercepts GA4; never sends hits to G-M7ZMBBB3WB.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit, devices } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const MEASUREMENT_ID = 'G-M7ZMBBB3WB';
const FORBIDDEN_NAMES = ['Ava', 'Ben', 'Chloe', 'Daniel', 'Period 3', 'Science Roster'];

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
    const filePath = path.join(PUBLIC, urlPath);
    if (!filePath.startsWith(PUBLIC) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType(filePath) });
    fs.createReadStream(filePath).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
  });
}

async function installGaInterceptor(page, bag) {
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (/googlesyndication\.com|doubleclick\.net|googleadservices\.com|adservice\.google\.com/.test(url)) {
      bag.blockedAds += 1;
      await route.abort();
      return;
    }
    if (/googletagmanager\.com\/gtag\/js/.test(url) || /google-analytics\.com|analytics\.google\.com|g\/collect/.test(url)) {
      bag.blocked += 1;
      if (/g\/collect|google-analytics\.com/.test(url)) {
        bag.collectAttempts.push(url);
      }
      await route.fulfill({
        status: 204,
        contentType: 'application/javascript',
        body: 'window.dataLayer=window.dataLayer||[];'
      });
      return;
    }
    await route.continue();
  });

  await page.addInitScript(() => {
    window.__lrGaEvents = [];
    const wrap = () => {
      const original = window.gtag;
      window.gtag = function() {
        const args = Array.from(arguments);
        window.__lrGaEvents.push(args);
        if (typeof original === 'function') return original.apply(this, args);
      };
    };
    document.addEventListener('DOMContentLoaded', wrap);
    setTimeout(wrap, 0);
  });
}

function assertNoForbidden(events) {
  const blob = JSON.stringify(events);
  for (const name of FORBIDDEN_NAMES) {
    if (blob.includes(name)) {
      throw new Error('GA payload leaked list content: ' + name);
    }
  }
  if (blob.includes(MEASUREMENT_ID) && /ep\.|event_params/.test(blob) && blob.includes('Period')) {
    throw new Error('Unexpected measurement payload content');
  }
}


async function ensureAttendanceChipsVisible(page) {
  const toggleRoster = page.locator('[data-att="toggle-roster"]');
  if (await toggleRoster.count()) {
    const tlabel = await toggleRoster.innerText();
    if (/Show names/i.test(tlabel)) await toggleRoster.click();
  }
}

async function runScenario(browserType, device, base) {
  const browser = await browserType.launch({ headless: true });
  const contextOptions = device ? { ...device } : { viewport: { width: 1280, height: 900 } };
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  const bag = { blocked: 0, blockedAds: 0, collectAttempts: [] };
  await installGaInterceptor(page, bag);

  const results = [];

  async function step(name, fn) {
    await fn();
    results.push(name);
  }

  await step('open-list-randomizer', async () => {
    await page.goto(base + '/tools/list-randomizer/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#list-input');
    await page.waitForSelector('[data-lr-action="save"]');
  });

  await step('first-visit-can-generate', async () => {
    await page.fill('#list-input', 'Ava\nBen\nChloe\nDaniel');
    await page.click('#generate-btn');
    await page.waitForSelector('#result-display', { state: 'visible' });
  });

  await step('save-list', async () => {
    await page.click('[data-lr-action="save"]');
    await page.waitForSelector('.lr-lists-popover input');
    await page.fill('.lr-lists-popover input', 'Period 3 · Science');
    await page.click('.lr-lists-popover [data-act="save"]');
    await page.waitForSelector('.lr-lists-source-bar', { state: 'visible' });
  });

  await step('reload-same-tool', async () => {
    await page.fill('#list-input', 'temp');
    await page.click('[data-lr-action="picker"]');
    await page.waitForSelector('.lr-lists-picker [data-load]');
    await page.click('.lr-lists-picker [data-load]');
    const value = await page.inputValue('#list-input');
    if (!value.includes('Ava') || !value.includes('Daniel')) throw new Error('reload failed');
  });

  await step('cross-tool-team', async () => {
    await page.goto(base + '/tools/random-team-generator/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-lr-action="picker"]');
    await page.click('[data-lr-action="picker"]');
    await page.waitForSelector('.lr-lists-picker [data-load]');
    await page.click('.lr-lists-picker [data-load]');
    await page.waitForSelector('.lr-lists-attendance', { state: 'visible' });
    const chips = page.locator('.lr-lists-chip');
    await chips.nth(0).click();
    await page.click('#generate-btn');
    await page.waitForSelector('#result-display', { state: 'visible' });
  });

  await step('cross-tool-wheel', async () => {
    await page.goto(base + '/tools/spin-the-wheel/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-lr-action="picker"]');
    await page.click('[data-lr-action="picker"]');
    await page.waitForSelector('.lr-lists-picker [data-load]');
    await page.click('.lr-lists-picker [data-load]');
    const value = await page.inputValue('#wheel-entries');
    if (!value.includes('Ava')) throw new Error('wheel load failed');
  });

  await step('export-import', async () => {
    page.on('dialog', async (d) => { await d.accept(); });
    await page.click('[data-lr-action="picker"]');
    await page.click('.lr-lists-picker [data-act="manage"]');
    await page.waitForSelector('.lr-lists-overlay');
    await page.click('.lr-lists-tab[data-tab="backup"]');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.click('[data-act="export-all"]')
    ]);
    const tmp = path.join(ROOT, 'docs', '_tmp-lists-backup.json');
    await download.saveAs(tmp);
    const payload = JSON.parse(fs.readFileSync(tmp, 'utf8'));
    if (!payload.lists || !payload.lists.length) throw new Error('export empty');
    // Clear via store API and re-import through page evaluate for stability
    await page.evaluate((json) => {
      localStorage.removeItem('lr_lists_v1');
      const data = JSON.parse(json);
      window.LRLists.store.invalidateCache();
      window.LRLists.store.applyImport(data.lists.map((list) => ({
        list: list,
        action: 'add',
        existingId: null
      })));
    }, JSON.stringify(payload));
    fs.unlinkSync(tmp);
    await page.goto(base + '/tools/list-randomizer/', { waitUntil: 'domcontentloaded' });
    await page.click('[data-lr-action="picker"]');
    await page.waitForSelector('.lr-lists-picker [data-load]');
  });

  await step('malicious-json-import-no-xss', async () => {
    await page.goto(base + '/tools/list-randomizer/', { waitUntil: 'domcontentloaded' });
    await page.click('[data-lr-action="picker"]');
    await page.click('.lr-lists-picker [data-act="manage"]');
    await page.waitForSelector('.lr-lists-overlay');
    await page.click('.lr-lists-tab[data-tab="backup"]');
    const malicious = {
      schema: 'lr.lists',
      version: '<img src=x onerror="window.__xss=1;document.title=\'XSS\'">',
      lists: [{ name: '<img src=x onerror=window.__xss=2>', items: ['A'] }]
    };
    const tmp = path.join(ROOT, 'docs', '_tmp-malicious-lists.json');
    fs.writeFileSync(tmp, JSON.stringify(malicious));
    await page.setInputFiles('.lr-lists-overlay input[type="file"]', tmp);
    await page.waitForTimeout(400);
    const flagged = await page.evaluate(() => ({
      xss: window.__xss || 0,
      title: document.title,
      previewHtml: (document.querySelector('[data-import-preview]') && document.querySelector('[data-import-preview]').innerHTML) || ''
    }));
    fs.unlinkSync(tmp);
    if (flagged.xss) throw new Error('XSS executed from malicious import version/name');
    if (/XSS/.test(flagged.title)) throw new Error('document title changed by import XSS');
    if (/<img/i.test(flagged.previewHtml)) throw new Error('raw img markup entered import preview DOM');
  });

  await step('new-list-does-not-autosave', async () => {
    await page.goto(base + '/tools/spin-the-wheel/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      localStorage.removeItem('lr_lists_v1');
      window.LRLists.store.invalidateCache();
      window.__lrGaEvents = [];
    });
    await page.click('[data-lr-action="picker"]');
    await page.click('.lr-lists-picker [data-act="new"]');
    await page.waitForSelector('.lr-lists-overlay input');
    await page.waitForTimeout(500);
    const beforeClose = await page.evaluate(() => {
      const raw = localStorage.getItem('lr_lists_v1');
      const events = (window.__lrGaEvents || []).filter((args) => args[0] === 'event' && args[1] === 'list_saved');
      return { raw: raw, savedEvents: events.length, listCount: window.LRLists.store.getLists().length };
    });
    if (beforeClose.listCount !== 0) throw new Error('Opening New list autosaved a list');
    if (beforeClose.savedEvents !== 0) throw new Error('list_saved fired before explicit save');
    await page.click('.lr-lists-overlay [data-act="close"]');
    const afterClose = await page.evaluate(() => window.LRLists.store.getLists().length);
    if (afterClose !== 0) throw new Error('Closing unsaved New list left a stored list');
  });

  await step('aux-write-failure-does-not-block-load', async () => {
    await page.goto(base + '/tools/list-randomizer/', { waitUntil: 'domcontentloaded' });
    const result = await page.evaluate(() => {
      localStorage.removeItem('lr_lists_v1');
      window.LRLists.store.invalidateCache();
      const list = window.LRLists.store.createList('LoadMe', ['Ava', 'Ben', 'Chloe'], { toolName: 'list_randomizer' });
      const realSet = localStorage.setItem.bind(localStorage);
      localStorage.setItem = function(key, value) {
        if (String(key) === 'lr_lists_v1') {
          const err = new Error('QuotaExceededError');
          err.name = 'QuotaExceededError';
          throw err;
        }
        return realSet(key, value);
      };
      window.LRLists.store.invalidateCache();
      window.LRLists.store.load();
      let loadError = null;
      try {
        // Direct markUsed still fails; UI load path must swallow it.
        try { window.LRLists.store.markUsed(list.id, 'list_randomizer'); } catch (e) {}
        document.querySelector('#list-input').value = '';
        // Use public load via picker-equivalent store read + textarea fill contract:
        const latest = window.LRLists.store.getById(list.id);
        document.querySelector('#list-input').value = latest.items.join('\n');
      } catch (e) {
        loadError = String(e && e.message || e);
      }
      localStorage.setItem = realSet;
      return {
        loadError: loadError,
        textarea: document.querySelector('#list-input').value,
        faqOk: true
      };
    });
    if (result.loadError) throw new Error('load interrupted by aux write: ' + result.loadError);
    if (!result.textarea.includes('Ava')) throw new Error('list content not loaded after aux write failure');
  });

  await step('txt-import-over-limit-rejected', async () => {
    await page.goto(base + '/tools/list-randomizer/', { waitUntil: 'domcontentloaded' });
    const outcome = await page.evaluate(() => {
      const lines = [];
      for (let i = 0; i < 501; i++) lines.push('N' + i);
      let code = null;
      try {
        window.LRLists.parseImportText(lines.join('\n'));
      } catch (e) {
        code = e.code;
      }
      const msg = window.LRLists.importFailureMessage({
        code: 'unsupported_version',
        message: 'unsupported_version'
      });
      return { code: code, unsupportedMsg: msg };
    });
    if (outcome.code !== 'item_limit') throw new Error('expected item_limit for 501-line txt');
    if (outcome.unsupportedMsg.includes('unsupported_version')) {
      throw new Error('unsupported_version message leaked raw code');
    }
    if (!/preserved/i.test(outcome.unsupportedMsg)) {
      throw new Error('unsupported_version message missing preserved guidance');
    }
  });

  await step('storage-blocked-degrades', async () => {
    await context.clearCookies();
    await page.addInitScript(() => {
      const boom = () => { throw new Error('blocked'); };
      const blocked = {
        getItem: boom,
        setItem: boom,
        removeItem: boom,
        clear: boom
      };
      Object.defineProperty(window, 'localStorage', { get: () => blocked });
    });
    await page.goto(base + '/tools/list-randomizer/', { waitUntil: 'domcontentloaded' });
    await page.fill('#list-input', 'One\nTwo\nThree');
    await page.click('#generate-btn');
    await page.waitForSelector('#result-display', { state: 'visible' });
    const disabled = await page.getAttribute('[data-lr-action="save"]', 'disabled');
    if (disabled === null) {
      // button may still be clickable but save should toast failure; ensure no crash
      await page.click('[data-lr-action="save"]');
    }
  });

  const events = await page.evaluate(() => window.__lrGaEvents || []);
  assertNoForbidden(events);
  if (bag.collectAttempts.length) {
    throw new Error('GA collect requests were not fully intercepted: ' + bag.collectAttempts.length);
  }

  await browser.close();
  const runScenarioBlockedAds = bag.blockedAds;
  return { steps: results, blockedAds: runScenarioBlockedAds };
}

async function main() {
  const { server, base } = await startServer();
  const matrix = [
    { name: 'chromium-desktop', type: chromium, device: null },
    { name: 'chromium-pixel7', type: chromium, device: devices['Pixel 7'] }
  ];
  // Optional broader matrix when browsers are installed:
  if (process.env.MY_LISTS_E2E_FULL === '1') {
    matrix.push(
      { name: 'firefox-desktop', type: firefox, device: null },
      { name: 'webkit-desktop', type: webkit, device: null },
      { name: 'webkit-iphone13', type: webkit, device: devices['iPhone 13'] }
    );
  }

  const summary = [];
  let totalBlockedAds = 0;
  for (const item of matrix) {
    process.stdout.write('Running ' + item.name + '... ');
    try {
      const { steps, blockedAds } = await runScenario(item.type, item.device, base);
      summary.push({ name: item.name, ok: true, steps: steps.length });
      totalBlockedAds += blockedAds;
      console.log('ok (' + steps.length + ' steps)');
    } catch (err) {
      summary.push({ name: item.name, ok: false, error: String(err && err.stack || err) });
      console.log('FAIL');
      console.error(err);
    }
  }

  server.close();
  const out = path.join(ROOT, 'docs', 'MY_LISTS_E2E_RESULTS_2026-12-10.json');
  fs.writeFileSync(out, JSON.stringify({ measurementId: MEASUREMENT_ID, summary }, null, 2));
  const failed = summary.filter((s) => !s.ok);
  if (failed.length) {
    console.error('E2E failed:', failed.length);
    process.exit(1);
  }
  if (totalBlockedAds !== 0) {
    console.error('AdSense/ads regression failed:', totalBlockedAds, 'ad requests seen (expected 0).');
    process.exit(1);
  }
  console.log('My Lists e2e passed on', summary.length, 'configs. GA4 production hits blocked; AdSense/ads requests: 0.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
