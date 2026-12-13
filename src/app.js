/**
 * XSES - Express application factory
 * Multi-tenant SaaS: every request is scoped by JWT role (super_admin / center_admin / receptionist / candidate)
 * Centers are isolated by center_id on every table.
 */

const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const { query, testConnection } = require('../config/db');

const installRouter = require('./routes/install');
const authRouter = require('./routes/auth');
const adminRouter = require('./routes/admin');
const centerRouter = require('./routes/center');
const receptionistRouter = require('./routes/receptionist');
const testRouter = require('./routes/test');

function createApp() {
  const app = express();

  app.set('trust proxy', true);
  app.set('views', path.join(__dirname, 'views'));
  app.set('view engine', 'ejs');

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser(process.env.COOKIE_SECRET || 'xses-dev-secret-change-me'));
  app.use('/public', express.static(path.join(__dirname, '../public')));

  // -------------------------------------------------------------------------
  // Installation gate
  // -------------------------------------------------------------------------
  let installedCache = null;
  let installedCacheTs = 0;

  async function isInstalled() {
    const now = Date.now();
    if (installedCache !== null && now - installedCacheTs < 5000) {
      return installedCache;
    }
    try {
      const row = await query(
        "SELECT `value` FROM `settings` WHERE `key` = 'installed' LIMIT 1"
      ).catch(() => null);
      installedCache = !!(row && row.value === '1');
      installedCacheTs = now;
      return installedCache;
    } catch (e) {
      installedCache = false;
      installedCacheTs = now;
      return false;
    }
  }

  app.use(async (req, res, next) => {
    req.installed = await isInstalled();
    if (!req.installed) {
      // Allow installer, static assets and favicon only
      if (
        req.path.startsWith('/install') ||
        req.path.startsWith('/public') ||
        req.path === '/favicon.ico'
      ) {
        return next();
      }
      return res.redirect('/install');
    }
    next();
  });

  // -------------------------------------------------------------------------
  // Authentication (JWT in httpOnly cookies)
  // -------------------------------------------------------------------------
  function generateTokens(user) {
    const access = jwt.sign(
      { sub: user.id, role: user.role, centerId: user.center_id || null, username: user.username },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_ACCESS_TTL || '15m' }
    );
    const refresh = jwt.sign(
      { sub: user.id, role: user.role },
      process.env.JWT_REFRESH_SECRET,
      { expiresIn: process.env.JWT_REFRESH_TTL || '7d' }
    );
    return { access, refresh };
  }

  function setTokenCookies(res, access, refresh) {
    const isSecure = process.env.NODE_ENV === 'production';
    res.cookie('access_token', access, {
      httpOnly: true,
      secure: isSecure,
      sameSite: 'lax',
      maxAge: 15 * 60 * 1000,
      path: '/'
    });
    res.cookie('refresh_token', refresh, {
      httpOnly: true,
      secure: isSecure,
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: '/'
    });
  }

  function clearTokenCookies(res) {
    res.clearCookie('access_token', { path: '/' });
    res.clearCookie('refresh_token', { path: '/' });
  }

  async function authenticate(req, res, next) {
    const access = req.cookies.access_token;
    const refresh = req.cookies.refresh_token;
    let decoded = null;

    if (access) {
      try {
        decoded = jwt.verify(access, process.env.JWT_SECRET);
        req.user = decoded;
        return next();
      } catch (e) {
        // access expired or invalid -> try refresh rotation
      }
    }

    if (refresh) {
      try {
        decoded = jwt.verify(refresh, process.env.JWT_REFRESH_SECRET);
        const row = await query(
          'SELECT id, username, email, role, center_id, is_active FROM users WHERE id = ? LIMIT 1',
          [decoded.sub]
        );
        if (row.length === 0 || !row[0].is_active) {
          clearTokenCookies(res);
          return res.status(401).json({ error: 'session_invalid' });
        }
        const user = row[0];
        const tokens = generateTokens(user);
        setTokenCookies(res, tokens.access, tokens.refresh);
        req.user = {
          sub: user.id,
          role: user.role,
          centerId: user.center_id,
          username: user.username
        };
        return next();
      } catch (e) {
        clearTokenCookies(res);
        return res.status(401).json({ error: 'session_expired' });
      }
    }

    req.user = null;
    next();
  }

  function requireAuth(redirectToLogin = true) {
    return (req, res, next) => {
      if (!req.user) {
        if (redirectToLogin && req.accepts('html')) {
          return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl || '/'));
        }
        return res.status(401).json({ error: 'auth_required' });
      }
      next();
    };
  }

  function requireRole(...roles) {
    return (req, res, next) => {
      if (!req.user) {
        return res.status(401).json({ error: 'auth_required' });
      }
      if (!roles.includes(req.user.role)) {
        if (req.accepts('html')) {
          return res.status(403).render('error', { message: 'دسترسی مجاز نیست', user: req.user });
        }
        return res.status(403).json({ error: 'forbidden' });
      }
      next();
    };
  }

  // Tenant scoping: attach helper to build center-filtered queries
  app.use((req, res, next) => {
    req.tenantClause = () => {
      if (req.user && req.user.role === 'super_admin') return { sql: '', params: [] };
      if (req.user && req.user.centerId) {
        return { sql: ' WHERE center_id = ?', params: [req.user.centerId] };
      }
      return { sql: ' WHERE 1 = 0', params: [] }; // no access
    };
    req.userId = () => (req.user ? req.user.sub : null);
    next();
  });

  // Expose auth helpers to routes
  app.locals.generateTokens = generateTokens;
  app.locals.setTokenCookies = setTokenCookies;
  app.locals.clearTokenCookies = clearTokenCookies;

  // -------------------------------------------------------------------------
  // Routes
  // -------------------------------------------------------------------------
  app.use('/install', installRouter);
  app.use(authRouter);
  app.use('/admin', requireAuth(), requireRole('super_admin'), adminRouter);
  app.use('/center', requireAuth(), requireRole('super_admin', 'center_admin', 'receptionist'), centerRouter);
  app.use('/receptionist', requireAuth(), requireRole('super_admin', 'center_admin', 'receptionist'), receptionistRouter);
  app.use('/test', testRouter);
  app.use('/reports', requireAuth(), reportsRouter);

  // Root redirect
  app.get('/', (req, res) => {
    if (!req.user) return res.redirect('/login');
    if (req.user.role === 'super_admin') return res.redirect('/admin/dashboard');
    return res.redirect('/center/dashboard');
  });

  // 404
  app.use((req, res) => {
    if (req.accepts('html')) {
      return res.status(404).render('error', { message: 'صفحه یافت نشد', user: req.user });
    }
    res.status(404).json({ error: 'not_found' });
  });

  // Error handler
  app.use((err, req, res, next) => {
    console.error('[xses] Error:', err);
    if (req.accepts('html')) {
      return res.status(500).render('error', { message: 'خطای سیستمی', user: req.user });
    }
    res.status(500).json({ error: 'internal_error' });
  });

  return app;
}

module.exports = createApp;
