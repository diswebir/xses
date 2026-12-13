# AGENTS.md — دستورالعمل عامل‌های توسعهٔ XSES

این فایل برای عامل‌های AI و توسعه‌دهنده‌هایی است که بعداً روی این مخزن کار می‌کنند.
قبل از هر تغییری این قواعد را بخوانید؛ بیشتر آن‌ها حاصل اشکال‌های واقعیِ همین پروژه‌اند.

## ۱) چه چیزی قابل مذاکره نیست

- **پایهٔ اجرا:** Node.js روی cPanel/LiteSpeed Passenger، دیتابیس MySQL/MariaDB،
  بدون SSH برای مشتری. پس هیچ وابستگی native (node-gyp, bcrypt, sharp, canvas) نباید اضافه شود.
- **وب‌سرور سبک:** `src/http/server.js` یک روتر سبک روی `http` ماژول Node است.
  Express، Fastify، Koa، Vite، Rollup، TypeScript، ESM، WebSocket و Docker **عمداً** استفاده نشده‌اند.
  اگر کسی پیشنهاد اضافه‌کردنشان را داد، اول دلیل نبودِ SSH روی هاشت را یادآوری کنید.
- **وابستگی‌های مجاز فقط دوتاست:** `mysql2` و `qrcode-generator` (تولید QR بدون native).
  کتابخانه‌های تقویم جلالی هم **نه** — الگوریتم داخل `app/src/core/ids.js` است.
- ****ESM نیست**:** همه‌جا CommonJS (`require`/`module.exports`). فایل `app/package.json`
  هیچ `type` ندارد؛ افزودن `"type": "module"` کل `src/` را می‌شکند.
- **راهنماها فارسی‌اند.** هیچ کاراکتر چینی/ژاپنی/کره‌ای در متن‌ها نباید ماند
  (`tools/verify.js` دروازه‌اش را دارد). اعداد نمایشی فارسی با `toEnDigits`/`toFaDigits`.

## ۲) کجا چه چیزی است

| مسیر | محتوا |
| --- | --- |
| `app/src/core/` | config، logger، ids (تقویم جلالی، uid، slug)، validate، crypto، db |
| `app/src/http/` | سرور، روتر، sessions، csrf، rate-limit، static |
| `app/src/modules/` | یک فایل به‌ازای هر نقش: install, admin, centers, center, access, qr, respondent, runtime, reports |
| `app/src/domain/` | منطق روان‌سنجی: neo-bank (بانک ۲۹۵ آیتم)، neo-meta، neo-text، adaptive، grm، scoring، validity، integrity، narratives، report |
| `app/src/services/` | jobs (cron)، exports، payment، notify |
| `app/src/views/` | توابع HTML سمت سرور (بدون موتور قالب) — داخل `src` است، نه `app/views` |
| `app/public/js/respondent.js` | صف آفلاین پاسخ‌دهنده + ردپای محیطی |
| `app/database/migrations/*.sql` | DDL — idempotent (`CREATE TABLE IF NOT EXISTS`) |
| `app/database/seeds/*.js` | سید بانک و طرح‌ها (QR/OTP با مقدار **رمزنگاری‌شده**) |
| `tools/` | بسته‌سازی، شبیه‌سازی، روان‌سنجی، عیب‌یابی |
| `tests/http-smoke.js` | تست دود روی ریشهٔ مخزن (نه داخل `app/`) |
| `docs/` | ۰۰-PLAN + راهنماهای فارسی |

## ۳) تله‌هایی که قبلاً کسی درشان افتاده

1. **`/:slug` باید آخرین route ثبت شود** وگرنه `/login`، `/install`، `/static/…` را می‌خورد.
2. **`loadCenter(<id>)` ورودی slug می‌گیرد** — شناسهٔ عددی ندهید، ۴۰۴ می‌گیرید.
3. **در `app/src/core/ids.js` عملگرهای `div`/`mod` باید `Math.trunc` باشند**، نه `Math.floor`:
   الگوریتم جلالی با عملوند منفی کار می‌کند (`div(gm-8, 6)`). با `Math.floor`
   ماه‌های منفی و سال‌های ۳۰۰۰ تولید می‌شود.
4. در همان فایل `jalCal().m` **روزِ ماه مارس** است نه شمارهٔ ماه؛ تبدیل JDN↔جلالی
   باید با `g2d(gy, 3, m + dayOffset)` انجام شود و سال باید وقتی `jdn < nowruz` است
   یکی عقب برود. «تصحیح در لایه نمایش» اشتباه است؛ خطا در تبدیل است.
5. **`tools/verify.js` نباید از `node_modules` تمیزی UTF-8 بخواهد** (فایل latin-1 دارد)
   و نباید CJK را در کد شخص ثالث جرم بداند. بررسی‌ها فقط روی فایل‌های خودی.
6. **Node 22 در template literal تودرتو** قوانین سخت‌گیرانه‌تری دارد؛ رشته‌های HTML را
   با `+` یا آرایهٔ `join('')` بسازید اگر داخلشان `\`` لازم شد.
