'use strict';
/**
 * server/routes/install.js — ویزارد نصب وب (بدون SSH، بدون ترمینال).
 * گام‌ها: پیش‌نیاز → تنظیمات دیتابیس → تست اتصال → ساخت جداول + seed → ادمین → تمام.
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const cfg = require('../config');
const A = require('../lib/auth');
const U = require('../lib/util');
const V = require('../lib/validate');
const seed = require('../db/seed');
const logger = require('../lib/logger');

const r = express.Router();
r.use(express.static(path.join(cfg.ROOT, 'public', 'install')));

function status() {
  const c = cfg.get();
  return { installed: !!c.installed, driver: c.driver, db: c.driver === 'mysql' ? { host: c.mysql.host, name: c.mysql.database } : null, app: c.appName };
}
r.get('/status', (req, res) => res.json({ ok: true, ...status() }));

/** اتصال آزمایشی با مشخصات ارسالی فرم (بدون ذخیره) */
r.post('/test', async (req, res, next) => {
  try {
    const m = req.body || {};
    const driver = V.oneOf(m.driver, ['mysql', 'file'], { label: 'نوع دیتابیس', required: true });
    if (driver === 'file') {
      const w = cfg.isWritable();
      return res.json({ ok: w, mode: 'file', writable: w, message: w ? 'حالت فایل (دمو) آماده است.' : 'پوشه data قابل نوشتن نیست.' });
    }
    const info = await testMysql({
      host: V.str(m.host, { label: 'هاست', required: true, max: 120 }),
      port: V.int(m.port, { label: 'پورت', def: 3306, min: 1, max: 65535 }),
      user: V.str(m.user, { label: 'کاربر دیتابیس', required: true, max: 60 }),
      password: String(m.password == null ? '' : m.password),
      database: V.str(m.dbname, { label: 'نام دیتابیس', required: true, max: 60 }),
      prefix: V.str(m.prefix, { label: 'پیشوند', max: 16 }) || 'razi_',
    });
    res.json({ ok: true, mode: 'mysql', ...info });
  } catch (e) { next(e); }
});

/** اجرای نصب */
r.post('/run', async (req, res, next) => {
  try {
    const c0 = cfg.get();
    if (c0.installed && req.body.force !== true) { const e = new Error('سامانه نصب شده است. برای نصب مجدد force=true بفرستید (داده‌ها پاک می‌شود).'); e.http = 409; throw e; }
    const b = req.body || {};
    const driver = V.oneOf(b.driver, ['mysql', 'file'], { label: 'نوع دیتابیس', required: true });
    const adminUser = V.str(b.admin_user, { label: 'نام کاربری مدیر', required: true, min: 4, max: 40, pattern: /^[a-zA-Z0-9._-]+$/ });
    const adminPass = String(b.admin_pass || '');
    const issues = A.passwordIssues(adminPass);
    if (issues.length) { const e = new Error('رمز مدیر ضعیف است: ' + issues.join('، ')); e.http = 422; throw e; }
    const adminName = V.str(b.admin_name, { label: 'نام مدیر', max: 80 }) || 'مدیر سامانه';
    const appName = V.str(b.app_name, { label: 'نام سامانه', max: 100 }) || c0.appName;
    const baseUrl = V.str(b.base_url, { label: 'آدرس سایت', max: 200 }).replace(/\/+$/, '');

    let mysqlCfg = null;
    if (driver === 'mysql') {
      mysqlCfg = {
        host: V.str(b.host, { label: 'هاست', required: true, max: 120 }),
        port: V.int(b.port, { label: 'پورت', def: 3306, min: 1, max: 65535 }),
        user: V.str(b.user, { label: 'کاربر دیتابیس', required: true, max: 60 }),
        password: String(b.password || ''),
        database: V.str(b.dbname, { label: 'نام دیتابیس', required: true, max: 60 }),
        prefix: V.str(b.prefix, { label: 'پیشوند', max: 16 }) || 'razi_',
        multipleStatements: true, charset: 'utf8mb4',
      };
      await testMysql(mysqlCfg);
    }
    // نوشتن کانفیگ پیش از seed تا کارخانه‌ی درایر همان راننده را بسازد
    const conf = {
      installed: false, env: c0.env, appName, baseUrl, driver, jwtTtlHours: 8,
      secureCookies: driver === 'mysql' && /^https:\/\//i.test(baseUrl),
      mysql: mysqlCfg || {}, defaults: c0.defaults,
      secret: U.sha256(U.randToken(32) + Date.now()).slice(0, 64),
      reportSecret: U.sha256(U.randToken(32) + 'rep' + Date.now()).slice(0, 64),
      installed_at: U.nowSql(), version: pkgVersion(),
    };
    cfg.writeConfigFile(conf);
    require('../store').reset();
    require('../db')._resetCache && require('../db')._resetCache();

    const out = await seed.run({ admin: { username: adminUser, password: adminPass, name: adminName }, log: (m) => logger.info('install: ' + m) });
    const finalConf = { ...conf, installed: true, stats: out };
    cfg.writeConfigFile(finalConf);
    res.json({ ok: true, message: 'نصب با موفقیت انجام شد.', details: out, login: { username: adminUser } });
  } catch (e) {
    // در شکست، علامت نصب‌شدن را برنمی‌گردانیم تا کاربر بتواند دوباره تلاش کند
    try { const cur = cfg.get(); if (!cur.installed) cfg.writeConfigFile({ ...require('../config').get(), installed: false, install_error: String(e.message).slice(0, 300) }); } catch (x) {}
    next(e);
  }
});

