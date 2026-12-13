'use strict';

/**
 * ساخت اپلیکیشن Express
 * =====================================================================
 * ترتیب میان‌افزارها مهم است:
 *   1) پایه: helmet-like headers، compression ساده، body parser، cookie
 *   2) نشست، کاربر، CSRF، locals
 *   3) مسیرها: install (بدون نشست)، عمومی، احراز هویت، پورتال آزمون، پنل‌ها
 *   4) مدیریت خطا و 404
 */

const path = require('path');
const fs = require('fs');
const express = require('express');
const session = require('express-session');
const cookieParser = require('cookie-parser');
const ejs = require('ejs');

const config = require('../config');
const db = require('./db');
const { loadUser, csrfProtect } = require('./middleware/auth');
const { viewLocals, consumeFlash, setFlash } = require('./middleware/view');
const { makeCsrf, sessionFingerprint, AppError, NotFoundError } = require('./lib/http');
const { isInstalled } = require('./routes/install');

/** نشست حافظه‌ای با محدودیت؛ در cPanel/Passenger پایدار است */
class SimpleStore extends session.Store {
  constructor(opts = {}) {
    super();
    this.sessions = new Map();
    this.ttl = opts.ttl || 1000 * 60 * 60 * 10;
    this.max = opts.max || 20000;
    this.timer = setInterval(() => this.cleanup(), 5 * 60 * 1000);
    this.timer.unref && this.timer.unref();
  }
  get(sid, cb) {
    const s = this.sessions.get(sid);
    if (!s) return cb(null, null);
    if (s.__expires && Date.now() > s.__expires) {
      this.sessions.delete(sid);
      return cb(null, null);
    }
    cb(null, JSON.parse(s.__data));
  }
  set(sid, sess, cb) {
    const expires = sess.cookie && sess.cookie.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + this.ttl;
    if (this.sessions.size >= this.max) this.cleanup(true);
    this.sessions.set(sid, { __expires: expires, __data: JSON.stringify(sess) });
    cb && cb(null);
  }
  destroy(sid, cb) {
    this.sessions.delete(sid);
    cb && cb(null);
  }
  touch(sid, sess, cb) {
    const s = this.sessions.get(sid);
    if (s) s.__expires = sess.cookie && sess.cookie.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + this.ttl;
    cb && cb(null);
  }
  cleanup(force) {
    const now = Date.now();
    for (const [k, v] of this.sessions.entries()) {
      if (now > v.__expires) this.sessions.delete(k);
      else if (force && this.sessions.size > this.max * 0.9) break;
    }
  }
}

