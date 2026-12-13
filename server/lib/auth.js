'use strict';
/** احراز هویت: هش رمز، JWT، کوکی، CSRF، قفل حساب */
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const cfg = require('../config');
const db = require('../db');
const U = require('./util');

const ROLES = ['super_admin', 'center_admin', 'staff'];

async function hashPass(p) { return bcrypt.hash(String(p), 10); }
async function checkPass(p, h) {
  if (!h) return false;
  try { return await bcrypt.compare(String(p), String(h)); } catch (e) { return false; }
}

function signToken(payload, ttlHours) {
  const c = cfg.get();
  return jwt.sign(payload, c.secret, { expiresIn: (ttlHours || c.jwtTtlHours) + 'h', issuer: 'razi' });
}
function verifyToken(token) {
  const c = cfg.get();
  try { return jwt.verify(token, c.secret, { issuer: 'razi' }); } catch (e) { return null; }
}

function setAuthCookie(res, token) {
  const c = cfg.get();
  res.cookie(c.sessionCookieName, token, {
    httpOnly: true, sameSite: 'lax', secure: isSecure(), maxAge: c.jwtTtlHours * 3600 * 1000, path: '/',
  });
}
function clearAuthCookie(res) {
  const c = cfg.get();
  res.clearCookie(c.sessionCookieName, { httpOnly: true, sameSite: 'lax', secure: isSecure(), path: '/' });
}
function setClientCookie(res, token, minutes) {
  const c = cfg.get();
  res.cookie(c.clientCookieName, token, {
    httpOnly: true, sameSite: 'lax', secure: isSecure(), maxAge: (minutes || 60) * 60000, path: '/',
  });
}
function isSecure() { const c = cfg.get(); return c.secureCookies === true || process.env.RAZI_SECURE_COOKIES === '1'; }

/** CSRF: مقدار تصادفی در کوکی غیر httpOnly + هدر هم‌نام (double submit) */
function ensureCsrf(req, res) {
  let v = req.cookies && req.cookies.razi_csrf;
  if (!v) { v = crypto.randomBytes(16).toString('hex'); res.cookie('razi_csrf', v, { sameSite: 'lax', secure: isSecure(), path: '/' }); }
  return v;
}
function checkCsrf(req) {
  const inCookie = req.cookies && req.cookies.razi_csrf;
  const inHeader = req.headers['x-csrf-token'];
  if (!inCookie || !inHeader) return false;
  return U.safeEq(inCookie, inHeader);
}

function passwordIssues(p) {
  const c = cfg.get();
  const min = (c.defaults && c.defaults.minPasswordLength) || 12;
  const s = String(p || '');
  const out = [];
  if (s.length < min) out.push('حداقل ' + min + ' کاراکتر');
  if (!/[A-Za-z]/.test(s)) out.push('حداقل یک حرف');
  if (!/\d/.test(s)) out.push('حداقل یک رقم');
  const weak = ['123456', 'password', '111111', 'qwerty', 'admin123456', 'p@ssw0rd', '123456789012'];
  if (weak.some((w) => s.toLowerCase().includes(w))) out.push('بسیار رایج/ضعیف');
  return out;
}

// ---------- قفل حساب در برابر brute force ----------
async function noteFail(key) {
  const c = cfg.get();
  const lockMin = (c.defaults && c.defaults.loginLockMinutes) || 15;
  const max = (c.defaults && c.defaults.loginMaxFails) || 5;
  const row = await db.login_attempts.findOne({ where: { key } });
  const n = (row ? row.count : 0) + 1;
  const until = n >= max ? U.nowSql(U.addMinutes(new Date(), lockMin)) : null;
  if (row) await db.login_attempts.update({ id: row.id }, { count: n, until, updated_at: U.nowSql() });
  else await db.login_attempts.insert({ key, count: n, until, updated_at: U.nowSql() });
  return { count: n, locked: !!until, until };
}
async function checkLock(key) {
  const row = await db.login_attempts.findOne({ where: { key } });
  if (!row || !row.until) return { locked: false };
  if (new Date(String(row.until).replace(' ', 'T') + 'Z') < new Date()) {
    await db.login_attempts.remove({ key });
    return { locked: false };
  }
  return { locked: true, until: row.until };
}
async function clearFail(key) { await db.login_attempts.remove({ key }); }

module.exports = {
  ROLES, hashPass, checkPass, signToken, verifyToken, setAuthCookie, clearAuthCookie,
  setClientCookie, ensureCsrf, checkCsrf, passwordIssues, noteFail, checkLock, clearFail, isSecure,
};
