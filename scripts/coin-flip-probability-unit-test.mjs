import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const htmlPath = path.resolve(__dirname, '../public/guides/probability-of-coin-flips/index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
if (!scriptMatch) throw new Error('Calculator script not found in HTML');
const scriptSource = scriptMatch[1];

const storageCalls = [];
const context = vm.createContext({
  ...globalThis,
  window: {},
  document: {
    addEventListener() {},
    getElementById() { return null; },
    querySelector() { return null; },
    createElement() { return {}; },
  },
  localStorage: {
    getItem() { return null; },
    setItem(key, value) { storageCalls.push(['setItem', key, value]); },
    removeItem(key) { storageCalls.push(['removeItem', key]); },
  },
  navigator: {
    clipboard: {
      writeText: () => Promise.resolve(),
    },
  },
});
context.window = context;

const calcScript = new vm.Script(scriptSource, { filename: 'coin-flip-calc.js' });
calcScript.runInContext(context);

assert.ok(context.CoinFlipCalc, 'CoinFlipCalc should be exposed on window');
const { validateInputs, calculateBinomial, formatProbability } = context.CoinFlipCalc;

const vectors = [
  { n: 5, k: 3, p: 0.5, type: 'exact', expected: 0.3125 },
  { n: 5, k: 3, p: 0.5, type: 'atleast', expected: 0.5 },
  { n: 5, k: 3, p: 0.5, type: 'atmost', expected: 0.8125 },
  { n: 1, k: 1, p: 0.5, type: 'exact', expected: 0.5 },
  { n: 1, k: 1, p: 0.5, type: 'atleast', expected: 0.5 },
  { n: 1, k: 1, p: 0.5, type: 'atmost', expected: 1.0 },
  { n: 5, k: 0, p: 0.0, type: 'exact', expected: 1.0 },
  { n: 5, k: 0, p: 0.0, type: 'atleast', expected: 1.0 },
  { n: 5, k: 0, p: 0.0, type: 'atmost', expected: 1.0 },
  { n: 5, k: 5, p: 1.0, type: 'exact', expected: 1.0 },
  { n: 5, k: 5, p: 1.0, type: 'atleast', expected: 1.0 },
  { n: 5, k: 5, p: 1.0, type: 'atmost', expected: 1.0 },
  { n: 5, k: 2, p: 0.0, type: 'exact', expected: 0.0 },
  { n: 5, k: 2, p: 0.0, type: 'atleast', expected: 0.0 },
  { n: 5, k: 2, p: 0.0, type: 'atmost', expected: 1.0 },
  { n: 5, k: 2, p: 1.0, type: 'exact', expected: 0.0 },
  { n: 5, k: 2, p: 1.0, type: 'atleast', expected: 1.0 },
  { n: 5, k: 2, p: 1.0, type: 'atmost', expected: 0.0 },
  { n: 10, k: 3, p: 0.3, type: 'exact', expected: 0.266827932 },
  { n: 10, k: 3, p: 0.3, type: 'atleast', expected: 0.6172172136 },
  { n: 10, k: 3, p: 0.3, type: 'atmost', expected: 0.6496107184 },
  { n: 20, k: 15, p: 0.7, type: 'exact', expected: 0.17886305056988 },
  { n: 20, k: 15, p: 0.7, type: 'atleast', expected: 0.416370829447483 },
  { n: 20, k: 15, p: 0.7, type: 'atmost', expected: 0.762492221122397 },
  { n: 100, k: 50, p: 0.5, type: 'exact', expected: 0.07958923738717877 },
  { n: 100, k: 50, p: 0.5, type: 'atleast', expected: 0.5397946186935894 },
  { n: 100, k: 50, p: 0.5, type: 'atmost', expected: 0.5397946186935894 },
  { n: 1000, k: 500, p: 0.5, type: 'exact', expected: 0.0252250181783608 },
  { n: 1000, k: 500, p: 0.5, type: 'atleast', expected: 0.5126125090891804 },
  { n: 1000, k: 500, p: 0.5, type: 'atmost', expected: 0.5126125090891804 },
];

function approxEqual(actual, expected, tol = 1e-12) {
  return Math.abs(actual - expected) <= tol;
}

for (const v of vectors) {
  const actual = calculateBinomial(v.n, v.k, v.p, v.type);
  const label = `n=${v.n} k=${v.k} p=${v.p} ${v.type}`;
  assert.ok(Number.isFinite(actual), `${label}: result should be finite`);
  assert.ok(approxEqual(actual, v.expected), `${label}: expected ${v.expected}, got ${actual}`);
}

const base = { n: '5', k: '3', p: '0.5', type: 'exact' };
const invalidCases = [
  { ...base, n: '', label: 'empty n' },
  { ...base, n: '   ', label: 'whitespace n' },
  { ...base, n: 'NaN', label: 'NaN n' },
  { ...base, n: 'Infinity', label: 'Infinity n' },
  { ...base, n: '-1', label: 'negative n' },
  { ...base, n: '5.5', label: 'non-integer n' },
  { ...base, n: '0', label: 'n=0' },
  { ...base, n: '1001', label: 'n>1000' },
  { ...base, n: '5abc', label: 'invalid numeric string n' },
  { ...base, k: '', label: 'empty k' },
  { ...base, k: '-1', label: 'negative k' },
  { ...base, k: '6', label: 'k>n' },
  { ...base, k: '3.5', label: 'non-integer k' },
  { ...base, p: '', label: 'empty p' },
  { ...base, p: '-0.1', label: 'p<0' },
  { ...base, p: '1.1', label: 'p>1' },
  { ...base, p: 'NaN', label: 'NaN p' },
  { ...base, p: 'Infinity', label: 'Infinity p' },
  { ...base, type: 'invalid', label: 'invalid type' },
];

for (const c of invalidCases) {
  const result = validateInputs(c.n, c.k, c.p, c.type);
  assert.equal(result.valid, false, `${c.label} should be rejected`);
}

assert.equal(validateInputs(base.n, base.k, base.p, base.type).valid, true, 'valid base case should pass');

const fmt0 = formatProbability(0);
assert.equal(fmt0.percent, '0%');
assert.equal(fmt0.fraction, '0.000000');

const fmt1 = formatProbability(1);
assert.equal(fmt1.percent, '100%');
assert.equal(fmt1.fraction, '1.000000');

const fmtTiny = formatProbability(1e-13);
assert.equal(fmtTiny.percent, '<0.01%');
assert.equal(fmtTiny.fraction, '<0.000001');

const fmtNear1 = formatProbability(1 - 1e-13);
assert.equal(fmtNear1.percent, '>99.99%');
assert.equal(fmtNear1.fraction, '>0.999999');

const fmtHalf = formatProbability(0.5);
assert.equal(fmtHalf.percent, '50.00%');
assert.equal(fmtHalf.fraction, '0.500000');

const fmtSmall = formatProbability(0.000015);
assert.equal(fmtSmall.percent, '<0.01%');
assert.equal(fmtSmall.fraction, '0.000015');

const writes = storageCalls.filter(c => c[0] === 'setItem');
assert.deepEqual(writes, [], 'Illegal/pure calculations should never write to history storage');

console.log('All coin-flip probability unit tests passed.');
