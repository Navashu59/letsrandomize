#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../public/assets/js/aim-trainer-core.js');

function almost(actual, expected, eps = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= eps, `${actual} !~ ${expected}`);
}

function classicHits(att, extras = {}) {
  return {
    mode: 'classic',
    N: 30,
    H: extras.H != null ? extras.H : 30,
    M: extras.M != null ? extras.M : 0,
    T: extras.T != null ? extras.T : 0,
    hitTimes: extras.hitTimes || Array.from({ length: extras.H != null ? extras.H : 30 }, () => att),
    completed: extras.completed !== false
  };
}

// Worked examples
{
  const a = Core.scoreRound({
    mode: 'classic', N: 30, H: 30, M: 3, T: 0,
    hitTimes: Array(30).fill(360), completed: true
  });
  almost(a.accuracy, 30 / 33);
  almost(a.completion, 1);
  almost(a.speedFactor, 1 / (1 + ((360 - 150) / 450) ** 2), 1e-12);
  assert.equal(a.score, 747);
  assert.equal(a.attPbEligible, true);
}
{
  const b = Core.scoreRound({
    mode: 'classic', N: 30, H: 30, M: 30, T: 0,
    hitTimes: Array(30).fill(240), completed: true
  });
  almost(b.accuracy, 0.5);
  almost(b.speedFactor, 1 / (1 + ((240 - 150) / 450) ** 2), 1e-12);
  assert.equal(b.score, 481);
  assert.equal(b.attPbEligible, false);
}
{
  const c = Core.scoreRound({
    mode: 'speed', N: 30, H: 24, M: 4, T: 6,
    hitTimes: Array(24).fill(350), completed: true
  });
  almost(c.accuracy, 24 / 34);
  almost(c.completion, 0.8);
  almost(c.effectiveAtt, 480);
  almost(c.speedFactor, 1 / (1 + ((480 - 150) / 375) ** 2), 1e-12);
  assert.equal(c.score, 318);
  assert.equal(c.attPbEligible, false);
}
{
  assert.equal(Core.scoreRound(classicHits(300)).score, 900);
  assert.equal(Core.scoreRound(classicHits(250)).score, 953);
  assert.equal(Core.scoreRound(classicHits(200)).score, 988);
  assert.equal(Core.scoreRound(classicHits(150)).score, 1000);
  assert.equal(Core.scoreRound(classicHits(80)).score, 1000);
}

// Zero-hit and invalid rounds
{
  const z = Core.scoreRound({
    mode: 'speed', N: 30, H: 0, M: 2, T: 30,
    hitTimes: [], completed: true
  });
  assert.equal(z.score, 0);
  assert.equal(z.accuracy, 0);
  assert.equal(z.effectiveAtt, null);
  assert.equal(z.attPbEligible, false);
}
assert.equal(Core.scoreRound(classicHits(300, { completed: false })).score, 0);
assert.equal(Core.scoreRound({
  mode: 'classic', N: 30, H: 29, M: 0, T: 0,
  hitTimes: Array(29).fill(300), completed: true
}).score, 0);
assert.equal(Core.scoreRound({
  mode: 'classic', N: 30, H: 30, M: 0, T: 0,
  hitTimes: Array(30).fill(NaN), completed: true
}).score, 0);
assert.equal(Core.scoreRound({
  mode: 'classic', N: 30, H: 30, M: 0, T: 0,
  hitTimes: Array(30).fill(-1), completed: true
}).score, 0);
assert.equal(Core.scoreRound({
  mode: 'speed', N: 30, H: 30, M: 0, T: 0,
  hitTimes: Array(30).fill(1001), completed: true
}).score, 0);

