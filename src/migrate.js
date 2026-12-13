'use strict';
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const db = require('./db');
const { ROOT } = require('./config');
const { CATALOG } = require('./tests/catalog');

const MIG_DIR = path.join(ROOT, 'migrations');

function splitSql(sql) {
  return sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

async function runMigrations() {
  await db.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(190) PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
  );
  const files = fs.readdirSync(MIG_DIR).filter((f) => f.endsWith('.sql')).sort();
  const applied = [];
  for (const f of files) {
    const done = await db.one('SELECT name FROM schema_migrations WHERE name = ?', [f]);
    if (done) continue;
    const sql = fs.readFileSync(path.join(MIG_DIR, f), 'utf8');
    for (const stmt of splitSql(sql)) await db.query(stmt);
    await db.query('INSERT INTO schema_migrations (name) VALUES (?)', [f]);
    applied.push(f);
  }
  return applied;
}

/** بسته‌های پیش‌فرض MVP و تنظیمات اولیه. */
async function seedDefaults() {
  const count = await db.one('SELECT COUNT(*) AS c FROM packages');
  if (!count || Number(count.c) === 0) {
    const pkgs = [
      { name: 'بسته‌ی پایه', description: 'تا ۵۰ مراجع با آزمون NEO', days: 365, max: 50 },
      { name: 'بسته‌ی حرفه‌ای', description: 'تا ۳۰۰ مراجع با آزمون NEO', days: 365, max: 300 },
      { name: 'بسته‌ی سازمانی', description: 'تا ۲۰۰۰ مراجع با آزمون NEO', days: 365, max: 2000 },
    ];
    for (const p of pkgs) {
      await db.query(
        'INSERT INTO packages (name, description, duration_days, max_clients, tests_json, is_active) VALUES (?, ?, ?, ?, ?, 1)',
        [p.name, p.description, p.days, p.max, JSON.stringify(['neo-300'])]
      );
    }
  }
  const defaults = { site_name: 'سامانه‌ی آزمون‌های روان‌شناسی', consent_version: '1.0', client_link_hours: '48', include_review_items: '0' };
  for (const [k, v] of Object.entries(defaults)) {
    await db.query('INSERT IGNORE INTO settings (k, v) VALUES (?, ?)', [k, v]);
  }
}

async function createSuperAdmin({ name, email, password }) {
  const hash = await bcrypt.hash(password, 12);
  await db.query(
    "INSERT INTO users (center_id, role, name, email, password_hash, is_active) VALUES (NULL, 'super_admin', ?, ?, ?, 1)",
    [name, email.toLowerCase(), hash]
  );
}

module.exports = { runMigrations, seedDefaults, createSuperAdmin, splitSql, CATALOG };
