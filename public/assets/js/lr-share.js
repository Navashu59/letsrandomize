(function (global) {
  'use strict';
  function track(name, params) {
    if (global.LRAnalytics && typeof global.LRAnalytics.trackEvent === 'function') {
      global.LRAnalytics.trackEvent(name, params || {});
    } else if (typeof global.gtag === 'function') {
      var payload = params || {};
      payload.page_path = global.location.pathname;
      payload.page_location = global.location.origin + global.location.pathname + global.location.search;
      global.gtag('event', name, payload);
    }
  }
  function showToast(message, type) {
    type = type || 'success';
    var container = document.querySelector('.toast-container');
    if (!container) {
      container = document.createElement('div');
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    var toast = document.createElement('div');
    toast.className = 'toast toast-' + type;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(function () {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 3000);
  }
  function canonicalUrl() {
    var link = document.querySelector('link[rel="canonical"]');
    if (link && link.href) {
      try {
        var u = new URL(link.href);
        return u.origin + u.pathname;
      } catch (e) {}
    }
    return global.location.origin + global.location.pathname;
  }
  function buildUrl(key, fields) {
    var base = canonicalUrl();
    var payload = [key].concat(fields).join('=');
    if (key.indexOf('=') !== -1) {
      return base + '#' + key;
    }
    return base + '#' + key + '=' + fields.join('.');
  }
  function buildHashUrl(hashBody) {
    return canonicalUrl() + '#' + String(hashBody || '').replace(/^#/, '');
  }
  function copyToClipboard(text, inputEl) {
    if (!text) return Promise.reject(new Error('empty'));
    if (global.navigator.clipboard && global.navigator.clipboard.writeText) {
      return global.navigator.clipboard.writeText(text).then(function () {
        return 'copy';
      }).catch(function () {
        return fallbackCopy(text, inputEl);
      });
    }
    return fallbackCopy(text, inputEl);
  }
  function fallbackCopy(text, inputEl) {
    return new Promise(function (resolve, reject) {
      try {
        if (inputEl && typeof inputEl.select === 'function') {
          inputEl.focus();
          inputEl.select();
          inputEl.setSelectionRange(0, text.length);
          var ok = document.execCommand('copy');
          if (ok) {
            resolve('copy');
            return;
          }
        }
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        var copied = document.execCommand('copy');
        document.body.removeChild(ta);
        if (copied) {
          resolve('copy');
        } else {
          if (inputEl && typeof inputEl.select === 'function') {
            inputEl.focus();
            inputEl.select();
          }
          reject(new Error('copy_failed'));
        }
      } catch (e) {
        if (inputEl && typeof inputEl.select === 'function') {
          inputEl.focus();
          inputEl.select();
        }
        reject(e);
      }
    });
  }
  function share(opts) {
    opts = opts || {};
    var title = opts.title || document.title;
    var text = opts.text || '';
    var url = opts.url || canonicalUrl();
    var toolName = opts.tool_name || (global.LRAnalytics && global.LRAnalytics.getToolName()) || 'unknown';
    var gen = opts.gen != null ? opts.gen : 0;
    var genBucket = global.LRAnalytics && global.LRAnalytics.getGenBucket
      ? global.LRAnalytics.getGenBucket(gen)
      : String(gen);
    if (global.navigator.share) {
      return global.navigator.share({ title: title, text: text, url: url }).then(function () {
        track('share_completed', {
          tool_name: toolName,
          share_method: 'native',
          result_kind: 'local_action',
          gen: genBucket
        });
        return 'native';
      }).catch(function (err) {
        var canceled = err && (err.name === 'AbortError' || /abort|cancel/i.test(String(err.message || err)));
        if (canceled) {
          track('share_failed', {
            tool_name: toolName,
            share_method: 'native',
            reason: 'canceled',
            gen: genBucket
          });
          return Promise.reject(err);
        }
        return copyToClipboard(url, opts.inputEl).then(function () {
          track('share_completed', {
            tool_name: toolName,
            share_method: 'copy',
            result_kind: 'local_action',
            gen: genBucket
          });
          showToast('Link copied');
          return 'copy';
        }).catch(function () {
          track('share_failed', {
            tool_name: toolName,
            share_method: 'copy',
            reason: 'copy_failed',
            gen: genBucket
          });
          showToast('Select and copy the link manually', 'error');
          return Promise.reject(new Error('copy_failed'));
        });
      });
    }
    return copyToClipboard(url, opts.inputEl).then(function () {
      track('share_completed', {
        tool_name: toolName,
        share_method: 'copy',
        result_kind: 'local_action',
        gen: genBucket
      });
      showToast('Link copied');
      return 'copy';
    }).catch(function () {
      track('share_failed', {
        tool_name: toolName,
        share_method: 'manual',
        reason: 'copy_failed',
        gen: genBucket
      });
      showToast('Select and copy the link manually', 'error');
      return Promise.reject(new Error('copy_failed'));
    });
  }
  var SHARE_ENTRY_KEY = 'lr_share_entry';
  var SHARE_ENTRY_TOOL_KEY = 'lr_share_entry_tool';
  var OPEN_PREFIX = 'lr_chal_open_';
  var DONE_PREFIX = 'lr_chal_done_';
  function markShareEntry(toolName) {
    try {
      sessionStorage.setItem(SHARE_ENTRY_KEY, 'yes');
      sessionStorage.setItem(SHARE_ENTRY_TOOL_KEY, toolName || 'memory_test');
    } catch (e) {}
  }
  function clearShareEntry() {
    try {
      sessionStorage.removeItem(SHARE_ENTRY_KEY);
      sessionStorage.removeItem(SHARE_ENTRY_TOOL_KEY);
    } catch (e) {}
  }
  function hasShareEntry() {
    try {
      return sessionStorage.getItem(SHARE_ENTRY_KEY) === 'yes';
    } catch (e) {
      return false;
    }
  }
  function getShareEntryTool() {
    try {
      return sessionStorage.getItem(SHARE_ENTRY_TOOL_KEY) || '';
    } catch (e) {
      return '';
    }
  }
  function challengeFingerprint(seed, gen) {
    return String(seed >>> 0) + '_' + String(parseInt(gen, 10) || 0);
  }
  function recordChallengeOpen(seed, gen) {
    var fp = challengeFingerprint(seed, gen);
    var key = OPEN_PREFIX + fp;
    var openCount = 0;
    var visitKind = 'unique';
    try {
      openCount = parseInt(localStorage.getItem(key) || '0', 10) || 0;
      openCount += 1;
      localStorage.setItem(key, String(openCount));
      visitKind = openCount === 1 ? 'unique' : 'repeat';
    } catch (e) {
      openCount = 1;
      visitKind = 'unique';
    }
    return {
      visit_kind: visitKind,
      open_count: openCount,
      open_count_bucket: openCount >= 3 ? '3+' : String(openCount),
      fingerprint: fp
    };
  }
  function markChallengeCompleted(seed, gen, result) {
    var fp = challengeFingerprint(seed, gen);
    try {
      localStorage.setItem(DONE_PREFIX + fp, JSON.stringify({
        level: result && result.level != null ? result.level : 0,
        streak: result && result.streak != null ? result.streak : 0,
        ts: Date.now()
      }));
    } catch (e) {}
  }
  function getChallengeCompleted(seed, gen) {
    var fp = challengeFingerprint(seed, gen);
    try {
      var raw = localStorage.getItem(DONE_PREFIX + fp);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (e) {
      return null;
    }
  }
  function hasChallengeCompleted(seed, gen) {
    return !!getChallengeCompleted(seed, gen);
  }
  function clearHash() {
    try {
      if (global.history && global.history.replaceState) {
        global.history.replaceState(null, '', global.location.pathname + global.location.search);
      } else {
        global.location.hash = '';
      }
    } catch (e) {}
  }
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
  function randomSeed() {
    try {
      if (global.crypto && global.crypto.getRandomValues) {
        var buf = new Uint32Array(1);
        global.crypto.getRandomValues(buf);
        return buf[0] >>> 0;
      }
    } catch (e) {}
    return (Math.floor(Math.random() * 0xffffffff) ^ Date.now()) >>> 0;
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
    var raw = String(hash || global.location.hash || '').replace(/^#/, '');
    if (!raw) return { ok: false, reason: 'empty' };
    if (raw.charAt(0) === 'c' && raw.charAt(1) === '=') {
    } else if (raw.indexOf('c=') === -1) {
      return { ok: false, reason: 'unknown' };
    }
    var match = raw.match(MEMORY_CHALLENGE_RE);
    if (!match) {
      if (/^c=\d+\./.test(raw) && !/^c=1\./.test(raw)) {
        return { ok: false, reason: 'version' };
      }
      return { ok: false, reason: 'malformed' };
    }
    var seed = base36ToSeed(match[1]);
    if (seed == null) return { ok: false, reason: 'malformed' };
    var level = parseInt(match[2], 10);
    var streak = parseInt(match[3], 10);
    var gen = parseInt(match[4], 10);
    if (level > 60 || streak > 99 || streak > level) {
      return { ok: false, reason: 'out_of_range' };
    }
    return {
      ok: true,
      version: 1,
      seed: seed,
      level: level,
      streak: streak,
      gen: gen
    };
  }
  global.LRShare = {
    track: track,
    showToast: showToast,
    canonicalUrl: canonicalUrl,
    buildUrl: buildUrl,
    buildHashUrl: buildHashUrl,
    copyToClipboard: copyToClipboard,
    share: share,
    markShareEntry: markShareEntry,
    clearShareEntry: clearShareEntry,
    hasShareEntry: hasShareEntry,
    getShareEntryTool: getShareEntryTool,
    recordChallengeOpen: recordChallengeOpen,
    markChallengeCompleted: markChallengeCompleted,
    getChallengeCompleted: getChallengeCompleted,
    hasChallengeCompleted: hasChallengeCompleted,
    challengeFingerprint: challengeFingerprint,
    clearHash: clearHash,
    mulberry32: mulberry32,
    randomSeed: randomSeed,
    seedToBase36: seedToBase36,
    base36ToSeed: base36ToSeed,
    encodeMemoryChallenge: encodeMemoryChallenge,
    parseMemoryChallenge: parseMemoryChallenge
  };
})(typeof window !== 'undefined' ? window : this);
