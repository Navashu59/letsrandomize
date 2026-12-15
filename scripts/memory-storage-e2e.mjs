import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const server = http.createServer((req, res) => {
  const relative = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\//, '');
  const file = path.resolve(pub, relative.endsWith('/') ? relative + 'index.html' : relative);
  if (!file.startsWith(pub + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404).end(); return;
  }
  res.setHeader('Content-Type', file.endsWith('.html') ? 'text/html' : file.endsWith('.js') ? 'application/javascript' : 'text/css');
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });

async function finishRun(page) {
  await page.evaluate(() => {
    window.__lastFlash = null;
    const observer = new MutationObserver(records => {
      for (const record of records) {
        const tile = record.target;
        if (tile.classList?.contains('mem-cell--flash')) window.__lastFlash = Number(tile.dataset.index);
      }
    });
    observer.observe(document.getElementById('gameArea'), { subtree: true, attributes: true, attributeFilter: ['class'] });
    document.querySelector('#gameArea .mem-start-area').click();
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.waitForFunction(() => document.getElementById('statusText').textContent.includes('Your turn') && Number.isInteger(window.__lastFlash), null, { timeout: 10000 });
    await page.evaluate(() => {
      const wrong = (window.__lastFlash + 1) % 16;
      document.querySelector(`.mem-cell[data-index="${wrong}"]`).click();
    });
  }
  await page.waitForFunction(() => document.getElementById('results').style.display !== 'none', null, { timeout: 10000 });
  return page.locator('#resLevel').textContent();
}

async function scenario(name, init, hash = '') {
  const context = await browser.newContext();
  if (init) await context.addInitScript(init);
  let blockedExternal = 0;
  await context.route('**/*', route => {
    if (route.request().url().startsWith(base)) return route.continue();
    blockedExternal++;
    return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/tools/memory-test/' + hash);
  const score = await finishRun(page);
  assert.deepEqual(errors, [], name);
  assert.equal(score, '0', name);
  const result = { name, score, blockedExternal };
  if (name === 'malformed' || name === 'malformed-array') {
    result.history = await page.evaluate(() => localStorage.getItem('memHistory'));
    result.highScore = await page.evaluate(() => localStorage.getItem('memHighScore'));
    assert.equal(result.history, name === 'malformed' ? '{bad' : '[null]');
    assert.equal(result.highScore, name === 'malformed' ? 'unknown' : '999999999999999999999');
  }
  if (name === 'quota-challenge') {
    result.comparisonVisible = await page.locator('#challengeResultBlock').evaluate(el => el.style.display !== 'none');
    assert(result.comparisonVisible);
  }
  await context.close();
  return result;
}

try {
  const results = [];
  results.push(await scenario('denied', () => Object.defineProperty(window, 'localStorage', {
    configurable: true, get() { throw new DOMException('blocked', 'SecurityError'); }
  })));
  results.push(await scenario('malformed', () => {
    localStorage.setItem('memHistory', '{bad');
    localStorage.setItem('memHighScore', 'unknown');
  }));
  results.push(await scenario('malformed-array', () => {
    localStorage.setItem('memHistory', '[null]');
    localStorage.setItem('memHighScore', '999999999999999999999');
  }));
  results.push(await scenario('quota-challenge', () => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (this === localStorage) throw new DOMException('quota', 'QuotaExceededError');
      return original.call(this, key, value);
    };
  }, '#c=1.1.1.1.0'));
  console.log(JSON.stringify({ result: 'pass', scenarios: results }));
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
