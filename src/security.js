'use strict';
const crypto = require('crypto');
const { config } = require('./config');

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

/** توکن QR فقط به‌صورت hash در دیتابیس ذخیره می‌شود؛ نسخه‌ی رمزشده فقط برای نمایش دوباره‌ی QR تا زمان انقضا. */
function encKey() {
  return crypto.createHash('sha256').update('xses-enc:' + config().sessionSecret).digest();
}

function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ct].map((b) => b.toString('base64url')).join('.');
}

function decrypt(blob) {
  const [ivB, tagB, ctB] = String(blob).split('.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encKey(), Buffer.from(ivB, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ctB, 'base64url')), decipher.final()]).toString('utf8');
}

function ipHash(ip) {
  return sha256('ip:' + (ip || '') + ':' + config().sessionSecret).slice(0, 64);
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

module.exports = { randomToken, sha256, encrypt, decrypt, ipHash, escapeHtml };
