'use strict';

/**
 * لایه پایگاه‌داده (MySQL / MariaDB)
 * -----------------------------------------------------------------
 * تمام کوئری‌های برنامه از این واسط عبور می‌کنند تا:
 *  - در محیط واقعی از درایور mysql2 با استخر اتصال (pool) استفاده شود
 *  - در محیط تست/AI بتوان یک آداپتور جایگزین (مثلاً MariaDB روی WASM) تزریق کرد
 *  - تاریخ‌ها به‌صورت رشته‌های UTC ذخیره شوند تا اختلاف منطقه زمانی هاست
 *    (تهران، UTC+3:30) باعث خطای محاسبه زمان آزمون نشود
 */

const path = require('path');
const fs = require('fs');

let mysql2 = null;
try {
  mysql2 = require('mysql2/promise');
} catch (e) {
  // در محیط تست ممکن است mysql2 نصب نباشد؛ آداپتور جایگزین تزریق می‌شود.
}

/** زمان جاری به وقت UTC با فرمت MySQL DATETIME */
function nowUtc() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return (
    `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ` +
    `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`
  );
}

/** تبدیل مقدارهای undefined به null برای سازگاری با درایور */
function normalizeParams(params) {
  return (params || []).map((v) => {
    if (v === undefined) return null;
    if (v === true) return 1;
    if (v === false) return 0;
    if (v instanceof Date) return nowLike(v);
    return v;
  });
}

function nowLike(d) {
  const p = (n) => String(n).padStart(2, '0');
  return (
    `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ` +
    `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`
  );
}

const MYSQL_DATE_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

/**
 * ساخت اتصال MySQL واقعی.
 * @param {object} cfg {host, port, user, password, database, connectionLimit}
 */
/**
 * مقصد اتصال را از تنظیمات می‌سازد.
 * اگر «میزبان» یک مسیر باشد (مثلاً /var/run/mysqld/mysqld.sock)، از سوکت یونیکس استفاده می‌شود؛
 * برخی هاست‌های اشتراکی فقط سوکت MySQL را در دسترس می‌گذارند و TCP را می‌بندند.
 */
function endpointOf(cfg) {
  const hostRaw = String((cfg && cfg.host) || 'localhost').trim();
  const isSocket = hostRaw.startsWith('/') || /^\/.+\.sock$/.test(hostRaw);
  return isSocket ? { socketPath: hostRaw } : { host: hostRaw, port: Number(cfg.port) || 3306 };
}

function createMysql(cfg) {
  if (!mysql2) throw new Error('درایور mysql2 نصب نیست. ابتدا npm install را اجرا کنید.');
  const pool = mysql2.createPool({
    ...endpointOf(cfg),
    user: cfg.user,
    password: cfg.password || '',
    database: cfg.database,
    waitForConnections: true,
    connectionLimit: Number(cfg.connectionLimit) || 10,
    queueLimit: 0,
    charset: 'utf8mb4_unicode_ci',
    timezone: 'Z', // همه تاریخ‌ها UTC
    dateStrings: true,
    supportBigNumbers: true,
    multipleStatements: false,
    connectTimeout: 15000,
    enableKeepAlive: true,
  });

  const adapter = {
    kind: 'mysql',
    pool,
    /**
     * SELECT → آرایه ردیف‌ها
     */
    async all(sql, params) {
      const [rows] = await pool.query(sql, normalizeParams(params));
      return rows;
    },
    /** SELECT → اولین ردیف یا null */
    async get(sql, params) {
      const rows = await adapter.all(sql, params);
      return rows && rows.length ? rows[0] : null;
    },
    /** INSERT/UPDATE/DELETE → {affectedRows, insertId} */
    async run(sql, params) {
      const [res] = await pool.query(sql, normalizeParams(params));
      return {
        affectedRows: res.affectedRows ?? 0,
        insertId: res.insertId ?? 0,
        changedRows: res.changedRows ?? 0,
      };
    },
    async scalar(sql, params) {
      const row = await adapter.get(sql, params);
      if (!row) return null;
      const k = Object.keys(row)[0];
      return row[k];
    },
    /** اجرای چند دستور (فقط برای نصب/مهاجرت) */
    async exec(sql) {
      const conn = await pool.getConnection();
      try {
        await conn.query(sql);
      } finally {
        conn.release();
      }
    },
    /** تراکنش؛ callback می‌تواند async باشد */
    async tx(fn) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const txAdapter = {
          ...adapter,
          async all(sql, params) {
            const [rows] = await conn.query(sql, normalizeParams(params));
            return rows;
          },
          async get(sql, params) {
            const rows = await txAdapter.all(sql, params);
            return rows && rows.length ? rows[0] : null;
          },
          async run(sql, params) {
            const [res] = await conn.query(sql, normalizeParams(params));
            return {
              affectedRows: res.affectedRows ?? 0,
              insertId: res.insertId ?? 0,
              changedRows: res.changedRows ?? 0,
            };
          },
        };
        const out = await fn(txAdapter);
        await conn.commit();
        return out;
      } catch (err) {
        try {
          await conn.rollback();
        } catch (_) {
          /* ignore */
        }
        throw err;
      } finally {
        conn.release();
      }
    },
    async health() {
      await pool.query('SELECT 1');
      return true;
    },
    async close() {
      await pool.end();
    },
    nowUtc,
    raw: pool,
  };

  return adapter;
}

