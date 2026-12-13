# XSES · ۰۱ — BLUEPRINT (معماری فنی)

مخاطب: مهندس/عاملی که می‌خواهد تغییر ساختاری بدهد. برای دستورالعمل‌های
اجرایى به `docs/RUNBOOK-FA.md` و برای نصب به `docs/INSTALL-FA.md` مراجعه کنید.
جزئیات محصولی و تصمیم‌های اولیه: `docs/00-PLAN.md`.

---

## ۱) نمای کلی

```
        مرورگر منشی / سرپرست          مرورگر مراجع (موبایل، QR)
                 │                                │
                 ▼                                ▼
   ┌─────────────────────────────────────────────────────────┐
   │  Node.js یک‌پروسه‌ای (cPanel Passenger / LiteSpeed)      │
   │  app.js → src/http/server.js (http ماژول، بدون فریمورک) │
   │  ┌──────────┬───────────┬───────────┬────────────────┐  │
   │  │ modules/ │ domain/   │ services/ │ views/         │  │
   │  │ مسیرها   │ روان‌سنجی  │ کرون/سقف  │ HTML سمت سرور  │  │
   │  └──────────┴───────────┴───────────┴────────────────┘  │
   │  core/: config db crypto ids logger migrate validate    │
   └───────────────┬─────────────────────────┬───────────────┘
                   ▼                         ▼
            MySQL / MariaDB          فایل‌سیستم محلی
            (۴۷ جدول، utf8mb4)       config/  data/{logs,cache,exports,uploads}
```

هیچ سرویس جانبی‌ای نیست: نه Redis، نه صف پیام، نه WebSocket، نه CDN.
دلیلش هدف محصول است — اجرای چندمستأجر روی هاست اشتراکی بدون SSH.
نتیجه‌اش: کش و صف در فایل/دیتابیس و `localStorage` مرورگر نگه‌داشته می‌شوند،
و «زنده‌بودن» پنل با polling انجام می‌شود، نه push.

## ۲) لایه‌ها

| لایه | فایل‌ها | نقش |
| --- | --- | --- |
| `src/core/` | config 210 · db 326 · ids 420 · crypto 202 · validate 196 · migrate 110 · logger 93 · errors 72 | چیزهای بی‌خبر از HTTP: تنظیمات، اتصال، تقویم جلالی، رمزنگاری، اعتبارسنجی، مهاجرت، لاگ |
| `src/http/` | server 406 · router 224 · security 179 · session 130 · static 80 | چرخهٔ درخواست، الگوهای مسیر، کوکی/CSRF/rate-limit، فایل‌های ایستا |
| `src/modules/` | admin 744 · center 632 · install 473 · runtime 462 · reports 362 · respondent 320 · centers 262 · access 176 · qr 112 | مسیرها + اجازه‌ها به‌ازای هر نقش |
| `src/domain/` | neo-bank 539 · adaptive 757 · validity 331 · neo-text 359 · grm · scoring 167 · narratives · integrity · report 154 · neo-meta 204 | روان‌سنجی خالص؛ **بدون وابستگی به HTTP و DB** |
| `src/services/` | jobs 210 · quota 218 · tenancy 129 · gateway 80 | کرون، سقف اشتراک، چسب tenancy، درگاه پیامک/ایمیل |
| `src/views/` | center 584 · respondent 387 · reportView 369 · layout 400 · install 221 · auth 114 · pages 149 | توابعی که رشتهٔ HTML برمی‌گردانند (بدون موتور قالب) |

قاعدهٔ جهت وابستگی: `modules → domain/services → core`. `domain` هرگز
`require('http')` یا `db` نمی‌کند؛ به همین دلیل `tools/simulate.js` و
`tools/e2e.js` می‌توانند همان کد را بدون سرور و بدون MySQL اجرا کنند.
`views/` هم منطق نمره تولید نمی‌کند — فقط نمایش.

## ۳) چرخهٔ حیات یک درخواست

`src/http/server.js`، به همین ترتیب:

1. ساخت `ctx` (path, query, method, ip, ua, headers) و `Res` (`set/cookie/clear/writeHead/end`)
2. **فایل‌های ایستا زودتر از همه**: `/assets/*` و `/uploads/*` (قبل از هر هزینه)
3. **دروازهٔ نصب**: اگر `install.lock` نیست و مسیر عمومیِ پیش‌از‌نصب نیست →
   `503 NOT_INSTALLED` (JSON) یا ریدایرکت به `/install`
