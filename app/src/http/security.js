'use strict';
/**
 * Security middleware: headers + CSP nonce, CSRF, rate limiting, tenant
 * resolution, RBAC, brute-force protection.
 */

const crypto = require('crypto');
const config = require('../core/config');
const db = require('../core/db');
const ids = require('../core/ids');
const cr = require('../core/crypto');
const logger = require('../core/logger');
const { E } = require('../core/errors');

const CSPA = {
  default: [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' *.e2b.app",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "object-src 'none'"
  ],
  respondent: [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "object-src 'none'"
  ]
};

function nonce() {
  return crypto.randomBytes(12).toString('base64url');
}

function applyHeaders(ctx, opts) {
  const o = opts || {};
  const n = nonce();
  ctx.nonce = n;
  const csp = (CSPA[o.profile] || CSPA.default)
    .map((d) => d.replace("'unsafe-eval'", "'unsafe-eval' 'nonce-" + n + "'"))
    .join('; ');
  ctx.res.set('Content-Security-Policy', csp);
  ctx.res.set('X-Content-Type-Options', 'nosniff');
  ctx.res.set('X-Frame-Options', 'SAMEORIGIN');
  ctx.res.set('Referrer-Policy', 'same-origin');
  ctx.res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), interest-cohort=()');
  ctx.res.set('Cross-Origin-Opener-Policy', 'same-origin');
  ctx.res.set('X-Request-Id', ctx.id);
  if (o.hsts) ctx.res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (o.cacheSeconds) ctx.res.set('Cache-Control', `private, max-age=${o.cacheSeconds}`);
  else ctx.res.set('Cache-Control', 'no-store');
  ctx.res.set('Vary', 'Cookie');
  return n;
}

/* --------------------------------- CSRF ----------------------------------- */

function csrfToken(ctx) {
  if (!ctx._csrf) {
    const seed = ctx.user ? 'u' + ctx.user.id : (ctx.cookies[config.security.cookiePrefix + '_csrf'] || cr.randomBytes(8).toString('hex'));
    ctx._csrf = cr.hmac(config.security.appKey || 'dev', seed + '|' + (ctx.user ? ctx.user.id : 'anon')).slice(0, 32);
  }
  return ctx._csrf;
}

function ensureCsrfCookie(ctx) {
  if (!ctx.cookies[config.security.cookiePrefix + '_csrf']) {
    ctx.res.cookie(config.security.cookiePrefix + '_csrf', cr.randomBytes(12).toString('hex'), { maxAge: 86400 * 7, sameSite: 'Lax' });
  }
}

function checkCsrf(ctx) {
  const m = ctx.method;
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return true;
  if (ctx.route && ctx.route.meta && ctx.route.meta.csrf === false) return true;
  const sent = ctx.body && (ctx.body._csrf || ctx.body.csrf) || ctx.headers['x-csrf-token'] || ctx.cookies[config.security.cookiePrefix + '_csrf'];
  if (!sent) throw E.csrf();
  const want = csrfToken(ctx);
  const cookieOk = ctx.cookies[config.security.cookiePrefix + '_csrf'] && cr.safeEqual(sent, ctx.cookies[config.security.cookiePrefix + '_csrf']);
  const tokenOk = cr.safeEqual(sent, want);
  if (!cookieOk && !tokenOk) throw E.csrf();
  return true;
}

/* ------------------------------ rate limiting ----------------------------- */

const memory = new Map();

/**
 * token bucket. Uses the DB when available (survives passenger restarts), and a
 * process-local map as a fast path so the hot test endpoints do not hit MySQL.
 */
