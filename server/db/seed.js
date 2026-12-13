'use strict';
/**
 * server/db/seed.js — ساخت اسکیمای MySQL (در صورت نیاز) و بارگذاری داده‌های پایه.
 * idempotent: اجرای مجدد آیتم‌ها را دوتایی نمی‌سازد.
 */
const fs = require('fs');
const path = require('path');
const cfg = require('../config');
const db = require('../db');
const A = require('../lib/auth');
const U = require('../lib/util');
const DATA = require('../data');

function schemaSql(prefix) {
  const raw = fs.readFileSync(path.join(__dirname, 'schema.mysql.sql'), 'utf8');
  return raw.replace(/\{\{p\}\}/g, prefix || 'razi_');
}

async function ensureSchema(log) {
  if (db.driver() !== 'mysql') return { schema: 'file-driver-skipped' };
  const c = cfg.get();
  const sql = schemaSql(c.mysql.prefix);
  const stmts = sql.split(/;\s*\n/).map((s) => s.trim()).filter((s) => s && !/^--/.test(s));
  for (const s of stmts) {
    try { await db.raw(s); } catch (e) { log && log('statement skipped: ' + e.message); }
  }
  return { schema: 'ok', statements: stmts.length };
}

/** درایر فایل: بالا آوردن ساختار با نوشتن فایل جدول‌ها */
async function ensureFileSchema() {
  const st = db.store();
  for (const t of ['settings', 'users', 'centers', 'packages', 'package_tests', 'tests', 'forms', 'items', 'clients', 'sessions', 'proctor_events', 'reports', 'audit_log', 'item_usage', 'login_attempts']) {
    st._table(t); st._write(t);
  }
  return { schema: 'file-ok' };
}

