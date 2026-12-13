'use strict';

/**
 * پنل مرکز — مدیریت مراجعین، توکن‌های QR، آزمون‌ها و گزارش‌ها
 * تمام کوئری‌ها با center_id فیلتر می‌شوند (جداسازی کامل چندمرکزی).
 */

const express = require('express');
const db = require('../db');
const config = require('../../config');
const { requireCenter, centerLicenseGuard } = require('../middleware/auth');
const {
  cleanStr, intOr, isValidMobile, normalizeMobile, maskMobile, isValidNationalId,
  toLatinDigits, ConflictError, NotFoundError, ValidationError, ForbiddenError,
} = require('../lib/http');
const { audit } = require('../lib/audit');
const { setFlash } = require('../middleware/view');
const { createToken, EXAM_CODE } = require('../services/exam/session');
const { makeQrSvg } = require('../lib/qr');

const router = express.Router();
router.use(requireCenter);
router.use(centerLicenseGuard);

/** helper: centerId فعلی */
function centerIdOf(req) {
  return req.user.role === 'superadmin' ? intOr(req.query.center_id, 0) : req.user.center_id;
}

/* ---------------------------------- داشبورد ---------------------------------- */
/**
 * آزادسازی سهمیه کارت‌های منقضی‌نشده که مهلتشان گذشته و هرگز استفاده نشده‌اند.
 * بدون این کار، هر کارت رهاشده تا ابد یک واحد سهمیه را حبس می‌کند.
 */
async function releaseExpiredTokens(centerId) {
  try {
    const now = db.nowUtc();
    const expired = await db.get().all(
      "SELECT id FROM tokens WHERE center_id = ? AND status = 'open' AND expires_at < ?",
      [centerId, now]
    );
    if (!expired.length) return 0;
    for (const t of expired) {
      await db.get().run("UPDATE tokens SET status = 'expired', updated_at = ? WHERE id = ?", [now, t.id]);
    }
    await db.get().run(
      'UPDATE licenses SET clients_used = GREATEST(0, clients_used - ?), updated_at = ? WHERE center_id = ? AND status = ?',
      [expired.length, now, centerId, 'active']
    );
    await audit({ actorType: 'system', centerId, action: 'token.expire', details: `released=${expired.length}` });
    return expired.length;
  } catch (e) {
    return 0;
  }
}

router.get('/', async (req, res, next) => {
  try {
    const cid = centerIdOf(req);
    if (!cid) return res.redirect('/admin');
    await releaseExpiredTokens(cid);
    const now = db.nowUtc();
    const stats = {
      clients: await db.get().scalar('SELECT COUNT(*) AS c FROM clients WHERE center_id = ?', [cid]),
      tokensOpen: await db.get().scalar('SELECT COUNT(*) AS c FROM tokens WHERE center_id = ? AND status = ?', [cid, 'open']),
      sessionsCompleted: await db.get().scalar('SELECT COUNT(*) AS c FROM sessions WHERE center_id = ? AND status = ?', [cid, 'completed']),
      sessionsToday: await db.get().scalar(
        'SELECT COUNT(*) AS c FROM sessions WHERE center_id = ? AND DATE(created_at) = DATE(?)',
        [cid, now]
      ),
      reports: await db.get().scalar('SELECT COUNT(*) AS c FROM result_reports WHERE center_id = ?', [cid]),
    };
    const recentSessions = await db.get().all(
      `SELECT s.id, s.status, s.created_at, s.completed_at, cl.full_name AS client_name, cl.mobile
       FROM sessions s LEFT JOIN clients cl ON cl.id = s.client_id
       WHERE s.center_id = ? ORDER BY s.id DESC LIMIT 8`,
      [cid]
    );
    const recentTokens = await db.get().all(
      `SELECT t.*, e.name AS exam_name FROM tokens t JOIN exams e ON e.id = t.exam_id
       WHERE t.center_id = ? AND t.status = 'open' ORDER BY t.id DESC LIMIT 6`,
      [cid]
    );
    const license = req.user._license || null;
    const usagePct = license && license.client_limit ? Math.min(100, Math.round((Number(license.clients_used) / Number(license.client_limit)) * 100)) : 0;
    res.render('center/dashboard', {
      title: 'داشبورد',
      stats,
      recentSessions,
      recentTokens,
      license,
      usagePct,
      centerId: cid,
    });
  } catch (e) {
    next(e);
  }
});

