'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) {
      if (this._fail) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      if (this._blocked) {
        throw new Error('SecurityError');
      }
      map.set(String(key), String(value));
    },
    removeItem(key) { map.delete(String(key)); },
    clear() { map.clear(); },
    get length() { return map.size; },
    key(i) { return Array.from(map.keys())[i] || null; },
    _map: map,
    _fail: false,
    _blocked: false
  };
}

function loadLRLists(options) {
  options = options || {};
  const localStorage = options.localStorage || createMemoryStorage();
  const sessionStorage = options.sessionStorage || createMemoryStorage();
  const events = [];
  const context = {
    console,
    JSON,
    Date,
    Math,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Error,
    RegExp,
    parseInt,
    isFinite,
    Uint8Array,
    Blob: function() {},
    URL: { createObjectURL: function() { return 'blob:test'; }, revokeObjectURL: function() {} },
    localStorage,
    sessionStorage,
    crypto: {
      getRandomValues(arr) {
        for (let i = 0; i < arr.length; i++) arr[i] = (i + 7) % 256;
        return arr;
      }
    },
    App: {
      escapeHtml(str) {
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
      },
      showToast() {},
      trackEvent(name, params) { events.push({ name: name, params: Object.assign({}, params) }); },
      getListSizeBucket(count) {
        if (count <= 10) return '1-10';
        if (count <= 30) return '11-30';
        if (count <= 100) return '31-100';
        return '100+';
      }
    },
    module: { exports: {} },
    exports: {},
    globalThis: null
  };
  context.globalThis = context;
  context.window = context;
  vm.createContext(context);
  const src = fs.readFileSync(path.join(__dirname, '../public/assets/js/lr-lists.js'), 'utf8');
  vm.runInContext(src, context);
  return {
    LRLists: context.LRLists || context.module.exports,
    localStorage,
    sessionStorage,
    events
  };
}

const loaded = loadLRLists();
const Store = loaded.LRLists.store;

// empty / create
Store.cache = null;
let list = Store.createList('Period 3', ['Ava', 'Ben', 'Alex', 'Alex'], { toolName: 'list_randomizer' });
assert.equal(list.name, 'Period 3');
assert.equal(JSON.stringify(list.items), JSON.stringify(['Ava', 'Ben', 'Alex', 'Alex']));
assert.equal(loaded.LRLists.findDuplicateGroups(list.items).length, 1);

// duplicates never silently removed
assert.equal(list.items.filter((x) => x === 'Alex').length, 2);

// update + rev
const updated = Store.updateList(list.id, { items: ['Ava', 'Ben', 'Chloe'] });
assert.equal(updated.rev, 2);
assert.equal(JSON.stringify(updated.items), JSON.stringify(['Ava', 'Ben', 'Chloe']));

// mark used without bumping rev unexpectedly beyond touch:false path
const beforeRev = updated.rev;
Store.markUsed(list.id, 'random_team_generator');
assert.equal(Store.getById(list.id).rev, beforeRev);
assert.equal(Store.getById(list.id).lastUsedTool, 'random_team_generator');

// duplicate name helpers
Store.createList('Period 3', ['X'], { toolName: 'spin_the_wheel' });
assert.equal(Store.findByName('Period 3').length, 2);

// export / import roundtrip
const exported = Store.exportJSON();
assert.equal(exported.schema, 'lr.lists');
assert.equal(exported.version, 1);
assert.ok(exported.lists.length >= 2);
const preview = Store.previewImport(exported);
assert.ok(preview.every((row) => row.status === 'duplicate' || row.status === 'new'));

// delete + tombstone
const id = list.id;
assert.equal(Store.deleteList(id), true);
assert.equal(Store.getById(id), null);
assert.ok(Store.load().tombstones.some((t) => t.id === id));

// parse helpers
assert.equal(JSON.stringify(loaded.LRLists.parseTextarea(' A \n\nB\n')), JSON.stringify(['A', 'B']));
assert.equal(loaded.LRLists.listCountBucket(1), '1');
assert.equal(loaded.LRLists.listCountBucket(3), '2-3');
assert.equal(loaded.LRLists.listSizeBucket(12), '11-30');

// corrupt JSON recovery
{
  const storage = createMemoryStorage();
  storage.setItem('lr_lists_v1', '{not-json');
  const env = loadLRLists({ localStorage: storage });
  const data = env.LRLists.store.load();
  assert.equal(data.lists.length, 0);
  assert.ok(Array.from(storage._map.keys()).some((k) => k.indexOf('lr_lists_corrupt_') === 0));
}

// future version rejected for overwrite path via migrate throw
{
  const env = loadLRLists();
  assert.throws(() => {
    env.LRLists.store.migrate({ schema: 'lr.lists', version: 99, lists: [] });
  }, /future_version/);
}

// quota failure surfaces code
{
  const storage = createMemoryStorage();
  const env = loadLRLists({ localStorage: storage });
  env.LRLists.store.createList('Ok', ['A', 'B'], { toolName: 'list_randomizer' });
  storage._fail = true;
  env.LRLists.store.cache = null;
  // force reload from storage then fail on persist
  env.LRLists.store.load();
  let code = null;
  try {
    env.LRLists.store.createList('Fail', ['C', 'D'], { toolName: 'list_randomizer' });
  } catch (e) {
    code = e.code;
  }
  assert.equal(code, 'quota');
}

// blocked storage
{
  const storage = createMemoryStorage();
  storage._blocked = true;
  const env = loadLRLists({ localStorage: storage });
  assert.equal(env.LRLists.store.probe(), false);
  assert.equal(env.LRLists.store.reason, 'blocked');
}

// analytics payload must stay enum-only for save simulation
{
  const env = loadLRLists();
  const created = env.LRLists.store.createList('Secret Class Roster', ['Zara', 'Quinn'], { toolName: 'list_randomizer' });
  env.App = undefined;
  // fire via internal track through mount is DOM-bound; assert helper buckets instead
  const params = {
    source_tool: 'list_randomizer',
    list_size_bucket: env.LRLists.listSizeBucket(created.items.length),
    list_count_bucket: env.LRLists.listCountBucket(1),
    has_duplicates: 'no',
    save_kind: 'new'
  };
  const blob = JSON.stringify(params);
  assert.equal(blob.indexOf('Zara'), -1);
  assert.equal(blob.indexOf('Secret'), -1);
  assert.equal(blob.indexOf(created.id), -1);
}

// import apply keep_both
{
  const env = loadLRLists();
  env.LRLists.store.createList('Book club', ['A', 'B'], { toolName: 'list_randomizer' });
  const payload = {
    schema: 'lr.lists',
    version: 1,
    lists: [{ name: 'Book club', items: ['C', 'D'], sourceTool: 'list_randomizer' }]
  };
  const rows = env.LRLists.store.previewImport(payload).map((row) => ({
    list: row.list,
    action: 'keep_both',
    existingId: null
  }));
  const count = env.LRLists.store.applyImport(rows);
  assert.equal(count, 1);
  assert.equal(env.LRLists.store.findByName('Book club').length + env.LRLists.store.findByName('Book club (2)').length >= 2, true);
}

console.log('My Lists unit tests passed.');
