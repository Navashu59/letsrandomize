#!/usr/bin/env node
/**
 * Deterministic conversion, range, contrast, and content-contract checks
 * for /tools/random-color-generator/.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const htmlPath = path.join(ROOT, 'public/tools/random-color-generator/index.html');
const sitemapPath = path.join(ROOT, 'public/sitemap.xml');
const html = fs.readFileSync(htmlPath, 'utf8');
const sitemap = fs.readFileSync(sitemapPath, 'utf8');

const mathMatch = html.match(/window\.RandomColorMath = \(function\(\) \{[\s\S]*?\}\)\(\);/);
assert.ok(mathMatch, 'RandomColorMath block missing');

const draws = [];
const context = vm.createContext({
  window: {},
  RandomEngine: {
    randomInt(min, max) {
      draws.push([min, max]);
      return min;
    }
  }
});
context.window = context;
vm.runInContext(mathMatch[0], context);
const math = context.RandomColorMath;
assert.ok(math, 'RandomColorMath should be exposed');

const examples = {
  '#FF5733': 'hsl(10.59, 100%, 60%)',
  '#3B82F6': 'hsl(217.22, 91.22%, 59.8%)',
  '#808080': 'hsl(0, 0%, 50.2%)',
  '#000000': 'hsl(0, 0%, 0%)',
  '#FFFFFF': 'hsl(0, 0%, 100%)'
};

for (const [hex, expected] of Object.entries(examples)) {
  const rgb = math.hexToRgb(hex);
  assert.equal(math.formatRgb(rgb), `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`);
  assert.equal(math.formatHslFromRgb(rgb), expected, hex);
}

const boundaries = [
  '#000000', '#FFFFFF', '#808080', '#7F7F7F', '#808081', '#010101', '#FEFEFE',
  '#FF0000', '#00FF00', '#0000FF', '#010000', '#FE0000', '#00FFFF', '#FFFF00',
  '#FF00FF', '#0A0A0A', '#F5F5F5', '#123456', '#ABCDEF', '#FF5733', '#3B82F6',
  '#111111', '#EEEEEE', '#800000', '#008000', '#000080', '#C0C0C0'
];

for (const hex of boundaries) {
  const rgb = math.hexToRgb(hex);
  assert.equal(math.rgbToHex(rgb.r, rgb.g, rgb.b), hex);
  const hslText = math.formatHslFromRgb(rgb);
  const parsed = math.parseHsl(hslText);
  assert.ok(parsed, hslText);
  const back = math.hslToRgb(parsed.h, parsed.s, parsed.l);
  assert.equal(back.r, rgb.r, hex + ' -> ' + hslText);
  assert.equal(back.g, rgb.g, hex + ' -> ' + hslText);
  assert.equal(back.b, rgb.b, hex + ' -> ' + hslText);
}

assert.equal(math.parsePaletteSize('1'), 1);
assert.equal(math.parsePaletteSize('10'), 10);
assert.equal(math.parsePaletteSize('5'), 5);
assert.equal(math.parsePaletteSize('0'), null);
assert.equal(math.parsePaletteSize('11'), null);
assert.equal(math.parsePaletteSize('2.5'), null);
assert.equal(math.parsePaletteSize('foo'), null);
assert.equal(math.parsePaletteSize(''), null);

const expectedRanges = {
  any: { r: [0, 255], g: [0, 255], b: [0, 255] },
  pastel: { r: [160, 240], g: [160, 240], b: [160, 240] },
  dark: { r: [10, 100], g: [10, 100], b: [10, 100] },
  warm: { r: [180, 255], g: [50, 180], b: [20, 100] },
  cool: { r: [20, 100], g: [80, 200], b: [160, 255] }
};
assert.equal(JSON.stringify(math.MODE_RANGES), JSON.stringify(expectedRanges));

for (const mode of Object.keys(expectedRanges)) {
  draws.length = 0;
  const hex = math.randomColor(mode);
  assert.equal(draws.length, 3, mode + ' must draw three independent channels');
  assert.equal(JSON.stringify(draws[0]), JSON.stringify(expectedRanges[mode].r));
  assert.equal(JSON.stringify(draws[1]), JSON.stringify(expectedRanges[mode].g));
  assert.equal(JSON.stringify(draws[2]), JSON.stringify(expectedRanges[mode].b));
  assert.equal(math.colorInMode(hex, mode), true);
}

assert.ok(math.contrastRatio('#FFFFFF', '#047857') >= 4.5);
assert.ok(math.contrastRatio('#4B5563', '#FFFFFF') >= 4.5);
assert.ok(math.contrastRatio('#E2E8F0', '#111827') >= 4.5);
assert.equal(math.contrastText('#000000'), '#FFFFFF');
assert.equal(math.contrastText('#FFFFFF'), '#000000');
assert.equal(math.contrastText('#111827'), '#FFFFFF');
assert.equal(math.contrastText('#F8FAFC'), '#000000');
assert.equal(math.contrastText('#FF0000'), '#000000');
assert.equal(math.contrastText('#808080'), '#000000');
assert.ok(math.contrastRatio(math.contrastText('#FF0000'), '#FF0000') >= 4.5, '#FF0000 swatch contrast');
assert.ok(math.contrastRatio(math.contrastText('#808080'), '#808080') >= 4.5, '#808080 swatch contrast');

const css = html.match(/id="css-example"[\s\S]*?<code>([\s\S]*?)<\/code>/);
assert.ok(css, 'CSS example missing');
const vars = Object.fromEntries([...css[1].matchAll(/--color-([a-z]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2].toUpperCase()]));
const pairs = [
  ['#FFFFFF', vars.primary, 'white on primary'],
  [vars.text, vars.bg, 'text on bg'],
  [vars.muted, vars.bg, 'muted on bg'],
  [vars.accent, vars.bg, 'accent on bg']
];
for (const [fg, bg, label] of pairs) {
  const ratio = math.contrastRatio(fg, bg);
  assert.ok(ratio >= 4.5, label + ' contrast ' + ratio.toFixed(2));
}

function textOnly(value) {
  return value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

const visibleFaq = [...html.matchAll(/<button class="faq-question"[^>]*>([\s\S]*?)<span class="faq-icon">[\s\S]*?<div class="faq-answer-inner">([\s\S]*?)<\/div>/g)]
  .map((match) => ({ q: textOnly(match[1]), a: textOnly(match[2]) }));
const jsonLd = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
const faqNode = jsonLd.find((node) => node['@type'] === 'FAQPage');
assert.ok(faqNode, 'FAQPage JSON-LD missing');
assert.equal(visibleFaq.length, faqNode.mainEntity.length);
visibleFaq.forEach((item, index) => {
  assert.equal(item.q, faqNode.mainEntity[index].name);
  assert.equal(item.a, faqNode.mainEntity[index].acceptedAnswer.text);
});

assert.match(html, /<title>Random Color Generator – HEX, RGB &amp; HSL<\/title>/);
assert.match(html, /<h1>Random Color Generator<\/h1>/);
assert.match(html, /content="Generate 1 to 10 random colors with HEX, RGB and HSL codes\. Try pastel, dark, warm or cool palettes, lock colors and copy your results\. Free and ad-free\."/);
assert.doesNotMatch(html, /\(2026\)/);
assert.match(html, /148 CSS named colors/);
assert.doesNotMatch(html, /140 CSS named colors/);
assert.doesNotMatch(html, /coordinated/);
assert.match(html, /only unlocked colors are regenerated/i);
assert.match(html, /datePublished":"2026-02-14"/);
assert.match(html, /dateModified":"2026-12-29"/);
assert.match(html, /datetime="2026-12-29">Updated Dec 29, 2026/);
assert.match(html, /Updated Dec 29, 2026/);
assert.match(sitemap, /<loc>https:\/\/letsrandomize.org\/tools\/random-color-generator\/<\/loc>\s*<lastmod>2026-12-29<\/lastmod>/);

const h2s = [...html.match(/<main[\s\S]*<\/main>/)[0].matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => textOnly(m[1]));
assert.deepEqual(h2s, [
  'How to Use the Random Color Generator',
  'HEX, RGB and HSL Color Formats',
  'How Random Color Modes Work',
  'How to Build a Palette from Random Colors',
  'Using Random Colors in CSS',
  'Frequently Asked Questions',
  'Related Generators',
  'Further Reading'
]);
assert.doesNotMatch(html, /<h3>Recent Results/);
assert.match(html, /class="history-heading">Recent Results/);
assert.match(html, /href="\/tools\/random-emoji-generator\/"/);
assert.match(html, /href="\/tools\/list-randomizer\/"/);
assert.doesNotMatch(html.match(/<section class="related-section">[\s\S]*?<\/section>/)[0], /random-password-generator/);

console.log('random-color-generator unit tests passed');
console.log('CSS contrast pairs:');
for (const [fg, bg, label] of pairs) {
  console.log('  ' + label + ': ' + math.contrastRatio(fg, bg).toFixed(2) + ':1');
}
