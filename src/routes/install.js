'use strict';
const fs = require('fs');
const path = require('path');
const express = require('express');
const config = require('../config');
const db = require('../db');
const { hashPassword, checkCsrf } = require('../security');

const router = express.Router();

function envChecks() {
  const checks = [];
  const major = Number(process.versions.node.split('.')[0]);
  checks.push({ label: 'نسخه Node.js (۱۸ یا بالاتر)', ok: major >= 18, value: process.versions.node });
  let writable = true;
  try {
    const dir = path.join(config.ROOT, 'config');
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
  } catch (e) { writable = false; }
  checks.push({ label: 'دسترسی نوشتن در پوشه config', ok: writable, value: writable ? 'ok' : 'نیاز به تنظیم مجوز' });
  return checks;
}

router.use((req, res, next) => {
  if (config.isInstalled() && !req.path.startsWith('/done')) return res.status(404).send('Not found');
  next();
});

router.get('/', (req, res) => {
  res.render('install', { title: 'نصب‌کننده', error: null, checks: envChecks(), values: {}, step: 1 });
});

// تست اتصال زنده (بدون ذخیره)
router.post('/test', express.urlencoded({ extended: false }), async (req, res) => {
  try {
    const info = await db.testConnection(dbFromBody(req.body));
    res.json({ ok: true, version: info.version });
  } catch (e) {
    res.json({ ok: false, message: 'اتصال برقرار نشد: ' + e.code + ' — نام کاربری، رمز، نام دیتابیس یا host را بررسی کنید.' });
  }
});

function dbFromBody(b) {
  return {
    host: String(b.dbHost || '').trim() || 'localhost',
    port: Number(b.dbPort) || 3306,
    database: String(b.dbName || '').trim(),
    user: String(b.dbUser || '').trim(),
    password: String(b.dbPass || ''),
  };
}

router.post('/', checkCsrfOrFirst, async (req, res) => {
  const b = req.body;
  const values = { ...b };
  const fail = (msg) => res.status(400).render('install', { title: 'نصب‌کننده', error: msg, checks: envChecks(), values, step: 2 });

  if (!b.dbName || !b.dbUser) return fail('نام دیتابیس و نام کاربری MySQL الزامی است.');
  if (!b.adminEmail || !/^\S+@\S+\.\S+$/.test(b.adminEmail)) return fail('ایمیل مدیر معتبر نیست.');
  if (!b.adminPass || b.adminPass.length < 10) return fail('رمز مدیر باید حداقل ۱۰ کاراکتر باشد.');
  if (!b.adminName) return fail('نام مدیر را وارد کنید.');

  const dbCfg = dbFromBody(b);
  let pool;
  try {
    // ۱) تست اتصال  ۲) ساخت جداول  ۳) ساخت مدیر کل
    await db.testConnection(dbCfg);
    pool = db.createPool(dbCfg);
    await db.applySchema(pool);
    db.setPool(pool);
    const existing = await db.one('SELECT id FROM users WHERE role = "superadmin" LIMIT 1');
    if (!existing) {
      await db.query('INSERT INTO users (center_id, role, name, email, password_hash) VALUES (NULL, "superadmin", ?, ?, ?)',
        [b.adminName.trim(), b.adminEmail.trim().toLowerCase(), hashPassword(b.adminPass)]);
    }
    config.saveConfig({
      siteName: (b.siteName || '').trim() || 'پلتفرم آزمون‌های روان‌شناسی',
      baseUrl: (b.baseUrl || '').trim(),
      sessionSecret: require('crypto').randomBytes(32).toString('hex'),
      tokenTtlHours: 72,
      db: dbCfg,
    });
    config.markInstalled();
    res.redirect('/install/done');
  } catch (e) {
    if (pool) pool.end().catch(() => {});
    db.setPool(null);
    const msg = e.code ? `خطای دیتابیس (${e.code}): ${e.sqlMessage || e.message}` : e.message;
    fail(msg);
  }
});

router.get('/done', (req, res) => {
  if (!config.isInstalled()) return res.redirect('/install');
  res.render('install-done', { title: 'نصب انجام شد' });
});

// در نصب‌کننده، اگر سشن هنوز ساخته نشده باشد توکن قبلی لازم نیست
function checkCsrfOrFirst(req, res, next) {
  if (!req.session.csrf) return next();
  return checkCsrf(req, res, next);
}

module.exports = router;
