#!/usr/bin/env node
/**
 * Standalone prose and structure checks for /guides/fair-random-selection-methods/.
 * Does not modify package.json. Run with: node scripts/test-fair-selection-guide-prose.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PAGE_FILE = path.join(PUBLIC, 'guides/fair-random-selection-methods/index.html');
const CANONICAL = 'https://letsrandomize.org/guides/fair-random-selection-methods/';

function decodeEntities(value) {
  return String(value)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function textOnly(html) {
  return decodeEntities(
    String(html)
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

function attr(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'));
  return match ? decodeEntities(match[1]) : null;
}

function metaContent(html, key, kind) {
  const tags = [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  for (const tag of tags) {
    if (kind === 'name' && attr(tag, 'name') === key) return attr(tag, 'content');
    if (kind === 'property' && attr(tag, 'property') === key) return attr(tag, 'content');
  }
  return null;
}

function headings(html, tag) {
  return [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi'))].map((m) =>
    textOnly(m[1])
  );
}

function extractJsonLd(html) {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)];
  const parsed = [];
  for (const block of blocks) {
    const data = JSON.parse(block[1]);
    if (Array.isArray(data)) parsed.push(...data);
    else parsed.push(data);
  }
  return parsed;
}

function visibleFaq(html) {
  const start = html.search(/<h2[^>]*>\s*Frequently Asked Questions\s*<\/h2>/i);
  assert.ok(start >= 0, 'visible FAQ section must be present');
  const rest = html.slice(start);
  const endCandidates = [
    rest.search(/<div class="privacy-note/i),
    rest.search(/<div class="author-byline/i)
  ].filter((index) => index >= 0);
  const end = endCandidates.length ? Math.min(...endCandidates) : rest.length;
  const faqHtml = rest.slice(0, end);
  const items = [...faqHtml.matchAll(/<div class="faq-item">\s*<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>\s*<\/div>/gi)];
  assert.ok(items.length > 0, 'visible FAQ items must be present');
  return items.map((item) => ({
    question: textOnly(item[1]),
    answer: textOnly(item[2])
  }));
}

function resolveInternalTarget(href) {
  const clean = href.split('#')[0].split('?')[0];
  if (!clean.startsWith('/')) return null;
  const relative = clean.replace(/^\//, '');
  const candidates = [];
  if (clean.endsWith('/')) {
    candidates.push(path.join(PUBLIC, relative, 'index.html'));
  } else if (path.extname(clean)) {
    candidates.push(path.join(PUBLIC, relative));
  } else {
    candidates.push(path.join(PUBLIC, relative, 'index.html'));
    candidates.push(path.join(PUBLIC, relative + '.html'));
    candidates.push(path.join(PUBLIC, relative));
  }
  return candidates.find((file) => fs.existsSync(file) && fs.statSync(file).isFile()) || candidates[0];
}

function main() {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const failures = [];

  function check(name, fn) {
    try {
      fn();
      console.log('PASS  ' + name);
    } catch (err) {
      failures.push(name + ': ' + err.message);
      console.error('FAIL  ' + name + ': ' + err.message);
    }
  }

  check('single H1', () => {
    const h1s = headings(html, 'h1');
    assert.equal(h1s.length, 1, 'expected exactly one H1, found ' + h1s.length);
    assert.equal(h1s[0], 'Fair Random Selection Methods');
  });

  check('clean H2/H3 structure', () => {
    const h2s = headings(html, 'h2');
    const h3s = headings(html, 'h3');
    assert.ok(h2s.includes('Fair Random Selection Demo'));
    assert.ok(h2s.includes('What makes a random selection fair?'));
    assert.ok(h2s.includes('Which selection method fits the job?'));
    assert.ok(h2s.includes('Frequently Asked Questions'));
    assert.equal(h2s.includes('More Tools You Might Like'), false, 'card label must not be an H2');
    assert.equal(h2s.includes('Random Generators for Teachers'), false, 'related card titles must not be H2s');
    assert.ok(h3s.includes('Selection Result'));
    assert.ok(h3s.includes('Probability fairness'));
    assert.ok(h3s.includes('Random unpredictability'));
    assert.ok(h3s.includes('Procedural fairness'));
    assert.ok(h3s.includes('Independent verifiability'));
    const relatedCardsAsHeadings = [...html.matchAll(/<a\b[^>]*class="[^"]*card[^"]*"[^>]*>[\s\S]*?<h[23]\b/gi)];
    assert.equal(relatedCardsAsHeadings.length, 0, 'related cards must not use H2/H3 titles');
  });

  check('visible FAQ matches FAQ Schema', () => {
    const visible = visibleFaq(html);
    const schema = extractJsonLd(html).find((item) => item['@type'] === 'FAQPage');
    assert.ok(schema, 'FAQPage schema must be present');
    const schemaItems = schema.mainEntity.map((item) => ({
      question: item.name,
      answer: item.acceptedAnswer.text
    }));
    assert.equal(visible.length, schemaItems.length, 'FAQ counts must match');
    assert.deepEqual(visible, schemaItems);
  });

  check('OG, canonical, and robots are synced', () => {
    const title = textOnly((html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '');
    const description = metaContent(html, 'description', 'name');
    const robots = metaContent(html, 'robots', 'name');
    const canonicalTag = (html.match(/<link\b[^>]*rel=["']canonical["'][^>]*>/i) || [])[0];
    const canonical = canonicalTag ? attr(canonicalTag, 'href') : null;
    assert.equal(canonical, CANONICAL);
    assert.equal(robots, 'index, follow, max-image-preview:large');
    assert.equal(metaContent(html, 'og:title', 'property'), title);
    assert.equal(metaContent(html, 'og:description', 'property'), description);
    assert.equal(metaContent(html, 'og:url', 'property'), CANONICAL);
    assert.equal(metaContent(html, 'twitter:title', 'name'), title);
    assert.equal(metaContent(html, 'twitter:description', 'name'), description);
    assert.match(title, /Fair Random Selection Methods/);
  });

  check('internal link targets exist', () => {
    const hrefs = [...html.matchAll(/\bhref=["']([^"']+)["']/gi)].map((m) => m[1]);
    const missing = [];
    for (const href of hrefs) {
      if (!href.startsWith('/')) continue;
      const target = resolveInternalTarget(href);
      if (!target || !fs.existsSync(target)) missing.push(href);
    }
    assert.deepEqual(missing, [], 'missing internal targets: ' + missing.join(', '));
    for (const required of [
      '/tools/list-randomizer/',
      '/tools/random-number-generator/',
      '/guides/how-to-run-a-random-drawing/',
      '/guides/how-random-number-generators-work/',
      '/guides/types-of-randomness/',
      '/guides/probability-of-coin-flips/',
      '/methodology/',
      '/methodology/list-shuffle-distribution-test/'
    ]) {
      assert.ok(hrefs.includes(required), 'expected internal link ' + required);
    }
    assert.equal(hrefs.includes('/tools/random-name-picker/'), false);
    assert.equal(hrefs.includes('/tools/weighted-random-picker/'), false);
  });

  check('four-dimension fairness distinction is present', () => {
    const body = textOnly(html);
    assert.match(body, /probability fairness/i);
    assert.match(body, /random unpredictability/i);
    assert.match(body, /procedural fairness/i);
    assert.match(body, /rule fairness/i);
    assert.match(body, /independent verifiability/i);
  });

  check('non-direct-validation honesty note is present', () => {
    const body = textOnly(html);
    assert.match(
      body,
      /does not directly audit or validate this guide's inline teaching demo/i
    );
    assert.match(body, /Fisher-Yates list-shuffling/i);
  });

  if (failures.length) {
    console.error('\n' + failures.length + ' test(s) failed.');
    process.exit(1);
  }
  console.log('\nAll fair selection guide prose checks passed.');
}

main();
