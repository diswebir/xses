'use strict';
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { config } = require('./config');

let pool = null;
let poolKey = '';

function getPool() {
  const c = config().db;
  const k = JSON.stringify(c);
  if (!pool || poolKey !== k) {
    if (pool) pool.end().catch(() => {});
    pool = mysql.createPool({
      host: c.host, port: c.port, user: c.user, password: c.password, database: c.name,
      waitForConnections: true, connectionLimit: 8, charset: 'utf8mb4', timezone: 'Z',
      dateStrings: false, namedPlaceholders: false,
    });
    // Keep MySQL NOW() in UTC so it matches the UTC values written from JavaScript.
    pool.on('connection', (conn) => { conn.query("SET time_zone = '+00:00'"); });
    poolKey = k;
  }
  return pool;
}

async function query(sql, params = []) {
  const [rows] = await getPool().query(sql, params);
  return rows;
}

async function one(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

/** Run a callback inside a transaction. */
async function tx(fn) {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const res = await fn({
      query: async (sql, p = []) => (await conn.query(sql, p))[0],
      one: async (sql, p = []) => ((await conn.query(sql, p))[0] || [])[0] || null,
    });
    await conn.commit();
    return res;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

/** Split a .sql file into statements (no semicolons inside string literals in our migrations). */
function splitSql(text) {
  return text
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Apply pending migrations from /migrations in order. Returns list of applied names. */
async function migrate() {
  await query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name VARCHAR(190) PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  const done = new Set((await query('SELECT name FROM schema_migrations')).map((r) => r.name));
  const dir = path.join(__dirname, '..', 'migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const applied = [];
  for (const f of files) {
    if (done.has(f)) continue;
    for (const s of splitSql(fs.readFileSync(path.join(dir, f), 'utf8'))) await query(s);
    await query('INSERT INTO schema_migrations (name) VALUES (?)', [f]);
    applied.push(f);
  }
  return applied;
}

async function close() {
  if (pool) await pool.end().catch(() => {});
  pool = null;
}

module.exports = { getPool, query, one, tx, migrate, splitSql, close };
