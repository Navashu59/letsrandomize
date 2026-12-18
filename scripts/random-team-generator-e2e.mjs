#!/usr/bin/env node
/**
 * UX, clipboard, GA4, privacy, accessibility, and SEO checks for
 * /tools/random-team-generator/.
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
const TITLE = 'Free Random Team Generator: Split Names into Even Teams';
const DESCRIPTION = 'Paste names by line, comma, or tab and split them into random teams, groups, or pairs. Choose 2 to 50 teams or a group size. Sizes differ by at most one person.';
const OPENING = 'Paste names on separate lines, or as a comma-separated or tab-separated list. Choose any team count from 2 to 50, or a target group size, then generate. Names are shuffled and dealt so team sizes differ by at most one person. This page splits by count. It does not rank skill.';
const EXPECTED_H2 = [
  'How to Split Names into Random Teams',
  'How Uneven Teams, Groups, and Pairs Are Split',
  'Input Rules, Limits, and Local Storage',
  'Random Teams vs Skill-Balanced Teams',
  'Team Names, Captains, Copying, and Sharing',
  'Examples for Sports, Pairs, and Work Groups',
  'Frequently Asked Questions',
  'Related Tools and Guides'
];
const FAQ = [
  ['Can I choose exactly seven, nine, or eleven teams?', 'Yes. Number of Teams accepts any whole number from 2 to 50, including 7, 9, and 11. If you ask for more teams than names, the generator uses one team per name and does not create empty teams.'],
  ['Can I paste comma-separated or tab-separated names?', 'Yes. Names can be separated by line breaks, commas, or tabs. Blank entries are dropped, and spaces around each name are removed. A comma starts a new name, so write Jordan Smith as one entry if the comma is part of the person\'s name.'],
  ['How do I split a list of names into two teams?', 'Paste the names, leave Split Method on Choose number of teams, set Number of Teams to 2, and click Generate Teams. Ten names become two teams of five. The assignment is random, and the two sides differ by at most one person.'],
  ['What if I choose more teams than there are names?', 'The generator lowers the team count to the number of names, shows a notice, and does not create empty teams. Enter at least two names to generate a result.'],
  ['How are odd-sized pairs handled?', 'Choose People per Team and enter 2. With 21 names the tool makes 11 groups: ten pairs and one person alone. If you would rather have one group of three and nine pairs, set Number of Teams to 10 instead.'],
  ['Can I keep two people together or apart?', 'No. This generator shuffles every parsed name and does not provide keep-together or keep-apart rules. If you need those constraints, arrange the final teams manually.'],
  ['Will Regenerate avoid the same teammates?', 'No. Regenerate Teams shuffles the full list again. People who were teammates before may be placed together again.'],
  ['What if two people have the same name?', 'Each parsed name is one entry. Duplicate names stay in the list and a notice appears. Add a last initial or another label if two different people share a name, and remove accidental repeats before generating.'],
  ['Where are names and recent results stored?', 'Names are split in your browser. Recent Results keeps the last 10 team summaries, including names, in this browser\'s local storage until you click Clear. Save List stores a roster on this device only when you choose to save it. This tool does not upload the names. Loading the page still makes normal requests for HTML, scripts, styles, and analytics.'],
  ['Does Share Page Link send my team assignments?', 'No. On supported devices it shares a general message and this page\'s URL; otherwise it copies the link. Use Copy All Teams or Copy CSV Text to send the actual names and assignments.']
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

function parseRgb(value) {
  const m = String(value).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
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

async function headingOutline(page) {
  return page.evaluate(() => [...document.querySelectorAll('h1,h2,h3')].map((node) => [node.tagName, node.textContent.replace(/\s+/g, ' ').trim()]));
}

async function teamSizes(page) {
  return page.evaluate(() => window.TeamPage.getLastTeams().map((team) => team.length).sort((a, b) => b - a));
}

async function toastTexts(page) {
  return page.locator('.toast').allTextContents();
}

const { server, base } = await startServer();
fs.mkdirSync(ARTIFACTS, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
const page = await context.newPage();
page.setDefaultTimeout(30000);
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(error.message));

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
  await page.goto(base + '/tools/random-team-generator/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.TeamPage && window.App);

  await check('quick answer and hero byline contrast', async () => {
    const style = await page.evaluate(() => {
      const box = document.querySelector('.quick-answer');
      return {
        boxColor: getComputedStyle(box).color,
        boxBg: getComputedStyle(box).backgroundColor,
        byline: getComputedStyle(document.querySelector('.tool-hero .eeat-byline')).color,
        author: getComputedStyle(document.querySelector('.tool-hero .eeat-byline .author')).color,
        sep: getComputedStyle(document.querySelector('.tool-hero .eeat-byline .sep')).color,
        time: getComputedStyle(document.querySelector('.tool-hero .eeat-byline time')).color
      };
    });
    const boxFg = parseRgb(style.boxColor);
    const boxBg = parseRgb(style.boxBg);
    assert.ok(contrast(boxFg, boxBg) >= 4.5, 'quick answer contrast ' + contrast(boxFg, boxBg));
    const stops = [[17, 24, 39], [30, 58, 95], [6, 78, 59]];
    for (const color of [style.byline, style.author, style.sep, style.time]) {
      const rgb = parseRgb(color);
      for (const stop of stops) assert.ok(contrast(rgb, stop) >= 4.5, color + ' vs ' + stop);
    }
  });

  await check('comma, newline, tab parsing, blanks, and duplicate notice', async () => {
    await page.fill('#players-input', 'Alice, Bob, Charlie');
    await page.waitForFunction(() => document.getElementById('parse-status').textContent === '3 names ready');
    await page.fill('#players-input', 'Alice\n\nBob\nCharlie\n');
    await page.waitForFunction(() => document.getElementById('parse-status').textContent === '3 names ready');
    await page.fill('#players-input', 'Alice\tBob\tCharlie');
    await page.waitForFunction(() => document.getElementById('parse-status').textContent === '3 names ready');
    await page.fill('#players-input', 'Alice\nBob\nAlice');
    await page.waitForFunction(() => !document.getElementById('dup-notice').hidden);
    assert.match(await page.locator('#dup-notice').textContent(), /Alice/);
    await page.click('#generate-btn');
    await page.locator('#result-display').waitFor({ state: 'visible' });
    const names = (await page.evaluate(() => window.TeamPage.getLastTeams().flat())).sort();
    assert.deepEqual(names, ['Alice', 'Alice', 'Bob']);
  });

  await check('0 and 1 name validation does not increment the session counter', async () => {
    await page.fill('#players-input', '   \n  ');
    await page.click('#generate-btn');
    await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((node) => /player names first/i.test(node.textContent)));
    assert.equal(await page.locator('#result-display').isVisible(), false);
    assert.equal((await page.locator('#session-counter').textContent()).trim(), '');
    await page.fill('#players-input', 'OnlyOne');
    await page.click('#generate-btn');
    await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((node) => /at least 2 players/i.test(node.textContent)));
    assert.equal(await page.locator('#result-display').isVisible(), false);
    assert.equal((await page.locator('#session-counter').textContent()).trim(), '');
  });

  await check('7, 9, and 11 team counts and uneven splits', async () => {
    const names = Array.from({ length: 22 }, (_, i) => 'P' + (i + 1)).join('\n');
    await page.fill('#players-input', names);
    for (const count of [7, 9, 11]) {
      await page.fill('#team-count', String(count));
      await page.click('#generate-btn');
      await page.locator('#result-display').waitFor({ state: 'visible' });
      const sizes = await teamSizes(page);
      assert.equal(sizes.length, count);
      assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, JSON.stringify(sizes));
      assert.equal(sizes.reduce((sum, n) => sum + n, 0), 22);
    }
    await page.fill('#players-input', Array.from({ length: 27 }, (_, i) => 'N' + (i + 1)).join('\n'));
    await page.selectOption('#split-method', 'size');
    await page.fill('#people-per-team', '4');
    await page.click('#generate-btn');
    await page.locator('#result-display').waitFor({ state: 'visible' });
    assert.deepEqual(await teamSizes(page), [4, 4, 4, 4, 4, 4, 3]);
  });

  await check('people per team bounds are not silently clamped', async () => {
    await page.fill('#players-input', 'Alice\nBob\nCharlie\nDiana');
    await page.selectOption('#split-method', 'size');
    for (const value of ['1', '25', '-3', '3.7', '']) {
      await page.fill('#people-per-team', value);
      await page.click('#generate-btn');
      await page.waitForFunction(() => !document.getElementById('people-per-team-error').hidden);
      assert.equal(await page.locator('#people-per-team').inputValue(), value);
      assert.equal(await page.locator('#result-display').isVisible(), false);
    }
    await page.fill('#people-per-team', '2');
    await page.click('#generate-btn');
    await page.locator('#result-display').waitFor({ state: 'visible' });
    assert.deepEqual(await teamSizes(page), [2, 2]);
  });

  await check('name length and list length limits stay visible', async () => {
    const longName = 'A'.repeat(121);
    await page.selectOption('#split-method', 'teams');
    await page.fill('#team-count', '2');
    await page.fill('#players-input', longName + '\nBob');
    await page.waitForFunction(() => !document.getElementById('limit-notice').hidden);
    await page.click('#generate-btn');
    assert.match(await page.locator('#players-input').inputValue(), new RegExp('A{121}'));
    assert.equal(await page.locator('#result-display').isVisible(), false);
    const tooMany = Array.from({ length: 501 }, (_, i) => 'N' + (i + 1)).join('\n');
    await page.fill('#players-input', tooMany);
    await page.waitForFunction(() => /500 names/.test(document.getElementById('limit-notice').textContent));
    await page.click('#generate-btn');
    assert.equal((await page.locator('#players-input').inputValue()).split('\n').length, 501);
    assert.equal(await page.locator('#result-display').isVisible(), false);
  });

  await check('successful copy fires copy_result_clicked and matches the cards', async () => {
    await page.fill('#players-input', 'Alice\nBob\nCharlie\nDiana');
    await page.selectOption('#team-mode', 'captains');
    await page.fill('#team-count', '2');
    await page.click('#generate-btn');
    await page.locator('#result-display').waitFor({ state: 'visible' });
    const visible = await page.locator('#teams-output').innerText();
    assert.match(visible, /Captain/);
    await page.evaluate(() => { window.dataLayer.length = 0; });
    await page.click('#copy-teams-btn');
    await page.waitForFunction(() => (window.dataLayer || []).some((entry) => Array.from(entry)[1] === 'copy_result_clicked'));
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const expected = await page.evaluate(() => window.TeamPage.formatTeamsText());
    assert.equal(copied, expected);
    assert.match(copied, /\(Captain\)/);
    const events = namedEvents(await gaEvents(page), 'copy_result_clicked');
    assert.equal(events.length, 1);
    assert.equal(events[0].tool_name, 'random_team_generator');
    await page.screenshot({ path: path.join(ARTIFACTS, 'team-desktop-generated-1280.png'), fullPage: false });
  });

  await check('simulated clipboard failure never claims success or fires copy_result_clicked', async () => {
    await page.waitForFunction(() => document.getElementById('copy-teams-btn').textContent.trim() === 'Copy All Teams');
    await page.evaluate(() => {
      document.querySelectorAll('.toast').forEach((node) => node.remove());
      window.dataLayer.length = 0;
      navigator.clipboard.writeText = () => Promise.reject(new Error('denied'));
      Document.prototype.execCommand = () => false;
    });
    await page.click('#copy-teams-btn');
    await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((node) => /Failed to copy/.test(node.textContent)));
    const toasts = await toastTexts(page);
    assert.equal(toasts.some((text) => /Copied to clipboard/.test(text)), false);
    assert.equal((await page.locator('#copy-teams-btn').textContent()).trim(), 'Copy All Teams');
    assert.equal(namedEvents(await gaEvents(page), 'copy_result_clicked').length, 0);
  });

  await check('stale results clear and captain labels stay consistent with copy', async () => {
    await page.goto(base + '/tools/random-team-generator/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.TeamPage);
    await page.fill('#players-input', 'Alice\nBob\nCharlie\nDiana');
    await page.selectOption('#team-mode', 'captains');
    await page.click('#generate-btn');
    await page.locator('#result-display').waitFor({ state: 'visible' });
    assert.match(await page.locator('#teams-output').innerText(), /Captain/);
    await page.selectOption('#team-mode', 'equal');
    await page.waitForFunction(() => document.getElementById('result-display').style.display === 'none');
    assert.equal(await page.locator('.captain-badge').count(), 0);
    assert.match(await page.locator('#stale-note').textContent(), /Generate teams again/);
    const staleCopy = await page.evaluate(() => {
      window.__staleToast = '';
      const original = App.showToast;
      App.showToast = function(message) { window.__staleToast = message; original.apply(this, arguments); };
      document.getElementById('copy-teams-btn').click();
      return window.__staleToast;
    });
    assert.match(staleCopy, /Generate teams first/);
    await page.click('#generate-btn');
    await page.locator('#result-display').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.captain-badge').count(), 0);
    const copied = await page.evaluate(() => window.TeamPage.formatTeamsText());
    assert.equal(/Captain/.test(copied), false);
    await page.fill('#players-input', 'Alice\nBob\nCharlie\nDiana\nEve');
    await page.waitForFunction(() => document.getElementById('result-display').style.display === 'none');
  });

  await check('long unbroken names do not overflow on desktop', async () => {
    const longName = 'Z'.repeat(120);
    await page.fill('#players-input', longName + '\nBob');
    await page.click('#generate-btn');
    await page.locator('#result-display').waitFor({ state: 'visible' });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, 'desktop overflow ' + overflow);
  });

  await check('FAQ aria-expanded single toggle, heading outline, SEO, and recent results clear', async () => {
    assert.equal(await page.title(), TITLE);
    assert.equal(await page.locator('meta[name="description"]').getAttribute('content'), DESCRIPTION);
    assert.equal(await page.locator('#opening-answer').textContent(), OPENING);
    assert.deepEqual(await page.locator('main h2').allTextContents(), EXPECTED_H2);
    const jsonLd = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
    const faqLd = jsonLd.find((block) => block['@type'] === 'FAQPage');
    assert.equal(faqLd.mainEntity.length, FAQ.length);
    for (let i = 0; i < FAQ.length; i++) {
      assert.equal(faqLd.mainEntity[i].name, FAQ[i][0]);
      assert.equal(faqLd.mainEntity[i].acceptedAnswer.text, FAQ[i][1]);
      assert.equal((await page.locator('#faq-q-' + (i + 1)).innerText()).replace(/\s+/g, ' ').trim(), FAQ[i][0]);
      assert.equal((await page.locator('#faq-a-' + (i + 1) + ' .faq-answer-inner').textContent()).trim(), FAQ[i][1]);
    }
    const before = await headingOutline(page);
    await page.fill('#players-input', 'Alice\nBob\nCharlie\nDiana');
    await page.click('#generate-btn');
    await page.locator('#result-display').waitFor({ state: 'visible' });
    const after = await headingOutline(page);
    assert.deepEqual(after, before);
    assert.equal(after.filter((row) => row[0] === 'H1').length, 1);
    const btn = page.locator('#faq-q-1');
    await btn.click();
    assert.equal(await btn.getAttribute('aria-expanded'), 'true');
    await btn.click();
    assert.equal(await btn.getAttribute('aria-expanded'), 'false');
    await btn.focus();
    await page.keyboard.press('Enter');
    assert.equal(await btn.getAttribute('aria-expanded'), 'true');
    await page.locator('#faq-q-2').click();
    assert.equal(await btn.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#faq-q-2').getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('[data-faq-managed="page"]').count(), 1);
    await page.locator('#history-panel').scrollIntoViewIfNeeded();
    assert.ok((await page.locator('.history-item').count()) >= 1);
    await page.click('#clear-history-btn');
    await page.waitForFunction(() => document.querySelectorAll('.history-item').length === 0);
    const stored = await page.evaluate(() => localStorage.getItem('lr_history__tools_random-team-generator_'));
    assert.equal(stored, null);
    execSync('node scripts/my-lists-seo-diff.js', { cwd: ROOT, stdio: 'inherit' });
  });

  async function confirmPreset(target) {
    await target.click('[data-preset="pe"]');
    await target.locator('#preset-confirm').waitFor({ state: 'visible' });
    await target.click('#preset-confirm-btn');
  }

  async function controlSnapshot(target) {
    return target.evaluate(() => ({
      names: document.getElementById('players-input').value,
      method: document.getElementById('split-method').value,
      teams: document.getElementById('team-count').value,
      size: document.getElementById('people-per-team').value,
      mode: document.getElementById('team-mode').value,
      teamNames: document.getElementById('team-names-input').value,
      html: document.getElementById('teams-output').innerHTML,
      display: document.getElementById('result-display').style.display,
      history: document.querySelectorAll('#history-panel .history-item').length
    }));
  }

  async function checkPresetOverwrite(target, label) {
    await target.goto(base + '/tools/random-team-generator/', { waitUntil: 'domcontentloaded' });
    await target.waitForFunction(() => window.TeamPage);
    await target.fill('#players-input', '   \n\t  ');
    await target.click('[data-preset="basketball"]');
    await target.locator('#result-display').waitFor({ state: 'visible' });
    assert.equal(await target.locator('#preset-confirm').isVisible(), false, label + ' whitespace preset showed a confirmation');
    assert.equal((await target.inputValue('#players-input')).split('\n').length, 10);

    await target.goto(base + '/tools/random-team-generator/', { waitUntil: 'domcontentloaded' });
    await target.fill('#players-input', '');
    await target.click('[data-preset="pairs"]');
    await target.locator('#result-display').waitFor({ state: 'visible' });
    assert.equal(await target.locator('#preset-confirm').isVisible(), false, label + ' empty preset showed a confirmation');
    assert.equal(await target.inputValue('#split-method'), 'size');
    assert.equal((await target.inputValue('#players-input')).split('\n').length, 9);

    await target.goto(base + '/tools/random-team-generator/', { waitUntil: 'domcontentloaded' });
    await target.fill('#players-input', 'Nia\nOmar\nPriya\nQuinn');
    await target.selectOption('#split-method', 'size');
    await target.fill('#people-per-team', '5');
    await target.selectOption('#split-method', 'teams');
    await target.fill('#team-count', '3');
    await target.selectOption('#team-mode', 'captains');
    await target.fill('#team-names-input', 'Wolves\nHawks\nBears');
    await target.click('#generate-btn');
    await target.locator('.captain-badge').first().waitFor({ state: 'visible' });
    const before = await controlSnapshot(target);
    assert.ok(before.history >= 1, label + ' recent results missing');
    await target.click('[data-preset="basketball"]');
    await target.locator('#preset-confirm').waitFor({ state: 'visible' });
    assert.deepEqual(await controlSnapshot(target), before, label + ' warning changed the current teams');
    const confirmBox = await target.locator('#preset-confirm-btn').boundingBox();
    const cancelBox = await target.locator('#preset-cancel-btn').boundingBox();
    assert.ok(confirmBox && confirmBox.height >= 44 && confirmBox.width >= 44, label + ' confirm target ' + JSON.stringify(confirmBox));
    assert.ok(cancelBox && cancelBox.height >= 44 && cancelBox.width >= 44, label + ' cancel target ' + JSON.stringify(cancelBox));
    await target.click('#preset-cancel-btn');
    assert.equal(await target.locator('#preset-confirm').isVisible(), false);
    assert.deepEqual(await controlSnapshot(target), before, label + ' cancel changed names, settings, or results');

    await target.click('[data-preset="project"]');
    await target.locator('#preset-confirm').waitFor({ state: 'visible' });
    await target.click('#preset-confirm-btn');
    await target.locator('#preset-confirm').waitFor({ state: 'hidden' });
    await target.locator('#result-display').waitFor({ state: 'visible' });
    assert.equal((await target.inputValue('#players-input')).split('\n').length, 12);
    assert.equal(await target.inputValue('#split-method'), 'teams');
    assert.equal(await target.inputValue('#team-count'), '4');
    assert.equal(await target.locator('.team-card').count(), 4);
    assert.equal(await target.locator('.captain-badge').count(), 0);
    assert.ok((await controlSnapshot(target)).history >= before.history + 1, label + ' confirmed example did not save a recent result');

    const exampleNames = await target.inputValue('#players-input');
    await target.click('[data-lr-action="save"]');
    await target.locator('.lr-lists-popover input').waitFor({ state: 'visible' });
    await target.fill('.lr-lists-popover input', 'Preset guard ' + label);
    await target.click('.lr-lists-popover [data-act="save"]');
    await target.locator('.lr-lists-source-bar').waitFor({ state: 'visible' });
    assert.equal(await target.inputValue('#players-input'), exampleNames, label + ' saving a list changed the names');
    await target.fill('#players-input', 'Changed after save');
    await target.click('[data-lr-action="picker"]');
    await target.locator('.lr-lists-picker [data-load]').waitFor({ state: 'visible' });
    await target.click('.lr-lists-picker [data-load]');
    await target.waitForFunction((names) => document.getElementById('players-input').value === names, exampleNames);
    await target.click('#clear-history-btn');
    await target.waitForFunction(() => document.querySelectorAll('#history-panel .history-item').length === 0);
  }

  await check('presets demonstrate different scenarios', async () => {
    await page.goto(base + '/tools/random-team-generator/', { waitUntil: 'domcontentloaded' });
    await page.click('[data-preset="basketball"]');
    await page.locator('#result-display').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#preset-confirm').isVisible(), false);
    assert.equal((await page.inputValue('#players-input')).split('\n').length, 10);
    assert.equal(await page.inputValue('#team-count'), '2');
    assert.equal(await page.inputValue('#split-method'), 'teams');
    await confirmPreset(page);
    await page.locator('#result-display').waitFor({ state: 'visible' });
    assert.equal((await page.inputValue('#players-input')).split('\n').length, 20);
    assert.equal(await page.inputValue('#team-count'), '4');
    await page.click('[data-preset="pairs"]');
    await page.locator('#preset-confirm').waitFor({ state: 'visible' });
    await page.click('#preset-confirm-btn');
    await page.locator('#result-display').waitFor({ state: 'visible' });
    assert.equal(await page.inputValue('#split-method'), 'size');
    assert.equal(await page.inputValue('#people-per-team'), '2');
    assert.equal((await page.inputValue('#players-input')).split('\n').length, 9);
    assert.deepEqual(await teamSizes(page), [2, 2, 2, 2, 1]);
    await page.click('[data-preset="project"]');
    await page.locator('#preset-confirm').waitFor({ state: 'visible' });
    await page.click('#preset-confirm-btn');
    await page.locator('#result-display').waitFor({ state: 'visible' });
    assert.equal((await page.inputValue('#players-input')).split('\n').length, 12);
    assert.equal(await page.inputValue('#team-count'), '4');
    assert.equal(await page.inputValue('#split-method'), 'teams');
  });

  await check('preset overwrite confirmation on desktop', async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await checkPresetOverwrite(page, 'desktop');
  });

  await check('preset overwrite confirmation on mobile', async () => {
    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });
    const mobilePage = await mobile.newPage();
    try {
      await checkPresetOverwrite(mobilePage, 'mobile');
    } finally {
      await mobile.close();
    }
  });

  await check('desktop and mobile screenshots, overflow, and touch targets', async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(base + '/tools/random-team-generator/', { waitUntil: 'domcontentloaded' });
    await page.screenshot({ path: path.join(ARTIFACTS, 'team-desktop-initial-1280.png'), fullPage: false });
    await page.fill('#players-input', 'Alice\nBob\nCharlie\nDiana\nEve\nFrank\nGrace\nHank');
    await page.click('#generate-btn');
    await page.locator('#result-display').waitFor({ state: 'visible' });
    await page.locator('#teams-output').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(ARTIFACTS, 'team-desktop-generated-1280.png'), fullPage: false });

    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });
    await mobile.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    const m = await mobile.newPage();
    await m.goto(base + '/tools/random-team-generator/', { waitUntil: 'domcontentloaded' });
    await m.waitForFunction(() => window.TeamPage);
    const inputBox = await m.locator('#players-input').boundingBox();
    assert.ok(inputBox, 'players input missing');
    assert.ok(inputBox.y < 844, 'players input starts below the mobile fold: ' + inputBox.y);
    await m.screenshot({ path: path.join(ARTIFACTS, 'team-mobile-initial-390.png'), fullPage: false });
    await m.fill('#players-input', 'Alice\nBob\nCharlie\nDiana\nEve\nFrank');
    await m.click('#generate-btn');
    await m.locator('#result-display').waitFor({ state: 'visible' });
    await m.locator('#teams-output').scrollIntoViewIfNeeded();
    await m.screenshot({ path: path.join(ARTIFACTS, 'team-mobile-generated-390.png'), fullPage: false });
    const longName = 'Z'.repeat(120);
    await m.fill('#players-input', longName + '\nBob\nCara\nDrew');
    await m.click('#generate-btn');
    await m.locator('#result-display').waitFor({ state: 'visible' });
    const overflow = await m.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, 'mobile overflow ' + overflow);
    const targets = await m.evaluate(() => {
      const nodes = [...document.querySelectorAll('#generate-btn, .preset-btn, .copy-btn, #again-btn, #clear-history-btn, #team-count, #split-method, #team-mode')];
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
  });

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
