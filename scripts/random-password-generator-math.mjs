#!/usr/bin/env node
/**
 * Production-code math tests for /tools/random-password-generator/.
 * Invokes window.PasswordCore from the live page implementation.
 * Brute-force enumeration is an independent oracle, not a second generator.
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

function oracleCount(classSizes, length, requireEach) {
  const k = classSizes.length;
  if (!k) return 0n;
  const union = classSizes.reduce((a, b) => a + b, 0);
  if (!requireEach || k === 1) return BigInt(union) ** BigInt(length);
  if (length < k) return 0n;
  let total = 0n;
  const subsets = 1 << k;
  for (let mask = 0; mask < subsets; mask++) {
    let bits = 0;
    let removed = 0;
    for (let i = 0; i < k; i++) {
      if (mask & (1 << i)) {
        bits += 1;
        removed += classSizes[i];
      }
    }
    const term = BigInt(union - removed) ** BigInt(length);
    total += bits % 2 === 0 ? term : -term;
  }
  return total;
}

function bruteForce(classes, length, requireEach) {
  const union = classes.join('');
  let count = 0n;
  const idx = Array(length).fill(0);
  while (true) {
    let candidate = '';
    for (let i = 0; i < length; i++) candidate += union[idx[i]];
    if (!requireEach || classes.every((cls) => [...candidate].some((ch) => cls.includes(ch)))) count += 1n;
    let pos = length - 1;
    while (pos >= 0) {
      idx[pos] += 1;
      if (idx[pos] < union.length) break;
      idx[pos] = 0;
      pos -= 1;
    }
    if (pos < 0) break;
  }
  return count;
}

const { server, base } = await startServer();
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
const failures = [];

function fail(name, error) {
  failures.push(name + ': ' + (error && error.message ? error.message : error));
  console.error('FAIL', name, error && error.message ? error.message : error);
}

try {
  await page.goto(base + '/tools/random-password-generator/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.PasswordCore);

  const table = await page.evaluate(() => {
    const C = window.PasswordCore;
    return {
      emptyK: C.countValidPasswords([], 8, true).toString(),
      emptyClass: C.countValidPasswords([2, 0], 8, true).toString(),
      short: C.countValidPasswords([2, 2, 2], 2, true).toString(),
      k1On: C.countValidPasswords([4], 3, true).toString(),
      k1Off: C.countValidPasswords([4], 3, false).toString(),
      twoRequire: C.countValidPasswords([2, 2], 2, true).toString(),
      twoFree: C.countValidPasswords([2, 2], 2, false).toString(),
      defaultSizes: (() => {
        const built = C.buildClasses({
          upper: true, lower: true, numbers: true, symbols: true,
          excludeSimilar: false, customSymbols: C.DEFAULT_SYMBOLS
        });
        return built.classes.map((item) => item.chars.length);
      })(),
      defaultSpace: (() => {
        const analysis = C.analyzeOptions({
          length: 16, upper: true, lower: true, numbers: true, symbols: true,
          requireEach: true, excludeSimilar: false, customSymbols: C.DEFAULT_SYMBOLS
        });
        return { ok: analysis.ok, space: analysis.space.toString(), bits: analysis.bits, label: analysis.entropyLabel };
      })(),
      k1Default: (() => {
        const on = C.analyzeOptions({
          length: 16, upper: true, lower: false, numbers: false, symbols: false,
          requireEach: true, excludeSimilar: false, customSymbols: C.DEFAULT_SYMBOLS
        });
        const off = C.analyzeOptions({
          length: 16, upper: true, lower: false, numbers: false, symbols: false,
          requireEach: false, excludeSimilar: false, customSymbols: C.DEFAULT_SYMBOLS
        });
        return { on: on.space.toString(), off: off.space.toString(), bitsOn: on.bits, bitsOff: off.bits };
      })(),
      len64: C.countValidPasswords([26, 26, 10, 26], 64, true).toString(),
      similar: (() => {
        const built = C.buildClasses({
          upper: true, lower: true, numbers: true, symbols: false,
          excludeSimilar: true, customSymbols: C.DEFAULT_SYMBOLS
        });
        return built.union;
      })()
    };
  });

  try {
    assert.equal(table.emptyK, '0');
    assert.equal(table.emptyClass, '0');
    assert.equal(table.short, '0');
    assert.equal(table.k1On, '64');
    assert.equal(table.k1Off, '64');
    assert.equal(table.twoRequire, '8');
    assert.equal(table.twoFree, '16');
    assert.deepEqual(table.defaultSizes, [26, 26, 10, 26]);
    assert.equal(table.k1Default.on, table.k1Default.off);
    assert.equal(table.k1Default.bitsOn, table.k1Default.bitsOff);
    assert.equal(table.defaultSpace.ok, true);
    assert.equal(table.defaultSpace.space, oracleCount([26, 26, 10, 26], 16, true).toString());
    assert.equal(table.len64, oracleCount([26, 26, 10, 26], 64, true).toString());
    assert.ok(!/[0Oo1lI]/.test(table.similar), table.similar);
    for (const ch of ['0', 'O', 'o', '1', 'l', 'I']) assert.equal(table.similar.includes(ch), false);
    console.log('ok  exact table values and k=1 / L<k / empty edges');
    console.log('    default L=16 require-each space', table.defaultSpace.space, table.defaultSpace.label);
  } catch (error) {
    fail('table', error);
  }

  const bruteCases = [
    { classes: ['AB', '12'], length: 3, requireEach: true },
    { classes: ['AB', '12'], length: 3, requireEach: false },
    { classes: ['XY'], length: 4, requireEach: true },
    { classes: ['A', 'b', '2'], length: 3, requireEach: true },
    { classes: ['A', 'b', '2'], length: 2, requireEach: true }
  ];
  try {
    for (const item of bruteCases) {
      const sizes = item.classes.map((cls) => cls.length);
      const expected = bruteForce(item.classes, item.length, item.requireEach);
      const production = await page.evaluate(({ sizes, length, requireEach }) => {
        return window.PasswordCore.countValidPasswords(sizes, length, requireEach).toString();
      }, { sizes, length: item.length, requireEach: item.requireEach });
      assert.equal(production, expected.toString(), JSON.stringify(item));
      assert.equal(production, oracleCount(sizes, item.length, item.requireEach).toString());
    }
    console.log('ok  BigInt inclusion-exclusion matches brute-force enumeration');
  } catch (error) {
    fail('brute', error);
  }

  try {
    const chi = await page.evaluate(() => {
      const C = window.PasswordCore;
      const options = {
        length: 8, upper: false, lower: false, numbers: false, symbols: true,
        requireEach: false, excludeSimilar: false, customSymbols: '!@'
      };
      const counts = Object.create(null);
      const n = 2560;
      for (let i = 0; i < n; i++) {
        const pw = C.generateOne(options);
        counts[pw] = (counts[pw] || 0) + 1;
      }
      const space = Number(C.analyzeOptions(options).space);
      let chiSq = 0;
      const expected = n / space;
      const seen = Object.keys(counts).length;
      for (let a = 0; a < 2; a++) {
        for (let b = 0; b < 2; b++) {
          for (let c = 0; c < 2; c++) {
            for (let d = 0; d < 2; d++) {
              for (let e = 0; e < 2; e++) {
                for (let f = 0; f < 2; f++) {
                  for (let g = 0; g < 2; g++) {
                    for (let h = 0; h < 2; h++) {
                      const key = ['!@'[a], '!@'[b], '!@'[c], '!@'[d], '!@'[e], '!@'[f], '!@'[g], '!@'[h]].join('');
                      const observed = counts[key] || 0;
                      chiSq += ((observed - expected) ** 2) / expected;
                    }
                  }
                }
              }
            }
          }
        }
      }
      return { space, seen, chiSq, n };
    });
    assert.equal(chi.space, 256);
    // df=255; 0.001 critical value is far above 330. This is a sanity check only.
    // Statistical tests do not replace the uniformity proof for rejection sampling
    // plus full-string conditional acceptance.
    assert.ok(chi.chiSq < 400, 'chi-square too large: ' + chi.chiSq);
    assert.ok(chi.seen > 200, 'too few distinct passwords: ' + chi.seen);
    console.log('ok  small-space chi-square sanity', chi);
    console.log('    note: statistical tests do not replace the uniformity proof');
  } catch (error) {
    fail('chi-square', error);
  }

  try {
    const symbols = await page.evaluate(() => {
      const C = window.PasswordCore;
      return {
        dup: C.parseCustomSymbols('!!@@'),
        letters: C.parseCustomSymbols('!A'),
        digits: C.parseCustomSymbols('!1'),
        space: C.parseCustomSymbols('! '),
        unicode: C.parseCustomSymbols('!€'),
        allowed: C.ALLOWED_SYMBOLS.length,
        dedupedSpace: (() => {
          const analysis = C.analyzeOptions({
            length: 8, upper: false, lower: false, numbers: false, symbols: true,
            requireEach: false, excludeSimilar: false, customSymbols: '!!@@'
          });
          return { ok: analysis.ok, space: analysis.ok ? analysis.space.toString() : '0' };
        })()
      };
    });
    assert.equal(symbols.allowed, 32);
    assert.equal(symbols.dup.ok, true);
    assert.equal(symbols.dup.symbols, '!@');
    assert.equal(symbols.dup.deduped, true);
    assert.equal(symbols.letters.ok, false);
    assert.equal(symbols.digits.ok, false);
    assert.equal(symbols.space.ok, false);
    assert.equal(symbols.unicode.ok, false);
    assert.equal(symbols.dedupedSpace.ok, true);
    assert.equal(symbols.dedupedSpace.space.toString(), (2n ** 8n).toString());
    console.log('ok  custom symbol validation and deduped entropy');
  } catch (error) {
    fail('symbols', error);
  }

  try {
    const rng = await page.evaluate(() => {
      const C = window.PasswordCore;
      const stuck = {
        getRandomValues(buf) {
          buf[0] = 0xffffffff;
          return buf;
        }
      };
      let stuckError = '';
      const started = Date.now();
      try { C.secureRandomInt(10, stuck); } catch (e) { stuckError = e.message; }
      const elapsed = Date.now() - started;
      let missingError = '';
      try { C.secureRandomInt(10, {}); } catch (e) { missingError = e.message; }
      const counts = [0, 0, 0];
      for (let i = 0; i < 3000; i++) counts[C.secureRandomInt(3)] += 1;
      return { stuckError, elapsed, missingError, counts };
    });
    assert.match(rng.stuckError, /sampling failed|unavailable/i);
    assert.ok(rng.elapsed < 1000, 'stuck RNG looped too long');
    assert.match(rng.missingError, /unavailable/i);
    assert.ok(rng.counts.every((n) => n > 800 && n < 1200), JSON.stringify(rng.counts));
    const source = fs.readFileSync(path.join(PUBLIC, 'tools/random-password-generator/index.html'), 'utf8');
    assert.equal(/Math\.random\s*\(/.test(source), false);
    console.log('ok  RNG anomaly guard and no Math.random fallback');
  } catch (error) {
    fail('rng', error);
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}

if (failures.length) {
  console.error(JSON.stringify({ result: 'fail', failures }, null, 2));
  process.exit(1);
}
console.log(JSON.stringify({ result: 'pass' }));
