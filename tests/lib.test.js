'use strict';

const test = require('node:test');
const assert = require('node:assert');

const {
  toLatinDigits,
  isValidMobile,
  maskMobile,
  safeReturnTo,
  cleanStr,
} = require('../src/lib/http');
const { hashPassword, verifyPassword, randomToken, randomHumanCode, encryptSecret, decryptSecret, hmacSha256, hashIp } = require('../src/lib/security');
const { faNum, faT, faInt, faPct, faMinutes, faToman } = require('../src/lib/format');
const { formatJalali } = require('../src/lib/jalali');
const { makeQrSvg } = require('../src/lib/qr');
const { t } = require('../src/lib/i18n');

test('تبدیل ارقام فارسی/عربی به لاتین', () => {
  assert.strictEqual(toLatinDigits('۰۹۱۲۱۲۳۴۵۶۷'), '09121234567');
  assert.strictEqual(toLatinDigits('٠٩١٢١٢٣٤٥٦٧'), '09121234567');
  assert.strictEqual(toLatinDigits('abc۱۲۳'), 'abc123');
  assert.strictEqual(toLatinDigits(null), '');
  assert.strictEqual(toLatinDigits(123), '123');
});

test('اعتبارسنجی موبایل ایرانی', () => {
  assert.strictEqual(isValidMobile('09121234567'), true);
  assert.strictEqual(isValidMobile('۰۹۱۲۱۲۳۴۵۶۷'), true);
  assert.strictEqual(isValidMobile('9121234567'), true);
  assert.strictEqual(isValidMobile('+989121234567'), true);
  assert.strictEqual(isValidMobile('08121234567'), false);
  assert.strictEqual(isValidMobile('0912123456'), false);
  assert.strictEqual(isValidMobile(''), false);
});

test('ماسک موبایل', () => {
  const m = maskMobile('09121234567');
  assert.ok(!m.includes('1234567'), 'نباید شماره کامل نمایش داده شود');
  assert.ok(m.includes('0912'));
});

test('safeReturnTo فقط مسیر داخلی می‌پذیرد', () => {
  assert.strictEqual(safeReturnTo('/center'), '/center');
  assert.strictEqual(safeReturnTo('/admin/centers?x=1'), '/admin/centers?x=1');
  assert.strictEqual(safeReturnTo('//evil.com'), '/');
  assert.strictEqual(safeReturnTo('https://evil.com'), '/');
  assert.strictEqual(safeReturnTo('javascript:alert(1)'), '/');
  assert.strictEqual(safeReturnTo(null), '/');
});

test('پاک‌سازی رشته ورودی', () => {
  assert.strictEqual(cleanStr('  سلام  '), 'سلام');
  // EJS به‌صورت پیش‌فرض escape می‌کند؛ cleanStr نباید HTML را دستکاری کند
  assert.strictEqual(cleanStr('<b>x</b>'), '<b>x</b>');
  assert.strictEqual(cleanStr(null), '');
  assert.strictEqual(cleanStr('a'.repeat(1000), 10).length, 10);
  assert.strictEqual(cleanStr('a\u0000b'), 'ab');
});

test('هش رمز عبور scrypt و بررسی آن', async () => {
  const h = await hashPassword('MyPass123!');
  assert.ok(h.startsWith('scrypt$'), `قالب هش: ${h.slice(0, 12)}`);
  assert.strictEqual(await verifyPassword('MyPass123!', h), true);
  assert.strictEqual(await verifyPassword('WrongPass', h), false);
  // نمک تصادفی: دو هش متفاوت
  assert.notStrictEqual(await hashPassword('x'), await hashPassword('x'));
});

test('توکن امن و کد انسانی', () => {
  const t1 = randomToken(32);
  const t2 = randomToken(32);
  assert.notStrictEqual(t1, t2);
  assert.ok(t1.length >= 40);
  const c = randomHumanCode(4);
  assert.strictEqual(c.length, 4);
  assert.ok(/^[A-Z0-9]+$/.test(c));
});

test('رمزنگاری AES-256-GCM رفت و برگشت', () => {
  const key = require('../config').app.appSecret || 'k'.repeat(64);
  const enc = encryptSecret('اطلاعات حساس', key);
  assert.ok(enc && enc.includes(':'), `قالب: ${String(enc).slice(0, 20)}`);
  assert.strictEqual(decryptSecret(enc, key), 'اطلاعات حساس');
  // دستکاری ciphertext باید شکست بخورد یا نتیجه نامعتبر بدهد
  const parts = enc.split(':');
  parts[2] = parts[2].slice(0, -2) + 'zz';
  let failed = false;
  try {
    const out = decryptSecret(parts.join(':'), key);
    if (out !== 'اطلاعات حساس') failed = true;
  } catch (e) {
    failed = true;
  }
  assert.strictEqual(failed, true);
});

test('HMAC و هش IP', () => {
  const a = hmacSha256('data', 'secret');
  const b = hmacSha256('data', 'secret');
  assert.strictEqual(a, b);
  assert.notStrictEqual(hmacSha256('data1', 'secret'), hmacSha256('data2', 'secret'));
  const ip1 = hashIp('192.168.1.1', 'salt');
  const ip2 = hashIp('192.168.1.1', 'salt');
  assert.strictEqual(ip1, ip2);
  assert.ok(ip1.length >= 32);
});