// Monotonicity and anti-exploit
{
  const slow = Core.scoreRound(classicHits(420)).score;
  const fast = Core.scoreRound(classicHits(300)).score;
  assert.ok(fast >= slow, 'faster valid hit never lowers score');
}
{
  const clean = Core.scoreRound(classicHits(320, { M: 0 })).score;
  const messy = Core.scoreRound(classicHits(320, { M: 4 })).score;
  assert.ok(messy <= clean, 'blank clicks never raise score');
}
{
  const hit = Core.scoreRound({
    mode: 'speed', N: 30, H: 30, M: 0, T: 0,
    hitTimes: Array(29).fill(280).concat([900]), completed: true
  }).score;
  const timeout = Core.scoreRound({
    mode: 'speed', N: 30, H: 29, M: 0, T: 1,
    hitTimes: Array(29).fill(280), completed: true
  }).score;
  assert.ok(timeout <= hit, 'timeout never beats a valid hit');
}
{
  const lateHitPlusBlank = Core.scoreRound({
    mode: 'speed', N: 30, H: 30, M: 1, T: 0,
    hitTimes: Array(29).fill(280).concat([1000]), completed: true
  }).score;
  const skipped = Core.scoreRound({
    mode: 'speed', N: 30, H: 29, M: 0, T: 1,
    hitTimes: Array(29).fill(280), completed: true
  }).score;
  assert.ok(lateHitPlusBlank > skipped, 'late hit plus blank click dominates timeout skip');
}

assert.equal(Core.getArenaTier(900).name, 'Master / Elite');
assert.equal(Core.getArenaTier(747).name, 'Advanced');
assert.equal(Core.getArenaTier(481).name, 'Developing');
assert.equal(Core.getAimScoreBucket(747), '700-849');
assert.equal(Core.getAimScoreBucket(318), '300-499');

assert.equal(Core.hitTest(10, 10, { x: 10, y: 10, radius: 15 }), true);
assert.equal(Core.hitTest(25, 10, { x: 10, y: 10, radius: 15 }), true);
assert.equal(Core.hitTest(25.01, 10, { x: 10, y: 10, radius: 15 }), false);

{
  const spawn = Core.pickSpawn({
    arenaWidth: 800, arenaHeight: 450, radius: 30,
    prev: { x: 400, y: 225 }, click: { x: 400, y: 225 },
    rng: (() => { let i = 0; return () => ((i++ * 0.17) % 1); })()
  });
  assert.ok(spawn.x >= 42 && spawn.x <= 758);
  assert.ok(spawn.y >= 42 && spawn.y <= 408);
}

{
  const vel = Core.generateMovingVelocity({ arenaWidth: 800, rng: () => 0.5 });
  assert.ok(Math.abs(vel.vx) > 1 && Math.abs(vel.vy) > 1);
  const scale = Core.movingSpeedScale(360);
  assert.equal(scale, 0.45);
  const slow = Core.generateMovingVelocity({ arenaWidth: 360, rng: () => 0 });
  assert.ok(slow.speed >= 120 * 0.45 - 1);
}

{
  let t = { x: 40, y: 40, vx: -400, vy: -400, radius: 25 };
  for (let i = 0; i < 400; i++) {
    t = Core.stepMovingTarget(t, 0.2, 400, 300);
    assert.ok(t.x >= 29 && t.x <= 371, 'x in bounds ' + t.x);
    assert.ok(t.y >= 29 && t.y <= 271, 'y in bounds ' + t.y);
  }
  const jumped = Core.stepMovingTarget({ x: 100, y: 100, vx: 300, vy: 0, radius: 25 }, 1, 800, 450);
  assert.ok(Math.abs(jumped.x - 100) <= 300 * 0.05 + 0.001, 'dt clamped to 0.05s');
}

assert.equal(Core.getArenaSizeBucket(810, 460), '800x400');
assert.equal(Core.classifyResize({ width: 800, height: 450 }, { width: 800, height: 520 }).abort, false);
assert.equal(Core.classifyResize({ width: 800, height: 450 }, { width: 450, height: 800 }).abort, true);

assert.equal(Core.getMode('tracking').displayName, 'Moving Targets');
assert.equal(Core.MODES.moving.n, 20);
assert.equal(Core.MODES.classic.par, 300);

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem(key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
    setItem(key, value) { data[key] = String(value); }
  };
}

{
  const storage = memoryStorage({
    aimHistory: JSON.stringify([{ mode: 'tracking', score: 12, acc: 80, avg: 400, ts: 1 }]),
    aimTrainer_v2: '{not json'
  });
  const loaded = Core.loadStore(storage);
  assert.equal(loaded.recovered, true);
  assert.equal(loaded.store.schemaVersion, 2);
  const legacy = Core.readLegacyHistory(storage);
  assert.equal(legacy[0].displayName, 'Moving Targets (v1)');
  assert.equal(storage.getItem('aimHistory').includes('tracking'), true);
}

