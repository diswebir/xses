'use strict';
const test = require('node:test');
const assert = require('node:assert');
const U = require('../server/lib/util');

test('jalali: تاریخ‌های مرجد', () => {
  assert.strictEqual(U.toJalali('1979-03-21'), '1358-01-01');
  assert.strictEqual(U.toJalali('2026-12-13'), '1405-09-22');
  assert.strictEqual(U.toJalali('2024-03-20'), '1403-01-01');
  assert.strictEqual(U.fromJalali('1405/09/22'), '2026-12-13');
  assert.strictEqual(U.fromJalali('1358-01-01'), '1979-03-21');
});

test('jalali: رفت‌وبرگشت روی ۶۰ سال (میلادی → جلالی → میلادی)', () => {
  for (let i = 0; i < 22000; i++) {
    const iso = new Date(Date.UTC(1960, 2, 21) + i * 86400000).toISOString().slice(0, 10);
    const j = U.toJalali(iso);
    assert.strictEqual(U.fromJalali(j), iso, 'round-trip برای ' + iso + ' (' + j + ')');
  }
});

test('jalali: همه تاریخ‌های معتبر جلالی پذیرفته و نامعتبرها رد می‌شوند', () => {
  let accepted = 0, rejected = 0;
  for (let jy = 1380; jy <= 1410; jy++) {
    for (let jm = 1; jm <= 12; jm++) {
      for (let jd = 1; jd <= 31; jd++) {
        const j = jy + '-' + String(jm).padStart(2, '0') + '-' + String(jd).padStart(2, '0');
        const g = U.fromJalali(j);
        if (g) { accepted++; assert.strictEqual(U.toJalali(g), j, 'بازگشت ' + j); } else rejected++;
      }
    }
  }
  assert.ok(accepted > 11300 && accepted < 11400, 'تعداد پذیرفته‌شده: ' + accepted);
  assert.strictEqual(accepted + rejected, 31 * 12 * 31);
  // ماه‌های ۷ تا ۱۱ ۳۱ روز ندارند و اسفند ۲۹/۳۰
  assert.strictEqual(U.fromJalali('1405-07-31'), null);
  assert.strictEqual(U.fromJalali('1403-12-30'), '2025-03-20'); // سال کبیجه
  assert.strictEqual(U.fromJalali('1405-12-30'), null);        // سال غیرکبیجه
});

test('jalali: ورودی نامعتبر رد می‌شود', () => {
  assert.strictEqual(U.toJalali(null), null);
  assert.strictEqual(U.fromJalali(''), null);
  assert.strictEqual(U.fromJalali('۱۴۰۵/۱۳/۹'), null, 'ماه ۱۳');
  assert.strictEqual(U.fromJalali('1405/01/40'), null, 'روز ۴۰');
  assert.strictEqual(U.fromJalali('1405-02-31'), '2026-05-21', 'اردیبهشت ۳۱ روز دارد');
  assert.strictEqual(U.fromJalali('0600/01/01'), null, 'سال نامعقول');
  assert.strictEqual(U.fromJalali('1403-12-30'), '2025-03-20', 'اسفند کبیجه ۳۰ روز'); assert.strictEqual(U.toJalali('2025-03-21'), '1404-01-01', 'نوروز ۱۴۰۴');
  assert.strictEqual(U.fromJalali('1405/9/22'), '2026-12-13', 'بدون صفر پیشرو');
});

test('fa/denum: ارقام فارسی و برگرداندن', () => {
  assert.strictEqual(U.fa(1234), '۱۲۳۴');
  assert.strictEqual(U.denum('۰۱۲۳۴٥٦٧٨٩'), '0123456789');
  assert.strictEqual(U.denum('۱۴۰۵/۰۹/۲۲').replace(/\//g, '-'), '1405-09-22');
});

test('normDate: جداکردن اجزای تاریخ', () => {
  assert.deepStrictEqual(U.normDate('۱۳۷۰/۵/۱۲'), [1370, 5, 12]);
  assert.strictEqual(U.normDate('۱۳۷۰'), null);
});

test('ageFrom: رشته، Date و ورودی خراب', () => {
  assert.strictEqual(U.ageFrom('2000-01-01', '2026-01-01'), 26);
  assert.strictEqual(U.ageFrom('2000-06-01', '2026-01-01'), 25);
  assert.strictEqual(U.ageFrom('2000-01-01', new Date('2026-01-01T00:00:00Z')), 26);
  assert.strictEqual(U.ageFrom(null), null);
  assert.strictEqual(U.ageFrom('xyz'), null);
});

test('validIranNationalId: الگوریتم control digit', () => {
  const nid = (b9) => { let s = 0; for (let i = 0; i < 9; i++) s += Number(b9[i]) * (10 - i); const r = s % 11; return b9 + String(r < 2 ? r : 11 - r); };
  assert.strictEqual(U.validIranNationalId(nid('001354789')), true);
  assert.strictEqual(U.validIranNationalId(nid('049286669')), true);
  assert.strictEqual(U.validIranNationalId('1234567890'), false);
  assert.strictEqual(U.validIranNationalId('1111111111'), false);
  assert.strictEqual(U.validIranNationalId('123'), false);
});

test('توکن/کد: نویسان و طول', () => {
  assert.match(U.randToken(22), /^[A-Za-z0-9]{22}$/);
  assert.match(U.shortCode(8), /^[A-Z2-9]{8}$/);
  assert.match(U.pin(4), /^\d{4}$/);
  const A = require('../server/lib/auth');
  for (let i = 0; i < 300; i++) assert.deepStrictEqual(A.passwordIssues(U.strongPass(14)), [], 'رمز تولیدی باید از سیاست عبور کند');
  assert.ok(A.passwordIssues('short1').length >= 1);
  assert.ok(A.passwordIssues('aaaaaaaaaaaaa').length >= 1);
});

test('hmacShort: قطعی و متفاوت برای ورودی متفاوت', () => {
  const a = U.hmacShort('k', 'x', 24);
  assert.strictEqual(a, U.hmacShort('k', 'x', 24));
  assert.notStrictEqual(a, U.hmacShort('k', 'y', 24));
  assert.strictEqual(a.length, 24);
  assert.strictEqual(U.hmac('k', 'x').length, 64);
});

test('safeEq: مقایسه بدون زمان‌متغیر', () => {
  assert.strictEqual(U.safeEq('abc', 'abc'), true);
  assert.strictEqual(U.safeEq('abc', 'abd'), false);
  assert.strictEqual(U.safeEq('abc', 'abcd'), false);
});

test('nowSql / addMinutes / daysFromNow', () => {
  assert.match(U.nowSql(), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.strictEqual(U.nowSql(new Date(Date.UTC(2026, 0, 2, 3, 4, 5))), '2026-01-02 03:04:05');
  assert.match(U.daysFromNow(30), /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(!isNaN(new Date(U.addMinutes(new Date(), 45)).getTime()), 'addMinutes باید تاریخ معتبر بدهد');
});

test('clamp / num / jp / esc', () => {
  assert.strictEqual(U.clamp(12, 0, 10), 10);
  assert.strictEqual(U.clamp(-3, 0, 10), 0);
  assert.strictEqual(U.num('1.5', 0), 1.5);
  assert.strictEqual(U.num('abc', 0), 0);
  assert.strictEqual(U.num(null, 7), 7);
  assert.deepStrictEqual(U.jp('{"a":1}', {}), { a: 1 });
  assert.strictEqual(U.jp('not-json', 'fb'), 'fb');
  assert.strictEqual(U.esc('<a & "b">'), '&lt;a &amp; &quot;b&quot;&gt;');
});
