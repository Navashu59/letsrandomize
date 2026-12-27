'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const PAGE_URL = 'https://letsrandomize.org/tools/random-question-generator/';
const SANDBOX_SHA = 'a0d40bbd76007d4525f98dcce1814cbb3cbfd8b94d4c469d4c78b87fbb9be4bc';

function flatten(value) {
  if (Array.isArray(value)) return value.flatMap(flatten);
  if (value && typeof value === 'object') return Object.values(value).flatMap(flatten);
  return typeof value === 'string' ? [value] : [];
}

function uniqueCount(list) {
  return new Set(list).size;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MIN_UPDATED = '2026-12-27';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function assertIsoDateOnOrAfter(value, min, label) {
  assert.match(String(value || ''), ISO_DATE, label + ' must be YYYY-MM-DD');
  assert.ok(value >= min, label + ' ' + value + ' is before ' + min);
}

function visibleUpdatedLabel(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number);
  return 'Updated ' + MONTHS[month - 1] + ' ' + day + ', ' + year;
}

function jsonLdDate(html, key) {
  const match = html.match(new RegExp('"' + key + '":\\s*"([^"]+)"'));
  assert.ok(match, 'missing JSON-LD ' + key);
  return match[1];
}

function visibleDate(html) {
  const match = html.match(/<time datetime="(\d{4}-\d{2}-\d{2})">Updated [^<]+<\/time>/);
  assert.ok(match, 'missing visible updated date');
  return match[1];
}

function sitemapLastmod(xml, loc) {
  const escaped = loc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = xml.match(new RegExp('<loc>' + escaped + '</loc>\\s*<lastmod>([^<]+)</lastmod>'));
  assert.ok(match, 'missing sitemap lastmod for ' + loc);
  return match[1];
}

function assertVersionedAsset(html, assetPath) {
  const escaped = assetPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = html.match(new RegExp(escaped + '\\?v=([A-Za-z0-9._-]+)'));
  assert.ok(match && match[1], assetPath + ' must include a non-empty ?v= query');
}

function loadGeneratorData() {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/assets/js/generator-data.js'), 'utf8'), context);
  return context.window.GeneratorData;
}

function createClassList(el) {
  const set = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
  return {
    add(name) { set.add(name); el.className = [...set].join(' '); },
    remove(name) { set.delete(name); el.className = [...set].join(' '); },
    contains(name) { return set.has(name); },
    toggle(name, force) {
      const on = force == null ? !set.has(name) : !!force;
      if (on) set.add(name); else set.delete(name);
      el.className = [...set].join(' ');
      return on;
    }
  };
}