{
  const storage = memoryStorage();
  let store = Core.defaultStore();
  const first = Core.recordCompletedRun(store, {
    mode: 'classic', N: 30, H: 30, M: 3, T: 0,
    hitTimes: Array(30).fill(360), completed: true,
    inputClass: 'mouse', arenaContext: 'standard', arenaSizeBucket: '800x400',
    ts: '2026-12-19T00:00:00.000Z'
  });
  assert.equal(first.scored.score, 747);
  assert.equal(first.newBestScore, true);
  store = first.store;
  const mixed = Core.recordCompletedRun(store, {
    mode: 'classic', N: 30, H: 30, M: 0, T: 0,
    hitTimes: Array(30).fill(200), completed: true,
    inputClass: 'mixed', arenaContext: 'standard', arenaSizeBucket: '800x400'
  });
  assert.equal(mixed.pbEligible, false);
  assert.equal(mixed.store.bestScore[first.bucketKey].score, 747);
}

{
  const quota = {
    getItem() { return null; },
    setItem() {
      const err = new Error('quota');
      err.name = 'QuotaExceededError';
      throw err;
    }
  };
  const saved = Core.saveStore(quota, Core.defaultStore());
  assert.equal(saved.ok, false);
}

{
  const unavailable = {
    getItem() { throw Object.assign(new Error('blocked'), { name: 'SecurityError' }); },
    setItem() { throw Object.assign(new Error('blocked'), { name: 'SecurityError' }); }
  };
  const loaded = Core.loadStore(unavailable);
  assert.equal(loaded.persistent, false);
  assert.equal(loaded.store.schemaVersion, 2);
}

// VAL-1..3: valid classic/precision/speed rounds
{
  const validClassic = {
    mode: 'classic', N: 30, H: 30, M: 0, T: 0,
    hitTimes: Array(30).fill(250), completed: true
  };
  assert.equal(Core.isValidCompletedRound(validClassic), true);
  const sc = Core.scoreRound(validClassic);
  assert.equal(sc.valid, true);
  assert.ok(sc.score > 0);

  const validPrecision = {
    mode: 'precision', N: 30, H: 30, M: 0, T: 0,
    hitTimes: Array(30).fill(250), completed: true
  };
  assert.equal(Core.isValidCompletedRound(validPrecision), true);
  const sp = Core.scoreRound(validPrecision);
  assert.equal(sp.valid, true);
  assert.ok(sp.score > 0);

  const validSpeedTimeout = {
    mode: 'speed', N: 30, H: 0, M: 0, T: 30,
    hitTimes: [], completed: true
  };
  assert.equal(Core.isValidCompletedRound(validSpeedTimeout), true);
  const ss = Core.scoreRound(validSpeedTimeout);
  assert.equal(ss.valid, true);
  assert.equal(ss.score, 0);
}

// INV-1..12: invalid completed-round shapes
const invalidCases = [
  { name: 'unknown mode frenzy', p: { mode: 'frenzy', N: 30, H: 30, M: 0, T: 0, hitTimes: Array(30).fill(250), completed: true } },
  { name: 'classic with timeout T=1', p: { mode: 'classic', N: 30, H: 30, M: 0, T: 1, hitTimes: Array(30).fill(250), completed: true } },
  { name: 'decimal H', p: { mode: 'classic', N: 30, H: 29.5, M: 0, T: 0, hitTimes: Array(30).fill(250), completed: true } },
  { name: 'string M', p: { mode: 'classic', N: 30, H: 30, M: '0', T: 0, hitTimes: Array(30).fill(250), completed: true } },
  { name: 'negative T', p: { mode: 'classic', N: 30, H: 30, M: 0, T: -1, hitTimes: Array(30).fill(250), completed: true } },
  { name: 'N mismatch', p: { mode: 'classic', N: 29, H: 30, M: 0, T: 0, hitTimes: Array(30).fill(250), completed: true } },
  { name: 'H+T !== N', p: { mode: 'speed', N: 30, H: 24, M: 0, T: 3, hitTimes: Array(24).fill(250), completed: true } },
  { name: 'non-array hitTimes', p: { mode: 'classic', N: 30, H: 30, M: 0, T: 0, hitTimes: 'oops', completed: true } },
  { name: 'hitTimes.length !== H', p: { mode: 'classic', N: 30, H: 30, M: 0, T: 0, hitTimes: Array(29).fill(250), completed: true } },
  { name: 'negative hitTime', p: { mode: 'classic', N: 30, H: 30, M: 0, T: 0, hitTimes: Array(29).fill(250).concat([-1]), completed: true } },
  { name: 'Infinity hitTime', p: { mode: 'classic', N: 30, H: 30, M: 0, T: 0, hitTimes: Array(29).fill(250).concat([Infinity]), completed: true } },
  { name: 'speed hitTime > timeoutMs', p: { mode: 'speed', N: 30, H: 30, M: 0, T: 0, hitTimes: Array(29).fill(250).concat([1001]), completed: true } },
];
for (const { name, p } of invalidCases) {
  const iv = Core.isValidCompletedRound(p);
  const sr = Core.scoreRound(p);
  assert.equal(iv, false, `${name}: isValidCompletedRound`);
  assert.equal(sr.valid, false, `${name}: scoreRound valid`);
  assert.equal(sr.score, 0, `${name}: scoreRound score`);
}

