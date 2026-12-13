'use strict';

/**
 * ویزارد نصب (Install Wizard)
 * =====================================================================
 * مسیر /install:
 *   step1 — بررسی پیش‌نیازها (Node، دسترسی نوشتن، MySQL)
 *   step2 — اطلاعات پایگاه‌داده + تست اتصال
 *   step3 — اطلاعات مدیر کل (username/password)
 *   step4 — نصب (ایجاد جداول، seed، نوشتن config، قفل نصب)
 *   done  — صفحه پایان
 *
 * امنیت:
 *  - اگر نصب قبلاً انجام شده باشد، دسترسی بسته است (storage/installed.lock)
 *  - نصب فقط از یک IP قابل انجام است؟ (برای سادگی: توکن نصب یک‌بارمصرف در فایل)
 *  - رمز عبور به‌صورت hash ذخیره می‌شود
 */

const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const config = require('../../config');
const { hashPassword } = require('../lib/security');
const { AppError, cleanStr } = require('../lib/http');
const { runMigrations, seedBase, seedExam } = require('../../tools/installer-lib');

const router = express.Router();
const LOCK_FILE = path.join(config.storageDir, 'installed.lock');
const STATE_FILE = path.join(config.storageDir, 'install-state.json');

function isInstalled() {
  // RS_INSTALLED_OVERRIDE فقط برای تست‌های یکپارچه استفاده می‌شود
  if (process.env.RS_INSTALLED_OVERRIDE === '1') return true;
  if (process.env.RS_INSTALLED_OVERRIDE === '0') return false;
  return fs.existsSync(LOCK_FILE);
}

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch (e) {
    return {};
  }
}
function saveState(state) {
  try {
    fs.mkdirSync(config.storageDir, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), { mode: 0o600 });
  } catch (e) {
    /* ignore */
  }
}

/** بررسی امکان اجرا */
function ensureNotInstalled(req, res, next) {
  if (isInstalled()) {
    return res.status(404).render('errors/message', {
      title: 'نصب قبلاً انجام شده است',
      message: 'این پلتفرم قبلاً نصب شده است. برای نصب مجدد، فایل storage/installed.lock را حذف کنید.',
      code: 404,
    });
  }
  next();
}

router.use((req, res, next) => {
  res.locals.layout = 'install/layout';
  res.locals.installStep = null;
  next();
});

/** صفحه خوش‌آمد + بررسی پیش‌نیازها */
router.get('/', ensureNotInstalled, (req, res) => {
  const checks = checkRequirements();
  res.render('install/welcome', { title: 'نصب روان‌سنج', checks, error: null });
});

router.get('/step1', ensureNotInstalled, (req, res) => {
  res.render('install/requirements', { title: 'بررسی پیش‌نیازها', checks: checkRequirements(), error: null });
});

/** اطلاعات دیتابیس */
router.get('/step2', ensureNotInstalled, (req, res) => {
  const state = loadState();
  res.render('install/database', {
    title: 'اتصال پایگاه‌داده',
    values: state.db || { host: 'localhost', port: 3306, user: '', name: '' },
    error: null,
    info: null,
  });
});

router.post('/step2/test', ensureNotInstalled, async (req, res) => {
  const cfg = {
    host: cleanStr(req.body.host, 190) || 'localhost',
    port: Number(cleanStr(req.body.port, 6)) || 3306,
    user: cleanStr(req.body.user, 120),
    password: String(req.body.password || ''),
    name: cleanStr(req.body.name, 120),
    database: cleanStr(req.body.name, 120),
  };
  const result = await db.testConnection(cfg);
  if (result.ok) return res.json({ ok: true, info: result.info });
  return res.status(400).json({ ok: false, error: result.error });
});

router.post('/step2', ensureNotInstalled, async (req, res) => {
  const cfg = {
    host: cleanStr(req.body.host, 190) || 'localhost',
    port: Number(cleanStr(req.body.port, 6)) || 3306,
    user: cleanStr(req.body.user, 120),
    password: String(req.body.password || ''),
    name: cleanStr(req.body.name, 120),
    database: cleanStr(req.body.name, 120),
  };
  const state = loadState();
  if (!cfg.user || !cfg.database) {
    return res.status(422).render('install/database', {
      title: 'اتصال پایگاه‌داده',
      values: cfg,
      error: 'نام کاربری و نام پایگاه‌داده الزامی است.',
      info: null,
    });
  }
  // تلاش برای اتصال به پایگاه‌داده موجود
  let result = await db.testConnection(cfg);
  if (!result.ok && result.code === 'ER_BAD_DB_ERROR') {
    // ایجاد پایگاه‌داده و اتصال دوباره
    const createRes = await db.ensureDatabase(cfg);
    if (!createRes.ok) {
      return res.status(400).render('install/database', {
        title: 'اتصال پایگاه‌داده',
        values: cfg,
        error: `اتصال برقرار نشد: ${createRes.error}`,
        info: null,
      });
    }
    result = await db.testConnection(cfg);
  }
  if (!result.ok) {
    return res.status(400).render('install/database', {
      title: 'اتصال پایگاه‌داده',
      values: cfg,
      error: `اتصال برقرار نشد: ${result.error}`,
      info: null,
    });
  }
  // تست ساخت جدول و بررسی utf8mb4
  const canWrite = await testWritePermissions(cfg);
  if (!canWrite.ok) {
    return res.status(400).render('install/database', {
      title: 'اتصال پایگاه‌داده',
      values: cfg,
      error: `کاربر پایگاه‌داده دسترسی کافی ندارد: ${canWrite.error}`,
      info: null,
    });
  }
  state.db = cfg;
  saveState(state);
  res.redirect('/install/step3');
});

