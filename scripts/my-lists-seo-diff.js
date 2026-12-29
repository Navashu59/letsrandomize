'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
// Spin the Wheel title, canonical, H1, and H2 stay frozen against main.
// Description, H3, and JSON-LD match scripts/baselines/spin-the-wheel-seo.json
// after the approved factual Share/date/color-claim corrections.
// List Randomizer is frozen against the approved snapshot in
// scripts/baselines/list-randomizer-seo.json (title, description, canonical,
// H1–H3, JSON-LD, and key internal links). Do not regenerate that file to
// hide a copy change.
// Yes or No Generator is frozen the same way against
// scripts/baselines/yes-or-no-generator-seo.json.
// Random Number Generator is frozen the same way against
// scripts/baselines/random-number-generator-seo.json.
// Random Password Generator is frozen the same way against
// scripts/baselines/random-password-generator-seo.json.
// Random Team Generator is frozen the same way against
// scripts/baselines/random-team-generator-seo.json.
const PAGES = [
  'public/tools/spin-the-wheel/index.html'
];
const LIST_PAGE = 'public/tools/list-randomizer/index.html';
const LIST_BASELINE = path.join(ROOT, 'scripts/baselines/list-randomizer-seo.json');
const YES_PAGE = 'public/tools/yes-or-no-generator/index.html';
const YES_BASELINE = path.join(ROOT, 'scripts/baselines/yes-or-no-generator-seo.json');
const RNG_PAGE = 'public/tools/random-number-generator/index.html';
const RNG_BASELINE = path.join(ROOT, 'scripts/baselines/random-number-generator-seo.json');
const PWD_PAGE = 'public/tools/random-password-generator/index.html';
const PWD_BASELINE = path.join(ROOT, 'scripts/baselines/random-password-generator-seo.json');
const TEAM_PAGE = 'public/tools/random-team-generator/index.html';
const TEAM_BASELINE = path.join(ROOT, 'scripts/baselines/random-team-generator-seo.json');
const WHEEL_BASELINE = path.join(ROOT, 'scripts/baselines/spin-the-wheel-seo.json');

const APPROVED_WHEEL_SAVE_FAQ =
  "Yes. Click Save list above the entries to keep this wheel's options in this browser on this device, and reopen them later from My lists. Saved lists stay in your browser only — they are not uploaded and do not sync to other devices. To keep a copy, open Manage lists & backup and download a .json backup. Clearing your browser's site data deletes saved lists unless you exported them first.";

function extractSeo(html) {
  const title = (html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '';
  const description = (html.match(/<meta\s+name="description"\s+content="([^"]*)"/i) || [])[1] || '';
  const canonical = (html.match(/<link\s+rel="canonical"\s+href="([^"]*)"/i) || [])[1] || '';
  const h1 = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => stripTags(m[1]));
  const h2 = [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) => stripTags(m[1]));
  const h3 = [...html.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi)].map((m) => stripTags(m[1]));
  const jsonLd = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map((m) => {
    return JSON.parse(m[1]);
  });
  return { title, description, canonical, h1, h2, h3, jsonLd };
}

function stripTags(s) {
  return String(s).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function extractMainLinks(html) {
  const main = (html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i) || [])[1] || '';
  const hrefs = [...main.matchAll(/<a\b[^>]*\bhref="([^"]+)"/gi)].map((m) => m[1]);
  const internal = hrefs
    .filter((href) => href.startsWith('/') && !href.startsWith('//'))
    .map((href) => href.split('#')[0].split('?')[0]);
  return [...new Set(internal)].sort();
}

function extractListSeo(html) {
  const seo = extractSeo(html);
  return {
    title: seo.title,
    description: seo.description,
    canonical: seo.canonical,
    h1: seo.h1,
    h2: seo.h2,
    h3: seo.h3,
    jsonLd: seo.jsonLd,
    keyInternalLinks: extractMainLinks(html)
  };
}

if (process.argv.includes('--write-list-randomizer-baseline')) {
  const html = fs.readFileSync(path.join(ROOT, LIST_PAGE), 'utf8');
  fs.mkdirSync(path.dirname(LIST_BASELINE), { recursive: true });
  fs.writeFileSync(LIST_BASELINE, JSON.stringify(extractListSeo(html), null, 2) + '\n');
  console.log('Wrote ' + path.relative(ROOT, LIST_BASELINE));
  process.exit(0);
}