// DIV-1: validator and scorer agree on every case above
const allCasesForDiv = [
  { mode: 'classic', N: 30, H: 30, M: 0, T: 0, hitTimes: Array(30).fill(250), completed: true },
  { mode: 'precision', N: 30, H: 30, M: 0, T: 0, hitTimes: Array(30).fill(250), completed: true },
  { mode: 'speed', N: 30, H: 0, M: 0, T: 30, hitTimes: [], completed: true },
  { mode: 'classic', N: 30, H: 30, M: 0, T: 0, hitTimes: Array(30).fill(250), completed: false },
  ...invalidCases.map(c => c.p)
];
for (const p of allCasesForDiv) {
  assert.equal(Core.isValidCompletedRound(p), Core.scoreRound(p).valid, 'DIV-1 agreement');
}

// S-1..11: sanitizeStore recovery (bucket-keyed store)
{
  const bucketKey = Core.makeBucketKey({
    modeConfigVersion: Core.MODES.classic.modeConfigVersion,
    mode: 'classic',
    inputClass: 'mouse',
    arenaContext: 'standard',
    arenaSizeBucket: '800x400'
  });

  // S-1: non-object root
  assert.equal(Core.sanitizeStore(null).schemaVersion, 2);
  assert.equal(Core.sanitizeStore('nope').schemaVersion, 2);
  // S-2: wrong schemaVersion
  assert.equal(Core.sanitizeStore({ schemaVersion: 1 }).schemaVersion, 2);

  // S-3: corrupt recentRuns bucket values (string, null, number, object) -> reset to [], unshift does not throw
  for (const corrupt of ['string', null, 42, { bad: true }]) {
    const s = Core.sanitizeStore({
      schemaVersion: 2,
      recentRuns: { [bucketKey]: corrupt },
      bestScore: {},
      bestEffectiveAtt: {},
      prefs: {}
    });
    assert.ok(Array.isArray(s.recentRuns[bucketKey]));
    assert.equal(s.recentRuns[bucketKey].length, 0);
    const rec = Core.recordCompletedRun(s, {
      mode: 'classic', N: 30, H: 30, M: 0, T: 0,
      hitTimes: Array(30).fill(250), completed: true,
      inputClass: 'mouse', arenaContext: 'standard', arenaSizeBucket: '800x400'
    });
    assert.equal(rec.store.recentRuns[bucketKey].length, 1);
  }

  // S-4: mixed valid/invalid items inside recentRuns[bucket]
  const mixedRuns = [
    null,
    { score: 500, accuracy: 0.8, effectiveAtt: 300, hits: 24, misses: 6, timeouts: 0, ts: '2026-12-19T00:00:00.000Z' },
    'bad',
    { score: 900, accuracy: 1, effectiveAtt: 250, hits: 30, misses: 0, timeouts: 0, ts: '2026-12-19T00:01:00.000Z' },
    { score: 1500, accuracy: 1, effectiveAtt: 250, hits: 30, misses: 0, timeouts: 0, ts: '2026-12-19T00:02:00.000Z' }
  ];
  const sMixed = Core.sanitizeStore({
    schemaVersion: 2,
    recentRuns: { [bucketKey]: mixedRuns },
    bestScore: {},
    bestEffectiveAtt: {},
    prefs: {}
  });
  assert.equal(sMixed.recentRuns[bucketKey].length, 2);
  assert.deepEqual(sMixed.recentRuns[bucketKey].map(r => r.score), [500, 900]);

  // S-5..S-7: corrupt bestScore entries deleted so future PB update is never blocked
  const corruptBestScore = {
    [bucketKey]: { score: 1500, accuracy: 0.9, effectiveAtt: 300, hits: 27, misses: 3, timeouts: 0, ts: '2026-12-19T00:00:00.000Z' },
    noScore: { accuracy: 0.9, effectiveAtt: 300, hits: 27, misses: 3, timeouts: 0, ts: '2026-12-19T00:00:00.000Z' },
    badAcc: { score: 500, accuracy: -0.1, effectiveAtt: 300, hits: 27, misses: 3, timeouts: 0, ts: '2026-12-19T00:00:00.000Z' },
    goodKey: { score: 650, accuracy: 0.9, effectiveAtt: 300, hits: 27, misses: 3, timeouts: 0, ts: '2026-12-19T00:00:00.000Z' }
  };
  const sBest = Core.sanitizeStore({ schemaVersion: 2, recentRuns: {}, bestScore: corruptBestScore, bestEffectiveAtt: {}, prefs: {} });
  assert.deepEqual(Object.keys(sBest.bestScore), ['goodKey']);
  const recBest = Core.recordCompletedRun(sBest, {
    mode: 'classic', N: 30, H: 30, M: 0, T: 0,
    hitTimes: Array(30).fill(250), completed: true,
    inputClass: 'mouse', arenaContext: 'standard', arenaSizeBucket: '800x400'
  });
  assert.equal(recBest.newBestScore, true);
  assert.equal(recBest.store.bestScore[bucketKey].score, recBest.scored.score);

  // S-8: corrupt bestEffectiveAtt deleted
  const corruptBestAtt = {
    goodAtt: { effectiveAtt: 250, score: 900, accuracy: 1, ts: '2026-12-19T00:00:00.000Z' },
    zeroAtt: { effectiveAtt: 0, score: 900, accuracy: 1, ts: '2026-12-19T00:00:00.000Z' },
    negAtt: { effectiveAtt: -5, score: 900, accuracy: 1, ts: '2026-12-19T00:00:00.000Z' }
  };
  const sAtt = Core.sanitizeStore({ schemaVersion: 2, recentRuns: {}, bestScore: {}, bestEffectiveAtt: corruptBestAtt, prefs: {} });
  assert.deepEqual(Object.keys(sAtt.bestEffectiveAtt), ['goodAtt']);

  // S-9: invalid prefs.lastMode -> classic; valid preserved
  const sPrefsBad = Core.sanitizeStore({ schemaVersion: 2, recentRuns: {}, bestScore: {}, bestEffectiveAtt: {}, prefs: { lastMode: 'frenzy' } });
  assert.equal(sPrefsBad.prefs.lastMode, 'classic');
  const sPrefsGood = Core.sanitizeStore({ schemaVersion: 2, recentRuns: {}, bestScore: {}, bestEffectiveAtt: {}, prefs: { lastMode: 'precision' } });
  assert.equal(sPrefsGood.prefs.lastMode, 'precision');

  // Invalid round must never enter recentRuns or PB
  const sClean = Core.sanitizeStore(null);
  const recInv = Core.recordCompletedRun(sClean, {
    mode: 'frenzy', N: 30, H: 30, M: 0, T: 0,
    hitTimes: Array(30).fill(250), completed: true,
    inputClass: 'mouse', arenaContext: 'standard', arenaSizeBucket: '800x400'
  });
  assert.equal(Object.keys(recInv.store.bestScore).length, 0);
  assert.equal(Object.keys(recInv.store.recentRuns).length, 0);
}