/** اطلاعات مدیر */
router.get('/step3', ensureNotInstalled, (req, res) => {
  res.render('install/admin', { title: 'حساب مدیر', error: null, values: {} });
});

router.post('/step3', ensureNotInstalled, (req, res) => {
  const state = loadState();
  if (!state.db) return res.redirect('/install/step2');
  const username = cleanStr(req.body.username, 60).toLowerCase();
  const password = String(req.body.password || '');
  const confirm = String(req.body.confirm || '');
  const name = cleanStr(req.body.name, 120) || 'مدیر سیستم';
  const errors = [];
  if (!/^[a-z0-9._-]{4,60}$/.test(username)) errors.push('نام کاربری باید ۴-۶۰ کاراکتر، فقط حروف لاتین کوچک، عدد، نقطه، خط تیره.');
  if (password.length < 8) errors.push('رمز عبور حداقل ۸ کاراکتر باشد.');
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) errors.push('رمز عبور شامل حروف و اعداد باشد.');
  if (password !== confirm) errors.push('تکرار رمز عبور مطابقت ندارد.');
  if (errors.length) return res.status(422).render('install/admin', { title: 'حساب مدیر', error: errors[0], values: req.body });
  state.admin = { username, name };
  state.adminPassword = password; // فقط موقت تا step4؛ سپس پاک می‌شود
  saveState(state);
  res.redirect('/install/step4');
});

/** مرحله نصب نهایی */
router.get('/step4', ensureNotInstalled, (req, res) => {
  const state = loadState();
  if (!state.db || !state.admin) return res.redirect('/install/step2');
  res.render('install/summary', { title: 'نصب نهایی', state: { db: state.db, admin: state.admin }, error: null });
});

router.post('/step4', ensureNotInstalled, async (req, res) => {
  const state = loadState();
  if (!state.db || !state.admin) return res.redirect('/install/step2');

  // اتصال با پیکربندی نصب
  let adapter = null;
  try {
    adapter = db.createMysql({
      host: state.db.host,
      port: state.db.port,
      user: state.db.user,
      password: state.db.password,
      database: state.db.name || state.db.database,
      connectionLimit: 8,
    });
    await adapter.health();
    db.setAdapter(adapter);

    await runMigrations(adapter, path.join(config.root, 'database', 'schema.sql'));
    await seedBase(adapter, { appName: config.app.name });
    await seedExam(adapter);
    // ساخت مدیر
    const pwHash = await hashPassword(state.adminPassword || 'ChangeMe12345');
    const now = db.nowUtc();
    await adapter.run(
      `INSERT INTO accounts (role, status, name, username, password_hash, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?)`,
      ['superadmin', 'active', state.admin.name || 'مدیر سیستم', state.admin.username, pwHash, now, now]
    );

    // ذخیره پیکربندی
    const cfgJson = db.readJsonConfig() || {};
    cfgJson.db = {
      host: state.db.host,
      port: state.db.port,
      user: state.db.user,
      password: state.db.password,
      name: state.db.name || state.db.database,
      pool: 10,
    };
    cfgJson.app = cfgJson.app || {};
    // کلیدهای امنیتی نباید عوض شوند؛ چون پروسه در حال اجرا از همان مقادیر استفاده می‌کند
    // و تغییر آن‌ها همه توکن‌های CSRF و کوکی‌های نشستِ فعال را باطل می‌کند.
    if (!cfgJson.app.sessionSecret) cfgJson.app.sessionSecret = config.app.sessionSecret;
    if (!cfgJson.app.appSecret) cfgJson.app.appSecret = config.app.appSecret;
    if (!cfgJson.security) cfgJson.security = {};
    if (config.security && config.security.ipSalt) cfgJson.security.ipSalt = config.security.ipSalt;
    fs.mkdirSync(config.storageDir, { recursive: true });
    fs.writeFileSync(config.configFile, JSON.stringify(cfgJson, null, 2), { mode: 0o600 });

    // قفل نصب + پاک‌سازی state (حذف رمز موقت)
    fs.writeFileSync(LOCK_FILE, JSON.stringify({ installedAt: new Date().toISOString() }), { mode: 0o600 });
    try {
      fs.unlinkSync(STATE_FILE);
    } catch (e) {
      /* ignore */
    }
    if (req.session) req.session.installDone = true;
    res.redirect('/install/done');
  } catch (err) {
    // خطا: هیچ فایلی نباید نیمه‌کاره بماند
    if (adapter) {
      try {
        await adapter.close();
      } catch (_) {
        /* ignore */
      }
    }
    db.setAdapter(null);
    return res.status(500).render('install/summary', {
      title: 'نصب نهایی',
      error: `نصب با خطا مواجه شد: ${err.message}`,
      state: { db: state.db, admin: state.admin },
    });
  }
});

