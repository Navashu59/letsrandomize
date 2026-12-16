#!/usr/bin/env node
/**
 * Site-wide tool_used e2e for all 36 public/tools pages.
 * Serves local public/, intercepts GA4 / AdSense / Cloudflare Insights,
 * and asserts dataLayer events (not source-code presence).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', 'public');
const require = createRequire(import.meta.url);
let chromium;
try { chromium = (await import('playwright')).chromium; }
catch {
  const candidates = [
    path.resolve(__dirname, '..', '..', 'wt-24-deps', 'node_modules', 'playwright'),
    path.resolve(__dirname, '..', '..', 'wt-26-memory', 'node_modules', 'playwright'),
  ];
  let mod;
  for (const c of candidates) {
    try { mod = require(c); break; } catch {}
  }
  if (!mod) throw new Error('playwright not found');
  chromium = mod.chromium;
}

const SENTINEL = 'SENTINEL_PII_31415';
const BLOCK = /google-analytics|googletagmanager|analytics\.google|\/g\/collect|googlesyndication|doubleclick|googleadservices|adservice\.google|cloudflareinsights/;

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const filePath = path.join(ROOT, reqPath === '/' ? 'index.html' : reqPath);
      const resolved = path.resolve(filePath);
      if (!resolved.startsWith(path.resolve(ROOT))) { res.writeHead(403); res.end('Forbidden'); return; }
      fs.readFile(resolved, (err, data) => {
        if (err) {
          const index = path.join(resolved, 'index.html');
          fs.readFile(index, (err2, data2) => {
            if (err2) { res.writeHead(404); res.end('Not found'); }
            else { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(data2); }
          });
          return;
        }
        const ext = path.extname(resolved);
        const ct = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.svg': 'image/svg+xml', '.json': 'application/json' }[ext] || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': ct });
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, base: 'http://127.0.0.1:' + server.address().port }));
  });
}

function eventsFrom(layer) {
  return (layer || []).filter((e) => e && e[0] === 'event').map((e) => ({ name: e[1], params: e[2] || {} }));
}

async function readEvents(page) {
  return eventsFrom(await page.evaluate(() => (window.dataLayer || []).map((x) => Array.from(x))));
}

function toolUsed(ev) { return ev.filter((e) => e.name === 'tool_used'); }
function repeats(ev) { return ev.filter((e) => e.name === 'repeat_tool_use'); }

function assertSnake(name) {
  assert.match(name, /^[a-z0-9]+(_[a-z0-9]+)*$/, 'tool_name must be snake_case: ' + name);
  assert.doesNotMatch(name, /-/);
}

function assertNoSensitive(ev, extra = []) {
  const blob = JSON.stringify(ev);
  assert.ok(!blob.includes(SENTINEL), 'sentinel leaked into events');
  for (const s of extra) assert.ok(!blob.includes(s), 'sensitive leaked: ' + s);
}

const ALLOWED_PARAM_KEYS = new Set([
  'tool_name','use_count_bucket','page_path','page_location','experiment_phase','is_returning_browser',
  'play_mode','score_bucket','gen','share_entry','mode','duplicate_mode','duplicates_removed_bucket',
  'list_size_bucket','result_size_bucket','split_method','team_mode','team_count_bucket','remove_winner',
  'duration_bucket','send_to','event_callback','event_timeout','value','currency','transaction_id',
]);

function assertParamsOk(ev) {
  for (const e of toolUsed(ev).concat(repeats(ev))) {
    assertSnake(e.params.tool_name);
    for (const k of Object.keys(e.params)) {
      // gtag may add internal keys; only flag clearly sensitive
      if (/password|email|seed|hash|items|content|list_text|name_text|result_text/i.test(k)) {
        throw new Error('forbidden param key ' + k);
      }
    }
  }
}
async function clearLayer(page) {
  await page.evaluate(() => { window.dataLayer = []; });
}

async function waitToolUsed(page, n, timeout = 15000) {
  await page.waitForFunction((need) => {
    const layer = window.dataLayer || [];
    let c = 0;
    for (const entry of layer) {
      const arr = Array.from(entry);
      if (arr[0] === 'event' && arr[1] === 'tool_used') c++;
    }
    return c >= need;
  }, n, { timeout });
}

async function clickGenerate(page) {
  await page.locator('#generate-btn').click();
}

async function simpleGenerate(page) {
  await clickGenerate(page);
  await page.locator('#result-display').waitFor({ state: 'visible', timeout: 10000 });
}

const recipes = {
  'list-randomizer': {
    name: 'list_randomizer',
    async success(page) {
      await page.locator('#list-input').fill('Alice\nBob\nCarol\nDave');
      await simpleGenerate(page);
    },
    async invalid(page) {
      await page.locator('#list-input').fill('   \n  ');
      await clickGenerate(page);
      await page.waitForTimeout(500);
    },
  },
  'random-team-generator': {
    name: 'random_team_generator',
    async success(page) {
      await page.locator('textarea').first().fill('A\nB\nC\nD');
      await simpleGenerate(page);
    },
    async invalid(page) {
      await page.locator('textarea').first().fill('OnlyOne');
      await clickGenerate(page);
      await page.waitForTimeout(500);
    },
  },
  'spin-the-wheel': {
    name: 'spin_the_wheel',
    async success(page) {
      // ensure options exist then spin
      const spin = page.locator('#spin-btn, #spinBtn, button:has-text("Spin")').first();
      await spin.click();
      await page.waitForFunction(() => {
        const layer = window.dataLayer || [];
        return layer.some((e) => Array.from(e)[0] === 'event' && Array.from(e)[1] === 'tool_used');
      }, null, { timeout: 20000 });
    },
  },
  'coin-flip-simulator': {
    name: 'coin_flip_simulator',
    async success(page) {
      await page.locator('#flip-btn').click();
      await page.locator('#result-display').waitFor({ state: 'visible', timeout: 10000 });
    },
  },
  'dice-roller': {
    name: 'dice_roller',
    async success(page) {
      await page.locator('#roll-btn').click();
      await page.locator('#result-display').waitFor({ state: 'visible', timeout: 10000 });
    },
  },
  'random-animal-generator': { name: 'random_animal_generator', success: simpleGenerate },
  'random-color-generator': {
    name: 'random_color_generator',
    async success(page) {
      await page.locator('#generate-btn').click();
      await waitToolUsed(page, 1, 10000);
    },
  },
  'random-country-generator': { name: 'random_country_generator', success: simpleGenerate },
  'random-date-generator': {
    name: 'random_date_generator',
    async success(page) {
      await page.evaluate(() => {
        document.getElementById('date-from').value = '2000-01-01';
        document.getElementById('date-to').value = '2026-12-31';
      });
      await page.locator('#generate-btn').click();
      await page.locator('#result-display').waitFor({ state: 'visible', timeout: 10000 });
    },
    async invalid(page) {
      await page.evaluate(() => {
        document.getElementById('date-from').value = '';
        document.getElementById('date-to').value = '';
      });
      await page.locator('#generate-btn').click();
      await page.waitForTimeout(400);
    },
  },
  'random-emoji-generator': { name: 'random_emoji_generator', success: simpleGenerate },
  'random-joke-generator': { name: 'random_joke_generator', success: simpleGenerate },
  'random-letter-generator': { name: 'random_letter_generator', success: simpleGenerate },
  'random-name-generator': { name: 'random_name_generator', success: simpleGenerate, sensitive: [] },
  'random-number-generator': {
    name: 'random_number_generator',
    async success(page) {
      await page.locator('#num-min').fill('1');
      await page.locator('#num-max').fill('10');
      await page.locator('#num-count').fill('1');
      await page.locator('#generate-btn').click();
      await page.locator('#result-display').waitFor({ state: 'visible', timeout: 10000 });
    },
    async invalid(page) {
      await page.evaluate((s) => {
        document.getElementById('num-min').value = s;
        document.getElementById('num-max').value = 'x';
      }, SENTINEL);
      await page.locator('#generate-btn').click();
      await page.waitForTimeout(400);
    },
  },
  'random-password-generator': {
    name: 'random_password_generator',
    async success(page) {
      for (const id of ['pwd-upper','pwd-lower','pwd-numbers','pwd-symbols']) {
        const el = page.locator('#' + id);
        if (!(await el.isChecked())) await el.check();
      }
      await page.locator('#generate-btn').click();
      await page.locator('#result-display').waitFor({ state: 'visible', timeout: 10000 });
      const pw = await page.locator('#result-content').innerText();
      return { extraSensitive: pw.trim().split(/\s+/).filter((s) => s.length > 5).slice(0, 3) };
    },
    async invalid(page) {
      for (const id of ['pwd-upper','pwd-lower','pwd-numbers','pwd-symbols']) {
        const el = page.locator('#' + id);
        if (await el.isChecked()) await el.uncheck();
      }
      await page.locator('#generate-btn').click();
      await page.waitForTimeout(400);
    },
  },
  'random-quote-generator': { name: 'random_quote_generator', success: simpleGenerate },
  'random-sentence-generator': { name: 'random_sentence_generator', success: simpleGenerate },
  'random-username-generator': { name: 'random_username_generator', success: simpleGenerate },
  'random-word-generator': { name: 'random_word_generator', success: simpleGenerate },
  'yes-or-no-generator': {
    name: 'yes_or_no_generator',
    async success(page) {
      await page.locator('#yesno-mode').selectOption('yesno');
      await page.locator('#generate-btn').click();
      await page.locator('#result-display').waitFor({ state: 'visible', timeout: 10000 });
    },
    async invalid(page) {
      await page.locator('#yesno-mode').selectOption('custom');
      await page.locator('#custom-options').fill(SENTINEL);
      await page.locator('#generate-btn').click();
      await page.waitForTimeout(500);
    },
  },
  'random-poem-generator': {
    name: 'random_poem_generator',
    async afterLoad(page) {
      // auto poem at 300ms must NOT count
      await page.waitForTimeout(800);
    },
    async success(page) {
      await page.locator('#generate-btn').click();
      await page.locator('#poem-output').waitFor({ state: 'visible', timeout: 5000 });
    },
  },
  'never-have-i-ever-generator': { name: 'never_have_i_ever_generator', success: simpleGenerate },
  'random-adjective-generator': { name: 'random_adjective_generator', success: simpleGenerate },
  'random-card-picker': { name: 'random_card_picker', success: simpleGenerate },
  'random-decision-maker': { name: 'random_decision_maker', success: simpleGenerate },
  'random-noun-generator': { name: 'random_noun_generator', success: simpleGenerate },
  'random-question-generator': { name: 'random_question_generator', success: simpleGenerate },
  'truth-or-dare-generator': { name: 'truth_or_dare_generator', success: simpleGenerate },
  'would-you-rather-generator': { name: 'would_you_rather_generator', success: simpleGenerate },
  'chimp-test': {
    name: 'chimp_test',
    async success(page) {
      const startVisible = await page.locator('#start-btn').isVisible().catch(() => false);
      if (startVisible) await page.locator('#start-btn').click();
      else await page.locator('#retry-btn').click();
      for (let strike = 0; strike < 3; strike++) {
        await page.waitForFunction(() => document.querySelectorAll('.chimp-cell.hidden').length > 0, null, { timeout: 10000 });
        const wrongPos = await page.evaluate(() => {
          const cells = [...document.querySelectorAll('.chimp-cell.hidden')];
          const wrong = cells.find((c) => String(c.dataset.num) !== '1') || cells[cells.length - 1];
          return wrong ? wrong.dataset.pos : null;
        });
        if (wrongPos == null) throw new Error('chimp: no clickable cell');
        await page.locator('.chimp-cell.hidden[data-pos="' + wrongPos + '"]').click({ force: true });
        await page.waitForTimeout(700);
        const done = await page.evaluate(() => {
          const el = document.getElementById('result-screen');
          return !!(el && el.style.display === 'block');
        });
        if (done) break;
      }
      await page.waitForFunction(() => {
        const el = document.getElementById('result-screen');
        return el && el.style.display === 'block';
      }, null, { timeout: 10000 });
      await waitToolUsed(page, 1, 5000);
    },
  },
  'typing-speed-test': {
    name: 'typing_speed_test',
    async success(page) {
      await page.locator('.time-btn[data-time="15"]').click();
      const input = page.locator('#typing-input');
      await input.click();
      const end = Date.now() + 17000;
      while (Date.now() < end) {
        await input.type('a', { delay: 0 });
        const ev = await readEvents(page);
        if (toolUsed(ev).length >= 1) break;
        await page.waitForTimeout(200);
      }
      await waitToolUsed(page, 1, 5000);
    },
  },
  'cps-test': {
    name: 'cps_test',
    async success(page) {
      await page.locator('.cps-timer-btn[data-dur="1"]').click();
      const area = page.locator('#cps-area');
      await area.click();
      const end = Date.now() + 2500;
      while (Date.now() < end) {
        const ev = await readEvents(page);
        if (toolUsed(ev).length >= 1) break;
        await area.dispatchEvent('mousedown');
        await page.waitForTimeout(20);
      }
      await waitToolUsed(page, 1, 10000);
      await page.waitForTimeout(300);
    },
  },
  'aim-trainer': {
    name: 'aim_trainer',
    async success(page) {
      await page.locator('#arena').click();
      await page.waitForFunction(() => document.querySelector('.aim-target'), null, { timeout: 10000 });
      for (let i = 0; i < 80; i++) {
        const ev = await readEvents(page);
        if (toolUsed(ev).length >= 1) break;
        await page.evaluate(() => {
          const arena = document.getElementById('arena');
          const t = arena && arena.querySelector('.aim-target');
          if (!arena || !t) return false;
          const tr = t.getBoundingClientRect();
          arena.dispatchEvent(new MouseEvent('click', {
            bubbles: true,
            clientX: tr.left + tr.width / 2,
            clientY: tr.top + tr.height / 2,
          }));
          return true;
        });
        await page.waitForTimeout(20);
      }
      await waitToolUsed(page, 1, 20000);
    },
  },
  'number-memory-test': {
    name: 'number_memory_test',
    async success(page) {
      await page.waitForFunction(() => {
        const start = document.getElementById('startBtn');
        const again = document.getElementById('playAgainBtn');
        const startOk = start && start.offsetParent !== null;
        const againOk = again && again.offsetParent !== null;
        return startOk || againOk;
      }, null, { timeout: 20000 });
      await page.evaluate(() => {
        const start = document.getElementById('startBtn');
        const again = document.getElementById('playAgainBtn');
        if (start && start.offsetParent !== null) start.click();
        else if (again) again.click();
      });
      await page.waitForFunction(() => {
        const el = document.getElementById('answerInput');
        return el && el.offsetParent !== null;
      }, null, { timeout: 25000 });
      await page.evaluate(() => {
        const input = document.getElementById('answerInput');
        input.value = '0';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('submitBtn').click();
      });
      await page.waitForFunction(() => {
        const el = document.getElementById('gameOver');
        return el && el.style.display !== 'none' && el.offsetParent !== null;
      }, null, { timeout: 10000 });
      await waitToolUsed(page, 1, 10000);
    },
  },
  'reaction-time-test': {
    name: 'reaction_time_test',
    async success(page) {
      const area = page.locator('#rt-area, .rt-area').first();
      await area.click();
      await page.waitForFunction(() => document.querySelector('.rt-area--ready, .rt-area--result'), null, { timeout: 8000 });
      // if ready, click; if somehow result already, ok
      const cls = await area.getAttribute('class');
      if (cls && cls.includes('ready')) await area.click();
      await waitToolUsed(page, 1, 10000);
    },
  },
  'memory-test': {
    name: 'memory_test',
    async success(page) {
      await page.evaluate(() => {
        window.__flashes = [];
        const obs = new MutationObserver((records) => records.forEach((record) => {
          const cell = record.target;
          if (cell.classList && cell.classList.contains('mem-cell--flash')) window.__flashes.push(Number(cell.dataset.index));
        }));
        const ga = document.getElementById('gameArea');
        if (ga) obs.observe(ga, { subtree: true, attributes: true, attributeFilter: ['class'] });
      });
      await page.locator('#gameArea > .mem-start-area, #startArea').click();
      for (let life = 1; life <= 3; life++) {
        await page.waitForFunction(() => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
        const flashed = await page.evaluate(() => window.__flashes.at(-1));
        await page.locator('.mem-cell[data-index="' + (flashed === 0 ? 1 : 0) + '"]').click();
        await page.waitForFunction((expected) => document.querySelectorAll('#livesDisplay .mem-heart--lost').length >= expected || (document.getElementById('results') || {}).style?.display !== 'none', life, { timeout: 10000 });
      }
      await page.locator('#results').waitFor({ state: 'visible', timeout: 10000 });
      await waitToolUsed(page, 1, 5000);
    },
  },
};

const ALL = Object.keys(recipes).sort();
assert.equal(ALL.length, 36, 'expected 36 tool recipes, got ' + ALL.length);

async function runOne(context, base, slug) {
  const recipe = recipes[slug];
  const stats = { blockedGa: 0, blockedAds: 0, blockedInsights: 0, finishedExternal: 0 };
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (/cloudflareinsights/.test(url)) { stats.blockedInsights++; return route.abort(); }
    if (/google-analytics|googletagmanager|analytics\.google|\/g\/collect/.test(url)) { stats.blockedGa++; return route.abort(); }
    if (/googlesyndication|doubleclick|googleadservices|adservice\.google/.test(url)) { stats.blockedAds++; return route.abort(); }
    if (url.startsWith(base + '/')) return route.continue();
    return route.abort();
  });
  // recount finishedExternal properly
  stats.finishedExternal = 0;
  page.on('requestfinished', (req) => {
    if (!req.url().startsWith(base + '/')) stats.finishedExternal++;
  });

  const url = base + '/tools/' + slug + '/';
  await page.goto(url, { waitUntil: 'load', timeout: 45000 });
  // GA base present for all except we now require poem too
  const hasGa = await page.evaluate(() => !!(window.gtag || window.LRAnalytics || document.querySelector('script[src*="gtag/js"], script[src*="lr-analytics"], script[src*="app.js"]')));
  assert.ok(hasGa, slug + ': GA base not loaded');

  if (recipe.afterLoad) await recipe.afterLoad(page);
  let ev = await readEvents(page);
  assert.equal(toolUsed(ev).length, 0, slug + ': tool_used on load');

  if (recipe.invalid) {
    await clearLayer(page);
    await recipe.invalid(page);
    ev = await readEvents(page);
    assert.equal(toolUsed(ev).length, 0, slug + ': tool_used on invalid');
    assertNoSensitive(ev);
  }

  await clearLayer(page);
  const successMeta = await recipe.success(page) || {};
  await waitToolUsed(page, 1, 25000);
  ev = await readEvents(page);
  const used = toolUsed(ev);
  assert.equal(used.length, 1, slug + ': expected 1 tool_used after success, got ' + used.length);
  assert.equal(used[0].params.tool_name, recipe.name, slug + ': tool_name');
  assertSnake(used[0].params.tool_name);
  assert.equal(repeats(ev).length, 0, slug + ': no repeat on first use');
  assertParamsOk(ev);
  assertNoSensitive(ev, successMeta.extraSensitive || []);

  // second success => repeat_tool_use
  await clearLayer(page);
  await recipe.success(page);
  await waitToolUsed(page, 1, 25000);
  ev = await readEvents(page);
  assert.equal(toolUsed(ev).length, 1, slug + ': second tool_used');
  assert.equal(repeats(ev).length, 1, slug + ': repeat_tool_use on second use');
  assert.equal(repeats(ev)[0].params.tool_name, recipe.name);
  assertParamsOk(ev);
  assertNoSensitive(ev);

  assert.equal(stats.finishedExternal, 0, slug + ': external request finished');
  assert.deepEqual(pageErrors, [], slug + ': page errors ' + pageErrors.join('; '));
  await page.close();
  return { slug, ok: true, blockedGa: stats.blockedGa, blockedAds: stats.blockedAds, blockedInsights: stats.blockedInsights };
}

async function main() {
  const only = process.argv.slice(2).filter((a) => !a.startsWith('-'));
  const list = only.length ? only : ALL;
  for (const s of list) assert.ok(recipes[s], 'unknown tool ' + s);
  const { server, base } = await startServer();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const results = [];
  const failures = [];
  for (const slug of list) {
    try {
      const r = await runOne(context, base, slug);
      results.push(r);
      console.log('PASS', slug);
    } catch (e) {
      failures.push({ slug, error: String(e && e.stack || e) });
      console.error('FAIL', slug, e && e.message || e);
    }
  }
  await context.close();
  await browser.close();
  server.close();
  console.log(JSON.stringify({ result: failures.length ? 'fail' : 'pass', passed: results.length, failed: failures.length, failures: failures.map((f) => ({ slug: f.slug, error: f.error.split('\n')[0] })), results }, null, 2));
  if (failures.length) process.exit(1);
}

main();
