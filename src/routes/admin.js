'use strict';

/**
 * پنل سوپرادمین (مدیریت پلتفرم)
 * - داشبورد آماری
 * - مدیریت مراکز و حساب‌های مرکز
 * - صدور لایسنس/بسته
 * - مشاهده آزمون‌ها (cross-center با احتیاط؛ فقط متادیتا)
 * - تنظیمات و نرم‌ها
 */

const express = require('express');
const db = require('../db');
const config = require('../../config');
const { requireSuperAdmin } = require('../middleware/auth');
const { hashPassword, randomHumanCode } = require('../lib/security');
const { cleanStr, intOr, isValidMobile, normalizeMobile, maskMobile, ConflictError, ValidationError, NotFoundError } = require('../lib/http');
const { audit } = require('../lib/audit');
const { setFlash } = require('../middleware/view');
const { formatJalali } = require('../lib/jalali');

const router = express.Router();
router.use(requireSuperAdmin);

/* ---------------------------------- داشبورد ---------------------------------- */
router.get('/', async (req, res, next) => {
  try {
    const stats = {
      centers: await db.get().scalar('SELECT COUNT(*) AS c FROM centers'),
      activeCenters: await db.get().scalar('SELECT COUNT(*) AS c FROM centers WHERE status = ?', ['active']),
      licensesActive: await db.get().scalar('SELECT COUNT(*) AS c FROM licenses WHERE status = ?', ['active']),
      sessionsTotal: await db.get().scalar('SELECT COUNT(*) AS c FROM sessions'),
      sessionsCompleted: await db.get().scalar('SELECT COUNT(*) AS c FROM sessions WHERE status = ?', ['completed']),
      clients: await db.get().scalar('SELECT COUNT(*) AS c FROM clients'),
      tokensOpen: await db.get().scalar('SELECT COUNT(*) AS c FROM tokens WHERE status = ?', ['open']),
      reports: await db.get().scalar('SELECT COUNT(*) AS c FROM result_reports'),
    };
    const recentCenters = await db.get().all(
      `SELECT c.*, (SELECT COUNT(*) FROM sessions s WHERE s.center_id = c.id) AS sessions
       FROM centers c ORDER BY c.created_at DESC LIMIT 6`
    );
    const recentSessions = await db.get().all(
      `SELECT s.id, s.status, s.created_at, s.completed_at, c.name AS center_name, cl.full_name AS client_name
       FROM sessions s
       JOIN centers c ON c.id = s.center_id
       LEFT JOIN clients cl ON cl.id = s.client_id
       ORDER BY s.id DESC LIMIT 8`
    );
    // تعداد تست به تفکیک روز (۱۴ روز اخیر)
    const daily = await db.get().all(
      `SELECT DATE(created_at) AS d, COUNT(*) AS c FROM sessions
       WHERE created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 14 DAY) GROUP BY DATE(created_at) ORDER BY d`
    );
    res.render('platform/dashboard', {
      title: 'داشبورد',
      stats,
      recentCenters,
      recentSessions,
      daily,
    });
  } catch (e) {
    next(e);
  }
});

