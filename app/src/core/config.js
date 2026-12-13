'use strict';
/**
 * Configuration loader.
 *
 * Priority (later wins):
 *   1. built-in defaults
 *   2. config/app.json        (written by the installer wizard)
 *   3. config/secret.json     (app keys — never served over HTTP)
 *   4. environment variables  (PORT, DB_HOST, APP_KEY, ... useful for cPanel
 *      "Passenger Environment Variables")
 *
 * The app MUST boot without a config file: that is the installer state.
 */

const fs = require('fs');
const path = require('path');

/*
 * Application root: the folder that holds config/, data/, public/, src/,
 * database/. On cPanel that is the "Application root" you point Passenger at,
 * i.e. the directory that contains this file's parent parent. Override with
 * XSES_ROOT when a host insists on a different layout.
 */
const ROOT = process.env.XSES_ROOT ? path.resolve(process.env.XSES_ROOT) : path.resolve(__dirname, '..', '..'); // <app>/
const CONFIG_DIR = path.join(ROOT, 'config');
const DATA_DIR = path.join(ROOT, 'data');

function readJson(file) {
  try {
    if (!fs.existsSync(file)) return null;
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    const e = new Error(`Failed to parse ${path.basename(file)}: ${err.message}`);
    e.code = 'CONFIG_PARSE';
    throw e;
  }
}

function env(name, def) {
  const v = process.env[name];
  if (v === undefined || v === '') return def;
  return v;
}
function envInt(name, def) {
  const v = process.env[name];
  if (v === undefined || v === '') return def;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : def;
}
function envBool(name, def) {
  const v = process.env[name];
  if (v === undefined || v === '') return def;
  return /^(1|true|yes|on)$/i.test(String(v));
}

const defaults = {
  app: {
    name: 'XSES',
    version: env('APP_VERSION', '1.0.0'),
    title: 'سامانه آزمون‌های روان‌شناسی',
    baseUrl: '',
    port: envInt('PORT', 3000),
    host: env('HOST', '0.0.0.0'),
    env: env('APP_ENV', 'production'),
    trustProxy: true,
    timezone: 'Asia/Tehran',
    locale: 'fa',
    support: { phone: '', email: '', url: '' },
    retentionDays: 3650,
    anonymousTelemetry: false,
    maintenance: false,
    maxBodyBytes: 300000
  },
  db: {
    host: env('DB_HOST', 'localhost'),
    port: envInt('DB_PORT', 3306),
    user: env('DB_USER', ''),
    password: env('DB_PASS', ''),
    database: env('DB_NAME', ''),
    connectionLimit: envInt('DB_POOL', 6),
    ssl: envBool('DB_SSL', false),
    charset: 'utf8mb4_unicode_ci'
  },
  security: {
    appKey: env('APP_KEY', ''),
    dataKey: env('DATA_KEY', ''),
    sessionHours: 12,
    respondentHours: 72,
    cookiePrefix: 'xses',
    maxLoginAttempts: 8,
    loginWindowMinutes: 15,
    allowImpersonation: true,
    cronToken: env('CRON_TOKEN', '')
  },
  payment: {
    account_name: env('PAY_ACCOUNT_NAME', ''),
    account_number: env('PAY_ACCOUNT_NUMBER', ''),
    iban: env('PAY_IBAN', ''),
    card_url: env('PAY_CARD_URL', '')
  },
  mail: { enabled: false, host: '', port: 465, secure: true, user: '', pass: '', from: '' },
  sms: { enabled: false, provider: '', apiKey: '', sender: '' },
  tenantDefaults: {
    releaseMode: 'review', // review | auto
    allowAdaptive: true,
    requireConsentVersion: '1.0',
    maxConcurrentSessions: 20,
    anticheat: {
      fullscreenRequired: true,
      blockCopyPaste: true,
      watermark: true,
      minRenderMs: 900,
      maxTabOutSeconds: 20,
      maxFullscreenExits: 3,
      timeLimitMultiplier: 2.2
    }
  },
  adaptive: {
    minItemsPerParam: 20,
    itemsPerBlock: 4,
    maxItemsPerParam: 34,
    absoluteMaxItemsPerParam: 50,
    seThreshold: 0.25,
    bandConfidence: 0.78,
    facetMinObservations: 3,
    facetSpacing: 4,
    domainSpacing: 2,
    mirrorSpacingMin: 6,
    mirrorSpacingMax: 12,
    attentionEvery: 22,
    validityShare: 0.15,
    explorationShare: 0.05,
    thetaGrid: { min: -4, max: 4, step: 0.05 },
    priorSd: 1.0,
    weights: { info: 1.0, facetDeficit: 0.85, novelty: 0.25, repeatPenalty: 0.9, priming: 0.7, fatigue: 0.4, validity: 0.5 }
  }
};

let appJson = {};
let secretJson = {};
try { appJson = readJson(path.join(CONFIG_DIR, 'app.json')) || {}; } catch (e) { console.error('[config] ' + e.message); }
try { secretJson = readJson(path.join(CONFIG_DIR, 'secret.json')) || {}; } catch (e) { console.error('[config] ' + e.message); }

function deepMerge(base, extra) {
  if (!extra || typeof extra !== 'object') return base;
  const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
  Object.keys(extra).forEach((k) => {
    const v = extra[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && base && typeof base[k] === 'object' && base[k] !== null) {
      out[k] = deepMerge(base[k], v);
    } else if (v !== undefined) {
      out[k] = v;
    }
  });
  return out;
}

const config = deepMerge(deepMerge(defaults, appJson), secretJson.security ? { security: secretJson.security } : {});
if (secretJson.db) config.db = deepMerge(config.db, secretJson.db);
if (appJson.app) config.app = deepMerge(config.app, appJson.app);

config.paths = {
  root: ROOT,
  config: CONFIG_DIR,
  data: DATA_DIR,
  logs: path.join(DATA_DIR, 'logs'),
  cache: path.join(DATA_DIR, 'cache'),
  exports: path.join(DATA_DIR, 'exports'),
  public: path.join(ROOT, 'public'),
  views: path.join(ROOT, 'views'),
  database: path.join(ROOT, 'database')
};

config.isFile = function (name) {
  return path.join(CONFIG_DIR, name);
};
config.exists = function (name) {
  return fs.existsSync(path.join(CONFIG_DIR, name));
};

/** Installer state: needs config/app.json with db credentials + an app key + a lock file. */
config.isInstalled = function () {
  const ok =
    config.exists('install.lock') &&
    !!config.app.baseUrl !== false &&
    !!config.security.appKey &&
    !!config.db.database &&
    !!config.db.user;
  return !!ok;
};

config.write = function (fileName, obj, mode) {
  if (!fs.existsSync(CONFIG_DIR)) fs.mkdirSync(CONFIG_DIR, { recursive: true });
  const target = path.join(CONFIG_DIR, fileName);
  fs.writeFileSync(target, JSON.stringify(obj, null, 2) + '\n', { mode: mode || 0o640 });
  try { fs.chmodSync(target, mode || 0o640); } catch (e) { /* some hosts ignore chmod */ }
  return target;
};

config.reload = function () {
  appJson = readJson(path.join(CONFIG_DIR, 'app.json')) || {};
  secretJson = readJson(path.join(CONFIG_DIR, 'secret.json')) || {};
  const merged = deepMerge(deepMerge(defaults, appJson), secretJson.security ? { security: secretJson.security } : {});
  Object.keys(merged).forEach((k) => { config[k] = merged[k]; });
  if (secretJson.db) config.db = deepMerge(defaults.db, secretJson.db);
  return config;
};

module.exports = config;
