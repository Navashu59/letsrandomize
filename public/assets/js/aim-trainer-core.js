/**
 * LetsRandomize Aim Trainer — pure scoring, physics, spawn, and storage logic.
 * UMD: window.AimTrainerCore in the browser, module.exports in Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AimTrainerCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SCORING_VERSION = 'v2';
  var T_FLOOR = 150;
  var STORAGE_KEY = 'aimTrainer_v2';
  var LEGACY_KEY = 'aimHistory';
  var SCHEMA_VERSION = 2;
  var RECENT_LIMIT = 10;
  var ARENA_BUCKET_STEP = 200;

  var MODES = {
    classic: {
      key: 'classic',
      displayName: 'Classic',
      n: 30,
      diameter: 60,
      moving: false,
      timeoutMs: 0,
      par: 300,
      modeConfigVersion: 'm2_60_30_inf_300',
      description: '30 static targets (60 px). Balanced test of mouse accuracy and target speed.'
    },
    precision: {
      key: 'precision',
      displayName: 'Precision',
      n: 30,
      diameter: 30,
      moving: false,
      timeoutMs: 0,
      par: 450,
      modeConfigVersion: 'm2_30_30_inf_450',
      description: '30 small static targets (30 px). Focuses on fine cursor control.'
    },
    speed: {
      key: 'speed',
      displayName: 'Speed',
      n: 30,
      diameter: 60,
      moving: false,
      timeoutMs: 1000,
      par: 250,
      modeConfigVersion: 'm2_60_30_1000_250',
      description: '30 targets (60 px), 1.0 s timeout each. Rewards fast, clean target switching.'
    },
    moving: {
      key: 'moving',
      displayName: 'Moving Targets',
      n: 20,
      diameter: 50,
      moving: true,
      timeoutMs: 3000,
      par: 400,
      speedMin: 120,
      speedMax: 320,
      modeConfigVersion: 'm2_50_20_3000_400_120_320',
      description: '20 moving targets (50 px), 3.0 s timeout each. Click-based moving target practice (not continuous FPS crosshair tracking).'
    }
  };

  var MODE_KEYS = ['classic', 'precision', 'speed', 'moving'];

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function isFiniteNumber(value) {
    return typeof value === 'number' && isFinite(value);
  }

  function getMode(key) {
    if (key === 'tracking' || key === 'moving_targets') return MODES.moving;
    return MODES[key] || MODES.classic;
  }

  function curveK(par) {
    return 1.5 * par;
  }

  function speedFactor(effectiveAtt, par) {
    if (!isFiniteNumber(effectiveAtt)) return 0;
    if (effectiveAtt <= T_FLOOR) return 1;
    var k = curveK(par);
    var x = (effectiveAtt - T_FLOOR) / k;
    return 1 / (1 + x * x);
  }

  function isValidCompletedRound(round) {
    if (!round || round.completed !== true) return false;
    var mode = getMode(round.mode);
    var n = round.N != null ? round.N : mode.n;
    if (!(n > 0)) return false;
    var h = round.H | 0;
    var t = round.T | 0;
    if (h + t !== n) return false;
    var times = round.hitTimes || [];
    if (times.length !== h) return false;
    var limit = mode.timeoutMs;
    for (var i = 0; i < times.length; i++) {
      var ht = times[i];
      if (!isFiniteNumber(ht) || ht < 0) return false;
      if (limit > 0 && ht > limit) return false;
    }
    return true;
  }

  function scoreRound(input) {
    var mode = getMode(input && input.mode);
    var n = input && input.N != null ? input.N : mode.n;
    var h = input && input.H != null ? input.H : 0;
    var m = input && input.M != null ? input.M : 0;
    var t = input && input.T != null ? input.T : 0;
    var hitTimes = (input && input.hitTimes) || [];
    var completed = !!(input && input.completed);
    var par = mode.par;
    var timeoutMs = mode.timeoutMs;
    var denom = h + m + t;
    var accuracy = denom > 0 ? h / denom : 0;
    var completion = n > 0 ? h / n : 0;
    var invalid = {
      valid: false,
      scoringVersion: SCORING_VERSION,
      mode: mode.key,
      N: n,
      H: h,
      M: m,
      T: t,
      accuracy: 0,
      completion: 0,
      effectiveAtt: null,
      speedFactor: 0,
      score: 0,
      attPbEligible: false,
      par: par,
      k: curveK(par)
    };

    if (!completed || !(n > 0) || h + t !== n) return invalid;
    if (hitTimes.length !== h) return invalid;
    var sum = 0;
    for (var i = 0; i < hitTimes.length; i++) {
      var ht = hitTimes[i];
      if (!isFiniteNumber(ht) || ht < 0) return invalid;
      if (timeoutMs > 0 && ht > timeoutMs) return invalid;
      sum += ht;
    }

    if (h === 0) {
      return {
        valid: true,
        scoringVersion: SCORING_VERSION,
        mode: mode.key,
        N: n,
        H: 0,
        M: m,
        T: t,
        accuracy: 0,
        completion: 0,
        effectiveAtt: null,
        speedFactor: 0,
        score: 0,
        attPbEligible: false,
        par: par,
        k: curveK(par)
      };
    }

    var effectiveAtt = (sum + t * timeoutMs) / n;
    var sf = speedFactor(effectiveAtt, par);
    var raw = 1000 * accuracy * completion * sf;
    var score = clamp(Math.round(raw), 0, 1000);
    var result = {
      valid: true,
      scoringVersion: SCORING_VERSION,
      mode: mode.key,
      N: n,
      H: h,
      M: m,
      T: t,
      accuracy: accuracy,
      completion: completion,
      effectiveAtt: effectiveAtt,
      speedFactor: sf,
      score: score,
      par: par,
      k: curveK(par)
    };
    result.attPbEligible = isAttPbEligible({
      completed: true,
      N: n,
      H: h,
      accuracy: accuracy
    });
    return result;
  }

  function isAttPbEligible(round) {
    return !!(
      round &&
      round.completed === true &&
      round.N > 0 &&
      round.H === round.N &&
      isFiniteNumber(round.accuracy) &&
      round.accuracy >= 0.85
    );
  }

  function getArenaTier(score) {
    var s = clamp(Math.round(Number(score) || 0), 0, 1000);
    if (s >= 850) {
      return { id: 5, name: 'Master / Elite', range: '850–1,000', label: 'Tier 5 — Master / Elite' };
    }
    if (s >= 700) {
      return { id: 4, name: 'Advanced', range: '700–849', label: 'Tier 4 — Advanced' };
    }
    if (s >= 500) {
      return { id: 3, name: 'Proficient', range: '500–699', label: 'Tier 3 — Proficient' };
    }
    if (s >= 300) {
      return { id: 2, name: 'Developing', range: '300–499', label: 'Tier 2 — Developing' };
    }
    return { id: 1, name: 'Training', range: '0–299', label: 'Tier 1 — Training' };
  }

  function getAimScoreBucket(score) {
    var s = clamp(Math.round(Number(score) || 0), 0, 1000);
    if (s <= 299) return '0-299';
    if (s <= 499) return '300-499';
    if (s <= 699) return '500-699';
    if (s <= 849) return '700-849';
    return '850-1000';
  }

  function hitTest(px, py, target) {
    if (!target || !isFiniteNumber(px) || !isFiniteNumber(py)) return false;
    if (!isFiniteNumber(target.x) || !isFiniteNumber(target.y) || !isFiniteNumber(target.radius)) return false;
    return Math.hypot(px - target.x, py - target.y) <= target.radius;
  }

  function defaultRng() {
    return Math.random();
  }

  function minSpawnGap(arenaWidth) {
    return Math.min(140, Math.max(60, arenaWidth * 0.25));
  }

  function pickSpawn(options) {
    var arenaWidth = options.arenaWidth;
    var arenaHeight = options.arenaHeight;
    var radius = options.radius;
    var prev = options.prev || { x: arenaWidth / 2, y: arenaHeight / 2 };
    var click = options.click || null;
    var rng = options.rng || defaultRng;
    var pad = radius + 12;
    var minX = pad;
    var maxX = arenaWidth - pad;
    var minY = pad;
    var maxY = arenaHeight - pad;
    if (maxX <= minX) {
      minX = radius + 4;
      maxX = Math.max(minX, arenaWidth - radius - 4);
    }
    if (maxY <= minY) {
      minY = radius + 4;
      maxY = Math.max(minY, arenaHeight - radius - 4);
    }
    var gap = minSpawnGap(arenaWidth);
    var clickGap = radius * 1.5;
    var best = null;
    var bestScore = -1;
    var attempts = 80;
    for (var i = 0; i < attempts; i++) {
      var x = minX + rng() * Math.max(0, maxX - minX);
      var y = minY + rng() * Math.max(0, maxY - minY);
      var dPrev = Math.hypot(x - prev.x, y - prev.y);
      var dClick = click ? Math.hypot(x - click.x, y - click.y) : Infinity;
      var ok = dPrev >= gap && dClick >= clickGap;
      var score = dPrev + (click ? dClick : 0);
      if (score > bestScore) {
        bestScore = score;
        best = { x: x, y: y };
      }
      if (ok) return { x: x, y: y };
    }
    if (best) return best;
    return {
      x: clamp(arenaWidth / 2 + radius * 3, minX, maxX),
      y: clamp(arenaHeight / 2, minY, maxY)
    };
  }

  function movingSpeedScale(arenaWidth) {
    return clamp(arenaWidth / 800, 0.45, 1.0);
  }

  function generateMovingVelocity(options) {
    var arenaWidth = options.arenaWidth;
    var rng = options.rng || defaultRng;
    var mode = getMode('moving');
    var scale = movingSpeedScale(arenaWidth);
    var speed = (mode.speedMin + rng() * (mode.speedMax - mode.speedMin)) * scale;
    var quadrant = Math.floor(rng() * 4) % 4;
    var angleDeg = 20 + rng() * 50;
    var angle = (angleDeg * Math.PI) / 180;
    var sx = quadrant === 0 || quadrant === 3 ? 1 : -1;
    var sy = quadrant === 0 || quadrant === 1 ? 1 : -1;
    var vx = sx * Math.cos(angle) * speed;
    var vy = sy * Math.sin(angle) * speed;
    var minComp = 40 * scale;
    if (Math.abs(vx) < minComp) vx = sx * minComp;
    if (Math.abs(vy) < minComp) vy = sy * minComp;
    return { vx: vx, vy: vy, speed: Math.hypot(vx, vy), scale: scale };
  }

  function stepMovingTarget(target, dt, arenaWidth, arenaHeight) {
    var clampedDt = Math.min(Math.max(dt, 0), 0.05);
    var radius = target.radius;
    var minX = radius + 4;
    var maxX = arenaWidth - radius - 4;
    var minY = radius + 4;
    var maxY = arenaHeight - radius - 4;
    if (maxX < minX) {
      minX = radius;
      maxX = Math.max(radius, arenaWidth - radius);
    }
    if (maxY < minY) {
      minY = radius;
      maxY = Math.max(radius, arenaHeight - radius);
    }
    var x = target.x + target.vx * clampedDt;
    var y = target.y + target.vy * clampedDt;
    var vx = target.vx;
    var vy = target.vy;
    if (x < minX) {
      x = minX + (minX - x);
      vx = Math.abs(vx);
    } else if (x > maxX) {
      x = maxX - (x - maxX);
      vx = -Math.abs(vx);
    }
    if (y < minY) {
      y = minY + (minY - y);
      vy = Math.abs(vy);
    } else if (y > maxY) {
      y = maxY - (y - maxY);
      vy = -Math.abs(vy);
    }
    x = clamp(x, minX, maxX);
    y = clamp(y, minY, maxY);
    return { x: x, y: y, vx: vx, vy: vy, radius: radius };
  }

  function getArenaSizeBucket(width, height) {
    var w = Math.round(Number(width) / ARENA_BUCKET_STEP) * ARENA_BUCKET_STEP;
    var h = Math.round(Number(height) / ARENA_BUCKET_STEP) * ARENA_BUCKET_STEP;
    if (w < ARENA_BUCKET_STEP) w = ARENA_BUCKET_STEP;
    if (h < ARENA_BUCKET_STEP) h = ARENA_BUCKET_STEP;
    return w + 'x' + h;
  }

  function classifyResize(prev, next) {
    if (!prev || !next) return { abort: false, reason: 'unknown' };
    var dw = Math.abs((next.width || 0) - (prev.width || 0));
    var dh = Math.abs((next.height || 0) - (prev.height || 0));
    var prevAspect = prev.height ? prev.width / prev.height : 0;
    var nextAspect = next.height ? next.width / next.height : 0;
    var aspectDelta = Math.abs(nextAspect - prevAspect);
    if (dw <= 40 && dh <= 120 && aspectDelta <= 0.5) {
      return { abort: false, reason: 'chrome_jitter', dw: dw, dh: dh, aspectDelta: aspectDelta };
    }
    if (dw > 80 || dh > 180 || aspectDelta > 0.5) {
      return { abort: true, reason: 'major_resize', dw: dw, dh: dh, aspectDelta: aspectDelta };
    }
    return { abort: true, reason: 'resize', dw: dw, dh: dh, aspectDelta: aspectDelta };
  }

  function makeBucketKey(parts) {
    return [
      parts.scoringVersion || SCORING_VERSION,
      parts.modeConfigVersion,
      parts.mode,
      parts.inputClass,
      parts.arenaContext,
      parts.arenaSizeBucket
    ].join(':');
  }

  function defaultStore() {
    return {
      schemaVersion: SCHEMA_VERSION,
      prefs: { soundEnabled: false, lastMode: 'classic' },
      bestScore: {},
      bestEffectiveAtt: {},
      recentRuns: {}
    };
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function sanitizeStore(raw) {
    var store = defaultStore();
    if (!isPlainObject(raw) || raw.schemaVersion !== SCHEMA_VERSION) return store;
    if (isPlainObject(raw.prefs)) {
      store.prefs.soundEnabled = raw.prefs.soundEnabled === true;
      if (MODE_KEYS.indexOf(raw.prefs.lastMode) !== -1) store.prefs.lastMode = raw.prefs.lastMode;
    }
    if (isPlainObject(raw.bestScore)) store.bestScore = raw.bestScore;
    if (isPlainObject(raw.bestEffectiveAtt)) store.bestEffectiveAtt = raw.bestEffectiveAtt;
    if (isPlainObject(raw.recentRuns)) store.recentRuns = raw.recentRuns;
    return store;
  }

  function readStorage(storage, key) {
    if (!storage || typeof storage.getItem !== 'function') {
      return { ok: false, value: null, error: 'unavailable' };
    }
    try {
      return { ok: true, value: storage.getItem(key), error: null };
    } catch (err) {
      return { ok: false, value: null, error: err && err.name ? err.name : 'SecurityError' };
    }
  }

  function writeStorage(storage, key, value) {
    if (!storage || typeof storage.setItem !== 'function') {
      return { ok: false, error: 'unavailable' };
    }
    try {
      storage.setItem(key, value);
      return { ok: true, error: null };
    } catch (err) {
      return { ok: false, error: err && err.name ? err.name : 'QuotaExceededError', raw: err };
    }
  }

  function loadStore(storage) {
    var read = readStorage(storage, STORAGE_KEY);
    if (!read.ok) {
      return { store: defaultStore(), persistent: false, recovered: true, reason: read.error };
    }
    if (read.value == null || read.value === '') {
      return { store: defaultStore(), persistent: true, recovered: false, reason: null };
    }
    try {
      var parsed = JSON.parse(read.value);
      var store = sanitizeStore(parsed);
      var recovered = !isPlainObject(parsed) || parsed.schemaVersion !== SCHEMA_VERSION;
      return { store: store, persistent: true, recovered: recovered, reason: recovered ? 'corrupt' : null };
    } catch (err) {
      return { store: defaultStore(), persistent: true, recovered: true, reason: 'corrupt' };
    }
  }

  function pruneRecentRuns(store) {
    var next = clone(store);
    var keys = Object.keys(next.recentRuns || {});
    for (var i = 0; i < keys.length; i++) {
      var list = next.recentRuns[keys[i]];
      if (Array.isArray(list) && list.length > 3) next.recentRuns[keys[i]] = list.slice(0, 3);
    }
    return next;
  }

  function saveStore(storage, store) {
    var payload = JSON.stringify(store);
    var written = writeStorage(storage, STORAGE_KEY, payload);
    if (written.ok) return { ok: true, persistent: true, pruned: false };
    if (written.error === 'QuotaExceededError' || written.error === 'NS_ERROR_DOM_QUOTA_REACHED') {
      var pruned = pruneRecentRuns(store);
      var retry = writeStorage(storage, STORAGE_KEY, JSON.stringify(pruned));
      if (retry.ok) return { ok: true, persistent: true, pruned: true, store: pruned };
    }
    return { ok: false, persistent: false, pruned: false, error: written.error };
  }

  function readLegacyHistory(storage) {
    var read = readStorage(storage, LEGACY_KEY);
    if (!read.ok || read.value == null || read.value === '') return [];
    try {
      var parsed = JSON.parse(read.value);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(function (item) {
        return item && typeof item === 'object';
      }).map(function (item) {
        var mode = item.mode === 'tracking' ? 'tracking' : item.mode;
        return {
          mode: mode,
          displayName: mode === 'tracking' ? 'Moving Targets (v1)' : (getMode(mode).displayName || String(mode || 'Unknown')),
          score: item.score,
          acc: item.acc,
          avg: item.avg,
          ts: item.ts
        };
      });
    } catch (err) {
      return [];
    }
  }

  function isPbEligibleContext(run) {
    if (!run) return false;
    if (run.inputClass === 'mixed') return false;
    if (run.arenaMixed) return false;
    if (run.inputClass !== 'mouse' && run.inputClass !== 'touch' && run.inputClass !== 'pen') return false;
    if (run.arenaContext !== 'standard' && run.arenaContext !== 'focus') return false;
    return true;
  }

  function recordCompletedRun(store, run) {
    var next = sanitizeStore(store);
    var scored = scoreRound(run);
    var outcome = {
      store: next,
      scored: scored,
      saved: false,
      pbEligible: false,
      newBestScore: false,
      newBestAtt: false,
      prevBestScore: null,
      prevBestAtt: null,
      bucketKey: null
    };
    if (!scored.valid) return outcome;

    var mode = getMode(run.mode);
    var bucketKey = makeBucketKey({
      scoringVersion: SCORING_VERSION,
      modeConfigVersion: mode.modeConfigVersion,
      mode: mode.key,
      inputClass: run.inputClass,
      arenaContext: run.arenaContext,
      arenaSizeBucket: run.arenaSizeBucket
    });
    outcome.bucketKey = bucketKey;
    outcome.pbEligible = isPbEligibleContext(run);

    var entry = {
      score: scored.score,
      accuracy: scored.accuracy,
      effectiveAtt: scored.effectiveAtt,
      hits: scored.H,
      misses: scored.M,
      timeouts: scored.T,
      ts: run.ts || new Date().toISOString()
    };

    if (!next.recentRuns[bucketKey]) next.recentRuns[bucketKey] = [];
    next.recentRuns[bucketKey].unshift(entry);
    if (next.recentRuns[bucketKey].length > RECENT_LIMIT) {
      next.recentRuns[bucketKey] = next.recentRuns[bucketKey].slice(0, RECENT_LIMIT);
    }

    if (outcome.pbEligible) {
      var prevScore = next.bestScore[bucketKey] || null;
      var prevAtt = next.bestEffectiveAtt[bucketKey] || null;
      outcome.prevBestScore = prevScore ? clone(prevScore) : null;
      outcome.prevBestAtt = prevAtt ? clone(prevAtt) : null;

      var betterScore = !prevScore ||
        scored.score > prevScore.score ||
        (scored.score === prevScore.score && scored.effectiveAtt != null &&
          (prevScore.effectiveAtt == null || scored.effectiveAtt < prevScore.effectiveAtt));
      if (betterScore) {
        next.bestScore[bucketKey] = {
          score: scored.score,
          accuracy: scored.accuracy,
          effectiveAtt: scored.effectiveAtt,
          hits: scored.H,
          misses: scored.M,
          timeouts: scored.T,
          ts: entry.ts
        };
        outcome.newBestScore = true;
      }

      if (scored.attPbEligible && scored.effectiveAtt != null) {
        var betterAtt = !prevAtt || scored.effectiveAtt < prevAtt.effectiveAtt;
        if (betterAtt) {
          next.bestEffectiveAtt[bucketKey] = {
            effectiveAtt: scored.effectiveAtt,
            score: scored.score,
            accuracy: scored.accuracy,
            ts: entry.ts
          };
          outcome.newBestAtt = true;
        }
      }
    }

    outcome.store = next;
    outcome.saved = true;
    return outcome;
  }

  function legacyHistoryUntouched(before, after) {
    return before === after;
  }

  return {
    SCORING_VERSION: SCORING_VERSION,
    T_FLOOR: T_FLOOR,
    STORAGE_KEY: STORAGE_KEY,
    LEGACY_KEY: LEGACY_KEY,
    SCHEMA_VERSION: SCHEMA_VERSION,
    MODES: MODES,
    MODE_KEYS: MODE_KEYS,
    getMode: getMode,
    curveK: curveK,
    speedFactor: speedFactor,
    isValidCompletedRound: isValidCompletedRound,
    scoreRound: scoreRound,
    isAttPbEligible: isAttPbEligible,
    getArenaTier: getArenaTier,
    getAimScoreBucket: getAimScoreBucket,
    hitTest: hitTest,
    minSpawnGap: minSpawnGap,
    pickSpawn: pickSpawn,
    movingSpeedScale: movingSpeedScale,
    generateMovingVelocity: generateMovingVelocity,
    stepMovingTarget: stepMovingTarget,
    getArenaSizeBucket: getArenaSizeBucket,
    classifyResize: classifyResize,
    makeBucketKey: makeBucketKey,
    defaultStore: defaultStore,
    loadStore: loadStore,
    saveStore: saveStore,
    readLegacyHistory: readLegacyHistory,
    recordCompletedRun: recordCompletedRun,
    isPbEligibleContext: isPbEligibleContext,
    clamp: clamp
  };
});
