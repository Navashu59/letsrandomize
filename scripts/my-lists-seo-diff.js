'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const PAGES = [
  'public/tools/list-randomizer/index.html',
  'public/tools/random-team-generator/index.html',
  'public/tools/spin-the-wheel/index.html'
];

function extractSeo(html) {
  const title = (html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '';
  const description = (html.match(/<meta\s+name="description"\s+content="([^"]*)"/i) || [])[1] || '';
  const canonical = (html.match(/<link\s+rel="canonical"\s+href="([^"]*)"/i) || [])[1] || '';
  const h1 = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => stripTags(m[1]));
  const h2 = [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) => stripTags(m[1]));
  const h3 = [...html.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi)].map((m) => stripTags(m[1]));
  const jsonLd = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map((m) => {
    return JSON.stringify(JSON.parse(m[1]));
  });
  return { title, description, canonical, h1, h2, h3, jsonLd };
}

function stripTags(s) {
  return String(s).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function readMain(file) {
  return execSync(`git show origin/main:${file}`, { cwd: ROOT, encoding: 'utf8' });
}

const report = [];
for (const file of PAGES) {
  const current = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const main = readMain(file);
  const a = extractSeo(main);
  const b = extractSeo(current);
  const checks = {
    title: a.title === b.title,
    description: a.description === b.description,
    canonical: a.canonical === b.canonical,
    h1: JSON.stringify(a.h1) === JSON.stringify(b.h1),
    h2: JSON.stringify(a.h2) === JSON.stringify(b.h2),
    h3: JSON.stringify(a.h3) === JSON.stringify(b.h3),
    jsonLd: JSON.stringify(a.jsonLd) === JSON.stringify(b.jsonLd)
  };
  report.push({ file, checks, ok: Object.values(checks).every(Boolean) });
  assert.equal(a.title, b.title, file + ' title changed');
  assert.equal(a.description, b.description, file + ' description changed');
  assert.equal(a.canonical, b.canonical, file + ' canonical changed');
  assert.deepEqual(a.h1, b.h1, file + ' H1 changed');
  assert.deepEqual(a.h2, b.h2, file + ' H2 changed');
  assert.deepEqual(a.h3, b.h3, file + ' H3 changed');
  assert.deepEqual(a.jsonLd, b.jsonLd, file + ' JSON-LD changed');
}

const outDir = path.join(ROOT, 'docs');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(
  path.join(outDir, 'MY_LISTS_SEO_DIFF_2026-12-10.json'),
  JSON.stringify({ comparedAgainst: 'origin/main', pages: report }, null, 2)
);

console.log('SEO diff vs origin/main: all Title/Description/Canonical/H1-H3/JSON-LD unchanged.');