function createApp() {
  config.ensureSecrets && config.ensureSecrets();
  const app = express();
  app.set('trust proxy', config.app.trustProxy === '1' || config.app.trustProxy === true ? 1 : false);
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, '..', 'views'));
  app.disable('x-powered-by');

  // ------------- سرصفحه‌های امنیتی -------------
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "font-src 'self' data:",
        "connect-src 'self'",
        "form-action 'self'",
        "frame-ancestors 'self'",
        "base-uri 'self'",
        "object-src 'none'",
      ].join('; ')
    );
    if (config.app.forceHttps && req.headers['x-forwarded-proto'] === 'http') {
      return res.redirect(301, 'https://' + req.headers.host + req.originalUrl);
    }
    next();
  });

  // ------------- پایه -------------
  app.use(express.urlencoded({ extended: false, limit: '256kb' }));
  app.use(express.json({ limit: '256kb' }));
  app.use(cookieParser());
  app.use('/public', express.static(path.join(__dirname, '..', 'public'), { maxAge: '7d', index: false }));
  app.use('/css', express.static(path.join(__dirname, '..', 'public', 'css'), { maxAge: '7d' }));
  app.use('/js', express.static(path.join(__dirname, '..', 'public', 'js'), { maxAge: '7d' }));
  app.use('/fonts', express.static(path.join(__dirname, '..', 'public', 'fonts'), { maxAge: '30d' }));
  app.use('/img', express.static(path.join(__dirname, '..', 'public', 'img'), { maxAge: '30d' }));

  // ------------- EJS layout engine (simple) -------------
  app.use((req, res, next) => {
    const render = res.render.bind(res);
    res.render = (view, locals = {}, cb) => {
      const merged = { ...res.locals, ...locals };
      const layoutName = merged.layout || 'layout';
      const opts = sanitizeRenderOptions(merged);
      // رندر محتوا
      app.render(view, opts, (err, body) => {
        if (err) return (cb || ((e) => next(e)))(err);
        if (!layoutName) return (cb || ((e, html) => res.send(html)))(null, body);
        app.render(layoutName, { ...opts, body }, (err2, html) => {
          if (err2) return (cb || ((e) => next(e)))(err2);
          if (cb) return cb(null, html);
          res.send(html);
        });
      });
    };
    next();
  });

  // ------------- نشست -------------
  const store = new SimpleStore({ ttl: config.security.sessionMaxAgeMs });
  app.use(
    session({
      name: config.security.sessionName,
      secret: config.app.sessionSecret || 'dev-secret-change-me',
      resave: false,
      saveUninitialized: false,
      store,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.app.cookieSecure,
        maxAge: config.security.sessionMaxAgeMs,
      },
    })
  );

  // ------------- locals و کاربر -------------
  // ترتیب مهم است: ابتدا کاربر بارگذاری می‌شود تا locals به user/center/license دسترسی داشته باشد
  app.use(loadUser);
  app.use(consumeFlash);
  app.use(viewLocals);

  // CSRF برای مسیرهای تغییردهنده (به‌جز مسیرهای عمومی آزمون که با guest token محافظت می‌شوند)
  const csrfOnly = csrfProtect((req) => sessionFingerprint(req));
  app.use((req, res, next) => {
    if (req.path.startsWith('/exam/') || req.path === '/install/step2/test') return next();
    if (req.path.startsWith('/t/') && (req.path.endsWith('/start') || req.path.includes('/start'))) return next();
    if (req.path.startsWith('/install/')) return next();
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    return csrfOnly(req, res, next);
  });

  // ------------- مسیرها -------------
  // نصب
  const install = require('./routes/install');
  app.use('/install', install.router);

  // آیا نصب شده؟ قبل از همه مسیرهای پنل بررسی می‌شود
  app.use((req, res, next) => {
    if (req.path.startsWith('/install') || req.path.startsWith('/css') || req.path.startsWith('/js') || req.path.startsWith('/fonts') || req.path.startsWith('/img') || req.path.startsWith('/favicon') || req.path === '/healthz' || req.path === '/robots.txt') {
      return next();
    }
    if (!isInstalled()) return res.redirect('/install');
    next();
  });

  // عمومی
  app.get('/', (req, res, next) => {
    if (req.user) return res.redirect(req.user.role === 'superadmin' ? '/admin' : '/center');
    res.render('public/home', {
      title: 'خانه',
      ogTitle: 'روان‌سنج — پلتفرم حرفه‌ای آزمون شخصیت NEO PI-R برای مراکز مشاوره',
      layout: 'public-layout',
      publicPage: true,
      description: 'اجرای آزمون شخصیت NEO PI-R با سنجش تطبیقی، سوالات اعتبارسنجی پنهان و گزارش تحلیلی جامع، مخصوص مراکز مشاوره و روان‌شناسی. اجرای آزمون با کارت QR و موبایل مراجع.',
    });
  });
  app.get('/healthz', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

  // robots.txt — صفحه عمومی برای موتورهای جست‌وجو، بخش‌های خصوصی مسدود
  app.get('/robots.txt', (req, res) => {
    res.type('text/plain; charset=utf-8').send(
      [
        'User-agent: *',
        'Allow: /$',
        'Allow: /public/',
        'Disallow: /admin',
        'Disallow: /center',
        'Disallow: /exam',
        'Disallow: /t/',
        'Disallow: /install',
        'Disallow: /login',
        '',
      ].join('\n')
    );
  });

  // احراز هویت
  app.use('/', require('./routes/auth'));

  // پورتال آزمون (عمومی)
  app.use('/', require('./routes/portal'));

  // پنل‌ها
  app.use('/admin', require('./routes/admin'));
  app.use('/center', require('./routes/center'));

  // ------------- 404 -------------
  app.use((req, res) => {
    if (req.accepts('html')) {
      return renderErrorPage(req, res, 404, 'صفحه یافت نشد', 'صفحه‌ای که دنبال آن هستید وجود ندارد.');
    }
    res.status(404).json({ ok: false, error: { message: 'Not found', code: 'NOT_FOUND' } });
  });

  // ------------- خطاها -------------
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    // قطع اتصال پایگاه‌داده: پیام فارسی و کنش‌پذیر، نه «خطای غیرمنتظره»
    const dbDown =
      err.code === 'ECONNREFUSED' ||
      err.code === 'PROTOCOL_CONNECTION_LOST' ||
      err.code === 'ER_ACCESS_DENIED_ERROR' ||
      err.code === 'ETIMEDOUT' ||
      err.code === 'POOL_CLOSED' ||
      /connect ECONNREFUSED|Connection lost|Pool is closed/i.test(err.message || '');
    if (dbDown) {
      // eslint-disable-next-line no-console
      console.error('[db-down]', req.method, req.originalUrl, err.code || err.message);
      if (req.accepts('json') && req.path.startsWith('/exam/')) {
        return res.status(503).json({
          ok: false,
          error: {
            message: 'ارتباط با سرور موقتاً برقرار نیست. پاسخ‌های ثبت‌شده شما محفوظ است؛ لطفاً چند لحظه بعد دوباره تلاش کنید.',
            code: 'DB_UNAVAILABLE',
          },
        });
      }
      if (req.accepts('html')) {
        return renderErrorPage(
          req,
          res,
          503,
          'سرور موقتاً در دسترس نیست',
          'ارتباط با پایگاه‌داده برقرار نشد. اگر چند دقیقه بعد هم ادامه داشت، با پشتیبانی تماس بگیرید. داده‌های ثبت‌شده شما حفظ می‌شود.'
        );
      }
      return res.status(503).json({ ok: false, error: { message: 'Service temporarily unavailable', code: 'DB_UNAVAILABLE' } });
    }
    if (status >= 500) {
      // eslint-disable-next-line no-console
      console.error('[error]', req.method, req.originalUrl, err.message);
      try {
        fs.appendFileSync(path.join(config.storageDir, 'logs', 'error.log'), `[${new Date().toISOString()}] ${req.method} ${req.originalUrl} :: ${err.stack || err.message}\n`);
      } catch (e) {
        /* ignore */
      }
    }
    if (req.accepts('html') && !req.path.startsWith('/exam/')) {
      return renderErrorPage(
        req,
        res,
        status,
        status === 404 ? 'یافت نشد' : 'خطا',
        err.expose ? err.message : 'خطای غیرمنتظره‌ای رخ داد. لطفاً بعداً دوباره تلاش کنید.'
      );
    }
    res.status(status).json({ ok: false, error: { message: err.expose ? err.message : 'Internal error', code: err.code || 'ERROR' } });
  });

  return app;
}

