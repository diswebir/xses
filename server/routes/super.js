'use strict';
/**
 * server/routes/super.js — پنل مالک پلتفرم: مراکز، بسته‌ها، کاربران، بانک سوال، نظارت، عیب‌یابی.
 */
const express = require('express');
const os = require('os');
const db = require('../db');
const A = require('../lib/auth');
const G = require('../middleware/guard');
const V = require('../lib/validate');
const U = require('../lib/util');
const DATA = require('../data');
const quota = require('../services/quota');
const bankSvc = require('../services/bank');

const r = express.Router();
r.use(G.requireAuth, G.requireRole('super_admin'));

// ---------------------------------------------------------------- نمای کلی
r.get('/overview', async (req, res, next) => {
  try {
    const [centers, users, sessions, tests, items, reports] = await Promise.all([
      db.centers.count({}), db.users.count({}), db.sessions.count({ scopeBypass: true }), db.tests.count({}), db.items.count({}), db.reports.count({ scopeBypass: true }),
    ]);
    const byStatus = {};
    for (const s of await db.sessions.find({ select: ['status'], limit: 5000 })) byStatus[s.status] = (byStatus[s.status] || 0) + 1;
    const list = await db.centers.find({ order: [['created_at', 'desc']], limit: 8 });
    const detail = [];
    for (const c of list) {
      const s = await quota.snapshot(c.id);
      detail.push({ id: c.id, code: c.code, name: c.name, package: s.package ? s.package.name : '—', credits: s.credits, clients: s.clients, expired: s.expired, status: s.center.status });
    }
    const logs = await db.audit_log.find({ order: [['id', 'desc']], limit: 12 });
    res.json({ ok: true, counts: { centers, users, sessions, tests, items, reports, by_status: byStatus }, centers: detail, logs });
  } catch (e) { next(e); }
});

// ---------------------------------------------------------------- مراکز
r.get('/centers', async (req, res, next) => {
  try {
    const q = V.str(req.query.q, { max: 60 });
    let rows = await db.centers.find({ order: [['id', 'desc']], limit: 500, search: q ? { q, cols: ['name', 'code', 'city', 'phone'] } : null });
    const out = [];
    for (const c of rows) {
      const pk = c.package_id ? await db.packages.findOne({ where: { id: c.package_id }, select: ['id', 'name', 'code', 'max_clients', 'max_assessments'] }) : null;
      const cl = await db.center(c.id).clients.count({ where: { archived: 0 } });
      const se = await db.center(c.id).sessions.count({ where: {} });
      const done = await db.center(c.id).sessions.count({ where: { status: 'submitted' } });
      out.push({ ...c, package: pk, clients_used: cl, sessions: se, submitted: done });
    }
    res.json({ ok: true, rows: out });
  } catch (e) { next(e); }
});

r.post('/centers', async (req, res, next) => {
  try {
    const b = req.body;
    const name = V.str(b.name, { label: 'نام مرکز', required: true, min: 2, max: 160 });
    const code = (V.str(b.code, { label: 'کد مرکز', max: 20, pattern: /^[A-Za-z0-9_-]+$/ }) || ('C' + U.shortCode(5))).toUpperCase();
    const pkgId = V.int(b.package_id, { label: 'بسته', required: true, min: 1 });
    const pkg = await db.packages.findOne({ where: { id: pkgId } });
    if (!pkg) { const e = new Error('بسته انتخابی یافت نشد'); e.http = 422; throw e; }
    const days = V.int(b.duration_days, { def: Number(pkg.duration_days) || 365, min: 1, max: 3650 });
    const id = await db.centers.insert({
      code, name, city: V.str(b.city, { max: 80 }), address: V.str(b.address, { max: 255 }),
      phone: V.str(b.phone, { max: 30 }), email: b.email ? V.email(b.email) : '', contact_name: V.str(b.contact_name, { max: 120 }),
      package_id: pkgId, expires_at: U.daysFromNow(days), status: 'active', credits_used: 0,
      settings: { strict_anti_cheat: V.bool(b.strict_anti_cheat, { def: true }), default_form: V.str(b.default_form, { max: 30 }) || 'adaptive', require_fullscreen: true, min_item_ms: 900, show_report_to_client: false },
      created_by: req.auth.uid,
    });
    await G.audit(req, 'center.create', 'center', id, { code, pkg: pkg.code });
    res.json({ ok: true, id });
  } catch (e) { next(e); }
});

