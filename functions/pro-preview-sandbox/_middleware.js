/**
 * Server-side gate for /pro-preview-sandbox and every subpath.
 * PRO_PREVIEW_STAGE is the only release switch. The browser config cannot override it.
 * Unset stage is invite_only. Unknown values and "closed" return 403 and never call next().
 * invite_only still fails closed when no invite secret is configured.
 * public serves the preview with no invite code. Responses stay no-store and noindex.
 */

var COOKIE_NAME = 'lr_pro_preview_session';
var MAX_AGE_SEC = 60 * 60 * 12;
var MAX_BODY_BYTES = 4096;
var MIN_PASSCODE_LEN = 12;
var MIN_SECRET_LEN = 16;
var RATE_LIMIT_MAX_FAILED = 5;
var RATE_LIMIT_WINDOW_MS = 60 * 1000;
var RATE_LIMIT_MAX_KEYS = 1000;
var failedAttempts = new Map();

function bytesToHex(buffer) {
  var bytes = new Uint8Array(buffer);
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function timingSafeEqual(left, right) {
  var a = String(left || '');
  var b = String(right || '');
  var length = Math.max(a.length, b.length);
  var diff = a.length ^ b.length;
  for (var i = 0; i < length; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

async function digestHex(value) {
  var buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(value)));
  return bytesToHex(buf);
}

async function hmacHex(secret, message) {
  var key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  var sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return bytesToHex(sig);
}

function configuredCodes(env) {
  var list = [];
  var single = String((env && env.PRO_PREVIEW_INVITE_TOKEN) || '').trim();
  if (single.length >= MIN_PASSCODE_LEN) list.push(single);
  var multi = String((env && env.PRO_PREVIEW_PASSCODES) || '');
  multi.split(',').forEach(function (part) {
    var value = part.trim();
    if (value.length >= MIN_PASSCODE_LEN && list.indexOf(value) === -1) list.push(value);
  });
  return list;
}

function signingSecret(env) {
  var explicit = String((env && env.PRO_PREVIEW_SESSION_SECRET) || '').trim();
  if (explicit.length >= MIN_SECRET_LEN) return explicit;
  return '';
}

function readCookie(header) {
  if (!header) return '';
  var parts = String(header).split(';');
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i];
    var idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === COOKIE_NAME) {
      try { return decodeURIComponent(part.slice(idx + 1).trim()); } catch (e) { return ''; }
    }
  }
  return '';
}

async function cookieValid(token, secret) {
  if (!token || !secret) return false;
  var bits = String(token).split('.');
  if (bits.length !== 3 || bits[0] !== 'v1') return false;
  var exp = Number(bits[1]);
  var now = Math.floor(Date.now() / 1000);
  if (!isFinite(exp) || exp < now || exp > now + (MAX_AGE_SEC * 2)) return false;
  var expected = await hmacHex(secret, 'v1.' + bits[1]);
  return timingSafeEqual(expected, bits[2]);
}

async function codeAccepted(input, codes) {
  var given = await digestHex('lr-pro-passcode:' + String(input || ''));
  var ok = false;
  for (var i = 0; i < codes.length; i++) {
    var digest = await digestHex('lr-pro-passcode:' + codes[i]);
    if (timingSafeEqual(given, digest)) ok = true;
  }
  return ok;
}

function securityHeaders(pathname) {
  var headers = new Headers();
  headers.set('Cache-Control', 'no-store, private');
  headers.set('Vary', 'Cookie');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (pathname === '/pro-preview-sandbox/app' || pathname.indexOf('/pro-preview-sandbox/app/') === 0) {
    headers.set('X-Frame-Options', 'SAMEORIGIN');
    headers.set('Content-Security-Policy', "frame-ancestors 'self'");
  } else {
    headers.set('X-Frame-Options', 'DENY');
    headers.set('Content-Security-Policy', "frame-ancestors 'none'");
  }
  return headers;
}

