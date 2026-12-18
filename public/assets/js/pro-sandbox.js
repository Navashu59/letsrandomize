/* Sandbox shell: local-only notice, whitelist telemetry, optional closed feedback.
   Reads counts and booleans from lrpro38c.v1. Never sends names, emails, or passwords. */
(function (global) {
  'use strict';

  var STATE_KEY = 'lrpro38c.v1';
  var META_KEY = 'lr_pro_telemetry_meta_v1';
  var SESSION_START = 'lr_pro_sandbox_started_at';
  var FEATURE_KEY = 'lr_pro_features_fired_v1';
  var SAMPLE_SETS = [
    ['Avery', 'Casey', 'Chris', 'Jordan', 'Maya', 'Morgan', 'Priya', 'Riley'].join('|'),
    ['Avery', 'Chris', 'Jordan', 'Maya', 'Morgan', 'Priya'].join('|')
  ];

  function cfg() { return global.LR_PRO_CONFIG || { enabled: false, surfaces: {} }; }
  function sandboxOn() {
    var config = cfg();
    return !!config.enabled && (!config.surfaces || config.surfaces.sandbox !== false);
  }
  function cohort() {
    if (global.LRProPreview && typeof global.LRProPreview.cohort === 'function') return global.LRProPreview.cohort();
    return 'organic';
  }
  function today() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }
  function dayDiff(from, to) {
    if (!from || !to) return 0;
    var a = Date.parse(from + 'T00:00:00');
    var b = Date.parse(to + 'T00:00:00');
    if (!isFinite(a) || !isFinite(b)) return 0;
    return Math.max(0, Math.round((b - a) / 86400000));
  }
  function readMeta() {
    try {
      var parsed = JSON.parse(localStorage.getItem(META_KEY) || '{}');
      if (!parsed || typeof parsed !== 'object') parsed = {};
      parsed.milestones = parsed.milestones || {};
      return parsed;
    } catch (e) {
      return { milestones: {} };
    }
  }
  function writeMeta(meta) {
    var clean = {
      first_seen_date: meta.first_seen_date || '',
      first_real_task_date: meta.first_real_task_date || '',
      milestones: {
        sample_explore: !!meta.milestones.sample_explore,
        custom_test: !!meta.milestones.custom_test,
        real_task: !!meta.milestones.real_task
      },
      runs_seen: Number(meta.runs_seen) || 0,
      last_return_day: meta.last_return_day || '',
      feedback_at: Number(meta.feedback_at) || 0,
      cohort: meta.cohort === 'recruited' || meta.cohort === 'internal_qa' ? meta.cohort : 'organic'
    };
    try { localStorage.setItem(META_KEY, JSON.stringify(clean)); } catch (e) {}
    return clean;
  }
  var EVENT_KEYS = {
    pro_sandbox_entered: ['is_returning_sandbox', 'days_since_first', 'traffic_cohort'],
    pro_usage_depth: ['usage_depth', 'custom_list_bucket', 'run_count_bucket', 'used_pro_feature', 'traffic_cohort'],
    pro_feature_used: ['feature_name', 'traffic_cohort'],
    pro_return_day_use: ['days_since_first', 'cross_week', 'traffic_cohort'],
    pro_feedback_submitted: ['primary_use_case', 'value_rating', 'wtp_735', 'usage_depth_at_submit', 'traffic_cohort'],
    pro_optional_notify_clicked: ['location', 'traffic_cohort']
  };
  var ENUMS = {
    usage_depth: ['sample_explore', 'custom_test', 'real_task'],
    usage_depth_at_submit: ['sample_explore', 'custom_test', 'real_task'],
    custom_list_bucket: ['0', '1', '2_plus'],
    run_count_bucket: ['1_2', '3_9', '10_plus'],
    feature_name: ['shared_list', 'away_skip', 'preset', 'workspace', 'present_mode', 'undo', 'backup_export'],
    primary_use_case: ['list_fair_rounds', 'team_rosters', 'wheel_present', 'number_presets', 'multi_workspace', 'other'],
    wtp_735: ['yes_735', 'maybe', 'no_too_high', 'no_need'],
    location: ['pro_page', 'sandbox'],
    traffic_cohort: ['organic', 'recruited', 'internal_qa']
  };

  function track(name, params) {
    var allowed = EVENT_KEYS[name];
    if (!allowed || !global.App || typeof global.App.trackEvent !== 'function') return;
    var clean = { traffic_cohort: cohort() };
    allowed.forEach(function (key) {
      if (key === 'traffic_cohort') return;
      var value = (params || {})[key];
      if (typeof value === 'boolean') clean[key] = value;
      else if (typeof value === 'number' && isFinite(value) && key !== 'value_rating' && key !== 'days_since_first') clean[key] = value;
      else if (key === 'value_rating' && value >= 1 && value <= 5) clean[key] = value;
      else if (key === 'days_since_first' && value >= 0 && value < 10000) clean[key] = value;
      else if (typeof value === 'string' && ENUMS[key] && ENUMS[key].indexOf(value) !== -1) clean[key] = value;
    });
    global.App.trackEvent(name, clean);
  }
  function labelsOf(items) {
    return (items || []).map(function (item) {
      return item && item.label ? String(item.label) : '';
    }).filter(Boolean).sort().join('|');
  }
  function isSample(labels) {
    return SAMPLE_SETS.indexOf(labels) !== -1;
  }
  function num(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : fallback;
  }

  function readWhitelist() {
    var empty = {
      has_state: false, workspace_count: 0, shared_list_count: 0, custom_list_count: 0,
      history_count: 0, preset_count: 0, run_count: 0, max_custom_items: 0,
      has_away_or_skip: false, has_shared_multi: false, has_focus: false,
      has_custom_number_config: false, has_persisted_round: false
    };
    var raw = '';
    try { raw = localStorage.getItem(STATE_KEY) || ''; } catch (e) { return empty; }
    if (!raw) return empty;
    var state;
    try { state = JSON.parse(raw); } catch (e2) { return { has_state: false, parse_error: true, workspace_count: 0, shared_list_count: 0, history_count: 0, preset_count: 0 }; }
    var workspaces = Array.isArray(state.workspaces) ? state.workspaces : [];
    var lists = Array.isArray(state.sharedLists) ? state.sharedLists : [];
    var presets = Array.isArray(state.toolPresets) ? state.toolPresets : [];
    var customLists = 0;
    var maxItems = 0;
    var away = false;
    var listIds = {};
    lists.forEach(function (list) {
      var items = Array.isArray(list.items) ? list.items : [];
      items.forEach(function (item) { if (item && item.globalAway) away = true; });
      if (!isSample(labelsOf(items))) {
        customLists += 1;
        if (items.length > maxItems) maxItems = items.length;
      }
      if (list && list.id) listIds[list.id] = 0;
    });
    var history = 0;
    var skip = false;
    var focus = false;
    var persisted = false;
    var customNumber = false;
    var shareUsers = {};
    workspaces.forEach(function (ws) {
      if (ws && ws.lastMode === 'focus') focus = true;
      history += Array.isArray(ws.history) ? ws.history.length : 0;
      (ws.toolInstances || []).forEach(function (tool) {
        if (tool.localSkippedEntryIds && tool.localSkippedEntryIds.length) skip = true;
        var rounds = tool.runStatesByScope || {};
        Object.keys(rounds).forEach(function (key) {
          if (num(rounds[key] && rounds[key].roundCount, 0) > 0) persisted = true;
        });
        if (tool.toolTypeId === 'random-number-generator' && tool.config) {
          var c = tool.config;
          if (num(c.min, 1) !== 1 || num(c.max, 100) !== 100 || num(c.count, 1) !== 1 || !!c.noRepeat) customNumber = true;
        }
        (tool.sources || []).forEach(function (source) {
          if (source && source.type === 'shared' && source.listId) {
            shareUsers[source.listId] = (shareUsers[source.listId] || 0) + 1;
          }
          if (source && source.type === 'temp' && !source.isDefaultSample && !isSample(labelsOf(source.items))) {
            var count = (source.items || []).length;
            if (count) {
              customLists += 1;
              if (count > maxItems) maxItems = count;
            }
          }
        });
      });
    });
    var multi = Object.keys(shareUsers).some(function (id) { return shareUsers[id] >= 2; });
    return {
      has_state: true,
      workspace_count: workspaces.length,
      shared_list_count: lists.length,
      custom_list_count: customLists,
      history_count: history,
      preset_count: presets.length,
      run_count: history,
      max_custom_items: maxItems,
      has_away_or_skip: away || skip,
      has_shared_multi: multi,
      has_focus: focus,
      has_custom_number_config: customNumber,
      has_persisted_round: persisted
    };
  }

  function bucketLists(count) {
    if (count >= 2) return '2_plus';
    if (count === 1) return '1';
    return '0';
  }
  function bucketRuns(count) {
    if (count >= 10) return '10_plus';
    if (count >= 3) return '3_9';
    return '1_2';
  }
  function dwellSeconds() {
    var start = Date.now();
    try { start = Number(sessionStorage.getItem(SESSION_START) || Date.now()); } catch (e) {}
    return Math.max(0, Math.round((Date.now() - start) / 1000));
  }
  function proFeature(info) {
    return !!(info.has_away_or_skip || info.has_shared_multi || info.has_focus || info.has_persisted_round || info.preset_count > 0 || info.workspace_count >= 2);
  }
  function depthOf(info) {
    var custom = info.custom_list_count > 0 || info.preset_count > 0 || info.workspace_count >= 2 || info.has_custom_number_config;
    var realA = (info.custom_list_count > 0 && info.max_custom_items >= 4) || info.preset_count >= 1 || info.workspace_count >= 2;
    var realB = info.run_count >= 3;
    var realC = dwellSeconds() >= 90 || proFeature(info);
    if (realA && realB && realC) return 'real_task';
    if (custom) return 'custom_test';
    if (info.run_count >= 1) return 'sample_explore';
    return '';
  }

  function firedFeature(name) {
    try {
      var map = JSON.parse(sessionStorage.getItem(FEATURE_KEY) || '{}');
      if (map[name]) return true;
      map[name] = 1;
      sessionStorage.setItem(FEATURE_KEY, JSON.stringify(map));
      return false;
    } catch (e) { return false; }
  }

  function poll() {
    var info = readWhitelist();
    var meta = readMeta();
    meta.cohort = cohort();
    var depth = depthOf(info);
    if (depth && !meta.milestones[depth]) {
      meta.milestones[depth] = true;
      if (depth === 'real_task' && !meta.first_real_task_date) meta.first_real_task_date = today();
      track('pro_usage_depth', {
        usage_depth: depth,
        custom_list_bucket: bucketLists(info.custom_list_count),
        run_count_bucket: bucketRuns(Math.max(1, info.run_count)),
        used_pro_feature: proFeature(info)
      });
    }
    var features = {
      shared_list: info.has_shared_multi,
      away_skip: info.has_away_or_skip,
      preset: info.preset_count > 0,
      workspace: info.workspace_count >= 2,
      present_mode: info.has_focus
    };
    Object.keys(features).forEach(function (name) {
      if (features[name] && !firedFeature(name)) track('pro_feature_used', { feature_name: name });
    });
    var previousHistory = 0;
    try { previousHistory = Number(sessionStorage.getItem('lr_pro_prev_history') || 0); } catch (e) {}
    if (previousHistory > info.history_count && !firedFeature('undo')) track('pro_feature_used', { feature_name: 'undo' });
    try { sessionStorage.setItem('lr_pro_prev_history', String(info.history_count)); } catch (e2) {}
    if (meta.milestones.real_task && meta.first_real_task_date && meta.first_real_task_date !== today()) {
      if (info.run_count > (Number(meta.runs_seen) || 0) && meta.last_return_day !== today()) {
        var days = dayDiff(meta.first_seen_date || meta.first_real_task_date, today());
        track('pro_return_day_use', { days_since_first: days, cross_week: dayDiff(meta.first_real_task_date, today()) >= 7 });
        meta.last_return_day = today();
      }
    }
    meta.runs_seen = info.run_count;
    writeMeta(meta);
    return info;
  }

  function mountFrame() {
    var frame = document.getElementById('proFrame');
    var off = document.getElementById('lr-sandbox-off');
    if (!frame) return;
    if (!sandboxOn()) {
      frame.removeAttribute('src');
      frame.hidden = true;
      if (off) off.hidden = false;
      return;
    }
    if (off) off.hidden = true;
    frame.hidden = false;
    if (!frame.getAttribute('src')) frame.src = frame.getAttribute('data-src') || '/pro-preview-sandbox/app/index.html';
    frame.addEventListener('load', function () {
      try {
        if (sessionStorage.getItem('lr_pro_sandbox_entered')) return;
        sessionStorage.setItem('lr_pro_sandbox_entered', '1');
      } catch (e) {}
      var meta = readMeta();
      var returning = !!meta.first_seen_date;
      var days = returning ? dayDiff(meta.first_seen_date, today()) : 0;
      if (!meta.first_seen_date) meta.first_seen_date = today();
      meta.cohort = cohort();
      writeMeta(meta);
      track('pro_sandbox_entered', { is_returning_sandbox: returning, days_since_first: days });
      poll();
    });
  }

  function mountFeedback() {
    var button = document.getElementById('lr-sandbox-feedback');
    var drawer = document.getElementById('lr-sandbox-drawer');
    var form = document.getElementById('lr-sandbox-form');
    if (button && drawer) {
      button.addEventListener('click', function () { drawer.hidden = !drawer.hidden; });
    }
    var notify = document.getElementById('lr-sandbox-notify');
    if (notify) {
      notify.addEventListener('click', function () {
        try {
          if (sessionStorage.getItem('lr_pro_notify_sandbox')) return;
          sessionStorage.setItem('lr_pro_notify_sandbox', '1');
        } catch (e) {}
        track('pro_optional_notify_clicked', { location: 'sandbox' });
      });
    }
    if (!form) return;
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var useCase = (form.querySelector('[name="primary_use_case"]') || {}).value || '';
      var rating = Number((form.querySelector('[name="value_rating"]') || {}).value || 0);
      var wtp = (form.querySelector('[name="wtp_735"]') || {}).value || '';
      var allowedUse = ['list_fair_rounds', 'team_rosters', 'wheel_present', 'number_presets', 'multi_workspace', 'other'];
      var allowedWtp = ['yes_735', 'maybe', 'no_too_high', 'no_need'];
      var status = document.getElementById('lr-sandbox-feedback-status');
      if (allowedUse.indexOf(useCase) === -1 || allowedWtp.indexOf(wtp) === -1 || rating < 1 || rating > 5) {
        if (status) status.textContent = 'Choose one answer for each question.';
        return;
      }
      var meta = readMeta();
      if (meta.feedback_at && (Date.now() - meta.feedback_at) < 7 * 86400000) {
        if (status) status.textContent = 'Feedback from this browser was already recorded this week.';
        return;
      }
      var info = readWhitelist();
      track('pro_feedback_submitted', {
        primary_use_case: useCase,
        value_rating: rating,
        wtp_735: wtp,
        usage_depth_at_submit: depthOf(info) || 'sample_explore'
      });
      meta.feedback_at = Date.now();
      writeMeta(meta);
      if (status) status.textContent = 'Thanks. Only those answer choices were recorded.';
      form.reset();
    });
  }

  function boot() {
    try {
      if (!sessionStorage.getItem(SESSION_START)) sessionStorage.setItem(SESSION_START, String(Date.now()));
    } catch (e) {}
    mountFrame();
    mountFeedback();
    global.addEventListener('storage', poll);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) poll();
    });
    global.setInterval(poll, 4000);
  }

  global.__readWhitelistedTelemetry = readWhitelist;
  global.LRProSandbox = { boot: boot, poll: poll, readWhitelist: readWhitelist };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
