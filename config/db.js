/**
 * Database connection pool (MySQL / MariaDB via mysql2)
 * Pure JavaScript - no native compilation required, safe for cPanel shared hosting.
 */

const mysql = require('mysql2/promise');

let pool = null;

function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT || '3306', 10),
      user: process.env.DB_USER || '',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || '',
      connectionLimit: parseInt(process.env.DB_CONNECTION_LIMIT || '5', 10),
      acquireTimeout: 60000,
      timeout: 60000,
      charset: 'utf8mb4'
    });
    pool.on('error', (err) => {
      console.error('[db] Pool error:', err.message);
    });
  }
  return pool;
}

/**
 * Run a query and return rows only.
 */
async function query(sql, params = []) {
  const [rows] = await getPool().query(sql, params);
  return rows;
}

/**
 * Test the database connection.
 */
async function testConnection() {
  const conn = await getPool().getConnection();
  conn.release();
  return true;
}

/**
 * Close the pool (used by tests).
 */
function closePool() {
  if (pool) {
    return pool.end().then(() => { pool = null; });
  }
  return Promise.resolve();
}

module.exports = { query, testConnection, closePool, getPool };
