'use strict';
/**
 * server/store/index.js — کارخانه درایر داده.
 * دو پیاده‌سازی با API یکسان:
 *   - sql.js  → MySQL (پروداکشن / cPanel)
 *   - file.js → فایل JSON (دمو، ارزیابی، تست)
 * API: find / findOne / count / insert / insertMany / update / remove / tx / raw / init
 */
const cfg = require('../config');

let instance = null;

function create() {
  const c = cfg.get();
  if (c.driver === 'mysql') {
    const Sql = require('./sql');
    return new Sql(c);
  }
  const FileStore = require('./file');
  return new FileStore(c);
}

function store() {
  if (!instance) instance = create();
  return instance;
}

function reset() {
  if (instance && typeof instance.close === 'function') instance.close();
  instance = null;
}

/** جداولی که داده‌ی متعلق به یک مرکز (tenant) دارند — برای ایزولاسیون اجباری */
const TENANT_TABLES = new Set(['clients', 'sessions', 'proctor_events', 'reports', 'audit_log']);

/** الزام scope: در جداول tenant-دار، نبود center_id در شرط = خطا (fail-closed) */
function assertScope(table, where, opts) {
  if (!TENANT_TABLES.has(table)) return;
  if (opts && opts.scopeBypass) return;
  const has = where && Object.prototype.hasOwnProperty.call(where, 'center_id');
  if (!has) {
    const err = new Error('SCOPE_MISSING: جدول ' + table + ' نیازمند فیلتر center_id است');
    err.code = 'E_SCOPE';
    throw err;
  }
}

module.exports = { store, reset, assertScope, TENANT_TABLES };
