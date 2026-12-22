#!/usr/bin/env node
/**
 * Standalone checks for /guides/reaction-time-scores/.
 * Does not modify package.json. Run with:
 *   node scripts/test-reaction-time-scores-guide.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const GUIDE_FILE = 'public/guides/reaction-time-scores/index.html';
const CANONICAL = 'https://letsrandomize.org/guides/reaction-time-scores/';
const EXPECTED_TITLE = 'Reaction Time Scores: Is 170ms, 200ms, or 250ms Good?';
const EXPECTED_H1 = 'Reaction time scores: how to read your result';
const EXPECTED_DESCRIPTION = 'Understand what 170ms, 200ms, and 250ms reaction time scores mean, how browser timing affects results, and how to build your own baseline.';
const STUDY_SCOPE_PHRASE = 'specific tested platforms, software versions, browsers, and hardware setups';

const errors = [];
const passes = [];

function fail(message) {
  errors.push(message);
}

function pass(message) {
  passes.push(message);
}

function read(file) {
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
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
  return [...html.matchAll(/<div class="faq-item">\s*<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>\s*<\/div>/gi)].map((item) => ({
    q: normalize(item[1]),
    a: normalize(item[2]),
  }));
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
    if (/<h[1-6]\b/i.test(inner)) polluted.push(`card contains heading: ${normalize(inner).slice(0, 80)}`);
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
    .replace(/\bet al\./gi, 'et al')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function isDenial(sentence) {
  return /\b(no|not|never|does not|do not|cannot|can't|without|paused|unavailable)\b/i.test(sentence);
}

const html = read(GUIDE_FILE);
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
const visible = textOnly(html);
const visibleLower = visible.toLowerCase();

if (title !== EXPECTED_TITLE) fail(`title mismatch: ${title}`);
else pass('title matches expected reaction time scores title');

if (h1s.length !== 1) fail(`expected a single H1, found ${h1s.length}`);
else pass('single H1');

if (h1s[0] !== EXPECTED_H1) fail(`H1 mismatch: ${h1s[0]}`);
else pass('H1 keeps the reaction time scores topic');

if (!/reaction time scores/i.test(`${title} ${h1s[0]} ${description}`)) {
  fail('core topic "reaction time scores" missing from title/H1/meta');
} else {
  pass('core topic reaction time scores is present');
}

if (robots !== 'index, follow, max-image-preview:large') fail(`robots invalid: ${robots}`);
else pass('robots valid');

if (canonical !== CANONICAL) fail(`canonical invalid: ${canonical}`);
else pass('canonical valid');

if (!description) fail('missing meta description');
if (description !== EXPECTED_DESCRIPTION) fail(`meta description mismatch: ${description}`);
else pass('meta description matches the F08 wording');
if (ogTitle !== title) fail('og:title does not match title');
if (ogDescription !== description) fail('og:description does not match meta description');
if (ogUrl !== canonical) fail('og:url does not match canonical');
if (twitterTitle !== title) fail('twitter:title does not match title');
if (twitterDescription !== description) fail('twitter:description does not match meta description');
if (
  ogTitle === title &&
  ogDescription === description &&
  ogUrl === canonical &&
  twitterTitle === title &&
  twitterDescription === description
) {
  pass('OG/Twitter tags synced with title, meta, and canonical');
}

const articleSchema = extractJsonLd(html).find((item) => item['@type'] === 'Article');
if (!articleSchema || articleSchema.description !== EXPECTED_DESCRIPTION) {
  fail(`JSON-LD Article description mismatch: ${articleSchema && articleSchema.description}`);
} else {
  pass('JSON-LD Article description matches the updated meta description');
}

if (!h2s.length) fail('page has no H2 headings');
else pass(`H2 count: ${h2s.length}`);

const requiredH2 = [
  'Is 170ms reaction time good?',
  'What do 200ms and 250ms reaction time scores mean?',
  'How do I build a personal reaction time baseline?',
  'Frequently asked questions',
];
for (const heading of requiredH2) {
  if (!h2s.includes(heading)) fail(`missing required H2: ${heading}`);
}
if (!h3s.includes('Why one 170ms, 200ms, or 250ms reading is not a verdict')) {
  fail('missing required H3 about single-reading limits');
}

const cardPollution = cardHeadingPollution(html);
for (const item of cardPollution) fail(item);
if (!cardPollution.length) pass('related cards do not use heading tags');

const bannedCardH2 = /^(Reaction Time Test|Human Benchmark Tests|Chimp Test Scores|CPS Test|Aim Trainer)$/i;
if (h2s.some((heading) => bannedCardH2.test(heading))) fail('card title still used as H2');

const visibleFaq = extractVisibleFaq(html);
const schemaFaq = extractSchemaFaq(html);
if (!visibleFaq.length) fail('visible FAQ is empty');
if (visibleFaq.length !== schemaFaq.length) {
  fail(`FAQ count mismatch: visible ${visibleFaq.length}, schema ${schemaFaq.length}`);
} else {
  let faqMismatch = false;
  for (let i = 0; i < visibleFaq.length; i += 1) {
    if (visibleFaq[i].q !== schemaFaq[i].q || visibleFaq[i].a !== schemaFaq[i].a) {
      faqMismatch = true;
      fail(`FAQ mismatch at #${i + 1}: visible "${visibleFaq[i].q}" / schema "${schemaFaq[i].q}"`);
    }
  }
  if (!faqMismatch) pass('visible FAQ matches FAQ Schema');
}

for (const href of internalLinks(html)) {
  const target = resolvePublicHref(href);
  if (!target.startsWith(PUBLIC_DIR)) {
    fail(`internal link resolves outside public/: ${href}`);
  } else if (!fs.existsSync(target)) {
    fail(`broken internal link: ${href} -> ${path.relative(ROOT, target)}`);
  }
}
pass('internal link targets exist');

const requiredLinks = [
  '/tools/reaction-time-test/',
  '/guides/human-benchmark-tests/',
];
for (const href of requiredLinks) {
  if (!html.includes(`href="${href}"`)) fail(`missing required internal link ${href}`);
}

if (!html.includes('https://pmc.ncbi.nlm.nih.gov/articles/PMC4374455/')) {
  fail('missing Woods et al. (2015) PMC link');
}
if (!html.includes('https://pmc.ncbi.nlm.nih.gov/articles/PMC8367876/')) {
  fail('missing Anwyl-Irvine et al. (2021) PMC link');
}
if (!/Woods et al\. \(2015\)/.test(visible)) fail('missing Woods et al. (2015) citation');
if (!/Anwyl-Irvine et al\. \(2021\)/.test(visible)) fail('missing Anwyl-Irvine et al. (2021) citation');
if (
  html.includes('https://pmc.ncbi.nlm.nih.gov/articles/PMC4374455/') &&
  html.includes('https://pmc.ncbi.nlm.nih.gov/articles/PMC8367876/') &&
  /Woods et al\. \(2015\)/.test(visible) &&
  /Anwyl-Irvine et al\. \(2021\)/.test(visible)
) {
  pass('Woods et al. (2015) and Anwyl-Irvine et al. (2021) citations present');
}

const requiredFacts = [
  [/1,?469/, 'Woods sample size'],
  [/231\s*ms/, 'Woods raw mean'],
  [/213\s*ms/, 'Woods hardware-corrected mean'],
  [/17\.8\s*ms/, 'Woods hardware delay'],
  [/80\s*ms/, 'Anwyl-Irvine average lag'],
  [/170\s*ms/, '170ms interpretation'],
  [/200\s*ms/, '200ms interpretation'],
  [/250\s*ms/, '250ms interpretation'],
];
for (const [re, label] of requiredFacts) {
  if (!re.test(visible)) fail(`missing sourced or required figure: ${label}`);
}

if (!/personal best/i.test(visible) || !/session average/i.test(visible)) {
  fail('page should state that the tool reports personal best and session average');
}
if (!/calculate the median yourself|calculate your own median|median yourself/i.test(visible)) {
  fail('page should explain a manual median without claiming a built-in tool median');
}

const unsourcedBands = [
  /under 170\s*ms/i,
  /170\s*[-–]\s*199\s*ms/i,
  /200\s*[-–]\s*250\s*ms/i,
  /over 250\s*ms/i,
  /around 200\s*[-–]\s*250\s*ms/i,
  /common online-test range/i,
  /very fast for a browser test/i,
];
for (const re of unsourcedBands) {
  if (re.test(visible)) fail(`unsourced rating tier or score band matched ${re}`);
}

const ageTable = [
  /average reaction time by age/i,
  /\b15\s*[-–]\s*24\b/,
  /\b65\+\b/,
  /\bby age 60\b/i,
];
for (const re of ageTable) {
  if (re.test(visible)) fail(`unsourced age table language matched ${re}`);
}

const celebrityOrPro = [
  /usain bolt/i,
  /\b104\s*ms\b/,
  /professional (?:esports )?players?/i,
  /pro[- ]gamers?/i,
  /\b150\s*[-–]\s*180\s*ms\b/,
];
for (const re of celebrityOrPro) {
  if (re.test(visible)) fail(`unsourced pro-gamer or Bolt claim matched ${re}`);
}

const trainingPercents = [
  /\b\d+\s*[-–]\s*\d+\s*%/,
  /improve(?:ment)? by \d+%/i,
  /within \d+\s*[-–]?\s*\d* weeks/i,
];
for (const re of trainingPercents) {
  if (re.test(visible)) fail(`unsourced training improvement claim matched ${re}`);
}

for (const sentence of sentences(visible)) {
  if (/\baudio mode\b|\bauditory reaction\b|\baudio reaction\b|\blisten for (?:a |the )?beep\b/i.test(sentence) && !isDenial(sentence)) {
    fail(`audio-mode claim: "${sentence}"`);
  }
  if (/\b(?:built-in|automatic|the tool(?:'s)?|this test reports?)\b.{0,40}\bmedian\b/i.test(sentence) && !isDenial(sentence)) {
    fail(`built-in median claim: "${sentence}"`);
  }
  if (/\bmedian\b.{0,40}\b(?:built-in|the tool|this test)\b/i.test(sentence) && !isDenial(sentence)) {
    fail(`built-in median claim: "${sentence}"`);
  }
}

if (/\bpointerdown\b/i.test(visibleLower)) fail('page should not advertise unbuilt pointerdown measurement');
if (/\bpopulation percentile/i.test(visibleLower) || /faster than approximately \d+%/i.test(visibleLower)) {
  fail('page should not advertise population percentiles');
}

const ratingLabels = [/\bincredible\b/i, /\bexcellent\b/i, /\babove average\b/i, /\bbelow average\b/i];
for (const re of ratingLabels) {
  if (re.test(visible)) fail(`unsourced rating label matched ${re}`);
}

const aiCliches = [
  'delve',
  'seamless',
  'robust',
  'elevate',
  'unlock',
  'comprehensive',
  'tapestry',
  'fast-paced',
  'worth noting',
  'important to note',
  'in conclusion',
  "whether you're",
  'game-changer',
  'effortless',
  'dive into',
  'leverage',
  'at its core',
];
for (const phrase of aiCliches) {
  if (visibleLower.includes(phrase)) fail(`AI cliche found: ${phrase}`);
}

if (!/not a medical, neurological, or intelligence assessment/i.test(visible)) {
  fail('missing medical/neurological/intelligence limitation statement');
}

if (!visible.includes(STUDY_SCOPE_PHRASE)) {
  fail('Anwyl-Irvine lag is missing the tested-setup qualification');
} else {
  pass('Anwyl-Irvine ~80ms lag is scoped to the study setups');
}

const schemaFaqText = extractSchemaFaq(html).map((item) => `${item.q} ${item.a}`).join(' ');
const literatureText = `${visible} ${schemaFaqText}`;
for (const sentence of sentences(literatureText)) {
  if (!/80\s*ms/i.test(sentence)) continue;
  if (!/Anwyl-Irvine/i.test(sentence) && !/that study/i.test(sentence) && !/study figure|study lag|study constant/i.test(sentence)) {
    fail(`80ms mention is not tied to Anwyl-Irvine or a study figure: "${sentence}"`);
  }
  if (/LetsRandomize(?:'s)? (?:typical |own )?(?:delay|latency)/i.test(sentence) && !isDenial(sentence)) {
    fail(`80ms framed as LetsRandomize latency: "${sentence}"`);
  }
  if (/\b(?:subtract|correction|calibrat(?:e|ion)|convert)\b.{0,40}80\s*ms|80\s*ms.{0,40}\b(?:subtract|correction|calibrat(?:e|ion)|convert)\b/i.test(sentence) && !isDenial(sentence)) {
    fail(`80ms framed as a score-correction constant: "${sentence}"`);
  }
}

if (/typical device delay/i.test(`${html} ${literatureText}`)) {
  fail('meta or copy still uses "typical device delay"');
}
if (/once (?:that |browser )?delay is in the number|once that overhead is in the number/i.test(visible)) {
  fail('copy still uses study lag to reinterpret a reader score');
}

if (errors.length) {
  console.error('Reaction time scores guide checks failed:');
  for (const error of errors) console.error(`  FAIL ${error}`);
  process.exit(1);
}

for (const message of passes) console.log(`PASS ${message}`);
console.log('PASS reaction time scores guide checks');
process.exit(0);
