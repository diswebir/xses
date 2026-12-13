'use strict';

/**
 * اسکریپت امنیتی (Security Helpers)
 * ---------------------------------------------------
 * - هش رمز عبور با scrypt داخلی Node.js (بدون وابستگی بومی؛ سازگار با cPanel)
 * - رمزنگاری متقارن برای داده‌های حساس (مثل توکن‌های OAuth / تنظیمات)
 * - مقایسه زمان-ثابت، تولید توکن تصادفی، و هش IP
 */

const crypto = require('crypto');

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEYLEN = 64;

function scryptAsync(password, salt, keylen = KEYLEN, opts = {}) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      String(password).normalize('NFKC'),
      salt,
      keylen,
      { N: opts.N || SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 128 * 1024 * 1024 },
      (err, key) => (err ? reject(err) : resolve(key))
    );
  });
}

/**
 * هش رمز عبور — فرمت: scrypt$N$r$p$salt_b64$hash_b64
 */
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scryptAsync(password, salt);
  return ['scrypt', SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString('base64'), key.toString('base64')].join('$');
}

/** بررسی رمز عبور؛ پیاده‌سازی زمان-ثابت */
async function verifyPassword(password, stored) {
  try {
    if (!stored || typeof stored !== 'string') return false;
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number(parts[1]);
    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    const key = await scryptAsync(password, salt, expected.length, { N });
    return crypto.timingSafeEqual(key, expected);
  } catch (e) {
    return false;
  }
}

/** تولید رشته تصادفی امن */
function randomToken(bytes = 32, encoding = 'hex') {
  return crypto.randomBytes(bytes).toString(encoding);
}

/** توکن کوتاه خوانا برای انسان (بدون کاراکترهای مبهم) */
function randomHumanCode(len = 8) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

/** هش SHA-256 (برای کلید پردازش/اثر انگشت) */
function sha256(input) {
  return crypto.createHash('sha256').update(String(input)).digest('hex');
}

/** HMAC-SHA256 به صورت base64url (برای ساخت signed token) */
function hmacSha256(data, secret) {
  return crypto.createHmac('sha256', secret).update(String(data)).digest('base64url');
}

function timingSafeEqualStr(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/**
 * رمزنگاری AES-256-GCM با کلید مشتق از app secret
 * خروجی: v1:<iv_b64>:<tag_b64>:<cipher_b64>
 */
function encryptSecret(plain, secret) {
  const key = crypto.createHash('sha256').update(String(secret)).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64'), tag.toString('base64'), enc.toString('base64')].join(':');
}

function decryptSecret(payload, secret) {
  try {
    const [v, ivB, tagB, dataB] = String(payload).split(':');
    if (v !== 'v1') return null;
    const key = crypto.createHash('sha256').update(String(secret)).digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB, 'base64'));
    const out = Buffer.concat([decipher.update(Buffer.from(dataB, 'base64')), decipher.final()]);
    return out.toString('utf8');
  } catch (e) {
    return null;
  }
}

/** هش IP با نمک (حفظ حریم خصوصی در لاگ‌های ضدتقلب) */
function hashIp(ip, salt) {
  return crypto.createHmac('sha256', salt || 'ravansanj').update(String(ip || '')).digest('hex').slice(0, 32);
}

/** مقایسه ساده شناسه‌ها با طول ثابت (برای جلوگیری از نشت زمان) */
function safeEqual(a, b) {
  return timingSafeEqualStr(a, b);
}

module.exports = {
  hashPassword,
  verifyPassword,
  randomToken,
  randomHumanCode,
  sha256,
  hmacSha256,
  timingSafeEqualStr,
  encryptSecret,
  decryptSecret,
  hashIp,
  safeEqual,
  crypto,
};
