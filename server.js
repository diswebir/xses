#!/usr/bin/env node
'use strict';

/**
 * RavanSanj — نقطه ورود برنامه
 * =====================================================================
 * اجرای مستقیم:   node server.js
 * روی cPanel:    از «Setup Node.js App» → Application startup file = server.js
 *
 * متغیرهای محیطی مهم:
 *   PORT            پورت (cPanel مقدار را خودش می‌دهد)
 *   NODE_ENV        production
 *   DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME
 *   APP_URL         دامنه کامل (مثلاً https://example.com)
 *   SESSION_SECRET  اختیاری (در صورت نبود، در config ذخیره می‌شود)
 *
 * اگر هنوز نصب نشده باشد، برنامه بالا می‌آید و همه مسیرها به /install هدایت
 * می‌شوند تا ویزارد نصب اجرا شود.
 */

const fs = require('fs');
const path = require('path');

const config = require('./config');
const db = require('./src/db');

// ساخت پوشه‌های ضروری
for (const dir of ['storage', 'storage/logs', 'storage/uploads', 'storage/tmp']) {
  try {
    fs.mkdirSync(path.join(__dirname, dir), { recursive: true });
  } catch (e) {
    /* ignore */
  }
}

// اطمینان از وجود کلیدهای نشست/امنیتی
config.ensureSecrets();

const { createApp } = require('./src/app');
const { isInstalled } = require('./src/routes/install');

async function main() {
  const app = createApp();

  // اگر نصب شده، اتصال دیتابیس را برقرار کن
  if (isInstalled()) {
    try {
      await db.connect();
      await db.get().health();
      // eslint-disable-next-line no-console
      console.log('[db] connected to MySQL');
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('[db] connection failed:', e.message);
      // eslint-disable-next-line no-console
      console.error('بررسی کنید storage/config.json یا متغیرهای محیطی DB_* صحیح باشند.');
      process.exit(1);
    }
  } else {
    // eslint-disable-next-line no-console
    console.log('[install] پلتفرم نصب نشده است — به /install هدایت می‌شود.');
  }

  const port = Number(process.env.PORT || config.port || 3000);
  const host = process.env.HOST || config.host || '0.0.0.0';
  const server = app.listen(port, host, () => {
    // eslint-disable-next-line no-console
    console.log(`[server] RavanSanj v${config.app.version} listening on http://${host}:${port}`);
    if (!isInstalled()) console.log(`[server] اجرای ویزارد نصب: http://localhost:${port}/install`);
  });

  // خاموشی تمیز
  const shutdown = async (signal) => {
    // eslint-disable-next-line no-console
    console.log(`[server] ${signal} received, shutting down...`);
    server.close(async () => {
      try {
        await db.disconnect();
      } catch (e) {
        /* ignore */
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 10000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error('[fatal]', e);
  process.exit(1);
});
