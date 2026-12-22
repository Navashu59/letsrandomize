#!/usr/bin/env node
/**
 * Standalone regression checks for Track A2:
 * /guides/strong-password-best-practices/ inline generator/checker removal.
 *
 * Run: node scripts/test-strong-password-guide-cleanup.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const GUIDE_PATH = path.join(ROOT, 'public/guides/strong-password-best-practices/index.html');
const TOOL_PATH = path.join(ROOT, 'public/tools/random-password-generator/index.html');
const CANONICAL = 'https://letsrandomize.org/guides/strong-password-best-practices/';
const ROBOTS = 'index, follow, max-image-preview:large';
const TOOL_HREF = '/tools/random-password-generator/';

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

if (!fs.existsSync(GUIDE_PATH)) {
  fail('guide file exists', GUIDE_PATH);
  console.error(JSON.stringify({ result: 'FAIL', failures }, null, 2));
  process.exit(1);
}

const html = fs.readFileSync(GUIDE_PATH, 'utf8');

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
  'id="use-uppercase"',
  'id="use-lowercase"',
  'id="use-numbers"',
  'id="use-symbols"',
  'Password Strength Checker & Generator',
  'Strength Analysis',
  'Generated Password',
  'Check Strength',
  'Test Your Password',
];
const leftoverDomHits = leftoverDom.filter((token) => html.includes(token));
if (leftoverDomHits.length) {
  fail('old inline generator/strength checker DOM removed', leftoverDomHits.join(', '));
} else {
  pass('old inline generator/strength checker DOM removed');
}

const leftoverJs = [
  'checkPasswordStrength',
  'generatePassword',
  'getElementById(\'password-input\')',
  'getElementById("password-input")',
  'charset[array[i] % charset.length]',
  'window.crypto.getRandomValues',
];
const leftoverJsHits = leftoverJs.filter((token) => html.includes(token));
if (leftoverJsHits.length) {
  fail('old inline generator/strength checker JS removed', leftoverJsHits.join(', '));
} else {
  pass('old inline generator/strength checker JS removed');
}

const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
const nonJsonLdScripts = scripts.filter((match) => {
  const attrs = match[1] || '';
  return !/type\s*=\s*["']application\/ld\+json["']/i.test(attrs);
});
if (nonJsonLdScripts.length) {
  fail('inline widget <script> removed', `${nonJsonLdScripts.length} non-JSON-LD script block(s) remain`);
} else {
  pass('inline widget <script> removed');
}

const widgetCss = ['.strength-meter', '.meter-bar', '#strength-meter', '#meter-bar', '.feedback-text'];
const widgetCssHits = widgetCss.filter((token) => html.includes(token));
if (widgetCssHits.length) {
  fail('unused widget CSS removed', widgetCssHits.join(', '));
} else {
  pass('unused widget CSS removed');
}

let schemaNodes = [];
try {
  for (const block of jsonLdBlocks(html)) {
    schemaNodes = schemaNodes.concat(flattenSchema(JSON.parse(block)));
  }
} catch (error) {
  fail('JSON-LD parses', error.message);
}

if (schemaNodes.length) {
  const softwareApps = schemaNodes.filter((node) => schemaTypes(node).includes('SoftwareApplication'));
  if (softwareApps.length) {
    fail('no stale SoftwareApplication Schema', softwareApps.map((node) => node.name || '(unnamed)').join(', '));
  } else {
    pass('no stale SoftwareApplication Schema');
  }
  if (/SoftwareApplication/.test(html) || /Guide & Checker/.test(html)) {
    fail('SoftwareApplication strings absent from page', 'SoftwareApplication or Guide & Checker still present');
  } else {
    pass('SoftwareApplication strings absent from page');
  }
}

const toolLinkPresent = html.includes(`href="${TOOL_HREF}"`) || html.includes(`href='${TOOL_HREF}'`);
if (!toolLinkPresent) {
  fail('link to /tools/random-password-generator/ exists');
} else {
  pass('link to /tools/random-password-generator/ exists');
}

if (!fs.existsSync(TOOL_PATH)) {
  fail('target tool file exists', TOOL_PATH);
} else {
  pass('target tool file exists');
}

const canonicalMatch = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*>/i);
const canonical = canonicalMatch ? attr(canonicalMatch[0], 'href') : null;
if (canonical !== CANONICAL) {
  fail('canonical preserved', `expected ${CANONICAL}, got ${canonical}`);
} else {
  pass('canonical preserved');
}

const robots = metaContent(html, 'name', 'robots');
if (robots !== ROBOTS) {
  fail('robots preserved', `expected ${ROBOTS}, got ${robots}`);
} else {
  pass('robots preserved');
}

const h1s = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((match) => textOnly(match[1]));
if (h1s.length !== 1) {
  fail('single H1', `found ${h1s.length}: ${h1s.join(' | ')}`);
} else if (h1s[0] !== 'Strong Password Best Practices') {
  fail('single H1', `unexpected H1 text: ${h1s[0]}`);
} else {
  pass('single H1');
}

const visibleFaqs = [...html.matchAll(/<div class="faq-item">\s*<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>\s*<\/div>/gi)]
  .map((match) => ({ question: textOnly(match[1]), answer: textOnly(match[2]) }));
const faqSchema = schemaNodes.find((node) => schemaTypes(node).includes('FAQPage'));
if (!faqSchema || !Array.isArray(faqSchema.mainEntity)) {
  fail('visible FAQ vs FAQ Schema stay consistent', 'FAQPage Schema missing');
} else {
  const schemaFaqs = faqSchema.mainEntity.map((item) => ({
    question: decode(item.name),
    answer: decode(item.acceptedAnswer && item.acceptedAnswer.text),
  }));
  const visibleKey = JSON.stringify(visibleFaqs);
  const schemaKey = JSON.stringify(schemaFaqs);
  if (!visibleFaqs.length) {
    fail('visible FAQ vs FAQ Schema stay consistent', 'no visible FAQ items found');
  } else if (visibleKey !== schemaKey) {
    fail('visible FAQ vs FAQ Schema stay consistent', `visible=${visibleKey} schema=${schemaKey}`);
  } else {
    pass('visible FAQ vs FAQ Schema stay consistent');
  }
}

const staleCopy = [
  'interactive password strength checker',
  'interactive strength checker and generator',
  'What the strength checker can tell you',
  'checking the strength of your passwords',
  '100% secure',
];
const staleCopyHits = staleCopy.filter((token) => html.toLowerCase().includes(token.toLowerCase()));
if (staleCopyHits.length) {
  fail('inaccurate checker/generator copy removed', staleCopyHits.join(', '));
} else {
  pass('inaccurate checker/generator copy removed');
}

console.log('');
if (failures.length) {
  console.error(JSON.stringify({ result: 'FAIL', passed: passes.length, failed: failures.length, failures }, null, 2));
  process.exit(1);
}
console.log(JSON.stringify({ result: 'PASS', passed: passes.length, failed: 0 }, null, 2));
