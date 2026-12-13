'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const CONFIG_DIR = path.join(ROOT, 'config');
const CONFIG_FILE = path.join(CONFIG_DIR, 'app.json');
const LOCK_FILE = path.join(CONFIG_DIR, 'install.lock');

function ensureDir() {
  if (!fs.existsSync(CONFIG_DIR)) fs.mkdirSync(CONFIG_DIR, { recursive: true });
}

function isInstalled() {
  return fs.existsSync(LOCK_FILE) && fs.existsSync(CONFIG_FILE);
}

function loadConfig() {
  let file = {};
  if (fs.existsSync(CONFIG_FILE)) {
    file = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  }
  // متغیرهای محیطی (اختیاری) برای اولویت بالاتر
  const env = process.env;
  return {
    siteName: file.siteName || 'پلتفرم آزمون‌های روان‌شناسی',
    baseUrl: env.BASE_URL || file.baseUrl || '',
    sessionSecret: env.SESSION_SECRET || file.sessionSecret || crypto.randomBytes(32).toString('hex'),
    tokenTtlHours: Number(file.tokenTtlHours) || 72,
    db: {
      host: env.DB_HOST || (file.db && file.db.host),
      port: env.DB_PORT || (file.db && file.db.port) || 3306,
      user: env.DB_USER || (file.db && file.db.user),
      password: env.DB_PASSWORD || (file.db && file.db.password) || '',
      database: env.DB_NAME || (file.db && file.db.database),
    },
  };
}

function saveConfig(cfg) {
  ensureDir();
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), { mode: 0o600 });
}

function markInstalled() {
  ensureDir();
  fs.writeFileSync(LOCK_FILE, new Date().toISOString());
}

module.exports = { ROOT, CONFIG_FILE, loadConfig, saveConfig, markInstalled, isInstalled };
