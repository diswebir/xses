'use strict';

/**
 * میان‌افزارهای احراز هویت و دسترسی
 * ---------------------------------------------------
 * - نیاز به ورود برای پنل سوپرادمین/مرکز
 * - جداسازی چندمرکزی: مرکز فقط به داده‌های خودش دسترسی دارد
 * - بررسی وضعیت لایسنس و سهمیه
 */

const db = require('../db');
const { UnauthorizedError, ForbiddenError } = require('../lib/http');

/** بارگذاری کاربر از نشست در req.user */
async function loadUser(req, res, next) {
  try {
    if (!req.session || !req.session.accountId) return next();
    const account = await db.get().get(
      'SELECT * FROM accounts WHERE id = ? AND status = ?',
      [req.session.accountId, 'active']
    );
    if (!account) {
      req.session = null;
      return next();
    }
    // بررسی لایسنس برای نقش مرکز
    if (account.role === 'center' && account.center_id) {
      const center = await db.get().get('SELECT * FROM centers WHERE id = ?', [account.center_id]);
      const license = account.license_code
        ? await db.get().get('SELECT * FROM licenses WHERE code = ?', [account.license_code])
        : null;
      account._center = center || null;
      account._license = license || null;
    }
    req.user = account;
    next();
  } catch (e) {
    next(e);
  }
}

function wantsJson(req) {
  return (
    req.xhr ||
    req.path.startsWith('/api/') ||
    (req.accepts(['html', 'json']) === 'json' && req.is('application/json'))
  );
}

/** نیازمند ورود (هر نقش) */
function requireAuth(req, res, next) {
  if (!req.user) {
    if (wantsJson(req)) {
      return res.status(401).json({ ok: false, error: { message: 'ابتدا وارد شوید.', code: 'UNAUTHORIZED' } });
    }
    return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl || '/'));
  }
  next();
}

/** فقط سوپرادمین */
function requireSuperAdmin(req, res, next) {
  if (!req.user) {
    if (wantsJson(req)) {
      return res.status(401).json({ ok: false, error: { message: 'ابتدا وارد شوید.', code: 'UNAUTHORIZED' } });
    }
    return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl || '/'));
  }
  if (req.user.role !== 'superadmin') {
    // مرکز وارد‌شده به پنل خودش هدایت می‌شود
    if (req.user.role === 'center') return res.redirect('/center');
    return next(new ForbiddenError('این بخش مخصوص مدیر سیستم است.'));
  }
  next();
}

/** فقط مرکز (یا سوپرادمین برای پشتیبانی) */
function requireCenter(req, res, next) {
  if (!req.user) {
    if (wantsJson(req)) {
      return res.status(401).json({ ok: false, error: { message: 'ابتدا وارد شوید.', code: 'UNAUTHORIZED' } });
    }
    return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl || '/'));
  }
  if (req.user.role !== 'center' && req.user.role !== 'superadmin') {
    return next(new ForbiddenError());
  }
  next();
}

/**
 * بررسی وضعیت لایسنس مرکز:
 * - فعال بودن حساب مرکز
 * - لایسنس فعال و منقضی‌نشده
 * - سهمیه مراجعین
 */
/**
 * آیا این مسیر از دسته «فقط خواندن گزارش‌های موجود» است؟
 * با لایسنس منقضی، این مسیرها باز می‌مانند تا مرکز به داده خود دسترسی داشته باشد.
 */
function isReadOnlyReportRoute(req) {
  if (req.method !== 'GET') return false;
  const p = req.path || '';
  return (
    /^\/reports(\/\d+)?$/.test(p) ||
    /^\/sessions\/\d+$/.test(p) ||
    p === '/account' ||
    p === '/'
  );
}

async function centerLicenseGuard(req, res, next) {
  try {
    if (!req.user || req.user.role !== 'center' || !req.user._center) return next();
    const center = req.user._center;
    const license = req.user._license;
    if (center.status !== 'active') {
      return res.status(403).render('errors/message', {
        title: 'دسترسی موقتاً غیرفعال',
        message: 'حساب این مرکز غیرفعال شده است. لطفاً با پشتیبانی تماس بگیرید.',
        code: 403,
      });
    }
    if (!license) {
      return res.status(403).render('errors/message', {
        title: 'لایسنس یافت نشد',
        message: 'برای این مرکز لایسنس فعالی ثبت نشده است. با مدیر سیستم تماس بگیرید.',
        code: 403,
      });
    }
    const now = db.nowUtc();
    const expired = license.expires_at && license.expires_at < now;
    const inactive = license.status === 'revoked' || license.status === 'expired' || expired;
    if (inactive) {
      // معمولاً «خواندن گزارش‌های موجود» مسدود نمی‌شود: داده ثبت‌شده متعلق به مرکز است
      // و قطع دسترسی به آن، هم غیرمنصفانه است و هم برای تمدید انگیزه‌ای باقی نمی‌گذارد.
      req.license = license;
      req.licenseInactive = true;
      // viewLocals پیش از این middleware اجرا شده است؛ بنابراین اینجا هم به‌روزرسانی می‌کنیم
      res.locals.licenseInactive = true;
      res.locals.license = license;
      if (isReadOnlyReportRoute(req)) {
        res.locals.licenseBanner = 'دوره اعتبار بسته این مرکز به پایان رسیده است؛ امکان مشاهده گزارش‌های قبلی وجود دارد اما اجرای آزمون جدید و ساخت کارت غیرفعال است. برای تمدید با پشتیبانی تماس بگیرید.';
        return next();
      }
      return res.status(403).render('errors/message', {
        title: 'لایسنس منقضی شده است',
        message: 'دوره اعتبار بسته این مرکز به پایان رسیده است. برای تمدید با پشتیبانی تماس بگیرید.',
        code: 403,
      });
    }
    req.license = license;
    next();
  } catch (e) {
    next(e);
  }
}

/** CSRF برای درخواست‌های تغییردهنده با هدر یا فیلد _csrf */
function csrfProtect(fingerprintFn) {
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const expected = fingerprintFn(req);
    const token = req.body && (req.body._csrf || req.body.csrf) || req.headers['x-csrf-token'];
    // eslint-disable-next-line global-require
    const { verifyCsrf } = require('../lib/http');
    const secret = require('../../config').app.appSecret;
    if (!verifyCsrf(token, secret, expected)) {
      if (req.xhr || req.is('application/json') || req.path.startsWith('/api/')) {
        return res.status(403).json({ ok: false, error: { message: 'درخواست نامعتبر (CSRF).', code: 'CSRF' } });
      }
      return res.status(403).render('errors/message', {
        title: 'درخواست نامعتبر',
        message: 'اعتبار درخواست شما منقضی شده است. صفحه را بازخوانی کرده و دوباره تلاش کنید.',
        code: 403,
      });
    }
    next();
  };
}

module.exports = {
  loadUser,
  requireAuth,
  requireSuperAdmin,
  requireCenter,
  centerLicenseGuard,
  csrfProtect,
};
