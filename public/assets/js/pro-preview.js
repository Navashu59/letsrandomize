/* 38E Pro surfaces: nav pill, homepage section, tool cards, /pro/ events.
   Telemetry goes through App.trackEvent with a strict parameter whitelist.
   traffic_cohort is the experiment cohort (organic / recruited / internal_qa).
   It is not the GA4 Organic Search channel. */
(function (global) {
  'use strict';

  var DISMISS_KEY = 'lr_pro_reco_dismissed_v1';
  var DISMISS_PREFIX = 'lr_pro_promo_dismissed_';
  var COHORT_KEY = 'lr_pro_cohort_v1';
  var ONCE_KEY = 'lr_pro_once_v1';
  var DAY_MS = 24 * 60 * 60 * 1000;
  var booted = false;

  var EVENT_KEYS = {
    pro_entry_impression: ['surface', 'source_page', 'traffic_cohort'],
    pro_entry_click: ['surface', 'source_page', 'cta_id', 'traffic_cohort'],
    pro_reco_dismissed: ['source_page', 'traffic_cohort'],
    pro_page_view: ['entry_surface', 'source_tool', 'traffic_cohort'],
    pro_pricing_viewed: ['entry_surface', 'traffic_cohort'],
    pro_sandbox_cta_click: ['cta_location', 'traffic_cohort'],
    pro_optional_notify_clicked: ['location', 'signal_type', 'traffic_cohort']
  };

  var ENUMS = {
    surface: ['nav', 'home', 'tool_card'],
    traffic_cohort: ['organic', 'recruited', 'internal_qa'],
    entry_surface: ['nav', 'home', 'tool_card', 'direct', 'external'],
    source_tool: ['list-randomizer', 'random-team-generator', 'spin-the-wheel', 'random-number-generator', ''],
    cta_location: ['hero', 'pricing', 'bottom'],
    location: ['pro_page', 'sandbox'],
    signal_type: ['anonymous_demand_count_only']
  };

  var TOOL_COPY = {
    'list-randomizer': {
      kicker: 'LetsRandomize Pro · Free preview',
      title: 'Running the same list across multiple days?',
      body: 'Keep no-repeat progress after reloading, mark absent members Away without deleting them, and reuse one shared roster in Teams and Spin the Wheel.',
      cta: 'Explore Pro Preview'
    },
    'random-team-generator': {
      kicker: 'LetsRandomize Pro · Free preview',
      title: 'Splitting this roster again next time?',
      body: 'Mark absent people Away without deleting them, save team-size presets, and reuse one shared roster in Team Generator, the Wheel, and List Randomizer.',
      cta: 'Explore Pro Preview'
    },
    'spin-the-wheel': {
      kicker: 'LetsRandomize Pro · Free preview',
      title: 'Keeping a fair draw going after a refresh?',
      body: 'Carry no-repeat progress across reloads, mark people Away, present a full-screen draw, and undo the latest spin when a later action does not depend on it.',
      cta: 'Explore Pro Preview'
    },
    'random-number-generator': {
      kicker: 'LetsRandomize Pro · Free preview',
      title: 'Reusing the same ranges and rounds?',
      body: 'Save presets for the ranges and rules you repeat, keep a round going after reload, and organize those setups in workspaces for class, raffles, or standups.',
      cta: 'Explore Pro Preview'
    }
  };

  function cfg() {
    var c = global.LR_PRO_CONFIG;
    if (c === null || typeof c !== 'object' || Array.isArray(c)) {
      return { enabled: false, surfaces: {} };
    }
    return c;
  }

  function surfaceOn(name) {
    var config = cfg();
    if (config.enabled !== true) return false;
    var surfaces = config.surfaces || {};
    return surfaces[name] !== false;
  }

  function sourcePage() {
    var path = global.location && global.location.pathname ? global.location.pathname : '/';
    if (path.charAt(0) !== '/') path = '/' + path;
    return path.slice(0, 120);
  }

  function cohort() {
    var params = new URLSearchParams(global.location.search || '');
    var host = (global.location.hostname || '').toLowerCase();
    var explicit = '';
    if (params.get('lr_qa') === '1' || host === 'letsrandomize.pages.dev' || host.endsWith('.letsrandomize.pages.dev')) {
      explicit = 'internal_qa';
    } else if (params.get('utm_campaign') === 'pro_38e_recruited') {
      explicit = 'recruited';
    }
    try {
      if (explicit) global.sessionStorage.setItem(COHORT_KEY, explicit);
      var stored = global.sessionStorage.getItem(COHORT_KEY);
      if (stored === 'organic' || stored === 'recruited' || stored === 'internal_qa') return stored;
    } catch (e) {}
    return explicit || 'organic';
  }

  function allowValue(key, value) {
    if (value == null || value === '') return false;
    if (ENUMS[key]) return ENUMS[key].indexOf(value) !== -1;
    if (typeof value !== 'string') return false;
    if (value.length > 80) return false;
    if (/[@\s]/.test(value)) return false;
    if (key === 'source_page') return /^\/[a-z0-9/_-]{0,80}$/.test(value);
    return /^[a-z0-9_-]+$/.test(value);
  }

  function track(name, params) {
    var allowed = EVENT_KEYS[name];
    if (!allowed || !global.App || typeof global.App.trackEvent !== 'function') return;
    var clean = {};
    var source = params || {};
    for (var i = 0; i < allowed.length; i++) {
      var key = allowed[i];
      if (key === 'traffic_cohort') {
        clean.traffic_cohort = cohort();
        continue;
      }
      if (!allowValue(key, source[key])) continue;
      clean[key] = source[key];
    }
    if (!clean.traffic_cohort) clean.traffic_cohort = cohort();
    global.App.trackEvent(name, clean);
  }

  function once(key) {
    try {
      var map = JSON.parse(global.sessionStorage.getItem(ONCE_KEY) || '{}');
      if (map[key]) return false;
      map[key] = 1;
      global.sessionStorage.setItem(ONCE_KEY, JSON.stringify(map));
      return true;
    } catch (e) {
      return true;
    }
  }

  function watchImpression(el, payload, delay) {
    if (!el || typeof global.IntersectionObserver !== 'function') return;
    var timer = null;
    var obs = new global.IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
          if (timer) return;
          timer = global.setTimeout(function () {
            var dedupe = 'imp:' + payload.surface + ':' + payload.source_page + ':' + (payload.eventName || 'pro_entry_impression');
            if (once(dedupe)) track(payload.eventName || 'pro_entry_impression', payload);
            obs.disconnect();
          }, delay || 1000);
        } else if (timer) {
          global.clearTimeout(timer);
          timer = null;
        }
      });
    }, { threshold: [0.5] });
    obs.observe(el);
  }

  function ensureCss() {
    if (document.querySelector('link[data-lr-pro-css]')) return;
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/assets/css/pro-preview.css?v=20261218';
    link.setAttribute('data-lr-pro-css', '1');
    document.head.appendChild(link);
  }

  function mountNav() {
    if (!surfaceOn('nav')) return;
    if (document.querySelector('[data-lr-pro-mounted="nav"]')) return;
    var header = document.querySelector('.site-header');
    var nav = header && header.querySelector('.site-nav');
    var button = header && header.querySelector('.mobile-menu-btn');
    if (!header || !nav || !button) return;

    var desktop = document.createElement('a');
    desktop.href = '/pro/?entry=nav';
    desktop.className = 'nav-pro-pill nav-pro-desktop';
    desktop.setAttribute('data-lr-pro-mounted', 'nav');
    desktop.setAttribute('data-cta-id', 'nav_desktop');
    desktop.innerHTML = '<span class="nav-pro-dot" aria-hidden="true"></span> Pro Preview';

    var compact = document.createElement('a');
    compact.href = '/pro/?entry=nav';
    compact.className = 'nav-pro-pill nav-pro-compact';
    compact.setAttribute('data-lr-pro-mounted', 'nav');
    compact.setAttribute('data-cta-id', 'nav_compact');
    compact.innerHTML = '<span class="nav-pro-dot" aria-hidden="true"></span> Pro';

    var drawer = document.createElement('a');
    drawer.href = '/pro/?entry=nav';
    drawer.className = 'nav-pro-drawer';
    drawer.setAttribute('data-lr-pro-mounted', 'nav');
    drawer.setAttribute('data-cta-id', 'nav_drawer');
    drawer.innerHTML = '<span class="nav-pro-dot" aria-hidden="true"></span><span class="nav-pro-drawer-label">Pro</span><span class="nav-pro-drawer-side">Preview</span>';

    nav.appendChild(desktop);
    nav.appendChild(drawer);
    var end = document.createElement('div');
    end.className = 'header-end';
    end.setAttribute('data-lr-pro-mounted', 'nav');
    button.parentNode.insertBefore(end, button);
    end.appendChild(compact);
    end.appendChild(button);

    var visible = window.matchMedia('(max-width: 768px)').matches ? compact : desktop;
    watchImpression(visible, { surface: 'nav', source_page: sourcePage() }, 1000);
    [desktop, compact, drawer].forEach(function (link) {
      link.addEventListener('click', function () {
        track('pro_entry_click', {
          surface: 'nav',
          source_page: sourcePage(),
          cta_id: link.getAttribute('data-cta-id')
        });
      });
    });
  }

  function mountHome() {
    var section = document.getElementById('lr-pro-home');
    if (!section) return;
    if (!surfaceOn('home')) {
      section.remove();
      return;
    }
    watchImpression(section, { surface: 'home', source_page: sourcePage() }, 1000);
    section.querySelectorAll('[data-cta-id]').forEach(function (link) {
      link.addEventListener('click', function () {
        track('pro_entry_click', {
          surface: 'home',
          source_page: sourcePage(),
          cta_id: link.getAttribute('data-cta-id')
        });
      });
    });
  }

  function dismissMap() {
    try {
      var parsed = JSON.parse(localStorage.getItem(DISMISS_KEY) || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function isDismissed(tool) {
    var days = Number(cfg().dismissDays || 14);
    var map = dismissMap();
    var ts = Number(map[tool] || 0);
    if (!ts) {
      try { ts = Number(localStorage.getItem(DISMISS_PREFIX + tool) || 0); } catch (e) { ts = 0; }
    }
    if (!ts) return false;
    return (Date.now() - ts) < days * DAY_MS;
  }

  function rememberDismiss(tool) {
    var now = Date.now();
    var map = dismissMap();
    map[tool] = now;
    try {
      localStorage.setItem(DISMISS_KEY, JSON.stringify(map));
      localStorage.setItem(DISMISS_PREFIX + tool, String(now));
    } catch (e) {}
  }

  function mountToolCard() {
    var slot = document.getElementById('lr-pro-reco');
    if (!slot) return;
    var tool = slot.getAttribute('data-tool') || '';
    var copy = TOOL_COPY[tool];
    if (!surfaceOn('tools') || !copy || isDismissed(tool)) {
      slot.hidden = true;
      slot.innerHTML = '';
      return;
    }
    slot.hidden = false;
    slot.innerHTML =
      '<div class="lr-pro-reco" data-pro-surface="tool_card">' +
        '<div class="lr-pro-reco-top">' +
          '<p class="lr-pro-reco-kicker"><span class="nav-pro-dot" aria-hidden="true"></span> ' + copy.kicker + '</p>' +
          '<button type="button" class="lr-pro-reco-dismiss" aria-label="Dismiss Pro suggestion">×</button>' +
        '</div>' +
        '<p class="lr-pro-reco-title">' + copy.title + '</p>' +
        '<p class="lr-pro-reco-body">' + copy.body + '</p>' +
        '<a class="lr-pro-reco-cta" href="/pro/?entry=tool_card&amp;tool=' + tool + '">' + copy.cta + ' →</a>' +
      '</div>';
    watchImpression(slot, { surface: 'tool_card', source_page: sourcePage() }, 1000);
    var cta = slot.querySelector('.lr-pro-reco-cta');
    if (cta) {
      cta.addEventListener('click', function () {
        track('pro_entry_click', {
          surface: 'tool_card',
          source_page: sourcePage(),
          cta_id: 'tool_' + tool
        });
      });
    }
    var dismiss = slot.querySelector('.lr-pro-reco-dismiss');
    if (dismiss) {
      dismiss.addEventListener('click', function () {
        rememberDismiss(tool);
        track('pro_reco_dismissed', { source_page: sourcePage() });
        slot.hidden = true;
        slot.innerHTML = '';
      });
    }
  }

  function entrySurface() {
    var params = new URLSearchParams(global.location.search || '');
    var entry = params.get('entry') || '';
    if (ENUMS.entry_surface.indexOf(entry) !== -1 && entry !== 'external' && entry !== 'direct') return entry;
    var ref = '';
    try { ref = document.referrer || ''; } catch (e) { ref = ''; }
    if (!ref) return 'direct';
    try {
      if (new URL(ref).host === global.location.host) return 'direct';
    } catch (e2) {}
    return 'external';
  }

  function sourceTool() {
    var params = new URLSearchParams(global.location.search || '');
    var tool = params.get('tool') || '';
    return ENUMS.source_tool.indexOf(tool) !== -1 ? tool : '';
  }

  function mountProPage() {
    var page = document.querySelector('[data-lr-pro-page]');
    if (!page) return;
    var proPageEnabled = surfaceOn('proPage') === true;
    document.querySelectorAll('[data-sandbox-cta]').forEach(function (link) {
      if (proPageEnabled) {
        link.removeAttribute('hidden');
        link.removeAttribute('aria-disabled');
        link.removeAttribute('tabindex');
      } else {
        link.setAttribute('hidden', 'hidden');
        link.setAttribute('aria-disabled', 'true');
        link.setAttribute('tabindex', '-1');
      }
    });
    var entry = entrySurface();
    var tool = sourceTool();
    if (once('pro_page_view')) {
      track('pro_page_view', { entry_surface: entry, source_tool: tool });
    }
    var pricing = document.getElementById('pricing');
    if (pricing) {
      watchImpression(pricing, { eventName: 'pro_pricing_viewed', entry_surface: entry, surface: 'home', source_page: sourcePage() }, 1500);
    }
    document.querySelectorAll('[data-sandbox-cta]').forEach(function (link) {
      link.addEventListener('click', function (event) {
        if (!surfaceOn('proPage') || link.getAttribute('aria-disabled') === 'true') {
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        track('pro_sandbox_cta_click', { cta_location: link.getAttribute('data-sandbox-cta') || 'hero' });
      });
    });
    var note = document.getElementById('lp-phase-note');
    if (note && cfg().phase1Gate === false) {
      note.textContent = 'Free preview runs locally in your browser. No sign-up, email, or card is required. Cloud sync is not available yet. All 36 free tools remain free.';
    }
    page.querySelectorAll('.lp-faq-q').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var item = btn.closest('.lp-faq-item');
        if (item) item.classList.toggle('open');
      });
    });
    var tabs = page.querySelectorAll('.lp-tab');
    tabs.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-tab');
        tabs.forEach(function (other) {
          other.classList.toggle('active', other === btn);
          other.setAttribute('aria-selected', other === btn ? 'true' : 'false');
        });
        page.querySelectorAll('[data-tab-panel]').forEach(function (panel) {
          panel.hidden = panel.getAttribute('data-tab-panel') !== key;
        });
      });
    });
    var modal = document.getElementById('lp-handoff');
    function openModal() { if (modal) modal.classList.add('open'); }
    function closeModal() { if (modal) modal.classList.remove('open'); }
    document.querySelectorAll('[data-open-handoff]').forEach(function (btn) {
      btn.addEventListener('click', openModal);
    });
    var closeBtn = document.getElementById('lp-handoff-close');
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (modal) {
      modal.addEventListener('click', function (event) {
        if (event.target === modal) closeModal();
      });
    }
    var form = document.getElementById('lp-optional-form');
    if (form) {
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        if (once('notify:pro_page')) {
          track('pro_optional_notify_clicked', { location: 'pro_page', signal_type: 'anonymous_demand_count_only' });
        }
        var success = document.getElementById('lp-form-success');
        if (success) {
          success.hidden = false;
          var msg = success.querySelector('p');
          if (msg) {
            msg.textContent = 'This click is an anonymous demand count only. It is not an email subscription. No email address was collected or saved.';
          }
        }
      });
    }
  }

  function boot() {
    if (booted) return;
    booted = true;
    ensureCss();
    cohort();
    mountNav();
    mountHome();
    mountToolCard();
    mountProPage();
  }

  global.LRProPreview = { boot: boot, cohort: cohort, track: track };
})(window);
