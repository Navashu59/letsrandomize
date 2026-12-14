#!/usr/bin/env node
/**
 * Headless E2E for Memory Challenge MVP + GA4 hash safety + FAQ/menu regression.
 */
import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const pub = path.join(root, 'public');
const outDir = path.join(root, 'artifacts');
const shotDir = path.join(outDir, 'screenshots');
fs.mkdirSync(shotDir, { recursive: true });

const report = {
  baseCommit: null,
  tests: [],
  ga4: {
    hits: [],
    hashLeaks: [],
    duplicateLoads: false,
    blockedGa: [],
    blockedCollect: [],
    blockedScript: [],
    unblockedCollect: [],
    unblockedScript: [],
    measurementId: 'G-M7ZMBBB3WB'
  },
  seo: {},
  performance: {},
  faqMenu: {},
  errors: []
};

const GA_COLLECT_RE = /google-analytics\.com\/(?:g\/)?collect|analytics\.google\.com\/(?:g\/)?collect/;
const GA_SCRIPT_RE = /googletagmanager\.com\/gtag\/js|google-analytics\.com\/analytics\.js/;
const GA_ANY_RE = /google-analytics\.com|googletagmanager\.com|analytics\.google\.com/;
const AD_ANY_RE = /googlesyndication\.com|doubleclick\.net|googleadservices\.com|adservice\.google\.com/;

function isGaCollect(url) {
  return GA_COLLECT_RE.test(url) || /\/g\/collect/.test(url);
}
function isGaScript(url) {
  return GA_SCRIPT_RE.test(url);
}

/**
 * Firewall GA4/GTM so tests never reach production G-M7ZMBBB3WB.
 * mode:
 *   - 'abort' (default): abort all GA hosts; record blocked script+collect.
 *     Any requestfinished collect/script is a real leak → unblocked*.
 *   - 'fulfill-requestfinished-probe': fulfill locally WITHOUT recording in the
 *     route handler; only requestfinished records unblocked* — proves that path.
 */
async function installGaFirewall(contextOrPage, bucket, opts = {}) {
  const mode = opts.mode || 'abort';
  if (!bucket.blockedGa) bucket.blockedGa = [];
  if (!bucket.blockedScript) bucket.blockedScript = [];
  if (!bucket.unblockedScript) bucket.unblockedScript = [];

  // Ads are never needed for this local test and must not reach production.
  await contextOrPage.route(AD_ANY_RE, async (route) => {
    await route.abort();
  });

  await contextOrPage.route(GA_ANY_RE, async (route) => {
    const url = route.request().url();
    const collect = isGaCollect(url);
    const script = isGaScript(url);
    if (mode === 'abort') {
      bucket.blockedGa.push(url);
      report.ga4.blockedGa.push(url);
      if (collect) {
        bucket.blockedCollect.push(url);
        report.ga4.blockedCollect.push(url);
      }
      if (script) {
        bucket.blockedScript.push(url);
        report.ga4.blockedScript.push(url);
      }
      await route.abort();
      return;
    }
    // Local fulfill only — never route.continue to Google. Do not record here;
    // requestfinished must be what marks unblocked for this probe mode.
    if (script) {
      await route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: 'window.dataLayer=window.dataLayer||[];window.gtag=window.gtag||function(){window.dataLayer.push(arguments);};'
      });
      return;
    }
    // Chromium 1208 / Playwright 1.49.1 reports a locally fulfilled 204
    // no-cors collect as requestfailed, even when fetch resolves. A 200
    // response exercises the same requestfinished leak detector reliably.
    await route.fulfill({ status: 200, contentType: 'text/plain', body: 'ok' });
  });

  const onFinished = (req) => {
    const url = req.url();
    if (!GA_ANY_RE.test(url)) return;
    if (isGaCollect(url)) {
      bucket.unblockedCollect.push(url);
      report.ga4.unblockedCollect.push(url);
    }
    if (isGaScript(url)) {
      bucket.unblockedScript.push(url);
      report.ga4.unblockedScript.push(url);
    }
  };
  if (typeof contextOrPage.on === 'function') {
    contextOrPage.on('requestfinished', onFinished);
  }
}

/** Scroll below sticky header then click — avoids e2e abort when header covers CTAs. */
async function safeClick(page, selector) {
  const loc = page.locator(selector).first();
  await loc.waitFor({ state: 'attached', timeout: 15000 });
  await loc.scrollIntoViewIfNeeded();
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return;
    const header = document.querySelector('.site-header');
    const hh = header ? header.getBoundingClientRect().height : 0;
    const rect = el.getBoundingClientRect();
    const y = rect.top + window.scrollY - hh - 16;
    window.scrollTo(0, Math.max(0, y));
  }, selector);
  await loc.click({ timeout: 10000, trial: false });
}

/**
 * Scroll a mem-cell clear of the sticky header. Playwright's non-force click then
 * enforces real interactability (fails if still obscured) instead of force-masking.
 */
async function ensureCellUnobscured(page, index) {
  const sel = `.mem-cell[data-index="${index}"]`;
  const loc = page.locator(sel).first();
  await loc.waitFor({ state: 'visible', timeout: 15000 });
  await loc.scrollIntoViewIfNeeded();
  await page.evaluate((idx) => {
    const el = document.querySelector(`.mem-cell[data-index="${idx}"]`);
    if (!el) return;
    const header = document.querySelector('.site-header');
    const hh = header ? header.getBoundingClientRect().height : 0;
    const rect = el.getBoundingClientRect();
    const margin = 16;
    if (rect.top < hh + margin) {
      window.scrollTo(0, Math.max(0, window.scrollY + rect.top - hh - margin));
    }
  }, index);
}

/**
 * Click a memory cell without force. Optionally assert a wrong click actually costs a life
 * (or ends the game) so obscured/header-swallowed clicks fail immediately.
 */
async function clickMemCell(page, index, opts = {}) {
  await ensureCellUnobscured(page, index);
  const livesBefore = opts.expectLifeLoss
    ? await page.locator('#livesDisplay .mem-heart:not(.mem-heart--lost)').count()
    : null;
  // No force: Playwright refuses the click if another element (e.g. sticky header) intercepts.
  await page.locator(`.mem-cell[data-index="${index}"]`).click({ timeout: 10000 });
  if (!opts.expectLifeLoss) return;
  await page.waitForFunction((prev) => {
    const results = document.getElementById('results');
    const visible = results && results.style.display !== 'none' && results.offsetParent !== null;
    const lives = document.querySelectorAll('#livesDisplay .mem-heart:not(.mem-heart--lost)').length;
    const status = (document.getElementById('statusText') || {}).textContent || '';
    return visible || lives < prev || /Wrong|Game Over|Practice complete|Challenge complete|Rematch/i.test(status);
  }, livesBefore, { timeout: 8000 });
}

function record(name, ok, detail) {
  report.tests.push({ name, ok, detail });
  console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (detail ? ': ' + detail : ''));
}

