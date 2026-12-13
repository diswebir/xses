# راهنمای نصب و راه‌اندازی سامانه رازی (هاست اشتراکی cPanel / بدون SSH)

این راهنما فرض می‌کند فقط **cPanel** در اختیار دارید (File Manager، MySQL Databases، Setup Node.js App).
هیچ گامی به ترمینال، کامپایل، یا نصب پکیج سیستمی نیاز ندارد.

نسخه بسته: ۱.۰.۰ · زمان مورد نیاز: ۱۵ تا ۲۵ دقیقه

---

## ۰) پیش‌نیازها

| مورد | حداقل | توضیح |
|---|---|---|
| Node.js روی هاست | ۱۶ | در **Select Node.js Version** نسخه ۱۸ یا ۲۰ را انتخاب کنید |
| ماژول‌های cPanel | Setup Node.js App (Phusion Passenger) | اگر نبود، از پشتیبانی هاست بخواهید «Node.js Selector» را فعال کنند |
| MySQL | ۵.۷ / MariaDB ۱۰.۳+ | کاراکترست `utf8mb4` |
| HTTPS | فعال | کوکی‌ها در حالت production با `Secure` ست می‌شوند |
| دیسک | ۲۰۰MB + | حدود ۱۵۰MB آن `node_modules` است |
| RAM | ۲۵۶MB | برای یک پروسه Node کافی است |

> اگر هاست شما «Setup Node.js App» ندارد، دو گزینه دارید:
> الف) هاست Node.js‌دار (اکثر هاست‌های ایرانی cPanel این امکان را دارند).
> ب) اجرای سامانه روی سرور مجازی کوچک و اتصال دامنه با پروکسی — کد تغییری لازم ندارد.

---

## ۱) آپلود کد

۱. فایل `razi-deploy-1.0.0-<تاریخ>.zip` را باز کرده و در پوشه هدف **Extract** کنید:
   - دامنه اصلی: `public_html/`
   - ساب‌دامنه: `sub.example.com` → پوشه ریشه همان ساب‌دامنه
   - زیرمسیر (مثلاً `example.com/razi`): پوشه `public_html/razi`
۲. باید این ساختار را ببینید:

```
app.js            ← Application startup file
package.json
server/
public/
data/             ← پوشه خالی با .htaccess (سامانه خودش می‌نویسد)
node_modules/     ← از قبل داخل بسته است (نیاز به npm install نیست)
```

۳. مجوزها (File Manager → Permissions):
   - پوشه `data` → `755` (اگر خطای نوشتن دیدید `775`)
   - بقیه فایل‌ها `644`، پوشه‌ها `755`

> در بسته `node_modules` فقط وابستگی‌های **پروداکشن** هست (express، mysql2، jsonwebtoken، bcryptjs، qrcode، cookie-parser).
> اگر هاست شما امکان اجرای npm ندارد، همین حالت ایده‌آل است. اگر npm در دسترس است، به‌جای آپلود node_modules:
> `npm install --omit=dev` را در پوشه اپ اجرا کنید.

### نصب از سورس (اختیاری)
اگر بسته `razi-deploy` را ندارید، `node_modules` را در ماشین خودتان با
`npm install --omit=dev` ساخته و فقط پوشه `node_modules` را zip و آپلود کنید
(روی هاست بدون SSH، `npm install` ممکن است به دلیل npx/Node CLI محدود باشد).

---

## ۲) ساخت اپ Node.js در cPanel

cPanel → **Setup Node.js App** → **Create Application**:

| فیلد | مقدار |
|---|---|
| Node.js version | 18.x یا 20.x |
| Application mode | Production |
| Application root | مسیری که `app.js` در آن است (مثل `public_html/razi`) |
| Application URL | `https://your-domain.tld` یا ساب‌دامنه |
| Application startup file | `app.js` |
| Environment variables | `RAZI_ENV = production` |

 سپس **Create Application** و بعد **Restart**.

نکات:
- اگر اپ را در زیرمسیر نصب کردید (مثلاً `/razi`)، متغیر `RAZI_BASE_PATH = /razi` را هم اضافه کنید.
   فرانت‌اند و API خودکار زیر این پیشوند کار می‌کنند.
- محدودیت `open_basedir` بعضی هاست‌ها: پوشه `data` باید داخل Application root و نوشتنی باشد.

---

## ۳) ساخت دیتابیس MySQL

cPanel → **MySQL® Databases**:

1. **Create Database** → نام: `razi_db` (pfx پیشوند حساب شماست؛ نام کامل را یادداشت کنید)
2. **Create Database User** → کاربر + رمز قوی (حروف/عدد/نماد، بدون فاصله)
3. **Add User To Database** → همه **Privileges** را بدهید (ALTER، CREATE، DROP، INDEX، INSERT، …)
4. در **phpMyAdmin** چک کنید کاراکترست دیتابیس `utf8mb4_unicode_ci` باشد.

جدول‌ها را **نسازید** — ویزارد نصب خودش ۱۵ جدول را با پیشوند درست می‌سازد.

---

