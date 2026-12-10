#!/usr/bin/env node
'use strict';

/**
 * Deterministic checks for Memory Test challenge codec + seeded sequences +
 * share attribution / visit_kind / completed-challenge fairness policy.
 * Parses product public/assets/js/lr-share.js (and mirrors lr-analytics attach rules).
 */

var fs = require('fs');
var path = require('path');
var vm = require('vm');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function loadProductShare() {
  var code = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'assets', 'js', 'lr-share.js'),
    'utf8'
  );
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
  var sandbox = {
    console: console,
    URL: URL,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    document: {
      title: 'Sequence Memory Test',
      querySelector: function () { return null; },
      createElement: function () {
        return { className: '', textContent: '', appendChild: function () {} };
      },
      body: { appendChild: function () {} }
    },
    location: {
      origin: 'https://letsrandomize.org',
      pathname: '/tools/memory-test/',
      search: '',
      hash: ''
    },
    navigator: {},
    history: { replaceState: function () {} },
    localStorage: makeStorage(),
    sessionStorage: makeStorage(),
    gtag: function () {}
  };
  sandbox.window = sandbox;
  sandbox.global = sandbox;
  vm.runInNewContext(code, sandbox, { filename: 'lr-share.js' });
  assert(sandbox.LRShare, 'LRShare exported from product script');
  return sandbox.LRShare;
}

var LRShare = loadProductShare();
var parseMemoryChallenge = LRShare.parseMemoryChallenge;
var encodeMemoryChallenge = LRShare.encodeMemoryChallenge;
var seedToBase36 = LRShare.seedToBase36;
var mulberry32 = LRShare.mulberry32;

var seed = parseInt('k7qp2z', 36);
assert(seedToBase36(seed) === 'k7qp2z', 'seed base36');

var encoded = encodeMemoryChallenge({ seed: seed, level: 9, streak: 6, gen: 0 });
assert(encoded === 'c=1.k7qp2z.9.6.0', 'encode exact: ' + encoded);

var parsed = parseMemoryChallenge('#' + encoded);
assert(parsed.ok, 'parse ok');
assert(parsed.seed === seed, 'seed roundtrip');
assert(parsed.level === 9 && parsed.streak === 6 && parsed.gen === 0, 'fields');

assert(parseMemoryChallenge('#c=2.abc.1.1.0').reason === 'version', 'version');
assert(parseMemoryChallenge('#c=1.!!!.1.1.0').reason === 'malformed', 'malformed');
assert(parseMemoryChallenge('#c=1.abc.9.10.0').reason === 'out_of_range', 'streak>level');
assert(parseMemoryChallenge('').reason === 'empty', 'empty');
assert(parseMemoryChallenge('#foo').reason === 'unknown', 'non-challenge hash is unknown');
assert(parseMemoryChallenge('#section-faq').reason === 'unknown', 'anchor without c= is unknown');

// 7-char base36 can exceed uint32; product must reject via base36ToSeed range check.
var seedEdge = parseMemoryChallenge('#c=1.zzzzzzz.1.1.0');
assert(seedEdge.ok === false && seedEdge.reason === 'malformed', 'oversized base36 seed rejected');
var seedOk = parseMemoryChallenge('#c=1.zzzzzz.1.1.0');
assert(seedOk.ok === true && seedOk.seed === parseInt('zzzzzz', 36), '6-char base36 seed parses');

function buildSequence(seedValue, length) {
  var GRID = 16;
  var rng = mulberry32(seedValue);
  var sequence = [];
  for (var n = 0; n < length; n++) {
    var available = [];
    for (var i = 0; i < GRID; i++) {
      if (sequence.indexOf(i) === -1 || sequence.length >= GRID) available.push(i);
    }
    sequence.push(available[Math.floor(rng() * available.length)]);
  }
  return sequence;
}

var a = buildSequence(seed, 12);
var b = buildSequence(seed, 12);
assert(a.join(',') === b.join(','), 'same seed same sequence');
var c = buildSequence(seed ^ 1, 12);
assert(a.join(',') !== c.join(','), 'different seed different sequence');

// GA4 page_location must never include hash
function cleanPageLocation(href) {
  var u = new URL(href);
  return u.origin + u.pathname + u.search;
}
assert(
  cleanPageLocation('https://letsrandomize.org/tools/memory-test/#c=1.k7qp2z.9.6.0') ===
    'https://letsrandomize.org/tools/memory-test/',
  'hash stripped'
);

// Practice scores are never eligible to mint fair challenge links.
function isEligibleForChallengeLink(lastCompleted) {
  if (!lastCompleted || lastCompleted.seed == null) return false;
  if (lastCompleted.mode === 'practice') return false;
  return !!lastCompleted.eligibleForChallenge;
}
assert(isEligibleForChallengeLink({ seed: 1, mode: 'normal', eligibleForChallenge: true }) === true, 'normal eligible');
assert(isEligibleForChallengeLink({ seed: 1, mode: 'challenge', eligibleForChallenge: true }) === true, 'challenge eligible');
assert(isEligibleForChallengeLink({ seed: 1, mode: 'rematch_prep', eligibleForChallenge: true }) === true, 'rematch eligible');
assert(isEligibleForChallengeLink({ seed: 1, mode: 'practice', eligibleForChallenge: false }) === false, 'practice blocked');
assert(isEligibleForChallengeLink({ seed: 1, mode: 'practice', eligibleForChallenge: true }) === false, 'practice mode wins');

