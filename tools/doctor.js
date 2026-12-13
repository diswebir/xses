#!/usr/bin/env node
'use strict';
/**
 * XSES self-check (doctor).
 *
 *   node tools/doctor.js            full check, coloured Persian report
 *   node tools/doctor.js --quick    skip the database and the engine probe
 *   node tools/doctor.js --json     machine-readable output (for CI / support)
 *   node tools/doctor.js --offline  never touch the network (used by tests)
 *
 * Exit code: 0 = fit for production, 1 = at least one FAIL, 2 = cannot run.
 * The same checks are reachable in the browser at /install/doctor — on shared
 * hosting there is often no shell at all, so the wizard has to say the same
 * thing this script says.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const ARGV = process.argv.slice(2);
const JSON_OUT = ARGV.indexOf('--json') >= 0;
const QUICK = ARGV.indexOf('--quick') >= 0;
const OFFLINE = ARGV.indexOf('--offline') >= 0;

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'app');
const C = { g: '\x1b[32m', r: '\x1b[31m', y: '\x1b[33m', b: '\x1b[36m', d: '\x1b[2m', x: '\x1b[0m' };
if (JSON_OUT || !process.stdout.isTTY) Object.keys(C).forEach((k) => { C[k] = ''; });

const results = [];
function add(section, name, state, detail, hint) {
  results.push({ section, name, state, detail: detail || '', hint: hint || '' });
}
function pass(s, n, d) { add(s, n, 'pass', d); }
function warn(s, n, d, h) { add(s, n, 'warn', d, h); }
function fail(s, n, d, h) { add(s, n, 'fail', d, h); }

function readJson(f) {
  try { return { ok: true, data: JSON.parse(fs.readFileSync(f, 'utf8')) }; }
  catch (e) { return { ok: false, error: e.message }; }
}
function exists(p) { try { return fs.existsSync(p); } catch (e) { return false; } }
function isDirWritable(p) {
  try {
    fs.accessSync(p, fs.constants.W_OK);
    return true;
  } catch (e) { return false; }
}

/* ------------------------------- 1. runtime ------------------------------- */

function checkRuntime() {
  const S = 'محیط اجرا';
  const major = parseInt(process.versions.node.split('.')[0], 10);
  if (major >= 18) pass(S, 'Node.js ' + process.version, 'نسخه پیشنهادی برای shared hosting');
  else if (major >= 14) warn(S, 'Node.js ' + process.version, 'پایین‌تر از ۱۸', 'در cPanel نسخه ۱۸ یا ۲۰ را انتخاب کنید (MultiPHP/Node.js Selector).');
  else fail(S, 'Node.js ' + process.version, 'خیلی قدیمی', 'حداقل Node 14 لازم است؛ 18 توصیه می‌شود.');

  pass(S, 'os', os.type() + ' ' + os.release() + ' / ' + process.arch);
  const mem = Math.round(process.memoryUsage().rss / 1048576);
  if (mem > 400) warn(S, 'حافظه در لحظه', mem + ' MB rss', 'روی هاست اشتراکی سقف حافظه را بررسی کنید.');
  else pass(S, 'حافظه در لحظه', mem + ' MB rss');

  if (!Intl || !Intl.NumberFormat) warn(S, 'Intl', 'در دسترس نیست', 'نگران نباشید: تبدیل ارقام فارسی در src/core/ids.js انجام می‌شود و به ICU وابسته نیست.');
  else {
    try {
      const fa = String(new Intl.NumberFormat('fa-IR').format(1234)).replace(/[\u066b\s,٫٬]/g, '');
      if (fa === '۱۲۳۴') pass(S, 'Intl / ارقام فارسی', fa);
      else pass(S, 'Intl / ارقام فارسی', 'ICU با جداکننده هزارگان — سامانه خودش رقم را تبدیل می‌کند');
    } catch (e) { warn(S, 'Intl', e.message); }
  }
}

/* ------------------------------- 2. files --------------------------------- */