// R-1..9: classifyResize (cumulative + mobile address-bar + bucket change)
{
  // R-1: 2-arg backward compat
  const r1 = Core.classifyResize({ width: 800, height: 600 }, { width: 900, height: 600 });
  assert.equal(r1.abort, true);
  assert.equal(r1.reason, 'major_resize');

  // R-2: 3-arg cumulative small width resizes (800 -> 830 -> 860, cumDw=60 > MINOR_W=40) -> arena_mixed
  const r2a = Core.classifyResize({ width: 800, height: 600 }, { width: 800, height: 600 }, { width: 830, height: 600 });
  assert.equal(r2a.abort, false);
  assert.equal(r2a.mixed, false);
  const r2b = Core.classifyResize({ width: 800, height: 600 }, { width: 830, height: 600 }, { width: 860, height: 600 });
  assert.equal(r2b.abort, false);
  assert.equal(r2b.mixed, true);
  assert.equal(r2b.arenaMixed, true);
  assert.equal(r2b.reason, 'arena_mixed');

  // R-3: mobile address-bar height-only shift (390x600 -> 390x540, same bucket 400x600) -> safe
  const r3 = Core.classifyResize({ width: 390, height: 600 }, { width: 390, height: 600 }, { width: 390, height: 540 });
  assert.equal(r3.abort, false);
  assert.equal(r3.mixed, false);
  assert.equal(r3.reason, 'mobile_address_bar');

  // R-4: repeated cumulative mobile height shifts exceeding 120px (390x600 -> 390x520 -> 390x440, cumDh=160) -> NOT safe
  const r4 = Core.classifyResize({ width: 390, height: 600 }, { width: 390, height: 520 }, { width: 390, height: 440 });
  assert.equal(r4.mixed || r4.abort, true);

  // R-5: major resize abort (800x600 -> 910x650)
  const r5 = Core.classifyResize({ width: 800, height: 600 }, { width: 800, height: 600 }, { width: 910, height: 650 });
  assert.equal(r5.abort, true);
  assert.equal(r5.reason, 'major_resize');

  // R-6: arenaSizeBucket change (850x600 [800x600] -> 850x480 [800x400], dh=120) -> arena_mixed
  const r6 = Core.classifyResize({ width: 850, height: 600 }, { width: 850, height: 600 }, { width: 850, height: 480 });
  assert.equal(r6.abort, false);
  assert.equal(r6.mixed, true);
  assert.equal(r6.arenaMixed, true);
  assert.equal(r6.reason, 'arena_mixed');

  // R-7: repeated height-only cumulative 800x600 -> 800x760 (cumDh=160) -> arena_mixed
  const r7 = Core.classifyResize({ width: 800, height: 600 }, { width: 800, height: 710 }, { width: 800, height: 760 });
  assert.equal(r7.abort, false);
  assert.equal(r7.mixed, true);
  assert.equal(r7.arenaMixed, true);
}

