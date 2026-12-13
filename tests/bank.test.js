'use strict';
const test = require('node:test');
const assert = require('node:assert');
const bank = require('../server/services/bank');
const { bank: mkBank } = require('./helpers/bank');
const B = mkBank();

// ---------- ۱) تجزیه CSV ایمپورت بانک ----------
test('splitCsv: نقل‌قول، کام درون متن، و گیومه دوتایی', () => {
  assert.deepStrictEqual(bank.splitCsv('a,b,c'), ['a', 'b', 'c']);
  assert.deepStrictEqual(bank.splitCsv('a,"b,c",d'), ['a', 'b,c', 'd']);
  assert.deepStrictEqual(bank.splitCsv('a,"say ""hi""",b'), ['a', 'say "hi"', 'b']);
  assert.deepStrictEqual(bank.splitCsv('""'), ['']);
  assert.deepStrictEqual(bank.splitCsv('یک,دو'), ['یک', 'دو']);
  assert.deepStrictEqual(bank.splitCsv('x,,y'), ['x', '', 'y']);
  assert.deepStrictEqual(bank.splitCsv('a,"multi word, text"'), ['a', 'multi word, text']);
});

test('parseCsv: سطر اول = سرستون، خطوط خالی حذف', () => {
  const rows = bank.parseCsv('code,text,a\nX1,"hello, world",1.2\nX2,"say ""hi""",2\n\n');
  assert.strictEqual(rows.length, 2);
  assert.deepStrictEqual(Object.keys(rows[0]), ['code', 'text', 'a']);
  assert.strictEqual(rows[0].text, 'hello, world');
  assert.strictEqual(rows[1].text, 'say "hi"');
  assert.strictEqual(rows[1].a, '2');
});

test('parseCsv: BOM، خط ویندوزی، و فضای اضافی', () => {
  const rows = bank.parseCsv('\uFEFFcode , text \r\nN91,  متن نمونه  \r\n');
  assert.strictEqual(rows.length, 1);
  assert.ok('code' in rows[0] && 'text' in rows[0], 'سرستون‌ها trim شده‌اند: ' + JSON.stringify(rows[0]));
  assert.strictEqual(rows[0].text, 'متن نمونه');
});

test('parseCsv: ورودی خالی و فقط سرستون', () => {
  assert.deepStrictEqual(bank.parseCsv(''), []);
  assert.deepStrictEqual(bank.parseCsv('\n \n'), []);
  assert.deepStrictEqual(bank.parseCsv('code,text'), []);
});

test('parseCsv: سطر کوتاه‌تر از سرستون → مقدار خالی (نه undefined)', () => {
  const rows = bank.parseCsv('code,text,a,b\nN92,متن');
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].a, '');
  assert.strictEqual(rows[0].b, '');
});

// ---------- ۲) قرارداد سرویس بانک ----------
test('bank: متد public و کش‌پذیر است', () => {
  assert.strictEqual(typeof bank.load, 'function');
  assert.strictEqual(typeof bank.clear, 'function');
  bank.clear();
  bank.clear('1');
});

test('bank: ساختار درون‌حافظه‌ای با ساختار load یکسان است', () => {
  const keys = ['test', 'byCode', 'normal', 'attention', 'sd', 'domains', 'scale', 'norms', 'facets', 'engine'];
  for (const k of keys) assert.ok(k in B, 'کلید ' + k + ' در بانک نیست');
  assert.strictEqual(B.normal.length, 250);
  assert.strictEqual(B.attention.length, 3);
  assert.strictEqual(B.sd.length, 14);
  assert.strictEqual(B.byCode.N01.code, 'N01');
  assert.strictEqual(B.byCode.ATT2.expect, 0);
  assert.strictEqual(Object.keys(B.domains).length, 5);
});

