#!/usr/bin/env node
/**
 * Copy/Share, grammar batches, SEO, and dual-viewport checks for
 * /tools/random-sentence-generator/.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PAGE = '/tools/random-sentence-generator/';
const WORD_PAGE = '/tools/random-word-generator/';
const CANONICAL = 'https://letsrandomize.org/tools/random-sentence-generator/';
const ARTIFACTS = process.env.SENTENCE_ARTIFACTS || '/opt/cursor/artifacts';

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

function sha256(rel) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');
}

async function sentencesOnPage(page) {
  return page.locator('#result-content .result-list-item').evaluateAll((nodes) =>
    nodes.map((node) => node.childNodes[node.childNodes.length - 1].textContent.trim())
  );
}

async function installClipboard(page) {
  await page.evaluate(() => {
    window.__clipboard = [];
    window.__shareCalls = [];
    window.__gtagEvents = [];
    const originalGtag = window.gtag;
    window.gtag = function() {
      window.__gtagEvents.push(Array.from(arguments));
      if (typeof originalGtag === 'function') return originalGtag.apply(this, arguments);
    };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text) => { window.__clipboard.push(text); }
      }
    });
  });
}

async function runViewport(browser, base, width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    permissions: ['clipboard-read', 'clipboard-write']
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.goto(base + PAGE, { waitUntil: 'networkidle' });
  await installClipboard(page);

  await page.selectOption('#sentence-count', '20');
  for (const style of ['simple', 'standard', 'extended']) {
    await page.selectOption('#sentence-style', style);
    await page.click('#generate-btn');
    await page.waitForSelector('#result-display', { state: 'visible' });
    const batch = await sentencesOnPage(page);
    assert.equal(batch.length, 20, width + ' ' + style + ' batch size');
    for (const sentence of batch) {
      assert.match(sentence, /^[A-Z].*\.$/);
      assert.equal(/\bbe\b/.test(sentence), false, sentence);
      assert.equal(/\bdies a\b/.test(sentence), false, sentence);
      assert.equal(/\bThis people\b|\bThat people\b/.test(sentence), false, sentence);
      assert.equal(/\bA other\b|\bAn other\b/.test(sentence), false, sentence);
    }
  }

  await page.selectOption('#sentence-count', '5');
  await page.selectOption('#sentence-style', 'standard');
  await page.click('#generate-btn');
  const firstBatch = await sentencesOnPage(page);
  const expectedCopy = firstBatch.map((sentence, idx) => (idx + 1) + '. ' + sentence).join('\n');
  await page.click('#copy-btn');
  await page.waitForTimeout(100);
  const copied = await page.evaluate(() => window.__clipboard[window.__clipboard.length - 1]);
  assert.equal(copied, expectedCopy);
  const copyEvents = await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'));
  assert.ok(copyEvents.length >= 1, 'copy_result_clicked should fire after a successful copy');
  assert.equal(copyEvents[0][2].tool_name, 'random_sentence_generator');
  assert.equal(copyEvents[0][2].copy_target, 'result-content');

  await page.evaluate(() => {
    window.__clipboard = [];
    window.__gtagEvents = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => { throw new Error('denied'); } }
    });
    document.execCommand = () => false;
  });
  await page.click('#copy-btn');
  await page.waitForTimeout(100);
  const failedCopyEvents = await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'));
  assert.equal(failedCopyEvents.length, 0, 'copy_result_clicked must not fire after a failed copy');

  await installClipboard(page);
  await page.evaluate(() => {
    window.__shareMode = 'native';
    navigator.share = async (payload) => {
      window.__shareCalls.push(payload);
      await new Promise((resolve) => { window.__resolveShare = resolve; });
    };
  });
  const shareBatch = await sentencesOnPage(page);
  const shareClick = page.click('#share-btn');
  await page.waitForFunction(() => window.__shareCalls.length === 1);
  await page.click('#generate-btn');
  const regenerated = await sentencesOnPage(page);
  assert.notDeepEqual(regenerated, shareBatch);
  await page.evaluate(() => window.__resolveShare());
  await shareClick;
  const nativePayload = await page.evaluate(() => window.__shareCalls[0]);
  assert.equal(nativePayload.text, shareBatch.map((sentence, idx) => (idx + 1) + '. ' + sentence).join('\n'));
  assert.equal(nativePayload.url, CANONICAL);
  assert.equal(nativePayload.text.includes(regenerated[0]) && !shareBatch.includes(regenerated[0]), false);

  await page.evaluate(() => {
    window.__shareCalls = [];
    window.__toasts = [];
    const originalToast = App.showToast;
    App.showToast = function(message, type) {
      window.__toasts.push({ message, type: type || 'success' });
      return originalToast.call(App, message, type);
    };
    navigator.share = async () => {
      const err = new Error('Share canceled');
      err.name = 'AbortError';
      throw err;
    };
  });
  await page.click('#share-btn');
  await page.waitForTimeout(150);
  const cancelState = await page.evaluate(() => ({
    clipboard: window.__clipboard.slice(),
    toasts: window.__toasts.slice()
  }));
  assert.equal(cancelState.clipboard.length, 0, 'cancelled native share must not copy');
  assert.equal(cancelState.toasts.some((toast) => toast.type === 'error'), false, 'cancelled share must not show failure');

  await page.evaluate(() => {
    window.__clipboard = [];
    delete navigator.share;
  });
  const fallbackBatch = await sentencesOnPage(page);
  await page.click('#share-btn');
  await page.waitForTimeout(100);
  const fallbackCopy = await page.evaluate(() => window.__clipboard[window.__clipboard.length - 1]);
  assert.equal(
    fallbackCopy,
    fallbackBatch.map((sentence, idx) => (idx + 1) + '. ' + sentence).join('\n') + '\n\n' + CANONICAL
  );

  fs.mkdirSync(ARTIFACTS, { recursive: true });
  const shot = path.join(ARTIFACTS, width === 1440 ? 'sentence-desktop-1440x900.png' : 'sentence-mobile-390x844.png');
  await page.screenshot({ path: shot, fullPage: true });
  const overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) <= document.documentElement.clientWidth + 1);
  assert.equal(overflow, true, width + ' horizontal overflow');
  assert.equal(errors.length, 0, errors.join(' | '));
  await context.close();
}

async function main() {
  const html = fs.readFileSync(path.join(PUBLIC, 'tools/random-sentence-generator/index.html'), 'utf8');
  assert.equal(html.includes('<title>Random Sentence Generator — Generate Random Sentences</title>'), true);
  assert.equal(html.includes('"@type":"Article"'), false);
  assert.match(html, /"datePublished":"2026-02-14"/);
  const sitemap = fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8');
  // If deployment is later than 2026-12-30 ET, set this lastmod, dateModified, and the visible Updated date to the real deploy date.
  assert.match(sitemap, /random-sentence-generator\/<\/loc>\s*<lastmod>2026-12-30<\/lastmod>/);
  assert.equal((html.match(/Updated /g) || []).length, 1);
  assert.equal(html.includes('Updated December 2026'), false);
  assert.equal(sha256('public/sitemap-not-indexed.xml'), 'e857cc792ffb5d17aa870ed35a6f957ffd8f2e9065fedcdaad4d4da366ddb1cf');
  assert.equal(sha256('public/pro-preview-sandbox/app/index.html'), 'a0d40bbd76007d4525f98dcce1814cbb3cbfd8b94d4c469d4c78b87fbb9be4bc');
  assert.equal(sha256('public/assets/js/app.js'), '208433a412e08e999e2fd4efb953b51c092b8fc3babce0a7f78a53e678049167');
  assert.equal(sha256('public/assets/css/style.css'), 'ccf03ac30ca496675b6d6f159b5f18ad67e25c1add0d21bca9920f82f4488468');
  assert.equal(sha256('public/assets/js/random-engine.js'), 'e9db7afee81ed0521197e2143a386ba79a740a34cf70f83783252f828b48185e');

  const { server, base } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewport(browser, base, 1440, 900);
    await runViewport(browser, base, 390, 844);

    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.goto(base + WORD_PAGE, { waitUntil: 'networkidle' });
    const uniqueCount = await page.evaluate(() => {
      const all = RandomEngine.WORDS.nouns.concat(RandomEngine.WORDS.verbs, RandomEngine.WORDS.adjectives);
      return new Set(all).size;
    });
    // Random Word Generator contract guard only: the shared lexicon must stay at 365 unique words.
    // This page's own generation tests must not depend on that count.
    assert.equal(uniqueCount, 365);
    await context.close();
    console.log(JSON.stringify({ result: 'pass', viewports: ['1440x900', '390x844'] }, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