4. بدنهٔ درخواست با سقف `app.maxBodyBytes` (فرم و JSON)
5. نشست از کوکی؛ `session.load`؛ تداخل کوکی → `403` یا نابودی کوکی
6. حالت نگهداری (`platform_settings.maintenance`) → `503` برای غیرسرپرست‌ها
7. `router.match` → در صورت نبود `404`، در صورت اشتباه بودن متد `405`
8. نگهبانهای متادیتای مسیر: `public` / `roles` / `platform` / `center` / `scoped`،
   سپس `checkCsrf` (به‌جز `csrf:false`) و `sec.limit` (bucket در `api_rate_buckets`)
9. اجرای هندلر؛ خروجی با قرارداد `ctx` نهایی می‌شود: `ctx.json(obj,status)`,
   `ctx.html(str)`, `ctx.redirect(url)`, رشته‌ای که با `<` شروع شود خودکار HTML است
10. خطاها با `E.*` پرتاب می‌شوند (`E.unauthorized/forbidden/notFound/validation/unavailable/internal`)
    و در API به `{error:{code,message}}` فارسی ترجمه می‌شوند؛ `E.validation`
    دیکشنری `فیلد → پیام` برمی‌گرداند.

`/:slug` (صفحهٔ عمومی مرکز) **آخرین** route ثبت‌شده است تا بقیه را نبلعد.

## ۴) چنداجارگی (tenancy) و ایزولاسیون

سه زنجور حفاظ، همگی در تست `tests/http-smoke.js` پوشش داده شده‌اند:

1. **ادعای نشست**: نشست/توکن مراجع حمل `center_id` و `client_id` است؛
   هندلرها از `ctx.user`/`ctx.respondent` می‌خوانند، نه از بدنهٔ درخواست.
2. **غلاف کوئری**: `db.tenant.all/one/run/count/value/assertScoped(centerId, sql, params)`
   — `assertScoped` اگر `center_id` در SQL نباشد پرتاب می‌کند، پس فراموشیِ فیلتر
   در زمان اجرا لو می‌رود نه در تولید.
3. **دامنهٔ slug**: مسیرهای `/c/:slug`, `/center/…`, `/p/…` با بارگذاری مرکز
   از روی **slug** شروع می‌شوند (`loadCenter(<slug>)`؛ دادن شناسهٔ عددی = ۴۰۴).

سقف‌ها در `services/quota.js` از روی `subscriptions` اعمال می‌شوند و **در همان
لحظهٔ رسیدن به انتها** (نه با کرون): تعداد مراجع، تعداد جلسهٔ ماه، هم‌زمان،
صندلی‌های کارمند. پیام خطا دقیق و فارسی است تا مرکز بداند چه پر شده.
`services/tenancy.js` همان دامنه را برای گزارش‌ها و خروجی‌ها هم تضمین می‌کند.

## ۵) خط لولهٔ روان‌سنجی

```
tests/test_params/test_items (بانک)
   │  runtime.loadItems(testId)          → آیتم‌های active، با a/b/keying/‌mirror
   ▼
assignments → assessment_sessions (seed + theta0)
   │  adaptive.select(sessionState)      → انتخاب با حداکثر اطلاعات (2PL/GRM)
   │    • قاعدهٔ پراکنده‌سازی: دو آیتم هم‌دامنهٔ مجاور، سقف; هم‌facet ممنوع
   │    • سهم اعتباری validityShare، آیتم توجه هر attentionEvery
   │    • فاصلهٔ آیتم آیینه‌ای (mirror gap) حفظ می‌شود
   ▼
session_items (پاسخ، ms، رخداد) ── POST /p/api/state (صف آفلاین)
   │  scoring.js   → خام → keying ±1 → نمرهٔ دامنه/facet → theta، SE، T، صدک
   │  validity.js  → L / F / SD / ATT / RND + integrity_score
   │  integrity.js → ردپای محیطی (خروج تب، کپی، devtools، تمام‌صفحه)
   ▼
narratives.js + neo-text.js → تفسیر و توصیهٔ فارسی
   ▼
reports.data  (اسنپ‌شات JSON تغییرناپذیر — چاپ/PDF/بازدید دوباره از همین)
```

نکتهٔ طراحی: `reports.data` عمداً **یخ‌زده** است. اگر فرمول تفسیر عوض شود،
گزارش‌های صادرشده عوض نمی‌شوند؛ بازبینی با `report_reviews` و نسخهٔ جدید انجام
می‌شود، نه بازنویسی گذشته. `test_norms` و `test_bands` نگاشت نمره به صدک/باند را
از دیتابیس می‌خوانند تا کالیبراسیون صحنه‌آزمایی بدون تغییر کد جایگزین شود.

## ۶) سه لایهٔ ضدتقلب

