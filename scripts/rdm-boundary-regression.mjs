#!/usr/bin/env node
/**
 * Random Decision Maker boundary checks for prototype keys, list edits,
 * Restore lifecycle, Final choice honesty, large-list picking, and mobile wrap.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.resolve(__dirname, '../public');
const results = [];

function record(name, pass, detail) {
  results.push({ name, pass, detail: detail || '' });
  console.log((pass ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
}

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  return 'application/octet-stream';
}

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let reqPath = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
      if (reqPath.endsWith('/')) reqPath += 'index.html';
      const filePath = path.join(PUBLIC, reqPath);
      fs.readFile(filePath, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': contentType(filePath) });
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function snapshot(page) {
  return page.evaluate(() => {
    const result = document.getElementById('result-display');
    const restore = document.getElementById('decision-restore-btn');
    const remove = document.getElementById('decision-remove-btn');
    const elim = document.getElementById('decision-elim');
    return {
      options: document.getElementById('decision-options').value,
      resultVisible: !!(result && getComputedStyle(result).display !== 'none'),
      resultText: document.getElementById('result-content').textContent,
      elimHidden: elim ? elim.hidden : null,
      removeDisabled: remove ? remove.disabled : null,
      restoreHidden: restore ? restore.hidden : null,
      history: [...document.querySelectorAll('.history-item span')].map((el) => el.textContent),
      status: document.getElementById('decision-status').textContent
    };
  });
}

const server = await startServer();
const base = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ headless: true });

try {
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.goto(base + '/tools/random-decision-maker/', { waitUntil: 'networkidle' });
    await page.fill('#decision-options', 'constructor\ntoString\n__proto__\nconstructor');
    await page.waitForTimeout(250);
    const status = await page.locator('#decision-status').textContent();
    record(
      'prototype keys count as real options',
      status === '4 options · 1 duplicate ("constructor" has a 2/4 chance)',
      status
    );
    await ctx.close();
  }

  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.goto(base + '/tools/random-decision-maker/', { waitUntil: 'networkidle' });
    await page.click('#generate-btn');
    await page.click('#decision-clear-btn');
    const afterClear = await snapshot(page);
    record(
      'Clear options hides stale result and elimination controls',
      afterClear.options === ''
        && afterClear.resultVisible === false
        && afterClear.elimHidden === true
        && afterClear.restoreHidden === true
        && afterClear.removeDisabled === true,
      JSON.stringify(afterClear)
    );

    await page.fill('#decision-options', 'Coffee\nTea\nWater');
    await page.click('#generate-btn');
    await page.fill('#decision-options', 'Pizza\nSalad');
    const afterEdit = await snapshot(page);
    record(
      'manual edit hides stale result and elimination controls',
      afterEdit.options === 'Pizza\nSalad'
        && afterEdit.resultVisible === false
        && afterEdit.elimHidden === true
        && afterEdit.restoreHidden === true,
      JSON.stringify(afterEdit)
    );
    await ctx.close();
  }

  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.goto(base + '/tools/random-decision-maker/', { waitUntil: 'networkidle' });
    await page.click('#generate-btn');
    await page.click('#decision-remove-btn');
    await page.waitForTimeout(150);
    const afterElim = await snapshot(page);
    record('Restore appears after elimination', afterElim.restoreHidden === false, JSON.stringify(afterElim));
    await page.fill('#decision-options', 'Changed\nList');
    const afterEdit = await snapshot(page);
    record(
      'manual edit invalidates Restore snapshot',
      afterEdit.restoreHidden === true && afterEdit.options === 'Changed\nList',
      JSON.stringify(afterEdit)
    );

    await page.fill('#decision-options', 'Coffee\nTea\nWater');
    await page.click('#generate-btn');
    await page.click('#decision-remove-btn');
    await page.waitForTimeout(150);
    await page.click('#decision-clear-btn');
    const afterClear = await snapshot(page);
    record(
      'Clear options invalidates Restore snapshot',
      afterClear.restoreHidden === true && afterClear.options === '',
      JSON.stringify(afterClear)
    );
    await ctx.close();
  }

  {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      permissions: ['clipboard-read', 'clipboard-write']
    });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      try { delete Navigator.prototype.share; } catch (e) {}
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    });
    await page.goto(base + '/tools/random-decision-maker/', { waitUntil: 'networkidle' });
    await page.evaluate(() => { window.dataLayer = []; });
    await page.click('#generate-btn');
    await page.click('#decision-remove-btn');
    await page.waitForTimeout(150);
    await page.click('#decision-remove-btn');
    await page.waitForTimeout(150);
    const finalState = await snapshot(page);
    const events = await page.evaluate(() => (window.dataLayer || [])
      .filter((entry) => entry && entry[0] === 'event')
      .map((entry) => entry[1]));
    const toolUsed = events.filter((name) => name === 'tool_used').length;
    const repeats = events.filter((name) => name === 'repeat_tool_use').length;
    record(
      'Final choice stays labeled and out of Recent Results',
      /^Final choice: /.test(finalState.resultText)
        && finalState.history.every((item) => !item.startsWith('Final choice:'))
        && finalState.removeDisabled === true,
      JSON.stringify({ finalState, events })
    );
    record(
      'Final choice does not inflate random-draw analytics',
      toolUsed === 2 && repeats === 1,
      JSON.stringify({ toolUsed, repeats, events })
    );
    await page.click('[data-copy-target="result-content"]');
    await page.waitForTimeout(200);
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    record('Copy keeps the Final choice label', copied === finalState.resultText, copied);
    await page.click('#share-btn');
    await page.waitForTimeout(200);
    const shared = await page.evaluate(() => navigator.clipboard.readText());
    record(
      'Share keeps the Final choice label and canonical URL',
      shared === finalState.resultText + ' — https://letsrandomize.org/tools/random-decision-maker/',
      shared
    );
    await ctx.close();
  }

  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.goto(base + '/tools/random-decision-maker/', { waitUntil: 'networkidle' });
    const big = Array.from({ length: 5050 }, (_, i) => 'Line ' + (i + 1)).join('\n');
    await page.evaluate((value) => {
      const el = document.getElementById('decision-options');
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, big);
    await page.waitForTimeout(250);
    const status = await page.locator('#decision-status').textContent();
    await page.click('#generate-btn');
    const pick = (await page.locator('#result-content').innerText()).trim();
    record(
      '5,050-line list pauses duplicate preview and still picks',
      status === '5,050 options — duplicate breakdown paused for large lists' && /^Line \d+$/.test(pick),
      status + ' / ' + pick
    );
    await ctx.close();
  }

  for (const vp of [{ name: '360x780', width: 360, height: 780 }, { name: '390x844', width: 390, height: 844 }]) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await ctx.newPage();
    await page.goto(base + '/tools/random-decision-maker/', { waitUntil: 'networkidle' });
    const longA = 'A'.repeat(72);
    const longB = 'B'.repeat(68);
    await page.fill('#decision-options', [longA, longA, longB, longB, 'Short'].join('\n'));
    await page.waitForTimeout(250);
    const metrics = await page.evaluate(() => ({
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      status: document.getElementById('decision-status').textContent
    }));
    record(
      vp.name + ' long unspaced duplicates do not overflow',
      metrics.scrollWidth <= metrics.innerWidth && /2 duplicates/.test(metrics.status),
      JSON.stringify(metrics)
    );
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((item) => !item.pass);
console.log('\nSUMMARY ' + (results.length - failed.length) + '/' + results.length + ' passed');
if (failed.length) process.exit(1);
