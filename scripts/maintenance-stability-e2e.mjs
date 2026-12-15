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
const keys = {
  'aim-trainer': 'aimHistory', 'chimp-test': 'chimp_history', 'cps-test': 'cps_history',
  'memory-test': 'memHistory', 'number-memory-test': 'nmHistory',
  'reaction-time-test': 'rt_results', 'typing-speed-test': 'typing_history'
};
let blockedExternal = 0;

async function open(slug, init, arg = null, viewport = { width: 900, height: 700 }) {
  const context = await browser.newContext({ viewport });
  if (init) await context.addInitScript(init, arg);
  await context.route('**/*', route => {
    if (route.request().url().startsWith(base)) return route.continue();
    blockedExternal++;
    return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/tools/' + slug + '/');
  return { context, page, errors };
}

try {
  for (const [slug, key] of Object.entries(keys)) {
    const denied = await open(slug, () => Object.defineProperty(window, 'localStorage', {
      configurable: true, get() { throw new DOMException('blocked', 'SecurityError'); }
    }));
    assert.deepEqual(denied.errors, [], `${slug} blocked storage`);
    await denied.context.close();

    const broken = await open(slug, ({ key }) => localStorage.setItem(key, '{bad'), { key });
    assert.deepEqual(broken.errors, [], `${slug} malformed history`);
    assert.equal(await broken.page.evaluate(key => localStorage.getItem(key), key), '{bad');
    await broken.context.close();

    const malformedArray = await open(slug, ({ key }) => localStorage.setItem(key, '[null]'), { key });
    assert.deepEqual(malformedArray.errors, [], `${slug} malformed array`);
    assert.equal(await malformedArray.page.evaluate(key => localStorage.getItem(key), key), '[null]');
    await malformedArray.context.close();
  }

  const wheel = await open('spin-the-wheel', () => {
    window.__wheelAngles = [];
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    const arc = CanvasRenderingContext2D.prototype.arc;
    CanvasRenderingContext2D.prototype.clearRect = function(...args) { this.__arcIndex = 0; return clear.apply(this, args); };
    CanvasRenderingContext2D.prototype.arc = function(x, y, r, start, end, ...rest) {
      if (this.canvas.id === 'wheel-canvas' && r > 100 && this.__arcIndex++ === 0) window.__wheelAngles.push(start);
      return arc.call(this, x, y, r, start, end, ...rest);
    };
  });
  await wheel.page.fill('#wheel-entries', 'Alpha\nBeta\nGamma');
  for (let run = 0; run < 2; run++) {
    await wheel.page.evaluate(() => { window.__wheelAngles = []; });
    await wheel.page.click('#spin-btn');
    await wheel.page.waitForFunction(() => !document.getElementById('spin-btn').disabled, null, { timeout: 10000 });
    const result = await wheel.page.evaluate(() => ({
      angles: window.__wheelAngles,
      winner: document.getElementById('winner-name').textContent
    }));
    assert(result.angles.length > 2, 'wheel animation frames');
    assert(result.angles.every((angle, i, all) => i === 0 || angle >= all[i - 1] - 1e-8), 'wheel rotated backward');
    const angle = result.angles.at(-1);
    const sector = ((-Math.PI / 2 - angle) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
    assert.equal(['Alpha', 'Beta', 'Gamma'][Math.floor(sector / (2 * Math.PI / 3))], result.winner);
  }
  await wheel.page.locator('#fullscreen-btn').focus();
  await wheel.page.keyboard.press('Enter');
  assert(await wheel.page.locator('#fullscreen-overlay').evaluate(el => el.classList.contains('active')));
  await wheel.page.setViewportSize({ width: 390, height: 200 });
  await wheel.page.waitForTimeout(250);
  const dimensions = await wheel.page.locator('#fs-wheel-canvas').evaluate(el => ({ width: el.width, height: el.height }));
  assert(dimensions.width > 0 && dimensions.height > 0);
  await wheel.page.keyboard.press('Escape');
  assert(!(await wheel.page.locator('#fullscreen-overlay').evaluate(el => el.classList.contains('active'))));
  assert.deepEqual(wheel.errors, []);
  await wheel.context.close();
  console.log(JSON.stringify({ result: 'pass', storagePages: Object.keys(keys).length, wheelSpins: 2, blockedExternal }));
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
