#!/usr/bin/env node
/**
 * Read-only verifier for the Random Quote Generator SSOT.
 * Never writes files. Wired into `npm run check`.
 *
 * Usage:
 *   node scripts/random-quote-generator-data-check.mjs
 *   node scripts/random-quote-generator-data-check.mjs --require-approved
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_PATH = process.env.QUOTE_DATA_PATH
  ? path.resolve(process.env.QUOTE_DATA_PATH)
  : path.join(ROOT, 'scripts/data/random-quote-generator-quotes.json');
const HTML_PATH = process.env.QUOTE_HTML_PATH
  ? path.resolve(process.env.QUOTE_HTML_PATH)
  : path.join(ROOT, 'public/tools/random-quote-generator/index.html');

const REQUIRED_FIELDS = [
  'quote_id',
  'category',
  'text',
  'author',
  'speaker',
  'work',
  'edition',
  'translator',
  'source_locator',
  'source_url',
  'attribution_status',
  'rights_status',
  'rights_basis',
  'jurisdiction',
  'verified_at'
];
const NONEMPTY_FIELDS = [
  'quote_id',
  'category',
  'text',
  'author',
  'source_locator',
  'source_url',
  'attribution_status',
  'rights_status',
  'rights_basis',
  'jurisdiction',
  'verified_at'
];
const NULLABLE_FIELDS = ['speaker', 'work', 'edition', 'translator'];
const CATEGORIES = new Set(['motivational', 'funny', 'philosophical', 'life']);
const ATTRIBUTION = new Set(['verified', 'misattributed', 'unverified', 'adapted']);
const RIGHTS = new Set(['public_domain', 'licensed', 'permission_required', 'unknown', 'excluded']);
const DISPLAY_FIELDS = ['quote_id', 'category', 'text', 'author', 'speaker', 'work'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EXPECTED_HASH = '9b4c545bccebc80c8b0504f98cf84adcaa3c0984e4c8574989341ff814c14dcd';

export function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonicalize(value[key]);
    return out;
  }
  return value;
}

export function canonicalQuoteSetSha256(quotes) {
  const canonical = JSON.stringify(canonicalize(quotes));
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

function fail(failures, message) {
  failures.push(message);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function extractEmbeddedQuotes(html, failures) {
  const match = html.match(/<script type="application\/json" id="random-quote-display-data">([\s\S]*?)<\/script>/);
  if (!match) {
    fail(failures, 'HTML is missing #random-quote-display-data');
    return null;
  }
  try {
    return JSON.parse(match[1]);
  } catch (err) {
    fail(failures, 'Embedded display JSON is invalid: ' + err.message);
    return null;
  }
}

function displayProjection(quotes) {
  return quotes.map((quote) => {
    const record = {};
    for (const field of DISPLAY_FIELDS) record[field] = quote[field];
    return record;
  });
}

function validateQuotes(quotes, failures) {
  if (!Array.isArray(quotes) || quotes.length === 0) {
    fail(failures, 'quotes[] must be a non-empty array');
    return;
  }
  const ids = new Set();
  const texts = new Set();
  quotes.forEach((quote, index) => {
    const label = 'quotes[' + index + ']';
    if (!quote || typeof quote !== 'object' || Array.isArray(quote)) {
      fail(failures, label + ' must be an object');
      return;
    }
    const keys = Object.keys(quote);
    if (keys.length !== REQUIRED_FIELDS.length || REQUIRED_FIELDS.some((field) => !Object.prototype.hasOwnProperty.call(quote, field))) {
      fail(failures, label + ' must define exactly the 15 required fields');
    }
    for (const field of REQUIRED_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(quote, field)) {
        fail(failures, label + ' missing field ' + field);
      }
    }
    for (const field of NONEMPTY_FIELDS) {
      if (!isNonEmptyString(quote[field])) fail(failures, label + '.' + field + ' must be a non-empty string');
    }
    for (const field of NULLABLE_FIELDS) {
      if (!(quote[field] === null || isNonEmptyString(quote[field]))) {
        fail(failures, label + '.' + field + ' must be null or a non-empty string');
      }
    }
    if (isNonEmptyString(quote.category) && !CATEGORIES.has(quote.category)) {
      fail(failures, label + '.category is not in the allowed enum');
    }
    if (isNonEmptyString(quote.attribution_status) && !ATTRIBUTION.has(quote.attribution_status)) {
      fail(failures, label + '.attribution_status is not in the allowed enum');
    }
    if (isNonEmptyString(quote.rights_status) && !RIGHTS.has(quote.rights_status)) {
      fail(failures, label + '.rights_status is not in the allowed enum');
    }
    if (quote.attribution_status !== 'verified') {
      fail(failures, label + ' is not on the production attribution whitelist');
    }
    if (quote.rights_status !== 'public_domain') {
      fail(failures, label + ' is not on the production rights whitelist');
    }
    if (!isNonEmptyString(quote.jurisdiction) || !isNonEmptyString(quote.rights_basis)) {
      fail(failures, label + ' must include non-empty jurisdiction and rights_basis');
    }
    if (isNonEmptyString(quote.verified_at) && !DATE_RE.test(quote.verified_at)) {
      fail(failures, label + '.verified_at must be YYYY-MM-DD');
    }
    if (isNonEmptyString(quote.quote_id)) {
      if (ids.has(quote.quote_id)) fail(failures, 'duplicate quote_id ' + quote.quote_id);
      ids.add(quote.quote_id);
    }
    if (isNonEmptyString(quote.text)) {
      if (texts.has(quote.text)) fail(failures, 'duplicate text for ' + (quote.quote_id || label));
      texts.add(quote.text);
    }
  });
}

function validateApproval(approval, hash, requireApproved, failures, warnings) {
  if (!approval || typeof approval !== 'object') {
    fail(failures, 'contentQualityApproval is required');
    return;
  }
  if (approval.approved_quote_set_sha256 !== EXPECTED_HASH) {
    fail(failures, 'approved_quote_set_sha256 must remain ' + EXPECTED_HASH);
  }
  if (hash !== approval.approved_quote_set_sha256) {
    fail(failures, 'canonical quotes[] SHA-256 ' + hash + ' does not match approved_quote_set_sha256');
  }
  if (hash !== EXPECTED_HASH) {
    fail(failures, 'canonical quotes[] SHA-256 ' + hash + ' does not match the frozen dataset hash');
  }
  const status = approval.status;
  if (status !== 'pending_owner_approval' && status !== 'approved') {
    fail(failures, 'contentQualityApproval.status must be pending_owner_approval or approved');
    return;
  }
  if (status === 'pending_owner_approval') {
    if (approval.approved_at !== null) {
      fail(failures, 'pending_owner_approval requires approved_at: null');
    }
    if (approval.approver !== 'Nava Shu') {
      fail(failures, 'pending_owner_approval requires approver "Nava Shu"');
    }
    const warning = 'WARNING: contentQualityApproval.status is pending_owner_approval. Canonical hash matches, but Nava Shu must approve the 32-quote dossier before merge.';
    warnings.push(warning);
    if (requireApproved) fail(failures, warning);
  }
  if (status === 'approved') {
    if (!isNonEmptyString(approval.approver)) fail(failures, 'approved status requires a non-empty approver');
    if (!isNonEmptyString(approval.approved_at) || !DATE_RE.test(approval.approved_at)) {
      fail(failures, 'approved status requires approved_at as YYYY-MM-DD');
    }
  }
}

export function runCheck(options = {}) {
  const requireApproved = Boolean(options.requireApproved);
  const failures = [];
  const warnings = [];
  const htmlBefore = fs.readFileSync(HTML_PATH);
  const dataBefore = fs.readFileSync(DATA_PATH);

  let data;
  try {
    data = JSON.parse(dataBefore.toString('utf8'));
  } catch (err) {
    return { ok: false, failures: ['SSOT JSON is invalid: ' + err.message], warnings, hash: null };
  }

  if (data.tool !== 'random-quote-generator') fail(failures, 'tool must be random-quote-generator');
  if (data.page !== '/tools/random-quote-generator/') fail(failures, 'page must be /tools/random-quote-generator/');
  if (typeof data.rightsPolicyNote !== 'string' || !data.rightsPolicyNote.trim()) {
    fail(failures, 'rightsPolicyNote must be a non-empty string');
  }

  validateQuotes(data.quotes, failures);
  const hash = Array.isArray(data.quotes) ? canonicalQuoteSetSha256(data.quotes) : null;
  validateApproval(data.contentQualityApproval, hash, requireApproved, failures, warnings);

  const html = htmlBefore.toString('utf8');
  const embedded = extractEmbeddedQuotes(html, failures);
  if (embedded && Array.isArray(data.quotes)) {
    const expected = displayProjection(data.quotes);
    if (JSON.stringify(embedded) !== JSON.stringify(expected)) {
      fail(failures, 'HTML embedded display data is not 100% identical to the SSOT projection');
    }
    if (embedded.length !== data.quotes.length) {
      fail(failures, 'embedded quote count does not match SSOT');
    }
    embedded.forEach((quote, index) => {
      const keys = quote && typeof quote === 'object' ? Object.keys(quote) : [];
      if (keys.length !== DISPLAY_FIELDS.length || DISPLAY_FIELDS.some((field) => !keys.includes(field))) {
        fail(failures, 'embedded quotes[' + index + '] must contain only display fields');
      }
    });
  }

  const htmlAfter = fs.readFileSync(HTML_PATH);
  const dataAfter = fs.readFileSync(DATA_PATH);
  if (!htmlBefore.equals(htmlAfter) || !dataBefore.equals(dataAfter)) {
    fail(failures, 'check mutated SSOT or HTML; verifier must remain read-only');
  }

  return { ok: failures.length === 0, failures, warnings, hash, quoteCount: Array.isArray(data.quotes) ? data.quotes.length : 0 };
}

function main() {
  const requireApproved = process.argv.includes('--require-approved');
  const result = runCheck({ requireApproved });
  for (const warning of result.warnings) console.warn(warning);
  if (!result.ok) {
    console.error('Random quote generator data check failed:');
    for (const failure of result.failures) console.error('- ' + failure);
    process.exit(1);
  }
  console.log('Random quote generator data check passed:', {
    quotes: result.quoteCount,
    sha256: result.hash,
    requireApproved
  });
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main();
