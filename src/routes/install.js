/**
 * XSES - Installation Wizard
 * Web-based installer for cPanel shared hosting (no SSH required).
 *
 * Steps:
 *   1. Environment check (Node, write permissions)
 *   2. MySQL connection details (host, port, database, user, password)
 *   3. Schema import (all tables)
 *   4. Super admin account creation
 *   5. Write .env file + mark installed in settings table
 */

const fs = require('fs');
const path = require('path');
const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
const { query } = require('../../config/db');

const router = express.Router();

const SCHEMA_PATH = path.join(__dirname, '..', '..', 'seeds', 'schema.sql');

function readSchema() {
  return fs.readFileSync(SCHEMA_PATH, 'utf8');
}

/**
 * Split SQL file into individual statements (naive but sufficient for our schema).
 */
function splitSql(sql) {
  return sql
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.startsWith('--') && !s.startsWith('/*'));
}

router.get('/', async (req, res) => {
  let installed = false;
  try {
    const row = await query(
      "SELECT `value` FROM `settings` WHERE `key` = 'installed' LIMIT 1"
    ).catch(() => null);
    installed = !!(row && row.value === '1');
  } catch (e) {
    installed = false;
  }
  if (installed) {
    return res.redirect('/');
  }
  res.render('install', { step: 1, error: null, env: process.env });
});

/**
 * Step 2: test MySQL connection with provided credentials.
 */
router.post('/check-db', async (req, res) => {
  const { host, port, user, password, database } = req.body || {};
  if (!host || !user || !database) {
    return res.json({ ok: false, error: 'همه فیلدهای ضروری را پر کنید' });
  }
  let conn;
  try {
    conn = await mysql.createConnection({
      host,
      port: port || 3306,
      user,
      password,
      database,
      connectTimeout: 15000
    });
    await conn.ping();
    conn.end();
    return res.json({ ok: true });
  } catch (e) {
    if (conn) conn.end().catch(() => {});
    return res.json({ ok: false, error: e.message });
  }
});

/**
 * Step 3 + 4: import schema, create super admin, write .env, mark installed.
 */
router.post('/setup', async (req, res) => {
  const {
    host, port, user, password, database,
    siteName, adminUsername, adminEmail, adminPassword, seedDemo
  } = req.body || {};

  if (!host || !user || !database || !adminUsername || !adminPassword) {
    return res.json({ ok: false, error: 'لطفا همه فیلدهای اجباری را پر کنید.' });
  }

  let conn;
  try {
    conn = await mysql.createConnection({
      host,
      port: port || 3306,
      user,
      password,
      database,
      connectTimeout: 15000,
      multipleStatements: true
    });

    // 1. Import schema
    const schema = readSchema();
    const statements = splitSql(schema);
    for (const stmt of statements) {
      await conn.query(stmt);
    }

    // 2. Hash password and create super admin
    const passwordHash = await bcrypt.hash(adminPassword, 10);
    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    await conn.query(
      `INSERT INTO users (username, email, password_hash, role, center_id, is_active, created_at)
       VALUES (?, ?, ?, 'super_admin', NULL, 1, ?)`,
      [adminUsername, adminEmail || `${adminUsername}@xses.local`, passwordHash, now]
    );

    // 3. Default package + a demo center (optional)
    const pkgNow = now;
    const pkgExp = new Date();
    pkgExp.setFullYear(pkgExp.getFullYear() + 1);
    const pkgExpStr = pkgExp.toISOString().slice(0, 19).replace('T', ' ');
    await conn.query(
      `INSERT INTO packages (name, description, price, referral_quota, test_access, duration_months, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
      [
        'پانل پیش‌فرض مرکز',
        'پسته پایه‌ای برای Centers',
        0,
        100,
        JSON.stringify(['neo']),
        12,
        pkgNow
      ]
    );
    if (seedDemo === '1') {
      await conn.query(
        `INSERT INTO centers (name, code, contact_name, email, phone, package_id, subscription_start, subscription_end, status, created_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?, 'active', ?)`,
        [
          'نمونه مرکز روانشناسی',
          'demo-center',
          'مدیر نمایشی',
          'demo@xses.local',
          '09120000000',
          pkgNow,
          pkgExpStr,
          now
        ]
      );
    }

    // 4. Installed flag
    await conn.query(
      `INSERT INTO settings (\`key\`, \`value\`, updated_at) VALUES ('installed', '1', ?) ON DUPLICATE KEY UPDATE \`value\`='1', updated_at=?`,
      [now, now]
    );

    conn.end();

    // 5. Write .env file
    const envContent = generateEnvContent({
      host, port: port || 3306, user, password, database,
      siteName: siteName || 'XSES پلتفرم آزمون روانشناسی'
    });
    const envPath = path.join(__dirname, '..', '..', '.env');
    fs.writeFileSync(envPath, envContent, 'utf8');

    // Clear require cache so new .env is picked up
    delete require.cache[require.resolve('dotenv')];
    require('dotenv').config({ path: envPath, override: true });

    return res.json({ ok: true, redirect: '/' });
  } catch (e) {
    if (conn) conn.end().catch(() => {});
    return res.json({ ok: false, error: e.message });
  }
});

/**
 * Status endpoint (used by frontend to check if already installed).
 */
router.get('/status', async (req, res) => {
  let installed = false;
  try {
    const row = await query(
      "SELECT `value` FROM `settings` WHERE `key` = 'installed' LIMIT 1"
    ).catch(() => null);
    installed = !!(row && row.value === '1');
  } catch (e) {
    installed = false;
  }
  res.json({ installed });
});

function generateEnvContent({ host, port, user, password, database, siteName }) {
  return `# =============================================================================
# XSES - Environment configuration (generated by installer)
# =============================================================================
PORT=3000
NODE_ENV=production
APP_URL=http://your-domain.com
COOKIE_SECRET=xses-cookie-secret-${Math.random().toString(36).slice(2)}

JWT_SECRET=xses-jwt-access-${Math.random().toString(36).slice(2)}
JWT_REFRESH_SECRET=xses-jwt-refresh-${Math.random().toString(36).slice(2)}
JWT_ACCESS_TTL=15m
JWT_REFRESH_TTL=7d

DB_HOST=${host}
DB_PORT=${port}
DB_USER=${user}
DB_PASSWORD=${password}
DB_NAME=${database}
DB_CONNECTION_LIMIT=5

TEST_DEFAULT_MIN_ITEMS=8
TEST_DEFAULT_MAX_ITEMS=20
TEST_CONFIDENCE_THRESHOLD=0.5
TEST_TIME_LIMIT_MINUTES=45

INSTALL_TOKEN=
`;
}

module.exports = router;