/* ---------------------------------- مراکز ---------------------------------- */
router.get('/centers', async (req, res, next) => {
  try {
    const q = cleanStr(req.query.q, 80);
    const status = cleanStr(req.query.status, 20);
    let sql = `SELECT c.*,
      (SELECT COUNT(*) FROM clients cl WHERE cl.center_id = c.id) AS clients_count,
      (SELECT COUNT(*) FROM sessions s WHERE s.center_id = c.id) AS sessions_count,
      (SELECT COUNT(*) FROM sessions s WHERE s.center_id = c.id AND s.status = 'completed') AS completed_count,
      l.code AS license_code, l.status AS license_status, l.client_limit, l.clients_used, l.expires_at, l.package_name
      FROM centers c
      LEFT JOIN licenses l ON l.center_id = c.id AND l.status = 'active'
      WHERE 1=1`;
    const params = [];
    if (q) {
      sql += ' AND (c.name LIKE ? OR c.mobile LIKE ? OR c.city LIKE ?)';
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (status) {
      sql += ' AND c.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY c.created_at DESC LIMIT 200';
    const centers = await db.get().all(sql, params);
    res.render('platform/centers', { title: 'مراکز', centers, q, status });
  } catch (e) {
    next(e);
  }
});

router.get('/centers/new', async (req, res, next) => {
  try {
    const packages = await db.get().all('SELECT * FROM packages WHERE status = ? ORDER BY sort_order', ['active']);
    res.render('platform/center-form', { title: 'مرکز جدید', packages, center: null, account: null, error: null, values: {} });
  } catch (e) {
    next(e);
  }
});

/** ایجاد مرکز + حساب + لایسنس در یک تراکنش */
router.post('/centers', async (req, res, next) => {
  try {
    const values = req.body;
    const name = cleanStr(req.body.name, 150);
    const ownerName = cleanStr(req.body.owner_name, 120);
    const mobile = normalizeMobile(req.body.mobile);
    const username = cleanStr(req.body.username, 60).toLowerCase();
    const password = String(req.body.password || '');
    const packageCode = cleanStr(req.body.package_code, 40);
    const expiresMonths = intOr(req.body.expires_months, 12);
    const errors = [];
    if (!name) errors.push('نام مرکز الزامی است.');
    if (!isValidMobile(mobile)) errors.push('شماره موبایل نامعتبر است.');
    if (!/^[a-z0-9._-]{4,60}$/.test(username)) errors.push('نام کاربری باید ۴-۶۰ کاراکتر لاتین باشد.');
    if (password.length < 8) errors.push('رمز عبور حداقل ۸ کاراکتر باشد.');
    const pkg = packageCode ? await db.get().get('SELECT * FROM packages WHERE code = ?', [packageCode]) : null;
    if (!pkg) errors.push('بسته نامعتبر است.');
    const packages = await db.get().all('SELECT * FROM packages WHERE status = ? ORDER BY sort_order', ['active']);
    if (errors.length) {
      return res.status(422).render('platform/center-form', {
        title: 'مرکز جدید', packages, center: null, account: null, error: errors[0], values,
      });
    }
    const existing = await db.get().get('SELECT id FROM accounts WHERE username = ?', [username]);
    if (existing) {
      return res.status(422).render('platform/center-form', {
        title: 'مرکز جدید', packages, center: null, account: null, error: 'این نام کاربری قبلاً استفاده شده است.', values,
      });
    }
    const now = db.nowUtc();
    const slugBase = name
      .toLowerCase()
      .replace(/[^a-z0-9\u0600-\u06FF]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50) || 'center';
    const slug = slugBase + '-' + Math.random().toString(36).slice(2, 6);
    const licenseCode = 'RS-' + randomHumanCode(4) + '-' + randomHumanCode(4);
    const expiresAt = addMonths(now, expiresMonths);
    const result = await db.get().tx(async (tx) => {
      const c = await tx.run(
        `INSERT INTO centers (name, slug, status, owner_name, mobile, phone, email, address, city, province, description, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [name, slug, 'active', ownerName, mobile, cleanStr(req.body.phone, 30), cleanStr(req.body.email, 190), cleanStr(req.body.address, 500), cleanStr(req.body.city, 80), cleanStr(req.body.province, 80), cleanStr(req.body.description, 2000), req.user.id, now, now]
      );
      const l = await tx.run(
        `INSERT INTO licenses (center_id, code, package_code, package_name, exam_codes, client_limit, clients_used, status, issued_by, activated_at, expires_at, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [c.insertId, licenseCode, pkg.code, pkg.name, pkg.exam_codes, pkg.client_limit, 0, 'active', req.user.id, now, expiresAt, now, now]
      );
      const pwHash = await hashPassword(password);
      const a = await tx.run(
        `INSERT INTO accounts (role, status, name, username, password_hash, mobile, center_id, license_code, license_status, invoice_limit, created_by, force_password_change, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        ['center', 'active', ownerName || name, username, pwHash, mobile, c.insertId, licenseCode, 'active', pkg.client_limit, req.user.id, 1, now, now]
      );
      return { centerId: c.insertId, licenseId: l.insertId, accountId: a.insertId };
    });
    await audit({ actorType: 'superadmin', actorId: req.user.id, centerId: result.centerId, action: 'center.create', entityType: 'center', entityId: result.centerId, details: `license=${licenseCode}`, ip: req.ip });
    setFlash(req, 'success', `مرکز «${name}» با موفقیت ساخته شد. کد لایسنس: ${licenseCode}`);
    res.redirect(`/admin/centers/${result.centerId}`);
  } catch (e) {
    next(e);
  }
});

router.get('/centers/:id', async (req, res, next) => {
  try {
    const id = intOr(req.params.id);
    const center = await db.get().get('SELECT * FROM centers WHERE id = ?', [id]);
    if (!center) throw new NotFoundError('مرکز یافت نشد.');
    const licenses = await db.get().all('SELECT * FROM licenses WHERE center_id = ? ORDER BY id DESC', [id]);
    const accounts = await db.get().all('SELECT * FROM accounts WHERE center_id = ? ORDER BY id', [id]);
    const counts = {
      clients: await db.get().scalar('SELECT COUNT(*) AS c FROM clients WHERE center_id = ?', [id]),
      sessions: await db.get().scalar('SELECT COUNT(*) AS c FROM sessions WHERE center_id = ?', [id]),
      completed: await db.get().scalar('SELECT COUNT(*) AS c FROM sessions WHERE center_id = ? AND status = ?', [id, 'completed']),
      tokens: await db.get().scalar('SELECT COUNT(*) AS c FROM tokens WHERE center_id = ?', [id]),
    };
    const packages = await db.get().all('SELECT * FROM packages WHERE status = ? ORDER BY sort_order', ['active']);
    res.render('platform/center-detail', { title: center.name, center, licenses, accounts, counts, packages });
  } catch (e) {
    next(e);
  }
});

router.post('/centers/:id/status', async (req, res, next) => {
  try {
    const id = intOr(req.params.id);
    const status = req.body.status === 'active' ? 'active' : 'suspended';
    await db.get().run('UPDATE centers SET status = ?, updated_at = ? WHERE id = ?', [status, db.nowUtc(), id]);
    await audit({ actorType: 'superadmin', actorId: req.user.id, centerId: id, action: 'center.status', details: status });
    setFlash(req, 'success', status === 'active' ? 'مرکز فعال شد.' : 'مرکز غیرفعال شد.');
    res.redirect(`/admin/centers/${id}`);
  } catch (e) {
    next(e);
  }
});

router.post('/centers/:id/reset-password', async (req, res, next) => {
  try {
    const id = intOr(req.params.id);
    const accountId = intOr(req.body.account_id);
    const newPass = String(req.body.password || '');
    if (newPass.length < 8) {
      setFlash(req, 'error', 'رمز عبور جدید باید حداقل ۸ کاراکتر باشد.');
      return res.redirect(`/admin/centers/${id}`);
    }
    const acc = await db.get().get('SELECT * FROM accounts WHERE id = ? AND center_id = ?', [accountId, id]);
    if (!acc) throw new NotFoundError('حساب یافت نشد.');
    const hash = await hashPassword(newPass);
    await db.get().run('UPDATE accounts SET password_hash = ?, force_password_change = 1, updated_at = ? WHERE id = ?', [hash, db.nowUtc(), accountId]);
    await audit({ actorType: 'superadmin', actorId: req.user.id, centerId: id, action: 'account.reset_password', entityType: 'account', entityId: accountId });
    setFlash(req, 'success', 'رمز عبور بازنشانی شد. کاربر در ورود بعدی باید رمز را تغییر دهد.');
    res.redirect(`/admin/centers/${id}`);
  } catch (e) {
    next(e);
  }
});

/* ---------------------------------- لایسنس‌ها ---------------------------------- */
router.get('/licenses', async (req, res, next) => {
  try {
    const licenses = await db.get().all(
      `SELECT l.*, c.name AS center_name FROM licenses l LEFT JOIN centers c ON c.id = l.center_id ORDER BY l.id DESC LIMIT 300`
    );
    const packages = await db.get().all('SELECT * FROM packages WHERE status = ? ORDER BY sort_order', ['active']);
    const centers = await db.get().all('SELECT id, name FROM centers ORDER BY name');
    res.render('platform/licenses', { title: 'لایسنس‌ها', licenses, packages, centers });
  } catch (e) {
    next(e);
  }
});

router.post('/licenses', async (req, res, next) => {
  try {
    const centerId = intOr(req.body.center_id);
    const packageCode = cleanStr(req.body.package_code, 40);
    const months = Math.max(1, Math.min(60, intOr(req.body.months, 12)));
    const pkg = await db.get().get('SELECT * FROM packages WHERE code = ?', [packageCode]);
    if (!pkg) throw new ValidationError('بسته نامعتبر است.');
    const center = await db.get().get('SELECT * FROM centers WHERE id = ?', [centerId]);
    if (!center) throw new ValidationError('مرکز نامعتبر است.');
    const now = db.nowUtc();
    const code = 'RS-' + randomHumanCode(4) + '-' + randomHumanCode(4);
    const resIns = await db.get().run(
      `INSERT INTO licenses (center_id, code, package_code, package_name, exam_codes, client_limit, clients_used, status, issued_by, activated_at, expires_at, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [centerId, code, pkg.code, pkg.name, pkg.exam_codes, pkg.client_limit, 0, 'active', req.user.id, now, addMonths(now, months), now, now]
    );
    await db.get().run('UPDATE accounts SET license_code = ?, license_status = ?, license_expires_at = ?, invoice_limit = ? WHERE center_id = ? AND role = ?', [code, 'active', addMonths(now, months), pkg.client_limit, centerId, 'center']);
    await audit({ actorType: 'superadmin', actorId: req.user.id, centerId, action: 'license.create', entityType: 'license', entityId: resIns.insertId, details: code });
    setFlash(req, 'success', `لایسنس ${code} صادر شد.`);
    res.redirect('/admin/licenses');
  } catch (e) {
    next(e);
  }
});

router.post('/licenses/:id/revoke', async (req, res, next) => {
  try {
    const id = intOr(req.params.id);
    const lic = await db.get().get('SELECT * FROM licenses WHERE id = ?', [id]);
    if (!lic) throw new NotFoundError('لایسنس یافت نشد.');
    await db.get().run('UPDATE licenses SET status = ?, updated_at = ? WHERE id = ?', ['revoked', db.nowUtc(), id]);
    await audit({ actorType: 'superadmin', actorId: req.user.id, centerId: lic.center_id, action: 'license.revoke', entityType: 'license', entityId: id });
    setFlash(req, 'success', 'لایسنس لغو شد.');
    res.redirect('/admin/licenses');
  } catch (e) {
    next(e);
  }
});

/* ---------------------------------- بسته‌ها ---------------------------------- */
router.get('/packages', async (req, res, next) => {
  try {
    const packages = await db.get().all('SELECT * FROM packages ORDER BY sort_order, id');
    res.render('platform/packages', { title: 'بسته‌ها', packages });
  } catch (e) {
    next(e);
  }
});

router.post('/packages', async (req, res, next) => {
  try {
    const code = cleanStr(req.body.code, 40).toLowerCase();
    const name = cleanStr(req.body.name, 120);
    const clientLimit = Math.max(1, intOr(req.body.client_limit, 50));
    if (!code || !name) throw new ValidationError('کد و نام بسته الزامی است.');
    const now = db.nowUtc();
    await db.get().run(
      `INSERT INTO packages (code, name, description, client_limit, exam_codes, price, status, sort_order, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description), client_limit = VALUES(client_limit), price = VALUES(price), status = VALUES(status)`,
      [code, name, cleanStr(req.body.description, 1000), clientLimit, JSON.stringify(['NEO-PIR']), intOr(req.body.price, 0), req.body.status === 'inactive' ? 'inactive' : 'active', intOr(req.body.sort_order, 0), now, now]
    );
    setFlash(req, 'success', 'بسته ذخیره شد.');
    res.redirect('/admin/packages');
  } catch (e) {
    next(e);
  }
});

/* ---------------------------------- آزمون‌ها ---------------------------------- */
router.get('/sessions', async (req, res, next) => {
  try {
    const centerId = intOr(req.query.center, 0);
    const status = cleanStr(req.query.status, 20);
    let sql = `SELECT s.*, c.name AS center_name, cl.full_name AS client_name, cl.mobile AS client_mobile
      FROM sessions s JOIN centers c ON c.id = s.center_id LEFT JOIN clients cl ON cl.id = s.client_id WHERE 1=1`;
    const params = [];
    if (centerId) {
      sql += ' AND s.center_id = ?';
      params.push(centerId);
    }
    if (status) {
      sql += ' AND s.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY s.id DESC LIMIT 200';
    const sessions = await db.get().all(sql, params);
    const centers = await db.get().all('SELECT id, name FROM centers ORDER BY name');
    res.render('platform/sessions', { title: 'آزمون‌ها', sessions, centers, centerId, status });
  } catch (e) {
    next(e);
  }
});

router.get('/sessions/:id', async (req, res, next) => {
  try {
    const id = intOr(req.params.id);
    const session = await db.get().get(
      `SELECT s.*, c.name AS center_name, cl.full_name AS client_name, cl.mobile AS client_mobile, e.name AS exam_name
       FROM sessions s JOIN centers c ON c.id = s.center_id LEFT JOIN clients cl ON cl.id = s.client_id JOIN exams e ON e.id = s.exam_id
       WHERE s.id = ?`,
      [id]
    );
    if (!session) throw new NotFoundError('آزمون یافت نشد.');
    const report = await db.get().get('SELECT * FROM result_reports WHERE session_id = ?', [id]);
    const integrity = await db.get().all('SELECT * FROM integrity_events WHERE session_id = ? ORDER BY id DESC LIMIT 100', [id]);
    res.render('platform/session-detail', {
      title: `آزمون #${id}`,
      session,
      report,
      scores: report ? JSON.parse(report.scores_json || '{}') : null,
      validity: report ? JSON.parse(report.validity_json || '{}') : null,
      integrity,
    });
  } catch (e) {
    next(e);
  }
});

/* ---------------------------------- تنظیمات ---------------------------------- */
router.get('/settings', async (req, res, next) => {
  try {
    const settings = await db.get().all('SELECT * FROM settings ORDER BY skey');
    const exam = await db.get().get('SELECT * FROM exams WHERE code = ?', ['NEO-PIR']);
    const norms = await db.get().all('SELECT * FROM norms ORDER BY scale_type, scale_code');
    res.render('platform/settings', { title: 'تنظیمات', settings, exam, norms });
  } catch (e) {
    next(e);
  }
});

router.post('/settings', async (req, res, next) => {
  try {
    const now = db.nowUtc();
    const keys = ['app_name', 'allow_center_self_service', 'token_ttl_hours', 'exam_duration_minutes'];
    for (const k of keys) {
      if (req.body[k] !== undefined) {
        await db.get().run('INSERT INTO settings (skey, svalue, updated_at) VALUES (?,?,?) ON DUPLICATE KEY UPDATE svalue = VALUES(svalue)', [k, cleanStr(req.body[k], 500), now]);
      }
    }
    setFlash(req, 'success', 'تنظیمات ذخیره شد.');
    res.redirect('/admin/settings');
  } catch (e) {
    next(e);
  }
});

/* ---------------------------------- گزارش روزانه / لاگ ---------------------------------- */
router.get('/audit', async (req, res, next) => {
  try {
    const logs = await db.get().all('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 300');
    res.render('platform/audit', { title: 'لاگ فعالیت', logs });
  } catch (e) {
    next(e);
  }
});

function addMonths(utcStr, months) {
  const d = new Date(utcStr.replace(' ', 'T') + 'Z');
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

module.exports = router;
