'use strict';

/**
 * ابزارهای HTTP
 * ---------------------------------------------------
 * - جعبه‌ابزار پاسخ (JSON و HTML)، خطای قابل نمایش، CSRF توکن با اثر انگشت نشست
 * - helpers قالب: اعداد فارسی، تاریخ شمسی، درصد، کلاس‌های UI
 */

const crypto = require('crypto');

class AppError extends Error {
  constructor(message, status = 400, code = 'BAD_REQUEST', details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.expose = true;
  }
}

class NotFoundError extends AppError {
  constructor(message = 'صفحه یا منبع مورد نظر یافت نشد.') {
    super(message, 404, 'NOT_FOUND');
  }
}

class ForbiddenError extends AppError {
  constructor(message = 'شما به این بخش دسترسی ندارید.') {
    super(message, 403, 'FORBIDDEN');
  }
}

class UnauthorizedError extends AppError {
  constructor(message = 'برای دسترسی به این بخش ابتدا وارد شوید.') {
    super(message, 401, 'UNAUTHORIZED');
  }
}

class ValidationError extends AppError {
  constructor(message = 'اطلاعات وارد شده معتبر نیست.', details = null) {
    super(message, 422, 'VALIDATION', details);
  }
}

class ConflictError extends AppError {
  constructor(message = 'این عملیات با وضعیت فعلی سیستم سازگار نیست.', code = 'CONFLICT') {
    super(message, 409, code);
  }
}

/** نرمال‌سازی عدد فارسی/عربی به لاتین */
function toLatinDigits(str) {
  return String(str ?? '')
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
}

/** به عدد صحیح */
function intOr(value, fallback = 0) {
  const n = parseInt(toLatinDigits(value), 10);
  return Number.isFinite(n) ? n : fallback;
}

/** پاکسازی کلی ورودی رشته‌ای */
function cleanStr(value, maxLen = 500) {
  if (value === undefined || value === null) return '';
  return String(value).replace(/\u0000/g, '').trim().slice(0, maxLen);
}

/** نرمال‌سازی و اعتبارسنجی موبایل ایرانی */
function normalizeMobile(value) {
  let v = toLatinDigits(String(value || '')).replace(/[\s\-()+]/g, '');
  if (v.startsWith('0098')) v = v.slice(4);
  if (v.startsWith('98') && v.length === 12) v = v.slice(2);
  if (!v.startsWith('0')) v = '0' + v;
  return v;
}

function isValidMobile(value) {
  return /^09\d{9}$/.test(normalizeMobile(value));
}

/** اعتبارسنجی کد ملی ایران */
function isValidNationalId(value) {
  const v = toLatinDigits(String(value || '')).replace(/\D/g, '');
  if (!/^\d{10}$/.test(v)) return false;
  if (/^(\d)\1{9}$/.test(v)) return false;
  const check = Number(v[9]);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(v[i]) * (10 - i);
  const rem = sum % 11;
  return rem < 2 ? check === rem : check === 11 - rem;
}

/** ماسک امن شماره موبایل */
function maskMobile(value) {
  const v = normalizeMobile(value);
  if (v.length !== 11) return value || '';
  return v.slice(0, 4) + '***' + v.slice(7);
}

/**
 * ساخت توکن CSRF با اثر انگشت مسیر + نشست (بدون نیاز به ذخیره در نشست)
 * @param {string} secret
 * @param {string} sessionFingerprint
 */
function makeCsrf(secret, sessionFingerprint) {
  const nonce = crypto.randomBytes(12).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(nonce + '|' + sessionFingerprint).digest('base64url');
  return nonce + '.' + sig;
}

function verifyCsrf(token, secret, sessionFingerprint) {
  if (!token || typeof token !== 'string') return false;
  const [nonce, sig] = token.split('.');
  if (!nonce || !sig) return false;
  const expected = crypto.createHmac('sha256', secret).update(nonce + '|' + sessionFingerprint).digest('base64url');
  const a = Buffer.from(String(sig));
  const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** توکن اثر انگشت نشست (برای CSRF) */
function sessionFingerprint(req) {
  if (!req.session) return 'anon';
  if (!req.session.csrfSeed) req.session.csrfSeed = crypto.randomBytes(18).toString('base64url');
  return req.session.csrfSeed;
}

/** پاسخ JSON استاندارد */
function jsonOk(res, data = null, meta = null) {
  return res.json({ ok: true, data, meta });
}

function jsonErr(res, status, message, code = 'ERROR', details = null) {
  return res.status(status).json({ ok: false, error: { message, code, details } });
}

/** پاکسازی/اعتبارسنجی بازگشت به مسیر داخلی (امنیت open-redirect) */
function safeReturnTo(value, fallback = '/') {
  if (!value || typeof value !== 'string') return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return fallback;
  return value;
}

/** IP واقعی کلاینت با در نظر گرفتن پراکسی */
function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) return String(forwarded).split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || req.ip || '';
}

/** User-Agent خلاصه */
function shortUa(ua) {
  if (!ua) return '';
  return String(ua).slice(0, 300);
}

module.exports = {
  AppError,
  NotFoundError,
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
  ConflictError,
  toLatinDigits,
  intOr,
  cleanStr,
  normalizeMobile,
  isValidMobile,
  isValidNationalId,
  maskMobile,
  makeCsrf,
  verifyCsrf,
  sessionFingerprint,
  jsonOk,
  jsonErr,
  safeReturnTo,
  clientIp,
  shortUa,
};
