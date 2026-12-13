'use strict';
const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');

const ROOT = path.join(__dirname, '..');
const ENV_PATH = path.join(ROOT, '.env');
const STORAGE = path.join(ROOT, 'storage');
const LOCK_PATH = path.join(STORAGE, 'installed.lock');

function loadEnv() {
  if (fs.existsSync(ENV_PATH)) dotenv.config({ path: ENV_PATH, override: true });
}
loadEnv();

function isInstalled() {
  return fs.existsSync(LOCK_PATH);
}

function config() {
  return {
    root: ROOT,
    storage: STORAGE,
    port: Number(process.env.PORT || 3000),
    appUrl: process.env.APP_URL || '',
    sessionSecret: process.env.SESSION_SECRET || 'dev-only-change-me',
    db: {
      host: process.env.DB_HOST || '127.0.0.1',
      port: Number(process.env.DB_PORT || 3306),
      database: process.env.DB_NAME || '',
      user: process.env.DB_USER || '',
      password: process.env.DB_PASSWORD || '',
    },
    trustProxy: process.env.TRUST_PROXY === '1',
    isProduction: process.env.NODE_ENV === 'production',
  };
}

module.exports = { config, loadEnv, isInstalled, ROOT, STORAGE, ENV_PATH, LOCK_PATH };
