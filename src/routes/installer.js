'use strict';
const fs = require('fs');
const path = require('path');
const express = require('express');
const { ROOT, STORAGE, ENV_PATH, LOCK_PATH } = require('../config');
const { randomToken } = require('../security');

const TOKEN_PATH = path.join(STORAGE, 'install-token.txt');
const STATE_PATH = path.join(STORAGE, 'install-state.json');

function ensureToken() {
  fs.mkdirSync(STORAGE, { recursive: true });
  if (!fs.existsSync(TOKEN_PATH)) fs.writeFileSync(TOKEN_PATH, randomToken(18), { mode: 0o600 });
  return fs.readFileSync(TOKEN_PATH, 'utf8').trim();
}

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8')); } catch (e) { return {}; }
}

function writeState(s) {
  fs.writeFileSync(STATE_PATH, JSON.stringify(s), { mode: 0o600 });
}

function checkRequirements() {
  const major = Number(process.versions.node.split('.')[0]);
  const minor = Number(process.versions.node.split('.')[1]);
  const nodeOk = major > 18 || (major === 18 && minor >= 18);
  let writable = true;
  try { fs.accessSync(ROOT, fs.constants.W_OK); } catch (e) { writable = false; }
  let deps = true;
  try { ['express', 'mysql2/promise', 'express-mysql-session', 'bcryptjs', 'ejs', 'qrcode'].forEach((m) => require(m)); } catch (e) { deps = false; }
  return [
    { label: `نسخه‌ی Node.js ≥ 18.18 (نسخه‌ی فعلی: ${process.versions.node})`, ok: nodeOk },
    { label: 'دسترسی نوشتن در پوشه‌ی برنامه (برای ساخت .env)', ok: writable },
    { label: 'کتابخانه‌های لازم در node_modules موجود هستند', ok: deps },
  ];
}

function escEnv(v) {
  return String(v).replace(/\r?\n/g, '');
}

function installerRouter() {
  const r = express.Router();
  r.use(express.urlencoded({ extended: false, limit: '50kb' }));

  r.get('/', (req, res) => {
    const token = ensureToken();
    void token;
    const state = readState();
    res.render('install/wizard', {
      title: 'ویزارد نصب',
      step: state.dbDone ? 2 : 1,
      requirements: checkRequirements(),
      flash: req.query.err ? { type: 'error', msg: String(req.query.err).slice(0, 300) } : null,
      tokenPath: 'storage/install-token.txt',
      csrf: '',
    });
  });

  function checkToken(req) {
    const expected = ensureToken();
    return req.body && typeof req.body.token === 'string' && req.body.token.trim() === expected;
  }

  r.post('/db', async (req, res) => {
    if (!checkToken(req)) return res.redirect('/install?err=' + encodeURIComponent('کد نصب نادرست است. محتوای فایل storage/install-token.txt را وارد کنید.'));
    const b = req.body;
    const required = ['host', 'port', 'database', 'user'];
    if (required.some((k) => !b[k] || !String(b[k]).trim())) {
      return res.redirect('/install?err=' + encodeURIComponent('همه‌ی فیلدهای اتصال دیتابیس را وارد کنید.'));
    }
    if (!/^[A-Za-z0-9_]{1,64}$/.test(b.database)) {
      return res.redirect('/install?err=' + encodeURIComponent('نام دیتابیس فقط می‌تواند حروف انگلیسی، عدد و _ باشد.'));
    }
    let info;
    try {
      const { testConnection } = require('../db');
      info = await testConnection({ host: b.host.trim(), port: b.port, user: b.user.trim(), password: b.password || '', database: b.database });
    } catch (e) {
      return res.redirect('/install?err=' + encodeURIComponent('اتصال به MySQL ناموفق بود: ' + (e.code || e.message)));
    }
    const secret = randomToken(48);
    const lines = [
      '# تولیدشده توسط ویزارد نصب xses — این فایل را عمومی نکنید',
      `DB_HOST=${escEnv(b.host.trim())}`,
      `DB_PORT=${escEnv(Number(b.port))}`,
      `DB_NAME=${escEnv(b.database)}`,
      `DB_USER=${escEnv(b.user.trim())}`,
      `DB_PASSWORD=${escEnv(b.password || '')}`,
      `SESSION_SECRET=${secret}`,
      `APP_URL=${escEnv((b.app_url || '').trim())}`,
      'NODE_ENV=production',
      'TRUST_PROXY=1',
      '',
    ].join('\n');
    fs.writeFileSync(ENV_PATH, lines, { mode: 0o600 });
    try {
      require('../config').loadEnv();
      const { runMigrations, seedDefaults } = require('../migrate');
      const applied = await runMigrations();
      await seedDefaults();
      writeState({ dbDone: true, mysql: info.version, migrations: applied, at: new Date().toISOString() });
    } catch (e) {
      return res.redirect('/install?err=' + encodeURIComponent('ساخت جداول ناموفق بود: ' + (e.code || e.message)));
    }
    return res.redirect('/install');
  });

  r.post('/admin', async (req, res) => {
    if (!checkToken(req)) return res.redirect('/install?err=' + encodeURIComponent('کد نصب نادرست است.'));
    const state = readState();
    if (!state.dbDone) return res.redirect('/install?err=' + encodeURIComponent('ابتدا مرحله‌ی اتصال دیتابیس را انجام دهید.'));
    const b = req.body;
    const name = String(b.name || '').trim();
    const email = String(b.email || '').trim().toLowerCase();
    const password = String(b.password || '');
    if (!name || name.length > 150) return res.redirect('/install?err=' + encodeURIComponent('نام مدیر را وارد کنید.'));
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 190) return res.redirect('/install?err=' + encodeURIComponent('ایمیل معتبر نیست.'));
    if (password.length < 10) return res.redirect('/install?err=' + encodeURIComponent('رمز مدیر باید حداقل ۱۰ کاراکتر باشد.'));
    if (password !== String(b.password_confirm || '')) return res.redirect('/install?err=' + encodeURIComponent('تکرار رمز یکسان نیست.'));
    try {
      const db = require('../db');
      const { createSuperAdmin } = require('../migrate');
      const exists = await db.one('SELECT id FROM users WHERE email = ?', [email]);
      if (!exists) await createSuperAdmin({ name, email, password });
      const siteName = String(b.site_name || '').trim().slice(0, 190);
      if (siteName) await db.query('INSERT INTO settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', ['site_name', siteName]);
    } catch (e) {
      return res.redirect('/install?err=' + encodeURIComponent('ساخت مدیر ناموفق بود: ' + (e.code || e.message)));
    }
    fs.writeFileSync(LOCK_PATH, JSON.stringify({ installedAt: new Date().toISOString(), version: '1.0.0' }), { mode: 0o600 });
    try { fs.unlinkSync(TOKEN_PATH); } catch (e) { /* ignore */ }
    try { fs.unlinkSync(STATE_PATH); } catch (e) { /* ignore */ }
    return res.render('install/done', { title: 'نصب انجام شد' });
  });

  return r;
}

module.exports = { installerRouter, ensureToken };
