'use strict';
const express = require('express');
const db = require('../db');
const { checkCsrf, hashPassword } = require('../security');

const router = express.Router();
router.use(async (req, res, next) => {
  if (!req.user) return res.redirect('/login');
  if (req.user.role !== 'superadmin') return res.status(403).render('error', { title: 'دسترسی ندارید', message: 'فقط مدیر کل به این بخش دسترسی دارد.' });
  next();
});

router.get('/', async (req, res, next) => {
  try {
    const packages = await db.query('SELECT * FROM packages ORDER BY id DESC');
    const centers = await db.query(`
      SELECT c.*, p.name AS package_name, p.max_assessments,
        (SELECT COUNT(*) FROM users u WHERE u.center_id = c.id) AS users_count,
        (SELECT COUNT(*) FROM assessments a WHERE a.center_id = c.id AND a.status = 'completed') AS completed_count
      FROM centers c LEFT JOIN packages p ON p.id = c.package_id ORDER BY c.id DESC`);
    res.render('admin', { title: 'پنل مدیر کل', packages, centers, flash: req.session.flash || null });
  } catch (e) { next(e); }
});

function flash(req, type, text) { req.session.flash = { type, text }; }

router.post('/packages', checkCsrf, async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const max = parseInt(req.body.max_assessments, 10);
    const days = parseInt(req.body.duration_days, 10) || 365;
    const price = parseInt(req.body.price, 10) || 0;
    if (!name || !(max > 0)) { flash(req, 'error', 'نام بسته و تعداد مجاز آزمون را درست وارد کنید.'); return res.redirect('/admin'); }
    await db.query('INSERT INTO packages (name, max_assessments, duration_days, price) VALUES (?, ?, ?, ?)', [name, max, days, price]);
    flash(req, 'ok', 'بسته ثبت شد.');
    res.redirect('/admin');
  } catch (e) { next(e); }
});

// ایجاد مرکز + مالک مرکز + فعال‌سازی بسته (پرداخت دستی)
router.post('/centers', checkCsrf, async (req, res, next) => {
  try {
    const b = req.body;
    const pkg = await db.one('SELECT * FROM packages WHERE id = ?', [parseInt(b.package_id, 10)]);
    if (!b.name || !b.ownerEmail || !b.ownerPass || b.ownerPass.length < 10 || !pkg) {
      flash(req, 'error', 'نام مرکز، بسته، ایمیل و رمز مالک (حداقل ۱۰ کاراکتر) الزامی است.');
      return res.redirect('/admin');
    }
    const exists = await db.one('SELECT id FROM users WHERE email = ?', [b.ownerEmail.trim().toLowerCase()]);
    if (exists) { flash(req, 'error', 'این ایمیل قبلاً ثبت شده است.'); return res.redirect('/admin'); }
    const conn = await db.getPool().getConnection();
    try {
      await conn.beginTransaction();
      const [r] = await conn.query(
        'INSERT INTO centers (name, phone, address, package_id, package_expires_at) VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? DAY))',
        [b.name.trim(), b.phone || null, b.address || null, pkg.id, pkg.duration_days]);
      await conn.query('INSERT INTO users (center_id, role, name, email, password_hash) VALUES (?, "owner", ?, ?, ?)',
        [r.insertId, (b.ownerName || b.name).trim(), b.ownerEmail.trim().toLowerCase(), hashPassword(b.ownerPass)]);
      await conn.commit();
    } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
    flash(req, 'ok', 'مرکز ایجاد و بسته فعال شد.');
    res.redirect('/admin');
  } catch (e) { next(e); }
});

// تمدید / تغییر بسته: سهمیه مصرفی صفر و اعتبار از امروز
router.post('/centers/:id/package', checkCsrf, async (req, res, next) => {
  try {
    const pkg = await db.one('SELECT * FROM packages WHERE id = ?', [parseInt(req.body.package_id, 10)]);
    if (!pkg) { flash(req, 'error', 'بسته نامعتبر است.'); return res.redirect('/admin'); }
    await db.query(
      'UPDATE centers SET package_id = ?, package_expires_at = DATE_ADD(NOW(), INTERVAL ? DAY), used_assessments = 0 WHERE id = ?',
      [pkg.id, pkg.duration_days, parseInt(req.params.id, 10)]);
    flash(req, 'ok', 'بسته مرکز فعال/تمدید شد.');
    res.redirect('/admin');
  } catch (e) { next(e); }
});

router.post('/centers/:id/status', checkCsrf, async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const c = await db.one('SELECT status FROM centers WHERE id = ?', [id]);
    if (!c) return res.redirect('/admin');
    const next_ = c.status === 'active' ? 'suspended' : 'active';
    await db.query('UPDATE centers SET status = ? WHERE id = ?', [next_, id]);
    flash(req, 'ok', next_ === 'active' ? 'مرکز فعال شد.' : 'مرکز تعلیق شد.');
    res.redirect('/admin');
  } catch (e) { next(e); }
});

module.exports = router;
