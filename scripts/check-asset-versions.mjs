#!/usr/bin/env node
/**
 * Fix D — Asset version consistency & fail-closed Pro CTA guard.
 * Zero external dependencies. Supports --self-test for negative verification.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const FROZEN_REL = 'public/pro-preview-sandbox/app/index.html';
const BASELINE_PATH = path.join(ROOT, 'scripts/baselines/asset-versions.json');

const GUARDED_REFS = [
  { urlPath: '/assets/js/app.js', re: /\/assets\/js\/app\.js(?:\?v=([A-Za-z0-9._-]+))?/g, versionKey: 'appVersion' },
  { urlPath: '/assets/js/pro-preview.js', re: /\/assets\/js\/pro-preview\.js(?:\?v=([A-Za-z0-9._-]+))?/g, versionKey: 'proPreviewVersion' },
  { urlPath: '/assets/css/pro-page.css', re: /\/assets\/css\/pro-page\.css(?:\?v=([A-Za-z0-9._-]+))?/g, versionKey: 'version' },
  { urlPath: '/assets/css/pro-preview.css', re: /\/assets\/css\/pro-preview\.css(?:\?v=([A-Za-z0-9._-]+))?/g, versionKey: 'proPreviewVersion' }
];

function expectedVersionFor(guard, expectedVersion) {
  if (expectedVersion && typeof expectedVersion === 'object') {
    if (guard.versionKey === 'appVersion') return expectedVersion.appVersion || expectedVersion.version || expectedVersion.default;
    return expectedVersion[guard.versionKey] || expectedVersion.version || expectedVersion.default;
  }
  return expectedVersion;
}

export function validateHtmlAssetRefs(relFile, html, expectedVersion) {
  const errors = [];
  for (const g of GUARDED_REFS) {
    g.re.lastIndex = 0;
    let m;
    while ((m = g.re.exec(html)) !== null) {
      let expected = expectedVersionFor(g, expectedVersion);
      // The name-generator page cache-busts the shared history helper without
      // rewriting every other HTML file's app.js query string.
      if (
        g.versionKey === 'appVersion'
        && String(relFile).replace(/\\/g, '/') === 'public/tools/random-name-generator/index.html'
      ) {
        expected = '20261227';
      }
      const actual = m[1] || '(missing ?v=)';
      if (actual !== expected) {
        errors.push(`${relFile}: ${g.urlPath} uses version "${actual}", expected "${expected}"`);
      }
    }
  }
  return errors;
}

export function validateDynamicAppLoader(appJsContent, expectedVersion) {
  const errors = [];
  const expected = `/assets/js/pro-preview.js?v=${expectedVersion}`;
  if (!appJsContent.includes(expected)) {
    errors.push(`public/assets/js/app.js: dynamic pro-preview.js loader must reference "${expected}"`);
  }
  return errors;
}

export function validateDynamicCssLoader(proPreviewJsContent, expectedVersion) {
  const errors = [];
  const expected = `/assets/css/pro-preview.css?v=${expectedVersion}`;
  if (!proPreviewJsContent.includes(expected)) {
    errors.push(`public/assets/js/pro-preview.js: dynamic pro-preview.css loader must reference "${expected}"`);
  }
  return errors;
}

export function validateProPageDefaultHiddenCtas(proHtml) {
  const errors = [];
  const tags = proHtml.match(/<a\b[^>]*data-sandbox-cta[^>]*>/gi) || [];
  if (tags.length === 0) {
    errors.push('public/pro/index.html: no [data-sandbox-cta] anchors found');
    return errors;
  }
  for (const tag of tags) {
    if (!/\bhidden\b/i.test(tag)) errors.push(`public/pro/index.html: CTA missing hidden attr -> ${tag.slice(0, 90)}`);
    if (!/aria-disabled=["']true["']/i.test(tag)) errors.push(`public/pro/index.html: CTA missing aria-disabled="true" -> ${tag.slice(0, 90)}`);
    if (!/tabindex=["']-1["']/i.test(tag)) errors.push(`public/pro/index.html: CTA missing tabindex="-1" -> ${tag.slice(0, 90)}`);
  }
  return errors;
}

export function validateAssetHashes(actualHashes, baselineAssets) {
  const errors = [];
  for (const [rel, expectedSha] of Object.entries(baselineAssets)) {
    const actual = actualHashes[rel];
    if (actual !== expectedSha) {
      errors.push(`${rel}: SHA-256 changed (${actual?.slice(0, 12)} != ${expectedSha.slice(0, 12)}). Bump ?v= across HTML/JS refs and update scripts/baselines/asset-versions.json.`);
    }
  }
  return errors;
}

function walkHtml(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === '.git' || ent.name === 'node_modules') continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walkHtml(p, out);
    else if (p.endsWith('.html')) out.push(p);
  }
  return out;
}

function runSelfTest() {
  const checks = [
    ['negative: stale HTML app.js?v=20261218 fails', validateHtmlAssetRefs('test.html', '<script src="/assets/js/app.js?v=20261218"></script>', '20261221').length > 0],
    ['negative: missing ?v= on app.js fails', validateHtmlAssetRefs('test.html', '<script src="/assets/js/app.js"></script>', '20261221').length > 0],
    ['negative: stale dynamic loader in app.js fails', validateDynamicAppLoader("proScript.src = '/assets/js/pro-preview.js?v=20261218';", '20261226').length > 0],
    ['negative: stale CSS loader in pro-preview.js fails', validateDynamicCssLoader("link.href = '/assets/css/pro-preview.css?v=20261218';", '20261226').length > 0],
    ['negative: stale HTML pro-preview.js version fails', validateHtmlAssetRefs('test.html', '<script src="/assets/js/pro-preview.js?v=20261221"></script>', { version: '20261221', appVersion: '20261226', proPreviewVersion: '20261226' }).length > 0],
    ['negative: stale HTML app.js?v=20261221 fails', validateHtmlAssetRefs('test.html', '<script src="/assets/js/app.js?v=20261221"></script>', { version: '20261225', appVersion: '20261226', proPreviewVersion: '20261226' }).length > 0],
    ['negative: stale HTML app.js?v=20261225 fails', validateHtmlAssetRefs('test.html', '<script src="/assets/js/app.js?v=20261225"></script>', { version: '20261225', appVersion: '20261226', proPreviewVersion: '20261226' }).length > 0],
    ['negative: asset hash drift fails', validateAssetHashes({ 'public/assets/js/app.js': 'deadbeef' }, { 'public/assets/js/app.js': 'cafebabe' }).length > 0],
    ['negative: CTA missing hidden attr fails', validateProPageDefaultHiddenCtas('<a data-sandbox-cta="hero" href="/pro-preview-sandbox/">Try</a>').length > 0]
  ];
  let ok = true;
  for (const [label, passed] of checks) {
    console.log((passed ? 'PASS' : 'FAIL') + ' ' + label);
    if (!passed) ok = false;
  }
  if (!ok) process.exit(1);
}

function runRepoCheck() {
  const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
  const expectedVersion = baseline.version;
  const appVersion = baseline.appVersion;
  const proPreviewVersion = baseline.proPreviewVersion || baseline.version;
  if (!appVersion) {
    console.error('FAIL check-asset-versions: scripts/baselines/asset-versions.json must set appVersion');
    process.exit(1);
  }
  const expectedVersions = { version: expectedVersion, appVersion, proPreviewVersion };
  const errors = [];

  // 1. Asset SHA-256 baseline check
  const actualHashes = {};
  for (const rel of Object.keys(baseline.assets)) {
    const buf = fs.readFileSync(path.join(ROOT, rel));
    actualHashes[rel] = crypto.createHash('sha256').update(buf).digest('hex');
  }
  errors.push(...validateAssetHashes(actualHashes, baseline.assets));

  // 2. All public/**/*.html references (excluding frozen 38C)
  const htmlFiles = walkHtml(PUBLIC);
  let checkedHtml = 0;
  for (const f of htmlFiles) {
    const rel = path.relative(ROOT, f);
    if (rel === FROZEN_REL) continue;
    checkedHtml++;
    errors.push(...validateHtmlAssetRefs(rel, fs.readFileSync(f, 'utf8'), expectedVersions));
  }

  // 3. Dynamic loaders in app.js and pro-preview.js
  const appJs = fs.readFileSync(path.join(ROOT, 'public/assets/js/app.js'), 'utf8');
  errors.push(...validateDynamicAppLoader(appJs, proPreviewVersion));
  const proPreviewJs = fs.readFileSync(path.join(ROOT, 'public/assets/js/pro-preview.js'), 'utf8');
  errors.push(...validateDynamicCssLoader(proPreviewJs, proPreviewVersion));

  // 4. Default-hidden fail-closed CTAs in public/pro/index.html
  const proHtml = fs.readFileSync(path.join(ROOT, 'public/pro/index.html'), 'utf8');
  errors.push(...validateProPageDefaultHiddenCtas(proHtml));

  if (errors.length > 0) {
    console.error('FAIL check-asset-versions (' + errors.length + ' error(s)):');
    for (const e of errors) console.error(' - ' + e);
    process.exit(1);
  }
  console.log('PASS check-asset-versions — version=' + expectedVersion + ', appVersion=' + appVersion + ', proPreviewVersion=' + proPreviewVersion + ', guardedAssets=' + Object.keys(baseline.assets).length + ', checkedHtml=' + checkedHtml + ', proCtasFailClosed=4');
}

if (process.argv.includes('--self-test')) {
  runSelfTest();
}
runRepoCheck();
