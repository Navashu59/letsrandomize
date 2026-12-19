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

console.log('aim-trainer unit tests passed');
