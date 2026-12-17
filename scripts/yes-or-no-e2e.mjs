#!/usr/bin/env node
/**
 * Headless checks for /tools/yes-or-no-generator/.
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
const TITLE = 'Yes or No Generator: Get a Random Yes or No Answer Online';
const DESCRIPTION = 'Get a random yes or no answer with one click. Try Yes/No/Maybe, Magic 8-Ball, or custom answers. Free online, no sign-up required.';
const OPENING = 'This free online yes or no generator gives you a random answer in one click. Choose Yes or No for a 50/50 result, add Maybe for a third possibility, try Magic 8-Ball for a playful response, or enter your own answers. No sign-up is required. Results are generated locally in your browser.';
const GA_HOST = /google-analytics\.com|googletagmanager\.com|analytics\.google\.com|doubleclick\.net|google\.com\/ccm\/collect/i;
const QUESTION = 'Should I relocate the fern QYNQUESTION88421?';
const POSITIVE = [
  'It is certain', 'It is decidedly so', 'Without a doubt', 'Yes definitely',
  'You may rely on it', 'As I see it, yes', 'Most likely', 'Outlook good',
  'Yes', 'Signs point to yes'
];
const NONCOMMITTAL = [
  'Reply hazy, try again', 'Ask again later', 'Better not tell you now',
  'Cannot predict now', 'Concentrate and ask again'
];
const NEGATIVE = [
  "Don't count on it", 'My reply is no', 'My sources say no',
  'Outlook not so good', 'Very doubtful'
];
const EIGHT_BALL = POSITIVE.concat(NONCOMMITTAL, NEGATIVE);
const BANNED = [
  'delve', 'seamless', 'robust', 'elevate', 'unlock', 'comprehensive',
  'tapestry', 'fast-paced', 'worth noting', 'important to note', 'in conclusion',
  "whether you're", 'game-changer', 'effortless', 'dive into'
];
const TOOL_KEYS = ['experiment_phase', 'is_returning_browser', 'page_path', 'tool_name', 'use_count_bucket'];
const COPY_KEYS = ['copy_target', 'experiment_phase', 'is_returning_browser', 'page_path', 'tool_name'];

const EXPECTED_OUTLINE = [
  ['H1', 'Yes or No Generator'],
  ['H2', 'How to Use the Yes or No Generator'],
  ['H3', 'Choose an Answer Mode'],
  ['H3', 'Ask a Question and Get a Random Answer'],
  ['H3', 'Copy or Share Your Answer'],
  ['H2', 'Yes, No, or Maybe: How the Four Answer Modes Work'],
  ['H3', 'Yes or No — A 50/50 Answer'],
  ['H3', 'Yes, No, or Maybe — Three Possible Answers'],
  ['H3', 'Magic 8-Ball — 20 Possible Responses'],
  ['H3', 'Custom Options — Your Own Answers'],
  ['H2', 'Are Online Yes or No Generators Truly Random?'],
  ['H3', 'How Random Answers Are Generated'],
  ['H3', 'Why You Can Get the Same Answer Several Times'],
  ['H2', 'When to Use a Random Yes or No Generator'],
  ['H3', 'Everyday Decisions'],
  ['H3', 'Party Games and Fun Questions'],
  ['H3', 'Exploring Your Own Preferences'],
  ['H2', 'Yes or No Generator vs. Coin Flip, Decision Maker, and Wheel'],
  ['H2', 'Privacy and Recent Results'],
  ['H2', 'Frequently Asked Questions'],
  ['H3', 'How can I get a random yes or no answer online?'],
  ['H3', 'Is the yes or no generator free?'],
  ['H3', 'Is there a 50/50 chance of getting yes or no?'],
  ['H3', 'Can I get a random yes, no, or maybe answer?'],
  ['H3', 'Why do I keep getting the same answer?'],
  ['H3', 'Can I enter my own answers?'],
  ['H3', 'Does the generator save my questions?'],
  ['H3', 'Can I use a random answer for important decisions?'],
  ['H2', 'Summary: Choosing the Right Random Decision Tool']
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
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, base: 'http://127.0.0.1:' + port });
    });
  });
}

function level(tag) {
  return Number(tag.slice(1));
}

function extractEightBall(html) {
  const match = html.match(/var eightBallResponses = \[([\s\S]*?)\];/);
  assert.ok(match, 'missing eight ball list');
  return [...match[1].matchAll(/'((?:\\'|[^'])*)'/g)].map((item) => item[1].replace(/\\'/g, "'"));
}

function cardBlurb(html) {
  const match = html.match(/<a href="\/tools\/yes-or-no-generator\/" class="card tool-card"[\s\S]*?<p>([\s\S]*?)<\/p>/);
  assert.ok(match, 'missing yes-or-no card blurb');
  return match[1].replace(/\s+/g, ' ').trim();
}

async function gaEvents(page) {
  return page.evaluate(() => (window.dataLayer || []).map((entry) => Array.from(entry)));
}

function namedEvents(all, name) {
  return all.filter((args) => args[0] === 'event' && args[1] === name).map((args) => args[2] || {});
}

function assertPayloadKeys(payload, expected) {
  assert.deepEqual(Object.keys(payload).sort(), expected.slice().sort());
}

function assertNoSecrets(payload, tokens) {
  const blob = JSON.stringify(payload);
  for (const token of tokens) {
    assert.equal(blob.includes(token), false, 'payload leaked ' + token + ' in ' + blob);
  }
  for (const key of Object.keys(payload)) {
    assert.equal(['question', 'custom_options', 'options', 'result', 'result_text', 'answer', 'text', 'value', 'query'].includes(key), false, key);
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
    if (!window.__origWriteText) window.__origWriteText = clipboard.writeText.bind(clipboard);
    const orig = window.__origWriteText;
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

async function historyCount(page) {
  return page.locator('#history-panel .history-item').count();
}

async function setReveal(page, ms) {
  await page.evaluate((value) => {
    if (value == null) delete window.__YN_REVEAL_MS;
    else window.__YN_REVEAL_MS = value;
  }, ms);
}

async function stubInt(page, queue) {
  await page.evaluate((values) => {
    window.__intCalls = [];
    let index = 0;
    RandomEngine.randomInt = function(min, max) {
      window.__intCalls.push([min, max]);
      const next = values[Math.min(index, values.length - 1)];
      index += 1;
      return next;
    };
  }, queue);
}

async function intCalls(page) {
  return page.evaluate(() => window.__intCalls.slice());
}

async function restoreInt(page) {
  await page.evaluate(() => {
    RandomEngine.randomInt = window.__origRandomInt;
  });
}

async function waitDraw(page, n) {
  await page.waitForFunction((expected) => {
    return document.getElementById('result-content').getAttribute('data-draw') === String(expected);
  }, n);
}

async function storageBlob(page) {
  return page.evaluate(() => JSON.stringify({ local: localStorage, session: sessionStorage }));
}

const { server, base } = await startServer();
const browser = await chromium.launch();
const failures = [];
const gaBag = { blocked: [], leaked: [] };
const pageHtml = fs.readFileSync(path.join(PUBLIC, 'tools/yes-or-no-generator/index.html'), 'utf8');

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
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await installGaGuard(page, gaBag);
  await page.goto(base + '/tools/yes-or-no-generator/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await spyClipboard(page);
  await page.evaluate(() => {
    window.__origRandomInt = RandomEngine.randomInt;
  });

  const report = await page.evaluate(() => {
    const outline = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((el) => [
      el.tagName,
      el.textContent.replace(/\s+/g, ' ').trim()
    ]);
    const faqs = [...document.querySelectorAll('.faq-section .faq-item')].map((item) => ({
      q: item.querySelector('h3').textContent.replace(/\s+/g, ' ').trim(),
      a: item.querySelector('.faq-answer-inner').textContent.trim(),
      controls: item.querySelector('button').getAttribute('aria-controls'),
      expanded: item.querySelector('button').getAttribute('aria-expanded'),
      panelId: item.querySelector('.faq-answer').id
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
    const mainLinks = [...document.querySelectorAll('main a')].map((anchor) => anchor.getAttribute('href'));
    return {
      title: document.title,
      description: document.querySelector('meta[name="description"]').content,
      ogTitle: document.querySelector('meta[property="og:title"]').content,
      ogDescription: document.querySelector('meta[property="og:description"]').content,
      twitterTitle: document.querySelector('meta[name="twitter:title"]').content,
      twitterDescription: document.querySelector('meta[name="twitter:description"]').content,
      ogAlt: document.querySelector('meta[property="og:image:alt"]').content,
      canonical: document.querySelector('link[rel="canonical"]').href,
      opening: document.querySelector('#opening-answer').textContent.trim(),
      outline,
      faqs,
      faqLd: faqLd.mainEntity.map((item) => ({ q: item.name, a: item.acceptedAnswer.text })),
      types: appLd['@type'],
      dateModified: appLd.dateModified,
      rating: appLd.aggregateRating || null,
      crumbs: crumbs.itemListElement.map((item) => item.item),
      times: [...document.querySelectorAll('time')].map((node) => ({
        datetime: node.getAttribute('datetime'),
        text: node.textContent.trim()
      })),
      bodyText: document.body.innerText,
      mainLinks,
      button: document.getElementById('generate-btn').textContent.trim(),
      placeholder: document.getElementById('question-input').getAttribute('placeholder'),
      questionLabel: document.querySelector('label[for="question-input"]').textContent.trim(),
      questionHint: document.getElementById('question-note').textContent.trim(),
      exportHint: document.getElementById('export-note').textContent.trim(),
      copyTarget: document.getElementById('copy-result-btn').getAttribute('data-copy-target'),
      shareTarget: document.getElementById('share-btn').getAttribute('data-copy-target'),
      modes: [...document.getElementById('yesno-mode').options].map((option) => option.value),
      customDisplay: getComputedStyle(document.getElementById('custom-options-group')).display
    };
  });

  check('title and social tags', () => {
    assert.equal(report.title, TITLE);
    assert.equal(report.ogTitle, TITLE);
    assert.equal(report.twitterTitle, TITLE);
    assert.equal(report.ogAlt, TITLE);
    assert.equal(/coin flip|random decision maker/i.test(report.title + report.ogTitle + report.twitterTitle), false);
  });
  check('meta description', () => {
    assert.equal(report.description, DESCRIPTION);
    assert.equal(report.ogDescription, DESCRIPTION);
    assert.equal(report.twitterDescription, DESCRIPTION);
  });
  check('opening under the h1', () => {
    assert.equal(report.opening, OPENING);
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
  check('dates and schema type', () => {
    assert.deepEqual(report.types, ['SoftwareApplication', 'WebApplication']);
    assert.equal(report.dateModified, '2026-12-17');
    assert.equal(report.rating, null);
    assert.equal(report.times.length, 2);
    for (const time of report.times) {
      assert.equal(time.datetime, '2026-12-17');
      assert.equal(time.text, 'Dec 17, 2026');
    }
    assert.deepEqual(report.crumbs, [
      'https://letsrandomize.org/',
      'https://letsrandomize.org/tools/',
      'https://letsrandomize.org/tools/yes-or-no-generator/'
    ]);
  });
  check('FAQ JSON-LD matches visible questions', () => {
    assert.equal(report.faqs.length, 8);
    assert.deepEqual(report.faqLd, report.faqs.map((item) => ({ q: item.q, a: item.a })));
    for (const item of report.faqs) {
      assert.equal(item.expanded, 'false');
      assert.equal(item.controls, item.panelId);
      assert.match(item.a, /^(Yes|No|Yes,|Each)\b/);
    }
  });
  const scriptPhrases = extractEightBall(pageHtml);
  check('magic 8-ball phrase counts', () => {
    assert.deepEqual(scriptPhrases, EIGHT_BALL);
    assert.equal(scriptPhrases.length, 20);
    assert.equal(POSITIVE.length, 10);
    assert.equal(NONCOMMITTAL.length, 5);
    assert.equal(NEGATIVE.length, 5);
    for (const phrase of EIGHT_BALL) assert.ok(report.bodyText.includes(phrase), phrase);
  });
  check('controls and internal links', () => {
    assert.deepEqual(report.modes, ['yesno', 'maybe', '8ball', 'custom']);
    assert.equal(report.customDisplay, 'none');
    assert.equal(report.button, 'Get an Answer');
    assert.equal(report.questionLabel, 'Your question');
    assert.equal(report.placeholder, 'Should I do it?');
    assert.equal(report.questionHint, "Optional. Your question doesn't affect the random result and isn't saved or sent to analytics.");
    assert.equal(report.exportHint, 'Copy or share your answer. Your question is included if provided.');
    assert.equal(report.copyTarget, null);
    assert.equal(report.shareTarget, null);
    for (const href of ['/decision-tools/', '/tools/coin-flip-simulator/', '/tools/random-decision-maker/', '/tools/spin-the-wheel/']) {
      assert.ok(report.mainLinks.includes(href), href);
    }
  });
  check('accuracy copy', () => {
    assert.match(report.bodyText, /PRNG/);
    assert.match(report.bodyText, /CSPRNG/);
    assert.match(report.bodyText, /TRNG/);
    assert.match(report.bodyText, /crypto\.getRandomValues\(\)/);
    assert.match(report.bodyText, /rejection sampling/);
    assert.match(report.bodyText, /Math\.random\(\)/);
    assert.match(report.bodyText, /1\/32/);
    assert.match(report.bodyText, /1\/16/);
    assert.match(report.bodyText, /does not prove the generator is absolutely fair/);
    assert.match(report.bodyText, /medical, legal, financial, safety/);
    assert.match(report.bodyText, /not a revelation of the subconscious/);
    assert.match(report.bodyText, /repeated line/);
    assert.equal(/absolute proof of fairness/i.test(report.bodyText), false);
  });
  check('banned phrases', () => {
    const haystack = report.bodyText.toLowerCase();
    for (const phrase of BANNED) assert.equal(haystack.includes(phrase), false, phrase);
  });
  check('redirect and hub blurbs', () => {
    const redirects = fs.readFileSync(path.join(PUBLIC, '_redirects'), 'utf8');
    assert.match(redirects, /^\/tools\/yes-or-no-wheel\/ \/tools\/yes-or-no-generator\/ 301$/m);
    const blurbs = {
      home: cardBlurb(fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8')),
      tools: cardBlurb(fs.readFileSync(path.join(PUBLIC, 'tools/index.html'), 'utf8')),
      decision: cardBlurb(fs.readFileSync(path.join(PUBLIC, 'decision-tools/index.html'), 'utf8'))
    };
    assert.equal(blurbs.home, 'Get a random yes or no, add maybe, try Magic 8-Ball, or use answers you type.');
    assert.equal(blurbs.tools, 'Answer yes or no, include maybe, draw a Magic 8-Ball phrase, or pick from your own list.');
    assert.equal(blurbs.decision, 'Get a yes, a no, a maybe, a Magic 8-Ball phrase, or one of the answers you enter.');
    for (const blurb of Object.values(blurbs)) {
      assert.equal(/coin flip mode|answer style|coin-flip|randomInt|getRandomValues/i.test(blurb), false, blurb);
    }
  });

  await page.evaluate(() => {
    const copy = document.getElementById('copy-result-btn');
    const share = document.getElementById('share-btn');
    copy.disabled = false;
    share.disabled = false;
    copy.click();
    share.click();
  });
  await page.locator('.toast').last().waitFor();
  const earlyEvents = await gaEvents(page);
  const earlyToasts = await page.locator('.toast').allInnerTexts();
  check('empty result toasts', () => {
    assert.deepEqual(earlyToasts, ['Get an answer first.', 'Get an answer first.']);
    assert.equal(namedEvents(earlyEvents, 'copy_result_clicked').length, 0);
    assert.equal(namedEvents(earlyEvents, 'tool_used').length, 0);
  });

  await clearToasts(page);
  await setReveal(page, null);
  const started = Date.now();
  await page.locator('#generate-btn').click();
  await waitDraw(page, 1);
  const elapsed = Date.now() - started;
  const firstAnswer = await page.locator('#result-content').innerText();
  const firstUsed = namedEvents(await gaEvents(page), 'tool_used');
  const firstRepeats = namedEvents(await gaEvents(page), 'repeat_tool_use');
  check('first answer is yes or no and tracks once', () => {
    assert.ok(firstAnswer === 'Yes' || firstAnswer === 'No', firstAnswer);
    assert.ok(elapsed >= 200 && elapsed < 2000, 'elapsed ' + elapsed);
    assert.equal(firstUsed.length, 1);
    assert.equal(firstUsed[0].tool_name, 'yes_or_no_generator');
    assert.equal(firstUsed[0].use_count_bucket, '1');
    assert.equal(firstUsed[0].page_path, '/tools/yes-or-no-generator/');
    assertPayloadKeys(firstUsed[0], TOOL_KEYS);
    assert.equal(firstRepeats.length, 0);
    assertNoSecrets(firstUsed[0], ['QYNQUESTION88421']);
  });

  await setReveal(page, 0);
  await stubInt(page, [0]);
  await page.locator('#generate-btn').click();
  await waitDraw(page, 2);
  let calls = await intCalls(page);
  check('yes/no lower bound uses randomInt(0, 1)', () => {
    assert.deepEqual(calls, [[0, 1]]);
  });
  const yesText = await page.locator('#result-content').innerText();
  check('randomInt 0 renders Yes', () => {
    assert.equal(yesText, 'Yes');
  });
  await stubInt(page, [1]);
  await page.locator('#again-btn').click();
  await waitDraw(page, 3);
  calls = await intCalls(page);
  const noText = await page.locator('#result-content').innerText();
  const noFace = await answerFace(page);
  check('yes/no upper bound renders No', () => {
    assert.deepEqual(calls, [[0, 1]]);
    assert.equal(noText, 'No');
    assert.equal(noFace.shown, false);
    assert.equal(noFace.coin, 'No');
  });

  await page.locator('#yesno-mode').selectOption('maybe');
  await stubInt(page, [0]);
  await page.locator('#generate-btn').click();
  await waitDraw(page, 4);
  const maybeYes = await page.locator('#result-content').innerText();
  calls = await intCalls(page);
  await stubInt(page, [1]);
  await page.locator('#generate-btn').click();
  await waitDraw(page, 5);
  const maybeNo = await page.locator('#result-content').innerText();
  await stubInt(page, [2]);
  await page.locator('#generate-btn').click();
  await waitDraw(page, 6);
  const maybeMaybe = await page.locator('#result-content').innerText();
  const maybeCalls = await intCalls(page);
  const maybeFace = await answerFace(page);
  check('maybe mode covers 0, 1, and 2', () => {
    assert.equal(maybeYes, 'Yes');
    assert.equal(maybeNo, 'No');
    assert.equal(maybeMaybe, 'Maybe');
    assert.equal(maybeFace.shown, false);
    assert.equal(maybeFace.coin, 'Maybe');
    assert.deepEqual(maybeCalls, [[0, 2]]);
    assert.deepEqual(calls, [[0, 2]]);
  });

  await page.locator('#yesno-mode').selectOption('8ball');
  await stubInt(page, [0]);
  await page.locator('#generate-btn').click();
  await waitDraw(page, 7);
  const ballFirst = await page.locator('#result-content').innerText();
  const ballCalls = await intCalls(page);
  const ballCoin = await page.locator('#coin').innerText();
  await stubInt(page, [19]);
  await page.locator('#generate-btn').click();
  await waitDraw(page, 8);
  const ballLast = await page.locator('#result-content').innerText();
  const ballFace = await answerFace(page);
  check('magic 8-ball endpoints', () => {
    assert.deepEqual(ballCalls, [[0, 19]]);
    assert.equal(ballFirst, 'It is certain');
    assert.equal(ballLast, 'Very doubtful');
    assert.equal(ballCoin, '8');
    assert.equal(ballFace.shown, true);
    assert.equal(ballFace.coin, '8');
    assert.equal(ballFace.text, 'Very doubtful');
  });

  await restoreInt(page);
  const seen = { yesno: new Set(), maybe: new Set(), '8ball': new Set() };
  const rounds = { yesno: 24, maybe: 30, '8ball': 16 };
  let draw = 8;
  for (const mode of ['yesno', 'maybe', '8ball']) {
    await page.locator('#yesno-mode').selectOption(mode);
    for (let i = 0; i < rounds[mode]; i += 1) {
      draw += 1;
      await page.locator('#generate-btn').click();
      await waitDraw(page, draw);
      seen[mode].add(await page.locator('#result-content').innerText());
    }
  }
  check('live draws stay inside each mode', () => {
    assert.deepEqual([...seen.yesno].sort(), ['No', 'Yes']);
    assert.deepEqual([...seen.maybe].sort(), ['Maybe', 'No', 'Yes']);
    for (const phrase of seen['8ball']) assert.ok(EIGHT_BALL.includes(phrase), phrase);
    assert.ok(seen['8ball'].size >= 2);
  });

  await page.locator('#question-input').fill(QUESTION);
  await page.locator('#yesno-mode').selectOption('yesno');
  await stubInt(page, [0]);
  const beforeQuestionEvents = JSON.stringify(await gaEvents(page));
  draw += 1;
  await page.locator('#generate-btn').click();
  await waitDraw(page, draw);
  const questioned = await page.locator('#result-content').innerText();
  const questionCalls = await intCalls(page);
  const stored = await storageBlob(page);
  const questionEvents = JSON.stringify(await gaEvents(page));
  check('question does not affect the draw, storage, or analytics', () => {
    assert.equal(questioned, 'Yes');
    assert.deepEqual(questionCalls, [[0, 1]]);
    assert.equal(stored.includes('QYNQUESTION88421'), false);
    assert.equal(questionEvents.includes('QYNQUESTION88421'), false);
    assert.equal(beforeQuestionEvents.includes('QYNQUESTION88421'), false);
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await spyClipboard(page);
  await page.evaluate(() => { window.__origRandomInt = RandomEngine.randomInt; });
  const questionAfterReload = await page.locator('#question-input').inputValue();
  const historyAfterReload = await historyCount(page);
  check('question is gone after reload and answers remain', () => {
    assert.equal(questionAfterReload, '');
    assert.ok(historyAfterReload >= 1);
  });

  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await spyClipboard(page);
  await page.evaluate(() => { window.__origRandomInt = RandomEngine.randomInt; window.__YN_REVEAL_MS = 0; });
  draw = 0;

  await page.locator('#yesno-mode').selectOption('custom');
  const rejected = [
    ['', 'empty'],
    ['\n\n   \n', 'blank lines'],
    ['Only one', 'single line'],
    ['  Only one  \n\n', 'single trimmed line']
  ];
  for (const [value, label] of rejected) {
    await clearToasts(page);
    await page.locator('#custom-options').fill(value);
    const eventsBefore = namedEvents(await gaEvents(page), 'tool_used').length;
    const historyBefore = await historyCount(page);
    await page.locator('#generate-btn').click();
    await page.locator('.toast').last().waitFor();
    const toast = await page.locator('.toast').last().innerText();
    const eventsAfter = namedEvents(await gaEvents(page), 'tool_used').length;
    const historyAfter = await historyCount(page);
    const visible = await page.locator('#result-display').isVisible();
    check('custom ' + label + ' does not answer', () => {
      assert.equal(toast, 'Enter at least two answers, one per line.');
      assert.equal(eventsAfter, eventsBefore);
      assert.equal(historyAfter, historyBefore);
      assert.equal(visible, false);
    });
  }

  async function answerCustom(value, queue, expected, label) {
    await page.locator('#custom-options').fill(value);
    await stubInt(page, queue);
    draw += 1;
    await page.locator('#generate-btn').click();
    await waitDraw(page, draw);
    const text = await page.locator('#result-content').innerText();
    const coin = await page.locator('#coin').innerText();
    const shown = await page.locator('#result-content').evaluate((el) => el.classList.contains('is-shown'));
    const recorded = await intCalls(page);
    check(label, () => {
      assert.equal(text, expected);
      assert.equal(shown, true);
      assert.deepEqual(recorded, [[0, queue.length === 1 ? recorded[0][1] : recorded[0][1]]]);
    });
    return { text, coin, recorded, shown };
  }

  const spaced = await answerCustom('  Alpha  \n\n  Beta  \n', [0], 'Alpha', 'custom trims spaces and drops blank lines');
  check('custom lower index range', () => {
    assert.deepEqual(spaced.recorded, [[0, 1]]);
  });
  const spacedEnd = await answerCustom('  Alpha  \n\n  Beta  \n', [1], 'Beta', 'custom upper index');
  check('custom upper index range', () => {
    assert.deepEqual(spacedEnd.recorded, [[0, 1]]);
    assert.equal(spacedEnd.text, 'Beta');
  });
  const dupes = [];
  for (const index of [0, 1, 2]) {
    const outcome = await answerCustom('Tea\nTea\nCoffee', [index], index === 2 ? 'Coffee' : 'Tea', 'duplicate weight index ' + index);
    dupes.push(outcome.recorded);
  }
  check('duplicate lines keep a slot each', () => {
    assert.deepEqual(dupes, [[[0, 2]], [[0, 2]], [[0, 2]]]);
  });
  const chinese = await answerCustom('左边\n右边', [1], '右边', 'custom Chinese answers');
  check('chinese result', () => {
    assert.equal(chinese.text, '右边');
    assert.equal(chinese.coin, '右');
  });
  const emoji = await answerCustom('🍕\n🥗', [0], '🍕', 'custom emoji answers');
  check('emoji result and coin', () => {
    assert.equal(emoji.text, '🍕');
    assert.equal(emoji.coin, '🍕');
  });
  const english = await answerCustom('Stay in\r\nGo out', [1], 'Go out', 'custom English answers');
  check('windows newlines and english answers', () => {
    assert.equal(english.text, 'Go out');
    assert.deepEqual(english.recorded, [[0, 1]]);
  });
  await stubInt(page, [0]);
  const repeatBefore = await page.locator('#result-content').getAttribute('data-draw');
  draw += 1;
  await page.locator('#generate-btn').click();
  await waitDraw(page, draw);
  draw += 1;
  await page.locator('#generate-btn').click();
  await waitDraw(page, draw);
  const repeatAfter = await page.locator('#result-content').getAttribute('data-draw');
  const repeatText = await page.locator('#result-content').innerText();
  check('the same custom answer still renders a new result', () => {
    assert.equal(repeatText, 'Stay in');
    assert.notEqual(repeatAfter, repeatBefore);
  });

  const sessionText = await page.locator('#session-counter').innerText();
  const historyNow = await historyCount(page);
  const usedNow = namedEvents(await gaEvents(page), 'tool_used');
  check('session, history, and tool_used stay aligned', () => {
    assert.equal(sessionText, 'Answers this session: ' + historyNow);
    assert.equal(usedNow.length, historyNow);
    for (const event of usedNow) {
      assertPayloadKeys(event, TOOL_KEYS);
      assertNoSecrets(event, ['Alpha', 'Beta', 'Tea', 'Coffee', '左边', '右边', '🍕', '🥗', 'Stay in', 'Go out', 'QYNQUESTION88421']);
    }
  });

  await restoreInt(page);
  await setReveal(page, 0);
  await page.locator('#history-panel .clear-btn').click();
  const rapidBefore = await historyCount(page);
  const rapidEventsBefore = namedEvents(await gaEvents(page), 'tool_used').length;
  const rapidSessionBefore = await page.locator('#session-counter').evaluate((el) => el.textContent);
  await page.locator('#yesno-mode').selectOption('yesno');
  await page.evaluate(() => {
    const btn = document.getElementById('generate-btn');
    btn.click();
    btn.click();
    btn.click();
    btn.click();
    btn.click();
  });
  await page.waitForFunction(() => document.querySelectorAll('#history-panel .history-item').length === 1);
  await page.waitForTimeout(50);
  const rapidAfter = await historyCount(page);
  const rapidEvents = namedEvents(await gaEvents(page), 'tool_used').length;
  const rapidSession = await page.locator('#session-counter').innerText();
  const customHiddenAfterYesNo = await page.locator('#custom-options-group').evaluate((el) => getComputedStyle(el).display);
  check('custom answers hide outside that mode', () => {
    assert.equal(customHiddenAfterYesNo, 'none');
  });
  check('rapid clicks commit one answer', () => {
    assert.equal(rapidBefore, 0);
    assert.equal(rapidAfter, 1);
    assert.equal(rapidEvents, rapidEventsBefore + 1);
    assert.equal(rapidSession, rapidSessionBefore.replace(/\d+$/, String(Number(rapidSessionBefore.match(/\d+/)[0]) + 1)));
  });

  const flightHistory = await historyCount(page);
  const flightEvents = namedEvents(await gaEvents(page), 'tool_used').length;
  await page.evaluate(() => {
    window.__YN_REVEAL_MS = 200;
    document.getElementById('generate-btn').click();
    const sel = document.getElementById('yesno-mode');
    sel.value = '8ball';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(400);
  const flightHistoryAfter = await historyCount(page);
  const flightEventsAfter = namedEvents(await gaEvents(page), 'tool_used').length;
  const flightVisible = await page.locator('#result-display').isVisible();
  const idleCoin = await page.locator('#coin').innerText();
  const copyVisible = await page.locator('#copy-result-btn').isVisible();
  check('mode switch cancels the in-flight answer', () => {
    assert.equal(flightHistoryAfter, flightHistory);
    assert.equal(flightEventsAfter, flightEvents);
    assert.equal(flightVisible, false);
    assert.equal(copyVisible, false);
    assert.equal(idleCoin, '8');
  });
  await setReveal(page, 0);
  await stubInt(page, [19]);
  const sessionBeforeResume = await page.locator('#session-counter').evaluate((el) => el.textContent);
  await page.locator('#generate-btn').click();
  await page.waitForFunction((previous) => {
    const counter = document.getElementById('session-counter');
    return counter.textContent !== previous && document.getElementById('result-display').style.display === 'block';
  }, sessionBeforeResume);
  const preservedSession = await page.locator('#session-counter').innerText();
  const preservedHistory = await historyCount(page);
  const resumedAnswer = await page.locator('#result-content').innerText();
  check('a later answer keeps the earlier session count', () => {
    assert.equal(resumedAnswer, 'Very doubtful');
    assert.equal(preservedHistory, flightHistory + 1);
    const previous = Number(sessionBeforeResume.match(/\d+/)[0]);
    assert.equal(preservedSession, 'Answers this session: ' + (previous + 1));
  });

  await clearToasts(page);
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('denied'));
    document.execCommand = () => false;
  });
  const copyEventsBeforeFail = namedEvents(await gaEvents(page), 'copy_result_clicked').length;
  await page.locator('#copy-result-btn').click();
  await page.locator('.toast').last().waitFor();
  const failToast = await page.locator('.toast').last().innerText();
  const copyEventsAfterFail = namedEvents(await gaEvents(page), 'copy_result_clicked').length;
  check('failed copy does not track', () => {
    assert.equal(failToast, 'Failed to copy');
    assert.equal(copyEventsAfterFail, copyEventsBeforeFail);
  });

  await spyClipboard(page);
  await clearToasts(page);
  await page.locator('#question-input').fill('');
  const plainAnswer = await page.locator('#result-content').innerText();
  await page.locator('#copy-result-btn').click();
  await page.waitForFunction((expected) => navigator.clipboard.readText().then((text) => text === expected), plainAnswer);
  const copyToast = await page.locator('.toast').last().innerText();
  const copyEvents = namedEvents(await gaEvents(page), 'copy_result_clicked');
  check('copy tracks once after the clipboard write', () => {
    assert.equal(copyToast, 'Copied to clipboard!');
    assert.equal(copyEvents.length, 1);
    assert.equal(copyEvents[0].tool_name, 'yes_or_no_generator');
    assert.equal(copyEvents[0].copy_target, 'result-content');
    assertPayloadKeys(copyEvents[0], COPY_KEYS);
    assertNoSecrets(copyEvents[0], [plainAnswer, 'Very doubtful']);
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
    assert.equal(shared.text, plainAnswer);
    assert.equal(shared.url, page.url());
    assert.equal(shared.title, 'Yes or No Generator');
    assert.equal(shareToast, 'Shared.');
    assert.equal(clipboardAfterShare, 'UNTOUCHED');
    assert.equal(callsAfterShare, callsBeforeShare);
  });
  const copyAfterShare = namedEvents(await gaEvents(page), 'copy_result_clicked').length;
  check('share success does not track copy', () => {
    assert.equal(copyAfterShare, 1);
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
    assert.equal(copyAfterAbort, 1);
  });

  await clearToasts(page);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: undefined });
  });
  await page.locator('#share-btn').click();
  const shareExpected = plainAnswer + '\n\n' + page.url();
  await page.waitForFunction((expected) => navigator.clipboard.readText().then((text) => text === expected), shareExpected);
  const unsupportedToast = await page.locator('.toast').last().innerText();
  check('unsupported share copies the result and link', () => {
    assert.equal(unsupportedToast, 'Copied the result and page link.');
    assert.equal(unsupportedToast.includes('Shared'), false);
  });
  const copyAfterUnsupported = namedEvents(await gaEvents(page), 'copy_result_clicked').length;
  check('unsupported share does not track copy', () => {
    assert.equal(copyAfterUnsupported, 1);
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
    assert.equal(copyAfterFailure, 1);
  });

  await clearToasts(page);
  await page.locator('#question-input').fill('Should I do it?');
  await page.locator('#copy-result-btn').click();
  const questionCopy = 'Question: Should I do it?\nAnswer: ' + plainAnswer;
  await page.waitForFunction((expected) => navigator.clipboard.readText().then((text) => text === expected), questionCopy);
  const questionCopyToast = await page.locator('.toast').last().innerText();
  const questionCopyEvents = namedEvents(await gaEvents(page), 'copy_result_clicked');
  check('copy includes the question only after a successful write', () => {
    assert.equal(questionCopyToast, 'Copied the answer and your question.');
    assert.equal(questionCopyEvents.length, 2);
    assertNoSecrets(questionCopyEvents[1], ['Should I do it?']);
  });

  await clearToasts(page);
  await page.evaluate(() => navigator.clipboard.writeText('UNTOUCHED'));
  const callsBeforeQuestionShare = await copyCallCount(page);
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
  const sharedQuestion = await page.evaluate(() => window.__shared);
  const questionShareToast = await page.locator('.toast').last().innerText();
  const copyAfterQuestionShare = namedEvents(await gaEvents(page), 'copy_result_clicked').length;
  const callsAfterQuestionShare = await copyCallCount(page);
  check('share with a question is explicit and does not track copy', () => {
    assert.equal(sharedQuestion.text, questionCopy);
    assert.equal(sharedQuestion.url, page.url());
    assert.equal(questionShareToast, 'Shared the answer and your question.');
    assert.equal(copyAfterQuestionShare, 2);
    assert.equal(callsAfterQuestionShare, callsBeforeQuestionShare);
  });

  await page.locator('#yesno-mode').selectOption('yesno');
  await page.evaluate(() => {
    const copy = document.getElementById('copy-result-btn');
    copy.disabled = false;
    copy.click();
  });
  await page.locator('.toast').last().waitFor();
  const staleToast = await page.locator('.toast').last().innerText();
  const copyAfterStale = namedEvents(await gaEvents(page), 'copy_result_clicked').length;
  check('stale copy after a mode switch does not track', () => {
    assert.equal(staleToast, 'Get an answer first.');
    assert.equal(copyAfterStale, 2);
  });

  const blockedDuringQuestion = gaBag.blocked.filter((url) => url.includes('QYNQUESTION88421') || url.includes('Should I do it'));
  check('analytics requests do not carry the question', () => {
    assert.deepEqual(blockedDuringQuestion, []);
  });

  const firstFaq = page.locator('.faq-section .faq-question').first();
  await firstFaq.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#faq-q-1').getAttribute('aria-expanded') === 'true');
  const enterState = await page.evaluate(() => ({
    expanded: document.getElementById('faq-q-1').getAttribute('aria-expanded'),
    focus: document.activeElement.id,
    open: document.getElementById('faq-a-1').style.maxHeight
  }));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#faq-q-1').getAttribute('aria-expanded') === 'false');
  const secondFaq = page.locator('#faq-q-2');
  await secondFaq.focus();
  await page.keyboard.press('Space');
  await page.waitForFunction(() => document.querySelector('#faq-q-2').getAttribute('aria-expanded') === 'true');
  const spaceState = await page.evaluate(() => ({
    first: document.getElementById('faq-q-1').getAttribute('aria-expanded'),
    second: document.getElementById('faq-q-2').getAttribute('aria-expanded'),
    focus: document.activeElement.id
  }));
  await page.keyboard.press('Space');
  await page.waitForFunction(() => document.querySelector('#faq-q-2').getAttribute('aria-expanded') === 'false');
  check('faq keyboard toggles one panel at a time', () => {
    assert.equal(enterState.expanded, 'true');
    assert.equal(enterState.focus, 'faq-q-1');
    assert.notEqual(enterState.open, '');
    assert.equal(spaceState.first, 'false');
    assert.equal(spaceState.second, 'true');
    assert.equal(spaceState.focus, 'faq-q-2');
  });
  check('no page errors', () => {
    assert.deepEqual(pageErrors, []);
  });

  if (process.env.YES_OR_NO_SHOTS) {
    await shootModes(page, process.env.YES_OR_NO_SHOTS, 'desktop');
  }

  await context.close();

  const mobileBag = { blocked: [], leaked: [] };
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await mobile.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  const mobilePage = await mobile.newPage();
  const mobileErrors = [];
  mobilePage.on('pageerror', (error) => mobileErrors.push(error.message));
  await installGaGuard(mobilePage, mobileBag);
  await mobilePage.goto(base + '/tools/yes-or-no-generator/', { waitUntil: 'domcontentloaded' });
  await mobilePage.evaluate(() => { window.__YN_REVEAL_MS = 0; });
  const overflow = await mobilePage.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
  await mobilePage.locator('#yesno-mode').selectOption('custom');
  await mobilePage.locator('#custom-options').fill('North\nSouth');
  await mobilePage.locator('#question-input').fill('Bring a coat?');
  await mobilePage.locator('#generate-btn').click();
  await mobilePage.locator('#result-display').waitFor({ state: 'visible' });
  for (const selector of ['#yesno-mode', '#question-input', '#custom-options', '#generate-btn', '#copy-result-btn', '#share-btn']) {
    await scrollBelowHeader(mobilePage, selector);
    const box = await mobilePage.locator(selector).boundingBox();
    check('mobile ' + selector + ' is in view', () => {
      assert.ok(box, selector);
      assert.ok(box.y >= 60 && box.y < 844, selector + ' y=' + box.y);
      assert.ok(box.x >= 0 && box.x + box.width <= 391, selector + ' right=' + (box.x + box.width));
    });
  }
  await mobilePage.locator('#copy-result-btn').click();
  const mobileAnswer = await mobilePage.locator('#result-content').innerText();
  const mobileExpected = 'Question: Bring a coat?\nAnswer: ' + mobileAnswer;
  await mobilePage.waitForFunction((expected) => navigator.clipboard.readText().then((text) => text === expected), mobileExpected);
  const mobileEvents = namedEvents(await gaEvents(mobilePage), 'copy_result_clicked');
  const mobileUsed = namedEvents(await gaEvents(mobilePage), 'tool_used');
  check('mobile copy includes the question and skips analytics text', () => {
    assert.equal(overflow, true);
    assert.equal(mobileEvents.length, 1);
    assert.equal(mobileUsed.length, 1);
    assertNoSecrets(mobileEvents[0], ['Bring a coat?', mobileAnswer, 'North', 'South']);
    assertNoSecrets(mobileUsed[0], ['Bring a coat?', mobileAnswer, 'North', 'South']);
  });
  await mobilePage.locator('#faq-q-4').focus();
  await mobilePage.keyboard.press('Enter');
  await mobilePage.waitForFunction(() => document.querySelector('#faq-q-4').getAttribute('aria-expanded') === 'true');
  const mobileFaq = await mobilePage.locator('#faq-q-4').getAttribute('aria-expanded');
  check('mobile faq opens from the keyboard', () => {
    assert.equal(mobileFaq, 'true');
    assert.deepEqual(mobileErrors, []);
  });
  if (process.env.YES_OR_NO_SHOTS) {
    await mobilePage.locator('#question-input').fill('');
    await shootModes(mobilePage, process.env.YES_OR_NO_SHOTS, 'mobile');
  }
  gaBag.blocked.push(...mobileBag.blocked);
  gaBag.leaked.push(...mobileBag.leaked);
  await mobile.close();

  check('GA4 hosts were blocked and none completed', () => {
    assert.ok(gaBag.blocked.some((url) => url.includes('googletagmanager.com')), 'expected the gtag script request');
    assert.deepEqual(gaBag.leaked, []);
  });
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}

async function answerFace(page) {
  return page.locator('#result-content').evaluate((el) => ({
    shown: el.classList.contains('is-shown'),
    text: el.textContent.trim(),
    coin: document.getElementById('coin').textContent.trim()
  }));
}

async function shootModes(page, dir, prefix) {
  fs.mkdirSync(dir, { recursive: true });
  await page.evaluate(() => {
    window.__YN_REVEAL_MS = 0;
    document.querySelectorAll('.toast').forEach((node) => node.remove());
    const question = document.getElementById('question-input');
    if (question) question.value = '';
  });
  const modes = [
    ['yesno', prefix + '_yes_no.png', null, 0],
    ['maybe', prefix + '_maybe.png', null, 2],
    ['8ball', prefix + '_magic_8_ball.png', null, 14],
    ['custom', prefix + '_custom.png', '🌟 Stay in and cook a long dinner at home\nGo out 🎉', 0]
  ];
  for (const [mode, file, custom, index] of modes) {
    await page.locator('#yesno-mode').selectOption(mode);
    if (custom) await page.locator('#custom-options').fill(custom);
    await page.evaluate((value) => {
      RandomEngine.randomInt = function () { return value; };
    }, index);
    const customShown = await page.locator('#custom-options-group').evaluate((el) => getComputedStyle(el).display !== 'none');
    if (customShown !== (mode === 'custom')) throw new Error(mode + ' custom visibility ' + customShown);
    await page.locator('#generate-btn').click();
    await page.waitForFunction(() => {
      const display = document.getElementById('result-display');
      const text = document.getElementById('result-content').textContent.trim();
      const busy = document.getElementById('generate-btn').disabled || document.getElementById('coin').classList.contains('flipping');
      return display.style.display === 'block' && text.length > 0 && !busy;
    });
    const face = await answerFace(page);
    const longMode = mode === '8ball' || mode === 'custom';
    if (face.shown !== longMode) throw new Error(mode + ' phrase visibility ' + face.shown);
    const fits = await page.locator('#yn-card').evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    if (!fits) throw new Error(mode + ' card overflows');
    await page.evaluate(() => {
      const btn = document.getElementById('copy-result-btn');
      if (btn) btn.textContent = 'Copy';
      document.querySelectorAll('.toast').forEach((node) => node.remove());
      const header = document.querySelector('.site-header');
      if (header) header.style.visibility = 'hidden';
    });
    await page.locator('#yn-card').screenshot({ path: path.join(dir, 'yes_or_no_polish_' + file) });
  }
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
console.log('Yes or no QA passed.');
