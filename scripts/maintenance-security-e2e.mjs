import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const server = http.createServer((req, res) => {
  const relative = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\//, '');
  const file = path.resolve(publicDir, relative.endsWith('/') ? relative + 'index.html' : relative);
  if (!file.startsWith(publicDir + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404).end();
    return;
  }
  const type = file.endsWith('.html') ? 'text/html' : file.endsWith('.js') ? 'application/javascript' : 'text/css';
  res.setHeader('Content-Type', type);
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
let blockedExternal = 0;

async function pageFor(route, init) {
  const context = await browser.newContext();
  if (init) await context.addInitScript(init);
  await context.route('**/*', request => {
    if (request.request().url().startsWith(base)) return request.continue();
    blockedExternal++;
    return request.abort();
  });
  const page = await context.newPage();
  await page.goto(base + route);
  return { page, context };
}

try {
  const { page: numberPage, context: numberContext } = await pageFor('/tools/random-number-generator/');
  async function draw(min, max, count, unique = true) {
    return numberPage.evaluate(({ min, max, count, unique }) => {
      document.getElementById('num-min').value = String(min);
      document.getElementById('num-max').value = String(max);
      document.getElementById('num-count').value = String(count);
      document.getElementById('num-type').value = 'whole';
      document.getElementById('num-repeat').value = unique ? 'batch' : 'allow';
      document.getElementById('generate-btn').click();
      var copy = document.getElementById('result-copy-text').textContent;
      return {
        values: copy ? copy.split(', ').map(Number) : [],
        toast: document.querySelector('.toast-container .toast:last-child')?.textContent || '',
        error: [
          document.getElementById('num-min-error').textContent,
          document.getElementById('num-max-error').textContent,
          document.getElementById('num-count-error').textContent,
          document.getElementById('form-error').textContent
        ].join(' ')
      };
    }, { min, max, count, unique });
  }
  for (const [min, max, count] of [[1, 10, 5], [-10, -1, 5], [-5, 5, 7], [1, 10, 10], [0, 1000000000, 4], [0, 4294967295, 4], [9007199254740980, 9007199254740991, 5]]) {
    const start = Date.now();
    const result = await draw(min, max, count);
    assert.equal(result.values.length, count);
    assert.equal(new Set(result.values).size, count);
    assert(result.values.every(value => value >= min && value <= max));
    assert(Date.now() - start < 2000, 'sampling took too long');
  }
  assert.match((await draw(0, 4294967296, 4)).error, /range/i);
  assert.match((await draw('1.5', 10, 2)).error, /whole number/i);
  const frequencies = [0, 0, 0];
  for (let i = 0; i < 600; i++) frequencies[(await draw(0, 2, 1)).values[0]]++;
  assert(frequencies.every(n => n > 140 && n < 260), JSON.stringify(frequencies));
  await numberContext.close();

  const { page: passwordPage, context: passwordContext } = await pageFor('/tools/random-password-generator/');
  await passwordPage.click('#generate-btn');
  assert.match(await passwordPage.locator('#result-content').textContent(), /\S/);
  await passwordContext.close();

  for (const init of [() => Object.defineProperty(window, 'crypto', { value: {} }),
    () => Object.defineProperty(window, 'crypto', { value: { getRandomValues() { throw Error('blocked'); } } })]) {
    const { page, context } = await pageFor('/tools/random-password-generator/', init);
    await page.click('#generate-btn');
    assert.equal((await page.locator('#result-content').textContent()).trim(), '');
    assert.match(await page.locator('.toast-container').textContent(), /Secure randomness is unavailable/);
    await context.close();
  }

  const { page: teamPage, context: teamContext } = await pageFor('/tools/random-team-generator/');
  await teamPage.fill('#players-input', '=2+2\nBob');
  await teamPage.fill('#team-names-input', '@SUM(1)\nNormal "Team"');
  await teamPage.click('#generate-btn');
  await teamPage.evaluate(() => { App.copyToClipboard = text => { window.__csv = text; }; });
  await teamPage.click('#copy-csv-btn');
  const csv = await teamPage.evaluate(() => window.__csv);
  assert.match(csv, /"'@SUM\(1\)"/);
  assert.match(csv, /"'=2\+2"/);
  assert.match(csv, /"Normal ""Team"""/);
  await teamContext.close();

  console.log(JSON.stringify({ result: 'pass', distribution: frequencies, blockedExternal }));
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
