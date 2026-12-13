'use strict';

/**
 * آداپتور تست: MariaDB واقعی کامپایل‌شده به WebAssembly (lite4mariadb)
 * ---------------------------------------------------------------------
 * این فایل فقط برای تست/CI است و در بسته نصب روی هاست استفاده نمی‌شود.
 * هدف: اجرای واقعی اسکیمای MySQL و کوئری‌های برنامه بدون نیاز به سرور MySQL.
 */

/* eslint-disable no-console */

async function makeTestDb({ loadDataDir } = {}) {
  let Lite4MariaDB;
  try {
    ({ Lite4MariaDB } = await import('lite4mariadb'));
  } catch (e) {
    throw new Error('lite4mariadb برای تست نصب نیست. npm install lite4mariadb --no-save را اجرا کنید.');
  }
  const db = await Lite4MariaDB.create(loadDataDir ? { loadDataDir } : {});
  const adapter = {
    kind: 'lite4mariadb',
    _db: db,
    async all(sql, params) {
      return db.query(sql, params || []);
    },
    async get(sql, params) {
      const rows = db.query(sql, params || []);
      return rows && rows.length ? rows[0] : null;
    },
    async run(sql, params) {
      const r = db.exec(sql, params || []);
      const lid = db.query('SELECT LAST_INSERT_ID() AS id');
      return { affectedRows: r.affected ?? 0, insertId: Number(lid[0].id) || 0, changedRows: r.affected ?? 0 };
    },
    async scalar(sql, params) {
      const rows = db.query(sql, params || []);
      if (!rows || !rows.length) return null;
      const k = Object.keys(rows[0])[0];
      return rows[0][k];
    },
    async exec(sql) {
      // اجرای چند دستور (بدون split؛ MariaDB WASM پشتیبانی می‌کند)
      return db.execMulti ? db.execMulti(sql) : db.exec(sql);
    },
    async tx(fn) {
      db.exec('START TRANSACTION');
      try {
        db.exec('SET autocommit = 0');
        const out = await fn(adapter);
        db.exec('COMMIT');
        return out;
      } catch (e) {
        try {
          db.exec('ROLLBACK');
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
      try {
        await db.close();
      } catch (e) {
        /* ignore */
      }
    },
  };
  return adapter;
}

module.exports = { makeTestDb };
