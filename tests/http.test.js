'use strict';

/**
 * تست‌های یکپارچه HTTP — روی MariaDB-WASM
 * پوشش: نصب، ورود، ساخت مرکز، توکن، آزمون کامل، گزارش، جداسازی مراکز
 */

const test = require('node:test');
const assert = require('node:assert');

const HAS_LITE4 = (() => {
  try {
    // lite4mariadb فقط ESM است؛ وجود فایل build کافی است
    require('fs').accessSync(require('path').join(__dirname, '..', 'node_modules', 'lite4mariadb', 'dist', 'index.mjs'));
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

test('جریان کامل HTTP', { skip: skip && 'نصب lite4mariadb و supertest لازم است' }, async (t) => {
  process.env.RS_TEST_MODE = '1';
  process.env.RS_INSTALLED_OVERRIDE = '1';
  process.env.APP_SECRET = process.env.APP_SECRET || 'test-secret';
  process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session';

  const { createTestServer } = require('./helpers/server-harness');
  const db = require('../src/db');
  const { app, adapter } = await createTestServer();
  const centerAgent = request.agent(app);
  const guest = request.agent(app);

  const csrfOf = (html, tag = 'name="_csrf" value="') => {
    const m = html.match(new RegExp(tag + '([^"]+)"'));
    return m ? m[1] : null;
  };

  await t.test('صفحه ورود و محافظ نصب', async () => {
    const r = await request(app).get('/login');
    assert.strictEqual(r.status, 200);
    assert.ok(r.text.includes('ورود'));
    assert.ok(csrfOf(r.text));
    // CSRF اجباری است
    const bad = await request(app).post('/login').type('form').send({ username: 'admin', password: 'Admin12345' });
    assert.ok(bad.status === 403 || bad.status === 400, `بدون CSRF: ${bad.status}`);
  });

  await t.test('ورود مدیر و مشاهده داشبورد', async () => {
    const login = request.agent(app);
    let r = await login.get('/login');
    r = await login.post('/login').type('form').send({ username: 'admin', password: 'Admin12345', _csrf: csrfOf(r.text) });
    assert.strictEqual(r.status, 302);
    assert.strictEqual(r.headers.location, '/admin');
    r = await login.get('/admin');
    assert.strictEqual(r.status, 200);
    // ورود با رمز اشتباه
    const badAgent = request.agent(app);
    let b = await badAgent.get('/login');
    b = await badAgent.post('/login').type('form').send({ username: 'admin', password: 'WRONG', _csrf: csrfOf(b.text) });
    assert.strictEqual(b.status, 200);
    assert.ok(/نادرست|اشتباه|نامعتبر/.test(b.text));
  });

  await t.test('ساخت مرکز + لایسنس + حساب در یک تراکنش', async () => {
    const admin = request.agent(app);
    let r = await admin.get('/login');
    await admin.post('/login').type('form').send({ username: 'admin', password: 'Admin12345', _csrf: csrfOf(r.text) });
    r = await admin.get('/admin/centers/new');
    assert.strictEqual(r.status, 200);
    r = await admin
      .post('/admin/centers')
      .type('form')
      .send({
        _csrf: csrfOf(r.text),
        name: 'مرکز تست دو',
        owner_name: 'دکتر رضایی',
        mobile: '09129998877',
        username: 'center_two',
        password: 'Center22345',
        package_code: 'starter',
        expires_months: '12',
        city: 'مشهد',
        province: 'خراسان رضوی',
      });
    assert.strictEqual(r.status, 302);
    const row = await db
      .get()
      .get(
        `SELECT c.id, l.code, l.status AS lic, a.username FROM centers c
         JOIN licenses l ON l.center_id = c.id JOIN accounts a ON a.center_id = c.id
         WHERE a.username = ?`,
        ['center_two']
      );
    assert.ok(row, 'مرکز/لایسنس/حساب ساخته شد');
    assert.match(row.code, /^RS-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    assert.strictEqual(row.lic, 'active');
  });

  await t.test('ورود مرکز و ساخت کارت آزمون (توکن)', async () => {
    let r = await centerAgent.get('/login');
    r = await centerAgent.post('/login').type('form').send({ username: 'center1', password: 'Center12345', _csrf: csrfOf(r.text) });
    assert.strictEqual(r.status, 302);
    assert.strictEqual(r.headers.location, '/center');

    r = await centerAgent.get('/center/tokens/new');
    assert.strictEqual(r.status, 200);
    r = await centerAgent
      .post('/center/tokens')
      .type('form')
      .send({ _csrf: csrfOf(r.text), client_name: 'سلما محمدی', client_mobile: '09121234599', ttl_hours: '48' });
    assert.strictEqual(r.status, 302);
    const token = await db.get().get('SELECT * FROM tokens ORDER BY id DESC LIMIT 1');
    assert.ok(token && token.public_code);
    assert.strictEqual(token.status, 'open');
  });

  await t.test('لندینگ عمومی توکن + ثبت‌نام + شروع آزمون', async () => {
    const token = await db.get().get('SELECT * FROM tokens ORDER BY id DESC LIMIT 1');
    let r = await guest.get('/t/' + token.public_code);
    assert.strictEqual(r.status, 200);
    assert.ok(r.text.includes('شروع') || r.text.includes('خوش'));
    r = await guest
      .post('/t/' + token.public_code + '/start')
      .type('form')
      .send({ _csrf: csrfOf(r.text), given: 'سلما', family: 'محمدی', mobile: '09121234599', gender: 'female', consent: '1' });
    assert.strictEqual(r.status, 302);
    assert.match(r.headers.location, /^\/exam\/[0-9a-f-]{36}$/);
    const url = r.headers.location;
    r = await guest.get(url + '/data');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.ok, true);
    assert.strictEqual(r.body.data.done, false);
    assert.ok(r.body.data.question && r.body.data.question.text);
  });

  await t.test('پاسخ‌دهی کامل تا پایان تطبیقی + تولید گزارش', async () => {
    const session = await db.get().get("SELECT * FROM sessions WHERE status = 'inprogress' ORDER BY id DESC LIMIT 1");
    assert.ok(session, 'جلسه در حال اجرا');
    const url = '/exam/' + session.uuid;
    let answered = 0;
    let done = false;
    for (let i = 0; i < 200 && !done; i++) {
      const d = await guest.get(url + '/data');
      assert.strictEqual(d.body.ok, true, JSON.stringify(d.body));
      if (d.body.data.done) {
        done = true;
        break;
      }
      const q = d.body.data.question;
      const a = await guest.post(url + '/answer').send({ question_id: q.id, value: 3, reaction_ms: 1600 });
      assert.strictEqual(a.body.ok, true, JSON.stringify(a.body));
      answered++;
      if (a.body.data.done) done = true;
    }
    assert.strictEqual(done, true, 'آزمون باید تمام شود');
    assert.ok(answered >= 90, `تعداد پاسخ ${answered}`);

    const report = await guest.get(url + '/report');
    assert.strictEqual(report.status, 200);
    assert.ok(report.text.includes('گزارش'));
    const row = await db.get().get('SELECT * FROM result_reports WHERE session_id = ?', [session.id]);
    assert.ok(row, 'گزارش ذخیره شده');
    const scores = JSON.parse(row.scores_json);
    assert.strictEqual(scores.domains.length, 5);
    assert.strictEqual(scores.facets.length, 30);
  });

  await t.test('توکن پس از مصرف، دوباره قابل استفاده نیست', async () => {
    const token = await db.get().get('SELECT * FROM tokens ORDER BY id DESC LIMIT 1');
    assert.strictEqual(token.status, 'consumed');
    const r = await request(app).get('/t/' + token.public_code);
    // صفحه پیام دوستانه (با کد وضعیت منطقی) و نه شروع مجدد آزمون
    assert.ok(r.status === 409 || r.status === 200, `status=${r.status}`);
    assert.match(r.text, /استفاده|مصرف|قبلاً|تکمیل/, 'پیام توکن مصرف‌شده');
    const again = await request(app).post('/t/' + token.public_code + '/start').type('form').send({ given: 'x', family: 'y', mobile: '09120000009', consent: '1' });
    assert.ok(again.status >= 400, 'شروع مجدد باید رد شود');
  });

  await t.test('مرکز گزارش را می‌بیند و مرکز دیگر نه (جداسازی)', async () => {
    const row = await db.get().get('SELECT * FROM result_reports ORDER BY id DESC LIMIT 1');
    let r = await centerAgent.get('/center/reports');
    assert.strictEqual(r.status, 200);
    r = await centerAgent.get('/center/reports/' + row.id);
    assert.strictEqual(r.status, 200);
    assert.ok(r.text.includes('NEO') || r.text.includes('عوامل'));

    const other = request.agent(app);
    let o = await other.get('/login');
    await other.post('/login').type('form').send({ username: 'center_two', password: 'Center22345', _csrf: csrfOf(o.text) });
    o = await other.get('/center/reports/' + row.id);
    assert.strictEqual(o.status, 404, 'مرکز دیگر نباید گزارش را ببیند');
    o = await other.get('/center/clients');
    assert.strictEqual(o.status, 200);
    assert.ok(!o.text.includes('سلما'), 'نام مراجع مرکز دیگر نباید افشا شود');
  });

  await t.test('دسترسی بدون ورود به پنل‌ها مسدود است', async () => {
    const anon = request.agent(app);
    for (const u of ['/admin', '/center', '/center/clients', '/admin/centers']) {
      const r = await anon.get(u);
      assert.strictEqual(r.status, 302, `${u}`);
      assert.match(r.headers.location, /\/login/);
    }
    // مرکز نباید به پنل مدیر دسترسی داشته باشد
    const r = await centerAgent.get('/admin');
    assert.ok(r.status === 403 || r.status === 302);
  });

  await t.test('پاسخ سوال خارج از ترتیب/طرح رد می‌شود', async () => {
    // ساخت توکن جدید و شروع
    let r = await centerAgent.get('/center/tokens/new');
    r = await centerAgent.post('/center/tokens').type('form').send({ _csrf: csrfOf(r.text), client_name: 'آزمون امنیت', ttl_hours: '24' });
    const token = await db.get().get('SELECT * FROM tokens ORDER BY id DESC LIMIT 1');
    const g = request.agent(app);
    r = await g.get('/t/' + token.public_code);
    r = await g.post('/t/' + token.public_code + '/start').type('form').send({ _csrf: csrfOf(r.text), given: 'الف', family: 'ب', mobile: '09120000001', gender: 'male', consent: '1' });
    const url = r.headers.location;
    const d = await g.get(url + '/data');
    const wrongId = d.body.data.question.id + 9999;
    const bad = await g.post(url + '/answer').send({ question_id: wrongId, value: 2 });
    assert.strictEqual(bad.body.ok, false);
    assert.ok(['ORDER', 'NOT_FOUND'].includes(bad.body.error.code), JSON.stringify(bad.body));
  });

  await adapter.close();
});
