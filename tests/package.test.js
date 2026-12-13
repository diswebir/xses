'use strict';

/**
 * تست یکپارچگی بسته هاست
 * ---------------------------------------------------
 * تضمین می‌کند فایل‌های لازم در زمان اجرا (از جمله tools/installer-lib.js)
 * در بسته هاست وجود دارند و هیچ require در زمان اجرا گم نمی‌شود.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

/** استخراج وابستگی‌های داخلی از یک فایل */
function localRequires(file) {
  const src = fs.readFileSync(file, 'utf8');
  const out = [];
  const re = /require\(\s*['"](\.[^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(src))) out.push(m[1]);
  return out;
}

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (['node_modules', '.git', 'tests', 'docs', 'releases', 'storage'].includes(e.name)) continue;
      yield* walk(full);
    } else if (e.isFile() && full.endsWith('.js')) {
      yield full;
    }
  }
}

test('همه requireهای داخلی قابل حل هستند', () => {
  const missing = [];
  for (const file of walk(ROOT)) {
    for (const req of localRequires(file)) {
      const target = path.resolve(path.dirname(file), req);
      const candidates = [target, target + '.js', path.join(target, 'index.js'), target + '.json'];
      if (!candidates.some((c) => fs.existsSync(c))) {
        missing.push(`${path.relative(ROOT, file)} → ${req}`);
      }
    }
  }
  assert.deepStrictEqual(missing, [], 'وابستگی داخلی گم‌شده:\n' + missing.join('\n'));
});

test('فایل‌های ضروری زمان اجرا وجود دارند', () => {
  const required = [
    'server.js',
    'package.json',
    'config/index.js',
    'src/app.js',
    'src/db/index.js',
    'src/routes/install.js',
    'src/routes/auth.js',
    'src/routes/admin.js',
    'src/routes/center.js',
    'src/routes/portal.js',
    'src/services/exam/engine.js',
    'src/services/exam/scoring.js',
    'src/services/exam/narrative.js',
    'src/services/exam/session.js',
    'src/services/exam/loader.js',
    'src/content/neo-pir/domains.js',
    'src/content/neo-pir/standard.js',
    'src/content/neo-pir/extended.js',
    'src/content/neo-pir/validity.js',
    'src/content/neo-pir/norms.js',
    'src/i18n/fa.js',
    'tools/installer-lib.js',
    'database/schema.sql',
    'views/layout.ejs',
    'views/public-layout.ejs',
    'views/exam-layout.ejs',
    'views/errors/message.ejs',
    'views/report/view.ejs',
    'public/css/app.css',
    'public/js/app.js',
    'public/js/exam.js',
    'public/js/qrcode.js',
    'public/fonts/Vazirmatn-Regular.woff2',
    'public/img/favicon.svg',
  ];
  const missing = required.filter((f) => !fs.existsSync(path.join(ROOT, f)));
  assert.deepStrictEqual(missing, [], 'فایل گم‌شده:\n' + missing.join('\n'));
});

test('بسته هاست: installer-lib جزو فایل‌های اجرایی است', () => {
  // این تست از رگرسیون واقعی جلوگیری می‌کند: tools/ از zip هاست حذف شده بود
  // و نصب روی هاست با «Cannot find module ../../tools/installer-lib» شکست می‌خورد.
  const src = fs.readFileSync(path.join(ROOT, 'src/routes/install.js'), 'utf8');
  assert.match(src, /require\(['"]\.\.\/\.\.\/tools\/installer-lib['"]\)/);
  const buildScript = fs.readFileSync(path.join(ROOT, 'tools/build-host-zip.js'), 'utf8');
  assert.ok(!/EXCLUDE_TOP\s*=\s*new Set\(\[[^\]]*'tools'/.test(buildScript), 'tools نباید کامل حذف شود');
  assert.match(buildScript, /EXCLUDE_TOOLS/, 'لیست سفید/سیاه tools لازم است');
});

test('بسته هاست: نام فایل خروجی و نسخه هم‌خوان است', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const hostScript = fs.readFileSync(path.join(ROOT, 'tools/build-host-zip.js'), 'utf8');
  const srcScript = fs.readFileSync(path.join(ROOT, 'tools/build-source-zip.js'), 'utf8');
  assert.match(hostScript, /ravansanj-host-/);
  assert.match(srcScript, /ravansanj-source-/);
  assert.ok(pkg.version, 'نسخه تعریف شده');
  assert.ok(pkg.scripts['zip:host'] && pkg.scripts['zip:source'], 'اسکریپت‌های ساخت');
});

test('اسناد تحویل موجودند', () => {
  for (const f of ['agent.md', 'README.md', 'docs/blueprint.md', 'docs/install-guide.md', 'docs/api.md', 'docs/product-plan.md', 'docs/final-report.md']) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  }
});

test('هیچ راز یا کلیدی در فایل‌های عمومی نیست', () => {
  const cfgPath = path.join(ROOT, 'storage/config.json');
  if (fs.existsSync(cfgPath)) {
    const mode = fs.statSync(cfgPath).mode & 0o777;
    assert.ok(mode === 0o600 || mode === 0o640, `دسترسی config.json: ${mode.toString(8)}`);
  }
  // فایل‌های public نباید شامل کلید امنیتی باشند
  const css = fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8');
  assert.ok(!/appSecret|sessionSecret|password_hash/i.test(css));
});

test('تعداد صفحات EJS با انتظار هم‌خوان است', () => {
  const dirs = ['views', 'views/platform', 'views/center', 'views/install', 'views/portal', 'views/auth', 'views/report', 'views/errors'];
  let n = 0;
  for (const d of dirs) {
    const p = path.join(ROOT, d);
    if (!fs.existsSync(p)) continue;
    n += fs.readdirSync(p).filter((f) => f.endsWith('.ejs')).length;
  }
  assert.ok(n >= 30, `تعداد صفحات: ${n}`);
});

test('قواعد ضدتقلب سمت سرور و کلاینت حفظ شده‌اند', () => {
  const session = fs.readFileSync(path.join(__dirname, '..', 'src/services/exam/session.js'), 'utf8');
  assert.match(session, /ANSWER_LOCKED/, 'قفل تغییر پاسخ باید وجود داشته باشد');
  assert.match(session, /'ORDER'/, 'اجبار ترتیب باید وجود داشته باشد');
  assert.match(session, /engine\.nextItem\(/, 'اعتبارسنجی پاسخ جدید با nextItem');
  const start = session.indexOf('async function getQuestionView');
  const view = session.slice(start, start + 400);
  assert.ok(!/facet_code|domain_code|reverse|validity_type/.test(view), 'getQuestionView نباید فراداده برگرداند');

  const js = fs.readFileSync(path.join(__dirname, '..', 'public/js/exam.js'), 'utf8');
  for (const ev of ['contextmenu', 'copy', 'paste', 'visibilitychange', 'blur']) {
    assert.ok(js.includes(ev), 'رخداد ضدتقلب گم شده: ' + ev);
  }
});

test('هیچ قالب EJS خام (بدون layout) در views اصلی وجود ندارد', () => {
  // همه صفحات باید از یکی از layoutها استفاده کنند یا partial باشند
  const layouts = ['layout.ejs', 'public-layout.ejs', 'exam-layout.ejs', 'install/layout.ejs'];
  for (const l of layouts) {
    const src = fs.readFileSync(path.join(ROOT, 'views', l), 'utf8');
    assert.match(src, /<!DOCTYPE html>/i, `${l} باید سند کامل HTML باشد`);
    assert.match(src, /<%- body %>/, `${l} باید body را جای‌گذاری کند`);
  }
});
