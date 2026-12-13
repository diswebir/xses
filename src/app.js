'use strict';
const path = require('path');
const express = require('express');
const session = require('express-session');

const config = require('./config');
const db = require('./db');
const { securityHeaders, ensureCsrf, checkCsrf, verifyPassword } = require('./security');
const reportText = require('./report-text');

const MemoryStore = session.MemoryStore;

// ذخیره‌ساز سشن: قبل از نصب در حافظه، بعد از نصب در MySQL
class DynamicStore extends session.Store {
  constructor() {
    super();
    this.mem = new MemoryStore();
  }
  _db() {
    try { db.getPool(); return true; } catch (e) { return false; }
  }
  get(sid, cb) {
    if (!this._db()) return this.mem.get(sid, cb);
    db.one('SELECT data, expires FROM sessions WHERE sid = ?', [sid])
      .then((row) => {
        if (!row || Number(row.expires) < Date.now()) return cb(null, null);
        cb(null, JSON.parse(row.data));
      })
      .catch(cb);
  }
  set(sid, sess, cb) {
    if (!this._db()) return this.mem.set(sid, sess, cb);
    const exp = sess.cookie && sess.cookie.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + 864e5;
    db.query('REPLACE INTO sessions (sid, data, expires) VALUES (?, ?, ?)', [sid, JSON.stringify(sess), exp])
      .then(() => cb && cb(null)).catch((e) => cb && cb(e));
  }
  destroy(sid, cb) {
    if (!this._db()) return this.mem.destroy(sid, cb);
    db.query('DELETE FROM sessions WHERE sid = ?', [sid])
      .then(() => cb && cb(null)).catch((e) => cb && cb(e));
  }
  touch(sid, sess, cb) { this.set(sid, sess, cb); }
}

// محدودکننده تلاش ورود (در حافظه؛ برای چند پروسه کافی است ورودی‌های کنترل‌شده)
const loginFails = new Map();
function loginLocked(key) {
  const rec = loginFails.get(key);
  return rec && rec.count >= 5 && Date.now() - rec.at < 15 * 60 * 1000;
}
function recordFail(key) {
  const rec = loginFails.get(key) || { count: 0, at: 0 };
  rec.count += 1; rec.at = Date.now();
  loginFails.set(key, rec);
}

function createApp() {
  const app = express();
  const cfg = config.loadConfig();
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, '..', 'views'));
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(express.json({ limit: '100kb' }));
  app.use(securityHeaders);
  app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '1h' }));

  app.use(session({
    name: 'psy.sid',
    secret: cfg.sessionSecret,
    resave: false,
    saveUninitialized: false,
    store: new DynamicStore(),
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: 'auto',
      maxAge: 8 * 60 * 60 * 1000,
    },
  }));

  app.use((req, res, next) => {
    res.locals.siteName = cfg.siteName;
    res.locals.text = reportText;
    res.locals.user = null;
    res.locals.csrf = ensureCsrf(req);
    res.locals.flash = req.session.flash || null;
    delete req.session.flash;
    next();
  });

  // ---- نصب‌کننده ----
  app.use('/install', require('./routes/install'));
  app.use((req, res, next) => {
    if (!config.isInstalled() && !req.path.startsWith('/install')) return res.redirect('/install');
    next();
  });

  // ---- کاربر فعلی ----
  app.use(async (req, res, next) => {
    if (!req.session.userId) return next();
    try {
      const u = await db.one('SELECT id, role, name, center_id, status FROM users WHERE id = ?', [req.session.userId]);
      if (!u || u.status !== 'active') {
        req.session.userId = null;
        return next();
      }
      if (u.role !== 'superadmin') {
        const c = await db.one('SELECT id, name, status, package_expires_at, used_assessments, package_id FROM centers WHERE id = ?', [u.center_id]);
        if (!c || c.status !== 'active') { req.session.userId = null; return next(); }
        u.center = c;
      }
      req.user = u;
      res.locals.user = u;
      next();
    } catch (e) { next(e); }
  });

  function requireRole(...roles) {
    return (req, res, next) => {
      if (!req.user) return res.redirect('/login');
      if (!roles.includes(req.user.role)) return res.status(403).render('error', { title: 'دسترسی ندارید', message: 'این بخش برای نقش شما فعال نیست.' });
      next();
    };
  }
  app.locals.requireRole = requireRole;

  // ---- ورود / خروج ----
  app.get('/', (req, res) => {
    if (!req.user) return res.redirect('/login');
    return res.redirect(req.user.role === 'superadmin' ? '/admin' : '/center');
  });

  app.get('/login', (req, res) => {
    if (req.user) return res.redirect('/');
    res.render('login', { title: 'ورود', error: null });
  });

  app.post('/login', checkCsrf, async (req, res, next) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const key = `${req.ip}|${email}`;
    if (loginLocked(key)) {
      return res.status(429).render('login', { title: 'ورود', error: 'تلاش‌های ناموفق زیاد بود. ۱۵ دقیقه بعد دوباره امتحان کنید.' });
    }
    try {
      const u = await db.one('SELECT * FROM users WHERE email = ? AND status = "active"', [email]);
      if (!u || !verifyPassword(String(req.body.password || ''), u.password_hash)) {
        recordFail(key);
        return res.status(401).render('login', { title: 'ورود', error: 'ایمیل یا رمز عبور نادرست است.' });
      }
      loginFails.delete(key);
      req.session.regenerate((err) => {
        if (err) return next(err);
        req.session.userId = u.id;
        req.session.save(() => {
          db.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [u.id]).catch(() => {});
          res.redirect(u.role === 'superadmin' ? '/admin' : '/center');
        });
      });
    } catch (e) { next(e); }
  });

  app.post('/logout', checkCsrf, (req, res) => {
    req.session.destroy(() => res.redirect('/login'));
  });

  app.use('/admin', require('./routes/admin'));
  app.use('/center', require('./routes/center'));
  app.use('/t', require('./routes/patient'));

  app.use((req, res) => res.status(404).render('error', { title: 'یافت نشد', message: 'صفحه مورد نظر پیدا نشد.' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).render('error', { title: 'خطا', message: 'خطایی رخ داد. لطفاً دوباره تلاش کنید.' });
  });

  return app;
}

// بارگذاری اتصال دیتابیس اگر نصب شده باشد
async function bootDb() {
  if (!config.isInstalled()) return;
  const cfg = config.loadConfig();
  db.setPool(db.createPool(cfg.db));
}

module.exports = { createApp, bootDb };
