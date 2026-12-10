#!/usr/bin/env node
/**
 * Headless E2E for Memory Challenge MVP + GA4 hash safety + FAQ/menu regression.
 */
import { chromium, devices } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const pub = path.join(root, 'public');
const outDir = path.join(root, 'artifacts');
const shotDir = path.join(outDir, 'screenshots');
fs.mkdirSync(shotDir, { recursive: true });

const report = {
  baseCommit: null,
  tests: [],
  ga4: { hits: [], hashLeaks: [], duplicateLoads: false },
  seo: {},
  performance: {},
  faqMenu: {},
  errors: []
};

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

async function playPerfectLevels(page, n) {
  for (let lvl = 0; lvl < n; lvl++) {
    await page.waitForFunction(() => {
      const t = document.getElementById('statusText');
      return t && /Your turn/i.test(t.textContent || '');
    }, null, { timeout: 20000 });
    const seq = await page.evaluate(() => {
      // sequence is closure-private; reconstruct from flash history is hard.
      // Instead expose via test hook if present, else read from cells that flashed.
      return window.__memTestSequence || null;
    });
    if (!seq) throw new Error('sequence not exposed for automation');
    for (const idx of seq) {
      await page.locator('.mem-cell').nth(idx).click();
      await page.waitForTimeout(50);
    }
    if (lvl < n - 1) {
      await page.waitForTimeout(900);
    }
  }
}

async function failOnce(page) {
  await page.waitForFunction(() => {
    const t = document.getElementById('statusText');
    return t && /Your turn/i.test(t.textContent || '');
  }, null, { timeout: 20000 });
  // click a wrong cell: any cell not first in sequence
  const wrong = await page.evaluate(() => {
    const seq = window.__memTestSequence;
    for (let i = 0; i < 16; i++) if (i !== seq[0]) return i;
    return 0;
  });
  await page.locator('.mem-cell').nth(wrong).click();
}

