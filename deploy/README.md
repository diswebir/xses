# پوشه deploy — مثال‌های راه‌اندازی

| فایل | کاربرد |
|---|---|
| `htaccess.public_html.example` | نمونه Apache config برای نصب داخل `public_html` (بستن `data/`، فشرده‌سازی، هدر امنیتی) |
| `node-env.example` | نمونه متغیرهای محیطی برای بخش Environment Variables در cPanel (هم‌محتوا با `.env.example` ریشه) |
| `backup.sh.example` | اسکریپت بکاپ (mysqldump + کپی پوشه data) — برای هاستی که SSH/CRM cron دارد |

## cPanel — Setup Node.js App
- Application startup file: `app.js`
- Node.js version: ۱۸ یا ۲۰
- Application root: پوشه‌ای که محتوای بسته نصب (`razi-deploy-*`) در آن extract شده است
- Environment: `RAZI_ENV=production` (+ موارد `node-env.example` در صورت نیاز)

## ترتیب درست راه‌اندازی
۱) extract بسته → ۲) ساخت اپ Node و restart → ۳) باز کردن `/install` → ۴) ساخت مراکز و حساب کارکنان → ۵) فعال‌کردن HTTPS و کوکی امن.

## عیب‌یابی سریع
- `node scripts/diagnose.js` (خروج ۰ = سالم، ۱ = هشدار، ۲ = خطا)
- انتهای `data/logs/app.log` برای stack trace خطاهای ۵۰۰
- `GET /api/public/info` اگر JSON داد، اپ بالا است و مشکل از پروکسی/دامنه است
