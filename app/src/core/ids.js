'use strict';
/**
 * Identifiers, dates, small utilities.
 * Public codes are non-sequential on purpose: they must not leak volumes and
 * must not be enumerable by guessing.
 */

const crypto = require('crypto');
const config = require('./config');

const CODE_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const IRAN_MOBILE = /^(\+?98|0)?9\d{8}$/;
const IRAN_NATIONAL = /^[0-9a-fA-F]{40,64}$|^\d{8,10}$/;

function b32(n, len) {
  let out = '';
  let v = BigInt(n);
  const base = BigInt(CODE_ALPHA.length);
  for (let i = 0; i < len; i++) { out = CODE_ALPHA[Number(v % base)] + out; v = v / base; }
  return out;
}

/** human-friendly code such as MRJ-7K2QF9 / RPT-A83F2K1Q */
function code(prefix, len) {
  const bytes = crypto.randomBytes(Math.max(6, (len || 6)));
  let out = '';
  for (let i = 0; i < (len || 6); i++) out += CODE_ALPHA[bytes[i] % CODE_ALPHA.length];
  return (prefix ? prefix + '-' : '') + out;
}

function token(len) {
  const bytes = crypto.randomBytes((len || 22) * 3 / 4 + 4);
  return bytes.toString('base64url').replace(/[_-]/g, '').slice(0, len || 22);
}

function slugify(input) {
  return String(input || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || code('c', 8);
}

/* ------------------------------- dates ------------------------------------ */

function now() { return new Date(); }

/** MySQL DATETIME string in UTC (db stores UTC, display converts to Tehran) */
function sqlDate(d) {
  const x = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(x.getTime())) return null;
  return x.toISOString().slice(0, 19).replace('T', ' ');
}
function futureSql(minutes) {
  return sqlDate(new Date(Date.now() + minutes * 60000));
}
function periodKey(d) {
  const x = d instanceof Date ? d : new Date(d || Date.now());
  return x.toISOString().slice(0, 7); // YYYY-MM (UTC month; billing period boundary)
}
function dayKey(d) {
  const x = d instanceof Date ? d : new Date(d || Date.now());
  return x.toISOString().slice(0, 10);
}

const PERSIAN_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const PERSIAN_WEEK = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];
const AR2FA = '۰۱۲۳۴۵۶۷۸۹';

function toFaDigits(input) {
  return String(input == null ? '' : input).replace(/[0-9]/g, (d) => AR2FA[Number(d)]);
}
function toEnDigits(input) {
  return String(input == null ? '' : input)
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

/** Jalali conversion (standard algorithm, accurate 1789–2262 CE) */
function toJalali(dateLike) {
  const d = dateLike instanceof Date ? dateLike : new Date(dateLike);
  const gy = d.getUTCFullYear(), gm = d.getUTCMonth() + 1, gd = d.getUTCDate();
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = gy <= 1029 ? 0 : 64;
  let gy2 = gy > 0 ? gy - 1 : -gy + 1;
  let days = 355666 + 365 * gy + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100)
    + Math.floor((gy2 + 399) / 400) + gd + gdm[gm - 1];
  jy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) { jy += 100 * Math.floor((days - 1) / 36524); days = (days - 1) % 36524; }
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) { jy += Math.floor((days - 1) / 365); days = (days - 1) % 365; }
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
  return { jy, jm, jd };
}

function fromJalali(jyIn, jmIn, jdIn) {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = Math.round(+jyIn), jm = Math.round(+jmIn), jd = Math.round(+jdIn);
  jy = jy <= 1685 ? jy + 16 : jy - 16;
  let jdays = 35 + 365 * jy + Math.floor(jy / 33) * 8 + Math.floor((jy % 33 + 3) / 4) + jd + (jm > 7 ? (jm - 1) * 30 : (jm - 1) * 31);
  let gy = 400 * Math.floor(jdays / 146097);
  jdays %= 146097;
  if (jdays > 36524) { gy += 100 * Math.floor(--jdays / 36524); jdays %= 36524; if (jdays < 365) jdays++; }
  gy += 4 * Math.floor(jdays / 1461);
  jdays %= 1461;
  if (jdays > 365) { gy += Math.floor(--jdays / 365); jdays %= 365; }
  let gd = jdays + 1;
  let gm;
  for (gm = 1; gm < 13 && gd > gdm[gm]; gm++) gd -= gdm[gm] || 31;
  return { gy, gm, gd };
}