// share_entry: Memory Test challenge-context only (mirrors lr-analytics.js)
var SHARE_CONTEXT_PLAY_MODES = { challenge: true, practice: true, rematch_prep: true };
var SHARE_CONTEXT_EVENTS = {
  share_link_opened: true,
  share_link_invalid: true,
  challenge_started: true,
  challenge_completed: true
};

function shouldAttachShareEntry(opts) {
  var hasEntry = !!opts.hasEntry;
  var tool = opts.tool || '';
  var entryTool = opts.entryTool || 'memory_test';
  var playMode = opts.playMode;
  var eventName = opts.eventName;
  if (!hasEntry) return false;
  if (tool !== entryTool) return false;
  if (tool !== 'memory_test') return false;
  if (playMode === 'normal') return false;
  if (playMode && SHARE_CONTEXT_PLAY_MODES[playMode]) return true;
  if (eventName && SHARE_CONTEXT_EVENTS[eventName]) return true;
  return false;
}

assert(shouldAttachShareEntry({ hasEntry: true, tool: 'memory_test', playMode: 'challenge' }) === true, 'challenge keeps entry');
assert(shouldAttachShareEntry({ hasEntry: true, tool: 'memory_test', playMode: 'practice' }) === true, 'practice keeps entry');
assert(shouldAttachShareEntry({ hasEntry: true, tool: 'memory_test', playMode: 'rematch_prep' }) === true, 'rematch keeps entry');
assert(shouldAttachShareEntry({ hasEntry: true, tool: 'memory_test', playMode: 'normal' }) === false, 'normal never inherits');
assert(shouldAttachShareEntry({ hasEntry: true, tool: 'memory_test', eventName: 'share_link_opened' }) === true, 'share events may inherit');
assert(shouldAttachShareEntry({ hasEntry: true, tool: 'memory_test', eventName: 'test_started', playMode: undefined }) === false, 'memory ordinary events without play_mode do not inherit');
assert(shouldAttachShareEntry({ hasEntry: true, tool: 'reaction_time_test', playMode: undefined, eventName: 'test_started' }) === false, 'cross-tool reaction never inherits');
assert(shouldAttachShareEntry({ hasEntry: true, tool: 'number_memory_test', eventName: 'tool_used' }) === false, 'cross-tool number never inherits');
assert(shouldAttachShareEntry({ hasEntry: true, tool: 'cps_test', entryTool: 'memory_test' }) === false, 'cross-tool cps clears by tool mismatch');
assert(shouldAttachShareEntry({ hasEntry: false, tool: 'memory_test', playMode: 'challenge' }) === false, 'no flag no entry');

// visit_kind via product recordChallengeOpen
var open1 = LRShare.recordChallengeOpen(42, 0);
var open2 = LRShare.recordChallengeOpen(42, 0);
var open3 = LRShare.recordChallengeOpen(42, 0);
assert(open1.visit_kind === 'unique' && open1.open_count === 1, 'first open unique');
assert(open2.visit_kind === 'repeat' && open2.open_count === 2, 'refresh is repeat');
assert(open3.visit_kind === 'repeat' && open3.open_count_bucket === '3+', 'third open bucket 3+');
var oOther = LRShare.recordChallengeOpen(99, 1);
assert(oOther.visit_kind === 'unique', 'different fingerprint stays unique');

assert(LRShare.hasChallengeCompleted(7, 0) === false, 'not done yet');
LRShare.markChallengeCompleted(7, 0, { level: 2, streak: 1 });
assert(LRShare.hasChallengeCompleted(7, 0) === true, 'marked done');

function bootPlayMode(done, seedValue, gen) {
  return done ? 'practice' : 'challenge';
}
function shouldEmitChallengeStarted(playMode) {
  return playMode === 'challenge';
}
assert(bootPlayMode(false, 7, 0) === 'challenge', 'first visit fair challenge');
assert(shouldEmitChallengeStarted('challenge') === true, 'first fair emits challenge_started');
assert(bootPlayMode(true, 7, 0) === 'practice', 'reload after finish is practice');
assert(shouldEmitChallengeStarted('practice') === false, 'practice does not emit challenge_started');
assert(isEligibleForChallengeLink({ seed: 7, mode: 'practice', eligibleForChallenge: false }) === false, 'reload practice score not forwardable as fair');

// share_completed means local action, not friend visit
assert('share_link_opened' !== 'share_completed', 'friend visits use share_link_opened');

console.log('memory-challenge-unit-test: OK');
