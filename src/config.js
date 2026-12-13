'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ENV_FILE = path.join(ROOT, '.env');

function readEnvFile() {
  const out = {};
  if (!fs.existsSync(ENV_FILE)) return out;
  for (const raw of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    out[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"(.*)"$/, '$1');
  }
  return out;
}

/** Load .env into process.env without overriding real environment variables. */
function loadEnv() {
  for (const [k, v] of Object.entries(readEnvFile())) {
    if (process.env[k] === undefined) process.env[k] = v;
  }
}

function config() {
  return {
    root: ROOT,
    port: Number(process.env.PORT) || 3000,
    baseUrl: (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, ''),
    siteName: process.env.SITE_NAME || 'پلتفرم آزمون‌های روان‌شناسی',
    db: {
      host: process.env.DB_HOST || '127.0.0.1',
      port: Number(process.env.DB_PORT) || 3306,
      name: process.env.DB_NAME || '',
      user: process.env.DB_USER || '',
      password: process.env.DB_PASSWORD || '',
    },
    secret: process.env.APP_SECRET || '',
    encKey: process.env.ENCRYPTION_KEY || '',
    trustProxy: process.env.TRUST_PROXY === '1',
    installed: fs.existsSync(path.join(ROOT, 'install.lock')),
  };
}

function isInstalled() {
  return fs.existsSync(path.join(ROOT, 'install.lock'));
}

module.exports = { config, loadEnv, readEnvFile, ENV_FILE, ROOT, isInstalled };