r.patch('/centers/:id', async (req, res, next) => {
  try {
    const id = V.int(req.params.id, { required: true });
    const c = await db.centers.findOne({ where: { id } });
    if (!c) { const e = new Error('مرکز یافت نشد'); e.http = 404; throw e; }
    const b = req.body;
    const patch = {};
    if (b.name) patch.name = V.str(b.name, { max: 160 });
    if ('city' in b) patch.city = V.str(b.city, { max: 80 });
    if ('phone' in b) patch.phone = V.str(b.phone, { max: 30 });
    if ('email' in b) patch.email = b.email ? V.email(b.email) : '';
    if ('address' in b) patch.address = V.str(b.address, { max: 255 });
    if ('contact_name' in b) patch.contact_name = V.str(b.contact_name, { max: 120 });
    if (b.package_id) patch.package_id = V.int(b.package_id, { min: 1 });
    if (b.status) patch.status = V.oneOf(b.status, ['active', 'suspended', 'expired'], { label: 'وضعیت' });
    if (b.extend_days) patch.expires_at = U.daysFromNow(V.int(b.extend_days, { min: 1, max: 3650 }) + daysLeft(c.expires_at));
    if (b.expires_at) patch.expires_at = V.date(b.expires_at, { label: 'تاریخ انقضا' });
    if (b.reset_credits) patch.credits_used = 0;
    if (b.settings) patch.settings = sanitizeCenterSettings(b.settings);
    await db.centers.update({ id }, patch);
    await G.audit(req, 'center.update', 'center', id, patch);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

r.get('/centers/:id', async (req, res, next) => {
  try {
    const id = V.int(req.params.id, { required: true });
    const s = await quota.snapshot(id);
    const staff = await db.users.find({ where: { center_id: id }, select: ['id', 'username', 'role', 'display_name', 'status', 'last_login'] });
    const recent = await db.center(id).sessions.find({ order: [['id', 'desc']], limit: 15, select: ['id', 'token', 'client_id', 'test_id', 'form_code', 'status', 'created_at', 'submitted_at'] });
    const clients = await db.center(id).clients.find({ order: [['id', 'desc']], limit: 15 });
    res.json({ ok: true, ...s, staff, sessions: recent, clients });
  } catch (e) { next(e); }
});

function daysLeft(d) { if (!d) return 0; const t = new Date(String(d).slice(0, 10) + 'T00:00:00Z'); return Math.max(0, Math.round((t - new Date()) / 86400000)); }
function sanitizeCenterSettings(x) {
  const o = (x && typeof x === 'object') ? x : {};
  return {
    strict_anti_cheat: !!o.strict_anti_cheat, require_fullscreen: o.require_fullscreen !== false,
    default_form: String(o.default_form || 'adaptive').slice(0, 30), min_item_ms: U.clamp(o.min_item_ms || 900, 0, 5000),
    show_report_to_client: !!o.show_report_to_client, exam_minutes: U.clamp(o.exam_minutes || 40, 10, 180),
  };
}

// ---------------------------------------------------------------- بسته‌ها
r.get('/packages', async (req, res, next) => {
  try {
    const rows = await db.packages.find({ order: [['price', 'asc']] });
    for (const p of rows) {
      p.links = await db.package_tests.find({ where: { package_id: p.id } });
      p.centers = await db.centers.count({ where: { package_id: p.id } });
    }
    res.json({ ok: true, rows });
  } catch (e) { next(e); }
});
r.post('/packages', async (req, res, next) => {
  try {
    const b = req.body;
    const code = (V.str(b.code, { label: 'کد بسته', required: true, max: 30, pattern: /^[A-Za-z0-9_-]+$/ }) || ('PKG' + U.shortCode(4))).toUpperCase();
    if (await db.packages.findOne({ where: { code } })) { const e = new Error('کد بسته تکراری است'); e.http = 422; throw e; }
    const id = await db.packages.insert({
      code, name: V.str(b.name, { label: 'نام', required: true, max: 120 }),
      price: U.num(b.price, 0), duration_days: V.int(b.duration_days, { def: 365, min: 1, max: 3650 }),
      max_clients: V.int(b.max_clients, { def: 50, min: 0, max: 1000000 }),
      max_assessments: V.int(b.max_assessments, { def: 100, min: 0, max: 10000000 }),
      max_staff: V.int(b.max_staff, { def: 2, min: 0, max: 500 }),
      features: b.features && typeof b.features === 'object' ? b.features : {}, active: 1,
    });
    await setPackageTests(id, b.test_ids || b.tests);
    await G.audit(req, 'package.create', 'package', id, { code });
    res.json({ ok: true, id });
  } catch (e) { next(e); }
});
r.patch('/packages/:id', async (req, res, next) => {
  try {
    const id = V.int(req.params.id, { required: true });
    const b = req.body;
    const patch = {};
    if (b.name) patch.name = V.str(b.name, { max: 120 });
    if ('price' in b) patch.price = U.num(b.price, 0);
    if (b.duration_days) patch.duration_days = V.int(b.duration_days, { min: 1, max: 3650 });
    if ('max_clients' in b) patch.max_clients = V.int(b.max_clients, { min: 0, max: 1000000 });
    if ('max_assessments' in b) patch.max_assessments = V.int(b.max_assessments, { min: 0, max: 10000000 });
    if ('max_staff' in b) patch.max_staff = V.int(b.max_staff, { min: 0, max: 500 });
    if ('active' in b) patch.active = V.bool(b.active) ? 1 : 0;
    if (b.features) patch.features = b.features;
    await db.packages.update({ id }, patch);
    if (b.tests || b.test_ids) await setPackageTests(id, b.tests || b.test_ids);
    await G.audit(req, 'package.update', 'package', id, patch);
    res.json({ ok: true });
  } catch (e) { next(e); }
});
async function setPackageTests(packageId, tests) {
  if (!Array.isArray(tests)) return;
  await db.package_tests.remove({ package_id: packageId });
  for (const t of tests) {
    const testId = typeof t === 'object' ? Number(t.test_id) : Number(t);
    if (!testId) continue;
    const forms = (typeof t === 'object' && Array.isArray(t.forms)) ? t.forms : ['adaptive'];
    for (const f of forms) await db.package_tests.insert({ package_id: packageId, test_id: testId, form_code: String(f).slice(0, 40), params: null });
  }
}

// ---------------------------------------------------------------- کاربران پرسنل
r.get('/users', async (req, res, next) => {
  try {
    const rows = await db.users.find({ order: [['id', 'asc']], select: ['id', 'center_id', 'role', 'username', 'display_name', 'phone', 'email', 'status', 'must_change', 'last_login'] });
    const cs = {}; for (const c of await db.centers.find({ select: ['id', 'name'] })) cs[c.id] = c.name;
    res.json({ ok: true, rows: rows.map((u) => ({ ...u, center_name: u.center_id ? (cs[u.center_id] || '—') : 'کل سامانه' })) });
  } catch (e) { next(e); }
});
r.post('/users', async (req, res, next) => {
  try {
    const b = req.body;
    const username = V.str(b.username, { label: 'نام کاربری', required: true, min: 3, max: 40, lower: true, pattern: /^[a-z0-9._-]+$/ });
    if (await db.users.findOne({ where: { username } })) { const e = new Error('این نام کاربری گرفته شده است'); e.http = 422; throw e; }
    const role = V.oneOf(b.role, ['super_admin', 'center_admin', 'staff'], { label: 'نقش', required: true });
    let centerId = null;
    if (role !== 'super_admin') {
      centerId = V.int(b.center_id, { label: 'مرکز', required: true });
      if (!await db.centers.findOne({ where: { id: centerId } })) { const e = new Error('مرکز نامعتبر'); e.http = 422; throw e; }
      const cnt = await db.users.count({ where: { center_id: centerId, role: { in: ['staff', 'center_admin'] } } });
      const snap = await quota.snapshot(centerId);
      if (snap.staff.total && cnt >= snap.staff.total) { const e = new Error('سقف کاربر پرسنل این مرکز (' + snap.staff.total + ') تکمیل است. برای افزایش، بسته را ارتقا دهید.'); e.http = 409; throw e; }
    }
    let pass = String(b.password || '');
    if (!pass) pass = U.strongPass(14);
    const issues = A.passwordIssues(pass);
    if (issues.length) { const e = new Error('رمز ضعیف: ' + issues.join('، ')); e.http = 422; throw e; }
    const id = await db.users.insert({
      center_id: centerId, role, username, pass_hash: await A.hashPass(pass),
      display_name: V.str(b.display_name, { max: 120 }) || username, phone: V.str(b.phone, { max: 30 }),
      email: b.email ? V.email(b.email) : '', status: 'active', must_change: b.must_change === false ? 0 : 1,
    });
    await G.audit(req, 'user.create', 'user', id, { username, role, center_id: centerId });
    res.json({ ok: true, id, generated_password: b.password ? undefined : pass });
  } catch (e) { next(e); }
});
r.patch('/users/:id', async (req, res, next) => {
  try {
    const id = V.int(req.params.id, { required: true });
    const b = req.body;
    const patch = {};
    if (b.status) patch.status = V.oneOf(b.status, ['active', 'disabled'], { label: 'وضعیت' });
    if (b.display_name) patch.display_name = V.str(b.display_name, { max: 120 });
    if ('phone' in b) patch.phone = V.str(b.phone, { max: 30 });
    if ('center_id' in b) patch.center_id = b.center_id ? V.int(b.center_id) : null;
    if ('role' in b) patch.role = V.oneOf(b.role, ['super_admin', 'center_admin', 'staff'], { label: 'نقش' });
    if (b.new_password) {
      const iss = A.passwordIssues(b.new_password);
      if (iss.length) { const e = new Error('رمز جدید ضعیف: ' + iss.join('، ')); e.http = 422; throw e; }
      patch.pass_hash = await A.hashPass(b.new_password); patch.must_change = 1;
    }
    await db.users.update({ id }, patch);
    await G.audit(req, 'user.update', 'user', id, Object.keys(patch));
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// ---------------------------------------------------------------- آزمون‌ها و بانک سوال
r.get('/tests', async (req, res, next) => {
  try {
    const rows = await db.tests.find({ order: [['id', 'asc']] });
    for (const t of rows) {
      t.forms = await db.forms.find({ where: { test_id: t.id } });
      const items = await db.items.find({ where: { test_id: t.id }, select: ['id', 'domain', 'facet', 'kind', 'source', 'status'] });
      const perDomain = {}, perFacet = {};
      for (const i of items) {
        if (i.domain) perDomain[i.domain] = (perDomain[i.domain] || 0) + 1;
        if (i.facet) perFacet[i.facet] = (perFacet[i.facet] || 0) + 1;
      }
      t.per_domain = perDomain; t.per_facet = perFacet; t.item_count_actual = items.length;
      t.uses = await db.sessions.count({ where: { test_id: t.id } });
    }
    res.json({ ok: true, rows });
  } catch (e) { next(e); }
});

r.get('/tests/:id/items', async (req, res, next) => {
  try {
    const id = V.int(req.params.id, { required: true });
    const where = { test_id: id };
    if (req.query.domain) where.domain = V.oneOf(req.query.domain, ['N', 'E', 'O', 'A', 'C']);
    if (req.query.kind) where.kind = V.oneOf(req.query.kind, ['normal', 'attention', 'validity_sd']);
    const rows = await db.items.find({ where, order: [['code', 'asc']] });
    res.json({ ok: true, rows });
  } catch (e) { next(e); }
});

r.get('/tests/:id/template', async (req, res, next) => {
  try {
    const id = V.int(req.params.id, { required: true });
    const t = await db.tests.findOne({ where: { id } });
    if (!t) { const e = new Error('آزمون یافت نشد'); e.http = 404; throw e; }
    const csv = 'code,domain,facet,facet_name,text,hint,reverse,a,b,source,kind,pair_id\n' +
      'X01,N,N1,اضطراب,مثال: اغلب نگران اتفاقات آینده هستم.,نگرانی,0,1.2,-0.2,supplemental,normal,\n' +
      'X02,N,N1,اضطراب,مثال معکوس: به‌ندرت نگرانم.,,1,1.15,0.4,supplemental,normal,p1\n';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="items-template-' + t.code + '.csv"');
    res.send('\uFEFF' + csv);
  } catch (e) { next(e); }
});

/** ایمپورت بانک (JSON یا CSV). حالت: append | replace-domain */
r.post('/tests/:id/items/import', async (req, res, next) => {
  try {
    const id = V.int(req.params.id, { required: true });
    const mode = V.oneOf(req.body.mode, ['append', 'replace-domain'], { label: 'حالت', def: 'append' }) || 'append';
    let rows = [];
    if (Array.isArray(req.body.items)) rows = req.body.items;
    else if (typeof req.body.csv === 'string') rows = bankSvc.parseCsv(req.body.csv);
    else { const e = new Error('فایل آیتم ارسال نشده (items یا csv)'); e.http = 422; throw e; }
    if (rows.length > 4000) { const e = new Error('حداکثر ۴۰۰۰ آیتم در هر ایمپورت'); e.http = 422; throw e; }
    const norm = rows.map((x) => ({
      code: V.str(x.code, { label: 'کد', required: true, max: 20 }).toUpperCase(),
      domain: x.domain ? V.oneOf(String(x.domain).toUpperCase(), ['N', 'E', 'O', 'A', 'C'], { label: 'دامنه' }) : null,
      facet: x.facet ? V.str(x.facet, { max: 8 }).toUpperCase() : null,
      facet_name: x.facet_name ? V.str(x.facet_name, { max: 80 }) : ((DATA.facetNames()[x.facet] || {}).name || null),
      text: V.str(x.text, { label: 'متن سوال', required: true, max: 400 }),
      hint: x.hint ? V.str(x.hint, { max: 200 }) : null,
      reverse: V.bool(x.reverse) ? 1 : 0, a: U.clamp(U.num(x.a, 1), 0.1, 4), b: U.clamp(U.num(x.b, 0), -4, 4),
      source: V.str(x.source, { max: 30 }) || 'licensed', kind: V.oneOf(x.kind, ['normal', 'attention', 'validity_sd'], { def: 'normal' }) || 'normal',
      pair_id: x.pair_id ? V.str(x.pair_id, { max: 20 }) : null, status: 'active', test_id: id,
    }));
    if (mode === 'replace-domain') {
      for (const d of [...new Set(norm.map((n) => n.domain).filter(Boolean))]) {
        await db.items.remove({ test_id: id, domain: d, kind: 'normal' });
      }
    }
    let added = 0, skipped = 0;
    for (const n of norm) {
      const ex = await db.items.findOne({ where: { test_id: id, code: n.code } });
      if (ex) { await db.items.update({ id: ex.id }, n); skipped++; continue; }
      await db.items.insert(n); added++;
    }
    await db.tests.update({ id }, { item_count: await db.items.count({ where: { test_id: id } }) });
    await G.audit(req, 'items.import', 'test', id, { added, skipped, mode });
    res.json({ ok: true, added, skipped, total: await db.items.count({ where: { test_id: id } }) });
  } catch (e) { next(e); }
});

r.patch('/items/:id', async (req, res, next) => {
  try {
    const id = V.int(req.params.id, { required: true });
    const b = req.body;
    const patch = {};
    if (b.text) patch.text = V.str(b.text, { max: 400 });
    if ('hint' in b) patch.hint = V.str(b.hint, { max: 200 });
    if ('a' in b) patch.a = U.clamp(U.num(b.a, 1), 0.1, 4);
    if ('b' in b) patch.b = U.clamp(U.num(b.b, 0), -4, 4);
    if ('reverse' in b) patch.reverse = V.bool(b.reverse) ? 1 : 0;
    if (b.status) patch.status = V.oneOf(b.status, ['active', 'retired'], { label: 'وضعیت' });
    await db.items.update({ id }, patch);
    require('../services/bank').clear();
    await G.audit(req, 'item.update', 'item', id, patch);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

r.get('/items/quality', async (req, res, next) => {
  try {
    const items = await db.items.find({ where: { kind: 'normal' } });
    const issues = [];
    for (const i of items) {
      const words = String(i.text || '').trim().split(/\s+/).length;
      if (words > 14) issues.push({ code: i.code, rule: 'طولانی', text: i.text });
      if (/ و .* و /.test(i.text) || / یا /.test(i.text)) issues.push({ code: i.code, rule: 'چندمفهومی (double-barreled)', text: i.text });
      if (/(نیست|ندارد|نمیند|نمیرود)/.test(i.text) && /(نه|بدون|کم)/.test(i.text)) issues.push({ code: i.code, rule: 'نفی پیچیده', text: i.text });
    }
    res.json({ ok: true, count: issues.length, issues: issues.slice(0, 200), total: items.length });
  } catch (e) { next(e); }
});

// ---------------------------------------------------------------- نظارت جلسات
r.get('/sessions', async (req, res, next) => {
  try {
    const where = {};
    if (req.query.center_id) where.center_id = V.int(req.query.center_id);
    if (req.query.status) where.status = V.oneOf(req.query.status, ['queued', 'awaiting_enroll', 'in_progress', 'submitted', 'expired', 'voided']);
    const rows = await db.sessions.find({ where, order: [['id', 'desc']], limit: 200, scopeBypass: true });
    const cs = {}; for (const c of await db.centers.find({ select: ['id', 'name'] })) cs[c.id] = c.name;
    const cl = {}; for (const x of await db.clients.find({ limit: 5000, scopeBypass: true, select: ['id', 'first_name', 'last_name', 'center_id'] })) cl[x.center_id + ':' + x.id] = (x.first_name || '') + ' ' + (x.last_name || '');
    res.json({ ok: true, rows: rows.map((s) => ({ ...s, center_name: cs[s.center_id], client_name: (cl[s.center_id + ':' + s.client_id] || '—').trim(), scores: undefined })) });
  } catch (e) { next(e); }
});

r.get('/results.csv', async (req, res, next) => {
  try {
    const sess = await db.sessions.find({ where: { status: 'submitted' }, order: [['id', 'desc']], limit: 5000, scopeBypass: true });
    const head = 'session_id,center,client,form,submitted,N_T,E_T,O_T,A_T,C_T,verdict,items,minutes\n';
    const cs = {}; for (const c of await db.centers.find({ select: ['id', 'name'] })) cs[c.id] = c.name;
    const lines = sess.map((s) => {
      const sc = s.scores || {};
      const d = sc.domains || {};
      const g = (k) => (d[k] ? d[k].T : '');
      return [s.id, (cs[s.center_id] || '').replace(/,/g, ' '), (s.enroll && s.enroll.name || '').replace(/,/g, ' '), s.form_code, s.submitted_at, g('N'), g('E'), g('O'), g('A'), g('C'), (s.validity || {}).verdict, (s.asked || []).length, ''].join(',');
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="razi-results.csv"');
    res.send('\uFEFF' + head + lines.join('\n'));
  } catch (e) { next(e); }
});

/** مشاهده/تولید گزارش هر جلسه (اختیار ممیزی مدیر سامانه) */
r.get('/sessions/:id/report', async (req, res, next) => {
  try {
    const id = V.int(req.params.id, { required: true });
    const s = await db.sessions.findOne({ where: { id } });
    if (!s) { const e = new Error('جلسه یافت نشد'); e.http = 404; throw e; }
    const S = db.center(s.center_id);
    let rep = await S.reports.findOne({ where: { session_id: id } });
    if (!rep) {
      const bank = require('../services/bank');
      const reportSvc = require('../services/report');
      const b = await bank.load(s.test_id);
      const payload = reportSvc.build(s, {
        interpretation: DATA.interpretation(), center: await db.centers.findOne({ where: { id: s.center_id } }),
        client: s.client_id ? await S.clients.findOne({ where: { id: s.client_id } }) : null, test: b.test,
        reportCode: 'R' + U.shortCode(7),
      });
      payload.meta.sig = U.hmacShort(cfgGet().secret, 'report:' + id + ':' + JSON.stringify(s.scores) + ':' + payload.meta.report_code, 24);
      const rid = await S.reports.insert({ session_id: id, code: payload.meta.report_code, payload, sig: payload.meta.sig, created_at: U.nowSql() });
      rep = { id: rid, code: payload.meta.report_code, payload };
      await G.audit(req, 'report.generate', 'session', id, { by: 'super_admin' });
    }
    if (req.query.format === 'json') return res.json({ ok: true, code: rep.code, payload: rep.payload });
    res.send(reportSvc.renderHtml(rep.payload, {}));
  } catch (e) { next(e); }
});
function cfgGet() { return require('../config').get(); }

r.get('/logs', async (req, res, next) => {
  try {
    const where = {};
    if (req.query.center_id) where.center_id = V.int(req.query.center_id);
    const rows = await db.audit_log.find({ where, order: [['id', 'desc']], limit: 300, scopeBypass: true });
    res.json({ ok: true, rows });
  } catch (e) { next(e); }
});

// ---------------------------------------------------------------- عیب‌یابی سیستم
r.get('/system/diagnose', async (req, res, next) => {
  try {
    const c = cfgGet();
    let dbOk = false, dbErr = null, version = null;
    try { dbOk = await db.ping(); if (db.driver() === 'mysql') { const rr = await db.raw('SELECT VERSION() v'); version = rr[0] && rr[0].v; } } catch (e) { dbErr = e.message; }
    const items = await db.items.count({});
    const tests = await db.tests.count({});
    const forms = await db.forms.count({});
    res.json({
      ok: true,
      app: { name: c.appName, version: c.installed ? 'installed' : 'not-installed', driver: db.driver(), env: c.env, base_url: c.baseUrl || '(تنظیم‌نشده)' },
      runtime: { node: process.version, platform: process.platform, arch: process.arch, pid: process.pid, uptime_sec: Math.round(process.uptime()), memory_mb: Math.round(process.memoryUsage().rss / 1048576), os_mem_mb: Math.round(os.totalmem() / 1048576), locale: Intl.DateTimeFormat().resolvedOptions().locale },
      clock: { server_utc: new Date().toISOString(), epoch: Math.floor(Date.now() / 1000), note: 'برای اعتبارسنجی زمان QR و تایمر آزمون ضروری است' },
      database: { driver: db.driver(), reachable: dbOk, version, error: dbErr, host: c.mysql && c.mysql.host, name: c.mysql && c.mysql.database, prefix: c.mysql && c.mysql.prefix },
      content: { tests, forms, items },
      filesystem: { writable: require('../config').isWritable(), data_dir: c.dataDir, config_file: c.configFile },
      security: { jwt_secret_len: (c.secret || '').length, report_secret_len: (c.reportSecret || '').length, secure_cookies: !!c.secureCookies, weak_secret: (c.secret || '').length < 32 },
      checks: [],
    });
  } catch (e) { next(e); }
});
function cfgGet() { return require('../config').get(); }

// (تجزیه CSV به services/bank منتقل شد تا قابل تست باشد: bankSvc.parseCsv)

module.exports = r;
