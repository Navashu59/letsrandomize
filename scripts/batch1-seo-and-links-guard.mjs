// scripts/batch1-seo-and-links-guard.mjs
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(REPO_ROOT, 'public');
const SITEMAP_PATH = path.join(PUBLIC_DIR, 'sitemap.xml');
const BASE = 'origin/main';

const TARGET_FILES = [
  'public/tools/list-randomizer/index.html',
  'public/tools/random-number-generator/index.html',
  'public/guides/types-of-randomness/index.html',
];

const WHITELIST = new Set([
  'public/guides/how-random-number-generators-work/index.html',
  'public/guides/probability-of-coin-flips/index.html',
  'public/guides/types-of-randomness/index.html',
  'public/tools/list-randomizer/index.html',
  'public/tools/random-number-generator/index.html',
  'scripts/baselines/list-randomizer-seo.json',
  'scripts/baselines/random-number-generator-seo.json',
  'scripts/rng-guide-unit-test.mjs',
  'scripts/coin-flip-probability-unit-test.mjs',
  'scripts/batch1-seo-and-links-guard.mjs',
  'scripts/list-randomizer-qa.mjs',
]);

const BLOCKED_PATTERNS = [
  /yes-or-no-generator/,
  /random-engine\.js/,
  /aim-trainer/,
  /\/pro-/,
  /\.github\/workflows/,
  /sitemap\.xml/,
];

const errors = [];

function git(args) {
  return execSync(`git ${args}`, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function fail(message) {
  errors.push(message);
}

function normalizeWhitespace(str) {
  return (str || '').replace(/\s+/g, ' ').trim();
}

function getMetaContent(html, name) {
  const re = /<meta([^>]*)>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1];
    const nameMatch = attrs.match(/name=["']([^"']+)["']/i);
    if (nameMatch && nameMatch[1].toLowerCase() === name.toLowerCase()) {
      const contentMatch = attrs.match(/content=["']([^"']*)["']/i);
      if (contentMatch) return contentMatch[1];
    }
  }
  return null;
}

function getCanonical(html) {
  const re = /<link([^>]*)>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1];
    const relMatch = attrs.match(/rel=["']([^"']+)["']/i);
    if (relMatch && relMatch[1].toLowerCase() === 'canonical') {
      const hrefMatch = attrs.match(/href=["']([^"']*)["']/i);
      if (hrefMatch) return hrefMatch[1];
    }
  }
  return null;
}

function extractTagInner(html, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'gi');
  const out = [];
  let m;
  while ((m = re.exec(html)) !== null) {
    out.push(normalizeWhitespace(m[1]));
  }
  return out;
}

function extractSeo(html) {
  return {
    title: normalizeWhitespace((html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1]),
    metaDescription: getMetaContent(html, 'description'),
    robots: getMetaContent(html, 'robots'),
    canonical: getCanonical(html),
    h1: normalizeWhitespace((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1]),
    h2s: extractTagInner(html, 'h2'),
    h3s: extractTagInner(html, 'h3'),
  };
}

function readBaseFile(file) {
  return git(`show ${BASE}:${file}`);
}

function readWorkingFile(file) {
  return fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
}

function internalLinks(html) {
  const links = new Set();
  const re = /<a[^>]*href=["'](\/[^"']*)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    let href = m[1];
    if (href.startsWith('//')) continue;
    href = href.split('#')[0].split('?')[0];
    if (href) links.add(href);
  }
  return [...links];
}

