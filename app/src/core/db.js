'use strict';
const BT = String.fromCharCode(96);
/**
 * MySQL access layer.
 *
 * Design goals for shared hosting:
 *  - one small pool (cPanel limits processes/connections hard)
 *  - automatic reconnect with bounded retry (shared DBs restart often)
 *  - tenant guard: every scoped query must mention center_id (defence in depth)
 *  - test seam: db.setDriver(fake) so the router/middleware can be exercised
 *    without a live server.
 */

const config = require('./config');

const RETRYABLE = new Set([
  'ECONNRESET', 'PROTOCOL_CONNECTION_LOST', 'ETIMEDOUT', 'ECONNREFUSED',
  'ER_LOCK_WAIT_TIMEOUT', 'ER_LOCK_DEADLOCK', 'PING_INVALID_SEQUENCE'
]);

let driver = null;
let mysql = null;
let pool = null;
let fake = null;

function loadMysql() {
  if (mysql) return mysql;
  mysql = require('mysql2/promise');
  return mysql;
}

async function init() {
  if (driver) return driver;
  const m = loadMysql();
  pool = m.createPool({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.database,
    connectionLimit: config.db.connectionLimit,
    charset: config.db.charset || 'utf8mb4_unicode_ci',
    waitForConnections: true,
    queueLimit: 0,
    timezone: 'Z',
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    enableKeepAlive: true,
    keepAliveInitialDelay: 20000,
    multipleStatements: false,
    ssl: config.db.ssl ? { rejectUnauthorized: false } : undefined
  });
  driver = { kind: 'mysql' };
  return driver;
}

/** one-off admin connection (installer): no database selected */
async function adminConnection(opts) {
  const m = loadMysql();
  return m.createConnection(Object.assign({
    host: config.db.host, port: config.db.port,
    user: config.db.user, password: config.db.password,
    multipleStatements: false, ssl: opts && opts.ssl ? { rejectUnauthorized: false } : undefined
  }, opts || {}));
}

