'use strict';
// نقطه ورود: برای cPanel (Setup Node.js App) همین فایل را Startup File قرار دهید.
const { createApp, bootDb } = require('./src/app');

(async () => {
  try {
    await bootDb();
  } catch (e) {
    console.error('Database connection failed:', e.message);
  }
  const app = createApp();
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => console.log(`Server listening on ${port}`));
})();