## ۴) ویزارد نصب

مرورگر: `https://your-domain.tld/install` (با زیرمسیر: `/razi/install`)

۵ گام:

1. **بررسی پیش‌نیاز** — Node، مجوز نوشتن `data`، فایل‌ها.
2. **اتصال دیتابیس** — host (`localhost`)، port (`3306`)، user، password، dbname، prefix (`razi_`).
   دکمه **تست اتصال**: اگر خطا داد، «Add User To Database» و رمز را بازبینی کنید.
   انتخاب درایر **فایل** فقط برای دمو است (خطای قرمز آن را نشان می‌دهد).
3. **اجرای نصب** — ساخت ۱۵ جدول، بارگذاری بانک ۲۶۷ آیتمی (۲۵۰ سوال + ۳ دقت + ۱۴ دروغ‌سنج)،
   ۳۰ خرده‌مقیاس، ۴ فرم، ۳ بسته.
4. **حساب سوپرادمین** — نام کاربری + رمز (حداقل ۱۲ کاراکتر، شامل حروف بزرگ/کوچک/عدد/نماد) + نام سامانه + آدرس.
5. **پایان** — نمایش خلاصه نصب + دسترسی‌ها. سامانه در همین لحظه فعال می‌شود.

خروجی ویزارد را در `data/config.json` می‌نویسد (حالت `600`) و دسترسی وب به `data/` با
`data/.htaccess` بسته می‌شود. **این فایل را public نکنید** (شامل رمز دیتابیس است).

اگر لازم شد از نو نصب کنید: `/install` با گزینه «نصب مجدد» یا
`rm data/config.json` سپس تکرار مراحل. برای نصب مجدد با force از API:
`POST /install/run` با بدنه `{ force: true }` (داده اجرایی پاک می‌شود).

---

## ۵) تنظیم اولیه (بعد از نصب)

1. ورود سوپرادمین → `/super`
2. **بسته‌ها**: سه بسته نمونه (STARTER/PRO/CLINIC) آماده است؛ سقف آزمون/مشتری/کارمند و فرم‌های مجاز را ویرایش کنید.
3. **مراکز**: «مرکز جدید» → نام، شهر، بسته، تاریخ انقضا. پس از ساخت، **حساب کارمند** برای مرکز بسازید
   (نام کاربری/رمز) و **توکن گزارش** (report token) را در پرینت صندل به کار ببرید.
4. **مرکز** → `/center` با حساب کارمند:
   - **مراجعین**: ثبت‌نام مراجع (نام، کد ملی، تاریخ تولد جلالی، جنسیت) — یا واردکردن دسته‌ای.
   - **صدور آزمون**: انتخاب مراجع + فرم → **QR** و **کد ۴ رقمی** روی صندل/تبلت.
   - **پایش زنده**: پیشرفت هر جلسه، وضعیت، امتیاز انحرافی رویدادها.
   - **گزارش‌ها**: مشاهده/چاپ، وضعیت اعتبار، صادرات CSV (بسته CLINIC).
5. **آزمون مراجع**: مرورگر موبایل/تبلت مراجع → اسکن QR → `/e/<token>` → ثبت‌نام هویت +
   PIN ۴ رقمی + پذیرش consent → تمام‌صفحه → پاسخ‌دهی → پایان.

---

## ۶) به‌روزرسانی نسخه

1. از `/super` یا دیتابیس **بکاپ** بگیرید: phpMyAdmin → Export (SQL) و کپی پوشه `data/` (برای حالت فایل).
2. فایل‌های `app.js`، `server/`، `public/` را با نسخه جدید جایگزین کنید (به پوشه‌های `data/` و `node_modules/` **دست نزنید**).
3. cPanel → Restart Application.
4. اگر تغییر ساختار داشت: `node scripts/migrate.js` و سپس `node scripts/seed.js`
   (هر دو idempotent‌اند؛ بانک و فرم‌ها را بدون دوباره‌سازی به‌روزرسانی می‌کنند).
5. بررسی: `node scripts/diagnose.js` باید «بدون خطا» بدهد.

---

## ۷) عیب‌یابی رایج

| نشانه | علت و راه‌حل |
|---|---|
| صفحه `503 / Passenger error` | اپ restart نشده، یا startup file اشتباه است → `app.js` را انتخاب کنید |
| `Cannot find module 'express'` | `node_modules` آپلود نشده یا Application root اشتباه است |
| خطای اتصال MySQL در ویزارد | کاربر به دیتابیس وصل نشده؛ رمز دارای کاراکتر خاص ممنوع؛ `127.0.0.1` را به‌جای `localhost` امتحان کنید |
| «پوشه داده نوشتنی نیست» | مجوز `data` را ۷۵۵/۷۷۵ کنید؛ `open_basedir` را بررسی کنید |
| صفحه سفید / `Unexpected token '<'` | کش مرورگر یا مسیر نسبی script؛ فایل‌ها باید با مسیر مطلق لود شوند (در این نسخه اصلاح شده) — یک بار hard refresh |
| ویزارد باز نمی‌شود بعد از نصب | `/install` بعد از نصب قفل است؛ برای نصب مجدد `data/config.json` را بردارید |
| تاریخ تولد/سن یک روز جابه‌جا | ساعت سرور را درست کنید (تاریخ‌ها در سامانه به فرمت جلالی و بدون_zone ذخیره می‌شوند؛ سرور UTC هم پشتیبانی می‌شود) |
| QR باز نمی‌شود روی موبایل مراجع | دامنه باید از بیرون قابل دسترس باشد (نه `localhost`) |
| گزارش HTML باز نمی‌شود | توکن گزارش/امضا نامعتبر؛ از `/center` دوباره صادر کنید |
| خطای ۵۰۰ نامشخص | انتهای `data/logs/app.log` را ببینید (stack کامل همان‌جا نوشته می‌شود) |

