# XSES

**سامانهٔ چندمستأجر آزمون‌های روان‌شناختی** — مخصوص هاست‌های اشتراکی cPanel.
بدون Express، بدون Docker، بدون SSH، بدون وابستگی native.

- موتور **CAT** (آزمون سازگار) با مدل دوپارامتری لوژستیک (2PL) روی بانک ۲۹۵ آیتمی NEO-PI-R بازنگارش‌شده
- گزارش ۵ دامنه + ۳۰ زیرمقیاس + نمره T + صدک + SE + تفسیر فارسی + نمودار، چاپ A4 راست‌به‌چپ
- کنترل تقلب: QR یکبارمصرف، تأیید OTP، ردپای محیطی (خروج تب/کپی/devtools)، چهار شاخص اعتبار
- مراکز، بسته‌ها، اشتراک و سقف جلسه؛ دفتر حسابرسی کامل
- تقویم جلالی بومی (بدون وابستگی خارجی)، اعداد فارسی، `Intl` اختیاری

## نصب روی هاست

1. `node tools/build-package.js && node tools/verify.js` → `dist/xses-cpanel-install.zip`
2. ZIP را در ریشهٔ اپلیکیشن cPanel استخراج کنید
3. **Setup Node.js App** → startup file = `app.js` → Restart
4. مرورگر: **`https://دامنه/install`** — ویزارد ۶ گامی همه‌چیز را می‌سازد

جزئیات، تصاویر مسیرها و جدول خطاها:
**[docs/INSTALL-FA.md](docs/INSTALL-FA.md)** · عملیات روزانه: **[docs/RUNBOOK-FA.md](docs/RUNBOOK-FA.md)** · کاربرها: **[docs/USER-GUIDE-FA.md](docs/USER-GUIDE-FA.md)**

## اجرا روی کامپیوتر

```bash
cd app
npm install                 # وابستگی: mysql2، qrcode-generator (در ZIP آماده است)
cp config/app.example.json config/app.json
cp config/secret.example.json config/secret.json
node app.js                 # http://localhost:3000  →  /install
```

یا با `npm start`. برای محیط توسعه: `npm run dev` (`APP_ENV=development`).

## ابزارها

| دستور | کار |
| --- | --- |
| `node tools/doctor.js` | بررسی سلامت در ۶ بخش: محیط اجرا، فایل‌ها، مجوز پوشه‌ها، پیکربندی، دیتابیس، موتور/رمزنگاری (`--quick --json --offline`) |
| `node tools/e2e.js` | چرخهٔ کامل آزمون روی دیتابیس درون‌حافظه‌ای |
| `node tools/simulate.js [جلسات] [حالت]` | روان‌سنجی: جلسات شبیه‌سازی‌شده با theta شناخته‌شده → MAE، پوشش facet، کشف جعل (پیش‌فرض ۲۰۰؛ برای انتشار: `node tools/simulate.js 5000`) |
| `node tools/readability.js` | دروازهٔ روان‌خوانی بانک (سقف واژه، «و»های پیاپی، واژهٔ جهت‌دار) |
| `node tools/neo-import.js --in items.csv --sql` | وارد کردن بانک اختصاصی/رسمی |
| `node tools/build-package.js` | ساخت `dist/xses-cpanel-install.zip` و `dist/xses-full.zip` |
| `node tools/verify.js` | دروازهٔ انتشار: CRC، UTF‑8، سینتکس، نشتی رمز، manifest |
| `node tests/http-smoke.js` | ۱۱۲ بررسی HTTP روی سرور زنده (۱۲ صفحهٔ منشی، ایزولاسیون مراکز، گزارش) |

## ساختار

```
app/          نرم‌افزار اجرایی ← همین داخل ZIP نصبی است
  app.js  server.js  .htaccess  package.json
  config/  database/{migrations,seeds}  data/{logs,cache,exports,uploads}
  src/{core,http,modules,domain,services,views}  public/{css,js,img}
docs/         00-PLAN + راهنماهای فارسی (INSTALL/RUNBOOK/USER-GUIDE)
tools/        بسته‌سازی، شبیه‌سازی، روان‌سنجی، عیب‌یابی
tests/        تست دود HTTP
dist/         بسته‌های ساخته‌شده (خارج از git)
```

## وضعیت و محدودیت‌ها

- بانک آیتم‌ها **بازنویسی‌شدهٔ** NEO-PI-R است (paraphrase) و جانشین نسخهٔ رسمی
  خریداری‌شده نیست؛ برای استفادهٔ بالینی/تحقیقاتی باید با هنجارهای بومی‌سازی‌شدهٔ نسخهٔ رسمی جایگزین شود.
- اعداد نرم‌سنجی (a, b) در `app/src/domain/neo-bank.js` مقادیر الگو هستند؛ برای استفادهٔ رسمی باید روی نمونهٔ ایرانی صحنه‌آزمایی و کالیبره شوند (ابزار `tools/calibrate.js` هنوز نوشته نشده).
- پرداخت کارت‌به‌کارت دستی است (درگاه متصل نشده). پیامک/ایمیل با تنظیمات
  `sms`/`mail` در `config/app.json` فعال می‌شوند.
- جزئیات فنی، تصمیم‌های معماری و نقشهٔ راه: `docs/00-PLAN.md` (§۱۶ فهرست کامل مدارک را می‌دهد).

مجوز: UNLICENSED — استفاده فقط با قرارداد.
