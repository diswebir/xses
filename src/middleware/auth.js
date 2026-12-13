'use strict';
const db = require('../db');
const { randomToken } = require('../security');

const CENTER_ROLES = ['center_owner', 'psychologist', 'staff'];

/** کاربر ورودی را از سشن بارگذاری می‌کند (فقط اگر فعال باشد). */
async function loadUser(req, res, next) {
  try {
    if (req.session && req.session.userId) {
      const u = await db.one(
        'SELECT u.id, u.center_id, u.role, u.name, u.email, u.is_active, c.is_active AS center_active, c.name AS center_name FROM users u LEFT JOIN centers c ON c.id = u.center_id WHERE u.id = ?',
        [req.session.userId]
      );
      if (u && u.is_active && (u.role === 'super_admin' || (u.center_id && u.center_active))) {
        req.user = u;
        res.locals.user = u;
      } else {
        delete req.session.userId;
      }
    }
    next();
  } catch (e) {
    next(e);
  }
}

function requireUser(req, res, next) {
  if (!req.user) return res.redirect('/login');
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.redirect('/login');
    if (!roles.includes(req.user.role)) {
      return res.status(403).render('error', { title: 'دسترسی ندارید', message: 'این بخش برای نقش شما فعال نیست.' });
    }
    next();
  };
}

/** توکن CSRF به‌صورت lazy ساخته می‌شود تا برای بازدیدکنندگان بی‌سشن، سشن بی‌دلیل ذخیره نشود. */
function csrfLocal(req, res, next) {
  Object.defineProperty(res.locals, 'csrf', {
    get() {
      if (!req.session.csrf) req.session.csrf = randomToken(24);
      return req.session.csrf;
    },
    enumerable: true, // Express با for...in کپی می‌کند؛ باید شمارش‌پذیر باشد
    configurable: true,
  });
  next();
}

function csrfProtect(req, res, next) {
  if (req.method !== 'POST') return next();
  // API آزمون با توکن QR و nonce هر تب محافظت می‌شود؛ نیازی به CSRF فرم ندارد.
  if (/^\/t\/[^/]+\/api\//.test(req.path)) return next();
  const sent = req.body && req.body._csrf;
  if (!sent || !req.session || sent !== req.session.csrf) {
    return res.status(403).render('error', { title: 'درخواست نامعتبر', message: 'توکن امنیتی نامعتبر است. صفحه را دوباره باز کنید.' });
  }
  next();
}

function flashLocal(req, res, next) {
  res.locals.flash = req.session ? req.session.flash || null : null;
  if (req.session) delete req.session.flash;
  res.setFlash = (type, msg) => { req.session.flash = { type, msg }; };
  next();
}

module.exports = { loadUser, requireUser, requireRole, csrfLocal, csrfProtect, flashLocal, CENTER_ROLES };
