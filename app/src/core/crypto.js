'use strict';
/**
 * Cryptographic primitives — Node built-ins only (works on any shared host).
 *  - password hashing: scrypt (memory hard, no native module)
 *  - tokens: CSPRNG + SHA-256 storage
 *  - payloads: AES-256-GCM with AAD binding
 *  - signatures: HMAC-SHA256 with constant-time compare
 */

const crypto = require('crypto');

const SCRYPT = { N: 32768, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 };

function randomBytes(n) {
  return crypto.randomBytes(n);
}

const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'; // no l/o/0/1 — QR friendly
function randomCode(len) {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

function randomDigits(len) {
  let out = '';
  while (out.length < len) {
    const b = crypto.randomBytes(Math.max(1, len - out.length));
    for (let i = 0; i < b.length && out.length < len; i++) out += String(b[i] % 10);
  }
  return out;
}

/** 256-bit base64 key material for config files. */
function newKey() {
  return crypto.randomBytes(32).toString('base64');
}

function sha256(input) {
  return crypto.createHash('sha256').update(String(input)).digest('hex');
}

function sha256b64(input) {
  return crypto.createHash('sha256').update(String(input)).digest('base64url');
}

function hmac(key, input, enc) {
  return crypto.createHmac('sha256', Buffer.from(String(key), 'utf8')).update(String(input)).digest(enc || 'hex');
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a == null ? '' : a));
  const bb = Buffer.from(String(b == null ? '' : b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/* ----------------------------- passwords --------------------------------- */

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, SCRYPT.keylen, {
    N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: SCRYPT.maxmem
  });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = parseInt(parts[1], 10);
  const r = parseInt(parts[2], 10);
  const p = parseInt(parts[3], 10);
  const salt = Buffer.from(parts[4], 'base64');
  const want = Buffer.from(parts[5], 'base64');
  try {
    const got = crypto.scryptSync(String(password), salt, want.length, {
      N, r, p, maxmem: Math.max(SCRYPT.maxmem, N * r * 2 + 64 * r * p)
    });
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  } catch (e) {
    return false;
  }
}

const COMMON_PASSWORDS = new Set([
  '123456', '12345678', 'password', 'qwerty', 'admin123', '111111', '000000',
  'a1234567', '123123', '654321', 'test1234', 'passw0rd', 'adminadmin'
]);

/** score 0..4 ; returns {ok, score, hints[]} */
function passwordStrength(pw, context) {
  const s = String(pw || '');
  const hints = [];
  let score = 0;
  if (s.length >= 8) score++;
  if (s.length >= 12) score++;
  const uniq = new Set(s.split('')).size;
  if (uniq >= 6) score++;
  if (/[a-z]/.test(s) && /[A-Z]/.test(s)) score++;
  if (/\d/.test(s)) score++;
  if (/[^\w\s]/.test(s)) score++;
  if (COMMON_PASSWORDS.has(s.toLowerCase())) { hints.push('این رمز در فهرست رمزهای رایج و شکسته‌شده است.'); score = 0; }
  if (context) {
    const ctx = String(context).toLowerCase().replace(/\s+/g, '');
    const lc = s.toLowerCase();
    if (ctx.length > 3 && (lc.includes(ctx) || ctx.includes(lc))) {
      hints.push('رمز نباید شامل نام کاربری، ایمیل یا نام مرکز باشد.');
      score = Math.max(0, score - 2);
    }
  }
  if (s.length < 8) hints.push('حداقل طول رمز ۸ نویسه است (توصیه: ۱۲).');
  return { ok: score >= 3 && s.length >= 8, score: Math.min(score, 5), hints };
}

/* ------------------------------- AES-GCM ---------------------------------- */

function encrypt(plain, key, aad) {
  const k = Buffer.from(String(key), 'utf8');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', k.length === 32 ? k : sha256Raw(k), iv);
  if (aad) cipher.setAAD(Buffer.from(String(aad), 'utf8'));
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return iv.toString('base64url') + '.' + ct.toString('base64url') + '.' + cipher.getAuthTag().toString('base64url');
}

function decrypt(payload, key, aad) {
  const parts = String(payload || '').split('.');
  if (parts.length !== 3) throw new Error('BAD_CIPHERTEXT');
  const k = Buffer.from(String(key), 'utf8');
  const d = crypto.createDecipheriv('aes-256-gcm', k.length === 32 ? k : sha256Raw(k), Buffer.from(parts[0], 'base64url'));
  if (aad) d.setAAD(Buffer.from(String(aad), 'utf8'));
  d.setAuthTag(Buffer.from(parts[2], 'base64url'));
  return Buffer.concat([d.update(Buffer.from(parts[1], 'base64url')), d.final()]).toString('utf8');
}

function sha256Raw(buf) {
  return crypto.createHash('sha256').update(buf).digest();
}

/* --------------------- tamper-evident answer chain ------------------------ */

function chainPrev(hash, item) {
  return hmac(hash, `${item.seq}|${item.item_code}|${item.value}|${item.ts}|${item.rt_ms}`, 'hex');
}

/** Sign an arbitrary short-lived token: base64url(json).hmac */
function signToken(obj, key, ttlSeconds) {
  const body = Object.assign({}, obj);
  if (ttlSeconds) body.exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  return payload + '.' + hmac(key, payload, 'base64url');
}

function verifyToken(token, key) {
  if (typeof token !== 'string' || token.indexOf('.') < 0) return null;
  const idx = token.lastIndexOf('.');
  const payload = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  if (!safeEqual(sig, hmac(key, payload, 'base64url'))) return null;
  let obj;
  try { obj = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch (e) { return null; }
  if (obj.exp && obj.exp < Math.floor(Date.now() / 1000)) return null;
  return obj;
}

/* --------------------------- privacy helpers ------------------------------ */

/** Deterministic keyed hash for lookup columns (phone/national id). */
function blindIndex(value, key) {
  return hmac(key, String(value || '').trim().toLowerCase(), 'hex');
}

/** AES-encrypt a PII string; returns a compact string safe for VARCHAR(255). */
function protect(value, key) {
  if (value === null || value === undefined || value === '') return '';
  return encrypt(String(value), key);
}
function unprotect(payload, key) {
  if (!payload) return '';
  try { return decrypt(payload, key); } catch (e) { return ''; }
}

function maskPhone(p) {
  const s = String(p || '');
  return s.length > 6 ? s.slice(0, 4) + '***' + s.slice(-3) : '***';
}
function maskNational(n) {
  const s = String(n || '');
  return s.length > 4 ? '***' + s.slice(-4) : '***';
}

module.exports = {
  SCRYPT,
  randomBytes, randomCode, randomDigits, newKey,
  sha256, sha256b64, hmac, safeEqual,
  hashPassword, verifyPassword, passwordStrength,
  encrypt, decrypt, signToken, verifyToken,
  chainPrev, blindIndex, protect, unprotect, maskPhone, maskNational
};