function resolvePublicHref(href) {
  if (href === '/') return path.join(PUBLIC_DIR, 'index.html');
  const rel = href.replace(/^\//, '');
  if (href.endsWith('/')) {
    return path.join(PUBLIC_DIR, rel, 'index.html');
  }
  return path.join(PUBLIC_DIR, rel);
}

function fileToUrlPath(file) {
  const rel = file.replace(/^public\//, '');
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) {
    return '/' + rel.slice(0, -'index.html'.length);
  }
  return '/' + rel;
}

function getSitemapPaths() {
  if (!fs.existsSync(SITEMAP_PATH)) {
    fail('sitemap.xml is missing');
    return new Set();
  }
  const xml = fs.readFileSync(SITEMAP_PATH, 'utf8');
  const re = /<loc>([^<]+)<\/loc>/gi;
  const paths = new Set();
  let m;
  while ((m = re.exec(xml)) !== null) {
    try {
      paths.add(new URL(m[1]).pathname);
    } catch {
      paths.add(m[1]);
    }
  }
  return paths;
}

// 1. Verify base ref exists
try {
  git(`rev-parse --verify ${BASE}`);
} catch {
  try {
    git('fetch origin main --depth=1');
    git(`rev-parse --verify ${BASE}`);
  } catch {
    fail(`Cannot resolve base ref ${BASE}`);
  }
}

// 2. Whitelist / blocked file checks
let diffFiles = [];
let statusFiles = [];
try {
  diffFiles = git(`diff --name-only ${BASE}`).split('\n').filter((f) => Boolean(f) && f !== 'node_modules');
  statusFiles = git('status --porcelain')
    .split('\n')
    .filter((f) => Boolean(f) && f !== 'node_modules')
    .map((line) => line.slice(3).trim()).filter((f) => f && f !== 'node_modules');
} catch {
  fail('Failed to run git diff/status');
}

const touched = new Set([...diffFiles, ...statusFiles]);
for (const p of touched) {
  if (WHITELIST.has(p)) continue;
  const blocked = BLOCKED_PATTERNS.some((re) => re.test(p));
  fail(blocked ? `Blocked file touched: ${p}` : `Non-whitelisted file touched: ${p}`);
}

// 3. Frozen SEO fields
for (const file of TARGET_FILES) {
  let baseHtml;
  let workHtml;
  try {
    baseHtml = readBaseFile(file);
    workHtml = readWorkingFile(file);
  } catch (e) {
    fail(`Could not read ${file}: ${e.message}`);
    continue;
  }

  const baseSeo = extractSeo(baseHtml);
  const workSeo = extractSeo(workHtml);

  if (baseSeo.title !== workSeo.title) fail(`[${file}] Title changed`);
  if (baseSeo.metaDescription !== workSeo.metaDescription) fail(`[${file}] Meta description changed`);
  if (baseSeo.robots !== workSeo.robots) fail(`[${file}] Robots meta changed`);
  if (baseSeo.canonical !== workSeo.canonical) fail(`[${file}] Canonical changed`);
  if (baseSeo.h1 !== workSeo.h1) fail(`[${file}] H1 changed`);
  if (JSON.stringify(baseSeo.h2s) !== JSON.stringify(workSeo.h2s)) fail(`[${file}] H2 structure changed`);
  if (JSON.stringify(baseSeo.h3s) !== JSON.stringify(workSeo.h3s)) fail(`[${file}] H3 structure changed`);
}

// 4. Internal links exist on disk
const checkedLinks = new Set();
for (const file of TARGET_FILES) {
  const html = readWorkingFile(file);
  for (const href of internalLinks(html)) {
    if (checkedLinks.has(href)) continue;
    checkedLinks.add(href);
    const target = resolvePublicHref(href);
    if (!fs.existsSync(target)) {
      fail(`Broken internal link in ${file}: ${href} -> ${target}`);
    } else if (!target.startsWith(PUBLIC_DIR)) {
      fail(`Internal link resolves outside public/: ${href}`);
    }
  }
}

// 5. Sitemap consistency
const sitemapPaths = getSitemapPaths();
const sitemapExpected = new Set();

for (const file of TARGET_FILES) {
  sitemapExpected.add(fileToUrlPath(file));
}

for (const href of checkedLinks) {
  if (href === '/') continue;
  sitemapExpected.add(href);
}

for (const expected of sitemapExpected) {
  if (!sitemapPaths.has(expected)) {
    fail(`sitemap.xml missing entry: ${expected}`);
  }
}

// Report
if (errors.length > 0) {
  console.error('Batch 1 SEO guard failed:');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log('Batch 1 SEO guard passed.');
process.exit(0);
