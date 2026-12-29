#!/usr/bin/env node
/**
 * Headless checks for /tools/list-randomizer/.
 * Blocks live GA4 hosts and reads window.dataLayer / gtag instead.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const DESCRIPTION = 'Free online list randomizer to shuffle names, tasks, or any list. Pick random items, remove duplicates, and copy or download results privately in your browser.';
const OPENING = 'This free online list randomizer lets you shuffle any list into random order or pick a random subset. Paste one item per line, keep or remove exact duplicates, and copy or download your results. Randomization runs locally in your browser using Web Crypto and Fisher-Yates shuffling when Web Crypto is available. No sign-up is required, and your list is not uploaded.';
const GA_HOST = /google-analytics\.com|googletagmanager\.com|analytics\.google\.com|doubleclick\.net|google\.com\/ccm\/collect/i;
const BANNED = [
  'delve',
  'seamless',
  'robust',
  'elevate',
  'unlock',
  'comprehensive',
  'tapestry',
  'fast-paced',
  'worth noting',
  'important to note',
  'in conclusion',
  "whether you're",
  'game-changer',
  'effortless',
  'dive into'
];

const EXPECTED_OUTLINE = [
  ['H1', 'List Randomizer'],
  ['H2', 'How to Use This List Randomizer'],
  ['H3', 'Paste Items One Per Line'],
  ['H3', 'Choose Shuffle All or Pick N Items'],
  ['H3', 'Remove Exact Duplicates or Keep Repeated Entries'],
  ['H3', 'Save Reusable Lists Locally With My Lists'],
  ['H2', 'Are Online List Randomizers Truly Random?'],
  ['H2', 'Input Rules, Limits, and Privacy'],
  ['H2', 'When to Use This List Randomizer vs. Excel, Google Sheets, or Another Tool'],
  ['H2', 'Common Use Cases for Randomizing a List'],
  ['H3', 'Classroom Rosters & Presentation Order'],
  ['H3', 'Giveaways & Waitlists'],
  ['H3', 'Tasks & Blind Review Ordering'],
  ['H2', 'Frequently Asked Questions'],
  ['H3', 'Is this list randomizer free on mobile without an app?'],
  ['H3', 'Can I paste comma-separated items?'],
  ['H3', 'What happens to blank lines and duplicates?'],
  ['H3', 'Does this page upload my list?'],
  ['H3', 'How does Pick N Items handle a bad count?'],
  ['H3', 'Should I use Excel or Google Sheets instead?'],
  ['H3', 'Is this fair enough for a giveaway?'],
  ['H3', 'How do I reuse a class roster next time?'],
  ['H2', 'Summary: Picking the Right List Randomizer']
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
      resolve({ server, base: 'http://127.0.0.1:' + port });
    });
  });
}

function level(tag) {
  return Number(tag.slice(1));
}

async function gaEvents(page) {
  return page.evaluate(() => {
    return (window.dataLayer || []).map((entry) => Array.from(entry));
  });
}

function namedEvents(all, name) {
  return all.filter((args) => args[0] === 'event' && args[1] === name).map((args) => args[2] || {});
}

function assertNoListPayload(payload, tokens) {
  const blob = JSON.stringify(payload);
  for (const token of tokens) {
    assert.equal(blob.includes(token), false, 'payload leaked ' + token + ' in ' + blob);
  }
  for (const key of Object.keys(payload)) {
    assert.equal(['text', 'items', 'result', 'list', 'names', 'query', 'email', 'value'].includes(key), false, key);
  }
}

async function installGaGuard(page, bag) {
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (GA_HOST.test(url)) {
      bag.blocked.push(url);
      return route.abort();
    }
    return route.continue();
  });
  page.on('requestfinished', (request) => {
    if (GA_HOST.test(request.url())) bag.leaked.push(request.url());
  });
}

async function spyClipboard(page) {
  await page.evaluate(() => {
    window.__copyCalls = [];
    const clipboard = navigator.clipboard;
    const orig = clipboard.writeText.bind(clipboard);
    clipboard.writeText = (text) => {
      window.__copyCalls.push(String(text));
      return orig(text);
    };
  });
}

async function copyCallCount(page) {
  return page.evaluate(() => window.__copyCalls.length);
}

async function scrollBelowHeader(page, selector) {
  await page.locator(selector).evaluate((el) => {
    const header = document.querySelector('.site-header');
    const headerHeight = header ? header.getBoundingClientRect().height : 0;
    const rect = el.getBoundingClientRect();
    const top = window.scrollY + rect.top - headerHeight - 16;
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
  });
}

async function clearToasts(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.toast').forEach((node) => node.remove());
  });
}

async function savedRoster(page) {
  return page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('lr_lists_v1') || '{"lists":[]}');
    const list = (data.lists || []).find((item) => item.name === 'QA Roster');
    return list ? list.items : null;
  });
}

const { server, base } = await startServer();
const browser = await chromium.launch();
const failures = [];
const gaBag = { blocked: [], leaked: [] };

function check(name, fn) {
  try {
    fn();
    console.log('ok  ' + name);
  } catch (error) {
    failures.push(name + ': ' + error.message);
    console.error('FAIL ' + name + ': ' + error.message);
  }
}

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  const page = await context.newPage();
  await installGaGuard(page, gaBag);
  await page.goto(base + '/tools/list-randomizer/', { waitUntil: 'domcontentloaded' });
  await spyClipboard(page);
  const promptBeforeGenerate = await page.locator('#lr-pro-context').evaluate((el) => ({
    hidden: el.hidden,
    visible: !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length)
  }));
  check('pro context prompt stays hidden before generate', () => {
    assert.equal(promptBeforeGenerate.hidden, true);
    assert.equal(promptBeforeGenerate.visible, false);
  });

  const report = await page.evaluate(() => {
    const outline = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((el) => [
      el.tagName,
      el.textContent.replace(/\s+/g, ' ').trim()
    ]);
    const faqs = [...document.querySelectorAll('.faq-section .faq-item')].map((item) => ({
      q: item.querySelector('h3').textContent.trim(),
      a: item.querySelector('.faq-answer-inner').textContent.trim()
    }));
    const blocks = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((node) => {
      const parsed = JSON.parse(node.textContent);
      return Array.isArray(parsed) ? parsed : [parsed];
    });
    const faqLd = blocks.find((block) => block['@type'] === 'FAQPage');
    const appLd = blocks.find((block) => {
      const type = block['@type'];
      const types = Array.isArray(type) ? type : [type];
      return types.includes('WebApplication') || types.includes('SoftwareApplication');
    });
    const crumbs = blocks.find((block) => block['@type'] === 'BreadcrumbList');
    const firstSection = document.querySelector('main h2').closest('section');
    const conclusion = [...document.querySelectorAll('main h2')].find((h) => h.textContent.includes('Summary:'));
    return {
      title: document.title,
      description: document.querySelector('meta[name="description"]').content,
      ogDescription: document.querySelector('meta[property="og:description"]').content,
      twitterDescription: document.querySelector('meta[name="twitter:description"]').content,
      canonical: document.querySelector('link[rel="canonical"]').href,
      opening: document.querySelector('#opening-answer').textContent.trim(),
      firstH2: document.querySelector('main h2').textContent.trim(),
      firstSection: firstSection.innerText,
      conclusionHeading: conclusion.textContent.trim(),
      conclusionBody: conclusion.closest('section').innerText,
      outline,
      faqs,
      faqLd: faqLd.mainEntity.map((item) => ({
        q: item.name,
        a: item.acceptedAnswer.text
      })),
      dateModified: appLd.dateModified,
      featureList: appLd.featureList,
      publisher: appLd.publisher,
      crumbs: crumbs.itemListElement.map((item) => item.item),
      times: [...document.querySelectorAll('time')].map((node) => ({
        datetime: node.getAttribute('datetime'),
        text: node.textContent.trim()
      })),
      bodyText: document.body.innerText,
      pickerHref: [...document.querySelectorAll('a')].find((a) => a.textContent.includes('Random Order Generator')).getAttribute('href'),
      drawingHref: [...document.querySelectorAll('a')].find((a) => a.textContent.includes('How to Run a Random Drawing')).getAttribute('href'),
      copyHasTarget: document.getElementById('copy-result-btn').hasAttribute('data-copy-target'),
      downloadHasTarget: document.getElementById('download-btn').hasAttribute('data-copy-target'),
      shareHasTarget: document.getElementById('share-btn').hasAttribute('data-copy-target')
    };
  });

  check('title', () => {
    assert.equal(report.title, 'List Randomizer: Shuffle Any List Into Random Order Online');
  });
  check('meta description', () => {
    assert.equal(report.description, DESCRIPTION);
    assert.equal(report.ogDescription, DESCRIPTION);
    assert.equal(report.twitterDescription, DESCRIPTION);
  });
  check('opening', () => {
    assert.equal(report.opening, OPENING);
  });
  check('keyword positions', () => {
    assert.match(report.title, /list randomizer/i);
    assert.match(report.opening, /list randomizer/);
    assert.match(report.firstH2, /list randomizer/i);
    assert.match(report.firstSection, /list randomizer/);
    assert.match(report.conclusionHeading, /list randomizer/i);
    assert.match(report.conclusionBody, /list randomizer/);
    assert.match(report.canonical, /\/tools\/list-randomizer\/$/);
  });
  check('dates', () => {
    assert.equal(report.dateModified, '2026-12-22');
    assert.ok(report.times.length >= 2);
    for (const time of report.times) {
      assert.equal(time.datetime, '2026-12-22');
      assert.equal(time.text, 'Dec 22, 2026');
    }
  });
  check('heading outline', () => {
    assert.deepEqual(report.outline, EXPECTED_OUTLINE);
    let previous = 0;
    for (const [tag] of report.outline) {
      const current = level(tag);
      assert.ok(current <= previous + 1, tag + ' skips from H' + previous);
      previous = current;
    }
  });
  check('FAQ JSON-LD matches visible questions', () => {
    assert.deepEqual(report.faqLd, report.faqs);
    assert.equal(report.faqs.length, 8);
  });
  check('schema publisher, breadcrumbs, features', () => {
    assert.equal(report.publisher.name, 'LetsRandomize');
    assert.equal(report.publisher.logo.url, 'https://letsrandomize.org/og-image.png');
    assert.deepEqual(report.crumbs, [
      'https://letsrandomize.org/',
      'https://letsrandomize.org/tools/',
      'https://letsrandomize.org/tools/list-randomizer/'
    ]);
    assert.ok(report.featureList.some((item) => item.includes('Fisher-Yates')));
    assert.ok(report.featureList.some((item) => item.includes('short summaries of the last 10')));
  });
  check('comparison card is not a self-link', () => {
    assert.equal(report.pickerHref, '/guides/random-order-generator/');
    assert.equal(report.drawingHref, '/guides/how-to-run-a-random-drawing/');
  });
  check('copy button does not read textContent', () => {
    assert.equal(report.copyHasTarget, false);
    assert.equal(report.downloadHasTarget, false);
    assert.equal(report.shareHasTarget, false);
  });
  check('banned phrases', () => {
    const haystack = report.bodyText.toLowerCase();
    for (const phrase of BANNED) {
      assert.equal(haystack.includes(phrase), false, phrase);
    }
  });
  check('distribution test is cited without an absolute-fairness claim', () => {
    assert.match(report.bodyText, /100,000/);
    assert.match(report.bodyText, /281/);
    assert.match(report.bodyText, /2\.81%/);
    assert.match(report.bodyText, /September 23, 2026/);
    assert.match(report.bodyText, /The test used a standalone Node\.js implementation of Fisher-Yates with rejection sampling, rather than directly running the browser's production random engine\./);
    assert.match(report.bodyText, /does not prove every permutation is uniform/);
    assert.match(report.bodyText, /not a formal statistical certification of uniformity/);
    assert.equal(/proves (?:the shuffle is |absolute )fair/i.test(report.bodyText), false);
  });
  check('approved Pick N, Share, and experiment wording', () => {
    assert.match(report.bodyText, /Pick N Items shuffles the list and returns the first N entries from that shuffled result\./);
    assert.match(report.bodyText, /If sharing is unavailable or fails, the tool may attempt to copy the result and page link to your clipboard\. If the browser reports an AbortError, the tool stops without attempting to copy\./);
    assert.equal(report.bodyText.includes('When the browser returns AbortError, clipboard fallback is not triggered'), false);
    assert.equal(report.bodyText.includes('Other errors may trigger a copy attempt'), false);
    assert.equal(report.bodyText.includes('Math.floor'), false);
    assert.equal(report.bodyText.includes('clamped'), false);
    assert.equal(report.bodyText.includes('finite number'), false);
    assert.equal(report.bodyText.includes('last initial'), false);
  });
  check('privacy copy matches the page', () => {
    assert.equal(report.bodyText.includes('advertising providers'), false);
    assert.match(report.bodyText, /does not load advertising tags/);
    assert.match(report.bodyText, /Google Analytics/);
    assert.match(report.bodyText, /short summary of each of the last 10 results/);
    assert.match(report.bodyText, /crypto\.getRandomValues\(\)/);
    assert.match(report.bodyText, /Math\.random\(\)/);
    assert.match(report.bodyText, /Clear empties only the text box/);
    assert.match(report.bodyText, /30 lists/);
    assert.match(report.bodyText, /500 items/);
    assert.match(report.bodyText, /120 characters/);
    assert.match(report.bodyText, /60 characters/);
  });
  check('hub blurbs stay on tasks', () => {
    const home = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
    const tools = fs.readFileSync(path.join(PUBLIC, 'tools/index.html'), 'utf8');
    assert.match(home, /A count below 1 picks one item, and a count past the end of the list returns every item/);
    assert.match(tools, /A count below 1 picks one item, and a count past the end of the list returns every item/);
    for (const html of [home, tools]) {
      const card = html.slice(html.indexOf('/tools/list-randomizer/'), html.indexOf('/tools/list-randomizer/') + 900);
      assert.equal(/Math\.floor|rejection sampling|\.slice\(/.test(card), false);
    }
  });

  await page.evaluate(() => document.getElementById('copy-result-btn').click());
  await page.locator('.toast').last().waitFor();
  const earlyToast = await page.locator('.toast').last().innerText();
  const earlyCopies = namedEvents(await gaEvents(page), 'copy_result_clicked');
  check('copy before a result does not track', () => {
    assert.equal(earlyToast, 'Randomize a list first.');
    assert.equal(earlyCopies.length, 0);
  });

  await page.locator('#list-input').fill('Monday\nSmith, Jordan\nWednesday');
  await page.locator('#generate-btn').click();
  await page.locator('#result-display').waitFor({ state: 'visible' });
  const shareNoteText = await page.locator('#result-share-note').textContent();
  check('share note keeps original wording and limits cancel to AbortError', () => {
    assert.equal(shareNoteText, 'Copy and Download .txt use the current result, one item per line. Share is a separate action you start: it sends that result and the link to this page through the browser share sheet. If this browser has no share sheet, Share copies both. If the browser returns AbortError, closing the share sheet does nothing else. If sharing fails for another reason, the page says share failed and copies both when the clipboard allows it.');
  });
  const numberedItems = await page.locator('.result-item').allTextContents();
  const numberedBadges = await page.locator('.result-list-item .num').count();
  const numberedCopy = numberedItems.map((item, index) => (index + 1) + '. ' + item).join('\n');
  const numberedOn = await page.locator('#number-results').isChecked();
  const toolUsed = namedEvents(await gaEvents(page), 'tool_used');
  check('tool_used fires for a shuffle without list text', () => {
    assert.equal(toolUsed.length, 1);
    assert.equal(toolUsed[0].tool_name, 'list_randomizer');
    assert.equal(toolUsed[0].mode, 'shuffle');
    assertNoListPayload(toolUsed[0], ['Monday', 'Smith', 'Jordan', 'Wednesday']);
  });
  check('numbered display', () => {
    assert.equal(numberedBadges, numberedItems.length);
    assert.equal(numberedOn, true);
  });

  for (const selector of ['#list-input', '#generate-btn', '#copy-result-btn', '#download-btn', '#share-btn', '#clear-input-btn']) {
    await scrollBelowHeader(page, selector);
    const box = await page.locator(selector).boundingBox();
    check('desktop ' + selector + ' is in view', () => {
      assert.ok(box, selector);
      assert.ok(box.x >= 0 && box.y >= 60 && box.y < 900, selector + ' y=' + box.y);
      assert.ok(box.x + box.width <= 1281, selector + ' right=' + (box.x + box.width));
    });
  }

  const copiesBefore = (await copyCallCount(page));
  await page.locator('#copy-result-btn').click();
  await page.waitForFunction((expected) => navigator.clipboard.readText().then((text) => text === expected), numberedCopy);
  await page.waitForFunction((start) => window.__copyCalls.length > start, copiesBefore);
  const copiedNumbered = await page.evaluate(() => navigator.clipboard.readText());
  const domText = await page.locator('#result-content').evaluate((el) => el.textContent);
  const copyEvents = namedEvents(await gaEvents(page), 'copy_result_clicked');
  check('copy is newline-separated and numbered', () => {
    assert.equal(copiedNumbered, numberedCopy);
    assert.equal(copiedNumbered.includes('\n'), true);
    assert.equal(domText.includes('\n'), false);
    assert.notEqual(copiedNumbered, domText.trim());
    assert.equal(copiedNumbered.includes('Smith, Jordan'), true);
  });
  check('copy_result_clicked fires once for a valid copy', () => {
    assert.equal(copyEvents.length, 1);
    assert.equal(copyEvents[0].tool_name, 'list_randomizer');
    assert.equal(copyEvents[0].copy_target, 'result-content');
    assertNoListPayload(copyEvents[0], ['Monday', 'Smith', 'Jordan', 'Wednesday']);
  });

  const eventsBeforeDownload = copyEvents.length;
  const [numberedDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#download-btn').click()
  ]);
  const numberedFile = fs.readFileSync(await numberedDownload.path(), 'utf8');
  const eventsAfterDownload = namedEvents(await gaEvents(page), 'copy_result_clicked').length;
  check('download .txt numbered does not track copy', () => {
    assert.equal(numberedDownload.suggestedFilename(), 'randomized-list.txt');
    assert.equal(numberedFile, numberedCopy + '\n');
    assert.equal(eventsAfterDownload, eventsBeforeDownload);
  });

  await page.locator('#number-results').uncheck();
  const plainItems = await page.locator('.result-item').allTextContents();
  const plainBadges = await page.locator('.result-list-item .num').count();
  await page.locator('#copy-result-btn').click();
  await page.waitForFunction((expected) => navigator.clipboard.readText().then((text) => text === expected), plainItems.join('\n'));
  const copiedPlain = await page.evaluate(() => navigator.clipboard.readText());
  const plainCopyEvents = namedEvents(await gaEvents(page), 'copy_result_clicked');
  check('plain copy and display match', () => {
    assert.equal(plainBadges, 0);
    assert.deepEqual(plainItems, numberedItems);
    assert.equal(copiedPlain, plainItems.join('\n'));
    assert.equal(copiedPlain.includes('1. '), false);
    assert.equal(plainCopyEvents.length, 2);
    assert.equal(plainCopyEvents[1].tool_name, 'list_randomizer');
    assertNoListPayload(plainCopyEvents[1], ['Monday', 'Smith', 'Jordan', 'Wednesday']);
  });

  const [plainDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#download-btn').click()
  ]);
  const plainFile = fs.readFileSync(await plainDownload.path(), 'utf8');
  check('download .txt plain does not track copy', () => {
    assert.equal(plainFile, plainItems.join('\n') + '\n');
  });
  const afterPlainDownload = namedEvents(await gaEvents(page), 'copy_result_clicked').length;
  check('plain download event count', () => {
    assert.equal(afterPlainDownload, 2);
  });

  await clearToasts(page);
  await page.evaluate(() => navigator.clipboard.writeText('UNTOUCHED'));
  const callsBeforeShare = await copyCallCount(page);
  await page.evaluate(() => {
    window.__shared = null;
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: (data) => {
        window.__shared = data;
        return Promise.resolve();
      }
    });
  });
  await page.locator('#share-btn').click();
  await page.locator('.toast').last().waitFor();
  const shared = await page.evaluate(() => window.__shared);
  const shareToast = await page.locator('.toast').last().innerText();
  const clipboardAfterShare = await page.evaluate(() => navigator.clipboard.readText());
  const callsAfterShare = await copyCallCount(page);
  check('share success sends the result and link', () => {
    assert.equal(shared.text, plainItems.join('\n'));
    assert.equal(shared.url, page.url());
    assert.equal(shared.title, 'List Randomizer');
    assert.equal(shareToast, 'Shared.');
    assert.equal(clipboardAfterShare, 'UNTOUCHED');
    assert.equal(callsAfterShare, callsBeforeShare);
  });
  const copyAfterShare = namedEvents(await gaEvents(page), 'copy_result_clicked').length;
  check('share success does not track copy', () => {
    assert.equal(copyAfterShare, 2);
  });

  await clearToasts(page);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: () => Promise.reject(Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' }))
    });
  });
  const callsBeforeAbort = await copyCallCount(page);
  await page.locator('#share-btn').click();
  await page.waitForTimeout(250);
  const abortToasts = await page.locator('.toast').allInnerTexts();
  const clipboardAfterAbort = await page.evaluate(() => navigator.clipboard.readText());
  const callsAfterAbort = await copyCallCount(page);
  check('share cancel does not error or copy', () => {
    assert.deepEqual(abortToasts, []);
    assert.equal(clipboardAfterAbort, 'UNTOUCHED');
    assert.equal(callsAfterAbort, callsBeforeAbort);
  });
  const copyAfterAbort = namedEvents(await gaEvents(page), 'copy_result_clicked').length;
  check('share cancel does not track copy', () => {
    assert.equal(copyAfterAbort, 2);
  });

  await clearToasts(page);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: undefined });
  });
  await page.locator('#share-btn').click();
  const shareExpected = plainItems.join('\n') + '\n\n' + page.url();
  await page.waitForFunction((expected) => navigator.clipboard.readText().then((text) => text === expected), shareExpected);
  const unsupportedToast = await page.locator('.toast').last().innerText();
  check('unsupported share copies the result and link', () => {
    assert.equal(unsupportedToast, 'Copied the result and page link.');
  });
  const copiedFallback = await page.evaluate(() => navigator.clipboard.readText());
  check('unsupported share clipboard text', () => {
    assert.equal(copiedFallback, shareExpected);
    assert.equal(unsupportedToast.includes('Shared'), false);
  });
  const copyAfterUnsupported = namedEvents(await gaEvents(page), 'copy_result_clicked').length;
  check('unsupported share does not track copy', () => {
    assert.equal(copyAfterUnsupported, 2);
  });

  await clearToasts(page);
  await page.evaluate(() => navigator.clipboard.writeText('UNTOUCHED'));
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: () => Promise.reject(Object.assign(new Error('share failed'), { name: 'NotAllowedError' }))
    });
  });
  await page.locator('#share-btn').click();
  await page.waitForFunction((expected) => navigator.clipboard.readText().then((text) => text === expected), shareExpected);
  const failedToast = await page.locator('.toast').last().innerText();
  const shareButtonText = await page.locator('#share-btn').innerText();
  check('non-abort share failure explains the failure and copies', () => {
    assert.equal(failedToast, 'Share failed. Copied the result and page link.');
    assert.equal(shareButtonText, 'Share');
    assert.equal(failedToast.includes('Shared.'), false);
  });
  const copyAfterFailure = namedEvents(await gaEvents(page), 'copy_result_clicked').length;
  check('failed share does not track copy', () => {
    assert.equal(copyAfterFailure, 2);
  });

  await clearToasts(page);
  await page.evaluate(() => navigator.clipboard.writeText('UNTOUCHED'));
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: undefined });
    navigator.clipboard.writeText = () => Promise.reject(new Error('clipboard blocked'));
    document.execCommand = () => false;
  });
  await page.locator('#share-btn').click();
  await page.locator('.toast').last().waitFor();
  const unsupportedFailToast = await page.locator('.toast').last().innerText();
  const clipboardAfterUnsupportedFail = await page.evaluate(() => navigator.clipboard.readText());
  check('unsupported share reports clipboard failure without a success message', () => {
    assert.equal(unsupportedFailToast, 'Could not copy the result and page link.');
    assert.equal(unsupportedFailToast.includes('Copied the result and page link.'), false);
    assert.equal(unsupportedFailToast.includes('Shared.'), false);
    assert.equal(clipboardAfterUnsupportedFail, 'UNTOUCHED');
  });

  await clearToasts(page);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: () => Promise.reject(Object.assign(new Error('share failed'), { name: 'NotAllowedError' }))
    });
    navigator.clipboard.writeText = () => Promise.reject(new Error('clipboard blocked'));
    document.execCommand = () => false;
  });
  await page.locator('#share-btn').click();
  await page.locator('.toast').last().waitFor();
  const failedCopyToast = await page.locator('.toast').last().innerText();
  const clipboardAfterFailedCopy = await page.evaluate(() => navigator.clipboard.readText());
  check('non-abort share failure reports clipboard failure without a success message', () => {
    assert.equal(failedCopyToast, 'Share failed. Could not copy the result and page link.');
    assert.equal(failedCopyToast.includes('Copied the result and page link.'), false);
    assert.equal(failedCopyToast.includes('Shared.'), false);
    assert.equal(clipboardAfterFailedCopy, 'UNTOUCHED');
  });
  await spyClipboard(page);
  await page.evaluate(() => {
    document.execCommand = Document.prototype.execCommand
      ? Document.prototype.execCommand.bind(document)
      : document.execCommand;
  });

  await page.locator('#list-mode').selectOption('pick');
  await page.locator('#list-input').fill('A\nB\nC\nD');
  const pickCases = [
    ['', 1, 'Pick count adjusted from blank to 1; 1 item randomly selected from 4 entries.', true],
    ['0', 1, 'Pick count adjusted from 0 to 1; 1 item randomly selected from 4 entries.', true],
    ['-1', 1, 'Pick count adjusted from -1 to 1; 1 item randomly selected from 4 entries.', true],
    ['0.5', 1, 'Pick count adjusted from 0.5 to 1; 1 item randomly selected from 4 entries.', true],
    ['1', 1, '1 item randomly selected from 4 entries.', false],
    ['2', 2, '2 items randomly selected from 4 entries.', false],
    ['2.0', 2, '2 items randomly selected from 4 entries.', false],
    ['2.7', 2, 'Pick count adjusted from 2.7 to 2; 2 items randomly selected from 4 entries.', true],
    ['4', 4, '4 items randomly selected from 4 entries.', false],
    ['99', 4, 'Pick count adjusted from 99 to 4; 4 items randomly selected from 4 entries.', true]
  ];
  for (const [raw, expected, statusText, adjusted] of pickCases) {
    await page.locator('#pick-count').evaluate((el, value) => { el.value = value; }, raw);
    await page.locator('#generate-btn').click();
    await page.waitForFunction((expectedStatus) => {
      const summary = document.querySelector('#input-summary').textContent || '';
      return summary.includes(expectedStatus);
    }, statusText);
    const count = await page.locator('.result-item').count();
    const summary = await page.locator('#input-summary').innerText();
    check('pick ' + (raw === '' ? 'empty' : raw) + ' returns ' + expected, () => {
      assert.equal(count, expected);
      assert.equal(summary.includes(statusText), true);
      assert.equal(summary.includes('adjusted'), adjusted);
      assert.equal(summary.includes('floored'), false);
      assert.equal(summary.includes('clamped'), false);
    });
  }

  await page.locator('#remove-duplicates').uncheck();
  await page.locator('#list-input').fill('A\nA\nB\nC');
  await page.locator('#pick-count').evaluate((el) => { el.value = '2'; });
  await page.locator('#generate-btn').click();
  await page.waitForFunction(() => (document.querySelector('#input-summary').textContent || '').includes('2 items randomly selected from 4 entries.'));
  const keptDuplicateCount = await page.locator('.result-item').count();
  const keptDuplicateSummary = await page.locator('#input-summary').innerText();
  check('kept duplicate lines count as separate Pick N entries', () => {
    assert.equal(keptDuplicateCount, 2);
    assert.match(keptDuplicateSummary, /4 non-empty entries used; duplicates kept/);
    assert.match(keptDuplicateSummary, /2 items randomly selected from 4 entries/);
  });

  await page.locator('#remove-duplicates').check();
  await page.locator('#list-input').fill('A\nA\nB\nC');
  await page.locator('#pick-count').evaluate((el) => { el.value = '2'; });
  await page.locator('#generate-btn').click();
  await page.waitForFunction(() => (document.querySelector('#input-summary').textContent || '').includes('2 items randomly selected from 3 entries.'));
  const dedupedPickCount = await page.locator('.result-item').count();
  const dedupedPickSummary = await page.locator('#input-summary').innerText();
  check('Pick N uses the post-dedupe entry count', () => {
    assert.equal(dedupedPickCount, 2);
    assert.match(dedupedPickSummary, /1 exact duplicate removed; 3 used/);
    assert.match(dedupedPickSummary, /2 items randomly selected from 3 entries/);
  });
  await page.locator('#remove-duplicates').uncheck();

  await clearToasts(page);
  const summaryBeforeRejects = await page.locator('#input-summary').innerText();
  const resultsBeforeRejects = await page.locator('.result-item').allTextContents();
  await page.locator('#list-input').fill('');
  await page.locator('#generate-btn').click();
  await page.locator('.toast').last().waitFor();
  const emptyPickToast = await page.locator('.toast').last().innerText();
  const summaryAfterEmptyPick = await page.locator('#input-summary').innerText();
  const resultsAfterEmptyPick = await page.locator('.result-item').allTextContents();
  await clearToasts(page);
  await page.locator('#list-input').fill('OnlyOne');
  await page.locator('#generate-btn').click();
  await page.locator('.toast').last().waitFor();
  const singlePickToast = await page.locator('.toast').last().innerText();
  const summaryAfterSinglePick = await page.locator('#input-summary').innerText();
  const resultsAfterSinglePick = await page.locator('.result-item').allTextContents();
  check('empty and single-entry Pick N lists do not generate a result or status', () => {
    assert.equal(emptyPickToast, 'Enter some items first.');
    assert.equal(singlePickToast, 'Add at least 2 items.');
    assert.equal(summaryAfterEmptyPick, summaryBeforeRejects);
    assert.equal(summaryAfterSinglePick, summaryBeforeRejects);
    assert.deepEqual(resultsAfterEmptyPick, resultsBeforeRejects);
    assert.deepEqual(resultsAfterSinglePick, resultsBeforeRejects);
    assert.equal(summaryAfterSinglePick.includes('randomly selected from 1 entry'), false);
  });

  await clearToasts(page);
  await page.locator('#list-mode').selectOption('pick');
  await page.locator('#remove-duplicates').check();
  const summaryBeforeDedupePick = await page.locator('#input-summary').innerText();
  const resultsBeforeDedupePick = await page.locator('.result-item').allTextContents();
  const toolBeforeDedupePick = namedEvents(await gaEvents(page), 'tool_used').length;
  await page.locator('#list-input').fill('Ann\nAnn');
  await page.locator('#generate-btn').click();
  await page.locator('.toast').last().waitFor();
  const dedupePickToast = await page.locator('.toast').last().innerText();
  const summaryAfterDedupePick = await page.locator('#input-summary').innerText();
  const resultsAfterDedupePick = await page.locator('.result-item').allTextContents();
  const toolAfterDedupePick = namedEvents(await gaEvents(page), 'tool_used').length;
  await page.locator('#remove-duplicates').uncheck();
  check('Pick N dedupe to one valid entry does not generate a result, status, or tool_used', () => {
    assert.equal(dedupePickToast, 'Add at least 2 items.');
    assert.equal(summaryAfterDedupePick, summaryBeforeDedupePick);
    assert.deepEqual(resultsAfterDedupePick, resultsBeforeDedupePick);
    assert.equal(toolAfterDedupePick, toolBeforeDedupePick);
    assert.equal(summaryAfterDedupePick.includes('randomly selected'), true);
  });

  const toolBeforeRejects = namedEvents(await gaEvents(page), 'tool_used').length;
  await page.locator('#list-mode').selectOption('shuffle');
  await page.locator('#list-input').fill('');
  await page.locator('#generate-btn').click();
  await page.locator('.toast').last().waitFor();
  const emptyToast = await page.locator('.toast').last().innerText();
  await page.locator('#list-input').fill('OnlyOne');
  await page.locator('#generate-btn').click();
  await page.locator('.toast').last().waitFor();
  const singleToast = await page.locator('.toast').last().innerText();
  await page.locator('#remove-duplicates').check();
  await page.locator('#list-input').fill('Ann\nAnn');
  await page.locator('#generate-btn').click();
  await page.locator('.toast').last().waitFor();
  const dedupeToast = await page.locator('.toast').last().innerText();
  await page.locator('#remove-duplicates').uncheck();
  const toolAfterRejects = namedEvents(await gaEvents(page), 'tool_used').length;
  check('empty, single, and deduped lists do not shuffle', () => {
    assert.equal(emptyToast, 'Enter some items first.');
    assert.equal(singleToast, 'Add at least 2 items.');
    assert.equal(dedupeToast, 'Add at least 2 items.');
    assert.equal(toolAfterRejects, toolBeforeRejects);
  });

  await page.locator('#list-input').fill('One\nTwo\nThree\nFour\nFive\nSix');
  await page.locator('#generate-btn').click();
  await page.waitForFunction(() => (document.querySelector('#input-summary').textContent || '').includes('6 non-empty'));
  const sixItems = await page.locator('.result-item').allTextContents();
  const historyValue = await page.evaluate(() => {
    const key = 'lr_history_' + window.location.pathname.replace(/\//g, '_');
    const history = JSON.parse(localStorage.getItem(key) || '[]');
    return history[0] ? history[0].value : '';
  });
  check('recent results stores a short summary', () => {
    assert.equal(historyValue, sixItems.slice(0, 5).join(', ') + '...');
    assert.equal(historyValue.length <= 200, true);
    assert.notEqual(historyValue, sixItems.join('\n'));
  });

  await page.locator('#list-input').fill('Ada\nBea\nCal');
  await page.locator('[data-lr-action="save"]').click();
  await page.locator('.lr-lists-popover input').fill('QA Roster');
  await page.locator('.lr-lists-popover [data-act="save"]').click();
  await page.locator('.lr-lists-source-bar').waitFor({ state: 'visible' });
  const savedEvents = namedEvents(await gaEvents(page), 'list_saved');
  const loadedBar = await page.locator('.lr-lists-source-bar').innerText();
  check('my lists save keeps the roster and tracks without names', () => {
    assert.match(loadedBar, /QA Roster/);
    assert.equal(/edited/i.test(loadedBar), false);
    assert.ok(savedEvents.some((event) => event.tool_name === 'list_randomizer'));
    for (const event of savedEvents) assertNoListPayload(event, ['Ada', 'Bea', 'Cal', 'QA Roster']);
  });
  const storedAfterSave = await savedRoster(page);
  check('saved list items', () => {
    assert.deepEqual(storedAfterSave, ['Ada', 'Bea', 'Cal']);
  });

  const historyBeforeClear = await page.locator('.history-list').innerText();
  await page.locator('#clear-input-btn').click();
  const cleared = await page.locator('#list-input').inputValue();
  const editedBar = await page.locator('.lr-lists-source-bar').innerText();
  const storedAfterClear = await savedRoster(page);
  const historyAfterClear = await page.locator('.history-list').innerText();
  check('clear empties the box without deleting the saved list or history', () => {
    assert.equal(cleared, '');
    assert.match(editedBar, /edited/i);
    assert.deepEqual(storedAfterClear, ['Ada', 'Bea', 'Cal']);
    assert.equal(historyAfterClear, historyBeforeClear);
  });

  await page.locator('.preset-btn', { hasText: 'Weekdays' }).click();
  await page.waitForFunction(() => document.querySelector('#list-input').value.startsWith('Monday'));
  const presetValue = await page.locator('#list-input').inputValue();
  const presetBar = await page.locator('.lr-lists-source-bar').innerText();
  const storedAfterPreset = await savedRoster(page);
  check('preset replaces the box and leaves the saved list', () => {
    assert.match(presetValue, /^Monday\nTuesday\n/);
    assert.match(presetBar, /edited/i);
    assert.match(presetBar, /QA Roster/);
    assert.deepEqual(storedAfterPreset, ['Ada', 'Bea', 'Cal']);
  });

  await page.locator('[data-lr-action="picker"]').click();
  await page.locator('.lr-lists-picker [data-load]').click();
  await page.waitForFunction(() => document.querySelector('#list-input').value.includes('Ada'));
  const reloaded = await page.locator('#list-input').inputValue();
  const reloadedBar = await page.locator('.lr-lists-source-bar').innerText();
  const loadedEvents = namedEvents(await gaEvents(page), 'list_loaded');
  check('my lists load restores the saved roster', () => {
    assert.equal(reloaded, 'Ada\nBea\nCal');
    assert.match(reloadedBar, /QA Roster/);
    assert.equal(/edited/i.test(reloadedBar), false);
    assert.ok(loadedEvents.some((event) => event.tool_name === 'list_randomizer'));
    for (const event of loadedEvents) assertNoListPayload(event, ['Ada', 'Bea', 'Cal', 'QA Roster']);
  });

  await page.locator('.faq-section .faq-question').first().click();
  await page.waitForFunction(() => document.querySelector('.faq-section .faq-question').getAttribute('aria-expanded') === 'true');
  const expanded = await page.locator('.faq-section .faq-question').first().getAttribute('aria-expanded');
  check('desktop faq opens', () => {
    assert.equal(expanded, 'true');
  });

  await context.close();

  const mobileBag = { blocked: [], leaked: [] };
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await mobile.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  const mobilePage = await mobile.newPage();
  await installGaGuard(mobilePage, mobileBag);
  await mobilePage.goto(base + '/tools/list-randomizer/', { waitUntil: 'domcontentloaded' });
  await spyClipboard(mobilePage);
  await mobilePage.locator('#list-input').fill('North\nSouth\nEast');
  await mobilePage.locator('#number-results').uncheck();
  await mobilePage.locator('#generate-btn').click();
  await mobilePage.locator('#result-display').waitFor({ state: 'visible' });
  const mobileItems = await mobilePage.locator('.result-item').allTextContents();
  const mobileBadges = await mobilePage.locator('.result-list-item .num').count();
  await mobilePage.locator('#copy-result-btn').click();
  await mobilePage.waitForFunction((expected) => navigator.clipboard.readText().then((text) => text === expected), mobileItems.join('\n'));
  const mobileCopied = await mobilePage.evaluate(() => navigator.clipboard.readText());
  const mobileCopyEvents = namedEvents(await gaEvents(mobilePage), 'copy_result_clicked');
  const mobileTool = namedEvents(await gaEvents(mobilePage), 'tool_used');
  for (const selector of ['#list-input', '#generate-btn', '#copy-result-btn', '#download-btn', '#share-btn', '#clear-input-btn']) {
    await scrollBelowHeader(mobilePage, selector);
    const box = await mobilePage.locator(selector).boundingBox();
    check('mobile ' + selector + ' is in view', () => {
      assert.ok(box, selector);
      assert.ok(box.x >= 0 && box.y >= 60 && box.y < 844, selector + ' y=' + box.y);
      assert.ok(box.x + box.width <= 391, selector + ' right=' + (box.x + box.width));
    });
  }
  check('mobile numbered-off copy matches the display', () => {
    assert.equal(mobileBadges, 0);
    assert.equal(mobileCopied, mobileItems.join('\n'));
    assert.equal(mobileCopyEvents.length, 1);
    assert.equal(mobileCopyEvents[0].tool_name, 'list_randomizer');
    assertNoListPayload(mobileCopyEvents[0], ['North', 'South', 'East']);
    assert.equal(mobileTool.length, 1);
    assert.equal(mobileTool[0].tool_name, 'list_randomizer');
  });
  await mobilePage.locator('.faq-section .faq-question').nth(3).click();
  await mobilePage.waitForFunction(() => document.querySelectorAll('.faq-section .faq-question')[3].getAttribute('aria-expanded') === 'true');
  const mobileFaq = await mobilePage.locator('.faq-section .faq-question').nth(3).getAttribute('aria-expanded');
  check('mobile faq opens', () => {
    assert.equal(mobileFaq, 'true');
  });
  gaBag.blocked.push(...mobileBag.blocked);
  gaBag.leaked.push(...mobileBag.leaked);
  await mobile.close();

  const PRO_CONTEXT_COPY = {
    title: 'Working with the same people regularly?',
    body: 'Save your rosters in one cloud workspace. Use them across devices for team activities, wheels and fair draws.',
    cta: 'Explore Pro Workspace',
    dismiss: 'Not now',
    note: 'My Lists remains free on this browser.'
  };
  const PII_TOKENS = ['PiiTokenAlice', 'PiiTokenBob', 'pii.user@example.test'];

  function contextEvents(all, name) {
    return namedEvents(all, name);
  }

  function assertContextPayload(payload, tokens) {
    assert.equal(payload.placement, 'post_result');
    assert.equal(payload.source_page, '/tools/list-randomizer/');
    assert.equal(payload.tool, 'list_randomizer');
    assertNoListPayload(payload, tokens);
    const blob = JSON.stringify(payload);
    for (const token of tokens) {
      assert.equal(blob.includes(token), false, 'context payload leaked ' + token);
    }
    assert.equal(Object.prototype.hasOwnProperty.call(payload, 'entry'), false);
    assert.equal(String(payload.page_location || '').includes('entry='), false);
  }

  async function promptBoxRatio(page) {
    return page.locator('#lr-pro-context').evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const visible = Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0));
      return rect.height ? visible / rect.height : 0;
    });
  }

  const contextBag = { blocked: [], leaked: [] };
  const contextDesk = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const contextPage = await contextDesk.newPage();
  await installGaGuard(contextPage, contextBag);
  await contextPage.goto(base + '/tools/list-randomizer/', { waitUntil: 'domcontentloaded' });
  const seoSnapshot = await contextPage.evaluate(() => ({
    title: document.title,
    h1: document.querySelector('h1') && document.querySelector('h1').textContent.trim(),
    opening: document.querySelector('#opening-answer') && document.querySelector('#opening-answer').textContent.trim()
  }));
  check('SEO title, H1, and opening stay unchanged', () => {
    assert.equal(seoSnapshot.title, 'List Randomizer: Shuffle Any List Into Random Order Online');
    assert.equal(seoSnapshot.h1, 'List Randomizer');
    assert.equal(seoSnapshot.opening, OPENING);
  });
  await contextPage.locator('#list-input').fill('OnlyOne');
  await contextPage.locator('#generate-btn').click();
  await contextPage.waitForTimeout(200);
  const hiddenAfterInvalid = await contextPage.locator('#lr-pro-context').isHidden();
  check('invalid generate does not reveal the pro context prompt', () => {
    assert.equal(hiddenAfterInvalid, true);
  });
  await contextPage.locator('#list-input').fill(PII_TOKENS.join('\n'));
  await contextPage.locator('#generate-btn').click();
  await contextPage.locator('#result-display').waitFor({ state: 'visible' });
  const promptAfterGenerate = await contextPage.locator('#lr-pro-context').evaluate((el) => ({
    hidden: el.hidden,
    title: (el.querySelector('.lr-pro-context-title') || {}).textContent || '',
    body: (el.querySelector('.lr-pro-context-body') || {}).textContent || '',
    cta: (el.querySelector('#lr-pro-context-cta') || {}).textContent || '',
    href: (el.querySelector('#lr-pro-context-cta') || {}).getAttribute('href') || '',
    dismiss: (el.querySelector('#lr-pro-context-dismiss') || {}).textContent || '',
    note: (el.querySelector('.lr-pro-context-note') || {}).textContent || '',
    afterActions: !!(el.previousElementSibling && el.previousElementSibling.classList.contains('result-actions')),
    navDesktop: (document.querySelector('.nav-pro-desktop') || {}).textContent || '',
    focused: document.activeElement && document.activeElement.id
  }));
  check('pro context prompt appears after first successful generate with exact copy', () => {
    assert.equal(promptAfterGenerate.hidden, false);
    assert.equal(promptAfterGenerate.title, PRO_CONTEXT_COPY.title);
    assert.equal(promptAfterGenerate.body, PRO_CONTEXT_COPY.body);
    assert.equal(promptAfterGenerate.cta, PRO_CONTEXT_COPY.cta);
    assert.equal(promptAfterGenerate.href, '/pro/');
    assert.equal(promptAfterGenerate.dismiss, PRO_CONTEXT_COPY.dismiss);
    assert.equal(promptAfterGenerate.note, PRO_CONTEXT_COPY.note);
    assert.equal(promptAfterGenerate.afterActions, true);
    assert.equal(promptAfterGenerate.focused === 'lr-pro-context-cta' || promptAfterGenerate.focused === 'lr-pro-context-dismiss', false);
  });
  await contextPage.waitForSelector('.nav-pro-desktop', { timeout: 5000 });
  const navAfterGenerate = await contextPage.locator('.nav-pro-desktop').evaluate((el) => ({
    text: el.textContent.replace(/\s+/g, ' ').trim(),
    href: el.getAttribute('href')
  }));
  check('header Try Pro Free stays intact', () => {
    assert.equal(navAfterGenerate.text, 'Try Pro Free');
    assert.equal(navAfterGenerate.href, '/pro/?entry=nav');
  });

  await contextPage.evaluate(() => window.scrollTo(0, 0));
  await contextPage.waitForTimeout(250);
  const earlyImpressions = contextEvents(await gaEvents(contextPage), 'pro_context_impression');
  const earlyRatio = await promptBoxRatio(contextPage);
  check('pro_context_impression does not fire before 50% visibility for 1s', () => {
    assert.equal(earlyImpressions.length, 0, 'ratio=' + earlyRatio);
  });

  await contextPage.locator('#lr-pro-context').scrollIntoViewIfNeeded();
  await contextPage.waitForTimeout(400);
  const midImpressions = contextEvents(await gaEvents(contextPage), 'pro_context_impression');
  check('pro_context_impression waits a full second in view', () => {
    assert.equal(midImpressions.length, 0);
  });
  await contextPage.waitForTimeout(800);
  const impressions = contextEvents(await gaEvents(contextPage), 'pro_context_impression');
  const visibleRatio = await promptBoxRatio(contextPage);
  check('pro_context_impression fires once after >=50% visible for 1s', () => {
    assert.ok(visibleRatio >= 0.5, 'ratio=' + visibleRatio);
    assert.equal(impressions.length, 1);
    assertContextPayload(impressions[0], PII_TOKENS);
  });
  await contextPage.locator('#again-btn').click();
  await contextPage.locator('#result-display').waitFor({ state: 'visible' });
  await contextPage.locator('#lr-pro-context').scrollIntoViewIfNeeded();
  await contextPage.waitForTimeout(1200);
  const impressionsAfterAgain = contextEvents(await gaEvents(contextPage), 'pro_context_impression');
  const stillVisible = await contextPage.locator('#lr-pro-context').isVisible();
  check('prompt stays visible on re-generate and impression stays once per session', () => {
    assert.equal(stillVisible, true);
    assert.equal(impressionsAfterAgain.length, 1);
  });

  await contextPage.locator('#lr-pro-context-dismiss').click();
  const afterDismiss = await contextPage.evaluate(() => ({
    hidden: document.getElementById('lr-pro-context').hidden,
    stored: sessionStorage.getItem('lr_pro_context_dismissed_list_randomizer'),
    focused: document.activeElement && document.activeElement.id
  }));
  const dismissEvents = contextEvents(await gaEvents(contextPage), 'pro_context_dismiss');
  check('pro_context_dismiss hides the prompt for the session', () => {
    assert.equal(afterDismiss.hidden, true);
    assert.equal(afterDismiss.stored, '1');
    assert.equal(afterDismiss.focused, 'again-btn');
    assert.equal(dismissEvents.length, 1);
    assertContextPayload(dismissEvents[0], PII_TOKENS);
  });
  await contextPage.locator('#generate-btn').click();
  await contextPage.locator('#result-display').waitFor({ state: 'visible' });
  const hiddenAfterRegen = await contextPage.locator('#lr-pro-context').isHidden();
  check('dismissed prompt stays hidden after re-generate', () => {
    assert.equal(hiddenAfterRegen, true);
  });
  await contextPage.reload({ waitUntil: 'domcontentloaded' });
  await contextPage.locator('#list-input').fill(PII_TOKENS.join('\n'));
  await contextPage.locator('#generate-btn').click();
  await contextPage.locator('#result-display').waitFor({ state: 'visible' });
  const hiddenAfterReload = await contextPage.locator('#lr-pro-context').isHidden();
  check('session dismiss survives reload', () => {
    assert.equal(hiddenAfterReload, true);
  });
  gaBag.blocked.push(...contextBag.blocked);
  gaBag.leaked.push(...contextBag.leaked);
  await contextDesk.close();

  const clickBag = { blocked: [], leaked: [] };
  const clickCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const clickPage = await clickCtx.newPage();
  await installGaGuard(clickPage, clickBag);
  await clickPage.goto(base + '/tools/list-randomizer/', { waitUntil: 'domcontentloaded' });
  await clickPage.locator('#list-input').fill(PII_TOKENS.join('\n'));
  await clickPage.locator('#generate-btn').click();
  await clickPage.locator('#lr-pro-context').waitFor({ state: 'visible' });
  const ctaHref = await clickPage.locator('#lr-pro-context-cta').getAttribute('href');
  await clickPage.locator('#lr-pro-context-cta').evaluate((el) => {
    el.addEventListener('click', (event) => event.preventDefault(), { once: true });
  });
  await clickPage.locator('#lr-pro-context-cta').click();
  const clickEvents = contextEvents(await gaEvents(clickPage), 'pro_context_click');
  const clickUrl = clickPage.url();
  check('pro_context_click fires on CTA and opens /pro/ with no list data', () => {
    assert.equal(ctaHref, '/pro/');
    assert.equal(clickEvents.length, 1);
    assertContextPayload(clickEvents[0], PII_TOKENS);
    assert.equal(new URL(clickUrl).pathname, '/tools/list-randomizer/');
    assert.equal(new URL(clickUrl).search, '');
    for (const token of PII_TOKENS) assert.equal(clickUrl.includes(token), false);
  });
  await clickPage.locator('#lr-pro-context-cta').click();
  await clickPage.waitForURL((url) => url.pathname === '/pro/' || url.pathname === '/pro');
  const landed = clickPage.url();
  check('CTA navigates to /pro/ without query params or list data', () => {
    assert.equal(new URL(landed).pathname.replace(/\/$/, '') || '/', '/pro');
    assert.equal(new URL(landed).search, '');
    for (const token of PII_TOKENS) assert.equal(landed.includes(token), false);
  });
  gaBag.blocked.push(...clickBag.blocked);
  gaBag.leaked.push(...clickBag.leaked);
  await clickCtx.close();

  async function setPageVisibility(page, state) {
    await page.evaluate((next) => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get() { return next; }
      });
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get() { return next !== 'visible'; }
      });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  }

  const visBag = { blocked: [], leaked: [] };
  const visCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const visPage = await visCtx.newPage();
  await installGaGuard(visPage, visBag);
  await visPage.goto(base + '/tools/list-randomizer/', { waitUntil: 'domcontentloaded' });
  await visPage.locator('#list-input').fill(PII_TOKENS.join('\n'));
  await visPage.locator('#generate-btn').click();
  await visPage.locator('#lr-pro-context').waitFor({ state: 'visible' });
  await visPage.locator('#lr-pro-context').scrollIntoViewIfNeeded();
  await visPage.waitForTimeout(250);
  await setPageVisibility(visPage, 'hidden');
  await visPage.waitForTimeout(1200);
  const hiddenImpressions = contextEvents(await gaEvents(visPage), 'pro_context_impression');
  const hiddenState = await visPage.evaluate(() => document.visibilityState);
  check('hidden tab does not accumulate impression time after 1000ms', () => {
    assert.equal(hiddenState, 'hidden');
    assert.equal(hiddenImpressions.length, 0);
  });
  await setPageVisibility(visPage, 'visible');
  await visPage.waitForTimeout(400);
  const visMidImpressions = contextEvents(await gaEvents(visPage), 'pro_context_impression');
  check('returning to a visible tab restarts a fresh continuous 1000ms impression timer', () => {
    assert.equal(visMidImpressions.length, 0);
  });
  await visPage.waitForTimeout(800);
  const visImpressions = contextEvents(await gaEvents(visPage), 'pro_context_impression');
  check('visible tab fires pro_context_impression once after continuous 1000ms', () => {
    assert.equal(visImpressions.length, 1);
    assertContextPayload(visImpressions[0], PII_TOKENS);
  });
  gaBag.blocked.push(...visBag.blocked);
  gaBag.leaked.push(...visBag.leaked);
  await visCtx.close();

  const regenBag = { blocked: [], leaked: [] };
  const regenCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await regenCtx.addInitScript(() => {
    window.__lrIoCreated = 0;
    const Orig = window.IntersectionObserver;
    window.IntersectionObserver = function(callback, options) {
      window.__lrIoCreated += 1;
      return new Orig(callback, options);
    };
    window.IntersectionObserver.prototype = Orig.prototype;
  });
  const regenPage = await regenCtx.newPage();
  await installGaGuard(regenPage, regenBag);
  await regenPage.goto(base + '/tools/list-randomizer/', { waitUntil: 'domcontentloaded' });
  await regenPage.waitForSelector('.nav-pro-desktop', { timeout: 5000 });
  await regenPage.locator('#list-input').fill(PII_TOKENS.join('\n'));
  await regenPage.locator('#generate-btn').click();
  await regenPage.locator('#lr-pro-context').waitFor({ state: 'visible' });
  await regenPage.locator('#lr-pro-context').scrollIntoViewIfNeeded();
  await regenPage.waitForTimeout(400);
  const observersAfterShow = await regenPage.evaluate(() => window.__lrIoCreated);
  const midRegenImpressions = contextEvents(await gaEvents(regenPage), 'pro_context_impression');
  await regenPage.locator('#generate-btn').click();
  await regenPage.locator('#again-btn').click();
  await regenPage.waitForTimeout(700);
  const observersAfterRegen = await regenPage.evaluate(() => window.__lrIoCreated);
  const regenImpressions = contextEvents(await gaEvents(regenPage), 'pro_context_impression');
  check('consecutive generate does not reset the active impression observer or timer', () => {
    assert.equal(midRegenImpressions.length, 0);
    assert.equal(observersAfterRegen, observersAfterShow);
    assert.equal(regenImpressions.length, 1);
    assertContextPayload(regenImpressions[0], PII_TOKENS);
  });
  gaBag.blocked.push(...regenBag.blocked);
  gaBag.leaked.push(...regenBag.leaked);
  await regenCtx.close();

  for (const vp of [{ name: '390', width: 390, height: 844 }, { name: '360', width: 360, height: 800 }]) {
    const layoutBag = { blocked: [], leaked: [] };
    const layoutCtx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const layoutPage = await layoutCtx.newPage();
    await installGaGuard(layoutPage, layoutBag);
    await layoutPage.goto(base + '/tools/list-randomizer/', { waitUntil: 'domcontentloaded' });
    await layoutPage.locator('#list-input').fill('North\nSouth\nEast');
    await layoutPage.locator('#generate-btn').click();
    await layoutPage.locator('#lr-pro-context').waitFor({ state: 'visible' });
    await layoutPage.locator('#lr-pro-context').scrollIntoViewIfNeeded();
    const layout = await layoutPage.evaluate(() => {
      const prompt = document.getElementById('lr-pro-context');
      const cta = document.getElementById('lr-pro-context-cta');
      const dismiss = document.getElementById('lr-pro-context-dismiss');
      const compact = document.querySelector('.nav-pro-compact');
      const box = prompt.getBoundingClientRect();
      return {
        overflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) <= document.documentElement.clientWidth + 1,
        promptRight: box.right,
        promptLeft: box.left,
        ctaWidth: cta.getBoundingClientRect().width,
        dismissWidth: dismiss.getBoundingClientRect().width,
        promptWidth: box.width,
        position: getComputedStyle(prompt).position,
        compactText: compact ? compact.textContent.replace(/\s+/g, ' ').trim() : '',
        compactHref: compact ? compact.getAttribute('href') : ''
      };
    });
    check(vp.name + ' pro context stacks without horizontal overflow or a fixed bar', () => {
      assert.equal(layout.overflow, true, JSON.stringify(layout));
      assert.ok(layout.promptLeft >= -1);
      assert.ok(layout.promptRight <= vp.width + 1, 'right=' + layout.promptRight);
      assert.ok(layout.ctaWidth <= layout.promptWidth + 1);
      assert.ok(layout.dismissWidth <= layout.promptWidth + 1);
      assert.notEqual(layout.position, 'fixed');
      assert.equal(layout.compactText, 'Try Pro');
      assert.equal(layout.compactHref, '/pro/?entry=nav');
    });
    gaBag.blocked.push(...layoutBag.blocked);
    gaBag.leaked.push(...layoutBag.leaked);
    await layoutCtx.close();
  }

  check('GA4 hosts were blocked and none completed', () => {
    assert.ok(gaBag.blocked.some((url) => url.includes('googletagmanager.com')), 'expected the gtag script request');
    assert.deepEqual(gaBag.leaked, []);
  });
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}

try {
  execSync('node scripts/my-lists-seo-diff.js', { cwd: ROOT, stdio: 'inherit' });
  console.log('ok  seo anti-drift');
} catch (error) {
  failures.push('seo anti-drift: ' + error.message);
  console.error('FAIL seo anti-drift');
}

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log('List randomizer QA passed.');
