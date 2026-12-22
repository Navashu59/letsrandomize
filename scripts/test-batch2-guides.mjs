#!/usr/bin/env node
/**
 * Standalone Batch 2 guide checks for:
 *   /guides/random-order-generator/
 *   /guides/random-team-generator-for-classroom/
 *   /guides/human-benchmark-tests/
 *
 * Does not modify package.json. Run with:
 *   node scripts/test-batch2-guides.mjs
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

const GUIDES = [
  {
    id: 'B4',
    file: 'public/guides/random-order-generator/index.html',
    canonical: 'https://letsrandomize.org/guides/random-order-generator/',
    expectedTitle: 'How to Set a Fair Random Order for Speakers, Turns, and Tasks',
    expectedH1: 'How to Create a Fair Random Order for Everyday Tasks',
  },
  {
    id: 'B5',
    file: 'public/guides/random-team-generator-for-classroom/index.html',
    canonical: 'https://letsrandomize.org/guides/random-team-generator-for-classroom/',
    expectedTitle: 'Random Team Generator for Classroom Groups',
    expectedH1: 'Random team generator for classroom groups',
    keyword: 'random team generator for classroom',
  },
  {
    id: 'B6',
    file: 'public/guides/human-benchmark-tests/index.html',
    canonical: 'https://letsrandomize.org/guides/human-benchmark-tests/',
    expectedTitle: 'Human Benchmark Tests: Compare Reaction, Memory, Typing, and Aim',
    expectedH1: 'Human Benchmark Tests',
  },
];

const errors = [];

function fail(message) {
  errors.push(message);
}

function read(file) {
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

function appJsTag(html) {
  const match = html.match(/<script src="\/assets\/js\/app\.js\?v=\d+"><\/script>/);
  return match ? match[0] : null;
}

function mainAppJsTag() {
  try {
    const html = execSync('git show origin/main:public/guides/human-benchmark-tests/index.html', {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return appJsTag(html);
  } catch {
    return null;
  }
}

function decode(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&rsaquo;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function textOnly(value) {
  return decode(value)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalize(value) {
  return textOnly(value).replace(/\s+/g, ' ').trim();
}

function getMeta(html, attr, name) {
  const re = /<meta\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1];
    const nameMatch = attrs.match(new RegExp(`${attr}=["']([^"']+)["']`, 'i'));
    if (nameMatch && nameMatch[1].toLowerCase() === name.toLowerCase()) {
      const contentMatch = attrs.match(/content=["']([^"']*)["']/i);
      if (contentMatch) return decode(contentMatch[1]);
    }
  }
  return null;
}

function getCanonical(html) {
  const re = /<link\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1];
    if (/rel=["']canonical["']/i.test(attrs)) {
      const href = attrs.match(/href=["']([^"']+)["']/i);
      if (href) return href[1];
    }
  }
  return null;
}

function extractJsonLd(html) {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)];
  const items = [];
  for (const block of blocks) {
    const parsed = JSON.parse(block[1]);
    if (Array.isArray(parsed)) items.push(...parsed);
    else items.push(parsed);
  }
  return items;
}

function extractVisibleFaq(html) {
  const faqs = [];
  const headingItems = [...html.matchAll(/<div class="faq-item">\s*<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>\s*<\/div>/gi)];
  for (const item of headingItems) {
    faqs.push({ q: normalize(item[1]), a: normalize(item[2]) });
  }
  if (faqs.length) return faqs;

  const buttonItems = [...html.matchAll(/<button class="faq-question">([\s\S]*?)<\/button>\s*<div class="faq-answer">\s*<div class="faq-answer-inner">([\s\S]*?)<\/div>/gi)];
  for (const item of buttonItems) {
    const question = normalize(item[1].replace(/<span class="faq-icon">[\s\S]*?<\/span>/i, ''));
    faqs.push({ q: question, a: normalize(item[2]) });
  }
  return faqs;
}

function extractSchemaFaq(html) {
  const faqPage = extractJsonLd(html).find((item) => item['@type'] === 'FAQPage');
  if (!faqPage || !Array.isArray(faqPage.mainEntity)) return [];
  return faqPage.mainEntity.map((entry) => ({
    q: normalize(entry.name),
    a: normalize(entry.acceptedAnswer && entry.acceptedAnswer.text),
  }));
}

function headingTags(html, tag) {
  return [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'gi'))].map((m) => normalize(m[1]));
}

function cardHeadingPollution(html) {
  const polluted = [];
  const cardBlocks = [...html.matchAll(/<(a|div)([^>]*class="[^"]*(?:guide-card|tool-card)[^"]*"[^>]*)>([\s\S]*?)<\/\1>/gi)];
  for (const block of cardBlocks) {
    const inner = block[3];
    if (/<h2\b/i.test(inner)) polluted.push(`card contains h2: ${normalize(inner).slice(0, 80)}`);
  }
  return polluted;
}

function internalLinks(html) {
  const links = new Set();
  const re = /\b(?:href|src)=["'](\/[^"']*)["']/gi;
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
  if (href.endsWith('/')) return path.join(PUBLIC_DIR, rel, 'index.html');
  const direct = path.join(PUBLIC_DIR, rel);
  if (fs.existsSync(direct)) return direct;
  return path.join(PUBLIC_DIR, rel, 'index.html');
}

function sentences(text) {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function isDenial(sentence) {
  return /\b(no|not|never|does not|do not|cannot|can't|without|manual)\b/i.test(sentence);
}

function checkClassroomClaims(html) {
  const body = textOnly(html);
  const forbiddenIfAffirmed = [
    { re: /keep[- ]apart/i, label: 'keep-apart' },
    { re: /keep[- ]together/i, label: 'keep-together' },
    { re: /cross[- ]round/i, label: 'cross-round tracking' },
    { re: /automatic(?:ally)? (?:avoid|block|prevent).{0,40}repeat/i, label: 'automatic repeat-pair avoidance' },
    { re: /(?:tool|generator) (?:will |can |does )?(?:avoid|prevent|block) repeat/i, label: 'tool avoids repeats' },
  ];
  for (const sentence of sentences(body)) {
    for (const rule of forbiddenIfAffirmed) {
      if (rule.re.test(sentence) && !isDenial(sentence)) {
        fail(`B5 forbidden capability claim (${rule.label}): "${sentence}"`);
      }
    }
  }
  if (!/does not remember earlier rounds/i.test(body) && !/no cross-round memory/i.test(body)) {
    fail('B5 should explicitly deny cross-round tracking');
  }
  if (!/no keep-apart setting/i.test(body) && !/does not provide keep-together or keep-apart/i.test(body)) {
    fail('B5 should explicitly deny keep-apart constraints');
  }
}

function checkHumanBenchmarkClaims(html) {
  const body = textOnly(html).toLowerCase();
  const audioClaims = [
    /audio reaction/,
    /auditory reaction/,
    /audio mode/,
    /listen for (?:a |the )?beep/,
    /reaction to (?:a |the )?sound/,
    /working audio/,
  ];
  for (const re of audioClaims) {
    if (re.test(body)) fail(`B6 audio reaction claim matched ${re}`);
  }
  if (!/visual browser reaction/.test(body)) {
    fail('B6 should describe Reaction Time Test as visual browser reaction testing');
  }
  if (/official human benchmark|partner(?:ed)? with human benchmark|affiliated with human benchmark(?! or)/i.test(textOnly(html))) {
    fail('B6 implies affiliation with Human Benchmark');
  }
  const unsourced = [
    /\baverage (?:human )?reaction time\b/i,
    /\bpopulation average\b/i,
    /\b\d+\s*ms\b.*\baverage\b/i,
    /\bgood (?:score|cutoff)s?\b/i,
  ];
  const visible = textOnly(html);
  for (const re of unsourced) {
    if (re.test(visible) && !/does not publish sitewide averages or "good" cutoffs/i.test(visible)) {
      fail(`B6 unsourced average/cutoff language matched ${re}`);
    }
  }
}

for (const guide of GUIDES) {
  const html = read(guide.file);
  const title = normalize((html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1]);
  const h1s = headingTags(html, 'h1');
  const h2s = headingTags(html, 'h2');
  const h3s = headingTags(html, 'h3');
  const robots = getMeta(html, 'name', 'robots');
  const canonical = getCanonical(html);
  const description = getMeta(html, 'name', 'description');
  const ogTitle = getMeta(html, 'property', 'og:title');
  const ogDescription = getMeta(html, 'property', 'og:description');
  const ogUrl = getMeta(html, 'property', 'og:url');
  const twitterTitle = getMeta(html, 'name', 'twitter:title');
  const twitterDescription = getMeta(html, 'name', 'twitter:description');

  if (title !== guide.expectedTitle) fail(`${guide.id} title mismatch: ${title}`);
  if (h1s.length !== 1) fail(`${guide.id} expected a single H1, found ${h1s.length}`);
  if (h1s[0] !== guide.expectedH1) fail(`${guide.id} H1 mismatch: ${h1s[0]}`);
  if (guide.keyword) {
    const haystack = `${title} ${h1s[0]} ${description}`.toLowerCase();
    if (!haystack.includes(guide.keyword)) fail(`${guide.id} missing primary keyword "${guide.keyword}"`);
  }

  if (robots !== 'index, follow, max-image-preview:large') fail(`${guide.id} robots invalid: ${robots}`);
  if (canonical !== guide.canonical) fail(`${guide.id} canonical invalid: ${canonical}`);
  if (!description) fail(`${guide.id} missing meta description`);
  if (ogTitle !== title) fail(`${guide.id} og:title does not match title`);
  if (ogDescription !== description) fail(`${guide.id} og:description does not match meta description`);
  if (ogUrl !== canonical) fail(`${guide.id} og:url does not match canonical`);
  if (twitterTitle !== title) fail(`${guide.id} twitter:title does not match title`);
  if (twitterDescription !== description) fail(`${guide.id} twitter:description does not match meta description`);

  if (!h2s.length) fail(`${guide.id} has no H2 headings`);
  const cardPollution = cardHeadingPollution(html);
  for (const item of cardPollution) fail(`${guide.id} ${item}`);
  if (h2s.some((h) => /^(List Randomizer|Random Team Generator|Random Name Order Generator|Fair Random Selection|Balanced Team Guide|Random Generators for Teachers|Random Order Generator|Fair Random Order|How to Randomize a List)$/i.test(h))) {
    fail(`${guide.id} card title still used as H2`);
  }
  if (guide.id === 'B6' && h3s.length) {
    fail(`B6 still uses H3 card titles: ${h3s.join(' | ')}`);
  }

  const visibleFaq = extractVisibleFaq(html);
  const schemaFaq = extractSchemaFaq(html);
  if (!visibleFaq.length) fail(`${guide.id} visible FAQ is empty`);
  if (visibleFaq.length !== schemaFaq.length) {
    fail(`${guide.id} FAQ count mismatch: visible ${visibleFaq.length}, schema ${schemaFaq.length}`);
  } else {
    for (let i = 0; i < visibleFaq.length; i += 1) {
      if (visibleFaq[i].q !== schemaFaq[i].q || visibleFaq[i].a !== schemaFaq[i].a) {
        fail(`${guide.id} FAQ mismatch at #${i + 1}: visible "${visibleFaq[i].q}" / schema "${schemaFaq[i].q}"`);
      }
    }
  }

  for (const href of internalLinks(html)) {
    const target = resolvePublicHref(href);
    if (!target.startsWith(PUBLIC_DIR)) {
      fail(`${guide.id} internal link resolves outside public/: ${href}`);
    } else if (!fs.existsSync(target)) {
      fail(`${guide.id} broken internal link: ${href} -> ${path.relative(ROOT, target)}`);
    }
  }

  if (guide.id === 'B4') {
    if (!html.includes('href="/tools/list-randomizer/"')) fail('B4 must link to /tools/list-randomizer/');
    if (!html.includes('href="/guides/how-to-randomize-a-list/"')) fail('B4 must hand spreadsheet steps to /guides/how-to-randomize-a-list/');
    if (!html.includes('href="/guides/random-name-order-generator/"')) fail('B4 must keep a boundary link to random-name-order-generator');
    if (/<h1[^>]*>\s*Random order generator\s*<\/h1>/i.test(html)) fail('B4 H1 still packaged as a generator');
  }

  if (guide.id === 'B5') checkClassroomClaims(html);
  if (guide.id === 'B6') {
    checkHumanBenchmarkClaims(html);
    const expectedAppJs = mainAppJsTag();
    const actualAppJs = appJsTag(html);
    if (!expectedAppJs) fail('B6 could not read the app.js script tag from origin/main');
    else if (actualAppJs !== expectedAppJs) {
      fail(`B6 app.js script tag drifted from origin/main: ${actualAppJs} vs ${expectedAppJs}`);
    }
    const required = [
      '/tools/reaction-time-test/',
      '/tools/aim-trainer/',
      '/tools/cps-test/',
      '/tools/typing-speed-test/',
      '/tools/memory-test/',
      '/tools/number-memory-test/',
      '/tools/chimp-test/',
    ];
    for (const href of required) {
      if (!html.includes(`href="${href}"`)) fail(`B6 missing benchmark tool link ${href}`);
    }
    if (html.includes('href="/guides/fair-random-selection-methods/"') || html.includes('href="/guides/how-random-number-generators-work/"') || html.includes('href="/guides/types-of-randomness/"')) {
      fail('B6 still links unrelated recommendation guides');
    }
  }
}

if (errors.length) {
  console.error('Batch 2 guide checks failed:');
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log('Batch 2 guide checks passed for B4, B5, and B6.');
process.exit(0);
