'use strict';
/**
 * The HTTP server: routing, security, tenancy and rendering in one pass.
 * No framework — cPanel/LiteSpeed Passenger just needs a file that calls
 * http.createServer and listens on process.env.PORT.
 */

const http = require('http');
const path = require('path');
const db = require('../core/db');
const config = require('../core/config');
const ids = require('../core/ids');
const cr = require('../core/crypto');
const logger = require('../core/logger');
const { E, normalize } = require('../core/errors');
const routerMod = require('./router');
const sec = require('./security');
const session = require('./session');
const staticMod = require('./static');
const tenancy = require('../services/tenancy');
const jobs = require('../services/jobs');

const Router = routerMod.Router;
const pages = require('../views/pages');
const authViews = require('../views/auth');

const PUBLIC_WHEN_UNINSTALLED = /^\/(install|healthz|readyz|assets|favicon)/;
const INSTALLED_CACHE = { at: 0, maintenance: false };

function buildRouter() {
  const router = new Router();
  // robots.txt / favicon are registered first: centers.js owns the catch-all
  // bare-slug route (/:slug) and would otherwise swallow them.
  homeRoutes(router);
  require('../modules/access').routes(router, authViews);
  require('../modules/install').routes(router);
  require('../modules/center').routes(router);
  require('../modules/respondent').routes(router);
  require('../modules/reports').routes(router);
  require('../modules/centers').routes(router);
  require('../modules/admin').routes(router);
  require('../modules/admin').routesCenter(router);
  // must stay last: a one-segment catch-all would shadow every short path
  require('../modules/centers').legacyRoutes(router);
  return router;
}

function homeRoutes(router) {
  router.get('/robots.txt', { public: true, csrf: false }, async (ctx) => {
    ctx.res.set('Content-Type', 'text/plain; charset=utf-8');
    return 'User-agent: *\nDisallow: /center\nDisallow: /platform\nDisallow: /p/\nDisallow: /api/\nAllow: /$\nAllow: /c/\nAllow: /verify\n';
  });
  router.get('/favicon.ico', { public: true, csrf: false }, async (ctx) => staticMod.serve(ctx, 'img/favicon.svg') || ctx.redirect('/assets/img/favicon.svg'));
}

async function healthPayload() {
  const t = Date.now();
  let dbOk = false;
  let ms = 0;
  let err = '';
  try {
    const r = await db.ping();
    dbOk = !!r.ok;
    ms = r.ms || 0;
  } catch (e) { err = String(e.message || e).slice(0, 80); }
  const installed = config.isInstalled();
  return {
    status: !installed ? 'install_required' : dbOk ? 'ok' : 'degraded',
    installed,
    db: { ok: dbOk, ms: Math.round(ms), error: err || undefined },
    uptime: Math.round(process.uptime()),
    memory_mb: Math.round(process.memoryUsage().rss / 1048576),
    node: process.version,
    version: config.app.version || '1.0.0',
    time: ids.sqlDate(new Date())
  };
}

/* ------------------------------- request flow ------------------------------ */

/*
 * Modules set ctx.flash right before redirecting (PRG pattern), so the message
 * has to survive one hop. It travels in a short HttpOnly cookie: no server-side
 * store, no extra table, and it disappears on the next page view. HttpOnly is
 * deliberate — a flash can carry a client's name.
 */
const FLASH_COOKIE = () => config.security.cookiePrefix + '_flash';

function stashFlash(ctx) {
  const f = ctx.flash;
  if (!f || !f.text) return;
  let enc = '';
  try { enc = encodeURIComponent(JSON.stringify(f)).slice(0, 1400); } catch (e) { return; }
  ctx.res.cookie(FLASH_COOKIE(), enc, { maxAge: 90, httpOnly: true, sameSite: 'Lax' });
}

function takeFlash(ctx) {
  const raw = ctx.cookies[FLASH_COOKIE()];
  if (!raw) return null;
  ctx.res.clear(FLASH_COOKIE());
  try {
    const f = JSON.parse(decodeURIComponent(raw));
    return f && f.text ? f : null;
  } catch (e) { return null; }
}