const REQUIRED = [
  'app.js', 'server.js', 'package.json', 'package-lock.json', '.htaccess',
  'src/http/server.js', 'src/http/router.js', 'src/http/security.js', 'src/http/session.js', 'src/http/static.js',
  'src/core/config.js', 'src/core/db.js', 'src/core/crypto.js', 'src/core/ids.js',
  'src/core/migrate.js', 'src/core/validate.js', 'src/core/errors.js', 'src/core/logger.js',
  'src/domain/neo-bank.js', 'src/domain/adaptive.js', 'src/domain/grm.js', 'src/domain/scoring.js',
  'src/domain/validity.js', 'src/domain/integrity.js', 'src/domain/report.js', 'src/domain/neo-meta.js',
  'src/domain/neo-text.js', 'src/domain/narratives.js', 'src/views/install.js',
  'src/modules/install.js', 'src/modules/access.js', 'src/modules/center.js', 'src/modules/respondent.js',
  'src/modules/runtime.js', 'src/modules/reports.js', 'src/modules/centers.js', 'src/modules/admin.js',
  'src/modules/qr.js', 'src/services/tenancy.js', 'src/services/quota.js', 'src/services/jobs.js', 'src/services/gateway.js',
  'src/views/layout.js', 'src/views/pages.js', 'src/views/auth.js', 'src/views/center.js', 'src/views/respondent.js', 'src/views/reportView.js',
  'public/css/app.css', 'public/css/print.css', 'public/js/app.js', 'public/js/respondent.js', 'public/img/favicon.svg',
  'database/migrations/001_core.sql', 'database/migrations/002_assessment.sql', 'database/migrations/003_results.sql',
  'database/seeds/plans.js', 'database/seeds/neo.js',
  'config/app.example.json', 'config/secret.example.json'
];

function checkFiles() {
  const S = 'ساختار فایل‌ها';
  let missing = 0;
  REQUIRED.forEach((rel) => {
    if (!exists(path.join(APP, rel))) { missing++; fail(S, 'فایل غایب: ' + rel, '', 'ZIP را دوباره و کامل آپلود کنید؛ آپلود از File Manager گاهی نیمه‌کاره می‌ماند.'); }
  });
  if (!missing) pass(S, 'ساختار برنامه', REQUIRED.length + ' فایل ضروری موجود است');

  ['src', 'public', 'database', 'config'].forEach((d) => {
    if (!exists(path.join(APP, d))) fail(S, 'پوشه غایب: ' + d, '');
  });

  // accidental leftovers that must NOT ship
  ['app.js.bak', 'index.php', 'wp-config.php'].forEach((junk) => {
    if (exists(path.join(APP, junk))) warn(S, 'فایل مشکوک: ' + junk, 'در ریشه برنامه پیدا شد', 'اگر مربوط به XSES نیست، پاکش کنید.');
  });
}

/* ------------------------------ 3. writability ---------------------------- */

function checkWritable() {
  const S = 'دسترسی پوشه‌ها';
  const dirs = ['config', 'data', 'data/logs', 'data/cache', 'data/exports', 'data/uploads'];
  dirs.forEach((d) => {
    const abs = path.join(APP, d);
    if (!exists(abs)) {
      try { fs.mkdirSync(abs, { recursive: true, mode: 0o750 }); pass(S, d + ' ساخته شد'); }
      catch (e) { fail(S, 'پوشه ' + d + ' ساخته نشد', e.message, 'از File Manager بسازید و chmod 750 بدهید.'); }
      return;
    }
    if (isDirWritable(abs)) pass(S, d, 'قابل نوشتن');
    else fail(S, d + ' فقط‌خواندنی است', '', 'chmod 750 (یا 775 اگر کاربر Apache در گروه نباشد).');
  });
}

/* ------------------------------- 4. config -------------------------------- */