function applySecurity(response, pathname) {
  var headers = securityHeaders(pathname);
  response.headers.forEach(function (value, key) {
    if (!headers.has(key)) headers.set(key, value);
  });
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: headers });
}

function gateHtml(status, message) {
  var safe = String(message || '').replace(/[&<>"]/g, function (ch) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch];
  });
  return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="robots" content="noindex, nofollow">' +
    '<title>Pro preview access</title>' +
    '<style>body{margin:0;font-family:system-ui,sans-serif;background:#f8fafc;color:#111827}' +
    '.card{max-width:420px;margin:12vh auto;background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:28px}' +
    'h1{font-size:1.25rem;margin:0 0 8px}p{color:#4b5563;font-size:.95rem}label{display:block;font-weight:600;margin:16px 0 6px}' +
    'input{width:100%;padding:10px 12px;border:1px solid #d1d5db;border-radius:8px;box-sizing:border-box}' +
    'button{margin-top:14px;background:#111827;color:#fff;border:0;border-radius:999px;padding:10px 16px;font-weight:600;cursor:pointer}' +
    '.err{color:#9f1239;font-size:.88rem}</style></head><body><main class="card">' +
    '<h1>LetsRandomize Pro preview</h1>' +
    '<p>This invite-only validation preview checks an invite code on the server. No email, account, or payment is required.</p>' +
    (safe ? '<p class="err">' + safe + '</p>' : '') +
    '<form method="post"><label for="passcode">Invite code</label>' +
    '<input id="passcode" name="passcode" type="password" autocomplete="current-password" required>' +
    '<button type="submit">Continue</button></form></main></body></html>';
}

function gateResponse(status, message, pathname) {
  var headers = securityHeaders(pathname);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  return new Response(gateHtml(status, message), { status: status, headers: headers });
}

function originAllowed(request) {
  var origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch (e) {
    return false;
  }
}

async function submittedCode(request) {
  var contentLength = request.headers.get('content-length');
  if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
    throw new Error('BODY_TOO_LARGE');
  }
  var buf = await request.arrayBuffer();
  if (buf.byteLength > MAX_BODY_BYTES) {
    throw new Error('BODY_TOO_LARGE');
  }
  var type = (request.headers.get('content-type') || '').toLowerCase();
  if (type.indexOf('application/json') !== -1) {
    var body = JSON.parse(new TextDecoder().decode(buf) || '{}');
    return String((body && (body.passcode || body.token)) || '');
  }
  if (type.indexOf('application/x-www-form-urlencoded') !== -1) {
    var params = new URLSearchParams(new TextDecoder().decode(buf));
    return String(params.get('passcode') || params.get('token') || '');
  }
  var form = await new Response(buf, { headers: request.headers }).formData();
  return String(form.get('passcode') || form.get('token') || '');
}

function sessionCookie(value) {
  return COOKIE_NAME + '=' + value +
    '; HttpOnly; Secure; SameSite=Lax; Path=/pro-preview-sandbox; Max-Age=' + MAX_AGE_SEC;
}

function normalizePath(pathname) {
  var path = String(pathname || '/');
  try { path = decodeURIComponent(path); } catch (e) {}
  if (path.charAt(0) !== '/') path = '/' + path;
  path = path.replace(/\/{2,}/g, '/');
  return path;
}

function previewStage(env) {
  var raw = String((env && env.PRO_PREVIEW_STAGE) || '').trim().toLowerCase();
  if (!raw) return 'invite_only';
  if (raw === 'invite_only' || raw === 'public' || raw === 'closed') return raw;
  return 'invalid';
}

function inSandbox(pathname) {
  return pathname === '/pro-preview-sandbox' || pathname.indexOf('/pro-preview-sandbox/') === 0;
}

function clientIp(request) {
  var ip = String(request.headers.get('cf-connecting-ip') || '').trim();
  return ip || 'unknown';
}

