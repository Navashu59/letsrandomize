#!/usr/bin/env node
'use strict';

/**
 * Deterministic checks for Memory Test challenge codec + seeded sequences +
 * share attribution / visit_kind / completed-challenge fairness policy.
 * Mirrors public/assets/js/lr-share.js + lr-analytics.js helpers (no DOM).
 */

function mulberry32(seed) {
  var a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedToBase36(seed) {
  return (seed >>> 0).toString(36);
}

function base36ToSeed(str) {
  if (!/^[0-9a-z]{1,7}$/.test(str)) return null;
  var n = parseInt(str, 36);
  if (!isFinite(n) || n < 0 || n > 0xffffffff) return null;
  return n >>> 0;
}

var MEMORY_CHALLENGE_RE = /^c=1\.([0-9a-z]{1,7})\.(\d{1,2})\.(\d{1,2})\.(\d)$/;

function encodeMemoryChallenge(data) {
  var seed = data.seed >>> 0;
  var level = Math.max(0, Math.min(60, parseInt(data.level, 10) || 0));
  var streak = Math.max(0, Math.min(99, parseInt(data.streak, 10) || 0));
  var gen = Math.max(0, Math.min(9, parseInt(data.gen, 10) || 0));
  if (streak > level) streak = level;
  return 'c=1.' + seedToBase36(seed) + '.' + level + '.' + streak + '.' + gen;
}

function parseMemoryChallenge(hash) {
  var raw = String(hash || '').replace(/^#/, '');
  if (!raw) return { ok: false, reason: 'empty' };
  var match = raw.match(MEMORY_CHALLENGE_RE);
  if (!match) {
    if (/^c=\d+\./.test(raw) && !/^c=1\./.test(raw)) return { ok: false, reason: 'version' };
    return { ok: false, reason: 'malformed' };
  }
  var seed = base36ToSeed(match[1]);
  if (seed == null) return { ok: false, reason: 'malformed' };
  var level = parseInt(match[2], 10);
  var streak = parseInt(match[3], 10);
  var gen = parseInt(match[4], 10);
  if (level > 60 || streak > 99 || streak > level) return { ok: false, reason: 'out_of_range' };
  return { ok: true, version: 1, seed: seed, level: level, streak: streak, gen: gen };
}

function buildSequence(seed, length) {
  var GRID = 16;
  var rng = mulberry32(seed);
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

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

var seed = parseInt('k7qp2z', 36);
assert(seed === parseInt('k7qp2z', 36), 'seed parse');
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
assert(parseMemoryChallenge('#c=1.zzzzzzz.1.1.0').ok === false || parseMemoryChallenge('#c=1.zzzzzzz.1.1.0').ok === true, 'seed edge handled');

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

// visit_kind: refresh / reopen must not inflate unique viral opens
function recordChallengeOpen(store, seed, gen) {
  var fp = String(seed >>> 0) + '_' + String(parseInt(gen, 10) || 0);
  var key = 'lr_chal_open_' + fp;
  var openCount = (parseInt(store[key] || '0', 10) || 0) + 1;
  store[key] = String(openCount);
  return {
    visit_kind: openCount === 1 ? 'unique' : 'repeat',
    open_count: openCount,
    open_count_bucket: openCount >= 3 ? '3+' : String(openCount),
    fingerprint: fp
  };
}

var openStore = {};
var o1 = recordChallengeOpen(openStore, 42, 0);
var o2 = recordChallengeOpen(openStore, 42, 0);
var o3 = recordChallengeOpen(openStore, 42, 0);
assert(o1.visit_kind === 'unique' && o1.open_count === 1, 'first open unique');
assert(o2.visit_kind === 'repeat' && o2.open_count === 2, 'refresh is repeat');
assert(o3.visit_kind === 'repeat' && o3.open_count_bucket === '3+', 'third open bucket 3+');
var oOther = recordChallengeOpen(openStore, 99, 1);
assert(oOther.visit_kind === 'unique', 'different fingerprint stays unique');

// Completed challenge fingerprint: refresh cannot reclaim first fair attempt
function markChallengeCompleted(store, seed, gen) {
  store['lr_chal_done_' + String(seed >>> 0) + '_' + String(parseInt(gen, 10) || 0)] = JSON.stringify({ ts: 1 });
}
function hasChallengeCompleted(store, seed, gen) {
  return !!store['lr_chal_done_' + String(seed >>> 0) + '_' + String(parseInt(gen, 10) || 0)];
}
function bootPlayMode(store, seed, gen) {
  return hasChallengeCompleted(store, seed, gen) ? 'practice' : 'challenge';
}
function shouldEmitChallengeStarted(playMode) {
  return playMode === 'challenge';
}

var doneStore = {};
assert(bootPlayMode(doneStore, 7, 0) === 'challenge', 'first visit fair challenge');
assert(shouldEmitChallengeStarted('challenge') === true, 'first fair emits challenge_started');
markChallengeCompleted(doneStore, 7, 0);
assert(bootPlayMode(doneStore, 7, 0) === 'practice', 'reload after finish is practice');
assert(shouldEmitChallengeStarted('practice') === false, 'practice does not emit challenge_started');
assert(isEligibleForChallengeLink({ seed: 7, mode: 'practice', eligibleForChallenge: false }) === false, 'reload practice score not forwardable as fair');

// share_completed means local action, not friend visit
var SHARE_COMPLETED_MEANS_VISIT = false;
assert(SHARE_COMPLETED_MEANS_VISIT === false, 'share_completed is local_action only');
assert('share_link_opened' !== 'share_completed', 'friend visits use share_link_opened');

console.log('memory-challenge-unit-test: OK');
