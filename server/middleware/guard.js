'use strict';
/** میدل‌ورهای حفاظتی: احراز، نقش، دامنه مرکز، لاگ دسترسی */
const cfg = require('../config');
const db = require('../db');
const A = require('../lib/auth');
const U = require('../lib/util');

function clientIp(req) {
  const h = req.headers['x-forwarded-for'];
  if (h) return String(h).split(',')[0].trim();
  return req.ip || (req.connection && req.connection.remoteAddress) || '';
}
function ipHash(req) { return U.hmacShort(cfg.get().secret, 'ip:' + clientIp(req), 16); }
function deviceFp(req) {
  const ua = String(req.headers['user-agent'] || '');
  const lang = String(req.headers['accept-language'] || '');
  return U.hmacShort(cfg.get().secret, 'dev:' + ua + '|' + lang, 20);
}

/** ورود کارمند (سوپر/مرکز) */
function requireAuth(req, res, next) {
  const c = cfg.get();
  const t = req.cookies && req.cookies[c.sessionCookieName];
  const payload = t ? A.verifyToken(t) : null;
  if (!payload) { const e = new Error('برای ادامه وارد شوید.'); e.http = 401; e.code = 'E_AUTH'; throw e; }
  req.auth = payload; // { uid, role, center_id, name }
  if (!A.checkCsrf(req) && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const e = new Error('توکن CSRF نامعتبر یا منقضی است. صفحه را تازه‌سازی کنید.'); e.http = 403; e.code = 'E_CSRF'; throw e;
  }
  next();
}
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      const e = new Error('سطح دسترسی شما اجازه این عملیات را ندارد.'); e.http = 403; e.code = 'E_FORBIDDEN'; throw e;
    }
    next();
  };
}
/** دامنه: سوپرادمین با ?center_id دلخواه، پرسنل فقط مرکز خودش */
function resolveCenter(req, res, next) {
  if (!req.auth) return next();
  if (req.auth.role === 'super_admin') {
    const q = Number(req.query.center_id || (req.body && req.body.center_id) || 0);
    req.centerId = q || req.auth.center_id || null;
    req.allCenters = !q;
  } else {
    req.centerId = req.auth.center_id;
    req.allCenters = false;
  }
  if (!req.centerId && req.path !== '/overview') {
    const e = new Error('مرکز مشخص نیست.'); e.http = 400; e.code = 'E_SCOPE'; throw e;
  }
  next();
}

// ---------- audit ----------
async function audit(req, action, entity, entityId, meta) {
  try {
    await db.audit_log.insert({
      center_id: req.centerId || (req.auth && req.auth.center_id) || null,
      actor_id: req.auth ? req.auth.uid : null,
      actor_role: req.auth ? req.auth.role : 'guest',
      actor_name: req.auth ? req.auth.name : 'مهمان',
      action, entity, entity_id: entityId != null ? String(entityId) : null,
      meta: meta || null, ip_hash: ipHash(req), at: U.nowSql(),
    });
  } catch (e) { /* لاگ نباید جریان اصلی را بشکند */ }
}

/** بررسی وضعیت مرکز/اشتراک برای عملیات نوشتن */
async function requireActiveCenter(req, res, next) {
  if (!req.centerId) return next();
  const c = await db.centers.findOne({ where: { id: req.centerId } });
  if (!c) { const e = new Error('مرکز یافت نشد.'); e.http = 404; e.code = 'E_NOTFOUND'; throw e; }
  if (c.status === 'suspended') { const e = new Error('مرکز معلق است. با پشتیبانی تماس بگیرید.'); e.http = 403; e.code = 'E_SUSPENDED'; throw e; }
  req.center = c;
  next();
}

module.exports = { requireAuth, requireRole, resolveCenter, requireActiveCenter, audit, clientIp, ipHash, deviceFp };
