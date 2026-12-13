'use strict';
/** ابزارهای مشترک: شناسه، هش، تاریخ، اعداد فارسی، Jalali، escape */
const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
function randToken(len = 22) {
  const b = crypto.randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) s += ALPHABET[b[i] % ALPHABET.length];
  return s;
}
/** رمز تصادفی معتبر طبق سیاست (طول ≥۱۲، حرف بزرگ/کوچک، رقم، نماد) — برای ساخت حساب توسط مدیر */
function strongPass(len = 14) {
  const UP = 'ABCDEFGHJKLMNPQRSTUVWXYZ', LO = 'abcdefghijkmnopqrstuvwxyz', DI = '23456789', SY = '#@%&*!?';
  const rb = crypto.randomBytes(64);
  const pick = (a, i) => a[rb[i % rb.length] % a.length];
  const all = UP + LO + DI + SY;
  const out = [pick(UP, 1), pick(LO, 2), pick(DI, 3), pick(SY, 4)];
  for (let i = out.length; i < Math.max(12, len | 0); i++) out.push(pick(all, i + 5));
  for (let i = out.length - 1; i > 0; i--) { const j = rb[i] % (i + 1); const t = out[i]; out[i] = out[j]; out[j] = t; }
  return out.join('');
}
function shortCode(len = 8) {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = crypto.randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) s += A[b[i] % A.length];
  return s;
}
function pin(len = 4) {
  let s = '';
  while (s.length < len) s += String(crypto.randomInt(0, 10));
  return s;
}
function sha256(s) { return crypto.createHash('sha256').update(String(s)).digest('hex'); }
function hmac(secret, s) { return crypto.createHmac('sha256', String(secret)).update(String(s)).digest('hex'); }
function hmacShort(secret, s, n = 10) { return hmac(secret, s).slice(0, n); }
function safeEq(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
function nowSql(d = new Date()) { return new Date(d).toISOString().slice(0, 19).replace('T', ' '); }
function addMinutes(d, m) { return new Date(new Date(d).getTime() + m * 60000); }
function daysFromNow(n) { return new Date(Date.now() + n * 86400000).toISOString().slice(0, 10); }

/** JSON parse مقاوم */
function jp(v, fallback = null) {
  if (v === null || v === undefined) return fallback;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch (e) { return fallback; }
}
function range(from, to) { const o = {}; for (const k of from) o[k] = k in to ? to[k] : null; return o; }
function clamp(v, a, b) { return Math.max(a, Math.min(b, Number(v))); }
function num(v, d = 0) { if (v === null || v === undefined || v === '') return d; const n = Number(v); return Number.isFinite(n) ? n : d; }

/** تبدیل ارقام لاتین → فارسی (نمایش) */
function fa(n) {
  const map = '۰۱۲۳۴۵۶۷۸۹';
  return String(n).replace(/[0-9]/g, (d) => map[+d]).replace(/[،]/g, '،');
}

/** escape برای درج در HTML (خروجی گزارش) */
function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ---------- تاریخ جلالی (الگوریتم استاندارد کناره/بخایی) ----------
/** تقسیم صحیح به سمت صفر (همان رفتار ~~ در الگوریتم استاندارد جلالی) */
function div(a, b) { return Math.trunc(a / b); }
function mod(a, b) { return a - Math.trunc(a / b) * b; }
function jalCal(jy) {
  const breaks = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
  const bl = breaks.length;
  let gy = jy + 621, leapJ = -14, jp = breaks[0], jm, jump, n, i;
  if (jy < jp || jy >= breaks[bl - 1]) throw new Error('Invalid Jalali year ' + jy);
  for (i = 1; i < bl; i += 1) {
    jm = breaks[i]; jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;
  return { leap, gy, march };
}
function j2d(jy, jm, jd) {
  const r = jalCal(jy);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}
function g2d(gy, gm, gd) {
  let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}
function d2j(jdn) {
  const gy = d2g(jdn).gy;
  let jy = gy - 621;
  const r = jalCal(jy);
  const jdn1f = g2d(gy, 3, r.march);
  let jd, jm, k;
  k = jdn - jdn1f;
  if (k >= 0) {
    if (k <= 185) { jm = 1 + div(k, 31); jd = mod(k, 31) + 1; return { jy, jm, jd }; } else k -= 186;
  } else { jy -= 1; k += 179; if (r.leap === 1) k += 1; }
  jm = 7 + div(k, 30); jd = mod(k, 30) + 1;
  return { jy, jm, jd };
}
function d2g(jdn) {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
function denum(s) {
  return String(s).replace(/[۰-۹٠-٩]/g, (d) => {
    const i = FA_DIGITS.indexOf(d);
    return String(i >= 0 ? i : AR_DIGITS.indexOf(d));
  });
}
function normDate(dateStr) {
  const nums = denum(dateStr).replace(/\D/g, ' ').trim().split(/\s+/).map(Number);
  if (nums.length < 3 || !nums[0] || !nums[1] || !nums[2]) return null;
  return nums;
}
function toJalali(dateStr) {
  if (!dateStr) return null;
  const p = normDate(dateStr);
  if (!p) return null;
  const [y, m, d] = p;
  if (!y || !m || !d) return null;
  const j = d2j(g2d(y, m, d));
  return pad(j.jy) + '-' + pad(j.jm) + '-' + pad(j.jd);
}
function fromJalali(jdate) {
  if (!jdate) return null;
  const p = normDate(jdate);
  if (!p || p.length < 3) return null;
  const jy = p[0], jm = p[1], jd = p[2];
  if (!jy || jy < 1000 || jy > 1600 || jm < 1 || jm > 12 || jd < 1 || jd > 31) return null;
  const g = d2g(j2d(jy, jm, jd));
  const out = pad(g.gy) + '-' + pad(g.gm) + '-' + pad(g.gd);
  // گواه نهایی: اگر تاریخ برگشتی همان روزِ جلالی نبود، ورودی نامعتبر بوده (مثلاً اسفند ۳۰ در سال غیرکبیجه)
  return toJalali(out) === jy + '-' + pad(jm) + '-' + pad(jd) ? out : null;
}
function pad(n) { return (n < 10 ? '0' : '') + n; }
function ageFrom(dob, ref = new Date()) {
  if (!dob) return null;
  const iso = (x) => (x instanceof Date ? x.toISOString() : String(x));
  const b = new Date(iso(dob).slice(0, 10) + 'T00:00:00Z');
  if (isNaN(b)) return null;
  const r = new Date(iso(ref).slice(0, 10) + 'T00:00:00Z');
  if (isNaN(r)) return null;
  let a = r.getUTCFullYear() - b.getUTCFullYear();
  const m = r.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && r.getUTCDate() < b.getUTCDate())) a--;
  return a;
}

/** تشخیص کد ملی ایران (۸-۱۰ رقم + الگوریتم control digit) */
function validIranNationalId(code) {
  const s = String(code || '').replace(/\D/g, '');
  if (!/^\d{8,10}$/.test(s)) return false;
  const id = s.padStart(10, '0');
  if (/^(\d)\1{9}$/.test(id)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(id[i]) * (10 - i);
  const r = sum % 11;
  const c = Number(id[9]);
  return r < 2 ? c === r : c === 11 - r;
}

module.exports = {
  randToken, shortCode, strongPass, pin, sha256, hmac, hmacShort, safeEq, nowSql, addMinutes, daysFromNow,
  jp, range, clamp, num, fa, esc, toJalali, fromJalali, ageFrom, validIranNationalId, denum, normDate,
};
