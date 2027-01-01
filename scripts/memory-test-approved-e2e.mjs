#!/usr/bin/env node
/**
 * Browser checks for the approved Memory Test behavior (M01-M20).
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SEED_C0FFEE = 0x00c0ffee;
const SEED_LEVEL17_REPEAT = 5;

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  return 'application/octet-stream';
}

function startServer() {
  const server = http.createServer((req, res) => {
    let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath.endsWith('/')) urlPath += 'index.html';
    const filePath = path.normalize(path.join(pub, urlPath));
    if (!filePath.startsWith(pub) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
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

function buildSeq(mulberry32, seed, length) {
  const rng = mulberry32(seed >>> 0);
  const sequence = [];
  for (let n = 0; n < length; n++) {
    const available = [];
    for (let i = 0; i < 16; i++) {
      if (sequence.indexOf(i) === -1 || sequence.length >= 16) available.push(i);
    }
    sequence.push(available[Math.floor(rng() * available.length)]);
  }
  return sequence;
}

async function withPage(browser, base, fn, opts = {}) {
  const context = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 900 } });
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(base)) return route.continue();
    return route.abort();
  });
  if (opts.init) await context.addInitScript(opts.init);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(base + '/tools/memory-test/' + (opts.hash || ''), { waitUntil: 'domcontentloaded' });
  try {
    await fn(page, context);
    assert.deepEqual(errors, [], 'page errors');
  } finally {
    await context.close();
  }
}

async function installFlashLog(page) {
  await page.evaluate(() => {
    window.__flashEvents = [];
    const ga = document.getElementById('gameArea');
    const obs = new MutationObserver((muts) => {
      for (const m of muts) {
        const el = m.target;
        if (!el.classList || el.dataset.index == null) continue;
        window.__flashEvents.push({
          t: performance.now(),
          idx: Number(el.dataset.index),
          on: el.classList.contains('mem-cell--flash')
        });
      }
    });
    obs.observe(ga, { subtree: true, attributes: true, attributeFilter: ['class'] });
  });
}

async function waitTurn(page, timeout = 20000) {
  await page.waitForFunction(
    () => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''),
    null,
    { timeout }
  );
}

async function clickStart(page) {
  await page.locator('#gameArea .mem-start-area, #startArea').first().click();
}

async function playSequence(page, seq) {
  for (const idx of seq) {
    await page.locator('.mem-cell[data-index="' + idx + '"]').click();
  }
}

async function currentSequence(page, seed, length) {
  return page.evaluate(({ seed, length }) => {
    const rng = window.LRShare.mulberry32(seed >>> 0);
    const sequence = [];
    for (let n = 0; n < length; n++) {
      const available = [];
      for (let i = 0; i < 16; i++) {
        if (sequence.indexOf(i) === -1 || sequence.length >= 16) available.push(i);
      }
      sequence.push(available[Math.floor(rng() * available.length)]);
    }
    return sequence;
  }, { seed, length });
}

async function completeLevels(page, seed, count) {
  for (let level = 1; level <= count; level++) {
    await waitTurn(page, 30000);
    const seq = await currentSequence(page, seed, level);
    await playSequence(page, seq);
  }
}

async function failThree(page, seed, attemptLevel) {
  const seq = await currentSequence(page, seed, attemptLevel);
  const wrong = seq[0] === 0 ? 1 : 0;
  for (let i = 0; i < 3; i++) {
    await waitTurn(page, 30000);
    await page.locator('.mem-cell[data-index="' + wrong + '"]').click();
  }
  await page.waitForFunction(() => document.getElementById('results').style.display !== 'none');
}

function accelerateTimers() {
  const orig = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...args) => orig(fn, typeof ms === 'number' && ms > 16 ? 4 : ms, ...args);
}

function stubClipboard() {
  window.__copied = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (t) => { window.__copied.push(t); } }
  });
  try { navigator.share = undefined; } catch (e) {}
}

const results = [];
function pass(name, detail) {
  results.push({ name, ok: true, detail: detail || '' });
  console.log('PASS', name, detail || '');
}

const { server, base } = await startServer();
const browser = await chromium.launch({ headless: true });

try {
  await withPage(browser, base, async (page) => {
    await installFlashLog(page);
    const t0 = Date.now();
    await clickStart(page);
    await page.waitForFunction(() => (window.__flashEvents || []).some((e) => e.on), null, { timeout: 5000 });
    const firstDelay = Date.now() - t0;
    await page.waitForFunction(() => {
      const on = window.__flashEvents.find((e) => e.on);
      return on && window.__flashEvents.some((e) => e.idx === on.idx && !e.on && e.t > on.t);
    });
    const lit = await page.evaluate(() => {
      const on = window.__flashEvents.find((e) => e.on);
      const off = window.__flashEvents.find((e) => e.idx === on.idx && !e.on && e.t > on.t);
      return off.t - on.t;
    });
    await waitTurn(page);
    const afterOff = await page.evaluate(() => {
      const on = window.__flashEvents.find((e) => e.on);
      const off = window.__flashEvents.find((e) => e.idx === on.idx && !e.on && e.t > on.t);
      return performance.now() - off.t;
    });
    assert.ok(firstDelay >= 1000 && firstDelay <= 1600, 'first tile preparation ~1200ms, got ' + firstDelay);
    assert.ok(lit >= 600 && lit <= 850, 'lit ~700ms, got ' + lit);
    assert.ok(afterOff >= 120 && afterOff <= 400, 'dark gap before input ~200ms, got ' + afterOff);
    pass('timing-700-200-first-tile', JSON.stringify({ firstDelay, lit, afterOff }));
  });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => { window.LRShare.randomSeed = () => seed; }, SEED_C0FFEE);
    await installFlashLog(page);
    await clickStart(page);
    await waitTurn(page);
    await playSequence(page, [0]);
    await waitTurn(page);
    const gap = await page.evaluate(() => {
      const ons = window.__flashEvents.filter((e) => e.on).slice(-2);
      const firstOff = window.__flashEvents.find((e) => e.idx === ons[0].idx && !e.on && e.t > ons[0].t && e.t < ons[1].t);
      return { dark: firstOff ? ons[1].t - firstOff.t : -1, first: ons[0].idx, second: ons[1].idx };
    });
    assert.ok(gap.dark >= 120 && gap.dark <= 400, 'dark gap between tiles, got ' + JSON.stringify(gap));
    pass('timing-dark-frame-level2', JSON.stringify(gap));
  });

  async function hashDuringPlayback(label, setup, applyHash, expect) {
    await withPage(browser, base, async (page) => {
      if (setup) await setup(page);
      await clickStart(page);
      await page.waitForFunction(() => /Watch the pattern/i.test(document.getElementById('statusText').textContent));
      await page.evaluate(applyHash);
      await page.waitForTimeout(250);
      const mid = await page.evaluate(() => ({
        status: document.getElementById('statusText').textContent,
        start: (document.querySelector('.mem-start-title') || {}).textContent || ''
      }));
      await page.waitForTimeout(2800);
      const after = await page.evaluate(() => ({
        status: document.getElementById('statusText').textContent,
        start: (document.querySelector('.mem-start-title') || {}).textContent || '',
        hasGrid: !!document.querySelector('.mem-grid')
      }));
      expect(mid, after);
      pass(label, JSON.stringify(after));
    });
  }

  await hashDuringPlayback('hash-valid-cancels-playback', null, () => { location.hash = '#c=1.k7qp2z.9.6.0'; }, (mid, after) => {
    assert.match(mid.status, /Accept the challenge/);
    assert.equal(after.status, mid.status);
    assert.doesNotMatch(after.status, /Your turn/);
    assert.equal(after.hasGrid, false);
  });
  await hashDuringPlayback('hash-invalid-cancels-playback', null, () => { location.hash = '#c=99.bad'; }, (mid, after) => {
    assert.match(after.status, /Click to start/i);
    assert.doesNotMatch(after.status, /Your turn/);
  });
  await hashDuringPlayback(
    'from-challenge-hash-valid-to-valid',
    async (page) => {
      await page.goto(base + '/tools/memory-test/#c=1.k7qp2z.9.6.0', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#challengeBanner.is-visible');
    },
    () => { location.hash = '#c=1.abc123.4.2.0'; },
    (mid, after) => {
      assert.match(after.status, /Accept the challenge/);
      assert.doesNotMatch(after.status, /Your turn/);
    }
  );
  await hashDuringPlayback(
    'from-challenge-hash-clear-no-residual',
    async (page) => {
      await page.goto(base + '/tools/memory-test/#c=1.k7qp2z.9.6.0', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#challengeBanner.is-visible');
    },
    () => { location.hash = ''; },
    (mid, after) => {
      assert.match(after.status, /Click to start/i);
      assert.doesNotMatch(after.status, /Your turn/);
      assert.equal(after.hasGrid, false);
    }
  );
  await hashDuringPlayback(
    'from-challenge-hash-invalid-cancels-playback',
    async (page) => {
      await page.goto(base + '/tools/memory-test/#c=1.k7qp2z.9.6.0', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#challengeBanner.is-visible');
    },
    () => { location.hash = '#c=99.bad'; },
    (mid, after) => {
      assert.match(after.status, /Click to start/i);
      assert.doesNotMatch(after.status, /Your turn/);
    }
  );

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => { window.LRShare.randomSeed = () => seed; }, SEED_C0FFEE);
    await clickStart(page);
    await page.waitForFunction(() => /Watch the pattern/i.test(document.getElementById('statusText').textContent));
    const disabled = await page.evaluate(() => [...document.querySelectorAll('.mem-cell')].every((c) => c.disabled));
    assert.equal(disabled, true, 'cells disabled during playback');
    await page.evaluate(() => {
      const cell = document.querySelector('.mem-cell[data-index="0"]');
      cell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await page.locator('.mem-cell[data-index="0"]').dispatchEvent('touchstart');
    await page.locator('.mem-grid').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    assert.equal(await page.locator('#livesDisplay .mem-heart:not(.mem-heart--lost)').count(), 3);
    await waitTurn(page);
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('.mem-cell')].every((c) => !c.disabled)), true);
    pass('M04-input-locked-during-playback');
  });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => { window.LRShare.randomSeed = () => seed; }, SEED_C0FFEE);
    await clickStart(page);
    await page.waitForFunction(() => /Watch the pattern/i.test(document.getElementById('statusText').textContent));
    const faq = page.locator('.faq-question').first();
    await faq.focus();
    assert.equal(await faq.getAttribute('aria-expanded'), 'false');
    await page.keyboard.press('Enter');
    assert.equal(await faq.getAttribute('aria-expanded'), 'true');
    pass('B02-faq-keyboard-works-during-playback');
  });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => { window.LRShare.randomSeed = () => seed; }, SEED_C0FFEE);
    await clickStart(page);
    await page.waitForFunction(() => /Watch the pattern/i.test(document.getElementById('statusText').textContent));
    await page.locator('.faq-question').first().focus();
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('faq-question')), true);
    await waitTurn(page);
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('faq-question')), true);
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('mem-cell')), false);
    pass('B02-playback-end-does-not-steal-outside-focus');
  });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => { window.LRShare.randomSeed = () => seed; }, SEED_C0FFEE);
    await installFlashLog(page);
    await clickStart(page);
    await waitTurn(page);
    await playSequence(page, [0]);
    await waitTurn(page);
    assert.equal(await page.locator('#streakDisplay').textContent(), '1');
    await playSequence(page, [0, 10]);
    await waitTurn(page);
    assert.equal(await page.locator('#streakDisplay').textContent(), '2');
    const beforeReplay = await page.evaluate(() => window.__flashEvents.filter((e) => e.on).length);
    await page.locator('.mem-cell[data-index="1"]').click();
    assert.equal(await page.locator('#streakDisplay').textContent(), '0');
    assert.equal(await page.locator('#livesDisplay .mem-heart:not(.mem-heart--lost)').count(), 2);
    await waitTurn(page);
    const replay = await page.evaluate((start) => window.__flashEvents.filter((e) => e.on).slice(start).map((e) => e.idx), beforeReplay);
    assert.deepEqual(replay, [0, 10, 12]);
    pass('M03-M06-wrong-replay-streak-reset');
    await page.locator('.mem-cell[data-index="1"]').click();
    await waitTurn(page);
    await page.locator('.mem-cell[data-index="1"]').click();
    await page.waitForFunction(() => document.getElementById('results').style.display !== 'none');
    assert.equal(await page.locator('#resLevel').textContent(), '2');
    assert.equal(await page.locator('#resStreak').textContent(), '2');
    pass('M05-three-lives-settle');
  });

  await withPage(browser, base, async (page) => {
    assert.equal(await page.locator('#startArea').evaluate((el) => el.tagName), 'BUTTON');
    await page.locator('#startArea').focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('.mem-grid');
    assert.equal(await page.locator('.mem-cell').first().evaluate((el) => el.tagName), 'BUTTON');
    await waitTurn(page);
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('mem-cell')), true);
    for (let i = 0; i < 3; i++) {
      await waitTurn(page);
      const first = await page.evaluate(() => {
        const flashed = [...document.querySelectorAll('.mem-cell')];
        return 0;
      });
      const seq = await page.evaluate(() => {
        // After playback the last lit tile is not stored; click a tile that is wrong
        // unless it happens to be correct, then recover by using flash log if present.
        return null;
      });
      void first;
      void seq;
      const wrong = await page.evaluate(() => {
        const ons = (window.__flashEvents || []).filter((e) => e.on);
        const last = ons.length ? ons[ons.length - 1].idx : 0;
        return last === 0 ? 1 : 0;
      });
      await page.locator('.mem-cell[data-index="' + wrong + '"]').focus();
      await page.keyboard.press('Enter');
    }
    await page.waitForFunction(() => document.getElementById('results').style.display !== 'none');
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'playAgainBtn');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.mem-grid');
    const regenerated = await page.locator('#gameArea .mem-start-area').count();
    assert.equal(regenerated, 0);
    pass('M17-keyboard-start-play-result-replay');
  }, { init: () => {
    window.__flashEvents = [];
    document.addEventListener('DOMContentLoaded', () => {
      const ga = document.getElementById('gameArea');
      if (!ga) return;
      const obs = new MutationObserver((muts) => {
        for (const m of muts) {
          const el = m.target;
          if (el.classList && el.classList.contains('mem-cell--flash')) {
            window.__flashEvents.push({ idx: Number(el.dataset.index), on: true });
          }
        }
      });
      obs.observe(ga, { subtree: true, attributes: true, attributeFilter: ['class'] });
    });
  }});

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => {
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (t) => { window.__copied.push(t); } }
      });
      navigator.share = undefined;
      window.LRShare.randomSeed = () => seed;
    }, SEED_C0FFEE);
    await clickStart(page);
    await failThree(page, SEED_C0FFEE, 1);
    await page.locator('#shareBtn').click();
    await page.waitForFunction(() => (window.__copied || []).length === 1);
    const copied = await page.evaluate(() => window.__copied[0]);
    assert.match(copied, /Completed level 0/);
    assert.match(copied, /https:\/\/letsrandomize\.org\/tools\/memory-test\//);
    pass('M15-share-score-full-text', copied);
  });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => {
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (t) => { window.__copied.push(t); } }
      });
      navigator.share = async () => { const err = new Error('canceled'); err.name = 'AbortError'; throw err; };
      window.LRShare.randomSeed = () => seed;
    }, SEED_C0FFEE);
    await clickStart(page);
    await failThree(page, SEED_C0FFEE, 1);
    await page.locator('#shareBtn').click();
    await page.waitForTimeout(300);
    const state = await page.evaluate(() => ({ copied: window.__copied, label: document.getElementById('shareBtn').textContent }));
    assert.deepEqual(state.copied, []);
    assert.doesNotMatch(state.label, /Copied/);
    pass('M16-share-cancel-no-copy');
  });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => {
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (t) => { window.__copied.push(t); } }
      });
      navigator.share = async () => { throw new Error('share failed'); };
      window.LRShare.randomSeed = () => seed;
    }, SEED_C0FFEE);
    await clickStart(page);
    await failThree(page, SEED_C0FFEE, 1);
    await page.locator('#shareBtn').click();
    await page.waitForFunction(() => window.__copied.length === 1);
    assert.match(await page.evaluate(() => window.__copied[0]), /Try it: https:\/\/letsrandomize\.org\/tools\/memory-test\//);
    pass('M16-share-failure-falls-back-to-full-copy');
  });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => {
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: (t) => new Promise((resolve) => {
            window.__resolveCopy = () => { window.__copied.push(t); resolve(); };
          })
        }
      });
      navigator.share = undefined;
      window.LRShare.randomSeed = () => seed;
    }, SEED_C0FFEE);
    await clickStart(page);
    await failThree(page, SEED_C0FFEE, 1);
    await page.locator('#shareBtn').click();
    await page.locator('#playAgainBtn').click();
    await page.evaluate(() => window.__resolveCopy && window.__resolveCopy());
    await failThree(page, SEED_C0FFEE, 1);
    assert.doesNotMatch(await page.locator('#shareBtn').textContent(), /Copied/);
    pass('M16-stale-share-callback-ignored');
  });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => {
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (t) => { window.__copied.push(t); } }
      });
      navigator.share = undefined;
      window.LRShare.randomSeed = () => seed;
    }, SEED_C0FFEE);
    await clickStart(page);
    await failThree(page, SEED_C0FFEE, 1);
    await page.locator('#shareBtn').click();
    await page.waitForFunction(() => document.getElementById('shareBtn').textContent === 'Copied!');
    await page.locator('#playAgainBtn').click();
    await failThree(page, SEED_C0FFEE, 1);
    assert.match(await page.locator('#shareBtn').textContent(), /Share Score/);
    assert.doesNotMatch(await page.locator('#shareBtn').textContent(), /Copied/);
    pass('B01-play-again-resets-copied-label');
  });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => {
      window.__copied = [];
      window.__copyCalls = 0;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: (t) => {
            window.__copyCalls += 1;
            if (window.__copyCalls === 1) {
              window.__copied.push(t);
              return Promise.resolve();
            }
            return Promise.reject(new Error('copy failed'));
          }
        }
      });
      navigator.share = undefined;
      document.execCommand = () => false;
      window.LRShare.randomSeed = () => seed;
    }, SEED_C0FFEE);
    await clickStart(page);
    await failThree(page, SEED_C0FFEE, 1);
    await page.locator('#shareBtn').click();
    await page.waitForFunction(() => document.getElementById('shareBtn').textContent === 'Copied!');
    await page.locator('#shareBtn').click();
    await page.waitForSelector('.toast');
    assert.match(await page.locator('.toast').last().textContent(), /Could not copy the score/);
    assert.match(await page.locator('#shareBtn').textContent(), /Share Score/);
    assert.doesNotMatch(await page.locator('#shareBtn').textContent(), /Copied/);
    await page.waitForTimeout(2200);
    assert.match(await page.locator('#shareBtn').textContent(), /Share Score/);
    assert.equal(await page.evaluate(() => window.__copied.length), 1);
    pass('B01-second-share-failure-clears-copied');
  });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => {
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (t) => { window.__copied.push(t); } }
      });
      navigator.share = undefined;
      window.LRShare.randomSeed = () => seed;
    }, SEED_C0FFEE);
    await clickStart(page);
    await failThree(page, SEED_C0FFEE, 1);
    await page.locator('#shareBtn').click();
    await page.waitForFunction(() => document.getElementById('shareBtn').textContent === 'Copied!');
    await page.evaluate(() => {
      navigator.share = () => {
        const err = new Error('canceled');
        err.name = 'AbortError';
        return Promise.reject(err);
      };
    });
    await page.locator('#shareBtn').click();
    await page.waitForTimeout(200);
    const mid = await page.evaluate(() => ({
      copied: window.__copied.length,
      label: document.getElementById('shareBtn').textContent
    }));
    assert.equal(mid.copied, 1);
    assert.match(mid.label, /Share Score/);
    assert.doesNotMatch(mid.label, /Copied/);
    await page.waitForTimeout(2200);
    assert.match(await page.locator('#shareBtn').textContent(), /Share Score/);
    assert.equal(await page.evaluate(() => window.__copied.length), 1);
    pass('B01-second-native-cancel-clears-copied');
  });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => {
      window.__copied = [];
      window.__copyCalls = 0;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: (t) => {
            window.__copyCalls += 1;
            if (window.__copyCalls === 1) {
              return new Promise((resolve, reject) => {
                window.__resolveFirstCopy = () => { window.__copied.push(t); resolve(); };
                window.__rejectFirstCopy = () => { reject(new Error('copy failed')); };
              });
            }
            window.__copied.push(t);
            return Promise.resolve();
          }
        }
      });
      navigator.share = undefined;
      document.execCommand = () => false;
      window.LRShare.randomSeed = () => seed;
    }, SEED_C0FFEE);
    await clickStart(page);
    await failThree(page, SEED_C0FFEE, 1);
    await page.locator('#shareBtn').click();
    await page.locator('#shareBtn').click();
    await page.waitForFunction(() => document.getElementById('shareBtn').textContent === 'Copied!');
    await page.evaluate(() => window.__rejectFirstCopy && window.__rejectFirstCopy());
    await page.waitForTimeout(150);
    assert.equal(await page.locator('#shareBtn').textContent(), 'Copied!');
    assert.equal(await page.locator('.toast').count(), 0);
    pass('B01-late-share-failure-does-not-overwrite-later-success');
  });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => {
      window.__copied = [];
      window.__copyCalls = 0;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: (t) => {
            window.__copyCalls += 1;
            if (window.__copyCalls === 1) {
              return new Promise((resolve) => {
                window.__resolveFirstCopy = () => { window.__copied.push(t); resolve(); };
              });
            }
            return Promise.reject(new Error('copy failed'));
          }
        }
      });
      navigator.share = undefined;
      document.execCommand = () => false;
      window.LRShare.randomSeed = () => seed;
    }, SEED_C0FFEE);
    await clickStart(page);
    await failThree(page, SEED_C0FFEE, 1);
    await page.locator('#shareBtn').click();
    await page.locator('#shareBtn').click();
    await page.waitForSelector('.toast');
    assert.match(await page.locator('.toast').last().textContent(), /Could not copy the score/);
    await page.evaluate(() => window.__resolveFirstCopy && window.__resolveFirstCopy());
    await page.waitForTimeout(150);
    assert.doesNotMatch(await page.locator('#shareBtn').textContent(), /Copied/);
    pass('B01-late-share-success-does-not-overwrite-later-failure');
  });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => {
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (t) => { window.__copied.push(t); } }
      });
      navigator.share = () => new Promise((_, reject) => {
        window.__rejectShare = () => reject(new Error('share failed'));
      });
      window.LRShare.randomSeed = () => seed;
    }, SEED_C0FFEE);
    await clickStart(page);
    await failThree(page, SEED_C0FFEE, 1);
    await page.locator('#shareBtn').click();
    await page.locator('#playAgainBtn').click();
    await page.evaluate(() => window.__rejectShare && window.__rejectShare());
    await page.waitForTimeout(150);
    assert.deepEqual(await page.evaluate(() => window.__copied), []);
    await failThree(page, SEED_C0FFEE, 1);
    assert.match(await page.locator('#shareBtn').textContent(), /Share Score/);
    pass('B01-stale-native-share-failure-does-not-copy-after-new-game');
  });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => {
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: (t) => new Promise((resolve) => {
            window.__resolveCopy = () => { window.__copied.push(t); resolve(); };
          })
        }
      });
      navigator.share = undefined;
      window.LRShare.randomSeed = () => seed;
    }, SEED_C0FFEE);
    await clickStart(page);
    await failThree(page, SEED_C0FFEE, 1);
    await page.locator('#shareBtn').click();
    await page.evaluate(() => { location.hash = '#c=1.k7qp2z.9.6.0'; });
    await page.waitForSelector('#challengeBanner.is-visible');
    await page.evaluate(() => window.__resolveCopy && window.__resolveCopy());
    await page.waitForTimeout(150);
    assert.doesNotMatch(await page.locator('#shareBtn').textContent(), /Copied/);
    await clickStart(page);
    await failThree(page, parseInt('k7qp2z', 36), 1);
    assert.match(await page.locator('#shareBtn').textContent(), /Share Score/);
    assert.doesNotMatch(await page.locator('#shareBtn').textContent(), /Copied/);
    pass('B01-challenge-entry-does-not-keep-old-share-feedback');
  });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
      navigator.share = undefined;
      document.execCommand = () => false;
      window.LRShare.randomSeed = () => seed;
    }, SEED_C0FFEE);
    await clickStart(page);
    await failThree(page, SEED_C0FFEE, 1);
    await page.locator('#shareBtn').click();
    await page.waitForSelector('.toast');
    const toast = await page.locator('.toast').last().textContent();
    assert.match(toast, /Could not copy the score/);
    pass('M16-missing-clipboard-failure-feedback', toast);
  });

  await withPage(browser, base, async (page) => {
    await page.evaluate(() => {
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (t) => { window.__copied.push(t); } }
      });
      navigator.share = undefined;
    });
    const seed = parseInt('k7qp2z', 36);
    const seq1 = await currentSequence(page, seed, 1);
    await clickStart(page);
    await failThree(page, seed, 1);
    await page.reload();
    await page.waitForSelector('#challengeBanner.is-visible');
    await page.evaluate(() => {
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (t) => { window.__copied.push(t); } }
      });
      navigator.share = undefined;
    });
    await clickStart(page);
    await waitTurn(page);
    await playSequence(page, seq1);
    await failThree(page, seed, 2);
    assert.equal(await page.evaluate(() => localStorage.getItem('memHighScore')), '1');
    await page.locator('#shareBtn').click();
    await page.waitForFunction(() => window.__copied.length === 1);
    const practiceText = await page.evaluate(() => window.__copied[0]);
    assert.match(practiceText, /practice run/);
    assert.match(practiceText, /not a fair challenge score/);
    pass('M11-M15-practice-high-score-and-share-marker', practiceText);
  }, { hash: '#c=1.k7qp2z.2.1.0' });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => { window.LRShare.randomSeed = () => seed; }, SEED_C0FFEE);
    await clickStart(page);
    await completeLevels(page, SEED_C0FFEE, 2);
    await failThree(page, SEED_C0FFEE, 3);
    await page.locator('#challengeFriendBtn').click();
    await page.waitForSelector('#challengeSharePanel.is-open');
    const link = await page.inputValue('#challengeLinkInput');
    assert.match(link, /#c=1\.[0-9a-z]+\.2\.\d+\.\d$/);
    pass('M09-M12-challenge-link-protocol', link);
    const friend = await browser.newPage();
    await friend.goto(link.replace('https://letsrandomize.org', base));
    await friend.waitForSelector('#challengeBanner.is-visible');
    assert.match(await friend.locator('#challengeBanner').innerText(), /beat level 2/i);
    await friend.close();
    pass('M09-old-challenge-link-opens');
  });

  await withPage(browser, base, async (page) => {
    const old = Array.from({ length: 20 }, (_, i) => ({ level: i, streak: 0, ts: Date.now() - i }));
    await page.evaluate((items) => {
      localStorage.setItem('memHistory', JSON.stringify(items));
      localStorage.setItem('memHighScore', '4');
    }, old);
    await page.reload();
    await page.evaluate((seed) => { window.LRShare.randomSeed = () => seed; }, SEED_C0FFEE);
    await clickStart(page);
    await failThree(page, SEED_C0FFEE, 1);
    const stored = await page.evaluate(() => ({
      history: JSON.parse(localStorage.getItem('memHistory')),
      high: localStorage.getItem('memHighScore')
    }));
    assert.equal(stored.history.length, 20);
    assert.equal(stored.high, '4');
    pass('M13-M14-history-capacity-and-old-storage');
  });

  await withPage(browser, base, async (page) => {
    const seo = await page.evaluate(() => ({
      title: document.title,
      canonical: document.querySelector('link[rel="canonical"]').href,
      h1: document.querySelector('h1').textContent,
      faq: document.querySelectorAll('.faq-item').length
    }));
    assert.equal(seo.title, 'Sequence Memory Test Online - Remember the Tile Order');
    assert.equal(seo.canonical, 'https://letsrandomize.org/tools/memory-test/');
    assert.match(seo.h1, /Sequence Memory Test/);
    assert.equal(seo.faq, 8);
    pass('M18-M19-faq-and-seo');
  });

  {
    const page = await browser.newPage();
    await page.goto(base + '/tools/number-memory-test/', { waitUntil: 'domcontentloaded' });
    const card = await page.locator('a.tool-card[href="/tools/memory-test/"]').innerText();
    assert.match(card, /Sequence Memory Test/);
    assert.match(card, /Remember tile positions in the order they flashed\./);
    assert.doesNotMatch(card, /Visual Memory Test/);
    await page.close();
    pass('number-memory-card');
  }

  // Accelerated long-run checks: M01, M02, M08, M10.
  await withPage(browser, base, async (page) => {
    await installFlashLog(page);
    await clickStart(page);
    await completeLevels(page, SEED_LEVEL17_REPEAT, 16);
    const first16 = await currentSequence(page, SEED_LEVEL17_REPEAT, 16);
    assert.equal(new Set(first16).size, 16, 'M01 first 16 tiles unique');
    pass('M01-first-16-nonrepeating', first16.join(','));
    await waitTurn(page, 30000);
    const level17 = await page.evaluate(() => {
      const ons = window.__flashEvents.filter((e) => e.on).slice(-17);
      const darkBetweenLast = (() => {
        const a = ons[15];
        const b = ons[16];
        const off = window.__flashEvents.find((e) => e.idx === a.idx && !e.on && e.t > a.t && e.t <= b.t);
        return { a: a.idx, b: b.idx, hasDark: !!off };
      })();
      return { ons: ons.map((e) => e.idx), darkBetweenLast };
    });
    assert.equal(level17.ons[15], level17.ons[16], 'level 17 consecutive same tile');
    assert.equal(level17.darkBetweenLast.hasDark, true, 'independent dark frame between repeated tile');
    pass('M02-level17-repeat-dark-frame', JSON.stringify(level17.darkBetweenLast));
    const expected17 = await currentSequence(page, SEED_LEVEL17_REPEAT, 17);
    assert.deepEqual(level17.ons, expected17);
    pass('M08-same-seed-same-sequence');
  }, {
    hash: '#c=1.5.1.1.0',
    init: accelerateTimers
  });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => { window.LRShare.randomSeed = () => seed; }, SEED_C0FFEE);
    await clickStart(page);
    await completeLevels(page, SEED_C0FFEE, 60);
    await failThree(page, SEED_C0FFEE, 61);
    assert.equal(await page.locator('#resLevel').textContent(), '60');
    assert.equal(await page.evaluate(() => localStorage.getItem('memHighScore')), '60');
    await page.locator('#challengeFriendBtn').click();
    await page.waitForSelector('#challengeSharePanel.is-open');
    const link60 = await page.inputValue('#challengeLinkInput');
    assert.match(link60, /\.60\.\d+\.\d$/);
    pass('M10-completed-60-link-not-truncated', link60);
  }, { init: accelerateTimers });

  await withPage(browser, base, async (page) => {
    await page.evaluate((seed) => { window.LRShare.randomSeed = () => seed; }, SEED_C0FFEE);
    await clickStart(page);
    await completeLevels(page, SEED_C0FFEE, 61);
    await failThree(page, SEED_C0FFEE, 62);
    assert.equal(await page.locator('#resLevel').textContent(), '61');
    assert.equal(await page.locator('#highScoreDisplay').textContent(), '61');
    assert.equal(await page.evaluate(() => localStorage.getItem('memHighScore')), '61');
    await page.locator('#challengeFriendBtn').click();
    await page.waitForSelector('.toast');
    const toast = await page.locator('.toast').last().textContent();
    assert.equal(toast, 'Challenge links currently support completed levels up to 60. You can still share your full score using Share Score.');
    const panelOpen = await page.locator('#challengeSharePanel').evaluate((el) => el.classList.contains('is-open'));
    const linkVal = await page.inputValue('#challengeLinkInput');
    assert.equal(panelOpen, false);
    assert.equal(linkVal, '');
    const history = await page.evaluate(() => JSON.parse(localStorage.getItem('memHistory'))[0].level);
    assert.equal(history, 61);
    pass('M10-completed-61-not-truncated');
  }, { init: accelerateTimers });

  await withPage(browser, base, async (page) => {
    await clickStart(page);
    await failThree(page, parseInt('k7qp2z', 36), 1);
    await page.evaluate(() => {
      window.__ons = [];
      const obs = new MutationObserver((muts) => {
        for (const m of muts) {
          const el = m.target;
          if (el.classList && el.classList.contains('mem-cell--flash')) window.__ons.push(Number(el.dataset.index));
        }
      });
      obs.observe(document.getElementById('gameArea'), { subtree: true, attributes: true, attributeFilter: ['class'] });
    });
    await page.locator('#rematchBtn').click();
    for (let level = 1; level <= 61; level++) {
      await waitTurn(page, 30000);
      const flashed = await page.evaluate((len) => (window.__ons || []).slice(-len), level);
      assert.equal(flashed.length, level, 'rematch flash log length');
      await playSequence(page, flashed);
    }
    await waitTurn(page, 30000);
    const first = await page.evaluate(() => (window.__ons || []).slice(-62)[0]);
    const wrong = first === 0 ? 1 : 0;
    for (let i = 0; i < 3; i++) {
      await waitTurn(page, 30000);
      await page.locator('.mem-cell[data-index="' + wrong + '"]').click();
    }
    await page.waitForFunction(() => document.getElementById('results').style.display !== 'none');
    assert.equal(await page.locator('#resLevel').textContent(), '61');
    assert.equal(await page.locator('#challengeSharePanel').evaluate((el) => el.classList.contains('is-open')), false);
    assert.equal(await page.inputValue('#challengeLinkInput'), '');
    const toast = await page.locator('.toast').last().textContent();
    assert.equal(toast, 'Challenge links currently support completed levels up to 60. You can still share your full score using Share Score.');
    pass('M10-rematch-61-does-not-auto-open-truncated-link');
  }, { hash: '#c=1.k7qp2z.2.1.0', init: accelerateTimers });

  console.log('memory-test-approved-e2e: OK', results.length);
} catch (err) {
  console.error('FAILED after', results.map((r) => r.name).join(', '));
  throw err;
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