function faDate(dateLike, withWeekday) {
  if (!dateLike) return '—';
  const d = dateLike instanceof Date ? dateLike : new Date(dateLike);
  if (Number.isNaN(d.getTime())) return '—';
  const j = toJalali(d);
  const tehran = shiftTime(d, 3.5);
  const out = `${j.jy}/${String(j.jm).padStart(2, '0')}/${String(j.jd).padStart(2, '0')} — ${tehran}`;
  if (!withWeekday) return out;
  return `${PERSIAN_WEEK[d.getUTCDay()]} ${out}`;
}
function faDateShort(dateLike) {
  if (!dateLike) return '—';
  const j = toJalali(dateLike instanceof Date ? dateLike : new Date(dateLike));
  return `${j.jy}/${String(j.jm).padStart(2, '0')}/${String(j.jd).padStart(2, '0')}`;
}
function faTime(dateLike) {
  if (!dateLike) return '—';
  const d = dateLike instanceof Date ? dateLike : new Date(dateLike);
  return shiftTime(d, 3.5);
}
function shiftTime(d, hours) {
  const t = new Date(d.getTime() + hours * 3600000);
  return String(t.getUTCHours()).padStart(2, '0') + ':' + String(t.getUTCMinutes()).padStart(2, '0');
}
function faDateTime(dateLike) { return dateLike ? `${faDateShort(dateLike)} — ${faTime(dateLike)}` : '—'; }

function faRelative(dateLike) {
  if (!dateLike) return '—';
  const d = dateLike instanceof Date ? dateLike : new Date(dateLike);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 0) {
    const a = -diff;
    if (a < 3600) return `${toFaDigits(Math.round(a / 60))} دقیقه دیگر`;
    if (a < 86400) return `${toFaDigits(Math.round(a / 3600))} ساعت دیگر`;
    return `${toFaDigits(Math.round(a / 86400))} روز دیگر`;
  }
  if (diff < 60) return 'همین حالا';
  if (diff < 3600) return `${toFaDigits(Math.round(diff / 60))} دقیقه پیش`;
  if (diff < 86400) return `${toFaDigits(Math.round(diff / 3600))} ساعت پیش`;
  return `${toFaDigits(Math.round(diff / 86400))} روز پیش`;
}

function faDuration(ms) {
  const s = Math.max(0, Math.round((ms || 0) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  const parts = [];
  if (h) parts.push(toFaDigits(h) + ' ساعت');
  if (m) parts.push(toFaDigits(m) + ' دقیقه');
  if (!h && (ss || !m)) parts.push(toFaDigits(ss) + ' ثانیه');
  return parts.join(' و ') || '—';
}

/* ---------------------------- formatting ---------------------------------- */

function faNumber(n, digits) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  const v = Number(n);
  const fixed = digits === undefined ? (Number.isInteger(v) ? 0 : 1) : digits;
  return toFaDigits(v.toFixed(fixed).replace(/\B(?=(\d{3})+(?!\d))/g, '٬'));
}
function faPrice(minor, currency) {
  const v = (minor || 0) / 100;
  return faNumber(Math.round(v)) + (currency === 'IRT' ? ' تومان' : ' ریال');
}

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function escapeAttr(s) { return escapeHtml(s).replace(/\n/g, '&#10;'); }
function nl2br(s) { return escapeHtml(s).replace(/\n/g, '<br>'); }
function jsonForHtml(obj) {
  return JSON.stringify(obj == null ? null : obj)
    .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/** Persian text with a Latin-safe bidi wrapper */
function bidi(s) { return `<span dir="rtl">${escapeHtml(s)}</span>`; }
function ltr(s) { return `<span dir="ltr">${escapeHtml(s)}</span>`; }

/* ------------------------------- misc ------------------------------------- */

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, Number(v))); }
function sum(arr) { return arr.reduce((a, b) => a + b, 0); }
function mean(arr) { return arr.length ? sum(arr) / arr.length : 0; }
function sd(arr) {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  return Math.sqrt(sum(arr.map((x) => (x - m) * (x - m))) / (arr.length - 1));
}
function round(v, d) { const p = Math.pow(10, d || 0); return Math.round((Number(v) || 0) * p) / p; }
function shuffleSeeded(arr, seedStr) {
  const a = arr.slice();
  let h = crypto.createHash('sha256').update(String(seedStr)).digest();
  let i = 0;
  const rand = () => {
    if (i + 4 > h.length) { h = crypto.createHash('sha256').update(h).digest(); i = 0; }
    const v = (h[i] << 24) | (h[i + 1] << 16) | (h[i + 2] << 8) | h[i + 3];
    i += 4;
    return (v >>> 0) / 4294967296;
  };
  for (let k = a.length - 1; k > 0; k--) {
    const j = Math.floor(rand() * (k + 1));
    const t = a[k]; a[k] = a[j]; a[j] = t;
  }
  return a;
}
function pick(arr, rnd) { return arr[Math.floor((rnd || Math.random)() * arr.length) % arr.length]; }

