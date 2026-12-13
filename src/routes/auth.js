'use strict';

/**
 * مسیرهای احراز هویت (ورود/خروج)
 * - ورود برای سوپرادمین و مرکز
 * - محدودیت نرخ
 * - مقایسه زمان-ثابت و هش رمز
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const config = require('../../config');
const { verifyPassword, hashPassword } = require('../lib/security');
const { cleanStr, safeReturnTo, clientIp } = require('../lib/http');
const { audit } = require('../lib/audit');
const { setFlash } = require('../middleware/view');
const { isInstalled } = require('./install');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: config.limits.loginWindowMs,
  max: config.limits.loginMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: { message: 'تعداد تلاش‌های ورود بیش از حد مجاز است. کمی بعد دوباره تلاش کنید.', code: 'RATE_LIMIT' } },
  handler: (req, res) => {
    if (req.accepts('html')) {
      return res.status(429).render('auth/login', {
        title: 'ورود',
        error: 'تعداد تلاش‌های ورود بیش از حد مجاز است. لطفاً ۱۵ دقیقه بعد دوباره تلاش کنید.',
        values: { username: cleanStr(req.body.username, 80) },
        next: req.query.next || '',
      });
    }
    return res.status(429).json({ ok: false, error: { message: 'تعداد تلاش‌های ورود زیاد است.', code: 'RATE_LIMIT' } });
  },
});

function loginView(res, status, data) {
  return res.status(status).render('auth/login', {
    title: 'ورود به پنل',
    error: data.error || null,
    values: data.values || {},
    next: data.next || '',
    layout: 'layout',
  });
}

router.get('/login', (req, res) => {
  if (!isInstalled()) return res.redirect('/install');
  if (req.user) return res.redirect(req.user.role === 'superadmin' ? '/admin' : '/center');
  loginView(res, 200, {});
});

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    if (!isInstalled()) return res.redirect('/install');
    const username = cleanStr(req.body.username, 80).toLowerCase();
    const password = String(req.body.password || '');
    const remember = req.body.remember === '1';
    const account = await db.get().get('SELECT * FROM accounts WHERE username = ?', [username]);
    const ok = account ? await verifyPassword(password, account.password_hash) : false;
    if (!ok || account.status !== 'active') {
      await audit({ actorType: 'system', action: 'login.fail', details: `username=${username}`, ip: clientIp(req) });
      return loginView(res, 200, {
        error: 'نام کاربری یا رمز عبور نادرست است.',
        values: { username: req.body.username },
        next: req.body.next || '',
      });
    }
    // بررسی وضعیت مرکز
    if (account.role === 'center' && account.center_id) {
      const center = await db.get().get('SELECT * FROM centers WHERE id = ?', [account.center_id]);
      if (!center || center.status !== 'active') {
        return loginView(res, 403, {
          error: 'حساب این مرکز غیرفعال است. با پشتیبانی تماس بگیرید.',
          values: { username: req.body.username },
        });
      }
    }
    req.session.accountId = account.id;
    req.session.role = account.role;
    if (remember) req.session.cookie.maxAge = 1000 * 60 * 60 * 24 * 14;
    await db.get().run('UPDATE accounts SET last_login_at = ?, last_login_ip = ? WHERE id = ?', [
      db.nowUtc(),
      String(clientIp(req)).slice(0, 64),
      account.id,
    ]);
    await audit({ actorType: account.role, actorId: account.id, centerId: account.center_id, action: 'login.ok', ip: clientIp(req) });
    const next = safeReturnTo(req.body.next, account.role === 'superadmin' ? '/admin' : '/center');
    return res.redirect(next);
  } catch (err) {
    next(err);
  }
});

router.post('/logout', (req, res) => {
  const uid = req.session && req.session.accountId;
  if (req.session) {
    req.session.destroy(() => {
      res.clearCookie(config.security.sessionName);
      res.redirect('/login');
    });
    if (uid) audit({ actorType: 'system', actorId: uid, action: 'logout' });
  } else {
    res.redirect('/login');
  }
});

module.exports = router;
