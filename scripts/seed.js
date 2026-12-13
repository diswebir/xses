'use strict';
/**
 * scripts/seed.js — بارگذاری داده پایه: آزمون، بانک ۲۶۷ آیتمی، فرم‌ها، بسته‌ها، سوپرادمین، مرکز نمونه.
 * idempotent — اجرای مجدد داده‌ها را دوتایی نمی‌سازد.
 * اجرا:
 *   npm run seed
 *   RAZI_ADMIN_USER=root RAZI_ADMIN_PASS='...' npm run seed
 *   node scripts/seed.js --staff-pass=MyStaffPass123
 */
const seed = require('../server/db/seed');
const cfg = require('../server/config');

const arg = (n) => { const m = process.argv.find((x) => x.startsWith('--' + n + '=')); return m ? m.split('=').slice(1).join('=') : null; };

(async () => {
  const c = cfg.get();
  console.log('[seed] درایر: ' + c.driver + ' | داده: ' + c.dataDir);
  if (!cfg.isWritable()) { console.error('[seed] ❌ پوشه داده نوشتنی نیست: ' + c.dataDir); process.exit(2); }
  const out = await seed.run({
    log: (m) => console.log('  · ' + m),
    admin: {
      username: arg('admin-user') || process.env.RAZI_ADMIN_USER || 'admin',
      password: arg('admin-pass') || process.env.RAZI_ADMIN_PASS || '',
      staff_password: arg('staff-pass') || process.env.RAZI_STAFF_PASS || '',
    },
  });
  console.log('[seed] مراحل: ' + JSON.stringify(out.steps));
  console.log('[seed] آیتم‌ها: ' + JSON.stringify(out.items) + ' | فرم‌ها: ' + out.forms + ' | بسته‌ها: ' + out.packages);
  console.log('[seed] سوپرادمین: ' + (out.admin.created ? 'ساخته شد' : 'از قبل موجود') + ' (' + out.admin.username + ')');
  console.log('[seed] مرکز نمونه: ' + (out.center.created ? 'ساخته شد' : 'از قبل موجود') + ' (کد DEMO)');
  if (out.staff.created) console.log('[seed] حساب مرکز نمونه: ' + out.staff.username + ' / ' + out.staff.password + '  ← در اولین ورود تغییر داده شود');
  console.log('[seed] ✅ داده پایه آماده است. ورود سوپرادمین: /super');
  process.exit(0);
})().catch((e) => { console.error('[seed] خطا: ' + e.message + '\n' + e.stack); process.exit(1); });
