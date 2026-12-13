#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────
# scripts/make-zips.sh — ساخت دو بسته تحویل:
#   ۱) razi-full-src-<version>.zip    : سورس کامل (بدون node_modules و بدون داده اجرا)
#   ۲) razi-deploy-<version>-<date>.zip: آماده نصب روی cPanel (وابستگی production داخل بسته)
# اجرا: npm run zip
# ─────────────────────────────────────────────────────────────
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
VER="$(node -p "require('./package.json').version")"
DATE="$(date +%Y%m%d)"
BUILD="$ROOT/.build"
SRC_ZIP="razi-full-src-${VER}.zip"
DEPLOY_ZIP="razi-deploy-${VER}-${DATE}.zip"

have_zip() { command -v zip >/dev/null 2>&1; }
mkzip() { # mkzip <out.zip> <parentdir> <dirname>
  local out="$1" parent="$2" dir="$3"
  rm -f "$out"
  if have_zip; then
    ( cd "$parent" && zip -qr9 "$out" "$dir" )
  else
    echo "   (zip نصب نیست — ساخت با python)"
    python3 - "$out" "$parent" "$dir" <<'PY'
import os, sys, zipfile
out, parent, d = sys.argv[1], sys.argv[2], sys.argv[3]
base = os.path.join(parent, d)
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for root, dirs, files in os.walk(base):
        dirs[:] = [x for x in dirs if x != '.git']
        for f in files:
            p = os.path.join(root, f)
            z.write(p, os.path.relpath(p, parent))
PY
  fi
}

echo "═══ رازی v${VER} — ساخت بسته‌های تحویل ═══"
rm -rf "$BUILD"; mkdir -p "$BUILD"

# ── ۱) سورس کامل ────────────────────────────────────────────
S="$BUILD/razi-src"
mkdir -p "$S"
cp -a app.js package.json "$S"/
[ -f package-lock.json ] && cp -a package-lock.json "$S"/
[ -f .gitignore ] && cp -a .gitignore "$S"/
[ -f .env.example ] && cp -a .env.example "$S"/
[ -f README.md ] && cp -a README.md "$S"/
[ -f AGENTS.md ] && cp -a AGENTS.md "$S"/
for d in server public docs scripts tests deploy; do [ -d "$d" ] && cp -a "$d" "$S"/; done
find "$S" -name '.DS_Store' -delete 2>/dev/null || true
find "$S" -name '*.log' -delete 2>/dev/null || true
find "$S" -type d -name '__pycache__' -prune -exec rm -rf {} + 2>/dev/null || true
mkzip "$ROOT/$SRC_ZIP" "$BUILD" razi-src
echo "   ✅ سورس کامل: $SRC_ZIP ($(du -h "$ROOT/$SRC_ZIP" | cut -f1))"

# ── ۲) بسته آماده نصب ──────────────────────────────────────
P="$BUILD/razi-deploy"
mkdir -p "$P"
cp -a app.js package.json "$P"/
[ -f package-lock.json ] && cp -a package-lock.json "$P"/
for d in server public docs scripts deploy; do [ -d "$d" ] && cp -a "$d" "$P"/; done
[ -f .env.example ] && cp -a .env.example "$P"/
[ -f AGENTS.md ] && cp -a AGENTS.md "$P"/
mkdir -p "$P/data"
printf 'Require all denied\nDeny from all\n# رازی: دسترسی وب به این پوشه مسدود است\n' > "$P/data/.htaccess"
: > "$P/data/index.html"
chmod 755 "$P/data" 2>/dev/null || true

echo "── نصب وابستگی‌های production داخل بسته (npm install --omit=dev)"
( cd "$P" && npm install --omit=dev --no-audit --no-fund --loglevel=error )
[ -d "$P/node_modules" ] || { echo "   ✗ node_modules ساخته نشد"; exit 2; }

# اسکریپت‌های توسعه (نیازمند jsdom/شبکه لوکال) در بسته نصب نمی‌آیند
for dev in domcheck.js uicheck.js smoke.js make-zips.sh; do rm -f "$P/scripts/$dev"; done
mkdir -p "$P/scripts"

