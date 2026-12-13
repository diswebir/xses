'use strict';
/**
 * server/config.js — پیکربندی متمرکز.
 * اولویت: data/config.json (خروجی ویزارد نصب) > متغیرهای محیطی > مقادیر پیش‌فرض.
 * هیچ رازی در کد hard-code نمی‌شود؛ secret در فایل config با دسترسی 0600 ذخیره می‌شود.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.RAZI_DATA_DIR ? path.resolve(process.env.RAZI_DATA_DIR) : path.join(ROOT, 'data');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

const DEFAULTS = {
  env: process.env.RAZI_ENV || 'production',
  port: Number(process.env.PORT || process.env.RAZI_PORT || 3000),
  driver: process.env.RAZI_DRIVER || 'auto', // auto | mysql | file
  basePath: process.env.RAZI_BASE_PATH || '', // اگر اپ در ساب‌فولدر نصب شده باشد
  appName: 'سامانه آزمون‌های روان‌شناختی رازی',
  secret: '',
  reportSecret: '',
  jwtTtlHours: 8,
  sessionCookieName: 'razi_c',
  clientCookieName: 'razi_e',
  mysql: {
    host: process.env.RAZI_DB_HOST || 'localhost',
    port: Number(process.env.RAZI_DB_PORT || 3306),
    user: process.env.RAZI_DB_USER || '',
    password: process.env.RAZI_DB_PASS || '',
    database: process.env.RAZI_DB_NAME || '',
    prefix: process.env.RAZI_DB_PREFIX || 'razi_',
    multipleStatements: true,
    charset: 'utf8mb4',
  },
  defaults: {
    minPasswordLength: 12,
    loginMaxFails: 5,
    loginLockMinutes: 15,
    qrTtlMinutes: 30,
    examMinutes: 35,
  },
};

let cached = null;
let cachedMtime = 0;

function readConfigFile() {
  try {
    const st = fs.statSync(CONFIG_FILE);
    if (cached && st.mtimeMs === cachedMtime) return cached;
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    cached = raw;
    cachedMtime = st.mtimeMs;
    return raw;
  } catch (e) {
    return null;
  }
}

function writeConfigFile(obj) {
  ensureDataDir();
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(obj, null, 2), { mode: 0o600 });
  cached = null;
  return obj;
}

/**
 * ساخت پوشه داده + محافظ‌های وب.
 * در هاست اشتراکی (cPanel) معمولاً کل برنامه داخل public_html است؛ اگر پوشه data
 * از وب قابل خواندن باشد، کانفیگ (شامل رمز دیتابیس) و پاسخ‌نامه‌ها لو می‌رود.
 * .htaccess + index.html خالی، راه‌بندی امنیتی استاندارد همان هاست است.
 */
const HT_DENY = 'Require all denied\nDeny from all\n# رازی: دسترسی وب به این پوشه مسدود است\n';
function ensureDataDir() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o755 });
    for (const sub of ['', 'db', 'logs', 'reports']) {
      const d = sub ? path.join(DATA_DIR, sub) : DATA_DIR;
      if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true, mode: 0o755 });
      const hc = path.join(d, '.htaccess');
      if (!fs.existsSync(hc)) fs.writeFileSync(hc, HT_DENY);
      const idx = path.join(d, 'index.html');
      if (!fs.existsSync(idx)) fs.writeFileSync(idx, '');
    }
    return true;
  } catch (e) {
    return false;
  }
}

function get() {
  const file = readConfigFile() || {};
  const cfg = {
    ...DEFAULTS,
    ...file,
    mysql: { ...DEFAULTS.mysql, ...(file.mysql || {}) },
    defaults: { ...DEFAULTS.defaults, ...(file.defaults || {}) },
  };
  cfg.root = ROOT;
  cfg.dataDir = DATA_DIR;
  cfg.configFile = CONFIG_FILE;
  cfg.installed = !!(file.installed === true);
  // درایر: اگر ویزارد تنظیم کرده رعایت شود، وگرنه بر اساس وجود نام کاربری MySQL
  if (cfg.driver === 'auto') cfg.driver = cfg.mysql.user ? 'mysql' : 'file';
  if (!cfg.secret) cfg.secret = process.env.RAZI_SECRET || devSecret();
  if (!cfg.reportSecret) cfg.reportSecret = process.env.RAZI_REPORT_SECRET || cfg.secret + ':report';
  return cfg;
}

/** secret موقت برای حالت توسعه (پایدار در یک پروسه، هش‌شده از boot id) */
let devCache = null;
function devSecret() {
  if (!devCache) devCache = crypto.createHash('sha256').update('razi-dev:' + __filename + process.pid).digest('hex');
  return devCache;
}

function isWritable() {
  try {
    ensureDataDir();
    const t = path.join(DATA_DIR, '.writetest');
    fs.writeFileSync(t, 'ok');
    fs.unlinkSync(t);
    return true;
  } catch (e) {
    return false;
  }
}

module.exports = { get, writeConfigFile, isWritable, ensureDataDir, ROOT, DATA_DIR, CONFIG_FILE };
