#!/usr/bin/env node
/**
 * Long-term product contracts for /tools/truth-or-dare-generator/.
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
const PAGE_PATH = path.join(PUBLIC, 'tools/truth-or-dare-generator/index.html');
const CANONICAL = 'https://letsrandomize.org/tools/truth-or-dare-generator/';
const TITLE = 'Truth or Dare Generator — Clean Random Questions & Dares';
const META = 'Generate 119 clean Truth or Dare prompts for friends, family, and parties. Choose Truth, Dare, or mixed, with no repeats by default. Free, no ads or sign-up.';
const HERO = 'Draw a clean Truth or Dare prompt for friends, family, or parties. Choose a prompt type and group; free, with no ads or sign-up.';
const HUB_CARD = 'Clean random Truth or Dare prompts for friends, family, and parties. Free, no sign-up.';
const ONLINE_PLAY = 'To play over Zoom, Discord, or a group chat, have one person generate each prompt and review it before sending it with Copy or Share. Players take turns answering, doing the dare, or passing. Some dares need paper or nearby objects; skip those or adapt them by pretending.';
const INTERNAL_LINKS = 'For statements about past experiences, try the Never Have I Ever Generator. To use your own reviewed prompts, put them on Spin the Wheel.';
const FAQS = [
  ['Can I choose only truths or only dares?', 'Yes. Choose Truth only, Dare only, or the mixed setting.'],
  ['Can players skip a prompt?', 'Yes. Passing should always be allowed.'],
  ['Are the prompts clean and suitable for every group?', 'The prompts are written for a general audience, but they may not suit every age, culture, or group. There is no adult category. Preview them for children and skip anything that does not suit your group.'],
  ['Will prompts repeat in the same round?', 'By default, no. Each prompt in your selected type and group appears once before the deck reshuffles. Changing either filter starts a new round. Turn off "No repeats in this round" to use random draws that can repeat.'],
  ['Are the dares checked for every situation?', 'No. Use your judgment and skip any prompt that is unsafe or inappropriate in your setting.']
];
const REPLACEMENTS = {
  77: 'Dare: Introduce yourself as a famous explorer for 10 seconds.',
  80: 'Dare: Tell a three-sentence story about a lost sock.',
  110: 'Dare: Pretend to be a robot setting an imaginary dinner table for 10 seconds.',
  118: 'Dare: Count from 1 to 10, alternating between a whisper and a normal speaking voice.',
  119: 'Dare: Mime opening a present and pretending it contains something surprising.'
};
const REMOVED = [
  'Dare: Speak in a whisper for the next two rounds.',
  'Dare: Act out a scene from a movie without using words.',
  'Dare: Do a robot version of a family hug.',
  'Dare: Speak in a monotone voice for the next two sentences.',
  "Dare: Do a dramatic yawn and say 'I'm ready for bed'."
];
const OTHER_PAGES = [
  'never-have-i-ever-generator',
  'would-you-rather-generator',
  'random-question-generator',
  'random-noun-generator',
  'random-adjective-generator',
  'random-card-picker',
  'random-decision-maker'
];
const H2S = [
  'How does the Truth or Dare generator work?',
  'How do you play Truth or Dare?',
  'What makes a truth question appropriate?',
  'What makes a dare low-risk?',
  'Can I use this with kids, students, or coworkers?',
  'How do we keep the game comfortable?',
  'When should I choose Truth or Dare?'
];

function loadGeneratorData() {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'assets/js/generator-data.js'), 'utf8'), context);
  return context.window.GeneratorData;
}

function flattenTruthOrDare(tod) {
  const items = [];
  for (const group of ['general', 'friends', 'family']) {
    for (const type of ['truth', 'dare']) {
      for (const prompt of tod[group][type]) items.push({ group, type, prompt });
    }
  }
  return items;
}

function jsonLdBlocks(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]));
}

const html = fs.readFileSync(PAGE_PATH, 'utf8');
const hub = fs.readFileSync(path.join(PUBLIC, 'tools/index.html'), 'utf8');
const sitemap = fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8');
const content = JSON.parse(fs.readFileSync(path.join(PUBLIC, '_content/tools_truth-or-dare-generator.json'), 'utf8'));
const promptJs = fs.readFileSync(path.join(PUBLIC, 'assets/js/prompt-generators.js'), 'utf8');
const data = loadGeneratorData();
const untouched = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/generator-data-untouched-keys.json'), 'utf8'));

assert.equal(html.includes('<title>' + TITLE.replace(/&/g, '&amp;') + '</title>'), true);
assert.equal(html.includes('content="' + META + '" name="description"'), true);
assert.equal(html.includes('property="og:title"') && html.includes(TITLE.replace(/&/g, '&amp;')), true);
assert.equal(html.includes('name="twitter:title"'), true);
assert.equal(html.includes(META), true);
assert.equal(html.includes('<h1>Truth or Dare Generator</h1>'), true);
assert.equal(html.includes(HERO), true);
assert.equal(html.includes(ONLINE_PLAY), true);
assert.equal(html.includes('href="/tools/never-have-i-ever-generator/"'), true);
assert.equal(html.includes('href="/tools/spin-the-wheel/"'), true);
assert.equal(html.includes('Each result starts with Truth: or Dare:'), true);
assert.equal(html.includes('Clean, spicy, or couples mode.'), false);
assert.equal(hub.includes(HUB_CARD), true);
assert.equal(hub.includes('Clean, spicy, or couples mode.'), false);
assert.match(sitemap, /truth-or-dare-generator\/<\/loc>\s*<lastmod>2026-12-30<\/lastmod>/);
assert.equal((html.match(/Updated /g) || []).length, 1);
assert.equal(html.includes('<time datetime="2026-12-30">Updated Dec 30, 2026</time>'), true);
assert.equal(html.includes('Reviewed by Sam Parker'), true);
assert.equal(html.includes('"@type": "Article"'), false);
assert.equal(html.includes('datePublished'), false);
assert.equal(html.includes('dateModified'), false);
assert.equal(html.includes('id="tod-manual-copy"'), true);
assert.equal(html.includes('id="tod-manual-copy-wrap"'), true);
assert.equal(html.includes('data-copy-target="result-content"'), true);
const staticMarkup = html.split('<script>\n(function () {')[0];
assert.equal(staticMarkup.includes('id="tod-no-repeat"'), false);
assert.equal(html.includes('Each prompt appears once before the deck reshuffles.'), true);
assert.equal(html.includes('No repeats in this round'), true);
assert.equal(html.includes('if (actionId !== uiActionSeq) return;'), true);
assert.equal(html.includes('deck = shuffleAvoiding(pool, displayedPrompt);'), true);
assert.equal((html.match(/deck = shuffleAvoiding\(pool, displayedPrompt\);/g) || []).length, 2);
assert.match(html, /generator-data\.js\?v=20261230a/);
assert.match(html, /prompt-generators\.js\?v=20261230a/);
assert.equal(html.includes('/assets/js/app.js?v=20261226'), true);
assert.equal(html.includes('/assets/css/style.css?v=20261229a'), true);
assert.equal(html.includes('/assets/js/random-engine.js?v=20260802'), true);

const blocks = jsonLdBlocks(html);
assert.equal(blocks.length, 1);
assert.deepEqual(blocks[0].map((node) => node['@type']), ['SoftwareApplication', 'BreadcrumbList', 'FAQPage']);
assert.equal(blocks[0][0].description, META);
assert.equal(blocks[0][0].dateModified, undefined);
assert.equal(blocks[0][0].name, TITLE);

const visibleFaqs = [...html.matchAll(/<button class="faq-question">([\s\S]*?)<span class="faq-icon">/g)].map((match) => match[1].trim());
const visibleAnswers = [...html.matchAll(/<div class="faq-answer-inner">([\s\S]*?)<\/div>/g)].map((match) => match[1].trim());
assert.equal(visibleFaqs.length, 5);
assert.deepEqual(visibleFaqs, FAQS.map((item) => item[0]));
assert.deepEqual(visibleAnswers, FAQS.map((item) => item[1]));
const faqPage = blocks[0].find((node) => node['@type'] === 'FAQPage');
assert.equal(faqPage.mainEntity.length, 5);
faqPage.mainEntity.forEach((item, index) => {
  assert.equal(item.name, FAQS[index][0]);
  assert.equal(item.acceptedAnswer.text, FAQS[index][1]);
});

const h2s = [...html.matchAll(/<h2>([\s\S]*?)<\/h2>/g)].map((match) => match[1]);
for (const heading of H2S) assert.equal(h2s.includes(heading), true, heading);
assert.equal(html.includes('Skip dares involving driving, heights, fire, water, food allergies, medication, alcohol'), true);
assert.equal(html.includes('anyone may pass, anyone may request a new prompt'), true);

assert.equal(content.title, TITLE);
assert.equal(content.meta_description, META);
assert.equal(content.h1, 'Truth or Dare Generator');
assert.equal(content.intro, HERO);
assert.equal(content.software_application_description, META);
assert.deepEqual(content.internal_links.related_guides, []);
assert.equal(content.faq.length, 5);
content.faq.forEach((item, index) => {
  assert.equal(item.question, FAQS[index][0]);
  assert.equal(item.answer, FAQS[index][1]);
});
assert.equal(content.sections.length, 7);
content.sections.forEach((section, index) => assert.equal(section.h2, H2S[index]));
assert.equal(content.sections[1].content.includes(ONLINE_PLAY), true);
assert.equal(content.sections[6].content.includes('Never Have I Ever Generator'), true);
assert.equal(content.sections[6].content.includes('Spin the Wheel'), true);

const items = flattenTruthOrDare(data.truthOrDare);
assert.equal(items.length, 119);
assert.equal(data.truthOrDare.general.truth.length, 20);
assert.equal(data.truthOrDare.general.dare.length, 20);
assert.equal(data.truthOrDare.friends.truth.length, 20);
assert.equal(data.truthOrDare.friends.dare.length, 20);
assert.equal(data.truthOrDare.family.truth.length, 20);
assert.equal(data.truthOrDare.family.dare.length, 19);
assert.equal(items.filter((item) => item.type === 'truth').length, 60);
assert.equal(items.filter((item) => item.type === 'dare').length, 59);
items.forEach((item, index) => {
  const n = index + 1;
  assert.match(item.prompt, /^(Truth|Dare): /);
  if (REPLACEMENTS[n]) assert.equal(item.prompt, REPLACEMENTS[n], 'prompt #' + n);
});
for (const removed of REMOVED) {
  assert.equal(items.some((item) => item.prompt === removed), false, removed);
}
assert.equal(new Set(items.map((item) => item.prompt.toLowerCase())).size, 119);
assert.equal(items.some((item) => /\b(?:sex|porn|alcohol|drugs?|suicide|weapon|naked)\b/i.test(item.prompt)), false);

for (const key of ['questions', 'wouldYouRather', 'neverHaveIEver', 'nouns', 'adjectives']) {
  assert.equal(JSON.stringify(data[key]), JSON.stringify(untouched[key]), key + ' must stay value-identical');
}

assert.match(promptJs, /slug === 'truth-or-dare-generator'/);
assert.match(promptJs, /lookupTruthOrDareAdapter/);
assert.match(promptJs, /drawTruthOrDare/);
assert.match(promptJs, /notifyTruthOrDareGenerated/);
assert.match(promptJs, /shareTruthOrDare/);
assert.equal(promptJs.includes("else App.shareResult(currentResultText());"), true);
assert.match(promptJs, /if \(slug === 'never-have-i-ever-generator'\) return \[RandomEngine.randomPick\(promptPool\('neverHaveIEver'\)\)\];/);
assert.match(promptJs, /if \(slug === 'would-you-rather-generator'\) return \[RandomEngine.randomPick\(promptPool\('wouldYouRather'\)\)\];/);

for (const slug of OTHER_PAGES) {
  const other = fs.readFileSync(path.join(PUBLIC, 'tools', slug, 'index.html'), 'utf8');
  assert.equal(other.includes('tod-manual-copy'), false, slug);
  assert.equal(other.includes('LetsRandomizeTruthOrDare'), false, slug);
  assert.match(other, /prompt-generators\.js\?v=/);
}

console.log(JSON.stringify({
  result: 'pass',
  prompts: items.length,
  faqs: FAQS.length,
  canonical: CANONICAL
}, null, 2));
