# AGENTS.md — راهنمای کار روی این مخزن (برای عامل‌های کد و توسعه‌دهندگان)

این مخزن یک **پلتفرم آزمون روان‌شناختی فارسی (رازی)** است: Node.js + Express، بدون فریم‌ورک فرانت،
قابل نصب روی cPanel اشتراکی بدون SSH. قبل از تغییر، این فایل و `docs/00-PLAN.md` را بخوانید.

## قوانین غیرقابل‌مذاکره

۱. **همه متن‌های رابط کاربری و خروجی‌ها فارسی‌اند.** هیچ نویسه CJK (`぀-ヿ`, `가-힣`) و هیچ رشته انگلیسی
   در UI وارد نکنید. اعداد نمایشی با `U.fa()` به ارقام فارسی (`۰-۹`) تبدیل می‌شوند.
۲. **ایزولاسیون چنداجاره‌ای.** هر کوئری روی جداول tenant-دار
   (`clients, sessions, proctor_events, reports, audit_log`) باید `center_id` در شرط داشته باشد؛
   نبود آن عمداً `E_SCOPE` می‌دهد (fail-closed). برای کوئری مدیریتی صریح `scopeBypass: true` بگذارید.
۳. **تقلب‌ستیزی را شل نکنید.** حذف/خاموش‌کردن آیتم‌های دقت، دروغ‌سنج، پایش محیط، یا بررسی PIN/token
   بدون درخواست صریح کاربر ممنوع.
۴. **متن آیتم‌ها و تفسیرها داده‌اند، نه کد.** برای افزودن/ویرایش آیتم فایل‌های `server/data/bank/*.json`
   را تغییر دهید و **حتماً** `npm test` را اجرا کنید (تست‌های `data.test.js` یکپارچگی را می‌شکنند).
۵. **هیچ راز و داده‌ای commit نشود.** پوشه `data/` (کانفیگ + پاسخ‌نامه‌ها) در `.gitignore` است؛
   آن را به مخزن یا بسته نصبی اضافه نکنید.
۶. **تست‌های موجود را سبز نگه دارید:** `npm run test:all` (واحد + smoke + uicheck + domcheck).

## نقشه فایل‌ها (کوتاه)

| مسیر | نقش |
|---|---|
| `app.js` | استارت‌اپ cPanel/Passenger → `require('./server')` |
| `server/index.js` | Express، ترتیب استاتیک/گیت، مسیرهای shell، error handler |
| `server/config.js` | env + `data/config.json`، `ensureDataDir()` (نوشتن `.htaccess`) |
| `server/db.js` | `db.<table>` + `db.center(id)`؛ JSON↔رشته با `prepRow/parseRow` |
| `server/store/{sql,file}.js` | دو درایر با API یکسان؛ `FileStore.ensureLoaded()` بارگذاری تنبل دارد |
| `server/services/psychometrics.js` | GRM، اطلاعات فیشر، EAP، T/SE/بند، cohen |
| `server/services/adaptive.js` | موتور انتخاب آیتم، قوانین pacing، فرم ثابت |
| `server/services/scoring.js` | نمره دامنه/خرده‌مقیاس، هنجار، بازه اطمینان |
| `server/services/validity.js` | ۸ شاخص اعتبار → `verdict` |
| `server/services/proctor.js` | رویدادها، وزن‌ها، سیاست `standard/strict` |
| `server/services/quota.js` | سهمیه آزمون/مشتری هر مرکز |
| `server/services/report.js` | ساخت JSON گزارش + رندر HTML چاپی |
| `server/routes/*.js` | API: `install auth super center client public` |
| `public/{super,center,exam,install}/` | چهار برنامه مرورگری (JS خام، بدون build) |
| `scripts/{smoke,uicheck,domcheck}.js` | تست یکپارچه (پورت ۳۹۲۱/۳۹۳۳/۳۹۴۱) |
| `scripts/{migrate,seed,reset-demo,diagnose}.js` | ابزار عملیاتی |
| `tests/*.test.js` | تست واحد با `node:test` |
| `docs/00-PLAN.md` | طرح محصول/معماری (فارسی) |
| `docs/DEPLOYMENT.md` | راهنمای نصب روی هاست |

## قرارداد کدنویسی

- CommonJS، `'use strict';`، بدون TypeScript و بدون گام build.
- تابع کمکی مشترک در `server/lib/util.js` است (`esc`, `fa`, `jp`, `nowSql`, `toJalali`, `ageFrom`, …)؛
  تکرارشان را در فایل جدید نسازید.
- اعتبارسنجی ورودی از `server/lib/validate.js` (`V.int/V.str/...`)، خطای HTTP با `err.http = 4xx`،
  پاسخ‌ها JSON با کلید `ok` و پیام فارسی.
