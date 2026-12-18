#!/usr/bin/env node
/**
 * Phase 1 Pages Function harness.
 * Serves the real onRequest middleware over HTTP and proves unauthorized
 * requests never receive the frozen 38C bytes.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { onRequest } from '../functions/pro-preview-sandbox/_middleware.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const FROZEN = path.join(PUBLIC, 'pro-preview-sandbox/app/index.html');
const EXPECTED_SHA = 'a0d40bbd76007d4525f98dcce1814cbb3cbfd8b94d4c469d4c78b87fbb9be4bc';
const EXPECTED_BYTES = 252518;
const SENTINELS = ['lrpro38c.v1', 'Internal Prototype', 'LRProEngine'];
const BASE = 'e8d267370dd5b5f10325d0a41e517fa8f34702e7';

const results = [];
function record(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log((pass ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
}

function frozenBytes() {
  return fs.readFileSync(FROZEN);
}

const raw = frozenBytes();
const sha = crypto.createHash('sha256').update(raw).digest('hex');
record('T1 frozen 38C bytes and SHA-256', sha === EXPECTED_SHA && raw.length === EXPECTED_BYTES, 'bytes=' + raw.length + ' sha256=' + sha);

const routes = JSON.parse(fs.readFileSync(path.join(PUBLIC, '_routes.json'), 'utf8'));
record(
  '_routes.json invokes the sandbox function',
  routes.version === 1 && routes.include.includes('/pro-preview-sandbox') && routes.include.includes('/pro-preview-sandbox/*') && !routes.exclude.some((rule) => rule.includes('pro-preview-sandbox')),
  JSON.stringify(routes)
);

const headersFile = fs.readFileSync(path.join(PUBLIC, '_headers'), 'utf8');
record(
  '_headers keeps global DENY and scopes SAMEORIGIN to the app',
  headersFile.includes('X-Frame-Options: DENY') && headersFile.includes('/pro-preview-sandbox/app/*') && headersFile.includes('X-Frame-Options: SAMEORIGIN') && headersFile.includes("frame-ancestors 'self'"),
  'headers file present'
);

const sitemap = fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8');
record('sitemap lists /pro/ and omits the sandbox', sitemap.includes('https://letsrandomize.org/pro/') && !sitemap.includes('pro-preview-sandbox'), '');

function extractSeo(html) {
  const title = (html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '';
  const description = (html.match(/<meta\s+name="description"\s+content="([^"]*)"/i) || [])[1] || '';
  const canonical = (html.match(/<link\s+rel="canonical"\s+href="([^"]*)"/i) || [])[1] || '';
  const h1 = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
  const jsonLd = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map((m) => m[1].trim());
  return { title, description, canonical, h1, jsonLd };
}

const seoFiles = ['public/index.html'];
for (const name of fs.readdirSync(path.join(PUBLIC, 'tools'))) {
  const file = path.join('public/tools', name, 'index.html');
  if (fs.existsSync(path.join(ROOT, file))) seoFiles.push(file);
}
let seoDrift = [];
for (const file of seoFiles) {
  const current = extractSeo(fs.readFileSync(path.join(ROOT, file), 'utf8'));
  const base = extractSeo(execSync('git show ' + BASE + ':' + file, { cwd: ROOT, encoding: 'utf8' }));
  if (JSON.stringify(current) !== JSON.stringify(base)) seoDrift.push(file);
}
record('title, description, canonical, h1, and JSON-LD unchanged on home and 36 tools', seoDrift.length === 0, seoDrift.join(', ') || seoFiles.length + ' files');

const passwordFile = 'public/tools/random-password-generator/index.html';
const passwordSame = fs.readFileSync(path.join(ROOT, passwordFile)) .equals(Buffer.from(execSync('git show ' + BASE + ':' + passwordFile, { cwd: ROOT })));
record('password generator page bytes unchanged', passwordSame, passwordFile);

function start(env) {
  const state = { nextCalls: 0, nextPaths: [] };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const host = req.headers['x-test-host'] || req.headers.host || '127.0.0.1';
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (['host', 'connection', 'content-length', 'transfer-encoding', 'x-test-host'].includes(key)) continue;
      if (Array.isArray(value)) value.forEach((item) => headers.append(key, item));
      else if (value != null) headers.set(key, value);
    }
    const request = new Request('http://' + host + req.url, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body
    });
    const response = await onRequest({
      request,
      env,
      async next() {
        state.nextCalls += 1;
        const url = new URL(request.url);
        state.nextPaths.push(url.pathname);
        let rel = decodeURIComponent(url.pathname);
        if (rel.endsWith('/')) rel += 'index.html';
        const file = path.resolve(PUBLIC, '.' + rel);
        if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
          return new Response('missing', { status: 404, headers: { 'content-type': 'text/plain' } });
        }
        return new Response(fs.readFileSync(file), { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
    });
    const out = Buffer.from(await response.arrayBuffer());
    const setCookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
    response.headers.forEach((value, key) => {
      if (key.toLowerCase() === 'set-cookie') return;
      res.setHeader(key, value);
    });
    if (setCookies.length) res.setHeader('Set-Cookie', setCookies);
    res.statusCode = response.status;
    res.end(out);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        state,
        base: 'http://127.0.0.1:' + server.address().port
      });
    });
  });
}

async function hit(base, method, targetPath, { headers = {}, body = '', host } = {}) {
  const response = await fetch(base + targetPath, {
    method,
    headers: host ? { ...headers, 'x-test-host': host } : headers,
    body: method === 'GET' || method === 'HEAD' ? undefined : body,
    redirect: 'manual'
  });
  const buf = Buffer.from(await response.arrayBuffer());
  const text = buf.toString('utf8');
  const setCookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  const setCookie = setCookies.join('\n') || response.headers.get('set-cookie') || '';
  return { status: response.status, text, buf, headers: response.headers, setCookie };
}

function leaks(text) {
  return SENTINELS.filter((token) => text.includes(token));
}

const token = 'phase1-test-token';
const { server, state, base } = await start({ PRO_PREVIEW_INVITE_TOKEN: token });
try {
  const cases = [
    ['GET', '/pro-preview-sandbox/'],
    ['GET', '/pro-preview-sandbox'],
    ['GET', '/pro-preview-sandbox/app/index.html'],
    ['GET', '/pro-preview-sandbox/app/index.html?cb=1&cachebust=' + Date.now()],
    ['GET', '/pro-preview-sandbox/app/index.html?utm_campaign=pro_38e_recruited']
  ];
  for (const [method, target] of cases) {
    const before = state.nextCalls;
    const res = await hit(base, method, target);
    const leaked = leaks(res.text);
    record(
      'unauthorized ' + method + ' ' + target.split('?')[0],
      res.status === 401 && before === state.nextCalls && leaked.length === 0 && res.buf.length !== EXPECTED_BYTES && res.headers.get('cache-control') === 'no-store, private' && (res.headers.get('vary') || '').includes('Cookie'),
      'status=' + res.status + ' nextDelta=' + (state.nextCalls - before) + ' leaked=' + leaked.join(',')
    );
  }

  const preview = await hit(base, 'GET', '/pro-preview-sandbox/app/index.html?nocache=1', { host: 'feat.letsrandomize.pages.dev' });
  record(
    'preview host does not bypass the gate',
    preview.status === 401 && leaks(preview.text).length === 0,
    'status=' + preview.status
  );

  const bad = await hit(base, 'POST', '/pro-preview-sandbox/', {
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'passcode=wrong-token'
  });
  record('invalid token is rejected', bad.status === 401 && !bad.setCookie.includes(COOKIE_SAFE()) && leaks(bad.text).length === 0, 'status=' + bad.status);

  const good = await hit(base, 'POST', '/pro-preview-sandbox/app/index.html', {
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base },
    body: 'passcode=' + encodeURIComponent(token)
  });
  const cookie = (good.setCookie.match(/lr_pro_preview_session=([^;]+)/) || [])[1] || '';
  record(
    'valid POST sets HttpOnly Secure SameSite cookie and does not return 38C',
    good.status === 303 && /HttpOnly/i.test(good.setCookie) && /Secure/i.test(good.setCookie) && /SameSite=Lax/i.test(good.setCookie) && /Path=\/pro-preview-sandbox/i.test(good.setCookie) && leaks(good.text).length === 0 && cookie.length > 20,
    'status=' + good.status + ' cookie=' + (cookie ? 'present' : 'missing')
  );

  const authedApp = await hit(base, 'GET', '/pro-preview-sandbox/app/index.html?cb=999', {
    headers: { cookie: 'lr_pro_preview_session=' + cookie }
  });
  record(
    'valid cookie serves the exact frozen app file',
    authedApp.status === 200 && authedApp.buf.length === EXPECTED_BYTES && crypto.createHash('sha256').update(authedApp.buf).digest('hex') === EXPECTED_SHA && authedApp.headers.get('x-frame-options') === 'SAMEORIGIN' && (authedApp.headers.get('content-security-policy') || '').includes("frame-ancestors 'self'") && authedApp.headers.get('cache-control') === 'no-store, private' && (authedApp.headers.get('x-robots-tag') || '').includes('noindex'),
    'status=' + authedApp.status + ' bytes=' + authedApp.buf.length + ' xfo=' + authedApp.headers.get('x-frame-options')
  );

  const authedWrap = await hit(base, 'GET', '/pro-preview-sandbox/?cache=bypass', {
    headers: { cookie: 'lr_pro_preview_session=' + cookie }
  });
  record(
    'valid cookie serves the wrapper, not a framed third party',
    authedWrap.status === 200 && authedWrap.text.includes('Data stays in this browser only') && authedWrap.headers.get('x-frame-options') === 'DENY' && leaks(authedWrap.text).length === 0,
    'xfo=' + authedWrap.headers.get('x-frame-options')
  );

  const tampered = cookie.slice(0, -2) + (cookie.endsWith('aa') ? 'bb' : 'aa');
  const tamperRes = await hit(base, 'GET', '/pro-preview-sandbox/app/index.html', {
    headers: { cookie: 'lr_pro_preview_session=' + tampered }
  });
  record('tampered cookie fails closed', tamperRes.status === 401 && leaks(tamperRes.text).length === 0, 'status=' + tamperRes.status);
} finally {
  server.close();
}

function COOKIE_SAFE() {
  return 'lr_pro_preview_session=v1';
}

const closed = await start({});
try {
  const res = await hit(closed.base, 'GET', '/pro-preview-sandbox/app/index.html?cb=unset');
  record(
    'unset secret fails closed with 403 and no 38C bytes',
    res.status === 403 && closed.state.nextCalls === 0 && leaks(res.text).length === 0 && res.headers.get('cache-control') === 'no-store, private',
    'status=' + res.status + ' next=' + closed.state.nextCalls
  );
  const post = await hit(closed.base, 'POST', '/pro-preview-sandbox/', {
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: 'anything' })
  });
  record('unset secret rejects POST', post.status === 403 && closed.state.nextCalls === 0 && leaks(post.text).length === 0, 'status=' + post.status);
} finally {
  closed.server.close();
}

const passcodeSrv = await start({ PRO_PREVIEW_PASSCODES: 'alpha, beta-code' });
try {
  const post = await hit(passcodeSrv.base, 'POST', '/pro-preview-sandbox/', {
    headers: { 'content-type': 'application/json', origin: passcodeSrv.base },
    body: JSON.stringify({ passcode: 'beta-code' })
  });
  const cookie = (post.setCookie.match(/lr_pro_preview_session=([^;]+)/) || [])[1] || '';
  const page = await hit(passcodeSrv.base, 'GET', '/pro-preview-sandbox/app/index.html', {
    headers: { cookie: 'lr_pro_preview_session=' + cookie }
  });
  record('comma-separated passcodes unlock on the server', post.status === 303 && page.status === 200 && page.text.includes('lrpro38c.v1'), 'post=' + post.status + ' get=' + page.status);
} finally {
  passcodeSrv.server.close();
}

const postSha = crypto.createHash('sha256').update(frozenBytes()).digest('hex');
record('frozen file unchanged after the harness', postSha === EXPECTED_SHA, postSha);

const failed = results.filter((item) => !item.pass);
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' passed');
if (failed.length) process.exit(1);