## ۶.۱) بررسی خودکار بسته (هر بار پس از ساخت بسته)

اگر روی ماشین خودتان Node دارید، همین‌طور که بسته را روی هاست اجرا می‌کنید می‌توانید تست کنید:

```bash
unzip razi-deploy-1.0.0-*.zip && cd razi-deploy
RAZI_DRIVER=file RAZI_ENV=production PORT=3977 node app.js
# در ترمینال دیگر:
curl -s http://127.0.0.1:3977/api/public/info      # باید ok:true بدهد
curl -s -X POST http://127.0.0.1:3977/install/run \
  -H 'Content-Type: application/json' \
  -d '{"driver":"file","admin_user":"root","admin_pass":"Razi@Root#2026","app_name":"test","base_url":"http://127.0.0.1:3977"}'
```

بسته سالم باید: در `<title>` صفحه `/install` واژه «نصب» را نشان دهد، `data/.htaccess` داشته باشد،
و پس از نصب، `/api/super/overview` مقدار `items: 267` برگرداند.

## ۶.۲) پوشه deploy

`deploy/htaccess.public_html.example` (قفل `data/` و `server/`، هدر امنیتی، فشرده‌سازی)،
`deploy/node-env.example` (متغیرهای محیطی cPanel) و `deploy/backup.sh.example` (بکاپ mysqldump + data).

---

دستورات مفید (اگر Terminal در cPanel فعال است):

```bash
node scripts/diagnose.js      # سلامت: فایل‌ها، پکیج‌ها، دیتابیس، امنیت
node scripts/migrate.js       # ساخت/تست جدول‌ها
node scripts/seed.js          # بانک و داده پایه (idempotent)
node scripts/reset-demo.js    # پاک‌سازی داده اجرایی (با --yes در MySQL)
```

---

## ۸) امنیت و حریم خصوصی — چک‌لیست عملیاتی

- [ ] HTTPS فعال و `RAZI_SECURE_COOKIES=1` (یا `secureCookies: true` در `data/config.json`).
- [ ] `RAZI_SECRET` و `RAZI_REPORT_SECRET` هر دو ≥ ۳۲ کاراکتر و غیرپیش‌فرض.
- [ ] دسترسی وب به `data/` بسته باشد (تست: `https://your-domain/data/config.json` باید ۴۰۳/۴۰۴ دهد).
- [ ] رمز سوپرادمین عوض شده و رمز مراکز first-login-change (پرچم `must_change`) اعمال شود.
- [ ] کوئری‌های دیتابیس مرکز فقط با `center_id` (در لایه db) (ایزولاسیون در `server/db.js` اجباری است).
- [ ] بکاپ روزانه دیتابیس + هفتگی پوشه `data`.
- [ ] لاگ دسترسی/APM: `/super → لاگ سیستم` و `data/logs/app.log`.
- [ ] رضایت‌نامه و نگهداری پاسخ‌نامه‌ها مطابق قوانین محلی (حساس: داده سلامت).

نکات فنی ضد‌تقلب که در محیط عملیاتی باید فعال بمانند: `strict_anti_cheat`، `require_fullscreen`،
`min_item_ms`، درج خودکار سوالات دقت/دروغ‌سنج، و سیاست `invalid` برای پاسخ‌نامه‌های بی‌اعتبار.

---

## ۹) انتقال به سرور اختصاصی / Docker (هر وقت لازم شد)

بدون تغییر کد:

```bash
RAZI_ENV=production RAZI_DRIVER=mysql \
RAZI_DB_HOST=... RAZI_DB_USER=... RAZI_DB_PASS=... RAZI_DB_NAME=... \
RAZI_SECRET=... RAZI_REPORT_SECRET=... PORT=3000 node app.js
```

پوشه `data` را می‌توانید به بیرون از ریشه وب منتقل کنید: `RAZI_DATA_DIR=/var/lib/razi-data`.
برای نصب مجدد روی دیتابیس تازه: `node scripts/migrate.js && node scripts/seed.js`.
API‌ها stateless با کوکی‌اند؛ برای چند instance فقط `RAZI_SECRET` مشترک لازم است
(ratelimit و کش بانک درون‌پروسه‌ای است و در مقیاس بالا فقط تخمینی کار می‌کند).
