#!/usr/bin/env node
/**
 * Standalone checks for Track B7:
 * /guides/strong-password-best-practices/ SEO/GEO prose optimization.
 *
 * Run: node scripts/test-strong-password-guide-prose.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const GUIDE_PATH = path.join(PUBLIC, 'guides/strong-password-best-practices/index.html');
const TOOL_PATH = path.join(PUBLIC, 'tools/random-password-generator/index.html');
const CANONICAL = 'https://letsrandomize.org/guides/strong-password-best-practices/';
const ROBOTS = 'index, follow, max-image-preview:large';
const NIST_PDF = 'https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-63B-4.pdf';
const NIST_HTML = 'https://pages.nist.gov/800-63-4/sp800-63b.html';

const failures = [];
const passes = [];

function pass(name) {
  passes.push(name);
  console.log('PASS', name);
}

function fail(name, detail) {
  failures.push(detail ? `${name}: ${detail}` : name);
  console.error('FAIL', name, detail || '');
}

function decode(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function textOnly(html) {
  return decode(
    String(html || '')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  );
}

function attr(tag, name) {
  const match = tag.match(new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, 'i'));
  return match ? match[1] : null;
}

function metaContent(html, key, value) {
  const re = /<meta\b[^>]*>/gi;
  let match;
  while ((match = re.exec(html)) !== null) {
    const tag = match[0];
    if ((attr(tag, key) || '').toLowerCase() === value.toLowerCase()) {
      return attr(tag, 'content');
    }
  }
  return null;
}

function jsonLdBlocks(html) {
  return [...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
    .map((match) => match[1].trim());
}

function flattenSchema(node, out = []) {
  if (Array.isArray(node)) {
    for (const item of node) flattenSchema(item, out);
    return out;
  }
  if (node && typeof node === 'object') {
    out.push(node);
    if (node['@graph']) flattenSchema(node['@graph'], out);
  }
  return out;
}

function schemaTypes(node) {
  const type = node && node['@type'];
  if (!type) return [];
  return Array.isArray(type) ? type.map(String) : [String(type)];
}

function headingTexts(html, tag) {
  return [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'gi'))]
    .map((match) => textOnly(match[1]));
}

function resolveInternalTarget(href) {
  const clean = href.split('#')[0].split('?')[0];
  if (!clean.startsWith('/')) return null;
  const relative = clean.replace(/^\//, '');
  const candidates = [];
  if (!relative || relative.endsWith('/')) {
    candidates.push(path.join(PUBLIC, relative, 'index.html'));
  } else {
    candidates.push(path.join(PUBLIC, relative));
    candidates.push(path.join(PUBLIC, relative, 'index.html'));
    candidates.push(path.join(PUBLIC, `${relative}.html`));
  }
  return candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0];
}

if (!fs.existsSync(GUIDE_PATH)) {
  fail('guide file exists', GUIDE_PATH);
  console.error(JSON.stringify({ result: 'FAIL', failures }, null, 2));
  process.exit(1);
}

const html = fs.readFileSync(GUIDE_PATH, 'utf8');
const visibleText = textOnly(html);

const leftoverDom = [
  'id="password-input"',
  'id="pass-length"',
  'id="check-btn"',
  'id="generate-pass-btn"',
  'id="use-generated-btn"',
  'id="strength-display"',
  'id="generated-display"',
  'id="strength-meter"',
  'id="meter-bar"',
  'id="generated-password"',
  'Password Strength Checker & Generator',
  'Strength Analysis',
  'Generated Password',
  'Check Strength',
  'Test Your Password',
];
const leftoverDomHits = leftoverDom.filter((token) => html.includes(token));
if (leftoverDomHits.length) {
  fail('no inline generator or strength checker DOM', leftoverDomHits.join(', '));
} else {
  pass('no inline generator or strength checker DOM');
}

const leftoverJs = [
  'checkPasswordStrength',
  'generatePassword',
  'charset[array[i] % charset.length]',
  'window.crypto.getRandomValues',
];
const leftoverJsHits = leftoverJs.filter((token) => html.includes(token));
if (leftoverJsHits.length) {
  fail('no inline generator or strength checker JS', leftoverJsHits.join(', '));
} else {
  pass('no inline generator or strength checker JS');
}

const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
const nonJsonLdScripts = scripts.filter((match) => {
  const attrs = match[1] || '';
  return !/type\s*=\s*["']application\/ld\+json["']/i.test(attrs);
});
if (nonJsonLdScripts.length) {
  fail('no inline widget script', `${nonJsonLdScripts.length} non-JSON-LD script block(s) remain`);
} else {
  pass('no inline widget script');
}

let schemaNodes = [];
try {
  for (const block of jsonLdBlocks(html)) {
    schemaNodes = schemaNodes.concat(flattenSchema(JSON.parse(block)));
  }
  pass('JSON-LD parses');
} catch (error) {
  fail('JSON-LD parses', error.message);
}

const softwareApps = schemaNodes.filter((node) => schemaTypes(node).includes('SoftwareApplication'));
if (softwareApps.length || /SoftwareApplication/.test(html) || /Guide & Checker/.test(html)) {
  fail('no SoftwareApplication Schema', softwareApps.map((node) => node.name || '(unnamed)').join(', ') || 'SoftwareApplication string present');
} else {
  pass('no SoftwareApplication Schema');
}

const nistNeedles = [
  'NIST SP 800-63B-4',
  'July 2025',
  '3.1.1.2',
  '15 characters',
  '8 characters',
  '64 characters',
  'composition rules',
  'blocklist',
  'password managers',
];
const missingNist = nistNeedles.filter((needle) => !visibleText.includes(needle) && !html.includes(needle));
const hasOfficialNistUrl = html.includes(NIST_PDF) || html.includes(NIST_HTML);
if (missingNist.length || !hasOfficialNistUrl) {
  fail(
    'official NIST SP 800-63B-4 reference present',
    [
      missingNist.length ? `missing: ${missingNist.join(', ')}` : '',
      hasOfficialNistUrl ? '' : 'missing official NIST URL',
    ].filter(Boolean).join('; ')
  );
} else {
  pass('official NIST SP 800-63B-4 reference present');
}

const crackTimePatterns = [
  /time[- ]to[- ]crack/i,
  /crack[- ]time/i,
  /how long (?:it|a password) would take to crack/i,
  /<table[\s\S]{0,400}(?:seconds?|minutes?|hours?|days?|years?).{0,80}(?:crack|guess)/i,
];
const crackHits = crackTimePatterns.filter((pattern) => pattern.test(html)).map(String);
const hasCrackTable = /<table[\s\S]*?<\/table>/i.test(html) && /crack|guessing time|time to (?:crack|guess)/i.test(html);
if (crackHits.length || hasCrackTable) {
  fail('no ungrounded crack-time table', crackHits.join(', ') || 'crack-time table present');
} else {
  pass('no ungrounded crack-time table');
}

const h1s = headingTexts(html, 'h1');
if (h1s.length !== 1) {
  fail('single H1', `found ${h1s.length}: ${h1s.join(' | ')}`);
} else {
  pass('single H1');
}

const h2s = headingTexts(html, 'h2');
const h3s = headingTexts(html, 'h3');
const cardHeadingHits = [...h2s, ...h3s].filter((heading) =>
  /^(Random Password Generator|Types of Randomness|All Guides|All Security Guides|Random Number Generator|Random Name Generator)$/i.test(heading)
);
if (!h2s.length) {
  fail('logical H2/H3 structure', 'no H2 headings found');
} else if (cardHeadingHits.length) {
  fail('logical H2/H3 structure', `card headings misused as H2/H3: ${cardHeadingHits.join(', ')}`);
} else if (h2s.some((heading) => heading.length < 8)) {
  fail('logical H2/H3 structure', `short H2: ${h2s.join(' | ')}`);
} else {
  pass('logical H2/H3 structure');
}

const visibleFaqs = [...html.matchAll(/<div class="faq-item">\s*<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>\s*<\/div>/gi)]
  .map((match) => ({ question: textOnly(match[1]), answer: textOnly(match[2]) }));
const faqSchema = schemaNodes.find((node) => schemaTypes(node).includes('FAQPage'));
if (!faqSchema || !Array.isArray(faqSchema.mainEntity)) {
  fail('visible FAQ === FAQ Schema', 'FAQPage Schema missing');
} else {
  const schemaFaqs = faqSchema.mainEntity.map((item) => ({
    question: decode(item.name),
    answer: decode(item.acceptedAnswer && item.acceptedAnswer.text),
  }));
  const visibleKey = JSON.stringify(visibleFaqs);
  const schemaKey = JSON.stringify(schemaFaqs);
  if (!visibleFaqs.length) {
    fail('visible FAQ === FAQ Schema', 'no visible FAQ items found');
  } else if (visibleKey !== schemaKey) {
    fail('visible FAQ === FAQ Schema', `visible=${visibleKey} schema=${schemaKey}`);
  } else {
    pass('visible FAQ === FAQ Schema');
  }
}

const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
const title = titleMatch ? decode(titleMatch[1]) : null;
const description = metaContent(html, 'name', 'description');
const robots = metaContent(html, 'name', 'robots');
const canonicalMatch = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*>/i);
const canonical = canonicalMatch ? attr(canonicalMatch[0], 'href') : null;
const ogTitle = metaContent(html, 'property', 'og:title');
const ogDescription = metaContent(html, 'property', 'og:description');
const ogUrl = metaContent(html, 'property', 'og:url');
const twitterTitle = metaContent(html, 'name', 'twitter:title');
const twitterDescription = metaContent(html, 'name', 'twitter:description');

const seoProblems = [];
if (!title) seoProblems.push('missing title');
if (!description) seoProblems.push('missing meta description');
if (canonical !== CANONICAL) seoProblems.push(`canonical ${canonical}`);
if (robots !== ROBOTS) seoProblems.push(`robots ${robots}`);
if (ogTitle !== title) seoProblems.push('og:title != title');
if (ogDescription !== description) seoProblems.push('og:description != meta description');
if (ogUrl !== CANONICAL) seoProblems.push(`og:url ${ogUrl}`);
if (twitterTitle !== title) seoProblems.push('twitter:title != title');
if (twitterDescription !== description) seoProblems.push('twitter:description != meta description');
if (seoProblems.length) {
  fail('OG/canonical/robots valid', seoProblems.join('; '));
} else {
  pass('OG/canonical/robots valid');
}

const hrefs = [...html.matchAll(/\bhref\s*=\s*["']([^"']+)["']/gi)].map((match) => match[1]);
const internalHrefs = [...new Set(hrefs.filter((href) => href.startsWith('/')))];
const missingTargets = [];
for (const href of internalHrefs) {
  const target = resolveInternalTarget(href);
  if (!target || !fs.existsSync(target)) missingTargets.push(href);
}
if (!internalHrefs.includes('/tools/random-password-generator/')) {
  fail('internal link targets exist', 'missing /tools/random-password-generator/');
} else if (!fs.existsSync(TOOL_PATH)) {
  fail('internal link targets exist', TOOL_PATH);
} else if (missingTargets.length) {
  fail('internal link targets exist', missingTargets.join(', '));
} else {
  pass('internal link targets exist');
}

const requiredTopics = [
  ['human-chosen', /human-chosen|human chosen/i],
  ['machine-generated', /machine-generated|machine generated/i],
  ['uniqueness', /unique/i],
  ['crypto.getRandomValues', /crypto\.getRandomValues/],
  ['rejection sampling', /rejection sampling/i],
  ['8 to 64', /8 to 64/],
  ['does not store', /does not save generated passwords|does not store/i],
  ['password manager', /password manager/i],
];
const missingTopics = requiredTopics.filter(([, pattern]) => !pattern.test(html)).map(([name]) => name);
if (missingTopics.length) {
  fail('required B7 topics present', missingTopics.join(', '));
} else {
  pass('required B7 topics present');
}

console.log('');
if (failures.length) {
  console.error(JSON.stringify({ result: 'FAIL', passed: passes.length, failed: failures.length, failures }, null, 2));
  process.exit(1);
}
console.log(JSON.stringify({ result: 'PASS', passed: passes.length, failed: 0 }, null, 2));
