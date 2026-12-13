# راهنمای نصب XSES روی هاست cPanel

این راهنما مرحله‌به‌مرحله، سامانه XSES را روی یک هاست اشتراکی (cPanel + Node.js App /
LiteSpeed Passenger) نصب می‌کند. **نیازی به SSH، npm، Composer یا Docker نیست.**
همه‌چیز از طریق File Manager و پیشخوان cPanel انجام می‌شود و وابستگی‌ها
(`node_modules`) داخل خود ZIP هستند.

مدت زمان واقعی: ۱۰ تا ۱۵ دقیقه (نصب روی دیتابیس خالی، شامل ساخت بانک سؤال‌ها، معمولاً زیر ۳ دقیقه).

---

## ۰) پیش‌نیازها

| مورد | حداقل | توضیح |
| --- | --- | --- |
| هاست | cPanel با «Setup Node.js App» | روی بیشتر هاست‌های Linux فعال است |
| Node.js | نسخه ۱۸ یا ۲۰ | کد با Node ۱۴ به بالا کار می‌کند |
| دیتابیس | MySQL 5.7 / MariaDB 10.3 | charset: `utf8mb4`، collation: `utf8mb4_unicode_ci` |
| دیسک | ~ ۶۰ MB | بسته ۱ MB + بانک + لاگ و خروجی‌ها |
| HTTPS | گواهینامه رایگان AutoSSL | برای کوکی‌های `Secure` لازم است |

فایل بسته: `xses-cpanel-install.zip` (در پوشه `dist/` ساخته می‌شود).

> اگر اهل خط فرمان هستید، همان لحظه می‌توانید بسته را بسازید و بررسی کنید:
> `node tools/build-package.js` و سپس `node tools/verify.js`.

---

## ۱) ساختن پوشه‌ی برنامه

در **File Manager** یک پوشه بسازید. دو انتخاب رایج:

- **دامنه اصلی:** داخل `public_html` (آدرس: `https://example.com/`)
- **زیردامنه:** پوشه‌ای مثل `portal.example.com` بیرون از `public_html`
  (مثلاً `/home/USERNAME/portal.example.com`) — تمیزتر است چون فایل‌های
  عمومی وب‌ریشه آلوده نمی‌شوند.

پوشه را خالی بگذارید.

## ۲) ساخت دیتابیس و کاربر

در cPanel → **MySQL® Databases**:

1. `Create Database` → نامی مثل `user_xses`
2. `Add New User` → نام کاربری + رمز بلند (حداقل ۱۶ نویسه)
3. `Add User To Database` → همهٔ **Privileges** را تیک بزنید

این چهار مقدار را کنار بنویسید؛ در گام ۶ لازم می‌شوند:
`host` (معمولاً `localhost`)، `database`، `user`، `password`.

## ۳) آپلود و استخراج ZIP

1. **File Manager** → **Upload** → `xses-cpanel-install.zip`
2. راست‌کلیک → **Extract** داخل همان پوشه‌ی برنامه

بعد از استخراج باید این‌ها را ببینید:

```
app.js  server.js  package.json  package-lock.json  .htaccess
INSTALL-FA.md  RUNBOOK-FA.md  USER-GUIDE-FA.md  README-deploy-first.txt
src/  views/  public/  database/  config/  node_modules/  data/
```

نکته: پوشهٔ `config/` فقط نمونه‌ها را دارد (`app.example.json`, `secret.example.json`).
فایل‌های واقعی را خودِ ویزارد می‌نویسد.

## ۴) ساخت اپ Node در cPanel

cPanel → **Setup Node.js App** → **Create Application**:

| فیلد | مقدار |
| --- | --- |
| Node.js version | 18.x یا 20.x |
| Application mode | Production |
| Application root | همان پوشه‌ی گام ۱ (مثلاً `portal.example.com`) |
| Application URL | دامنه/زیردامنه‌ی مورد نظر |
| Application startup file | **`app.js`** |

ذخیره، سپس **Restart**.

اگر هاست به `PassengerAppRoot` گیر داد، فایل `.htaccess` داخل بسته خطوط نمونه‌ای
به شکل زیر دارد که بازنویسی مسیرها را انجام می‌دهد؛ مقدار واقعی را خودِ
نصب‌کن در پایان نوشتنِ تنظیمات به‌روز می‌کند:

```apache
# PassengerAppRoot /home/USERNAME/xses/app
PassengerAppEnv production
PassengerHighPerformance on
```

## ۵) مجوز پوشه‌های قابل نوشتن

در File Manager روی پوشه‌های زیر راست‌کلیک → **Permissions** → عدد `750`
(اگر هاست گیر کرد `755`):

```
data/logs      data/cache      data/exports      data/uploads      config
```

اگر پوشه‌ای وجود ندارد نگران نباشید؛ سامانه در اولین اجرا می‌سازدشان. ولی
`config/` باید نوشتنی باشد وگرنه ویزارد در گام «ذخیره تنظیمات» خطا می‌دهد.

## ۶) ویزارد نصب

مرورگر را باز کنید: **`https://دامنه-شما/install`**

وکلید‌های واقعی ویزارد (برای عیب‌یابی با `curl` هم استفاده می‌شوند):

| گام | آدرس | کار |
| --- | --- | --- |
| پیش‌ازپیش | `POST /install/preflight` | بررسی نسخه Node، نوشتنی بودن پوشه‌ها، دسترسی MySQL |
| دیتابیس | `POST /install/database` | اتصال + ساخت جداول + `config/secret.json` |
| تنظیمات | `POST /install/app` | نوشتن `config/app.json` ( baseUrl، دامنه، سازگار‌سازی، پیامک، پرداخت) |
| ساختار | `POST /install/schema` | اجرای `database/migrations/*.sql` به‌صورت idempotent |
| سرپرست | `POST /install/admin` | ساخت حساب اولین سرپرست سامانه |
| پایان | `POST /install/finish` | سید بانک ۲۹۵ آیتم، طرح‌ها/اشتراک‌ها، `install.lock` |

