#!/usr/bin/env node
/**
 * Deterministic writer: embed display fields from the SSOT JSON into
 * public/tools/random-quote-generator/index.html.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_PATH = path.join(ROOT, 'scripts/data/random-quote-generator-quotes.json');
const HTML_PATH = path.join(ROOT, 'public/tools/random-quote-generator/index.html');
const START = '<!-- BEGIN RANDOM QUOTE DISPLAY DATA -->';
const END = '<!-- END RANDOM QUOTE DISPLAY DATA -->';
const DISPLAY_FIELDS = ['quote_id', 'category', 'text', 'author', 'speaker', 'work'];

function displayRecord(quote) {
  const record = {};
  for (const field of DISPLAY_FIELDS) record[field] = quote[field];
  return record;
}

function escapeForHtmlScript(json) {
  return json.replace(/</g, '\\u003c');
}

function renderBlock(quotes) {
  const payload = quotes.map(displayRecord);
  const json = escapeForHtmlScript(JSON.stringify(payload, null, 2));
  return [
    START,
    '<script type="application/json" id="random-quote-display-data">',
    json,
    '</script>',
    END
  ].join('\n');
}

function main() {
  const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
  if (!Array.isArray(data.quotes)) {
    throw new Error('SSOT JSON is missing quotes[]');
  }
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const start = html.indexOf(START);
  const end = html.indexOf(END);
  if (start === -1 || end === -1 || end < start) {
    throw new Error('HTML is missing RANDOM QUOTE DISPLAY DATA markers');
  }
  const next = html.slice(0, start) + renderBlock(data.quotes) + html.slice(end + END.length);
  fs.writeFileSync(HTML_PATH, next);
  console.log('Synced ' + data.quotes.length + ' display quotes into ' + path.relative(ROOT, HTML_PATH));
}

main();
