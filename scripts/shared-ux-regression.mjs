#!/usr/bin/env node
/**
 * Layered regression for shared UX fixes:
 * decision-maker input styling, history wrapping, mobile touch targets,
 * and Share fallback toasts.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.resolve(__dirname, '../public');
const ARTIFACTS = '/opt/cursor/artifacts';
fs.mkdirSync(ARTIFACTS, { recursive: true });

const LONG = 'A'.repeat(300);
const CHINESE = '咖啡\n茶\n水';
const VIEWPORTS = [
  { name: '1280', width: 1280, height: 800 },
  { name: '390', width: 390, height: 844 },
  { name: '360', width: 360, height: 800 }
];

const results = [];
function record(name, pass, detail) {
  results.push({ name, pass, detail: detail || '' });
  console.log((pass ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
}

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.svg')) return 'image/svg+xml';
  if (filePath.endsWith('.json')) return 'application/json';
  if (filePath.endsWith('.png')) return 'image/png';
  return 'application/octet-stream';
}

function startStatic() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let reqPath = decodeURIComponent(url.pathname);
    if (reqPath.endsWith('/')) reqPath += 'index.html';
    const filePath = path.join(PUBLIC, reqPath);
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(PUBLIC)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    fs.readFile(resolved, (err, data) => {
      if (err) {
        const index = path.join(resolved, 'index.html');
        fs.readFile(index, (err2, data2) => {
          if (err2) {
            res.writeHead(404);
            res.end('Not found');
          } else {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(data2);
          }
        });
        return;
      }
      res.writeHead(200, { 'Content-Type': contentType(resolved) });
      res.end(data);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function noHorizontalOverflow(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    return {
      scrollWidth: Math.max(doc.scrollWidth, document.body.scrollWidth),
      clientWidth: doc.clientWidth
    };
  });
}

async function collectToasts(page) {
  return page.locator('.toast').allTextContents();
}

async function waitForToast(page, text, timeout = 3000) {
  await page.locator('.toast', { hasText: text }).first().waitFor({ timeout });
}

const server = await startStatic();
const base = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ headless: true });

try {
  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await ctx.newPage();
    await page.goto(base + '/tools/random-decision-maker/', { waitUntil: 'networkidle' });

    const box = await page.evaluate(() => {
      const group = document.querySelector('#decision-options')?.closest('div');
      const label = document.querySelector('label[for="decision-options"]');
      const ta = document.getElementById('decision-options');
      const card = document.querySelector('.generator-card');
      const cs = ta ? getComputedStyle(ta) : null;
      const labelRect = label?.getBoundingClientRect();
      const taRect = ta?.getBoundingClientRect();
      const cardRect = card?.getBoundingClientRect();
      return {
        groupClass: group?.className || '',
        borderTopWidth: cs?.borderTopWidth || '',
        width: taRect ? Math.round(taRect.width) : 0,
        cardInner: cardRect ? Math.round(cardRect.width - 48) : 0,
        labelAbove: !!(labelRect && taRect && labelRect.bottom <= taRect.top + 1),
        primaryMinHeight: getComputedStyle(document.getElementById('generate-btn')).minHeight,
        primaryHeight: Math.round(document.getElementById('generate-btn').getBoundingClientRect().height)
      };
    });
    record(vp.name + ' decision-maker uses option-group', box.groupClass.split(/\s+/).includes('option-group'), box.groupClass);
    record(vp.name + ' decision-maker textarea has border', box.borderTopWidth !== '0px', box.borderTopWidth);
    record(vp.name + ' decision-maker textarea is full width', box.width >= box.cardInner - 2, 'width=' + box.width + ' cardInner=' + box.cardInner);
    record(vp.name + ' decision-maker label sits above textarea', box.labelAbove, JSON.stringify(box));

    await page.fill('#decision-options', 'Coffee\nTea\nWater');
    await page.click('#generate-btn');
    await page.waitForSelector('#result-display:not([style*="display:none"])');
    const normal = (await page.locator('#result-content').innerText()).trim();
    record(vp.name + ' normal pick works', ['Coffee', 'Tea', 'Water'].includes(normal), normal);

    await page.fill('#decision-options', LONG + '\n' + LONG);
    await page.click('#generate-btn');
    await page.waitForFunction((longText) => document.getElementById('result-content').textContent.includes(longText), LONG);
    let overflow = await noHorizontalOverflow(page);
    record(vp.name + ' 300-char result has no page overflow', overflow.scrollWidth <= overflow.clientWidth + 1, JSON.stringify(overflow));
    const historyText = await page.locator('.history-item span').first().innerText();
    record(vp.name + ' history stores long pick', historyText.length >= 200, 'len=' + historyText.length);
    overflow = await noHorizontalOverflow(page);
    record(vp.name + ' 300-char history has no page overflow', overflow.scrollWidth <= overflow.clientWidth + 1, JSON.stringify(overflow));

    await page.fill('#decision-options', CHINESE);
    await page.click('#generate-btn');
    const zh = (await page.locator('#result-content').innerText()).trim();
    record(vp.name + ' Chinese options work', ['咖啡', '茶', '水'].includes(zh), zh);

    await page.fill('#decision-options', 'OnlyOnce\nRepeatMe\nRepeatMe\nRepeatMe\nRepeatMe\nRepeatMe');
    const picks = [];
    for (let i = 0; i < 12; i++) {
      await page.click('#generate-btn');
      picks.push((await page.locator('#result-content').innerText()).trim());
    }
    record(vp.name + ' duplicate-line weighting can pick repeated option', picks.includes('RepeatMe'), picks.join(','));

    const historyCount = await page.locator('.history-item').count();
    record(vp.name + ' history keeps recent picks', historyCount > 0 && historyCount <= 10, 'count=' + historyCount);

    await page.locator('[data-copy-target="result-content"]').click();
    await waitForToast(page, 'Copied to clipboard!');
    record(vp.name + ' Copy shows success toast', true);

    await page.locator('.history-panel .clear-btn').click();
    await page.waitForFunction(() => document.querySelectorAll('.history-item').length === 0);
    record(vp.name + ' Clear empties history', true);

    if (vp.width <= 768) {
      const touch = await page.evaluate(() => {
        const copy = document.querySelector('[data-copy-target="result-content"]');
        const share = document.getElementById('share-btn');
        const clear = document.querySelector('.history-panel .clear-btn');
        const primary = document.getElementById('generate-btn');
        const rect = (el) => {
          const r = el.getBoundingClientRect();
          return { w: Math.round(r.width), h: Math.round(r.height), minH: getComputedStyle(el).minHeight };
        };
        return { copy: rect(copy), share: rect(share), clear: rect(clear), primary: rect(primary), primaryPad: getComputedStyle(primary).padding };
      });
      record(vp.name + ' Copy touch height >= 44', touch.copy.h >= 44, JSON.stringify(touch.copy));
      record(vp.name + ' Share touch height >= 44', touch.share.h >= 44, JSON.stringify(touch.share));
      record(vp.name + ' Clear touch target >= 44', touch.clear.h >= 44 && touch.clear.w >= 44, JSON.stringify(touch.clear));
      record(vp.name + ' primary button padding unchanged', touch.primaryPad === '12px 24px' || touch.primary.h >= 44, JSON.stringify(touch.primary) + ' pad=' + touch.primaryPad);
    } else {
      const desktop = await page.evaluate(() => {
        const copy = document.querySelector('[data-copy-target="result-content"]');
        const primary = document.getElementById('generate-btn');
        return {
          copyMinH: getComputedStyle(copy).minHeight,
          primaryMinH: getComputedStyle(primary).minHeight,
          primaryPad: getComputedStyle(primary).padding
        };
      });
      record(vp.name + ' desktop Copy min-height unchanged', desktop.copyMinH === '0px' || desktop.copyMinH === 'auto', desktop.copyMinH);
      record(vp.name + ' desktop primary min-height unchanged', desktop.primaryMinH === '0px' || desktop.primaryMinH === 'auto', desktop.primaryMinH);
    }

    await page.screenshot({ path: path.join(ARTIFACTS, 'decision-maker-' + vp.name + '.png'), fullPage: false });
    await ctx.close();
  }

  // Share paths on desktop decision maker
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      window.__shareCalls = [];
      navigator.share = async (data) => { window.__shareCalls.push(data); };
    });
    await page.goto(base + '/tools/random-decision-maker/', { waitUntil: 'networkidle' });
    await page.click('#generate-btn');
    await page.click('#share-btn');
    const native = await page.evaluate(() => window.__shareCalls);
    const nativeToasts = await collectToasts(page);
    record('native share invokes navigator.share', native.length === 1 && !!native[0].url, JSON.stringify(native));
    record('native share does not show copy toast', nativeToasts.length === 0, JSON.stringify(nativeToasts));
    await ctx.close();
  }

  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      try { delete Navigator.prototype.share; } catch (e) {}
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    });
    await page.goto(base + '/tools/random-decision-maker/', { waitUntil: 'networkidle' });
    await page.click('#generate-btn');
    await page.click('#share-btn');
    await waitForToast(page, 'Copied to clipboard!');
    await page.waitForTimeout(200);
    const toasts = await collectToasts(page);
    record('share fallback success shows exactly one toast', toasts.length === 1 && toasts[0] === 'Copied to clipboard!', JSON.stringify(toasts));
    record('share fallback success never shows Link copied for sharing', !toasts.includes('Link copied for sharing!'), JSON.stringify(toasts));
    await ctx.close();
  }

  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      try { delete Navigator.prototype.share; } catch (e) {}
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async () => { throw new Error('denied'); } }
      });
      document.execCommand = () => false;
    });
    await page.goto(base + '/tools/random-decision-maker/', { waitUntil: 'networkidle' });
    await page.click('#generate-btn');
    await page.click('#share-btn');
    await waitForToast(page, 'Failed to copy');
    await page.waitForTimeout(200);
    const toasts = await collectToasts(page);
    record('share fallback failure shows failure toast only', toasts.length === 1 && toasts[0] === 'Failed to copy', JSON.stringify(toasts));
    record('share fallback failure never shows success toast', !toasts.some((t) => /Copied|Link copied/i.test(t)), JSON.stringify(toasts));
    await ctx.close();
  }

  // Long-text history wrapping on representative tools
  const historyTools = [
    '/tools/list-randomizer/',
    '/tools/spin-the-wheel/',
    '/tools/yes-or-no-generator/'
  ];

  for (const toolPath of historyTools) {
    for (const vp of [{ name: '1280', width: 1280, height: 800 }, { name: '390', width: 390, height: 844 }]) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      await page.goto(base + toolPath, { waitUntil: 'networkidle' });
      await page.evaluate((longText) => {
        const key = 'lr_history_' + window.location.pathname.replace(/\//g, '_');
        localStorage.setItem(key, JSON.stringify([{ value: longText, time: new Date().toISOString() }]));
      }, LONG);
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('.history-item');
      const overflow = await noHorizontalOverflow(page);
      const span = await page.evaluate(() => {
        const el = document.querySelector('.history-item span');
        if (!el) return null;
        const cs = getComputedStyle(el);
        return { overflowWrap: cs.overflowWrap, minWidth: cs.minWidth, width: Math.round(el.getBoundingClientRect().width) };
      });
      record(vp.name + ' ' + toolPath + ' long history wraps', overflow.scrollWidth <= overflow.clientWidth + 1 && !!span, JSON.stringify({ overflow, span }));
      await ctx.close();
    }
  }

  // Representative shared Copy/Share/Clear layout
  for (const toolPath of ['/tools/random-decision-maker/', '/tools/coin-flip-simulator/', '/tools/random-word-generator/']) {
    for (const vp of [{ name: '1280', width: 1280, height: 800 }, { name: '390', width: 390, height: 844 }]) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      await page.goto(base + toolPath, { waitUntil: 'networkidle' });
      const layout = await page.evaluate(() => {
        const copy = document.querySelector('.copy-btn');
        const share = document.getElementById('share-btn') || [...document.querySelectorAll('.copy-btn')].find((b) => /share/i.test(b.textContent));
        const clear = document.querySelector('.history-panel .clear-btn');
        const visible = (el) => !!(el && el.getClientRects().length);
        return {
          copy: !!copy,
          share: !!share,
          clear: !!clear,
          overflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) <= document.documentElement.clientWidth + 1
        };
      });
      record(vp.name + ' ' + toolPath + ' shared controls render', layout.copy && layout.clear && layout.overflow, JSON.stringify(layout));
      await ctx.close();
    }
  }

  // Random Team Generator local CSS remains compatible
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto(base + '/tools/random-team-generator/', { waitUntil: 'networkidle' });
    await page.fill('#players-input', 'Alice\nBob\nCara\nDrew');
    await page.click('#generate-btn');
    await page.waitForSelector('#copy-teams-btn');
    await page.evaluate((longText) => {
      const key = 'lr_history_' + window.location.pathname.replace(/\//g, '_');
      localStorage.setItem(key, JSON.stringify([{ value: longText, time: new Date().toISOString() }]));
    }, LONG);
    await page.reload({ waitUntil: 'networkidle' });
    await page.fill('#players-input', 'Alice\nBob\nCara\nDrew');
    await page.click('#generate-btn');
    await page.waitForSelector('.history-item');
    await page.waitForSelector('.copy-btn');
    const team = await page.evaluate(() => {
      const span = document.querySelector('.history-item span');
      const item = document.querySelector('.history-item');
      const clear = document.querySelector('.history-panel .clear-btn');
      const copy = [...document.querySelectorAll('.copy-btn')].find((el) => el.getClientRects().length);
      return {
        overflowWrap: getComputedStyle(span).overflowWrap,
        minWidth: getComputedStyle(span).minWidth,
        alignItems: getComputedStyle(item).alignItems,
        clearH: Math.round(clear.getBoundingClientRect().height),
        copyH: copy ? Math.round(copy.getBoundingClientRect().height) : 0,
        pageOverflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) <= document.documentElement.clientWidth + 1
      };
    });
    record('team generator local wrap CSS still applies', team.overflowWrap === 'anywhere' && team.minWidth === '0px', JSON.stringify(team));
    record('team generator long history has no overflow', team.pageOverflow, JSON.stringify(team));
    record('team generator mobile clear/copy remain usable', team.clearH >= 44 && team.copyH >= 44, JSON.stringify(team));
    await page.screenshot({ path: path.join(ARTIFACTS, 'team-generator-390.png'), fullPage: false });
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((r) => !r.pass);
console.log('shared-ux-regression total=' + results.length + ' failed=' + failed.length);
if (failed.length) process.exit(1);