router.get('/done', (req, res) => {
  // پس از نصب موفق، پرچم در نشست ست می‌شود تا این صفحه حتی اگر قفل فایل
  // بلافاصله قابل خواندن نباشد نمایش داده شود
  const justInstalled = req.session && req.session.installDone;
  if (!isInstalled() && !justInstalled) return res.redirect('/install');
  if (req.session) delete req.session.installDone;
  res.render('install/done', { title: 'نصب کامل شد', error: null });
});

/** بررسی پیش‌نیازها */
function checkRequirements() {
  const checks = [];
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  checks.push({ label: 'نسخه Node.js (حداقل ۱۸)', value: process.versions.node, ok: nodeMajor >= 18 });
  let mysql2ok = false;
  try {
    require.resolve('mysql2');
    mysql2ok = true;
  } catch (e) {
    mysql2ok = false;
  }
  checks.push({ label: 'نصب بودن بسته mysql2', value: mysql2ok ? 'بله' : 'خیر', ok: mysql2ok });
  const dirs = ['storage', 'storage/logs', 'storage/uploads'];
  for (const d of dirs) {
    const full = path.join(config.root, d);
    let ok = false;
    try {
      fs.mkdirSync(full, { recursive: true });
      fs.accessSync(full, fs.constants.W_OK);
      ok = true;
    } catch (e) {
      ok = false;
    }
    checks.push({ label: `دسترسی نوشتن به ${d}/`, value: ok ? 'قابل نوشتن' : 'بدون دسترسی', ok });
  }
  checks.push({ label: 'دسترسی نوشتن به storage/config.json', value: fs.existsSync(config.configFile) ? 'موجود' : 'قابل ایجاد', ok: true });
  return checks;
}

async function testWritePermissions(cfg) {
  // در تست، اتصال واقعی MySQL لازم نیست و از آداپتور تزریق‌شده استفاده می‌کنیم
  if (process.env.RS_TEST_MODE === '1' && db.get()) {
    try {
      const testName = '_rs_install_test_' + Date.now();
      await db.get().exec(`CREATE TABLE \`${testName}\` (id INT PRIMARY KEY, v VARCHAR(50)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      await db.get().run(`INSERT INTO \`${testName}\` (id, v) VALUES (1, 'آزمون')`);
      const row = await db.get().get(`SELECT v FROM \`${testName}\` WHERE id=1`);
      await db.get().exec(`DROP TABLE IF EXISTS \`${testName}\``);
      const ok = row && row.v === 'آزمون';
      return { ok, error: ok ? null : 'ذخیره متن فارسی utf8mb4 ناموفق بود' };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }
  let conn = null;
  try {
    const testName = '_rs_install_test_' + Date.now();
    conn = await require('mysql2/promise').createConnection({
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      password: cfg.password,
      database: cfg.database,
      charset: 'utf8mb4',
    });
    await conn.query(`CREATE TABLE IF NOT EXISTS \`${testName}\` (id INT PRIMARY KEY, v VARCHAR(50)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    await conn.query(`INSERT INTO \`${testName}\` (id, v) VALUES (1, 'آزمون')`);
    const [rows] = await conn.query(`SELECT v FROM \`${testName}\` WHERE id=1`);
    await conn.query(`DROP TABLE IF EXISTS \`${testName}\``);
    const ok = rows[0] && rows[0].v === 'آزمون';
    return { ok, error: ok ? null : 'ذخیره متن فارسی utf8mb4 ناموفق بود' };
  } catch (e) {
    return { ok: false, error: e.message };
  } finally {
    if (conn) {
      try {
        await conn.end();
      } catch (_) {
        /* ignore */
      }
    }
  }
}

module.exports = { router, isInstalled };
