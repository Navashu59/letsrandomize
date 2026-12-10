/* ================================================
   LetsRandomize - My Lists Local v1 (shared component)
   Browser-only storage. Never send list names/items to GA4.
   ================================================ */
(function(root) {
  'use strict';

  var ENABLED = true;
  var SCHEMA = 'lr.lists';
  var VERSION = 1;
  var STORAGE_KEY = 'lr_lists_v1';
  var BACKUP_KEY = 'lr_lists_v1_backup';
  var HINT_KEY = 'lr_lists_save_hint_dismissed';
  var NEW_BADGE_KEY = 'lr_lists_new_badge_seen';
  var MAX_LISTS = 30;
  var MAX_ITEMS = 500;
  var MAX_ITEM_LEN = 120;
  var MAX_NAME_LEN = 60;
  var UNDO_MS = 10000;
  var TOOL_LABELS = {
    list_randomizer: 'List Randomizer',
    random_team_generator: 'Team Generator',
    spin_the_wheel: 'Spin the Wheel'
  };
  var TOOL_PATHS = {
    list_randomizer: '/tools/list-randomizer/',
    random_team_generator: '/tools/random-team-generator/',
    spin_the_wheel: '/tools/spin-the-wheel/'
  };

  function nowIso() {
    return new Date().toISOString();
  }

  function escapeHtml(str) {
    if (root.App && typeof root.App.escapeHtml === 'function') {
      return root.App.escapeHtml(String(str));
    }
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(message, type) {
    if (root.App && typeof root.App.showToast === 'function') {
      root.App.showToast(message, type || 'success');
      return;
    }
    if (typeof console !== 'undefined') console.log(message);
  }

  function track(eventName, params) {
    if (!root.App || typeof root.App.trackEvent !== 'function') return;
    var safe = params || {};
    var payload = {};
    Object.keys(safe).forEach(function(key) {
      var value = safe[key];
      if (value == null) return;
      payload[key] = String(value);
    });
    root.App.trackEvent(eventName, payload);
  }

  function listSizeBucket(count) {
    if (root.App && typeof root.App.getListSizeBucket === 'function') {
      return root.App.getListSizeBucket(count);
    }
    if (count <= 10) return '1-10';
    if (count <= 30) return '11-30';
    if (count <= 100) return '31-100';
    return '100+';
  }

  function listCountBucket(count) {
    if (count <= 1) return '1';
    if (count <= 3) return '2-3';
    if (count <= 10) return '4-10';
    return '10+';
  }

  function makeId() {
    try {
      if (root.crypto && typeof root.crypto.randomUUID === 'function') {
        return 'l_' + root.crypto.randomUUID().replace(/-/g, '').slice(0, 8);
      }
      if (root.crypto && root.crypto.getRandomValues) {
        var buf = new Uint8Array(4);
        root.crypto.getRandomValues(buf);
        var hex = Array.prototype.map.call(buf, function(b) {
          return ('0' + b.toString(16)).slice(-2);
        }).join('');
        return 'l_' + hex;
      }
    } catch (e) {}
    return 'l_' + Math.random().toString(16).slice(2, 10);
  }

  function emptyStore() {
    return {
      schema: SCHEMA,
      version: VERSION,
      updatedAt: nowIso(),
      lists: [],
      tombstones: [],
      prefs: {
        backupReminderDismissedAt: null,
        lastExportAt: null
      }
    };
  }

  function normalizeItems(items) {
    var out = [];
    if (!Array.isArray(items)) return out;
    for (var i = 0; i < items.length && out.length < MAX_ITEMS; i++) {
      var item = String(items[i] == null ? '' : items[i]).trim();
      if (!item) continue;
      if (item.length > MAX_ITEM_LEN) item = item.slice(0, MAX_ITEM_LEN);
      out.push(item);
    }
    return out;
  }

  function parseTextarea(text) {
    return String(text || '')
      .split(/\r?\n/)
      .map(function(line) { return line.trim(); })
      .filter(function(line) { return line.length > 0; })
      .slice(0, MAX_ITEMS)
      .map(function(line) {
        return line.length > MAX_ITEM_LEN ? line.slice(0, MAX_ITEM_LEN) : line;
      });
  }

  function findDuplicateGroups(items) {
    var counts = {};
    items.forEach(function(item) {
      counts[item] = (counts[item] || 0) + 1;
    });
    return Object.keys(counts)
      .filter(function(key) { return counts[key] > 1; })
      .map(function(key) { return { value: key, count: counts[key] }; });
  }

  function relativeTime(iso) {
    if (!iso) return 'never';
    var ts = Date.parse(iso);
    if (!isFinite(ts)) return 'unknown';
    var diff = Date.now() - ts;
    if (diff < 15000) return 'just now';
    if (diff < 60000) return Math.floor(diff / 1000) + 's ago';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' min ago';
    if (diff < 86400000) return Math.floor(diff / 3600000) + 'h ago';
    var days = Math.floor(diff / 86400000);
    if (days === 1) return '1 day ago';
    if (days < 30) return days + ' days ago';
    return new Date(ts).toLocaleDateString();
  }

  function toolLabel(tool) {
    return TOOL_LABELS[tool] || 'tool';
  }

  /* ---------- Storage layer ---------- */
  var Store = {
    available: true,
    reason: null,
    cache: null,

    probe: function() {
      try {
        var key = '__lr_lists_probe__';
        localStorage.setItem(key, '1');
        localStorage.removeItem(key);
        this.available = true;
        this.reason = null;
        return true;
      } catch (e) {
        this.available = false;
        this.reason = /quota/i.test(String(e && e.name || e)) ? 'quota' : 'blocked';
        return false;
      }
    },

    migrate: function(data) {
      if (!data || typeof data !== 'object') return emptyStore();
      var next = data;
      if (!next.schema) next.schema = SCHEMA;
      if (next.schema !== SCHEMA) {
        throw new Error('unsupported_schema');
      }
      if (typeof next.version !== 'number') next.version = 1;
      if (next.version > VERSION) {
        var err = new Error('future_version');
        err.code = 'future_version';
        err.data = next;
        throw err;
      }
      while (next.version < VERSION) {
        next = this.migrateStep(next);
      }
      if (!Array.isArray(next.lists)) next.lists = [];
      if (!Array.isArray(next.tombstones)) next.tombstones = [];
      if (!next.prefs || typeof next.prefs !== 'object') {
        next.prefs = { backupReminderDismissedAt: null, lastExportAt: null };
      }
      next.lists = next.lists.map(function(list) {
        return {
          id: list.id || makeId(),
          name: String(list.name || 'Untitled').trim().slice(0, MAX_NAME_LEN) || 'Untitled',
          items: normalizeItems(list.items || []),
          createdAt: list.createdAt || nowIso(),
          updatedAt: list.updatedAt || nowIso(),
          lastUsedAt: list.lastUsedAt || null,
          lastUsedTool: list.lastUsedTool || null,
          sourceTool: list.sourceTool || null,
          rev: typeof list.rev === 'number' ? list.rev : 1
        };
      }).slice(0, MAX_LISTS);
      next.version = VERSION;
      next.schema = SCHEMA;
      return next;
    },

    migrateStep: function(data) {
      // v0 (no version) -> v1 already handled by defaults; placeholder for future steps
      var copy = JSON.parse(JSON.stringify(data));
      copy.version = (copy.version || 0) + 1;
      return copy;
    },

    readRaw: function() {
      if (!this.probe()) return null;
      try {
        return localStorage.getItem(STORAGE_KEY);
      } catch (e) {
        this.available = false;
        this.reason = 'blocked';
        return null;
      }
    },

    load: function() {
      if (this.cache) return this.cache;
      if (!this.probe()) {
        this.cache = emptyStore();
        return this.cache;
      }
      var raw = this.readRaw();
      if (!raw) {
        this.cache = emptyStore();
        return this.cache;
      }
      try {
        var parsed = JSON.parse(raw);
        this.cache = this.migrate(parsed);
        return this.cache;
      } catch (e) {
        try {
          localStorage.setItem('lr_lists_corrupt_' + Date.now(), raw);
        } catch (ignore) {}
        this.cache = emptyStore();
        toast('Saved lists looked damaged. Started fresh - corrupt copy kept in browser storage.', 'error');
        return this.cache;
      }
    },

    persist: function(data) {
      if (!this.probe()) {
        var blocked = new Error(this.reason || 'blocked');
        blocked.code = this.reason || 'blocked';
        throw blocked;
      }
      var payload = JSON.stringify(data);
      try {
        localStorage.setItem(STORAGE_KEY, payload);
        this.cache = data;
        return true;
      } catch (e) {
        var code = /quota/i.test(String(e && e.name || e)) ? 'quota' : 'blocked';
        this.reason = code;
        this.available = code !== 'quota';
        var err = new Error(code);
        err.code = code;
        throw err;
      }
    },

    saveSnapshotBeforeMigrate: function(raw) {
      try {
        if (raw) localStorage.setItem(BACKUP_KEY, raw);
      } catch (e) {}
    },

    getLists: function() {
      return this.load().lists.slice().sort(function(a, b) {
        var aKey = a.lastUsedAt || a.updatedAt || a.createdAt;
        var bKey = b.lastUsedAt || b.updatedAt || b.createdAt;
        return Date.parse(bKey) - Date.parse(aKey);
      });
    },

    getById: function(id) {
      var lists = this.load().lists;
      for (var i = 0; i < lists.length; i++) {
        if (lists[i].id === id) return lists[i];
      }
      return null;
    },

    findByName: function(name) {
      var needle = String(name || '').trim().toLowerCase();
      return this.load().lists.filter(function(list) {
        return list.name.toLowerCase() === needle;
      });
    },

    totalEntries: function() {
      return this.load().lists.reduce(function(sum, list) {
        return sum + list.items.length;
      }, 0);
    },

    createList: function(name, items, meta) {
      var data = this.load();
      if (data.lists.length >= MAX_LISTS) {
        var limitErr = new Error('limit');
        limitErr.code = 'limit';
        throw limitErr;
      }
      var list = {
        id: makeId(),
        name: String(name || '').trim().slice(0, MAX_NAME_LEN) || defaultName(),
        items: normalizeItems(items),
        createdAt: nowIso(),
        updatedAt: nowIso(),
        lastUsedAt: nowIso(),
        lastUsedTool: (meta && meta.toolName) || null,
        sourceTool: (meta && meta.toolName) || null,
        rev: 1
      };
      data.lists.unshift(list);
      data.updatedAt = nowIso();
      this.persist(data);
      return list;
    },

    updateList: function(id, patch) {
      var data = this.load();
      var idx = -1;
      for (var i = 0; i < data.lists.length; i++) {
        if (data.lists[i].id === id) { idx = i; break; }
      }
      if (idx < 0) return null;
      var list = data.lists[idx];
      if (patch.name != null) {
        list.name = String(patch.name).trim().slice(0, MAX_NAME_LEN) || list.name;
      }
      if (patch.items) list.items = normalizeItems(patch.items);
      if (patch.lastUsedTool) list.lastUsedTool = patch.lastUsedTool;
      if (patch.lastUsedAt) list.lastUsedAt = patch.lastUsedAt;
      if (patch.touch !== false) {
        list.updatedAt = nowIso();
        list.rev = (list.rev || 1) + 1;
      }
      data.updatedAt = nowIso();
      this.persist(data);
      return list;
    },

    markUsed: function(id, toolName) {
      return this.updateList(id, {
        lastUsedAt: nowIso(),
        lastUsedTool: toolName,
        touch: false
      });
    },

    deleteList: function(id) {
      var data = this.load();
      var kept = [];
      var removed = null;
      data.lists.forEach(function(list) {
        if (list.id === id) removed = list;
        else kept.push(list);
      });
      if (!removed) return false;
      data.lists = kept;
      data.tombstones = (data.tombstones || []).concat([{ id: id, deletedAt: nowIso() }]);
      data.tombstones = data.tombstones.filter(function(t) {
        return Date.now() - Date.parse(t.deletedAt) < 30 * 24 * 3600 * 1000;
      });
      data.updatedAt = nowIso();
      this.persist(data);
      return true;
    },

    duplicateList: function(id) {
      var list = this.getById(id);
      if (!list) return null;
      return this.createList(list.name + ' (copy)', list.items.slice(), {
        toolName: list.sourceTool || list.lastUsedTool
      });
    },

    exportJSON: function() {
      var data = this.load();
      data.prefs = data.prefs || {};
      data.prefs.lastExportAt = nowIso();
      this.persist(data);
      return {
        schema: SCHEMA,
        version: VERSION,
        exportedAt: nowIso(),
        lists: data.lists.map(function(list) {
          return {
            id: list.id,
            name: list.name,
            items: list.items.slice(),
            createdAt: list.createdAt,
            updatedAt: list.updatedAt,
            lastUsedAt: list.lastUsedAt,
            lastUsedTool: list.lastUsedTool,
            sourceTool: list.sourceTool,
            rev: list.rev
          };
        })
      };
    },

    previewImport: function(payload) {
      var imported = this.migrate(payload.lists ? {
        schema: payload.schema || SCHEMA,
        version: payload.version || 1,
        lists: payload.lists,
        tombstones: [],
        prefs: {}
      } : payload);
      return imported.lists.map(function(list) {
        var matches = Store.findByName(list.name);
        return {
          list: list,
          status: matches.length ? 'duplicate' : 'new',
          action: matches.length ? 'keep_both' : 'add'
        };
      });
    },

    applyImport: function(rows) {
      var created = 0;
      rows.forEach(function(row) {
        if (row.action === 'skip') return;
        if (row.action === 'replace' && row.existingId) {
          Store.updateList(row.existingId, {
            name: row.list.name,
            items: row.list.items
          });
          created += 1;
          return;
        }
        var name = row.list.name;
        if (row.action === 'keep_both' && Store.findByName(name).length) {
          name = uniqueName(name);
        }
        Store.createList(name, row.list.items, { toolName: row.list.sourceTool || null });
        created += 1;
      });
      return created;
    },

    setPref: function(key, value) {
      var data = this.load();
      data.prefs = data.prefs || {};
      data.prefs[key] = value;
      data.updatedAt = nowIso();
      this.persist(data);
    },

    clearAll: function() {
      this.persist(emptyStore());
    }
  };

  function defaultName() {
    var n = Store.getLists().length + 1;
    return 'List ' + n;
  }

  function uniqueName(base) {
    var name = base;
    var i = 2;
    while (Store.findByName(name).length) {
      name = base + ' (' + i + ')';
      i += 1;
    }
    return name;
  }

  function suggestName(items) {
    if (items && items[0]) {
      var first = items[0].slice(0, 28);
      return first + ' - ' + new Date().toLocaleDateString();
    }
    return defaultName();
  }

  /* ---------- Session helpers ---------- */
  function sessionKey(toolName) {
    return 'lr_session_source_' + toolName;
  }

  function absentKey(listId) {
    return 'lr_absent_' + listId;
  }

  function readSession(toolName) {
    try {
      return JSON.parse(sessionStorage.getItem(sessionKey(toolName)) || 'null');
    } catch (e) {
      return null;
    }
  }

  function writeSession(toolName, value) {
    try {
      if (!value) sessionStorage.removeItem(sessionKey(toolName));
      else sessionStorage.setItem(sessionKey(toolName), JSON.stringify(value));
    } catch (e) {}
  }

  function readAbsent(listId) {
    try {
      return JSON.parse(sessionStorage.getItem(absentKey(listId)) || '[]');
    } catch (e) {
      return [];
    }
  }

  function writeAbsent(listId, indexes) {
    try {
      sessionStorage.setItem(absentKey(listId), JSON.stringify(indexes || []));
    } catch (e) {}
  }

  /* ---------- UI ---------- */
  var openPopovers = [];
  var activeMounts = [];

  function closeAllPopovers() {
    openPopovers.forEach(function(el) {
      if (el && el.parentNode) el.parentNode.removeChild(el);
    });
    openPopovers = [];
  }

  function onDocClick(e) {
    if (!e.target.closest('.lr-lists-actions') && !e.target.closest('.lr-lists-popover') && !e.target.closest('.lr-lists-picker') && !e.target.closest('.lr-lists-menu')) {
      closeAllPopovers();
    }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', function(e) {
      if (e.key === 'Escape') {
        closeAllPopovers();
        var overlay = document.querySelector('.lr-lists-overlay');
        if (overlay) overlay.parentNode.removeChild(overlay);
      }
    });
  }

  function privacyLine(onExport) {
    return '<p class="lr-lists-privacy"> Saved only in this browser on this device. Nothing is uploaded. Clearing browser data deletes it - use <a href="#" data-lr-export="1">Export backup</a>.</p>';
  }

  function duplicateSummary(items) {
    var groups = findDuplicateGroups(items);
    if (!groups.length) {
      return items.length + ' entries - no exact duplicates';
    }
    var first = groups[0];
    var extra = groups.length > 1 ? ' (+' + (groups.length - 1) + ' more)' : '';
    return items.length + ' entries - ' + groups.length + ' exact duplicate group' + (groups.length === 1 ? '' : 's') +
      ' ("' + escapeHtml(first.value) + '" ×' + first.count + ')' + extra + ' kept as-is - duplicates are never removed silently.';
  }

  function createMount(options) {
    if (!ENABLED) return null;
    var toolName = options.toolName;
    var textarea = typeof options.textarea === 'string'
      ? document.querySelector(options.textarea)
      : options.textarea;
    if (!textarea) return null;

    var labelEl = null;
    if (options.labelEl) {
      labelEl = typeof options.labelEl === 'string'
        ? document.querySelector(options.labelEl)
        : options.labelEl;
    }
    if (!labelEl) {
      labelEl = document.querySelector('label[for="' + textarea.id + '"]');
    }

    var optionGroup = textarea.closest('.option-group') || textarea.parentElement;
    var actionsHost = document.createElement('div');
    actionsHost.className = 'lr-lists-actions';
    actionsHost.innerHTML =
      '<button type="button" class="lr-lists-btn" data-lr-action="picker"><span class="lr-lists-btn-icon"></span> My lists ▾</button>' +
      '<span class="lr-lists-save-wrap">' +
        '<button type="button" class="lr-lists-btn" data-lr-action="save"><span class="lr-lists-btn-icon"></span> Save list</button>' +
        (localStorageSafeGet(NEW_BADGE_KEY) ? '' : '<span class="lr-lists-new-badge">NEW</span>') +
      '</span>';

    if (labelEl) {
      var row = document.createElement('div');
      row.className = 'lr-lists-label-row';
      labelEl.parentNode.insertBefore(row, labelEl);
      row.appendChild(labelEl);
      row.appendChild(actionsHost);
    } else {
      optionGroup.insertBefore(actionsHost, textarea);
    }

    var sourceBar = document.createElement('div');
    sourceBar.className = 'lr-lists-source-bar';
    sourceBar.hidden = true;
    textarea.parentNode.insertBefore(sourceBar, textarea.nextSibling);

    var attendanceHost = null;
    if (toolName === 'random_team_generator') {
      attendanceHost = document.createElement('div');
      attendanceHost.className = 'lr-lists-attendance';
      attendanceHost.hidden = true;
      sourceBar.parentNode.insertBefore(attendanceHost, sourceBar.nextSibling);
    }

    var hint = document.createElement('div');
    hint.className = 'lr-lists-hint';
    hint.hidden = true;
    hint.innerHTML = '<span>Use this list again next time?  Save list</span><button type="button" aria-label="Dismiss">×</button>';
    var card = textarea.closest('.generator-card') || optionGroup;
    card.appendChild(hint);

    var state = {
      toolName: toolName,
      textarea: textarea,
      actionsHost: actionsHost,
      sourceBar: sourceBar,
      attendanceHost: attendanceHost,
      hint: hint,
      source: readSession(toolName),
      undoTimer: null,
      undoSnapshot: null,
      fullListSnapshot: null,
      onLoaded: options.onLoaded || null,
      onSourceChange: options.onSourceChange || null
    };

    if (!Store.probe()) {
      var saveBtn = actionsHost.querySelector('[data-lr-action="save"]');
      saveBtn.disabled = true;
      saveBtn.title = "Can't save in this window (private browsing or blocked storage) - use Copy or Export";
    }

    actionsHost.addEventListener('click', function(e) {
      var btn = e.target.closest('[data-lr-action]');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      var action = btn.getAttribute('data-lr-action');
      if (action === 'save') openSavePopover(state, btn);
      if (action === 'picker') openPicker(state, btn);
      localStorageSafeSet(NEW_BADGE_KEY, '1');
      var badge = actionsHost.querySelector('.lr-lists-new-badge');
      if (badge) badge.parentNode.removeChild(badge);
    });

    hint.querySelector('button').addEventListener('click', function() {
      hint.hidden = true;
      localStorageSafeSet(HINT_KEY, '1');
    });

    textarea.addEventListener('input', function() {
      onTextareaEdited(state);
      maybeShowHint(state);
      if (typeof options.onTextareaInput === 'function') options.onTextareaInput();
    });

    renderSourceBar(state);
    renderAttendance(state);
    maybeShowHint(state);

    window.addEventListener('storage', function(e) {
      if (e.key !== STORAGE_KEY) return;
      Store.cache = null;
      if (state.source && state.source.id) {
        var latest = Store.getById(state.source.id);
        if (!latest) {
          toast('A saved list used here was deleted in another tab.');
          return;
        }
        if (latest.rev !== state.source.rev) {
          if (window.confirm('This list was updated in another tab - Reload list?')) {
            loadListIntoTool(state, latest, { track: false });
          }
        }
      }
    });

    activeMounts.push(state);
    return {
      state: state,
      getPresentItems: function() { return getPresentItems(state); },
      getSource: function() { return state.source; },
      notifyUsed: function() {
        if (state.source && state.source.id) {
          Store.markUsed(state.source.id, toolName);
          track('repeat_list_use', {
            tool_name: toolName,
            list_size_bucket: listSizeBucket((Store.getById(state.source.id) || { items: [] }).items.length)
          });
        }
      },
      captureFullList: function() {
        if (!state.fullListSnapshot && state.source) {
          state.fullListSnapshot = state.textarea.value;
        }
      },
      restoreFullList: function() {
        if (state.fullListSnapshot != null) {
          state.textarea.value = state.fullListSnapshot;
          state.fullListSnapshot = null;
          renderSourceBar(state);
          if (typeof options.onTextareaInput === 'function') options.onTextareaInput();
          toast('Full list restored');
        }
      },
      markWheelTrimmed: function() {
        if (!state.source) return;
        if (state.fullListSnapshot == null) state.fullListSnapshot = state.source.itemsText || '';
        state.source.edited = true;
        state.source.wheelTrimmed = true;
        renderSourceBar(state);
      }
    };
  }

  function localStorageSafeGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function localStorageSafeSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) {}
  }

  function maybeShowHint(state) {
    if (localStorageSafeGet(HINT_KEY)) return;
    if (Store.getLists().length) return;
    if (state.source) { state.hint.hidden = true; return; }
    var items = parseTextarea(state.textarea.value);
    if (items.length < 2) {
      state.hint.hidden = true;
      return;
    }
    state.hint.hidden = false;
  }

  function onTextareaEdited(state) {
    if (!state.source) return;
    var current = parseTextarea(state.textarea.value).join('\n');
    var original = (state.source.itemsText || '').trim();
    var edited = current !== original;
    state.source.edited = edited;
    if (edited) state.source.wheelTrimmed = false;
    writeSession(state.toolName, state.source);
    renderSourceBar(state);
    renderAttendance(state);
  }

  function getPresentItems(state) {
    var items = parseTextarea(state.textarea.value);
    if (!state.source || !state.attendanceHost || state.attendanceHost.hidden) return items;
    var absent = readAbsent(state.source.id);
    return items.filter(function(_item, idx) {
      return absent.indexOf(idx) === -1;
    });
  }

  function renderSourceBar(state) {
    if (!state.source) {
      state.sourceBar.hidden = true;
      state.sourceBar.innerHTML = '';
      return;
    }
    var bits = ['Loaded <strong>' + escapeHtml(state.source.name) + '</strong>'];
    if (state.source.edited) bits.push('<span>- edited</span>');
    if (state.source.wheelTrimmed) bits.push('<span>- winners removed this session</span>');
    var actions = '';
    if (state.source.edited && !state.source.wheelTrimmed) {
      actions += '<button type="button" class="lr-lists-btn" data-src="save-changes">Save changes</button>';
      actions += '<button type="button" class="lr-lists-btn" data-src="save-as">Save as new</button>';
    }
    if (state.source.wheelTrimmed) {
      actions += '<button type="button" class="lr-lists-btn" data-src="restore-full">Restore full list</button>';
    }
    if (state.undoSnapshot) {
      actions += '<button type="button" class="lr-lists-btn" data-src="undo">Undo</button>';
    }
    state.sourceBar.hidden = false;
    state.sourceBar.innerHTML = '<div>' + bits.join(' ') + '</div><div class="lr-lists-source-actions">' + actions + '</div>';
    state.sourceBar.querySelectorAll('[data-src]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var act = btn.getAttribute('data-src');
        if (act === 'undo') undoLoad(state);
        if (act === 'save-changes') saveChangesToSource(state);
        if (act === 'save-as') openSavePopover(state, state.actionsHost.querySelector('[data-lr-action="save"]'), true);
        if (act === 'restore-full') {
          if (state.fullListSnapshot != null) {
            state.textarea.value = state.fullListSnapshot;
            state.fullListSnapshot = null;
            state.source.wheelTrimmed = false;
            state.source.edited = false;
            state.source.itemsText = state.textarea.value;
            writeSession(state.toolName, state.source);
            renderSourceBar(state);
            toast('Full list restored');
            if (state.onSourceChange) state.onSourceChange();
          }
        }
      });
    });
  }

  function renderAttendance(state) {
    if (!state.attendanceHost) return;
    if (!state.source || state.source.edited) {
      state.attendanceHost.hidden = true;
      state.attendanceHost.innerHTML = '';
      return;
    }
    var items = parseTextarea(state.textarea.value);
    if (!items.length) {
      state.attendanceHost.hidden = true;
      return;
    }
    var absent = readAbsent(state.source.id).filter(function(idx) {
      return idx >= 0 && idx < items.length;
    });
    writeAbsent(state.source.id, absent);
    var presentCount = items.length - absent.length;
    state.attendanceHost.hidden = false;
    state.attendanceHost.innerHTML =
      '<div class="lr-lists-attendance-header">' +
        '<div><strong>Loaded "' + escapeHtml(state.source.name) + '"</strong></div>' +
        '<div class="lr-lists-attendance-pills">' +
          '<span class="lr-lists-pill lr-lists-pill-present">' + presentCount + ' present</span>' +
          '<span class="lr-lists-pill lr-lists-pill-absent">' + absent.length + ' absent</span>' +
          '<button type="button" class="lr-lists-btn" data-att="all-present" style="margin-left:0.25rem;">Mark all present</button>' +
        '</div>' +
      '</div>' +
      '<p class="lr-lists-attendance-help">Tap a name to mark absent for this session. The saved list is not changed.</p>' +
      '<div class="lr-lists-attendance-grid">' +
        items.map(function(item, idx) {
          var isAbsent = absent.indexOf(idx) !== -1;
          return '<button type="button" class="lr-lists-chip' + (isAbsent ? ' is-absent' : '') + '" data-idx="' + idx + '">' +
            escapeHtml(item) + '</button>';
        }).join('') +
      '</div>';

    state.attendanceHost.querySelector('[data-att="all-present"]').addEventListener('click', function() {
      writeAbsent(state.source.id, []);
      renderAttendance(state);
    });
    state.attendanceHost.querySelectorAll('.lr-lists-chip').forEach(function(chip) {
      chip.addEventListener('click', function() {
        var idx = parseInt(chip.getAttribute('data-idx'), 10);
        var next = readAbsent(state.source.id).slice();
        var pos = next.indexOf(idx);
        if (pos === -1) next.push(idx);
        else next.splice(pos, 1);
        writeAbsent(state.source.id, next);
        renderAttendance(state);
      });
    });
  }

  function openSavePopover(state, anchor, forceNew) {
    closeAllPopovers();
    if (!Store.probe()) {
      toast("Can't save in this window (private browsing or blocked storage).", 'error');
      track('list_save_failed', { tool_name: state.toolName, reason: Store.reason || 'blocked' });
      return;
    }
    var items = parseTextarea(state.textarea.value);
    if (!items.length) {
      toast('Add at least one item before saving.');
      return;
    }
    var pop = document.createElement('div');
    pop.className = 'lr-lists-popover';
    var defaultNameValue = forceNew
      ? suggestName(items)
      : (state.source && !state.source.edited ? state.source.name : suggestName(items));
    pop.innerHTML =
      '<h4>Save this list</h4>' +
      '<input type="text" maxlength="' + MAX_NAME_LEN + '" value="' + escapeHtml(defaultNameValue) + '" aria-label="List name">' +
      '<div class="lr-lists-popover-actions">' +
        '<button type="button" class="lr-lists-btn lr-lists-btn-primary" data-act="save">Save</button>' +
        '<button type="button" class="lr-lists-btn" data-act="cancel">Cancel</button>' +
      '</div>' +
      '<p class="lr-lists-meta">' + duplicateSummary(items) + '</p>' +
      privacyLine();
    state.actionsHost.appendChild(pop);
    openPopovers.push(pop);
    var input = pop.querySelector('input');
    input.focus();
    input.select();

    function doSave(replaceId) {
      var name = input.value.trim() || suggestName(items);
      try {
        requestPersist();
        var list;
        var saveKind = 'new';
        if (replaceId) {
          list = Store.updateList(replaceId, { name: name, items: items });
          saveKind = 'update';
        } else if (!forceNew && state.source && state.source.id && !state.source.edited) {
          list = Store.updateList(state.source.id, { name: name, items: items });
          saveKind = 'update';
        } else if (!forceNew && state.source && state.source.id && state.source.edited) {
          list = Store.updateList(state.source.id, { name: name, items: items });
          saveKind = 'update';
        } else {
          var existing = Store.findByName(name);
          if (existing.length && !replaceId) {
            var choice = window.prompt(
              'A list called "' + name + '" already exists.\nType REPLACE to overwrite, or leave blank to save as "' + uniqueName(name) + '".',
              ''
            );
            if (choice === null) return;
            if (String(choice).trim().toUpperCase() === 'REPLACE') {
              list = Store.updateList(existing[0].id, { name: name, items: items });
              saveKind = 'update';
            } else {
              list = Store.createList(uniqueName(name), items, { toolName: state.toolName });
              saveKind = 'new';
            }
          } else {
            list = Store.createList(name, items, { toolName: state.toolName });
            saveKind = 'new';
          }
        }
        setSource(state, list);
        closeAllPopovers();
        toast('Saved - only in this browser');
        track('list_saved', {
          source_tool: state.toolName,
          list_size_bucket: listSizeBucket(list.items.length),
          list_count_bucket: listCountBucket(Store.getLists().length),
          has_duplicates: findDuplicateGroups(list.items).length ? 'yes' : 'no',
          save_kind: saveKind
        });
        maybeBackupReminder();
      } catch (err) {
        var reason = (err && err.code) || 'blocked';
        track('list_save_failed', { tool_name: state.toolName, reason: reason });
        if (reason === 'quota') toast('Storage is full. Delete a list or export a backup first.', 'error');
        else if (reason === 'limit') toast('List limit reached (30). Delete one to save another.', 'error');
        else toast("Can't save in this browser right now.", 'error');
      }
    }

    pop.querySelector('[data-act="save"]').addEventListener('click', function() { doSave(null); });
    pop.querySelector('[data-act="cancel"]').addEventListener('click', closeAllPopovers);
    pop.querySelector('[data-lr-export]').addEventListener('click', function(e) {
      e.preventDefault();
      closeAllPopovers();
      openManager(state, 'backup');
    });
    input.addEventListener('keydown', function(e) {
      if (e.key === 'Enter') doSave(null);
    });
  }

  function saveChangesToSource(state) {
    if (!state.source) return;
    var items = parseTextarea(state.textarea.value);
    try {
      var list = Store.updateList(state.source.id, {
        name: state.source.name,
        items: items
      });
      setSource(state, list);
      toast('Changes saved to this browser');
      track('list_saved', {
        source_tool: state.toolName,
        list_size_bucket: listSizeBucket(list.items.length),
        list_count_bucket: listCountBucket(Store.getLists().length),
        has_duplicates: findDuplicateGroups(list.items).length ? 'yes' : 'no',
        save_kind: 'update'
      });
    } catch (err) {
      track('list_save_failed', { tool_name: state.toolName, reason: (err && err.code) || 'blocked' });
      toast('Could not save changes.', 'error');
    }
  }

  function openPicker(state, anchor) {
    closeAllPopovers();
    var pop = document.createElement('div');
    pop.className = 'lr-lists-picker';
    var lists = Store.getLists();
    pop.innerHTML =
      '<input type="search" placeholder="Search lists" aria-label="Search lists">' +
      '<div class="lr-lists-picker-list"></div>' +
      '<div class="lr-lists-picker-footer">' +
        '<button type="button" data-act="new">+ New list</button>' +
        '<button type="button" data-act="manage">Manage lists &amp; backup -></button>' +
      '</div>' +
      '<p class="lr-lists-meta">Load replaces the text box; your current text can be restored with Undo for 10 seconds.</p>';
    state.actionsHost.appendChild(pop);
    openPopovers.push(pop);

    var listEl = pop.querySelector('.lr-lists-picker-list');
    var search = pop.querySelector('input');

    function render(filter) {
      var q = String(filter || '').trim().toLowerCase();
      var rows = lists.filter(function(list) {
        return !q || list.name.toLowerCase().indexOf(q) !== -1;
      });
      if (!rows.length) {
        listEl.innerHTML = '<div class="lr-lists-empty">' +
          (lists.length ? 'No matching lists.' : 'No saved lists yet. Paste items and click Save list.') +
          '</div>';
        return;
      }
      listEl.innerHTML = rows.map(function(list, idx) {
        return '<div class="lr-lists-picker-item">' +
          '<div><strong>' + escapeHtml(list.name) + '</strong>' +
          '<div class="lr-lists-meta">' + list.items.length + ' items' +
          (list.lastUsedAt ? ' - used ' + relativeTime(list.lastUsedAt) + (list.lastUsedTool ? ' in ' + toolLabel(list.lastUsedTool) : '') : '') +
          '</div></div>' +
          '<button type="button" class="lr-lists-btn' + (idx === 0 ? ' lr-lists-btn-primary' : '') + '" data-load="' + escapeHtml(list.id) + '">Load</button>' +
          '</div>';
      }).join('');
      listEl.querySelectorAll('[data-load]').forEach(function(btn) {
        btn.addEventListener('click', function() {
          var list = Store.getById(btn.getAttribute('data-load'));
          if (list) {
            loadListIntoTool(state, list, { track: true });
            closeAllPopovers();
          }
        });
      });
    }

    render('');
    search.addEventListener('input', function() { render(search.value); });
    pop.querySelector('[data-act="new"]').addEventListener('click', function() {
      closeAllPopovers();
      openEditor(state, null);
    });
    pop.querySelector('[data-act="manage"]').addEventListener('click', function() {
      closeAllPopovers();
      openManager(state, 'lists');
    });
    search.focus();
  }

  function setSource(state, list) {
    state.source = {
      id: list.id,
      name: list.name,
      rev: list.rev,
      itemsText: list.items.join('\n'),
      edited: false,
      wheelTrimmed: false
    };
    state.fullListSnapshot = list.items.join('\n');
    writeSession(state.toolName, state.source);
    renderSourceBar(state);
    renderAttendance(state);
    if (state.onLoaded) state.onLoaded(list, state);
  }

  function loadListIntoTool(state, list, opts) {
    state.undoSnapshot = state.textarea.value;
    if (state.undoTimer) clearTimeout(state.undoTimer);
    state.undoTimer = setTimeout(function() {
      state.undoSnapshot = null;
      state.undoTimer = null;
      renderSourceBar(state);
    }, UNDO_MS);

    state.textarea.value = list.items.join('\n');
    Store.markUsed(list.id, state.toolName);
    setSource(state, list);
    toast('Loaded "' + list.name + '"');
    if (opts && opts.track) {
      track('list_loaded', {
        source_tool: list.sourceTool || list.lastUsedTool || 'unknown',
        target_tool: state.toolName,
        list_size_bucket: listSizeBucket(list.items.length)
      });
      if (list.sourceTool && list.sourceTool !== state.toolName) {
        track('list_cross_tool_load', {
          source_tool: list.sourceTool,
          target_tool: state.toolName,
          list_size_bucket: listSizeBucket(list.items.length)
        });
      }
      try {
        var firstSeen = localStorage.getItem('lr_first_seen_at');
        if (firstSeen && (Date.now() - Date.parse(firstSeen)) > 12 * 3600 * 1000) {
          track('list_return_visit', {
            target_tool: state.toolName,
            list_size_bucket: listSizeBucket(list.items.length)
          });
        }
      } catch (e) {}
    }
    if (state.onSourceChange) state.onSourceChange();
    state.textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function undoLoad(state) {
    if (state.undoSnapshot == null) return;
    state.textarea.value = state.undoSnapshot;
    state.undoSnapshot = null;
    if (state.undoTimer) clearTimeout(state.undoTimer);
    state.source = null;
    writeSession(state.toolName, null);
    renderSourceBar(state);
    renderAttendance(state);
    toast('Restored previous text');
    if (state.onSourceChange) state.onSourceChange();
    state.textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function requestPersist() {
    try {
      if (navigator.storage && navigator.storage.persist) {
        navigator.storage.persist();
      }
    } catch (e) {}
  }

  function maybeBackupReminder() {
    var data = Store.load();
    var lists = data.lists || [];
    if (lists.length < 2) return;
    var lastExport = data.prefs && data.prefs.lastExportAt;
    var dismissed = data.prefs && data.prefs.backupReminderDismissedAt;
    var due = !lastExport;
    if (lastExport) {
      var days = (Date.now() - Date.parse(lastExport)) / (24 * 3600 * 1000);
      due = days >= 30;
    }
    if (dismissed && (Date.now() - Date.parse(dismissed)) < 14 * 24 * 3600 * 1000) due = false;
    if (due) {
      /* reminder shown inside manager */
    }
  }

  function openEditor(state, listId) {
    closeOverlay();
    var list = listId ? Store.getById(listId) : null;
    var overlay = document.createElement('div');
    overlay.className = 'lr-lists-overlay';
    overlay.innerHTML =
      '<div class="lr-lists-modal" role="dialog" aria-modal="true" aria-label="Edit list">' +
        '<div class="lr-lists-modal-header">' +
          '<div><h3>' + (list ? 'Edit list' : 'New list') + '</h3>' +
          '<p class="lr-lists-meta">Changes save automatically to this browser.</p></div>' +
          '<button type="button" class="lr-lists-btn" data-act="close">Close</button>' +
        '</div>' +
        '<div class="lr-lists-modal-body">' +
          '<div class="lr-lists-field"><label>List name</label><input type="text" maxlength="' + MAX_NAME_LEN + '" value="' + escapeHtml(list ? list.name : suggestName(parseTextarea(state.textarea.value))) + '"></div>' +
          '<div class="lr-lists-field"><label>Names (one per line)</label><textarea></textarea></div>' +
          '<div class="lr-lists-dup"></div>' +
          '<p class="lr-lists-meta tip"></p>' +
          privacyLine() +
        '</div>' +
        '<div class="lr-lists-modal-footer">' +
          '<div>' +
            (list ? '<button type="button" class="lr-lists-btn" data-act="duplicate">Duplicate</button> <button type="button" class="lr-lists-btn lr-lists-btn-danger" data-act="delete">Delete...</button>' : '') +
          '</div>' +
          '<div>' +
            '<button type="button" class="lr-lists-btn" data-act="close-2">Close</button> ' +
            '<button type="button" class="lr-lists-btn lr-lists-btn-primary" data-act="use">Use in ' + escapeHtml(toolLabel(state.toolName)) + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);
    var nameInput = overlay.querySelector('input');
    var itemsInput = overlay.querySelector('textarea');
    itemsInput.value = list ? list.items.join('\n') : state.textarea.value;
    var currentId = list ? list.id : null;
    var tip = overlay.querySelector('.tip');
    var dupHost = overlay.querySelector('.lr-lists-dup');

    function autosave() {
      var name = nameInput.value.trim() || 'Untitled';
      var items = parseTextarea(itemsInput.value);
      renderDup(items);
      tip.textContent = 'Tip: first names or initials are enough. ' + items.length + ' entries' + (currentId ? ' - saved just now' : '');
      try {
        if (!currentId) {
          if (!items.length) return;
          var created = Store.createList(name, items, { toolName: state.toolName });
          currentId = created.id;
          track('list_saved', {
            source_tool: state.toolName,
            list_size_bucket: listSizeBucket(items.length),
            list_count_bucket: listCountBucket(Store.getLists().length),
            has_duplicates: findDuplicateGroups(items).length ? 'yes' : 'no',
            save_kind: 'new'
          });
        } else {
          Store.updateList(currentId, { name: name, items: items });
        }
      } catch (err) {
        track('list_save_failed', { tool_name: state.toolName, reason: (err && err.code) || 'blocked' });
        toast('Could not save list.', 'error');
      }
    }

    function renderDup(items) {
      var groups = findDuplicateGroups(items);
      if (!groups.length) {
        dupHost.innerHTML = '';
        return;
      }
      var first = groups[0];
      dupHost.innerHTML =
        '<div class="lr-lists-alert">' +
          groups.length + ' line' + (groups.length === 1 ? ' is' : 's are') + ' identical: "' + escapeHtml(first.value) + '" ×' + first.count +
          '. If these are two different people, rename one so tools can tell them apart.' +
          '<div class="lr-lists-alert-actions">' +
            '<button type="button" class="lr-lists-btn" data-dup="keep">Keep both</button>' +
            '<button type="button" class="lr-lists-btn" data-dup="rename">Rename...</button>' +
            '<button type="button" class="lr-lists-btn" data-dup="remove">Remove duplicate</button>' +
          '</div>' +
        '</div>';
      dupHost.querySelector('[data-dup="keep"]').addEventListener('click', function() {
        toast('Duplicates kept as-is');
      });
      dupHost.querySelector('[data-dup="rename"]').addEventListener('click', function() {
        var next = items.slice();
        var seen = {};
        for (var i = 0; i < next.length; i++) {
          var val = next[i];
          if (!seen[val]) { seen[val] = 1; continue; }
          seen[val] += 1;
          next[i] = val + ' (' + seen[val] + ')';
        }
        itemsInput.value = next.join('\n');
        autosave();
      });
      dupHost.querySelector('[data-dup="remove"]').addEventListener('click', function() {
        var seen = {};
        var next = [];
        items.forEach(function(item) {
          if (seen[item]) return;
          seen[item] = true;
          next.push(item);
        });
        itemsInput.value = next.join('\n');
        autosave();
      });
    }

    var saveTimer = null;
    function queueSave() {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(autosave, 350);
    }
    nameInput.addEventListener('input', queueSave);
    itemsInput.addEventListener('input', queueSave);
    autosave();

    overlay.addEventListener('click', function(e) {
      if (e.target === overlay) closeOverlay();
    });
    overlay.querySelectorAll('[data-act="close"], [data-act="close-2"]').forEach(function(btn) {
      btn.addEventListener('click', closeOverlay);
    });
    var useBtn = overlay.querySelector('[data-act="use"]');
    useBtn.addEventListener('click', function() {
      autosave();
      var latest = Store.getById(currentId);
      if (latest) loadListIntoTool(state, latest, { track: true });
      closeOverlay();
    });
    var dupBtn = overlay.querySelector('[data-act="duplicate"]');
    if (dupBtn) {
      dupBtn.addEventListener('click', function() {
        autosave();
        var copy = Store.duplicateList(currentId);
        if (copy) {
          toast('Duplicated');
          closeOverlay();
          openEditor(state, copy.id);
        }
      });
    }
    var delBtn = overlay.querySelector('[data-act="delete"]');
    if (delBtn) {
      delBtn.addEventListener('click', function() {
        if (!window.confirm('Delete this list from this browser? This cannot be undone.')) return;
        Store.deleteList(currentId);
        track('list_deleted', {
          tool_name: state.toolName,
          list_count_bucket: listCountBucket(Store.getLists().length)
        });
        toast('List deleted');
        closeOverlay();
      });
    }
    var exportLink = overlay.querySelector('[data-lr-export]');
    if (exportLink) {
      exportLink.addEventListener('click', function(e) {
        e.preventDefault();
        closeOverlay();
        openManager(state, 'backup');
      });
    }
  }

  function closeOverlay() {
    var overlay = document.querySelector('.lr-lists-overlay');
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
  }

  function openManager(state, tab) {
    closeOverlay();
    var overlay = document.createElement('div');
    overlay.className = 'lr-lists-overlay';
    var lists = Store.getLists();
    overlay.innerHTML =
      '<div class="lr-lists-modal" role="dialog" aria-modal="true" aria-label="My lists">' +
        '<div class="lr-lists-modal-header">' +
          '<div><h3>My lists</h3><p class="lr-lists-meta">' + lists.length + ' lists - ' + Store.totalEntries() + ' entries - stored in this browser only.</p></div>' +
          '<button type="button" class="lr-lists-btn lr-lists-btn-primary" data-act="new">+ New list</button>' +
        '</div>' +
        '<div class="lr-lists-tabs">' +
          '<button type="button" class="lr-lists-tab" data-tab="lists">Lists</button>' +
          '<button type="button" class="lr-lists-tab" data-tab="recent">Recently used</button>' +
          '<button type="button" class="lr-lists-tab" data-tab="backup">Backup &amp; import</button>' +
        '</div>' +
        '<div class="lr-lists-modal-body" data-body></div>' +
        '<div class="lr-lists-modal-footer">' +
          '<span class="lr-lists-meta">... = Rename - Duplicate - Export - Delete</span>' +
          '<button type="button" class="lr-lists-btn" data-act="close">Close</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);
    var body = overlay.querySelector('[data-body]');
    var currentTab = tab || 'lists';

    function setTab(name) {
      currentTab = name;
      overlay.querySelectorAll('.lr-lists-tab').forEach(function(btn) {
        btn.classList.toggle('is-active', btn.getAttribute('data-tab') === name);
      });
      if (name === 'backup') renderBackup();
      else renderLists(name === 'recent');
    }

    function renderLists(recentOnly) {
      var rows = Store.getLists();
      if (recentOnly) {
        rows = rows.filter(function(list) { return !!list.lastUsedAt; });
      }
      if (!rows.length) {
        body.innerHTML = '<div class="lr-lists-empty">No lists yet. Create one or save from the text box.</div>';
        return;
      }
      var data = Store.load();
      var remind = !data.prefs.lastExportAt && rows.length >= 2;
      body.innerHTML = rows.map(function(list) {
        return '<div class="lr-lists-manage-item" data-id="' + escapeHtml(list.id) + '">' +
          '<div><strong>' + escapeHtml(list.name) + '</strong>' +
          '<div class="lr-lists-meta">' + list.items.length + ' items' +
          (list.lastUsedTool ? ' - ' + toolLabel(list.lastUsedTool) : '') +
          (list.lastUsedAt ? ' - ' + relativeTime(list.lastUsedAt) : '') +
          '</div></div>' +
          '<div class="lr-lists-manage-actions">' +
            '<button type="button" class="lr-lists-btn" data-act="use">Use in ▾</button>' +
            '<button type="button" class="lr-lists-btn" data-act="edit">Edit</button>' +
            '<button type="button" class="lr-lists-btn" data-act="more">...</button>' +
          '</div></div>';
      }).join('') +
      '<div class="lr-lists-meta" style="margin-top:0.75rem;">"Use in ▾" opens the list in:</div>' +
      '<div class="lr-lists-use-tools">' +
        '<a href="' + TOOL_PATHS.list_randomizer + '">List Randomizer</a>' +
        '<a href="' + TOOL_PATHS.random_team_generator + '">Random Team Generator</a>' +
        '<a href="' + TOOL_PATHS.spin_the_wheel + '">Spin the Wheel</a>' +
      '</div>' +
      (remind
        ? '<div class="lr-lists-alert">Last backup: never. Lists can\'t sync to your other devices yet. <a href="#" data-act="goto-backup">Export backup (.json)</a></div>'
        : '<div class="lr-lists-alert">Lists live in this browser only. They don\'t sync to your other devices yet. To move them, use Backup &amp; import.</div>');

      body.querySelectorAll('.lr-lists-manage-item').forEach(function(row) {
        var id = row.getAttribute('data-id');
        row.querySelector('[data-act="edit"]').addEventListener('click', function() {
          closeOverlay();
          openEditor(state, id);
        });
        row.querySelector('[data-act="use"]').addEventListener('click', function(e) {
          e.stopPropagation();
          showUseMenu(row.querySelector('[data-act="use"]'), id, state);
        });
        row.querySelector('[data-act="more"]').addEventListener('click', function(e) {
          e.stopPropagation();
          showMoreMenu(row.querySelector('[data-act="more"]'), id, state);
        });
      });
      var gotoBackup = body.querySelector('[data-act="goto-backup"]');
      if (gotoBackup) {
        gotoBackup.addEventListener('click', function(e) {
          e.preventDefault();
          setTab('backup');
        });
      }
    }

    function renderBackup() {
      body.innerHTML =
        '<h4 style="margin:0 0 0.55rem;">Export</h4>' +
        '<div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-bottom:1rem;">' +
          '<button type="button" class="lr-lists-btn lr-lists-btn-primary" data-act="export-all"> Backup everything (.json)</button>' +
          '<button type="button" class="lr-lists-btn" data-act="copy-one">Copy one list as text</button>' +
        '</div>' +
        '<h4 style="margin:0 0 0.55rem;">Import</h4>' +
        '<div class="lr-lists-dropzone" data-drop>Drop a LetsRandomize backup (.json) or .txt here - or <a href="#" data-act="choose">choose a file</a>.</div>' +
        '<input type="file" accept=".json,.txt,text/plain,application/json" hidden data-file>' +
        '<div data-import-preview></div>' +
        '<p class="lr-lists-privacy" style="margin-top:0.85rem;">Files are read on this device and never uploaded.</p>' +
        '<div style="margin-top:1rem;"><button type="button" class="lr-lists-btn lr-lists-btn-danger" data-act="delete-all">Delete all lists on this device...</button></div>';

      body.querySelector('[data-act="export-all"]').addEventListener('click', function() {
        downloadBackup();
      });
      body.querySelector('[data-act="copy-one"]').addEventListener('click', function() {
        var lists = Store.getLists();
        if (!lists.length) { toast('No lists to copy.'); return; }
        var pick = lists[0];
        var name = window.prompt('Copy which list name?', pick.name);
        if (!name) return;
        var match = lists.filter(function(l) { return l.name === name; })[0] || pick;
        var text = match.items.join('\n');
        if (root.App && root.App.copyToClipboard) root.App.copyToClipboard(text);
        else toast('Copied');
      });
      var fileInput = body.querySelector('[data-file]');
      body.querySelector('[data-act="choose"]').addEventListener('click', function(e) {
        e.preventDefault();
        fileInput.click();
      });
      fileInput.addEventListener('change', function() {
        if (fileInput.files && fileInput.files[0]) handleImportFile(fileInput.files[0], body.querySelector('[data-import-preview]'), state);
      });
      var drop = body.querySelector('[data-drop]');
      drop.addEventListener('dragover', function(e) {
        e.preventDefault();
        drop.classList.add('is-dragover');
      });
      drop.addEventListener('dragleave', function() { drop.classList.remove('is-dragover'); });
      drop.addEventListener('drop', function(e) {
        e.preventDefault();
        drop.classList.remove('is-dragover');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          handleImportFile(e.dataTransfer.files[0], body.querySelector('[data-import-preview]'), state);
        }
      });
      body.querySelector('[data-act="delete-all"]').addEventListener('click', function() {
        if (!window.confirm('Delete ALL saved lists on this device? Export a backup first if you need them.')) return;
        Store.clearAll();
        toast('All lists deleted from this browser');
        setTab('lists');
      });
    }

    overlay.querySelectorAll('.lr-lists-tab').forEach(function(btn) {
      btn.addEventListener('click', function() { setTab(btn.getAttribute('data-tab')); });
    });
    overlay.querySelector('[data-act="new"]').addEventListener('click', function() {
      closeOverlay();
      openEditor(state, null);
    });
    overlay.querySelector('[data-act="close"]').addEventListener('click', closeOverlay);
    overlay.addEventListener('click', function(e) {
      if (e.target === overlay) closeOverlay();
    });
    setTab(currentTab);
  }

  function showUseMenu(anchor, id, state) {
    closeAllPopovers();
    var menu = document.createElement('div');
    menu.className = 'lr-lists-menu';
    menu.innerHTML =
      '<button type="button" data-tool="list_randomizer">List Randomizer</button>' +
      '<button type="button" data-tool="random_team_generator">Random Team Generator</button>' +
      '<button type="button" data-tool="spin_the_wheel">Spin the Wheel</button>';
    document.body.appendChild(menu);
    openPopovers.push(menu);
    var rect = anchor.getBoundingClientRect();
    menu.style.left = Math.min(rect.left, window.innerWidth - 180) + 'px';
    menu.style.top = (rect.bottom + 4 + window.scrollY) + 'px';
    menu.querySelectorAll('button').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var tool = btn.getAttribute('data-tool');
        var list = Store.getById(id);
        if (!list) return;
        if (tool === state.toolName) {
          loadListIntoTool(state, list, { track: true });
          closeOverlay();
          closeAllPopovers();
          return;
        }
        try {
          sessionStorage.setItem('lr_lists_autoload', JSON.stringify({ id: id, tool: tool }));
        } catch (e) {}
        window.location.href = TOOL_PATHS[tool];
      });
    });
  }

  function showMoreMenu(anchor, id, state) {
    closeAllPopovers();
    var menu = document.createElement('div');
    menu.className = 'lr-lists-menu';
    menu.innerHTML =
      '<button type="button" data-act="rename">Rename</button>' +
      '<button type="button" data-act="duplicate">Duplicate</button>' +
      '<button type="button" data-act="export">Export</button>' +
      '<button type="button" class="danger" data-act="delete">Delete</button>';
    document.body.appendChild(menu);
    openPopovers.push(menu);
    var rect = anchor.getBoundingClientRect();
    menu.style.left = Math.min(rect.left, window.innerWidth - 180) + 'px';
    menu.style.top = (rect.bottom + 4 + window.scrollY) + 'px';
    menu.querySelector('[data-act="rename"]').addEventListener('click', function() {
      var list = Store.getById(id);
      var name = window.prompt('Rename list', list.name);
      if (!name) return;
      Store.updateList(id, { name: name, items: list.items });
      closeAllPopovers();
      openManager(state, 'lists');
    });
    menu.querySelector('[data-act="duplicate"]').addEventListener('click', function() {
      Store.duplicateList(id);
      toast('Duplicated');
      closeAllPopovers();
      openManager(state, 'lists');
    });
    menu.querySelector('[data-act="export"]').addEventListener('click', function() {
      var list = Store.getById(id);
      downloadText(list.name.replace(/[^\w\-]+/g, '_') + '.txt', list.items.join('\n'));
      closeAllPopovers();
    });
    menu.querySelector('[data-act="delete"]').addEventListener('click', function() {
      if (!window.confirm('Delete this list from this browser?')) return;
      Store.deleteList(id);
      track('list_deleted', {
        tool_name: state.toolName,
        list_count_bucket: listCountBucket(Store.getLists().length)
      });
      toast('List deleted');
      closeAllPopovers();
      openManager(state, 'lists');
    });
  }

  function downloadBackup() {
    if (!Store.getLists().length) {
      toast('No lists to export.');
      return;
    }
    if (!window.confirm('The download contains your list names and entries as plain text. Continue?')) return;
    var payload = Store.exportJSON();
    downloadText('letsrandomize-lists-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(payload, null, 2));
    track('lists_exported', {
      list_count_bucket: listCountBucket(payload.lists.length),
      tool_name: 'my_lists'
    });
    toast('Backup downloaded');
  }

  function downloadText(filename, text) {
    var blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function() {
      URL.revokeObjectURL(url);
      a.parentNode.removeChild(a);
    }, 0);
  }

  function handleImportFile(file, previewHost, state) {
    var reader = new FileReader();
    reader.onload = function() {
      var text = String(reader.result || '');
      try {
        if (/\.txt$/i.test(file.name) || (!/^\s*\{/.test(text) && text.indexOf('\n') !== -1)) {
          var items = parseTextarea(text);
          previewHost.innerHTML =
            '<div class="lr-lists-import-preview"><div class="lr-lists-import-row">' +
            '<div><strong>Text file</strong><div class="lr-lists-meta">' + items.length + ' entries - will create one list</div></div>' +
            '<button type="button" class="lr-lists-btn lr-lists-btn-primary" data-act="import-text">Import</button></div></div>';
          previewHost.querySelector('[data-act="import-text"]').addEventListener('click', function() {
            var list = Store.createList(file.name.replace(/\.txt$/i, '') || suggestName(items), items, { toolName: state.toolName });
            track('lists_imported', { list_count_bucket: '1', import_result: 'ok' });
            toast('Imported 1 list');
            loadListIntoTool(state, list, { track: true });
            closeOverlay();
          });
          return;
        }
        var payload = JSON.parse(text);
        if (payload.version > VERSION) {
          toast('This backup is from a newer version. Update the page, then try again.', 'error');
          track('lists_imported', { list_count_bucket: '1', import_result: 'future_version' });
          return;
        }
        var rows = Store.previewImport(payload);
        previewHost.innerHTML =
          '<div class="lr-lists-meta" style="margin:0.5rem 0;">Backup format v' + (payload.version || 1) + ' - ' + rows.length + ' lists - nothing changes until you confirm</div>' +
          '<div class="lr-lists-import-preview">' +
          rows.map(function(row, idx) {
            return '<div class="lr-lists-import-row" data-idx="' + idx + '">' +
              '<div><strong>' + escapeHtml(row.list.name) + '</strong>' +
              '<div class="lr-lists-meta">' + row.list.items.length + ' items' +
              (row.status === 'duplicate' ? ' - a list with this name already exists' : ' - <span class="lr-lists-badge">new</span>') +
              '</div></div>' +
              (row.status === 'duplicate'
                ? '<select data-action><option value="keep_both">Keep both</option><option value="replace">Replace</option><option value="skip">Skip</option></select>'
                : '<span class="lr-lists-badge">add</span><input type="hidden" data-action-value value="add">') +
              '</div>';
          }).join('') +
          '</div>' +
          '<div style="margin-top:0.75rem;display:flex;gap:0.5rem;justify-content:flex-end;">' +
            '<button type="button" class="lr-lists-btn" data-act="cancel-import">Cancel</button>' +
            '<button type="button" class="lr-lists-btn lr-lists-btn-primary" data-act="confirm-import">Import ' + rows.length + ' lists</button>' +
          '</div>';

        previewHost.querySelector('[data-act="cancel-import"]').addEventListener('click', function() {
          previewHost.innerHTML = '';
        });
        previewHost.querySelector('[data-act="confirm-import"]').addEventListener('click', function() {
          var prepared = rows.map(function(row, idx) {
            var el = previewHost.querySelector('.lr-lists-import-row[data-idx="' + idx + '"]');
            var select = el.querySelector('select[data-action]');
            var hidden = el.querySelector('[data-action-value]');
            var action = select ? select.value : (hidden ? hidden.value : 'add');
            var existing = Store.findByName(row.list.name)[0];
            return {
              list: row.list,
              action: action,
              existingId: existing ? existing.id : null
            };
          });
          var count = Store.applyImport(prepared);
          track('lists_imported', {
            list_count_bucket: listCountBucket(count),
            import_result: 'ok'
          });
          toast('Imported ' + count + ' lists');
          closeOverlay();
          openManager(state, 'lists');
        });
      } catch (err) {
        toast('Could not read that backup file.', 'error');
        track('lists_imported', { list_count_bucket: '1', import_result: 'invalid' });
      }
    };
    reader.readAsText(file);
  }

  function tryAutoload(state) {
    try {
      var raw = sessionStorage.getItem('lr_lists_autoload');
      if (!raw) return;
      var payload = JSON.parse(raw);
      sessionStorage.removeItem('lr_lists_autoload');
      if (!payload || payload.tool !== state.toolName || !payload.id) return;
      var list = Store.getById(payload.id);
      if (list) loadListIntoTool(state, list, { track: true });
    } catch (e) {}
  }

  function mount(options) {
    if (!ENABLED || typeof document === 'undefined') return null;
    var api = createMount(options || {});
    if (api) tryAutoload(api.state);
    return api;
  }

  var api = {
    ENABLED: ENABLED,
    SCHEMA: SCHEMA,
    VERSION: VERSION,
    STORAGE_KEY: STORAGE_KEY,
    store: Store,
    parseTextarea: parseTextarea,
    findDuplicateGroups: findDuplicateGroups,
    listSizeBucket: listSizeBucket,
    listCountBucket: listCountBucket,
    mount: mount,
    emptyStore: emptyStore
  };

  root.LRLists = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
