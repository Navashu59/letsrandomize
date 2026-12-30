#!/usr/bin/env node
/**
 * Unit checks for Random Quote Generator SSOT, hash binding, and read-only CI.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { canonicalQuoteSetSha256, runCheck } from './random-quote-generator-data-check.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_PATH = path.join(ROOT, 'scripts/data/random-quote-generator-quotes.json');
const HTML_PATH = path.join(ROOT, 'public/tools/random-quote-generator/index.html');
const CHECK_PATH = path.join(ROOT, 'scripts/random-quote-generator-data-check.mjs');
const EXPECTED_HASH = '9b4c545bccebc80c8b0504f98cf84adcaa3c0984e4c8574989341ff814c14dcd';

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
assert.equal(data.quotes.length, 32);
assert.equal(data.contentQualityApproval.status, 'pending_owner_approval');
assert.equal(data.contentQualityApproval.approved_at, null);
assert.equal(data.contentQualityApproval.approver, 'Nava Shu');
assert.equal(data.contentQualityApproval.approved_quote_set_sha256, EXPECTED_HASH);
assert.equal(canonicalQuoteSetSha256(data.quotes), EXPECTED_HASH);

const htmlHashBefore = sha256File(HTML_PATH);
const dataHashBefore = sha256File(DATA_PATH);
const live = runCheck({ requireApproved: false });
assert.equal(live.ok, true, live.failures.join('; '));
assert.equal(live.hash, EXPECTED_HASH);
assert.equal(sha256File(HTML_PATH), htmlHashBefore, 'check mutated HTML');
assert.equal(sha256File(DATA_PATH), dataHashBefore, 'check mutated SSOT JSON');

const pendingCli = spawnSync(process.execPath, [CHECK_PATH], { encoding: 'utf8' });
assert.equal(pendingCli.status, 0, pendingCli.stderr || pendingCli.stdout);
assert.match(pendingCli.stderr + pendingCli.stdout, /pending_owner_approval/);

const requireApproved = spawnSync(process.execPath, [CHECK_PATH, '--require-approved'], { encoding: 'utf8' });
assert.notEqual(requireApproved.status, 0);
assert.match(requireApproved.stderr + requireApproved.stdout, /pending_owner_approval/);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quote-ssot-'));
const mutatedPath = path.join(tmp, 'quotes.json');
const mutated = JSON.parse(JSON.stringify(data));
mutated.quotes[0].text = mutated.quotes[0].text + ' ';
fs.writeFileSync(mutatedPath, JSON.stringify(mutated, null, 2));
const mutatedHash = canonicalQuoteSetSha256(mutated.quotes);
assert.notEqual(mutatedHash, EXPECTED_HASH);

const mutatedRun = spawnSync(process.execPath, [CHECK_PATH], {
  encoding: 'utf8',
  env: { ...process.env, QUOTE_DATA_PATH: mutatedPath }
});
assert.notEqual(mutatedRun.status, 0);
assert.match(mutatedRun.stderr, /SHA-256/);

const html = fs.readFileSync(HTML_PATH, 'utf8');
assert.equal(html.includes('data-copy-target'), false);
assert.equal(html.includes('"@type":"Article"'), false);
assert.equal(html.includes('50+'), false);
assert.equal(/regularly add new quotes/i.test(html), false);
assert.match(html, /data-faq-managed="page"/);
assert.match(html, /aria-controls="faq-panel-1"/);
assert.match(html, /datePublished":"2026-02-15"/);
assert.match(html, /dateModified":"2026-12-30"/);
assert.match(html, /<h2 class="history-heading">Recent Quotes<\/h2>/);
assert.match(html, /Clear history/);
assert.equal(html.includes('Yes or No Generator'), false);
assert.match(html, /href="\/tools\/random-poem-generator\/"/);
assert.match(html, /href="\/tools\/random-sentence-generator\/"/);

const sitemap = fs.readFileSync(path.join(ROOT, 'public/sitemap.xml'), 'utf8');
assert.match(sitemap, /<loc>https:\/\/letsrandomize.org\/tools\/random-quote-generator\/<\/loc>\s*<lastmod>2026-12-30<\/lastmod>/);
assert.match(sitemap, /<loc>https:\/\/letsrandomize.org\/terms\/<\/loc>\s*<lastmod>2026-12-29<\/lastmod>/);

const notIndexed = fs.readFileSync(path.join(ROOT, 'public/sitemap-not-indexed.xml'), 'utf8');
assert.match(notIndexed, /random-quote-generator/);

console.log(JSON.stringify({ result: 'pass', quotes: 32, sha256: EXPECTED_HASH }, null, 2));
