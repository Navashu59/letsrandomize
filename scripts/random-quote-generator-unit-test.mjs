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
const HASH_RE = /^[0-9a-f]{64}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function writeFixture(dir, name, data) {
  const filePath = path.join(dir, name);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n');
  return filePath;
}

function runCheckCli(args, env = {}) {
  return spawnSync(process.execPath, [CHECK_PATH, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env }
  });
}

const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
assert.equal(data.quotes.length, 32);
assert.ok(
  data.contentQualityApproval.status === 'pending_owner_approval' || data.contentQualityApproval.status === 'approved',
  'live SSOT status must be pending_owner_approval or approved'
);
assert.equal(typeof data.contentQualityApproval.approver, 'string');
assert.ok(data.contentQualityApproval.approver.trim() !== '', 'live SSOT approver must be non-empty');
assert.match(data.contentQualityApproval.approved_quote_set_sha256, HASH_RE);
assert.equal(canonicalQuoteSetSha256(data.quotes), data.contentQualityApproval.approved_quote_set_sha256);
if (data.contentQualityApproval.status === 'pending_owner_approval') {
  assert.equal(data.contentQualityApproval.approved_at, null);
} else {
  assert.match(data.contentQualityApproval.approved_at, DATE_RE);
}

const htmlHashBefore = sha256File(HTML_PATH);
const dataHashBefore = sha256File(DATA_PATH);
const live = runCheck({ requireApproved: false });
assert.equal(live.ok, true, live.failures.join('; '));
assert.equal(live.hash, data.contentQualityApproval.approved_quote_set_sha256);
assert.equal(sha256File(HTML_PATH), htmlHashBefore, 'check mutated HTML');
assert.equal(sha256File(DATA_PATH), dataHashBefore, 'check mutated SSOT JSON');

const liveCli = runCheckCli([]);
assert.equal(liveCli.status, 0, liveCli.stderr || liveCli.stdout);
if (data.contentQualityApproval.status === 'pending_owner_approval') {
  assert.match(liveCli.stderr + liveCli.stdout, /pending_owner_approval/);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quote-ssot-'));
const pendingFixture = JSON.parse(JSON.stringify(data));
pendingFixture.contentQualityApproval.status = 'pending_owner_approval';
pendingFixture.contentQualityApproval.approver = 'Nava Shu';
pendingFixture.contentQualityApproval.approved_at = null;
const pendingPath = writeFixture(tmp, 'pending.json', pendingFixture);
const pendingDefault = runCheckCli([], { QUOTE_DATA_PATH: pendingPath });
assert.equal(pendingDefault.status, 0, pendingDefault.stderr || pendingDefault.stdout);
assert.match(pendingDefault.stderr + pendingDefault.stdout, /pending_owner_approval/);
const pendingRequire = runCheckCli(['--require-approved'], { QUOTE_DATA_PATH: pendingPath });
assert.notEqual(pendingRequire.status, 0);
assert.match(pendingRequire.stderr + pendingRequire.stdout, /pending_owner_approval/);

const approvedFixture = JSON.parse(JSON.stringify(data));
approvedFixture.contentQualityApproval.status = 'approved';
approvedFixture.contentQualityApproval.approver = 'Nava Shu';
approvedFixture.contentQualityApproval.approved_at = '2026-12-30';
const approvedPath = writeFixture(tmp, 'approved.json', approvedFixture);
const approvedRequire = runCheckCli(['--require-approved'], { QUOTE_DATA_PATH: approvedPath });
assert.equal(approvedRequire.status, 0, approvedRequire.stderr || approvedRequire.stdout);
assert.doesNotMatch(approvedRequire.stderr + approvedRequire.stdout, /pending_owner_approval/);

const mutated = JSON.parse(JSON.stringify(data));
mutated.quotes[0].text = mutated.quotes[0].text + ' ';
const mutatedPath = writeFixture(tmp, 'mutated.json', mutated);
const mutatedHash = canonicalQuoteSetSha256(mutated.quotes);
assert.notEqual(mutatedHash, data.contentQualityApproval.approved_quote_set_sha256);
const mutatedRun = runCheckCli([], { QUOTE_DATA_PATH: mutatedPath });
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

console.log(JSON.stringify({
  result: 'pass',
  quotes: 32,
  sha256: data.contentQualityApproval.approved_quote_set_sha256,
  status: data.contentQualityApproval.status
}, null, 2));
