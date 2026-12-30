import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const PORT = 8765 + Math.floor(Math.random() * 200);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
};

function startServer() {
  const server = createServer(async (req, res) => {
    try {
      let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      if (urlPath.endsWith('/')) urlPath += 'index.html';
      const filePath = join(root, 'public', urlPath.replace(/^\//, ''));
      const data = await readFile(filePath);
      res.writeHead(200, { 'content-type': MIME[extname(filePath)] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404); res.end('missing');
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function withGaBlocked(page) {
  await page.route('**/*', async (route) => {
    const u = route.request().url();
    if (/google-analytics|googletagmanager|gtag\/js|collect\?|analytics\.google/.test(u)) {
      await route.abort();
      return;
    }
    await route.continue();
  });
  await page.addInitScript(() => {
    window.__gaEvents = [];
    window.gtag = function() {
      const args = Array.from(arguments);
      window.__gaEvents.push(args);
    };
  });
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function runScenario(browser, base, viewportName, viewport) {
  const context = await browser.newContext(
    viewportName === 'mobile'
      ? { ...devices['Pixel 7'] }
      : { viewport }
  );
  const page = await context.newPage();
  await withGaBlocked(page);
  const results = [];

  async function step(name, fn) {
    await fn();
    results.push({ name, ok: true, viewport: viewportName });
  }

  await page.goto(base + '/tools/random-team-generator/', { waitUntil: 'domcontentloaded' });

  await step('paste_shows_attendance_without_save', async () => {
    await page.fill('#players-input', 'Alice\nBob\nCara');
    await page.waitForSelector('.lr-lists-attendance', { state: 'visible' });
    const title = await page.locator('.lr-lists-attendance strong').innerText();
    assert(title.includes('Attendance for this paste'), 'expected paste attendance title, got ' + title);
    // Expand if collapsed
    const toggle = page.locator('[data-att="toggle-roster"]');
    if (await toggle.count()) {
      const label = await toggle.innerText();
      if (/Show names/i.test(label)) await toggle.click();
    }
    await page.waitForSelector('.lr-lists-chip', { state: 'visible' });
    assert((await page.locator('.lr-lists-chip').count()) === 3, 'expected 3 chips');
  });

  await step('mark_absent_excludes_from_generate_without_changing_textarea', async () => {
    const before = await page.inputValue('#players-input');
    // Mark Bob (index 1)
    await page.locator('.lr-lists-chip').nth(1).click();
    assert(await page.locator('.lr-lists-chip').nth(1).evaluate(el => el.classList.contains('is-absent')), 'Bob should be absent');
    await page.click('#generate-btn');
    await page.waitForSelector('#result-display', { state: 'visible' });
    const resultText = await page.locator('#result-display').innerText();
    assert(!/\bBob\b/.test(resultText), 'Bob should not appear in teams: ' + resultText);
    assert(/\bAlice\b/.test(resultText) && /\bCara\b/.test(resultText), 'Alice and Cara should appear');
    const after = await page.inputValue('#players-input');
    assert(after === before, 'textarea must remain unchanged');
  });

  await step('duplicate_names_by_index', async () => {
    await page.fill('#players-input', 'Alice\nAlice\nBob');
    const toggle = page.locator('[data-att="toggle-roster"]');
    if (await toggle.count()) {
      const label = await toggle.innerText();
      if (/Show names/i.test(label)) await toggle.click();
    }
    await page.locator('.lr-lists-chip').nth(0).click(); // first Alice absent
    await page.click('#generate-btn');
    await page.waitForTimeout(200);
    const resultText = await page.locator('#result-display').innerText();
    // exactly one Alice and Bob expected among present
    const aliceCount = (resultText.match(/\bAlice\b/g) || []).length;
    assert(aliceCount === 1, 'exactly one Alice should remain, got ' + aliceCount + ' in ' + resultText);
    assert(/\bBob\b/.test(resultText), 'Bob should remain');
  });

  await step('list_change_resets_absent_safely', async () => {
    await page.fill('#players-input', 'A\nB\nC');
    let toggle = page.locator('[data-att="toggle-roster"]');
    if (await toggle.count()) {
      if (/Show names/i.test(await toggle.innerText())) await toggle.click();
    }
    await page.locator('.lr-lists-chip').nth(0).click(); // A absent
    assert(await page.locator('.lr-lists-chip').nth(0).evaluate(el => el.classList.contains('is-absent')), 'A absent');
    // Replace/reorder list
    await page.fill('#players-input', 'C\nB\nA\nD');
    toggle = page.locator('[data-att="toggle-roster"]');
    if (await toggle.count()) {
      if (/Show names/i.test(await toggle.innerText())) await toggle.click();
    }
    const absentCount = await page.locator('.lr-lists-chip.is-absent').count();
    assert(absentCount === 0, 'absent should reset after identity-breaking edit, got ' + absentCount);
  });

  await step('mark_all_present_restore', async () => {
    await page.fill('#players-input', 'A\nB\nC');
    const toggle = page.locator('[data-att="toggle-roster"]');
    if (await toggle.count()) {
      if (/Show names/i.test(await toggle.innerText())) await toggle.click();
    }
    await page.locator('.lr-lists-chip').nth(1).click();
    await page.click('[data-att="all-present"]');
    assert((await page.locator('.lr-lists-chip.is-absent').count()) === 0, 'all present');
  });

  await step('all_absent_blocks_generate', async () => {
    await page.fill('#players-input', 'A\nB');
    const toggle = page.locator('[data-att="toggle-roster"]');
    if (await toggle.count()) {
      if (/Show names/i.test(await toggle.innerText())) await toggle.click();
    }
    await page.locator('.lr-lists-chip').nth(0).click();
    await page.locator('.lr-lists-chip').nth(1).click();
    // intercept dialogs/toasts by checking no team cards / toast text
    await page.click('#generate-btn');
    await page.waitForTimeout(300);
    // Existing generate logic should toast needing players; result should not invent teams from empty present set
    const presentPill = await page.locator('.lr-lists-pill-present').innerText();
    assert(presentPill.startsWith('0 '), 'expected 0 present');
  });

  await step('temp_absent_not_written_to_saved_lists', async () => {
    await page.evaluate(() => localStorage.removeItem('lr_lists_v1'));
    await page.fill('#players-input', 'X\nY\nZ');
    const toggle = page.locator('[data-att="toggle-roster"]');
    if (await toggle.count()) {
      if (/Show names/i.test(await toggle.innerText())) await toggle.click();
    }
    await page.locator('.lr-lists-chip').nth(0).click();
    const stored = await page.evaluate(() => localStorage.getItem('lr_lists_v1'));
    assert(!stored || stored === 'null', 'localStorage lists must remain empty for paste-only absent');
    const sess = await page.evaluate(() => sessionStorage.getItem('lr_absent_paste:random_team_generator'));
    assert(!!sess, 'session absent should exist for paste key');
    const parsed = JSON.parse(sess);
    assert(parsed && Array.isArray(parsed.absent), 'absent record shape');
  });

  await context.close();
  return results;
}

const server = await startServer();
const { port } = server.address();
const base = 'http://127.0.0.1:' + port;
const browser = await chromium.launch({ headless: true });
try {
  const desktop = await runScenario(browser, base, 'desktop', { width: 1280, height: 800 });
  const mobile = await runScenario(browser, base, 'mobile', { width: 390, height: 844 });
  const all = desktop.concat(mobile);
  const failed = all.filter(x => !x.ok);
  console.log(JSON.stringify({ passed: all.length, failed: failed.length, results: all }, null, 2));
  if (failed.length) process.exit(1);
  console.log('team attendance paste e2e passed');
} finally {
  await browser.close();
  server.close();
}
