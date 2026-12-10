/* ================================================
   LetsRandomize — Lightweight GA4 for skill-test pages
   Does NOT bind FAQ or mobile menu (those pages self-handle).
   Strips URL hash from page_location so challenge payloads
   are never sent to Google Analytics.
   ================================================ */
(function (global) {
  'use strict';

  var MEASUREMENT_ID = 'G-M7ZMBBB3WB';
  var FIRST_SEEN_KEY = 'lr_first_seen_at';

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
      // Already loaded (e.g. by app.js). Still enforce hash-free page_location.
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

    // Attach share_entry only while an inbound share context is active.
    // Never invent it for ordinary play; clearShareEntry() ends attribution.
    // Normal games must not keep inheriting share_entry for the whole session.
    if (!payload.share_entry) {
      var playMode = payload.play_mode;
      var allowShareEntry = playMode !== 'normal';
      if (allowShareEntry && hasActiveShareEntry()) {
        payload.share_entry = 'yes';
      }
    }
    global.gtag('event', eventName, payload);
  }

  function hasActiveShareEntry() {
    try {
      if (global.LRShare && typeof global.LRShare.hasShareEntry === 'function') {
        return global.LRShare.hasShareEntry();
      }
      return sessionStorage.getItem('lr_share_entry') === 'yes';
    } catch (e) {
      return false;
    }
  }

  function clearShareEntry() {
    if (global.LRShare && typeof global.LRShare.clearShareEntry === 'function') {
      global.LRShare.clearShareEntry();
      return;
    }
    try {
      sessionStorage.removeItem('lr_share_entry');
    } catch (e) {}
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
    trackEvent('test_started', payload);
  }

  function trackTestCompleted(toolName, score, params) {
    toolName = toolName || getToolName();
    var payload = params || {};
    payload.tool_name = toolName;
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
    clearShareEntry: clearShareEntry
  };

  global.LRAnalytics = api;
})(typeof window !== 'undefined' ? window : this);
