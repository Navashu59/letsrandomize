#!/usr/bin/env node
/**
 * Prove that HTML changes versus a base ref are limited to authorized
 * static-asset ?v= query parameters.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const FROZEN_REL = 'public/pro-preview-sandbox/app/index.html';

const AUTHORIZED_ASSETS = [
  '/assets/js/app.js',
  '/assets/js/pro-preview.js',
  '/assets/css/pro-page.css',
  '/assets/css/pro-preview.css',
  '/assets/css/style.css',
  '/assets/js/prompt-generators.js'
];
const BASELINE_PATH = path.join(ROOT, 'scripts/baselines/asset-versions.json');
const TARGET_STYLE_VERSION = '20261227r';
const TARGET_PROMPT_VERSION = '20261227s';

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
}

function resolveBase() {
  if (process.env.HTML_DIFF_BASE) return process.env.HTML_DIFF_BASE;
  if (process.env.GITHUB_BASE_REF) return 'origin/' + process.env.GITHUB_BASE_REF;
  return 'origin/main';
}

function stripAuthorizedVersions(html) {
  let out = html;
  for (const asset of AUTHORIZED_ASSETS) {
    const escaped = asset.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escaped + '\\?v=[A-Za-z0-9._-]+', 'g'), asset + '?v=__AUTHORIZED__');
  }
  return out;
}

function walkHtml(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === '.git' || ent.name === 'node_modules') continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walkHtml(p, out);
    else if (p.endsWith('.html')) out.push(path.relative(ROOT, p).split(path.sep).join('/'));
  }
  return out;
}

function collectVersionMismatches(rel, html, expectedByAsset) {
  const errors = [];
  for (const [asset, expected] of Object.entries(expectedByAsset)) {
    const escaped = asset.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(escaped + '(?:\\?v=([A-Za-z0-9._-]+))?', 'g');
    let match;
    while ((match = re.exec(html)) !== null) {
      const actual = match[1] || '(missing ?v=)';
      if (actual !== expected) {
        errors.push(rel + ': ' + asset + ' uses version "' + actual + '", expected "' + expected + '"');
      }
    }
  }
  return errors;
}

function categorize(rel, before, after) {
  const cats = [];
  const checks = [
    ['unified', /\/assets\/(?:js\/(?:app|pro-preview)\.js|css\/(?:pro-page|pro-preview)\.css)\?v=[A-Za-z0-9._-]+/g],
    ['style.css', /\/assets\/css\/style\.css\?v=[A-Za-z0-9._-]+/g],
    ['prompt-generators.js', /\/assets\/js\/prompt-generators\.js\?v=[A-Za-z0-9._-]+/g]
  ];
  for (const [name, re] of checks) {
    const b = before.match(re) || [];
    const a = after.match(re) || [];
    if (b.join('\n') !== a.join('\n')) cats.push(name);
  }
  return cats;
}

const base = resolveBase();
try {
  git(['rev-parse', '--verify', base]);
} catch {
  console.error('FAIL html-asset-version-diff: base ref not found: ' + base);
  process.exit(1);
}

const baseSha = git(['rev-parse', base]).trim();
const headSha = git(['rev-parse', 'HEAD']).trim();
const diskHtml = new Set(walkHtml(path.join(ROOT, 'public')));
const baseHtml = new Set(
  git(['ls-tree', '-r', '--name-only', base, '--', 'public'])
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => s.endsWith('.html'))
);

const allHtml = [...new Set([...diskHtml, ...baseHtml])].sort();
const errors = [];
const changed = [];
const counts = {
  htmlCompared: allHtml.length,
  htmlChanged: 0,
  htmlUnchanged: 0,
  unifiedOnly: 0,
  styleOnly: 0,
  promptGeneratorsOnly: 0,
  mixedAuthorized: 0,
  frozenUnchanged: 0
};

for (const rel of allHtml) {
  const onDisk = diskHtml.has(rel);
  const onBase = baseHtml.has(rel);
  if (!onDisk || !onBase) {
    errors.push(rel + ': HTML file added or removed versus ' + base);
    continue;
  }
  const before = git(['show', base + ':' + rel]);
  const after = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  if (before === after) {
    counts.htmlUnchanged++;
    if (rel === FROZEN_REL) counts.frozenUnchanged++;
    continue;
  }
  counts.htmlChanged++;
  const strippedBefore = stripAuthorizedVersions(before);
  const strippedAfter = stripAuthorizedVersions(after);
  if (strippedBefore !== strippedAfter) {
    errors.push(rel + ': unauthorized HTML diff after stripping authorized ?v= parameters');
    continue;
  }
  if (rel === FROZEN_REL) {
    errors.push(rel + ': 38C frozen HTML must remain byte-identical to ' + base);
    continue;
  }
  const cats = categorize(rel, before, after);
  changed.push({ rel, cats });
  if (cats.length === 1 && cats[0] === 'unified') counts.unifiedOnly++;
  else if (cats.length === 1 && cats[0] === 'style.css') counts.styleOnly++;
  else if (cats.length === 1 && cats[0] === 'prompt-generators.js') counts.promptGeneratorsOnly++;
  else counts.mixedAuthorized++;
}

if (counts.frozenUnchanged !== 1 && !errors.some((e) => e.startsWith(FROZEN_REL))) {
  const frozenNow = fs.readFileSync(path.join(ROOT, FROZEN_REL), 'utf8');
  const frozenBase = git(['show', base + ':' + FROZEN_REL]);
  if (frozenNow === frozenBase) counts.frozenUnchanged = 1;
}

console.log('html-asset-version-diff');
console.log('base=' + base + ' (' + baseSha + ')');
console.log('head=' + headSha);
console.log('htmlCompared=' + counts.htmlCompared);
console.log('htmlChanged=' + counts.htmlChanged);
console.log('htmlUnchanged=' + counts.htmlUnchanged);
console.log('changedUnifiedOnly=' + counts.unifiedOnly);
console.log('changedStyleOnly=' + counts.styleOnly);
console.log('changedPromptGeneratorsOnly=' + counts.promptGeneratorsOnly);
console.log('changedMixedAuthorized=' + counts.mixedAuthorized);
console.log('frozen38cUnchanged=' + counts.frozenUnchanged);
console.log('unauthorizedHtmlDiffs=' + errors.length);
for (const item of changed) {
  console.log('CHANGED ' + item.rel + ' [' + item.cats.join(', ') + ']');
}

const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
const expectedByAsset = {
  '/assets/js/app.js': baseline.appVersion || baseline.version,
  '/assets/js/pro-preview.js': baseline.proPreviewVersion || baseline.version,
  '/assets/css/pro-page.css': baseline.version,
  '/assets/css/pro-preview.css': baseline.proPreviewVersion || baseline.version,
  '/assets/css/style.css': TARGET_STYLE_VERSION,
  '/assets/js/prompt-generators.js': TARGET_PROMPT_VERSION
};
let versionCheckedHtml = 0;
let versionRefsChecked = 0;
const versionErrors = [];
for (const rel of [...diskHtml].sort()) {
  if (rel === FROZEN_REL) continue;
  versionCheckedHtml++;
  const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  for (const asset of Object.keys(expectedByAsset)) {
    const escaped = asset.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    versionRefsChecked += (html.match(new RegExp(escaped + '(?:\\?v=[A-Za-z0-9._-]+)?', 'g')) || []).length;
  }
  versionErrors.push(...collectVersionMismatches(rel, html, expectedByAsset));
}
errors.push(...versionErrors);

console.log('targetUnifiedVersion=' + baseline.version);
console.log('targetStyleVersion=' + TARGET_STYLE_VERSION);
console.log('targetPromptGeneratorsVersion=' + TARGET_PROMPT_VERSION);
console.log('versionCheckedHtml=' + versionCheckedHtml);
console.log('versionRefsChecked=' + versionRefsChecked);
console.log('staleOrMissingVersionRefs=' + versionErrors.length);

if (errors.length) {
  console.error('FAIL html-asset-version-diff (' + errors.length + ' error(s)):');
  for (const e of errors) console.error(' - ' + e);
  process.exit(1);
}

console.log('PASS html-asset-version-diff — 0 unauthorized HTML diffs versus ' + base + ', 0 stale target-version refs');
