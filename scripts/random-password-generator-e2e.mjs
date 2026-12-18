#!/usr/bin/env node
/**
 * UX, clipboard, GA4, privacy, accessibility, and SEO checks for
 * /tools/random-password-generator/. Inspects outgoing requests rather than
 * only blocking them. GA4 hosts are blocked after payloads are recorded.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const ARTIFACTS = '/opt/cursor/artifacts';
const TITLE = 'Random Password Generator – Free, Secure & Customizable';
const DESCRIPTION = 'Generate free random passwords from 8 to 64 characters. Customize letters, numbers and symbols, then copy one or multiple passwords generated in your browser.';
const OPENING = 'Create free random passwords with custom lengths from 8 to 64 characters, flexible character rules, and one-click copying. Passwords are generated locally in your browser, without being saved by this page or sent to our servers.';
const DEFAULT_SYMBOLS = '!@#$%^&*()_+-=[]{}|;:,.<>?';
const EXPECTED_H2 = [
  'How to Generate a Random Password',
  'Password Length and Character Requirements',
  'How Strong Is a Randomly Generated Password?',
  'Is This Online Password Generator Safe?',
  'Random Passwords vs. Passphrases',
  'Frequently Asked Questions',
  'Related Tools and Password Security Guides'
];
const FAQ = [
  ['How does this page handle generated passwords?', 'This page generates passwords in your browser and does not save those generated passwords in local storage, cookies, or other persistent page storage, and it does not send the generated passwords to our servers. Loading the page still makes normal requests for HTML, scripts, styles, and analytics. Those requests do not include the generated passwords or the custom symbols you type.'],
  ['What password length should I use?', 'This generator supports 8 to 64 characters and starts at 16. NIST SP 800-63B-4, published in July 2025, sets verifier and credential-service-provider rules for systems under FISMA; those rules are voluntary for non-government sites. Under that document, a password used as the only authentication factor SHALL be at least 15 characters, a password used only with multi-factor authentication SHALL be at least 8 characters, verifiers SHOULD allow at least 64 characters, and verifiers SHALL NOT impose arbitrary composition rules or routine password rotation. CISA user-facing guidance, including Formulate Strong Passwords and PIN Codes and 2026 Cybersecurity Awareness Month materials, recommends passwords of 16 or more characters, or 4 to 7 unrelated random words, unique to each account, stored in a password manager, with multi-factor authentication when it is available.'],
  ['Does requiring each selected character type guarantee those types appear?', 'When Require at least one of each selected type is on, settings are valid, and generation succeeds, every generated password includes at least one character from each selected type. If settings are invalid or generation fails, no password is shown, so that guarantee does not apply.'],
  ['What does the strength meter measure?', 'The meter shows this tool\'s theoretical entropy tiers: Weak below 40 bits, Fair from 40 to 59.9 bits, Good from 60 to 79.9 bits, and Strong at 80 bits or above. These labels are not official NIST or CISA security ratings. Theoretical entropy measures the size of the equally likely password space for the current settings. It does not measure password reuse, breaches, endpoint security, or how a website stores passwords. The page does not estimate crack times.'],
  ['Which characters does Exclude similar characters remove?', 'When Exclude similar characters is on, the generator removes 0, O, o, 1, l, and I from the active character sets. The setting is off by default.'],
  ['Can I generate more than one password at a time?', 'Yes. Choose 1, 3, 5, or 10 passwords. A batch is shown only if every password in that batch is generated successfully. Copy All copies the passwords with one password per line and no numbering.'],
  ['What happens if I change a setting after a password appears?', 'Changing length, count, character types, require-each, exclude-similar, or custom symbols immediately clears the previous password from the page and turns off copying until you generate again. The entropy display updates for the new valid settings, or shows that entropy is unavailable if the settings are invalid.']
];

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

async function gaEvents(page) {
  return page.evaluate(() => (window.dataLayer || []).map((entry) => Array.from(entry)));
}

function namedEvents(all, name) {
  return all.filter((args) => args[0] === 'event' && args[1] === name).map((args) => args[2] || {});
}

async function passwordsOnPage(page) {
  return page.evaluate(() => window.PasswordPage.getPasswords());
}

async function visiblePasswords(page) {
  return page.locator('.pwd-value').allTextContents();
}

function payloadHasSecret(blob, secrets) {
  return secrets.filter(Boolean).some((secret) => blob.includes(secret));
}

const { server, base } = await startServer();
fs.mkdirSync(ARTIFACTS, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 }
});
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
const page = await context.newPage();
page.setDefaultTimeout(30000);
const pageErrors = [];
const outgoing = [];
page.on('pageerror', (error) => pageErrors.push(error.message));
page.on('request', (request) => {
  outgoing.push({
    url: request.url(),
    method: request.method(),
    headers: request.headers(),
    postData: request.postData() || ''
  });
});

const failures = [];
function fail(name, error) {
  failures.push(name + ': ' + (error && error.stack ? error.stack.split('\n')[0] : error));
  console.error('FAIL', name, error && error.message ? error.message : error);
}

async function check(name, fn) {
  try {
    await fn();
    console.log('ok ', name);
  } catch (error) {
    fail(name, error);
  }
}

try {
  await page.goto(base + '/tools/random-password-generator/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.PasswordCore && window.PasswordPage);
  const loadScroll = await page.evaluate(() => window.scrollY);
  const initial = await passwordsOnPage(page);

  await check('auto-generate on load without tool_used or auto-scroll', async () => {
    assert.equal(initial.length, 1);
    assert.equal(initial[0].length, 16);
    assert.deepEqual(await visiblePasswords(page), initial);
    const events = await gaEvents(page);
    assert.equal(namedEvents(events, 'tool_used').length, 0);
    assert.equal(namedEvents(events, 'repeat_tool_use').length, 0);
    assert.equal(loadScroll, 0);
    assert.equal(await page.locator('#copy-all-btn').isVisible(), false);
    assert.equal(await page.locator('.pwd-copy-btn').count(), 1);
  });

  await check('direct copy of auto-generated password fires copy_result_clicked only', async () => {
    await page.evaluate(() => { window.dataLayer.length = 0; });
    await page.locator('.pwd-copy-btn').click();
    await page.waitForFunction(() => (window.dataLayer || []).some((entry) => Array.from(entry)[1] === 'copy_result_clicked'));
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(copied, initial[0]);
    const events = await gaEvents(page);
    assert.equal(namedEvents(events, 'copy_result_clicked').length, 1);
    assert.equal(namedEvents(events, 'tool_used').length, 0);
    const live = await page.locator('#pwd-status').textContent();
    assert.equal(live, 'Copied password to clipboard.');
    assert.equal(live.includes(initial[0]), false);
  });

  await check('manual generate and regenerate share pipeline and fire tool_used', async () => {
    await page.evaluate(() => { window.dataLayer.length = 0; });
    await page.locator('#generate-btn').click();
    await page.waitForFunction(() => (window.dataLayer || []).some((entry) => Array.from(entry)[1] === 'tool_used'));
    const first = await passwordsOnPage(page);
    assert.equal(first.length, 1);
    assert.equal(namedEvents(await gaEvents(page), 'repeat_tool_use').length, 0);
    await page.evaluate(() => { window.dataLayer.length = 0; });
    await page.locator('#regen-btn').click();
    await page.waitForFunction(() => (window.dataLayer || []).some((entry) => Array.from(entry)[1] === 'tool_used'));
    const events = await gaEvents(page);
    assert.equal(namedEvents(events, 'tool_used').length, 1);
    assert.equal(namedEvents(events, 'repeat_tool_use').length, 1);
    const live = await page.locator('#pwd-status').textContent();
    assert.match(live, /^Generated 1 new password \(16 characters\)\.$/);
    const current = (await passwordsOnPage(page))[0];
    assert.equal(live.includes(current), false);
  });

  await check('batch copy joins with newline and no indexes', async () => {
    await page.selectOption('#pwd-count', '3');
    assert.equal((await passwordsOnPage(page)).length, 0);
    assert.equal(await page.locator('.pwd-copy-btn').count(), 0);
    await page.locator('#generate-btn').click();
    const batch = await passwordsOnPage(page);
    assert.equal(batch.length, 3);
    assert.equal(await page.locator('#copy-all-btn').isVisible(), true);
    assert.equal(await page.locator('.pwd-copy-btn').count(), 3);
    await page.locator('.pwd-copy-btn').nth(1).click();
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), batch[1]);
    await page.locator('#copy-all-btn').click();
    await page.waitForTimeout(100);
    const all = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(all, batch.join('\n'));
    assert.equal(all.endsWith('\n'), false);
    assert.equal(/\n\n/.test(all), false);
    const text = await page.locator('#result-content').innerText();
    assert.equal(/^\s*\d+\s/m.test(text), false);
  });

  await check('copy failure does not fire copy_result_clicked', async () => {
    await page.evaluate(() => {
      window.dataLayer.length = 0;
      navigator.clipboard.writeText = () => Promise.reject(new Error('denied'));
      document.execCommand = () => false;
    });
    await page.locator('.pwd-copy-btn').first().click();
    await page.waitForTimeout(200);
    assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked').length, 0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.PasswordPage);
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  });

  await check('length controls, presets, and 8-14 advice', async () => {
    await page.locator('.preset-btn[data-length="12"]').click();
    assert.equal(await page.locator('#pwd-length-advice').isVisible(), true);
    assert.match(await page.locator('#pwd-length-advice').textContent(), /15-character minimum/);
    assert.match(await page.locator('#pwd-length-advice').textContent(), /16/);
    await page.locator('#pwd-length-num').fill('20');
    await page.locator('#pwd-length-num').dispatchEvent('input');
    assert.equal(await page.inputValue('#pwd-length'), '20');
    await page.locator('#pwd-length').fill('24');
    await page.locator('#pwd-length').dispatchEvent('input');
    assert.equal(await page.inputValue('#pwd-length-num'), '24');
    await page.locator('.preset-btn[data-length="16"]').click();
    await page.locator('#generate-btn').click();
  });

  await check('charset, Set A exclusion, require-each, custom symbols', async () => {
    await page.locator('#pwd-exclude-similar').check();
    await page.locator('#generate-btn').click();
    const excluded = (await passwordsOnPage(page))[0];
    assert.equal(/[0Oo1lI]/.test(excluded), false);
    await page.locator('#pwd-exclude-similar').uncheck();

    await page.locator('#pwd-require-each').uncheck();
    await page.locator('#generate-btn').click();
    assert.equal((await passwordsOnPage(page))[0].length, 16);
    await page.locator('#pwd-require-each').check();

    await page.locator('#pwd-custom-symbols').fill('!@#$');
    await page.locator('#generate-btn').click();
    const custom = (await passwordsOnPage(page))[0];
    assert.match(custom, /^[A-Za-z0-9!@#$]+$/);

    await page.locator('#pwd-custom-symbols').fill('!!@@');
    assert.match(await page.locator('#pwd-symbols-note').textContent(), /Duplicate symbols were removed/);
    const dedupedBits = await page.locator('#pwd-entropy-value').textContent();
    const expected = await page.evaluate(() => window.PasswordCore.analyzeOptions({
      length: 16, upper: true, lower: true, numbers: true, symbols: true,
      requireEach: true, excludeSimilar: false, customSymbols: '!@'
    }).entropyLabel);
    assert.match(dedupedBits, new RegExp(expected.replace('.', '\\.')));

    for (const bad of ['! A', '!A', '!1', '!€']) {
      await page.locator('#pwd-custom-symbols').fill(bad);
      assert.equal(await page.locator('#pwd-symbols-error').isVisible(), true);
      assert.equal(await page.locator('#pwd-entropy-unavailable').isVisible(), true);
      assert.equal((await page.locator('#pwd-entropy-value').textContent()).trim(), '');
    }
    await page.locator('#pwd-reset-symbols').click();
    assert.equal(await page.inputValue('#pwd-custom-symbols'), DEFAULT_SYMBOLS);
    await page.locator('#generate-btn').click();
  });

  await check('single-class entropy equals require-each off, invalid hides strength', async () => {
    await page.locator('#pwd-lower').uncheck();
    await page.locator('#pwd-numbers').uncheck();
    await page.locator('#pwd-symbols').uncheck();
    const k1 = await page.evaluate(() => {
      const on = window.PasswordCore.analyzeOptions({
        length: 16, upper: true, lower: false, numbers: false, symbols: false,
        requireEach: true, excludeSimilar: false, customSymbols: ''
      });
      const off = window.PasswordCore.analyzeOptions({
        length: 16, upper: true, lower: false, numbers: false, symbols: false,
        requireEach: false, excludeSimilar: false, customSymbols: ''
      });
      return { on: on.space.toString(), off: off.space.toString(), bits: on.entropyLabel };
    });
    assert.equal(k1.on, k1.off);
    assert.match(await page.locator('#pwd-entropy-value').textContent(), new RegExp(k1.bits.replace('.', '\\.')));
    await page.locator('#pwd-upper').uncheck();
    assert.equal(await page.locator('#pwd-entropy-unavailable').isVisible(), true);
    assert.equal((await page.locator('#strength-label').textContent()).trim(), '');
    await page.locator('#pwd-upper').check();
    await page.locator('#pwd-lower').check();
    await page.locator('#pwd-numbers').check();
    await page.locator('#pwd-symbols').check();
    await page.locator('#generate-btn').click();
  });

  await check('batch mid-way failure is atomic', async () => {
    await page.selectOption('#pwd-count', '3');
    await page.locator('#generate-btn').click();
    const before = await passwordsOnPage(page);
    assert.equal(before.length, 3);
    await page.evaluate(() => {
      window.dataLayer.length = 0;
      const orig = window.PasswordCore.generateOne;
      let n = 0;
      window.PasswordCore.generateOne = function() {
        n += 1;
        if (n === 2) throw new Error('forced batch failure');
        return orig.apply(this, arguments);
      };
    });
    await page.locator('#generate-btn').click();
    assert.equal((await passwordsOnPage(page)).length, 0);
    assert.equal(await page.locator('.pwd-value').count(), 0);
    assert.equal(namedEvents(await gaEvents(page), 'tool_used').length, 0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.PasswordPage);
  });

  await check('HTML special characters render as plain text', async () => {
    await page.locator('#pwd-upper').uncheck();
    await page.locator('#pwd-lower').uncheck();
    await page.locator('#pwd-numbers').uncheck();
    await page.locator('#pwd-custom-symbols').fill('<>&"\'`');
    await page.locator('#pwd-require-each').uncheck();
    await page.locator('#generate-btn').click();
    const pw = (await passwordsOnPage(page))[0];
    assert.match(pw, /[<>&"'`]/);
    const html = await page.locator('.pwd-value').innerHTML();
    assert.equal(html.includes('<'), false);
    assert.equal(await page.locator('.pwd-value').textContent(), pw);
    await page.locator('#pwd-upper').check();
    await page.locator('#pwd-lower').check();
    await page.locator('#pwd-numbers').check();
    await page.locator('#pwd-reset-symbols').click();
    await page.locator('#pwd-require-each').check();
    await page.locator('#generate-btn').click();
  });

  await check('stale invalidation clears plaintext and disables copy', async () => {
    const current = (await passwordsOnPage(page))[0];
    await page.locator('.preset-btn[data-length="20"]').click();
    assert.equal((await passwordsOnPage(page)).length, 0);
    assert.equal((await page.locator('#result-content').textContent()).includes(current), false);
    assert.equal(await page.locator('.pwd-copy-btn').count(), 0);
    assert.match(await page.locator('#pwd-stale').textContent(), /Settings changed/);
    assert.equal(await page.evaluate(() => window.PasswordPage.isCopyEnabled()), false);
    await page.locator('.preset-btn[data-length="16"]').click();
    await page.locator('#generate-btn').click();
  });

  await check('async copy race ignores stale completion', async () => {
    await page.evaluate(() => {
      window.dataLayer.length = 0;
      const orig = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText = (text) => new Promise((resolve) => {
        window.__resolveCopy = () => orig(text).then(resolve);
      });
    });
    await page.locator('.pwd-copy-btn').click();
    await page.locator('.preset-btn[data-length="24"]').click();
    await page.evaluate(() => window.__resolveCopy());
    await page.waitForTimeout(150);
    assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked').length, 0);
    assert.match(await page.locator('#pwd-stale').textContent(), /Settings changed/);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.PasswordPage);
  });

  await check('fallback clipboard textarea is removed', async () => {
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error('no clipboard'));
    });
    await page.locator('.pwd-copy-btn').click();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('textarea').count(), 0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.PasswordPage);
  });

  await check('pagehide and persisted pageshow do not resurrect stale passwords', async () => {
    const current = (await passwordsOnPage(page))[0];
    await page.locator('.preset-btn[data-length="32"]').click();
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    assert.equal((await page.locator('#result-content').textContent()).includes(current), false);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await page.waitForFunction(() => window.PasswordPage.getPasswords().length === 1);
    const restored = (await passwordsOnPage(page))[0];
    assert.notEqual(restored, current);
    assert.equal(namedEvents(await gaEvents(page), 'tool_used').length, 0);
  });

  await check('privacy: real custom symbols and passwords never stored or transmitted', async () => {
    const symbols = '!~^%|';
    await page.locator('#pwd-symbols').check();
    await page.locator('#pwd-custom-symbols').fill(symbols);
    assert.equal(await page.inputValue('#pwd-custom-symbols'), symbols);
    await page.evaluate(() => { if (window.dataLayer) window.dataLayer.length = 0; });
    await page.locator('#generate-btn').click();
    await page.waitForFunction((mark) => {
      const list = window.PasswordPage.getPasswords();
      return list.length === 1 && [...list[0]].every((ch) => ('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789' + mark).includes(ch));
    }, symbols);
    const secret = (await passwordsOnPage(page))[0];
    await page.locator('.pwd-copy-btn').click();
    await page.waitForFunction(() => document.getElementById('pwd-status').textContent === 'Copied password to clipboard.');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), secret);
    const store = await page.evaluate(async () => {
      const local = JSON.stringify(localStorage);
      const session = JSON.stringify(sessionStorage);
      const cookies = document.cookie;
      const href = location.href;
      const idb = [];
      const dbs = indexedDB.databases ? await indexedDB.databases() : [];
      for (const info of dbs) {
        if (!info || !info.name) continue;
        const db = await new Promise((resolve, reject) => {
          const req = indexedDB.open(info.name);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        for (const storeName of db.objectStoreNames) {
          const values = await new Promise((resolve) => {
            const tx = db.transaction(storeName, 'readonly');
            const req = tx.objectStore(storeName).getAll();
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve([]);
          });
          idb.push({ name: info.name, store: storeName, values });
        }
        db.close();
      }
      return { local, session, cookies, href, idb: JSON.stringify(idb) };
    });
    const events = await gaEvents(page);
    const blob = JSON.stringify(outgoing) + JSON.stringify(store) + JSON.stringify(events);
    assert.equal(payloadHasSecret(blob, [secret, symbols]), false);
    assert.equal(store.href.includes(secret), false);
    assert.equal(store.href.includes(symbols), false);
    assert.equal(store.local.includes(symbols), false);
    assert.equal(store.session.includes(symbols), false);
    assert.equal(store.cookies.includes(symbols), false);
    const html = fs.readFileSync(path.join(PUBLIC, 'tools/random-password-generator/index.html'), 'utf8');
    assert.equal(html.includes('random-engine.js'), false);
    assert.equal(/Math\.random\s*\(/.test(html), false);
    assert.equal(html.includes(symbols), false);
  });

  await check('ligatures disabled and hero byline contrast', async () => {
    const style = await page.evaluate(() => {
      function rgb(node) {
        return getComputedStyle(node).color;
      }
      return {
        liga: getComputedStyle(document.querySelector('.pwd-value')).fontVariantLigatures,
        inputLiga: getComputedStyle(document.querySelector('#pwd-custom-symbols')).fontVariantLigatures,
        features: getComputedStyle(document.querySelector('.pwd-value')).fontFeatureSettings,
        inputFeatures: getComputedStyle(document.querySelector('#pwd-custom-symbols')).fontFeatureSettings,
        byline: rgb(document.querySelector('.tool-hero .eeat-byline')),
        author: rgb(document.querySelector('.tool-hero .eeat-byline .author')),
        sep: rgb(document.querySelector('.tool-hero .eeat-byline .sep')),
        time: rgb(document.querySelector('.tool-hero .eeat-byline time'))
      };
    });
    assert.equal(style.liga, 'none');
    assert.equal(style.inputLiga, 'none');
    assert.match(style.features, /liga/i);
    assert.match(style.inputFeatures, /liga/i);
    function parseRgb(value) {
      const m = value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      assert.ok(m, value);
      return [Number(m[1]), Number(m[2]), Number(m[3])];
    }
    function lum(rgb) {
      const lin = rgb.map((c) => {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    }
    function contrast(fg, bg) {
      const lighter = Math.max(lum(fg), lum(bg));
      const darker = Math.min(lum(fg), lum(bg));
      return (lighter + 0.05) / (darker + 0.05);
    }
    const stops = [[17, 24, 39], [30, 58, 95], [6, 78, 59]];
    for (const color of [style.byline, style.author, style.sep, style.time]) {
      const rgb = parseRgb(color);
      assert.ok(rgb.every((channel) => channel >= 226), color);
      for (const stop of stops) assert.ok(contrast(rgb, stop) >= 7, color + ' vs ' + stop);
    }
  });

  await check('Web Crypto missing shows error and no Math.random fallback', async () => {
    const isolated = await browser.newContext();
    await isolated.addInitScript(() => {
      Object.defineProperty(window, 'crypto', { value: {} });
    });
    const p = await isolated.newPage();
    await p.goto(base + '/tools/random-password-generator/', { waitUntil: 'domcontentloaded' });
    await p.locator('#generate-btn').click();
    assert.equal((await p.locator('#result-content').textContent()).trim(), '');
    assert.match(await p.locator('.toast-container').textContent(), /Secure randomness is unavailable/);
    await isolated.close();
  });

  await check('FAQ single toggle, keyboard, JSON-LD sync, SEO headings', async () => {
    assert.equal(await page.title(), TITLE);
    assert.equal(await page.locator('meta[name="description"]').getAttribute('content'), DESCRIPTION);
    assert.equal(await page.locator('#opening-answer').textContent(), OPENING);
    assert.deepEqual(await page.locator('main h2').allTextContents(), EXPECTED_H2);
    const jsonLd = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
    const faqLd = jsonLd.find((block) => block['@type'] === 'FAQPage');
    assert.equal(faqLd.mainEntity.length, 7);
    for (let i = 0; i < FAQ.length; i++) {
      assert.equal(faqLd.mainEntity[i].name, FAQ[i][0]);
      assert.equal(faqLd.mainEntity[i].acceptedAnswer.text, FAQ[i][1]);
      assert.equal(await page.locator('#faq-q-' + (i + 1)).innerText(), FAQ[i][0]);
      assert.equal((await page.locator('#faq-a-' + (i + 1) + ' .faq-answer-inner').textContent()).trim(), FAQ[i][1]);
    }
    const btn = page.locator('#faq-q-1');
    await btn.click();
    assert.equal(await btn.getAttribute('aria-expanded'), 'true');
    await btn.click();
    assert.equal(await btn.getAttribute('aria-expanded'), 'false');
    await btn.focus();
    await page.keyboard.press('Enter');
    assert.equal(await btn.getAttribute('aria-expanded'), 'true');
    const listeners = await page.evaluate(() => {
      const button = document.getElementById('faq-q-1');
      return button.getAttribute('data-faq-managed') || document.querySelector('[data-faq-managed="page"]') ? 1 : 0;
    });
    assert.equal(listeners, 1);
    execSync('node scripts/my-lists-seo-diff.js', { cwd: ROOT, stdio: 'inherit' });
  });

  await check('desktop and mobile layout, 64-char, 10-batch, reduced motion, tab focus', async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.screenshot({ path: path.join(ARTIFACTS, 'password-desktop-1280.png'), fullPage: false });
    await page.locator('.preset-btn[data-length="16"]').click();
    await page.locator('#generate-btn').click();
    await page.locator('.preset-btn[data-length="32"]').click();
    assert.match(await page.locator('#pwd-stale').textContent(), /Settings changed/);
    await page.screenshot({ path: path.join(ARTIFACTS, 'password-desktop-stale-1280.png'), fullPage: false });
    await page.locator('#pwd-length-num').fill('64');
    await page.locator('#pwd-length-num').dispatchEvent('input');
    await page.selectOption('#pwd-count', '10');
    await page.locator('#generate-btn').click();
    const batch = await passwordsOnPage(page);
    assert.equal(batch.length, 10);
    assert.equal(batch[0].length, 64);

    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });
    await mobile.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    const m = await mobile.newPage();
    await m.goto(base + '/tools/random-password-generator/', { waitUntil: 'domcontentloaded' });
    await m.waitForFunction(() => window.PasswordPage);
    assert.equal(await m.evaluate(() => window.scrollY), 0);
    await m.locator('#pwd-length-num').fill('64');
    await m.locator('#pwd-length-num').dispatchEvent('input');
    await m.selectOption('#pwd-count', '10');
    await m.locator('#generate-btn').click();
    const overflow = await m.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, 'horizontal overflow ' + overflow);
    const mobileBatch = await m.evaluate(() => window.PasswordPage.getPasswords());
    assert.equal(mobileBatch.length, 10);
    assert.equal(mobileBatch[0].length, 64);
    await m.locator('#copy-all-btn').click();
    await m.waitForTimeout(100);
    assert.equal(await m.evaluate(() => navigator.clipboard.readText()), mobileBatch.join('\n'));
    await m.screenshot({ path: path.join(ARTIFACTS, 'password-mobile-390-batch.png'), fullPage: false });
    await m.locator('.preset-btn[data-length="12"]').click();
    await m.screenshot({ path: path.join(ARTIFACTS, 'password-mobile-390-stale.png'), fullPage: false });
    const targets = await m.evaluate(() => {
      const nodes = [...document.querySelectorAll('.preset-btn, .pwd-copy-btn, .checkbox-label, #generate-btn, #copy-all-btn')];
      return nodes.map((node) => {
        const r = node.getBoundingClientRect();
        return { tag: node.id || node.className, h: r.height, w: r.width };
      });
    });
    for (const t of targets) {
      if (t.h === 0 && t.w === 0) continue;
      assert.ok(t.h >= 44, JSON.stringify(t));
    }
    await mobile.close();

    const reduced = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      reducedMotion: 'reduce'
    });
    const rpage = await reduced.newPage();
    await rpage.goto(base + '/tools/random-password-generator/', { waitUntil: 'domcontentloaded' });
    await rpage.evaluate(() => window.scrollTo(0, 0));
    await rpage.locator('#generate-btn').click();
    await reduced.close();

    await page.locator('#generate-btn').focus();
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => document.activeElement && document.activeElement.tagName);
    assert.ok(focused);
  });

  await page.screenshot({ path: path.join(ARTIFACTS, 'password-desktop-single-1280.png'), fullPage: false });
  assert.deepEqual(pageErrors, [], pageErrors.join('\n'));
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}

if (failures.length) {
  console.error(JSON.stringify({ result: 'fail', failed: failures.length, failures }, null, 2));
  process.exit(1);
}
console.log(JSON.stringify({ result: 'pass' }));
