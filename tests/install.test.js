'use strict';

/**
 * تست ویزارد نصب کامل (روی MariaDB-WASM)
 * ---------------------------------------------------
 * تأیید می‌کند: بررسی پیش‌نیاز، اتصال، ساخت جداول، seed، ساخت مدیر،
 * نوشتن فایل پیکربندی، قفل نصب و مسدودشدن نصب مجدد.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

const HAS_LITE4 = (() => {
  try {
    fs.accessSync(path.join(__dirname, '..', 'node_modules', 'lite4mariadb', 'dist', 'index.mjs'));
    return true;
  } catch {
    return false;
  }
})();

let request = null;
try {
  request = require('supertest');
} catch {
  request = null;
}

const skip = !HAS_LITE4 || !request;

test('ویزارد نصب از صفر تا پایان', { skip: skip && 'lite4mariadb و supertest لازم است' }, async () => {
  // مسیر storage مجزا برای این تست — باید قبل از بارگذاری config ست شود
  const tmpStorage = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-install-'));
  process.env.RS_STORAGE_DIR = tmpStorage;
  process.env.RS_TEST_MODE = '1';
  process.env.RS_INSTALLED_OVERRIDE = '0';
  process.env.APP_SECRET = process.env.APP_SECRET || 'install-test-app-secret';
  process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'install-test-session';

  const { makeTestDb } = require('./helpers/maria');
  const wasm = await makeTestDb();
  const db = require('../src/db');
  const realCreate = db.createMysql;
  db.createMysql = () => wasm;
  db.testConnection = async () => ({ ok: true, info: { version: 'wasm' } });
  db.ensureDatabase = async () => ({ ok: true });
  db.setAdapter(wasm);

  const { createApp } = require('../src/app');
  const app = createApp();
  const agent = request.agent(app);
  const csrfOf = (html) => {
    const m = html.match(/name="_csrf" value="([^"]+)"/) || html.match(/name="csrf-token" content="([^"]+)"/);
    return m ? m[1] : null;
  };

  try {
    let r = await agent.get('/install');
    assert.strictEqual(r.status, 200);
    assert.ok(/خوش آمدید|نصب/.test(r.text));

    // مرحله ۱: پیش‌نیازها
    r = await agent.get('/install/step1');
    assert.strictEqual(r.status, 200);

    // مرحله ۲: پایگاه‌داده
    r = await agent.get('/install/step2');
    assert.strictEqual(r.status, 200);
    r = await agent
      .post('/install/step2')
      .type('form')
      .send({ _csrf: csrfOf(r.text), host: 'localhost', port: '3306', user: 'rs_user', password: 'dbpass', name: 'ravansanj_test' });
    assert.strictEqual(r.status, 302);
    assert.strictEqual(r.headers.location, '/install/step3');

    // مرحله ۳: مدیر — اعتبارسنجی رمز ضعیف
    r = await agent.get('/install/step3');
    assert.strictEqual(r.status, 200);
    const weak = await agent
      .post('/install/step3')
      .type('form')
      .send({ _csrf: csrfOf(r.text), username: 'manager', password: '123', confirm: '123', name: 'مدیر' });
    assert.strictEqual(weak.status, 422, 'رمز ضعیف باید رد شود');

    // رمز معتبر
    r = await agent.get('/install/step3');
    r = await agent
      .post('/install/step3')
      .type('form')
      .send({ _csrf: csrfOf(r.text), username: 'superadmin', password: 'SuperPass123', confirm: 'SuperPass123', name: 'مدیر ارشد' });
    assert.strictEqual(r.status, 302);
    assert.strictEqual(r.headers.location, '/install/step4');

    // مرحله ۴: خلاصه و نصب
    r = await agent.get('/install/step4');
    assert.strictEqual(r.status, 200);
    r = await agent.post('/install/step4').type('form').send({ _csrf: csrfOf(r.text) });
    assert.strictEqual(r.status, 302);
    assert.strictEqual(r.headers.location, '/install/done');

    // صفحه پایان
    r = await agent.get('/install/done');
    assert.strictEqual(r.status, 200);

    // بررسی داده‌ها
    const admin = await wasm.get('SELECT * FROM accounts WHERE username = ?', ['superadmin']);
    assert.ok(admin, 'مدیر ساخته شد');
    assert.strictEqual(admin.role, 'superadmin');
    assert.ok(String(admin.password_hash).startsWith('scrypt$'));

    const q = await wasm.get('SELECT COUNT(*) AS n FROM questions');
    assert.strictEqual(Number(q.n), 451, 'همه سوالات seed شد');

    const d = await wasm.get('SELECT COUNT(*) AS n FROM domains');
    assert.strictEqual(Number(d.n), 5);

    const f = await wasm.get('SELECT COUNT(*) AS n FROM facets');
    assert.strictEqual(Number(f.n), 30);

    const e = await wasm.get('SELECT * FROM exams WHERE code = ?', ['NEO-PIR']);
    assert.ok(e, 'آزمون NEO-PIR ساخته شد');

    const pkg = await wasm.get('SELECT COUNT(*) AS n FROM packages');
    assert.ok(Number(pkg.n) >= 3, 'بسته‌های پیش‌فرض');

    const sett = await wasm.get('SELECT * FROM settings WHERE skey = ?', ['app_name']);
    assert.ok(sett, 'تنظیمات پایه');

    // فایل‌های نصب
    assert.ok(fs.existsSync(path.join(tmpStorage, 'installed.lock')), 'قفل نصب');
    const cfgPath = path.join(tmpStorage, 'config.json');
    assert.ok(fs.existsSync(cfgPath), 'فایل پیکربندی');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    assert.strictEqual(cfg.db.name, 'ravansanj_test', 'نام پایگاه‌داده در پیکربندی');
    assert.strictEqual(cfg.db.user, 'rs_user');
    assert.ok(cfg.app && cfg.app.appSecret && cfg.app.sessionSecret, 'کلیدهای امنیتی');
    const mode = fs.statSync(cfgPath).mode & 0o777;
    assert.strictEqual(mode.toString(8), '600', 'دسترسی فایل پیکربندی 0600');

    // نصب مجدد مسدود است
    process.env.RS_INSTALLED_OVERRIDE = '1';
    const anon = request.agent(app);
    r = await anon.get('/install');
    assert.strictEqual(r.status, 404, 'نصب مجدد باید ۴۰۴ باشد');
    r = await anon.get('/install/step2');
    assert.strictEqual(r.status, 404);
  } finally {
    db.createMysql = realCreate;
    delete process.env.RS_INSTALLED_OVERRIDE;
    await wasm.close();
  }
});