پاسخ پایان نصب آدرس ورود و آدرس cron را برمی‌گرداند:

```json
{ "ok": true, "loginUrl": "https://…/login", "cronUrl": "https://…/cron/run" }
```

بعد از موفق شدن، `config/app.json`، `config/secret.json` و
`config/recovery-token.txt` (حالت `0600`) در پوشه `config/` نوشته شده‌اند.
**اجرای دوبارهٔ ویزارد آسیبی به داده‌ها نمی‌زند** — قفل نصب (`install.lock`)
اجازهٔ بازنویسی نمی‌دهد و فقط مهاجرت مجدد با `POST /install/migrate-again`
(لازمه: ورود سرپرست) ممکن است.

### بررسی سلامت

| آدرس | معنا |
| --- | --- |
| `GET /healthz` | فرآیند زنده است |
| `GET /readyz` | دیتابیس و بانک سؤال‌ها آماده‌اند |
| `GET /install/status.json` | نسخه، نصب‌بودن، آدرس cron |

روی کامپیوتر خودتان هم می‌توانید همهٔ بررسی‌های محیط/فایل/مجوز/پیکربندی/موتور را یک‌جا اجرا کنید:

```bash
cd app && node ../tools/doctor.js
```

## ۷) اولین کارها بعد از نصب

1. ورود سرپرست از `/login`
2. **مراکز → مرکز جدید**: نام، شهر، تماس، آستانهٔ تقلب
3. **بسته‌ها**: بانک/نسخهٔ آزمون و سقف آیتم
4. **اشتراک**: تعداد جلسه و تاریخ پایان برای هر مرکز (سقف در همان لحظه اعمال می‌شود)
5. ورود مدیر مرکز با حساب مرکز و ساخت «منشی»
6. **cron** (گام ۸) را فعال کنید
7. در **تنظیمات → پرداخت** شماره حساب/شبا را وارد کنید تا فیش‌ها درست صادر شوند

## ۸) زمان‌بندی (Cron Job)

cPanel → **Cron Jobs** → هر ۱۵ دقیقه:

```
*/15 * * * *  /usr/bin/curl -s "https://دامنه-شما/cron/run?token=مقدارِ_فایل"
```

توکن در `config/recovery-token.txt` هنگام نصب نوشته شده و همان مقدار در
`config/app.json` → `security.cronToken` هم می‌تواند قرار بگیرد.
کارهای زمان‌بندی: پاک‌سازی نشست‌های رهاشده، بستن جلسات مه‌لقو، تولید
خروجی‌های صف‌شده و یادآور آزمون‌های نیمه‌تمام.

## ۹) HTTPS و دامنه

- در **Domains → SSL** گواهینامه AutoSSL را فعال کنید، و
  **Force HTTPS** را روشن کنید.
- اگر بعداً دامنه عوض شد: `config/app.json` → `app.baseUrl` را عوض و
  **Restart** کنید. کوکی‌ها بر پایه `baseUrl` صادر می‌شوند.
- کوکی‌ها با پیشوند `xses` و `Secure` + `HttpOnly` + `SameSite=Lax` نوشته می‌شوند.

## ۱۰) تغییرات دلخواه (اختیاری)

متغیرهای محیطی که در **Setup Node.js App → Environment Variables** ست می‌شوند:

| نام | پیش‌فرض | کار |
| --- | --- | --- |
| `PORT` | خودکار (Passenger) | دستی‌اش ست نکنید مگر هاست گیر کند |
| `APP_ENV` | `production` | `development` = لاگ کامل‌تر، کش کوتاه‌تر |
| `LOG_LEVEL` | `info` | `debug` برای ردیابی مشکل |
| `CRON_TOKEN` | از فایل recovery | اولویت بر مقدار داخل config |
| `XSES_ROOT` | پوشهٔ برنامه | فقط برای نصب‌های خاص/تست |

---

## خطاهای رایج نصب

| پیام | علت | درمان |
| --- | --- | --- |
| `EACCES: permission denied, config/app.json` | پوشه `config` نوشتنی نیست | مجوز `750`/`755` روی `config/` |
| `Access denied for user …` | کاربر MySQL به دیتابیس وصل نشده | گام ۲ بند ۳ را دوباره انجام دهید |
| `Unknown charset 'utf8mb4_unicode_ci'` | نسخه MySQL قدیمی | روی هاست جدیدتر منتقل یا collation را در `001_core.sql` ساده کنید |
| ۵۰۳/۵۰۲ بلافاصله بعد از Restart | startup file اشتباه است | `app.js` (نه `server.js`)؛ سپس **Make Current Version** |
| صفحه‌ی سفید و لاگ خالی | Application root اشتباه | ریشه باید پوشه‌ای باشد که `app.js` داخلش است |
| `/install` پیام «نصب شده» می‌دهد | `install.lock` موجود است | طبیعی است؛ برای مهاجرت `POST /install/migrate-again` |
| تاریخ‌ها یک روز جلو/عقبند | `app.timezone` اشتباه | روی `Asia/Tehran` بگذارید و Restart |
| تصویر QR باز نمی‌شود | `baseUrl` با دامنهٔ واقعی فرق دارد | `app.baseUrl` را اصلاح و Restart |

اگر هیچ‌کدام جواب نداد، پوشهٔ `data/logs` را با **Download** بگیرید و بخشی از
`app-YYYY-MM-DD.log` را به پشتیبانی بدهید.
