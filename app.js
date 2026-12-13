'use strict';
/**
 * نقطه‌ی ورود. قبل از نصب: فقط ویزارد /install فعال است.
 * بعد از نصب (وجود storage/installed.lock): اپ اصلی بدون نیاز به ری‌استارت بارگذاری می‌شود.
 */
const path = require('path');
const express = require('express');
const { loadEnv, isInstalled } = require('./src/config');

loadEnv();

let mainApp = null;

function buildInstallerApp() {
  const helmet = require('helmet');
  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'], objectSrc: ["'none'"], frameAncestors: ["'none'"], formAction: ["'self'"],
      },
    },
  }));
  app.use(express.static(path.join(__dirname, 'public')));
  const { installerRouter } = require('./src/routes/installer');
  app.use('/install', installerRouter());
  app.get('/', (req, res) => res.redirect('/install'));
  app.use((req, res) => res.redirect('/install'));
  return app;
}

function buildMainApp() {
  const session = require('express-session');
  const helmet = require('helmet');
  const MySQLStore = require('express-mysql-session')(session);
  const { config } = require('./src/config');
  const { loadUser, csrfLocal, csrfProtect, flashLocal } = require('./src/middleware/auth');
  const c = config();

  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  app.locals.f = require('./src/utils/format');
  app.disable('x-powered-by');
  if (c.trustProxy) app.set('trust proxy', 1);

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        baseUri: ["'self'"],
      },
    },
  }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(express.json({ limit: '10kb' }));
  app.use(express.static(path.join(__dirname, 'public'), { maxAge: c.isProduction ? '7d' : 0 }));

  const store = new MySQLStore({
    host: c.db.host,
    port: c.db.port,
    user: c.db.user,
    password: c.db.password,
    database: c.db.database,
    createDatabaseTable: true,
    clearExpired: true,
    checkExpirationInterval: 15 * 60 * 1000,
    expiration: 8 * 60 * 60 * 1000,
  });
  app.use(session({
    name: 'xses.sid',
    secret: c.sessionSecret,
    store,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: c.isProduction && (c.appUrl.startsWith('https') || c.trustProxy),
      maxAge: 8 * 60 * 60 * 1000,
    },
  }));

  app.use(csrfLocal);
  app.use(flashLocal);
  app.use(loadUser);
  app.use(csrfProtect);

  app.use(require('./src/routes/auth').authRouter());
  app.use('/admin', require('./src/routes/admin').adminRouter());
  app.use('/center', require('./src/routes/center').centerRouter());
  app.use('/t', require('./src/routes/client').clientRouter());

  app.use((req, res) => res.status(404).render('error', { title: 'صفحه پیدا نشد', message: 'نشانی واردشده معتبر نیست.' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error('[error]', err && err.stack ? err.stack : err);
    if (err && err.type === 'entity.too.large') {
      return res.status(413).render('error', { title: 'درخواست بزرگ', message: 'حجم درخواست بیش از حد است.' });
    }
    if (err && err.code === 'BAD_SESSION_STORE') {
      return res.status(500).render('error', { title: 'خطای سشن', message: 'اتصال به پایگاه داده برای سشن برقرار نیست.' });
    }
    const status = err && err.status && err.status < 600 ? err.status : 500;
    res.status(status).render('error', {
      title: status === 500 ? 'خطای داخلی' : 'خطا',
      message: err && err.expose ? err.message : 'مشکلی پیش آمد. لطفاً دوباره تلاش کنید.',
    });
  });
  return app;
}

const root = express();
root.use((req, res, next) => {
  if (!isInstalled()) return buildInstallerApp()(req, res, next);
  if (!mainApp) mainApp = buildMainApp();
  return mainApp(req, res, next);
});

// Passenger (cPanel «Setup Node.js App») مقدار PORT را تعیین می‌کند؛ در تست‌ها NO_LISTEN=1.
if (!process.env.NO_LISTEN) {
  const target = process.env.PORT || 3000;
  root.listen(target, () => {
    console.log(`xses listening on ${target}`);
  });
}

module.exports = { root, buildMainApp, buildInstallerApp };