async function limit(ctx, key, capacity, refillPerMin) {
  const k = `${key}|${ctx.ip}`;
  const nowS = Math.floor(Date.now() / 1000);
  const local = memory.get(k);
  if (local && local.tokens <= 0 && local.reset > nowS) {
    throw E.tooMany('لطفاً کمی صبر کنید و دوباره تلاش کنید.', Math.max(1, local.reset - nowS));
  }
  if (local && local.reset > nowS) {
    local.tokens -= 1;
    if (local.tokens <= 0) throw E.tooMany('سرعت درخواست‌ها بیش از حد مجاز است.', Math.max(1, local.reset - nowS));
    return local.tokens;
  }
  memory.set(k, { tokens: capacity - 1, reset: nowS + Math.ceil(60 / Math.max(1, refillPerMin)) });
  try {
    await db.run(
      `INSERT INTO api_rate_buckets (bucket_key, tokens, updated_at) VALUES (?, ?, NOW())
       ON DUPLICATE KEY UPDATE tokens = IF(updated_at < DATE_SUB(NOW(), INTERVAL 1 MINUTE), ?, tokens - 1), updated_at = NOW()`,
      [k.slice(0, 190), capacity - 1, capacity]
    );
  } catch (e) { /* rate limiting must not break requests when the DB is busy */ }
  return capacity - 1;
}

function sweepMemory() {
  const nowS = Math.floor(Date.now() / 1000);
  memory.forEach((v, k) => { if (v.reset < nowS) memory.delete(k); });
}

/* ---------------------------- brute force lock ---------------------------- */

async function noteLoginAttempt(identifier, ip, ok) {
  try {
    await db.run('INSERT INTO login_attempts (identifier, ip, ok, created_at) VALUES (?,?,?,NOW())', [
      cr.blindIndex(identifier, config.security.appKey || 'dev').slice(0, 64), (ip || '').slice(0, 45), ok ? 1 : 0
    ]);
    await db.run('DELETE FROM login_attempts WHERE created_at < DATE_SUB(NOW(), INTERVAL 1 DAY) LIMIT 500');
  } catch (e) { logger.warn('login_attempts write failed', { err: e.message }); }
}

async function assertNotLocked(identifier, ip) {
  const win = config.security.loginWindowMinutes || 15;
  const max = config.security.maxLoginAttempts || 8;
  let rows = [];
  try {
    rows = await db.all(
      'SELECT COUNT(*) AS c FROM login_attempts WHERE ok = 0 AND created_at > DATE_SUB(NOW(), INTERVAL ? MINUTE) AND (identifier = ? OR ip = ?)',
      [win, cr.blindIndex(identifier, config.security.appKey || 'dev').slice(0, 64), (ip || '').slice(0, 45)]
    );
  } catch (e) { return; }
  const c = Number(rows[0] && rows[0].c) || 0;
  if (c >= max * 3) throw E.tooMany('تعداد تلاش ناموفق زیاد است. تا ۳۰ دقیقه دیگر دوباره تلاش کنید.', 1800);
  if (c >= max) throw E.tooMany(`زیاد تلاش کردید. ${ids.toFaDigits(Math.ceil((c - max) / 2))} دقیقه صبر کنید.`, 120);
}

/* ------------------------------- validation ------------------------------- */

const SAFE_PATH = /^[\w\-./]{1,200}$/;
function safePath(rel) {
  const p = String(rel || '');
  if (!p || p.indexOf('..') >= 0 || !SAFE_PATH.test(p)) return null;
  if (/^\/|[\\<>|"'\x00-\x1f]/.test(p)) return null;
  return p;
}

function clientFingerprint(ctx) {
  const parts = [
    ctx.headers['user-agent'] || '',
    ctx.headers['accept-language'] || '',
    ctx.headers['x-device-locale'] || '',
    ctx.headers['sec-ch-ua-platform'] || '',
    ctx.ip.split('.')[0] || '0'
  ];
  return cr.sha256(parts.join('|')).slice(0, 32);
}

module.exports = { applyHeaders, nonce, csrfToken, ensureCsrfCookie, checkCsrf, limit, sweepMemory, noteLoginAttempt, assertNotLocked, safePath, clientFingerprint, memory };