/* ---------------------------------- کارت‌های آزمون (توکن/QR) ---------------------------------- */
router.get('/tokens', async (req, res, next) => {
  try {
    const cid = centerIdOf(req);
    await releaseExpiredTokens(cid);
    const status = cleanStr(req.query.status, 20);
    let sql = `SELECT t.*, e.name AS exam_name,
      (SELECT full_name FROM clients WHERE id = (SELECT client_id FROM sessions WHERE token_id = t.id)) AS client_name_session
      FROM tokens t JOIN exams e ON e.id = t.exam_id WHERE t.center_id = ?`;
    const params = [cid];
    if (status) {
      sql += ' AND t.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY t.id DESC LIMIT 200';
    const tokens = await db.get().all(sql, params);
    const license = req.user._license || null;
    const remaining = license ? Math.max(0, Number(license.client_limit) - Number(license.clients_used)) : 0;
    res.render('center/tokens', { title: 'کارت‌های آزمون', tokens, status, license, remaining });
  } catch (e) {
    next(e);
  }
});

router.get('/tokens/new', async (req, res, next) => {
  try {
    const cid = centerIdOf(req);
    const exam = await db.get().get('SELECT * FROM exams WHERE code = ?', [EXAM_CODE]);
    const license = req.user._license || null;
    res.render('center/token-new', { title: 'کارت آزمون جدید', exam, license, error: null, values: {} });
  } catch (e) {
    next(e);
  }
});

router.post('/tokens', async (req, res, next) => {
  try {
    const cid = centerIdOf(req);
    const exam = await db.get().get('SELECT * FROM exams WHERE code = ?', [EXAM_CODE]);
    const clientName = cleanStr(req.body.client_name, 150);
    const clientMobile = req.body.client_mobile ? normalizeMobile(req.body.client_mobile) : null;
    const note = cleanStr(req.body.note, 300);
    const ttlHours = Math.min(720, Math.max(1, intOr(req.body.ttl_hours, 48)));
    if (clientMobile && !isValidMobile(clientMobile)) {
      const license = req.user._license || null;
      return res.status(422).render('center/token-new', {
        title: 'کارت آزمون جدید', exam, license, error: 'شماره موبایل نامعتبر است.', values: req.body,
      });
    }
    const token = await createToken({
      centerId: cid,
      examId: exam.id,
      createdBy: req.user.id,
      clientName: clientName || null,
      clientMobile: clientMobile || null,
      note: note || null,
      ttlHours,
    });
    setFlash(req, 'success', 'کارت آزمون ساخته شد. QR را چاپ یا نمایش دهید.');
    res.redirect(`/center/tokens/${token.id}`);
  } catch (e) {
    if (e.status && e.status < 500) {
      const exam2 = await db.get().get('SELECT * FROM exams WHERE code = ?', [EXAM_CODE]);
      return res.status(e.status).render('center/token-new', {
        title: 'کارت آزمون جدید', exam: exam2, license: req.user._license || null, error: e.message, values: req.body,
      });
    }
    next(e);
  }
});

router.get('/tokens/:id', async (req, res, next) => {
  try {
    const cid = centerIdOf(req);
    const id = intOr(req.params.id);
    const token = await db.get().get(
      `SELECT t.*, e.name AS exam_name, c.name AS center_name FROM tokens t JOIN exams e ON e.id = t.exam_id JOIN centers c ON c.id = t.center_id
       WHERE t.id = ? AND t.center_id = ?`,
      [id, cid]
    );
    if (!token) throw new NotFoundError('کارت آزمون یافت نشد.');
    // لینک عمومی (بدون secret) برای اسکن؛ secret در URL برای رزرو نیست
    const base = config.app.baseUrl || (req.protocol + '://' + req.get('host'));
    const examUrl = `${base.replace(/\/$/, '')}/t/${token.public_code}`;
    const qrSvg = makeQrSvg(examUrl, { ecLevel: 'M', cellSize: 6, title: 'کارت آزمون' });
    const session = await db.get().get('SELECT * FROM sessions WHERE token_id = ?', [token.id]);
    let report = null;
    if (session) report = await db.get().get('SELECT id FROM result_reports WHERE session_id = ?', [session.id]);
    res.render('center/token-show', { title: 'کارت آزمون', token, examUrl, qrSvg, session, report, centerName: token.center_name });
  } catch (e) {
    next(e);
  }
});

router.post('/tokens/:id/revoke', async (req, res, next) => {
  try {
    const cid = centerIdOf(req);
    const id = intOr(req.params.id);
    const token = await db.get().get('SELECT * FROM tokens WHERE id = ? AND center_id = ?', [id, cid]);
    if (!token) throw new NotFoundError('کارت آزمون یافت نشد.');
    if (token.status === 'open') {
      await db.get().run('UPDATE tokens SET status = ?, updated_at = ? WHERE id = ?', ['revoked', db.nowUtc(), id]);
      // آزادسازی سهمیه
      if (req.user._license) {
        await db.get().run('UPDATE licenses SET clients_used = GREATEST(0, clients_used - 1), updated_at = ? WHERE id = ?', [db.nowUtc(), req.user._license.id]);
      }
      await audit({ actorType: 'center', actorId: req.user.id, centerId: cid, action: 'token.revoke', entityType: 'token', entityId: id });
      setFlash(req, 'success', 'کارت آزمون لغو شد و سهمیه آزاد شد.');
    }
    res.redirect('/center/tokens');
  } catch (e) {
    next(e);
  }
});

/* ---------------------------------- مراجعین ---------------------------------- */
router.get('/clients', async (req, res, next) => {
  try {
    const cid = centerIdOf(req);
    const q = cleanStr(req.query.q, 80);
    let sql = `SELECT cl.*,
      (SELECT COUNT(*) FROM sessions s WHERE s.client_id = cl.id) AS sessions_count,
      (SELECT MAX(s.created_at) FROM sessions s WHERE s.client_id = cl.id) AS last_session
      FROM clients cl WHERE cl.center_id = ?`;
    const params = [cid];
    if (q) {
      sql += ' AND (cl.full_name LIKE ? OR cl.mobile LIKE ? OR cl.national_id LIKE ?)';
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    sql += ' ORDER BY cl.id DESC LIMIT 300';
    const clients = await db.get().all(sql, params);
    res.render('center/clients', { title: 'مراجعین', clients, q });
  } catch (e) {
    next(e);
  }
});

router.post('/clients', async (req, res, next) => {
  try {
    const cid = centerIdOf(req);
    const fullName = cleanStr(req.body.full_name, 150);
    const mobile = normalizeMobile(req.body.mobile);
    if (!fullName) throw new ValidationError('نام مراجع الزامی است.');
    if (!isValidMobile(mobile)) throw new ValidationError('شماره موبایل نامعتبر است.');
    const now = db.nowUtc();
    const dup = await db.get().get('SELECT id FROM clients WHERE center_id = ? AND mobile = ?', [cid, mobile]);
    if (dup) throw new ConflictError('مراجع با این شماره موبایل قبلاً در این مرکز ثبت شده است.');
    const resIns = await db.get().run(
      `INSERT INTO clients (center_id, full_name, mobile, national_id, gender, birth_date, email, notes, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [cid, fullName, mobile, cleanStr(req.body.national_id, 10) || null, req.body.gender || 'unspecified', req.body.birth_date || null, cleanStr(req.body.email, 190) || null, cleanStr(req.body.notes, 2000) || null, req.user.id, now, now]
    );
    await audit({ actorType: 'center', actorId: req.user.id, centerId: cid, action: 'client.create', entityType: 'client', entityId: resIns.insertId });
    setFlash(req, 'success', 'مراجع ثبت شد.');
    res.redirect('/center/clients');
  } catch (e) {
    if (e.status && e.status < 500) {
      setFlash(req, 'error', e.message);
      return res.redirect('/center/clients');
    }
    next(e);
  }
});

router.get('/clients/:id', async (req, res, next) => {
  try {
    const cid = centerIdOf(req);
    const id = intOr(req.params.id);
    const client = await db.get().get('SELECT * FROM clients WHERE id = ? AND center_id = ?', [id, cid]);
    if (!client) throw new NotFoundError('مراجع یافت نشد.');
    const sessions = await db.get().all(
      `SELECT s.*, e.name AS exam_name, r.id AS report_id FROM sessions s JOIN exams e ON e.id = s.exam_id LEFT JOIN result_reports r ON r.session_id = s.id
       WHERE s.client_id = ? ORDER BY s.id DESC`,
      [id]
    );
    res.render('center/client-detail', { title: client.full_name, subject: client, sessions });
  } catch (e) {
    next(e);
  }
});

/* ---------------------------------- آزمون‌ها ---------------------------------- */
router.get('/sessions', async (req, res, next) => {
  try {
    const cid = centerIdOf(req);
    const status = cleanStr(req.query.status, 20);
    let sql = `SELECT s.*, cl.full_name AS client_name, cl.mobile, e.name AS exam_name, r.id AS report_id
      FROM sessions s LEFT JOIN clients cl ON cl.id = s.client_id JOIN exams e ON e.id = s.exam_id
      LEFT JOIN result_reports r ON r.session_id = s.id WHERE s.center_id = ?`;
    const params = [cid];
    if (status) {
      sql += ' AND s.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY s.id DESC LIMIT 300';
    const sessions = await db.get().all(sql, params);
    res.render('center/sessions', { title: 'آزمون‌ها', sessions, status });
  } catch (e) {
    next(e);
  }
});

/* ---------------------------------- گزارش‌ها ---------------------------------- */
router.get('/reports', async (req, res, next) => {
  try {
    const cid = centerIdOf(req);
    const reports = await db.get().all(
      `SELECT r.*, cl.full_name AS client_name, cl.mobile, s.completed_at, s.status AS session_status
       FROM result_reports r JOIN sessions s ON s.id = r.session_id LEFT JOIN clients cl ON cl.id = s.client_id
       WHERE r.center_id = ? ORDER BY r.id DESC LIMIT 300`,
      [cid]
    );
    res.render('center/reports', { title: 'گزارش‌ها', reports });
  } catch (e) {
    next(e);
  }
});

router.get('/reports/:id', async (req, res, next) => {
  try {
    const cid = centerIdOf(req);
    const id = intOr(req.params.id);
    const report = await db.get().get('SELECT * FROM result_reports WHERE id = ? AND center_id = ?', [id, cid]);
    if (!report) throw new NotFoundError('گزارش یافت نشد.');
    const session = await db.get().get('SELECT * FROM sessions WHERE id = ?', [report.session_id]);
    const client = session && session.client_id ? await db.get().get('SELECT * FROM clients WHERE id = ?', [session.client_id]) : null;
    const scores = JSON.parse(report.scores_json || '{}');
    const narrative = JSON.parse(report.narrative_json || '{}');
    const validity = JSON.parse(report.validity_json || '{}');
    const center = await db.get().get('SELECT * FROM centers WHERE id = ?', [cid]);
    res.render('report/view', {
      title: 'گزارش تحلیلی NEO PI-R',
      report, session, subject: client, scores, narrative, validity, center,
      mode: 'center',
    });
  } catch (e) {
    next(e);
  }
});

/* ---------------------------------- حساب و بسته ---------------------------------- */
router.get('/account', async (req, res, next) => {
  try {
    const cid = centerIdOf(req);
    const license = req.user._license || null;
    const center = await db.get().get('SELECT * FROM centers WHERE id = ?', [cid]);
    const licenses = await db.get().all('SELECT * FROM licenses WHERE center_id = ? ORDER BY id DESC', [cid]);
    const packages = await db.get().all('SELECT * FROM packages WHERE status = ? ORDER BY sort_order', ['active']);
    res.render('center/account', { title: 'حساب و بسته', license, center, licenses, packages });
  } catch (e) {
    next(e);
  }
});

router.post('/account/password', async (req, res, next) => {
  try {
    const { verifyPassword, hashPassword } = require('../lib/security');
    const current = String(req.body.current_password || '');
    const nextPass = String(req.body.new_password || '');
    const confirm = String(req.body.confirm_password || '');
    const acc = await db.get().get('SELECT * FROM accounts WHERE id = ?', [req.user.id]);
    if (!(await verifyPassword(current, acc.password_hash))) {
      setFlash(req, 'error', 'رمز عبور فعلی نادرست است.');
      return res.redirect('/center/account');
    }
    if (nextPass.length < 8) {
      setFlash(req, 'error', 'رمز جدید حداقل ۸ کاراکتر باشد.');
      return res.redirect('/center/account');
    }
    if (nextPass !== confirm) {
      setFlash(req, 'error', 'تکرار رمز جدید مطابقت ندارد.');
      return res.redirect('/center/account');
    }
    const hash = await hashPassword(nextPass);
    await db.get().run('UPDATE accounts SET password_hash = ?, force_password_change = 0, updated_at = ? WHERE id = ?', [hash, db.nowUtc(), req.user.id]);
    setFlash(req, 'success', 'رمز عبور تغییر کرد.');
    res.redirect('/center/account');
  } catch (e) {
    next(e);
  }
});

module.exports = router;
