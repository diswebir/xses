#!/usr/bin/env bash
# ساخت دو زیپ در release/:
#  1) psych-platform-full-<ver>.zip      : سورس کامل + مستندات + بلوپرینت + agent.md + تست‌ها
#  2) psych-platform-installer-<ver>.zip : فقط فایل‌های اجرایی + node_modules تولیدی؛ آماده نصب cPanel
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VER="$(node -p "require('$ROOT/package.json').version")"
OUT="$ROOT/release"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
rm -rf "$OUT"; mkdir -p "$OUT"

copy_tree() { # $1 = destination ; نسخه بدون فایل‌های محلی و تولیدی
  local dest="$1"; mkdir -p "$dest"
  (cd "$ROOT" && tar -cf - \
    --exclude=./.git --exclude=./release --exclude=./config/app.json --exclude=./config/install.lock \
    --exclude=./node_modules --exclude=./.env --exclude=./.arena --exclude='*.log' .) | tar -C "$dest" -xf -
}

# ---- نسخه کامل ----
FULL="$STAGE/full/psych-platform"
copy_tree "$FULL"
(cd "$STAGE/full" && zip -qr "$OUT/psych-platform-full-$VER.zip" psych-platform)

# ---- نسخه نصب cPanel ----
INST="$STAGE/installer/psych-platform"
copy_tree "$INST"
rm -rf "$INST/tests" "$INST/docs/PLAN.md" "$INST/scripts"
mkdir -p "$INST/config"
touch "$INST/config/.keep"
# node_modules تولیدی فقط production (کتابخانه‌ها خالص JS هستند و روی لینوکس هاست اجرا می‌شوند)
(cd "$INST" && npm ci --omit=dev --no-audit --no-fund >/dev/null 2>&1)
cat > "$INST/INSTALL-FA.txt" <<'TXT'
نصب روی cPanel (بدون SSH) — خلاصه
1) در cPanel یک MySQL Database و یک کاربر بسازید و کاربر را با دسترسی ALL وصل کنید.
2) این پوشه را در File Manager خارج از public_html قرار دهید (مثلاً ~/psych-platform).
3) Setup Node.js App را باز کنید: Node 18+، Application root = psych-platform، Startup file = server.js.
4) Start / Restart را بزنید؛ آدرس سایت را باز کنید. به /install هدایت می‌شوید.
5) ویزارد: تست اتصال MySQL، نام دیتابیس/کاربر/رمز، و ساخت مدیر کل.
جزئیات کامل: docs/SETUP-CPANEL.md (در این زیپ هم موجود است)
TXT
(cd "$STAGE/installer" && zip -qr "$OUT/psych-platform-installer-$VER.zip" psych-platform)
echo "Built:"
ls -lh "$OUT"