if (process.argv.includes('--write-yes-or-no-baseline')) {
  const html = fs.readFileSync(path.join(ROOT, YES_PAGE), 'utf8');
  fs.mkdirSync(path.dirname(YES_BASELINE), { recursive: true });
  fs.writeFileSync(YES_BASELINE, JSON.stringify(extractListSeo(html), null, 2) + '\n');
  console.log('Wrote ' + path.relative(ROOT, YES_BASELINE));
  process.exit(0);
}

if (process.argv.includes('--write-random-number-baseline')) {
  const html = fs.readFileSync(path.join(ROOT, RNG_PAGE), 'utf8');
  fs.mkdirSync(path.dirname(RNG_BASELINE), { recursive: true });
  fs.writeFileSync(RNG_BASELINE, JSON.stringify(extractListSeo(html), null, 2) + '\n');
  console.log('Wrote ' + path.relative(ROOT, RNG_BASELINE));
  process.exit(0);
}

if (process.argv.includes('--write-random-password-baseline')) {
  const html = fs.readFileSync(path.join(ROOT, PWD_PAGE), 'utf8');
  fs.mkdirSync(path.dirname(PWD_BASELINE), { recursive: true });
  fs.writeFileSync(PWD_BASELINE, JSON.stringify(extractListSeo(html), null, 2) + '\n');
  console.log('Wrote ' + path.relative(ROOT, PWD_BASELINE));
  process.exit(0);
}

if (process.argv.includes('--write-random-team-baseline')) {
  const html = fs.readFileSync(path.join(ROOT, TEAM_PAGE), 'utf8');
  fs.mkdirSync(path.dirname(TEAM_BASELINE), { recursive: true });
  fs.writeFileSync(TEAM_BASELINE, JSON.stringify(extractListSeo(html), null, 2) + '\n');
  console.log('Wrote ' + path.relative(ROOT, TEAM_BASELINE));
  process.exit(0);
}

function refExists(ref) {
  try {
    execSync('git rev-parse --verify ' + ref, { cwd: ROOT, stdio: 'ignore' });
    return true;
  } catch (e) {
    return false;
  }
}

function resolveBaseRef() {
  const preferred = process.env.MY_LISTS_SEO_BASE
    || (process.env.GITHUB_BASE_REF ? 'origin/' + process.env.GITHUB_BASE_REF : null);
  const candidates = [
    preferred,
    'origin/main',
    'main',
    process.env.GITHUB_BASE_REF || null
  ].filter(Boolean);

  for (const ref of candidates) {
    if (refExists(ref)) return ref;
  }

  try {
    execSync('git fetch --no-tags --depth=1 origin main:refs/remotes/origin/main', {
      cwd: ROOT,
      stdio: 'ignore'
    });
    if (refExists('origin/main')) return 'origin/main';
  } catch (e) {}

  throw new Error('Cannot resolve main/base ref for SEO diff (tried: ' + candidates.join(', ') + ')');
}

function normalizeWheelSaveFaq(blocks) {
  return blocks.map((blockList) => {
    return blockList.map((block) => {
      if (!block || block['@type'] !== 'FAQPage' || !Array.isArray(block.mainEntity)) return block;
      const copy = JSON.parse(JSON.stringify(block));
      copy.mainEntity = copy.mainEntity.map((entity) => {
        if (entity && entity.name === 'Can I save my wheel for later use?' && entity.acceptedAnswer) {
          return Object.assign({}, entity, {
            acceptedAnswer: Object.assign({}, entity.acceptedAnswer, {
              text: '__APPROVED_WHEEL_SAVE_FAQ__'
            })
          });
        }
        return entity;
      });
      return copy;
    });
  });
}

function findWheelSaveFaq(blocks) {
  for (const blockList of blocks) {
    for (const block of blockList) {
      if (!block || block['@type'] !== 'FAQPage') continue;
      for (const entity of block.mainEntity || []) {
        if (entity && entity.name === 'Can I save my wheel for later use?') {
          return entity.acceptedAnswer && entity.acceptedAnswer.text;
        }
      }
    }
  }
  return null;
}

function extractVisibleWheelSaveFaq(html) {
  const m = html.match(
    /<button class="faq-question">Can I save my wheel for later use\?[\s\S]*?<div class="faq-answer-inner">([\s\S]*?)<\/div>/
  );
  return m ? m[1] : null;
}

const baseRef = resolveBaseRef();

function readBase(file) {
  return execSync('git show ' + baseRef + ':' + file, { cwd: ROOT, encoding: 'utf8' });
}