function pruneFailedAttempts(now) {
  var cutoff = now - RATE_LIMIT_WINDOW_MS;
  for (var entry of failedAttempts.entries()) {
    var kept = entry[1].filter(function (ts) { return ts > cutoff; });
    if (kept.length) failedAttempts.set(entry[0], kept);
    else failedAttempts.delete(entry[0]);
  }
  while (failedAttempts.size > RATE_LIMIT_MAX_KEYS) {
    var oldestKey = failedAttempts.keys().next().value;
    if (oldestKey === undefined) break;
    failedAttempts.delete(oldestKey);
  }
}

function isRateLimited(ip) {
  var now = Date.now();
  pruneFailedAttempts(now);
  var list = failedAttempts.get(ip);
  return !!(list && list.length >= RATE_LIMIT_MAX_FAILED);
}

function recordFailedAttempt(ip) {
  var now = Date.now();
  pruneFailedAttempts(now);
  var list = failedAttempts.get(ip) || [];
  list.push(now);
  failedAttempts.set(ip, list);
}

function clearFailedAttempts(ip) {
  failedAttempts.delete(ip);
}

export async function onRequest(context) {
  var request = context.request;
  var env = context.env || {};
  var url = new URL(request.url);
  var pathname = normalizePath(url.pathname || '/');
  if (!inSandbox(pathname) || pathname.indexOf('..') !== -1) {
    return gateResponse(403, 'This preview is not available.', pathname);
  }

  var stage = previewStage(env);
  if (stage === 'public') {
    var opened = await context.next();
    return applySecurity(opened, pathname);
  }
  if (stage !== 'invite_only') {
    return gateResponse(403, 'This preview is not available.', pathname);
  }

  var codes = configuredCodes(env);
  var secret = signingSecret(env);
  if (!codes.length || !secret) {
    return gateResponse(403, 'This preview is not available.', pathname);
  }

  if (url.searchParams.has('code') || url.searchParams.has('passcode') || url.searchParams.has('token')) {
    return gateResponse(401, 'Invite codes must be submitted in the form, not the URL.', pathname);
  }

  var existing = readCookie(request.headers.get('cookie'));
  if (await cookieValid(existing, secret)) {
    var downstream = await context.next();
    return applySecurity(downstream, pathname);
  }

  if (request.method === 'POST') {
    var ip = clientIp(request);
    if (isRateLimited(ip)) {
      var limited = securityHeaders(pathname);
      limited.set('Content-Type', 'text/plain; charset=utf-8');
      limited.set('Retry-After', String(Math.ceil(RATE_LIMIT_WINDOW_MS / 1000)));
      return new Response('Too many failed attempts. Please try again later.', { status: 429, headers: limited });
    }
    if (!originAllowed(request)) {
      return gateResponse(401, 'That invite code was not accepted.', pathname);
    }
    var code = '';
    try {
      code = await submittedCode(request);
    } catch (e) {
      if (e && e.message === 'BODY_TOO_LARGE') {
        var tooLarge = securityHeaders(pathname);
        tooLarge.set('Content-Type', 'text/plain; charset=utf-8');
        return new Response('Request body too large.', { status: 413, headers: tooLarge });
      }
      code = '';
    }
    if (await codeAccepted(code, codes)) {
      clearFailedAttempts(ip);
      var exp = Math.floor(Date.now() / 1000) + MAX_AGE_SEC;
      var signed = await hmacHex(secret, 'v1.' + exp);
      var headers = securityHeaders(pathname);
      headers.set('Location', '/pro-preview-sandbox/');
      headers.append('Set-Cookie', sessionCookie('v1.' + exp + '.' + signed));
      return new Response(null, { status: 303, headers: headers });
    }
    recordFailedAttempt(ip);
    return gateResponse(401, 'That invite code was not accepted.', pathname);
  }

  return gateResponse(401, '', pathname);
}
