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
const SANDBOX_PREFIX = 'public/pro-preview-sandbox/';
const STYLE_CSS_REL = 'public/assets/css/style.css';
const BASELINE_PATH = path.join(ROOT, 'scripts/baselines/asset-versions.json');
const STYLE_CSS_REF_RE = /\/assets\/css\/style\.css(?:\?v=([A-Za-z0-9._-]+))?/g;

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

const STALE_PRO_COPY = [
  'Coming soon',
  'Planned $7.35',
  'Planned price',
  'No Stripe',
  'Cloud sync is coming soon'
];

export function validateProPagesStub(proHtml) {
  const errors = [];
  if (!/<meta\s+name=["']robots["']\s+content=["']noindex,\s*nofollow["']/i.test(proHtml)) {
    errors.push('public/pro/index.html: stub must set robots noindex, nofollow');
  }
  if (!/<link\s+rel=["']canonical["']\s+href=["']https:\/\/letsrandomize\.org\/pro\/["']/i.test(proHtml)) {
    errors.push('public/pro/index.html: stub must canonicalize to https://letsrandomize.org/pro/');
  }
  if (!/host\s*===\s*['"]letsrandomize\.pages\.dev['"]/.test(proHtml) || !/\.pages\.dev/.test(proHtml)) {
    errors.push('public/pro/index.html: stub must redirect only on *.pages.dev hosts');
  }
  if (!/location\.replace\(\s*['"]https:\/\/letsrandomize\.org\/pro\//.test(proHtml)) {
    errors.push('public/pro/index.html: stub must send Pages hosts to https://letsrandomize.org/pro/');
  }
  if (/location\.(replace|assign|href)\s*=/.test(proHtml) && !/pages\.dev/.test(proHtml)) {
    errors.push('public/pro/index.html: stub must not redirect without a Pages host check');
  }
  if (/data-sandbox-cta|data-lr-pro-page/.test(proHtml)) {
    errors.push('public/pro/index.html: Pages stub must not keep a second Pro sales/preview page');
  }
  for (const phrase of STALE_PRO_COPY) {
    if (proHtml.includes(phrase)) errors.push(`public/pro/index.html: stale copy remains: ${phrase}`);
  }
  return errors;
}

export function validateHomepageProResidue(homeHtml) {
  const errors = [];
  if (/id=["']lr-pro-home["']/.test(homeHtml)) {
    errors.push('public/index.html: obsolete #lr-pro-home block must be removed');
  }
  for (const phrase of STALE_PRO_COPY) {
    if (homeHtml.includes(phrase)) errors.push(`public/index.html: stale copy remains: ${phrase}`);
  }
  return errors;
}

export function validateProHeadersSeoGuard(headersText) {
  const errors = [];
  const blocks = headersText.split(/\n(?=\S)/);
  for (const block of blocks) {
    const pathLine = (block.split('\n')[0] || '').trim();
    if (!pathLine || pathLine.startsWith('#')) continue;
    if (pathLine === '/*' || pathLine.startsWith('/pro-preview-sandbox')) continue;
    if (/^\/pro(\/|\*|$)/.test(pathLine) && /noindex/i.test(block)) {
      errors.push(`public/_headers: ${pathLine} must not apply noindex to /pro/`);
    }
  }
  if (/^\/\*\s*$/m.test(headersText) && /X-Robots-Tag:\s*noindex/i.test(headersText.split('/assets/')[0] || '')) {
    errors.push('public/_headers: global /* rule must not set X-Robots-Tag noindex');
  }
  return errors;
}

export function validateAssetHashes(actualHashes, baselineAssets) {
  const errors = [];
  for (const [rel, expectedSha] of Object.entries(baselineAssets)) {
    const actual = actualHashes[rel];
    if (actual !== expectedSha) {
      if (rel === STYLE_CSS_REL) {
        errors.push(`${rel}: SHA-256 changed (${actual?.slice(0, 12)} != ${expectedSha.slice(0, 12)}). Bump styleVersion, update HTML style.css?v= references, and record the new hash in scripts/baselines/asset-versions.json.`);
      } else {
        errors.push(`${rel}: SHA-256 changed (${actual?.slice(0, 12)} != ${expectedSha.slice(0, 12)}). Bump ?v= across HTML/JS refs and update scripts/baselines/asset-versions.json.`);
      }
    }
  }
  return errors;
}

export function validateHtmlStyleCssRefs(relFile, html, styleVersion) {
  const errors = [];
  const normalized = String(relFile).replace(/\\/g, '/');
  if (normalized === 'public/pro-preview-sandbox' || normalized.startsWith(SANDBOX_PREFIX)) {
    return errors;
  }
  STYLE_CSS_REF_RE.lastIndex = 0;
  let match;
  while ((match = STYLE_CSS_REF_RE.exec(html)) !== null) {
    const actual = match[1] || '(missing ?v=)';
    if (actual !== styleVersion) {
      errors.push(`${normalized}: /assets/css/style.css uses version "${actual}", expected "${styleVersion}"`);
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
    ['negative: stale HTML style.css?v=20261227r fails', validateHtmlStyleCssRefs('public/index.html', '<link rel="stylesheet" href="/assets/css/style.css?v=20261227r">', '20261229a').length > 0],
    ['negative: missing ?v= on style.css fails', validateHtmlStyleCssRefs('public/index.html', '<link rel="stylesheet" href="/assets/css/style.css">', '20261229a').length > 0],
    ['positive: matching style.css?v=20261229a passes', validateHtmlStyleCssRefs('public/index.html', '<link rel="stylesheet" href="/assets/css/style.css?v=20261229a">', '20261229a').length === 0],
    ['positive: page without style.css link is ignored', validateHtmlStyleCssRefs('public/pro/index.html', '<p>LetsRandomize Pro</p>', '20261229a').length === 0],
    ['positive: sandbox HTML is excluded from style.css version checks', validateHtmlStyleCssRefs('public/pro-preview-sandbox/index.html', '<link rel="stylesheet" href="/assets/css/style.css?v=20261227r">', '20261229a').length === 0],
    ['negative: style.css hash drift fails with styleVersion guidance', validateAssetHashes({ [STYLE_CSS_REL]: 'deadbeef' }, { [STYLE_CSS_REL]: 'cafebabe' }).some((msg) => msg.includes('Bump styleVersion') && msg.includes('HTML style.css?v='))],
    ['negative: indexable Pro stub fails', validateProPagesStub('<meta name="robots" content="index, follow"><link rel="canonical" href="https://letsrandomize.org/pro/">').length > 0],
    ['negative: homepage Coming soon residue fails', validateHomepageProResidue('<section id="lr-pro-home">Coming soon</section>').length > 0],
    ['negative: /pro noindex header fails', validateProHeadersSeoGuard('/pro/*\n  X-Robots-Tag: noindex\n').length > 0]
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
  const styleVersion = baseline.styleVersion;
  if (!appVersion) {
    console.error('FAIL check-asset-versions: scripts/baselines/asset-versions.json must set appVersion');
    process.exit(1);
  }
  if (!styleVersion) {
    console.error('FAIL check-asset-versions: scripts/baselines/asset-versions.json must set styleVersion');
    process.exit(1);
  }
  if (!baseline.assets || !baseline.assets[STYLE_CSS_REL]) {
    console.error('FAIL check-asset-versions: scripts/baselines/asset-versions.json must record the public/assets/css/style.css SHA-256 hash');
    process.exit(1);
  }
  const expectedVersions = { version: expectedVersion, appVersion, proPreviewVersion, styleVersion };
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
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    if (rel === FROZEN_REL) continue;
    checkedHtml++;
    const html = fs.readFileSync(f, 'utf8');
    errors.push(...validateHtmlAssetRefs(rel, html, expectedVersions));
    errors.push(...validateHtmlStyleCssRefs(rel, html, styleVersion));
  }

  // 3. Dynamic loaders in app.js and pro-preview.js
  const appJs = fs.readFileSync(path.join(ROOT, 'public/assets/js/app.js'), 'utf8');
  errors.push(...validateDynamicAppLoader(appJs, proPreviewVersion));
  const proPreviewJs = fs.readFileSync(path.join(ROOT, 'public/assets/js/pro-preview.js'), 'utf8');
  errors.push(...validateDynamicCssLoader(proPreviewJs, proPreviewVersion));

  // 4. Pages /pro/ is a noindex stub; homepage residue is gone; _headers must not noindex formal /pro/.
  const proHtml = fs.readFileSync(path.join(ROOT, 'public/pro/index.html'), 'utf8');
  errors.push(...validateProPagesStub(proHtml));
  const homeHtml = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  errors.push(...validateHomepageProResidue(homeHtml));
  const headersText = fs.readFileSync(path.join(ROOT, 'public/_headers'), 'utf8');
  errors.push(...validateProHeadersSeoGuard(headersText));

  if (errors.length > 0) {
    console.error('FAIL check-asset-versions (' + errors.length + ' error(s)):');
    for (const e of errors) console.error(' - ' + e);
    process.exit(1);
  }
  console.log('PASS check-asset-versions — version=' + expectedVersion + ', appVersion=' + appVersion + ', proPreviewVersion=' + proPreviewVersion + ', styleVersion=' + styleVersion + ', guardedAssets=' + Object.keys(baseline.assets).length + ', checkedHtml=' + checkedHtml + ', proPagesStub=1');
}

if (process.argv.includes('--self-test')) {
  runSelfTest();
}
runRepoCheck();