test('قالب‌بندی اعداد فارسی', () => {
  assert.strictEqual(faNum('1234'), '۱۲۳۴');
  assert.strictEqual(faNum(0), '۰');
  assert.strictEqual(faNum(null), '');
  assert.ok(faT(55.4).includes('۵۵'));
  assert.ok(faInt(1234).includes('۱٬۲۳۴'));
  assert.ok(faPct(42).includes('۴۲'));
  assert.ok(faPct(42).includes('٪'));
  assert.ok(faMinutes(90).includes('دقیقه'));
  assert.ok(faMinutes(90).includes('۱ ساعت'));
  assert.ok(faToman(50000).includes('تومان'));
});

test('تاریخ جلالی', () => {
  const j = formatJalali('2026-03-21');
  assert.ok(/۱۴۰۵/.test(j), `تاریخ فارسی: ${j}`);
  const long = formatJalali('2026-03-21', { long: true });
  assert.ok(/فروردین/.test(long), `ماه: ${long}`);
  assert.ok(/۱۴۰۵/.test(long));
  assert.strictEqual(formatJalali(null), '—');
  assert.strictEqual(formatJalali('2026-03-21', { latinDigits: true }), '1405/01/01');
});

test('تولید QR SVG', () => {
  const svg = makeQrSvg('https://example.com/t/ABC123', { size: 220 });
  assert.ok(svg.includes('<svg'));
  assert.ok(svg.length > 500);
  // ورودی طولانی‌تر ⇒ QR بزرگ‌تر
  const svg2 = makeQrSvg('https://example.com/t/' + 'X'.repeat(200), { size: 220 });
  assert.ok(svg2.length > svg.length);
});

test('اتصال MySQL: حالت سوکت یونیکس و TCP هر دو پشتیبانی می‌شوند', () => {
  const db = require('../src/db');
  const mysql2 = require('mysql2/promise');
  const orig = mysql2.createPool;
  let captured = null;
  mysql2.createPool = (cfg) => {
    captured = cfg;
    return { end() {}, query() {}, getConnection() {}, on() {} };
  };
  try {
    db.createMysql({ host: '/var/lib/mysql/mysql.sock', user: 'u', database: 'd' });
    assert.strictEqual(captured.socketPath, '/var/lib/mysql/mysql.sock', 'مسیر سوکت باید socketPath شود');
    assert.strictEqual(captured.host, undefined, 'در حالت سوکت host نباید ست شود');

    db.createMysql({ host: 'localhost', port: 3307, user: 'u', database: 'd' });
    assert.strictEqual(captured.host, 'localhost');
    assert.strictEqual(captured.port, 3307);
    assert.strictEqual(captured.socketPath, undefined);
    assert.strictEqual(captured.timezone, 'Z', 'تاریخ‌ها باید UTC باشند');
    assert.strictEqual(captured.charset, 'utf8mb4_unicode_ci');
  } finally {
    mysql2.createPool = orig;
  }
});

test('تست اتصال ویزارد هم سوکت یونیکس را می‌فهمد', async () => {
  const db = require('../src/db');
  const mysql2 = require('mysql2/promise');
  const orig = mysql2.createConnection;
  let captured = null;
  mysql2.createConnection = async (cfg) => {
    captured = cfg;
    return { query: async () => [[{ version: '8.0.36', charset: 'utf8mb4' }]] };
  };
  try {
    const socketRes = await db.testConnection({ host: '/tmp/mysql.sock', user: 'u', database: 'd' });
    assert.strictEqual(socketRes.ok, true);
    assert.strictEqual(captured.socketPath, '/tmp/mysql.sock');
    assert.strictEqual(captured.host, undefined);

    const tcpRes = await db.testConnection({ host: 'db.example.com', port: 3307, user: 'u', database: 'd' });
    assert.strictEqual(tcpRes.ok, true);
    assert.strictEqual(captured.host, 'db.example.com');
    assert.strictEqual(captured.port, 3307);
    assert.strictEqual(captured.socketPath, undefined);
  } finally {
    mysql2.createConnection = orig;
  }
});

test('متن‌های فارسی از حروف عربی استفاده نمی‌کنند (ي/ك/ة)', () => {
  const fs = require('fs');
  const path = require('path');
  const root = path.join(__dirname, '..');
  const dirs = ['src', 'views', 'public/js'];
  const bad = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.(js|ejs)$/.test(e.name)) {
        const txt = fs.readFileSync(full, 'utf8');
        if (/[\u064A\u0643\u0629]/.test(txt)) bad.push(path.relative(root, full));
      }
    }
  };
  for (const d of dirs) if (fs.existsSync(path.join(root, d))) walk(path.join(root, d));
  assert.deepStrictEqual(bad, [], 'حروف عربی در این فایل‌ها: ' + bad.join(', '));
});

test('دیکشنری i18n', () => {
  assert.strictEqual(t('app.name'), 'روان‌سنج');
  assert.strictEqual(t('auth.login'), 'ورود');
  assert.strictEqual(t('missing.key.value'), 'missing.key.value');
  assert.ok(t('errors.notFound').includes('یافت'));
});
