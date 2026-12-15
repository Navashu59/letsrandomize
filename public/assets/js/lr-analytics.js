(function (global) {
  'use strict';
  var MEASUREMENT_ID = 'G-M7ZMBBB3WB';
  var FIRST_SEEN_KEY = 'lr_first_seen_at';
  var SHARE_ENTRY_KEY = 'lr_share_entry';
  var SHARE_ENTRY_TOOL_KEY = 'lr_share_entry_tool';
  var SHARE_CONTEXT_PLAY_MODES = {
    challenge: true,
    practice: true,
    rematch_prep: true
  };
  var SHARE_CONTEXT_EVENTS = {
    share_link_opened: true,
    share_link_invalid: true,
    share_cta_clicked: true,
    share_cta_blocked: true,
    share_link_created: true,
    share_completed: true,
    share_failed: true,
    challenge_started: true,
    challenge_completed: true,
    challenge_rematch_clicked: true,
    challenge_forward_clicked: true
  };
  var state = {
    returningBrowser: false,
    storageAvailable: false,
    initialized: false
  };
  function cleanPageLocation() {
    return global.location.origin + global.location.pathname + global.location.search;
  }
  function initGtag() {
    if (global.gtag) {
      try {
        global.gtag('config', MEASUREMENT_ID, {
          anonymize_ip: true,
          page_location: cleanPageLocation(),
          page_title: document.title
        });
      } catch (e) {}
      state.initialized = true;
      return;
    }
    global.dataLayer = global.dataLayer || [];
    global.gtag = function () {
      global.dataLayer.push(arguments);
    };
    global.gtag('js', new Date());
    global.gtag('config', MEASUREMENT_ID, {
      anonymize_ip: true,
      page_location: cleanPageLocation(),
      page_title: document.title,
      send_page_view: true
    });
    var script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + MEASUREMENT_ID;
    document.head.appendChild(script);
    state.initialized = true;
  }
  function initAnalyticsState() {
    try {
      state.returningBrowser = !!localStorage.getItem(FIRST_SEEN_KEY);
      if (!state.returningBrowser) {
        localStorage.setItem(FIRST_SEEN_KEY, new Date().toISOString());
      }
      state.storageAvailable = true;
    } catch (e) {
      state.returningBrowser = false;
      state.storageAvailable = false;
    }
  }
  function getToolName() {
    var parts = global.location.pathname.replace(/^\/|\/$/g, '').split('/').filter(Boolean);
    var rawName = parts[0] === 'tools' && parts[1] ? parts[1] : (parts.join('_') || 'home');
    return rawName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase();
  }
  function getBucket(value, buckets) {
    var n = parseInt(value, 10);
    if (!isFinite(n) || n < 0) return 'unknown';
    for (var i = 0; i < buckets.length; i++) {
      if (n <= buckets[i].max) return buckets[i].label;
    }
    return buckets.length ? buckets[buckets.length - 1].label : 'unknown';
  }
  function getUseCountBucket(count) {
    return getBucket(count, [
      { max: 1, label: '1' },
      { max: 3, label: '2-3' },
      { max: 10, label: '4-10' },
      { max: Infinity, label: '10+' }
    ]);
  }
  function getScoreBucket(score) {
    return getBucket(score, [
      { max: 3, label: '0-3' },
      { max: 6, label: '4-6' },
      { max: 9, label: '7-9' },
      { max: 13, label: '10-13' },
      { max: Infinity, label: '14+' }
    ]);
  }
  function getGenBucket(gen) {
    var n = parseInt(gen, 10);
    if (!isFinite(n) || n < 0) return '0';
    if (n >= 3) return '3+';
    return String(n);
  }
  function getSessionToolUseCount(toolName) {
    try {
      return parseInt(sessionStorage.getItem('lr_session_tool_uses_' + toolName) || '0', 10) || 0;
    } catch (e) {
      return 0;
    }
  }
  function incrementSessionToolUseCount(toolName) {
    var nextCount = getSessionToolUseCount(toolName) + 1;
    try {
      sessionStorage.setItem('lr_session_tool_uses_' + toolName, String(nextCount));
    } catch (e) {}
    return nextCount;
  }
  function hasActiveShareEntry() {
    try {
      if (global.LRShare && typeof global.LRShare.hasShareEntry === 'function') {
        return global.LRShare.hasShareEntry();
      }
      return sessionStorage.getItem(SHARE_ENTRY_KEY) === 'yes';
    } catch (e) {
      return false;
    }
  }
  function getShareEntryTool() {
    try {
      if (global.LRShare && typeof global.LRShare.getShareEntryTool === 'function') {
        return global.LRShare.getShareEntryTool();
      }
      return sessionStorage.getItem(SHARE_ENTRY_TOOL_KEY) || '';
    } catch (e) {
      return '';
    }
  }
  function clearShareEntry() {
    if (global.LRShare && typeof global.LRShare.clearShareEntry === 'function') {
      global.LRShare.clearShareEntry();
      return;
    }
    try {
      sessionStorage.removeItem(SHARE_ENTRY_KEY);
      sessionStorage.removeItem(SHARE_ENTRY_TOOL_KEY);
    } catch (e) {}
  }
  function shouldAttachShareEntry(eventName, payload) {
    if (!hasActiveShareEntry()) return false;
    var tool = getToolName();
    var entryTool = getShareEntryTool() || 'memory_test';
    if (tool !== entryTool) return false;
    if (tool !== 'memory_test') return false;
    var playMode = payload && payload.play_mode;
    if (playMode === 'normal') return false;
    if (playMode && SHARE_CONTEXT_PLAY_MODES[playMode]) return true;
    if (eventName && SHARE_CONTEXT_EVENTS[eventName]) return true;
    return false;
  }
  function clearShareEntryIfWrongTool() {
    if (!hasActiveShareEntry()) return;
    var tool = getToolName();
    var entryTool = getShareEntryTool() || 'memory_test';
    if (tool !== entryTool) {
      clearShareEntry();
    }
  }
  function trackEvent(eventName, params) {
    if (!eventName || typeof global.gtag !== 'function') return;
    var payload = {};
    var src = params || {};
    var key;
    for (key in src) {
      if (Object.prototype.hasOwnProperty.call(src, key)) {
        payload[key] = src[key];
      }
    }
    payload.page_path = global.location.pathname;
    payload.page_location = cleanPageLocation();
    payload.experiment_phase = payload.experiment_phase || 'baseline';
    payload.is_returning_browser = state.returningBrowser ? 'yes' : 'no';
    if (!payload.share_entry && shouldAttachShareEntry(eventName, payload)) {
      payload.share_entry = 'yes';
    }
    global.gtag('event', eventName, payload);
  }
  function trackToolUse(toolName, params) {
    toolName = toolName || getToolName();
    params = params || {};
    var useCount = incrementSessionToolUseCount(toolName);
    var payload = {};
    var key;
    for (key in params) {
      if (Object.prototype.hasOwnProperty.call(params, key)) {
        payload[key] = params[key];
      }
    }
    payload.tool_name = toolName;
    payload.use_count_bucket = getUseCountBucket(useCount);
    if (!payload.play_mode && toolName !== 'memory_test') {
      payload.play_mode = 'normal';
    }
    trackEvent('tool_used', payload);
    if (useCount > 1) {
      trackEvent('repeat_tool_use', payload);
    }
    return useCount;
  }
  function trackTestStarted(toolName, params) {
    toolName = toolName || getToolName();
    var payload = params || {};
    payload.tool_name = toolName;
    if (!payload.play_mode && toolName !== 'memory_test') {
      payload.play_mode = 'normal';
    }
    trackEvent('test_started', payload);
  }
  function trackTestCompleted(toolName, score, params) {
    toolName = toolName || getToolName();
    var payload = params || {};
    payload.tool_name = toolName;
    if (!payload.play_mode && toolName !== 'memory_test') {
      payload.play_mode = 'normal';
    }
    if (payload.score_bucket == null && score != null) {
      payload.score_bucket = getScoreBucket(score);
    }
    trackEvent('test_completed', payload);
    var useParams = { score_bucket: payload.score_bucket };
    if (payload.play_mode) useParams.play_mode = payload.play_mode;
    if (payload.gen != null) useParams.gen = payload.gen;
    trackToolUse(toolName, useParams);
  }
  initAnalyticsState();
  clearShareEntryIfWrongTool();
  initGtag();
  var api = {
    trackEvent: trackEvent,
    trackToolUse: trackToolUse,
    trackTestStarted: trackTestStarted,
    trackTestCompleted: trackTestCompleted,
    getToolName: getToolName,
    getScoreBucket: getScoreBucket,
    getGenBucket: getGenBucket,
    cleanPageLocation: cleanPageLocation,
    hasActiveShareEntry: hasActiveShareEntry,
    clearShareEntry: clearShareEntry,
    shouldAttachShareEntry: shouldAttachShareEntry
  };
  global.LRAnalytics = api;
})(typeof window !== 'undefined' ? window : this);
