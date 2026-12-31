#!/usr/bin/env node
/**
 * Long-term product contracts for /tools/random-joke-generator/.
 * Shared-file hashes are not pinned here.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PAGE_PATH = path.join(PUBLIC, 'tools/random-joke-generator/index.html');
const CANONICAL = 'https://letsrandomize.org/tools/random-joke-generator/';
const TITLE = 'Random Joke Generator — Clean Jokes for All Ages';
const META = 'Generate random clean jokes instantly. 40+ jokes across dad jokes, puns, one-liners, and knock-knock categories. Reveal punchlines and share with friends.';
const ONE_LINER = 'I used to hate facial hair, but then it grew on me.';
const FAQS = [
  ['How many jokes are in the database?', 'Our database contains over 40 clean, family-friendly jokes across four categories: dad jokes, puns, one-liners, and knock-knock jokes.'],
  ['Are the jokes appropriate for all ages?', 'Yes. All jokes are clean and family-friendly, suitable for all ages and settings.'],
  ['Can I filter jokes by category?', 'Yes. Choose from dad jokes, puns, one-liners, or knock-knock jokes, or select any to get a random mix.'],
  ['How does the punchline reveal work?', 'Jokes with a punchline show the setup first, and you click the Reveal Punchline button to see the answer. Single-line one-liners display the complete joke right away.'],
  ['Can I share jokes with friends?', "Yes. Use the Share button to open your device's native share dialog when it is available. On desktop, Share copies the joke text and the tool link to your clipboard so you can paste them anywhere."]
];
const JOKES = [
  {setup:"Why don't scientists trust atoms?",punchline:"Because they make up everything!",cat:"dad"},
  {setup:"What do you call a fake noodle?",punchline:"An impasta!",cat:"pun"},
  {setup:"I told my wife she was drawing her eyebrows too high.",punchline:"She looked surprised.",cat:"oneliner"},
  {setup:"Knock knock. Who's there? Lettuce.",punchline:"Lettuce in, it's cold out here!",cat:"knockknock"},
  {setup:"Why did the scarecrow win an award?",punchline:"Because he was outstanding in his field!",cat:"dad"},
  {setup:"What do you call a bear with no teeth?",punchline:"A gummy bear!",cat:"pun"},
  {setup:"I used to hate facial hair, but then it grew on me.",punchline:"",cat:"oneliner"},
  {setup:"Knock knock. Who's there? Boo.",punchline:"Boo who? Don't cry, it's just a joke!",cat:"knockknock"},
  {setup:"Why don't eggs tell jokes?",punchline:"They'd crack each other up!",cat:"dad"},
  {setup:"What do you call a fish without eyes?",punchline:"A fsh!",cat:"pun"},
  {setup:"I'm reading a book about anti-gravity.",punchline:"It's impossible to put down.",cat:"oneliner"},
  {setup:"Knock knock. Who's there? Atch.",punchline:"Atch who? Bless you!",cat:"knockknock"},
  {setup:"Why did the bicycle fall over?",punchline:"Because it was two-tired!",cat:"dad"},
  {setup:"What do you call a sleeping dinosaur?",punchline:"A dino-snore!",cat:"pun"},
  {setup:"I told my computer I needed a break.",punchline:"Now it won't stop sending me Kit-Kat ads.",cat:"oneliner"},
  {setup:"Knock knock. Who's there? Tank.",punchline:"Tank who? You're welcome!",cat:"knockknock"},
  {setup:"What do you call cheese that isn't yours?",punchline:"Nacho cheese!",cat:"dad"},
  {setup:"Why can't a nose be 12 inches long?",punchline:"Because then it would be a foot!",cat:"pun"},
  {setup:"I once got fired from a calendar factory.",punchline:"All I did was take a day off.",cat:"oneliner"},
  {setup:"Knock knock. Who's there? Cow says.",punchline:"Cow says who? No silly, cow says moo!",cat:"knockknock"},
  {setup:"What did the ocean say to the beach?",punchline:"Nothing, it just waved!",cat:"dad"},
  {setup:"Why do cows wear bells?",punchline:"Because their horns don't work!",cat:"pun"},
  {setup:"I have a joke about construction.",punchline:"I'm still working on it.",cat:"oneliner"},
  {setup:"Knock knock. Who's there? Interrupting cow.",punchline:"Interrupting cow wh-- MOOO!",cat:"knockknock"},
  {setup:"Why did the coffee file a police report?",punchline:"It got mugged!",cat:"dad"},
  {setup:"What do you call a boomerang that doesn't come back?",punchline:"A stick!",cat:"pun"},
  {setup:"Parallel lines have so much in common.",punchline:"It's a shame they'll never meet.",cat:"oneliner"},
  {setup:"Knock knock. Who's there? Nobel.",punchline:"Nobel who? No bell, that's why I knocked!",cat:"knockknock"},
  {setup:"What do you call a dog that does magic?",punchline:"A Labracadabrador!",cat:"dad"},
  {setup:"Why don't skeletons fight each other?",punchline:"They don't have the guts!",cat:"pun"},
  {setup:"I'm on a seafood diet.",punchline:"I see food and I eat it.",cat:"oneliner"},
  {setup:"Knock knock. Who's there? Harry.",punchline:"Harry who? Harry up and open the door!",cat:"knockknock"},
  {setup:"Why did the math book look so sad?",punchline:"Because it had too many problems!",cat:"dad"},
  {setup:"What do you call a snowman with a six-pack?",punchline:"An abdominal snowman!",cat:"pun"},
  {setup:"I used to play piano by ear.",punchline:"Now I use my hands.",cat:"oneliner"},
  {setup:"Knock knock. Who's there? Owls say.",punchline:"Owls say who? Yes, they do!",cat:"knockknock"},
  {setup:"How does a penguin build its house?",punchline:"Igloos it together!",cat:"dad"},
  {setup:"What do you call an alligator in a vest?",punchline:"An investigator!",cat:"pun"},
  {setup:"Time flies like an arrow.",punchline:"Fruit flies like a banana.",cat:"oneliner"},
  {setup:"Knock knock. Who's there? Wooden shoe.",punchline:"Wooden shoe who? Wooden shoe like to hear another joke?",cat:"knockknock"},
  {setup:"What did the grape do when it got stepped on?",punchline:"Nothing, it just let out a little wine!",cat:"dad"},
  {setup:"Why did the golfer bring two pairs of pants?",punchline:"In case he got a hole in one!",cat:"pun"},
  {setup:"I have a joke about time travel, but I'm not sharing it.",punchline:"You didn't like it.",cat:"oneliner"},
  {setup:"Knock knock. Who's there? Banana. Banana who? Knock knock. Who's there? Orange.",punchline:"Orange who? Orange you glad I didn't say banana?",cat:"knockknock"}
];

function jsonLdBlocks(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]));
}

function extractJokes(html) {
  return [...html.matchAll(/\{setup:"(.*?)",punchline:"(.*?)",cat:"(.*?)"\}/g)].map((match) => ({
    setup: match[1],
    punchline: match[2],
    cat: match[3]
  }));
}

function headingTags(html) {
  return [...html.matchAll(/<(h[1-6])\b[^>]*>/gi)].map((match) => match[1].toLowerCase());
}

class FakeClassList {
  constructor(el) {
    this.el = el;
    this.tokens = new Set();
  }
  add(...names) { names.forEach((name) => this.tokens.add(name)); this.sync(); }
  remove(...names) { names.forEach((name) => this.tokens.delete(name)); this.sync(); }
  toggle(name) {
    if (this.tokens.has(name)) this.tokens.delete(name);
    else this.tokens.add(name);
    this.sync();
    return this.tokens.has(name);
  }
  contains(name) { return this.tokens.has(name); }
  sync() { this.el._className = [...this.tokens].join(' '); }
  setFrom(value) {
    this.tokens = new Set(String(value || '').split(/\s+/).filter(Boolean));
    this.sync();
  }
}

class FakeElement {
  constructor(tag, ownerDocument) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.parentNode = null;
    this.attributes = {};
    this.style = {};
    this.listeners = {};
    this._text = '';
    this._html = '';
    this._className = '';
    this.classList = new FakeClassList(this);
    this.value = '';
    this.id = '';
  }
  get className() { return this._className; }
  set className(value) { this.classList.setFrom(value); }
  get textContent() {
    if (this.children.length) return this.children.map((child) => child.textContent).join('');
    return this._text;
  }
  set textContent(value) {
    this.children = [];
    this._text = String(value ?? '');
    this._html = this._text;
  }
  get innerHTML() {
    if (this.children.length) {
      return this.children.map((child) => {
        if (child.tagName === '#TEXT') return child._text;
        return child.innerHTML || child.textContent;
      }).join('');
    }
    return this._html;
  }
  set innerHTML(value) {
    this._html = String(value ?? '');
    this._text = this._html.replace(/<[^>]+>/g, '');
    this.children = [];
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
    if (name === 'id') this.id = String(value);
    if (name === 'class') this.className = String(value);
  }
  getAttribute(name) {
    if (name === 'id') return this.id || null;
    if (name === 'class') return this.className || null;
    return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
  }
  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    this.children = this.children.filter((item) => item !== child);
    child.parentNode = null;
    return child;
  }
  addEventListener(type, fn) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(fn);
  }
  click() {
    const event = { target: this, currentTarget: this };
    (this.listeners.click || []).forEach((fn) => fn.call(this, event));
    if (this.ownerDocument) this.ownerDocument.dispatchClick(event);
  }
  select() {}
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
  querySelectorAll(selector) {
    const results = [];
    const visit = (node) => {
      node.children.forEach((child) => {
        if (matches(child, selector)) results.push(child);
        visit(child);
      });
    };
    visit(this);
    return results;
  }
  closest() { return null; }
}

function matches(el, selector) {
  if (selector.startsWith('.')) return el.classList.contains(selector.slice(1));
  if (selector.startsWith('#')) return el.id === selector.slice(1);
  return el.tagName.toLowerCase() === selector.toLowerCase();
}

function createDom() {
  const documentListeners = {};
  const elementsById = new Map();
  const document = {
    readyState: 'complete',
    listeners: documentListeners,
    body: null,
    head: null,
    createElement(tag) { return new FakeElement(tag, document); },
    createTextNode(text) {
      const node = new FakeElement('#text', document);
      node._text = String(text ?? '');
      return node;
    },
    getElementById(id) { return elementsById.get(id) || null; },
    querySelector(selector) {
      if (selector.startsWith('.')) {
        const all = document.querySelectorAll(selector);
        return all[0] || null;
      }
      return document.body.querySelector(selector);
    },
    querySelectorAll(selector) {
      const results = [];
      const visit = (node) => {
        if (!node) return;
        if (node !== document.body && matches(node, selector)) results.push(node);
        (node.children || []).forEach(visit);
      };
      visit(document.body);
      return results;
    },
    addEventListener(type, fn) {
      if (!documentListeners[type]) documentListeners[type] = [];
      documentListeners[type].push(fn);
    },
    dispatchClick(event) {
      (documentListeners.click || []).forEach((fn) => fn(event));
    },
    execCommand() {
      document._execCommandCalls += 1;
      return document._execCommandResult;
    },
    _execCommandResult: true,
    _execCommandCalls: 0
  };
  document.body = new FakeElement('body', document);
  document.head = new FakeElement('head', document);

  function add(tag, id, className) {
    const el = document.createElement(tag);
    if (id) {
      el.id = id;
      elementsById.set(id, el);
    }
    if (className) el.className = className;
    document.body.appendChild(el);
    return el;
  }

  const category = add('select', 'joke-category');
  category.value = 'any';
  add('button', 'generate-btn', 'btn btn-primary btn-block');
  const resultDisplay = add('div', 'result-display', 'result-display');
  resultDisplay.style.display = 'none';
  add('div', 'joke-setup');
  const punchline = add('div', 'joke-punchline');
  punchline.style.display = 'none';
  add('button', 'reveal-btn', 'btn btn-secondary btn-block');
  add('div', 'joke-category-label');
  const copyBtn = add('button', 'copy-joke-btn', 'copy-btn');
  copyBtn.textContent = 'Copy Joke';
  const shareBtn = add('button', 'share-btn', 'copy-btn');
  shareBtn.textContent = 'Share';
  const historyPanel = add('div', 'history-panel', 'history-panel');
  const historyHeading = document.createElement('div');
  historyHeading.className = 'history-heading';
  historyPanel.appendChild(historyHeading);
  const historyList = document.createElement('div');
  historyList.className = 'history-list';
  historyPanel.appendChild(historyList);
  const clearBtn = document.createElement('button');
  clearBtn.className = 'clear-btn';
  historyHeading.appendChild(clearBtn);
  add('button', null, 'mobile-menu-btn');
  add('nav', null, 'site-nav');

  return { document, elementsById, historyList, shareBtn };
}

function createStorage() {
  const data = new Map();
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(String(key), String(value)); },
    removeItem(key) { data.delete(key); }
  };
}

function loadPage(options = {}) {
  const html = fs.readFileSync(PAGE_PATH, 'utf8');
  const pageScriptMatch = html.match(/<script>\s*\(function\(\) \{[\s\S]*?\}\)\(\);\s*<\/script>/);
  assert.ok(pageScriptMatch, 'page script missing');
  const { document, historyList, shareBtn } = createDom();
  const clipboardWrites = [];
  const toasts = [];
  const shareCalls = [];
  let clipboardImpl = options.clipboardImpl;
  const navigator = {
    clipboard: {
      writeText(text) {
        clipboardWrites.push(String(text));
        if (typeof clipboardImpl === 'function') return clipboardImpl(text);
        return Promise.resolve();
      }
    }
  };
  if (options.nativeShare === 'absent') {
    // leave navigator.share undefined
  } else if (typeof options.nativeShare === 'function') {
    navigator.share = function(payload) {
      shareCalls.push(payload);
      return options.nativeShare(payload);
    };
  }

  const context = {
    console,
    crypto: globalThis.crypto,
    Uint32Array,
    Math,
    Date,
    Promise,
    setTimeout,
    clearTimeout,
    document,
    navigator,
    localStorage: createStorage(),
    sessionStorage: createStorage(),
    location: {
      href: options.locationHref || CANONICAL,
      pathname: '/tools/random-joke-generator/'
    }
  };
  context.window = context;
  context.globalThis = context;
  vm.createContext(context);
  const engine = fs.readFileSync(path.join(PUBLIC, 'assets/js/random-engine.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(PUBLIC, 'assets/js/app.js'), 'utf8');
  vm.runInContext(engine + '\n' + appJs + '\n' + pageScriptMatch[0].replace(/^<script>/, '').replace(/<\/script>$/, ''), context);

  const originalShowToast = context.App.showToast.bind(context.App);
  context.App.showToast = function(message, type) {
    toasts.push({ message: String(message), type: type || 'success' });
    return originalShowToast(message, type);
  };

  return {
    context,
    document,
    historyList,
    shareBtn,
    clipboardWrites,
    toasts,
    shareCalls,
    setClipboardImpl(fn) { clipboardImpl = fn; },
    setExecCommand(ok) { document._execCommandResult = ok; },
    execCommandCalls() { return document._execCommandCalls; },
    generate() { document.getElementById('generate-btn').click(); },
    setCategory(value) { document.getElementById('joke-category').value = value; },
    currentSetup() { return document.getElementById('joke-setup').textContent; },
    currentJoke() {
      const setup = document.getElementById('joke-setup').textContent;
      return JOKES.find((joke) => joke.setup === setup) || null;
    }
  };
}

function jokeText(joke) {
  return joke.punchline ? (joke.setup + '\n' + joke.punchline) : joke.setup;
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const html = fs.readFileSync(PAGE_PATH, 'utf8');
const sitemap = fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8');
const sitemapNotIndexed = fs.readFileSync(path.join(PUBLIC, 'sitemap-not-indexed.xml'), 'utf8');
const toolsHub = fs.readFileSync(path.join(PUBLIC, 'tools/index.html'), 'utf8');

assert.equal(html.includes('<title>' + TITLE + '</title>'), true);
assert.equal(html.includes('<meta name="description" content="' + META + '">'), true);
assert.equal(html.includes('<h1>Random Joke Generator</h1>'), true);
assert.equal(html.includes('<link rel="canonical" href="' + CANONICAL + '">'), true);
assert.equal(html.includes('<time datetime="2026-12-31">Updated Dec 31, 2026</time>'), true);
assert.equal(html.includes('Reviewed by Sam Parker &middot; Updated December 2026'), true);
assert.equal(html.includes('"datePublished":"2026-02-14"'), true);
assert.equal(html.includes('"datePublished":"2025-01-15"'), true);
assert.equal((html.match(/"dateModified":"2026-12-31"/g) || []).length, 2);
assert.match(sitemap, /random-joke-generator\/<\/loc>\s*<lastmod>2026-12-31<\/lastmod>/);
assert.match(sitemapNotIndexed, /random-joke-generator\/<\/loc>\s*<lastmod>2026-03-04<\/lastmod>/);
assert.equal(html.includes('App.shareResult'), false);
assert.equal(html.includes('App.copyToClipboard(text, this)'), false);
assert.equal(html.includes('var jokeGenerationId = 0;'), true);
assert.equal(html.includes('var clipboardActionId = 0;'), true);
assert.equal(html.includes('function isCurrentAction(generation, actionId)'), true);
assert.equal(html.includes('return generation === jokeGenerationId && actionId === clipboardActionId;'), true);
assert.equal(html.includes('url: TOOL_URL'), true);
assert.equal(html.includes('url: window.location.href'), false);
assert.equal(html.includes('currentJoke.setup.substring(0, 60)'), true);
assert.equal(html.includes('<div class="history-heading">Recent Results <button class="clear-btn">Clear</button></div>'), true);
assert.equal(html.includes('<h3>Recent Results'), false);
assert.equal(html.includes('<h2 style="margin:0 0 1rem;color:#16a34a;font-size:1.1rem;">Further Reading</h2>'), true);
assert.equal(html.includes('Jokes with a punchline show the setup first. Single-line one-liners display the complete joke right away.'), true);
assert.equal(html.includes('When a punchline is hidden, click Reveal Punchline to see the funny answer.'), true);

const headings = headingTags(html);
const firstH2 = headings.indexOf('h2');
const firstH3 = headings.indexOf('h3');
assert.ok(firstH2 !== -1, 'page needs an h2');
assert.ok(firstH3 === -1 || firstH3 > firstH2, 'no orphan H3 before first H2');

assert.equal(html.includes('href="/tools/random-animal-generator/"'), true);
assert.equal(html.includes('href="/tools/random-emoji-generator/"'), true);
assert.equal(html.includes('href="/tools/random-question-generator/"'), true);
assert.equal(html.includes('href="/tools/truth-or-dare-generator/"'), true);
assert.equal(html.includes('href="/tools/would-you-rather-generator/"'), false);
assert.equal(html.includes('href="/tools/random-sentence-generator/"'), false);
assert.equal(html.includes('href="/tools/yes-or-no-generator/"'), false);
assert.equal(html.includes('Random Question Generator'), true);
assert.equal(html.includes('Truth or Dare Generator'), true);
assert.equal(toolsHub.includes('Get random conversation starters, icebreakers, and thought-provoking questions.'), true);
assert.equal(html.includes('Get random conversation starters, icebreakers, and thought-provoking questions.'), true);
assert.equal(toolsHub.includes('Clean random Truth or Dare prompts for friends, family, and parties. Free, no sign-up.'), true);
assert.equal(html.includes('Clean random Truth or Dare prompts for friends, family, and parties.'), true);

const pageJokes = extractJokes(html);
assert.equal(pageJokes.length, 44);
assert.deepEqual(pageJokes, JOKES);
assert.equal(pageJokes.filter((joke) => joke.cat === 'dad').length, 11);
assert.equal(pageJokes.filter((joke) => joke.cat === 'pun').length, 11);
assert.equal(pageJokes.filter((joke) => joke.cat === 'oneliner').length, 11);
assert.equal(pageJokes.filter((joke) => joke.cat === 'knockknock').length, 11);
assert.equal(pageJokes.filter((joke) => joke.punchline === '').length, 1);
assert.equal(pageJokes.find((joke) => joke.punchline === '').setup, ONE_LINER);

const blocks = jsonLdBlocks(html);
assert.equal(blocks.length, 1);
assert.deepEqual(blocks[0].map((node) => node['@type']), ['SoftwareApplication', 'BreadcrumbList', 'FAQPage', 'Article']);
assert.equal(blocks[0][0].datePublished, '2026-02-14');
assert.equal(blocks[0][0].dateModified, '2026-12-31');
assert.equal(blocks[0][3].datePublished, '2025-01-15');
assert.equal(blocks[0][3].dateModified, '2026-12-31');
const visibleFaqs = [...html.matchAll(/<button class="faq-question">([\s\S]*?)<span class="faq-icon">/g)].map((match) => match[1].trim());
const visibleAnswers = [...html.matchAll(/<div class="faq-answer-inner">([\s\S]*?)<\/div>/g)].map((match) => match[1].trim());
assert.deepEqual(visibleFaqs, FAQS.map((item) => item[0]));
assert.deepEqual(visibleAnswers, FAQS.map((item) => item[1]));
const faqPage = blocks[0].find((node) => node['@type'] === 'FAQPage');
faqPage.mainEntity.forEach((item, index) => {
  assert.equal(item.name, FAQS[index][0]);
  assert.equal(item.acceptedAnswer.text, FAQS[index][1]);
  assert.equal(/\s{2,}/.test(item.acceptedAnswer.text), false);
});

for (const category of ['dad', 'pun', 'oneliner', 'knockknock']) {
  const page = loadPage({ nativeShare: 'absent' });
  page.setCategory(category);
  const drawn = [];
  for (let i = 0; i < 11; i++) {
    page.generate();
    drawn.push(page.currentSetup());
  }
  assert.equal(new Set(drawn).size, 11, category + ' cycle must contain 11 unique jokes');
  const expected = JOKES.filter((joke) => joke.cat === category).map((joke) => joke.setup).sort();
  assert.deepEqual(drawn.slice().sort(), expected, category + ' cycle must include every joke');
}

{
  const page = loadPage({ nativeShare: 'absent' });
  page.setCategory('any');
  const drawn = [];
  for (let i = 0; i < 44; i++) {
    page.generate();
    drawn.push(page.currentSetup());
  }
  assert.equal(new Set(drawn).size, 44, 'any cycle must contain 44 unique jokes');
  assert.deepEqual(drawn.slice().sort(), JOKES.map((joke) => joke.setup).sort());
}

{
  const page = loadPage({ nativeShare: 'absent' });
  page.setCategory('dad');
  for (let cycle = 0; cycle < 6; cycle++) {
    const drawn = [];
    for (let i = 0; i < 11; i++) {
      page.generate();
      drawn.push(page.currentSetup());
    }
    assert.equal(new Set(drawn).size, 11);
    if (cycle > 0) {
      assert.notEqual(drawn[0], page._prevLast, 'reshuffle must not repeat the previous cycle last joke');
    }
    page.generate();
    const nextFirst = page.currentSetup();
    assert.notEqual(nextFirst, drawn[10], 'first joke of next cycle must not equal last joke of previous cycle');
    const rest = [nextFirst];
    for (let i = 1; i < 11; i++) {
      page.generate();
      rest.push(page.currentSetup());
    }
    assert.equal(new Set(rest).size, 11);
    page._prevLast = rest[10];
    cycle += 1;
  }
}

{
  const page = loadPage({ nativeShare: 'absent' });
  page.setCategory('any');
  for (let cycle = 0; cycle < 3; cycle++) {
    let last = null;
    for (let i = 0; i < 44; i++) {
      page.generate();
      last = page.currentSetup();
    }
    page.generate();
    assert.notEqual(page.currentSetup(), last, 'any reshuffle boundary');
    for (let i = 1; i < 44; i++) page.generate();
  }
}

{
  const page = loadPage({ nativeShare: 'absent' });
  page.setCategory('dad');
  const dadFirst = [];
  for (let i = 0; i < 5; i++) {
    page.generate();
    dadFirst.push(page.currentSetup());
  }
  page.setCategory('pun');
  for (let i = 0; i < 4; i++) page.generate();
  page.setCategory('dad');
  const dadRest = [];
  for (let i = 0; i < 6; i++) {
    page.generate();
    dadRest.push(page.currentSetup());
  }
  const dadAll = dadFirst.concat(dadRest);
  assert.equal(new Set(dadAll).size, 11, 'switching away must preserve dad deck progress');
  assert.deepEqual(dadAll.slice().sort(), JOKES.filter((joke) => joke.cat === 'dad').map((joke) => joke.setup).sort());
}

{
  const page = loadPage({ nativeShare: 'absent' });
  page.setCategory('any');
  page.generate();
  let current = page.currentJoke();
  let guard = 0;
  while (current.cat !== 'dad' && guard < 44) {
    page.generate();
    current = page.currentJoke();
    guard++;
  }
  assert.equal(current.cat, 'dad');
  const displayed = current.setup;
  page.setCategory('dad');
  page.generate();
  assert.notEqual(page.currentSetup(), displayed, 'switching from any to dad must not repeat the displayed joke');

  page.setCategory('pun');
  page.generate();
  const punDisplayed = page.currentSetup();
  page.setCategory('any');
  page.generate();
  assert.notEqual(page.currentSetup(), punDisplayed, 'switching from a category to any must not repeat the displayed joke');
}

{
  // Cross-category shuffle boundary: if a category deck has 1 remaining joke and
  // that exact joke was just shown via `any`, switching back to the category
  // reshuffles early so the next draw is not a consecutive repeat.
  const page = loadPage({ nativeShare: 'absent' });
  page.setCategory('dad');
  const dadDrawn = [];
  for (let i = 0; i < 10; i++) {
    page.generate();
    dadDrawn.push(page.currentSetup());
  }
  const remainingDad = JOKES.filter((joke) => joke.cat === 'dad' && !dadDrawn.includes(joke.setup));
  assert.equal(remainingDad.length, 1);
  const remainingSetup = remainingDad[0].setup;

  page.setCategory('any');
  let guard = 0;
  while (page.currentSetup() !== remainingSetup && guard < 44) {
    page.generate();
    guard++;
  }
  assert.equal(page.currentSetup(), remainingSetup, 'any deck should be able to show the remaining dad joke');

  page.setCategory('dad');
  page.generate();
  assert.notEqual(page.currentSetup(), remainingSetup, 'switching back to dad must not repeat the joke just shown via any');
  assert.equal(JOKES.some((joke) => joke.cat === 'dad' && joke.setup === page.currentSetup()), true);
}

{
  const page = loadPage({ nativeShare: 'absent' });
  page.setCategory('knockknock');
  const drawn = [];
  for (let i = 0; i < 11; i++) {
    page.generate();
    page.generate();
    drawn.push(page.currentSetup());
  }
  assert.equal(drawn.length, 11);
  const uniqueRapid = [];
  const rapidPage = loadPage({ nativeShare: 'absent' });
  rapidPage.setCategory('knockknock');
  for (let i = 0; i < 11; i++) {
    rapidPage.generate();
    uniqueRapid.push(rapidPage.currentSetup());
    rapidPage.generate();
    uniqueRapid.push(rapidPage.currentSetup());
  }
  assert.equal(uniqueRapid.length, 22);
  assert.equal(new Set(uniqueRapid.slice(0, 11)).size, 11);
  assert.equal(new Set(uniqueRapid.slice(11, 22)).size, 11);
}

{
  const page = loadPage({ nativeShare: 'absent' });
  page.setCategory('dad');
  page.generate();
  const joke = page.currentJoke();
  assert.ok(joke.punchline);
  assert.equal(page.document.getElementById('joke-punchline').style.display, 'none');
  assert.equal(page.document.getElementById('reveal-btn').style.display, 'block');
  page.document.getElementById('reveal-btn').click();
  assert.equal(page.document.getElementById('joke-punchline').style.display, 'block');
  assert.equal(page.document.getElementById('joke-punchline').textContent, joke.punchline);
  assert.equal(page.document.getElementById('reveal-btn').style.display, 'none');

  page.document.getElementById('copy-joke-btn').click();
  await flush();
  assert.equal(page.clipboardWrites.at(-1), joke.setup + '\n' + joke.punchline);

  const historyHtml = page.historyList.innerHTML;
  assert.equal(historyHtml.includes(joke.setup.substring(0, 60)), true);

  page.setCategory('oneliner');
  let foundOneLiner = false;
  for (let i = 0; i < 11; i++) {
    page.generate();
    if (page.currentSetup() === ONE_LINER) {
      foundOneLiner = true;
      assert.equal(page.document.getElementById('reveal-btn').style.display, 'none');
      assert.equal(page.document.getElementById('joke-punchline').style.display, 'none');
      page.document.getElementById('copy-joke-btn').click();
      await flush();
      assert.equal(page.clipboardWrites.at(-1), ONE_LINER);
      break;
    }
  }
  assert.equal(foundOneLiner, true);
}

{
  const page = loadPage({ nativeShare: 'absent' });
  page.setCategory('dad');
  page.generate();
  const joke = page.currentJoke();
  page.shareBtn.click();
  await flush();
  assert.equal(page.clipboardWrites.at(-1), jokeText(joke) + '\n' + CANONICAL);
  assert.equal(page.toasts.some((toast) => toast.message === 'Joke and link copied to clipboard!'), true);
  assert.equal(page.shareBtn.textContent, 'Copied!');
  await new Promise((resolve) => setTimeout(resolve, 1600));
  assert.equal(page.shareBtn.textContent, 'Share');

  page.setCategory('oneliner');
  for (let i = 0; i < 11; i++) {
    page.generate();
    if (page.currentSetup() === ONE_LINER) break;
  }
  assert.equal(page.currentSetup(), ONE_LINER);
  page.clipboardWrites.length = 0;
  page.shareBtn.click();
  await flush();
  assert.equal(page.clipboardWrites.at(-1), ONE_LINER + '\n' + CANONICAL);
}

{
  const page = loadPage({
    nativeShare: async () => {
      const err = new Error('cancelled');
      err.name = 'AbortError';
      throw err;
    }
  });
  page.setCategory('dad');
  page.generate();
  page.shareBtn.click();
  await flush();
  await flush();
  assert.equal(page.shareCalls.length, 1);
  assert.equal(page.shareCalls[0].title, 'Random Joke');
  assert.equal(page.shareCalls[0].url, CANONICAL);
  assert.equal(page.clipboardWrites.length, 0);
  assert.equal(page.toasts.some((toast) => /copied/i.test(toast.message)), false);
}

{
  const page = loadPage({
    nativeShare: async () => {
      throw new Error('share failed');
    }
  });
  page.setCategory('pun');
  page.generate();
  const joke = page.currentJoke();
  page.shareBtn.click();
  await flush();
  await flush();
  assert.equal(page.clipboardWrites.at(-1), jokeText(joke) + '\n' + CANONICAL);
}

{
  const page = loadPage({
    nativeShare: 'absent',
    clipboardImpl: () => Promise.reject(new Error('denied'))
  });
  page.setExecCommand(false);
  page.setCategory('dad');
  page.generate();
  page.toasts.length = 0;
  page.shareBtn.click();
  await flush();
  await flush();
  assert.equal(page.toasts.some((toast) => toast.message === 'Joke and link copied to clipboard!'), false);
  assert.equal(page.toasts.some((toast) => toast.message === 'Could not copy automatically. Please copy the joke manually.'), true);
  assert.equal(page.shareBtn.textContent, 'Share');
}

{
  const page = loadPage({ nativeShare: 'absent' });
  page.setCategory('dad');
  page.generate();
  page.shareBtn.click();
  page.shareBtn.textContent = 'Copied!';
  page.shareBtn.click();
  await flush();
  await new Promise((resolve) => setTimeout(resolve, 1600));
  assert.equal(page.shareBtn.textContent, 'Share');
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

{
  const pendingShare = deferred();
  const page = loadPage({
    nativeShare: () => pendingShare.promise
  });
  page.setCategory('dad');
  page.generate();
  const firstJoke = page.currentJoke();
  page.shareBtn.click();
  assert.equal(page.shareCalls.length, 1);
  page.generate();
  const secondJoke = page.currentJoke();
  assert.notEqual(secondJoke.setup, firstJoke.setup);
  page.toasts.length = 0;
  pendingShare.reject(new Error('share failed'));
  await flush();
  await flush();
  assert.equal(page.clipboardWrites.length, 0, 'stale share reject after generate must not write clipboard');
  assert.equal(page.toasts.length, 0, 'stale share reject after generate must not update toasts');
  assert.equal(page.shareBtn.textContent, 'Share');
}

{
  const pendingShare = deferred();
  const page = loadPage({
    nativeShare: () => pendingShare.promise
  });
  page.setCategory('dad');
  page.generate();
  const joke = page.currentJoke();
  page.shareBtn.click();
  page.document.getElementById('copy-joke-btn').click();
  await flush();
  assert.equal(page.clipboardWrites.at(-1), joke.setup + '\n' + joke.punchline);
  const writesAfterCopy = page.clipboardWrites.length;
  page.toasts.length = 0;
  pendingShare.reject(new Error('share failed'));
  await flush();
  await flush();
  assert.equal(page.clipboardWrites.length, writesAfterCopy, 'stale share reject after Copy Joke must not overwrite clipboard');
  assert.equal(page.clipboardWrites.at(-1), joke.setup + '\n' + joke.punchline);
  assert.equal(page.toasts.some((toast) => toast.message === 'Joke and link copied to clipboard!'), false);
  assert.equal(page.shareBtn.textContent, 'Share');
}

{
  const firstShare = deferred();
  const secondShare = deferred();
  let shareCount = 0;
  const page = loadPage({
    nativeShare: () => {
      shareCount += 1;
      return shareCount === 1 ? firstShare.promise : secondShare.promise;
    }
  });
  page.setCategory('pun');
  page.generate();
  page.shareBtn.click();
  page.shareBtn.click();
  assert.equal(page.shareCalls.length, 2);
  page.toasts.length = 0;
  firstShare.reject(new Error('share failed'));
  await flush();
  await flush();
  assert.equal(page.clipboardWrites.length, 0, 'stale share reject after newer Share must not fall back to clipboard');
  assert.equal(page.toasts.length, 0);
  secondShare.resolve();
  await flush();
}

{
  const pendingWrite = deferred();
  const page = loadPage({
    nativeShare: 'absent',
    clipboardImpl: () => pendingWrite.promise
  });
  page.setCategory('dad');
  page.generate();
  page.shareBtn.click();
  assert.equal(page.clipboardWrites.length, 1);
  page.generate();
  page.toasts.length = 0;
  const execBefore = page.execCommandCalls();
  pendingWrite.reject(new Error('denied'));
  await flush();
  await flush();
  assert.equal(page.execCommandCalls(), execBefore, 'stale writeText reject after generate must not fall back to execCommand');
  assert.equal(page.toasts.length, 0, 'stale writeText reject after generate must not update toasts');
  assert.equal(page.shareBtn.textContent, 'Share');
}

{
  const pendingCopy = deferred();
  let writeCount = 0;
  const page = loadPage({
    nativeShare: 'absent',
    clipboardImpl: () => {
      writeCount += 1;
      if (writeCount === 1) return pendingCopy.promise;
      return Promise.resolve();
    }
  });
  page.setCategory('dad');
  page.generate();
  const joke = page.currentJoke();
  page.document.getElementById('copy-joke-btn').click();
  assert.equal(page.clipboardWrites.length, 1);
  page.shareBtn.click();
  await flush();
  assert.equal(page.clipboardWrites.at(-1), jokeText(joke) + '\n' + CANONICAL);
  const writesAfterShare = page.clipboardWrites.length;
  page.toasts.length = 0;
  const execBefore = page.execCommandCalls();
  pendingCopy.reject(new Error('denied'));
  await flush();
  await flush();
  assert.equal(page.execCommandCalls(), execBefore, 'stale Copy writeText reject after newer Share must not fall back to execCommand');
  assert.equal(page.clipboardWrites.length, writesAfterShare);
  assert.equal(page.toasts.some((toast) => toast.message === 'Failed to copy'), false);
  assert.equal(page.document.getElementById('copy-joke-btn').textContent, 'Copy Joke');
}

{
  const page = loadPage({
    nativeShare: async () => {},
    locationHref: CANONICAL + '?foo=bar#baz'
  });
  page.setCategory('dad');
  page.generate();
  page.shareBtn.click();
  await flush();
  assert.equal(page.shareCalls.length, 1);
  assert.equal(page.shareCalls[0].url, CANONICAL);
  assert.equal(page.context.location.href, CANONICAL + '?foo=bar#baz');
}

{
  const page = loadPage({ nativeShare: 'absent' });
  page.setCategory('dad');
  page.generate();
  page.document.getElementById('copy-joke-btn').click();
  await flush();
  assert.equal(page.document.getElementById('copy-joke-btn').textContent, 'Copied!');
  page.generate();
  assert.equal(page.document.getElementById('copy-joke-btn').textContent, 'Copy Joke');
  await new Promise((resolve) => setTimeout(resolve, 1600));
  assert.equal(page.document.getElementById('copy-joke-btn').textContent, 'Copy Joke');
}

{
  const page = loadPage({ nativeShare: 'absent' });
  page.setCategory('dad');
  page.generate();
  page.shareBtn.click();
  await flush();
  assert.equal(page.shareBtn.textContent, 'Copied!');
  page.generate();
  assert.equal(page.shareBtn.textContent, 'Share');
  await new Promise((resolve) => setTimeout(resolve, 1600));
  assert.equal(page.shareBtn.textContent, 'Share');
}

{
  const page = loadPage({
    nativeShare: async () => {}
  });
  page.setCategory('dad');
  page.generate();
  page.document.getElementById('copy-joke-btn').click();
  await flush();
  assert.equal(page.document.getElementById('copy-joke-btn').textContent, 'Copied!');
  page.shareBtn.click();
  await flush();
  assert.equal(page.shareCalls.length, 1);
  await new Promise((resolve) => setTimeout(resolve, 1600));
  assert.equal(page.document.getElementById('copy-joke-btn').textContent, 'Copy Joke');
}

console.log(JSON.stringify({
  result: 'pass',
  jokes: JOKES.length,
  faqs: FAQS.length,
  canonical: CANONICAL
}, null, 2));