const report = [];
const approvedDiff = [];
for (const file of PAGES) {
  const current = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const baseline = readBase(file);
  const a = extractSeo(baseline);
  const b = extractSeo(current);
  const checks = {
    title: a.title === b.title,
    description: a.description === b.description,
    canonical: a.canonical === b.canonical,
    h1: JSON.stringify(a.h1) === JSON.stringify(b.h1),
    h2: JSON.stringify(a.h2) === JSON.stringify(b.h2),
    h3: JSON.stringify(a.h3) === JSON.stringify(b.h3),
    jsonLd: false
  };

  assert.equal(a.title, b.title, file + ' title changed');
  assert.equal(a.canonical, b.canonical, file + ' canonical changed');
  assert.equal(JSON.stringify(a.h1), JSON.stringify(b.h1), file + ' H1 changed');
  assert.equal(JSON.stringify(a.h2), JSON.stringify(b.h2), file + ' H2 changed');

  if (file === 'public/tools/spin-the-wheel/index.html') {
    assert.ok(fs.existsSync(WHEEL_BASELINE), 'missing spin-the-wheel SEO baseline ' + WHEEL_BASELINE);
    const wheelBaseline = JSON.parse(fs.readFileSync(WHEEL_BASELINE, 'utf8'));
    const baselineJsonLd = (wheelBaseline.jsonLd || []).map((block) => JSON.parse(block));
    assert.equal(b.description, wheelBaseline.description, file + ' description drifted from the approved baseline');
    checks.description = b.description === wheelBaseline.description;
    // Strip the approved Decision Tools related-card H3 from both sides so the
    // freeze still holds after that heading lands on main.
    const withoutDecisionToolsH3 = (headings) => headings.filter((heading) => heading !== 'Decision Tools');
    const normalizeNameCardH3 = (headings) => headings.map((heading) => (
      heading === 'Random Name Picker' || heading === 'Random Name Generator' ? 'Random Name Card' : heading
    ));
    const hubHeadings = b.h3.filter((heading) => heading === 'Decision Tools');
    const remainingH3 = normalizeNameCardH3(withoutDecisionToolsH3(b.h3));
    const remainingBaseH3 = normalizeNameCardH3(withoutDecisionToolsH3(a.h3));
    assert.equal(hubHeadings.length, 1, file + ' must keep exactly one Decision Tools related heading');
    assert.equal(b.h3.filter((heading) => heading === 'Random Name Generator').length, 1, file + ' must label the related name card Random Name Generator');
    assert.equal(JSON.stringify(remainingH3), JSON.stringify(remainingBaseH3), file + ' H3 changed beyond the Decision Tools related card');
    checks.h3 = hubHeadings.length === 1 && JSON.stringify(remainingH3) === JSON.stringify(remainingBaseH3);
    const visible = extractVisibleWheelSaveFaq(current);
    assert.equal(visible, APPROVED_WHEEL_SAVE_FAQ, 'visible wheel save FAQ must match approved text');
    const currentFaq = findWheelSaveFaq(b.jsonLd);
    assert.equal(currentFaq, APPROVED_WHEEL_SAVE_FAQ, 'JSON-LD wheel save FAQ must match approved text');
    assert.equal(
      JSON.stringify(b.jsonLd),
      JSON.stringify(baselineJsonLd),
      file + ' JSON-LD drifted from the approved baseline'
    );
    checks.jsonLd = true;
    checks.jsonLdOnlyApprovedFaqDelta = true;
    approvedDiff.push({
      file: file,
      field: 'FAQPage / Can I save my wheel for later use?',
      before: findWheelSaveFaq(a.jsonLd),
      after: currentFaq
    });
  } else {
    assert.equal(a.description, b.description, file + ' description changed');
    assert.equal(JSON.stringify(a.h3), JSON.stringify(b.h3), file + ' H3 changed');
    assert.equal(JSON.stringify(a.jsonLd), JSON.stringify(b.jsonLd), file + ' JSON-LD changed');
    checks.jsonLd = true;
  }

  report.push({ file, checks, ok: Object.values(checks).every(Boolean) });
}

