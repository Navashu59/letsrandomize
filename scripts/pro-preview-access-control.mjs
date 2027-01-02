#!/usr/bin/env node
/**
 * Phase 1 Pages Function harness.
 * Serves the real onRequest middleware over HTTP and proves unauthorized
 * requests never receive the frozen 38C bytes.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { onRequest } from '../functions/pro-preview-sandbox/_middleware.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const FROZEN = path.join(PUBLIC, 'pro-preview-sandbox/app/index.html');
const EXPECTED_SHA = 'a0d40bbd76007d4525f98dcce1814cbb3cbfd8b94d4c469d4c78b87fbb9be4bc';
const EXPECTED_BYTES = 252518;
const SENTINELS = ['lrpro38c.v1', 'Internal Prototype', 'LRProEngine'];
const BASE = '0efb4f3aa811a63b2d31f7d05b24179352f52066';

const results = [];
function record(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log((pass ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
}

function frozenBytes() {
  return fs.readFileSync(FROZEN);
}

const raw = frozenBytes();
const sha = crypto.createHash('sha256').update(raw).digest('hex');
record('T1 frozen 38C bytes and SHA-256', sha === EXPECTED_SHA && raw.length === EXPECTED_BYTES, 'bytes=' + raw.length + ' sha256=' + sha);

const routes = JSON.parse(fs.readFileSync(path.join(PUBLIC, '_routes.json'), 'utf8'));
record(
  '_routes.json invokes the sandbox function',
  routes.version === 1 && routes.include.includes('/pro-preview-sandbox') && routes.include.includes('/pro-preview-sandbox/*') && !routes.exclude.some((rule) => rule.includes('pro-preview-sandbox')),
  JSON.stringify(routes)
);

const headersFile = fs.readFileSync(path.join(PUBLIC, '_headers'), 'utf8');
const proConfigHeaderBlock = (headersFile.split('/assets/js/pro-config.js')[1] || '').split(/\n\s*\n/)[0];
const proConfigDetach = proConfigHeaderBlock.indexOf('! Cache-Control');
const proConfigCache = proConfigHeaderBlock.indexOf('Cache-Control: public, max-age=60, must-revalidate');
record(
  '_headers keeps global DENY and scopes SAMEORIGIN to the app',
  headersFile.includes('X-Frame-Options: DENY') && headersFile.includes('/assets/js/pro-config.js') && headersFile.includes('max-age=60') && proConfigDetach !== -1 && proConfigCache !== -1 && proConfigDetach < proConfigCache && headersFile.includes('/pro-preview-sandbox/app/*') && headersFile.includes('X-Frame-Options: SAMEORIGIN') && headersFile.includes("frame-ancestors 'self'"),
  'headers file present'
);

const sitemap = fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8');
record('sitemap lists /pro/ and omits the sandbox', sitemap.includes('https://letsrandomize.org/pro/') && !sitemap.includes('pro-preview-sandbox'), '');

function decodeSeoText(value) {
  return String(value)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function extractSeo(html) {
  const title = (html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '';
  const description = (html.match(/<meta\s+name="description"\s+content="([^"]*)"/i) || [])[1] || '';
  const canonical = (html.match(/<link\s+rel="canonical"\s+href="([^"]*)"/i) || [])[1] || '';
  const h1 = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
  const jsonLd = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map((m) => m[1].trim());
  return { title, description, canonical, h1, jsonLd };
}

function extractAimTrainerBaselineSeo(html) {
  const seo = extractSeo(html);
  return {
    title: decodeSeoText(seo.title),
    description: decodeSeoText(seo.description),
    canonical: seo.canonical,
    h1: seo.h1.map(decodeSeoText),
    jsonLd: [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map((m) => JSON.parse(m[1]))
  };
}

function extractListRandomizerBaselineSeo(html) {
  const seo = extractSeo(html);
  return {
    title: seo.title,
    description: seo.description,
    canonical: seo.canonical,
    h1: seo.h1,
    jsonLd: [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map((m) => JSON.parse(m[1]))
  };
}

const seoFiles = ['public/index.html'];
for (const name of fs.readdirSync(path.join(PUBLIC, 'tools'))) {
  const file = path.join('public/tools', name, 'index.html');
  if (fs.existsSync(path.join(ROOT, file))) seoFiles.push(file);
}
let seoDrift = [];
const aimTrainerFile = 'public/tools/aim-trainer/index.html';
const aimTrainerBaseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/aim-trainer-seo.json'), 'utf8'));
const reactionTimeFile = 'public/tools/reaction-time-test/index.html';
const reactionTimeBaseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/reaction-time-test-seo.json'), 'utf8'));
const listRandomizerFile = 'public/tools/list-randomizer/index.html';
const listRandomizerBaseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/list-randomizer-seo.json'), 'utf8'));
const diceRollerFile = 'public/tools/dice-roller/index.html';
const diceRollerBaseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/dice-roller-seo.json'), 'utf8'));
const coinFlipFile = 'public/tools/coin-flip-simulator/index.html';
const coinFlipBaseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/coin-flip-simulator-seo.json'), 'utf8'));
const wordGeneratorFile = 'public/tools/random-word-generator/index.html';
const wordGeneratorBaseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/random-word-generator-seo.json'), 'utf8'));
const dateGeneratorFile = 'public/tools/random-date-generator/index.html';
const dateGeneratorBaseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/random-date-generator-seo.json'), 'utf8'));
const colorGeneratorFile = 'public/tools/random-color-generator/index.html';
const colorGeneratorBaseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/random-color-generator-seo.json'), 'utf8'));
const decisionMakerFile = 'public/tools/random-decision-maker/index.html';
const decisionMakerBaseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/random-decision-maker-seo.json'), 'utf8'));
const spinTheWheelFile = 'public/tools/spin-the-wheel/index.html';
const spinTheWheelBaseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/spin-the-wheel-seo.json'), 'utf8'));
const letterGeneratorFile = 'public/tools/random-letter-generator/index.html';
const letterGeneratorBaseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/random-letter-generator-seo.json'), 'utf8'));
const emojiGeneratorFile = 'public/tools/random-emoji-generator/index.html';
const emojiGeneratorBaseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/random-emoji-generator-seo.json'), 'utf8'));
const countryGeneratorFile = 'public/tools/random-country-generator/index.html';
const countryGeneratorBaseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/random-country-generator-seo.json'), 'utf8'));
const poemGeneratorFile = 'public/tools/random-poem-generator/index.html';
const poemGeneratorBaseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/random-poem-generator-seo.json'), 'utf8'));
const quoteGeneratorFile = 'public/tools/random-quote-generator/index.html';
const quoteGeneratorBaseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/random-quote-generator-seo.json'), 'utf8'));
const sentenceGeneratorFile = 'public/tools/random-sentence-generator/index.html';
const sentenceGeneratorBaseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/baselines/random-sentence-generator-seo.json'), 'utf8'));
for (const file of seoFiles) {
  if (file === aimTrainerFile) {
    const current = extractAimTrainerBaselineSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const expected = {
      title: aimTrainerBaseline.title,
      description: aimTrainerBaseline.description,
      canonical: aimTrainerBaseline.canonical,
      h1: aimTrainerBaseline.h1,
      jsonLd: aimTrainerBaseline.jsonLd
    };
    if (JSON.stringify(current) !== JSON.stringify(expected)) seoDrift.push(file);
    continue;
  }
  if (file === reactionTimeFile) {
    const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const expected = {
      title: reactionTimeBaseline.title,
      description: reactionTimeBaseline.description,
      canonical: reactionTimeBaseline.canonical,
      h1: reactionTimeBaseline.h1,
      jsonLd: reactionTimeBaseline.jsonLd
    };
    if (JSON.stringify(current) !== JSON.stringify(expected)) seoDrift.push(file);
    continue;
  }
  if (file === listRandomizerFile) {
    const current = extractListRandomizerBaselineSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const expected = {
      title: listRandomizerBaseline.title,
      description: listRandomizerBaseline.description,
      canonical: listRandomizerBaseline.canonical,
      h1: listRandomizerBaseline.h1,
      jsonLd: listRandomizerBaseline.jsonLd
    };
    if (JSON.stringify(current) !== JSON.stringify(expected)) seoDrift.push(file);
    continue;
  }
  if (file === diceRollerFile) {
    const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const expected = {
      title: diceRollerBaseline.title,
      description: diceRollerBaseline.description,
      canonical: diceRollerBaseline.canonical,
      h1: diceRollerBaseline.h1,
      jsonLd: diceRollerBaseline.jsonLd
    };
    if (JSON.stringify(current) !== JSON.stringify(expected)) seoDrift.push(file);
    continue;
  }
  if (file === coinFlipFile) {
    const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const expected = {
      title: coinFlipBaseline.title,
      description: coinFlipBaseline.description,
      canonical: coinFlipBaseline.canonical,
      h1: coinFlipBaseline.h1,
      jsonLd: coinFlipBaseline.jsonLd
    };
    if (JSON.stringify(current) !== JSON.stringify(expected)) seoDrift.push(file);
    continue;
  }
  if (file === wordGeneratorFile) {
    const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const expected = {
      title: wordGeneratorBaseline.title,
      description: wordGeneratorBaseline.description,
      canonical: wordGeneratorBaseline.canonical,
      h1: wordGeneratorBaseline.h1,
      jsonLd: wordGeneratorBaseline.jsonLd
    };
    if (JSON.stringify(current) !== JSON.stringify(expected)) seoDrift.push(file);
    continue;
  }
  if (file === dateGeneratorFile) {
    const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const expected = {
      title: dateGeneratorBaseline.title,
      description: dateGeneratorBaseline.description,
      canonical: dateGeneratorBaseline.canonical,
      h1: dateGeneratorBaseline.h1,
      jsonLd: dateGeneratorBaseline.jsonLd
    };
    if (JSON.stringify(current) !== JSON.stringify(expected)) seoDrift.push(file);
    continue;
  }
  if (file === colorGeneratorFile) {
    const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const expected = {
      title: colorGeneratorBaseline.title,
      description: colorGeneratorBaseline.description,
      canonical: colorGeneratorBaseline.canonical,
      h1: colorGeneratorBaseline.h1,
      jsonLd: colorGeneratorBaseline.jsonLd
    };
    if (JSON.stringify(current) !== JSON.stringify(expected)) seoDrift.push(file);
    continue;
  }
  if (file === decisionMakerFile) {
    const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const expected = {
      title: decisionMakerBaseline.title,
      description: decisionMakerBaseline.description,
      canonical: decisionMakerBaseline.canonical,
      h1: decisionMakerBaseline.h1,
      jsonLd: decisionMakerBaseline.jsonLd
    };
    if (JSON.stringify(current) !== JSON.stringify(expected)) seoDrift.push(file);
    continue;
  }
  if (file === spinTheWheelFile) {
    const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const expected = {
      title: spinTheWheelBaseline.title,
      description: spinTheWheelBaseline.description,
      canonical: spinTheWheelBaseline.canonical,
      h1: spinTheWheelBaseline.h1,
      jsonLd: spinTheWheelBaseline.jsonLd
    };
    if (JSON.stringify(current) !== JSON.stringify(expected)) seoDrift.push(file);
    continue;
  }
  if (file === letterGeneratorFile) {
    const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const expected = {
      title: letterGeneratorBaseline.title,
      description: letterGeneratorBaseline.description,
      canonical: letterGeneratorBaseline.canonical,
      h1: letterGeneratorBaseline.h1,
      jsonLd: letterGeneratorBaseline.jsonLd
    };
    if (JSON.stringify(current) !== JSON.stringify(expected)) seoDrift.push(file);
    continue;
  }
  if (file === emojiGeneratorFile) {
    const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const expected = {
      title: emojiGeneratorBaseline.title,
      description: emojiGeneratorBaseline.description,
      canonical: emojiGeneratorBaseline.canonical,
      h1: emojiGeneratorBaseline.h1,
      jsonLd: emojiGeneratorBaseline.jsonLd
    };
    if (JSON.stringify(current) !== JSON.stringify(expected)) seoDrift.push(file);
    continue;
  }
  if (file === countryGeneratorFile) {
    const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const expected = {
      title: countryGeneratorBaseline.title,
      description: countryGeneratorBaseline.description,
      canonical: countryGeneratorBaseline.canonical,
      h1: countryGeneratorBaseline.h1,
      jsonLd: countryGeneratorBaseline.jsonLd
    };
    if (JSON.stringify(current) !== JSON.stringify(expected)) seoDrift.push(file);
    continue;
  }
  if (file === poemGeneratorFile) {
    const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const expected = {
      title: poemGeneratorBaseline.title,
      description: poemGeneratorBaseline.description,
      canonical: poemGeneratorBaseline.canonical,
      h1: poemGeneratorBaseline.h1,
      jsonLd: poemGeneratorBaseline.jsonLd
    };
    if (JSON.stringify(current) !== JSON.stringify(expected)) seoDrift.push(file);
    continue;
  }
  if (file === quoteGeneratorFile) {
    const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const expected = {
      title: quoteGeneratorBaseline.title,
      description: quoteGeneratorBaseline.description,
      canonical: quoteGeneratorBaseline.canonical,
      h1: quoteGeneratorBaseline.h1,
      jsonLd: quoteGeneratorBaseline.jsonLd
    };
    if (JSON.stringify(current) !== JSON.stringify(expected)) seoDrift.push(file);
    continue;
  }
  if (file === sentenceGeneratorFile) {
    const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const expected = {
      title: sentenceGeneratorBaseline.title,
      description: sentenceGeneratorBaseline.description,
      canonical: sentenceGeneratorBaseline.canonical,
      h1: sentenceGeneratorBaseline.h1,
      jsonLd: sentenceGeneratorBaseline.jsonLd
    };
    if (JSON.stringify(current) !== JSON.stringify(expected)) seoDrift.push(file);
    continue;
  }
  if (file === 'public/tools/random-joke-generator/index.html') {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const current = extractSeo(html);
    const titleOk = current.title === 'Random Joke Generator — Clean Jokes for All Ages';
    const descriptionOk = html.includes('Generate random clean jokes instantly. 40+ jokes across dad jokes, puns, one-liners, and knock-knock categories. Reveal punchlines and share with friends.');
    const canonicalOk = html.includes('https://letsrandomize.org/tools/random-joke-generator/');
    const h1Ok = JSON.stringify(current.h1) === JSON.stringify(['Random Joke Generator']);
    const jsonLdOk = html.includes('"@type":"SoftwareApplication"')
      && html.includes('"@type":"BreadcrumbList"')
      && html.includes('"@type":"FAQPage"')
      && html.includes('"@type":"Article"')
      && html.includes('"name": "Sam Parker"')
      && html.includes('"datePublished":"2026-02-14"')
      && html.includes('"datePublished":"2025-01-15"')
      && html.includes('"dateModified":"2026-12-31"')
      && html.includes('Single-line one-liners display the complete joke right away.')
      && html.includes('On desktop, Share copies the joke text and the tool link to your clipboard');
    if (!titleOk || !descriptionOk || !canonicalOk || !h1Ok || !jsonLdOk) seoDrift.push(file);
    continue;
  }
  if (file === 'public/tools/random-username-generator/index.html') {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const current = extractSeo(html);
    const titleOk = current.title === 'Random Username Generator';
    const descriptionOk = html.includes('Generate up to 20 random usernames at once. Choose Gaming, Professional, or Cute styles, with optional numbers and separators. Free, with no ads.');
    const canonicalOk = html.includes('https://letsrandomize.org/tools/random-username-generator/');
    const h1Ok = JSON.stringify(current.h1) === JSON.stringify(['Random Username Generator']);
    const jsonLdOk = html.includes('"@type":"SoftwareApplication"')
      && html.includes('"@type":"BreadcrumbList"')
      && html.includes('"@type":"FAQPage"')
      && html.includes('"@type":"Article"')
      && html.includes('"name": "Sam Parker"')
      && html.includes('"datePublished":"2026-02-14"')
      && html.includes('"datePublished":"2025-02-01"')
      && html.includes('"headline":"Random Username Generator"')
      && html.includes('This generator does not check live platform availability.');
    if (!titleOk || !descriptionOk || !canonicalOk || !h1Ok || !jsonLdOk) seoDrift.push(file);
    continue;
  }
  if (file === 'public/tools/never-have-i-ever-generator/index.html') {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const current = extractSeo(html);
    const titleOk = current.title === 'Never Have I Ever Generator — Clean Questions';
    const descriptionOk = html.includes('Generate 100 clean Never Have I Ever prompts for parties and icebreakers. Choose General, Funny, Travel, or Skills. Free, with no ads or sign-up.');
    const canonicalOk = html.includes('https://letsrandomize.org/tools/never-have-i-ever-generator/');
    const h1Ok = JSON.stringify(current.h1) === JSON.stringify(['Never Have I Ever Generator']);
    const jsonLdOk = html.includes('"@type": "SoftwareApplication"')
      && html.includes('"@type": "BreadcrumbList"')
      && html.includes('"@type": "FAQPage"')
      && html.includes('"@type": "Article"')
      && html.includes('"name": "Sam Parker"')
      && html.includes('"datePublished": "2026-02-28"')
      && html.includes('No. All four categories contain general-audience prompts. There is no adult or spicy category.');
    if (!titleOk || !descriptionOk || !canonicalOk || !h1Ok || !jsonLdOk) seoDrift.push(file);
    continue;
  }
  if (file === 'public/tools/truth-or-dare-generator/index.html') {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const current = extractSeo(html);
    const titleOk = current.title === 'Truth or Dare Generator — Clean Random Questions &amp; Dares'
      || current.title === 'Truth or Dare Generator — Clean Random Questions & Dares';
    const descriptionOk = html.includes('Generate 119 clean Truth or Dare prompts for friends, family, and parties. Choose Truth, Dare, or mixed, with no repeats by default. Free, no ads or sign-up.');
    const canonicalOk = html.includes('https://letsrandomize.org/tools/truth-or-dare-generator/');
    const h1Ok = JSON.stringify(current.h1) === JSON.stringify(['Truth or Dare Generator']);
    const jsonLdOk = current.jsonLd.length === 1
      && current.jsonLd[0].includes('"@type": "SoftwareApplication"')
      && current.jsonLd[0].includes('"@type": "BreadcrumbList"')
      && current.jsonLd[0].includes('"@type": "FAQPage"')
      && !html.includes('"@type": "Article"')
      && !html.includes('datePublished')
      && !html.includes('dateModified');
    if (!titleOk || !descriptionOk || !canonicalOk || !h1Ok || !jsonLdOk) seoDrift.push(file);
    continue;
  }
  if (file === 'public/tools/random-name-generator/index.html') {
    const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const base = extractSeo(execSync('git show ' + BASE + ':' + file, { cwd: ROOT, encoding: 'utf8' }));
    const titleUnchanged = current.title === base.title;
    const canonicalUnchanged = current.canonical === base.canonical;
    const h1Unchanged = JSON.stringify(current.h1) === JSON.stringify(base.h1);
    const publishedKept = current.jsonLd.some((block) => block.includes('"datePublished":"2026-02-14"'));
    if (!titleUnchanged || !canonicalUnchanged || !h1Unchanged || !publishedKept) seoDrift.push(file);
    continue;
  }
  if (file === 'public/tools/random-question-generator/index.html') {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const current = extractSeo(html);
    const canonicalHref = (html.match(/<link\b[^>]*rel=["']canonical["'][^>]*>/i) || html.match(/<link\b[^>]*href=["']https:\/\/letsrandomize\.org\/tools\/random-question-generator\/["'][^>]*rel=["']canonical["'][^>]*>/i) || [''])[0];
    const canonicalOk = /href=["']https:\/\/letsrandomize\.org\/tools\/random-question-generator\/["']/.test(canonicalHref) || current.canonical === 'https://letsrandomize.org/tools/random-question-generator/';
    const h1Ok = JSON.stringify(current.h1) === JSON.stringify(['Random Question Generator']);
    const publishedKept = current.jsonLd.some((block) => block.includes('"datePublished": "2026-02-28"') || block.includes('"datePublished":"2026-02-28"'));
    if (!canonicalOk || !h1Ok || !publishedKept) seoDrift.push(file);
    continue;
  }
  if (file === 'public/tools/chimp-test/index.html') {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const current = extractSeo(html);
    const base = extractSeo(execSync('git show ' + BASE + ':' + file, { cwd: ROOT, encoding: 'utf8' }));
    const titleUnchanged = current.title === base.title;
    const descriptionUnchanged = current.description === base.description;
    const canonicalUnchanged = current.canonical === base.canonical;
    const h1Unchanged = JSON.stringify(current.h1) === JSON.stringify(base.h1);
    const publishedKept = html.includes('"datePublished":"2026-02-22"');
    const modifiedUpdated = html.includes('"dateModified":"2026-12-31"')
      && !html.includes('"dateModified":"2026-02-22"');
    function stripFaq(blocks) {
      return blocks.map((block) => {
        const nodes = JSON.parse(block);
        return JSON.stringify(nodes.map((node) => (node && node['@type'] === 'FAQPage' ? { '@type': 'FAQPage' } : node)));
      });
    }
    let faqOk = false;
    try {
      const nodes = JSON.parse(current.jsonLd[0]);
      const faq = nodes.find((node) => node['@type'] === 'FAQPage');
      faqOk = Boolean(faq && Array.isArray(faq.mainEntity) && faq.mainEntity.length === 6);
    } catch {}
    const jsonLdFrozenAsideFaqAndDateModified = JSON.stringify(stripFaq(current.jsonLd.map((block) =>
      block.replaceAll('"dateModified":"2026-12-31"', '"dateModified":"2026-02-22"')))) === JSON.stringify(stripFaq(base.jsonLd));
    if (!titleUnchanged || !descriptionUnchanged || !canonicalUnchanged || !h1Unchanged || !publishedKept || !modifiedUpdated || !jsonLdFrozenAsideFaqAndDateModified || !faqOk) seoDrift.push(file);
    continue;
  }
  if (file === 'public/tools/memory-test/index.html') {
    const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const base = extractSeo(execSync('git show ' + BASE + ':' + file, { cwd: ROOT, encoding: 'utf8' }));
    const titleUnchanged = current.title === base.title;
    const descriptionUnchanged = current.description === base.description;
    const canonicalUnchanged = current.canonical === base.canonical;
    const h1Unchanged = JSON.stringify(current.h1) === JSON.stringify(base.h1);
    const publishedKept = current.jsonLd.some((block) => block.includes('"datePublished":"2026-02-22"'));
    const modifiedUpdated = current.jsonLd.some((block) => block.includes('"dateModified":"2027-01-01"'))
      && !current.jsonLd.some((block) => block.includes('"dateModified":"2026-12-10"'));
    const approvedFaqQ = 'Is there a maximum level or world record for this sequence memory test?';
    const approvedFaqA = 'The game has no fixed level cap. After the first 16 levels, tiles can repeat in the growing sequence. Challenge links currently support completed levels up to 60, but you can still play beyond level 60 and share your full score using Share Score. We do not maintain a verified world-record leaderboard for this game. Scores from other sequence memory tests are not directly comparable because their grid sizes, playback speeds, and retry rules may differ.';
    const approvedFaqSnippet = ',{"@type":"Question","name":"' + approvedFaqQ + '","acceptedAnswer":{"@type":"Answer","text":"' + approvedFaqA + '"}}';
    let faqOk = false;
    try {
      const faq = JSON.parse(current.jsonLd[0]).find((node) => node['@type'] === 'FAQPage');
      const last = faq && faq.mainEntity && faq.mainEntity[faq.mainEntity.length - 1];
      faqOk = Boolean(faq && faq.mainEntity.length === 8 && last && last.name === approvedFaqQ && last.acceptedAnswer && last.acceptedAnswer.text === approvedFaqA);
    } catch {}
    const jsonLdOnlyApprovedFaqAndDate = current.jsonLd.length === 1
      && base.jsonLd.length === 1
      && current.jsonLd[0].includes(approvedFaqSnippet)
      && current.jsonLd[0].replace(approvedFaqSnippet, '').replaceAll('"dateModified":"2027-01-01"', '"dateModified":"2026-12-10"') === base.jsonLd[0];
    if (!titleUnchanged || !descriptionUnchanged || !canonicalUnchanged || !h1Unchanged || !publishedKept || !modifiedUpdated || !jsonLdOnlyApprovedFaqAndDate || !faqOk) seoDrift.push(file);
    continue;
  }
  if (file === 'public/tools/cps-test/index.html') {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const current = extractSeo(html);
    const base = extractSeo(execSync('git show ' + BASE + ':' + file, { cwd: ROOT, encoding: 'utf8' }));
    const titleUnchanged = current.title === base.title;
    const descriptionUnchanged = current.description === base.description;
    const canonicalUnchanged = current.canonical === base.canonical;
    const h1Unchanged = JSON.stringify(current.h1) === JSON.stringify(base.h1);
    const publishedKept = html.includes('"datePublished":"2026-02-22"');
    const modifiedUpdated = html.includes('"dateModified":"2027-01-02"')
      && !html.includes('"dateModified":"2026-03-04"');
    function stripFaq(blocks) {
      return blocks.map((block) => {
        const nodes = JSON.parse(block);
        return JSON.stringify(nodes.map((node) => (node && node['@type'] === 'FAQPage' ? { '@type': 'FAQPage' } : node)));
      });
    }
    let faqOk = false;
    try {
      const nodes = JSON.parse(current.jsonLd[0]);
      const faq = nodes.find((node) => node['@type'] === 'FAQPage');
      faqOk = Boolean(
        faq
        && Array.isArray(faq.mainEntity)
        && faq.mainEntity.length === 7
        && faq.mainEntity[0].name === 'What is a good CPS score?'
        && faq.mainEntity[6].name === 'Is auto-clicking allowed?'
        && /not verified population averages, skill rankings, or competitive player classifications/.test(faq.mainEntity[0].acceptedAnswer.text)
        && /does not verify whether a score was achieved manually/.test(faq.mainEntity[6].acceptedAnswer.text)
      );
    } catch {}
    const jsonLdFrozenAsideFaqAndDateModified = JSON.stringify(stripFaq(current.jsonLd.map((block) =>
      block.replaceAll('"dateModified":"2027-01-02"', '"dateModified":"2026-03-04"')))) === JSON.stringify(stripFaq(base.jsonLd));
    if (!titleUnchanged || !descriptionUnchanged || !canonicalUnchanged || !h1Unchanged || !publishedKept || !modifiedUpdated || !jsonLdFrozenAsideFaqAndDateModified || !faqOk) seoDrift.push(file);
    continue;
  }
  if (file === 'public/tools/number-memory-test/index.html') {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const current = extractSeo(html);
    const base = extractSeo(execSync('git show ' + BASE + ':' + file, { cwd: ROOT, encoding: 'utf8' }));
    const titleUnchanged = current.title === base.title;
    const approvedDescription = 'Test your number memory with a free online digit span game. Remember increasingly long numbers, track your personal best, and see your recent scores.';
    const descriptionOk = current.description === approvedDescription;
    const canonicalUnchanged = current.canonical === base.canonical;
    const h1Unchanged = JSON.stringify(current.h1) === JSON.stringify(base.h1);
    const publishedKept = html.includes('"datePublished":"2026-02-22"');
    const modifiedUpdated = html.includes('"dateModified":"2027-01-02"')
      && !html.includes('"dateModified":"2026-02-22"');
    function stripFaq(blocks) {
      return blocks.map((block) => {
        const nodes = JSON.parse(block);
        return JSON.stringify(nodes.map((node) => (node && node['@type'] === 'FAQPage' ? { '@type': 'FAQPage' } : node)));
      });
    }
    let faqOk = false;
    try {
      const nodes = JSON.parse(current.jsonLd[0]);
      const faq = nodes.find((node) => node['@type'] === 'FAQPage');
      faqOk = Boolean(
        faq
        && Array.isArray(faq.mainEntity)
        && faq.mainEntity.length === 6
        && faq.mainEntity[0].name === 'How many numbers can the average person remember?'
        && faq.mainEntity[5].name === 'Is this test the same as the Human Benchmark number memory?'
        && /not a verified average for this browser game/.test(faq.mainEntity[0].acceptedAnswer.text)
        && /not a clinical digit span or IQ measure/.test(faq.mainEntity[5].acceptedAnswer.text)
        && /does not establish why phone numbers are seven digits/.test(faq.mainEntity[0].acceptedAnswer.text)
        && /not a standardized clinical forward digit span or an IQ test/.test(faq.mainEntity[1].acceptedAnswer.text)
      );
    } catch {}
    const jsonLdFrozenAsideFaqAndDateModified = JSON.stringify(stripFaq(current.jsonLd.map((block) =>
      block.replaceAll('"dateModified":"2027-01-02"', '"dateModified":"2026-02-22"')))) === JSON.stringify(stripFaq(base.jsonLd));
    if (!titleUnchanged || !descriptionOk || !canonicalUnchanged || !h1Unchanged || !publishedKept || !modifiedUpdated || !jsonLdFrozenAsideFaqAndDateModified || !faqOk) seoDrift.push(file);
    continue;
  }
  if (file === 'public/tools/typing-speed-test/index.html') {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const current = extractSeo(html);
    const base = extractSeo(execSync('git show ' + BASE + ':' + file, { cwd: ROOT, encoding: 'utf8' }));
    const titleUnchanged = current.title === base.title;
    const descriptionUnchanged = current.description === base.description;
    const canonicalUnchanged = current.canonical === base.canonical;
    const h1Unchanged = JSON.stringify(current.h1) === JSON.stringify(base.h1);
    const publishedKept = html.includes('"datePublished":"2026-02-22"');
    const modifiedUpdated = html.includes('"dateModified":"2027-01-02"')
      && !html.includes('"dateModified":"2026-02-22"');
    function stripFaq(blocks) {
      return blocks.map((block) => {
        const nodes = JSON.parse(block);
        return JSON.stringify(nodes.map((node) => (node && node['@type'] === 'FAQPage' ? { '@type': 'FAQPage' } : node)));
      });
    }
    let faqOk = false;
    try {
      const nodes = JSON.parse(current.jsonLd[0]);
      const faq = nodes.find((node) => node['@type'] === 'FAQPage');
      faqOk = Boolean(
        faq
        && Array.isArray(faq.mainEntity)
        && faq.mainEntity.length === 6
        && faq.mainEntity[0].name === 'What is a good typing speed?'
        && faq.mainEntity[3].name === 'What is the fastest typing speed ever recorded?'
        && faq.mainEntity[5].name === 'Does keyboard type affect typing speed?'
        && /not a universal population average or a benchmark validated for this test/.test(faq.mainEntity[0].acceptedAnswer.text)
        && /Practice, technique, and familiarity with your keyboard can all influence typing performance\./.test(faq.mainEntity[5].acceptedAnswer.text)
        && /does not maintain a verified world-record leaderboard/.test(faq.mainEntity[3].acceptedAnswer.text)
      );
    } catch {}
    const jsonLdFrozenAsideFaqAndDateModified = JSON.stringify(stripFaq(current.jsonLd.map((block) =>
      block.replaceAll('"dateModified":"2027-01-02"', '"dateModified":"2026-02-22"')))) === JSON.stringify(stripFaq(base.jsonLd));
    if (!titleUnchanged || !descriptionUnchanged || !canonicalUnchanged || !h1Unchanged || !publishedKept || !modifiedUpdated || !jsonLdFrozenAsideFaqAndDateModified || !faqOk) seoDrift.push(file);
    continue;
  }
  if (file === 'public/tools/random-card-picker/index.html') {
    const currentHtml = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const current = extractSeo(currentHtml);
    const base = extractSeo(execSync('git show ' + BASE + ':' + file, { cwd: ROOT, encoding: 'utf8' }));
    const titleUnchanged = current.title === base.title;
    const h1Unchanged = JSON.stringify(current.h1) === JSON.stringify(base.h1);
    const publishedKept = current.jsonLd.some((block) => block.includes('"datePublished": "2026-02-28"') || block.includes('"datePublished":"2026-02-28"'));
    const allowedFaq = 'Hosting, analytics, and security providers may still receive technical request data.';
    const previousFaq = 'Hosting, analytics, advertising, and security providers may still receive technical request data.';
    const normalizedCurrent = current.jsonLd.map((block) => block
      .replaceAll(allowedFaq, previousFaq)
      .replaceAll('"dateModified": "2026-12-29"', '"dateModified": "2026-12-17"'));
    const jsonLdOnlyApprovedDelta = JSON.stringify(normalizedCurrent) === JSON.stringify(base.jsonLd);
    if (!titleUnchanged || !h1Unchanged || !publishedKept || !jsonLdOnlyApprovedDelta) seoDrift.push(file);
    continue;
  }
  const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
  const base = extractSeo(execSync('git show ' + BASE + ':' + file, { cwd: ROOT, encoding: 'utf8' }));
  if (JSON.stringify(current) !== JSON.stringify(base)) seoDrift.push(file);
}
record('title, description, canonical, h1, and JSON-LD unchanged on home and 36 tools', seoDrift.length === 0, seoDrift.join(', ') || seoFiles.length + ' files');

const passwordFile = 'public/tools/random-password-generator/index.html';
const stripAssetVer = (s) => s
  .replace(/\/assets\/js\/app\.js\?v=[A-Za-z0-9._-]+/g, '/assets/js/app.js?v=VERSION')
  .replace(/\/assets\/css\/style\.css\?v=[A-Za-z0-9._-]+/g, '/assets/css/style.css?v=VERSION');
const passwordSame = stripAssetVer(fs.readFileSync(path.join(ROOT, passwordFile), 'utf8')) === stripAssetVer(execSync('git show ' + BASE + ':' + passwordFile, { cwd: ROOT, encoding: 'utf8' }));
record('password generator page bytes unchanged (ignoring app.js and style.css version queries)', passwordSame, passwordFile);

function start(env) {
  const state = { nextCalls: 0, nextPaths: [] };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const host = req.headers['x-test-host'] || req.headers.host || '127.0.0.1';
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (['host', 'connection', 'content-length', 'transfer-encoding', 'x-test-host'].includes(key)) continue;
      if (Array.isArray(value)) value.forEach((item) => headers.append(key, item));
      else if (value != null) headers.set(key, value);
    }
    const request = new Request('http://' + host + req.url, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body
    });
    const response = await onRequest({
      request,
      env,
      async next() {
        state.nextCalls += 1;
        const url = new URL(request.url);
        state.nextPaths.push(url.pathname);
        let rel = decodeURIComponent(url.pathname).replace(/\/{2,}/g, '/');
        if (rel.endsWith('/')) rel += 'index.html';
        let file = path.resolve(PUBLIC, '.' + rel);
        if (file.startsWith(PUBLIC) && fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
        if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
          return new Response('missing', { status: 404, headers: { 'content-type': 'text/plain' } });
        }
        return new Response(fs.readFileSync(file), { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
    });
    const out = Buffer.from(await response.arrayBuffer());
    const setCookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
    response.headers.forEach((value, key) => {
      if (key.toLowerCase() === 'set-cookie') return;
      res.setHeader(key, value);
    });
    if (setCookies.length) res.setHeader('Set-Cookie', setCookies);
    res.statusCode = response.status;
    res.end(out);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        state,
        base: 'http://127.0.0.1:' + server.address().port
      });
    });
  });
}

async function hit(base, method, targetPath, { headers = {}, body = '', host } = {}) {
  const response = await fetch(base + targetPath, {
    method,
    headers: host ? { ...headers, 'x-test-host': host } : headers,
    body: method === 'GET' || method === 'HEAD' ? undefined : body,
    redirect: 'manual'
  });
  const buf = Buffer.from(await response.arrayBuffer());
  const text = buf.toString('utf8');
  const setCookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  const setCookie = setCookies.join('\n') || response.headers.get('set-cookie') || '';
  return { status: response.status, text, buf, headers: response.headers, setCookie };
}

function leaks(text) {
  return SENTINELS.filter((token) => text.includes(token));
}

const token = 'phase1-test-token';
const sessionSecret = 'phase1-session-signing-secret-32b';
const { server, state, base } = await start({ PRO_PREVIEW_INVITE_TOKEN: token, PRO_PREVIEW_SESSION_SECRET: sessionSecret });
try {
  const cases = [
    ['GET', '/pro-preview-sandbox/'],
    ['GET', '/pro-preview-sandbox'],
    ['GET', '/pro-preview-sandbox/app/index.html'],
    ['GET', '/pro-preview-sandbox/app/index.html?cb=1&cachebust=' + Date.now()],
    ['GET', '/pro-preview-sandbox/app/index.html?utm_campaign=pro_38e_recruited']
  ];
  for (const [method, target] of cases) {
    const before = state.nextCalls;
    const res = await hit(base, method, target);
    const leaked = leaks(res.text);
    record(
      'unauthorized ' + method + ' ' + target.split('?')[0],
      res.status === 401 && before === state.nextCalls && leaked.length === 0 && res.buf.length !== EXPECTED_BYTES && res.headers.get('cache-control') === 'no-store, private' && (res.headers.get('vary') || '').includes('Cookie'),
      'status=' + res.status + ' nextDelta=' + (state.nextCalls - before) + ' leaked=' + leaked.join(',')
    );
  }

  const preview = await hit(base, 'GET', '/pro-preview-sandbox/app/index.html?nocache=1', { host: 'feat.letsrandomize.pages.dev' });
  record(
    'preview host does not bypass the gate',
    preview.status === 401 && leaks(preview.text).length === 0,
    'status=' + preview.status
  );

  const bad = await hit(base, 'POST', '/pro-preview-sandbox/', {
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'passcode=wrong-token'
  });
  record('invalid token is rejected', bad.status === 401 && !bad.setCookie.includes(COOKIE_SAFE()) && leaks(bad.text).length === 0, 'status=' + bad.status);

  const good = await hit(base, 'POST', '/pro-preview-sandbox/app/index.html', {
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base },
    body: 'passcode=' + encodeURIComponent(token)
  });
  const cookie = (good.setCookie.match(/lr_pro_preview_session=([^;]+)/) || [])[1] || '';
  record(
    'valid POST sets HttpOnly Secure SameSite cookie and does not return 38C',
    good.status === 303 && /HttpOnly/i.test(good.setCookie) && /Secure/i.test(good.setCookie) && /SameSite=Lax/i.test(good.setCookie) && /Path=\/pro-preview-sandbox/i.test(good.setCookie) && leaks(good.text).length === 0 && cookie.length > 20,
    'status=' + good.status + ' cookie=' + (cookie ? 'present' : 'missing')
  );

  const authedApp = await hit(base, 'GET', '/pro-preview-sandbox/app/index.html?cb=999', {
    headers: { cookie: 'lr_pro_preview_session=' + cookie }
  });
  record(
    'valid cookie serves the exact frozen app file',
    authedApp.status === 200 && authedApp.buf.length === EXPECTED_BYTES && crypto.createHash('sha256').update(authedApp.buf).digest('hex') === EXPECTED_SHA && authedApp.headers.get('x-frame-options') === 'SAMEORIGIN' && (authedApp.headers.get('content-security-policy') || '').includes("frame-ancestors 'self'") && authedApp.headers.get('cache-control') === 'no-store, private' && authedApp.headers.get('x-robots-tag') === 'noindex, nofollow, noarchive',
    'status=' + authedApp.status + ' bytes=' + authedApp.buf.length + ' xfo=' + authedApp.headers.get('x-frame-options')
  );

  const authedWrap = await hit(base, 'GET', '/pro-preview-sandbox/?cache=bypass', {
    headers: { cookie: 'lr_pro_preview_session=' + cookie }
  });
  record(
    'valid cookie serves the wrapper, not a framed third party',
    authedWrap.status === 200 && authedWrap.text.includes('Data stays in this browser only') && authedWrap.headers.get('x-frame-options') === 'DENY' && leaks(authedWrap.text).length === 0,
    'xfo=' + authedWrap.headers.get('x-frame-options')
  );

  const tampered = cookie.slice(0, -2) + (cookie.endsWith('aa') ? 'bb' : 'aa');
  const tamperRes = await hit(base, 'GET', '/pro-preview-sandbox/app/index.html', {
    headers: { cookie: 'lr_pro_preview_session=' + tampered }
  });
  record('tampered cookie fails closed', tamperRes.status === 401 && leaks(tamperRes.text).length === 0, 'status=' + tamperRes.status);
} finally {
  server.close();
}

function COOKIE_SAFE() {
  return 'lr_pro_preview_session=v1';
}

const closed = await start({});
try {
  const res = await hit(closed.base, 'GET', '/pro-preview-sandbox/app/index.html?cb=unset');
  record(
    'unset secret fails closed with 403 and no 38C bytes',
    res.status === 403 && closed.state.nextCalls === 0 && leaks(res.text).length === 0 && res.headers.get('cache-control') === 'no-store, private',
    'status=' + res.status + ' next=' + closed.state.nextCalls
  );
  const post = await hit(closed.base, 'POST', '/pro-preview-sandbox/', {
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: 'anything' })
  });
  record('unset secret rejects POST', post.status === 403 && closed.state.nextCalls === 0 && leaks(post.text).length === 0, 'status=' + post.status);
} finally {
  closed.server.close();
}

const passcodeSrv = await start({ PRO_PREVIEW_PASSCODES: 'alpha-invite-12, beta-invite-code', PRO_PREVIEW_SESSION_SECRET: sessionSecret });
try {
  const post = await hit(passcodeSrv.base, 'POST', '/pro-preview-sandbox/', {
    headers: { 'content-type': 'application/json', origin: passcodeSrv.base },
    body: JSON.stringify({ passcode: 'beta-invite-code' })
  });
  const cookie = (post.setCookie.match(/lr_pro_preview_session=([^;]+)/) || [])[1] || '';
  const page = await hit(passcodeSrv.base, 'GET', '/pro-preview-sandbox/app/index.html', {
    headers: { cookie: 'lr_pro_preview_session=' + cookie }
  });
  record('comma-separated passcodes unlock on the server', post.status === 303 && page.status === 200 && page.text.includes('lrpro38c.v1'), 'post=' + post.status + ' get=' + page.status);
} finally {
  passcodeSrv.server.close();
}

const STAGE_PATHS = [
  '/pro-preview-sandbox',
  '/pro-preview-sandbox/',
  '/pro-preview-sandbox/app',
  '/pro-preview-sandbox/app/',
  '/pro-preview-sandbox/app/index.html',
  '/pro-preview-sandbox//app//index.html',
  '/pro-preview-sandbox/app/index.html?cb=stage',
  '/pro-preview-sandbox/app/index.html?PRO_PREVIEW_STAGE=public'
];

function privateHeaders(res) {
  return res.headers.get('cache-control') === 'no-store, private'
    && (res.headers.get('vary') || '').includes('Cookie')
    && res.headers.get('x-robots-tag') === 'noindex, nofollow, noarchive'
    && res.headers.get('x-content-type-options') === 'nosniff'
    && (res.headers.get('referrer-policy') || '').includes('strict-origin');
}

function frameHeaderOk(res, target) {
  const pathOnly = target.split('?')[0].replace(/\/{2,}/g, '/');
  const app = pathOnly === '/pro-preview-sandbox/app' || pathOnly.startsWith('/pro-preview-sandbox/app/');
  if (app) {
    return res.headers.get('x-frame-options') === 'SAMEORIGIN' && (res.headers.get('content-security-policy') || '').includes("frame-ancestors 'self'");
  }
  return res.headers.get('x-frame-options') === 'DENY' && (res.headers.get('content-security-policy') || '').includes("frame-ancestors 'none'");
}

async function assertDenied(env, label) {
  const started = await start(env);
  try {
    for (const target of STAGE_PATHS) {
      const before = started.state.nextCalls;
      const res = await hit(started.base, 'GET', target, {
        headers: { 'x-pro-preview-stage': 'public', cookie: 'lr_pro_preview_session=v1.1.forged' },
        host: 'preview.letsrandomize.pages.dev'
      });
      record(
        label + ' denies ' + target.split('?')[0],
        res.status === 403 && started.state.nextCalls === before && leaks(res.text).length === 0 && res.buf.length !== EXPECTED_BYTES && privateHeaders(res) && frameHeaderOk(res, target),
        'status=' + res.status + ' next=' + (started.state.nextCalls - before)
      );
    }
  } finally {
    started.server.close();
  }
}

await assertDenied({}, 'unset stage');
await assertDenied({ PRO_PREVIEW_STAGE: 'closed', PRO_PREVIEW_INVITE_TOKEN: token }, 'closed stage');
await assertDenied({ PRO_PREVIEW_STAGE: 'invite', PRO_PREVIEW_INVITE_TOKEN: token }, 'invalid stage');
await assertDenied({ PRO_PREVIEW_STAGE: 'invite_only' }, 'invite_only without secrets');

const publicSrv = await start({ PRO_PREVIEW_STAGE: 'public' });
try {
  for (const target of ['/pro-preview-sandbox/app/index.html', '/pro-preview-sandbox//app//index.html', '/pro-preview-sandbox/app/index.html?cb=1', '/pro-preview-sandbox/app', '/pro-preview-sandbox/app/']) {
    const res = await hit(publicSrv.base, 'GET', target, { host: 'preview.letsrandomize.pages.dev' });
    const hash = crypto.createHash('sha256').update(res.buf).digest('hex');
    record(
      'public stage serves ' + target.split('?')[0],
      res.status === 200 && hash === EXPECTED_SHA && privateHeaders(res) && frameHeaderOk(res, target) && !res.setCookie.includes('lr_pro_preview_session'),
      'status=' + res.status + ' bytes=' + res.buf.length
    );
  }
  const wrap = await hit(publicSrv.base, 'GET', '/pro-preview-sandbox/?nocache=1', { host: 'abc.letsrandomize.pages.dev' });
  record(
    'public stage serves the wrapper without an invite code',
    wrap.status === 200 && wrap.text.includes('Data stays in this browser only') && leaks(wrap.text).length === 0 && privateHeaders(wrap) && wrap.headers.get('x-frame-options') === 'DENY',
    'status=' + wrap.status
  );
  const bare = await hit(publicSrv.base, 'GET', '/pro-preview-sandbox');
  record('public stage serves /pro-preview-sandbox', bare.status === 200 && bare.text.includes('Data stays in this browser only') && privateHeaders(bare), 'status=' + bare.status);
  const slash = await hit(publicSrv.base, 'GET', '/pro-preview-sandbox/', { host: 'preview.letsrandomize.pages.dev' });
  record('public stage serves /pro-preview-sandbox/', slash.status === 200 && slash.text.includes('Data stays in this browser only') && privateHeaders(slash) && slash.headers.get('x-frame-options') === 'DENY', 'status=' + slash.status);
} finally {
  publicSrv.server.close();
}

async function assertInviteOnly(env, label) {
  const started = await start(env);
  try {
    for (const target of STAGE_PATHS) {
      const before = started.state.nextCalls;
      const res = await hit(started.base, 'GET', target, {
        headers: { 'x-pro-preview-stage': 'public' },
        host: 'preview.letsrandomize.pages.dev'
      });
      record(
        label + ' without a cookie denies ' + target.split('?')[0],
        res.status === 401 && started.state.nextCalls === before && leaks(res.text).length === 0 && res.buf.length !== EXPECTED_BYTES && privateHeaders(res) && frameHeaderOk(res, target),
        'status=' + res.status + ' next=' + (started.state.nextCalls - before)
      );
    }
    const post = await hit(started.base, 'POST', '/pro-preview-sandbox/', {
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: started.base },
      body: 'passcode=' + encodeURIComponent(token)
    });
    const cookie = (post.setCookie.match(/lr_pro_preview_session=([^;]+)/) || [])[1] || '';
    for (const target of ['/pro-preview-sandbox/app/index.html', '/pro-preview-sandbox//app//index.html', '/pro-preview-sandbox/app', '/pro-preview-sandbox/app/', '/pro-preview-sandbox/app/index.html?cb=invite']) {
      const res = await hit(started.base, 'GET', target, {
        headers: { cookie: 'lr_pro_preview_session=' + cookie },
        host: 'preview.letsrandomize.pages.dev'
      });
      const hash = crypto.createHash('sha256').update(res.buf).digest('hex');
      record(
        label + ' with a cookie serves ' + target.split('?')[0],
        post.status === 303 && res.status === 200 && hash === EXPECTED_SHA && privateHeaders(res) && frameHeaderOk(res, target),
        'status=' + res.status + ' bytes=' + res.buf.length
      );
    }
    const wrap = await hit(started.base, 'GET', '/pro-preview-sandbox/?nocache=1', {
      headers: { cookie: 'lr_pro_preview_session=' + cookie }
    });
    record(
      label + ' with a cookie serves the wrapper',
      wrap.status === 200 && wrap.text.includes('Data stays in this browser only') && leaks(wrap.text).length === 0 && privateHeaders(wrap) && wrap.headers.get('x-frame-options') === 'DENY',
      'status=' + wrap.status
    );
  } finally {
    started.server.close();
  }
}

await assertInviteOnly({ PRO_PREVIEW_INVITE_TOKEN: token, PRO_PREVIEW_SESSION_SECRET: sessionSecret }, 'unset stage invite_only');
await assertInviteOnly({ PRO_PREVIEW_STAGE: 'invite_only', PRO_PREVIEW_INVITE_TOKEN: token, PRO_PREVIEW_SESSION_SECRET: sessionSecret }, 'invite_only');

// Stage 2 security hardening regressions (DS-02, DS-05, DS-06, DS-07, KM-18)
const missingSecretSrv = await start({ PRO_PREVIEW_STAGE: 'invite_only', PRO_PREVIEW_INVITE_TOKEN: token });
try {
  const res = await hit(missingSecretSrv.base, 'GET', '/pro-preview-sandbox/app/index.html');
  record(
    'DS-02 invite_only without PRO_PREVIEW_SESSION_SECRET fails closed with 403',
    res.status === 403 && missingSecretSrv.state.nextCalls === 0 && leaks(res.text).length === 0 && privateHeaders(res),
    'status=' + res.status
  );
} finally {
  missingSecretSrv.server.close();
}

const shortSecretSrv = await start({ PRO_PREVIEW_STAGE: 'invite_only', PRO_PREVIEW_INVITE_TOKEN: token, PRO_PREVIEW_SESSION_SECRET: 'too-short-123' });
try {
  const res = await hit(shortSecretSrv.base, 'GET', '/pro-preview-sandbox/app/index.html');
  record(
    'DS-02 invite_only with <16-char PRO_PREVIEW_SESSION_SECRET fails closed with 403',
    res.status === 403 && shortSecretSrv.state.nextCalls === 0 && leaks(res.text).length === 0 && privateHeaders(res),
    'status=' + res.status
  );
} finally {
  shortSecretSrv.server.close();
}

const weakCodeSrv = await start({ PRO_PREVIEW_STAGE: 'invite_only', PRO_PREVIEW_PASSCODES: 'short,tiny11chars', PRO_PREVIEW_SESSION_SECRET: sessionSecret });
try {
  const res = await hit(weakCodeSrv.base, 'POST', '/pro-preview-sandbox/', {
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: weakCodeSrv.base },
    body: 'passcode=tiny11chars'
  });
  record(
    'DS-02 weak passcodes (<12 chars) are ignored and fail closed with 403',
    res.status === 403 && weakCodeSrv.state.nextCalls === 0 && leaks(res.text).length === 0,
    'status=' + res.status
  );
} finally {
  weakCodeSrv.server.close();
}

const hardSrv = await start({ PRO_PREVIEW_STAGE: 'invite_only', PRO_PREVIEW_INVITE_TOKEN: token, PRO_PREVIEW_SESSION_SECRET: sessionSecret });
try {
  const malformed = await hit(hardSrv.base, 'GET', '/pro-preview-sandbox/app/index.html', {
    headers: { cookie: 'lr_pro_preview_session=%E0%A4%A' }
  });
  record(
    'DS-05 malformed cookie fails closed with 401 (never 500)',
    malformed.status === 401 && hardSrv.state.nextCalls === 0 && leaks(malformed.text).length === 0 && privateHeaders(malformed),
    'status=' + malformed.status
  );

  const oversizedBody = 'passcode=' + 'a'.repeat(5000);
  const oversized = await hit(hardSrv.base, 'POST', '/pro-preview-sandbox/', {
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: hardSrv.base, 'cf-connecting-ip': '203.0.113.10' },
    body: oversizedBody
  });
  record(
    'DS-06 oversized POST body (>4096 bytes) rejected with 413/400',
    (oversized.status === 413 || oversized.status === 400) && hardSrv.state.nextCalls === 0 && privateHeaders(oversized),
    'status=' + oversized.status
  );

  const queryCode = await hit(hardSrv.base, 'GET', '/pro-preview-sandbox/?code=' + encodeURIComponent(token));
  const queryPass = await hit(hardSrv.base, 'GET', '/pro-preview-sandbox/?passcode=' + encodeURIComponent(token));
  const queryTok = await hit(hardSrv.base, 'GET', '/pro-preview-sandbox/?token=' + encodeURIComponent(token));
  record(
    'KM-18 query-string passcode (?code / ?passcode / ?token) rejected with 401',
    queryCode.status === 401 && queryPass.status === 401 && queryTok.status === 401 && hardSrv.state.nextCalls === 0 && leaks(queryCode.text).length === 0,
    'code=' + queryCode.status + ' passcode=' + queryPass.status + ' token=' + queryTok.status
  );

  let statuses = [];
  let retryAfter = '';
  let rateLimitedHeadersOk = false;
  for (let i = 0; i < 6; i++) {
    const attempt = await hit(hardSrv.base, 'POST', '/pro-preview-sandbox/', {
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: hardSrv.base, 'cf-connecting-ip': '203.0.113.55' },
      body: 'passcode=wrong-invite-code-' + i
    });
    statuses.push(attempt.status);
    if (attempt.status === 429) {
      retryAfter = attempt.headers.get('retry-after') || '';
      rateLimitedHeadersOk = privateHeaders(attempt);
    }
  }
  const otherIp = await hit(hardSrv.base, 'POST', '/pro-preview-sandbox/', {
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: hardSrv.base, 'cf-connecting-ip': '203.0.113.56' },
    body: 'passcode=wrong-invite-code-other'
  });
  record(
    'DS-07 repeated wrong passcode POSTs (>5) return 429 with Retry-After without blocking other IPs',
    statuses.slice(0, 5).every((s) => s === 401) && statuses[5] === 429 && Number(retryAfter) > 0 && rateLimitedHeadersOk && otherIp.status === 401,
    'statuses=' + statuses.join(',') + ' retryAfter=' + retryAfter + ' otherIp=' + otherIp.status
  );
} finally {
  hardSrv.server.close();
}

const postSha = crypto.createHash('sha256').update(frozenBytes()).digest('hex');
record('frozen file unchanged after the harness', postSha === EXPECTED_SHA, postSha);

const failed = results.filter((item) => !item.pass);
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' passed');
if (failed.length) process.exit(1);
