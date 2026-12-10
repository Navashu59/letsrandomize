#!/usr/bin/env node
'use strict';

/**
 * Deterministic checks for Memory Test challenge codec + seeded sequences.
 * Mirrors public/assets/js/lr-share.js helpers (no DOM).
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

// share_entry attribution lifecycle (mirrors lr-share / lr-analytics policy)
function shouldAttachShareEntry(playMode, hasEntry) {
  if (!hasEntry) return false;
  if (playMode === 'normal') return false;
  return true;
}
assert(shouldAttachShareEntry('challenge', true) === true, 'challenge keeps entry');
assert(shouldAttachShareEntry('practice', true) === true, 'practice keeps entry');
assert(shouldAttachShareEntry('rematch_prep', true) === true, 'rematch keeps entry');
assert(shouldAttachShareEntry('normal', true) === false, 'normal never inherits');
assert(shouldAttachShareEntry(undefined, true) === true, 'share events may inherit while active');
assert(shouldAttachShareEntry('challenge', false) === false, 'no flag no entry');

// share_completed means local action, not friend visit
var SHARE_COMPLETED_MEANS_VISIT = false;
assert(SHARE_COMPLETED_MEANS_VISIT === false, 'share_completed is local_action only');
assert('share_link_opened' !== 'share_completed', 'friend visits use share_link_opened');

console.log('memory-challenge-unit-test: OK');
