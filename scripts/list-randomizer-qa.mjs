#!/usr/bin/env node
/**
 * Headless checks for /tools/list-randomizer/: copy newlines, download,
 * Pick N clamping, Clear, keyword placement, heading outline, and FAQ schema.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, '..', 'public');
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

const { server, base } = await startServer();
const browser = await chromium.launch();
const context = await browser.newContext();
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
const page = await context.newPage();
const failures = [];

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
  await page.goto(base + '/tools/list-randomizer/', { waitUntil: 'domcontentloaded' });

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
      pickerHref: [...document.querySelectorAll('a')].find((a) => a.textContent.includes('Random Picker vs List Randomizer')).getAttribute('href'),
      copyHasTarget: document.getElementById('copy-result-btn').hasAttribute('data-copy-target')
    };
  });

  check('title', () => {
    assert.equal(report.title, 'List Randomizer: Shuffle Any List Into Random Order Online');
  });
  check('meta description length', () => {
    assert.ok(report.description.length >= 150 && report.description.length <= 160, String(report.description.length));
    assert.match(report.description, /list randomizer/i);
    assert.match(report.description, /crypto\.getRandomValues\(\)/);
    assert.match(report.description, /Fisher-Yates/);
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
    assert.equal(report.dateModified, '2026-12-17');
    assert.ok(report.times.length >= 2);
    for (const time of report.times) {
      assert.equal(time.datetime, '2026-12-17');
      assert.equal(time.text, 'Dec 17, 2026');
    }
    assert.equal(report.bodyText.includes('Jul 29, 2026'), false);
    assert.equal(report.bodyText.includes('Jul 15, 2026'), false);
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
    assert.ok(report.featureList.some((item) => item.includes('30 lists')));
  });
  check('comparison card is not a self-link', () => {
    assert.equal(report.pickerHref, '/guides/random-order-generator/');
  });
  check('copy button does not read textContent', () => {
    assert.equal(report.copyHasTarget, false);
  });
  check('banned phrases', () => {
    const haystack = report.bodyText.toLowerCase();
    for (const phrase of BANNED) {
      assert.equal(haystack.includes(phrase), false, phrase);
    }
  });
  check('false bookmark claim is gone', () => {
    assert.equal(/bookmark your class roster/i.test(report.bodyText), false);
    assert.match(report.bodyText, /30 lists/);
    assert.match(report.bodyText, /500 items/);
    assert.match(report.bodyText, /120 characters/);
  });

  await page.locator('#list-input').fill('Monday\nSmith, Jordan\nWednesday');
  await page.locator('#generate-btn').click();
  await page.locator('#result-display').waitFor({ state: 'visible' });
  const numberedItems = await page.locator('.result-item').allTextContents();
  const numberedCopy = numberedItems.map((item, index) => (index + 1) + '. ' + item).join('\n');
  await page.locator('#copy-result-btn').click();
  await page.waitForFunction((expected) => navigator.clipboard.readText().then((text) => text === expected), numberedCopy);
  const copiedNumbered = await page.evaluate(() => navigator.clipboard.readText());
  const domText = await page.locator('#result-content').evaluate((el) => el.textContent);
  check('copy is newline-separated and numbered', () => {
    assert.equal(copiedNumbered, numberedCopy);
    assert.equal(copiedNumbered.includes('\n'), true);
    assert.equal(domText.includes('\n'), false);
    assert.notEqual(copiedNumbered, domText.trim());
    assert.equal(copiedNumbered.includes('Smith, Jordan'), true);
    assert.equal(/\d[A-Za-z]/.test(copiedNumbered.replace(/\d+\. /g, '')), false);
  });

  const [numberedDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#download-btn').click()
  ]);
  const numberedPath = await numberedDownload.path();
  const numberedFile = fs.readFileSync(numberedPath, 'utf8');
  check('download .txt numbered', () => {
    assert.equal(numberedDownload.suggestedFilename(), 'randomized-list.txt');
    assert.equal(numberedFile, numberedCopy + '\n');
  });

  await page.locator('#number-results').uncheck();
  const plainItems = await page.locator('.result-item').allTextContents();
  await page.locator('#copy-result-btn').click();
  await page.waitForFunction((expected) => navigator.clipboard.readText().then((text) => text === expected), plainItems.join('\n'));
  const copiedPlain = await page.evaluate(() => navigator.clipboard.readText());
  check('plain copy is one item per line', () => {
    assert.equal(copiedPlain, plainItems.join('\n'));
    assert.equal(copiedPlain.includes('1. '), false);
    assert.deepEqual(plainItems, numberedItems);
  });

  const [plainDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#download-btn').click()
  ]);
  const plainFile = fs.readFileSync(await plainDownload.path(), 'utf8');
  check('download .txt plain', () => {
    assert.equal(plainFile, plainItems.join('\n') + '\n');
  });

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
  const shared = await page.evaluate(() => window.__shared);
  check('share sends the result and the page link', () => {
    assert.equal(shared.text, plainItems.join('\n'));
    assert.equal(shared.url, page.url());
    assert.equal(shared.title, 'List Randomizer');
  });

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: undefined });
  });
  await page.locator('#share-btn').click();
  const shareExpected = plainItems.join('\n') + '\n\n' + page.url();
  await page.waitForFunction((expected) => navigator.clipboard.readText().then((text) => text === expected), shareExpected);
  const shareFallback = await page.evaluate(() => navigator.clipboard.readText());
  check('share fallback copies result and link', () => {
    assert.equal(shareFallback, plainItems.join('\n') + '\n\n' + page.url());
  });

  await page.locator('#list-mode').selectOption('pick');
  await page.locator('#list-input').fill('A\nB\nC\nD');
  const pickCases = [
    ['-1', 1],
    ['0', 1],
    ['2.7', 2],
    ['99', 4]
  ];
  for (const [raw, expected] of pickCases) {
    await page.locator('#pick-count').fill(raw);
    await page.locator('#generate-btn').click();
    await page.waitForFunction((label) => {
      const summary = document.querySelector('#input-summary').textContent || '';
      return summary.includes('Pick count ' + label + ' was floored');
    }, raw);
    const count = await page.locator('.result-item').count();
    const summary = await page.locator('#input-summary').innerText();
    check('pick ' + raw + ' returns ' + expected, () => {
      assert.equal(count, expected);
      assert.match(summary, new RegExp('clamped to ' + expected + ' of 4'));
    });
  }

  await page.locator('#list-input').fill('Temporary line');
  await page.locator('#clear-input-btn').click();
  const cleared = await page.locator('#list-input').inputValue();
  check('clear empties the text box', () => {
    assert.equal(cleared, '');
  });
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log('List randomizer QA passed.');
