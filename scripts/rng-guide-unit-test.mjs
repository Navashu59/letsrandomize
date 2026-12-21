import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const engineSrc = fs.readFileSync(new URL('../public/assets/js/random-engine.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../public/guides/how-random-number-generators-work/index.html', import.meta.url), 'utf8');

const inlineBlocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const inlineSrc = inlineBlocks.find(s => s.includes('RngGuideDemo'));
assert.ok(inlineSrc, 'Could not find inline RNG guide script');

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

class MockElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.attributes = {};
    this.children = [];
    this._textContent = '';
    this.style = {};
    this.classList = {
      _set: new Set(),
      add: (c) => this.classList._set.add(c),
      remove: (c) => this.classList._set.delete(c),
      contains: (c) => this.classList._set.has(c)
    };
  }
  get textContent() {
    if (this.children.length) {
      return this.children.map(c => c.textContent).join('');
    }
    return this._textContent;
  }
  set textContent(value) {
    this._textContent = String(value);
    this.children = [];
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }
  getAttribute(name) {
    return this.attributes[name] ?? null;
  }
  setAttributeNS(ns, name, value) {
    this.setAttribute(name, value);
  }
  appendChild(child) {
    this.children.push(child);
    child.parentNode = this;
  }
  get innerHTML() {
    return this.children.map(c => c.outerHTML).join('');
  }
  set innerHTML(value) {
    this.children = [];
  }
  get outerHTML() {
    const attrs = Object.entries(this.attributes)
      .map(([k, v]) => ` ${k}="${escapeHtml(v)}"`)
      .join('');
    const content = this.children.map(c => c.outerHTML).join('') +
      (this.children.length === 0 ? escapeHtml(this._textContent) : '');
    return `<${this.tagName}${attrs}>${content}</${this.tagName}>`;
  }
}

function makeDocument() {
  return {
    addEventListener() {},
    createElementNS(ns, tag) {
      return new MockElement(tag);
    },
    createTextNode(text) {
      return {
        nodeType: 3,
        textContent: String(text),
        get outerHTML() { return escapeHtml(this.textContent); }
      };
    },
    getElementById() {
      return new MockElement('div');
    },
    querySelector() {
      return new MockElement('button');
    }
  };
}