const listHtml = fs.readFileSync(path.join(ROOT, LIST_PAGE), 'utf8');
const listCurrent = extractListSeo(listHtml);
assert.ok(fs.existsSync(LIST_BASELINE), 'missing list-randomizer SEO baseline ' + LIST_BASELINE);
const listBaseline = JSON.parse(fs.readFileSync(LIST_BASELINE, 'utf8'));
assert.equal(listCurrent.title, listBaseline.title, LIST_PAGE + ' title drifted from the approved baseline');
assert.equal(listCurrent.description, listBaseline.description, LIST_PAGE + ' description drifted from the approved baseline');
assert.equal(listCurrent.canonical, listBaseline.canonical, LIST_PAGE + ' canonical drifted from the approved baseline');
assert.equal(JSON.stringify(listCurrent.h1), JSON.stringify(listBaseline.h1), LIST_PAGE + ' H1 drifted from the approved baseline');
assert.equal(JSON.stringify(listCurrent.h2), JSON.stringify(listBaseline.h2), LIST_PAGE + ' H2 drifted from the approved baseline');
assert.equal(JSON.stringify(listCurrent.h3), JSON.stringify(listBaseline.h3), LIST_PAGE + ' H3 drifted from the approved baseline');
assert.equal(JSON.stringify(listCurrent.jsonLd), JSON.stringify(listBaseline.jsonLd), LIST_PAGE + ' JSON-LD drifted from the approved baseline');
assert.deepEqual(listCurrent.keyInternalLinks, listBaseline.keyInternalLinks, LIST_PAGE + ' key internal links drifted from the approved baseline');
report.push({
  file: LIST_PAGE,
  comparedAgainst: 'scripts/baselines/list-randomizer-seo.json',
  checks: {
    title: true,
    description: true,
    canonical: true,
    h1: true,
    h2: true,
    h3: true,
    jsonLd: true,
    keyInternalLinks: true
  },
  ok: true
});

function assertFrozen(page, html, baselinePath, label) {
  const current = extractListSeo(html);
  assert.ok(fs.existsSync(baselinePath), 'missing ' + label + ' SEO baseline ' + baselinePath);
  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  assert.equal(current.title, baseline.title, page + ' title drifted from the approved baseline');
  assert.equal(current.description, baseline.description, page + ' description drifted from the approved baseline');
  assert.equal(current.canonical, baseline.canonical, page + ' canonical drifted from the approved baseline');
  assert.equal(JSON.stringify(current.h1), JSON.stringify(baseline.h1), page + ' H1 drifted from the approved baseline');
  assert.equal(JSON.stringify(current.h2), JSON.stringify(baseline.h2), page + ' H2 drifted from the approved baseline');
  assert.equal(JSON.stringify(current.h3), JSON.stringify(baseline.h3), page + ' H3 drifted from the approved baseline');
  assert.equal(JSON.stringify(current.jsonLd), JSON.stringify(baseline.jsonLd), page + ' JSON-LD drifted from the approved baseline');
  assert.deepEqual(current.keyInternalLinks, baseline.keyInternalLinks, page + ' key internal links drifted from the approved baseline');
  report.push({
    file: page,
    comparedAgainst: path.relative(ROOT, baselinePath),
    checks: {
      title: true,
      description: true,
      canonical: true,
      h1: true,
      h2: true,
      h3: true,
      jsonLd: true,
      keyInternalLinks: true
    },
    ok: true
  });
}

assertFrozen(YES_PAGE, fs.readFileSync(path.join(ROOT, YES_PAGE), 'utf8'), YES_BASELINE, 'yes-or-no');
assertFrozen(RNG_PAGE, fs.readFileSync(path.join(ROOT, RNG_PAGE), 'utf8'), RNG_BASELINE, 'random-number-generator');
assertFrozen(PWD_PAGE, fs.readFileSync(path.join(ROOT, PWD_PAGE), 'utf8'), PWD_BASELINE, 'random-password-generator');
assertFrozen(TEAM_PAGE, fs.readFileSync(path.join(ROOT, TEAM_PAGE), 'utf8'), TEAM_BASELINE, 'random-team-generator');

const outDir = path.join(ROOT, 'docs');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(
  path.join(outDir, 'MY_LISTS_SEO_DIFF_2026-12-10.json'),
  JSON.stringify({
    comparedAgainst: baseRef,
    pages: report,
    approvedFaqDiff: approvedDiff
  }, null, 2)
);

console.log(
  'SEO diff vs ' + baseRef +
    ': Title/Canonical/H1-H2 unchanged; spin-the-wheel description/H3/JSON-LD match scripts/baselines/spin-the-wheel-seo.json. list-randomizer matches scripts/baselines/list-randomizer-seo.json. yes-or-no-generator matches scripts/baselines/yes-or-no-generator-seo.json. random-number-generator matches scripts/baselines/random-number-generator-seo.json. random-password-generator matches scripts/baselines/random-password-generator-seo.json. random-team-generator matches scripts/baselines/random-team-generator-seo.json.'
);