- CSRF برای مسیرهای تغییردهنده: میدل‌ور `needCsrf`؛ توکن از `GET /session` یا `login`.
- در فرانت‌اند: `Razi.*` در `public/assets/ui.js` (request، toast، modal، format). مسیرهای `<script src>`
  در shellها **مطلق** باشند (`/super/super.js`) و مسیرهای API نسبت به `RAZI_BASE_PATH` ساخته شوند.
- در `renderHtml`/template stringها تعادل تگ‌ها را رعایت کنید؛ jsdom به `SyntaxError` و بلعیدن کارت‌ها
  با markup شکسته حساس است. متن‌های داخل `data-*` و labelها را با `U.esc()` فرار کنید.

## اجرا و تست

```bash
npm install
RAZI_DRIVER=file npm run seed      # داده نمونه در data/
npm start                          # :3000
npm test                           # تست واحد (134)
npm run test:all                   # واحد + smoke + uicheck + domcheck
node scripts/diagnose.js           # سلامت سامانه
```

نکته مهم: قبل از اجرای دوباره تست‌های یکپارچه، پورت‌های ۳۹۲۱/۳۹۳۳/۳۹۴۱ را آزاد کنید:

```bash
for P in 3921 3933 3941; do
  PID=$(ss -ltnp | grep ":$P " | grep -oP 'pid=\K[0-9]+' | head -1)
  [ -n "$PID" ] && kill -9 "$PID"
done
```

`pkill` روی این پروسه‌ها مطمئن نیست؛ با `ss` پیش بروید. listener باقی‌مانده باعث hang شدن suite تا تایم‌اوت می‌شود.

## کار با MySQL

- در sandbox باینری MySQL نیست → مسیر MySQL را با **تست‌های متنی SQL** در `tests/store.test.js` و
  درایر ساختگی (`pool` جعلی) اعتبارسنجی کنید؛ اجرای flow کامل را با `RAZI_DRIVER=file` انجام دهید.
- برای تست اتصال واقعی: `RAZI_DB_*` را ست کنید و `node scripts/migrate.js`.

## اشتباهات شناخته‌شده (دوباره تکرار نکنید)

- **مسیرهای wildcard بعد از استاتیک**: `GET /super/*` که JS را هم ببلعد → پاسخ HTML به‌جای اسکریپت.
  ترتیب: `express.static` اول، بعد shells، بعد `/api`.
- **`<script src="app.js">` نسبی**: در `/e/<token>` یا `/super/` به shell برمی‌گردد و `Unexpected token '<'` می‌دهد.
- **`express.static` با `index: 'index.html'`**: shellهای `/super` را می‌رباید؛ `index:false` + هندلر صریح.
- **`gate()` که فقط یک‌بار کانفیگ می‌خواند**: بعد از نصب، پنل‌ها قفل می‌مانند. `cfg.get()` را زنده صدا بزنید.
- **`ageFrom(dob)` با ورودی `Date`** (mysql2 `dateStrings:false`): حتماً هر دو نوع را بپذیرید.
- **`has(obj,'k')` با `=== undefined`**: برای مقدار مجاز `null` از `hasOwnProperty` استفاده کنید.
- **کد ملی نمونه**: باید الگوریتم رقم کنترل را رد کند (`0013547895`, `0492866694`)، نه صرفاً ۱۰ رقم.
- **POST /api/super/users**: اگر `password` نفرستید، سرور باید رمز قوی بسازد (`U.strongPass`)؛
  در غیر صورت پاسخ ۴۲۲ «رمز ضعیف» می‌گیرد (این باگ قبلاً واقعی بود).
- **بدون `init()` روی FileStore**: بارگذاری تنبل (`ensureLoaded`) را حذف نکنید — باعث پاک‌شدن `data/db/*.json` می‌شود.
- **API که در حافظه یادداشت می‌شود**: کدهای واقعی را از `server/routes/*.js` grep کنید؛
  مثلاً `GET /api/center/sessions/:id/report` خروجی **HTML** می‌دهد و `.json` جدا دارد؛
  تغییر رمز سوپرادمین فیلد `new_password` می‌گیرد.

## بازبینی نهایی هر تغییر

۱. `npm test` و سپس `npm run test:all`
۲. اگر متن/رابط عوض کردید: یک بار `node scripts/domcheck.js` (رندر واقعی)
۳. اگر داده/طرح عوض کردید: `node scripts/diagnose.js`
۴. اگر بسته تحویل لازم است: `npm run zip` و بررسی محتوای هر دو zip
۵. به‌روزرسانی `docs/DEPLOYMENT.md` و `docs/00-PLAN.md` در صورت تغییر رفتار قابل‌مشاهده