function coerce(v) {
  if (v === undefined) return null;
  if (v instanceof Date) return v;
  if (Buffer.isBuffer(v)) return v;
  if (v === null) return null;
  if (typeof v === 'object') {
    // mysql2 handles JSON columns, but passing a string avoids double encoding
    try { return JSON.stringify(v); } catch (e) { return String(v); }
  }
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

async function rawQuery(sql, params) {
  if (fake) return fake.query(sql, params || []);
  await init();
  const p = (params || []).map(coerce);
  let attempt = 0;
  for (;;) {
    try {
      const conn = await pool.getConnection();
      try {
        const [rows, fields] = await conn.query(sql, p);
        return { rows, fields, affectedRows: rows && rows.affectedRows, insertId: rows && rows.insertId };
      } finally {
        conn.release();
      }
    } catch (err) {
      attempt++;
      if (attempt <= 2 && RETRYABLE.has(err.code)) {
        await new Promise((r) => setTimeout(r, 120 * attempt));
        continue;
      }
      throw decorate(err, sql, p);
    }
  }
}

function decorate(err, sql, params) {
  err.sql = sql.replace(/\s+/g, ' ').trim().slice(0, 400);
  err.sqlParams = params.length > 12 ? params.slice(0, 12) : params;
  return err;
}

/** SELECT → rows */
async function all(sql, params) {
  const r = await rawQuery(sql, params);
  return r.rows || [];
}

async function one(sql, params) {
  const rows = await all(sql, params);
  return rows.length ? rows[0] : null;
}

async function value(sql, params) {
  const row = await one(sql, params);
  if (!row) return null;
  const k = Object.keys(row);
  return k.length ? row[k[0]] : null;
}

async function firstCol(rows) {
  if (!rows || !rows.length) return null;
  const k = Object.keys(rows[0]);
  return rows.map((r) => r[k[0]]);
}

async function count(sql, params) {
  const v = await value(sql, params);
  return Number(v || 0);
}

/** INSERT/UPDATE/DELETE → {affectedRows, insertId} */
async function run(sql, params) {
  const r = await rawQuery(sql, params);
  const r0 = r.rows || {};
  return { affectedRows: r0.affectedRows || 0, changedRows: r0.changedRows || 0, insertId: r0.insertId || 0 };
}

async function insert(table, row) {
  const keys = Object.keys(row);
  if (!keys.length) throw new Error('insert: empty row for ' + table);
  const sql = `INSERT INTO \`${table}\` (${keys.map((k) => '`' + k + '`').join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`;
  const res = await run(sql, keys.map((k) => row[k]));
  return res.insertId;
}

async function upsert(table, row, updateKeys) {
  const keys = Object.keys(row);
  const upd = (updateKeys || keys.filter((k) => k !== 'id')).filter((k) => keys.includes(k));
  const sql =
    `INSERT INTO \`${table}\` (${keys.map((k) => '`' + k + '`').join(', ')}) VALUES (${keys.map(() => '?').join(', ')})` +
    (upd.length ? ' ON DUPLICATE KEY UPDATE ' + upd.map((k) => BT + k + BT + ' = VALUES(' + BT + k + BT + ')').join(', ') : '');
  return run(sql, keys.map((k) => row[k]));
}

async function update(table, patch, where, whereParams) {
  const keys = Object.keys(patch);
  if (!keys.length) return { affectedRows: 0 };
  const sql = `UPDATE \`${table}\` SET ${keys.map((k) => '`' + k + '` = ?').join(', ')} WHERE ${where}`;
  return run(sql, keys.map((k) => patch[k]).concat(whereParams || []));
}

async function remove(table, where, whereParams) {
  return run(`DELETE FROM \`${table}\` WHERE ${where}`, whereParams || []);
}

/* --------------------------- transactions --------------------------------- */

/**
 * tx(fn) — fn receives a client with .all/.one/.run/.insert/.update.
 * Uses a dedicated connection; nested tx reuses it. Retry on deadlock.
 */
class TxCtx {
  constructor(conn) { this.conn = conn; }
  async all(sql, params) {
    const [rows] = await this.conn.query(sql, (params || []).map(coerce));
    return rows;
  }
  async one(sql, params) { const r = await this.all(sql, params); return r.length ? r[0] : null; }
  async value(sql, params) { const r = await this.one(sql, params); if (!r) return null; const k = Object.keys(r); return r[k[0]]; }
  async run(sql, params) {
    const [res] = await this.conn.query(sql, (params || []).map(coerce));
    return { affectedRows: res.affectedRows || 0, insertId: res.insertId || 0 };
  }
  async insert(table, row) {
    const keys = Object.keys(row);
    const r = await this.run(
      `INSERT INTO \`${table}\` (${keys.map((k) => '`' + k + '`').join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
      keys.map((k) => row[k])
    );
    return r.insertId;
  }
  async update(table, patch, where, whereParams) {
    const keys = Object.keys(patch);
    return this.run(`UPDATE \`${table}\` SET ${keys.map((k) => '`' + k + '` = ?').join(', ')} WHERE ${where}`, keys.map((k) => patch[k]).concat(whereParams || []));
  }
  async lock(table, where, params) {
    return this.one(`SELECT * FROM \`${table}\` WHERE ${where} FOR UPDATE`, params);
  }
}

async function tx(fn) {
  if (fake) return fake.tx(fn);
  await init();
  let attempt = 0;
  for (;;) {
    const conn = await pool.getConnection();
    const ctx = new TxCtx(conn);
    try {
      await conn.beginTransaction();
      const out = await fn(ctx);
      await conn.commit();
      return out;
    } catch (err) {
      try { await conn.rollback(); } catch (e) { /* ignore */ }
      attempt++;
      if (attempt <= 2 && err && (RETRYABLE.has(err.code) || err.code === 'ER_LOCK_DEADLOCK')) {
        await new Promise((r) => setTimeout(r, 140 * attempt));
        continue;
      }
      throw decorate(err, 'TRANSACTION', []);
    } finally {
      conn.release();
    }
  }
}

/* --------------------------- tenant guard --------------------------------- */

const TENANT_EXEMPT = new Set([
  'users', 'sessions', 'centers', 'plans', 'plan_tests', 'tests', 'test_items', 'test_params',
  'test_norms', 'test_bands', 'test_item_keys', 'report_templates', 'content_blocks',
  'platform_settings', 'audit_log', 'install_meta', 'jobs', 'subscriptions', 'invoices',
  'api_rate_buckets', 'login_attempts', 'sms_providers', 'backup_markers', 'client_consents'
]);

/**
 * Tenant-scoped query helpers. These THROW if the SQL does not pin center_id,
 * which turns "forgot the WHERE clause" into a loud crash instead of a leak.
 */
function assertScoped(sql, centerId) {
  if (centerId === undefined || centerId === null) {
    const e = new Error('tenant(): center_id missing'); e.code = 'TENANT_MISSING'; throw e;
  }
  if (!/center_id\s*(=|<=>|IN)/i.test(sql)) {
    const e = new Error('tenant(): SQL does not constrain center_id — ' + sql.slice(0, 120));
    e.code = 'TENANT_UNSCOPED';
    throw e;
  }
}

async function tAll(centerId, sql, params) {
  assertScoped(sql, centerId);
  return all(sql, params);
}
async function tOne(centerId, sql, params) {
  assertScoped(sql, centerId);
  return one(sql, params);
}
async function tCount(centerId, sql, params) {
  assertScoped(sql, centerId);
  return count(sql, params);
}
async function tRun(centerId, sql, params) {
  assertScoped(sql, centerId);
  return run(sql, params);
}

/* ------------------------------ health ------------------------------------ */

async function ping() {
  if (fake) return { version: fake.version || 'fake', user: 'fake' };
  await init();
  const row = await one('SELECT VERSION() AS version, DATABASE() AS db, CURRENT_USER() AS user, NOW() AS now');
  return row;
}

async function serverInfo() {
  const rows = await all("SHOW VARIABLES WHERE Variable_name IN ('version','max_allowed_packet','sql_mode','character_set_database','collation_database','time_zone','innodb_buffer_pool_size','lower_case_table_names','wait_timeout','max_connections')");
  const out = {};
  rows.forEach((r) => { out[r.Variable_name] = r.Value; });
  return out;
}

async function tableExists(name) {
  const v = await value(
    'SELECT COUNT(*) AS c FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?',
    [name]
  );
  return Number(v || 0) > 0;
}

async function close() {
  if (pool) { try { await pool.end(); } catch (e) { /* ignore */ } pool = null; }
  driver = null;
}

/** test seam */
function setDriver(f) { fake = f || null; }

module.exports = {
  init, ping, serverInfo, close, adminConnection, tableExists,
  raw: rawQuery, all, one, value, count, run, insert, upsert, update, remove, tx, firstCol,
  tenant: {
    all: tAll, one: tOne, count: tCount, run: tRun, assertScoped,
    async value(centerId, sql, params) { const r = await tAll(centerId, sql, params); return r.length ? Object.values(r[0])[0] : null; },
    async insert(centerId, table, row) { const keys = Object.keys(row); const BT = String.fromCharCode(96);
      const sql = `INSERT INTO ${BT}${table}${BT} (${keys.map((k) => BT + k + BT).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`;
      return tRun(centerId, sql, keys.map((k) => row[k])); },
    async update(centerId, table, patch, where, wp) { const keys = Object.keys(patch); const BT = String.fromCharCode(96);
      const sql = `UPDATE ${BT}${table}${BT} SET ${keys.map((k) => BT + k + BT + ' = ?').join(', ')} WHERE ${where}`;
      return tRun(centerId, sql, keys.map((k) => patch[k]).concat(wp || [])); },
    async remove(centerId, table, where, wp) { const BT = String.fromCharCode(96); return tRun(centerId, `DELETE FROM ${BT}${table}${BT} WHERE ${where}`, wp || []); }
  },
  assertScoped, setDriver, TENANT_EXEMPT,
  get pool() { return pool; }
};