function attachGaCapture(page, bucket) {
  page.on('request', (req) => {
    const u = req.url();
    if (/google-analytics\.com\/g\/collect|googletagmanager\.com\/gtag\/js|google-analytics\.com\/collect/.test(u)) {
      bucket.push({ url: u, method: req.method() });
    }
  });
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
    const gaHits = [];
    attachGaCapture(page, gaHits);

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
          await page.locator(`.mem-cell[data-index="${idx}"]`).click({ force: true });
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
        await page.locator(`.mem-cell[data-index="${wrong}"]`).click({ force: true });
        await page.waitForTimeout(1100);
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

    await page.click('#startArea');
    // Play 2 levels then die
    const seed = 0x00c0ffee;
    for (let completed = 0; completed < 2; completed++) {
      await page.waitForFunction(() => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
      const seq = await page.evaluate(({ seed, len }) => window.__testPlay.buildSeq(seed, len), { seed, len: completed + 1 });
      for (const idx of seq) {
        await page.locator(`.mem-cell[data-index="${idx}"]`).click({ force: true });
        await page.waitForTimeout(40);
      }
      await page.waitForTimeout(900);
    }
    for (let life = 0; life < 3; life++) {
      await page.waitForFunction(() => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''), null, { timeout: 20000 });
      const seq = await page.evaluate(({ seed, len }) => window.__testPlay.buildSeq(seed, len), { seed, len: 3 });
      const wrong = seq[0] === 0 ? 1 : 0;
      await page.locator(`.mem-cell[data-index="${wrong}"]`).click({ force: true });
      await page.waitForTimeout(1200);
    }

    await page.waitForSelector('#results', { state: 'visible' });
    const completedLevel = await page.locator('#resLevel').innerText();
    record('normal-play-result', completedLevel === '2', 'completed=' + completedLevel);

    await page.click('#challengeFriendBtn');
    await page.waitForSelector('#challengeSharePanel.is-open');
    const link = await page.inputValue('#challengeLinkInput');
    record('challenge-link-created', /#c=1\.[0-9a-z]+\.2\.\d+\.\d$/.test(link), link);
    await page.click('#copyChallengeBtn');
    const copied = await page.evaluate(() => window.__copied || '');
    record('copy-challenge-link', copied === link, copied);

    await page.screenshot({ path: path.join(shotDir, 'desktop-sender-result.png'), fullPage: false });

    const seoAfter = await seoSnapshot(page);
    report.seo.runtimeDesktop = seoAfter;
    record('seo-title', seoAfter.title === 'Sequence Memory Test Online - Remember the Tile Order', seoAfter.title);
    record('seo-canonical', seoAfter.canonical === 'https://letsrandomize.org/tools/memory-test/', seoAfter.canonical);
    record('seo-h1', /Sequence Memory Test/.test(seoAfter.h1), seoAfter.h1);

    // FAQ still works
    const faqBtn = page.locator('.faq-question').first();
    await faqBtn.click();
    const faqOpen = await page.evaluate(() => {
      const btn = document.querySelector('.faq-question');
      const ans = btn.parentElement.nextElementSibling;
      return btn.classList.contains('active') && !!ans.style.maxHeight;
    });
    record('faq-expand-memory', faqOpen, '');
    report.faqMenu.memoryFaq = faqOpen;

    // Mobile menu
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('.mobile-menu-btn');
    const menuOpen = await page.evaluate(() => document.querySelector('.site-nav').classList.contains('active'));
    record('mobile-menu-memory', menuOpen, '');
    report.faqMenu.memoryMenu = menuOpen;
    await page.setViewportSize({ width: 1280, height: 900 });

    // Friend context (fresh)
    const friend = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const fpage = await friend.newPage();
    const fGa = [];
    attachGaCapture(fpage, fGa);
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
    await fpage.click('.mem-start-area');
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
        await fpage.locator(`.mem-cell[data-index="${idx}"]`).click({ force: true });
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
      await fpage.locator(`.mem-cell[data-index="${wrong}"]`).click({ force: true });
      await fpage.waitForTimeout(1200);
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
    await fpage.click('#rematchBtn');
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
      await fpage.locator(`.mem-cell[data-index="${idx}"]`).click({ force: true });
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
      await fpage.locator(`.mem-cell[data-index="${wrong}"]`).click({ force: true });
      await fpage.waitForTimeout(1200);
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
      await page.click('.mem-start-area');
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
        await page.locator(`.mem-cell[data-index="${wrong}"]`).click({ force: true });
        await page.waitForTimeout(1200);
      }
      await page.waitForSelector('#results', { state: 'visible', timeout: 15000 });
    }

    const practiceCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const ppage = await practiceCtx.newPage();
    await ppage.goto(base + '/tools/memory-test/' + hash, { waitUntil: 'domcontentloaded' });
    await ppage.waitForFunction(() => {
      const b = document.getElementById('challengeBanner');
      return b && b.classList.contains('is-visible');
    }, null, { timeout: 10000 });
    await failChallengeRun(ppage, seed);
    await ppage.waitForSelector('#retryChallengeBtn', { state: 'visible' });
    await ppage.click('#retryChallengeBtn');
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
      await ppage.locator(`.mem-cell[data-index="${wrong}"]`).click({ force: true });
      await ppage.waitForTimeout(1200);
    }
    await ppage.waitForSelector('#practiceNote', { state: 'visible', timeout: 10000 });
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
    await ppage.click('#playAgainBtn');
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
      await ppage.locator('.mem-cell[data-index="0"]').click({ force: true });
      await ppage.waitForTimeout(50);
      if (await ppage.evaluate(() => /Your turn/i.test((document.getElementById('statusText') || {}).textContent || ''))) {
        await ppage.locator('.mem-cell[data-index="1"]').click({ force: true });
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
    await epage.goto(base + '/tools/memory-test/' + hash, { waitUntil: 'domcontentloaded' });
    await epage.waitForSelector('#challengeBanner.is-visible');
    record('share-entry-on-landing', await epage.evaluate(() => window.LRShare.hasShareEntry()), '');
    await epage.click('.lr-linkish');
    await epage.waitForTimeout(200);
    record('exit-challenge-clears-entry', await epage.evaluate(() => !window.LRShare.hasShareEntry()), '');
    record('exit-challenge-clears-banner', await epage.evaluate(() => !document.getElementById('challengeBanner').classList.contains('is-visible')), '');
    const exitHash = await epage.evaluate(() => location.hash || '');
    record('exit-challenge-clears-hash', !exitHash || exitHash === '#', exitHash);
    await epage.screenshot({ path: path.join(shotDir, 'desktop-exit-normal.png'), fullPage: false });
    await exitCtx.close();

    // Malformed hash — seed sessionStorage via same-origin navigation (not addInitScript,
    // which can re-run after history.replaceState and falsely re-set the flag).
    const bad = await browser.newContext();
    const bpage = await bad.newPage();
    await bpage.goto(base + '/tools/memory-test/', { waitUntil: 'domcontentloaded' });
    await bpage.evaluate(() => { sessionStorage.setItem('lr_share_entry', 'yes'); });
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
    await cpage.goto(base + '/tools/memory-test/', { waitUntil: 'domcontentloaded' });
    await cpage.evaluate(() => { sessionStorage.setItem('lr_share_entry', 'yes'); });
    await cpage.goto(base + '/tools/memory-test/', { waitUntil: 'domcontentloaded' });
    await cpage.waitForTimeout(200);
    record('clean-load-clears-stale-share-entry', await cpage.evaluate(() => !window.LRShare.hasShareEntry() && sessionStorage.getItem('lr_share_entry') == null), '');
    await cleanCtx.close();

    // GA4 hash leak check on friend page hits
    report.ga4.hits = fGa.concat(gaHits).slice(0, 50);
    const leak = report.ga4.hits.some((h) => /#c=/.test(h.url) || /c%3D1/.test(h.url));
    report.ga4.hashLeaks = report.ga4.hits.filter((h) => /#c=|c%3D1/.test(h.url));
    record('ga4-no-hash-in-collect', !leak, leak ? report.ga4.hashLeaks[0].url : 'clean');

    // Duplicate gtag load: only one gtag/js request for measurement id per page
    const gtagLoads = gaHits.filter((h) => /gtag\/js\?id=G-M7ZMBBB3WB/.test(h.url));
    report.ga4.duplicateLoads = gtagLoads.length > 1;
    record('ga4-single-load-sender', gtagLoads.length <= 1, 'loads=' + gtagLoads.length);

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
    const hits = [];
    attachGaCapture(page, hits);
    await page.goto(base + p, { waitUntil: 'domcontentloaded' });
    const hasAnalytics = await page.evaluate(() => !!window.LRAnalytics && !!window.gtag);
    record('analytics-' + p, hasAnalytics, '');
    // FAQ
    const faqSel = (await page.locator('.faq-question').count()) ? '.faq-question' : '.faq-q';
    if (await page.locator(faqSel).count()) {
      await page.locator(faqSel).first().click();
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
      await page.click('.mobile-menu-btn');
      const open = await page.evaluate(() => document.querySelector('.site-nav').classList.contains('active'));
      record('menu-' + p, open, '');
    } else {
      record('menu-' + p, true, 'no mobile menu on page');
    }
    await page.waitForTimeout(800);
    const loads = hits.filter((h) => /gtag\/js\?id=G-M7ZMBBB3WB/.test(h.url));
    record('ga4-load-' + p, loads.length <= 1, 'loads=' + loads.length);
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

  await browser.close();
  server.close();

  const failed = report.tests.filter((t) => !t.ok);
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
