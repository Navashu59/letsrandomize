#!/usr/bin/env node
/**
 * Long-term product contracts for /tools/random-username-generator/.
 * Shared-file hashes are not pinned here.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PAGE_PATH = path.join(PUBLIC, 'tools/random-username-generator/index.html');
const CANONICAL = 'https://letsrandomize.org/tools/random-username-generator/';
const TITLE = 'Random Username Generator';
const META = 'Generate up to 20 random usernames at once. Choose Gaming, Professional, or Cute styles, with optional numbers and separators. Free, with no ads.';
const HERO = 'Create random usernames for gaming, social media, or professional accounts. Choose a style and generate instantly.';
const NOTE = 'This generator does not check live platform availability. Character limits and allowed separators vary by platform. Avoid including real names or personal details in public handles.';
const FAQS = [
  ['What username styles are available?', 'We offer three styles: Gaming (bold, action-oriented names like ShadowViper99), Professional (clean names like ClearMind42), and Cute (playful names like FluffyBunny23). Each draws from curated word lists tailored to that style.'],
  ['Can I include numbers in the username?', 'Yes. You can toggle numbers on or off using the dropdown. When enabled, a 1–3 digit number is appended, which increases the number of possible combinations.'],
  ['How many usernames can I generate at once?', 'You can generate 1, 5, 10, or 20 usernames in a single batch. Each username is independently generated using different random word combinations, and duplicates within a batch are prevented.'],
  ['Will these usernames be available on social media?', 'This generator does not check live platform availability. Character limits and allowed separators vary by platform, so check your preferred site directly before signing up.']
];
const GAMING_ADJECTIVES = ['Shadow','Dark','Storm','Fire','Iron','Steel','Frost','Crimson','Toxic','Savage','Phantom','Silent','Rapid','Neon','Chaos','Venom','Blaze','Brutal','Cyber','Thunder','Night','Rogue','Cosmic','Mystic','Arcane','Primal','Lethal','Fierce','Fury','Doom','Alpha','Omega','Nova','Hyper','Ultra','Ghost','Wraith','Dread','Blood','Void'];
const GAMING_NOUNS = ['Viper','Wolf','Dragon','Knight','Reaper','Hawk','Phoenix','Titan','Blade','Sniper','Ranger','Hunter','Ninja','Warrior','Slayer','Striker','Raider','Demon','Beast','Panther','Eagle','Falcon','Cobra','Lion','Raven','Lynx','Sabre','Warden','Sentinel','Gladiator','Berserker','Assassin','Spartan','Paladin','Crusader','Serpent','Scorpion','Jaguar','Tiger','Mantis'];
const CUTE_ADJECTIVES = ['Fluffy','Tiny','Happy','Lucky','Snuggly','Bubbly','Sparkly','Dreamy','Cozy','Sunny','Sweet','Jolly','Fuzzy','Peachy','Dainty','Lovely','Perky','Giggly','Peppy','Bouncy','Cuddly','Rosy','Merry','Gentle','Twinkly','Zippy','Whimsy','Breezy','Glowy','Witty','Honey','Sugar','Silky','Velvet','Daisy','Cherry','Misty','Angel','Star','Cloud'];
const CUTE_NOUNS = ['Bunny','Kitten','Panda','Puppy','Bear','Fox','Otter','Penguin','Duckling','Lamb','Deer','Robin','Sprout','Peach','Cookie','Muffin','Cupcake','Berry','Blossom','Petal','Button','Bubble','Noodle','Pickle','Dumpling','Marshmallow','Honeybee','Ladybug','Firefly','Starling','Sparrow','Chipmunk','Hedgehog','Hamster','Piglet','Fawn','Dove','Clover','Dewdrop','Jellybean'];
const PROFESSIONAL_ADJECTIVES = ['Clear','Swift','Prime','True','Bright','Smart','Noble','Peak','Deep','Sharp','Keen','Bold','Pure','Wise','Calm','Grand','Fresh','Vital','Solid','Elite','Civic','Fair','Vast','Open','Active','Global','Modern','Agile','Steady','Direct','Focal','Lucid','Sage','Deft','Apt','Firm','Key','Chief','Lead'];
const PROFESSIONAL_NOUNS = ['Mind','Path','Edge','Code','Byte','Link','Node','Plan','View','Line','Arch','Port','Grid','Lens','Flux','Axis','Gate','Wave','Craft','Logic','Beacon','Bridge','Forge','Haven','Summit','Vertex','Cipher','Matrix','Nexus','Scope','Pulse','Vector','Prism','Core','Atlas','Orbit','Quartz','Signal','Spark','Method'];
const OVERCLAIM_PATTERNS = [
  /unique random usernames/i,
  /much more likely to be available/i,
  /high likelihood of being available/i,
  /Create unique usernames/i,
  /uniquely generated/i,
  /append numbers for uniqueness/i,
  /2-3 digit/i,
  /2–3 digit/i
];

function jsonLdBlocks(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]));
}

function extractArray(html, style, key) {
  const styleBlock = html.match(new RegExp(style + ':\\s*\\{[\\s\\S]*?\\n\\s*\\}'));
  assert.ok(styleBlock, style + ' word block');
  const match = styleBlock[0].match(new RegExp(key + ":\\s*\\[([^\\]]+)\\]"));
  assert.ok(match, style + '.' + key);
  return [...match[1].matchAll(/'([^']+)'/g)].map((item) => item[1]);
}

function formatUsername(adj, noun, separator, number) {
  const num = number == null ? '' : String(number);
  if (separator === 'none') {
    return adj.charAt(0).toUpperCase() + adj.slice(1) + noun.charAt(0).toUpperCase() + noun.slice(1) + num;
  }
  return adj.toLowerCase() + separator + noun.toLowerCase() + (num ? separator + num : '');
}

const html = fs.readFileSync(PAGE_PATH, 'utf8');
const sitemap = fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8');
const sitemapNotIndexed = fs.readFileSync(path.join(PUBLIC, 'sitemap-not-indexed.xml'), 'utf8');
const engine = fs.readFileSync(path.join(PUBLIC, 'assets/js/random-engine.js'), 'utf8');
const appJs = fs.readFileSync(path.join(PUBLIC, 'assets/js/app.js'), 'utf8');
const toolsHub = fs.readFileSync(path.join(PUBLIC, 'tools/index.html'), 'utf8');

assert.equal(html.includes('<title>' + TITLE + '</title>'), true);
assert.equal(html.includes('<meta name="description" content="' + META + '">'), true);
assert.equal(html.includes('<meta property="og:title" content="' + TITLE + '">'), true);
assert.equal(html.includes('<meta name="twitter:title" content="' + TITLE + '">'), true);
assert.equal(html.includes('<meta property="og:description" content="' + META + '">'), true);
assert.equal(html.includes('<meta name="twitter:description" content="' + META + '">'), true);
assert.equal(html.includes('<h1>Random Username Generator</h1>'), true);
assert.equal(html.includes(HERO), true);
assert.equal(html.includes(NOTE), true);
assert.equal(html.includes('<link rel="canonical" href="' + CANONICAL + '">'), true);
assert.match(sitemap, /random-username-generator\/<\/loc>\s*<lastmod>2026-12-31<\/lastmod>/);
assert.match(sitemapNotIndexed, /random-username-generator\/<\/loc>\s*<lastmod>2026-03-04<\/lastmod>/);
assert.equal(html.includes('<time datetime="2026-12-31">Updated Dec 31, 2026</time>'), true);
assert.equal(html.includes('Reviewed by Sam Parker &middot; Updated December 2026'), true);
assert.equal(html.includes('Reviewed by Sam Parker'), true);
assert.equal(html.includes('"datePublished":"2026-02-14"'), true);
assert.equal(html.includes('"dateModified":"2026-12-31"'), true);
assert.equal(html.includes('"datePublished":"2025-02-01"'), true);
assert.equal(html.includes('"headline":"Random Username Generator"'), true);
assert.equal(html.includes('"name": "Sam Parker"'), true);
assert.equal(html.includes('id="username-manual-copy"'), true);
assert.equal(html.includes('id="username-manual-copy-wrap"'), true);
assert.equal(html.includes('id="copy-all-btn"'), true);
assert.equal(html.includes('data-copy-target="result-content"'), false);
assert.equal(html.includes('App.shareResult'), false);
assert.equal(html.includes('function isCurrentAction(generation, actionId)'), true);
assert.equal(html.includes('return generation === snapshotGeneration && actionId === uiActionSeq;'), true);
assert.equal(html.includes('if (!stillCurrent()) return false;'), true);
assert.equal(html.includes('if (!isCurrentAction(generation, actionId)) return;'), true);
assert.equal((html.match(/if \(!isCurrentAction\(generation, actionId\)\) return;/g) || []).length >= 4, true);
assert.equal(html.includes('currentUsernames = usernames.slice();'), true);
assert.equal(html.includes('resultContent.textContent'), false);
assert.equal(html.includes("copy_target: copyTarget"), true);
assert.equal(html.includes('/assets/js/app.js?v=20261226'), true);
assert.equal(html.includes('/assets/css/style.css?v=20261229a'), true);
assert.equal(html.includes('/assets/js/random-engine.js?v=20260724'), true);
assert.equal(html.includes('Browse the list, copy one or all usernames, and sign up on your favorite platform.'), true);
assert.equal(html.includes('Each is randomly generated from the word lists.'), true);
assert.equal(html.includes('whether to append numbers to increase the number of possible combinations.'), true);

for (const pattern of OVERCLAIM_PATTERNS) {
  assert.equal(pattern.test(html), false, 'overclaim remains: ' + pattern);
}
assert.equal(/unique/i.test(html.replace(/duplicates within a batch are prevented/g, '')), false);

const blocks = jsonLdBlocks(html);
assert.equal(blocks.length, 1);
assert.deepEqual(blocks[0].map((node) => node['@type']), ['SoftwareApplication', 'BreadcrumbList', 'FAQPage', 'Article']);
assert.equal(blocks[0][0].description, META);
assert.equal(blocks[0][0].name, TITLE);
assert.equal(blocks[0][0].datePublished, '2026-02-14');
assert.equal(blocks[0][0].dateModified, '2026-12-31');
assert.equal(blocks[0][3].headline, TITLE);
assert.equal(blocks[0][3].author.name, 'Sam Parker');
assert.equal(blocks[0][3].datePublished, '2025-02-01');
assert.equal(blocks[0][3].dateModified, '2026-12-31');

const visibleFaqs = [...html.matchAll(/<button class="faq-question">([\s\S]*?)<span class="faq-icon">/g)].map((match) => match[1].trim());
const visibleAnswers = [...html.matchAll(/<div class="faq-answer-inner">([\s\S]*?)<\/div>/g)].map((match) => match[1].trim());
assert.equal(visibleFaqs.length, 4);
assert.deepEqual(visibleFaqs, FAQS.map((item) => item[0]));
assert.deepEqual(visibleAnswers, FAQS.map((item) => item[1]));
const faqPage = blocks[0].find((node) => node['@type'] === 'FAQPage');
assert.equal(faqPage.mainEntity.length, 4);
faqPage.mainEntity.forEach((item, index) => {
  assert.equal(item.name, FAQS[index][0]);
  assert.equal(item.acceptedAnswer.text, FAQS[index][1]);
});
assert.equal(visibleAnswers[1].includes('1–3 digit'), true);
assert.equal(faqPage.mainEntity[1].acceptedAnswer.text.includes('1–3 digit'), true);

assert.deepEqual(extractArray(html, 'gaming', 'adjectives'), GAMING_ADJECTIVES);
assert.deepEqual(extractArray(html, 'gaming', 'nouns'), GAMING_NOUNS);
assert.deepEqual(extractArray(html, 'cute', 'adjectives'), CUTE_ADJECTIVES);
assert.deepEqual(extractArray(html, 'cute', 'nouns'), CUTE_NOUNS);
assert.deepEqual(extractArray(html, 'professional', 'adjectives'), PROFESSIONAL_ADJECTIVES);
assert.deepEqual(extractArray(html, 'professional', 'nouns'), PROFESSIONAL_NOUNS);
assert.equal(PROFESSIONAL_ADJECTIVES.length, 39);
assert.equal(PROFESSIONAL_NOUNS.length, 40);
assert.equal(PROFESSIONAL_ADJECTIVES.includes('Core'), false);
assert.equal(PROFESSIONAL_NOUNS.filter((word) => word === 'Core').length, 1);
assert.equal(GAMING_ADJECTIVES.length, 40);
assert.equal(GAMING_NOUNS.length, 40);
assert.equal(CUTE_ADJECTIVES.length, 40);
assert.equal(CUTE_NOUNS.length, 40);

const doubled = [];
for (const separator of ['none', '_', '-', '.']) {
  for (const adj of PROFESSIONAL_ADJECTIVES) {
    for (const noun of PROFESSIONAL_NOUNS) {
      const camel = formatUsername(adj, noun, separator, '');
      const numbered = formatUsername(adj, noun, separator, 42);
      for (const value of [camel, numbered]) {
        if (/corecore/i.test(value.replace(/[_\-.]/g, '')) && /core/i.test(adj) && /core/i.test(noun)) {
          doubled.push(value);
        }
        assert.equal(/^(?:corecore|core_core(?:_\d+)?|core-core(?:-\d+)?|core\.core(?:\.\d+)?)$/i.test(value), false, value);
      }
    }
  }
}
assert.deepEqual(doubled, []);

assert.equal(engine.includes('randomInt'), true);
assert.equal(engine.includes('randomPick'), true);
assert.equal(appJs.includes('function shareResult(text, title)'), true);
assert.equal(toolsHub.includes('Create unique usernames in gamer, professional, cute, or funny styles.'), true);

console.log(JSON.stringify({
  result: 'pass',
  faqs: FAQS.length,
  professional: [PROFESSIONAL_ADJECTIVES.length, PROFESSIONAL_NOUNS.length],
  canonical: CANONICAL
}, null, 2));