function createDom() {
  const ids = Object.create(null);
  const downloads = [];
  const clipboardWrites = [];
  const toasts = [];
  const events = [];

  function registerIds(root) {
    if (!root) return;
    if (root.id) ids[root.id] = root;
    const html = root._innerHTML || '';
    const re = /id="([^"]+)"/g;
    let match;
    while ((match = re.exec(html))) {
      if (!ids[match[1]]) {
        const child = createElement(html.includes('<select id="' + match[1] + '"') ? 'select' : (html.includes('type="checkbox"') ? 'input' : 'div'));
        child.id = match[1];
        if (child.tagName === 'SELECT') {
          const options = [...html.matchAll(/<option value="([^"]*)">/g)].map((item) => item[1]);
          child._options = options;
          child.value = options[0] || '';
        }
        if (child.tagName === 'INPUT') {
          child.type = 'checkbox';
          child.checked = /checked/.test(html);
        }
        ids[match[1]] = child;
        root.children.push(child);
        child.parentNode = root;
      }
    }
    (root.children || []).forEach(registerIds);
  }

  function createElement(tag) {
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      id: '',
      className: '',
      _textContent: '',
      value: '',
      checked: false,
      hidden: false,
      href: '',
      download: '',
      children: [],
      parentNode: null,
      style: {},
      _listeners: Object.create(null),
      _innerHTML: '',
      setAttribute(name, value) { this[name] = value; if (name === 'id') { this.id = value; ids[value] = this; } },
      getAttribute(name) { return this[name] == null ? null : String(this[name]); },
      addEventListener(type, fn) { this._listeners[type] = fn; },
      appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        if (child.id) ids[child.id] = child;
        registerIds(child);
        if (child.tagName === 'LI') this.textContent += child.textContent;
        return child;
      },
      insertBefore(child, ref) {
        child.parentNode = this;
        const index = this.children.indexOf(ref);
        if (index === -1) this.children.push(child);
        else this.children.splice(index, 0, child);
        if (child.id) ids[child.id] = child;
        registerIds(child);
        return child;
      },
      removeChild(child) {
        this.children = this.children.filter((item) => item !== child);
        child.parentNode = null;
        return child;
      },
      click() {
        if (this.download) downloads.push({ name: this.download, href: this.href });
        if (this._listeners.click) this._listeners.click({ target: this });
      },
      select() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      closest() { return null; }
    };
    Object.defineProperty(el, 'innerHTML', {
      get() { return el._innerHTML; },
      set(value) {
        el._innerHTML = String(value);
        registerIds(el);
      }
    });
    Object.defineProperty(el, 'textContent', {
      get() { return el._textContent; },
      set(value) {
        el._textContent = String(value);
        if (value === '') el.children = [];
      }
    });
    Object.defineProperty(el, 'nextSibling', {
      get() {
        if (!el.parentNode) return null;
        const index = el.parentNode.children.indexOf(el);
        return el.parentNode.children[index + 1] || null;
      }
    });
    el.classList = createClassList(el);
    return el;
  }

  const generateBtn = createElement('button');
  generateBtn.id = 'generate-btn';
  const resultDisplay = createElement('div');
  resultDisplay.id = 'result-display';
  resultDisplay.style.display = 'none';
  const resultContent = createElement('div');
  resultContent.id = 'result-content';
  resultContent.className = 'result-text large';
  const copyBtn = createElement('button');
  copyBtn.id = 'copy-btn';
  copyBtn.className = 'copy-btn';
  copyBtn.textContent = 'Copy';
  const shareBtn = createElement('button');
  shareBtn.id = 'share-btn';
  shareBtn.className = 'copy-btn';
  shareBtn.textContent = 'Share';
  const exportBtn = createElement('button');
  exportBtn.id = 'export-txt-btn';
  exportBtn.className = 'copy-btn';
  exportBtn.textContent = 'Export TXT';
  const card = createElement('div');
  card.appendChild(generateBtn);
  card.appendChild(resultDisplay);
  resultDisplay.appendChild(resultContent);
  const body = createElement('body');
  body.appendChild(card);

  ids['generate-btn'] = generateBtn;
  ids['result-display'] = resultDisplay;
  ids['result-content'] = resultContent;
  ids['copy-btn'] = copyBtn;
  ids['share-btn'] = shareBtn;
  ids['export-txt-btn'] = exportBtn;

  const document = {
    readyState: 'complete',
    title: 'Random Question Generator',
    body,
    head: { appendChild() {} },
    getElementById(id) { return ids[id] || null; },
    createElement,
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {}
  };

  return { document, ids, downloads, clipboardWrites, toasts, events, generateBtn, copyBtn, shareBtn, exportBtn, resultContent };
}