// Mode descriptions and config immutability (Plan A + desktop #modeDesc sync)
{
  const expectedDescriptions = {
    classic: '30 static targets (60 px). No time limit per target. Balanced test of mouse accuracy and target speed.',
    precision: '30 small static targets (30 px). No time limit per target. Focuses on fine cursor control.',
    speed: '30 targets (60 px), 1 second per target. When time runs out, the next target appears.',
    moving: '20 moving targets (50 px), 3 seconds per target. When time runs out, the next target appears.'
  };
  const expectedVersions = {
    classic: 'm2_60_30_inf_300',
    precision: 'm2_30_30_inf_450',
    speed: 'm2_60_30_1000_250',
    moving: 'm2_50_20_3000_400_120_320'
  };
  for (const key of Core.MODE_KEYS) {
    const mode = Core.getMode(key);
    assert.equal(mode.description, expectedDescriptions[key], key + ' description');
    assert.ok(mode.description.includes(String(mode.n)), key + ' description includes n');
    if (mode.timeoutMs > 0) {
      const secs = mode.timeoutMs / 1000;
      const expectedTime = secs + ' second' + (secs === 1 ? '' : 's') + ' per target';
      assert.ok(mode.description.includes(expectedTime), key + ' description includes timeout');
    } else {
      assert.ok(mode.description.includes('No time limit per target'), key + ' description includes no time limit');
    }
    assert.equal(mode.modeConfigVersion, expectedVersions[key], key + ' modeConfigVersion preserved');
  }
  assert.equal(Core.SCORING_VERSION, 'v2', 'SCORING_VERSION unchanged');
}

console.log('aim-trainer unit tests passed');