| لایه | کجا | چه |
| --- | --- | --- |
| A — رفتار مرورگر | `public/js/respondent.js`, `public/js/hardened.js` | timestamp هر پاسخ، خروج تب/فوکوس، کپی، paste، devtools، تمام‌صفحه، سرعت غیرمتعارف؛ همه با `session_events` |
| B — معماری سمت سرور | `modules/qr.js`, `respondent.js`, `runtime.js` | QR یکبارمصرف + OTP، محدودیت/IP/UA، اعتبارسنجی ترتیب آیتم (سرور می‌داند چه آیتمی داده بود، پس نمی‌توان پاسخ‌های ساختگی به آیتم‌های ساختگی فرستاد)، سقف نرخ، امضای نشست |
| C — نمایه‌های روان‌سنجی | `domain/validity.js`, `domain/integrity.js` | درازای پاسخ خیلی سریع، الگوی یکنواخت، تناقض آیتم‌های آیینه‌ای (CONS)، بزرگ‌نمایی/کوچک‌نمایی (L/F) |

`integrity_score` ترکیب لایه A و C است و در `/center/monitor/:id` با timestamp
قابل دیدن؛ پرچم به معنای «بازبینی انسانی» است، نه «دروغ» — متن پنل هم همین را
می‌گوید.

## ۷) مدل داده (۴۷ جدول، هشت خوشه)

| خوشه | جدول‌ها |
| --- | --- |
| پلتفرم/تنظیمات (۱۰) | `platform_settings`, `install_meta`, `users`, `audit_log`, `login_attempts`, `api_rate_buckets`, `notifications`, `sms_providers`, `jobs`, `backup_markers` |
| مراکز و دسترسی (۴) | `centers`, `center_staff_invites`, `sessions`, `respondent_tokens` |
| تجاری (۷) | `plans`, `subscriptions`, `subscription_events`, `plan_tests`, `invoices`, `payment_refs`, `usage_counters` |
| آزمون/بانک (۵) | `tests`, `test_params`, `test_items`, `test_norms`, `test_bands` |
| ارجاع/مراجع (۷) | `clients`, `tags`, `client_tag_map`, `client_consents`, `registrations`, `assignments`, `qr_codes` |
| اجرا (۴) | `assessment_sessions`, `session_items`, `session_events`, `monitor_snapshots` |
| نتیجه/انتشار (۸) | `scores`, `validity_indices`, `session_summary`, `reports`, `report_reviews`, `report_shares`, `report_verifications`, `client_param_history` |
| محتوا/قالب (۲) | `content_blocks`, `report_templates` |

اسکیمای کامل با ستون‌ها و کلیدها: `docs/02-DB-SCHEMA.md` (با `node tools/gen-schema-doc.js` از
`app/database/migrations/*.sql` تولید شده — منبع حقیقت همان فایل‌هاست).
قاعدهٔ مهاجرت: فقط **افزودن** (جدول/ستون/ایندکس) با `IF NOT EXISTS` روی
`CREATE TABLE`، و ستون جدید nullable یا دارای `DEFAULT` — تا اجرای دوباره
روی دیتابیس پرخطا نشود.

## ۸) هم‌زمانی، صف، بی‌درروندی

- **بدون WebSocket**: مرجع هر چند ثانیه `POST /p/api/state` می‌زند؛ پاسخِ
  نشسته‌شده در `localStorage` می‌ماند و با backoff دوباره ارسال می‌شود
  (سناریوی قطعی ۴۵ ثانیه در `tools/e2e.js` پوشش داده شده).
- **idempotency**: هر پاسخ با کلید `(session_id, item_code)` یک‌بار ثبت می‌شود؛
  تکرارِ همان پاسخ مقدار جدید نمی‌سازد.
- **کرون**: `jobs.js` تنها راه «کار پس‌زمینه» است؛ هر کار `try/catch` مستقل دارد
  و نتیجه در جدول `jobs` ثبت می‌شود. اجرای هم‌زمان دو cron خطرناک نیست.
- **کش**: `src/core/config.js` تنظیمات را کش می‌کند؛ نوشتنِ تنظیمات کش را
  باطل می‌کند. کش‌های محلی در `data/cache`.

## ۹) تنظیمات و وضعیت روی دیسک

| مسیر | محتوا |
| --- | --- |
| `config/app.json` | تنظیمات برنامه (نوشتهٔ ویزارد؛ در ZIP نیست) |
| `config/secret.json` | کلید امضا/رمزنگاری، رمز دیتابیس، cron token (حالت `0600`) |
| `config/recovery-token.txt` | توکن کرون و مسیر بازیابی |
| `config/app.example.json` | نمونهٔ کامل با توضیح کلیدها |
| `data/logs/` | `app-YYYY-MM-DD.log`, `error-YYYY-MM-DD.log` (چرخش روزانه) |
| `data/exports/` | CSV/XLSX صف‌شده |
| `data/uploads/` | لوگو/پیوست مرکز |
| `data/cache/` | کش موقت |