/** deterministic 0..1 from a string — used for reproducible variant selection */
function hashUnit(str) {
  const h = crypto.createHash('sha1').update(String(str)).digest();
  return ((h[0] << 16) | (h[1] << 8) | h[2]) / 0xffffff;
}

function normalCdf(z) {
  // Abramowitz & Stegun 26.2.17
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp(-z * z / 2);
  let p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  if (z > 0) p = 1 - p;
  return p;
}
function invNormal(p) {
  // Acklam's inverse normal CDF approximation
  if (p <= 0) return -8;
  if (p >= 1) return 8;
  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const b = [-5.447609879822406e+01, 1.615360929320755e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
  const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const d2 = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
  const pl = 0.02425;
  let q, r;
  if (p < pl) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d2[0] * q + d2[1]) * q + d2[2]) * q + d2[3]) * q + 1);
  }
  if (p <= 1 - pl) {
    q = p - 0.5; r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d2[0] * q + d2[1]) * q + d2[2]) * q + d2[3]) * q + 1);
}

function isValidIranMobile(v) { return IRAN_MOBILE.test(toEnDigits(String(v || '').replace(/[-\s]/g, ''))); }
function isValidNationalId(v) {
  const s = toEnDigits(String(v || '')).trim();
  if (!/^\d{8,10}$/.test(s)) return false;
  if (/^(\d)\1{8,9}$/.test(s)) return false;
  if (s.length === 10) {
    const ctrl = Number(s[9]);
    let sum2 = 0;
    for (let i = 0; i < 9; i++) sum2 += Number(s[i]) * (10 - i);
    const rem = sum2 % 11;
    if (rem < 2 && ctrl !== rem) return false;
    if (rem >= 2 && ctrl !== 11 - rem) return false;
  }
  return true;
}

function normalizeNationalId(v) {
  let s = toEnDigits(String(v || '')).trim();
  if (!s) return '';
  if (s.length < 10) s = s.padStart(10, '0');
  return s;
}

function baseOrigin() {
  const b = config.app.baseUrl || 'http://localhost:' + config.app.port;
  return b.replace(/\/+$/, '');
}

function truncate(s, n) {
  const t = String(s == null ? '' : s);
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

function parseJsonSafe(v, def) {
  if (v === null || v === undefined) return def === undefined ? null : def;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch (e) { return def === undefined ? null : def; }
}

function csvEscape(v) {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function toCsv(rows, headers) {
  const head = headers || (rows.length ? Object.keys(rows[0]) : []);
  const lines = [head.join(',')];
  rows.forEach((r) => lines.push(head.map((h) => csvEscape(r[h])).join(',')));
  return '\uFEFF' + lines.join('\r\n'); // BOM so Excel opens Persian correctly
}

module.exports = {
  code, token, slugify, b32,
  now, sqlDate, futureSql, periodKey, dayKey,
  toJalali, fromJalali, faDate, faDateShort, faTime, faDateTime, faRelative, faDuration,
  toFaDigits, toEnDigits, faNumber, faPrice, PERSIAN_MONTHS, PERSIAN_WEEK,
  escapeHtml, escapeAttr, nl2br, jsonForHtml, bidi, ltr,
  clamp, sum, mean, sd, round, shuffleSeeded, pick, hashUnit, normalCdf, invNormal,
  isValidIranMobile, isValidNationalId, normalizeNationalId,
  baseOrigin, truncate, parseJsonSafe, toCsv, csvEscape
};
