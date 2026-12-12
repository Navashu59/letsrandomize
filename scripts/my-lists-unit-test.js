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
      if (this._blocked) {
        throw new Error('SecurityError');
      }
      // Fail only the real lists key so probe/read paths still work (quota-on-write).
      if (this._fail && String(key) === 'lr_lists_v1') {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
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
  // Test the published minified artifact, not only the readable source.
  const src = fs.readFileSync(path.join(__dirname, '../public/assets/js/lr-lists.js'), 'utf8');
  vm.runInContext(src, context);
  return {
    LRLists: context.LRLists || context.module.exports,
    localStorage,
    sessionStorage,
    events,
    context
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

// corrupt JSON recovery preserves original primary until a successful rewrite is allowed
{
  const storage = createMemoryStorage();
  storage.setItem('lr_lists_v1', '{not-json');
  const env = loadLRLists({ localStorage: storage });
  const data = env.LRLists.store.load();
  assert.equal(data.lists.length, 0);
  assert.ok(Array.from(storage._map.keys()).some((k) => k.indexOf('lr_lists_corrupt_') === 0));
  assert.equal(storage.getItem('lr_lists_v1'), '{not-json');
  assert.ok(storage.getItem('lr_lists_v1_backup'));
}

// future version: migrate still throws
{
  const env = loadLRLists();
  assert.throws(() => {
    env.LRLists.store.migrate({ schema: 'lr.lists', version: 99, lists: [] });
  }, /future_version/);
}

// future version local data is preserved and not overwritten by older code
{
  const storage = createMemoryStorage();
  const future = {
    schema: 'lr.lists',
    version: 99,
    lists: [{ id: 'l_keep', name: 'KeepMe', items: ['Z'], rev: 1, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
    tombstones: [],
    prefs: {}
  };
  storage.setItem('lr_lists_v1', JSON.stringify(future));
  const env = loadLRLists({ localStorage: storage });
  const loadedFuture = env.LRLists.store.load();
  assert.equal(loadedFuture.lists.length, 0);
  assert.equal(env.LRLists.store.unsupported.code, 'future_version');
  assert.equal(JSON.parse(storage.getItem('lr_lists_v1')).version, 99);
  assert.ok(storage.getItem('lr_lists_v1_backup'));
  let code = null;
  try {
    env.LRLists.store.createList('ShouldNotWrite', ['A'], { toolName: 'list_randomizer' });
  } catch (e) {
    code = e.code;
  }
  assert.equal(code, 'unsupported_version');
  assert.equal(JSON.parse(storage.getItem('lr_lists_v1')).lists[0].name, 'KeepMe');
  assert.ok(env.LRLists.store.getPreservedRaw().includes('KeepMe'));
}

// quota failure surfaces code and does not leave false saved cache state (F3)
{
  const storage = createMemoryStorage();
  const env = loadLRLists({ localStorage: storage });
  env.LRLists.store.createList('Ok', ['A', 'B'], { toolName: 'list_randomizer' });
  storage._fail = true;
  env.LRLists.store.invalidateCache();
  env.LRLists.store.load();
  let code = null;
  try {
    env.LRLists.store.createList('Fail', ['C', 'D'], { toolName: 'list_randomizer' });
  } catch (e) {
    code = e.code;
  }
  assert.equal(code, 'quota');
  storage._fail = false;
  const names = env.LRLists.store.getLists().map((l) => l.name);
  assert.equal(names.includes('Fail'), false);
  assert.equal(names.includes('Ok'), true);
}

// blocked storage
{
  const storage = createMemoryStorage();
  storage._blocked = true;
  const env = loadLRLists({ localStorage: storage });
  assert.equal(env.LRLists.store.probe(), false);
  assert.equal(env.LRLists.store.reason, 'blocked');
}

// privacy tests go through the real emit* -> App.trackEvent chain (F12)
{
  const env = loadLRLists();
  const created = env.LRLists.store.createList('Secret Class Roster', ['Zara', 'Quinn'], { toolName: 'list_randomizer' });
  env.events.length = 0;
  env.LRLists.emitListSaved(created, { toolName: 'list_randomizer', saveKind: 'new' });
  env.LRLists.emitListLoaded(created, 'spin_the_wheel');
  env.LRLists.emitListDeleted('list_randomizer');
  env.LRLists.emitListSaveFailed('list_randomizer', 'quota');
  assert.ok(env.events.length >= 4);
  const blob = JSON.stringify(env.events);
  assert.equal(blob.indexOf('Zara'), -1);
  assert.equal(blob.indexOf('Quinn'), -1);
  assert.equal(blob.indexOf('Secret'), -1);
  assert.equal(blob.indexOf(created.id), -1);
  const saved = env.events.find((e) => e.name === 'list_saved');
  assert.equal(saved.params.tool_name, 'list_randomizer');
  assert.equal(saved.params.save_kind, 'new');
  assert.equal('source_tool' in saved.params, false);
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

// malicious JSON version rejected (F1) — no supported import path for script-like version
{
  const env = loadLRLists();
  const malicious = {
    schema: 'lr.lists',
    version: '<img src=x onerror=window.__xss=1>',
    lists: [{ name: 'Hack', items: ['1'] }]
  };
  const validated = env.LRLists.validateImportPayload(malicious);
  assert.equal(validated.ok, false);
  assert.equal(validated.error, 'invalid_version');
  assert.throws(() => env.LRLists.store.previewImport(malicious), (err) => err && err.code === 'invalid_version');
}

// import over-limit rejected before write
{
  const env = loadLRLists();
  for (let i = 0; i < 30; i++) {
    env.LRLists.store.createList('Seed ' + i, ['A'], { toolName: 'list_randomizer' });
  }
  const payload = {
    schema: 'lr.lists',
    version: 1,
    lists: [{ name: 'Overflow', items: ['Z'] }]
  };
  const rows = env.LRLists.store.previewImport(payload).map((row) => ({
    list: row.list,
    action: 'add',
    existingId: null
  }));
  let code = null;
  try {
    env.LRLists.store.applyImport(rows);
  } catch (e) {
    code = e.code;
  }
  assert.equal(code, 'limit');
  assert.equal(env.LRLists.store.getLists().length, 30);
}

// import item over-limit rejected (no silent truncation)
{
  const env = loadLRLists();
  const items = [];
  for (let i = 0; i < 501; i++) items.push('N' + i);
  const validated = env.LRLists.validateImportPayload({
    schema: 'lr.lists',
    version: 1,
    lists: [{ name: 'TooMany', items: items }]
  });
  assert.equal(validated.ok, false);
  assert.equal(validated.error, 'item_limit');
}

// corrupt import file / invalid format
{
  const env = loadLRLists();
  assert.equal(env.LRLists.validateImportPayload(null).error, 'invalid_format');
  assert.equal(env.LRLists.validateImportPayload({ schema: 'nope', version: 1, lists: [] }).error, 'unsupported_schema');
  assert.throws(() => env.LRLists.store.previewImport({ schema: 'lr.lists', version: 1 }), (err) => err && err.code === 'invalid_format');
}

// import quota exceeded during confirm/apply
{
  const storage = createMemoryStorage();
  const env = loadLRLists({ localStorage: storage });
  env.LRLists.store.createList('Existing', ['A'], { toolName: 'list_randomizer' });
  const rows = [{
    list: { name: 'Incoming', items: ['B', 'C'] },
    action: 'add',
    existingId: null
  }];
  storage._fail = true;
  env.LRLists.store.invalidateCache();
  env.LRLists.store.load();
  let code = null;
  try {
    env.LRLists.store.applyImport(rows);
  } catch (e) {
    code = e.code;
  }
  assert.equal(code, 'quota');
  storage._fail = false;
  assert.equal(env.LRLists.store.findByName('Incoming').length, 0);
}

// F8: multiple replace targeting same list rejected; no partial write
{
  const env = loadLRLists();
  const existing = env.LRLists.store.createList('Shared', ['Old'], { toolName: 'list_randomizer' });
  let code = null;
  try {
    env.LRLists.store.applyImport([
      { list: { name: 'Shared', items: ['One'] }, action: 'replace', existingId: existing.id },
      { list: { name: 'Shared', items: ['Two'] }, action: 'replace', existingId: existing.id }
    ]);
  } catch (e) {
    code = e.code;
  }
  assert.equal(code, 'conflict');
  assert.equal(JSON.stringify(env.LRLists.store.getById(existing.id).items), JSON.stringify(['Old']));
}

// F10: __proto__ / constructor duplicate counting
{
  const env = loadLRLists();
  const groups = env.LRLists.findDuplicateGroups(['__proto__', '__proto__', 'constructor', 'constructor', 'ok']);
  assert.equal(groups.length, 2);
  assert.ok(groups.some((g) => g.value === '__proto__' && g.count === 2));
  assert.ok(groups.some((g) => g.value === 'constructor' && g.count === 2));
}

// F13: export still returns payload when recording export time fails
{
  const storage = createMemoryStorage();
  const env = loadLRLists({ localStorage: storage });
  env.LRLists.store.createList('ExportMe', ['A', 'B'], { toolName: 'list_randomizer' });
  storage._fail = true;
  env.LRLists.store.invalidateCache();
  env.LRLists.store.load();
  const payload = env.LRLists.store.exportJSON();
  assert.equal(payload.lists.length, 1);
  assert.equal(payload.lists[0].name, 'ExportMe');
}

// F5: two-tab concurrent modify/delete/save — storage event clears cache;
// persist detects conflicting raw and refuses overwrite
{
  const storage = createMemoryStorage();
  const tabA = loadLRLists({ localStorage: storage });
  const tabB = loadLRLists({ localStorage: storage });
  const created = tabA.LRLists.store.createList('SharedTab', ['A'], { toolName: 'list_randomizer' });
  tabB.LRLists.store.invalidateCache();
  tabB.LRLists.store.load();
  tabB.LRLists.store.updateList(created.id, { items: ['B'] });
  // Tab A still holds stale _baseRaw from before tab B wrote.
  let code = null;
  try {
    tabA.LRLists.store.updateList(created.id, { items: ['C'] });
  } catch (e) {
    code = e.code;
  }
  assert.equal(code, 'conflict');
  assert.equal(JSON.stringify(tabB.LRLists.store.getById(created.id).items), JSON.stringify(['B']));

  // After cache invalidation (storage event equivalent), tab A reads latest and can delete.
  tabA.LRLists.store.invalidateCache();
  assert.equal(tabA.LRLists.store.deleteList(created.id), true);
  tabB.LRLists.store.invalidateCache();
  assert.equal(tabB.LRLists.store.getById(created.id), null);
}

// max import bytes constant exposed for UI/tests
assert.equal(loaded.LRLists.MAX_IMPORT_BYTES, 2 * 1024 * 1024);

// no source backup under public/
assert.equal(fs.existsSync(path.join(__dirname, '../public/assets/js/lr-lists.src.js')), false);

// N-1: auxiliary markUsed failure must not throw through UI helper
{
  const storage = createMemoryStorage();
  const env = loadLRLists({ localStorage: storage });
  const created = env.LRLists.store.createList('Aux', ['A', 'B'], { toolName: 'spin_the_wheel' });
  storage._fail = true;
  env.LRLists.store.invalidateCache();
  env.LRLists.store.load();
  let rawThrew = false;
  try {
    env.LRLists.store.markUsed(created.id, 'spin_the_wheel');
  } catch (e) {
    rawThrew = true;
  }
  assert.equal(rawThrew, true);
  assert.equal(env.LRLists.tryMarkUsed(created.id, 'spin_the_wheel'), false);
  storage._fail = false;
  env.LRLists.store.invalidateCache();
  assert.equal(env.LRLists.store.getById(created.id).name, 'Aux');
  assert.equal(env.LRLists.tryMarkUsed(created.id, 'spin_the_wheel'), true);
}

// N-2: TXT/import text over-limit rejects whole import (no silent truncation)
{
  const env = loadLRLists();
  const lines = [];
  for (let i = 0; i < 501; i++) lines.push('Item ' + i);
  let code = null;
  let message = '';
  try {
    env.LRLists.parseImportText(lines.join('\n'));
  } catch (e) {
    code = e.code;
    message = e.message;
  }
  assert.equal(code, 'item_limit');
  assert.match(message, /500/);
  assert.equal(env.LRLists.store.getLists().length, 0);

  let lenCode = null;
  try {
    env.LRLists.parseImportText('x'.repeat(121));
  } catch (e) {
    lenCode = e.code;
  }
  assert.equal(lenCode, 'item_length');

  const longItemPayload = {
    schema: 'lr.lists',
    version: 1,
    lists: [{ name: 'Long', items: ['y'.repeat(121)] }]
  };
  assert.equal(env.LRLists.validateImportPayload(longItemPayload).error, 'item_length');
}

// F13: export still returns lists when meta write fails, with metaWriteFailed flag
{
  const storage = createMemoryStorage();
  const env = loadLRLists({ localStorage: storage });
  env.LRLists.store.createList('ExportMe2', ['A'], { toolName: 'list_randomizer' });
  storage._fail = true;
  env.LRLists.store.invalidateCache();
  env.LRLists.store.load();
  const payload = env.LRLists.store.exportJSON();
  assert.equal(payload.lists.length, 1);
  assert.equal(payload.lists[0].name, 'ExportMe2');
  assert.equal(payload.metaWriteFailed, true);
}

// unsupported_version import message is clear English (not raw code)
{
  const storage = createMemoryStorage();
  storage.setItem('lr_lists_v1', JSON.stringify({
    schema: 'lr.lists',
    version: 99,
    lists: [{ id: 'l1', name: 'Keep', items: ['Z'], rev: 1 }],
    tombstones: [],
    prefs: {}
  }));
  const env = loadLRLists({ localStorage: storage });
  env.LRLists.store.load();
  let err = null;
  try {
    env.LRLists.store.applyImport([{ list: { name: 'New', items: ['A'] }, action: 'add', existingId: null }]);
  } catch (e) {
    err = e;
  }
  assert.equal(err.code, 'unsupported_version');
  const msg = env.LRLists.importFailureMessage(err);
  assert.equal(msg.indexOf('unsupported_version'), -1);
  assert.match(msg, /preserved/i);
  assert.match(msg, /newer version/i);
}

console.log('My Lists unit tests passed.');
