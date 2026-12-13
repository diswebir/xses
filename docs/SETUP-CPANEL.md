# نصب روی cPanel (بدون SSH)

1. **دیتابیس**: cPanel → *MySQL® Databases* → یک دیتابیس و یک کاربر بسازید، کاربر را با دسترسی ALL به دیتابیس وصل کنید. نام کامل (با پیشوند) و رمز را یادداشت کنید.
2. **فایل‌ها**: زیپ `psych-platform-installer-*.zip` را در *File Manager* در پوشه‌ای خارج از `public_html` (مثلاً `~/psych-platform`) استخراج کنید. (اگر در `public_html` باشد، پوشه `config` عمومی می‌شود؛ توصیه نمی‌شود.)
3. **Node.js App**: cPanel → *Setup Node.js App* → *Create Application*:
   - Node.js version: ۱۸ یا بالاتر
   - Application mode: Production
   - Application root: `psych-platform`
   - Application URL: دامنه/زیردامنه دلخواه
   - Application startup file: `server.js`
   - ذخیره، سپس *Run NPM Install* (اگر پوشه `node_modules` در زیپ باشد، لازم نیست).
4. **Start/Restart** را بزنید و آدرس سایت را باز کنید؛ به‌صورت خودکار به `/install` می‌روید.
5. ویزارد را کامل کنید: بررسی محیط ← تست اتصال MySQL ← نام دیتابیس/کاربر/رمز ← مدیر کل. «نصب» جداول را می‌سازد و اتصال را ذخیره می‌کند.
6. پس از نصب، پوشه `config/install.lock` ساخته می‌شود و `/install` غیرفعال می‌شود.
7. ورود به `/login` با ایمیل و رمز مدیر کل؛ سپس بسته بسازید و مرکز اضافه کنید.

### نکات
- SSL/HTTPS را از AutoSSL cPanel فعال کنید (کوکی‌ها در حالت HTTPS ایمن می‌شوند).
- پشتیبان‌گیری: جداول MySQL را از *phpMyAdmin* هفتگی export کنید.
- برای تغییر متغیرها می‌توانید در Setup Node.js App متغیرهای `DB_HOST`، `DB_NAME`، `DB_USER`، `DB_PASSWORD`، `SESSION_SECRET`، `BASE_URL` را تعریف کنید.
- اگر ساخت QR آدرس `localhost` نشان داد، در ویزارد یا `config/app.json` مقدار `baseUrl` را روی آدرس عمومی سایت قرار دهید.