async function run(opts = {}) {
  const log = opts.log || (() => {});
  const out = { steps: [] };
  if (db.driver() === 'mysql') out.steps.push(await ensureSchema(log));
  else out.steps.push(await ensureFileSchema());

  const D = DATA.defs();
  // ---- آزمون ----
  let test = await db.tests.findOne({ where: { code: D.test.code } });
  const testCfg = D.test.config;
  if (!test) {
    const id = await db.tests.insert({
      code: D.test.code, title: D.test.title, subtitle: D.test.subtitle, kind: D.test.kind, lang: D.test.lang,
      scale_model: D.test.scale_model, item_count: D.test.item_count, config: testCfg, license_note: D.test.license_note, active: 1,
    });
    test = { id };
    out.steps.push({ test: 'created', id });
  } else {
    await db.tests.update({ id: test.id }, { title: D.test.title, subtitle: D.test.subtitle, config: testCfg, license_note: D.test.license_note, item_count: D.test.item_count, active: 1 });
    out.steps.push({ test: 'updated', id: test.id });
  }
  const testId = test.id;

  // ---- آیتم‌ها ----
  const existing = new Set((await db.items.find({ where: { test_id: testId }, select: ['code'] })).map((i) => i.code));
  const rows = [];
  for (const i of D.items) {
    if (existing.has(i.code)) continue;
    rows.push({
      test_id: testId, code: i.code, domain: i.domain, facet: i.facet,
      facet_name: (D.facetNames[i.facet] || {}).name || null,
      text: i.text, hint: i.hint, keyed: i.reverse ? 'rev' : 'fwd', reverse: i.reverse,
      a: i.a, b: i.b, source: i.source, kind: i.kind, pair_id: i.pair_id, status: i.status,
    });
  }
  if (rows.length) await db.items.insertMany(rows);
  out.items = { added: rows.length, total: rows.length + existing.size };

  // ---- فرم‌ها ----
  for (const f of D.forms) {
    const ex = await db.forms.findOne({ where: { test_id: testId, code: f.code } });
    if (ex) await db.forms.update({ id: ex.id }, { name: f.name, mode: f.mode, params: f.params, pool: f.pool, active: 1 });
    else await db.forms.insert({ test_id: testId, code: f.code, name: f.name, mode: f.mode, params: f.params, pool: f.pool, active: 1 });
  }
  out.forms = D.forms.length;

  // ---- بسته‌ها ----
  for (const p of D.packages) {
    const ex = await db.packages.findOne({ where: { code: p.code } });
    let pid;
    if (ex) { pid = ex.id; await db.packages.update({ id: pid }, { name: p.name, price: p.price, duration_days: p.duration_days, max_clients: p.max_clients, max_assessments: p.max_assessments, max_staff: p.max_staff, features: p.features, active: 1 }); }
    else pid = await db.packages.insert({ ...p, active: 1 });
    for (const f of D.forms) {
      const link = await db.package_tests.findOne({ where: { package_id: pid, test_id: testId, form_code: f.code } });
      if (!link) await db.package_tests.insert({ package_id: pid, test_id: testId, form_code: f.code, params: f.params });
    }
  }
  out.packages = D.packages.length;

  // ---- سوپرادمین ----
  const a = opts.admin || {};
  let admin = await db.users.findOne({ where: { username: String(a.username || 'admin').toLowerCase() } });
  if (!admin) {
    const id = await db.users.insert({
      center_id: null, role: 'super_admin', username: String(a.username || 'admin').toLowerCase(),
      pass_hash: await A.hashPass(a.password || 'Razi@Admin#2026'), display_name: a.name || 'مدیر سامانه',
      status: 'active', must_change: 0,
    });
    admin = { id };
    out.admin = { created: true, username: a.username };
  } else {
    await db.users.update({ id: admin.id }, { role: 'super_admin', status: 'active' });
    if (a.password) await db.users.update({ id: admin.id }, { pass_hash: await A.hashPass(a.password) });
    out.admin = { created: false, username: admin.username };
  }

  // ---- مرکز نمونه (برای شروع کار) ----
  let center = await db.centers.findOne({ where: { code: 'DEMO' } });
  const pro = await db.packages.findOne({ where: { code: 'PRO' } });
  if (!center) {
    const cid = await db.centers.insert({
      code: 'DEMO', name: 'مرکز نمونه (جهت آزمون سامانه)', city: 'تهران', phone: '02100000000',
      package_id: pro ? pro.id : null, expires_at: U.daysFromNow(365), status: 'active',
      settings: { strict_anti_cheat: true, default_form: 'adaptive', min_item_ms: 900, require_fullscreen: true, show_report_to_client: false },
      created_by: admin.id, credits_used: 0,
    });
    center = { id: cid };
    out.center = { created: true, id: cid };
  } else out.center = { created: false, id: center.id };

  const staffPass = a.staff_password || U.strongPass(14);
  let staff = await db.users.findOne({ where: { username: 'center1' } });
  if (!staff) {
    const sid = await db.users.insert({
      center_id: center.id, role: 'staff', username: 'center1', pass_hash: await A.hashPass(staffPass),
      display_name: 'منشی مرکز نمونه', status: 'active', must_change: 1,
    });
    out.staff = { created: true, username: 'center1', password: a.staff_password ? '(مقدار ارسالی)' : staffPass, id: sid };
  } else out.staff = { created: false, username: 'center1' };

  // ---- مراجعان نمونه ----
  const S = db.center(center.id);
  const cCount = await S.clients.count({ where: {} });
  if (cCount < 3) {
    const samples = [
      { first_name: 'سارا', last_name: 'کاظمی', gender: 'f', dob: '1994-05-12', national_id_last4: '1234' },
      { first_name: 'امیر', last_name: 'رحیمی', gender: 'm', dob: '1988-11-03', national_id_last4: '5678' },
      { first_name: 'نگار', last_name: 'مرادی', gender: 'f', dob: '2001-01-22', national_id_last4: '9012' },
    ];
    for (const s of samples) await S.clients.insert({ ...s, code: 'C' + U.shortCode(6), created_by: admin.id });
    out.demo_clients = samples.length;
  }

  await db.settings.insert({ key: 'seed_version', value: '1.0.0', updated_at: U.nowSql() }).catch(() => {});
  await db.audit_log.insert({ center_id: null, actor_id: admin.id, actor_role: 'system', actor_name: 'نصب', action: 'install.seed', entity: 'system', entity_id: null, at: U.nowSql() }).catch(() => {});
  return out;
}

module.exports = { run, schemaSql, ensureSchema, ensureFileSchema };