/** آداپتور برای تزریق در تست (مثلاً lite4mariadb) */
function createFromRaw(raw) {
  const adapter = {
    kind: raw.kind || 'custom',
    async all(sql, params) {
      return raw.query(sql, normalizeParams(params));
    },
    async get(sql, params) {
      const rows = await adapter.all(sql, params);
      return rows && rows.length ? rows[0] : null;
    },
    async run(sql, params) {
      const r = raw.exec(sql, normalizeParams(params));
      // نتیجه lite4mariadb: {ok, affected, rows, fields}
      const insertId =
        raw.lastInsertId !== undefined
          ? raw.lastInsertId()
          : raw.lastInsertIdValue ?? undefined;
      return {
        affectedRows: r.affected ?? 0,
        insertId: r.insertId ?? insertId ?? 0,
        changedRows: r.affected ?? 0,
      };
    },
    async scalar(sql, params) {
      const row = await adapter.get(sql, params);
      if (!row) return null;
      const k = Object.keys(row)[0];
      return row[k];
    },
    async exec(sql) {
      return raw.execMulti ? raw.execMulti(sql) : raw.exec(sql);
    },
    async tx(fn) {
      raw.exec('START TRANSACTION');
      try {
        const out = await fn(adapter);
        raw.exec('COMMIT');
        return out;
      } catch (e) {
        try {
          raw.exec('ROLLBACK');
        } catch (_) {
          /* ignore */
        }
        throw e;
      }
    },
    async health() {
      await adapter.all('SELECT 1 AS ok');
      return true;
    },
    async close() {
      if (raw.close) await raw.close();
    },
    nowUtc,
    raw,
  };
  return adapter;
}

const CONFIG_FILE = path.join(__dirname, '..', '..', 'storage', 'config.json');
const ENV_FILE = path.join(__dirname, '..', '..', '.env');

let current = null;
let currentConfig = null;

function readJsonConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    }
  } catch (e) {
    /* ignore */
  }
  return null;
}

/** خواندن ساده .env (بدون وابستگی) */
function readEnvFile() {
  const out = {};
  try {
    if (fs.existsSync(ENV_FILE)) {
      const txt = fs.readFileSync(ENV_FILE, 'utf8');
      for (const line of txt.split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
        if (m) {
          let v = m[2].trim();
          if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
            v = v.slice(1, -1);
          }
          out[m[1]] = v;
        }
      }
    }
  } catch (e) {
    /* ignore */
  }
  return out;
}

/**
 * پیکربندی موثر دیتابیس با اولویت:
 *  1) متغیرهای محیطی (سازگار با cPanel Node.js App)
 *  2) فایل storage/config.json (خروجی ویزارد نصب)
 */
function resolveDbConfig() {
  const env = { ...readEnvFile(), ...process.env };
  const json = readJsonConfig() || {};
  const jdb = json.db || {};
  const pick = (...vals) => vals.find((v) => v !== undefined && v !== null && v !== '');

  const cfg = {
    host: pick(env.DB_HOST, jdb.host, 'localhost'),
    port: Number(pick(env.DB_PORT, jdb.port, 3306)),
    user: pick(env.DB_USER, jdb.user),
    password: pick(env.DB_PASSWORD, jdb.password, ''),
    database: pick(env.DB_NAME, jdb.name),
    connectionLimit: Number(pick(env.DB_POOL, jdb.connectionLimit, 10)),
  };
  return cfg;
}

function isConfigured() {
  const cfg = resolveDbConfig();
  return Boolean(cfg.user && cfg.database);
}

/** اتصال (یا بازگرداندن اتصال موجود) */
async function connect(cfgOverride) {
  if (current) return current;
  const cfg = cfgOverride || resolveDbConfig();
  currentConfig = cfg;
  current = createMysql(cfg);
  return current;
}

/** تنظیم اتصال خارجی (برای تست) */
function setAdapter(adapter) {
  current = adapter;
}

function get() {
  if (!current) throw new Error('اتصال پایگاه‌داده هنوز برقرار نشده است.');
  return current;
}

/** قطع اتصال (برای تست و خاموشی تمیز) */
async function disconnect() {
  if (current && current.close) {
    try {
      await current.close();
    } catch (e) {
      /* ignore */
    }
  }
  current = null;
}

/** بررسی زنده بودن MySQL روی یک پیکربندی دلخواه (برای ویزارد) */
async function testConnection(cfg) {
  if (!mysql2) {
    return { ok: false, error: 'درایور mysql2 در پروژه نصب نشده است (npm install را اجرا کنید).' };
  }
  let conn = null;
  try {
    conn = await mysql2.createConnection({
      ...endpointOf(cfg),
      user: cfg.user,
      password: cfg.password || '',
      database: cfg.database || undefined,
      charset: 'utf8mb4',
      timezone: 'Z',
      connectTimeout: 10000,
    });
    const [rows] = await conn.query(
      'SELECT VERSION() AS version, @@character_set_server AS charset, @@collation_server AS collation'
    );
    return { ok: true, info: rows[0] };
  } catch (err) {
    return { ok: false, error: err.message, code: err.code };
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

/** ایجاد پایگاه‌داده در صورت نبود (ویزارد) */
async function ensureDatabase(cfg) {
  if (!mysql2) return { ok: false, error: 'mysql2 نصب نیست' };
  let conn = null;
  try {
    conn = await mysql2.createConnection({
      host: cfg.host || 'localhost',
      port: Number(cfg.port) || 3306,
      user: cfg.user,
      password: cfg.password || '',
      connectTimeout: 10000,
    });
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${String(cfg.database).replace(/`/g, '')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message, code: err.code };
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

module.exports = {
  nowUtc,
  resolveDbConfig,
  isConfigured,
  connect,
  get,
  setAdapter,
  disconnect,
  testConnection,
  ensureDatabase,
  createMysql,
  createFromRaw,
  readJsonConfig,
  CONFIG_FILE,
  ENV_FILE,
  MYSQL_DATE_RE,
};