function makeContext(cryptoMock, randomFn, loadEngine = true) {
  const math = Object.create(Math);
  math.random = randomFn || Math.random;
  const ctx = {
    console,
    Math: math,
    Date,
    Uint32Array,
    Number,
    parseInt,
    parseFloat,
    JSON,
    Array,
    Object,
    String,
    Boolean,
    RegExp,
    Error,
    TypeError,
    RangeError,
    setTimeout,
    clearTimeout,
    navigator: { clipboard: { writeText: () => Promise.resolve() } },
    crypto: cryptoMock,
    document: makeDocument()
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  const src = (loadEngine ? engineSrc + ';\n' : '') + inlineSrc;
  vm.runInContext(src, ctx);
  return ctx;
}

function rectCount(el) {
  return el.children.filter(c => c.tagName === 'rect' && c.getAttribute('data-count') !== null).length;
}

function sumDataCounts(el) {
  return el.children
    .filter(c => c.tagName === 'rect' && c.getAttribute('data-count') !== null)
    .reduce((sum, c) => sum + Number(c.getAttribute('data-count')), 0);
}

function hasLabel(el, label) {
  return el.children.some(c => c.tagName === 'text' && c.textContent === label);
}

// 1. Validation: default, min/max, illegal inputs
{
  const ctx = makeContext(undefined, () => 0.5);
  const demo = ctx.window.RngGuideDemo;

  assert.ok(demo.validateInputs('100', '42', 'prng', false, false).valid, 'default valid');
  assert.equal(demo.validateInputs('10', '0', 'prng', false, false).sampleSize, 10, 'min valid');
  assert.equal(demo.validateInputs('10000', '0', 'prng', false, false).sampleSize, 10000, 'max valid');

  const invalidSizes = ['', 'abc', 'NaN', '-5', '5.5', '9', '10001', '0'];
  for (const bad of invalidSizes) {
    const v = demo.validateInputs(bad, '42', 'prng', false, false);
    assert.ok(!v.valid, 'invalid sample size rejected: ' + bad);
    assert.ok(v.error, 'error message present: ' + bad);
  }

  const badSeeds = ['', '1.5', 'abc', 'Infinity'];
  for (const bad of badSeeds) {
    const v = demo.validateInputs('100', bad, 'prng', false, false);
    assert.ok(!v.valid, 'invalid seed rejected: ' + bad);
  }
}

// 2. Bounds in [0, 99] for all methods, including negative seeds
{
  const cryptoMock = {
    getRandomValues(arr) {
      arr[0] = 12345678;
      return arr;
    }
  };
  const ctx = makeContext(cryptoMock, () => 0.5);
  const demo = ctx.window.RngGuideDemo;

  for (const arr of [
    demo.simplePRNG(-99999, 500),
    demo.flawedPRNG(-99999, 500),
    demo.generateCryptoNumbers(500)
  ]) {
    assert.equal(arr.length, 500);
    for (const n of arr) {
      assert.ok(Number.isInteger(n) && n >= 0 && n <= 99, 'out-of-bounds value: ' + n);
    }
  }
}

// 3. Mocked crypto rejection-sampling retry path
{
  let calls = 0;
  const cryptoMock = {
    getRandomValues(arr) {
      calls++;
      arr[0] = calls === 1 ? 4294967295 : 0;
      return arr;
    }
  };
  const ctx = makeContext(cryptoMock);
  const demo = ctx.window.RngGuideDemo;

  const nums = demo.generateCryptoNumbers(1);
  assert.equal(nums[0], 0, 'second crypto value accepted');
  assert.equal(calls, 2, 'rejection-sampling retried once');
}

// 3b. CSPRNG success also renders the SVG chart
{
  const cryptoMock = {
    getRandomValues(arr) {
      arr[0] = 12345678;
      return arr;
    }
  };
  const ctx = makeContext(cryptoMock, () => { throw new Error('Math.random must not be used by CSPRNG'); });
  const demo = ctx.window.RngGuideDemo;
  const generated = demo.generateNumbers({ method: 'csprng', sampleSize: 100, seed: 0 });
  assert.equal(generated.ok, true, 'CSPRNG succeeds when Web Crypto and RandomEngine are available');
  assert.equal(generated.numbers.length, 100, 'CSPRNG generates requested count');
  assert.equal(generated.methodName, 'CSPRNG (Web Crypto via RandomEngine)');
  const analyzed = demo.analyzeDistribution(generated.numbers, generated.methodName);
  const container = new MockElement('div');
  demo.renderChart(analyzed.distribution, container);
  assert.equal(container.children.length, 1, 'CSPRNG renders one SVG');
  assert.equal(rectCount(container.children[0]), 10, 'CSPRNG SVG has 10 bars');
  assert.equal(sumDataCounts(container.children[0]), 100, 'CSPRNG SVG bar counts sum to sample size');
}

// 4. CSPRNG + Web Crypto unavailable: clear error, zero results, no Math.random
{
  let mathCalls = 0;
  const ctx = makeContext(undefined, () => { mathCalls++; return 0.5; });
  const demo = ctx.window.RngGuideDemo;
  const nums = demo.generateCryptoNumbers(12);
  assert.equal(nums.length, 0, 'no CSPRNG numbers when Web Crypto is missing');
  const generated = demo.generateNumbers({ method: 'csprng', sampleSize: 10, seed: 0 });
  assert.equal(generated.ok, false, 'CSPRNG reports failure when Web Crypto is missing');
  assert.equal(generated.numbers.length, 0, 'zero results when Web Crypto is missing');
  assert.ok(generated.error && /Web Crypto/i.test(generated.error), 'clear Web Crypto error');
  assert.equal(mathCalls, 0, 'Math.random is not called when Web Crypto is missing');
}

// 4b. CSPRNG + RandomEngine unavailable: clear error, zero results, no Math.random
{
  let mathCalls = 0;
  const cryptoMock = {
    getRandomValues(arr) {
      arr[0] = 12345678;
      return arr;
    }
  };
  const ctx = makeContext(cryptoMock, () => { mathCalls++; return 0.5; }, false);
  const demo = ctx.window.RngGuideDemo;
  assert.equal(typeof ctx.window.RandomEngine, 'undefined', 'RandomEngine not loaded');
  const generated = demo.generateNumbers({ method: 'csprng', sampleSize: 10, seed: 0 });
  assert.equal(generated.ok, false, 'CSPRNG reports failure when RandomEngine is missing');
  assert.equal(generated.numbers.length, 0, 'zero results when RandomEngine is missing');
  assert.ok(generated.error, 'clear RandomEngine error');
  assert.equal(mathCalls, 0, 'Math.random is not called when RandomEngine is missing');
}

// 5. Non-CSPRNG teaching modes still work
{
  const ctx = makeContext(undefined, () => 0.5);
  const demo = ctx.window.RngGuideDemo;
  const prng = demo.generateNumbers({ method: 'prng', sampleSize: 50, seed: -99999 });
  assert.equal(prng.ok, true);
  assert.equal(prng.numbers.length, 50, 'LCG PRNG generates requested count');
  assert.ok(prng.numbers.every(n => Number.isInteger(n) && n >= 0 && n <= 99), 'LCG values in bounds');
  const low = demo.generateNumbers({ method: 'lowEntropy', sampleSize: 50, seed: -99999 });
  assert.equal(low.ok, true);
  assert.equal(low.numbers.length, 50, 'low-entropy PRNG generates requested count');
  assert.ok(low.numbers.every(n => Number.isInteger(n) && n >= 0 && n <= 99), 'low-entropy values in bounds');
}

// 5b. No silent downgrade: page source has no CSPRNG Math.random fallback and no crypto checkbox
{
  assert.equal(html.includes('id="use-crypto"'), false, 'crypto checkbox removed');
  assert.equal(/CSPRNG \(Math\.random fallback/.test(html), false, 'fallback label removed');
  assert.equal(html.includes('Math.floor(Math.random() * 100)'), false, 'CSPRNG Math.random fallback removed');
}

// 5. Repeated runs & reset SVG rendering
{
  const ctx = makeContext(undefined, () => 0.5);
  const demo = ctx.window.RngGuideDemo;

  const dist1 = demo.analyzeDistribution(demo.simplePRNG(1, 100), 'Test 1').distribution;
  const container = new MockElement('div');

  demo.renderChart(dist1, container);
  assert.equal(container.children.length, 1, 'one SVG after first render');
  const svg1 = container.children[0];
  assert.equal(rectCount(svg1), 10, 'first render has 10 bars');
  assert.ok(hasLabel(svg1, '0-9'), 'first render has 0-9 label');
  assert.ok(hasLabel(svg1, '90-99'), 'first render has 90-99 label');
  assert.equal(sumDataCounts(svg1), 100, 'first render bar counts sum to sample size');

  const dist2 = demo.analyzeDistribution(demo.simplePRNG(2, 250), 'Test 2').distribution;
  demo.renderChart(dist2, container);
  assert.equal(container.children.length, 1, 'no stacking on re-run');
  const svg2 = container.children[0];
  assert.equal(rectCount(svg2), 10, 're-run has 10 bars');
  assert.equal(sumDataCounts(svg2), 250, 're-run bar counts sum to new sample size');

  demo.clearChart(container);
  assert.equal(container.children.length, 0, 'reset clears SVG');
}

console.log('All RNG guide unit tests passed.');
