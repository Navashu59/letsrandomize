#!/usr/bin/env node
/**
 * Browser checks for 38E surfaces, dismiss memory, sandbox telemetry,
 * GA4 payloads, and the feature switch. Screenshots land in
 * /opt/cursor/artifacts/38e-fix.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { chromium } from 'playwright';
import { onRequest } from '../functions/pro-preview-sandbox/_middleware.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.resolve(__dirname, '../public');
const SHOTS = '/opt/cursor/artifacts/38e-fix';
fs.mkdirSync(SHOTS, { recursive: true });

const SENTINELS = ['NavaSecretPII_Alice', 'nava.secret@example.test', '§SECRET_SYM§', 'secret.user@example.test'];
const results = [];
function record(name, pass, detail) {
  results.push({ name, pass, detail: detail || '' });
  console.log((pass ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
}

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.png')) return 'image/png';
  if (filePath.endsWith('.svg')) return 'image/svg+xml';
  if (filePath.endsWith('.xml')) return 'application/xml';
  if (filePath.endsWith('.json')) return 'application/json';
  if (filePath.endsWith('.txt')) return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

function startStatic() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(PUBLIC, '.' + rel);
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('missing');
      return;
    }
    res.writeHead(200, { 'content-type': contentType(file) });
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, base: 'http://127.0.0.1:' + server.address().port }));
  });
}

const collects = [];
const gtagStatus = { loaded: false, failed: false };
const externalLeaks = [];

const { server, base } = await startStatic();
const browser = await chromium.launch({ headless: true });

async function shot(page, name) {
  const file = path.join(SHOTS, name + '.png');
  await page.screenshot({ path: file });
  return file;
}

async function eventsOf(page) {
  return page.evaluate(() => {
    const layer = window.dataLayer || [];
    const events = [];
    for (let i = 0; i < layer.length; i++) {
      const item = layer[i];
      const list = [];
      for (let j = 0; item && j < item.length; j++) list.push(item[j]);
      if (list[0] === 'event') events.push({ name: list[1], params: list[2] || {} });
    }
    return events;
  });
}

function collectEventNames() {
  return collects.flatMap((hit) => {
    const blob = hit.url + '\n' + hit.post;
    return [...blob.matchAll(/(?:^|[?&\n])en=([^&\n]+)/g)].map((match) => decodeURIComponent(match[1]));
  });
}

async function waitForCollect(page, name, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (collectEventNames().includes(name)) return true;
    await page.waitForTimeout(150);
  }
  return false;
}

function assertNoSentinel(blob, label) {
  const hits = SENTINELS.filter((token) => blob.includes(token));
  record(label, hits.length === 0, hits.join(',') || 'clean');
}

async function installCls(page) {
  await page.addInitScript(() => {
    window.__shifts = [];
    try {
      new PerformanceObserver((list) => {
        list.getEntries().forEach((entry) => {
          if (entry.hadRecentInput) return;
          const nodes = (entry.sources || []).map((source) => {
            const node = source.node;
            if (!node) return '';
            return String(node.id || node.className || node.tagName || '');
          });
          window.__shifts.push({ value: entry.value, nodes: nodes });
        });
      }).observe({ type: 'layout-shift', buffered: true });
    } catch (e) {}
  });
}

async function enableProViaRoute(target) {
  await target.route('**/assets/js/pro-config.js*', (route) => route.fulfill({
    contentType: 'application/javascript; charset=utf-8',
    body: 'window.LR_PRO_CONFIG={enabled:true,phase1Gate:true,surfaces:{nav:true,home:true,tools:true,proPage:true,sandbox:true},dismissDays:14};'
  }));
}

