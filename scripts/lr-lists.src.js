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
  var MAX_IMPORT_BYTES = 2 * 1024 * 1024;
  var UNDO_MS = 10000;
  var RETURN_VISIT_MS = 12 * 3600 * 1000;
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

  /** Strict parse for imports: reject over-limit files instead of silent truncation. */
  function parseImportText(text) {
    var lines = String(text || '').split(/\r?\n/);
    var items = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      if (line.length > MAX_ITEM_LEN) {
        var lenErr = new Error('item_length');
        lenErr.code = 'item_length';
        lenErr.message = 'Import cancelled: an entry is longer than ' + MAX_ITEM_LEN + ' characters. Nothing was imported.';
        throw lenErr;
      }
      items.push(line);
      if (items.length > MAX_ITEMS) {
        var countErr = new Error('item_limit');
        countErr.code = 'item_limit';
        countErr.message = 'Import cancelled: text files may have at most ' + MAX_ITEMS + ' entries. Nothing was imported.';
        throw countErr;
      }
    }
    return items;
  }

  function findDuplicateGroups(items) {
    var counts = Object.create(null);
    items.forEach(function(item) {
      counts[item] = (counts[item] || 0) + 1;
    });
    return Object.keys(counts)
      .filter(function(key) { return counts[key] > 1; })
      .map(function(key) { return { value: key, count: counts[key] }; });
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function isSupportedVersion(version) {
    return typeof version === 'number' &&
      isFinite(version) &&
      version === Math.floor(version) &&
      version >= 1 &&
      version <= VERSION;
  }

  function isIntegerVersion(version) {
    return typeof version === 'number' &&
      isFinite(version) &&
      version === Math.floor(version);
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
    _baseRaw: null,
    unsupported: null,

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

    migrate: function(data, options) {
      options = options || {};
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        var bad = new Error('invalid_format');
        bad.code = 'invalid_format';
        throw bad;
      }
      var next = deepClone(data);
      if (!next.schema) next.schema = SCHEMA;
      if (next.schema !== SCHEMA) {
        var schemaErr = new Error('unsupported_schema');
        schemaErr.code = 'unsupported_schema';
        throw schemaErr;
      }
      if (next.version == null) next.version = 1;
      if (!isIntegerVersion(next.version)) {
        var verErr = new Error('invalid_version');
        verErr.code = 'invalid_version';
        throw verErr;
      }
      if (next.version > VERSION) {
        var err = new Error('future_version');
        err.code = 'future_version';
        err.data = next;
        throw err;
      }
      if (next.version < 1) {
        var oldErr = new Error('invalid_version');
        oldErr.code = 'invalid_version';
        throw oldErr;
      }
      while (next.version < VERSION) {
        next = this.migrateStep(next);
      }
      if (!Array.isArray(next.lists)) next.lists = [];
      if (!Array.isArray(next.tombstones)) next.tombstones = [];
      if (!next.prefs || typeof next.prefs !== 'object') {
        next.prefs = { backupReminderDismissedAt: null, lastExportAt: null };
      }
      if (options.strictLimits) {
        if (next.lists.length > MAX_LISTS) {
          var listLimit = new Error('limit');
          listLimit.code = 'limit';
          listLimit.message = 'Backup has more than ' + MAX_LISTS + ' lists.';
          throw listLimit;
        }
      }
      next.lists = next.lists.map(function(list) {
        if (options.strictLimits) {
          if (!list || typeof list !== 'object') {
            var rowErr = new Error('invalid_format');
            rowErr.code = 'invalid_format';
            throw rowErr;
          }
          if (Array.isArray(list.items) && list.items.length > MAX_ITEMS) {
            var itemLimit = new Error('item_limit');
            itemLimit.code = 'item_limit';
            itemLimit.message = 'A list in the backup has more than ' + MAX_ITEMS + ' items.';
            throw itemLimit;
          }
          var rawName = String(list.name == null ? '' : list.name);
          if (rawName.trim().length > MAX_NAME_LEN) {
            var nameLimit = new Error('name_limit');
            nameLimit.code = 'name_limit';
            nameLimit.message = 'A list name in the backup is longer than ' + MAX_NAME_LEN + ' characters. Import was cancelled.';
            throw nameLimit;
          }
          if (Array.isArray(list.items)) {
            for (var ii = 0; ii < list.items.length; ii++) {
              var rawItem = String(list.items[ii] == null ? '' : list.items[ii]).trim();
              if (rawItem.length > MAX_ITEM_LEN) {
                var itemLen = new Error('item_length');
                itemLen.code = 'item_length';
                itemLen.message = 'Import cancelled: an entry is longer than ' + MAX_ITEM_LEN + ' characters. Nothing was imported.';
                throw itemLen;
              }
            }
          }
        }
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
      });
      if (!options.strictLimits) {
        next.lists = next.lists.slice(0, MAX_LISTS);
      }
      next.version = VERSION;
      next.schema = SCHEMA;
      return next;
    },

    migrateStep: function(data) {
      // v0 (no version) -> v1 already handled by defaults; placeholder for future steps
      var copy = deepClone(data);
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

    invalidateCache: function() {
      this.cache = null;
      this._baseRaw = null;
    },

    load: function() {
      if (this.cache) return this.cache;
      if (this.unsupported) {
        this.cache = emptyStore();
        return this.cache;
      }
      if (!this.probe()) {
        this.cache = emptyStore();
        this._baseRaw = null;
        return this.cache;
      }
      var raw = this.readRaw();
      if (!raw) {
        this.cache = emptyStore();
        this._baseRaw = null;
        this.unsupported = null;
        return this.cache;
      }
      try {
        var parsed = JSON.parse(raw);
        this.cache = this.migrate(parsed);
        this._baseRaw = raw;
        this.unsupported = null;
        return this.cache;
      } catch (e) {
        var code = (e && e.code) || '';
        if (code === 'future_version' || /future_version/.test(String(e && e.message || e))) {
          this.saveSnapshotBeforeMigrate(raw);
          this.unsupported = {
            code: 'future_version',
            raw: raw,
            data: e.data || null
          };
          this.cache = emptyStore();
          this._baseRaw = raw;
          toast('Saved lists were created by a newer version. Original data was kept untouched - export it below or update this page.', 'error');
          return this.cache;
        }
        try {
          localStorage.setItem('lr_lists_corrupt_' + Date.now(), raw);
        } catch (ignore) {}
        this.saveSnapshotBeforeMigrate(raw);
        this.unsupported = null;
        this.cache = emptyStore();
        this._baseRaw = raw;
        toast('Saved lists looked damaged. Original data was preserved - started with an empty view. Export the preserved copy from Backup if needed.', 'error');
        return this.cache;
      }
    },

    persist: function(data) {
      if (this.unsupported) {
        var locked = new Error('unsupported_version');
        locked.code = 'unsupported_version';
        throw locked;
      }
      if (!this.probe()) {
        var blocked = new Error(this.reason || 'blocked');
        blocked.code = this.reason || 'blocked';
        throw blocked;
      }
      var currentRaw = null;
      try {
        currentRaw = localStorage.getItem(STORAGE_KEY);
      } catch (readErr) {
        this.available = false;
        this.reason = 'blocked';
        var readBlocked = new Error('blocked');
        readBlocked.code = 'blocked';
        throw readBlocked;
      }
      if (this._baseRaw != null && currentRaw !== this._baseRaw) {
        this.invalidateCache();
        var conflict = new Error('conflict');
        conflict.code = 'conflict';
        throw conflict;
      }
      var payload = JSON.stringify(data);
      try {
        localStorage.setItem(STORAGE_KEY, payload);
        this.cache = data;
        this._baseRaw = payload;
        this.unsupported = null;
        return true;
      } catch (e) {
        var code = /quota/i.test(String(e && e.name || e)) ? 'quota' : 'blocked';
        this.reason = code;
        this.available = code !== 'quota';
        this.invalidateCache();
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

    getPreservedRaw: function() {
      if (this.unsupported && this.unsupported.raw) return this.unsupported.raw;
      try {
        return localStorage.getItem(BACKUP_KEY);
      } catch (e) {
        return null;
      }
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
      var data = deepClone(this.load());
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
      return deepClone(list);
    },

    updateList: function(id, patch) {
      var data = deepClone(this.load());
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
      return deepClone(list);
    },

    markUsed: function(id, toolName) {
      return this.updateList(id, {
        lastUsedAt: nowIso(),
        lastUsedTool: toolName,
        touch: false
      });
    },

    deleteList: function(id) {
      var data = deepClone(this.load());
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
      var payload = {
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
      var metaWriteFailed = false;
      try {
        var next = deepClone(data);
        next.prefs = next.prefs || {};
        next.prefs.lastExportAt = nowIso();
        next.updatedAt = nowIso();
        this.persist(next);
      } catch (e) {
        // Export must still succeed when list data is readable.
        metaWriteFailed = true;
      }
      payload.metaWriteFailed = metaWriteFailed;
      return payload;
    },

    previewImport: function(payload) {
      var validated = validateImportPayload(payload);
      if (!validated.ok) {
        var previewErr = new Error(validated.error);
        previewErr.code = validated.error;
        previewErr.message = validated.message;
        throw previewErr;
      }
      var imported = this.migrate({
        schema: SCHEMA,
        version: validated.version,
        lists: validated.lists,
        tombstones: [],
        prefs: {}
      }, { strictLimits: true });
      return imported.lists.map(function(list) {
        var matches = Store.findByName(list.name);
        return {
          list: list,
          status: matches.length ? 'duplicate' : 'new',
          action: matches.length ? 'keep_both' : 'add',
          existingId: matches.length ? matches[0].id : null
        };
      });
    },

    applyImport: function(rows) {
      var plan = validateImportPlan(rows, this.load().lists);
      if (!plan.ok) {
        var planErr = new Error(plan.error);
        planErr.code = plan.error;
        planErr.message = plan.message;
        throw planErr;
      }
      var data = deepClone(this.load());
      var affected = 0;
      var nameCounts = Object.create(null);
      data.lists.forEach(function(list) {
        nameCounts[list.name.toLowerCase()] = (nameCounts[list.name.toLowerCase()] || 0) + 1;
      });

      function allocUniqueName(base) {
        var name = base;
        var i = 2;
        var key = name.toLowerCase();
        while (nameCounts[key]) {
          name = base + ' (' + i + ')';
          key = name.toLowerCase();
          i += 1;
        }
        nameCounts[key] = 1;
        return name;
      }

      plan.rows.forEach(function(row) {
        if (row.action === 'skip') return;
        if (row.action === 'replace' && row.existingId) {
          var idx = -1;
          for (var i = 0; i < data.lists.length; i++) {
            if (data.lists[i].id === row.existingId) { idx = i; break; }
          }
          if (idx < 0) {
            var missing = new Error('conflict');
            missing.code = 'conflict';
            missing.message = 'A list chosen for replace no longer exists.';
            throw missing;
          }
          var oldKey = data.lists[idx].name.toLowerCase();
          nameCounts[oldKey] = Math.max(0, (nameCounts[oldKey] || 1) - 1);
          data.lists[idx].name = String(row.list.name || data.lists[idx].name).trim().slice(0, MAX_NAME_LEN) || data.lists[idx].name;
          data.lists[idx].items = normalizeItems(row.list.items || []);
          data.lists[idx].updatedAt = nowIso();
          data.lists[idx].rev = (data.lists[idx].rev || 1) + 1;
          nameCounts[data.lists[idx].name.toLowerCase()] = (nameCounts[data.lists[idx].name.toLowerCase()] || 0) + 1;
          affected += 1;
          return;
        }
        var name = String(row.list.name || 'Untitled').trim().slice(0, MAX_NAME_LEN) || 'Untitled';
        if (row.action === 'keep_both' || row.action === 'add') {
          if (nameCounts[name.toLowerCase()]) name = allocUniqueName(name);
          else nameCounts[name.toLowerCase()] = 1;
        }
        data.lists.unshift({
          id: makeId(),
          name: name,
          items: normalizeItems(row.list.items || []),
          createdAt: nowIso(),
          updatedAt: nowIso(),
          lastUsedAt: null,
          lastUsedTool: null,
          sourceTool: row.list.sourceTool || null,
          rev: 1
        });
        affected += 1;
      });

      if (data.lists.length > MAX_LISTS) {
        var over = new Error('limit');
        over.code = 'limit';
        over.message = 'Import would exceed the ' + MAX_LISTS + ' list limit.';
        throw over;
      }
      data.updatedAt = nowIso();
      this.persist(data);
      return affected;
    },

    setPref: function(key, value) {
      var data = deepClone(this.load());
      data.prefs = data.prefs || {};
      data.prefs[key] = value;
      data.updatedAt = nowIso();
      this.persist(data);
    },

    clearAll: function() {
      this.persist(emptyStore());
    }
  };

  function validateImportPayload(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, error: 'invalid_format', message: 'Backup file is not a valid LetsRandomize lists JSON object.' };
    }
    if (payload.schema != null && payload.schema !== SCHEMA) {
      return { ok: false, error: 'unsupported_schema', message: 'Backup schema is not supported by this version.' };
    }
    var version = payload.version == null ? 1 : payload.version;
    if (!isIntegerVersion(version)) {
      return { ok: false, error: 'invalid_version', message: 'Backup version must be a supported integer.' };
    }
    if (version > VERSION) {
      return { ok: false, error: 'future_version', message: 'This backup is from a newer version. Update the page, then try again.' };
    }
    if (version < 1) {
      return { ok: false, error: 'invalid_version', message: 'Backup version must be a supported integer.' };
    }
    if (!Array.isArray(payload.lists)) {
      return { ok: false, error: 'invalid_format', message: 'Backup file is missing a lists array.' };
    }
    if (payload.lists.length > MAX_LISTS) {
      return { ok: false, error: 'limit', message: 'Backup has more than ' + MAX_LISTS + ' lists. Split it before importing.' };
    }
    for (var i = 0; i < payload.lists.length; i++) {
      var row = payload.lists[i];
      if (!row || typeof row !== 'object') {
        return { ok: false, error: 'invalid_format', message: 'Backup contains an invalid list entry.' };
      }
      if (!Array.isArray(row.items)) {
        return { ok: false, error: 'invalid_format', message: 'Each imported list must include an items array.' };
      }
      if (row.items.length > MAX_ITEMS) {
        return { ok: false, error: 'item_limit', message: 'A list in the backup has more than ' + MAX_ITEMS + ' items. Import was cancelled.' };
      }
      if (String(row.name == null ? '' : row.name).trim().length > MAX_NAME_LEN) {
        return { ok: false, error: 'name_limit', message: 'A list name in the backup is longer than ' + MAX_NAME_LEN + ' characters. Import was cancelled.' };
      }
      for (var j = 0; j < row.items.length; j++) {
        if (String(row.items[j] == null ? '' : row.items[j]).trim().length > MAX_ITEM_LEN) {
          return {
            ok: false,
            error: 'item_length',
            message: 'Import cancelled: an entry is longer than ' + MAX_ITEM_LEN + ' characters. Nothing was imported.'
          };
        }
      }
    }
    return { ok: true, version: version, lists: payload.lists };
  }

  function validateImportPlan(rows, currentLists) {
    if (!Array.isArray(rows)) {
      return { ok: false, error: 'invalid_format', message: 'Import plan is invalid.' };
    }
    var current = currentLists || [];
    var byId = Object.create(null);
    current.forEach(function(list) { byId[list.id] = list; });
    var replaceTargets = Object.create(null);
    var addCount = 0;
    var replaceCount = 0;
    var normalized = [];

    for (var i = 0; i < rows.length; i++) {
      var row = rows[i] || {};
      var action = row.action || 'add';
      if (action === 'skip') {
        normalized.push({ action: 'skip', list: row.list || { name: '', items: [] }, existingId: null });
        continue;
      }
      if (!row.list || !Array.isArray(row.list.items)) {
        return { ok: false, error: 'invalid_format', message: 'Import row is missing list items.' };
      }
      if (row.list.items.length > MAX_ITEMS) {
        return { ok: false, error: 'item_limit', message: 'Import cancelled: a list exceeds ' + MAX_ITEMS + ' items.' };
      }
      if (action === 'replace') {
        if (!row.existingId || !byId[row.existingId]) {
          return { ok: false, error: 'conflict', message: 'Import cancelled: replace target is missing.' };
        }
        if (replaceTargets[row.existingId]) {
          return { ok: false, error: 'conflict', message: 'Import cancelled: multiple import rows would replace the same existing list.' };
        }
        replaceTargets[row.existingId] = true;
        replaceCount += 1;
        normalized.push({ action: 'replace', list: row.list, existingId: row.existingId });
        continue;
      }
      addCount += 1;
      normalized.push({ action: action === 'keep_both' ? 'keep_both' : 'add', list: row.list, existingId: null });
    }

    var finalCount = current.length - replaceCount + addCount;
    if (finalCount > MAX_LISTS) {
      return {
        ok: false,
        error: 'limit',
        message: 'Import cancelled: result would exceed the ' + MAX_LISTS + ' list limit (' + finalCount + ' lists).'
      };
    }
    return { ok: true, rows: normalized, affected: replaceCount + addCount };
  }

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

  function attendanceSignature(items) {
    return (items || []).join('\n');
  }

  function getAttendanceKey(state) {
    if (state.source && state.source.id) return String(state.source.id);
    return 'paste:' + String(state.toolName || 'tool');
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
      var raw = JSON.parse(sessionStorage.getItem(absentKey(listId)) || '[]');
      if (Array.isArray(raw)) return raw.slice();
      if (raw && Array.isArray(raw.absent)) return raw.absent.slice();
      return [];
    } catch (e) {
      return [];
    }
  }

  function writeAbsent(listId, indexes) {
    try {
      sessionStorage.setItem(absentKey(listId), JSON.stringify(indexes || []));
    } catch (e) {}
  }

  function readAttendanceRecord(listId) {
    try {
      var raw = JSON.parse(sessionStorage.getItem(absentKey(listId)) || 'null');
      if (Array.isArray(raw)) return { signature: null, absent: raw.slice(), legacy: true };
      if (raw && typeof raw === 'object') {
        return {
          signature: typeof raw.signature === 'string' ? raw.signature : null,
          absent: Array.isArray(raw.absent) ? raw.absent.slice() : [],
          legacy: false
        };
      }
      return { signature: null, absent: [], legacy: false };
    } catch (e) {
      return { signature: null, absent: [], legacy: false };
    }
  }

  function writeAttendanceRecord(listId, signature, indexes) {
    try {
      sessionStorage.setItem(absentKey(listId), JSON.stringify({
        signature: signature || '',
        absent: indexes || []
      }));
    } catch (e) {}
  }

  function getAbsentIndexesForItems(state, items) {
    var key = getAttendanceKey(state);
    var signature = attendanceSignature(items);
    var record = readAttendanceRecord(key);
    if (record.signature != null && record.signature !== signature) {
      writeAttendanceRecord(key, signature, []);
      return [];
    }
    var absent = (record.absent || []).filter(function(idx) {
      return typeof idx === 'number' && idx >= 0 && idx < items.length;
    });
    writeAttendanceRecord(key, signature, absent);
    return absent;
  }

  function setAbsentIndexesForItems(state, items, indexes) {
    var key = getAttendanceKey(state);
    var signature = attendanceSignature(items);
    var absent = (indexes || []).filter(function(idx) {
      return typeof idx === 'number' && idx >= 0 && idx < items.length;
    });
    writeAttendanceRecord(key, signature, absent);
    return absent;
  }

  function isAttendanceExpanded(state, itemCount) {
    if (state.attendanceExpanded == null) {
      return !(itemCount > 12);
    }
    return !!state.attendanceExpanded;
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
      attendanceExpanded: null,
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
      Store.invalidateCache();
      Store.unsupported = null;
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
          var usedOk = tryMarkUsed(state.source.id, toolName);
          if (usedOk) {
            track('repeat_list_use', {
              tool_name: toolName,
              list_size_bucket: listSizeBucket((Store.getById(state.source.id) || { items: [] }).items.length)
            });
          }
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
    if (state.source) {
      var current = parseTextarea(state.textarea.value).join('\n');
      var original = (state.source.itemsText || '').trim();
      var edited = current !== original;
      state.source.edited = edited;
      if (edited) state.source.wheelTrimmed = false;
      writeSession(state.toolName, state.source);
      renderSourceBar(state);
    }
    renderAttendance(state);
  }

  function getPresentItems(state) {
    var items = parseTextarea(state.textarea.value);
    if (!state.attendanceHost) return items;
    var absent = getAbsentIndexesForItems(state, items);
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
      bits.push('<div class="lr-lists-meta">Save changes overwrites this list. Save as new list stores a separate copy and leaves the original unchanged.</div>');
      actions += '<button type="button" class="lr-lists-btn" data-src="save-changes" title="Overwrite the loaded list with these edits">Save changes</button>';
      actions += '<button type="button" class="lr-lists-btn" data-src="save-as" title="Store a separate copy. The original list stays unchanged.">Save as new list</button>';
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
      btn.addEventListener('click', function(e) {
        e.preventDefault();
        e.stopPropagation();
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
    var items = parseTextarea(state.textarea.value);
    if (!items.length) {
      state.attendanceHost.hidden = true;
      state.attendanceHost.innerHTML = '';
      return;
    }
    var absent = getAbsentIndexesForItems(state, items);
    var presentCount = items.length - absent.length;
    var expanded = isAttendanceExpanded(state, items.length);
    var title;
    if (state.source && state.source.name) {
      title = state.source.edited
        ? ('Editing "' + escapeHtml(state.source.name) + '"')
        : ('Loaded "' + escapeHtml(state.source.name) + '"');
    } else {
      title = 'Attendance for this paste';
    }
    var help = state.source && !state.source.edited
      ? 'Tap a name to mark absent for this session. The saved list is not changed.'
      : 'Tap a name to mark absent for this session. Absent names are not removed from the text box and are not saved to My Lists.';
    state.attendanceHost.hidden = false;
    state.attendanceHost.innerHTML =
      '<div class="lr-lists-attendance-header">' +
        '<div><strong>' + title + '</strong></div>' +
        '<div class="lr-lists-attendance-pills">' +
          '<span class="lr-lists-pill lr-lists-pill-present">' + presentCount + ' present</span>' +
          '<span class="lr-lists-pill lr-lists-pill-absent">' + absent.length + ' absent</span>' +
          '<button type="button" class="lr-lists-btn" data-att="all-present" style="margin-left:0.25rem;">Mark all present</button>' +
          '<button type="button" class="lr-lists-btn" data-att="toggle-roster" style="margin-left:0.25rem;">' +
            (expanded ? 'Hide names' : 'Show names') +
          '</button>' +
        '</div>' +
      '</div>' +
      '<p class="lr-lists-attendance-help">' + help + '</p>' +
      '<div class="lr-lists-attendance-grid"' + (expanded ? '' : ' hidden') + '>' +
        items.map(function(item, idx) {
          var isAbsent = absent.indexOf(idx) !== -1;
          return '<button type="button" class="lr-lists-chip' + (isAbsent ? ' is-absent' : '') + '" data-idx="' + idx + '">' +
            escapeHtml(item) + '</button>';
        }).join('') +
      '</div>';

    state.attendanceHost.querySelector('[data-att="all-present"]').addEventListener('click', function() {
      setAbsentIndexesForItems(state, items, []);
      renderAttendance(state);
    });
    state.attendanceHost.querySelector('[data-att="toggle-roster"]').addEventListener('click', function() {
      var currentItems = parseTextarea(state.textarea.value);
      state.attendanceExpanded = !isAttendanceExpanded(state, currentItems.length);
      renderAttendance(state);
    });
    state.attendanceHost.querySelectorAll('.lr-lists-chip').forEach(function(chip) {
      chip.addEventListener('click', function() {
        var idx = parseInt(chip.getAttribute('data-idx'), 10);
        var currentItems = parseTextarea(state.textarea.value);
        var next = getAbsentIndexesForItems(state, currentItems).slice();
        var pos = next.indexOf(idx);
        if (pos === -1) next.push(idx);
        else next.splice(pos, 1);
        setAbsentIndexesForItems(state, currentItems, next);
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
    var overwriteEdited = !forceNew && state.source && state.source.id && state.source.edited;
    var defaultNameValue = forceNew && state.source && state.source.name
      ? uniqueName(state.source.name + ' copy')
      : (state.source && state.source.name && !forceNew
        ? state.source.name
        : suggestName(items));
    var saveHeading = forceNew ? 'Save as a new list' : 'Save this list';
    var saveButtonLabel = forceNew ? 'Save as new list' : (overwriteEdited ? 'Update this list' : 'Save');
    var saveNote = '';
    if (forceNew && state.source && state.source.name) {
      saveNote = '<p class="lr-lists-meta">Stores a separate copy. "' + escapeHtml(state.source.name) + '" stays unchanged.</p>';
    } else if (overwriteEdited) {
      saveNote = '<p class="lr-lists-meta">Update this list overwrites "' + escapeHtml(state.source.name) + '". Save as new list keeps that list and stores a separate copy.</p>';
    }
    pop.innerHTML =
      '<h4>' + saveHeading + '</h4>' +
      saveNote +
      '<input type="text" maxlength="' + MAX_NAME_LEN + '" value="' + escapeHtml(defaultNameValue) + '" aria-label="List name">' +
      '<div class="lr-lists-popover-actions">' +
        '<button type="button" class="lr-lists-btn lr-lists-btn-primary" data-act="save">' + saveButtonLabel + '</button>' +
        (overwriteEdited ? '<button type="button" class="lr-lists-btn" data-act="save-new">Save as new list</button>' : '') +
        '<button type="button" class="lr-lists-btn" data-act="cancel">Cancel</button>' +
      '</div>' +
      '<p class="lr-lists-meta">' + duplicateSummary(items) + '</p>' +
      privacyLine();
    state.actionsHost.appendChild(pop);
    openPopovers.push(pop);
    var input = pop.querySelector('input');
    input.focus();
    input.select();

    function doSave(replaceId, asNew) {
      var creatingNew = !!forceNew || !!asNew;
      var name = input.value.trim() || suggestName(items);
      if (creatingNew && !replaceId && state.source && state.source.name && name === state.source.name) {
        name = uniqueName(state.source.name + ' copy');
        input.value = name;
      }
      try {
        requestPersist();
        var list;
        var saveKind = 'new';
        if (replaceId) {
          list = Store.updateList(replaceId, { name: name, items: items });
          saveKind = 'update';
        } else if (!creatingNew && state.source && state.source.id) {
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
        emitListSaved(list, { toolName: state.toolName, saveKind: saveKind });
        maybeBackupReminder();
      } catch (err) {
        var reason = (err && err.code) || 'blocked';
        emitListSaveFailed(state.toolName, reason);
        if (reason === 'quota') toast('Storage is full. Delete a list or export a backup first.', 'error');
        else if (reason === 'limit') toast('List limit reached (30). Delete one to save another.', 'error');
        else if (reason === 'unsupported_version') toast('Cannot overwrite lists from a newer version. Export the preserved data first.', 'error');
        else if (reason === 'conflict') toast('Lists changed in another tab. Reload and try again.', 'error');
        else toast("Can't save in this browser right now.", 'error');
      }
    }

    pop.querySelector('[data-act="save"]').addEventListener('click', function() { doSave(null); });
    var saveNewBtn = pop.querySelector('[data-act="save-new"]');
    if (saveNewBtn) {
      saveNewBtn.addEventListener('click', function() { doSave(null, true); });
    }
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
      emitListSaved(list, { toolName: state.toolName, saveKind: 'update' });
    } catch (err) {
      emitListSaveFailed(state.toolName, (err && err.code) || 'blocked');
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

  function tryMarkUsed(id, toolName) {
    try {
      Store.markUsed(id, toolName);
      return true;
    } catch (err) {
      // Auxiliary metadata write — never block loading or tool actions.
      return false;
    }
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
    tryMarkUsed(list.id, state.toolName);
    setSource(state, list);
    toast('Loaded "' + list.name + '"');
    if (opts && opts.track) {
      emitListLoaded(list, state.toolName);
      if (list.sourceTool && list.sourceTool !== state.toolName) {
        track('list_cross_tool_load', {
          source_tool: list.sourceTool,
          target_tool: state.toolName,
          list_size_bucket: listSizeBucket(list.items.length)
        });
      }
      maybeEmitReturnVisit(state.toolName, list);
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

  /* Analytics helpers — enum/bucket params only; never pass names, items, or ids. */
  function emitListSaved(list, meta) {
    track('list_saved', {
      tool_name: meta.toolName,
      list_size_bucket: listSizeBucket(list.items.length),
      list_count_bucket: listCountBucket(Store.getLists().length),
      has_duplicates: findDuplicateGroups(list.items).length ? 'yes' : 'no',
      save_kind: meta.saveKind || 'new'
    });
  }

  function emitListSaveFailed(toolName, reason) {
    track('list_save_failed', {
      tool_name: toolName,
      reason: reason || 'blocked'
    });
  }

  function emitListDeleted(toolName) {
    track('list_deleted', {
      tool_name: toolName,
      list_count_bucket: listCountBucket(Store.getLists().length)
    });
  }

  function emitListLoaded(list, toolName) {
    track('list_loaded', {
      tool_name: toolName,
      source_tool: list.sourceTool || list.lastUsedTool || 'unknown',
      target_tool: toolName,
      list_size_bucket: listSizeBucket(list.items.length)
    });
  }

  function maybeEmitReturnVisit(toolName, list) {
    try {
      var firstSeen = localStorage.getItem('lr_first_seen_at');
      if (!firstSeen) return;
      if ((Date.now() - Date.parse(firstSeen)) <= RETURN_VISIT_MS) return;
      var dayKey = 'lr_list_return_visit_' + new Date().toISOString().slice(0, 10);
      if (localStorage.getItem(dayKey)) return;
      localStorage.setItem(dayKey, '1');
      track('list_return_visit', {
        tool_name: toolName,
        list_size_bucket: listSizeBucket(list.items.length)
      });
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
    var isNew = !list;
    var overlay = document.createElement('div');
    overlay.className = 'lr-lists-overlay';
    overlay.innerHTML =
      '<div class="lr-lists-modal" role="dialog" aria-modal="true" aria-label="Edit list">' +
        '<div class="lr-lists-modal-header">' +
          '<div><h3>' + (list ? 'Edit list' : 'New list') + '</h3>' +
          '<p class="lr-lists-meta">' +
            (list
              ? 'Edit below, then click Save list. Closing without saving leaves the stored list unchanged.'
              : 'Draft only — nothing is stored until you click Save list. Cancel/Close discards this draft.') +
          '</p></div>' +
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
            '<button type="button" class="lr-lists-btn lr-lists-btn-primary" data-act="save">Save list</button> ' +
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
    var dirty = false;
    var baseline = JSON.stringify({
      name: nameInput.value.trim(),
      items: parseTextarea(itemsInput.value)
    });

    function currentDraft() {
      return {
        name: nameInput.value.trim() || 'Untitled',
        items: parseTextarea(itemsInput.value)
      };
    }

    function updateSaveState() {
      var draft = currentDraft();
      renderDup(draft.items);
      if (!currentId) {
        tip.textContent = dirty
          ? ('Unsaved draft · ' + draft.items.length + ' entries — click Save list to store it.')
          : ('Not saved yet · ' + draft.items.length + ' entries. Closing now leaves no list behind.');
        return;
      }
      tip.textContent = dirty
        ? ('Unsaved changes · ' + draft.items.length + ' entries — Save list to update the stored copy.')
        : ('All changes saved · ' + draft.items.length + ' entries.');
    }

    function markDirty() {
      var draft = currentDraft();
      dirty = JSON.stringify({ name: draft.name, items: draft.items }) !== baseline;
      updateSaveState();
    }

    function saveNow() {
      var draft = currentDraft();
      if (!draft.items.length) {
        toast('Add at least one item before saving.');
        return false;
      }
      try {
        requestPersist();
        var saved;
        var saveKind;
        if (!currentId) {
          saved = Store.createList(draft.name, draft.items, { toolName: state.toolName });
          currentId = saved.id;
          saveKind = 'new';
          isNew = false;
        } else {
          saved = Store.updateList(currentId, { name: draft.name, items: draft.items });
          saveKind = 'update';
        }
        baseline = JSON.stringify({ name: saved.name, items: saved.items });
        dirty = false;
        nameInput.value = saved.name;
        itemsInput.value = saved.items.join('\n');
        updateSaveState();
        emitListSaved(saved, { toolName: state.toolName, saveKind: saveKind });
        toast(saveKind === 'new' ? 'List saved in this browser' : 'Changes saved to this browser');
        return true;
      } catch (err) {
        var reason = (err && err.code) || 'blocked';
        emitListSaveFailed(state.toolName, reason);
        if (reason === 'quota') toast('Storage is full. Delete a list or export a backup first.', 'error');
        else if (reason === 'limit') toast('List limit reached (30). Delete one to save another.', 'error');
        else if (reason === 'unsupported_version') toast('Cannot overwrite lists from a newer version.', 'error');
        else if (reason === 'conflict') toast('Lists changed in another tab. Reload and try again.', 'error');
        else toast('Could not save list.', 'error');
        return false;
      }
    }

    function requestClose() {
      if (dirty) {
        if (!window.confirm(currentId
          ? 'Discard unsaved changes to this list?'
          : 'Discard this unsaved new list? Nothing has been stored yet.')) {
          return;
        }
      }
      closeOverlay();
    }

    function renderDup(items) {
      var groups = findDuplicateGroups(items);
      if (!groups.length) {
        dupHost.textContent = '';
        while (dupHost.firstChild) dupHost.removeChild(dupHost.firstChild);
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
        var seen = Object.create(null);
        for (var i = 0; i < next.length; i++) {
          var val = next[i];
          if (!seen[val]) { seen[val] = 1; continue; }
          seen[val] += 1;
          next[i] = val + ' (' + seen[val] + ')';
        }
        itemsInput.value = next.join('\n');
        markDirty();
      });
      dupHost.querySelector('[data-dup="remove"]').addEventListener('click', function() {
        var seen = Object.create(null);
        var next = [];
        items.forEach(function(item) {
          if (seen[item]) return;
          seen[item] = true;
          next.push(item);
        });
        itemsInput.value = next.join('\n');
        markDirty();
      });
    }

    nameInput.addEventListener('input', markDirty);
    itemsInput.addEventListener('input', markDirty);
    updateSaveState();

    overlay.addEventListener('click', function(e) {
      if (e.target === overlay) requestClose();
    });
    overlay.querySelectorAll('[data-act="close"], [data-act="close-2"]').forEach(function(btn) {
      btn.addEventListener('click', requestClose);
    });
    overlay.querySelector('[data-act="save"]').addEventListener('click', function() {
      saveNow();
    });
    var useBtn = overlay.querySelector('[data-act="use"]');
    useBtn.addEventListener('click', function() {
      if (dirty || !currentId) {
        if (!saveNow()) return;
      }
      var latest = Store.getById(currentId);
      if (latest) loadListIntoTool(state, latest, { track: true });
      closeOverlay();
    });
    var dupBtn = overlay.querySelector('[data-act="duplicate"]');
    if (dupBtn) {
      dupBtn.addEventListener('click', function() {
        if (dirty && !saveNow()) return;
        if (!currentId) return;
        try {
          var copy = Store.duplicateList(currentId);
          if (copy) {
            toast('Duplicated');
            closeOverlay();
            openEditor(state, copy.id);
          }
        } catch (err) {
          emitListSaveFailed(state.toolName, (err && err.code) || 'blocked');
          toast('Could not duplicate list.', 'error');
        }
      });
    }
    var delBtn = overlay.querySelector('[data-act="delete"]');
    if (delBtn) {
      delBtn.addEventListener('click', function() {
        if (!currentId) return;
        if (!window.confirm('Delete this list from this browser? This cannot be undone.')) return;
        try {
          Store.deleteList(currentId);
          emitListDeleted(state.toolName);
          toast('List deleted');
          closeOverlay();
        } catch (err) {
          toast('Could not delete list.', 'error');
        }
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
      var preserved = Store.getPreservedRaw();
      var locked = !!Store.unsupported;
      body.innerHTML =
        (locked
          ? '<div class="lr-lists-alert">Local data looks like a newer My Lists version. It was kept untouched and writes are blocked so this older page cannot overwrite it. Download the preserved copy, then update the page.</div>'
          : '') +
        '<h4 style="margin:0 0 0.55rem;">Export</h4>' +
        '<div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-bottom:1rem;">' +
          '<button type="button" class="lr-lists-btn lr-lists-btn-primary" data-act="export-all"> Backup everything (.json)</button>' +
          '<button type="button" class="lr-lists-btn" data-act="copy-one">Copy one list as text</button>' +
          (preserved ? '<button type="button" class="lr-lists-btn" data-act="export-preserved">Download preserved data</button>' : '') +
        '</div>' +
        '<h4 style="margin:0 0 0.55rem;">Import</h4>' +
        '<div class="lr-lists-dropzone" data-drop>Drop a LetsRandomize backup (.json) or .txt here - or <a href="#" data-act="choose">choose a file</a>.</div>' +
        '<input type="file" accept=".json,.txt,text/plain,application/json" hidden data-file>' +
        '<div data-import-preview></div>' +
        '<p class="lr-lists-privacy" style="margin-top:0.85rem;">Files are read on this device and never uploaded. Max import size: ' + Math.round(MAX_IMPORT_BYTES / (1024 * 1024)) + ' MB.</p>' +
        '<div style="margin-top:1rem;"><button type="button" class="lr-lists-btn lr-lists-btn-danger" data-act="delete-all">Delete all lists on this device...</button></div>';

      body.querySelector('[data-act="export-all"]').addEventListener('click', function() {
        downloadBackup();
      });
      var preservedBtn = body.querySelector('[data-act="export-preserved"]');
      if (preservedBtn) {
        preservedBtn.addEventListener('click', function() {
          downloadPreservedData();
        });
      }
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
        if (Store.unsupported) {
          toast('Cannot delete while newer-version data is locked. Download the preserved copy instead.', 'error');
          return;
        }
        if (!window.confirm('Delete ALL saved lists on this device? Export a backup first if you need them.')) return;
        try {
          Store.clearAll();
          toast('All lists deleted from this browser');
          setTab('lists');
        } catch (err) {
          toast('Could not delete lists.', 'error');
        }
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
      try {
        Store.deleteList(id);
        emitListDeleted(state.toolName);
        toast('List deleted');
        closeAllPopovers();
        openManager(state, 'lists');
      } catch (err) {
        toast('Could not delete list.', 'error');
      }
    });
  }

  function downloadBackup() {
    try {
      if (!Store.getLists().length) {
        toast('No lists to export.');
        return;
      }
      if (!window.confirm('The download contains your list names and entries as plain text. Continue?')) return;
      var payload = Store.exportJSON();
      var metaWriteFailed = !!payload.metaWriteFailed;
      var downloadPayload = {
        schema: payload.schema,
        version: payload.version,
        exportedAt: payload.exportedAt,
        lists: payload.lists
      };
      downloadText(
        'letsrandomize-lists-' + new Date().toISOString().slice(0, 10) + '.json',
        JSON.stringify(downloadPayload, null, 2)
      );
      track('lists_exported', {
        list_count_bucket: listCountBucket(payload.lists.length),
        tool_name: 'my_lists'
      });
      if (metaWriteFailed) {
        toast('Backup downloaded. Could not record the export time in this browser (storage full or blocked).', 'error');
      } else {
        toast('Backup downloaded');
      }
    } catch (err) {
      var reason = (err && err.code) || 'blocked';
      if (reason === 'unsupported_version') {
        toast('Cannot prepare a normal export while newer-version data is locked. Use “Download preserved data” instead.', 'error');
      } else {
        toast('Could not export lists right now. Try again or copy lists manually.', 'error');
      }
    }
  }

  function downloadPreservedData() {
    var raw = Store.getPreservedRaw();
    if (!raw) {
      toast('No preserved backup copy was found in this browser.', 'error');
      return;
    }
    downloadText('letsrandomize-lists-preserved-' + new Date().toISOString().slice(0, 10) + '.json', raw);
    toast('Preserved data downloaded');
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

  function importFailureMessage(err) {
    var code = (err && err.code) || '';
    if (code === 'future_version') return 'This backup is from a newer version. Update the page, then try again.';
    if (code === 'invalid_version') return 'Backup version must be a supported integer.';
    if (code === 'unsupported_schema') return 'Backup schema is not supported by this version.';
    if (code === 'limit') return 'Import cancelled: list limit of ' + MAX_LISTS + ' would be exceeded.';
    if (code === 'item_limit') {
      return (err && err.message) || ('Import cancelled: a list exceeds ' + MAX_ITEMS + ' items. Nothing was imported.');
    }
    if (code === 'item_length') {
      return (err && err.message) || ('Import cancelled: an entry is longer than ' + MAX_ITEM_LEN + ' characters. Nothing was imported.');
    }
    if (code === 'name_limit') {
      return (err && err.message) || ('A list name in the backup is longer than ' + MAX_NAME_LEN + ' characters. Import was cancelled.');
    }
    if (code === 'quota') return 'Import failed: browser storage is full.';
    if (code === 'conflict') return 'Import cancelled due to a conflict. Review replace choices and try again.';
    if (code === 'unsupported_version') {
      return 'Your saved lists were created by a newer version and were preserved untouched. This page cannot import or overwrite that data — download the preserved copy from Backup, or update this page first.';
    }
    if (code === 'file_too_large') return 'Import cancelled: file is larger than ' + Math.round(MAX_IMPORT_BYTES / (1024 * 1024)) + ' MB.';
    if (err && err.message && /cancelled|exceed|Backup|schema|items|replace|target|valid|Import|characters|entries/i.test(err.message) && !/^(unsupported_version|quota|blocked|limit|conflict|invalid_)/.test(err.message)) {
      return err.message;
    }
    return 'Could not import that backup file.';
  }

  function handleImportFile(file, previewHost, state) {
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      toast(importFailureMessage({ code: 'file_too_large' }), 'error');
      track('lists_imported', { list_count_bucket: '1', import_result: 'file_too_large' });
      previewHost.textContent = '';
      return;
    }
    var reader = new FileReader();
    reader.onerror = function() {
      toast('Could not read that backup file.', 'error');
      track('lists_imported', { list_count_bucket: '1', import_result: 'invalid' });
    };
    reader.onload = function() {
      var text = String(reader.result || '');
      try {
        if (/\.txt$/i.test(file.name) || (!/^\s*\{/.test(text) && text.indexOf('\n') !== -1)) {
          var items = parseImportText(text);
          if (!items.length) {
            toast('That text file has no importable entries.', 'error');
            track('lists_imported', { list_count_bucket: '1', import_result: 'invalid' });
            return;
          }
          if (Store.getLists().length >= MAX_LISTS) {
            toast(importFailureMessage({ code: 'limit' }), 'error');
            track('lists_imported', { list_count_bucket: '1', import_result: 'limit' });
            return;
          }
          while (previewHost.firstChild) previewHost.removeChild(previewHost.firstChild);
          var textPreview = document.createElement('div');
          textPreview.className = 'lr-lists-import-preview';
          var textRow = document.createElement('div');
          textRow.className = 'lr-lists-import-row';
          var textInfo = document.createElement('div');
          var textTitle = document.createElement('strong');
          textTitle.textContent = 'Text file';
          var textMeta = document.createElement('div');
          textMeta.className = 'lr-lists-meta';
          textMeta.textContent = items.length + ' entries - will create one list';
          textInfo.appendChild(textTitle);
          textInfo.appendChild(textMeta);
          var textBtn = document.createElement('button');
          textBtn.type = 'button';
          textBtn.className = 'lr-lists-btn lr-lists-btn-primary';
          textBtn.setAttribute('data-act', 'import-text');
          textBtn.textContent = 'Import';
          textRow.appendChild(textInfo);
          textRow.appendChild(textBtn);
          textPreview.appendChild(textRow);
          previewHost.appendChild(textPreview);
          textBtn.addEventListener('click', function() {
            try {
              var list = Store.createList(file.name.replace(/\.txt$/i, '') || suggestName(items), items, { toolName: state.toolName });
              track('lists_imported', { list_count_bucket: '1', import_result: 'ok' });
              toast('Imported 1 list');
              loadListIntoTool(state, list, { track: true });
              closeOverlay();
            } catch (importErr) {
              toast(importFailureMessage(importErr), 'error');
              track('lists_imported', {
                list_count_bucket: '1',
                import_result: (importErr && importErr.code) || 'failed'
              });
            }
          });
          return;
        }
        var payload;
        try {
          payload = JSON.parse(text);
        } catch (parseErr) {
          toast('Could not read that backup file.', 'error');
          track('lists_imported', { list_count_bucket: '1', import_result: 'invalid' });
          return;
        }
        var rows = Store.previewImport(payload);
        var versionLabel = String(payload.version == null ? 1 : payload.version);
        while (previewHost.firstChild) previewHost.removeChild(previewHost.firstChild);

        var meta = document.createElement('div');
        meta.className = 'lr-lists-meta';
        meta.style.margin = '0.5rem 0';
        meta.textContent = 'Backup format v' + versionLabel + ' - ' + rows.length + ' lists - nothing changes until you confirm';
        previewHost.appendChild(meta);

        var preview = document.createElement('div');
        preview.className = 'lr-lists-import-preview';
        rows.forEach(function(row, idx) {
          var rowEl = document.createElement('div');
          rowEl.className = 'lr-lists-import-row';
          rowEl.setAttribute('data-idx', String(idx));
          var info = document.createElement('div');
          var title = document.createElement('strong');
          title.textContent = row.list.name;
          var details = document.createElement('div');
          details.className = 'lr-lists-meta';
          details.textContent = row.list.items.length + ' items' +
            (row.status === 'duplicate' ? ' - a list with this name already exists' : ' - new');
          info.appendChild(title);
          info.appendChild(details);
          rowEl.appendChild(info);
          if (row.status === 'duplicate') {
            var select = document.createElement('select');
            select.setAttribute('data-action', '1');
            [['keep_both', 'Keep both'], ['replace', 'Replace'], ['skip', 'Skip']].forEach(function(opt) {
              var option = document.createElement('option');
              option.value = opt[0];
              option.textContent = opt[1];
              select.appendChild(option);
            });
            rowEl.appendChild(select);
          } else {
            var badge = document.createElement('span');
            badge.className = 'lr-lists-badge';
            badge.textContent = 'add';
            var hidden = document.createElement('input');
            hidden.type = 'hidden';
            hidden.setAttribute('data-action-value', '1');
            hidden.value = 'add';
            rowEl.appendChild(badge);
            rowEl.appendChild(hidden);
          }
          preview.appendChild(rowEl);
        });
        previewHost.appendChild(preview);

        var actions = document.createElement('div');
        actions.style.marginTop = '0.75rem';
        actions.style.display = 'flex';
        actions.style.gap = '0.5rem';
        actions.style.justifyContent = 'flex-end';
        var cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'lr-lists-btn';
        cancelBtn.setAttribute('data-act', 'cancel-import');
        cancelBtn.textContent = 'Cancel';
        var confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'lr-lists-btn lr-lists-btn-primary';
        confirmBtn.setAttribute('data-act', 'confirm-import');
        confirmBtn.textContent = 'Import ' + rows.length + ' lists';
        actions.appendChild(cancelBtn);
        actions.appendChild(confirmBtn);
        previewHost.appendChild(actions);

        cancelBtn.addEventListener('click', function() {
          while (previewHost.firstChild) previewHost.removeChild(previewHost.firstChild);
        });
        confirmBtn.addEventListener('click', function() {
          try {
            var replaceClaimed = Object.create(null);
            var prepared = rows.map(function(row, idx) {
              var el = preview.querySelector('.lr-lists-import-row[data-idx="' + idx + '"]');
              var select = el.querySelector('select[data-action]');
              var hidden = el.querySelector('[data-action-value]');
              var action = select ? select.value : (hidden ? hidden.value : 'add');
              var existingId = row.existingId || null;
              if (action === 'replace') {
                if (!existingId) {
                  var noTarget = new Error('conflict');
                  noTarget.code = 'conflict';
                  noTarget.message = 'Import cancelled: replace target is missing.';
                  throw noTarget;
                }
                if (replaceClaimed[existingId]) {
                  var dupReplace = new Error('conflict');
                  dupReplace.code = 'conflict';
                  dupReplace.message = 'Import cancelled: multiple import rows would replace the same existing list.';
                  throw dupReplace;
                }
                replaceClaimed[existingId] = true;
              }
              return {
                list: row.list,
                action: action,
                existingId: existingId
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
          } catch (confirmErr) {
            toast(importFailureMessage(confirmErr), 'error');
            track('lists_imported', {
              list_count_bucket: '1',
              import_result: (confirmErr && confirmErr.code) || 'failed'
            });
          }
        });
      } catch (err) {
        toast(importFailureMessage(err), 'error');
        track('lists_imported', {
          list_count_bucket: '1',
          import_result: (err && err.code) || 'invalid'
        });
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
    BACKUP_KEY: BACKUP_KEY,
    MAX_LISTS: MAX_LISTS,
    MAX_ITEMS: MAX_ITEMS,
    MAX_IMPORT_BYTES: MAX_IMPORT_BYTES,
    store: Store,
    parseTextarea: parseTextarea,
    parseImportText: parseImportText,
    findDuplicateGroups: findDuplicateGroups,
    listSizeBucket: listSizeBucket,
    listCountBucket: listCountBucket,
    validateImportPayload: validateImportPayload,
    validateImportPlan: validateImportPlan,
    importFailureMessage: importFailureMessage,
    tryMarkUsed: tryMarkUsed,
    emitListSaved: emitListSaved,
    emitListSaveFailed: emitListSaveFailed,
    emitListDeleted: emitListDeleted,
    emitListLoaded: emitListLoaded,
    mount: mount,
    emptyStore: emptyStore
  };

  root.LRLists = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
