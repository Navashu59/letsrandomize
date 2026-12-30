#!/usr/bin/env node
/**
 * Vocabulary, grammar, classification, and page checks for
 * /tools/random-sentence-generator/. Reads RandomEngine.WORDS dynamically.
 * Shared-file hashes are not pinned here. app.js and style.css are checked by
 * scripts/check-asset-versions.mjs against scripts/baselines/asset-versions.json.
 * pro-preview-sandbox/app/index.html is checked by scripts/pro-preview-access-control.mjs.
 * sitemap-not-indexed.xml is checked by scripts/random-card-picker-a1.mjs.
 * Random Word still guards the shared lexicon size; this page does not.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');

function loadRuntime() {
  const context = { console, crypto: globalThis.crypto };
  context.window = context;
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'assets/js/random-engine.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'assets/js/random-sentence-generator.js'), 'utf8'), context);
  return {
    RandomEngine: JSON.parse(JSON.stringify({ WORDS: context.RandomEngine.WORDS })),
    RandomSentenceGenerator: context.RandomSentenceGenerator,
    raw: context
  };
}

function unique(list) {
  return [...new Set(list)];
}

function expectedIndefiniteArticle(word) {
  const w = String(word || '').toLowerCase();
  const anExceptions = new Set(['hour', 'honest', 'honor', 'honour', 'heir', 'heiress', 'homage']);
  const aExceptions = new Set([
    'useful', 'user', 'unique', 'university', 'unit', 'united',
    'usual', 'unicorn', 'uniform', 'union', 'universal', 'use',
    'european', 'one', 'once', 'utensil', 'utility'
  ]);
  if (!w) return 'A';
  if (anExceptions.has(w)) return 'An';
  if (aExceptions.has(w)) return 'A';
  if (/^(hour|honest|honor|honour|heir)/.test(w)) return 'An';
  if (/^(uni([^n]|$)|use|usu|eu)/.test(w)) return 'A';
  return /^[aeiou]/.test(w) ? 'An' : 'A';
}

const ctx = loadRuntime();
const WORDS = ctx.raw.RandomEngine.WORDS;
const G = ctx.RandomSentenceGenerator;
const table = JSON.parse(JSON.stringify(G.classificationTable()));
const classified = JSON.parse(JSON.stringify(G.classifyLexicon(WORDS)));

assert.deepEqual(classified.unclassified, { nouns: [], verbs: [], adjectives: [] });
assert.equal(classified.unclassifiedCount, 0);

for (const word of unique(WORDS.nouns)) {
  assert.ok(table.nouns[word], 'unclassified noun must be listed: ' + word);
  assert.ok(table.nouns[word].class, word + ' missing noun class');
  assert.ok(table.nouns[word].sense, word + ' missing noun sense');
  assert.ok(table.nouns[word].reason, word + ' missing noun reason');
}
for (const word of unique(WORDS.verbs)) {
  const rec = table.verbs[word];
  assert.ok(rec, 'unclassified verb must be listed: ' + word);
  assert.equal(rec.base, word);
  assert.ok(Array.isArray(rec.styles), word + ' missing allowed styles');
  assert.ok(rec.sense, word + ' missing verb sense');
  assert.ok(rec.structure, word + ' missing typical structure');
  assert.ok(rec.reason, word + ' missing classification reason');
  assert.ok(rec.review, word + ' missing review field');
}
for (const word of unique(WORDS.adjectives)) {
  assert.ok(table.adjectives[word], 'unclassified adjective must be listed: ' + word);
}

const injected = {
  nouns: WORDS.nouns.concat(['zzznoun']),
  verbs: WORDS.verbs.concat(['zzzverb']),
  adjectives: WORDS.adjectives.concat(['zzzadj'])
};
const flagged = JSON.parse(JSON.stringify(G.classifyLexicon(injected)));
assert.deepEqual(flagged.unclassified.nouns, ['zzznoun']);
assert.deepEqual(flagged.unclassified.verbs, ['zzzverb']);
assert.deepEqual(flagged.unclassified.adjectives, ['zzzadj']);
assert.equal(flagged.nouns.includes('zzznoun'), false);
assert.equal(flagged.verbs.includes('zzzverb'), false);
assert.equal(flagged.adjectives.includes('zzzadj'), false);
assert.ok(flagged.unclassifiedCount >= 3, 'unclassified words must be flagged');

assert.equal(G.thirdPersonSingular('be'), 'is');
assert.equal(G.thirdPersonSingular('have'), 'has');
assert.equal(G.thirdPersonSingular('do'), 'does');
assert.equal(G.thirdPersonSingular('go'), 'goes');
assert.equal(G.thirdPersonSingular('try'), 'tries');
assert.equal(G.thirdPersonSingular('carry'), 'carries');
assert.equal(G.thirdPersonSingular('fly'), 'flies');
assert.equal(G.thirdPersonSingular('watch'), 'watches');
assert.equal(G.thirdPersonSingular('reach'), 'reaches');
assert.equal(G.thirdPersonSingular('pass'), 'passes');
assert.equal(G.thirdPersonSingular('catch'), 'catches');
assert.equal(G.thirdPersonSingular('teach'), 'teaches');
assert.equal(G.thirdPersonSingular('guess'), 'guesses');
assert.equal(G.thirdPersonSingular('fix'), 'fixes');
assert.equal(G.thirdPersonSingular('push'), 'pushes');
assert.equal(G.thirdPersonSingular('miss'), 'misses');
assert.equal(G.thirdPersonSingular('wish'), 'wishes');
assert.equal(G.inflectVerb('be', 'plural'), 'are');
assert.equal(G.inflectVerb('be', 'singular_countable'), 'is');
assert.equal(G.inflectVerb('walk', 'plural'), 'walk');
assert.equal(G.inflectVerb('watch', 'plural'), 'watch');

assert.equal(G.indefiniteArticle('old', true), 'An');
assert.equal(G.indefiniteArticle('useful', true), 'A');
assert.equal(G.indefiniteArticle('honest', true), 'An');
assert.equal(G.indefiniteArticle('hour', false), 'an');
assert.equal(G.indefiniteArticle('ugly', true), 'An');
assert.equal(G.indefiniteArticle('history', true), 'A');

assert.equal(classified.nouns.includes('others'), false);
assert.equal(classified.adjectives.includes('own'), false);
assert.equal(classified.adjectives.includes('other'), true);
assert.equal(table.nouns.people.class, 'plural');
assert.equal(table.nouns.child.class, 'singular_countable');
assert.equal(table.verbs.be.styles.length, 0);
assert.equal(table.verbs.die.styles.includes('simple'), true);
assert.equal(table.verbs.die.styles.includes('standard'), false);
assert.equal(table.verbs.give.styles.length, 0);
assert.equal(table.verbs.put.styles.length, 0);

function detsFor(noun, adjective) {
  return JSON.parse(JSON.stringify(G.subjectDeterminers(table.nouns[noun].class, adjective)));
}
assert.deepEqual(JSON.parse(JSON.stringify(detsFor('people', 'happy'))).sort(), ['Some', 'The']);
assert.equal(detsFor('people', 'happy').includes('This'), false);
assert.equal(detsFor('people', 'happy').includes('That'), false);
assert.equal(detsFor('water', 'cold').includes('A'), false);
assert.equal(detsFor('water', 'cold').includes('An'), false);
assert.equal(detsFor('water', 'cold').includes('One'), false);
assert.equal(detsFor('water', 'cold').includes('Every'), false);
assert.equal(detsFor('water', 'cold').includes('Each'), false);
assert.ok(detsFor('water', 'cold').includes('Some'));
assert.ok(detsFor('dog', 'happy').includes('A'));
assert.ok(detsFor('dog', 'happy').includes('Every'));
assert.equal(detsFor('dog', 'other').includes('A'), false);
assert.equal(detsFor('dog', 'other').includes('Each'), false);
assert.ok(detsFor('dog', 'other').includes('Another'));
assert.ok(detsFor('dog', 'other').includes('One'));
assert.ok(detsFor('people', 'other').includes('Some'));
assert.equal(detsFor('dog', 'same').includes('A'), false);
assert.ok(detsFor('dog', 'same').includes('The'));
assert.deepEqual(detsFor('people', 'same'), ['The']);
assert.deepEqual(detsFor('people', 'next'), ['The']);
assert.equal(detsFor('people', 'same').includes('Some'), false);

const SIMPLE_STRUCTURAL_BLOCKLIST = ['have', 'put', 'give', 'become', 'seem', 'be', 'look', 'let', 'mean', 'wish'];
for (const verb of SIMPLE_STRUCTURAL_BLOCKLIST) {
  assert.equal(table.verbs[verb].styles.includes('simple'), false, verb + ' must stay out of Simple');
}
const RESTORED_SIMPLE = ['go', 'come', 'remain', 'stay', 'sell', 'happen', 'appear', 'report', 'live', 'believe', 'understand', 'remember', 'decide', 'guess'];
for (const verb of RESTORED_SIMPLE) {
  assert.equal(table.verbs[verb].styles.includes('simple'), true, verb + ' stays in Simple');
  if (['go', 'come', 'remain', 'stay', 'sell', 'happen', 'appear', 'report'].includes(verb)) {
    assert.ok(table.verbs[verb].source, verb + ' missing dictionary source');
    assert.match(table.verbs[verb].structural, /complete intransitive clause/);
  }
}
assert.equal(table.verbs.sell.styles.includes('standard'), true);
assert.equal(table.verbs.report.styles.includes('standard'), true);
for (const word of unique(WORDS.verbs)) {
  assert.notEqual(table.verbs[word].review, 'classified', word + ' review must record the second-check result');
  assert.match(table.verbs[word].review, /^agree:/);
}

// Exhaustive boundary checks. These do not claim that every random sentence is natural.
for (const noun of classified.nouns) {
  const nounClass = table.nouns[noun].class;
  for (const adjective of classified.adjectives) {
    const dets = JSON.parse(JSON.stringify(G.subjectDeterminers(nounClass, adjective)));
    assert.ok(dets.length > 0, noun + ' + ' + adjective + ' has no subject determiner');
    if (nounClass === 'plural') {
      assert.equal(dets.includes('This') || dets.includes('That') || dets.includes('A') || dets.includes('An') || dets.includes('One') || dets.includes('Every') || dets.includes('Each'), false, noun + ' plural determiner');
    }
    if (nounClass === 'uncountable') {
      assert.equal(dets.includes('A') || dets.includes('An') || dets.includes('One') || dets.includes('Every') || dets.includes('Each'), false, noun + ' uncountable determiner');
    }
    if (table.adjectives[adjective].determinerMode === 'other') {
      assert.equal(dets.includes('A') || dets.includes('An') || dets.includes('Each'), false, adjective + ' other-mode determiner');
    }
    if (table.adjectives[adjective].determinerMode === 'definite') {
      assert.equal(dets.includes('A') || dets.includes('An') || dets.includes('One') || dets.includes('Every') || dets.includes('Each'), false, adjective + ' definite determiner');
      if (nounClass === 'plural') assert.deepEqual(dets, ['The']);
    }
    for (const det of dets) {
      if (det === 'A') {
        const next = adjective === 'other' ? noun : adjective;
        assert.equal(G.indefiniteArticle(next, true), expectedIndefiniteArticle(next), next + ' indefinite article');
      }
    }
  }
}
for (const verb of unique(WORDS.verbs)) {
  for (const nounClass of ['singular_countable', 'uncountable', 'plural']) {
    const form = G.inflectVerb(verb, nounClass);
    if (nounClass === 'plural') assert.equal(form, table.verbs[verb].plural, verb + ' plural inflection');
    else assert.equal(form, table.verbs[verb].thirdSingular, verb + ' ' + nounClass + ' inflection');
  }
  for (const style of ['simple', 'standard', 'extended']) {
    const allowed = table.verbs[verb].styles.includes(style);
    const words = { nouns: ['dog', 'people', 'water'], verbs: [verb], adjectives: ['old'] };
    if (!allowed) {
      assert.throws(() => G.makeSentence(style, words), /No classified verbs/, verb + ' must not generate ' + style);
    } else {
      const sentence = G.makeSentence(style, words);
      parseSentence(sentence, style);
    }
  }
}

function parseSentence(sentence, style) {
  assert.match(sentence, /^[A-Z].*\.$/, sentence);
  assert.equal(/\bbe\b/.test(sentence), false, 'bare be leaked: ' + sentence);
  assert.equal(/\bothers\b/.test(sentence), false, sentence);
  assert.equal(/\bown\b/.test(sentence), false, sentence);
  assert.equal(/\bA other\b|\bAn other\b|\ba other\b|\ban other\b/.test(sentence), false, sentence);
  assert.equal(/\bEach other\b|\beach other\b/.test(sentence), false, sentence);
  assert.equal(/\bThis people\b|\bThat people\b|\bA people\b|\bAn people\b/.test(sentence), false, sentence);
  assert.equal(/\bdies a\b|\bdies an\b|\bdies the\b|\bdies some\b/.test(sentence), false, sentence);

  const body = sentence.slice(0, -1);
  const words = body.split(' ');
  if (style === 'simple') {
    assert.ok(words.length === 4 || (words[0] === 'Another' && words.length === 3), sentence);
  } else if (style === 'standard') {
    assert.ok(words.length === 7 || words.length === 6 || words.length === 5, sentence);
  } else {
    assert.ok(words.length === 8 || words.length === 7 || words.length === 6, sentence);
  }

  const articleMatch = sentence.match(/\b([Aa]|[Aa]n)\s+([A-Za-z]+)/g) || [];
  for (const pair of articleMatch) {
    const [, article, next] = pair.match(/\b([Aa]|[Aa]n)\s+([A-Za-z]+)/);
    const expected = G.indefiniteArticle(next, article[0] === article[0].toUpperCase());
    assert.equal(article, expected, sentence + ' article mismatch for ' + next);
  }

  if (/\bpeople\b/.test(sentence)) {
    const peopleVerb = sentence.match(/\bpeople\s+(?:[a-z]+\s+)?([a-z]+)/);
    if (peopleVerb) {
      const form = peopleVerb[1];
      if (JSON.parse(JSON.stringify(G.ADVERBS)).includes(form)) {
        const afterAdv = sentence.match(/\bpeople\s+[a-z]+\s+([a-z]+)/);
        assert.ok(afterAdv, sentence);
        assert.equal(afterAdv[1].endsWith('s') && afterAdv[1] !== 'is' && !table.verbs[afterAdv[1]], false);
        const base = Object.keys(table.verbs).find((verb) => verb === afterAdv[1] || table.verbs[verb].thirdSingular === afterAdv[1]);
        if (base) assert.equal(afterAdv[1], table.verbs[base].plural, sentence);
      } else {
        const base = Object.keys(table.verbs).find((verb) => verb === form || table.verbs[verb].thirdSingular === form);
        if (base) assert.equal(form, table.verbs[base].plural, sentence);
      }
    }
  }
}

// Sample validation only. Random batches check pattern constraints on a sample.
// They do not show that every possible output is grammatical or natural.
for (const style of ['simple', 'standard', 'extended']) {
  const batch = [];
  for (let i = 0; i < 20; i += 1) {
    const sentence = G.makeSentence(style, WORDS);
    parseSentence(sentence, style);
    batch.push(sentence);
  }
  assert.equal(batch.length, 20);
}

const stats = JSON.parse(JSON.stringify(G.combinationStats(WORDS)));
assert.ok(stats.simpleVerbs > 0 && stats.standardVerbs > 0);
assert.ok(stats.simple > 0 && stats.standard > stats.simple);
assert.equal(stats.extended, stats.standard * JSON.parse(JSON.stringify(G.ADVERBS)).length);

const reviewTable = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/data/random-sentence-generator-classification.json'), 'utf8'));
assert.deepEqual(Object.keys(reviewTable.nouns).sort(), Object.keys(table.nouns).sort());
assert.deepEqual(Object.keys(reviewTable.verbs).sort(), Object.keys(table.verbs).sort());
assert.deepEqual(Object.keys(reviewTable.adjectives).sort(), Object.keys(table.adjectives).sort());
for (const word of Object.keys(table.nouns)) {
  assert.deepEqual(reviewTable.nouns[word], table.nouns[word], word + ' review-copy noun record must match runtime');
  assert.equal(reviewTable.nouns[word].class, table.nouns[word].class, word + ' noun class');
}
for (const word of Object.keys(table.verbs)) {
  assert.deepEqual(reviewTable.verbs[word], table.verbs[word], word + ' review-copy verb record must match runtime');
  assert.deepEqual(reviewTable.verbs[word].styles, table.verbs[word].styles, word + ' allowed styles');
}
for (const word of Object.keys(table.adjectives)) {
  assert.deepEqual(reviewTable.adjectives[word], table.adjectives[word], word + ' review-copy adjective record must match runtime');
  assert.equal(reviewTable.adjectives[word].use, table.adjectives[word].use, word + ' adjective use');
  assert.equal(reviewTable.adjectives[word].determinerMode, table.adjectives[word].determinerMode, word + ' determiner mode');
}

const html = fs.readFileSync(path.join(PUBLIC, 'tools/random-sentence-generator/index.html'), 'utf8');
assert.equal(html.includes('<title>Random Sentence Generator — Generate Random Sentences</title>'), true);
assert.equal(html.includes('unique random sentences'), false);
assert.equal(html.includes('Copy individual sentences'), false);
assert.equal(html.includes('Generate random English sentences for writing prompts and typing practice. Choose a style and generate 1 to 20 results. Some combinations may sound unnatural, so review them before use.'), true);
assert.equal(html.includes('Simple uses a subject–verb pattern. Standard adds an object, while Extended places an adverb before the verb and object.'), true);
assert.equal(html.includes('Results can repeat or need editing'), true);
assert.equal(html.includes('Some combinations can sound unnatural'), true);
assert.equal((html.match(/Updated /g) || []).length, 1);
assert.equal(html.includes('Updated December 2026'), false);
assert.equal(html.includes('"@type":"Article"'), false);
assert.match(html, /"datePublished":"2026-02-14"/);
assert.match(html, /href="\/tools\/random-word-generator\/"/);
assert.match(html, /href="\/tools\/random-noun-generator\/"/);
assert.match(html, /href="\/tools\/random-adjective-generator\/"/);
assert.match(html, /href="\/tools\/random-poem-generator\/"/);
const schema = JSON.parse((html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || [])[1]);
assert.deepEqual(schema.map((node) => node['@type']), ['SoftwareApplication', 'BreadcrumbList', 'FAQPage']);
const faqVisible = [...html.matchAll(/<div class="faq-answer-inner">([\s\S]*?)<\/div>/g)].map((m) => m[1]);
const faqSchema = schema.find((node) => node['@type'] === 'FAQPage').mainEntity.map((q) => q.acceptedAnswer.text);
assert.deepEqual(faqVisible, faqSchema);
const hero = (html.match(/<section class="tool-hero">[\s\S]*?<p>([\s\S]*?)<\/p>/) || [])[1];
assert.ok(hero);
assert.equal(html.includes('<main') && html.slice(html.indexOf('<main')).includes(hero), false);

const hub = fs.readFileSync(path.join(PUBLIC, 'tools/index.html'), 'utf8');
assert.equal(hub.includes('Template-based English sentences for writing and typing practice.'), true);
assert.equal(hub.includes('Generate grammatically correct random sentences.'), false);

console.log(JSON.stringify({
  result: 'pass',
  classifiedNouns: classified.nouns.length,
  classifiedVerbs: classified.verbs.length,
  classifiedAdjectives: classified.adjectives.length,
  usableNouns: stats.usableNouns,
  usableAdjectives: stats.usableAdjectives,
  simpleVerbs: stats.simpleVerbs,
  standardVerbs: stats.standardVerbs,
  combinations: { simple: stats.simple, standard: stats.standard, extended: stats.extended }
}, null, 2));