function mime(p) {
  if (p.endsWith('.html')) return 'text/html; charset=utf-8';
  if (p.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (p.endsWith('.css')) return 'text/css; charset=utf-8';
  if (p.endsWith('.svg')) return 'image/svg+xml';
  if (p.endsWith('.png')) return 'image/png';
  if (p.endsWith('.ico')) return 'image/x-icon';
  if (p.endsWith('.json')) return 'application/json';
  if (p.endsWith('.xml')) return 'application/xml';
  return 'application/octet-stream';
}

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      if (urlPath.endsWith('/')) urlPath += 'index.html';
      const filePath = path.join(pub, urlPath.replace(/^\//, ''));
      if (!filePath.startsWith(pub)) {
        res.writeHead(403); res.end('forbidden'); return;
      }
      fs.readFile(filePath, (err, data) => {
        if (err) { res.writeHead(404); res.end('not found'); return; }
        res.writeHead(200, { 'Content-Type': mime(filePath), 'Cache-Control': 'no-store' });
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
  });
}

function attachGaCapture(page, bucket) {
  // Compatibility shim: bucket may be an array (legacy) or { hits, blockedCollect }.
  const hits = Array.isArray(bucket) ? bucket : bucket.hits;
  page.on('request', (req) => {
    const u = req.url();
    if (/google-analytics\.com\/g\/collect|googletagmanager\.com\/gtag\/js|google-analytics\.com\/collect|analytics\.google\.com/.test(u)) {
      hits.push({ url: u, method: req.method() });
    }
  });
}

function newGaBucket() {
  return {
    hits: [],
    blockedGa: [],
    blockedCollect: [],
    blockedScript: [],
    unblockedCollect: [],
    unblockedScript: []
  };
}

async function seoSnapshot(page) {
  return page.evaluate(() => {
    const abs = (href) => {
      try { return new URL(href, location.origin).pathname; } catch (e) { return href; }
    };
    return {
      title: document.title,
      description: (document.querySelector('meta[name="description"]') || {}).content || null,
      canonical: (document.querySelector('link[rel="canonical"]') || {}).href || null,
      h1: (document.querySelector('h1') || {}).textContent || null,
      h2: Array.from(document.querySelectorAll('h2')).map((h) => h.textContent.trim()),
      h3: Array.from(document.querySelectorAll('h3')).map((h) => h.textContent.trim()),
      jsonLd: Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((s) => s.textContent.trim()),
      internalLinks: Array.from(document.querySelectorAll('a[href^="/"], a[href*="letsrandomize.org"]'))
        .map((a) => abs(a.getAttribute('href')))
        .filter(Boolean)
        .sort()
    };
  });
}

async function main() {
  const { server, base } = await startServer();
  console.log('Serving', pub, 'at', base);

  // Patch memory page in-memory via init script: expose sequence for automation
  const browser = await chromium.launch({ headless: true });

  // --- SEO baseline from file (pre-runtime) ---
  const memHtml = fs.readFileSync(path.join(pub, 'tools/memory-test/index.html'), 'utf8');
  const titleM = memHtml.match(/<title>([^<]*)<\/title>/);
  const canonM = memHtml.match(/rel="canonical" href="([^"]+)"/);
  const h1M = memHtml.match(/<h1>([\s\S]*?)<\/h1>/);
  report.seo.static = {
    title: titleM && titleM[1],
    canonical: canonM && canonM[1],
    h1: h1M && h1M[1].replace(/&mdash;/g, '—').replace(/&times;/g, '×').replace(/\s+/g, ' ').trim()
  };

  // Desktop challenge flow
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const gaBucket = newGaBucket();
    const gaHits = gaBucket.hits;
    await installGaFirewall(context, gaBucket);
    attachGaCapture(page, gaBucket);

    await page.addInitScript(() => {
      // Expose sequence by wrapping after load; also stub clipboard
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (t) => { window.__copied = t; }
        }
      });
    });

    await page.goto(base + '/tools/memory-test/', { waitUntil: 'domcontentloaded' });

    // Inject sequence exposure into running game by evaluating monkeypatch after scripts
    await page.evaluate(() => {
      // Re-bind pickNextTile path: observe sequence via Mutation/flash is unreliable.
      // Patch by rewriting startGame internals is hard; instead intercept nextRound via prototype-less closure.
      // Fallback: instrument cells flash order into window.__flashLog and use that as sequence.
      window.__flashLog = [];
      const obs = new MutationObserver((muts) => {
        muts.forEach((m) => {
          if (m.type === 'attributes' && m.attributeName === 'class') {
            const el = m.target;
            if (el.classList && el.classList.contains('mem-cell--flash')) {
              const idx = parseInt(el.dataset.index, 10);
              if (!isNaN(idx)) window.__flashLog.push(idx);
            }
          }
        });
      });
      document.querySelectorAll('.mem-cell').forEach(() => {});
      // observe gameArea subtree
      const ga = document.getElementById('gameArea');
      if (ga) obs.observe(ga, { subtree: true, attributes: true, attributeFilter: ['class'] });
      window.__memGetSequenceFromFlashes = () => window.__flashLog.slice();
    });

    // Better approach: override Math? We use seeded rng. Expose via hacking LRShare after start.
    // Install a page-level helper that plays by listening to flashes each round.
    async function playLevelsUntilLivesGone(targetCompletedLevels) {
      // Play targetCompletedLevels perfectly, then burn 3 lives on next level
      for (let completed = 0; completed < targetCompletedLevels; completed++) {
        await page.waitForFunction(() => /Your turn|passed your friend's level/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
        // clear and wait for this round's flashes already done; sequence length = completed+1
        const seqLen = completed + 1;
        const seq = await page.evaluate((len) => {
          // Reconstruct from last `len` unique flash bursts: flashLog may include replays.
          // Prefer reading from cells that received flash in last show — keep last len flashes after last "Watch"
          const log = window.__flashLog || [];
          return log.slice(-len);
        }, seqLen);
        if (seq.length !== seqLen) {
          // wait a bit and retry read - flashes might still be logging
          await page.waitForTimeout(100);
        }
        const finalSeq = await page.evaluate((len) => (window.__flashLog || []).slice(-len), seqLen);
        record('seq-len-' + seqLen, finalSeq.length === seqLen, JSON.stringify(finalSeq));
        for (const idx of finalSeq) {
          await clickMemCell(page, idx);
          await page.waitForTimeout(40);
        }
        await page.waitForTimeout(850);
      }
      // Fail three times
      for (let life = 0; life < 3; life++) {
        await page.waitForFunction(() => /Your turn|Watch the pattern/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
        await page.waitForFunction(() => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
        const seqLen = targetCompletedLevels + 1;
        const seq = await page.evaluate((len) => (window.__flashLog || []).slice(-len), seqLen);
        const wrong = seq[0] === 0 ? 1 : 0;
        await clickMemCell(page, wrong, { expectLifeLoss: true });
      }
      await page.waitForSelector('#results', { state: 'visible', timeout: 10000 });
    }

    // Re-observe when grid builds
    await page.evaluate(() => {
      const wrap = () => {
        const ga = document.getElementById('gameArea');
        if (!ga) return;
        window.__flashLog = [];
        const obs = new MutationObserver((muts) => {
          muts.forEach((m) => {
            const el = m.target;
            if (el.classList && el.classList.contains('mem-cell--flash')) {
              const idx = parseInt(el.dataset.index, 10);
              if (!isNaN(idx)) window.__flashLog.push(idx);
            }
          });
        });
        obs.observe(ga, { subtree: true, attributes: true, attributeFilter: ['class'] });
      };
      wrap();
      const mo = new MutationObserver(() => wrap());
      mo.observe(document.getElementById('gameArea'), { childList: true });
    });

    // Faster path: inject test API into page by evaluating seed builder matching production
    await page.evaluate(() => {
      window.__testPlay = {
        mulberry32: window.LRShare.mulberry32,
        buildSeq(seed, length) {
          const rng = window.LRShare.mulberry32(seed >>> 0);
          const sequence = [];
          for (let n = 0; n < length; n++) {
            const available = [];
            for (let i = 0; i < 16; i++) {
              if (sequence.indexOf(i) === -1 || sequence.length >= 16) available.push(i);
            }
            sequence.push(available[Math.floor(rng() * available.length)]);
          }
          return sequence;
        }
      };
    });

    // Monkeypatch: expose runSeed by reading challenge encode after end — for live play we
    // need seed during game. Patch startGame by replacing Click handler to use known seed.
    await page.evaluate(() => {
      // Force deterministic seed for automation via temporary override of randomSeed
      window.__fixedSeed = 0x00c0ffee;
      const orig = window.LRShare.randomSeed;
      window.LRShare.randomSeed = () => window.__fixedSeed;
      window.__restoreSeed = () => { window.LRShare.randomSeed = orig; };
    });

    await safeClick(page, '#startArea');
    // Play 2 levels then die
    const seed = 0x00c0ffee;
    for (let completed = 0; completed < 2; completed++) {
      await page.waitForFunction(() => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
      const seq = await page.evaluate(({ seed, len }) => window.__testPlay.buildSeq(seed, len), { seed, len: completed + 1 });
      for (const idx of seq) {
        await clickMemCell(page, idx);
        await page.waitForTimeout(40);
      }
      await page.waitForTimeout(900);
    }
    for (let life = 0; life < 3; life++) {
      await page.waitForFunction(() => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
      const seq = await page.evaluate(({ seed, len }) => window.__testPlay.buildSeq(seed, len), { seed, len: 3 });
      const wrong = seq[0] === 0 ? 1 : 0;
      await clickMemCell(page, wrong, { expectLifeLoss: true });
    }

    await page.waitForSelector('#results', { state: 'visible' });
    const completedLevel = await page.locator('#resLevel').innerText();
    record('normal-play-result', completedLevel === '2', 'completed=' + completedLevel);

    await safeClick(page, '#challengeFriendBtn');
    await page.waitForSelector('#challengeSharePanel.is-open');
    const link = await page.inputValue('#challengeLinkInput');
    record('challenge-link-created', /#c=1\.[0-9a-z]+\.2\.\d+\.\d$/.test(link), link);
    await safeClick(page, '#copyChallengeBtn');
    const copied = await page.evaluate(() => window.__copied || '');
    record('copy-challenge-link', copied === link, copied);

    await page.screenshot({ path: path.join(shotDir, 'desktop-sender-result.png'), fullPage: false });

    const seoAfter = await seoSnapshot(page);
    report.seo.runtimeDesktop = seoAfter;
    record('seo-title', seoAfter.title === 'Sequence Memory Test Online - Remember the Tile Order', seoAfter.title);
    record('seo-canonical', seoAfter.canonical === 'https://letsrandomize.org/tools/memory-test/', seoAfter.canonical);
    record('seo-h1', /Sequence Memory Test/.test(seoAfter.h1), seoAfter.h1);

    // FAQ still works
    await safeClick(page, '.faq-question');
    const faqOpen = await page.evaluate(() => {
      const btn = document.querySelector('.faq-question');
      const ans = btn.parentElement.nextElementSibling;
      return btn.classList.contains('active') && !!ans.style.maxHeight;
    });
    record('faq-expand-memory', faqOpen, '');
    report.faqMenu.memoryFaq = faqOpen;

    // Mobile menu
    await page.setViewportSize({ width: 390, height: 844 });
    await safeClick(page, '.mobile-menu-btn');
    const menuOpen = await page.evaluate(() => document.querySelector('.site-nav').classList.contains('active'));
    record('mobile-menu-memory', menuOpen, '');
    report.faqMenu.memoryMenu = menuOpen;
    await page.setViewportSize({ width: 1280, height: 900 });

    // Friend context (fresh)
    const friend = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const fpage = await friend.newPage();
    const fGaBucket = newGaBucket();
    const fGa = fGaBucket.hits;
    await installGaFirewall(friend, fGaBucket);
    attachGaCapture(fpage, fGaBucket);
    await fpage.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (t) => { window.__copied = t; } }
      });
    });
    const hash = link.includes('#') ? '#' + link.split('#')[1] : '';
    await fpage.goto(base + '/tools/memory-test/' + hash, { waitUntil: 'domcontentloaded' });
    await fpage.waitForSelector('#challengeBanner.is-visible');
    const target = await fpage.locator('#targetDisplay').innerText();
    record('friend-target', target === '2', target);

    // Same sequence verification
    await fpage.evaluate((s) => { window.__fixedSeed = s; }, seed);
    await safeClick(fpage, '.mem-start-area');
    // Play 3 levels then die -> beat friend
    for (let completed = 0; completed < 3; completed++) {
      await fpage.waitForFunction(() => /Your turn|passed your friend's level/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
      const seq = await fpage.evaluate(({ seed, len }) => {
        const rng = window.LRShare.mulberry32(seed >>> 0);
        const sequence = [];
        for (let n = 0; n < len; n++) {
          const available = [];
          for (let i = 0; i < 16; i++) {
            if (sequence.indexOf(i) === -1 || sequence.length >= 16) available.push(i);
          }
          sequence.push(available[Math.floor(rng() * available.length)]);
        }
        return sequence;
      }, { seed, len: completed + 1 });
      for (const idx of seq) {
        await clickMemCell(fpage, idx);
        await fpage.waitForTimeout(40);
      }
      await fpage.waitForTimeout(900);
    }
    for (let life = 0; life < 3; life++) {
      await fpage.waitForFunction(() => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
      const seq = await fpage.evaluate(({ seed, len }) => {
        const rng = window.LRShare.mulberry32(seed >>> 0);
        const sequence = [];
        for (let n = 0; n < len; n++) {
          const available = [];
          for (let i = 0; i < 16; i++) {
            if (sequence.indexOf(i) === -1 || sequence.length >= 16) available.push(i);
          }
          sequence.push(available[Math.floor(rng() * available.length)]);
        }
        return sequence;
      }, { seed, len: 4 });
      const wrong = seq[0] === 0 ? 1 : 0;
      await clickMemCell(fpage, wrong, { expectLifeLoss: true });
    }
    await fpage.waitForSelector('#challengeResultBlock', { state: 'visible' });
    const you = await fpage.locator('#compareYouLevel').innerText();
    const fr = await fpage.locator('#compareFriendLevel').innerText();
    const badge = await fpage.locator('#challengeOutcomeBadge').innerText();
    record('friend-comparison', you === '3' && fr === '2' && /win/i.test(badge), `${you} vs ${fr} | ${badge}`);
    // No duplicate victory: start title should not say "You beat" AND badge also — check start title
    const startTitle = await fpage.locator('.mem-start-title').innerText();
    record('no-duplicate-victory-banner', !/you beat/i.test(startTitle), startTitle);

    // Button priority labels
    const primary = await fpage.locator('#challengeFriendBtn').innerText();
    const rematchVisible = await fpage.locator('#rematchBtn').isVisible();
    const retryVisible = await fpage.locator('#retryChallengeBtn').isVisible();
    record('button-priority', /Challenge Another Friend/i.test(primary) && rematchVisible && retryVisible, primary);

    await fpage.screenshot({ path: path.join(shotDir, 'mobile-friend-result.png'), fullPage: false });

    // Rematch fairness: force known new seed, must play before link appears
    const rematchSeed = 0x11112222;
    await fpage.evaluate((s) => {
      window.__fixedSeed = s;
      window.LRShare.randomSeed = function () { return window.__fixedSeed; };
    }, rematchSeed);
    await safeClick(fpage, '#rematchBtn');
    await fpage.waitForFunction(() => /Watch the pattern/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 10000 });
    const duringHidden = await fpage.evaluate(() => document.getElementById('results').style.display === 'none');
    const duringPanel = await fpage.locator('#challengeSharePanel').evaluate((el) => el.classList.contains('is-open'));
    record('rematch-requires-play', duringHidden && !duringPanel, 'panelDuring=' + duringPanel);

    // Complete 1 level then burn lives on rematch sequence
    await fpage.waitForFunction(() => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
    const rseq1 = await fpage.evaluate(({ seed, len }) => {
      const rng = window.LRShare.mulberry32(seed >>> 0);
      const sequence = [];
      for (let n = 0; n < len; n++) {
        const available = [];
        for (let i = 0; i < 16; i++) {
          if (sequence.indexOf(i) === -1 || sequence.length >= 16) available.push(i);
        }
        sequence.push(available[Math.floor(rng() * available.length)]);
      }
      return sequence;
    }, { seed: rematchSeed, len: 1 });
    for (const idx of rseq1) {
      await clickMemCell(fpage, idx);
      await fpage.waitForTimeout(40);
    }
    await fpage.waitForTimeout(900);
    for (let life = 0; life < 3; life++) {
      await fpage.waitForFunction(() => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
      const seq = await fpage.evaluate(({ seed, len }) => {
        const rng = window.LRShare.mulberry32(seed >>> 0);
        const sequence = [];
        for (let n = 0; n < len; n++) {
          const available = [];
          for (let i = 0; i < 16; i++) {
            if (sequence.indexOf(i) === -1 || sequence.length >= 16) available.push(i);
          }
          sequence.push(available[Math.floor(rng() * available.length)]);
        }
        return sequence;
      }, { seed: rematchSeed, len: 2 });
      const wrong = seq[0] === 0 ? 1 : 0;
      await clickMemCell(fpage, wrong, { expectLifeLoss: true });
    }
    await fpage.waitForSelector('#results', { state: 'visible', timeout: 30000 });
    const rematchPanel = await fpage.locator('#challengeSharePanel').evaluate((el) => el.classList.contains('is-open'));
    const rematchNote = await fpage.locator('#resultNote').innerText();
    const rematchLink = rematchPanel ? await fpage.inputValue('#challengeLinkInput') : '';
    const rematchStart = await fpage.locator('.mem-start-title').innerText();
    record(
      'rematch-link-after-play',
      rematchPanel && /new sequence/i.test(rematchNote) && /Rematch/i.test(rematchStart) && rematchLink.includes((0x11112222).toString(36)),
      rematchStart + ' | ' + rematchLink
    );

    // Retry practice — reopen original challenge hash and fail with known seed
    async function failChallengeRun(page, knownSeed) {
      await safeClick(page, '.mem-start-area');
      for (let life = 0; life < 3; life++) {
        await page.waitForFunction(() => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
        const seq = await page.evaluate(({ seed, len }) => {
          const rng = window.LRShare.mulberry32(seed >>> 0);
          const sequence = [];
          for (let n = 0; n < len; n++) {
            const available = [];
            for (let i = 0; i < 16; i++) {
              if (sequence.indexOf(i) === -1 || sequence.length >= 16) available.push(i);
            }
            sequence.push(available[Math.floor(rng() * available.length)]);
          }
          return sequence;
        }, { seed: knownSeed, len: 1 });
        const wrong = seq[0] === 0 ? 1 : 0;
        await clickMemCell(page, wrong, { expectLifeLoss: true });
      }
      await page.waitForSelector('#results', { state: 'visible', timeout: 15000 });
    }

    const practiceCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const ppage = await practiceCtx.newPage();
    const pGa = newGaBucket();
    await installGaFirewall(practiceCtx, pGa);
    attachGaCapture(ppage, pGa);
    await ppage.goto(base + '/tools/memory-test/' + hash, { waitUntil: 'domcontentloaded' });
    await ppage.waitForFunction(() => {
      const b = document.getElementById('challengeBanner');
      return b && b.classList.contains('is-visible');
    }, null, { timeout: 10000 });
    await failChallengeRun(ppage, seed);
    await ppage.waitForSelector('#retryChallengeBtn', { state: 'visible' });
    await ppage.locator('#retryChallengeBtn').scrollIntoViewIfNeeded();
    await ppage.evaluate(() => {
      const header = document.querySelector('.site-header');
      const hh = header ? header.getBoundingClientRect().height : 0;
      const el = document.getElementById('retryChallengeBtn');
      const y = el.getBoundingClientRect().top + window.scrollY - hh - 16;
      window.scrollTo(0, Math.max(0, y));
    });
    await safeClick(ppage, '#retryChallengeBtn');
    await ppage.waitForFunction(() => {
      const el = document.getElementById('results');
      return el && el.style.display === 'none';
    }, null, { timeout: 10000 });
    for (let life = 0; life < 3; life++) {
      await ppage.waitForFunction(() => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
      const seq = await ppage.evaluate(({ seed, len }) => {
        const rng = window.LRShare.mulberry32(seed >>> 0);
        const sequence = [];
        for (let n = 0; n < len; n++) {
          const available = [];
          for (let i = 0; i < 16; i++) {
            if (sequence.indexOf(i) === -1 || sequence.length >= 16) available.push(i);
          }
          sequence.push(available[Math.floor(rng() * available.length)]);
        }
        return sequence;
      }, { seed, len: 1 });
      const wrong = seq[0] === 0 ? 1 : 0;
      await clickMemCell(ppage, wrong, { expectLifeLoss: true });
    }
    await ppage.waitForFunction(() => {
      const note = document.getElementById('practiceNote');
      return note && note.style.display === 'block' && /practice/i.test(note.textContent || '');
    }, null, { timeout: 15000 });
    const practiceText = await ppage.locator('#practiceNote').innerText();
    record('retry-practice-label', /practice/i.test(practiceText), practiceText);

    const practiceUi = await ppage.evaluate(() => ({
      challengeHidden: document.getElementById('challengeFriendBtn').style.display === 'none',
      rematchVisible: document.getElementById('rematchBtn').style.display !== 'none',
      retryVisible: document.getElementById('retryChallengeBtn').style.display !== 'none',
      playAgainVisible: document.getElementById('playAgainBtn').style.display !== 'none',
      panelOpen: document.getElementById('challengeSharePanel').classList.contains('is-open'),
      historyHasPractice: /practice/i.test(document.getElementById('historyChips').textContent || ''),
      eligible: window.__lastCompletedEligible
    }));
    // Expose lastCompleted via temporary probe
    const eligibleProbe = await ppage.evaluate(() => {
      // Force CTA if somehow visible
      const btn = document.getElementById('challengeFriendBtn');
      btn.style.display = '';
      btn.click();
      return {
        panelOpen: document.getElementById('challengeSharePanel').classList.contains('is-open'),
        link: document.getElementById('challengeLinkInput').value || ''
      };
    });
    record('practice-hides-challenge-cta', practiceUi.challengeHidden && practiceUi.rematchVisible && practiceUi.retryVisible && practiceUi.playAgainVisible, JSON.stringify(practiceUi));
    record('practice-no-share-panel', !practiceUi.panelOpen, '');
    record('practice-history-tag', practiceUi.historyHasPractice, '');
    record('practice-cta-blocked', !eligibleProbe.panelOpen && !/#c=/.test(eligibleProbe.link), JSON.stringify(eligibleProbe));
    await ppage.screenshot({ path: path.join(shotDir, 'mobile-practice-result.png'), fullPage: false });

    // Exit to normal clears share_entry; subsequent normal events must not inherit it
    record('share-entry-after-challenge-open', await ppage.evaluate(() => window.LRShare.hasShareEntry()), '');
    await ppage.evaluate(() => {
      window.__gaEvents = [];
      var orig = window.gtag;
      window.gtag = function () {
        window.__gaEvents.push(Array.from(arguments));
        if (typeof orig === 'function') return orig.apply(this, arguments);
      };
    });
    await safeClick(ppage, '#playAgainBtn');
    await ppage.waitForTimeout(400);
    const entryCleared = await ppage.evaluate(() => !window.LRShare.hasShareEntry());
    record('share-entry-cleared-on-play-again', entryCleared, '');
    for (let i = 0; i < 8; i++) {
      if (await ppage.evaluate(() => document.getElementById('results').style.display === 'block')) break;
      try {
        await ppage.waitForFunction(() => {
          const t = (document.getElementById('statusText') || {}).textContent || '';
          const el = document.getElementById('results');
          return /Your turn/i.test(t) || !!(el && el.style.display === 'block');
        }, null, { timeout: 8000 });
      } catch (e) { break; }
      if (await ppage.evaluate(() => document.getElementById('results').style.display === 'block')) break;
      await clickMemCell(ppage, 0);
      await ppage.waitForTimeout(50);
      if (await ppage.evaluate(() => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''))) {
        await clickMemCell(ppage, 1);
      }
      await ppage.waitForTimeout(1200);
    }
    const normalEvents = await ppage.evaluate(() => (window.__gaEvents || []).filter((a) => a[0] === 'event'));
    const normalTagged = normalEvents.some((a) => a[2] && a[2].play_mode === 'normal' && a[2].share_entry === 'yes');
    const hasNormalStart = normalEvents.some((a) => a[1] === 'test_started' && a[2] && a[2].play_mode === 'normal');
    record('normal-events-no-share-entry', hasNormalStart && !normalTagged, 'events=' + normalEvents.length + ' tagged=' + normalTagged);
    await practiceCtx.close();

    // Exit-challenge from banner clears attribution without starting a game
    const exitCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const epage = await exitCtx.newPage();
    const eGa = newGaBucket();
    await installGaFirewall(exitCtx, eGa);
    await epage.goto(base + '/tools/memory-test/' + hash, { waitUntil: 'domcontentloaded' });
    await epage.waitForSelector('#challengeBanner.is-visible');
    record('share-entry-on-landing', await epage.evaluate(() => window.LRShare.hasShareEntry()), '');
    await safeClick(epage, '.lr-linkish');
    await epage.waitForTimeout(200);
    record('exit-challenge-clears-entry', await epage.evaluate(() => !window.LRShare.hasShareEntry()), '');
    record('exit-challenge-clears-banner', await epage.evaluate(() => !document.getElementById('challengeBanner').classList.contains('is-visible')), '');
    const exitHash = await epage.evaluate(() => location.hash || '');
    record('exit-challenge-clears-hash', !exitHash || exitHash === '#', exitHash);
    await epage.screenshot({ path: path.join(shotDir, 'desktop-exit-normal.png'), fullPage: false });
    await exitCtx.close();

    // Mid-game hash clear must cancel flash/input timers (no residual "Your turn!")
    {
      const midCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const midPage = await midCtx.newPage();
      const midGa = newGaBucket();
      await installGaFirewall(midCtx, midGa);
      await midPage.goto(base + '/tools/memory-test/' + hash, { waitUntil: 'domcontentloaded' });
      await midPage.waitForSelector('#challengeBanner.is-visible');
      await safeClick(midPage, '.mem-start-area');
      await midPage.waitForFunction(
        () => /Watch the pattern|Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''),
        null,
        { timeout: 15000 }
      );
      await midPage.evaluate(() => { location.hash = ''; });
      await midPage.waitForFunction(
        () => {
          const start = (document.querySelector('.mem-start-title') || {}).textContent || '';
          const banner = document.getElementById('challengeBanner');
          return /Click to Start/i.test(start) && banner && !banner.classList.contains('is-visible');
        },
        null,
        { timeout: 5000 }
      );
      await midPage.waitForTimeout(3500);
      const residual = await midPage.evaluate(() => ({
        status: (document.getElementById('statusText') || {}).textContent || '',
        start: (document.querySelector('.mem-start-title') || {}).textContent || '',
        hasGrid: !!document.querySelector('.mem-grid'),
        hasStart: !!document.querySelector('.mem-start-area')
      }));
      record(
        'hash-clear-midgame-no-residual-turn',
        residual.hasStart &&
          !residual.hasGrid &&
          /Click to start/i.test(residual.status) &&
          !/Your turn/i.test(residual.status),
        JSON.stringify(residual)
      );
      await midCtx.close();
    }

    // Malformed hash — seed sessionStorage via same-origin navigation (not addInitScript,
    // which can re-run after history.replaceState and falsely re-set the flag).
    const bad = await browser.newContext();
    const bpage = await bad.newPage();
    const bGa = newGaBucket();
    await installGaFirewall(bad, bGa);
    await bpage.goto(base + '/tools/memory-test/', { waitUntil: 'domcontentloaded' });
    await bpage.evaluate(() => {
      sessionStorage.setItem('lr_share_entry', 'yes');
      sessionStorage.setItem('lr_share_entry_tool', 'memory_test');
    });
    await bpage.goto(base + '/tools/memory-test/#c=99.bad', { waitUntil: 'domcontentloaded' });
    await bpage.waitForFunction(() => !location.hash || location.hash === '#' || !!document.querySelector('.toast'), null, { timeout: 5000 });
    await bpage.waitForTimeout(100);
    const badState = await bpage.evaluate(() => ({
      bannerHidden: !document.getElementById('challengeBanner').classList.contains('is-visible'),
      entryCleared: !window.LRShare.hasShareEntry() && sessionStorage.getItem('lr_share_entry') == null,
      hash: location.hash || '',
      toast: (document.querySelector('.toast') || {}).textContent || ''
    }));
    record('malformed-hash-fallback', badState.bannerHidden && (!badState.hash || badState.hash === '#'), badState.hash);
    record('malformed-hash-clears-share-entry', badState.entryCleared, badState.hash + '|' + badState.toast);
    await bad.close();

    // Clean URL load clears stale share_entry left in the same browser session
    const cleanCtx = await browser.newContext();
    const cpage = await cleanCtx.newPage();
    const cGa = newGaBucket();
    await installGaFirewall(cleanCtx, cGa);
    await cpage.goto(base + '/tools/memory-test/', { waitUntil: 'domcontentloaded' });
    await cpage.evaluate(() => {
      sessionStorage.setItem('lr_share_entry', 'yes');
      sessionStorage.setItem('lr_share_entry_tool', 'memory_test');
    });
    await cpage.goto(base + '/tools/memory-test/', { waitUntil: 'domcontentloaded' });
    await cpage.waitForTimeout(200);
    record('clean-load-clears-stale-share-entry', await cpage.evaluate(() => !window.LRShare.hasShareEntry() && sessionStorage.getItem('lr_share_entry') == null), '');
    await cleanCtx.close();

    // --- Round-3 regressions: visit_kind, refresh fairness, cross-tool pollution ---
    {
      const reg = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const rpage = await reg.newPage();
      const rGa = newGaBucket();
      await installGaFirewall(reg, rGa);
      attachGaCapture(rpage, rGa);
      await rpage.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (t) => { window.__copied = t; } }
        });
      });

      const chalSeed = 0x00abcdef;
      const chalGen = 0;
      const chalHash = '#c=1.' + chalSeed.toString(36) + '.2.1.0';

      await rpage.evaluate(() => {
        window.__gaEvents = [];
      });
      await rpage.goto(base + '/tools/memory-test/' + chalHash, { waitUntil: 'domcontentloaded' });
      await rpage.waitForSelector('#challengeBanner.is-visible');
      await rpage.evaluate(() => {
        window.__gaEvents = [];
        var orig = window.gtag;
        window.gtag = function () {
          window.__gaEvents.push(Array.from(arguments));
          if (typeof orig === 'function') return orig.apply(this, arguments);
        };
      });
      // Re-fire open by reload to capture visit_kind on second open
      const open1 = await rpage.evaluate(() => {
        const fp = window.LRShare.challengeFingerprint(0x00abcdef, 0);
        return {
          entry: window.LRShare.hasShareEntry(),
          tool: window.LRShare.getShareEntryTool(),
          open: localStorage.getItem('lr_chal_open_' + fp),
          title: (document.querySelector('.lr-banner-title') || {}).textContent || ''
        };
      });
      record('reg-first-open-unique', open1.open === '1' && /challenged you/i.test(open1.title), JSON.stringify(open1));

      await rpage.reload({ waitUntil: 'domcontentloaded' });
      await rpage.waitForSelector('#challengeBanner.is-visible');
      const open2 = await rpage.evaluate(() => {
        const fp = window.LRShare.challengeFingerprint(0x00abcdef, 0);
        return {
          open: localStorage.getItem('lr_chal_open_' + fp),
          events: (window.__gaEvents || []).filter((a) => a[0] === 'event' && a[1] === 'share_link_opened').map((a) => a[2])
        };
      });
      // After reload, gtag wrapper is gone — read localStorage open count + last open params via LRShare
      const open2Meta = await rpage.evaluate(() => {
        const fp = window.LRShare.challengeFingerprint(0x00abcdef, 0);
        return parseInt(localStorage.getItem('lr_chal_open_' + fp) || '0', 10);
      });
      record('reg-refresh-open-repeat', open2Meta === 2, 'open_count=' + open2Meta);

      await rpage.reload({ waitUntil: 'domcontentloaded' });
      await rpage.waitForSelector('#challengeBanner.is-visible');
      const open3Meta = await rpage.evaluate(() => {
        const fp = window.LRShare.challengeFingerprint(0x00abcdef, 0);
        return parseInt(localStorage.getItem('lr_chal_open_' + fp) || '0', 10);
      });
      record('reg-third-open-count', open3Meta === 3, 'open_count=' + open3Meta);

      // New tab in same browser profile shares localStorage → still repeat, not a new unique
      const tab2 = await reg.newPage();
      await tab2.goto(base + '/tools/memory-test/' + chalHash, { waitUntil: 'domcontentloaded' });
      await tab2.waitForSelector('#challengeBanner.is-visible');
      const tabOpen = await tab2.evaluate(() => {
        const fp = window.LRShare.challengeFingerprint(0x00abcdef, 0);
        return parseInt(localStorage.getItem('lr_chal_open_' + fp) || '0', 10);
      });
      record('reg-new-tab-repeat-open', tabOpen === 4, 'open_count=' + tabOpen);
      await tab2.close();

      // Complete fair challenge once, then reload → practice only (no challenge_started)
      await rpage.evaluate(() => {
        window.__gaEvents = [];
        var orig = window.gtag;
        window.gtag = function () {
          window.__gaEvents.push(Array.from(arguments));
          if (typeof orig === 'function') return orig.apply(this, arguments);
        };
        window.LRShare.randomSeed = function () { return 0x00abcdef; };
      });
      await safeClick(rpage, '.mem-start-area');
      for (let completed = 0; completed < 1; completed++) {
        await rpage.waitForFunction(() => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
        const seq = await rpage.evaluate(({ seed, len }) => {
          const rng = window.LRShare.mulberry32(seed >>> 0);
          const sequence = [];
          for (let n = 0; n < len; n++) {
            const available = [];
            for (let i = 0; i < 16; i++) {
              if (sequence.indexOf(i) === -1 || sequence.length >= 16) available.push(i);
            }
            sequence.push(available[Math.floor(rng() * available.length)]);
          }
          return sequence;
        }, { seed: chalSeed, len: completed + 1 });
        for (const idx of seq) {
          await clickMemCell(rpage, idx);
          await rpage.waitForTimeout(40);
        }
        await rpage.waitForTimeout(900);
      }
      for (let life = 0; life < 3; life++) {
        await rpage.waitForFunction(() => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
        const seq = await rpage.evaluate(({ seed, len }) => {
          const rng = window.LRShare.mulberry32(seed >>> 0);
          const sequence = [];
          for (let n = 0; n < len; n++) {
            const available = [];
            for (let i = 0; i < 16; i++) {
              if (sequence.indexOf(i) === -1 || sequence.length >= 16) available.push(i);
            }
            sequence.push(available[Math.floor(rng() * available.length)]);
          }
          return sequence;
        }, { seed: chalSeed, len: 2 });
        const wrong = seq[0] === 0 ? 1 : 0;
        await clickMemCell(rpage, wrong, { expectLifeLoss: true });
      }
      await rpage.waitForSelector('#results', { state: 'visible', timeout: 20000 });
      const doneMarked = await rpage.evaluate(() => window.LRShare.hasChallengeCompleted(0x00abcdef, 0));
      const startedEvents = await rpage.evaluate(() =>
        (window.__gaEvents || []).filter((a) => a[0] === 'event' && a[1] === 'challenge_started').length
      );
      record('reg-fair-complete-marks-done', doneMarked, '');
      record('reg-fair-emits-challenge-started', startedEvents >= 1, 'count=' + startedEvents);

      await rpage.reload({ waitUntil: 'domcontentloaded' });
      await rpage.waitForSelector('#challengeBanner.is-visible');
      const returnBoot = await rpage.evaluate(() => {
        window.__gaEvents = [];
        var orig = window.gtag;
        window.gtag = function () {
          window.__gaEvents.push(Array.from(arguments));
          if (typeof orig === 'function') return orig.apply(this, arguments);
        };
        return {
          title: (document.querySelector('.lr-banner-title') || {}).textContent || '',
          start: (document.querySelector('.mem-start-title') || {}).textContent || '',
          done: window.LRShare.hasChallengeCompleted(0x00abcdef, 0)
        };
      });
      record('reg-reload-practice-banner', /already played|practice only/i.test(returnBoot.title), returnBoot.title);
      record('reg-reload-practice-cta', /practice/i.test(returnBoot.start), returnBoot.start);

      await safeClick(rpage, '.mem-start-area');
      await rpage.waitForFunction(() => {
        const t = (document.getElementById('statusText') || {}).textContent || '';
        return /Watch the pattern|Your turn/i.test(t);
      }, null, { timeout: 10000 });
      const afterPracticeStart = await rpage.evaluate(() => {
        const ev = (window.__gaEvents || []).filter((a) => a[0] === 'event');
        return {
          challengeStarted: ev.filter((a) => a[1] === 'challenge_started').length,
          testStartedPractice: ev.some((a) => a[1] === 'test_started' && a[2] && a[2].play_mode === 'practice')
        };
      });
      record('reg-reload-no-challenge-started', afterPracticeStart.challengeStarted === 0, JSON.stringify(afterPracticeStart));
      record('reg-reload-starts-practice', afterPracticeStart.testStartedPractice, JSON.stringify(afterPracticeStart));

      // Finish practice quickly and ensure fair CTA stays blocked
      for (let life = 0; life < 3; life++) {
        await rpage.waitForFunction(() => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
        const seq = await rpage.evaluate(({ seed, len }) => {
          const rng = window.LRShare.mulberry32(seed >>> 0);
          const sequence = [];
          for (let n = 0; n < len; n++) {
            const available = [];
            for (let i = 0; i < 16; i++) {
              if (sequence.indexOf(i) === -1 || sequence.length >= 16) available.push(i);
            }
            sequence.push(available[Math.floor(rng() * available.length)]);
          }
          return sequence;
        }, { seed: chalSeed, len: 1 });
        const wrong = seq[0] === 0 ? 1 : 0;
        await clickMemCell(rpage, wrong, { expectLifeLoss: true });
      }
      await rpage.waitForSelector('#practiceNote', { state: 'visible', timeout: 15000 });
      const practiceBlock = await rpage.evaluate(() => {
        const btn = document.getElementById('challengeFriendBtn');
        const hidden = btn.style.display === 'none';
        btn.style.display = '';
        btn.click();
        return {
          wasHidden: hidden,
          panelOpen: document.getElementById('challengeSharePanel').classList.contains('is-open'),
          link: document.getElementById('challengeLinkInput').value || ''
        };
      });
      record('reg-reload-practice-not-forwardable', practiceBlock.wasHidden && !practiceBlock.panelOpen && !/#c=/.test(practiceBlock.link), JSON.stringify(practiceBlock));

      // Cross-tool navigation: reaction/number pages must not keep share_entry on events
      await rpage.goto(base + '/tools/reaction-time-test/', { waitUntil: 'domcontentloaded' });
      const reactionState = await rpage.evaluate(() => {
        window.__gaEvents = [];
        var orig = window.gtag;
        window.gtag = function () {
          window.__gaEvents.push(Array.from(arguments));
          if (typeof orig === 'function') return orig.apply(this, arguments);
        };
        const cleared = !window.LRAnalytics.hasActiveShareEntry();
        window.LRAnalytics.trackTestStarted('reaction_time_test', {});
        window.LRAnalytics.trackTestCompleted('reaction_time_test', 250, {});
        const ev = (window.__gaEvents || []).filter((a) => a[0] === 'event');
        const polluted = ev.some((a) => a[2] && a[2].share_entry === 'yes');
        return { cleared, polluted, playModes: ev.map((a) => (a[2] || {}).play_mode) };
      });
      record('reg-cross-tool-clears-entry', reactionState.cleared, JSON.stringify(reactionState));
      record('reg-cross-tool-no-share-entry', !reactionState.polluted, JSON.stringify(reactionState));

      await rpage.goto(base + '/tools/number-memory-test/', { waitUntil: 'domcontentloaded' });
      const numberState = await rpage.evaluate(() => {
        // Simulate sticky flag that older clients might leave
        sessionStorage.setItem('lr_share_entry', 'yes');
        sessionStorage.setItem('lr_share_entry_tool', 'memory_test');
        window.__gaEvents = [];
        var orig = window.gtag;
        window.gtag = function () {
          window.__gaEvents.push(Array.from(arguments));
          if (typeof orig === 'function') return orig.apply(this, arguments);
        };
        // Analytics already ran clear on load; re-check attach policy with forced flag
        const attach = window.LRAnalytics.shouldAttachShareEntry('test_started', { play_mode: undefined });
        window.LRAnalytics.trackTestStarted();
        window.LRAnalytics.trackTestCompleted(null, 5, {});
        const ev = (window.__gaEvents || []).filter((a) => a[0] === 'event');
        const polluted = ev.some((a) => a[2] && a[2].share_entry === 'yes');
        return { attach, polluted };
      });
      record('reg-number-page-should-not-attach', numberState.attach === false && !numberState.polluted, JSON.stringify(numberState));

      await rpage.screenshot({ path: path.join(shotDir, 'desktop-regression-cross-tool.png'), fullPage: false });
      await reg.close();
    }

    // GA4 hash leak check on friend page hits
    report.ga4.hits = fGa.concat(gaHits).slice(0, 80);
    const leak = report.ga4.hits.some((h) => /#c=/.test(h.url) || /c%3D1/.test(h.url));
    report.ga4.hashLeaks = report.ga4.hits.filter((h) => /#c=|c%3D1/.test(h.url));
    record('ga4-no-hash-in-collect', !leak, leak ? report.ga4.hashLeaks[0].url : 'clean');

    // Duplicate gtag load attempts (aborted by firewall)
    const gtagLoads = gaHits.filter((h) => /gtag\/js\?id=G-M7ZMBBB3WB/.test(h.url));
    report.ga4.duplicateLoads = gtagLoads.length > 1;
    record('ga4-single-load-sender', gtagLoads.length <= 1, 'loads=' + gtagLoads.length);

    // Negative path: abort mode — scripts must be blocked, and nothing may requestfinished.
    record(
      'ga4-zero-unblocked-collect',
      report.ga4.unblockedCollect.length === 0 && report.ga4.unblockedScript.length === 0,
      'unblocked_collect=' + report.ga4.unblockedCollect.length +
        ' unblocked_script=' + report.ga4.unblockedScript.length +
        ' blocked_ga=' + report.ga4.blockedGa.length +
        ' blocked_script=' + report.ga4.blockedScript.length
    );
    record(
      'ga4-abort-saw-script-traffic',
      report.ga4.blockedScript.length > 0 || report.ga4.blockedGa.some((u) => isGaScript(u)),
      'blocked_script=' + report.ga4.blockedScript.length + ' blocked_ga=' + report.ga4.blockedGa.length
    );

    // Positive path: fulfill locally; ONLY requestfinished may mark unblocked (route does not).
    {
      const probeBucket = newGaBucket();
      const beforeCollect = report.ga4.unblockedCollect.length;
      const beforeScript = report.ga4.unblockedScript.length;
      const probeCtx = await browser.newContext({ viewport: { width: 800, height: 600 } });
      await installGaFirewall(probeCtx, probeBucket, { mode: 'fulfill-requestfinished-probe' });
      const probePage = await probeCtx.newPage();
      const isProbeScript = (url) =>
        isGaScript(url) && /[?&]id=G-M7ZMBBB3WB(?:&|$)/.test(url);
      const collectUrl =
        'https://www.google-analytics.com/g/collect?v=2&tid=G-M7ZMBBB3WB&en=page_view&_probe=1';
      const scriptFinishedPromise = probeCtx.waitForEvent('requestfinished', {
        predicate: (req) => isProbeScript(req.url()),
        timeout: 15000
      });
      await Promise.all([
        scriptFinishedPromise,
        probePage.goto(base + '/tools/memory-test/', { waitUntil: 'domcontentloaded' })
      ]);

      const collectFinishedPromise = probeCtx.waitForEvent('requestfinished', {
        predicate: (req) => req.url() === collectUrl,
        timeout: 15000
      });
      await Promise.all([
        collectFinishedPromise,
        probePage.evaluate(async (url) => {
          // Use a bounded local request for deterministic fulfillment. The
          // requestfinished promise, not fetch resolution, is the event barrier.
          await fetch(url, { mode: 'no-cors', cache: 'no-store', keepalive: true });
        }, collectUrl)
      ]);
      const scriptFinished = probeBucket.unblockedScript.some(isProbeScript);
      const collectFinished = probeBucket.unblockedCollect.includes(collectUrl);
      record(
        'ga4-requestfinished-detects-script',
        scriptFinished,
        'unblocked_script=' + probeBucket.unblockedScript.length
      );
      record(
        'ga4-requestfinished-detects-collect',
        collectFinished,
        'unblocked_collect=' + probeBucket.unblockedCollect.length +
          ' sample=' + (probeBucket.unblockedCollect.find((url) => url === collectUrl) || '')
      );
      record(
        'ga4-leak-detector-fails-when-not-aborted',
        scriptFinished && collectFinished,
        'script=' + probeBucket.unblockedScript.length + ' collect=' + probeBucket.unblockedCollect.length
      );
      await probeCtx.close();
      // Strip probe pollution from the shared abort-mode report totals.
      report.ga4.unblockedCollect = report.ga4.unblockedCollect.slice(0, beforeCollect);
      report.ga4.unblockedScript = report.ga4.unblockedScript.slice(0, beforeScript);
    }

    // page_location from in-page config
    const loc = await page.evaluate(() => window.LRAnalytics.cleanPageLocation());
    record('ga4-clean-page-location-api', !loc.includes('#'), loc);

    await friend.close();
    await context.close();
  }

  // FAQ/menu on other pages + analytics present
  const skillPages = [
    '/tools/reaction-time-test/',
    '/tools/cps-test/',
    '/tools/number-memory-test/',
    '/tools/aim-trainer/'
  ];
  for (const p of skillPages) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const bucket = newGaBucket();
    await installGaFirewall(ctx, bucket);
    attachGaCapture(page, bucket);
    await page.goto(base + p, { waitUntil: 'domcontentloaded' });
    const hasAnalytics = await page.evaluate(() => !!window.LRAnalytics && !!window.gtag);
    record('analytics-' + p, hasAnalytics, '');
    // FAQ
    const faqSel = (await page.locator('.faq-question').count()) ? '.faq-question' : '.faq-q';
    if (await page.locator(faqSel).count()) {
      await safeClick(page, faqSel);
      await page.waitForTimeout(200);
      const ok = await page.evaluate((sel) => {
        const btn = document.querySelector(sel);
        if (!btn) return false;
        if (sel === '.faq-q') return btn.parentElement.classList.contains('open');
        // number/aim: answer is next sibling; memory-like structure may differ
        const ans = btn.nextElementSibling || (btn.parentElement && btn.parentElement.nextElementSibling);
        return btn.classList.contains('active') || (ans && ans.style && ans.style.maxHeight);
      }, faqSel);
      record('faq-' + p, ok, '');
      report.faqMenu[p] = ok;
    } else {
      record('faq-' + p, true, 'no faq controls');
    }
    if (await page.locator('.mobile-menu-btn').count()) {
      await safeClick(page, '.mobile-menu-btn');
      const open = await page.evaluate(() => document.querySelector('.site-nav').classList.contains('active'));
      record('menu-' + p, open, '');
    } else {
      record('menu-' + p, true, 'no mobile menu on page');
    }
    await page.waitForTimeout(400);
    const loads = bucket.hits.filter((h) => /gtag\/js\?id=G-M7ZMBBB3WB/.test(h.url));
    record('ga4-load-' + p, loads.length <= 1, 'loads=' + loads.length);
    record('ga4-no-unblocked-collect-' + p, report.ga4.unblockedCollect.length === 0, 'blocked=' + bucket.blockedCollect.length);
    await ctx.close();
  }

  // Performance / size
  const files = [
    'public/assets/js/lr-analytics.js',
    'public/assets/js/lr-share.js',
    'public/assets/css/lr-share.css'
  ];
  report.performance.addedBytes = {};
  let total = 0;
  for (const f of files) {
    const sz = fs.statSync(path.join(root, f)).size;
    report.performance.addedBytes[f] = sz;
    total += sz;
  }
  report.performance.addedBytesTotal = total;
  record('perf-added-js-css-under-25kb', total < 25000, 'total=' + total);

  // Final hard gate: abort-mode run must show blocked GA traffic and zero requestfinished leaks
  record(
    'ga4-final-zero-unblocked-collect',
    report.ga4.unblockedCollect.length === 0 && report.ga4.unblockedScript.length === 0,
    'unblocked_collect=' + report.ga4.unblockedCollect.length +
      ' unblocked_script=' + report.ga4.unblockedScript.length +
      ' blocked_ga=' + report.ga4.blockedGa.length
  );
  record(
    'ga4-final-abort-saw-ga-traffic',
    report.ga4.blockedGa.length > 0,
    'blocked_ga=' + report.ga4.blockedGa.length + ' blocked_script=' + report.ga4.blockedScript.length
  );

  await browser.close();
  server.close();

  const failed = report.tests.filter((t) => !t.ok);
  fs.mkdirSync(path.join(outDir, 'reports'), { recursive: true });
  fs.writeFileSync(path.join(outDir, 'reports', 'e2e-report.json'), JSON.stringify(report, null, 2));
  console.log('\nSummary:', report.tests.length - failed.length, 'passed,', failed.length, 'failed');
  if (failed.length) {
    failed.forEach((f) => console.log(' -', f.name, f.detail));
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