let CONFIG = null;
function checkConfig() {
  const S = 'پیکربندی';
  const appF = path.join(APP, 'config', 'app.json');
  const secF = path.join(APP, 'config', 'secret.json');
  const hasApp = exists(appF);
  const hasSec = exists(secF);

  if (!hasApp || !hasSec) {
    warn(S, 'نصب کامل نشده', 'config/app.json' + (hasApp ? '' : ' و ') + (hasSec ? '' : 'config/secret.json') + ' پیدا نشد',
      'وارد /install شوید و ویزارد را کامل کنید. تا آن لحظه سامانه صفحه نصب را نشان می‌دهد.');
    return false;
  }
  const a = readJson(appF);
  const s = readJson(secF);
  if (!a.ok) return fail(S, 'app.json', 'JSON نامعتبر: ' + a.error, 'دقیقاً یک شیء JSON، بدون کامنت و بدون ویرگول اضافه.'), false;
  if (!s.ok) return fail(S, 'secret.json', 'JSON نامعتبر: ' + s.error), false;

  pass(S, 'app.json + secret.json', 'JSON معتبر');

  try { CONFIG = require(path.join(APP, 'src/core/config')); }
  catch (e) { fail(S, 'بارگذاری config', e.message, 'معمولاً یک ویرگول یا بک‌اسلش اضافه در فایل است.'); return false; }

  const sec = CONFIG.security || {};
  const EXAMPLES = ['CHANGE_ME', 'dev-only', 'please-replace', 'REPLACE'];
  [['appKey', sec.appKey], ['dataKey', sec.dataKey]].forEach(([name, val]) => {
    if (!val) fail(S, 'کلید ' + name + ' خالی است', '', 'یک رشته ۳۲+ کاراکتر تصادفی بگذارید: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64url\'))"');
    else if (EXAMPLES.some((x) => String(val).indexOf(x) >= 0)) fail(S, 'کلید ' + name + ' هنوز نمونه است', String(val).slice(0, 8) + '…', 'کلید نمونه را با مقدار تصادفی عوض کنید — وگرنه همه می‌توانند نشست بسازند.');
    else if (String(val).length < 24) warn(S, 'کلید ' + name + ' کوتاه است', String(val).length + ' کاراکتر', 'حداقل ۳۲ کاراکتر.');
    else pass(S, 'کلید ' + name, String(val).length + ' کاراکتر');
  });

  if (sec.cronToken && /CHANGE|replace|test/i.test(String(sec.cronToken))) fail(S, 'cronToken', 'هنوز مقدار نمونه است', 'یک رشته تصادفی بگذارید و در cron همان را استفاده کنید.');
  else if (sec.cronToken) pass(S, 'cronToken', 'تنظیم شده');
  else warn(S, 'cronToken', 'تنظیم نشده', 'بدون آن cron از بیرون قابل اجرا نیست.');

  const url = String(CONFIG.app.baseUrl || '');
  if (!url) fail(S, 'app.baseUrl', 'خالی', 'نشانی کامل و بدون / انتهایی، مثلاً https://xses.example.ir');
  else if (!/^https:\/\//.test(url)) warn(S, 'app.baseUrl', url, 'https نبود یعنی کوکی‌های Secure و HSTS غیرفعال می‌مانند.');
  else if (/\/$/.test(url)) warn(S, 'app.baseUrl', 'با / تمام می‌شود', 'اسلش انتهایی را بردارید.');
  else pass(S, 'app.baseUrl', url);

  if (CONFIG.app.env === 'production') pass(S, 'app.env', 'production');
  else warn(S, 'app.env', String(CONFIG.app.env), 'در محیط واقعی production بگذارید تا استک خطا در صفحه نیاید.');

  const perms = (secF && fs.statSync(secF).mode.toString(8).slice(-3)) || '';
  if (perms && /[2367]$/.test(perms)) warn(S, 'مجوز secret.json', perms, 'روی 600 یا 640 بگذارید؛ این فایل کلیدهای رمزنگاری دارد.');
  else pass(S, 'مجوز secret.json', perms || 'نامعلوم');

  const cookie = CONFIG.security.cookiePrefix || 'xses';
  pass(S, 'cookiePrefix', cookie);
  return true;
}

/* -------------------------------- 5. db ----------------------------------- */

const EXPECTED_TABLES = [
  'users', 'centers', 'clients', 'assignments', 'sessions', 'respondent_tokens', 'assessment_sessions',
  'answers', 'scores', 'validity_indices', 'session_events', 'session_summary', 'reports', 'client_consents',
  'client_param_history', 'registrations', 'tests', 'test_items', 'test_norms', 'test_bands', 'test_params',
  'test_item_keys', 'report_templates', 'content_blocks', 'plans', 'plan_tests', 'subscriptions',
  'subscription_events', 'invoices', 'usage_counters', 'audit_log', 'install_meta', 'jobs', 'notifications',
  'platform_settings', 'login_attempts', 'api_rate_buckets', 'qr_codes', 'backup_markers', 'sms_providers'
];

async function checkDb() {
  const S = 'پایگاه داده';
  if (!CONFIG) { warn(S, 'رد شد', 'config خوانده نشد'); return; }
  const d = CONFIG.db || {};
  if (!d.host || !d.user || !d.database) return fail(S, 'اطلاعات اتصال ناقص', JSON.stringify({ host: d.host, user: d.user, database: d.database }), 'در wizard مرحله «پایگاه داده» کاملش کنید.');
  pass(S, 'هدف', d.user + '@' + d.host + (d.port ? ':' + d.port : '') + ' / ' + d.database);

  let mysql = null;
  try { mysql = require(path.join(APP, 'node_modules', 'mysql2', 'promise')); }
  catch (e) { return fail(S, 'mysql2 نصب نیست', e.code, 'node_modules داخل ZIP هست؛ اگر نه، در cPanel «Run NPM Install» را بزنید.'); }

  let conn = null;
  try {
    conn = await mysql.createConnection({
      host: d.host, port: d.port || 3306, user: d.user, password: d.password,
      database: d.database, connectTimeout: 8000, charset: 'utf8mb4_unicode_ci'
    });
  } catch (e) {
    const hint = e.code === 'ER_ACCESS_DENIED_ERROR' ? 'نام کاربری/رمز اشتباه است (در cPanel یادتان نرود نام کاربری پیشوند *_ دارد).'
      : e.code === 'ER_BAD_DB_ERROR' ? 'دیتابیس را در MySQL Databases بسازید و کاربر را به آن Attach کنید.'
      : e.code === 'ETIMEDOUT' || e.code === 'ECONNREFUSED' ? 'ممکن است Host را localhost زده‌اید در حالی که دیتابیس روی سرور دیگری است، یا فایروال بند ۳۳۰۶ را بسته.'
      : e.message;
    return fail(S, 'اتصال برقرار نشد', e.code + ' — ' + e.message, hint);
  }

  try {
    const [v] = await conn.query('SELECT VERSION() AS v');
    const [sv] = await conn.query("SHOW VARIABLES LIKE 'sql_mode'");
    const [cs] = await conn.query("SHOW VARIABLES LIKE 'character_set_database'");
    const [tz] = await conn.query("SELECT @@global.time_zone AS g, @@session.time_zone AS s, NOW() AS now");
    const [tabs] = await conn.query('SHOW TABLES');
    pass(S, 'اتصال', v[0].v + ' · ' + (cs[0] && cs[0].Value));
    if (cs[0] && !/utf8mb4/.test(cs[0].Value)) warn(S, 'character_set_database', cs[0].Value, 'روی utf8mb4 تنظیم کنید وگرنه «‌» و ایموجی خراب می‌شود.');
    if (sv[0] && /ONLY_FULL_GROUP_BY/.test(sv[0].Value)) warn(S, 'sql_mode', 'ONLY_FULL_GROUP_BY فعال', 'در همین فایل config/secret.json مقدار db.charset را نگه دارید و کوئری‌ها را GROUP BY کامل می‌کنیم — فقط اطلاع‌رسانی.');
    if (tz[0]) pass(S, 'ساعت MySQL', String(tz[0].now) + ' (session ' + tz[0].s + ')');

    const found = tabs.map((r) => Object.values(r)[0]);
    const missing = EXPECTED_TABLES.filter((t) => found.indexOf(t) < 0);
    if (!missing.length) pass(S, 'جدول‌ها', EXPECTED_TABLES.length + ' جدول مورد انتظار موجود است');
    else if (missing.length > EXPECTED_TABLES.length - 4) fail(S, 'مهاجرت اجرا نشده', found.length + ' جدول پیدا شد', '/install را اجرا کنید تا migrations ساخته شود.');
    else warn(S, 'جدول‌های غایب', missing.join(', '), 'migrations را دوباره از /install/status.json اجرا کنید.');

    if (found.indexOf('install_meta') >= 0) {
      const [led] = await conn.query('SELECT name, kind, applied_at FROM install_meta ORDER BY id');
      pass(S, 'دفترچه نصب', led.length ? led.map((r) => r.name).slice(0, 8).join(' · ') : 'خالی (هنوز seed اجرا نشده)');
      const [mig] = await conn.query("SELECT name FROM install_meta WHERE kind = 'migration'");
      if (mig.length < 3) warn(S, 'migrations ثبت‌شده', mig.length + ' از ۳', 'اگر فایل‌های SQL جدیدترند، «اجرای مهاجرت باقی‌مانده» را بزنید.');
    }

    if (found.indexOf('users') >= 0) {
      const [u] = await conn.query("SELECT role, COUNT(*) AS c FROM users GROUP BY role");
      const roles = {};
      u.forEach((r) => { roles[r.role] = Number(r.c); });
      if (!roles.platform_owner) fail(S, 'حساب ابریک', 'هیچ platform_owner نیست', 'در /install مرحله «مدیر سامانه» را کامل کنید.');
      else pass(S, 'حساب‌های مدیر', Object.keys(roles).map((k) => k + ':' + roles[k]).join(' '));
    }

    if (found.indexOf('tests') >= 0) {
      const [t] = await conn.query('SELECT code, version, status FROM tests');
      pass(S, 'آزمون‌های فعال', t.length ? t.map((r) => r.code + ' ' + r.version).join(', ') : 'هیچ — database/seeds/neo.js را اجرا کنید');
    }
    if (found.indexOf('test_items') >= 0) {
      const [n] = await conn.query('SELECT COUNT(*) AS c FROM test_items');
      const c = Number(n[0].c);
      if (c >= 240) pass(S, 'بانک آیتم', c + ' پرسش');
      else fail(S, 'بانک آیتم', c + ' پرسش', 'کمتر از ۲۴۰ است؛ seed نئو کامل اجرا نشده.');
    }
  } finally {
    try { await conn.end(); } catch (e) { /* ignore */ }
  }
}

/* --------------------------- 6. crypto + engine ---------------------------- */

function checkEngine() {
  const S = 'موتور و رمزنگاری';
  try {
    const cr = require(path.join(APP, 'src/core/crypto'));
    const key = CONFIG && CONFIG.security.appKey ? CONFIG.security.appKey : 'a-fallback-key-for-selftest-32!';
    const ct = cr.encrypt('سلام ۱۲۳', key, 'selftest');
    const pt = cr.decrypt(ct, key, 'selftest');
    if (pt !== 'سلام ۱۲۳') fail(S, 'roundtrip رمزنگاری', 'متن برگشتی فرق دارد', 'کلید یا appKey عوض شده — داده‌های رمزنگاری‌شده قبلی غیرقابل‌بازگشت می‌شوند.');
    else pass(S, 'roundtrip AES-GCM', ct.length + ' بایت');
    const h = cr.hashPassword('Passw0rd!23');
    if (!cr.verifyPassword('Passw0rd!23', h) || cr.verifyPassword('wrong', h)) fail(S, 'هش رمز عبور', 'نامعتبر');
    else pass(S, 'هش رمز عبور', String(h).slice(0, 10) + '…');
  } catch (e) { fail(S, 'crypto', e.message); }

  try {
    const ids = require(path.join(APP, 'src/core/ids'));
    const j = ids.toJalali(new Date(Date.UTC(2026, 2, 21)));
    if (!(j.jy === 1405 && j.jm === 1 && j.jd === 1)) warn(S, 'تاریخ جلالی', JSON.stringify(j) + ' (انتظار 1405-01-01)', 'برای نوروز ۱۴۰۵ باید ۱۴۰۵-۰۱-۰۱ برگردد.');
    else pass(S, 'تاریخ جلالی', '1405-01-01 = 2026-03-21 · ' + ids.faDate(new Date(Date.UTC(2026, 2, 21))));
    if (ids.toFaDigits('2026') !== '۲۰۲۶') warn(S, 'تبدیل رقم', ids.toFaDigits('2026'));
    else pass(S, 'تبدیل رقم', '2026 → ' + ids.toFaDigits('2026'));
  } catch (e) { fail(S, 'ids / جلالی', e.message); }

  try {
    const bank = require(path.join(APP, 'src/domain/neo-bank'));
    require(path.join(APP, 'src/domain/adaptive'));
    require(path.join(APP, 'src/domain/scoring'));
    require(path.join(APP, 'src/domain/report'));
    require(path.join(APP, 'src/domain/validity'));
    const list = bank.items || bank.all || [];
    const n = typeof list === 'function' ? list().length : (Array.isArray(list) ? list.length : (list.items || []).length);
    if (n && n < 240) warn(S, 'بانک آیتم (کد)', n + ' آیتم', 'انتظار ۲۴۰ پرسش نئو.');
    else pass(S, 'بانک آیتم (کد)', (n || 'پویا') + ' — ماژول‌های دامنه بدون خطا بارگذاری شدند');
  } catch (e) { fail(S, 'موتور تطبیقی', e.message); }
}

/* -------------------------------- report ---------------------------------- */

function printReport() {
  const counts = { pass: 0, warn: 0, fail: 0 };
  results.forEach((r) => { counts[r.state]++; });

  if (JSON_OUT) {
    console.log(JSON.stringify({ ok: counts.fail === 0, counts, results }, null, 2));
    return counts.fail ? 1 : 0;
  }

  const sections = [];
  results.forEach((r) => { if (sections.indexOf(r.section) < 0) sections.push(r.section); });
  const icon = { pass: C.g + '✓' + C.x, warn: C.y + '!' + C.x, fail: C.r + '✗' + C.x };
  console.log('\n' + C.b + 'XSES doctor' + C.x + '  —  ' + new Date().toISOString());
  sections.forEach((s) => {
    console.log('\n' + C.b + s + C.x);
    results.filter((r) => r.section === s).forEach((r) => {
      console.log('  ' + icon[r.state] + ' ' + r.name + (r.detail ? '  ' + C.d + String(r.detail).slice(0, 120) + C.x : ''));
      if (r.hint) console.log('      ' + C.y + '→' + C.x + ' ' + C.d + r.hint + C.x);
    });
  });
  console.log('\n' + (counts.fail ? C.r : C.g) +
    (counts.fail ? 'نتیجه: ' + counts.fail + ' ایراد جدی' : 'نتیجه: آماده کار') + C.x +
    '  ·  ' + counts.pass + ' درست، ' + counts.warn + ' هشدار، ' + counts.fail + ' خطا\n');
  return counts.fail ? 1 : 0;
}

async function main() {
  checkRuntime();
  checkFiles();
  checkWritable();
  const cfgOk = checkConfig();
  if (QUICK) add('پایگاه داده', 'رد شد (--quick)', 'warn', 'با --quick بررسی نشد');
  else if (cfgOk) await checkDb();
  else add('پایگاه داده', 'رد شد', 'warn', 'اول config کامل شود');
  if (!QUICK) checkEngine();
  const code = printReport();
  process.exit(code);
}

main().catch((e) => {
  console.error(C.r + 'doctor نتوانست تمام شود' + C.x, e && e.stack || e);
  process.exit(2);
});
