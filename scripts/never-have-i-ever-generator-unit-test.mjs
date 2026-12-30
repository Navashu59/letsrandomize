#!/usr/bin/env node
/**
 * Long-term product contracts for /tools/never-have-i-ever-generator/.
 * Shared-file hashes are not pinned here.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PAGE_PATH = path.join(PUBLIC, 'tools/never-have-i-ever-generator/index.html');
const CANONICAL = 'https://letsrandomize.org/tools/never-have-i-ever-generator/';
const TITLE = 'Never Have I Ever Generator — Clean Questions';
const META = 'Generate 100 clean Never Have I Ever prompts for parties and icebreakers. Choose General, Funny, Travel, or Skills. Free, with no ads or sign-up.';
const HERO = 'Pick a Never Have I Ever statement for your next game. Choose a category, generate a prompt, and play with friends or family.';
const HUB_CARD = 'Random "Never Have I Ever" prompts for parties and icebreakers.';
const ONLINE_PLAY = 'To play over a video call or in a group chat, have one person generate a statement and share it with the group. Players can respond with a hand raise, an emoji, or a short message. Anyone can pass without explaining.';
const FAQS = [
  ['Can I choose an adult category?', 'No. All four categories contain general-audience prompts. There is no adult or spicy category.'],
  ['Can the same statement appear twice?', 'By default, no. Each statement in the selected category appears once before the deck reshuffles. Changing the category starts a new round. Turn off "No repeats in this round" to use random draws that can repeat.'],
  ['Can I submit my own statements?', 'No. Custom prompts are not supported.']
];
const REPLACEMENTS = {
  16: 'Never have I ever climbed a tree.',
  47: 'Never have I ever started talking on a video call without realizing I was muted.',
  48: 'Never have I ever tried to high-five someone and missed.',
  51: 'Never have I ever taken the wrong train or bus.',
  58: 'Never have I ever packed for a trip and forgotten something important.',
  77: 'Never have I ever learned to play a song by ear.'
};
const REMOVED = [
  'Never have I ever climbed a tree as an adult.',
  'Never have I ever joined a meeting with my microphone muted by mistake.',
  'Never have I ever had a sneezing fit in a silent place.',
  'Never have I ever missed a connecting flight.',
  'Never have I ever had a passport stamp from a country that no longer exists.',
  'Never have I ever learned a card trick.',
  "Never have I ever taught myself to solve a Rubik's Cube.",
  'Never have I ever laughed at a joke before I understood it.'
];
const OTHER_PAGES = [
  'truth-or-dare-generator',
  'would-you-rather-generator',
  'random-question-generator',
  'random-noun-generator',
  'random-adjective-generator',
  'random-card-picker',
  'random-decision-maker'
];
const H2S = [
  'How do I use the Never Have I Ever generator?',
  'How do you play Never Have I Ever?',
  'What makes a good Never Have I Ever question?',
  'Can I use it for kids, classrooms, or work?',
  'How do we keep the game comfortable?',
  'Will statements repeat?'
];

function loadGeneratorData() {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'assets/js/generator-data.js'), 'utf8'), context);
  return context.window.GeneratorData;
}

function flattenNeverHaveIEver(nhie) {
  const items = [];
  for (const category of ['general', 'funny', 'travel', 'skills']) {
    for (const prompt of nhie[category]) items.push({ category, prompt });
  }
  return items;
}

function flatten(value, acc = []) {
  if (Array.isArray(value)) value.forEach((item) => flatten(item, acc));
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => flatten(item, acc));
  else if (typeof value === 'string') acc.push(value);
  return acc;
}

function jsonLdBlocks(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]));
}

const html = fs.readFileSync(PAGE_PATH, 'utf8');
const hub = fs.readFileSync(path.join(PUBLIC, 'tools/index.html'), 'utf8');
const sitemap = fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8');
const content = JSON.parse(fs.readFileSync(path.join(PUBLIC, '_content/tools_never-have-i-ever-generator.json'), 'utf8'));
const promptJs = fs.readFileSync(path.join(PUBLIC, 'assets/js/prompt-generators.js'), 'utf8');
const data = loadGeneratorData();
const untouched = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/generator-data-untouched-keys.json'), 'utf8'));

assert.equal(html.includes('<title>' + TITLE + '</title>'), true);
assert.equal(html.includes('content="' + META + '" name="description"'), true);
assert.equal(html.includes('property="og:title"') && html.includes(TITLE), true);
assert.equal(html.includes('name="twitter:title"') && html.includes(TITLE), true);
assert.equal(html.includes(META), true);
assert.equal(html.includes('<h1>Never Have I Ever Generator</h1>'), true);
assert.equal(html.includes(HERO), true);
assert.equal(html.includes(ONLINE_PLAY), true);
assert.equal(hub.includes(HUB_CARD), true);
assert.match(sitemap, /never-have-i-ever-generator\/<\/loc>\s*<lastmod>2026-12-30<\/lastmod>/);
assert.equal((html.match(/Updated /g) || []).length, 1);
assert.equal(html.includes('<time datetime="2026-12-30">Updated Dec 30, 2026</time>'), true);
assert.equal(html.includes('Reviewed by Sam Parker'), true);
assert.equal(html.includes('"@type": "Article"'), true);
assert.equal(html.includes('"datePublished": "2026-02-28"'), true);
assert.equal(html.includes('"dateModified": "2026-12-30"'), true);
assert.equal(html.includes('"name": "Sam Parker"'), true);
assert.equal(html.includes('id="nhie-manual-copy"'), true);
assert.equal(html.includes('id="nhie-manual-copy-wrap"'), true);
assert.equal(html.includes('data-copy-target="result-content"'), true);
const staticMarkup = html.split('<script>\n(function () {')[0];
assert.equal(staticMarkup.includes('id="nhie-no-repeat"'), false);
assert.equal(html.includes('Each statement appears once before the deck reshuffles.'), true);
assert.equal(html.includes('No repeats in this round'), true);
assert.equal(html.includes('function isCurrentAction(generation, actionId)'), true);
assert.equal(html.includes('return generation === snapshotGeneration && actionId === uiActionSeq;'), true);
assert.equal(html.includes('if (!stillCurrent()) return false;'), true);
assert.equal(html.includes('if (!isCurrentAction(generation, actionId)) return;'), true);
assert.equal((html.match(/if \(!isCurrentAction\(generation, actionId\)\) return;/g) || []).length >= 4, true);
assert.equal(html.includes('failed for the previous statement'), false);
assert.equal(html.includes('deck = shuffleAvoiding(pool, displayedPrompt);'), true);
assert.equal((html.match(/deck = shuffleAvoiding\(pool, displayedPrompt\);/g) || []).length, 2);
assert.match(html, /generator-data\.js\?v=20261230b/);
assert.match(html, /prompt-generators\.js\?v=20261230b/);
assert.equal(html.includes('/assets/js/app.js?v=20261226'), true);
assert.equal(html.includes('/assets/css/style.css?v=20261229a'), true);
assert.equal(html.includes('/assets/js/random-engine.js?v=20260802'), true);
assert.equal(html.includes('work-safe'), false);
assert.equal(/\badult or spicy category\b/.test(html), true);

const blocks = jsonLdBlocks(html);
assert.equal(blocks.length, 2);
assert.deepEqual(blocks[0].map((node) => node['@type']), ['SoftwareApplication', 'BreadcrumbList', 'FAQPage']);
assert.equal(blocks[0][0].description, META);
assert.equal(blocks[0][0].name, TITLE);
assert.equal(blocks[1]['@type'], 'Article');
assert.equal(blocks[1].author.name, 'Sam Parker');
assert.equal(blocks[1].datePublished, '2026-02-28');
assert.equal(blocks[1].dateModified, '2026-12-30');

const visibleFaqs = [...html.matchAll(/<button class="faq-question">([\s\S]*?)<span class="faq-icon">/g)].map((match) => match[1].trim());
const visibleAnswers = [...html.matchAll(/<div class="faq-answer-inner">([\s\S]*?)<\/div>/g)].map((match) => match[1].trim());
assert.equal(visibleFaqs.length, 3);
assert.deepEqual(visibleFaqs, FAQS.map((item) => item[0]));
assert.deepEqual(visibleAnswers, FAQS.map((item) => item[1]));
const faqPage = blocks[0].find((node) => node['@type'] === 'FAQPage');
assert.equal(faqPage.mainEntity.length, 3);
faqPage.mainEntity.forEach((item, index) => {
  assert.equal(item.name, FAQS[index][0]);
  assert.equal(item.acceptedAnswer.text, FAQS[index][1]);
});

const h2s = [...html.matchAll(/<h2>([\s\S]*?)<\/h2>/g)].map((match) => match[1]);
for (const heading of H2S) assert.equal(h2s.includes(heading), true, heading);
assert.equal(html.includes('They can. Each click makes an independent random selection'), false);

assert.equal(content.title, TITLE);
assert.equal(content.meta_description, META);
assert.equal(content.h1, 'Never Have I Ever Generator');
assert.equal(content.intro, HERO);
assert.equal(content.software_application_description, META);
assert.deepEqual(content.internal_links.related_guides, []);
assert.equal(content.faq.length, 3);
content.faq.forEach((item, index) => {
  assert.equal(item.question, FAQS[index][0]);
  assert.equal(item.answer, FAQS[index][1]);
});
assert.equal(content.sections.length, 6);
content.sections.forEach((section, index) => assert.equal(section.h2, H2S[index]));
assert.equal(content.sections[1].content.includes(ONLINE_PLAY), true);

const items = flattenNeverHaveIEver(data.neverHaveIEver);
assert.equal(items.length, 100);
assert.equal(data.neverHaveIEver.general.length, 25);
assert.equal(data.neverHaveIEver.funny.length, 25);
assert.equal(data.neverHaveIEver.travel.length, 25);
assert.equal(data.neverHaveIEver.skills.length, 25);
items.forEach((item, index) => {
  const n = index + 1;
  assert.match(item.prompt, /^Never have I ever /);
  if (REPLACEMENTS[n]) assert.equal(item.prompt, REPLACEMENTS[n], 'prompt #' + n);
});
for (const removed of REMOVED) {
  assert.equal(items.some((item) => item.prompt === removed), false, removed);
}
assert.equal(new Set(items.map((item) => item.prompt.toLowerCase())).size, 100);
assert.equal(items.some((item) => /\b(?:sex|porn|alcohol|drugs?|suicide|weapon|naked)\b/i.test(item.prompt)), false);

const otherPools = flatten(data.questions).concat(flatten(data.wouldYouRather), flatten(data.truthOrDare));
for (const prompt of Object.values(REPLACEMENTS)) {
  assert.equal(otherPools.some((item) => item.toLowerCase() === prompt.toLowerCase()), false, prompt);
}

for (const key of ['questions', 'wouldYouRather', 'neverHaveIEver', 'nouns', 'adjectives']) {
  assert.equal(JSON.stringify(data[key]), JSON.stringify(untouched[key]), key + ' must stay value-identical to the fixture');
}

assert.match(promptJs, /slug === 'never-have-i-ever-generator'/);
assert.match(promptJs, /lookupNeverHaveIEverAdapter/);
assert.match(promptJs, /drawNeverHaveIEver/);
assert.match(promptJs, /notifyNeverHaveIEverGenerated/);
assert.match(promptJs, /shareNeverHaveIEver/);
assert.equal(promptJs.includes("else App.shareResult(currentResultText());"), true);
assert.match(promptJs, /if \(slug === 'would-you-rather-generator'\) return \[RandomEngine.randomPick\(promptPool\('wouldYouRather'\)\)\];/);
assert.match(promptJs, /slug === 'truth-or-dare-generator'/);

for (const slug of OTHER_PAGES) {
  const other = fs.readFileSync(path.join(PUBLIC, 'tools', slug, 'index.html'), 'utf8');
  assert.equal(other.includes('nhie-manual-copy'), false, slug);
  assert.equal(other.includes('LetsRandomizeNeverHaveIEver'), false, slug);
  assert.match(other, /prompt-generators\.js\?v=/);
}

console.log(JSON.stringify({
  result: 'pass',
  prompts: items.length,
  faqs: FAQS.length,
  canonical: CANONICAL
}, null, 2));
