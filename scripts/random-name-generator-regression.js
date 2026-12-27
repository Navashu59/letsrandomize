'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');

function loadEngine() {
  const context = {
    Uint32Array,
    Math,
    crypto: require('node:crypto').webcrypto
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/assets/js/random-engine.js'), 'utf8') + '\nthis.RandomEngine = RandomEngine;', context);
  return context.RandomEngine;
}

function loadApp() {
  const store = Object.create(null);
  const localStorage = {
    getItem(key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
    setItem(key, value) { store[key] = String(value); },
    removeItem(key) { delete store[key]; }
  };
  const document = {
    readyState: 'complete',
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getElementById() { return null; },
    createElement() {
      return {
        style: {},
        className: '',
        textContent: '',
        setAttribute() {},
        appendChild() {},
        addEventListener() {}
      };
    },
    addEventListener() {},
    head: { appendChild() {} },
    body: { appendChild() {} }
  };
  const window = {
    location: { pathname: '/tools/random-name-generator/' },
    localStorage,
    dataLayer: [],
    gtag() {},
    addEventListener() {}
  };
  const context = {
    window,
    document,
    localStorage,
    console,
    Date,
    JSON,
    Math,
    setTimeout,
    clearTimeout
  };
  context.window.window = context.window;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/assets/js/app.js'), 'utf8'), context);
  return { App: context.window.App, store, localStorage };
}

function uniqueCount(list) {
  return new Set(list).size;
}

function overlap(left, right) {
  const rightSet = new Set(right);
  return left.filter((item) => rightSet.has(item));
}

const engine = loadEngine();
const NAMES = engine.NAMES;

const expected = {
  male_first: 99,
  female_first: 102,
  last: 134,
  japanese_male_first: 50,
  japanese_female_first: 50,
  japanese_last: 60,
  spanish_male_first: 50,
  spanish_female_first: 50,
  spanish_last: 60
};

for (const [key, count] of Object.entries(expected)) {
  assert.equal(NAMES[key].length, count, key + ' count');
  assert.equal(uniqueCount(NAMES[key]), count, key + ' internal duplicates');
}
assert.equal(overlap(NAMES.male_first, NAMES.female_first).length, 0);
assert.equal(overlap(NAMES.japanese_male_first, NAMES.japanese_female_first).length, 0);
assert.equal(overlap(NAMES.spanish_male_first, NAMES.spanish_female_first).length, 0);
assert.equal(NAMES.japanese_first.length, 100);
assert.equal(NAMES.spanish_first.length, 100);
assert.equal(NAMES.japanese_first.join('\n'), NAMES.japanese_male_first.concat(NAMES.japanese_female_first).join('\n'));
assert.equal(NAMES.spanish_first.join('\n'), NAMES.spanish_male_first.concat(NAMES.spanish_female_first).join('\n'));

const nationalities = ['us', 'japanese', 'spanish'];
const types = ['full', 'first', 'last'];
const genders = ['any', 'male', 'female'];

for (const nationality of nationalities) {
  for (const type of types) {
    for (const gender of genders) {
      const result = engine.generateNameBatch({
        type,
        gender,
        nationality,
        count: 50,
        noDuplicates: true
      });
      assert.equal(result.names.length, 50, nationality + ' ' + type + ' ' + gender + ' length');
      assert.equal(uniqueCount(result.names), 50, nationality + ' ' + type + ' ' + gender + ' unique');
      assert.equal(result.requestedCount, 50);
      assert.equal(result.actualCount, 50);
      assert.equal(result.capped, false);
      assert.ok(result.poolSize >= 50);
    }
  }
}

const cappedFirst = engine.generateNameBatch({
  type: 'first',
  gender: 'male',
  nationality: 'japanese',
  count: 999,
  noDuplicates: true
});
assert.equal(cappedFirst.poolSize, 50);
assert.equal(cappedFirst.actualCount, 50);
assert.equal(cappedFirst.names.length, 50);
assert.equal(uniqueCount(cappedFirst.names), 50);
assert.equal(cappedFirst.capped, true);
assert.equal(cappedFirst.requestedCount, 999);

const cappedFemale = engine.generateNameBatch({
  type: 'first',
  gender: 'female',
  nationality: 'spanish',
  count: 999,
  noDuplicates: true
});
assert.equal(cappedFemale.poolSize, 50);
assert.equal(cappedFemale.actualCount, 50);
assert.equal(cappedFemale.capped, true);

const withReplacement = engine.generateNameBatch({
  type: 'first',
  gender: 'male',
  nationality: 'japanese',
  count: 80,
  noDuplicates: false
});
assert.equal(withReplacement.names.length, 80);
assert.equal(withReplacement.capped, false);

const maleJp = engine.generateNameBatch({
  type: 'first',
  gender: 'male',
  nationality: 'japanese',
  count: 50,
  noDuplicates: true
});
assert.ok(maleJp.names.every((name) => NAMES.japanese_male_first.includes(name)));
const femaleEs = engine.generateNameBatch({
  type: 'first',
  gender: 'female',
  nationality: 'spanish',
  count: 50,
  noDuplicates: true
});
assert.ok(femaleEs.names.every((name) => NAMES.spanish_female_first.includes(name)));

const { App, localStorage } = loadApp();
assert.equal(typeof App.addToHistory, 'function');

const fiftyNames = Array.from({ length: 50 }, (_, i) => 'GivenName' + String(i).padStart(2, '0') + ' Surname' + String(i).padStart(2, '0'));
const fiftyJoined = fiftyNames.join(', ');
assert.ok(fiftyJoined.length > 200, '50-name fixture must exceed the default 200-char cap');
assert.ok(fiftyJoined.length < 2000, '50-name fixture must fit in the 2000-char cap');

App.addToHistory(fiftyJoined);
let history = JSON.parse(localStorage.getItem('lr_history__tools_random-name-generator_'));
assert.equal(history[0].value.length, 200);
assert.equal(history[0].value, fiftyJoined.substring(0, 200));

App.addToHistory(fiftyJoined, 2000);
history = JSON.parse(localStorage.getItem('lr_history__tools_random-name-generator_'));
assert.equal(history[0].value, fiftyJoined);

App.addToHistory('x'.repeat(2500), 5000);
history = JSON.parse(localStorage.getItem('lr_history__tools_random-name-generator_'));
assert.equal(history[0].value.length, 2000);

App.addToHistory('short', 'nope');
history = JSON.parse(localStorage.getItem('lr_history__tools_random-name-generator_'));
assert.equal(history[0].value, 'short');

for (let i = 0; i < 12; i += 1) App.addToHistory('entry-' + i, 2000);
history = JSON.parse(localStorage.getItem('lr_history__tools_random-name-generator_'));
assert.equal(history.length, 10);
assert.equal(history[0].value, 'entry-11');

const page = fs.readFileSync(path.join(ROOT, 'public/tools/random-name-generator/index.html'), 'utf8');
const writersGuide = fs.readFileSync(path.join(ROOT, 'public/guides/random-name-generators-for-writers/index.html'), 'utf8');
const sitemap = fs.readFileSync(path.join(ROOT, 'public/sitemap.xml'), 'utf8');
const wheel = fs.readFileSync(path.join(ROOT, 'public/tools/spin-the-wheel/index.html'), 'utf8');
const toolsHub = fs.readFileSync(path.join(ROOT, 'public/tools/index.html'), 'utf8');

assert.match(page, /<title>Random Name Generator - First, Last &amp; Full Names<\/title>/);
assert.match(page, /<h1>Random Name Generator<\/h1>/);
assert.match(page, /<link rel="canonical" href="https:\/\/letsrandomize.org\/tools\/random-name-generator\/">/);
assert.match(page, /"datePublished":"2026-02-14"/);
assert.match(page, /<time datetime="2026-12-27">Content updated Dec 27, 2026<\/time>/);
assert.match(page, /Content updated Dec 27, 2026/);
assert.match(page, /"dateModified":"2026-12-27"/);
assert.match(sitemap, /<loc>https:\/\/letsrandomize.org\/tools\/random-name-generator\/<\/loc>\s*<lastmod>2026-12-27<\/lastmod>/);
assert.match(sitemap, /<loc>https:\/\/letsrandomize.org\/guides\/random-name-generators-for-writers\/<\/loc>\s*<lastmod>2026-12-27<\/lastmod>/);
assert.match(page, /\/assets\/js\/random-engine\.js\?v=20261227/);
assert.match(page, /\/assets\/js\/app\.js\?v=20261227/);

const faqJson = JSON.parse(page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
const faqPage = faqJson.find((block) => block['@type'] === 'FAQPage');
assert.ok(faqPage);
for (const question of faqPage.mainEntity) {
  assert.equal(question.name.includes('▼'), false, 'FAQ schema question still contains a chevron: ' + question.name);
  assert.equal(/advertising/i.test(question.name + ' ' + question.acceptedAnswer.text), false);
}
assert.equal(/advertising/i.test(page), false);
assert.equal((page.match(/▼/g) || []).length, 6);
assert.match(page, /faq-chevron/);

for (const token of ['99', '102', '134', '50', '60']) {
  assert.ok(page.includes(token), 'page missing dataset number ' + token);
}
assert.match(page, /99 male given names, 102 female given names, 134 surnames/);
assert.match(page, /50 male given names, 50 female given names, 60 surnames/);
assert.match(page, /Japanese lists have 50 male given names, 50 female given names, and 60 surnames/);
assert.match(page, /Spanish lists have the same 50 \/ 50 \/ 60 counts/);

assert.match(wheel, /<h3>Random Name Generator<\/h3>/);
assert.match(wheel, /<p>Generate new first, last, or full names by name set\.<\/p>/);
assert.equal(wheel.includes('Random Name Picker'), false);
assert.match(toolsHub, /Generate random first, last, or full names across US\/UK, Japanese, and Spanish name sets with gender and no-repeat options\./);

assert.match(writersGuide, /<title>Random Name Generators for Writers: Tools and Naming Methods<\/title>/);
assert.match(writersGuide, /<meta name="description" content="A writer's guide to random name generators: when example-name tools help, when historical research matters, and how to keep a spare-name shortlist\.">/);
assert.match(writersGuide, /<link rel="canonical" href="https:\/\/letsrandomize.org\/guides\/random-name-generators-for-writers\/">/);
assert.match(writersGuide, /<h1>Random Name Generators for Writers<\/h1>/);
assert.match(writersGuide, /"datePublished": "2026-02-14"/);
assert.match(writersGuide, /"dateModified": "2026-12-27"/);
assert.match(writersGuide, /<time datetime="2026-12-27">Updated Dec 27, 2026<\/time>/);
assert.match(writersGuide, /Updated: <time datetime="2026-12-27">December 27, 2026<\/time>/);
assert.match(writersGuide, /Published: <time datetime="2026-02-14">February 14, 2026<\/time>/);
assert.equal((writersGuide.match(/50 male given names, 50 female given names, and 60 surnames/g) || []).length, 2);
assert.match(writersGuide, /99 male given names, 102 female given names, and 134 surnames/);
assert.match(writersGuide, /Batch size is 1, 3, 5, 10, 15, 20, 30, or 50/);
assert.match(writersGuide, /Choose 1, 3, 5, 10, 15, 20, 30, or 50 names per batch/);
assert.match(writersGuide, /No duplicates in batch is on by default/);
assert.match(writersGuide, /gender filter applies to first and full names in the US \/ UK, Japanese, and Spanish sets/);
assert.equal(writersGuide.includes('20 given names and 20 surnames'), false);
assert.equal(writersGuide.includes('1, 3, 5, 10, 15, or 20'), false);
assert.equal(writersGuide.includes('gender filter unavailable'), false);
assert.equal(writersGuide.includes('unavailable for the Japanese and Spanish sets'), false);
assert.equal(/advertising/i.test(writersGuide), false);

const writersFaqJson = JSON.parse(writersGuide.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
const writersFaqPage = writersFaqJson.find((block) => block['@type'] === 'FAQPage');
assert.ok(writersFaqPage);
const writersFaqText = writersFaqPage.mainEntity.map((question) => question.name + ' ' + question.acceptedAnswer.text).join('\n');
assert.match(writersFaqText, /Yes for first and full names/);
assert.match(writersFaqText, /Choose 1, 3, 5, 10, 15, 20, 30, or 50 names per batch/);
assert.match(writersFaqText, /No duplicates in batch is on by default/);
assert.equal(writersFaqText.includes('1, 3, 5, 10, 15, or 20'), false);
assert.equal(writersFaqText.includes('unavailable for surnames and for the Japanese and Spanish sets'), false);

const sandboxDiff = execSync('git diff --name-only origin/main -- public/pro-preview-sandbox', {
  cwd: ROOT,
  encoding: 'utf8'
}).trim();
assert.equal(sandboxDiff, '', 'public/pro-preview-sandbox/ must stay untouched');

console.log('Random name generator regression tests passed.');
