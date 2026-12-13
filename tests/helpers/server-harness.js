'use strict';

/**
 * هارنس تست HTTP کامل: MariaDB-WASM + نصب خودکار + اپ Express
 * برای تست‌های end-to-end (بدون MySQL واقعی).
 */

const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = path.join(__dirname, '..', '..');

async function createTestServer(opts = {}) {
  // پاک‌سازی storage تست
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-test-'));
  process.env.RS_TEST_MODE = '1';
  process.env.RS_INSTALLED_OVERRIDE = '1';
  process.env.APP_SECRET = process.env.APP_SECRET || 'test-secret-' + Date.now();
  process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-' + Date.now();

  const { makeTestDb } = require('./maria');
  const db = require(path.join(ROOT, 'src', 'db'));
  const { runMigrations, seedBase, seedExam } = require(path.join(ROOT, 'tools', 'installer-lib'));
  const { hashPassword } = require(path.join(ROOT, 'src', 'lib', 'security'));

  const adapter = await makeTestDb();
  db.setAdapter(adapter);
  await runMigrations(adapter, path.join(ROOT, 'database', 'schema.sql'));
  await seedBase(adapter, { appName: 'روان‌سنج' });
  const examId = await seedExam(adapter);

  // مدیر
  const pw = await hashPassword(opts.adminPassword || 'Admin12345');
  const now = db.nowUtc();
  await adapter.run(
    `INSERT INTO accounts (role,status,name,username,password_hash,created_at,updated_at) VALUES ('superadmin','active','مدیر سیستم','admin',?,?,?)`,
    [pw, now, now]
  );

  // یک مرکز + لایسنس + حساب
  let center = null;
  if (opts.withCenter !== false) {
    const cid = (
      await adapter.run(`INSERT INTO centers (name,slug,status,mobile,city,created_at,updated_at) VALUES (?,?,?,?,?,?,?)`, [
        'مرکز آرامش',
        'aramesh',
        'active',
        '09121112233',
        'تهران',
        now,
        now,
      ])
    ).insertId;
    await adapter.run(
      `INSERT INTO licenses (center_id,code,package_code,package_name,exam_codes,client_limit,clients_used,status,activated_at,expires_at,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [cid, 'RS-TEST-0001', 'starter', 'بسته شروع', JSON.stringify(['NEO-PIR']), 50, 0, 'active', now, '2099-01-01 00:00:00', now, now]
    );
    const cpw = await hashPassword(opts.centerPassword || 'Center12345');
    await adapter.run(
      `INSERT INTO accounts (role,status,name,username,password_hash,center_id,license_code,license_status,invoice_limit,created_at,updated_at)
       VALUES ('center','active','منشی مرکز','center1',?,?,?,?,50,?,?)`,
      [cpw, cid, 'RS-TEST-0001', 'active', now, now]
    );
    center = { id: cid, licenseCode: 'RS-TEST-0001' };
  }

  // ساخت اپ
  const { createApp } = require(path.join(ROOT, 'src', 'app'));
  const app = createApp();
  return { app, adapter, examId, center, db, tmpRoot };
}

module.exports = { createTestServer };
