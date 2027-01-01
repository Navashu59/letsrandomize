#!/usr/bin/env node
/**
 * Static contract checks for the approved Memory Test changes.
 * Does not boot a browser.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const memPath = path.join(root, 'public/tools/memory-test/index.html');
const numPath = path.join(root, 'public/tools/number-memory-test/index.html');
const sitemapPath = path.join(root, 'public/sitemap.xml');
const html = fs.readFileSync(memPath, 'utf8');
const numHtml = fs.readFileSync(numPath, 'utf8');
const sitemap = fs.readFileSync(sitemapPath, 'utf8');

function jsonLdFaq() {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  assert.equal(blocks.length, 1, 'one JSON-LD block');
  const parsed = JSON.parse(blocks[0][1]);
  const faq = parsed.find((node) => node['@type'] === 'FAQPage');
  assert.ok(faq, 'FAQPage present');
  return faq.mainEntity;
}

function visibleFaq() {
  const items = [...html.matchAll(/<button class="faq-question"[\s\S]*?>([\s\S]*?)<span class="faq-icon">[\s\S]*?<div class="faq-answer-inner">([\s\S]*?)<\/div>/g)];
  return items.map((m) => ({
    q: m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(),
    a: m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
  }));
}

assert.match(html, /<title>Sequence Memory Test Online - Remember the Tile Order<\/title>/);
assert.match(html, /<meta name="description" content="Try a free sequence memory test on a 4x4 grid\. Watch the tiles light up, repeat their order, and see the longest sequence you complete across three lives\.">/);
assert.match(html, /<link rel="canonical" href="https:\/\/letsrandomize\.org\/tools\/memory-test\/">/);
assert.match(html, /<h1>Sequence Memory Test &mdash; Remember the Tile Order<\/h1>/);
assert.match(html, /"datePublished":"2026-02-22"/);
assert.equal((html.match(/"dateModified":"2027-01-01"/g) || []).length, 2);
assert.equal(html.includes('"dateModified":"2026-12-10"'), false);
assert.match(html, /<time datetime="2027-01-01"[^>]*>Updated Jan 1, 2027<\/time>/);
assert.match(sitemap, /<loc>https:\/\/letsrandomize\.org\/tools\/memory-test\/<\/loc>\s*<lastmod>2027-01-01<\/lastmod>/);

const bodyH2 = [...html.matchAll(/<div class="how-to">[\s\S]*?<h2>([^<]+)<\/h2>|<section class="mem-copy">[\s\S]*?<\/section>|<section class="faq-section">[\s\S]*?<h2>([^<]+)<\/h2>|<section class="related-section">[\s\S]*?<h2 class="section-title">([^<]+)<\/h2>|<section class="related-guides"[\s\S]*?<h2[^>]*>([^<]+)<\/h2>/g)];
const h2s = [
  'How to Play the Sequence Memory Test',
  'How Your Score Works',
  'What This Test Measures',
  'How to Interpret Your Result',
  'Tips for Remembering Longer Sequences',
  'Frequently Asked Questions',
  'Related Memory Tests',
  'Further Reading'
];
for (const heading of h2s) {
  assert.ok(html.includes(heading), 'missing H2: ' + heading);
}

assert.match(html, /var FLASH_DURATION = 700;/);
assert.match(html, /var FLASH_GAP = 200;/);
assert.match(html, /var FIRST_TILE_DELAY = 700;/);
assert.match(html, /var OPENING_WAIT = 500;/);
assert.doesNotMatch(html, /FLASH_DURATION \+ FLASH_GAP/);
assert.match(html, /@media \(hover: hover\) \{\s*\.mem-cell:hover/);
assert.match(html, /<button type="button" class="mem-start-area" id="startArea">/);
assert.match(html, /var cell = document\.createElement\('button'\);/);
assert.match(html, /c\.disabled = !!disabled;/);

assert.match(html, /Same tile sequence and three lives\. Playback timing may differ for challenges created with earlier versions\. Scores are self-reported and unverified — for fun, not a ranking\./);
assert.doesNotMatch(html, /Same sequence, same rules/);
assert.match(html, /I completed level ' \+ pendingShare\.level \+ ' on the Sequence Memory Test\. Same tile sequence, three lives — can you beat my score\?/);
assert.doesNotMatch(html, /Same tiles, same 3 lives/);
assert.match(html, /By Sam Parker\. Your game results are stored in this browser\. Hosting, analytics, and security providers may still receive technical request data\. See our <a href="\/privacy\/">privacy policy<\/a>\./);
assert.doesNotMatch(html, /analytics, advertising, and security/);
assert.match(html, /The grid has 16 tiles\. Through level 16, each new step uses a tile that has not appeared in the sequence\. From level 17 onward, any tile can be added again, including the same tile twice in a row\./);
assert.match(html, /Sequence memory games use different rules\. Some versions use a 3×3 grid and end after one mistake, while this game uses a 4×4 grid, three lives, and replays the sequence after an error\. Differences in grid size, playback timing, and retry rules mean that scores from different versions cannot be directly compared\./);
assert.match(html, /Challenge links currently support completed levels up to 60\. You can still share your full score using Share Score\./);
assert.match(html, /streakDisplay\.textContent = '0';/);
assert.match(html, /copyToClipboard\(text\)/);
assert.doesNotMatch(html, /shareBtn[\s\S]{0,400}shareApi\(\)\.share\(/);

const faqQ = 'Is there a maximum level or world record for this sequence memory test?';
const faqA = 'The game has no fixed level cap. After the first 16 levels, tiles can repeat in the growing sequence. Challenge links currently support completed levels up to 60, but you can still play beyond level 60 and share your full score using Share Score. We do not maintain a verified world-record leaderboard for this game. Scores from other sequence memory tests are not directly comparable because their grid sizes, playback speeds, and retry rules may differ.';
assert.ok(html.includes(faqQ), 'visible FAQ question');
assert.ok(html.includes(faqA), 'visible FAQ answer');

const schemaFaq = jsonLdFaq();
const pageFaq = visibleFaq();
assert.equal(schemaFaq.length, 8, 'schema FAQ count');
assert.equal(pageFaq.length, 8, 'visible FAQ count');
for (let i = 0; i < 8; i++) {
  assert.equal(pageFaq[i].q, schemaFaq[i].name, 'FAQ question match ' + i);
  assert.equal(pageFaq[i].a, schemaFaq[i].acceptedAnswer.text, 'FAQ answer match ' + i);
}

const card = numHtml.match(/<a href="\/tools\/memory-test\/" class="card tool-card">[\s\S]*?<\/a>/);
assert.ok(card, 'number-memory card');
assert.match(card[0], /<h3>Sequence Memory Test<\/h3>/);
assert.match(card[0], /<p>Remember tile positions in the order they flashed\.<\/p>/);
assert.doesNotMatch(card[0], /Visual Memory Test/);
assert.match(numHtml, /<a href="\/tools\/memory-test\/">Memory Test<\/a>/);

const shareJs = fs.readFileSync(path.join(root, 'public/assets/js/lr-share.js'), 'utf8');
assert.match(shareJs, /Math\.min\(60, parseInt\(data\.level, 10\) \|\| 0\)/);

console.log('memory-test-approved-unit: OK');