try {
  // Stage 1 shipped config: nav-only Pro link; home/tools/proPage/sandbox stay off
  const shippedCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await shippedCtx.route(/google-analytics\.com|analytics\.google\.com|googletagmanager\.com/, (route) => route.fulfill({ status: 204, body: '' }));
  const shippedPage = await shippedCtx.newPage();
  const shippedErrors = [];
  shippedPage.on('pageerror', (error) => shippedErrors.push('pageerror:' + String(error)));
  shippedPage.on('console', (msg) => {
    if (msg.type() === 'error') shippedErrors.push('console:' + msg.text());
  });
  await shippedPage.addInitScript(() => {
    window.__lrIntervalDelays = [];
    const origSetInterval = window.setInterval;
    window.setInterval = function (...args) {
      window.__lrIntervalDelays.push(Number(args[1]) || 0);
      return origSetInterval.apply(this, args);
    };
  });
  await shippedPage.goto(base + '/', { waitUntil: 'load' });
  await shippedPage.waitForSelector('.nav-pro-desktop', { timeout: 5000 });
  const shippedHome = await shippedPage.evaluate(() => {
    const pill = document.querySelector('.nav-pro-desktop');
    const compact = document.querySelector('.nav-pro-compact');
    const surfaces = (window.LR_PRO_CONFIG && window.LR_PRO_CONFIG.surfaces) || {};
    const pillBox = pill ? pill.getBoundingClientRect() : { width: 0, height: 0 };
    return {
      enabled: !!(window.LR_PRO_CONFIG && window.LR_PRO_CONFIG.enabled),
      nav: surfaces.nav === true,
      homeOff: surfaces.home === false,
      toolsOff: surfaces.tools === false,
      proPageOff: surfaces.proPage === false,
      sandboxOff: surfaces.sandbox === false,
      pill: !!pill,
      compact: !!compact,
      text: pill ? pill.textContent.replace(/\s+/g, ' ').trim() : '',
      href: pill ? pill.getAttribute('href') : '',
      pillVisible: pillBox.width > 0 && pillBox.height > 0,
      compactDisplay: compact ? getComputedStyle(compact).display : '',
      home: !!document.getElementById('lr-pro-home'),
      h1: (document.querySelector('h1') && document.querySelector('h1').textContent) || '',
      configScripts: document.querySelectorAll('script[src*="pro-config.js"]').length,
      previewScripts: document.querySelectorAll('script[src*="pro-preview.js"]').length
    };
  });
  await shippedPage.goto(base + '/tools/random-team-generator/', { waitUntil: 'load' });
  await shippedPage.waitForSelector('.nav-pro-desktop', { timeout: 5000 });
  const shippedTool = await shippedPage.evaluate(() => ({
    hidden: document.getElementById('lr-pro-reco').hidden,
    empty: document.getElementById('lr-pro-reco').innerHTML === '',
    navText: (document.querySelector('.nav-pro-desktop') && document.querySelector('.nav-pro-desktop').textContent.replace(/\s+/g, ' ').trim()) || '',
    configScripts: document.querySelectorAll('script[src*="pro-config.js"]').length,
    previewScripts: document.querySelectorAll('script[src*="pro-preview.js"]').length
  }));
  await shippedPage.goto(base + '/pro/', { waitUntil: 'load' });
  await shippedPage.waitForSelector('.nav-pro-desktop', { timeout: 5000 });
  const shippedPro = await shippedPage.evaluate(() => {
    const ctas = [...document.querySelectorAll('[data-sandbox-cta]')];
    return {
      navText: (document.querySelector('.nav-pro-desktop') && document.querySelector('.nav-pro-desktop').textContent.replace(/\s+/g, ' ').trim()) || '',
      ctasHidden: ctas.length === 4 && ctas.every((el) => el.hasAttribute('hidden') && el.getAttribute('aria-disabled') === 'true'),
      configScripts: document.querySelectorAll('script[src*="pro-config.js"]').length,
      previewScripts: document.querySelectorAll('script[src*="pro-preview.js"]').length
    };
  });
  await shippedPage.goto(base + '/pro-preview-sandbox/', { waitUntil: 'load' });
  const shippedSandbox = await shippedPage.evaluate(() => ({
    src: document.getElementById('proFrame').getAttribute('src'),
    offVisible: document.getElementById('lr-sandbox-off').hidden === false,
    intervals: window.__lrIntervalDelays.length,
    pollIntervals: window.__lrIntervalDelays.filter((d) => d === 4000).length,
    configScripts: document.querySelectorAll('script[src*="pro-config.js"]').length,
    previewScripts: document.querySelectorAll('script[src*="pro-preview.js"]').length
  }));
  const shippedMobile = await shippedCtx.newPage();
  await shippedMobile.setViewportSize({ width: 390, height: 844 });
  await shippedMobile.goto(base + '/', { waitUntil: 'load' });
  await shippedMobile.waitForSelector('.nav-pro-compact', { timeout: 5000 });
  const shippedMobileNav = await shippedMobile.evaluate(() => {
    const compact = document.querySelector('.nav-pro-compact');
    const desktopPill = document.querySelector('.nav-pro-desktop');
    const box = compact.getBoundingClientRect();
    return {
      text: compact.textContent.replace(/\s+/g, ' ').trim(),
      href: compact.getAttribute('href'),
      visible: box.width > 0,
      desktopHidden: getComputedStyle(desktopPill).display === 'none',
      home: !!document.getElementById('lr-pro-home')
    };
  });
  await shippedMobile.locator('.mobile-menu-btn').click();
  await shippedMobile.waitForSelector('.site-nav.active .nav-pro-drawer');
  const shippedDrawer = await shippedMobile.locator('.nav-pro-drawer').evaluate((el) => ({
    text: el.textContent.replace(/\s+/g, ' ').trim(),
    href: el.getAttribute('href')
  }));
  record(
    'shipped config shows desktop and mobile Pro nav only, hides home/tools/proPage/sandbox, dedupes scripts, and stops sandbox polling with zero errors',
    shippedHome.enabled === true &&
      shippedHome.nav && shippedHome.homeOff && shippedHome.toolsOff && shippedHome.proPageOff && shippedHome.sandboxOff &&
      shippedHome.pill && shippedHome.compact &&
      shippedHome.text === 'Try Pro Free' && shippedHome.href === '/pro/?entry=nav' &&
      shippedHome.pillVisible && shippedHome.compactDisplay === 'none' &&
      !shippedHome.home &&
      shippedHome.h1.includes('Randomize') &&
      shippedHome.configScripts === 1 && shippedHome.previewScripts === 1 &&
      shippedTool.hidden && shippedTool.empty && shippedTool.navText === 'Try Pro Free' &&
      shippedTool.configScripts === 1 && shippedTool.previewScripts === 1 &&
      shippedPro.navText === 'Try Pro Free' && shippedPro.ctasHidden &&
      shippedPro.configScripts === 1 && shippedPro.previewScripts === 1 &&
      !shippedSandbox.src && shippedSandbox.offVisible && shippedSandbox.pollIntervals === 0 && shippedSandbox.intervals === 0 &&
      shippedSandbox.configScripts === 1 && shippedSandbox.previewScripts === 1 &&
      shippedMobileNav.text === 'Try Pro' && shippedMobileNav.href === '/pro/?entry=nav' &&
      shippedMobileNav.visible && shippedMobileNav.desktopHidden && !shippedMobileNav.home &&
      shippedDrawer.text.includes('Try Pro Free') && shippedDrawer.text.includes('7-day free trial · Cloud lists & live stage') && !/Preview|●/.test(shippedDrawer.text) && shippedDrawer.href === '/pro/?entry=nav' &&
      shippedErrors.length === 0,
    JSON.stringify({ shippedHome, shippedTool, shippedPro, shippedSandbox, shippedMobileNav, shippedDrawer, errors: shippedErrors })
  );
  await shippedCtx.close();

  // Returning visitor: old immutable app.js/pro-preview.js stay cached, but
  // updated HTML must request app.js?v=20261226 and render the new Pro pill.
  const cacheCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await cacheCtx.route(/google-analytics\.com|analytics\.google\.com|googletagmanager\.com/, (route) => route.fulfill({ status: 204, body: '' }));
  const oldAppJs = execSync('git show origin/main:public/assets/js/app.js', { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' });
  const oldPreviewJs = execSync('git show origin/main:public/assets/js/pro-preview.js', { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' });
  const staleCacheHeaders = { 'cache-control': 'public, max-age=31536000, immutable' };
  for (const staleVersion of ['20261221', '20261225']) {
    await cacheCtx.route('**/assets/js/app.js?v=' + staleVersion, (route) => route.fulfill({
      contentType: 'application/javascript; charset=utf-8',
      headers: staleCacheHeaders,
      body: oldAppJs
    }));
    await cacheCtx.route('**/assets/js/pro-preview.js?v=' + staleVersion, (route) => route.fulfill({
      contentType: 'application/javascript; charset=utf-8',
      headers: staleCacheHeaders,
      body: oldPreviewJs
    }));
  }
  const cachePage = await cacheCtx.newPage();
  const cacheErrors = [];
  const cacheRequested = [];
  cachePage.on('pageerror', (error) => cacheErrors.push('pageerror:' + String(error)));
  cachePage.on('console', (msg) => {
    if (msg.type() === 'error') cacheErrors.push('console:' + msg.text());
  });
  cachePage.on('request', (request) => {
    const url = request.url();
    if (url.includes('/assets/js/app.js') || url.includes('/assets/js/pro-preview.js')) cacheRequested.push(url);
  });
  await cachePage.goto(base + '/tools/coin-flip-simulator/', { waitUntil: 'load' });
  await cachePage.waitForSelector('.nav-pro-desktop', { timeout: 5000 });
  const cacheDesktop = await cachePage.evaluate(() => {
    const pill = document.querySelector('.nav-pro-desktop');
    const compact = document.querySelector('.nav-pro-compact');
    const htmlApp = [...document.querySelectorAll('script[src*="app.js"]')].map((el) => el.getAttribute('src'));
    return {
      text: pill ? pill.textContent.replace(/\s+/g, ' ').trim() : '',
      href: pill ? pill.getAttribute('href') : '',
      compactText: compact ? compact.textContent.replace(/\s+/g, ' ').trim() : '',
      htmlApp,
      previewScripts: [...document.querySelectorAll('script[src*="pro-preview.js"]')].map((el) => el.getAttribute('src'))
    };
  });
  await cachePage.setViewportSize({ width: 390, height: 844 });
  await cachePage.reload({ waitUntil: 'load' });
  await cachePage.waitForSelector('.nav-pro-compact', { timeout: 5000 });
  const cacheMobile = await cachePage.evaluate(() => {
    const compact = document.querySelector('.nav-pro-compact');
    const box = compact.getBoundingClientRect();
    return {
      text: compact.textContent.replace(/\s+/g, ' ').trim(),
      href: compact.getAttribute('href'),
      visible: box.width > 0 && box.height > 0
    };
  });
  const requestedNewApp = cacheRequested.some((url) => url.includes('app.js?v=20261226'));
  const requestedNewPreview = cacheRequested.some((url) => url.includes('pro-preview.js?v=20261226'));
  const requestedStaleApp = cacheRequested.some((url) => url.includes('app.js?v=20261221') || url.includes('app.js?v=20261225'));
  const requestedStalePreview = cacheRequested.some((url) => url.includes('pro-preview.js?v=20261221') || url.includes('pro-preview.js?v=20261225'));
  record(
    'returning visitor on app.js-only page bypasses stale immutable caches and renders the new Pro pill',
    requestedNewApp && requestedNewPreview && !requestedStaleApp && !requestedStalePreview &&
      cacheDesktop.htmlApp.length === 1 && cacheDesktop.htmlApp[0] === '/assets/js/app.js?v=20261226' &&
      cacheDesktop.text === 'Try Pro Free' && cacheDesktop.href === '/pro/?entry=nav' &&
      cacheDesktop.compactText === 'Try Pro' &&
      cacheMobile.text === 'Try Pro' && cacheMobile.href === '/pro/?entry=nav' && cacheMobile.visible &&
      cacheErrors.length === 0,
    JSON.stringify({ cacheDesktop, cacheMobile, cacheRequested, cacheErrors })
  );
  await cacheCtx.close();

  const context = await browser.newContext();
  await enableProViaRoute(context);
  await context.route(/google-analytics\.com|analytics\.google\.com|googletagmanager\.com\/g\/collect/, async (route) => {
    const url = route.request().url();
    if (/\/g\/collect|\/collect/.test(url)) {
      collects.push({ url, post: route.request().postData() || '' });
      await route.fulfill({ status: 204, body: '' });
      return;
    }
    try {
      const response = await route.fetch();
      gtagStatus.loaded = response.status() >= 200 && response.status() < 400;
      await route.fulfill({ response });
    } catch (error) {
      gtagStatus.failed = true;
      await route.abort();
    }
  });
  context.on('response', (response) => {
    if (response.url().includes('gtag/js') && response.ok()) gtagStatus.loaded = true;
  });
  context.on('requestfailed', (request) => {
    if (request.url().includes('gtag/js')) gtagStatus.failed = true;
  });
  context.on('request', (request) => {
    const url = request.url();
    const post = request.postData() || '';
    for (const token of SENTINELS) {
      if (url.includes(token) || post.includes(token)) externalLeaks.push(token + ' ' + url.slice(0, 180));
    }
  });

  const desktop = await context.newPage();
  await desktop.setViewportSize({ width: 1440, height: 900 });
  await installCls(desktop);
  const pageErrors = [];
  desktop.on('pageerror', (error) => pageErrors.push(String(error)));

  await desktop.goto(base + '/', { waitUntil: 'load' });
  await desktop.waitForSelector('.nav-pro-desktop', { timeout: 5000 });
  await desktop.locator('.nav-pro-desktop').evaluate((el) => {
    el.addEventListener('click', (event) => event.preventDefault(), true);
  });
  await desktop.locator('.nav-pro-desktop').click();
  await waitForCollect(desktop, 'pro_entry_click');
  const nav = await desktop.evaluate(() => {
    const pill = document.querySelector('.nav-pro-desktop');
    const compact = document.querySelector('.nav-pro-compact');
    const home = document.getElementById('lr-pro-home');
    const why = [...document.querySelectorAll('h2')].find((node) => node.textContent.includes('Why LetsRandomize'));
    const pillBox = pill.getBoundingClientRect();
    const compactStyle = compact ? getComputedStyle(compact).display : '';
    return {
      href: pill ? pill.getAttribute('href') : '',
      text: pill ? pill.textContent.replace(/\s+/g, ' ').trim() : '',
      compactDisplay: compactStyle,
      homeBeforeWhy: !!(home && why && (home.compareDocumentPosition(why) & Node.DOCUMENT_POSITION_FOLLOWING)),
      price: home ? home.textContent.includes('$7.35') : false,
      pillVisible: pillBox.width > 0 && pillBox.height > 0
    };
  });
  record('desktop nav Pro link links to /pro/', nav.href === '/pro/?entry=nav' && nav.text === 'Try Pro Free' && nav.pillVisible && nav.compactDisplay === 'none', JSON.stringify(nav));
  record('homepage showcase sits above Why LetsRandomize and shows $7.35', nav.homeBeforeWhy && nav.price, '');
  await shot(desktop, 'desktop-home-nav');
  await desktop.locator('#lr-pro-home').scrollIntoViewIfNeeded();
  await shot(desktop, 'desktop-home-showcase');
  await desktop.waitForTimeout(1200);
  const shifts = await desktop.evaluate(() => window.__shifts || []);
  const proShift = shifts.filter((entry) => entry.nodes.some((node) => /nav-pro|lr-pro|header-end/.test(String(node))));
  const proCls = proShift.reduce((sum, entry) => sum + entry.value, 0);
  record('homepage Pro surfaces do not shift layout', proCls < 0.01, 'proCls=' + proCls.toFixed(4) + ' shifts=' + JSON.stringify(shifts).slice(0, 400));

  const tools = [
    { slug: 'list-randomizer', input: '#list-input', button: '#generate-btn', value: 'Maya\nEthan\nSofia\nNoah' },
    { slug: 'random-team-generator', input: '#players-input', button: '#generate-btn', value: 'Maya\nEthan\nSofia\nNoah\nAva\nLiam' },
    { slug: 'spin-the-wheel', input: '#wheel-entries', button: '#spin-btn', value: 'Maya\nEthan\nSofia\nNoah' },
    { slug: 'random-number-generator', input: '', button: '#generate-btn', value: '' }
  ];
  for (const tool of tools) {
    await desktop.goto(base + '/tools/' + tool.slug + '/', { waitUntil: 'load' });
    const card = desktop.locator('#lr-pro-reco');
    await card.waitFor({ state: 'visible', timeout: 5000 });
    const copy = await card.innerText();
    const button = desktop.locator(tool.button);
    await button.scrollIntoViewIfNeeded();
    const blocked = await button.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const x = Math.min(window.innerWidth - 2, Math.max(1, box.left + box.width / 2));
      const y = Math.min(window.innerHeight - 2, Math.max(70, box.top + Math.min(box.height / 2, 20)));
      const top = document.elementFromPoint(x, y);
      return !(top === el || (top && el.contains(top)));
    });
    if (tool.input) await desktop.locator(tool.input).fill(tool.value);
    await button.click();
    await desktop.waitForFunction(() => {
      const nodes = ['result-display', 'winner-display'].map((id) => document.getElementById(id)).filter(Boolean);
      return nodes.some((node) => node.style.display !== 'none' && (node.textContent || '').trim().length > 0);
    }, null, { timeout: 15000 });
    await card.scrollIntoViewIfNeeded();
    await shot(desktop, 'desktop-tool-' + tool.slug);
    record(tool.slug + ' card is visible and does not block the free action', !blocked && copy.includes('Explore Pro Preview') && !/My Lists/.test(copy), 'blocked=' + blocked);
  }

  await desktop.goto(base + '/tools/list-randomizer/', { waitUntil: 'load' });
  await desktop.locator('.lr-pro-reco-dismiss').click();
  const keys = await desktop.evaluate(() => ({
    map: localStorage.getItem('lr_pro_reco_dismissed_v1'),
    single: localStorage.getItem('lr_pro_promo_dismissed_list-randomizer')
  }));
  const dismissSent = await waitForCollect(desktop, 'pro_reco_dismissed');
  record('dismiss collect is flushed before reload', dismissSent, dismissSent ? 'seen' : collectEventNames().join(','));
  await desktop.reload({ waitUntil: 'load' });
  const hiddenNow = await desktop.locator('#lr-pro-reco').isHidden();
  await desktop.evaluate(() => {
    const old = Date.now() - 15 * 24 * 60 * 60 * 1000;
    localStorage.setItem('lr_pro_reco_dismissed_v1', JSON.stringify({ 'list-randomizer': old }));
    localStorage.setItem('lr_pro_promo_dismissed_list-randomizer', String(old));
  });
  await desktop.reload({ waitUntil: 'load' });
  const back = await desktop.locator('#lr-pro-reco').isVisible();
  record('tool card dismisses for 14 days and returns after that window', !!keys.map && !!keys.single && hiddenNow && back, 'hiddenNow=' + hiddenNow + ' back=' + back);

  await desktop.goto(base + '/pro/?entry=home', { waitUntil: 'domcontentloaded' });
  await desktop.waitForSelector('[data-sandbox-cta="hero"]');
  const proInfo = await desktop.evaluate(() => {
    const ctas = [...document.querySelectorAll('[data-sandbox-cta]')].map((node) => node.getAttribute('href'));
    const note = document.getElementById('lp-phase-note').textContent;
    return {
      canonical: document.querySelector('link[rel="canonical"]').href,
      robots: document.querySelector('meta[name="robots"]').content,
      price: document.getElementById('pricing').textContent.includes('$7.35'),
      ctas,
      note,
      h1: document.querySelector('h1').textContent
    };
  });
  record(
    '/pro/ canonical, price, and sandbox CTAs',
    proInfo.canonical === 'https://letsrandomize.org/pro/' && proInfo.robots.includes('index') && proInfo.price && proInfo.ctas.every((href) => href === '/pro-preview-sandbox/') && proInfo.note.includes('invite code'),
    JSON.stringify({ canonical: proInfo.canonical, ctas: proInfo.ctas.length })
  );
  await shot(desktop, 'desktop-pro-hero');
  await desktop.locator('#pricing').scrollIntoViewIfNeeded();
  await desktop.waitForTimeout(1700);
  await shot(desktop, 'desktop-pro-pricing');

  const heroCta = desktop.locator('.lp-hero [data-sandbox-cta="hero"]');
  await heroCta.evaluate((el) => {
    el.addEventListener('click', (event) => event.preventDefault(), true);
  });
  await heroCta.click();
  const emailFields = await desktop.locator('#lp-optional-form input[type="email"], #lp-email').count();
  await desktop.locator('#optional-notify').scrollIntoViewIfNeeded();
  await shot(desktop, 'desktop-pro-anonymous');
  await desktop.locator('#lp-demand-count').click();
  const formState = await desktop.evaluate(() => ({
    success: document.getElementById('lp-form-success').innerText,
    note: document.getElementById('lp-demand-note').innerText,
    stored: JSON.stringify(localStorage) + JSON.stringify(sessionStorage),
    emailInputs: document.querySelectorAll('input[type="email"]').length
  }));
  record(
    'pro page has no email field and the demand button is anonymous',
    emailFields === 0 && formState.emailInputs === 0 && formState.note.includes('not an email subscription') && formState.note.includes('No email address is collected or saved') && formState.success.includes('not an email subscription') && formState.success.includes('No email address was collected or saved') && !formState.stored.includes('@'),
    formState.success.slice(0, 160)
  );

  const proEvents = await eventsOf(desktop);
  const names = proEvents.map((event) => event.name);
  record('pro page fires view, pricing, CTA, and notify events', ['pro_page_view', 'pro_pricing_viewed', 'pro_sandbox_cta_click', 'pro_optional_notify_clicked'].every((name) => names.includes(name)), names.join(','));
  const notify = proEvents.find((event) => event.name === 'pro_optional_notify_clicked');
  record('notify event is an anonymous demand count', notify && notify.params.location === 'pro_page' && notify.params.signal_type === 'anonymous_demand_count_only' && !JSON.stringify(notify.params).includes('@'), JSON.stringify(notify && notify.params));
  const notifySent = await waitForCollect(desktop, 'pro_optional_notify_clicked');
  record('notify collect is flushed before the next navigation', notifySent, notifySent ? 'seen' : collectEventNames().join(','));

  await desktop.goto(base + '/pro/?utm_campaign=pro_38e_recruited', { waitUntil: 'load' });
  const recruited = await desktop.evaluate(() => window.LRProPreview.cohort());
  await desktop.goto(base + '/pro/?lr_qa=1&utm_campaign=pro_38e_recruited', { waitUntil: 'load' });
  const qa = await desktop.evaluate(() => window.LRProPreview.cohort());
  record('cohort separates recruited from internal_qa', recruited === 'recruited' && qa === 'internal_qa', recruited + ' / ' + qa);

  const organicPage = await context.newPage();
  await organicPage.setViewportSize({ width: 1440, height: 900 });
  await organicPage.goto(base + '/', { waitUntil: 'load' });
  await organicPage.waitForTimeout(1200);
  const organic = await organicPage.evaluate(() => window.LRProPreview.cohort());
  record('default cohort is organic', organic === 'organic', organic);
  await organicPage.close();

  await desktop.addInitScript(() => {
    const seed = {
      lr_lists_v1: JSON.stringify({ schema: 'lr.lists', version: 1, lists: [{ id: 'free-1', name: 'Free Roster', items: ['Alpha', 'Beta'] }] }),
      lr_lists_v1_backup: '{"schema":"lr.lists","version":1}',
      lr_first_seen_at: '2026-10-01T00:00:00.000Z',
      'lr_history__tools_list-randomizer_': '["Alpha"]',
      chimp_history: '[{"score":9}]',
      cps_history: '[{"cps":7.2}]',
      rt_results: '[215]'
    };
    Object.keys(seed).forEach((key) => localStorage.setItem(key, seed[key]));
  });
  await desktop.goto(base + '/pro-preview-sandbox/', { waitUntil: 'load' });
  await desktop.waitForSelector('#proFrame');
  const frame = desktop.frameLocator('#proFrame');
  await frame.locator('body').waitFor({ timeout: 15000 });
  const notice = await desktop.locator('.lr-sandbox-bar').innerText();
  record('sandbox notice says data stays in this browser', notice.includes('Data stays in this browser only; cloud sync is not available yet'), notice.slice(0, 140));
  await shot(desktop, 'desktop-sandbox');

  const engine = desktop.frames().find((item) => item.url().includes('/pro-preview-sandbox/app/'));
  const storageBefore = await desktop.evaluate(() => {
    const dump = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      dump[key] = localStorage.getItem(key);
    }
    return dump;
  });
  const op = await engine.evaluate(() => {
    const E = window.LRProEngine;
    const listId = E.createSharedList('PII Roster Test', ['NavaSecretPII_Alice', 'nava.secret@example.test', '§SECRET_SYM§', 'Bob', 'Carol']);
    const list = E.getState().sharedLists.find((item) => item.id === listId);
    E.updateListItem(listId, list.items[0].entryId, { globalAway: true });
    const numberTool = E.addToolInstance('random-number-generator');
    E.runTool(numberTool.id);
    E.runTool(numberTool.id);
    E.runTool(numberTool.id);
    E.saveAsNewPreset(numberTool.id, 'Daily Range');
    const pass = E.addToolInstance('random-password-generator');
    const pw = (E.runTool(pass.id) || {}).result || {};
    E.removeToolInstance(pass.id);
    return { listId, password: pw.password || '', engine: typeof E.createSharedList === 'function' };
  });
  await desktop.evaluate(() => window.LRProSandbox.poll());
  const telemetry = await desktop.evaluate(() => window.__readWhitelistedTelemetry());
  const telemetryJson = JSON.stringify(telemetry);
  record('sandbox loads the 38C engine', op.engine && telemetry.has_state === true, telemetryJson);
  assertNoSentinel(telemetryJson, 'whitelist telemetry contains no list text or email');
  const storage = await desktop.evaluate(() => {
    const dump = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      dump[key] = localStorage.getItem(key);
    }
    return dump;
  });
  const allowedChange = new Set(['lrpro38c.v1', 'lr_pro_telemetry_meta_v1']);
  const changed = Object.keys({ ...storageBefore, ...storage }).filter((key) => storageBefore[key] !== storage[key] && !allowedChange.has(key));
  const freeIntact = storage.lr_lists_v1 && storage.lr_lists_v1.includes('Free Roster') && storage.chimp_history === '[{"score":9}]' && storage.lr_first_seen_at === '2026-10-01T00:00:00.000Z';
  const passwordStored = op.password && Object.values(storage).some((value) => value && value.includes(op.password));
  record('free-tool storage stays intact beside lrpro38c.v1', freeIntact && changed.length === 0, 'changed=' + changed.join(','));
  record('generated password is not written to storage', !passwordStored && op.password.length >= 8, 'pwLen=' + op.password.length);
  const sandboxEvents = await eventsOf(desktop);
  const sandboxNames = sandboxEvents.map((event) => event.name);
  record('sandbox emits entered and a depth event', sandboxNames.includes('pro_sandbox_entered') && sandboxNames.includes('pro_usage_depth'), sandboxNames.join(','));
  assertNoSentinel(JSON.stringify(sandboxEvents), 'sandbox dataLayer contains no PII');

  await desktop.locator('#lr-sandbox-feedback').click();
  await desktop.locator('#lr-use').selectOption('list_fair_rounds');
  await desktop.locator('#lr-rating').selectOption('4');
  await desktop.locator('#lr-wtp').selectOption('maybe');
  await desktop.locator('#lr-sandbox-form button[type="submit"]').click();
  await desktop.waitForTimeout(300);
  const feedbackEvents = await eventsOf(desktop);
  const feedback = feedbackEvents.find((event) => event.name === 'pro_feedback_submitted');
  record(
    'feedback event uses closed choices only',
    feedback && feedback.params.primary_use_case === 'list_fair_rounds' && feedback.params.value_rating === 4 && feedback.params.wtp_735 === 'maybe' && !JSON.stringify(feedback.params).includes('NavaSecret'),
    JSON.stringify(feedback && feedback.params)
  );
  await desktop.evaluate(() => {
    const meta = JSON.parse(localStorage.getItem('lr_pro_telemetry_meta_v1') || '{}');
    const earlier = new Date(Date.now() - 8 * 86400000);
    const pad = (value) => String(value).padStart(2, '0');
    const stamp = earlier.getFullYear() + '-' + pad(earlier.getMonth() + 1) + '-' + pad(earlier.getDate());
    meta.valid_action_dates = [stamp];
    meta.last_return_day = '';
    localStorage.setItem('lr_pro_telemetry_meta_v1', JSON.stringify(meta));
  });
  await engine.evaluate(() => {
    const E = window.LRProEngine;
    const state = E.getState();
    const tool = state.workspaces.flatMap((ws) => ws.toolInstances || []).find((item) => item.toolTypeId === 'random-number-generator');
    E.runTool(tool.id);
  });
  await desktop.evaluate(() => window.LRProSandbox.poll());
  const returnEvent = (await eventsOf(desktop)).find((event) => event.name === 'pro_returning_day_active');
  const taskEvent = (await eventsOf(desktop)).find((event) => event.name === 'pro_task_completed');
  record('return-day event requires a new action and stays inferred', !!returnEvent && returnEvent.params.days_since_first >= 7 && returnEvent.params.is_inferred === true && returnEvent.params.evidence_type === 'session_delta_proxy' && returnEvent.params.session_new_actions >= 1 && !JSON.stringify(returnEvent.params).includes('NavaSecret'), JSON.stringify(returnEvent && returnEvent.params));
  record('task completion is an inferred session delta', !!taskEvent && taskEvent.params.is_inferred === true && taskEvent.params.classification_method === 'inferred_proxy' && taskEvent.params.session_new_actions >= 3, JSON.stringify(taskEvent && taskEvent.params));
  await waitForCollect(desktop, 'pro_task_completed');
  await waitForCollect(desktop, 'pro_returning_day_active');
  await desktop.waitForTimeout(1000);
  await shot(desktop, 'desktop-sandbox-feedback');

  const mobile = await context.newPage();
  await mobile.setViewportSize({ width: 390, height: 844 });
  await mobile.goto(base + '/', { waitUntil: 'load' });
  await mobile.waitForSelector('.nav-pro-compact');
  const mobileNav = await mobile.evaluate(() => {
    const compact = document.querySelector('.nav-pro-compact');
    const desktopPill = document.querySelector('.nav-pro-desktop');
    const box = compact.getBoundingClientRect();
    return {
      text: compact.textContent.replace(/\s+/g, ' ').trim(),
      href: compact.getAttribute('href'),
      visible: box.width > 0,
      desktopHidden: getComputedStyle(desktopPill).display === 'none'
    };
  });
  record('mobile compact Pro link is visible', mobileNav.text === 'Try Pro' && mobileNav.href === '/pro/?entry=nav' && mobileNav.visible && mobileNav.desktopHidden, JSON.stringify(mobileNav));
  await shot(mobile, 'mobile-home-nav');
  await mobile.locator('.mobile-menu-btn').click();
  await mobile.waitForSelector('.site-nav.active .nav-pro-drawer');
  await shot(mobile, 'mobile-nav-drawer');
  const drawer = await mobile.locator('.nav-pro-drawer').innerText();
  record('mobile drawer includes the Pro entry', drawer.includes('Try Pro Free') && drawer.includes('7-day free trial · Cloud lists & live stage') && !/Preview|●/.test(drawer), drawer.replace(/\s+/g, ' '));
  await mobile.locator('#lr-pro-home').scrollIntoViewIfNeeded();
  await shot(mobile, 'mobile-home-showcase');
  await mobile.evaluate(() => localStorage.removeItem('lr_history__tools_list-randomizer_'));
  await mobile.goto(base + '/tools/list-randomizer/', { waitUntil: 'load' });
  await mobile.locator('#lr-pro-reco').scrollIntoViewIfNeeded();
  await shot(mobile, 'mobile-tool-list-randomizer');
  await mobile.goto(base + '/pro/', { waitUntil: 'load' });
  await shot(mobile, 'mobile-pro-hero');
  await mobile.locator('#optional-notify').scrollIntoViewIfNeeded();
  await shot(mobile, 'mobile-pro-anonymous');
  record('mobile pro page has no email input', await mobile.locator('input[type="email"]').count() === 0, '');
  await mobile.goto(base + '/pro-preview-sandbox/', { waitUntil: 'load' });
  await mobile.frameLocator('#proFrame').locator('body').waitFor({ timeout: 15000 });
  await shot(mobile, 'mobile-sandbox');
  const mobileErrors = [];
  mobile.on('pageerror', (error) => mobileErrors.push(String(error)));
  record('mobile sandbox frame loaded without a page error on the shell', mobileErrors.length === 0, mobileErrors.join(' | '));

  const off = await context.newPage();
  await off.setViewportSize({ width: 1440, height: 900 });
  await off.route('**/pro-config.js*', (route) => route.fulfill({
    contentType: 'application/javascript',
    body: 'window.LR_PRO_CONFIG={enabled:false,phase1Gate:true,surfaces:{nav:false,home:false,tools:false,proPage:false,sandbox:false},dismissDays:14};'
  }));
  await off.goto(base + '/', { waitUntil: 'load' });
  const offHome = await off.evaluate(() => ({
    pill: document.querySelector('.nav-pro-desktop'),
    home: document.getElementById('lr-pro-home'),
    h1: document.querySelector('h1') && document.querySelector('h1').textContent
  }));
  await off.goto(base + '/tools/list-randomizer/', { waitUntil: 'load' });
  await off.locator('#list-input').fill('One\nTwo\nThree');
  await off.locator('#generate-btn').click();
  await off.waitForFunction(() => {
    const node = document.getElementById('result-display');
    return node && node.style.display !== 'none';
  });
  const offTool = await off.evaluate(() => document.getElementById('lr-pro-reco').hidden && document.getElementById('lr-pro-reco').innerHTML === '');
  await off.goto(base + '/pro-preview-sandbox/', { waitUntil: 'load' });
  const offSandbox = await off.evaluate(() => ({
    src: document.getElementById('proFrame').getAttribute('src'),
    off: document.getElementById('lr-sandbox-off').hidden === false
  }));
  record('feature switch hides Pro surfaces and leaves list randomizer working', !offHome.pill && !offHome.home && offHome.h1.includes('Randomize') && offTool && !offSandbox.src && offSandbox.off, JSON.stringify({ offSandbox, h1: offHome.h1 }));
  await shot(off, 'desktop-switch-off-sandbox');

  const toolDirs = fs.readdirSync(path.join(PUBLIC, 'tools')).filter((name) => fs.existsSync(path.join(PUBLIC, 'tools', name, 'index.html')));
  const sweep = await context.newPage();
  await sweep.setViewportSize({ width: 1440, height: 900 });
  const sweepErrors = [];
  for (const name of toolDirs) {
    const errors = [];
    const onError = (error) => errors.push(String(error));
    sweep.on('pageerror', onError);
    const response = await sweep.goto(base + '/tools/' + name + '/', { waitUntil: 'load', timeout: 20000 });
    sweep.off('pageerror', onError);
    if (!response || response.status() !== 200 || errors.length) sweepErrors.push(name + ':' + (response && response.status()) + ':' + errors.join(' | '));
  }
  record('all ' + toolDirs.length + ' free tool pages load', toolDirs.length === 36 && sweepErrors.length === 0, sweepErrors.join(' ; ') || toolDirs.length + ' pages');

  await desktop.waitForTimeout(1500);
  const collectBlob = collects.map((hit) => hit.url + '\n' + hit.post).join('\n');
  assertNoSentinel(collectBlob, 'GA collect payloads contain no PII');
  const collectEvents = collectEventNames();
  const wanted = ['pro_entry_impression', 'pro_entry_click', 'pro_reco_dismissed', 'pro_page_view', 'pro_pricing_viewed', 'pro_sandbox_cta_click', 'pro_sandbox_entered', 'pro_usage_depth', 'pro_feature_used', 'pro_task_completed', 'pro_returning_day_active', 'pro_feedback_submitted', 'pro_optional_notify_clicked'];
  if (gtagStatus.loaded) {
    record('gtag.js loaded and collect requests include Pro events', wanted.every((name) => collectEvents.includes(name)), 'events=' + [...new Set(collectEvents)].join(','));
  } else {
    record('gtag.js collect transport', false, 'gtag.js did not load in this environment; dataLayer checks above still ran. failed=' + gtagStatus.failed);
  }
  record('no sentinel left the browser', externalLeaks.length === 0, externalLeaks.slice(0, 3).join(' | '));
  record('desktop page errors', pageErrors.length === 0, pageErrors.join(' | '));

  await context.close();

  function historicalState() {
    return {
      version: 3,
      activeWorkspaceId: 'ws-prior',
      sharedLists: [{
        id: 'list-prior',
        name: 'Prior roster',
        createdInWorkspaceId: 'ws-prior',
        items: ['One', 'Two', 'Three', 'Four'].map((label, index) => ({
          entryId: 'ent-' + (index + 1),
          label,
          globalAway: false,
          weight: 1
        }))
      }],
      toolPresets: [],
      workspaces: [{
        id: 'ws-prior',
        name: 'Prior class',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        lastMode: 'dashboard',
        focusToolInstanceId: 'tool-prior',
        soundEnabled: false,
        toolInstances: [{
          id: 'tool-prior',
          toolTypeId: 'random-number-generator',
          title: 'Numbers',
          size: 'M',
          order: 0,
          presetId: null,
          sources: [],
          localSkippedEntryIds: [],
          config: { min: 1, max: 50, count: 1, noRepeat: false },
          runStatesByScope: {},
          lastResult: null
        }],
        history: [1, 2, 3].map((n) => ({
          id: 'hist-prior-' + n,
          at: '2026-12-01T00:00:0' + n + '.000Z',
          workspaceId: 'ws-prior',
          toolInstanceId: 'tool-prior',
          toolTypeId: 'random-number-generator',
          title: 'Numbers',
          summary: 'prior-run',
          payload: {}
        }))
      }]
    };
  }

  function classifiedReal(events) {
    return events.some((event) => event.name === 'pro_task_completed' || (event.name === 'pro_usage_depth' && event.params.usage_depth === 'real_task') || event.name === 'pro_returning_day_active');
  }

  async function openSeededSandbox(seed, meta) {
    const isolated = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await enableProViaRoute(isolated);
    const page = await isolated.newPage();
    await page.addInitScript(({ state, metaState, dwell }) => {
      localStorage.setItem('lrpro38c.v1', JSON.stringify(state));
      if (metaState) localStorage.setItem('lr_pro_telemetry_meta_v1', JSON.stringify(metaState));
      sessionStorage.setItem('lr_pro_sandbox_started_at', String(Date.now() - dwell));
    }, { state: seed, metaState: meta || null, dwell: 120000 });
    await page.goto(base + '/pro-preview-sandbox/', { waitUntil: 'load' });
    await page.frameLocator('#proFrame').locator('body').waitFor({ timeout: 15000 });
    const frame = page.frames().find((item) => item.url().includes('/pro-preview-sandbox/app/'));
    await page.evaluate(() => window.LRProSandbox.poll());
    return { isolated, page, frame };
  }

  const dwellCase = await openSeededSandbox(historicalState(), null);
  try {
    await dwellCase.page.evaluate(() => {
      sessionStorage.setItem('lr_pro_sandbox_started_at', String(Date.now() - 120000));
      document.dispatchEvent(new Event('visibilitychange'));
      return window.LRProSandbox.poll();
    });
    const dwellEvents = await eventsOf(dwellCase.page);
    record(
      'counterexample: historical history plus 90s dwell does not classify a real task',
      !classifiedReal(dwellEvents) && !JSON.stringify(dwellEvents).includes('prior-run') && !JSON.stringify(dwellEvents).includes('One'),
      dwellEvents.map((event) => event.name).join(',')
    );
  } finally {
    await dwellCase.isolated.close();
  }

  const refreshCase = await openSeededSandbox(historicalState(), null);
  try {
    await refreshCase.frame.evaluate(() => {
      const engine = window.LRProEngine;
      engine.runTool('tool-prior');
      engine.runTool('tool-prior');
      engine.runTool('tool-prior');
    });
    await refreshCase.page.evaluate(() => window.LRProSandbox.poll());
    const beforeReload = await eventsOf(refreshCase.page);
    record('counterexample setup: three new runs can complete an inferred task', beforeReload.some((event) => event.name === 'pro_task_completed'), beforeReload.map((event) => event.name).join(','));
    await refreshCase.page.reload({ waitUntil: 'load' });
    await refreshCase.page.frames().find((item) => item.url().includes('/pro-preview-sandbox/app/')).locator('body').waitFor({ timeout: 15000 });
    await refreshCase.page.evaluate(() => window.LRProSandbox.poll());
    const afterReload = await eventsOf(refreshCase.page);
    record(
      'counterexample: refresh after prior activity does not fire pro_task_completed',
      !afterReload.some((event) => event.name === 'pro_task_completed') && !afterReload.some((event) => event.name === 'pro_usage_depth' && event.params.usage_depth === 'real_task'),
      afterReload.map((event) => event.name).join(',')
    );
  } finally {
    await refreshCase.isolated.close();
  }

  const browseCase = await openSeededSandbox(historicalState(), null);
  try {
    await browseCase.page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('storage'));
      return window.LRProSandbox.poll();
    });
    const browseEvents = await eventsOf(browseCase.page);
    record(
      'counterexample: viewing an existing workspace does not fire pro_task_completed',
      !browseEvents.some((event) => event.name === 'pro_task_completed') && !browseEvents.some((event) => event.name === 'pro_usage_depth' && event.params.usage_depth === 'real_task'),
      browseEvents.map((event) => event.name).join(',')
    );
  } finally {
    await browseCase.isolated.close();
  }

  const returnCase = await openSeededSandbox(historicalState(), {
    valid_action_dates: ['2026-12-01'],
    milestones: {},
    last_return_day: ''
  });
  try {
    const opened = await eventsOf(returnCase.page);
    record(
      'counterexample: a later-day reopen with no new action does not fire pro_returning_day_active',
      !opened.some((event) => event.name === 'pro_returning_day_active') && !opened.some((event) => event.name === 'pro_task_completed'),
      opened.map((event) => event.name).join(',')
    );
    await returnCase.frame.evaluate(() => window.LRProEngine.runTool('tool-prior'));
    await returnCase.page.evaluate(() => window.LRProSandbox.poll());
    const acted = await eventsOf(returnCase.page);
    const active = acted.find((event) => event.name === 'pro_returning_day_active');
    record(
      'counterexample: a new action on the later day fires pro_returning_day_active',
      !!active && active.params.is_inferred === true && active.params.evidence_type === 'session_delta_proxy' && active.params.session_new_actions >= 1 && !JSON.stringify(active.params).includes('prior-run'),
      JSON.stringify(active && active.params)
    );
  } finally {
    await returnCase.isolated.close();
  }


  const gateContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const gateServer = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (['host', 'connection', 'content-length', 'transfer-encoding'].includes(key)) continue;
      if (Array.isArray(value)) value.forEach((item) => headers.append(key, item));
      else if (value != null) headers.set(key, value);
    }
    const host = req.headers.host;
    const request = new Request('http://' + host + req.url, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body
    });
    const response = await onRequest({
      request,
      env: { PRO_PREVIEW_INVITE_TOKEN: 'phase1-shot-token', PRO_PREVIEW_SESSION_SECRET: 'phase1-e2e-session-secret-32b' },
      async next() {
        return new Response('LEAKED-38C-lrpro38c.v1', { status: 200 });
      }
    });
    const out = Buffer.from(await response.arrayBuffer());
    const setCookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
    response.headers.forEach((value, key) => {
      if (key.toLowerCase() !== 'set-cookie') res.setHeader(key, value);
    });
    if (setCookies.length) res.setHeader('Set-Cookie', setCookies);
    res.statusCode = response.status;
    res.end(out);
  });
  await new Promise((resolve) => gateServer.listen(0, '127.0.0.1', resolve));
  const gateBase = 'http://127.0.0.1:' + gateServer.address().port;
  const gatePage = await gateContext.newPage();
  const gateRes = await gatePage.goto(gateBase + '/pro-preview-sandbox/app/index.html?cb=1', { waitUntil: 'load' });
  const gateText = await gatePage.locator('body').innerText();
  record('browser gate hides 38C before a valid invite code', gateRes.status() === 401 && gateText.includes('Invite code') && !gateText.includes('lrpro38c'), 'status=' + gateRes.status());
  await shot(gatePage, 'desktop-sandbox-gate');
  await gatePage.setViewportSize({ width: 390, height: 844 });
  await gatePage.goto(gateBase + '/pro-preview-sandbox/?cachebust=1', { waitUntil: 'load' });
  await shot(gatePage, 'mobile-sandbox-gate');
  await gateContext.close();
  gateServer.close();
} finally {
  await browser.close();
  server.close();
}

fs.writeFileSync(path.join(SHOTS, 'e2e-log.json'), JSON.stringify({
  results,
  collectCount: collects.length,
  collectEvents: [...new Set(collects.flatMap((hit) => [...(hit.url + '\n' + hit.post).matchAll(/(?:^|[?&\n])en=([^&\n]+)/g)].map((match) => decodeURIComponent(match[1]))))],
  gtagStatus,
  externalLeaks
}, null, 2));
const failed = results.filter((item) => !item.pass);
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' passed');
if (failed.length) process.exit(1);
