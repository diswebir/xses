'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { encrypt, decrypt, sha256, escapeHtml, randomToken } = require('../src/security');
const { parseJsonCol } = require('../src/utils/json');
const { splitSql } = require('../src/migrate');
const fs = require('fs');
const path = require('path');

test('رمزنگاری توکن: رفت‌وبرگشت درست و متن رمزشده متفاوت', () => {
  const token = randomToken(32);
  const blob = encrypt(token);
  assert.notEqual(blob, token);
  assert.equal(decrypt(blob), token);
  const tampered = blob.slice(0, -2) + (blob.endsWith('AA') ? 'BB' : 'AA');
  assert.throws(() => decrypt(tampered));
});

test('hash توکن قطعی است و توکن‌ها یکتا هستند', () => {
  assert.equal(sha256('abc'), sha256('abc'));
  assert.notEqual(randomToken(32), randomToken(32));
  assert.ok(randomToken(32).length >= 40);
});

test('escapeHtml از تزریق جلوگیری می‌کند', () => {
  assert.equal(escapeHtml('<img src=x onerror="a">'), '&lt;img src=x onerror=&quot;a&quot;&gt;');
});

test('parseJsonCol هم رشته و هم آبجکت را می‌پذیرد', () => {
  assert.deepEqual(parseJsonCol('["a"]'), ['a']);
  assert.deepEqual(parseJsonCol(['b']), ['b']);
  assert.deepEqual(parseJsonCol('bad', []), []);
});

test('مهاجرت: هر استیتمنت SQL جدا شده و توضیح‌ها حذف شده‌اند', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '001_init.sql'), 'utf8');
  const stmts = splitSql(sql);
  assert.ok(stmts.length >= 10);
  for (const s of stmts) assert.ok(/^CREATE TABLE/i.test(s), 'هر استیتمنت باید CREATE TABLE باشد');
});
