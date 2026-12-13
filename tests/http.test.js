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

  await t.test('حالت‌های لبه: مهلت، رفرش، توکن نامعتبر، کوکی دستکاری‌شده', async () => {
    // توکن جدید
    let r = await centerAgent.get('/center/tokens/new');
    r = await centerAgent.post('/center/tokens').type('form').send({ _csrf: csrfOf(r.text), client_name: 'تست لبه', ttl_hours: '24' });
    const token = await db.get().get('SELECT * FROM tokens ORDER BY id DESC LIMIT 1');

    const g = request.agent(app);
    r = await g.get('/t/' + token.public_code);
    assert.match(r.text, /شروع|خوش/);
    r = await g.post('/t/' + token.public_code + '/start').type('form').send({ _csrf: csrfOf(r.text), given: 'الف', family: 'ب', mobile: '09120000011', gender: 'male', consent: '1' });
    const url = r.headers.location;

    // رفرش لینک کارت: باید به همان جلسه برگردد (نه جلسه جدید)
    const again = await g.get('/t/' + token.public_code);
    assert.strictEqual(again.status, 302);
    assert.strictEqual(again.headers.location, url, 'رفرش نباید جلسه دوم بسازد');

    // چند پاسخ سپس رفرش صفحه آزمون
    for (let i = 0; i < 5; i++) {
      const d = await g.get(url + '/data');
      await g.post(url + '/answer').send({ question_id: d.body.data.question.id, value: 2, reaction_ms: 2000 });
    }
    const page = await g.get(url);
    assert.strictEqual(page.status, 200);

    // کوکی مهمان دستکاری‌شده
    const session = await db.get().get('SELECT * FROM sessions ORDER BY id DESC LIMIT 1');
    const bad = request.agent(app);
    bad.set('Cookie', ['rs_guest=' + session.id + ':wrong-token-value']);
    const tampered = await bad.get(url + '/data');
    assert.strictEqual(tampered.status, 403, 'کوکی نامعتبر باید ۴۰۳ بدهد');

    // اتمام مهلت: جلسه abandoned و بدون حلقه ریدایرکت
    await db.get().run("UPDATE sessions SET deadline_at = '2020-01-01 00:00:00' WHERE id = ?", [session.id]);
    const afterDeadline = await g.get(url + '/data');
    assert.strictEqual(afterDeadline.body.data.done, true);
    assert.strictEqual(afterDeadline.body.data.reason, 'deadline');
    const answerAfter = await g.post(url + '/answer').send({ question_id: 1, value: 2 });
    assert.strictEqual(answerAfter.body.ok, false);
    const st = await db.get().get('SELECT status FROM sessions WHERE id = ?', [session.id]);
    assert.strictEqual(st.status, 'abandoned');

    // صفحه آزمون و گزارش برای جلسه نیمه‌کاره: پیام روشن، نه ریدایرکت حلقه‌ای
    const examPage = await g.get(url);
    assert.strictEqual(examPage.status, 410);
    const rep = await g.get(url + '/report');
    assert.strictEqual(rep.status, 410);
    assert.match(rep.text, /تکمیل نشده|گزارش/);

    // شناسه ناموجود
    const unknown = await g.get('/exam/00000000-0000-4000-8000-000000000000');
    assert.strictEqual(unknown.status, 404);
  });

  await t.test('پشتیبانی: سوپرادمین گزارش هر مرکز را می‌بیند، اما با center_id غلط نه', async () => {
    const sess = await db.get().get("SELECT id, center_id FROM sessions WHERE status = 'completed' ORDER BY id DESC LIMIT 1");
    assert.ok(sess, 'یک جلسه تکمیل‌شده لازم است');
    const admin = request.agent(app);
    const lp = await admin.get('/login');
    await admin.post('/login').type('form').send({ username: 'admin', password: 'Admin12345', _csrf: csrfOf(lp.text) });
    const detail = await admin.get('/admin/sessions/' + sess.id);
    assert.strictEqual(detail.status, 200);
    const link = detail.text.match(/href="(\/center\/reports\/\d+\?center_id=\d+)"/);
    assert.ok(link, 'لینک گزارش کامل باید در صفحه جزئیات باشد');
    const rep = await admin.get(link[1].replace(/&amp;/g, '&'));
    assert.strictEqual(rep.status, 200, 'سوپرادمین باید گزارش را ببیند');

    const anyReport = await db.get().get('SELECT id FROM result_reports LIMIT 1');
    const wrong = await admin.get('/center/reports/' + anyReport.id + '?center_id=424242');
    assert.strictEqual(wrong.status, 404, 'جلوگیری از دسترسی به گزارش مرکز دیگر حتی برای مدیر');
  });

  await t.test('قطع پایگاه‌داده: ۵۰۳ با پیام کنش‌پذیر، نه ۵۰۰ مبهم', async () => {
    const orig = db.get;
    const boom = () => {
      const e = new Error('connect ECONNREFUSED 127.0.0.1:3306');
      e.code = 'ECONNREFUSED';
      throw e;
    };
    db.get = () => ({ all: async () => boom(), get: async () => boom(), run: async () => boom(), scalar: async () => boom(), tx: async () => boom() });
    try {
      const api = await request(app).get('/exam/00000000-0000-0000-0000-000000000000/data').set('Accept', 'application/json');
      assert.strictEqual(api.status, 503);
      assert.strictEqual(api.body.error.code, 'DB_UNAVAILABLE');
      assert.match(api.body.error.message, /محفوظ/);
    } finally {
      db.get = orig;
    }
  });

  await t.test('SEO: صفحه عمومی ایندکس‌پذیر است و صفحات خصوصی نه', async () => {
    const home = await request(app).get('/');
    assert.strictEqual(home.status, 200);
    assert.match(home.text, /name="robots" content="index, follow"/);
    assert.match(home.text, /name="description" content="[^"]{40,}"/);
    assert.match(home.text, /property="og:title"/);
    assert.match(home.text, /property="og:description"/);

    const login = await request(app).get('/login');
    assert.match(login.text, /name="robots" content="noindex, nofollow"/);
    assert.ok(!/property="og:title"/.test(login.text), 'صفحه ورود نباید تگ OG عمومی داشته باشد');

    const robots = await request(app).get('/robots.txt');
    assert.strictEqual(robots.status, 200);
    assert.match(robots.text, /Disallow: \/admin/);
    assert.match(robots.text, /Disallow: \/t\//);
  });

  await t.test('لایسنس منقضی: گزارش‌های قبلی می‌مانند، آزمون جدید مسدود می‌شود', async () => {
    const lic = await db.get().get("SELECT * FROM licenses WHERE status = 'active' LIMIT 1");
    assert.ok(lic);
    const origExpiry = lic.expires_at;
    try {
      await db.get().run("UPDATE licenses SET expires_at = '2020-01-01 00:00:00' WHERE id = ?", [lic.id]);

      const dash = await centerAgent.get('/center');
      assert.strictEqual(dash.status, 200, 'داشبورد باید باز باشد');
      assert.match(dash.text, /منقضی/, 'بنر تمدید باید نمایش داده شود');
      assert.ok(!/کارت آزمون جدید/.test(dash.text), 'دکمه ساخت کارت باید پنهان شود');

      const reports = await centerAgent.get('/center/reports');
      assert.strictEqual(reports.status, 200, 'گزارش‌های قبلی باید در دسترس بمانند');

      const newToken = await centerAgent.get('/center/tokens/new');
      assert.strictEqual(newToken.status, 403, 'ساخت کارت جدید باید مسدود شود');
    } finally {
      await db.get().run('UPDATE licenses SET expires_at = ? WHERE id = ?', [origExpiry, lic.id]);
    }
  });

  await t.test('آزمون یک‌طرفه است: ترتیب اجباری و پاسخ قبلی قابل تغییر نیست', async () => {
    // ساخت کارت و شروع جلسه تازه
    const np = await centerAgent.get('/center/tokens/new');
    await centerAgent.post('/center/tokens').type('form').send({ _csrf: csrfOf(np.text), client_name: 'یک‌طرفه', ttl_hours: '2' });
    const tok = await db.get().get("SELECT public_code FROM tokens WHERE status = 'open' ORDER BY id DESC LIMIT 1");
    const g = request.agent(app);
    const tp = await g.get('/t/' + tok.public_code);
    const reg = await g.post('/t/' + tok.public_code + '/start').type('form').send({
      _csrf: csrfOf(tp.text), given: 'علی', family: 'آزمون', mobile: '09123334444', gender: 'male', consent: 'on',
    });
    assert.strictEqual(reg.status, 302);
    const uuid = reg.headers.location.split('/').pop();

    const d1 = JSON.parse((await g.get('/exam/' + uuid + '/data')).text).data;
    const q1 = d1.question.id;

    // پاسخ صحیح اول
    const a1 = await g.post('/exam/' + uuid + '/answer').send({ question_id: q1, value: 2, reaction_ms: 800 });
    assert.strictEqual(a1.status, 200);

    const d2 = JSON.parse((await g.get('/exam/' + uuid + '/data')).text).data;
    const q2 = d2.question.id;

    // تغییر پاسخ قبلی ممنوع
    const change = await g.post('/exam/' + uuid + '/answer').send({ question_id: q1, value: 4, reaction_ms: 300 });
    assert.strictEqual(change.status, 409);
    assert.strictEqual(JSON.parse(change.text).error.code, 'ANSWER_LOCKED');

    // پرش به سوال دیگر ممنوع
    const far = await db.get().all('SELECT id FROM questions ORDER BY id LIMIT 6');
    const skip = far.map((x) => x.id).find((id) => id !== q1 && id !== q2);
    const skipRes = await g.post('/exam/' + uuid + '/answer').send({ question_id: skip, value: 2, reaction_ms: 800 });
    assert.strictEqual(skipRes.status, 409);
    assert.strictEqual(JSON.parse(skipRes.text).error.code, 'ORDER');

    // پاسخ درست بعدی مجاز
    const a2 = await g.post('/exam/' + uuid + '/answer').send({ question_id: q2, value: 2, reaction_ms: 900 });
    assert.strictEqual(a2.status, 200);

    // تکرار همان درخواست (قطعی شبکه) مجاز و بی‌اثر
    const replay = await g.post('/exam/' + uuid + '/answer').send({ question_id: q2, value: 2, reaction_ms: 1100 });
    assert.strictEqual(replay.status, 200);
  });

  await t.test('چرخه سهمیه: ساخت، لغو و انقضای کارت', async () => {
    const before = await db.get().get('SELECT clients_used FROM licenses LIMIT 1');
    const base = Number(before.clients_used);

    // ساخت ۳ کارت
    for (let i = 0; i < 3; i++) {
      const p = await centerAgent.get('/center/tokens/new');
      const r = await centerAgent.post('/center/tokens').type('form').send({ _csrf: csrfOf(p.text), client_name: 'سهمیه ' + i, ttl_hours: '1' });
      assert.strictEqual(r.status, 302);
    }
    let lic = await db.get().get('SELECT clients_used FROM licenses LIMIT 1');
    assert.strictEqual(Number(lic.clients_used), base + 3, 'هر کارت یک واحد سهمیه');

    // لغو یکی → آزادسازی
    const open = await db.get().get("SELECT id FROM tokens WHERE status = 'open' ORDER BY id LIMIT 1");
    const page = await centerAgent.get('/center/tokens/' + open.id);
    const rv = await centerAgent.post('/center/tokens/' + open.id + '/revoke').type('form').send({ _csrf: csrfOf(page.text) });
    assert.strictEqual(rv.status, 302);
    lic = await db.get().get('SELECT clients_used FROM licenses LIMIT 1');
    assert.strictEqual(Number(lic.clients_used), base + 2, 'لغو باید سهمیه را آزاد کند');

    // انقضای بقیه → sweep هنگام باز کردن صفحه کارت‌ها
    await db.get().run("UPDATE tokens SET expires_at = '2020-01-01 00:00:00' WHERE status = 'open'");
    const list = await centerAgent.get('/center/tokens');
    assert.strictEqual(list.status, 200);
    lic = await db.get().get('SELECT clients_used FROM licenses LIMIT 1');
    assert.strictEqual(Number(lic.clients_used), base, 'کارت منقضی باید سهمیه را آزاد کند');

    // کارت منقضی به مراجع پیام روشن می‌دهد
    const dead = await db.get().get("SELECT public_code FROM tokens WHERE status = 'expired' LIMIT 1");
    assert.ok(dead);
    const visit = await request(app).get('/t/' + dead.public_code);
    assert.strictEqual(visit.status, 409);
    assert.match(visit.text, /مهلت|پایان/);
  });

  await adapter.close();
});
