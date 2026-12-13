'use strict';
/**
 * scripts/reset-demo.js — پاک‌سازی داده‌های اجرایی و بازگرداندن سامانه به حالت «نمونه».
 *   • جداول عملیاتی (جلسات، مراجعان، رویدادها، گزارش‌ها، ردپای افشا، لاگ) پاک می‌شود
 *   • بانک، فرم‌ها، بسته‌ها و حساب‌های کاربری حفظ می‌شوند
 *   • سپس seed مجدد می‌شود (مرکز نمونه + ۳ مراجع نمونه)
 * در درایر MySQL فقط با تایید صریح اجرا می‌شود:  node scripts/reset-demo.js --yes
 * اجرا: npm run reset-demo
 */
const readline = require('readline');
const cfg = require('../server/config');
const db = require('../server/db');
const seed = require('../server/db/seed');

const argHas = (n) => process.argv.indexOf('--' + n) >= 0;

async function confirm(question) {
  if (argHas('yes')) return true;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const a = await new Promise((res) => rl.question(question, res));
  rl.close();
  return /^y(es)?$/i.test(String(a).trim());
}

(async () => {
  const c = cfg.get();
  const driver = db.driver();
  console.log('[reset-demo] درایر: ' + driver + ' | پیشوند: ' + (c.mysql && c.mysql.prefix));
  console.log('[reset-demo] با حذف داده مراجعان و جلسات موافقید؟ (banke/users نمی‌رود)');
  if (!(await confirm('[reset-demo] تایید نهایی — «yes» تایپ کنید: '))) { console.log('[reset-demo] بی‌خیال. چیزی پاک نشد.'); process.exit(0); }

  const tenant = ['sessions', 'clients', 'proctor_events', 'reports', 'audit_log', 'item_usage'];
  const global = ['login_attempts'];
  let removed = 0;
  if (driver === 'mysql') {
    const p = (c.mysql && c.mysql.prefix) || 'razi_';
    for (const t of tenant.concat(global)) {
      try { const r = await db.raw('DELETE FROM `' + p + t + '`'); removed += (r && r.affectedRows) || 0; console.log('  · ' + t + ' پاک شد'); }
      catch (e) { console.log('  · ' + t + ' → ' + e.message); }
    }
    // شمارنده مصرف سهمیه مرکز نمونه
    await db.raw('UPDATE `' + p + 'centers` SET credits_used = 0').catch(() => {});
    await db.raw('ALTER TABLE `' + p + 'clients` AUTO_INCREMENT = 1').catch(() => {});
    await db.raw('ALTER TABLE `' + p + 'sessions` AUTO_INCREMENT = 1').catch(() => {});
  } else {
    const st = db.store();
    for (const t of tenant.concat(global)) {
      const rows = st.t(t).rows;
      const n = rows.length;
      rows.length = 0; st.t(t).seq = 0; st._write(t);
      removed += n;
      console.log('  · ' + t + ' → ' + n + ' رکورد');
    }
    const centers = await db.centers.find({ where: {} });
    for (const ctr of centers) await db.centers.update({ id: ctr.id }, { credits_used: 0 });
  }
  console.log('[reset-demo] رکورد پاک‌شده: ' + removed);
  const out = await seed.run({ log: (m) => console.log('  · ' + m), admin: {} });
  console.log('[reset-demo] seed مجدد: ' + JSON.stringify(out.items) + ' آیتم | مرکز نمونه: ' + (out.center.created ? 'ساخته شد' : 'حفظ شد'));
  console.log('[reset-demo] ✅ داده نمونه آماده است.');
  process.exit(0);
})().catch((e) => { console.error('[reset-demo] خطا: ' + e.stack); process.exit(1); });
