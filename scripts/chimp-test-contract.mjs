#!/usr/bin/env node
/**
 * Long-term contracts for /tools/chimp-test/.
 * No Playwright: copy, schema, SEO freeze, scoring labels, and gameplay guards.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PAGE_PATH = path.join(ROOT, 'public/tools/chimp-test/index.html');
const html = fs.readFileSync(PAGE_PATH, 'utf8');

const TITLE = 'Chimp Test - Are You Smarter Than a Chimpanzee?';
const META = 'Free online chimp test. Numbers flash on screen, then get hidden. Click them in order from lowest to highest.';
const CANONICAL = 'https://letsrandomize.org/tools/chimp-test/';
const BASE_SCORE_COPY = '3 is the base score when the starting level of 4 is not completed.';
const PRIVACY = 'Reviewed by Sam Parker. User-entered values and generated results are processed in your browser. Hosting, analytics, and security providers may still receive technical request data. See our privacy policy.';
const ABOUT_P1 = "The chimp test is based on a 2007 study by Sana Inoue and Tetsuro Matsuzawa at the Primate Research Institute of Kyoto University. In the study's limited-hold memory task, five numerals selected from 1 to 9 were shown on a touchscreen and then covered by white squares. The display lasted 650, 430, or 210 milliseconds. Subjects touched the squares in ascending numerical order.";
const ABOUT_P2 = 'Ayumu, a young chimpanzee, maintained similar accuracy as the display time was shortened to 210 milliseconds. The university students in that comparison became less accurate at the shorter display times. A 2009 follow-up found that two humans who practiced the same task reached accuracy similar to Ayumu.';
const TIPS_PRACTICE = 'Practice can improve your score on this task.';

const FAQS = [
  [
    'What is the chimp test?',
    'The chimp test is a working memory game inspired by a 2007 study by Sana Inoue and Tetsuro Matsuzawa. In the study\'s limited-hold task, five numerals selected from 1 to 9 were briefly displayed and then covered. The young chimpanzee Ayumu maintained similar accuracy as the display time was shortened to 210 milliseconds, while the human participants became less accurate.'
  ],
  [
    'Can chimps really beat humans at memory?',
    'In the 2007 limited-hold memory task, Ayumu outperformed the university students at shorter display times. The chimpanzee had extensive practice with the task, while the human participants had not received comparable practice. A 2009 follow-up study found that two humans who practiced the task achieved accuracy comparable to Ayumu\'s. These findings do not establish that chimpanzees have better memory than humans in general.'
  ],
  [
    'What is a good score on the chimp test?',
    'Your score is the highest level you completed on this version of the test. If you do not complete the starting level of 4, the game records a base score of 3. This score does not mean you successfully remembered 3 numbers. There is no validated population benchmark for this version, and its scores cannot be directly compared with Ayumu\'s experimental results. You can use your recent scores to track your own progress.'
  ],
  [
    'Can I improve at the chimp test?',
    'Practice can improve your score on this task. Try grouping nearby numbers, scanning the grid in a consistent pattern, and remembering positions relative to each other. A higher score on this game does not necessarily indicate an improvement in general working memory.'
  ],
  [
    'What does this test measure?',
    'The chimp test measures performance on a visuospatial working-memory task: briefly encoding and recalling where items appeared. It is not an IQ test.'
  ],
  [
    'How does this test work?',
    'Numbers appear briefly on an 8×8 grid. After the display time, the numbers are hidden behind squares. Click the squares in ascending order, starting from 1. Each successful round adds one more number, up to a maximum of 64. A wrong click gives you one strike and ends the current attempt. You retry the same level with a new layout unless you have reached three strikes. The test ends after three strikes or when you successfully complete Level 64.'
  ]
];

const BANNED = [
  /all 9 numbers/i,
  /positions of (?:all )?9 numbers/i,
  /numbers 1-9 after seeing them for just 210/i,
  /most humans can only handle/i,
  /most humans can consistently handle 4/i,
  /4[–-]5 numbers/i,
  /4[–-]6 numbers/i,
  /top tier/i,
  /9 numbers at 210/i,
  /9 or more numbers correct/i,
  /Getting 9\+/i,
  /improve your spatial working memory/i,
  /improves visuospatial working memory/i,
  /grid-template-columns:\s*repeat\(\s*6\s*,/i
];

function decode(value) {
  return String(value)
    .replace(/&amp;/g, '&')
    .replace(/&times;/g, '×')
    .replace(/&middot;/g, '·')
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—')
    .replace(/&#129421;/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function attr(name, htmlSource) {
  const match = htmlSource.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}>`, 'i'));
  return match ? decode(match[1]) : '';
}

function metaContent(key) {
  const match = html.match(new RegExp(`<meta\\s+name="${key}"\\s+content="([^"]*)"`, 'i'));
  return match ? match[1] : '';
}

const title = attr('title', html);
assert.equal(title, TITLE, 'title frozen');
assert.equal(metaContent('description'), META, 'meta description frozen');
assert.match(html, new RegExp(`<link rel="canonical" href="${CANONICAL}">`));
assert.match(html, /<h1[^>]*>Chimp Test<\/h1>/);
assert.match(html, /<time datetime="2026-02-22">Updated Feb 22, 2026<\/time>/);
assert.match(html, /"datePublished":"2026-02-22"/);
assert.match(html, /<h2>Game Over<\/h2>/);
assert.match(html, /<h3>Recent Scores<\/h3>/);
assert.match(html, /Are You Smarter Than a Chimpanzee\?/);
assert.match(html, />Numbers Remembered</);
assert.equal((html.match(/<h2[^>]*>Further Reading<\/h2>/g) || []).length, 1);
assert.equal((html.match(/<h3[^>]*>Further Reading<\/h3>/g) || []).length, 0);

const ldBlocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
  .map((match) => JSON.parse(match[1]));
assert.equal(ldBlocks.length, 1, 'one JSON-LD block');
const nodes = ldBlocks[0];
assert.deepEqual(nodes.map((n) => n['@type']), ['SoftwareApplication', 'BreadcrumbList', 'FAQPage', 'Article']);
assert.equal(nodes[0].name, TITLE);
assert.equal(nodes[0].url, CANONICAL);
assert.equal(nodes[0].datePublished, '2026-02-22');
assert.equal(nodes[0].dateModified, '2026-02-22');
assert.equal(nodes[3].datePublished, '2026-02-22');
assert.equal(nodes[3].dateModified, '2026-02-22');

const faqPage = nodes.find((n) => n['@type'] === 'FAQPage');
const schemaFaqs = faqPage.mainEntity.map((item) => [item.name, item.acceptedAnswer.text]);
assert.deepEqual(schemaFaqs, FAQS, 'FAQPage schema copy');

const visibleFaqs = [...html.matchAll(/<details>\s*<summary>([\s\S]*?)<\/summary>\s*<div class="faq-answer"[^>]*>([\s\S]*?)<\/div>\s*<\/details>/g)]
  .map((match) => [decode(match[1]), decode(match[2])]);
assert.equal(visibleFaqs.length, 6, 'six visible FAQs');
assert.deepEqual(visibleFaqs, FAQS, 'visible FAQ matches schema');

const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)[1];
const aboutParas = [...main.matchAll(/<h2>About the Chimp Test<\/h2>\s*<p>([\s\S]*?)<\/p>\s*<p>([\s\S]*?)<\/p>/g)][0];
assert.equal(decode(aboutParas[1]), ABOUT_P1);
assert.equal(decode(aboutParas[2]), ABOUT_P2);
assert.match(main, /href="https:\/\/doi\.org\/10\.1016\/j\.cub\.2007\.10\.027"[^>]*>Inoue &amp; Matsuzawa, 2007</);
assert.match(main, /href="https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/19115068\/"[^>]*>Silberberg &amp; Kearns, 2009</);
assert.doesNotMatch(main, /<h2[^>]*>Academic/i);

const tips = main.match(/<h3>Tips to Improve<\/h3>\s*<ol>([\s\S]*?)<\/ol>/)[1];
assert.match(decode(tips), new RegExp(TIPS_PRACTICE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
assert.doesNotMatch(tips, /1[–-]2 levels within a week/i);
assert.doesNotMatch(tips, /Practice daily/i);

assert.match(main, /hypothesize/);
assert.match(main, /cognitive tradeoff hypothesis/);

const bylineBlock = main.match(/class="author-byline"[\s\S]*?<div style="font-size:0\.9rem;color:#4b5563">([\s\S]*?)<\/div>/)[1];
assert.equal(decode(bylineBlock.replace(/<[^>]+>/g, '')), PRIVACY);
assert.match(bylineBlock, /href="\/privacy\/">privacy policy</);
assert.doesNotMatch(bylineBlock, /advertising/);

assert.match(html, /href="\/guides\/chimp-test-scores\/">What does my chimp test score mean\?</);
assert.match(html, /href="\/guides\/human-benchmark-tests\/"/);
assert.doesNotMatch(html, /href="\/guides\/types-of-randomness\/"/);
assert.doesNotMatch(html, /href="\/guides\/how-random-number-generators-work\/"/);

const pageText = decode(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' '));
for (const pattern of BANNED) {
  assert.doesNotMatch(pageText, pattern, 'banned claim: ' + pattern);
}
assert.doesNotMatch(html, BANNED[BANNED.length - 1], 'no 6-column grid rule');

assert.match(html, /id="base-score-note"/);
assert.match(html, /BASE_SCORE_COPY = '3 is the base score when the starting level of 4 is not completed\.'/);
assert.match(html, /score === 3/);

assert.match(html, /label:'Level 12\+'/);
assert.match(html, /label:'Level 9–11'/);
assert.match(html, /label:'Level 7–8'/);
assert.match(html, /label:'Level 5–6'/);
assert.match(html, /label:'Level 4'/);
assert.match(html, /label:'Keep Practicing'/);
assert.doesNotMatch(html, /Photographic Memory/);
assert.doesNotMatch(html, /Chimp Level/);
assert.doesNotMatch(html, /Above Average/);
assert.doesNotMatch(html, /Average Human/);
assert.doesNotMatch(html, /Below Average/);

const script = html.match(/<script>\s*\(function\(\)\{([\s\S]*?)\}\)\(\);\s*<\/script>\s*<\/body>/)[1];
assert.match(script, /const GRID_COLS = 8;/);
assert.match(script, /const GRID_ROWS = 8;/);
assert.match(script, /const GRID_TOTAL = GRID_COLS \* GRID_ROWS;/);
assert.match(script, /const MAX_STRIKES = 3;/);
assert.match(script, /const DISPLAY_TIME_BASE = 1500;/);
assert.match(script, /const START_NUMBERS = 4;/);
assert.match(script, /Math\.max\(400, DISPLAY_TIME_BASE - \(level - START_NUMBERS\) \* 100\)/);
assert.match(script, /historyStorage\('chimp_history'\)/);
assert.match(script, /App\.trackToolUse\('chimp_test'\)/);
assert.match(script, /if\(history\.length > 20\) history = history\.slice\(0,20\);/);
assert.match(script, /PHASE_ANSWERING/);
assert.match(script, /phase !== PHASE_ANSWERING/);
assert.match(script, /function clearGameTimers/);
assert.match(script, /function isLive\(game, round\)/);
assert.match(script, /const n = Math\.min\(count, GRID_TOTAL\);/);
assert.match(script, /if \(level > GRID_TOTAL\)/);
assert.match(script, /if\(level >= GRID_TOTAL\)/);
assert.match(script, /function afterBoardSettled/);
assert.match(script, /function boardFullyVisible/);
assert.match(script, /function renderBlankBoard/);
assert.match(script, /renderBlankBoard\(\);/);
assert.match(script, /phase = PHASE_LOCKED;/);
assert.doesNotMatch(script, /isShowing/);
{
  const startRound = script.match(/function startRound\(\)\{[\s\S]*?\n  \}/)[0];
  assert.match(startRound, /renderBlankBoard\(\);/);
  assert.match(startRound, /afterBoardSettled/);
  const settled = startRound.match(/afterBoardSettled\([\s\S]*$/ )[0];
  assert.match(settled, /phase = PHASE_SHOWING;/);
  assert.match(settled, /renderGrid\(true\)/);
  const beforeSettled = startRound.slice(0, startRound.indexOf('afterBoardSettled'));
  assert.doesNotMatch(beforeSettled, /renderGrid\(true\)/);
  assert.doesNotMatch(beforeSettled, /PHASE_SHOWING/);
}

assert.match(html, /grid-template-columns:repeat\(8,minmax\(0,1fr\)\)/);

console.log('chimp-test contract checks passed');
