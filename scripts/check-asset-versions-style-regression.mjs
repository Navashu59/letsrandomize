#!/usr/bin/env node
/**
 * Reverse tests for style.css cache-bust enforcement.
 * Mutates a real HTML file and style.css, asserts check-asset-versions fails,
 * then restores the original bytes.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CHECKER = path.join(ROOT, 'scripts/check-asset-versions.mjs');
const HTML_REL = 'public/index.html';
const CSS_REL = 'public/assets/css/style.css';
const HTML_PATH = path.join(ROOT, HTML_REL);
const CSS_PATH = path.join(ROOT, CSS_REL);
const CURRENT_STYLE_REF = '/assets/css/style.css?v=20261229a';
const STALE_STYLE_REF = '/assets/css/style.css?v=20261227r';

function runChecker() {
  return spawnSync(process.execPath, [CHECKER], {
    cwd: ROOT,
    encoding: 'utf8'
  });
}

function assert(condition, message) {
  if (!condition) {
    console.error('FAIL ' + message);
    process.exitCode = 1;
    throw new Error(message);
  }
  console.log('PASS ' + message);
}

const originalHtml = fs.readFileSync(HTML_PATH);
const originalCss = fs.readFileSync(CSS_PATH);

function restore() {
  fs.writeFileSync(HTML_PATH, originalHtml);
  fs.writeFileSync(CSS_PATH, originalCss);
}

try {
  const clean = runChecker();
  assert(clean.status === 0, 'clean repo passes check-asset-versions (exit ' + clean.status + ')');

  const htmlText = originalHtml.toString('utf8');
  if (!htmlText.includes(CURRENT_STYLE_REF)) {
    throw new Error(HTML_REL + ' is missing ' + CURRENT_STYLE_REF);
  }
  fs.writeFileSync(HTML_PATH, htmlText.replace(CURRENT_STYLE_REF, STALE_STYLE_REF));
  const staleHtml = runChecker();
  restore();
  assert(
    staleHtml.status !== 0,
    'stale ' + HTML_REL + ' style.css?v=20261227r fails check-asset-versions (exit ' + staleHtml.status + ')'
  );
  assert(
    String(staleHtml.stderr || '').includes('style.css') && String(staleHtml.stderr || '').includes('20261227r'),
    'stale HTML failure names the style.css version mismatch'
  );

  fs.writeFileSync(CSS_PATH, Buffer.concat([originalCss, Buffer.from('\n/* style-hash-drift-regression */\n')]));
  const driftedCss = runChecker();
  restore();
  assert(
    driftedCss.status !== 0,
    'modified style.css hash drift fails check-asset-versions (exit ' + driftedCss.status + ')'
  );
  assert(
    String(driftedCss.stderr || '').includes('Bump styleVersion') && String(driftedCss.stderr || '').includes('HTML style.css?v='),
    'style.css hash drift tells the author to bump styleVersion and update HTML references + hash'
  );

  const restored = runChecker();
  assert(restored.status === 0, 'repo passes again after restoring HTML and style.css (exit ' + restored.status + ')');
  assert(fs.readFileSync(HTML_PATH).equals(originalHtml), HTML_REL + ' bytes restored');
  assert(fs.readFileSync(CSS_PATH).equals(originalCss), CSS_REL + ' bytes restored');
  console.log('PASS check-asset-versions style regression');
} catch (err) {
  restore();
  if (process.exitCode !== 1) {
    console.error('FAIL check-asset-versions style regression: ' + err.message);
    process.exit(1);
  }
  process.exit(1);
}