r.post('/reset-demo', async (req, res, next) => {
  try {
    const c = cfg.get();
    if (c.driver === 'mysql') { const e = new Error('در حالت MySQL این عملیات مجاز نیست.'); e.http = 403; throw e; }
    const dir = path.join(c.dataDir, 'db');
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
    require('../store').reset();
    await require('../db').store().init();
    const out = await seed.run({ admin: { username: req.body.username || 'admin', password: req.body.password || 'Razi@Admin#2026', name: 'مدیر نمونه' } });
    res.json({ ok: true, details: out });
  } catch (e) { next(e); }
});

/** تست اتصال MySQL + بررسی مجوزها و نسخه */
async function testMysql(m) {
  const MySQL = require('mysql2/promise');
  let conn;
  try {
    conn = await MySQL.createConnection({ host: m.host, port: m.port || 3306, user: m.user, password: m.password, multipleStatements: true, charset: 'utf8mb4' });
    const [v] = await conn.query('SELECT VERSION() AS v');
    const [dbs] = await conn.query('SHOW DATABASES');
    const exists = dbs.some((d) => d.Database === m.database);
    if (!exists) { const e = new Error('دیتابیس «' + m.database + '» در این سرور یافت نشد. ابتدا از بخش MySQL® Databases در سی‌پنل بسازید.'); e.http = 422; e.code = 'E_DB_MISSING'; throw e; }
    await conn.query('USE `' + m.database + '`');
    let priv = '';
    try { const [p] = await conn.query('SHOW GRANTS'); priv = p.map((x) => Object.values(x)[0]).join(' | '); } catch (e) {}
    // بررسی مجوز ساخت جدول
    const probe = m.prefix + '__probe';
    try { await conn.query('CREATE TABLE `' + probe + '` (id INT)'); await conn.query('DROP TABLE `' + probe + '`'); }
    catch (e) { const err = new Error('کاربر دیتابیس مجوز ساخت جدول ندارد (CREATE). از سی‌پنل Grant All Permissions را بدهید.'); err.http = 422; err.code = 'E_DB_PERM'; throw err; }
    return { version: v[0].v, database: m.database, host: m.host, prefix: m.prefix, grants: priv.slice(0, 200), writable_tables: true };
  } catch (e) {
    if (e.code === 'E_DB_MISSING' || e.code === 'E_DB_PERM') throw e;
    const msg = /ECONNREFUSED|ETIMEDOUT|ENOTFOUND/i.test(e.code || '') ? 'اتصال به سرور MySQL برقرار نشد (' + (e.code || e.message) + '). مقدار Host معمولاً localhost است.'
      : /Access denied/i.test(e.message) ? 'نام کاربری یا رمز دیتابیس نادرست است (Access denied).'
        : e.message;
    const err = new Error(msg); err.http = 422; err.code = 'E_DB_CONN'; throw err;
  } finally { if (conn) try { await conn.end(); } catch (e) {} }
}

function pkgVersion() { try { return JSON.parse(fs.readFileSync(path.join(cfg.ROOT, 'package.json'), 'utf8')).version; } catch (e) { return '1.0.0'; } }

module.exports = r;
module.exports.testMysql = testMysql;
