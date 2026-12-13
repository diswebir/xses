'use strict';
const express = require('express');
const QRCode = require('qrcode');
const db = require('../db');
const config = require('../config');
const { checkCsrf, randomToken, hashPassword } = require('../security');
const { packageStatus } = require('../middleware-utils');
const { computeResult, DEFAULTS } = require('../engine');
const { DOMAINS } = require('../items');

const router = express.Router();

router.use((req, res, next) => {
  if (!req.user) return res.redirect('/login');
  if (req.user.role === 'superadmin') return res.redirect('/admin');
  next();
});

function flash(req, type, text) { req.session.flash = { type, text }; }
function cid(req) { return req.user.center_id; } // همه کوئری‌ها با این مقدار محدود می‌شوند

async function centerWithPackage(req) {
  const c = await db.one('SELECT * FROM centers WHERE id = ?', [cid(req)]);
  const pkg = c.package_id ? await db.one('SELECT * FROM packages WHERE id = ?', [c.package_id]) : null;
  return { center: c, pkg, status: packageStatus(c, pkg) };
}

function baseUrl(req) {
  const cfg = config.loadConfig();
  return (cfg.baseUrl || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
}

router.get('/', async (req, res, next) => {
  try {
    const { center, pkg, status } = await centerWithPackage(req);
    const patients = await db.query(`
      SELECT p.id, p.full_name, p.phone, p.created_at,
        (SELECT a.id FROM assessments a WHERE a.patient_id = p.id ORDER BY a.id DESC LIMIT 1) AS last_assessment_id,
        (SELECT a.status FROM assessments a WHERE a.patient_id = p.id ORDER BY a.id DESC LIMIT 1) AS last_status
      FROM patients p WHERE p.center_id = ? ORDER BY p.id DESC LIMIT 200`, [cid(req)]);
    const staff = req.user.role === 'owner'
      ? await db.query('SELECT id, name, email, status FROM users WHERE center_id = ? AND role = "secretary" ORDER BY id DESC', [cid(req)])
      : [];
    res.render('center', { title: 'پنل مرکز', center, pkg, status, patients, staff, flash: req.session.flash || null });
    delete req.session.flash;
  } catch (e) { next(e); }
});

// ثبت مراجعه جدید و ساخت QR
router.post('/patients', checkCsrf, async (req, res, next) => {
  try {
    const { status } = await centerWithPackage(req);
    if (!status.ok) { flash(req, 'error', status.reason); return res.redirect('/center'); }
    const name = String(req.body.full_name || '').trim();
    const phone = String(req.body.phone || '').trim() || null;
    if (name.length < 2) { flash(req, 'error', 'نام مراجعه‌کننده را وارد کنید.'); return res.redirect('/center'); }
    const ttl = config.loadConfig().tokenTtlHours;
    const conn = await db.getPool().getConnection();
    let assessmentId;
    try {
      await conn.beginTransaction();
      // قفل مرکز برای جلوگیری از عبور از سهمیه در درخواست‌های همزمان
      const [[c]] = await conn.query('SELECT * FROM centers WHERE id = ? FOR UPDATE', [cid(req)]);
      const [[pkg]] = await conn.query('SELECT * FROM packages WHERE id = ?', [c.package_id]);
      const st = packageStatus(c, pkg);
      if (!st.ok) { await conn.rollback(); flash(req, 'error', st.reason); return res.redirect('/center'); }
      const [p] = await conn.query('INSERT INTO patients (center_id, full_name, phone) VALUES (?, ?, ?)', [cid(req), name, phone]);
      const [a] = await conn.query(
        `INSERT INTO assessments (center_id, patient_id, created_by, test_code, token, seed, status, expires_at)
         VALUES (?, ?, ?, 'BIG5-LONG', ?, ?, 'pending', DATE_ADD(NOW(), INTERVAL ? HOUR))`,
        [cid(req), p.insertId, req.user.id, randomToken(24), randomToken(16), ttl]);
      await conn.query('UPDATE centers SET used_assessments = used_assessments + 1 WHERE id = ?', [cid(req)]);
      await conn.commit();
      assessmentId = a.insertId;
    } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
    res.redirect(`/center/assessments/${assessmentId}`);
  } catch (e) { next(e); }
});

async function loadAssessment(req) {
  // ایزولاسیون: فقط آزمون‌های همین مرکز
  return db.one(`SELECT a.*, p.full_name, p.phone, p.birth_year, p.gender FROM assessments a
    JOIN patients p ON p.id = a.patient_id AND p.center_id = a.center_id
    WHERE a.id = ? AND a.center_id = ?`, [parseInt(req.params.id, 10), cid(req)]);
}

router.get('/assessments/:id', async (req, res, next) => {
  try {
    const a = await loadAssessment(req);
    if (!a) return res.status(404).render('error', { title: 'یافت نشد', message: 'این آزمون در مرکز شما وجود ندارد.' });
    const count = await db.one('SELECT COUNT(*) AS n FROM responses WHERE assessment_id = ?', [a.id]);
    const link = `${baseUrl(req)}/t/${a.token}`;
    const qr = await QRCode.toDataURL(link, { margin: 1, width: 280, errorCorrectionLevel: 'M' });
    let result = null;
    if (a.status === 'completed' && a.result_json) result = JSON.parse(a.result_json);
    res.render('assessment', { title: 'جزئیات آزمون', a, link, qr, result, answered: count.n, domains: DOMAINS, flash: req.session.flash || null });
    delete req.session.flash;
  } catch (e) { next(e); }
});

router.get('/assessments/:id/print', async (req, res, next) => {
  try {
    const a = await loadAssessment(req);
    if (!a || a.status !== 'completed') return res.status(404).render('error', { title: 'یافت نشد', message: 'گزارش آماده نیست.' });
    const result = JSON.parse(a.result_json);
    res.render('report', { title: 'گزارش آزمون', a, result, domains: DOMAINS, DEFAULTS });
  } catch (e) { next(e); }
});

// ایجاد مجدد QR: توکن قبلی باطل و توکن جدید (فقط برای آزمونی که شروع نشده)
router.post('/assessments/:id/regenerate', checkCsrf, async (req, res, next) => {
  try {
    const a = await loadAssessment(req);
    if (!a || a.status !== 'pending') { flash(req, 'error', 'فقط آزمونِ شروع‌نشده قابل بازتولید QR است.'); return res.redirect(`/center/assessments/${req.params.id}`); }
    await db.query('UPDATE assessments SET token = ?, expires_at = DATE_ADD(NOW(), INTERVAL ? HOUR) WHERE id = ? AND center_id = ?',
      [randomToken(24), config.loadConfig().tokenTtlHours, a.id, cid(req)]);
    flash(req, 'ok', 'QR جدید ساخته شد؛ لینک قبلی دیگر معتبر نیست.');
    res.redirect(`/center/assessments/${a.id}`);
  } catch (e) { next(e); }
});

// مدیریت منشی‌ها (فقط مالک مرکز)
router.post('/staff', checkCsrf, async (req, res, next) => {
  try {
    if (req.user.role !== 'owner') return res.status(403).render('error', { title: 'دسترسی ندارید', message: 'فقط مالک مرکز می‌تواند منشی بسازد.' });
    const b = req.body;
    const email = String(b.email || '').trim().toLowerCase();
    if (!b.name || !email || !b.password || b.password.length < 10) { flash(req, 'error', 'نام، ایمیل و رمز (حداقل ۱۰ کاراکتر) لازم است.'); return res.redirect('/center'); }
    const exists = await db.one('SELECT id FROM users WHERE email = ?', [email]);
    if (exists) { flash(req, 'error', 'این ایمیل قبلاً ثبت شده است.'); return res.redirect('/center'); }
    await db.query('INSERT INTO users (center_id, role, name, email, password_hash) VALUES (?, "secretary", ?, ?, ?)',
      [cid(req), b.name.trim(), email, hashPassword(b.password)]);
    flash(req, 'ok', 'حساب منشی ساخته شد.');
    res.redirect('/center');
  } catch (e) { next(e); }
});

router.post('/staff/:id/status', checkCsrf, async (req, res, next) => {
  try {
    if (req.user.role !== 'owner') return res.redirect('/center');
    await db.query('UPDATE users SET status = IF(status = "active", "disabled", "active") WHERE id = ? AND center_id = ? AND role = "secretary"',
      [parseInt(req.params.id, 10), cid(req)]);
    res.redirect('/center');
  } catch (e) { next(e); }
});

module.exports = router;
