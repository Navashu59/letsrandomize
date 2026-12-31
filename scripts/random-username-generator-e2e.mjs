#!/usr/bin/env node
/**
 * Browser contracts for /tools/random-username-generator/:
 * generation matrix, Copy All, per-item Copy, Share fallbacks,
 * stale-operation guards, GA4 counts, and dual viewports.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PAGE = '/tools/random-username-generator/';
const CANONICAL = 'https://letsrandomize.org/tools/random-username-generator/';
const ARTIFACTS = process.env.RUG_ARTIFACTS || '/opt/cursor/artifacts';
const STYLES = ['gaming', 'professional', 'cute'];
const COUNTS = ['1', '5', '10', '20'];
const SEPARATORS = ['none', '_', '-', '.'];
const NUMBERS = ['yes', 'no'];

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.svg')) return 'image/svg+xml';
  if (filePath.endsWith('.png')) return 'image/png';
  if (filePath.endsWith('.ico')) return 'image/x-icon';
  if (filePath.endsWith('.json')) return 'application/json';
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

async function installSpies(page) {
  await page.evaluate(() => {
    window.__clipboard = [];
    window.__shareCalls = [];
    window.__gtagEvents = [];
    const originalGtag = window.gtag;
    window.gtag = function () {
      window.__gtagEvents.push(Array.from(arguments));
      if (typeof originalGtag === 'function') return originalGtag.apply(this, arguments);
    };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text) => { window.__clipboard.push(text); }
      }
    });
    navigator.share = async (payload) => {
      window.__shareCalls.push(payload);
    };
  });
}

async function generate(page) {
  await page.click('#generate-btn');
  await page.waitForSelector('#result-display', { state: 'visible' });
}

async function currentUsernames(page) {
  return page.locator('#result-content .username-text').allTextContents();
}

function expectedCopyAll(usernames) {
  return usernames.join('\n');
}

function usernamePattern(style, separator, numbers) {
  const lists = {
    gaming: {
      adjectives: ['Shadow','Dark','Storm','Fire','Iron','Steel','Frost','Crimson','Toxic','Savage','Phantom','Silent','Rapid','Neon','Chaos','Venom','Blaze','Brutal','Cyber','Thunder','Night','Rogue','Cosmic','Mystic','Arcane','Primal','Lethal','Fierce','Fury','Doom','Alpha','Omega','Nova','Hyper','Ultra','Ghost','Wraith','Dread','Blood','Void'],
      nouns: ['Viper','Wolf','Dragon','Knight','Reaper','Hawk','Phoenix','Titan','Blade','Sniper','Ranger','Hunter','Ninja','Warrior','Slayer','Striker','Raider','Demon','Beast','Panther','Eagle','Falcon','Cobra','Lion','Raven','Lynx','Sabre','Warden','Sentinel','Gladiator','Berserker','Assassin','Spartan','Paladin','Crusader','Serpent','Scorpion','Jaguar','Tiger','Mantis']
    },
    professional: {
      adjectives: ['Clear','Swift','Prime','True','Bright','Smart','Noble','Peak','Deep','Sharp','Keen','Bold','Pure','Wise','Calm','Grand','Fresh','Vital','Solid','Elite','Civic','Fair','Vast','Open','Active','Global','Modern','Agile','Steady','Direct','Focal','Lucid','Sage','Deft','Apt','Firm','Key','Chief','Lead'],
      nouns: ['Mind','Path','Edge','Code','Byte','Link','Node','Plan','View','Line','Arch','Port','Grid','Lens','Flux','Axis','Gate','Wave','Craft','Logic','Beacon','Bridge','Forge','Haven','Summit','Vertex','Cipher','Matrix','Nexus','Scope','Pulse','Vector','Prism','Core','Atlas','Orbit','Quartz','Signal','Spark','Method']
    },
    cute: {
      adjectives: ['Fluffy','Tiny','Happy','Lucky','Snuggly','Bubbly','Sparkly','Dreamy','Cozy','Sunny','Sweet','Jolly','Fuzzy','Peachy','Dainty','Lovely','Perky','Giggly','Peppy','Bouncy','Cuddly','Rosy','Merry','Gentle','Twinkly','Zippy','Whimsy','Breezy','Glowy','Witty','Honey','Sugar','Silky','Velvet','Daisy','Cherry','Misty','Angel','Star','Cloud'],
      nouns: ['Bunny','Kitten','Panda','Puppy','Bear','Fox','Otter','Penguin','Duckling','Lamb','Deer','Robin','Sprout','Peach','Cookie','Muffin','Cupcake','Berry','Blossom','Petal','Button','Bubble','Noodle','Pickle','Dumpling','Marshmallow','Honeybee','Ladybug','Firefly','Starling','Sparrow','Chipmunk','Hedgehog','Hamster','Piglet','Fawn','Dove','Clover','Dewdrop','Jellybean']
    }
  };
  const adj = lists[style].adjectives.join('|');
  const noun = lists[style].nouns.join('|');
  if (separator === 'none') {
    return numbers === 'yes'
      ? new RegExp('^(?:' + adj + ')(?:' + noun + ')(?:[1-9][0-9]{0,2})$')
      : new RegExp('^(?:' + adj + ')(?:' + noun + ')$');
  }
  const sep = separator === '.' ? '\\.' : separator;
  return numbers === 'yes'
    ? new RegExp('^(?:' + adj.toLowerCase() + ')' + sep + '(?:' + noun.toLowerCase() + ')' + sep + '(?:[1-9][0-9]{0,2})$')
    : new RegExp('^(?:' + adj.toLowerCase() + ')' + sep + '(?:' + noun.toLowerCase() + ')$');
}

async function overflowPx(page) {
  return page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth);
}

async function runViewport(browser, base, width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    permissions: ['clipboard-read', 'clipboard-write']
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.goto(base + PAGE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#generate-btn');
  await installSpies(page);

  assert.equal(await page.locator('#copy-all-btn').isVisible(), false, 'Copy All stays hidden before Generate');
  assert.equal(await page.locator('#share-btn').isVisible(), false, 'Share stays hidden before Generate');

  for (const style of STYLES) {
    for (const count of COUNTS) {
      for (const separator of SEPARATORS) {
        for (const numbers of NUMBERS) {
          await page.selectOption('#username-style', style);
          await page.selectOption('#username-count', count);
          await page.selectOption('#username-separator', separator);
          await page.selectOption('#username-numbers', numbers);
          await generate(page);
          const names = await currentUsernames(page);
          assert.equal(names.length, Number(count), style + '/' + count + '/' + separator + '/' + numbers);
          assert.equal(new Set(names).size, names.length, 'batch duplicates');
          const pattern = usernamePattern(style, separator, numbers);
          for (const name of names) {
            assert.match(name, pattern, name);
            assert.equal(/corecore|core_core|core-core|core\.core/i.test(name), false, name);
          }
          assert.equal(await page.locator('#result-content .username-copy').count(), names.length);
        }
      }
    }
  }

  await page.selectOption('#username-style', 'gaming');
  await page.selectOption('#username-count', '5');
  await page.selectOption('#username-separator', 'none');
  await page.selectOption('#username-numbers', 'yes');
  await generate(page);

  await page.evaluate(() => {
    window.__clipboard = [];
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
  });
  const copyAllNames = await currentUsernames(page);
  await page.click('#copy-all-btn');
  await page.waitForFunction(() => window.__clipboard.length === 1);
  const copyAllText = await page.evaluate(() => window.__clipboard[0]);
  assert.equal(copyAllText, expectedCopyAll(copyAllNames));
  assert.equal(/^\d/.test(copyAllText), false);
  assert.equal(copyAllText.includes(CANONICAL), false);
  assert.equal(copyAllText.includes('http'), false);
  const copyAllEvents = await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'));
  assert.equal(copyAllEvents.length, 1);
  assert.equal(copyAllEvents[0][2].tool_name, 'random_username_generator');
  assert.equal(copyAllEvents[0][2].copy_target, 'result-content');

  await page.evaluate(() => {
    window.__clipboard = [];
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
  });
  const firstName = copyAllNames[0];
  const firstCopy = page.locator('#result-content .username-copy').first();
  assert.equal(await firstCopy.getAttribute('aria-label'), 'Copy ' + firstName);
  await firstCopy.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  const focusStyle = await firstCopy.evaluate((el) => {
    const style = getComputedStyle(el);
    return { outline: style.outlineStyle, width: style.outlineWidth, shadow: style.boxShadow, active: document.activeElement === el };
  });
  assert.equal(focusStyle.active, true, 'per-item Copy must be keyboard focusable');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__clipboard.length === 1);
  assert.equal(await page.evaluate(() => window.__clipboard[0]), firstName);
  const singleEvents = await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'));
  assert.equal(singleEvents.length, 1);
  assert.equal(singleEvents[0][2].copy_target, 'username-item');
  assert.equal(focusStyle.outline !== 'none' || focusStyle.shadow !== 'none' || Number.parseFloat(focusStyle.width) > 0, true, 'per-item Copy focus must be visible');

  const rowBox = await page.locator('#result-content .result-list-item').first().boundingBox();
  const nameBox = await page.locator('#result-content .username-text').first().boundingBox();
  const btnBox = await firstCopy.boundingBox();
  assert.ok(rowBox && nameBox && btnBox, 'row layout boxes');
  assert.ok(btnBox.x + btnBox.width <= rowBox.x + rowBox.width + 1, width + ' copy button overflow');
  assert.ok(nameBox.x + nameBox.width <= btnBox.x + 1, width + ' username overlaps copy button');
  assert.ok((await overflowPx(page)) <= 1, width + ' horizontal overflow ' + (await overflowPx(page)));

  await page.evaluate(() => {
    window.__shareCalls = [];
    window.__clipboard = [];
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
  });
  const shareNames = await currentUsernames(page);
  await page.click('#share-btn');
  await page.waitForFunction(() => window.__shareCalls.length === 1);
  const nativePayload = await page.evaluate(() => window.__shareCalls[0]);
  assert.equal(nativePayload.text, expectedCopyAll(shareNames));
  assert.equal(nativePayload.url, CANONICAL);
  assert.equal((await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'))).length, 0);

  await page.evaluate(() => {
    window.__clipboard = [];
    window.__toasts = [];
    const originalToast = App.showToast;
    App.showToast = function (message, type) {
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
  await page.waitForTimeout(80);
  assert.equal((await page.evaluate(() => window.__clipboard.length)), 0, 'AbortError must not copy');
  assert.equal((await page.evaluate(() => window.__toasts.some((toast) => toast.type === 'error'))), false);
  assert.equal(await page.locator('#username-manual-copy-wrap').isVisible(), false);

  await page.evaluate(() => {
    window.__clipboard = [];
    navigator.share = function () { throw new Error('share threw'); };
  });
  const syncNames = await currentUsernames(page);
  await page.click('#share-btn');
  await page.waitForFunction(() => window.__clipboard.length === 1);
  assert.equal(await page.evaluate(() => window.__clipboard[0]), expectedCopyAll(syncNames) + '\n\n' + CANONICAL);

  await page.evaluate(() => {
    window.__clipboard = [];
    navigator.share = () => Promise.reject(new Error('share failed'));
  });
  const rejectNames = await currentUsernames(page);
  await page.click('#share-btn');
  await page.waitForFunction(() => window.__clipboard.length === 1);
  assert.equal(await page.evaluate(() => window.__clipboard[0]), expectedCopyAll(rejectNames) + '\n\n' + CANONICAL);

  await page.evaluate(() => {
    window.__clipboard = [];
    delete navigator.share;
  });
  const fallbackNames = await currentUsernames(page);
  await page.click('#share-btn');
  await page.waitForFunction(() => window.__clipboard.length === 1);
  assert.equal(await page.evaluate(() => window.__clipboard[0]), expectedCopyAll(fallbackNames) + '\n\n' + CANONICAL);

  await page.evaluate(() => {
    window.__clipboard = [];
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => { throw new Error('denied'); } }
    });
    document.execCommand = () => false;
  });
  const failedCopyNames = await currentUsernames(page);
  await page.click('#copy-all-btn');
  await page.waitForSelector('#username-manual-copy-wrap', { state: 'visible' });
  assert.equal(await page.inputValue('#username-manual-copy'), expectedCopyAll(failedCopyNames));
  assert.equal((await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'))).length, 0);

  await generate(page);
  assert.equal(await page.locator('#username-manual-copy-wrap').isVisible(), false);

  await installSpies(page);
  await page.evaluate(() => {
    window.__clipboard = [];
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => { throw new Error('denied'); } }
    });
    document.execCommand = () => false;
  });
  const failedSingle = (await currentUsernames(page))[1];
  await page.locator('#result-content .username-copy').nth(1).click();
  await page.waitForSelector('#username-manual-copy-wrap', { state: 'visible' });
  assert.equal(await page.inputValue('#username-manual-copy'), failedSingle);
  assert.equal((await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'))).length, 0);

  await generate(page);
  await installSpies(page);
  await page.evaluate(() => {
    window.__rejectCopy = null;
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => new Promise((_, reject) => { window.__rejectCopy = reject; }) }
    });
    document.execCommand = () => false;
  });
  await page.click('#copy-all-btn');
  await page.waitForFunction(() => typeof window.__rejectCopy === 'function');
  await generate(page);
  const namesAfterLateCopy = await currentUsernames(page);
  await page.evaluate(() => {
    window.__execCommandCalls = 0;
    document.execCommand = () => {
      window.__execCommandCalls += 1;
      return false;
    };
  });
  await page.evaluate(() => window.__rejectCopy(new Error('denied')));
  await page.waitForTimeout(50);
  assert.equal(await page.locator('#username-manual-copy-wrap').isVisible(), false, 'stale copy failure after regenerate must not show the manual box');
  assert.deepEqual(await currentUsernames(page), namesAfterLateCopy);
  assert.equal(await page.evaluate(() => window.__execCommandCalls), 0, 'stale copy failure after regenerate must not start execCommand');
  assert.equal((await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'))).length, 0);

  await generate(page);
  await installSpies(page);
  await page.evaluate(() => {
    window.__shareCalls = [];
    window.__rejectShare = null;
    navigator.share = (payload) => {
      window.__shareCalls.push(payload);
      return new Promise((_, reject) => { window.__rejectShare = reject; });
    };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => { throw new Error('denied'); } }
    });
    document.execCommand = () => false;
  });
  const shareClick = page.click('#share-btn');
  await page.waitForFunction(() => typeof window.__rejectShare === 'function');
  await generate(page);
  const namesAfterLateShare = await currentUsernames(page);
  await page.evaluate(() => {
    window.__clipboard = [];
    window.__execCommandCalls = 0;
    document.execCommand = () => {
      window.__execCommandCalls += 1;
      return false;
    };
  });
  await page.evaluate(() => window.__rejectShare(new Error('share failed')));
  await shareClick;
  await page.waitForTimeout(50);
  assert.equal((await page.evaluate(() => window.__clipboard.length)), 0, 'stale native Share failure after regenerate must not start fallback copy');
  assert.equal(await page.evaluate(() => window.__execCommandCalls), 0, 'stale native Share failure after regenerate must not start execCommand');
  assert.equal(await page.locator('#username-manual-copy-wrap').isVisible(), false, 'stale native Share failure after regenerate must not show the manual box');
  assert.deepEqual(await currentUsernames(page), namesAfterLateShare);
  assert.equal((await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'))).length, 0);

  await page.goto(base + PAGE + '?foo=1#bar', { waitUntil: 'domcontentloaded' });
  await installSpies(page);
  await generate(page);
  await page.click('#share-btn');
  await page.waitForFunction(() => window.__shareCalls.length === 1);
  assert.equal((await page.evaluate(() => window.__shareCalls[0].url)), CANONICAL);
  await page.evaluate(() => {
    window.__clipboard = [];
    delete navigator.share;
  });
  const queryNames = await currentUsernames(page);
  await page.click('#share-btn');
  await page.waitForFunction(() => window.__clipboard.length === 1);
  const queryPayload = await page.evaluate(() => window.__clipboard[0]);
  assert.equal(queryPayload, expectedCopyAll(queryNames) + '\n\n' + CANONICAL);
  assert.equal(queryPayload.includes('?foo=1'), false);
  assert.equal(queryPayload.includes('#bar'), false);

  await page.goto(base + PAGE, { waitUntil: 'domcontentloaded' });
  await installSpies(page);
  await generate(page);
  await page.evaluate(() => {
    window.__clipboard = [];
    window.__shareCalls = [];
    window.__rejectShare = null;
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
    navigator.share = (payload) => {
      window.__shareCalls.push(payload);
      return new Promise((_, reject) => { window.__rejectShare = reject; });
    };
  });
  const pendingShare = page.click('#share-btn');
  await page.waitForFunction(() => typeof window.__rejectShare === 'function');
  const newerCopyName = (await currentUsernames(page))[0];
  await page.locator('#result-content .username-copy').first().click();
  await page.waitForFunction((name) => window.__clipboard.includes(name), newerCopyName);
  const clipboardAfterCopy = await page.evaluate(() => window.__clipboard.slice());
  await page.evaluate(() => window.__rejectShare(new Error('share failed')));
  await pendingShare;
  await page.waitForTimeout(50);
  assert.deepEqual(await page.evaluate(() => window.__clipboard.slice()), clipboardAfterCopy, 'stale native Share must not start fallback copy');
  assert.equal(await page.locator('#username-manual-copy-wrap').isVisible(), false);
  assert.equal((await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'))).length, 1);

  await page.goto(base + PAGE, { waitUntil: 'domcontentloaded' });
  await installSpies(page);
  await generate(page);
  await page.evaluate(() => {
    window.__clipboard = [];
    window.__gtagEvents = [];
    window.gtag = function () { window.__gtagEvents.push(Array.from(arguments)); };
    window.__rejectCopy = null;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text) => new Promise((resolve, reject) => {
          window.__pendingCopyText = text;
          window.__rejectCopy = () => reject(new Error('denied'));
          window.__resolveCopy = () => {
            window.__clipboard.push(text);
            resolve();
          };
        })
      }
    });
    document.execCommand = () => false;
  });
  await page.click('#copy-all-btn');
  await page.waitForFunction(() => typeof window.__rejectCopy === 'function');
  await generate(page);
  const secondCopyNames = await currentUsernames(page);
  await page.evaluate(() => {
    window.__rejectCopyFirst = window.__rejectCopy;
    window.__rejectCopy = null;
  });
  await page.click('#copy-all-btn');
  await page.waitForFunction((text) => window.__pendingCopyText === text, expectedCopyAll(secondCopyNames));
  await page.evaluate(() => window.__rejectCopyFirst());
  await page.waitForTimeout(50);
  assert.equal(await page.locator('#username-manual-copy-wrap').isVisible(), false, 'stale Copy failure must not show the manual box after a newer Copy');
  await page.evaluate(() => window.__resolveCopy());
  await page.waitForFunction(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked').length === 1);
  assert.equal(await page.evaluate(() => window.__clipboard[window.__clipboard.length - 1]), expectedCopyAll(secondCopyNames));
  assert.equal((await page.evaluate(() => window.__gtagEvents.filter((entry) => entry[1] === 'copy_result_clicked'))).length, 1);

  fs.mkdirSync(ARTIFACTS, { recursive: true });
  await page.goto(base + PAGE, { waitUntil: 'domcontentloaded' });
  await generate(page);
  const shot = path.join(ARTIFACTS, width === 1440 ? 'username-desktop-1440x900.png' : 'username-mobile-390x844.png');
  await page.screenshot({ path: shot, fullPage: false });
  assert.ok((await overflowPx(page)) <= 1, width + ' screenshot overflow');
  assert.equal(errors.length, 0, errors.join(' | '));
  await context.close();
}

async function main() {
  const { server, base } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewport(browser, base, 1440, 900);
    await runViewport(browser, base, 390, 844);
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