/** رندر امن صفحه خطا (بدون وابستگی به locals قبلی) */
function renderErrorPage(req, res, status, title, message) {
  const config = require('../config');
  const { makeCsrf, sessionFingerprint } = require('./lib/http');
  const { faNum, faInt, faPct, faT, faMinutes, faToman } = require('./lib/format');
  const { formatJalali, formatJalaliDateTime, toJalali } = require('./lib/jalali');
  let csrfToken = '';
  let user = null;
  try {
    csrfToken = makeCsrf(config.app.appSecret, sessionFingerprint(req));
    user = req.user || null;
  } catch (e) {
    /* ignore */
  }
  const locals = {
    ...res.locals,
    app: { name: config.app.name, nameEn: config.app.nameEn, version: config.app.version, baseUrl: config.app.baseUrl, logoText: config.app.logoText, supportEmail: config.app.supportEmail },
    user,
    center: user && user.role === 'center' ? user._center : null,
    license: (user && user._license) || null,
    csrfToken,
    currentPath: req.path,
    query: req.query || {},
    flash: null,
    nowJalali: formatJalali(new Date(), { long: true }),
    faNum, faInt, faPct, faT, faMinutes, faToman,
    jalali: formatJalali, jalaliDateTime: formatJalaliDateTime, jalaliParts: toJalali,
    title,
    message,
    code: status,
  };
  const layout = req.user ? 'layout' : 'public-layout';
  const ejs = require('ejs');
  const path = require('path');
  try {
    const messageFile = path.join(__dirname, '..', 'views', 'errors', 'message.ejs');
    const layoutFile = path.join(__dirname, '..', 'views', layout + '.ejs');
    const body = ejs.render(require('fs').readFileSync(messageFile, 'utf8'), locals, { filename: messageFile });
    const html = ejs.render(require('fs').readFileSync(layoutFile, 'utf8'), { ...locals, body }, { filename: layoutFile });
    return res.status(status).send(html);
  } catch (e) {
    return res.status(status).type('html').send(`<html dir="rtl"><body style="font-family:Tahoma;padding:40px"><h1>${title}</h1><p>${message}</p></body></html>`);
  }
}

/**
 * EJS گزینه‌هایی مثل client / cache / filename / root / async را از خودِ داده تفسیر می‌کند؛
 * اگر یکی از این کلیدها در locals باشد، رفتار رندر (از جمله include) خراب می‌شود.
 * این تابع چنین کلیدهایی را با نام امن جایگزین می‌کند (__key) و کلید اصلی را حذف می‌کند.
 */
const EJS_RESERVED = new Set([
  'client', 'cache', 'filename', 'root', 'views', 'context', 'compileDebug', 'debug',
  'delimiter', 'openDelimiter', 'closeDelimiter', 'async', 'strict', 'rmWhitespace',
  'localsName', 'escapeFunction', 'outputFunctionName', 'includer', 'destructuredLocals',
  '_with',
]);
function sanitizeRenderOptions(obj) {
  const out = {};
  for (const [key, value] of Object.entries(obj)) {
    if (EJS_RESERVED.has(key)) {
      out['__' + key] = value;
    } else {
      out[key] = value;
    }
  }
  return out;
}

module.exports = { createApp, SimpleStore };
