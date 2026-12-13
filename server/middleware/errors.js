'use strict';
/** خطاهای یکنواخت + هندلر نهایی + هدرهای امنیتی */
function notFound(req, res) {
  if (req.path.startsWith('/api/')) return res.status(404).json({ ok: false, error: 'مسیر یافت نشد', code: 'E_NOTFOUND' });
  res.status(404).send(plain('404', 'صفحه یا مسیر درخواستی یافت نشد.'));
}
function plain(code, msg) {
  return '<!doctype html><html dir="rtl" lang="fa"><meta charset="utf-8"><title>' + code + '</title>' +
    '<body style="font-family:Tahoma,sans-serif;background:#0f172a;color:#e2e8f0;padding:40px;text-align:center">' +
    '<h1>' + code + '</h1><p>' + msg + '</p><p><a style="color:#7dd3fc" href="/">بازگشت به خانه</a></p></body></html>';
}
function handler(err, req, res, next) { // eslint-disable-line no-unused-vars
  const http = err.http || (err.code === 'E_VALIDATION' ? 422 : 500);
  if (http >= 500) {
    const logger = require('../lib/logger');
    logger.error('unhandled ' + req.method + ' ' + req.path, { msg: err.message, stack: (err.stack || '').split('\n').slice(0, 4).join(' | ') });
  }
  if (req.path.startsWith('/api/') || req.accepts(['html', 'json']) === 'json') {
    return res.status(http).json({
      ok: false, error: (http >= 500 && !isDev()) ? 'خطای داخلی سرور' : err.message,
      code: err.code || 'E_INTERNAL', field: err.field,
    });
  }
  res.status(http).send(plain(String(http), err.message || 'خطا در پردازش درخواست.'));
}
function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=(), clipboard-write=()');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; " +
    "script-src 'self'; font-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'");
  if (A.isSecure()) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}
const A = require('../lib/auth');
function isDev() { try { return require('../config').get().env === 'dev'; } catch (e) { return false; } }
module.exports = { notFound, handler, securityHeaders, plain };