7. برای خواندن DDL از `awk '/CREATE TABLE …/,/^\) ENGINE/'` استفاده کنید؛ `grep -A40`
   جدول بعدی را قاطی می‌کند. MySQL قدیمی `ADD COLUMN IF NOT EXISTS` را نمی‌شناسد و
   پیشوند ایندکس روی ستون UTF-8 باید ≤ ۱۹۱ نویسه باشد.
8. در `app/src/core/db.js` برای backtick در SQL رشته‌سازی، `String.fromCharCode(96)` را
   به‌کار ببرید؛ نوشتن مستقیم `\`` داخل template می‌شکند.
9. **هرگز مسیر/نام ماژول حدسی در مستندات یا اسکریپت ننویسید.** اول درخت را
   `ls`/`enumerate` کنید (مثلاً نمره‌دهی در `src/domain/neo-bank.js` با نام `BANNED`
   export می‌شود، نه `BANNED_WORDS`؛ و `items` نه، `ITEMS`).
10. هر helper که صدا می‌زنید را با grep تأیید کنید (مثلاً `Res` فقط
    `set/cookie/clear/writeHead/end` دارد).
11. `npm install` داخل `app/` قبل از هر اجرا لازم است؛ `/tmp` بادوام نیست، پس
    ابزار مرجع را در `/tmp` نصب کردید، نتیجه را همین‌جا مستند کنید.
12. در Python، `s.replace(a,b)` بی‌`assert` ممکن است بی‌صدا هیچ‌کار نکند.
    اسکریپت‌های اصلاح‌کنندهٔ فایل حتماً `assert a in s` داشته باشند و بعد
    از هر گام خروجی را دوباره بخوانید.
13. heredoc پایتونی با متن فارسی و نقل‌قول تودرتو شکننده است؛ یک `)` جاافتاده
    کل patch را لغو می‌کند در حالی که مراحل بعدی `&&` اجرا می‌شوند.
14. `extAttr` در ZIP writer باید `>>> 0` شود (عدد مثبت ۳۲بیتی) وگرنه central
    directory خراب است.

## ۴) دروازهٔ انتشار — بعد از هر تغییر اجرا کنید

```bash
cd /home/user/xses
node tools/readability.js          # بانک آیتم‌ها: ۰ خطا
node tools/doctor.js               # ۶ بخش: محیط، فایل‌ها، مجوز، config، دیتابیس، موتور
node tools/e2e.js                  # چرخهٔ آزمون روی دیتابیس درون‌حافظه‌ای
node tools/simulate.js 5000        # MAE، پوشش facet، کشف جعل (حالت پیش‌فرض: adaptive)
timeout 300 node tests/http-smoke.js   # ۱۱۲ بررسی HTTP با سرور زنده
node tools/build-package.js && node tools/verify.js   # دروازهٔ بسته؛ ۰ خطا
```

اگر یک تغییر، دروازه را سبز نمی‌کند، تحویل ندهید. عدد بررسی‌ها (`۲۸۵ فایل`،
`۱۱۲ بررسی`، `۲۹۵ آیتم`) در README و راهنماها نوشته شده؛ اگر عوضشان کردید،
مستندات را هم به‌روز کنید (grep بگیرید: `grep -rn "۱۱۲" README.md docs/`).

## ۵) سبک کد

- `utils` عمومی نسازید؛ تابع را کنار همان مفهومی که لازم دارد نگه دارید.
- منطقی که عدد روان‌سنجی تولید می‌کند باید در `app/src/domain/` باشد و
  **هیچ** خروجی‌اش در لایهٔ نمایش محاسبه نشود.
- هر تغییر امنیتی (کوکی، احراز، ایزولاسیون مرکز) باید یک بررسی تازه در
  `tests/http-smoke.js` داشته باشد — نه فقط اصلاح متن.
- پاسخ‌های API را با `Res.json` بدهید، نه نوشتن دستی هدر.
- خطاها را در `data/logs/error-*.log` بنویسید و برای کاربر پیام فارسی
  قابل‌فهم نشان دهید؛ هرگز stack trace در صفحهٔ مراجع نه.
- نظرات کد (comments) به انگلیسی، متن‌های رابط کاربری به فارسی.

## ۶) کارهای باز (طبق `docs/00-PLAN.md`)

**انجام‌شده:** `docs/01-BLUEPRINT.md` (معماری، چرخهٔ درخواست، ERD، ADRها)،
`docs/02-DB-SCHEMA.md` (تولیدشده با `tools/gen-schema-doc.js` — بعد از هر تغییر DDL
دوباره بسازید)، `tools/readability.js`، `tools/neo-import.js`،
`tools/build-package.js`، `tools/verify.js`، راهنماهای `INSTALL-FA` / `RUNBOOK-FA` /
`USER-GUIDE-FA`، `README.md`، `AGENTS.md`.

**باقی‌مانده:**
- `docs/03-API-SPEC.md` … `docs/12-QA-CHECKLIST.md` (فهرست §۱۶)
- `tools/calibrate.js` (برآورد a/b از دادهٔ انباشته)، `tools/loadtest.js`
- `.agents/` (تعریف نقش‌ها)، هنجار بومی‌سازی‌شده، درگاه پرداخت
- حذف فیزیکی داده در پایان `retentionDays` (فعلاً `anonymized`)

قبل از شروع هر مورد، این فایل را به‌روز کنید تا عامل بعدی دوباره کشف‌اش نکند.
