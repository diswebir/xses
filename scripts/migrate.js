'use strict';
/**
 * scripts/migrate.js — ساخت/به‌روزرسانی ساختار داده.
 * درایر MySQL: اجرای server/db/schema.mysql.sql (idempotent: CREATE TABLE IF NOT EXISTS)
 * درایر فایل : ساخت پوشه data/ و فایل جدول‌ها
 * اجرا: npm run migrate   (یا node scripts/migrate.js)
 */
const path = require('path');
const cfg = require('../server/config');
const db = require('../server/db');
const seed = require('../server/db/seed');

(async () => {
  const c = cfg.get();
  console.log('[migrate] درایر: ' + db.driver() + ' | محیط: ' + c.env + ' | پوشه داده: ' + c.dataDir);
  if (db.driver() === 'mysql') {
    console.log('[migrate] میزبان: ' + (c.mysql && c.mysql.host) + ':' + (c.mysql && c.mysql.port) + '/' + (c.mysql && c.mysql.database) + ' | پیشوند: ' + (c.mysql && c.mysql.prefix));
    const ok = await db.ping().catch(() => false);
    if (!ok) {
      console.error('[migrate] ❌ اتصال به MySQL برقرار نیست. پیش از این، اتصال را در /install کامل کنید یا RAZI_DB_* را تنظیم نمایید.');
      process.exit(2);
    }
    const r = await seed.ensureSchema((m) => console.log('  · ' + m));
    console.log('[migrate] اسکیمای MySQL: ' + r.schema + (r.statements ? ' (' + r.statements + ' دستور)' : ''));
  } else {
    if (!cfg.isWritable()) {
      console.error('[migrate] ❌ پوشه داده نوشتنی نیست: ' + c.dataDir + ' (مجوز ۷۵۵ لازم است)');
      process.exit(2);
    }
    const r = await seed.ensureFileSchema();
    console.log('[migrate] ' + r.schema + ' — جدول‌های فایل در ' + path.join(c.dataDir, 'db'));
  }
  const tables = ['packages', 'tests', 'forms', 'items', 'users', 'centers'];
  const counts = {};
  for (const t of tables) counts[t] = await db[t].count({}).catch(() => -1);
  console.log('[migrate] شمار فعلی: ' + Object.keys(counts).map((k) => k + '=' + counts[k]).join(' '));
  if (counts.items === 0) console.log('[migrate] راهنمایی: برای بارگذاری بانک و داده پایه → npm run seed');
  console.log('[migrate] ✅ انجام شد');
  process.exit(0);
})().catch((e) => { console.error('[migrate] خطا: ' + e.message); process.exit(1); });
