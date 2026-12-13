'use strict';
/**
 * scripts/diagnose.js — بررسی سلامت سامانه از خط فرمان (بدون نیاز به ورود به پنل).
 * همان بررسی‌های /super → «عیب‌یابی» را محلی اجرا می‌کند و کد خروج می‌دهد:
 *   0 = همه چیز سالم | 1 = هشدار | 2 = خطای بحرانی
 * اجرا: npm run diagnose
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const cfg = require('../server/config');
const db = require('../server/db');
const DATA = require('../server/data');

const L = { ok: '✅', warn: '⚠️ ', err: '❌' };
let worst = 0;
function push(checks, level, name, value) {
  checks.push({ level, name, value: String(value == null ? '' : value) });
  worst = Math.max(worst, level === 'err' ? 2 : level === 'warn' ? 1 : 0);
}

(async () => {
  const c = cfg.get();
  const checks = [];
  console.log('\n═══ رازی — گزارش عیب‌یابی ═══\n');

  // ۱) فایل‌های ضروری
  const need = ['app.js', 'server/index.js', 'server/db/schema.mysql.sql', 'server/data/norms.json', 'server/data/bank/POOL.json', 'public/index.html'];
  for (const f of need) {
    const exists = fs.existsSync(path.join(cfg.ROOT, f));
    if (f === 'public/index.html') { if (!exists) push(checks, 'warn', 'فایل', f + ' (اختیاری — صفحه فرود landing.html موجود است)'); continue; }
    push(checks, exists ? 'ok' : 'err', 'فایل', f + (exists ? ' موجود' : ' غایب'));
  }
  for (const d of ['N', 'E', 'O', 'A', 'C']) {
    const p = path.join(cfg.ROOT, 'server/data/bank/' + d + '.json');
    push(checks, fs.existsSync(p) ? 'ok' : 'err', 'بانک', d + '.json');
  }

  // ۲) محیط اجرا
  const nodeMajor = Number(String(process.version).replace('v', '').split('.')[0]);
  push(checks, nodeMajor >= 16 ? 'ok' : 'err', 'Node.js', process.version + (nodeMajor >= 16 ? ' (مطلوب ≥16)' : ' — نسخه ۱۶ به بالا لازم است'));
  push(checks, typeof process.env.NODE_ENV === 'string' ? 'ok' : 'warn', 'NODE_ENV', process.env.NODE_ENV || '(تنظیم‌نشده)');
  push(checks, 'ok', 'ساعت سرور', new Date().toISOString() + ' | offset=' + (-new Date().getTimezoneOffset()) + ' دقیقه');
  push(checks, os.totalmem() > 256 * 1048576 ? 'ok' : 'warn', 'حافظه کل', Math.round(os.totalmem() / 1048576) + ' MB | آزاد ' + Math.round(os.freemem() / 1048576) + ' MB');
  push(checks, 'ok', 'پلتفرم', process.platform + '/' + process.arch);

  // ۳) فایل‌سیستم
  const w = cfg.isWritable();
  push(checks, w ? 'ok' : 'err', 'مجوز نوشتن data', c.dataDir + (w ? ' نوشتنی است' : ' — نوشتنی نیست (chmod 755)'));
  push(checks, fs.existsSync(c.configFile) ? 'ok' : 'warn', 'کانفیگ', c.configFile + (fs.existsSync(c.configFile) ? '' : ' — هنوز نصب کامل نشده (/install)'));
  let freeMb = null;
  try { const st = fs.statfsSync ? fs.statfsSync(c.dataDir) : null; if (st) freeMb = Math.round(st.bavail * st.bsize / 1048576); } catch (e) { /* بی‌ضرر */ }
  if (freeMb != null) push(checks, freeMb > 200 ? 'ok' : 'warn', 'فضای دیسک', freeMb + ' MB آزاد');

  // ۴) امنیت
  push(checks, (c.secret || '').length >= 32 ? 'ok' : 'warn', 'کلید امضا (JWT)', 'طول ' + ((c.secret || '').length || 0) + (String(c.secret).indexOf('dev-secret') === 0 ? ' — مقدار پیش‌فرض! در پروداکشن تغییر کند' : ''));
  push(checks, (c.reportSecret || '').length >= 32 ? 'ok' : 'warn', 'کلید گزارش', 'طول ' + ((c.reportSecret || '').length || 0));
  push(checks, c.secureCookies ? 'ok' : 'warn', 'کوکی امن (HTTPS)', c.secureCookies ? 'فعال' : 'غیرفعال — فقط با HTTPS فعال‌شده روی دامنه اصلی استفاده شود');
  push(checks, c.env === 'production' ? 'ok' : 'warn', 'محیط', c.env);

  // ۵) دیتابیس
  let reachable = false;
  try { reachable = await db.ping(); } catch (e) { push(checks, 'err', 'دیتابیس', 'خطا: ' + e.message); }
  push(checks, reachable ? 'ok' : 'err', 'دیتابیس (' + db.driver() + ')', reachable ? 'پاسگو' : 'پاسگو نیست' + (db.driver() === 'mysql' ? ' — host=' + c.mysql.host + ' db=' + c.mysql.database : ''));
  const counts = {};
  if (reachable) {
    for (const t of ['items', 'tests', 'forms', 'packages', 'users', 'centers', 'sessions']) {
      counts[t] = await db[t].count({}).catch(() => -1);
    }
    const D = DATA.defs();
    push(checks, counts.items >= D.items.length ? 'ok' : 'warn', 'آیتم‌های بانک', counts.items + '/' + D.items.length + (counts.items < D.items.length ? ' — npm run seed اجرا شود' : ''));
    push(checks, counts.tests >= 1 ? 'ok' : 'err', 'آزمون', counts.tests);
    push(checks, counts.forms >= 4 ? 'ok' : 'warn', 'فرم‌ها', counts.forms);
    push(checks, counts.packages >= 3 ? 'ok' : 'warn', 'بسته‌ها', counts.packages);
    push(checks, counts.users >= 1 ? 'ok' : 'err', 'کاربران', counts.users);
    push(checks, 'ok', 'جلسات', counts.sessions);
    if (db.driver() === 'mysql') {
      try { const rr = await db.raw('SELECT VERSION() v'); push(checks, 'ok', 'نسخه MySQL', rr[0] && rr[0].v + ' | پیشوند ' + c.mysql.prefix); } catch (e) { push(checks, 'warn', 'نسخه MySQL', e.message); }
    }
  }

  // ۶) وابستگی‌ها
  for (const m of ['express', 'mysql2', 'jsonwebtoken', 'bcryptjs', 'qrcode', 'cookie-parser']) {
    let ok = true;
    try { require.resolve(m); } catch (e) { ok = false; }
    push(checks, ok ? 'ok' : 'err', 'پکیج npm', m + (ok ? '' : ' نصب نیست — npm install --production'));
  }

  for (const lv of ['err', 'warn', 'ok']) {
    for (const x of checks.filter((k) => k.level === lv)) {
      const pad = ' '.repeat(Math.max(1, 20 - [...x.name].length));
      console.log('  ' + L[lv] + ' ' + x.name + pad + ' ' + x.value);
    }
  }
  const errs = checks.filter((x) => x.level === 'err').length, warns = checks.filter((x) => x.level === 'warn').length;
  console.log('\n═══ نتیجه: ' + (errs ? errs + ' خطا' : 'بدون خطا') + (warns ? ' | ' + warns + ' هشدار' : '') + ' ═══\n');
  process.exit(worst);
})().catch((e) => { console.error('[diagnose] خطای غیرمنتظره: ' + e.stack); process.exit(2); });
