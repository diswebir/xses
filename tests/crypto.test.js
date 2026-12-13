'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { encrypt, decrypt, randomToken, sha256, safeEqual } = require('../src/crypto');

test('AES-GCM round-trip and tamper detection', () => {
  const key = 'unit-test-key';
  const c = encrypt('09121234567', key);
  assert.notStrictEqual(c, '09121234567');
  assert.strictEqual(decrypt(c, key), '09121234567');
  const parts = c.split('.');
  parts[3] = Buffer.from('tampered').toString('base64');
  assert.throws(() => decrypt(parts.join('.'), key));
  assert.throws(() => decrypt(c, 'other-key'));
});

test('empty values are stored as null', () => {
  assert.strictEqual(encrypt('', 'k'), null);
  assert.strictEqual(encrypt(null, 'k'), null);
});

test('tokens are random and hashes are stable', () => {
  assert.notStrictEqual(randomToken(), randomToken());
  assert.strictEqual(sha256('abc'), sha256('abc'));
  assert.ok(safeEqual('abc', 'abc'));
  assert.ok(!safeEqual('abc', 'abd'));
  assert.ok(!safeEqual('abc', 'abcd'));
});
