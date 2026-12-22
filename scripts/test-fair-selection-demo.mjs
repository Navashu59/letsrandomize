#!/usr/bin/env node
/**
 * Standalone regression checks for the fair-random-selection teaching demo.
 * Does not modify package.json. Run with: node scripts/test-fair-selection-demo.mjs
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
const PAGE_PATH = '/guides/fair-random-selection-methods/';
const PAGE_FILE = path.join(PUBLIC, 'guides/fair-random-selection-methods/index.html');
const XSS_PAYLOAD = '<img src=x onerror=alert(1)>';

const LIMITS = {
  maxItems: 200,
  maxItemLength: 120,
  maxTotalInputLength: 24200,
  minDrawCount: 1,
  maxDrawCount: 50
};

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
    res.end(fs.readFileSync(filePath));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, origin: `http://127.0.0.1:${port}` });
    });
  });
}

function sourceChecks() {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');

  assert.equal(inline.includes('Math.random'), false, 'demo script must not use Math.random');
  assert.equal(/processLog\.innerHTML/.test(inline), false, 'process log must not use innerHTML');
  assert.equal(/\.innerHTML\s*=/.test(inline), false, 'demo script must not assign innerHTML');
  assert.equal(inline.includes('document.createElement'), true, 'demo script should create DOM nodes safely');
  assert.equal(inline.includes('textContent'), true, 'demo script should write user text via textContent');
  assert.match(
    inline,
    /typeof crypto !== 'undefined' && typeof crypto\.getRandomValues === 'function'/,
    'demo must use a unified Web Crypto capability check'
  );
  const handlerStart = inline.indexOf("selectBtn.addEventListener('click'");
  const cryptoCheckAt = inline.indexOf('if (!hasWebCrypto())', handlerStart);
  const parseAt = inline.indexOf('parseItems(itemListEl.value)', handlerStart);
  assert.ok(handlerStart >= 0 && cryptoCheckAt > handlerStart, 'draw handler must check Web Crypto');
  assert.ok(parseAt > cryptoCheckAt, 'Web Crypto check must run before selection input is used');
  assert.match(html, /maxlength="24200"/, 'textarea maxlength must match total input limit');
  assert.match(html, /id="draw-count"[^>]*min="1"[^>]*max="50"[^>]*step="1"/, 'draw-count HTML bounds must be present');
  assert.match(html, /Fair Random Selection Demo/, 'widget must be framed as a teaching demo');
  assert.match(html, /href="\/tools\/list-randomizer\/"/, 'demo must link to the List Randomizer');
  assert.match(
    html,
    /The Process Log illustrates the steps of this demo in your browser\. It is not an independent cryptographic audit or a third-party fairness proof\./,
    'non-audit disclaimer must be present'
  );
}

async function resultState(page) {
  return page.evaluate(() => {
    const display = document.getElementById('result-display');
    const error = document.getElementById('demo-error');
    const log = document.getElementById('process-log');
    const logEntries = document.getElementById('process-log-entries');
    return {
      displayVisible: display && display.style.display !== 'none',
      resultText: document.getElementById('result-content')?.textContent || '',
      errorHidden: !error || error.hidden,
      errorText: error?.textContent || '',
      logVisible: !!(log && display && display.style.display !== 'none' && log.offsetParent !== null),
      logText: logEntries?.textContent || '',
      injectedImgs: document.querySelectorAll('#result-content img, #process-log img, #process-log-entries img').length,
      injectedHandlers: document.querySelectorAll('#result-content [onerror], #process-log [onerror], #fair-selection-demo [onerror]').length,
      resultHtml: document.getElementById('result-content')?.innerHTML || '',
      logHtml: logEntries?.innerHTML || ''
    };
  });
}

async function runDraw(page, { items, mode = 'pick-one', drawCount = 2, unique = true } = {}) {
  if (items !== undefined) {
    await page.fill('#item-list', items);
  }
  await page.selectOption('#selection-mode', mode);
  if (mode === 'draw-multiple') {
    await page.fill('#draw-count', String(drawCount));
    const checked = await page.isChecked('#unique-draw');
    if (checked !== unique) {
      await page.click('#unique-draw');
    }
  }
  await page.click('#select-btn');
}

async function withPage(browser, origin, initScript, fn) {
  const context = await browser.newContext();
  if (initScript) {
    await context.addInitScript(initScript);
  }
  const page = await context.newPage();
  page.on('dialog', async (dialog) => {
    await dialog.dismiss();
    throw new Error('Unexpected dialog: ' + dialog.message());
  });
  await page.goto(origin + PAGE_PATH, { waitUntil: 'domcontentloaded' });
  try {
    await fn(page);
  } finally {
    await context.close();
  }
}

async function main() {
  sourceChecks();

  const { server, origin } = await startServer();
  const browser = await chromium.launch({ headless: true });
  const failures = [];

  async function check(name, fn) {
    try {
      await fn();
      console.log('PASS  ' + name);
    } catch (err) {
      failures.push(name + ': ' + err.message);
      console.error('FAIL  ' + name + ': ' + err.message);
    }
  }

  try {
    await check('disclaimer and demo framing are visible', async () => {
      await withPage(browser, origin, null, async (page) => {
        const heading = await page.locator('#fair-selection-demo h2').textContent();
        assert.equal(heading.trim(), 'Fair Random Selection Demo');
        const note = await page.locator('#demo-audit-note').textContent();
        assert.match(note, /not an independent cryptographic audit or a third-party fairness proof/);
        const listLink = page.locator('#fair-selection-demo a[href="/tools/list-randomizer/"]');
        assert.equal(await listLink.count(), 1);
        const intro = await page.locator('#fair-selection-demo').innerText();
        assert.match(intro, /interactive teaching demo/i);
        assert.match(intro, /not a second full List Randomizer/i);
      });
    });

    await check('ordinary items render and Process Log is visible', async () => {
      await withPage(browser, origin, null, async (page) => {
        await runDraw(page, { items: 'Contestant A\nContestant B\nContestant C' });
        const state = await resultState(page);
        assert.equal(state.displayVisible, true);
        assert.equal(state.errorHidden, true);
        assert.ok(['Contestant A', 'Contestant B', 'Contestant C'].includes(state.resultText));
        assert.equal(state.logVisible, true);
        assert.match(state.logText, /List has 3 items/);
        assert.match(state.logText, /Selected item:/);
      });
    });

    await check('XSS payload renders as inert text with zero injected elements', async () => {
      await withPage(browser, origin, null, async (page) => {
        await runDraw(page, { items: XSS_PAYLOAD + '\nSafe Item' });
        const state = await resultState(page);
        assert.equal(state.displayVisible, true);
        assert.ok(state.resultText === XSS_PAYLOAD || state.resultText === 'Safe Item');
        assert.equal(state.injectedImgs, 0, 'no img elements should be injected');
        assert.equal(state.injectedHandlers, 0, 'no onerror handlers should be injected');
        assert.equal(state.resultHtml.includes('<img'), false, 'result HTML must not contain raw img tags');
        assert.match(state.logText, /<img src=x onerror=alert\(1\)>|Safe Item/);
        assert.equal(state.logHtml.includes('<img'), false, 'process log HTML must not contain raw img tags');
        const created = await page.evaluate((payload) => {
          const result = document.getElementById('result-content');
          const log = document.getElementById('process-log-entries');
          return {
            resultHasImg: !!result.querySelector('img'),
            logHasImg: !!log.querySelector('img'),
            resultTextHasPayload: result.textContent.includes(payload) || result.textContent.includes('Safe Item'),
            logHasPayloadText: log.textContent.includes(payload) || log.textContent.includes('Safe Item')
          };
        }, XSS_PAYLOAD);
        assert.equal(created.resultHasImg, false);
        assert.equal(created.logHasImg, false);
        assert.equal(created.resultTextHasPayload, true);
        assert.equal(created.logHasPayloadText, true);
      });
    });

    await check('XSS payload in a guaranteed single-item draw stays text', async () => {
      await withPage(browser, origin, null, async (page) => {
        await runDraw(page, { items: XSS_PAYLOAD });
        const state = await resultState(page);
        assert.equal(state.resultText, XSS_PAYLOAD);
        assert.equal(state.injectedImgs, 0);
        assert.equal(await page.locator('#result-content img').count(), 0);
        assert.equal(await page.locator('#process-log-entries img').count(), 0);
        assert.equal(await page.locator('#fair-selection-demo img').count(), 0);
      });
    });

    await check('missing Web Crypto fails closed with no result', async () => {
      await withPage(browser, origin, () => {
        Object.defineProperty(window, 'crypto', {
          configurable: true,
          get() { return undefined; }
        });
      }, async (page) => {
        await runDraw(page, { items: 'Alpha\nBeta' });
        const state = await resultState(page);
        assert.equal(state.displayVisible, false);
        assert.equal(state.resultText, '');
        assert.equal(state.errorHidden, false);
        assert.match(state.errorText, /Secure random numbers aren't available|demo can't run|List Randomizer/i);
        assert.equal(state.logText, '');
      });
    });

    await check('missing Web Crypto on a 1-item list fails closed and clears prior results', async () => {
      await withPage(browser, origin, null, async (page) => {
        await runDraw(page, { items: 'Alpha\nBeta\nGamma' });
        let state = await resultState(page);
        assert.equal(state.displayVisible, true);
        assert.ok(state.resultText);

        await page.evaluate(() => {
          Object.defineProperty(window, 'crypto', {
            configurable: true,
            get() { return undefined; }
          });
        });
        await runDraw(page, { items: 'OnlyOne' });
        state = await resultState(page);
        assert.equal(state.displayVisible, false, '1-item draw must not show a result without Web Crypto');
        assert.equal(state.resultText, '', 'prior result text must be cleared');
        assert.equal(state.logText, '', 'prior process log must be cleared');
        assert.equal(state.errorHidden, false);
        assert.match(state.errorText, /Secure random numbers aren't available|demo can't run|List Randomizer/i);

        const rangeOneError = await page.evaluate(() => {
          try {
            window.FairSelectionDemo.getSecureRandomInt(0);
            return 'no-throw';
          } catch (err) {
            return err.message;
          }
        });
        assert.match(rangeOneError, /not available/i);
      });
    });

    await check('throwing Web Crypto fails closed and clears stale results', async () => {
      await withPage(browser, origin, null, async (page) => {
        await runDraw(page, { items: 'Alpha\nBeta\nGamma' });
        let state = await resultState(page);
        assert.equal(state.displayVisible, true);
        const previous = state.resultText;
        assert.ok(previous);

        await page.evaluate(() => {
          window.crypto.getRandomValues = function() {
            throw new Error('simulated crypto failure');
          };
        });
        await page.click('#select-btn');
        state = await resultState(page);
        assert.equal(state.displayVisible, false, 'stale result display must be hidden');
        assert.equal(state.resultText, '', 'stale result text must be cleared');
        assert.equal(state.logText, '', 'stale process log must be cleared');
        assert.equal(state.errorHidden, false);
        assert.match(state.errorText, /failed|stopped|No result is shown/i);
        assert.equal(state.resultText.includes(previous) && previous.length > 0 && state.displayVisible, false);
      });
    });

    await check('empty list is rejected', async () => {
      await withPage(browser, origin, null, async (page) => {
        await runDraw(page, { items: '   \n\n  ' });
        const state = await resultState(page);
        assert.equal(state.displayVisible, false);
        assert.equal(state.errorHidden, false);
        assert.match(state.errorText, /at least one item/i);
      });
    });

    await check('item count, item length, and total length bounds are enforced', async () => {
      await withPage(browser, origin, null, async (page) => {
        const tooMany = Array.from({ length: LIMITS.maxItems + 1 }, (_, i) => 'Item ' + (i + 1)).join('\n');
        await runDraw(page, { items: tooMany });
        let state = await resultState(page);
        assert.equal(state.displayVisible, false);
        assert.match(state.errorText, /at most 200 items/i);

        const longItem = 'A'.repeat(LIMITS.maxItemLength + 1);
        await runDraw(page, { items: longItem });
        state = await resultState(page);
        assert.equal(state.displayVisible, false);
        assert.match(state.errorText, /120 characters or fewer/i);

        const maxLen = await page.getAttribute('#item-list', 'maxlength');
        assert.equal(maxLen, String(LIMITS.maxTotalInputLength));

        const parsed = await page.evaluate((limits) => {
          const demo = window.FairSelectionDemo;
          return {
            tooLong: demo.parseItems('x'.repeat(limits.maxTotalInputLength + 1)),
            ok: demo.parseItems('Alpha\nBeta')
          };
        }, LIMITS);
        assert.ok(parsed.tooLong.error);
        assert.match(parsed.tooLong.error, /too long/i);
        assert.deepEqual(parsed.ok.items, ['Alpha', 'Beta']);
      });
    });

    await check('draw count HTML and JS bounds are enforced', async () => {
      await withPage(browser, origin, null, async (page) => {
        assert.equal(await page.getAttribute('#draw-count', 'min'), '1');
        assert.equal(await page.getAttribute('#draw-count', 'max'), '50');
        assert.equal(await page.getAttribute('#draw-count', 'step'), '1');

        await runDraw(page, { items: 'A\nB\nC', mode: 'draw-multiple', drawCount: 0, unique: true });
        let state = await resultState(page);
        assert.equal(state.displayVisible, false);
        assert.match(state.errorText, /whole number|between 1 and 50/i);

        await page.selectOption('#selection-mode', 'draw-multiple');
        await page.fill('#item-list', 'A\nB\nC');
        await page.evaluate(() => {
          document.getElementById('draw-count').value = '51';
        });
        await page.click('#select-btn');
        state = await resultState(page);
        assert.equal(state.displayVisible, false);
        assert.match(state.errorText, /between 1 and 50/i);

        await page.evaluate(() => {
          document.getElementById('draw-count').value = '2.5';
        });
        await page.click('#select-btn');
        state = await resultState(page);
        assert.equal(state.displayVisible, false);
        assert.match(state.errorText, /whole number/i);
      });
    });

    await check('duplicate entries are kept as separate chances', async () => {
      await withPage(browser, origin, null, async (page) => {
        await runDraw(page, {
          items: 'Ada\nAda\nBen',
          mode: 'draw-multiple',
          drawCount: 3,
          unique: true
        });
        const state = await resultState(page);
        assert.equal(state.displayVisible, true);
        const drawn = state.resultText.split(', ').sort();
        assert.deepEqual(drawn, ['Ada', 'Ada', 'Ben']);
        assert.match(state.logText, /without replacement/);
      });
    });

    await check('draw without replacement rejects a count above unique list size', async () => {
      await withPage(browser, origin, null, async (page) => {
        await runDraw(page, {
          items: 'Ada\nBen',
          mode: 'draw-multiple',
          drawCount: 3,
          unique: true
        });
        const state = await resultState(page);
        assert.equal(state.displayVisible, false);
        assert.equal(state.resultText, '');
        assert.match(state.errorText, /Cannot draw 3 unique items from a list of only 2/i);
      });
    });

    await check('draw without replacement returns unique list slots', async () => {
      await withPage(browser, origin, null, async (page) => {
        await runDraw(page, {
          items: 'Ada\nBen\nCara\nDrew',
          mode: 'draw-multiple',
          drawCount: 3,
          unique: true
        });
        const state = await resultState(page);
        assert.equal(state.displayVisible, true);
        const drawn = state.resultText.split(', ');
        assert.equal(drawn.length, 3);
        assert.equal(new Set(drawn).size, 3);
        drawn.forEach((item) => assert.ok(['Ada', 'Ben', 'Cara', 'Drew'].includes(item)));
        assert.match(state.logText, /without replacement/);
      });
    });

    await check('draw with replacement can repeat a single item', async () => {
      await withPage(browser, origin, null, async (page) => {
        await runDraw(page, {
          items: 'Only',
          mode: 'draw-multiple',
          drawCount: 4,
          unique: false
        });
        const state = await resultState(page);
        assert.equal(state.displayVisible, true);
        assert.equal(state.resultText, 'Only, Only, Only, Only');
        assert.match(state.logText, /with replacement/);
      });
    });

    await check('getSecureRandomInt handles bounds and fails closed', async () => {
      await withPage(browser, origin, null, async (page) => {
        const report = await page.evaluate(() => {
          const demo = window.FairSelectionDemo;
          const out = {};
          out.rangeOne = demo.getSecureRandomInt(0);
          const samples = [];
          for (let i = 0; i < 40; i += 1) samples.push(demo.getSecureRandomInt(6));
          out.samplesInRange = samples.every((n) => Number.isInteger(n) && n >= 0 && n <= 6);
          const capture = (fn) => {
            try {
              fn();
              return 'no-throw';
            } catch (err) {
              return err.message;
            }
          };
          out.negative = capture(() => demo.getSecureRandomInt(-1));
          out.nonInteger = capture(() => demo.getSecureRandomInt(1.5));
          out.tooLarge = capture(() => demo.getSecureRandomInt(0x100000000));
          const original = window.crypto.getRandomValues.bind(window.crypto);
          let calls = 0;
          window.crypto.getRandomValues = function(arr) {
            calls += 1;
            arr[0] = calls === 1 ? 0xffffffff : 3;
            return arr;
          };
          out.rejectedThenAccepted = demo.getSecureRandomInt(9);
          out.rejectionCalls = calls;
          window.crypto.getRandomValues = original;
          return out;
        });
        assert.equal(report.rangeOne, 0, 'range === 1 must return 0');
        assert.equal(report.samplesInRange, true, 'samples must stay inside the requested range');
        assert.match(report.negative, /Invalid random range/);
        assert.match(report.nonInteger, /Invalid random range/);
        assert.match(report.tooLarge, /too large|Invalid random range/);
        assert.equal(report.rejectedThenAccepted, 3, 'rejection sampling must retry values outside the limit');
        assert.equal(report.rejectionCalls, 2);
      });
    });

    await check('consecutive and rapid runs leave no stale or mixed state', async () => {
      await withPage(browser, origin, null, async (page) => {
        await runDraw(page, { items: 'Alpha\nBeta\nGamma' });
        let state = await resultState(page);
        assert.equal(state.displayVisible, true);
        assert.match(state.logText, /List has 3 items/);

        await page.fill('#item-list', 'Solo');
        await page.evaluate(() => {
          const btn = document.getElementById('select-btn');
          btn.click();
          btn.click();
          btn.click();
        });
        state = await resultState(page);
        assert.equal(state.displayVisible, true);
        assert.equal(state.errorHidden, true);
        assert.equal(state.resultText, 'Solo');
        assert.match(state.logText, /List has 1 item/);
        assert.equal(state.logText.includes('List has 3 items'), false, 'log must not keep the previous draw');
        assert.equal((state.logText.match(/Selected item:/g) || []).length, 1, 'rapid clicks must not append mixed logs');
        assert.equal(await page.locator('#process-log-entries p').count(), 3);

        await page.fill('#item-list', '');
        await page.click('#select-btn');
        state = await resultState(page);
        assert.equal(state.displayVisible, false);
        assert.equal(state.resultText, '');
        assert.equal(state.logText, '');
        assert.match(state.errorText, /at least one item/i);

        await runDraw(page, { items: 'Delta\nEcho' });
        state = await resultState(page);
        assert.equal(state.displayVisible, true);
        assert.equal(state.errorHidden, true);
        assert.ok(['Delta', 'Echo'].includes(state.resultText));
        assert.match(state.logText, /List has 2 items/);
        assert.equal(state.logText.includes('Solo'), false);
        assert.equal(state.resultText.includes('Solo'), false);
      });
    });

    await check('reset clears results, log, and error', async () => {
      await withPage(browser, origin, null, async (page) => {
        await runDraw(page, { items: 'Alpha\nBeta' });
        await page.click('#reset-btn');
        const state = await resultState(page);
        assert.equal(state.displayVisible, false);
        assert.equal(state.resultText, '');
        assert.equal(state.logText, '');
        assert.equal(state.errorHidden, true);
      });
    });
  } finally {
    await browser.close();
    server.close();
  }

  if (failures.length) {
    console.error('\n' + failures.length + ' test(s) failed.');
    process.exit(1);
  }
  console.log('\nAll fair selection demo regression tests passed.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
