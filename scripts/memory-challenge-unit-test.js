#!/usr/bin/env node
'use strict';

/**
 * Deterministic checks for Memory Test challenge codec + seeded sequences +
 * share attribution / visit_kind / completed-challenge fairness policy.
 * Loads product public/assets/js/lr-share.js and lr-analytics.js (no logic copies).
 */

var fs = require('fs');
var path = require('path');
var vm = require('vm');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function makeStorage() {
  var data = Object.create(null);
  return {
    getItem: function (k) {
      return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null;
    },
    setItem: function (k, v) {
      data[k] = String(v);
    },
    removeItem: function (k) {
      delete data[k];
    }
  };
}

function loadProduct() {
  var localStorage = makeStorage();
  var sessionStorage = makeStorage();
  var sandbox = {
    console: console,
    URL: URL,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    document: {
      title: 'Sequence Memory Test',
      head: { appendChild: function () {} },
      body: { appendChild: function () {} },
      querySelector: function () { return null; },
      createElement: function () {
        return {
          className: '',
          textContent: '',
          async: false,
          src: '',
          appendChild: function () {}
        };
      }
    },
    location: {
      origin: 'https://letsrandomize.org',
      pathname: '/tools/memory-test/',
      search: '',
      hash: ''
    },
    navigator: {},
    history: { replaceState: function () {} },
    localStorage: localStorage,
    sessionStorage: sessionStorage
  };
  sandbox.window = sandbox;
  sandbox.global = sandbox;
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'js', 'lr-share.js'), 'utf8'),
    sandbox,
    { filename: 'lr-share.js' }
  );
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'js', 'lr-analytics.js'), 'utf8'),
    sandbox,
    { filename: 'lr-analytics.js' }
  );
  assert(sandbox.LRShare, 'LRShare exported');
  assert(sandbox.LRAnalytics, 'LRAnalytics exported');
  return sandbox;
}

var sandbox = loadProduct();
var LRShare = sandbox.LRShare;
var LRAnalytics = sandbox.LRAnalytics;

var seed = parseInt('k7qp2z', 36);
assert(LRShare.seedToBase36(seed) === 'k7qp2z', 'seed base36');

var encoded = LRShare.encodeMemoryChallenge({ seed: seed, level: 9, streak: 6, gen: 0 });
assert(encoded === 'c=1.k7qp2z.9.6.0', 'encode exact: ' + encoded);

var parsed = LRShare.parseMemoryChallenge('#' + encoded);
assert(parsed.ok, 'parse ok');
assert(parsed.seed === seed, 'seed roundtrip');
assert(parsed.level === 9 && parsed.streak === 6 && parsed.gen === 0, 'fields');

assert(LRShare.parseMemoryChallenge('#c=2.abc.1.1.0').reason === 'version', 'version');
assert(LRShare.parseMemoryChallenge('#c=1.!!!.1.1.0').reason === 'malformed', 'malformed');
assert(LRShare.parseMemoryChallenge('#c=1.abc.9.10.0').reason === 'out_of_range', 'streak>level');
assert(LRShare.parseMemoryChallenge('').reason === 'empty', 'empty');
assert(LRShare.parseMemoryChallenge('#foo').reason === 'unknown', 'non-challenge hash is unknown');
assert(LRShare.parseMemoryChallenge('#section-faq').reason === 'unknown', 'anchor without c= is unknown');

var seedEdge = LRShare.parseMemoryChallenge('#c=1.zzzzzzz.1.1.0');
assert(seedEdge.ok === false && seedEdge.reason === 'malformed', 'oversized base36 seed rejected');
var seedOk = LRShare.parseMemoryChallenge('#c=1.zzzzzz.1.1.0');
assert(seedOk.ok === true && seedOk.seed === parseInt('zzzzzz', 36), '6-char base36 seed parses');