async function loadTool(options) {
  const opts = options || {};
  const dom = createDom();
  const store = Object.create(null);
  const localStorage = {
    getItem(key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
    setItem(key, value) { store[key] = String(value); },
    removeItem(key) { delete store[key]; }
  };
  const sessionStore = Object.create(null);
  const sessionStorage = {
    getItem(key) { return Object.prototype.hasOwnProperty.call(sessionStore, key) ? sessionStore[key] : null; },
    setItem(key, value) { sessionStore[key] = String(value); },
    removeItem(key) { delete sessionStore[key]; }
  };
  const navigator = {
    clipboard: {
      writeText(text) {
        dom.clipboardWrites.push(String(text));
        return Promise.resolve();
      }
    }
  };
  if (opts.nativeShare) {
    navigator.share = async (payload) => {
      dom.sharePayload = payload;
      if (opts.shareError) {
        const error = new Error(opts.shareError);
        error.name = opts.shareError;
        throw error;
      }
    };
  }
  const windowObj = {
    location: {
      pathname: '/tools/random-question-generator/',
      href: 'http://127.0.0.1/tools/random-question-generator/'
    },
    localStorage,
    sessionStorage,
    dataLayer: [],
    gtag() {},
    addEventListener() {},
    GeneratorData: null,
    RandomEngine: null,
    App: null
  };
  const blobs = [];
  const context = {
    window: windowObj,
    document: dom.document,
    navigator,
    localStorage,
    sessionStorage,
    console,
    Date,
    JSON,
    Math,
    Uint32Array,
    setTimeout,
    clearTimeout,
    Promise,
    Blob: class {
      constructor(parts) { this.parts = parts; blobs.push(parts.join('')); }
    },
    URL: {
      createObjectURL() { return 'blob:questions'; },
      revokeObjectURL() {}
    },
    crypto: crypto.webcrypto
  };
  context.window.window = context.window;
  context.window.navigator = navigator;
  context.window.document = dom.document;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/assets/js/random-engine.js'), 'utf8') + '\nthis.RandomEngine = RandomEngine; window.RandomEngine = RandomEngine;', context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/assets/js/generator-data.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/assets/js/app.js'), 'utf8'), context);
  const originalToast = context.window.App.showToast;
  context.window.App.showToast = function (message, type) {
    dom.toasts.push(String(message));
    return originalToast.call(this, message, type);
  };
  const originalTrack = context.window.App.trackEvent;
  context.window.App.trackEvent = function (name, params) {
    dom.events.push({ name, params: params || {} });
    return originalTrack.call(this, name, params);
  };
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/assets/js/prompt-generators.js'), 'utf8'), context);
  return { context, dom, store, blobs };
}

function currentQuestions(dom) {
  const list = dom.resultContent.children.find((child) => String(child.className || '').split(/\s+/).includes('generated-result-list'));
  if (list) return list.children.map((item) => item.textContent);
  return [dom.resultContent.textContent];
}

function currentResultList(dom) {
  return dom.resultContent.children.find((child) => String(child.className || '').split(/\s+/).includes('generated-result-list')) || null;
}

async function generate(dom) {
  dom.generateBtn._listeners.click();
}