function decorate(ctx, isApi) {
  ctx.secure = ctx.url.protocol === 'https:';
  ctx.isApi = isApi;
  ctx.handled = false;
  ctx.flash = null;
  ctx.redirect = (url, code) => {
    if (ctx.res.sent) return null;
    ctx.handled = true;
    stashFlash(ctx);
    if (isApi) {
      ctx.res.set('Content-Type', 'application/json; charset=utf-8');
      ctx.res.writeHead(code || 302, { Location: url });
      ctx.res.end({ ok: true, redirect: url });
      return null;
    }
    ctx.res.set('Location', url);
    ctx.res.writeHead(code || 302);
    ctx.res.end();
    return null;
  };
  ctx.json = (obj, code) => {
    ctx.handled = true;
    ctx.res.set('Content-Type', 'application/json; charset=utf-8; pragma: no-cache');
    ctx.res.writeHead(code || 200);
    ctx.res.end(JSON.stringify(obj === undefined ? null : obj));
    return null;
  };
  ctx.html = (str, code) => {
    ctx.handled = true;
    ctx.res.set('Content-Type', 'text/html; charset=utf-8');
    ctx.res.writeHead(code || 200);
    ctx.res.end(str);
    return null;
  };
  return ctx;
}

async function wantsJson(ctx) {
  const p = ctx.path;
  if (p.indexOf('/api/') === 0 || p === '/healthz' || p === '/readyz') return true;
  if (p.indexOf('/p/api/') === 0) return true;
  const acc = String(ctx.headers.accept || '');
  if (acc.indexOf('application/json') >= 0 && acc.indexOf('text/html') < 0) return true;
  if (ctx.headers['x-requested-with'] === 'XMLHttpRequest') return true;
  if (ctx.method !== 'GET' && ctx.method !== 'HEAD' && acc === '' && ctx.headers['content-type'] === 'application/json') return true;
  return false;
}

function isInstalledCached() {
  const now = Date.now();
  if (now - INSTALLED_CACHE.at > 15000) {
    INSTALLED_CACHE.at = now;
    try { INSTALLED_CACHE.lock = config.isInstalled(); } catch (e) { INSTALLED_CACHE.lock = false; }
  }
  return INSTALLED_CACHE.lock !== false;
}

async function maintenanceOn() {
  const now = Date.now();
  if (now - (INSTALLED_CACHE.mAt || 0) > 20000) {
    INSTALLED_CACHE.mAt = now;
    try {
      const row = await db.one("SELECT v FROM platform_settings WHERE k = 'maintenance'");
      INSTALLED_CACHE.maintenance = !!(row && String(row.v) === '1');
    } catch (e) { INSTALLED_CACHE.maintenance = !!config.app.maintenance; }
  }
  return INSTALLED_CACHE.maintenance;
}

