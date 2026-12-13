'use strict';
/**
 * tests/store.test.js — لایه داده (درایر فایل) + ایزولاسیون چنداجاره‌ای.
 * هر تست پوشه داده موقت خودش را می‌سازد (RAZI_DATA_DIR) تا داده پروژه دست‌نخورده بماند.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

function freshDir(tag) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'razi-' + tag + '-'));
  return d;
}
function loadStores(tag) {
  const dir = freshDir(tag);
  for (const k of Object.keys(require.cache)) {
    if (k.includes(path.sep + 'server' + path.sep) || k.includes(path.sep + 'razi' + path.sep)) delete require.cache[k];
  }
  process.env.RAZI_DRIVER = 'file';
  process.env.RAZI_DATA_DIR = dir;
  const cfg = require('../server/config');
  const FileStore = require('../server/store/file');
  return { dir, cfg, FileStore };
}

test('FileStore: درج/خواندش/شمردن/به‌روزرسانی/حذف', async () => {
  const { FileStore } = loadStores('crud');
  const st = new FileStore({ dataDir: freshDir('crud2') });
  await st.init();
  const id = await st.insert('clients', { center_id: 1, first_name: 'سارا' });
  assert.strictEqual(typeof id, 'number');
  assert.strictEqual(await st.count('clients', { where: { center_id: 1 } }), 1);
  const one = await st.findOne('clients', { where: { id } });
  assert.strictEqual(one.first_name, 'سارا');
  assert.ok(one.created_at, 'stamps created_at');
  const n = await st.update('clients', { id }, { last_name: 'کاظمی' });
  assert.strictEqual(n, 1);
  assert.strictEqual((await st.findOne('clients', { where: { id } })).last_name, 'کاظمی');
  assert.strictEqual(await st.remove('clients', { id }), 1);
  assert.strictEqual(await st.count('clients', { where: {} }), 0);
});

test('FileStore: داده روی دیسک می‌ماند و در پروسه بعد خوانده می‌شود', async () => {
  const dir = freshDir('persist');
  const A = new (require('../server/store/file'))({ dataDir: dir });
  await A.init();
  await A.insert('items', { code: 'N01', text: 'متن', a: 1.2, b: 0.3 });
  await A.insert('items', { code: 'N02', text: 'متن دو', a: 1.1, b: -0.2 });
  assert.ok(fs.existsSync(path.join(dir, 'db', 'items.json')), 'فایل جدول ساخته شد');

  // «پروسه دوم»: نمونه جدید، بدون init — نباید داده پاک شود
  const B = new (require('../server/store/file'))({ dataDir: dir });
  assert.strictEqual(await B.count('items', { where: {} }), 2, 'بدون init هم داده حفظ می‌شود');
  const rows = await B.find('items', { where: {}, order: 'code', dir: 'asc' });
  assert.deepStrictEqual(rows.map((r) => r.code), ['N01', 'N02']);
});

test('FileStore: _table روی فایل خراب کرش نمی‌کند', async () => {
  const dir = freshDir('broken');
  fs.mkdirSync(path.join(dir, 'db'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'db', 'sessions.json'), '{ this is not json');
  const st = new (require('../server/store/file'))({ dataDir: dir });
  await st.init();
  assert.strictEqual(await st.count('sessions', { where: {} }), 0, 'فایل خراب → جدول خالی');
  const id = await st.insert('sessions', { token: 'abc' });
  assert.ok(id >= 1);
});

test('FileStore: شرط‌های ترکیبی (in, like, gte/lte, isNull, null)', async () => {
  const st = new (require('../server/store/file'))({ dataDir: freshDir('where') });
  await st.init();
  await st.insertMany('clients', [
    { center_id: 1, first_name: 'نگار', city: 'تهران', age: 30 },
    { center_id: 1, first_name: 'امیر', city: 'شیراز', age: 41 },
    { center_id: 2, first_name: 'سارا', city: 'تهران', age: 25 },
    { center_id: 1, first_name: 'رضا', city: null, age: null },
  ]);
  assert.strictEqual((await st.find('clients', { where: { city: { in: ['تهران', 'اصفهان'] } } })).length, 2);
  assert.strictEqual((await st.find('clients', { where: { city: { like: 'شیر' } } })).length, 1);
  assert.strictEqual((await st.find('clients', { where: { city: null } })).length, 1);
  assert.strictEqual((await st.find('clients', { where: { age: { gte: 30 } } })).length, 2);
  assert.strictEqual((await st.find('clients', { where: { age: { gte: 26, lte: 35 } } })).length, 1, 'فقط نگار (۳۰) در بازه است');
  assert.strictEqual((await st.find('clients', { where: { age: { gte: 25 } } })).length, 3, 'null رد می‌شود');
  assert.strictEqual((await st.find('clients', { where: { first_name: { in: ['رضا', 'سارا'] } } })).length, 2);
  assert.strictEqual((await st.find('clients', { where: { city: { isNull: true } } })).length, 1);
  assert.strictEqual((await st.find('clients', { where: { city: { isNull: false } } })).length, 3);
  assert.strictEqual((await st.find('clients', { where: { first_name: { ne: 'رضا' }, center_id: 1 } })).length, 2);
  assert.strictEqual((await st.find('clients', { where: { center_id: 1, city: 'تهران' } })).length, 1);
  const limited = await st.find('clients', { where: {}, order: 'age', dir: 'desc', limit: 2 });
  assert.strictEqual(limited.length, 2);
});

test('FileStore: tx — تغییرات درون تراکنش نوشته می‌شود', async () => {
  const st = new (require('../server/store/file'))({ dataDir: freshDir('tx') });
  await st.init();
  const r = await st.tx(async (conn) => {
    const a = await conn.insert('clients', { center_id: 1, first_name: 'الف' });
    await conn.insert('sessions', { center_id: 1, client_id: a, token: 'tk1' });
    return a;
  });
  assert.ok(r >= 1);
  assert.strictEqual(await st.count('sessions', { where: { center_id: 1 } }), 1);
  assert.strictEqual(await st.count('clients', { where: { center_id: 1 } }), 1);
});

test('db.assertScope: جدول tenant-دار بدون center_id رد می‌شود (fail-closed)', () => {
  const { assertScope, TENANT_TABLES } = require('../server/store');
  assert.ok(TENANT_TABLES.has('clients') && TENANT_TABLES.has('sessions'));
  assert.ok(!TENANT_TABLES.has('items'));
  assert.doesNotThrow(() => assertScope('clients', { center_id: 3 }));
  assert.doesNotThrow(() => assertScope('clients', {}, { scopeBypass: true }));
  assert.doesNotThrow(() => assertScope('items', {}));
  assert.throws(() => assertScope('clients', {}), (e) => e.code === 'E_SCOPE');
  assert.throws(() => assertScope('reports', { status: 'issued' }), (e) => e.code === 'E_SCOPE');
  // center_id: null صریح هم «hasOwnProperty» است و باید پذیرفته شود (کاربر سوپرادمین)
  assert.doesNotThrow(() => assertScope('audit_log', { center_id: null }));
});

test('db: ستون‌های JSON — ذخیره رشته‌ای و بازخوانی آبجکتی', async () => {
  const db = require('../server/db');
  const FileStore = require('../server/store/file');
  const dir = freshDir('jsoncols');
  const st = new FileStore({ dataDir: dir });
  await st.init();
  const payload = { table: [{ d: 'N', T: 61.5, ci: [57, 66] }], narrative: [{ code: 'N', tips: ['یک', 'دو'] }] };
  const prepped = db.prepRow('sessions', { center_id: 9, token: 'zz1', scores: payload, state: { asked: [1, 2, 3], params: { target_se_t: 3 } } });
  assert.strictEqual(typeof prepped.scores, 'string', 'روی سیم JSON رشته می‌شود');
  assert.strictEqual(typeof prepped.state, 'string');
  const id = await st.insert('sessions', prepped);
  const raw = JSON.parse(fs.readFileSync(path.join(dir, 'db', 'sessions.json'), 'utf8')).rows[0];
  assert.strictEqual(typeof raw.scores, 'string', 'روی دیسک رشته JSON است');
  const back = db.parseRow('sessions', await st.findOne('sessions', { where: { center_id: 9, id } }));
  assert.deepStrictEqual(back.scores, payload, 'round-trip دقیق');
  assert.deepStrictEqual(back.state.params, { target_se_t: 3 });
  // clients: ستون tags در TABLES_META هست → رشته می‌شود و برگشتی آبجکت
  const p2 = db.prepRow('clients', { center_id: 1, tags: ['a', 'b'] });
  assert.strictEqual(p2.tags, '["a","b"]', 'tags سریال می‌شود: ' + p2.tags);
  assert.deepStrictEqual(db.parseRow('clients', { tags: '["a","b"]' }).tags, ['a', 'b']);
  // جدولی که ستون JSON ندارد → دست‌نخورده
  assert.deepStrictEqual(db.prepRow('users', { username: 'a', role: 'staff' }).role, 'staff');
  assert.strictEqual(db.parseRow('items', { text: 'x' }).text, 'x');
  assert.strictEqual(db.parseRow('items', null), null, 'ردیف null بی‌خطر برگردانده می‌شود');
});

test('SqlDriver: ساخت WHERE با پارامترهای ترتیبی و quote ستون', () => {
  const st = newDriver();
  const p = [];
  const sql = st._where({ center_id: 4, city: { in: ['تهران', 'شیراز'] }, name: { like: 'نگ' }, token: null }, p);
  assert.ok(/`center_id` = \?/.test(sql), sql);
  assert.ok(/`city` IN \(\?,\?\)/.test(sql), sql);
  assert.ok(/LOWER\(`name`\) LIKE \?/.test(sql), sql);
  assert.ok(/`token` IS NULL/.test(sql), sql);
  assert.deepStrictEqual(p, [4, 'تهران', 'شیراز', '%نگ%'], 'پارامترها: ' + JSON.stringify(p));
  assert.strictEqual(st._where({}, []), '1=1', 'بدون شرط → 1=1');
  assert.ok(/1=0/.test(st._where({ city: { in: [] } }, [])), 'IN خالی → 1=0 (نه خطا)');
});

test('SqlDriver: ستون نامعتبر باعث throw می‌شود (ضد injection)', () => {
  const st = newDriver();
  assert.throws(() => st._where({ 'a; DROP TABLE x--': 1 }, []), /BAD_IDENTIFIER/);
  assert.throws(() => st._where({ 'b`': 1 }, []), /BAD_IDENTIFIER/);
});

test('SqlDriver: جستجو فقط روی ستون‌های مجاز و با LIKEescape', () => {
  const st = newDriver();
  const p = [];
  const sql = st._search({ search: { q: 'نگار', cols: ['first_name', 'evil; DROP', 'last_name'] } }, p);
  assert.ok(/`first_name`/.test(sql) && /`last_name`/.test(sql), sql);
  assert.ok(!/evil/.test(sql), 'ستون نامعتبر حذف شد: ' + sql);
  assert.deepStrictEqual(p, ['%نگار%']);
  assert.strictEqual(st._search({ search: { q: '' } }, []), '', 'بدون عبارت → هیچ');
  assert.strictEqual(st._search({}, []), '');
});

test('SqlDriver: SQL تولیدشده برای find/count/update/delete (با pool ساختگی)', async () => {
  const st = newDriver();
  const q = capture(st);
  await st.find('sessions', { where: { center_id: 7 }, select: ['id', 'token'], order: [['id', 'desc']], limit: 5, offset: 10 });
  let sql = q.calls[0].sql;
  assert.ok(/^SELECT `id`,`token` FROM `razi_sessions` WHERE `center_id` = \?/.test(sql), sql);
  assert.ok(/ORDER BY `id` DESC LIMIT 5 OFFSET 10$/.test(sql), sql);
  await st.count('sessions', { where: { center_id: 7 } });
  assert.ok(/^SELECT COUNT\(\*\) AS n FROM `razi_sessions` WHERE `center_id` = \?$/.test(q.calls[1].sql), q.calls[1].sql);
  await st.update('clients', { center_id: 1, id: 3 }, { first_name: 'ب' });
  sql = q.calls[2].sql;
  assert.ok(/^UPDATE `razi_clients` SET `first_name` = \? WHERE `center_id` = \? AND `id` = \?$/.test(sql), sql);
  await st.remove('sessions', { center_id: 1, id: 9 });
  assert.ok(/^DELETE FROM `razi_sessions` WHERE `center_id` = \? AND `id` = \?$/.test(q.calls[3].sql), q.calls[3].sql);
  await st.insert('clients', { center_id: 2, tags: ['a', 'b'] });
  sql = q.calls[4].sql;
  assert.ok(/^INSERT INTO `razi_clients` \(`center_id`,`tags`\) VALUES \(\?,\?\)$/.test(sql), sql);
  assert.deepStrictEqual(q.calls[4].params, [2, JSON.stringify(['a', 'b'])], 'آرایه به JSON سریال می‌شود: ' + JSON.stringify(q.calls[4].params));
});

test('SqlDriver: پیشوند جدول از کانفیگ خوانده می‌شود', () => {
  const st = new (require('../server/store/sql'))({ mysql: { prefix: 'rz9_', host: 'h', user: 'u', password: 'p', database: 'd' } });
  assert.strictEqual(st.T('items'), 'rz9_items');
  assert.strictEqual(newDriver().T('items'), 'razi_items');
});

test('پرایتی دو درایر: مجموعه عملگرهای WHERE یکسان است', () => {
  const ops = ['in', 'like', 'gte', 'gt', 'lte', 'lt', 'ne', 'isNull'];
  const sqlSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'store', 'sql.js'), 'utf8');
  const fileSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'store', 'file.js'), 'utf8');
  for (const o of ops) {
    assert.ok(sqlSrc.includes("'" + o + "' in "), 'sql.js عملگر ' + o + ' را ندارد');
    assert.ok(fileSrc.includes("'" + o + "' in "), 'file.js عملگر ' + o + ' را ندارد');
  }
});

function newDriver() {
  const Sql = require('../server/store/sql');
  const st = new Sql({ mysql: { prefix: 'razi_', host: '127.0.0.1', user: 'u', password: 'p', database: 'd' } });
  return st;
}
function capture(st) {
  const calls = [];
  st.pool = {
    query: async (sql, params) => { calls.push({ sql, params: params || [] }); return [[{ n: 0, id: 1 }], []]; },
    end: async () => {},
  };
  return { calls };
}
