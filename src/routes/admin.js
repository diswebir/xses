'use strict';
const express = require('express');
const db = require('../db');
const bcrypt = require('bcryptjs');
const { requireUser, requireRole } = require('../middleware/auth');
const { wrap } = require('../utils/async');
const { audit } = require('../services/audit');
const { CATALOG } = require('../tests/catalog');
const { parseJsonCol } = require('../utils/json');

function adminRouter() {
  const r = express.Router();
  r.use(express.urlencoded({ extended: false, limit: '100kb' }));
  r.use(requireUser, requireRole('super_admin'));

  r.get('/', wrap(async (req, res) => {
    const stats = await db.one(`SELECT
      (SELECT COUNT(*) FROM centers) AS centers,
      (SELECT COUNT(*) FROM center_subscriptions WHERE status='active' AND ends_at > UTC_TIMESTAMP()) AS active_subs,
      (SELECT COUNT(*) FROM assignments) AS assignments,
      (SELECT COUNT(*) FROM assignments WHERE status='completed') AS completed`);
    res.render('admin/dashboard', { title: 'داشبورد مدیر کل', stats });
  }));

  r.get('/packages', wrap(async (req, res) => {
    const packages = await db.query('SELECT * FROM packages ORDER BY id');
    res.render('admin/packages', { title: 'بسته‌ها', packages, catalog: Object.values(CATALOG) });
  }));

  r.post('/packages', wrap(async (req, res) => {
    const b = req.body;
    const tests = [].concat(b.tests || []).filter((t) => CATALOG[t]);
    const max = Number(b.max_clients);
    const days = Number(b.duration_days);
    if (!b.name || !tests.length || !(max > 0) || !(days > 0)) {
      res.setFlash('error', 'نام، آزمون‌ها، سقف مراجعین و مدت اعتبار را درست وارد کنید.');
      return res.redirect('/admin/packages');
    }
    await db.query(
      'INSERT INTO packages (name, description, price_text, duration_days, max_clients, tests_json, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)',
      [String(b.name).slice(0, 150), String(b.description || '').slice(0, 2000), String(b.price_text || '').slice(0, 100), days, max, JSON.stringify(tests)]
    );
    await audit({ userId: req.user.id, action: 'package.create', meta: { name: b.name } });
    res.setFlash('success', 'بسته ثبت شد.');
    res.redirect('/admin/packages');
  }));

  r.post('/packages/:id/toggle', wrap(async (req, res) => {
    await db.query('UPDATE packages SET is_active = 1 - is_active WHERE id = ?', [Number(req.params.id)]);
    await audit({ userId: req.user.id, action: 'package.toggle', meta: { id: req.params.id } });
    res.redirect('/admin/packages');
  }));

  r.get('/centers', wrap(async (req, res) => {
    const centers = await db.query(`
      SELECT c.*, s.ends_at, p.name AS package_name, s.max_clients,
        (SELECT COUNT(DISTINCT a.client_id) FROM assignments a WHERE a.center_id = c.id AND s.starts_at IS NOT NULL AND a.created_at >= s.starts_at) AS clients_used
      FROM centers c
      LEFT JOIN center_subscriptions s ON s.center_id = c.id AND s.status='active' AND s.ends_at > UTC_TIMESTAMP()
      LEFT JOIN packages p ON p.id = s.package_id
      ORDER BY c.id DESC`);
    const packages = await db.query('SELECT id, name, max_clients, duration_days FROM packages WHERE is_active = 1 ORDER BY id');
    res.render('admin/centers', { title: 'مراکز', centers, packages });
  }));

  r.post('/centers', wrap(async (req, res) => {
    const b = req.body;
    const pkgId = Number(b.package_id);
    const pkg = await db.one('SELECT * FROM packages WHERE id = ? AND is_active = 1', [pkgId]);
    const email = String(b.owner_email || '').trim().toLowerCase();
    const password = String(b.owner_password || '');
    if (!b.name || !pkg || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || password.length < 10 || !b.owner_name) {
      res.setFlash('error', 'نام مرکز، بسته، مدیر مرکز، ایمیل و رمز (حداقل ۱۰ کاراکتر) را کامل وارد کنید.');
      return res.redirect('/admin/centers');
    }
    const exists = await db.one('SELECT id FROM users WHERE email = ?', [email]);
    if (exists) {
      res.setFlash('error', 'این ایمیل قبلاً استفاده شده است.');
      return res.redirect('/admin/centers');
    }
    const conn = await db.getPool().getConnection();
    let centerId;
    try {
      await conn.beginTransaction();
      const [cr] = await conn.query('INSERT INTO centers (name, phone, address, is_active) VALUES (?, ?, ?, 1)', [String(b.name).slice(0, 200), String(b.phone || '').slice(0, 50), String(b.address || '').slice(0, 500)]);
      centerId = cr.insertId;
      const hash = await bcrypt.hash(password, 12);
      await conn.query("INSERT INTO users (center_id, role, name, email, password_hash, is_active) VALUES (?, 'center_owner', ?, ?, ?, 1)", [centerId, String(b.owner_name).slice(0, 150), email, hash]);
      const tests = parseJsonCol(pkg.tests_json, []);
      await conn.query(
        "INSERT INTO center_subscriptions (center_id, package_id, starts_at, ends_at, max_clients, tests_json, status) VALUES (?, ?, UTC_TIMESTAMP(), DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? DAY), ?, ?, 'active')",
        [centerId, pkg.id, pkg.duration_days, pkg.max_clients, JSON.stringify(tests)]
      );
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
    await audit({ centerId, userId: req.user.id, action: 'center.create', meta: { name: b.name, package: pkg.name } });
    res.setFlash('success', 'مرکز و مدیر آن ساخته شد.');
    res.redirect('/admin/centers/' + centerId);
  }));

  r.get('/centers/:id', wrap(async (req, res) => {
    const id = Number(req.params.id);
    const center = await db.one('SELECT * FROM centers WHERE id = ?', [id]);
    if (!center) return res.status(404).render('error', { title: 'پیدا نشد', message: 'مرکز پیدا نشد.' });
    const subs = await db.query('SELECT s.*, p.name AS package_name FROM center_subscriptions s JOIN packages p ON p.id = s.package_id WHERE s.center_id = ? ORDER BY s.id DESC', [id]);
    const users = await db.query('SELECT id, name, email, role, is_active, last_login_at FROM users WHERE center_id = ? ORDER BY id', [id]);
    const packages = await db.query('SELECT id, name FROM packages WHERE is_active = 1 ORDER BY id');
    const counts = await db.one('SELECT (SELECT COUNT(*) FROM clients WHERE center_id = ?) AS clients, (SELECT COUNT(*) FROM assignments WHERE center_id = ?) AS assignments, (SELECT COUNT(*) FROM assignments WHERE center_id = ? AND status="completed") AS completed', [id, id, id]);
    res.render('admin/center_detail', { title: 'جزئیات مرکز', center, subs, users, packages, counts });
  }));

  r.post('/centers/:id/toggle', wrap(async (req, res) => {
    await db.query('UPDATE centers SET is_active = 1 - is_active WHERE id = ?', [Number(req.params.id)]);
    await audit({ centerId: Number(req.params.id), userId: req.user.id, action: 'center.toggle' });
    res.setFlash('success', 'وضعیت مرکز تغییر کرد.');
    res.redirect('/admin/centers/' + req.params.id);
  }));

  r.post('/centers/:id/subscriptions', wrap(async (req, res) => {
    const centerId = Number(req.params.id);
    const pkg = await db.one('SELECT * FROM packages WHERE id = ? AND is_active = 1', [Number(req.body.package_id)]);
    if (!pkg) {
      res.setFlash('error', 'بسته‌ی معتبر انتخاب کنید.');
      return res.redirect('/admin/centers/' + centerId);
    }
    const conn = await db.getPool().getConnection();
    try {
      await conn.beginTransaction();
      await conn.query("UPDATE center_subscriptions SET status = 'expired' WHERE center_id = ? AND status = 'active'", [centerId]);
      await conn.query(
        "INSERT INTO center_subscriptions (center_id, package_id, starts_at, ends_at, max_clients, tests_json, status) VALUES (?, ?, UTC_TIMESTAMP(), DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? DAY), ?, ?, 'active')",
        [centerId, pkg.id, pkg.duration_days, pkg.max_clients, JSON.stringify(parseJsonCol(pkg.tests_json, []))]
      );
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
    await audit({ centerId, userId: req.user.id, action: 'subscription.activate', meta: { package: pkg.name } });
    res.setFlash('success', 'بسته‌ی جدید فعال شد.');
    res.redirect('/admin/centers/' + centerId);
  }));

  r.get('/audit', wrap(async (req, res) => {
    const logs = await db.query('SELECT a.*, c.name AS center_name FROM audit_logs a LEFT JOIN centers c ON c.id = a.center_id ORDER BY a.id DESC LIMIT 300');
    res.render('admin/audit', { title: 'گزارش‌های سیستم', logs });
  }));

  r.get('/settings', wrap(async (req, res) => {
    const rows = await db.query('SELECT k, v FROM settings');
    const settings = Object.fromEntries(rows.map((x) => [x.k, x.v]));
    res.render('admin/settings', { title: 'تنظیمات', settings });
  }));

  r.post('/settings', wrap(async (req, res) => {
    const b = req.body;
    const hours = Math.min(Math.max(Number(b.client_link_hours) || 48, 1), 720);
    const pairs = {
      site_name: String(b.site_name || '').slice(0, 190),
      client_link_hours: String(hours),
      consent_version: String(b.consent_version || '1.0').slice(0, 20),
      include_review_items: b.include_review_items === '1' ? '1' : '0',
    };
    for (const [k, v] of Object.entries(pairs)) {
      await db.query('INSERT INTO settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [k, v]);
    }
    await audit({ userId: req.user.id, action: 'settings.update', meta: pairs });
    res.setFlash('success', 'تنظیمات ذخیره شد.');
    res.redirect('/admin/settings');
  }));

  return r;
}

module.exports = { adminRouter };
