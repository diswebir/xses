'use strict';
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('hex');
}

function hashPassword(pw) {
  return bcrypt.hashSync(pw, 12);
}

function verifyPassword(pw, hash) {
  return bcrypt.compareSync(pw, hash);
}

// CSRF برای فرم‌های داخل سشن
function ensureCsrf(req) {
  if (!req.session.csrf) req.session.csrf = randomToken(24);
  return req.session.csrf;
}

function checkCsrf(req, res, next) {
  const sent = req.body && req.body._csrf;
  if (!sent || !req.session || sent !== req.session.csrf) {
    return res.status(403).render('error', { title: 'خطای امنیتی', message: 'نشست شما منقضی شده است. صفحه را دوباره باز کنید.' });
  }
  next();
}

// هدرهای امنیتی پایه (بدون وابستگی اضافه)
function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'");
  next();
}

module.exports = { randomToken, hashPassword, verifyPassword, ensureCsrf, checkCsrf, securityHeaders };