async function handle(req, res) {
  const router = handle.router;
  const requestId = cr.randomBytes(6).toString('hex');
  const matched = router.match(req.method === 'HEAD' ? 'GET' : req.method, new URL(req.url, 'http://x').pathname);
  let ctx = routerMod.makeContext(req, res, matched, { trustProxy: config.app.trustProxy, requestId });
  const isApi = await wantsJson(ctx);
  decorate(ctx, isApi);
  ctx.flash = takeFlash(ctx);

  try {
    // ---- static assets, before anything expensive
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (ctx.path.indexOf('/assets/') === 0) {
        sec.applyHeaders(ctx, { profile: 'asset' });
        if (staticMod.serve(ctx, ctx.path.slice('/assets/'.length), { root: config.paths.public, maxAge: 604800 })) return finish(ctx);
        return notFound(ctx);
      }
      if (ctx.path.indexOf('/uploads/') === 0) {
        if (!isInstalledCached()) return notFound(ctx);
        if (staticMod.serve(ctx, ctx.path.slice(9), { root: path.join(config.paths.data, 'uploads'), maxAge: 86400 })) return finish(ctx);
        return notFound(ctx);
      }
    }

    // ---- install gate
    if (!isInstalledCached() && !PUBLIC_WHEN_UNINSTALLED.test(ctx.path)) {
      if (isApi) return ctx.json({ error: { code: 'NOT_INSTALLED', message: 'سامانه هنوز راه‌اندازی نشده است.' } }, 503);
      return ctx.html(pages.notInstalled(ctx), 200);
    }

    // ---- body
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const buf = await routerMod.readBody(req, config.app.maxBodyBytes);
      const parsed = routerMod.parseBody(buf, req.headers['content-type']);
      ctx.files = Object.keys(parsed).reduce((a, k) => { if (parsed[k] && parsed[k].data) { a[k] = parsed[k]; delete parsed[k]; } return a; }, {});
      ctx.body = parsed;
    }

    sec.applyHeaders(ctx, { profile: ctx.route && ctx.route.meta && ctx.route.meta.immersive ? 'immersive' : 'default', hsts: ctx.secure });
    sec.ensureCsrfCookie(ctx);
    ctx.csrf = sec.csrfToken(ctx);

    // ---- session
    try {
      const s = await session.read(ctx);
      if (s) {
        ctx.session = s;
        ctx.user = s.user;
        if (s.user.must_change_password && ctx.path.indexOf('/auth/') !== 0 && ctx.path !== '/login') {
          // let them through but flag it; the layout shows the banner
          ctx.password_change_required = true;
        }
      }
    } catch (e) {
      const err = normalize(e);
      if (err.status !== 403) throw e;
      ctx.user = null;
      ctx.session = null;
      await session.destroy(req.cookies ? req.cookies[session.COOKIE()] : undefined);
      ctx.res.clear(session.COOKIE());
      ctx.forcedLogout = err.messageFa;
    }

    // ---- maintenance
    if (await maintenanceOn()) {
      const privileged = ctx.user && (ctx.user.role === 'platform_owner' || ctx.user.role === 'platform_staff');
      if (!privileged && ctx.path.indexOf('/login') !== 0 && ctx.path.indexOf('/auth/') !== 0 && ctx.path !== '/healthz') {
        return ctx.html(pages.maintenance(ctx), 503);
      }
    }

    // ---- routing
    if (!matched || matched.methodMismatch) {
      if (matched && matched.methodMismatch) return methodNotAllowed(ctx);
      return notFound(ctx);
    }
    ctx.route = matched.route;
    ctx.params = matched.params;
    const meta = matched.route.meta || {};

    // ---- auth / RBAC
    if (meta.public) {
      // nothing
    } else if (!ctx.user) {
      if (meta.api || isApi) throw E.unauthorized('برای این کار باید وارد حساب شوید.');
      const back = encodeURIComponent(ctx.path + (ctx.url.search || ''));
      return ctx.redirect('/login?next=' + back, 302);
    } else {
      if (meta.roles && meta.roles.length && meta.roles.indexOf(ctx.user.role) < 0) {
        throw E.forbidden(meta.roles.indexOf('psychologist') >= 0 && ctx.user.role === 'receptionist'
          ? 'این بخش فقط برای روان‌شناس یا مدیر مرکز است.'
          : 'نقش شما اجازه دسترسی به این بخش را ندارد.');
      }
      if (meta.platform && ctx.user.role !== 'platform_owner' && ctx.user.role !== 'platform_staff') throw E.forbidden();
      if (meta.center || meta.scoped) {
        await tenancy.bind(ctx, meta.centerQuery ? ctx.query.center_id : null);
      }
    }
    if (meta.csrf !== false && ctx.method !== 'GET' && ctx.method !== 'HEAD') sec.checkCsrf(ctx);
    if (meta.limit) await sec.limit(ctx, meta.limit.key || ctx.path, meta.limit.capacity || 60, meta.limit.refill || 60);

    // ---- run
    const result = await matched.route.handler(ctx);
    if (ctx.handled || ctx.res.sent) return finish(ctx);
    if (result === null || result === undefined) return finish(ctx);
    if (typeof result === 'string') {
      if (result.slice(0, 15).indexOf('<!DOCTYPE') >= 0 || result.indexOf('<html') >= 0 || /^<[a-z!]/i.test(result.trim().slice(0, 40))) return ctx.html(result);
      return ctx.html(result);
    }
    return ctx.json(result);
  } catch (e) {
    return fail(ctx, e);
  }
}

function notFound(ctx) {
  if (ctx.isApi) return ctx.json({ error: { code: 'NOT_FOUND', message: 'نشانی درخواستی یافت نشد.' } }, 404);
  return ctx.html(pages.notFound(ctx), 404);
}

function methodNotAllowed(ctx) {
  if (ctx.isApi) return ctx.json({ error: { code: 'METHOD', message: 'این روش مجاز نیست.' } }, 405);
  return ctx.html(pages.renderError(ctx, { status: 405, code: 'METHOD', messageFa: 'روش این درخواست برای این نشانی مجاز نیست.' }), 405);
}

