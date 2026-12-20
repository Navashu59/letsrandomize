/**
 * LetsRandomize Aim Trainer — DOM, input, Focus Mode, audio, share, analytics.
 */
(function () {
  'use strict';

  var Core = window.AimTrainerCore;
  if (!Core) return;

  var workspace = document.getElementById('aim-workspace');
  var arena = document.getElementById('arena');
  var feedbackLayer = document.getElementById('aim-feedback');
  var resultsEl = document.getElementById('results');
  var bannerEl = document.getElementById('aim-banner');
  var modeDescEl = document.getElementById('modeDesc');
  var precisionNote = document.getElementById('precision-note');
  if (!workspace || !arena) return;

  var storage = null;
  try { storage = window.localStorage; } catch (e) { storage = null; }

  var loaded = Core.loadStore(storage);
  var store = loaded.store;
  var persistent = loaded.persistent;
  var memoryOnlyNotice = !persistent;

  var currentMode = store.prefs.lastMode || 'classic';
  var soundEnabled = store.prefs.soundEnabled === true;
  var focusMode = false;
  var focusFallback = false;
  var roundSeq = 0;
  var targetSeq = 0;
  var round = null;
  var activePointerId = null;
  var pageAbort = new AbortController();
  var audioCtx = null;
  var lastArenaSize = { width: arena.clientWidth, height: arena.clientHeight };
  var resizeTimer = null;
  var lastResult = null;
  var reducedMotion = false;
  try {
    reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (e) {}

  var isStarting = false;

  function finiteNum(n) {
    var v = Number(n);
    return Number.isFinite(v) ? v : null;
  }

  function $(id) { return document.getElementById(id); }

  function persist() {
    store.prefs.soundEnabled = soundEnabled;
    store.prefs.lastMode = currentMode;
    var saved = Core.saveStore(storage, store);
    if (saved.store) store = saved.store;
    persistent = saved.persistent;
    if (!saved.ok) memoryOnlyNotice = true;
  }

  function setBanner(text) {
    if (!bannerEl) return;
    if (!text) {
      bannerEl.hidden = true;
      bannerEl.textContent = '';
      return;
    }
    bannerEl.hidden = false;
    bannerEl.textContent = text;
  }

  function inputLabel(value) {
    if (value === 'touch') return 'Touch';
    if (value === 'pen') return 'Pen';
    if (value === 'mixed') return 'Mixed input';
    return 'Mouse';
  }

  function arenaLabel(value) {
    return value === 'focus' ? 'Focus Mode' : 'Standard Arena';
  }

  function updateModeUi() {
    var mode = Core.getMode(currentMode);
    document.querySelectorAll('.aim-mode-btn').forEach(function (btn) {
      var on = btn.getAttribute('data-mode') === currentMode;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (modeDescEl) modeDescEl.textContent = mode.displayName + ': ' + mode.description;
    if (precisionNote) precisionNote.hidden = currentMode !== 'precision';
    var focusModeLabel = $('focus-mode-label');
    if (focusModeLabel) focusModeLabel.textContent = mode.displayName;
    var existingCaption = arena.querySelector('.aim-start-caption');
    if (existingCaption) setStartCaption(existingCaption);
    updateHud();
  }

  function liveAccuracy() {
    if (!round) return null;
    var denom = round.H + round.M + round.T;
    return denom > 0 ? round.H / denom : null;
  }

  function liveAtt() {
    if (!round || !round.hitTimes.length) return null;
    var sum = round.hitTimes.reduce(function (a, b) { return a + b; }, 0);
    return sum / round.hitTimes.length;
  }

  function updateHud() {
    var mode = Core.getMode(currentMode);
    var done = round ? round.H + round.T : 0;
    var progress = done + '/' + mode.n;
    var hits = round ? String(round.H) : '0';
    var misses = round ? String(round.M + round.T) : '0';
    var acc = liveAccuracy();
    var att = liveAtt();
    setText('liveProgress', progress);
    setText('liveHits', hits);
    setText('liveMisses', misses);
    setText('liveAccuracy', acc == null ? '—' : Math.round(acc * 100) + '%');
    setText('liveAvgTime', att == null ? '—' : Math.round(att) + ' ms');
    setText('focus-progress', progress);
    setText('focus-hits', hits);
    setText('focus-acc', acc == null ? '—' : Math.round(acc * 100) + '%');
  }

  function setText(id, value) {
    var el = $(id);
    if (el) el.textContent = value;
  }

  function clearArenaPlayfield() {
    arena.querySelectorAll('.aim-target, .aim-start-target, .aim-start-caption').forEach(function (node) {
      node.remove();
    });
    if (feedbackLayer) {
      while (feedbackLayer.firstChild) {
        feedbackLayer.firstChild.remove();
      }
    }
  }

  function setStartCaption(captionEl) {
    var primary, secondary;
    if (currentMode === 'precision') {
      primary = '30 small targets per round · No time limit';
      secondary = 'Start target is not scored · Esc or Stop anytime';
    } else if (currentMode === 'speed') {
      primary = '30 targets per round · 1 second per target';
      secondary = 'When time runs out, the next target appears · Start not scored';
    } else if (currentMode === 'moving') {
      primary = '20 targets per round · 3 seconds per target';
      secondary = 'When time runs out, the next target appears · Start not scored';
    } else {
      primary = '30 targets per round · No time limit';
      secondary = 'Start target is not scored · Esc or Stop anytime';
    }
    while (captionEl.firstChild) captionEl.removeChild(captionEl.firstChild);
    captionEl.appendChild(document.createTextNode(primary));
    captionEl.appendChild(document.createElement('br'));
    captionEl.appendChild(document.createTextNode(secondary));
  }

  function showStartTarget() {
    clearArenaPlayfield();
    var start = document.createElement('div');
    start.className = 'aim-start-target';
    start.id = 'aim-start-target';
    start.textContent = 'START';
    start.setAttribute('aria-hidden', 'true');
    var caption = document.createElement('div');
    caption.className = 'aim-start-caption';
    setStartCaption(caption);
    arena.appendChild(start);
    arena.appendChild(caption);
    if (feedbackLayer && feedbackLayer.parentNode !== arena) arena.appendChild(feedbackLayer);
  }

  function abortRound(reason, banner) {
    if (!round || round.state !== 'running') {
      if (banner) setBanner(banner);
      return;
    }
    round.state = 'aborted';
    if (round.abort) round.abort.abort();
    if (round.target) settleTarget(round.id, round.target.id, 'aborted', performance.now());
    round = null;
    activePointerId = null;
    showStartTarget();
    updateHud();
    setBanner(banner || 'Round ended because the window focus, size, or view changed. Click Start to begin a clean run.');
  }

  function stopRound() {
    if (!round || round.state !== 'running') return;
    abortRound('stop', 'Round stopped early — incomplete runs are not scored or saved to your Personal Best.');
  }

  function restartRound() {
    if (round && round.state === 'running') {
      abortRound('restart', '');
    }
    setBanner('');
    if (resultsEl) resultsEl.hidden = true;
    showStartTarget();
    updateHud();
  }

  function unlockAudio() {
    if (!soundEnabled) return;
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) {}
  }

  function playTone(kind) {
    if (!soundEnabled) return;
    try {
      unlockAudio();
      if (!audioCtx) return;
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      if (kind === 'hit') {
        osc.type = 'sine';
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.08, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.06);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.07);
      } else {
        osc.type = 'triangle';
        osc.frequency.value = 200;
        gain.gain.setValueAtTime(0.07, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.09);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.1);
      }
    } catch (e) {}
  }

  function showFeedback(kind, x, y, extra) {
    if (!feedbackLayer) return;
    var cue = document.createElement('div');
    cue.className = kind === 'hit' ? 'aim-hit-cue' : kind === 'timeout' ? 'aim-timeout-cue' : 'aim-miss-cue';
    cue.style.left = x + 'px';
    cue.style.top = y + 'px';
    cue.textContent = extra || '';
    var ring = document.createElement('div');
    ring.className = kind === 'hit' ? 'aim-hit-ring' : 'aim-miss-ring';
    ring.style.left = x + 'px';
    ring.style.top = y + 'px';
    feedbackLayer.appendChild(ring);
    feedbackLayer.appendChild(cue);
    var ttl = reducedMotion ? 180 : 320;
    setTimeout(function () {
      cue.remove();
      ring.remove();
    }, ttl);
  }

  function placeTargetDom(target) {
    var el = document.createElement('div');
    el.className = 'aim-target';
    el.dataset.targetId = String(target.id);
    var d = target.radius * 2;
    el.style.width = d + 'px';
    el.style.height = d + 'px';
    el.style.left = (target.x - target.radius) + 'px';
    el.style.top = (target.y - target.radius) + 'px';
    arena.appendChild(el);
    target.el = el;
  }

  function syncTargetDom(target) {
    if (!target || !target.el) return;
    target.el.style.left = (target.x - target.radius) + 'px';
    target.el.style.top = (target.y - target.radius) + 'px';
  }

  function spawnTarget(clickPoint) {
    if (!round || round.state !== 'running') return;
    var mode = Core.getMode(round.mode);
    var spawned = round.H + round.T;
    if (spawned >= mode.n) return;
    targetSeq += 1;
    var radius = mode.diameter / 2;
    var prev = round.lastTargetCenter || { x: arena.clientWidth / 2, y: arena.clientHeight / 2 };
    var pos = Core.pickSpawn({
      arenaWidth: arena.clientWidth,
      arenaHeight: arena.clientHeight,
      radius: radius,
      prev: prev,
      click: clickPoint
    });
    var target = {
      id: targetSeq,
      state: 'spawning',
      x: pos.x,
      y: pos.y,
      radius: radius,
      vx: 0,
      vy: 0,
      activeAt: 0,
      abort: new AbortController(),
      raf: 0,
      timeoutId: 0,
      el: null
    };
    if (mode.moving) {
      var vel = Core.generateMovingVelocity({ arenaWidth: arena.clientWidth });
      target.vx = vel.vx;
      target.vy = vel.vy;
    }
    round.target = target;
    round.lastTargetCenter = { x: pos.x, y: pos.y };
    placeTargetDom(target);
    var roundId = round.id;
    var targetId = target.id;
    target.raf = requestAnimationFrame(function () {
      if (!round || round.id !== roundId || !round.target || round.target.id !== targetId) return;
      if (round.target.state !== 'spawning') return;
      round.target.state = 'active';
      round.target.activeAt = performance.now();
      if (mode.timeoutMs > 0) {
        round.target.timeoutId = setTimeout(function () {
          settleTarget(roundId, targetId, 'timed_out', performance.now());
        }, mode.timeoutMs);
      }
      if (mode.moving) loopMoving(roundId, targetId, performance.now());
    });
  }

  function loopMoving(roundId, targetId, lastTs) {
    if (!round || round.id !== roundId || !round.target || round.target.id !== targetId) return;
    if (round.target.state !== 'active') return;
    var now = performance.now();
    var dt = (now - lastTs) / 1000;
    var stepped = Core.stepMovingTarget(round.target, dt, arena.clientWidth, arena.clientHeight);
    round.target.x = stepped.x;
    round.target.y = stepped.y;
    round.target.vx = stepped.vx;
    round.target.vy = stepped.vy;
    syncTargetDom(round.target);
    round.target.raf = requestAnimationFrame(function () {
      loopMoving(roundId, targetId, now);
    });
  }

  function settleTarget(roundId, targetId, reason, now) {
    if (!round || round.id !== roundId || !round.target || round.target.id !== targetId) return false;
    var target = round.target;
    if (target.state !== 'active' && !(reason === 'aborted' && (target.state === 'spawning' || target.state === 'active'))) {
      return false;
    }
    var mode = Core.getMode(round.mode);
    if (reason === 'hit' && mode.timeoutMs && target.activeAt && now - target.activeAt > mode.timeoutMs) {
      reason = 'timed_out';
    }
    target.state = reason === 'hit' ? 'hit' : reason === 'timed_out' ? 'timed_out' : 'aborted';
    if (target.timeoutId) clearTimeout(target.timeoutId);
    if (target.raf) cancelAnimationFrame(target.raf);
    if (target.abort) target.abort.abort();
    if (target.el) target.el.remove();
    var clickPoint = { x: target.x, y: target.y };
    round.target = null;
    if (reason === 'aborted' || !round || round.state !== 'running') return true;
    if (reason === 'hit') {
      var hitTime = Math.max(0, now - target.activeAt);
      round.H += 1;
      round.hitTimes.push(hitTime);
      showFeedback('hit', target.x, target.y, Math.round(hitTime) + 'ms');
      playTone('hit');
    } else if (reason === 'timed_out') {
      round.T += 1;
      showFeedback('timeout', target.x, target.y, 'Timeout');
      playTone('miss');
    }
    updateHud();
    if (round.H + round.T >= mode.n) {
      finishRound();
    } else {
      spawnTarget(clickPoint);
    }
    return true;
  }

  function startRound(pointerType) {
    roundSeq += 1;
    var mode = Core.getMode(currentMode);
    var w = arena.clientWidth;
    var h = arena.clientHeight;
    var size = { width: w, height: h };
    round = {
      id: roundSeq,
      state: 'running',
      mode: mode.key,
      N: mode.n,
      H: 0,
      M: 0,
      T: 0,
      hitTimes: [],
      inputClass: pointerType || 'mouse',
      arenaContext: focusMode ? 'focus' : 'standard',
      arenaSizeBucket: Core.getArenaSizeBucket(w, h),
      startArenaSize: size,
      lastArenaSize: size,
      startWidth: w,
      startHeight: h,
      arenaMixed: false,
      abort: new AbortController(),
      target: null,
      lastTargetCenter: { x: w / 2, y: h / 2 },
      completedEventSent: false
    };
    lastArenaSize = size;
    if (resultsEl) resultsEl.hidden = true;
    setBanner('');
    clearArenaPlayfield();
    updateHud();
    if (window.LRAnalytics && typeof window.LRAnalytics.trackTestStarted === 'function') {
      window.LRAnalytics.trackTestStarted('aim_trainer', {
        play_mode: mode.key,
        input_class: round.inputClass,
        arena_context: round.arenaContext,
        scoring_version: 'v2'
      });
    }
    spawnTarget({ x: w / 2, y: h / 2 });
    isStarting = false;
  }

  function beginStartRound(pointerType) {
    if (isStarting || (round && round.state === 'running')) return;
    isStarting = true;
    var rect = arena.getBoundingClientRect();
    var needsScroll = rect.bottom > window.innerHeight - 2 || rect.top < 0;
    function proceed() {
      try { startRound(pointerType); } finally { isStarting = false; }
    }
    if (!needsScroll) {
      proceed();
      return;
    }
    arena.scrollIntoView({ behavior: 'auto', block: 'nearest' });
    requestAnimationFrame(function () {
      requestAnimationFrame(proceed);
    });
  }

  function finishRound() {
    if (!round || round.state !== 'running') return;
    var finished = round;
    finished.state = 'finished';
    finished.completed = true;
    round = null;
    activePointerId = null;
    var scored = Core.scoreRound({
      mode: finished.mode,
      N: finished.N,
      H: finished.H,
      M: finished.M,
      T: finished.T,
      hitTimes: finished.hitTimes,
      completed: true
    });
    var record;
    if (scored && scored.valid === true) {
      record = Core.recordCompletedRun(store, {
        mode: finished.mode,
        N: finished.N,
        H: finished.H,
        M: finished.M,
        T: finished.T,
        hitTimes: finished.hitTimes,
        completed: true,
        inputClass: finished.inputClass,
        arenaContext: finished.arenaContext,
        arenaSizeBucket: finished.arenaSizeBucket,
        arenaMixed: finished.arenaMixed,
        ts: new Date().toISOString()
      });
      store = record.store;
      persist();
    } else {
      record = { pbEligible: false, bucketKey: null, newBestScore: false, prevBestScore: null, newBestAtt: false, prevBestAtt: null };
    }
    lastResult = {
      finished: finished,
      scored: scored,
      record: record
    };
    renderResults(lastResult);
    showStartTarget();
    updateHud();
    if (scored && scored.valid === true && !finished.completedEventSent && window.LRAnalytics && typeof window.LRAnalytics.trackTestCompleted === 'function') {
      finished.completedEventSent = true;
      window.LRAnalytics.trackTestCompleted('aim_trainer', null, {
        play_mode: finished.mode,
        score_bucket: Core.getAimScoreBucket(scored.score),
        input_class: finished.inputClass,
        arena_context: finished.arenaContext,
        scoring_version: 'v2'
      });
    }
  }

  function formatAtt(value) {
    var v = finiteNum(value);
    return v == null ? '—' : Math.round(v) + ' ms';
  }

  function renderResults(payload) {
    if (!resultsEl) return;
    var scored = payload.scored;
    var finished = payload.finished;
    var record = payload.record;
    var mode = Core.getMode(finished.mode);
    var tier = Core.getArenaTier(scored.score);
    resultsEl.hidden = false;
    var scoreNum = finiteNum(scored.score);
    var accNum = finiteNum(scored.accuracy);
    setText('resScore', scoreNum != null ? String(scoreNum) : '—');
    setText('resAccuracy', accNum != null ? Math.round(accNum * 100) + '%' : '—');
    setText('resAvgTime', formatAtt(scored.effectiveAtt));
    setText('resHits', scored.H + ' / ' + scored.M + ' / ' + scored.T);
    setText('resTier', tier.label);
    setText('resContext', mode.displayName + ' · ' + inputLabel(finished.inputClass) + ' · ' + arenaLabel(finished.arenaContext) + ' · Scoring v2');

    var pb = $('res-pb');
    if (pb) {
      pb.innerHTML = '';
      if (scored.valid === false) {
        var msg = document.createElement('p');
        msg.textContent = 'This round did not meet scoring requirements and was not saved to Personal Best or history.';
        pb.appendChild(msg);
      } else if (!record.pbEligible) {
        var p0 = document.createElement('p');
        p0.textContent = 'This round is shown for review, but mixed input or a mid-round arena change keeps it out of single-context Personal Bests.';
        pb.appendChild(p0);
      } else {
        if (record.newBestScore) {
          var badge = document.createElement('div');
          badge.className = 'aim-pb-badge';
          badge.textContent = 'New Personal Best!';
          pb.appendChild(badge);
          var p1 = document.createElement('p');
          if (record.prevBestScore) {
            var prevScore1 = finiteNum(record.prevBestScore.score);
            var curScore1 = finiteNum(scored.score);
            var delta = (curScore1 != null ? curScore1 : 0) - (prevScore1 != null ? prevScore1 : 0);
            p1.textContent = '+' + delta + ' pts vs. previous best (' + (prevScore1 != null ? prevScore1 : '—') + ')';
          } else {
            p1.textContent = 'Personal Best set for ' + mode.displayName + ' (' + inputLabel(finished.inputClass) + ', ' + arenaLabel(finished.arenaContext) + ').';
          }
          pb.appendChild(p1);
        } else if (record.prevBestScore) {
          var prevScore2 = finiteNum(record.prevBestScore.score);
          var curScore2 = finiteNum(scored.score);
          var behind = (curScore2 != null ? curScore2 : 0) - (prevScore2 != null ? prevScore2 : 0);
          var p2 = document.createElement('p');
          p2.textContent = 'Previous Personal Best: ' + (prevScore2 != null ? prevScore2 : '—') + ' pts (' + behind + ' pts from best)';
          pb.appendChild(p2);
        }
        var best = record.bucketKey ? store.bestScore[record.bucketKey] : null;
        var bestAtt = record.bucketKey ? store.bestEffectiveAtt[record.bucketKey] : null;
        if (best) {
          var bestScore = finiteNum(best.score);
          var bestAcc = finiteNum(best.accuracy);
          var p3 = document.createElement('p');
          p3.textContent = 'Personal Best: ' + (bestScore != null ? bestScore : '—') + ' pts' +
            (bestAcc != null ? ' (' + Math.round(bestAcc * 100) + '% accuracy)' : '');
          pb.appendChild(p3);
        }
        if (record.newBestAtt && record.prevBestAtt) {
          var prevAtt = finiteNum(record.prevBestAtt.effectiveAtt);
          var curAtt = finiteNum(scored.effectiveAtt);
          var attDelta = Math.round((prevAtt != null ? prevAtt : 0) - (curAtt != null ? curAtt : 0));
          var p4 = document.createElement('p');
          p4.textContent = 'Best Avg Target Time! −' + attDelta + ' ms vs. previous best (' + (prevAtt != null ? Math.round(prevAtt) : '—') + ' ms)';
          pb.appendChild(p4);
        }
        var p5 = document.createElement('p');
        p5.textContent = 'Fastest Effective ATT: ' + (bestAtt ? formatAtt(bestAtt.effectiveAtt) : '—');
        pb.appendChild(p5);
      }
    }

    var trend = $('historyChips');
    if (trend) {
      trend.innerHTML = '';
      var list = record.bucketKey && store.recentRuns[record.bucketKey] ? store.recentRuns[record.bucketKey] : [];
      list.forEach(function (item) {
        var chip = document.createElement('span');
        chip.className = 'aim-history-chip';
        var s = finiteNum(item.score);
        var att = finiteNum(item.effectiveAtt);
        chip.textContent = (s != null ? s : '—') + ' · ' + (att != null ? Math.round(att) + ' ms' : '—');
        trend.appendChild(chip);
      });
    }

    renderLegacy();
    var shareStatus = $('share-status');
    if (shareStatus) shareStatus.textContent = '';
    var fallback = $('share-fallback');
    if (fallback) fallback.hidden = true;
  }

  function renderLegacy() {
    var wrap = $('legacy-archive');
    if (!wrap) return;
    var items = Core.readLegacyHistory(storage);
    wrap.innerHTML = '';
    if (!items.length) {
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;
    var details = document.createElement('details');
    var summary = document.createElement('summary');
    summary.textContent = 'Legacy v1 (click-timed) Archive';
    details.appendChild(summary);
    var p = document.createElement('p');
    p.textContent = 'Earlier v1 (click-timed) history is preserved read-only below and kept separate from v2 (pointerdown) Personal Bests.';
    details.appendChild(p);
    var hist = document.createElement('div');
    hist.className = 'aim-history';
    items.slice(0, 20).forEach(function (item) {
      var chip = document.createElement('span');
      chip.className = 'aim-history-chip';
      var acc = finiteNum(item.acc);
      var avg = finiteNum(item.avg);
      chip.textContent = String(item.displayName || '—') + ' · ' +
        (acc != null ? acc + '%' : '—') + ' · ' +
        (avg != null ? avg + ' ms' : '—');
      hist.appendChild(chip);
    });
    details.appendChild(hist);
    wrap.appendChild(details);
  }

  function arenaPoint(e) {
    var rect = arena.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function onPointerDown(e) {
    if (!e.isPrimary) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (activePointerId != null && e.pointerId !== activePointerId) return;
    activePointerId = e.pointerId;
    try { arena.setPointerCapture(e.pointerId); } catch (err) {}
    e.preventDefault();
    unlockAudio();

    var pt = arenaPoint(e);
    if (!round || round.state !== 'running') {
      var startEl = document.getElementById('aim-start-target');
      if (startEl) {
        var sr = startEl.getBoundingClientRect();
        var cx = sr.left + sr.width / 2;
        var cy = sr.top + sr.height / 2;
        if (Math.hypot(e.clientX - cx, e.clientY - cy) <= sr.width / 2 + 8) {
          beginStartRound(e.pointerType || 'mouse');
        }
      }
      return;
    }

    if (e.pointerType && round.inputClass && e.pointerType !== round.inputClass) {
      round.inputClass = 'mixed';
    } else if (e.pointerType && !round.inputClass) {
      round.inputClass = e.pointerType;
    }

    var target = round.target;
    if (!target || target.state !== 'active') return;
    var now = performance.now();
    if (Core.hitTest(pt.x, pt.y, target)) {
      settleTarget(round.id, target.id, 'hit', now);
    } else {
      round.M += 1;
      showFeedback('miss', pt.x, pt.y, '');
      playTone('miss');
      updateHud();
    }
  }

  function clearPointer(e) {
    if (activePointerId != null && e && e.pointerId !== activePointerId) return;
    activePointerId = null;
  }

  function setSoundUi() {
    document.querySelectorAll('[data-sound-toggle]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', soundEnabled ? 'true' : 'false');
      btn.textContent = soundEnabled ? 'Sound: On' : 'Sound: Off';
    });
  }

  function toggleSound() {
    soundEnabled = !soundEnabled;
    persist();
    setSoundUi();
    if (soundEnabled) unlockAudio();
  }

  function syncFocusUi() {
    workspace.classList.toggle('is-focus', focusMode);
    document.body.classList.toggle('aim-focus-active', focusMode);
    document.querySelectorAll('[data-focus-toggle]').forEach(function (btn) {
      btn.textContent = focusMode ? 'Exit Focus' : 'Focus Mode';
      btn.setAttribute('aria-pressed', focusMode ? 'true' : 'false');
    });
    applyVisualViewport();
  }

  function applyVisualViewport() {
    if (!focusMode || !focusFallback) {
      workspace.style.height = '';
      return;
    }
    var vv = window.visualViewport;
    if (vv && vv.height) workspace.style.height = vv.height + 'px';
    else workspace.style.height = '100dvh';
  }

  async function enterFocus() {
    if (round && round.state === 'running') {
      abortRound('focus', 'Round ended because the window focus, size, or view changed. Click Start to begin a clean run.');
    }
    focusMode = true;
    focusFallback = false;
    syncFocusUi();
    try {
      if (workspace.requestFullscreen) {
        await workspace.requestFullscreen();
      } else {
        focusFallback = true;
      }
    } catch (err) {
      focusFallback = true;
    }
    if (!document.fullscreenElement) focusFallback = true;
    syncFocusUi();
    lastArenaSize = { width: arena.clientWidth, height: arena.clientHeight };
  }

  async function exitFocus() {
    if (round && round.state === 'running') {
      abortRound('focus', 'Round ended because the window focus, size, or view changed. Click Start to begin a clean run.');
    }
    focusMode = false;
    focusFallback = false;
    try {
      if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen();
    } catch (e) {}
    syncFocusUi();
    lastArenaSize = { width: arena.clientWidth, height: arena.clientHeight };
  }

  function toggleFocus() {
    if (focusMode) exitFocus();
    else enterFocus();
  }

  function shareText() {
    if (!lastResult) return '';
    var scored = lastResult.scored;
    var finished = lastResult.finished;
    var mode = Core.getMode(finished.mode);
    var avg = scored.effectiveAtt == null ? '—' : Math.round(scored.effectiveAtt);
    return 'Aim Trainer (' + mode.displayName + ', ' + inputLabel(finished.inputClass) + ', ' + arenaLabel(finished.arenaContext) + '): Score ' +
      scored.score + '/1000 | ' + Math.round(scored.accuracy * 100) + '% accuracy | ' + avg + ' ms avg target time | ' +
      scored.H + '/' + scored.N + ' hits. Try it: https://letsrandomize.org/tools/aim-trainer/';
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {}
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      ta.remove();
      return !!ok;
    } catch (e) {
      return false;
    }
  }

  async function onShare() {
    var text = shareText();
    if (!text) return;
    var status = $('share-status');
    var fallback = $('share-fallback');
    var box = $('share-fallback-text');
    if (navigator.share) {
      try {
        await navigator.share({ title: 'My Aim Trainer Score', text: text });
        if (status) status.textContent = 'Share Sheet Opened';
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') {
          if (status) status.textContent = 'Share canceled';
          return;
        }
      }
    }
    var copied = await copyText(text);
    if (copied) {
      if (status) status.textContent = 'Result Copied!';
      return;
    }
    if (status) status.textContent = 'Copy failed — select and copy your result below.';
    if (fallback && box) {
      fallback.hidden = false;
      box.value = text;
      box.focus();
      box.select();
    }
  }

  function onArenaResize() {
    var next = { width: arena.clientWidth, height: arena.clientHeight };
    if (round && round.state === 'running') {
      var change = Core.classifyResize(round.startArenaSize, round.lastArenaSize, next);
      if (change.abort) {
        round.arenaMixed = true;
        abortRound('resize', 'Round ended because the window focus, size, or view changed. Click Start to begin a clean run.');
      } else if ((change.arenaMixed || change.mixed) && round) {
        round.arenaMixed = true;
      }
      if (round) round.lastArenaSize = next;
    } else {
      Core.classifyResize(lastArenaSize, next);
    }
    lastArenaSize = next;
  }

  function bind() {
    var signal = pageAbort.signal;
    arena.addEventListener('pointerdown', onPointerDown, { signal: signal });
    arena.addEventListener('pointerup', clearPointer, { signal: signal });
    arena.addEventListener('pointercancel', clearPointer, { signal: signal });
    arena.addEventListener('lostpointercapture', clearPointer, { signal: signal });
    arena.addEventListener('contextmenu', function (e) { e.preventDefault(); }, { signal: signal });

    document.querySelectorAll('.aim-mode-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var next = btn.getAttribute('data-mode');
        if (round && round.state === 'running') {
          abortRound('mode', 'Round ended because you switched modes. Click Start to begin a clean run.');
        }
        if (resultsEl) resultsEl.hidden = true;
        currentMode = Core.getMode(next).key;
        persist();
        updateModeUi();
        showStartTarget();
      }, { signal: signal });
    });

    document.querySelectorAll('[data-restart]').forEach(function (btn) {
      btn.addEventListener('click', restartRound, { signal: signal });
    });
    document.querySelectorAll('[data-stop]').forEach(function (btn) {
      btn.addEventListener('click', stopRound, { signal: signal });
    });
    document.querySelectorAll('[data-focus-toggle]').forEach(function (btn) {
      btn.addEventListener('click', toggleFocus, { signal: signal });
    });
    document.querySelectorAll('[data-sound-toggle]').forEach(function (btn) {
      btn.addEventListener('click', toggleSound, { signal: signal });
    });
    var tryAgain = $('playAgainBtn');
    if (tryAgain) tryAgain.addEventListener('click', restartRound, { signal: signal });
    var shareBtn = $('shareBtn');
    if (shareBtn) shareBtn.addEventListener('click', onShare, { signal: signal });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden && round && round.state === 'running') {
        abortRound('hidden', 'Round ended because the window focus, size, or view changed. Click Start to begin a clean run.');
      }
    }, { signal: signal });
    window.addEventListener('blur', function () {
      if (round && round.state === 'running') {
        abortRound('blur', 'Round ended because the window focus, size, or view changed. Click Start to begin a clean run.');
      }
    }, { signal: signal });
    document.addEventListener('fullscreenchange', function () {
      if (!document.fullscreenElement && focusMode && !focusFallback) {
        exitFocus();
      }
    }, { signal: signal });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (round && round.state === 'running') {
          e.preventDefault();
          stopRound();
          return;
        }
        if (focusMode) {
          e.preventDefault();
          exitFocus();
        }
      }
    }, { signal: signal });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', applyVisualViewport, { signal: signal });
    }
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(function () {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(onArenaResize, 280);
      });
      ro.observe(arena);
    }

    var menuBtn = document.querySelector('.mobile-menu-btn');
    var nav = document.querySelector('.site-nav');
    if (menuBtn && nav) {
      menuBtn.addEventListener('click', function () { nav.classList.toggle('active'); }, { signal: signal });
    }
  }

  updateModeUi();
  setSoundUi();
  showStartTarget();
  renderLegacy();
  bind();
  if (memoryOnlyNotice) {
    setBanner('Private browsing or storage is unavailable — scores will not persist after closing this tab.');
  } else if (loaded.recovered) {
    persist();
  }
})();
