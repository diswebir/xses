'use strict';

/**
 * ساخت بسته آماده آپلود روی هاست (cPanel)
 * ---------------------------------------------------------
 * شامل: همه فایل‌های اجرا + node_modules (وابستگی‌های production)
 * بدون: tests، tools، docs (جز agent.md لازم نیست)، storage داده‌دار، لاگ‌ها
 * با: پوشه storage خالی + .gitkeep، README نصب سریع
 *
 * اجرا: npm run zip:host
 * خروجی: releases/ravansanj-host-<version>.zip
 */

const fs = require('fs');
const path = require('path');
const { createZip, ensureDir, listFiles, fmtSize, printHeader } = require('./zip-util');

const ROOT = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const OUT = path.join(ROOT, 'releases', `ravansanj-host-${pkg.version}.zip`);

// پوشه‌ها و فایل‌هایی که در بسته هاست نمی‌آیند
const EXCLUDE_DIRS = new Set(['.git', 'releases', 'coverage', '.nyc_output', '.cache']);
// توجه: tools/installer-lib.js در زمان نصب لازم است و باید در بسته هاست بماند
const EXCLUDE_TOP = new Set(['tests', 'docs', 'storage']);
const EXCLUDE_TOOLS = new Set(['demo-server.js', 'build-source-zip.js', 'build-host-zip.js', 'build-all.js']);
const EXCLUDE_FILES = new Set(['.DS_Store', 'Thumbs.db', 'npm-debug.log', '.env', 'package-lock.json']);
const EXCLUDE_EXT = new Set(['.log', '.zip', '.tmp', '.swp']);

function shouldSkip(rel, isProdDep) {
  const parts = rel.split('/');
  const top = parts[0];
  if (EXCLUDE_TOP.has(top) && !(isProdDep && top === 'node_modules')) return true;
  if (top === 'tools' && EXCLUDE_TOOLS.has(parts[1])) return true;
  if (parts.some((p) => EXCLUDE_DIRS.has(p))) return true;

  // داخل node_modules: فقط وابستگی‌های production، بدون فایل‌های توسعه
  if (top === 'node_modules') {
    if (!isProdDep) return true;
    const base = parts[parts.length - 1];
    if (base === 'package-lock.json' || base === 'README.md' || base === 'CHANGELOG.md') return true;
    if (parts.includes('test') || parts.includes('tests') || parts.includes('__tests__')) return true;
    if (parts.includes('example') || parts.includes('examples') || parts.includes('docs')) return true;
    if (base.endsWith('.map') || base.endsWith('.ts') && !base.endsWith('.d.ts')) return true;
  }

  const base = parts[parts.length - 1];
  if (EXCLUDE_FILES.has(base)) return true;
  if (EXCLUDE_EXT.has(path.extname(base))) return true;
  // در بسته هاست فقط README.md لازم است؛ سایر اسناد مارک‌داون حذف می‌شوند
  if (path.extname(base) === '.md' && !(parts.length === 1 && base === 'README.md')) return true;
  return false;
}

/** تعیین وابستگی‌های production (شامل وابستگی‌های غیرمستقیم) */
function prodDependencySet() {
  const set = new Set(Object.keys(pkg.dependencies || {}));
  // پیمایش وابستگی‌های غیرمستقیم موجود در node_modules
  const queue = [...set];
  while (queue.length) {
    const name = queue.pop();
    try {
      const p = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', name, 'package.json'), 'utf8'));
      for (const dep of Object.keys(p.dependencies || {})) {
        if (!set.has(dep)) {
          set.add(dep);
          queue.push(dep);
        }
      }
    } catch {
      /* بسته نصب نشده — نادیده بگیر */
    }
  }
  return set;
}

async function main() {
  printHeader('ساخت بسته هاست (آماده آپلود)');
  ensureDir(path.dirname(OUT));

  if (!fs.existsSync(path.join(ROOT, 'node_modules'))) {
    throw new Error('node_modules پیدا نشد. ابتدا `npm install --omit=dev` را اجرا کنید.');
  }

  const prod = prodDependencySet();
  console.log(`   وابستگی‌های production: ${prod.size} بسته`);

  const all = listFiles(ROOT);
  const files = all.filter((rel) => {
    const top = rel.split('/')[0];
    const isProdDep = top === 'node_modules' && prod.has(rel.split('/')[1]);
    return !shouldSkip(rel, isProdDep);
  });

  const extra = [
    { name: 'storage/.gitkeep', content: '' },
    { name: 'storage/logs/.gitkeep', content: '' },
    { name: 'storage/uploads/.gitkeep', content: '' },
    { name: 'INSTALL.txt', content: buildInstallTxt() },
  ];

  const stat = await createZip(OUT, ROOT, files, extra);
  console.log(`\n✅ ${path.relative(ROOT, stat.file)}`);
  console.log(`   ${stat.entries} فایل · ${fmtSize(stat.bytes)}`);

  const hasNodeModules = files.some((f) => f.startsWith('node_modules/'));
  console.log(`   node_modules: ${hasNodeModules ? '✓ (آماده اجرا بدون npm)' : '✗ (باید Run NPM Install بزنید)'}`);
  for (const key of ['server.js', 'package.json', 'database/schema.sql', 'views/layout.ejs', 'README.md']) {
    console.log(`   ${files.includes(key) ? '✓' : '✗'} ${key}`);
  }
  console.log('\nاین فایل را در cPanel آپلود و در پوشه‌ای خارج از public_html استخراج کنید.');
}

function buildInstallTxt() {
  return `روان‌سنج — راهنمای نصب سریع
=================================

۱) در cPanel این آرشیو را در پوشه‌ای به نام ravansanj (خارج از public_html) استخراج کنید.

۲) cPanel → Setup Node.js App → Create Application
   - Application root: ravansanj
   - Startup file: server.js
   - Node.js: 18 یا 20

۳) اگر پوشه node_modules در آرشیو موجود است، نیازی به Run NPM Install نیست.
   در غیر این صورت دکمه Run NPM Install را بزنید.

۴) cPanel → MySQL Databases:
   یک دیتابیس و یک کاربر بسازید و کاربر را با ALL PRIVILEGES به دیتابیس متصل کنید.
   نام کامل (با پیشوند cPanel) را یادداشت کنید.

۵) مرورگر را باز کنید: https://your-domain.com/install
   ویزارد خودکار باز می‌شود. اطلاعات MySQL را وارد کنید، تست اتصال بزنید،
   حساب مدیر را بسازید و نصب را کامل کنید.

۶) با حساب مدیر وارد شوید و اولین مرکز را بسازید.

جزئیات کامل: docs/install-guide.md در بسته سورس، یا README.md

پشتیبانی: اگر صفحه سفید دیدید، storage/logs/error.log را بررسی کنید.
`;
}

main().catch((e) => {
  console.error('❌ ساخت بسته هاست ناموفق بود:', e.message);
  process.exit(1);
});