async function fail(ctx, err) {
  const e = normalize(err);
  if (err && err.mfa) {
    return ctx.redirect('/login?mfa=1&id=' + encodeURIComponent(String(err.identifier || (ctx.body && ctx.body.identifier) || '')), 302);
  }
  if (err && err.redirect && !ctx.res.sent) return ctx.redirect(err.redirect, 302);
  if (e.status >= 500) {
    logger.error('request failed', { id: ctx.id, path: ctx.path, err: String((err && err.stack) || e.message).slice(0, 400), user: ctx.user ? ctx.user.id : null });
  } else if (e.status !== 404 || ctx.path.indexOf('/assets/') !== 0) {
    logger.warn('request rejected', { id: ctx.id, path: ctx.path, status: e.status, code: e.code, msg: String(e.messageFa).slice(0, 160) });
  }
  if (ctx.res.sent) return finish(ctx);
  if (ctx.isApi) return ctx.json(e.toJSON ? e.toJSON() : { error: { code: e.code, message: e.messageFa } }, e.status);
  const html = pages.renderError(ctx, Object.assign({}, e, { stack: err && err.stack, cause: err && err.cause ? err : undefined }));
  return ctx.html(html, e.status);
}

function finish(ctx) {
  if (!ctx.res.sent) ctx.res.end();
  const ms = Date.now() - ctx.startedAt;
  if (ctx.path.indexOf('/assets/') !== 0) {
    logger.http && logger.http('res', { id: ctx.id, m: ctx.method, p: ctx.path, s: ctx.res.statusCode, ms });
  }
  return null;
}

/* --------------------------------- boot ----------------------------------- */

let server = null;
let timers = [];

async function boot() {
  handle.router = buildRouter();
  if (config.isInstalled()) {
    try {
      await db.init();
      const info = await db.serverInfo();
      logger.info('database ready', { version: info && info.version });
    } catch (e) {
      logger.error('database unavailable at boot', { err: String(e.message).slice(0, 200) });
      if (config.app.env === 'production' && /ECONNREFUSED|ENOTFOUND|ER_ACCESS_DENIED/.test(String(e.code || e.message))) {
        // keep serving: /healthz must report the outage instead of a crash loop
      }
    }
  } else {
    logger.warn('not installed yet — serving the setup wizard at /install');
  }
  startTimers();
  return handle;
}

function startTimers() {
  if (!config.isInstalled()) return;
  // In-process fallback for the cron tick: hosts that cannot run a real cron
  // still get expirations and queue draining. Cheap + idempotent.
  const t = setInterval(async () => {
    try {
      const r = await jobs.runAll({ via: 'in-process' });
      if (r.sessions_closed || r.subs_lapsed || r.jobs) logger.info('tick', { sessions: r.sessions_closed, subs: r.subs_lapsed, jobs: r.jobs, failed: r.failed });
    } catch (e) { logger.warn('tick failed', { err: String(e.message).slice(0, 140) }); }
  }, 5 * 60 * 1000);
  t.unref && t.unref();
  const g = setInterval(() => { sec.sweepMemory(); }, 10 * 60 * 1000);
  g.unref && g.unref();
  timers.push(t, g);
}

function stop() {
  timers.forEach((t) => clearInterval(t));
  timers = [];
  if (server) server.close();
  return db.close().catch(() => {});
}

function createServer() {
  server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      logger.error('handler crash', { err: String((e && e.stack) || e).slice(0, 400) });
      try { res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('خطای داخلی'); } catch (e2) { /* gone */ }
    });
  });
  server.on('clientError', (err, socket) => { if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); });
  server.keepAliveTimeout = 20000;
  server.headersTimeout = 25000;
  return server;
}

async function start(opts) {
  const o = opts || {};
  await boot();
  const s = createServer();
  const port = o.port || config.app.port || 3000;
  const host = o.host || config.app.host || '0.0.0.0';
  await new Promise((resolve) => s.listen(port, host, resolve));
  logger.info('listening', { port, host, env: config.app.env, installed: config.isInstalled() });
  return s;
}

process.on('unhandledRejection', (r) => logger.error('unhandled rejection', { err: String((r && r.stack) || r).slice(0, 400) }));
process.on('uncaughtException', (err) => {
  logger.error('uncaught exception', { err: String((err && err.stack) || err).slice(0, 600) });
  setTimeout(() => process.exit(1), 250);
});

module.exports = { handle, boot, start, stop, createServer, buildRouter, healthPayload, isInstalledCached };
