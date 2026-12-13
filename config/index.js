'use strict';

/**
 * تنظیمات برنامه (Config)
 * ---------------------------------------------------
 * اولویت خواندن:
 *   1) متغیرهای محیطی
 *   2) storage/config.json (خروجی ویزارد نصب)
 *   3) پیش‌فرض‌های امن
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
// RS_STORAGE_DIR امکان استفاده از مسیر storage دلخواه را می‌دهد (مفید برای تست و استقرار جدا)
const STORAGE_DIR = process.env.RS_STORAGE_DIR ? path.resolve(process.env.RS_STORAGE_DIR) : path.join(ROOT, 'storage');
const CONFIG_FILE = path.join(STORAGE_DIR, 'config.json');

function readEnvFile() {
  const out = {};
  const file = path.join(ROOT, '.env');
  try {
    if (fs.existsSync(file)) {
      const txt = fs.readFileSync(file, 'utf8');
      for (const line of txt.split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
        if (m) {
          let v = m[2].trim();
          if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
          out[m[1]] = v;
        }
      }
    }
  } catch (e) {
    /* ignore */
  }
  return out;
}

function readJsonConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch (e) {
    /* ignore */
  }
  return null;
}

const envFile = readEnvFile();
const env = { ...envFile, ...process.env };
const json = readJsonConfig() || {};
const app = json.app || {};

const pick = (...vals) => vals.find((v) => v !== undefined && v !== null && v !== '');

const isProduction = process.env.NODE_ENV === 'production';

const config = {
  root: ROOT,
  storageDir: STORAGE_DIR,
  configFile: CONFIG_FILE,
  isProduction,
  port: Number(pick(env.PORT, process.env.PORT, app.port, 3000)),
  host: pick(env.HOST, app.host, '0.0.0.0'),

  app: {
    name: pick(env.APP_NAME, app.name, 'روان‌سنج'),
    nameEn: pick(env.APP_NAME_EN, app.nameEn, 'RavanSanj'),
    version: '1.0.0',
    baseUrl: pick(env.APP_URL, app.baseUrl, ''),
    sessionSecret: pick(env.SESSION_SECRET, app.sessionSecret, ''),
    appSecret: pick(env.APP_SECRET, app.appSecret, ''),
    trustProxy: pick(env.TRUST_PROXY, app.trustProxy, isProduction ? '1' : '0'),
    forceHttps: String(pick(env.FORCE_HTTPS, app.forceHttps, '0')) === '1',
    cookieSecure: String(pick(env.COOKIE_SECURE, app.cookieSecure, isProduction ? '1' : '0')) === '1',
    timezone: pick(env.APP_TIMEZONE, app.timezone, 'Asia/Tehran'),
    debug: String(pick(env.APP_DEBUG, app.debug, '0')) === '1',
    logoText: pick(env.APP_LOGO_TEXT, app.logoText, 'روان‌سنج'),
    supportEmail: pick(env.SUPPORT_EMAIL, app.supportEmail, ''),
    maintenance: String(pick(env.MAINTENANCE, app.maintenance, '0')) === '1',
  },

  db: {
    host: pick(env.DB_HOST, json.db?.host, 'localhost'),
    port: Number(pick(env.DB_PORT, json.db?.port, 3306)),
    user: pick(env.DB_USER, json.db?.user, ''),
    password: pick(env.DB_PASSWORD, json.db?.password, ''),
    name: pick(env.DB_NAME, json.db?.name, ''),
    pool: Number(pick(env.DB_POOL, json.db?.pool, 10)),
  },

  security: {
    bcryptRounds: 12,
    sessionName: 'rs.sid',
    sessionMaxAgeMs: 1000 * 60 * 60 * 10, // 10 ساعت
    examCookieName: 'rs_exam',
    ipSalt: pick(env.IP_SALT, app.ipSalt, ''),
  },

  limits: {
    loginMax: 10, // تلاش ورود در 15 دقیقه
    loginWindowMs: 15 * 60 * 1000,
    registerMax: 5,
    answerMaxPerMinute: 60,
    reportDailyMax: 2000,
  },
};

// تولید و ذخیره امن کلیدهای لازم در اولین اجرا (اگر تنظیم نشده باشند)
function ensureSecrets() {
  let changed = false;
  if (!config.app.sessionSecret) {
    config.app.sessionSecret = crypto.randomBytes(48).toString('base64url');
    changed = true;
  }
  if (!config.app.appSecret) {
    config.app.appSecret = crypto.randomBytes(48).toString('base64url');
    changed = true;
  }
  if (!json.app) json.app = {};
  if (!json.app.sessionSecret) {
    json.app.sessionSecret = config.app.sessionSecret;
    json.app.appSecret = config.app.appSecret;
    try {
      fs.mkdirSync(STORAGE_DIR, { recursive: true });
      fs.writeFileSync(CONFIG_FILE, JSON.stringify(json, null, 2), { mode: 0o600 });
    } catch (e) {
      /* ignore */
    }
  }
  if (changed) return true;
  return false;
}

module.exports = config;
module.exports.ensureSecrets = ensureSecrets;
module.exports.readJsonConfig = readJsonConfig;
module.exports.STORAGE_DIR = STORAGE_DIR;
