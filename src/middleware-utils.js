'use strict';
const db = require('./db');

// اجرای تراکنش
async function tx(fn) {
  const conn = await db.getPool().getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

// وضعیت پکیج مرکز: آیا می‌تواند مراجعه جدید ثبت کند؟
function packageStatus(center, pkg) {
  if (!center.package_id || !pkg) return { ok: false, reason: 'این مرکز بسته فعال ندارد. با پشتیبانی تماس بگیرید.' };
  if (center.package_expires_at && new Date(center.package_expires_at) < new Date()) {
    return { ok: false, reason: 'اعتبار بسته این مرکز به پایان رسیده است.' };
  }
  if (center.used_assessments >= pkg.max_assessments) {
    return { ok: false, reason: 'سهمیه آزمون‌های بسته این مرکز تمام شده است.' };
  }
  return { ok: true, remaining: pkg.max_assessments - center.used_assessments };
}

module.exports = { tx, packageStatus };
