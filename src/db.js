'use strict';
const mysql = require('mysql2/promise');
const { config } = require('./config');

let pool = null;

function getPool() {
  if (!pool) {
    const c = config().db;
    pool = mysql.createPool({
      host: c.host,
      port: c.port,
      user: c.user,
      password: c.password,
      database: c.database,
      waitForConnections: true,
      connectionLimit: 10,
      charset: 'utf8mb4',
      timezone: 'Z',
      dateStrings: false,
    });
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

async function tx(fn) {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

/** اتصال موقت برای ویزارد نصب (بدون pool) */
async function testConnection(opts) {
  const mysqlMod = require('mysql2/promise');
  const conn = await mysqlMod.createConnection({
    host: opts.host, port: Number(opts.port), user: opts.user, password: opts.password,
    database: opts.database, connectTimeout: 8000, charset: 'utf8mb4',
  });
  try {
    const [rows] = await conn.query('SELECT VERSION() AS v');
    return { version: rows[0].v };
  } finally {
    await conn.end();
  }
}

module.exports = { getPool, query, one, tx, closePool, testConnection };