// Seeded sequence determinism via product mulberry32 (same stream → same picks).
function drawTiles(seedValue, length) {
  var rng = LRShare.mulberry32(seedValue);
  var out = [];
  var n;
  for (n = 0; n < length; n++) out.push(Math.floor(rng() * 16));
  return out;
}
var a = drawTiles(seed, 12);
var b = drawTiles(seed, 12);
assert(a.join(',') === b.join(','), 'same seed same mulberry32 stream');
var c = drawTiles(seed ^ 1, 12);
assert(a.join(',') !== c.join(','), 'different seed different stream');

// Product cleanPageLocation strips hash
sandbox.location.hash = '#c=1.k7qp2z.9.6.0';
assert(
  LRAnalytics.cleanPageLocation() === 'https://letsrandomize.org/tools/memory-test/',
  'product cleanPageLocation strips hash'
);
sandbox.location.hash = '';

// Product share_entry attach rules
sandbox.sessionStorage.setItem('lr_share_entry', 'yes');
sandbox.sessionStorage.setItem('lr_share_entry_tool', 'memory_test');
assert(LRAnalytics.shouldAttachShareEntry('test_started', { play_mode: 'challenge' }) === true, 'challenge keeps entry');
assert(LRAnalytics.shouldAttachShareEntry('test_started', { play_mode: 'practice' }) === true, 'practice keeps entry');
assert(LRAnalytics.shouldAttachShareEntry('test_started', { play_mode: 'rematch_prep' }) === true, 'rematch keeps entry');
assert(LRAnalytics.shouldAttachShareEntry('test_started', { play_mode: 'normal' }) === false, 'normal never inherits');
assert(LRAnalytics.shouldAttachShareEntry('share_link_opened', {}) === true, 'share events may inherit');
assert(LRAnalytics.shouldAttachShareEntry('test_started', {}) === false, 'memory ordinary events without play_mode do not inherit');

sandbox.location.pathname = '/tools/reaction-time-test/';
assert(LRAnalytics.shouldAttachShareEntry('test_started', {}) === false, 'cross-tool reaction never inherits');
sandbox.location.pathname = '/tools/number-memory-test/';
assert(LRAnalytics.shouldAttachShareEntry('tool_used', {}) === false, 'cross-tool number never inherits');
sandbox.location.pathname = '/tools/cps-test/';
assert(LRAnalytics.shouldAttachShareEntry('test_started', {}) === false, 'cross-tool cps never inherits');
sandbox.location.pathname = '/tools/memory-test/';
sandbox.sessionStorage.removeItem('lr_share_entry');
sandbox.sessionStorage.removeItem('lr_share_entry_tool');
assert(LRAnalytics.shouldAttachShareEntry('test_started', { play_mode: 'challenge' }) === false, 'no flag no entry');

// visit_kind / completed challenge via product LRShare
var open1 = LRShare.recordChallengeOpen(42, 0);
var open2 = LRShare.recordChallengeOpen(42, 0);
var open3 = LRShare.recordChallengeOpen(42, 0);
assert(open1.visit_kind === 'unique' && open1.open_count === 1, 'first open unique');
assert(open2.visit_kind === 'repeat' && open2.open_count === 2, 'refresh is repeat');
assert(open3.visit_kind === 'repeat' && open3.open_count_bucket === '3+', 'third open bucket 3+');
assert(LRShare.recordChallengeOpen(99, 1).visit_kind === 'unique', 'different fingerprint stays unique');

assert(LRShare.hasChallengeCompleted(7, 0) === false, 'not done yet');
LRShare.markChallengeCompleted(7, 0, { level: 2, streak: 1 });
assert(LRShare.hasChallengeCompleted(7, 0) === true, 'marked done');
// Product boot policy: completed fingerprint → practice (no challenge_started)
assert(LRShare.hasChallengeCompleted(7, 0) === true, 'reload after finish uses practice path');
assert(LRShare.hasChallengeCompleted(8, 0) === false, 'other seed still fair challenge');

console.log('memory-challenge-unit-test: OK');
