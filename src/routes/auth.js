'use strict';
const express = require('express');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { audit } = require('../services/audit');

function authRouter() {
  const r = express.Router();
  r.use(express.urlencoded({ extended: false, limit: '20kb' }));

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: 'تعداد تلاش‌ها زیاد است. ۱۵ دقیقه صبر کنید.',
  });

  r.get('/', (req, res) => {
    if (!req.user) return res.redirect('/login');
    if (req.user.role === 'super_admin') return res.redirect('/admin');
    return res.redirect('/center');
  });

  r.get('/login', (req, res) => {
    if (req.user) return res.redirect('/');
    res.render('login', { title: 'ورود', error: null });
  });

  r.post('/login', loginLimiter, async (req, res, next) => {
    try {
      const email = String((req.body && req.body.email) || '').trim().toLowerCase();
      const password = String((req.body && req.body.password) || '');
      const u = email ? await db.one('SELECT * FROM users WHERE email = ?', [email]) : null;
      const ok = u && u.is_active && (await bcrypt.compare(password, u.password_hash));
      if (!ok) {
        await audit({ action: 'auth.login_failed', meta: { email } }).catch(() => {});
        return res.status(401).render('login', { title: 'ورود', error: 'ایمیل یا رمز عبور اشتباه است.' });
      }
      await new Promise((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
      req.session.userId = u.id;
      req.session.csrf = null;
      await db.query('UPDATE users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?', [u.id]);
      await audit({ centerId: u.center_id, userId: u.id, action: 'auth.login' }).catch(() => {});
      return res.redirect('/');
    } catch (e) {
      return next(e);
    }
  });

  r.post('/logout', (req, res, next) => {
    req.session.destroy((err) => {
      if (err) return next(err);
      res.clearCookie('xses.sid');
      res.redirect('/login');
    });
  });

  return r;
}

module.exports = { authRouter };