# سبک‌سازی (بدون تغییر در کد)
rm -rf "$P/node_modules/.package-lock.json" 2>/dev/null || true
find "$P/node_modules" -maxdepth 3 -type d -name 'test' -prune -exec rm -rf {} + 2>/dev/null || true
find "$P/node_modules" -maxdepth 3 -type d -name 'example' -prune -exec rm -rf {} + 2>/dev/null || true
find "$P" -name '*.log' -delete 2>/dev/null || true

cat > "$P/INSTALL-QUICK.md" <<'MD'
# نصب سریع سامانه آزمون رازی روی cPanel (بدون SSH)

۱. محتوای همین پوشه را روی هاست آپلود کنید (مثلاً `public_html/razi` یا پوشه‌ای بیرون از public_html).
   - File Manager → Upload فایل zip → Extract
۲. cPanel → **Setup Node.js App** → Create Application
   - Node.js: ۱۶ یا بالاتر (ترجیحاً ۱۸/۲۰)
   - Application root: همان پوشه‌ای که `app.js` در آن است
   - Application startup file: `app.js`
   - Environment Variables: `RAZI_ENV = production`
   - Create → سپس Restart
۳. cPanel → **MySQL® Databases**: یک دیتابیس و یک کاربر بسازید، کاربر را به دیتابیس وصل کنید
   (کاراکترست `utf8mb4_unicode_ci`).
۴. مرورگر: `https://your-domain/razi/install` — ویزارد نصب:
   - تست اتصال، ساخت جدول‌ها، بانک ۲۶۷ آیتمی، فرم‌ها، بسته‌ها و حساب سوپرادمین خودکار انجام می‌شود.
۵. ورود‌ها: سوپرادمین `/super` · مرکز `/center` · مراجع `/e/<توکن>` (QR با صندل پذیرش)

نکات امنیتی
- پوشه `data/` نوشتنی باشد (۷۵۵) و `data/.htaccess` دسترسی وب به آن را می‌بندد.
- `data/config.json` شامل اطلاعات دیتابیس است؛ هرگز آن را commit یا public نکنید.
- HTTPS را فعال نگه دارید (کوکی‌ها در حالت production Secure/HttpOnly ست می‌شوند).
- رمزهای ساخته‌شده در صفحه پایان ویزارد را در رمزگذاری ذخیره کنید.

عیب‌یابی: `node scripts/diagnose.js` (کد خروج: ۰ سالم، ۱ هشدار، ۲ خطا)
راهنمای کامل: `INSTALL.md` و `docs/DEPLOYMENT.md`
MD
[ -f docs/DEPLOYMENT.md ] && cp docs/DEPLOYMENT.md "$P/INSTALL.md"

mkzip "$ROOT/$DEPLOY_ZIP" "$BUILD" razi-deploy
echo "   ✅ بسته نصب:  $DEPLOY_ZIP ($(du -h "$ROOT/$DEPLOY_ZIP" | cut -f1))"

# ── بررسی نهایی ────────────────────────────────────────────
echo "── بررسی محتوای بسته نصب"
fail=0
for f in app.js package.json INSTALL-QUICK.md server/index.js server/data/bank/N.json public/install/index.html public/exam/exam.js data/.htaccess node_modules/express/package.json node_modules/mysql2/package.json; do
  if [ -e "$P/$f" ]; then echo "   ✓ $f"; else echo "   ✗ $f غایب است"; fail=1; fi
done
for junk in data/config.json data/db tests .uitest node_modules/jsdom scripts/domcheck.js; do
  if [ -e "$P/$junk" ]; then echo "   ✗ $junk نباید در بسته نصب باشد"; fail=1; fi
done
[ "$fail" = 0 ] || { echo "═══ ❌ بسته نامعتبر — اصلاح کنید ═══"; exit 3; }
rm -rf "$BUILD"
echo "═══ بسته‌ها آماده است ═══"
ls -lh "$ROOT"/razi-*.zip
