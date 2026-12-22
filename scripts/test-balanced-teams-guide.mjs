#!/usr/bin/env node
/**
 * Standalone checks for /guides/how-to-create-balanced-teams/
 * Run: node scripts/test-balanced-teams-guide.mjs
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(REPO_ROOT, 'public');
const GUIDE_PATH = path.join(PUBLIC_DIR, 'guides/how-to-create-balanced-teams/index.html');
const GUIDE_URL_PATH = '/guides/how-to-create-balanced-teams/';
const CANONICAL = 'https://letsrandomize.org/guides/how-to-create-balanced-teams/';

const html = fs.readFileSync(GUIDE_PATH, 'utf8');
const failures = [];
const passes = [];

function pass(name, detail = '') {
  passes.push(detail ? `${name}: ${detail}` : name);
  console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
}

function fail(name, detail) {
  failures.push(`${name}: ${detail}`);
  console.log(`FAIL  ${name} — ${detail}`);
}

function decodeEntities(value) {
  return String(value)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&rsquo;/gi, "'")
    .replace(/&lsquo;/gi, "'")
    .replace(/&rdquo;/gi, '"')
    .replace(/&ldquo;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function textOnly(value) {
  return decodeEntities(String(value).replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function getMeta(htmlSource, attr, key) {
  const re = /<meta\b([^>]*)>/gi;
  let match;
  while ((match = re.exec(htmlSource)) !== null) {
    const attrs = match[1];
    const keyMatch = attrs.match(new RegExp(`${attr}=["']([^"']+)["']`, 'i'));
    if (keyMatch && keyMatch[1].toLowerCase() === key.toLowerCase()) {
      const contentMatch = attrs.match(/content=["']([^"']*)["']/i);
      if (contentMatch) return decodeEntities(contentMatch[1]);
    }
  }
  return null;
}

function getTitle(htmlSource) {
  const match = htmlSource.match(/<title>([\s\S]*?)<\/title>/i);
  return match ? textOnly(match[1]) : null;
}

function getCanonical(htmlSource) {
  const match = htmlSource.match(/<link\b[^>]*rel=["']canonical["'][^>]*>/i);
  if (!match) return null;
  const href = match[0].match(/href=["']([^"']+)["']/i);
  return href ? href[1] : null;
}

function extractJsonLd(htmlSource) {
  const blocks = [...htmlSource.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)];
  const items = [];
  for (const block of blocks) {
    const parsed = JSON.parse(block[1]);
    if (Array.isArray(parsed)) items.push(...parsed);
    else items.push(parsed);
  }
  return items;
}

function extractVisibleFaq(htmlSource) {
  const faqRoot = htmlSource.match(/<div class="faq">([\s\S]*?)<\/div>\s*<!-- AD_SLOT: in-content-2 -->/i)
    || htmlSource.match(/<h2>Frequently asked questions<\/h2>([\s\S]*?)<section class="related-tools"/i);
  if (!faqRoot) return [];
  return [...faqRoot[1].matchAll(/<details>\s*<summary>([\s\S]*?)<\/summary>\s*<div class="faq-answer">([\s\S]*?)<\/div>\s*<\/details>/gi)]
    .map((match) => ({
      question: textOnly(match[1]),
      answer: textOnly(match[2]),
    }));
}

function headingList(htmlSource) {
  return [...htmlSource.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((match) => ({
    level: Number(match[1][1]),
    text: textOnly(match[2]),
  }));
}

function resolvePublicTarget(href) {
  if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('javascript:')) {
    return { skip: true };
  }
  let pathname = href;
  if (/^https?:\/\//i.test(href)) {
    const url = new URL(href);
    if (url.hostname !== 'letsrandomize.org') return { skip: true, external: true };
    pathname = url.pathname;
  }
  if (!pathname.startsWith('/')) return { skip: true };
  const clean = pathname.split('?')[0].split('#')[0];
  const candidates = [];
  if (clean.endsWith('/')) {
    candidates.push(path.join(PUBLIC_DIR, clean, 'index.html'));
  } else {
    candidates.push(path.join(PUBLIC_DIR, clean));
    candidates.push(path.join(PUBLIC_DIR, `${clean}.html`));
    candidates.push(path.join(PUBLIC_DIR, clean, 'index.html'));
  }
  const found = candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
  return { skip: false, href: clean, found: Boolean(found), candidates };
}

function fileContainsGuideLink(relPath) {
  const full = path.join(PUBLIC_DIR, relPath);
  if (!fs.existsSync(full)) return false;
  return fs.readFileSync(full, 'utf8').includes(GUIDE_URL_PATH);
}

// 1. Single H1
const headings = headingList(html);
const h1s = headings.filter((heading) => heading.level === 1);
if (h1s.length === 1 && h1s[0].text === 'How to create balanced teams') {
  pass('single H1', h1s[0].text);
} else {
  fail('single H1', `found ${h1s.length}: ${h1s.map((h) => h.text).join(' | ') || '(none)'}`);
}

// 2. H2/H3 hierarchy
const expectedH2 = [
  'Pick the method that fits the job',
  '5 methods for creating teams',
  'Random vs balanced teams',
  'How do I balance teams with skill tiers?',
  'Fast workflow if you only have 30 seconds',
  'Team Size Guide by Activity',
  'How to Handle Odd Numbers',
  'Tips for teachers: splitting classes into groups',
  'Tips for managers: work team formation',
  'Comparison: which method to use?',
  'What to do when random teams are not balanced enough',
  'Frequently asked questions',
  'Related Tools & Guides',
];
const expectedH3 = [
  'Method 1: Random team generator (quick setup)',
  'Method 2: Serpentine draft (for skill balance)',
  'Method 3: Captain picks (with social trade-offs)',
  'Method 4: Number off (quick manual fallback)',
  'Method 5: Card draw',
];
const actualH2 = headings.filter((heading) => heading.level === 2).map((heading) => heading.text);
const actualH3 = headings.filter((heading) => heading.level === 3).map((heading) => heading.text);

if (JSON.stringify(actualH2) === JSON.stringify(expectedH2)) {
  pass('H2 inventory', `${actualH2.length} content-section H2s`);
} else {
  fail('H2 inventory', `expected ${JSON.stringify(expectedH2)}; got ${JSON.stringify(actualH2)}`);
}

if (JSON.stringify(actualH3) === JSON.stringify(expectedH3)) {
  pass('H3 inventory', 'F04 method headings present');
} else {
  fail('H3 inventory', `expected ${JSON.stringify(expectedH3)}; got ${JSON.stringify(actualH3)}`);
}

if (actualH2.includes('Need quick classroom groups?')) {
  fail('card titles are not H2', '"Need quick classroom groups?" is still an H2');
} else {
  pass('card titles are not H2', 'classroom CTA is not a heading');
}

let hierarchyOk = true;
let seenH2 = false;
let currentH2 = null;
const methodsParent = [];
for (const heading of headings) {
  if (heading.level === 1) {
    seenH2 = false;
    currentH2 = null;
    continue;
  }
  if (heading.level === 2) {
    seenH2 = true;
    currentH2 = heading.text;
    continue;
  }
  if (heading.level === 3) {
    if (!seenH2) {
      hierarchyOk = false;
      fail('H2/H3 hierarchy', `H3 "${heading.text}" appears before any H2`);
    }
    if (/^Method [1-5]:/.test(heading.text)) methodsParent.push({ method: heading.text, parent: currentH2 });
  }
  if (heading.level > 3) {
    hierarchyOk = false;
    fail('H2/H3 hierarchy', `unexpected H${heading.level} "${heading.text}"`);
  }
}
const misplaced = methodsParent.filter((item) => item.parent !== '5 methods for creating teams');
if (methodsParent.length === 5 && misplaced.length === 0 && hierarchyOk) {
  pass('H2/H3 hierarchy', 'Method 1–5 nest under "5 methods for creating teams"');
} else if (misplaced.length) {
  fail('H2/H3 hierarchy', misplaced.map((item) => `${item.method} under "${item.parent}"`).join('; '));
} else if (methodsParent.length !== 5) {
  fail('H2/H3 hierarchy', `expected 5 method H3s, found ${methodsParent.length}`);
}

const skillTiersIndex = headings.findIndex((heading) => heading.text === 'How do I balance teams with skill tiers?');
const nextAfterSkill = headings.slice(skillTiersIndex + 1).find((heading) => heading.level <= 2);
if (skillTiersIndex >= 0 && nextAfterSkill && nextAfterSkill.text === 'Fast workflow if you only have 30 seconds') {
  pass('skill-tier section nesting', 'no Method H3s remain under the skill-tier H2');
} else {
  fail('skill-tier section nesting', `unexpected heading after skill tiers: ${nextAfterSkill ? nextAfterSkill.text : '(none)'}`);
}

// 3. FAQ HTML === FAQ Schema
let schemaFaq = [];
try {
  const faqPage = extractJsonLd(html).find((item) => item['@type'] === 'FAQPage');
  schemaFaq = (faqPage?.mainEntity || []).map((entry) => ({
    question: textOnly(entry.name || ''),
    answer: textOnly(entry.acceptedAnswer?.text || ''),
  }));
} catch (error) {
  fail('FAQ HTML === FAQ Schema', `JSON-LD parse error: ${error.message}`);
}
const visibleFaq = extractVisibleFaq(html);
if (visibleFaq.length === 0) {
  fail('FAQ HTML === FAQ Schema', 'could not extract visible FAQ items');
} else if (visibleFaq.length !== schemaFaq.length) {
  fail('FAQ HTML === FAQ Schema', `visible ${visibleFaq.length} vs schema ${schemaFaq.length}`);
} else {
  const mismatches = [];
  for (let i = 0; i < visibleFaq.length; i += 1) {
    if (visibleFaq[i].question !== schemaFaq[i].question) {
      mismatches.push(`Q${i + 1} question differs`);
    }
    if (visibleFaq[i].answer !== schemaFaq[i].answer) {
      mismatches.push(`Q${i + 1} answer differs\n    HTML:   ${visibleFaq[i].answer}\n    Schema: ${schemaFaq[i].answer}`);
    }
  }
  if (mismatches.length === 0) {
    pass('FAQ HTML === FAQ Schema', `${visibleFaq.length} questions match verbatim`);
  } else {
    fail('FAQ HTML === FAQ Schema', mismatches.join('\n    '));
  }
}

// 4. OG sync with canonical metadata
const title = getTitle(html);
const metaDescription = getMeta(html, 'name', 'description');
const canonical = getCanonical(html);
const ogTitle = getMeta(html, 'property', 'og:title');
const ogDescription = getMeta(html, 'property', 'og:description');
const ogUrl = getMeta(html, 'property', 'og:url');
const ogMismatches = [];
if (title !== 'Create Balanced Teams for Class, Sports, and Projects') {
  ogMismatches.push(`title changed unexpectedly: ${title}`);
}
if (!metaDescription) ogMismatches.push('missing meta description');
if (canonical !== CANONICAL) ogMismatches.push(`canonical is ${canonical}`);
if (ogTitle !== title) ogMismatches.push(`og:title "${ogTitle}" !== title "${title}"`);
if (ogDescription !== metaDescription) ogMismatches.push('og:description does not match meta description');
if (ogUrl !== canonical) ogMismatches.push(`og:url "${ogUrl}" !== canonical "${canonical}"`);
if (ogMismatches.length === 0) {
  pass('OG sync', 'og:title, og:description, and og:url match canonical metadata');
} else {
  fail('OG sync', ogMismatches.join('; '));
}

// 5. Internal link targets
const hrefs = [...html.matchAll(/\b(?:href|src)=["']([^"']+)["']/gi)].map((match) => match[1]);
const missing = [];
const checked = new Set();
for (const href of hrefs) {
  const resolved = resolvePublicTarget(href);
  if (resolved.skip) continue;
  if (checked.has(resolved.href)) continue;
  checked.add(resolved.href);
  if (!resolved.found) missing.push(resolved.href);
}
if (missing.length === 0) {
  pass('internal link targets', `${checked.size} unique internal targets exist`);
} else {
  fail('internal link targets', `missing: ${missing.join(', ')}`);
}

const bidirectional = [
  ['guides/random-team-generator-for-classroom/index.html', '/guides/random-team-generator-for-classroom/'],
  ['guides/random-generators-for-teachers/index.html', '/guides/random-generators-for-teachers/'],
  ['tools/random-team-generator/index.html', '/tools/random-team-generator/'],
  ['tools/random-card-picker/index.html', '/tools/random-card-picker/'],
];
const missingBacklinks = [];
for (const [relPath, outbound] of bidirectional) {
  if (!html.includes(`href="${outbound}"`)) missingBacklinks.push(`guide missing ${outbound}`);
  if (!fileContainsGuideLink(relPath)) missingBacklinks.push(`${relPath} does not link back`);
}
if (missingBacklinks.length === 0) {
  pass('bidirectional knowledge links', 'classroom, teachers, team generator, and card picker');
} else {
  fail('bidirectional knowledge links', missingBacklinks.join('; '));
}

// 6. Inconsistent social-loafing numbers removed
const loafingHits = [];
if (/larger than 4/i.test(html)) loafingHits.push('larger than 4');
if (/larger than 6-7/i.test(html)) loafingHits.push('larger than 6-7');
if (/6-7/.test(html) && /social loafer/i.test(html)) loafingHits.push('6-7 near social loafer');
if (/Research (?:consistently )?shows/i.test(html) && /social loafer/i.test(html)) {
  loafingHits.push('unsourced research claim about social loafers');
}
if (loafingHits.length === 0) {
  pass('social-loafing numbers removed', 'no larger-than-4 or larger-than-6-7 thresholds');
} else {
  fail('social-loafing numbers removed', loafingHits.join(', '));
}

// 7. Old repeat-combination claim removed; replacement wording present
const OLD_REPEAT_CLAIM = 'creates different combinations every time you click';
const NEW_REPEAT_WORDING = 'A random team generator reshuffles the participant list each time, but previous teammates may be grouped together again. If avoiding repeat pairings matters, keep a record of previous teams and review each new assignment.';
const visibleFaqText = visibleFaq.map((item) => item.answer).join(' ');
const schemaFaqText = schemaFaq.map((item) => item.answer).join(' ');
const repeatClaimHits = [];
if (html.includes(OLD_REPEAT_CLAIM) || /different combinations every time you click/i.test(html)) {
  repeatClaimHits.push('old repeat-combination claim still present');
}
if (!visibleFaqText.includes(NEW_REPEAT_WORDING)) {
  repeatClaimHits.push('visible FAQ missing the factual reshuffle wording');
}
if (!schemaFaqText.includes(NEW_REPEAT_WORDING)) {
  repeatClaimHits.push('FAQ Schema missing the factual reshuffle wording');
}
if (repeatClaimHits.length === 0) {
  pass('repeat-combination claim removed', 'old click-combination wording is gone from HTML and Schema');
} else {
  fail('repeat-combination claim removed', repeatClaimHits.join('; '));
}

const guaranteeHits = [];
if (/naturally balanc(?:es|ing) overall skill/i.test(html)) {
  guaranteeHits.push('naturally balances overall skill');
}
if (/distribute talent evenly/i.test(html)) {
  guaranteeHits.push('distribute talent evenly');
}
if (/Best balance when skill levels matter/i.test(html)) {
  guaranteeHits.push('Best balance when skill levels matter');
}
if (guaranteeHits.length === 0) {
  pass('serpentine balance claims softened', 'no remaining optimal-balance guarantees');
} else {
  fail('serpentine balance claims softened', guaranteeHits.join(', '));
}

// Extra numeric sanity checks for the preserved examples
const numericChecks = [
  {
    name: 'skill-tier example totals 15',
    ok: 3 + 6 + 6 === 15 && 3 * (1 + 2 + 2) === 15
      && html.includes('three teams with three advanced, six intermediate, and six beginner players')
      && html.includes('give each team one randomized advanced player, two randomized intermediate players, and two randomized beginner players'),
  },
  {
    name: 'odd-number example 21 people',
    ok: 3 * 7 === 21 && 2 * 10 + 1 === 21
      && html.includes('Instead of 3 teams of 7, make 2 teams of 10 and rotate the remaining person'),
  },
  {
    name: 'serpentine two-team order',
    ok: html.includes('Team A gets player 1')
      && html.includes('Team B gets players 2 and 3')
      && html.includes('Team A gets players 4 and 5'),
  },
  {
    name: 'card picker 13-card limit',
    ok: html.includes('deals at most 13 cards per click')
      && fs.readFileSync(path.join(PUBLIC_DIR, 'tools/random-card-picker/index.html'), 'utf8').includes('1 to 13'),
  },
];
for (const check of numericChecks) {
  if (check.ok) pass(check.name);
  else fail(check.name, 'numeric example missing or inconsistent');
}

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.svg')) return 'image/svg+xml';
  if (filePath.endsWith('.png')) return 'image/png';
  if (filePath.endsWith('.ico')) return 'image/x-icon';
  return 'application/octet-stream';
}

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const safePath = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
    let filePath = path.join(PUBLIC_DIR, safePath);
    if (safePath.endsWith('/')) filePath = path.join(filePath, 'index.html');
    if (!filePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    fs.readFile(filePath, (error, data) => {
      if (error) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': contentType(filePath) });
      res.end(data);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, origin: `http://127.0.0.1:${port}` });
    });
  });
}

async function answerState(page, index) {
  return page.locator('.faq details').nth(index).evaluate((details) => {
    const answer = details.querySelector('.faq-answer');
    const style = getComputedStyle(answer);
    const rect = answer.getBoundingClientRect();
    return {
      open: details.open,
      height: rect.height,
      opacity: Number(style.opacity),
      visibility: style.visibility,
      text: (answer.textContent || '').replace(/\s+/g, ' ').trim(),
    };
  });
}

async function assertReadableAnswer(page, index, expected, label) {
  const state = await answerState(page, index);
  const problems = [];
  if (!state.open) problems.push('details is closed');
  if (!(state.height > 20)) problems.push(`height ${state.height} is not > 20`);
  if (!(state.opacity > 0)) problems.push(`opacity ${state.opacity} is not > 0`);
  if (state.visibility === 'hidden') problems.push('visibility is hidden');
  if (state.text !== expected) problems.push(`visible text mismatch\n      got: ${state.text}\n      expected: ${expected}`);
  if (problems.length) {
    fail(label, problems.join('; '));
    return false;
  }
  return true;
}

async function runViewportFaqChecks(browser, origin, viewport, viewportName) {
  const page = await browser.newPage({ viewport });
  await page.goto(`${origin}/guides/how-to-create-balanced-teams/`, { waitUntil: 'networkidle' });
  const details = page.locator('.faq details');
  const count = await details.count();
  if (count !== 4) {
    fail(`${viewportName} FAQ count`, `expected 4 details items, found ${count}`);
    await page.close();
    return;
  }

  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    innerWidth: window.innerWidth,
  }));
  if (overflow.scrollWidth > overflow.innerWidth + 1) {
    fail(`${viewportName} horizontal overflow`, `scrollWidth ${overflow.scrollWidth} > innerWidth ${overflow.innerWidth}`);
  } else {
    pass(`${viewportName} horizontal overflow`, `scrollWidth ${overflow.scrollWidth} <= innerWidth ${overflow.innerWidth}`);
  }

  let allOpenCloseOk = true;
  for (let i = 0; i < 4; i += 1) {
    const item = details.nth(i);
    const summary = item.locator('summary');
    await summary.click();
    const opened = await assertReadableAnswer(
      page,
      i,
      schemaFaq[i].answer,
      `${viewportName} FAQ ${i + 1} open visibility`,
    );
    if (!opened) allOpenCloseOk = false;
    await summary.click();
    const closed = await item.evaluate((el) => el.open);
    if (closed) {
      fail(`${viewportName} FAQ ${i + 1} close`, 'details stayed open after second click');
      allOpenCloseOk = false;
    }
  }
  if (allOpenCloseOk) {
    pass(`${viewportName} FAQ open/close`, 'all 4 answers visible, match Schema, and close again');
  }

  const first = details.nth(0);
  const firstSummary = first.locator('summary');
  await firstSummary.focus();
  await page.keyboard.press('Enter');
  const enterOpened = await assertReadableAnswer(
    page,
    0,
    schemaFaq[0].answer,
    `${viewportName} FAQ keyboard Enter open`,
  );
  await firstSummary.focus();
  await page.keyboard.press('Enter');
  const enterClosed = !(await first.evaluate((el) => el.open));
  if (!enterClosed) fail(`${viewportName} FAQ keyboard Enter close`, 'Enter did not close the first FAQ');

  await firstSummary.focus();
  await page.keyboard.press('Space');
  const spaceOpened = await assertReadableAnswer(
    page,
    0,
    schemaFaq[0].answer,
    `${viewportName} FAQ keyboard Space open`,
  );
  await firstSummary.focus();
  await page.keyboard.press('Space');
  const spaceClosed = !(await first.evaluate((el) => el.open));
  if (!spaceClosed) fail(`${viewportName} FAQ keyboard Space close`, 'Space did not close the first FAQ');

  if (enterOpened && enterClosed && spaceOpened && spaceClosed) {
    pass(`${viewportName} FAQ keyboard`, 'Enter and Space toggle a readable answer');
  }

  await page.close();
}

async function runBrowserFaqChecks() {
  const { server, origin } = await startStaticServer();
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewportFaqChecks(browser, origin, { width: 1280, height: 800 }, 'desktop 1280x800');
    await runViewportFaqChecks(browser, origin, { width: 390, height: 844 }, 'mobile 390x844');
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

await runBrowserFaqChecks();

console.log('');
console.log(`Results: ${passes.length} PASS, ${failures.length} FAIL`);
if (failures.length) {
  console.error('Balanced teams guide checks failed.');
  process.exit(1);
}
console.log('All balanced teams guide checks passed.');
