'use strict';
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { randomToken, sha256 } = require('./crypto');
const db = require('./db');

const SESSION_HOURS = 12;
const SESSION_COOKIE = 'xs_sid';
const CSRF_COOKIE = 'xs_csrf';

const hashPassword = (pw) => bcrypt.hash(pw, 12);
const verifyPassword = (pw, hash) => bcrypt.compare(pw, hash);

function cookieOpts(req, maxAgeMs) {
  const secure = (process.env.BASE_URL || '').startsWith('https://');
  const o = { httpOnly: true, sameSite: 'lax', secure, path: '/' };
  if (maxAgeMs) o.maxAge = maxAgeMs;
  return o;
}

async function createSession(res, req, userId) {
  const sid = randomToken(32);
  const expires = new Date(Date.now() + SESSION_HOURS * 3600e3);
  await db.query('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)',
    [sha256(sid), userId, expires]);
  res.cookie(SESSION_COOKIE, sid, cookieOpts(req, SESSION_HOURS * 3600e3));
}

async function destroySession(req, res) {
  const sid = req.cookies && req.cookies[SESSION_COOKIE];
  if (sid) await db.query('DELETE FROM sessions WHERE id = ?', [sha256(sid)]);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/** Loads the logged-in user (if any) into req.user and sets res.locals. */
async function loadUser(req, res, next) {
  try {
    const sid = req.cookies && req.cookies[SESSION_COOKIE];
    req.user = null;
    if (sid) {
      const u = await db.one(`SELECT u.id, u.center_id, u.role, u.email, u.full_name, u.active,
          c.status AS center_status
        FROM sessions s JOIN users u ON u.id = s.user_id
        LEFT JOIN centers c ON c.id = u.center_id
        WHERE s.id = ? AND s.expires_at > NOW()`, [sha256(sid)]);
      if (u && u.active && (!u.center_id || u.center_status === 'active')) req.user = u;
    }
    res.locals.user = req.user;
    next();
  } catch (e) {
    next(e);
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.redirect('/login');
    if (roles.length && !roles.includes(req.user.role)) return res.status(403).render('error', { title: 'دسترسی ندارید', message: 'اجازه‌ی دسترسی به این صفحه را ندارید.' });
    next();
  };
}

/** Double-submit CSRF token: a random cookie that must be echoed in every POST form. */
function csrf(req, res, next) {
  let token = req.cookies && req.cookies[CSRF_COOKIE];
  if (!token) {
    token = randomToken(24);
    res.cookie(CSRF_COOKIE, token, cookieOpts(req));
  }
  req.csrfToken = token;
  res.locals.csrf = token;
  if (req.method === 'POST') {
    const sent = (req.body && req.body._csrf) || req.get('x-csrf-token');
    const { safeEqual } = require('./crypto');
    if (!sent || !safeEqual(sent, token)) {
      return res.status(403).render('error', { title: 'خطای امنیتی', message: 'درخواست معتبر نیست. صفحه را دوباره باز کنید و تلاش کنید.' });
    }
  }
  next();
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60e3, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
  message: 'تعداد تلاش‌های ورود بیش از حد است. بعداً دوباره تلاش کنید.',
});

const patientLimiter = rateLimit({
  windowMs: 60e3, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false,
  message: 'درخواست‌ها بیش از حد است. کمی صبر کنید.',
});

async function audit(centerId, userId, action, target, ip) {
  await db.query('INSERT INTO audit_logs (center_id, user_id, action, target, ip) VALUES (?, ?, ?, ?, ?)',
    [centerId || null, userId || null, action, target ? String(target).slice(0, 190) : null, ip ? String(ip).slice(0, 64) : null]);
}

module.exports = {
  hashPassword, verifyPassword, createSession, destroySession, loadUser, requireRole,
  csrf, loginLimiter, patientLimiter, audit, cookieOpts, SESSION_COOKIE, CSRF_COOKIE,
};