متغیرهای محیطی: `PORT`, `APP_ENV`, `LOG_LEVEL`, `CRON_TOKEN`, `XSES_ROOT`
(اولویت بر `config/app.json`).

## ۱۰) تصمیم‌های معماری (ADR)

| # | تصمیم | چرا | جایگزین‌های ردشده |
| --- | --- | --- | --- |
| 1 | روتر سبک روی `http` Node | هاست اشتراکی؛ بدون npm build؛ ردپای وابستگی صفر | Express/Fastify/Koa — لایه‌ای که مزیتی روی این مقیاس ندارد و نصب بدون SSH را شکننده می‌کند |
| 2 | CommonJS، بدون TypeScript/Bundler | اجرای مستقیم `node app.js` روی Passenger | Vite/Rollup/TS — نیاز به build stage که روی هاست ممکن نیست |
| 3 | MySQL/MariaDB، بدون ORM | DDL خوانا در `migrations/*.sql`، phpMyAdmin در دسترس مشتری | Sequelize/Prisma — Prisma به native binary نیاز دارد |
| 4 | scrypt (N=32768, r=8, p=1) از `node:crypto` | memory-hard، بدون وابستگی | bcrypt/argon2 — native module، نصب روی cPanel ناممکن/ شکننده |
| 5 | `qrcode-generator` (JS خالص) برای QR | بدون canvas/native | `qrcode` npm — وابستگی به canvas |
| 6 | بانک آیتم درون‌کد + سید دیتابیس | ۲۹۵ آیتم، قابل بازرسی، مهاجرت‌پذیر؛ ویرایش با `tools/neo-import.js` | بانک فقط در DB — ریسک هم‌زمانی نسخه و نسخه‌بندی |
| 7 | polling + صف سمت کلاینت | بدون WebSocket روی LiteSpeed اشتراکی | WebSocket — روی این هاست‌ها پشتیبانی نمی‌شود |
| 8 | گزارش به‌صورت اسنپ‌شات JSON یخ‌زده | قابل‌ممیزی، تفسیر تاریخ‌مند، چاپ پایدار | تولید لحظه‌ای از فرمول جاری |
| 9 | تقویم جلالی در `core/ids.js` | حذف وابستگی؛ رفتار قابل‌تست | `jalaali-js` — بررسی‌شده و الگوریتم کپی/بازنویسی شد (تطبیق ۷۳٬۴۱۴ روز، ۰ اختلاف) |
| 10 | چنداجارگی با گلوینگ `center_id` در کوئری + `assertScoped` | خطای انسانی در فیلتر، زمان اجرا لو می‌رود | فیلتر اختیاری در لایهٔ سرویس |
| 11 | سقف اشتراک در مسیر نوشتن، نه کرون | «در همان لحظه» بودنِ قطع سرویس شرط پذیرش است | بررسی دوره‌ای |

## ۱۱) نقطه‌های توسعه

**آزمون جدید** (مثلاً MBTI یا اضطراب): ۱) جدول `tests` + `test_params` ۲) بانک در
یک فایل `src/domain/<bank>.js` با همان شکل `ITEMS` (شامل `keying ±1`, `mirror`)
۳) `validity` و `narratives` در صورت نیاز ۴) سید در `database/seeds/`
۵) `tests.version` و دروازهٔ `node tools/readability.js`.

**نقش جدید**: `src/modules/access.js` (مفاهیم اجازه) → `meta.roles` در ثبت مسیر
→ منو در `src/views/layout.js` → تست ایزولاسیون در `tests/http-smoke.js`.
هر تغییر دسترسی **باید** یک بررسی تازه در smoke داشته باشد.

**درگاه پرداخت**: `src/services/gateway.js` الگوی «سازندهٔ بی‌نام + `enabled`»
را نشان می‌دهد؛ callback را به‌صورت `POST` با امضا و idempotent بنویسید و رویداد
را در `payment_refs` + `subscription_events` ثبت کنید.

## ۱۲) محدودیت‌های شناخته‌شده

- یک پروسه: روی ترافیک بالاتر از ~۵۰ جلسهٔ هم‌زمان به چند Application root
  یا VPS نیاز دارید (مقادیر `PassengerMaxPoolSize` را ببینید).
- نرم‌سنجی a/b مقادیر الگو هستند؛ بدون صحنه‌آزمایی ایرانی، صدک/باند را برای
  تصمیم بالینی استفاده نکنید (ابزار `tools/calibrate.js` در نقشه راه است).
- پیامک/ایمیل و درگاه پرداخت به‌صورت پیش‌فرض خاموش‌اند (`enabled:false`).
- صف خروجی/کرون به cron وابسته است؛ اگر cron قطع باشد گزارش‌های صف‌شده
  تولید نمی‌شوند و نشست‌های رهاشده بسته نمی‌شوند.