async function main() {
  const data = loadGeneratorData();
  const categories = ['general', 'fun', 'deep', 'kids', 'work', 'writing'];
  assert.deepEqual(Object.keys(data.questions), categories);
  const allQuestions = [];
  for (const category of categories) {
    assert.equal(data.questions[category].length, 50, category + ' count');
    assert.equal(uniqueCount(data.questions[category]), 50, category + ' unique');
    allQuestions.push(...data.questions[category]);
  }
  assert.equal(allQuestions.length, 300);
  assert.equal(uniqueCount(allQuestions), 300);
  const otherPools = flatten(data.wouldYouRather).concat(flatten(data.neverHaveIEver), flatten(data.truthOrDare));
  const otherSet = new Set(otherPools);
  assert.deepEqual(allQuestions.filter((item) => otherSet.has(item)), []);
  assert.equal(allQuestions.some((item) => /habit you've broken that you're proud of/i.test(item)), false);
  assert.equal(allQuestions.some((item) => /animal sidekick/i.test(item)), false);
  assert.equal(allQuestions.filter((item) => /favorite thing to do/i.test(item)).length <= 1, true);

  const page = fs.readFileSync(path.join(ROOT, 'public/tools/random-question-generator/index.html'), 'utf8');
  const teachersGuide = fs.readFileSync(path.join(ROOT, 'public/guides/random-generators-for-teachers/index.html'), 'utf8');
  const sitemap = fs.readFileSync(path.join(ROOT, 'public/sitemap.xml'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'public/assets/css/style.css'), 'utf8');
  const sandbox = fs.readFileSync(path.join(ROOT, 'public/pro-preview-sandbox/app/index.html'));

  assert.match(page, /<title>Random Question Generator – Free Conversation &amp; Icebreaker Prompts<\/title>/);
  assert.match(page, /<h1>Random Question Generator<\/h1>/);
  const meta = page.match(/<meta content="([^"]+)" name="description"\/>/)[1];
  assert.ok(meta.length >= 140 && meta.length <= 160, 'meta description length ' + meta.length);
  assert.equal(jsonLdDate(page, 'datePublished'), '2026-02-28');
  const pageModified = jsonLdDate(page, 'dateModified');
  assertIsoDateOnOrAfter(pageModified, MIN_UPDATED, 'question generator dateModified');
  assert.equal(visibleDate(page), pageModified);
  assert.match(page, new RegExp('<time datetime="' + pageModified + '">' + visibleUpdatedLabel(pageModified) + '</time>'));
  assert.equal(/advertising/i.test(page), false);
  assert.equal(page.includes('maintained list in the page code'), false);
  assert.match(page, /built-in curated question bank/);
  assert.equal(page.includes('<h3>Recent Results'), false);
  assert.match(page, /class="history-heading"/);
  const main = page.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)[1];
  const firstH2 = main.search(/<h2[\s>]/i);
  const firstH3 = main.search(/<h3[\s>]/i);
  assert.ok(firstH2 !== -1);
  assert.ok(firstH3 === -1 || firstH3 > firstH2, 'h3 appears before first h2');
  const faqJson = JSON.parse(page.match(/<script type="application\/ld\+json">(\[[\s\S]*?\])<\/script>/)[1]);
  const faqPage = faqJson.find((block) => block['@type'] === 'FAQPage');
  assert.ok(faqPage);
  const visibleFaqs = [...page.matchAll(/<button class="faq-question">([\s\S]*?)<span class="faq-icon">/g)].map((match) => match[1].trim());
  const visibleAnswers = [...page.matchAll(/<div class="faq-answer-inner">([\s\S]*?)<\/div>/g)].map((match) => match[1].trim());
  assert.equal(faqPage.mainEntity.length, visibleFaqs.length);
  faqPage.mainEntity.forEach((item, index) => {
    assert.equal(item.name.includes('▼'), false);
    assert.equal(item.acceptedAnswer.text.includes('▼'), false);
    assert.equal(item.name, visibleFaqs[index]);
    assert.equal(item.acceptedAnswer.text, visibleAnswers[index]);
  });
  for (const href of [
    '/tools/would-you-rather-generator/',
    '/tools/truth-or-dare-generator/',
    '/tools/never-have-i-ever-generator/',
    '/tools/spin-the-wheel/'
  ]) {
    assert.match(page, new RegExp('href="' + href + '"'));
  }
  const related = page.match(/<div class="related-grid">([\s\S]*?)<\/div>/)[1];
  assert.equal(related.includes('/tools/random-decision-maker/'), false);
  assert.equal(related.includes('/tools/random-team-generator/'), false);
  assert.equal(related.includes('/tools/list-randomizer/'), false);
  assert.equal(page.includes('/tools/list-randomizer/"'), true);
  assert.match(teachersGuide, /300 built-in questions/);
  assert.equal(teachersGuide.includes('149 built-in questions'), false);
  assert.match(teachersGuide, /draws 1, 3, 5, or 10 prompts at a time from 300 built-in questions/);
  assert.equal(teachersGuide.includes('draws one prompt at a time'), false);
  assert.equal(jsonLdDate(teachersGuide, 'datePublished'), '2026-02-28');
  const teachersModified = jsonLdDate(teachersGuide, 'dateModified');
  assertIsoDateOnOrAfter(teachersModified, MIN_UPDATED, 'teachers guide dateModified');
  assert.equal(visibleDate(teachersGuide), teachersModified);
  assert.match(teachersGuide, new RegExp('<time datetime="' + teachersModified + '">' + visibleUpdatedLabel(teachersModified) + '</time>'));
  assert.equal(visibleDate(page), pageModified);
  assert.equal(sitemapLastmod(sitemap, 'https://letsrandomize.org/tools/random-question-generator/'), pageModified);
  assert.equal(visibleDate(teachersGuide), teachersModified);
  assert.equal(sitemapLastmod(sitemap, 'https://letsrandomize.org/guides/random-generators-for-teachers/'), teachersModified);
  assert.match(css, /\.result-text \{[\s\S]*overflow-wrap:\s*break-word;[\s\S]*word-break:\s*normal;/);
  assert.equal(/\.generated-result-list \{[^}]*list-style:\s*decimal/.test(css), false);
  assert.match(css, /\.generated-result-list--numbered \{[^}]*list-style:\s*decimal/);
  assert.equal(crypto.createHash('sha256').update(sandbox).digest('hex'), SANDBOX_SHA);
  assertVersionedAsset(page, 'generator-data.js');
  assertVersionedAsset(page, 'prompt-generators.js');
  assertVersionedAsset(page, 'style.css');
  const promptJs = fs.readFileSync(path.join(ROOT, 'public/assets/js/prompt-generators.js'), 'utf8');
  const contentJson = fs.readFileSync(path.join(ROOT, 'public/_content/tools_random-question-generator.json'), 'utf8');
  assert.match(promptJs, /\['writing','Writing Prompts'\]/);
  assert.equal(promptJs.includes("['writing','Writing']"), false);
  assert.match(page, /or Writing Prompts/);
  assert.match(page, /Choose Writing Prompts/);
  assert.equal(/or Writing,/.test(page), false);
  assert.match(teachersGuide, /or Writing Prompts/);
  assert.equal(/or Writing,/.test(teachersGuide), false);
  assert.match(contentJson, /Writing Prompts/);

  const tool = await loadTool();
  const { dom, store } = tool;
  assert.equal(dom.ids['question-no-repeat'].checked, true);
  assert.equal(dom.ids['question-count'].value, '1');

  const seen = [];
  for (let i = 0; i < 50; i += 1) {
    dom.ids['prompt-category'].value = 'kids';
    if (i === 0) dom.ids['prompt-category']._listeners.change();
    await generate(dom);
    const question = currentQuestions(dom)[0];
    assert.equal(data.questions.kids.includes(question), true);
    seen.push(question);
  }
  assert.equal(uniqueCount(seen), 50);
  await generate(dom);
  assert.equal(dom.ids['deck-notice'].hidden, false);
  assert.equal(dom.ids['deck-notice'].textContent, 'All 50 questions shown — deck reshuffled');

  dom.ids['prompt-category'].value = 'work';
  dom.ids['prompt-category']._listeners.change();
  assert.equal(dom.ids['deck-notice'].hidden, true);
  await generate(dom);
  assert.equal(data.questions.work.includes(currentQuestions(dom)[0]), true);

  for (const count of [1, 3, 5, 10]) {
    dom.ids['question-count'].value = String(count);
    await generate(dom);
    const batch = currentQuestions(dom);
    assert.equal(batch.length, count);
    assert.equal(uniqueCount(batch), count);
    if (count > 1) {
      assert.equal(dom.copyBtn.textContent, 'Copy All');
      const list = currentResultList(dom);
      assert.ok(list);
      assert.equal(String(list.className).split(/\s+/).includes('generated-result-list--numbered'), true);
    } else assert.equal(dom.copyBtn.textContent, 'Copy');
  }

  const history = JSON.parse(store['lr_history__tools_random-question-generator_']);
  const longestSingle = data.questions.writing.reduce((best, item) => item.length > best.length ? item : best, '');
  assert.ok(longestSingle.length > 0);
  tool.context.window.App.addToHistory(longestSingle, 2000);
  const stored = JSON.parse(store['lr_history__tools_random-question-generator_']);
  assert.equal(stored[0].value, longestSingle);

  await generate(dom);
  const copyTextBefore = currentQuestions(dom);
  await dom.copyBtn._listeners.click();
  await Promise.resolve();
  assert.equal(dom.clipboardWrites.at(-1).split('\n').length, copyTextBefore.length);
  assert.equal(dom.events.some((event) => event.name === 'copy_result_clicked'), true);

  await dom.exportBtn._listeners.click();
  assert.equal(tool.blobs.length > 0, true);
  assert.equal(dom.downloads.at(-1).name, 'random-questions.txt');
  assert.equal(dom.events.some((event) => event.name === 'export_result_clicked'), true);

  const shareTool = await loadTool({ nativeShare: false });
  shareTool.dom.ids['prompt-category'].value = 'fun';
  shareTool.dom.ids['prompt-category']._listeners.change();
  await generate(shareTool.dom);
  const sharedQuestion = currentQuestions(shareTool.dom)[0];
  await shareTool.dom.shareBtn._listeners.click();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(shareTool.dom.clipboardWrites.at(-1), sharedQuestion + '\n' + PAGE_URL);
  assert.equal(shareTool.dom.toasts.includes('Question & link copied!'), true);

  const nativeTool = await loadTool({ nativeShare: true });
  await generate(nativeTool.dom);
  await nativeTool.dom.shareBtn._listeners.click();
  assert.equal(nativeTool.dom.sharePayload.url, PAGE_URL);
  assert.equal(typeof nativeTool.dom.sharePayload.text, 'string');
  assert.ok(nativeTool.dom.sharePayload.text.length > 0);

  const abortTool = await loadTool({ nativeShare: true, shareError: 'AbortError' });
  await generate(abortTool.dom);
  await abortTool.dom.shareBtn._listeners.click();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(abortTool.dom.clipboardWrites.length, 0);
  assert.equal(abortTool.dom.toasts.includes('Question & link copied!'), false);
  assert.equal(abortTool.dom.toasts.includes('Failed to copy'), false);

  const failShareTool = await loadTool({ nativeShare: true, shareError: 'NotAllowedError' });
  await generate(failShareTool.dom);
  const failShareQuestion = currentQuestions(failShareTool.dom)[0];
  await failShareTool.dom.shareBtn._listeners.click();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(failShareTool.dom.clipboardWrites.at(-1), failShareQuestion + '\n' + PAGE_URL);
  assert.equal(failShareTool.dom.toasts.includes('Question & link copied!'), true);

  const labelTool = await loadTool();
  await generate(labelTool.dom);
  assert.equal(currentQuestions(labelTool.dom).length, 1);
  assert.equal(labelTool.dom.copyBtn.textContent, 'Copy');
  labelTool.dom.ids['question-count'].value = '5';
  assert.equal(labelTool.dom.copyBtn.textContent, 'Copy');
  await generate(labelTool.dom);
  assert.equal(currentQuestions(labelTool.dom).length, 5);
  assert.equal(labelTool.dom.copyBtn.textContent, 'Copy All');
  labelTool.dom.ids['question-count'].value = '1';
  assert.equal(labelTool.dom.copyBtn.textContent, 'Copy All');

  await labelTool.dom.copyBtn._listeners.click();
  await Promise.resolve();
  await labelTool.dom.copyBtn._listeners.click();
  await Promise.resolve();
  assert.equal(labelTool.dom.copyBtn.textContent, 'Copied!');
  await new Promise((resolve) => setTimeout(resolve, 1600));
  assert.equal(labelTool.dom.copyBtn.textContent, 'Copy All');

  const cycleTool = await loadTool();
  cycleTool.dom.ids['prompt-category'].value = 'kids';
  cycleTool.dom.ids['prompt-category']._listeners.change();
  cycleTool.dom.ids['question-count'].value = '3';
  const cycleCounts = Object.create(null);
  data.questions.kids.forEach((item) => { cycleCounts[item] = 0; });
  for (let i = 0; i < 33; i += 1) {
    await generate(cycleTool.dom);
    const batch = currentQuestions(cycleTool.dom);
    assert.equal(batch.length, 3);
    assert.equal(uniqueCount(batch), 3);
    batch.forEach((item) => {
      assert.equal(data.questions.kids.includes(item), true);
      cycleCounts[item] += 1;
    });
  }
  cycleTool.dom.ids['question-count'].value = '1';
  await generate(cycleTool.dom);
  const lastDraw = currentQuestions(cycleTool.dom)[0];
  assert.equal(data.questions.kids.includes(lastDraw), true);
  cycleCounts[lastDraw] += 1;
  data.questions.kids.forEach((item) => {
    assert.equal(cycleCounts[item], 2, item);
  });

  console.log('Random question generator regression tests passed.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
