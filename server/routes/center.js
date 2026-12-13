'use strict';
/**
 * server/routes/center.js — پنل مرکز (منشی / پرسنل): مراجعان، صدور QR، مانیتورینگ، گزارش‌ها.
 * همه‌ی کوئری‌ها از طریق db.center(centerId) → ایزولاسیون اجباری.
 */
const express = require('express');
const QRCode = require('qrcode');
const db = require('../db');
const G = require('../middleware/guard');
const V = require('../lib/validate');
const U = require('../lib/util');
const quota = require('../services/quota');
const report = require('../services/report');
const proctor = require('../services/proctor');
const DATA = require('../data');

const r = express.Router();
r.use(G.requireAuth, G.requireRole('super_admin', 'center_admin', 'staff'), G.resolveCenter);

// ---------------------------------------------------------------- داشبورد
r.get('/overview', async (req, res, next) => {
  try {
    const cid = req.centerId;
    const s = await quota.snapshot(cid);
    const S = db.center(cid);
    const live = await S.sessions.find({ where: { status: { in: ['queued', 'awaiting_enroll', 'in_progress'] } }, order: [['id', 'desc']], limit: 20 });
    const recent = await S.sessions.find({ where: { status: 'submitted' }, order: [['submitted_at', 'desc']], limit: 10 });
    const clientsN = await S.clients.count({ where: { archived: 0 } });
    const week = await S.sessions.count({ where: { status: 'submitted', submitted_at: { gte: U.nowSql(new Date(Date.now() - 7 * 864e5)) } } });
    const byValidity = { ok: 0, caution: 0, invalid: 0 };
    for (const x of await S.sessions.find({ where: { status: 'submitted' }, limit: 400, select: ['id', 'validity'] })) {
      const v = (x.validity || {}).verdict; if (byValidity[v] != null) byValidity[v]++;
    }
    const names = await clientNames(cid);
    res.json({
      ok: true, center: s.center, package: s.package, credits: s.credits, clients_count: s.clients, staff: s.staff,
      expired: s.expired, features: s.features, reason: s.reason,
      live: live.map((x) => decorate(x, names)), recent: recent.map((x) => decorate(x, names)),
      stats: { clients: clientsN, week, by_validity: byValidity },
      tests: s.tests.map((t) => ({ id: t.id, code: t.code, title: t.title, forms: s.package ? s.tests : null })),
      forms: await formsFor(s),
    });
  } catch (e) { next(e); }
});

async function formsFor(snap) {
  const links = await db.package_tests.find({ where: { package_id: snap.package ? snap.package.id : 0 } });
  const out = [];
  for (const l of links) {
    const f = await db.forms.findOne({ where: { test_id: l.test_id, code: l.form_code || 'adaptive' } });
    const t = await db.tests.findOne({ where: { id: l.test_id } });
    if (f && t) out.push({ test_id: t.id, test_title: t.title, code: f.code, name: f.name, mode: f.mode, params: f.params, est: (f.params || {}).expected_items });
  }
  return out;
}

async function clientNames(cid) {
  const cs = await db.center(cid).clients.find({ limit: 3000, select: ['id', 'first_name', 'last_name', 'code'] });
  const m = {}; for (const c of cs) m[c.id] = ((c.first_name || '') + ' ' + (c.last_name || '')).trim() + ' (' + c.code + ')';
  return m;
}
function decorate(s, names) {
  return {
    id: s.id, token: s.token, client_id: s.client_id, client_name: names[s.client_id] || (s.enroll && s.enroll.name) || '—',
    form_code: s.form_code, status: s.status, created_at: s.created_at, started_at: s.started_at, submitted_at: s.submitted_at,
    expires_at: s.expires_at, items: (s.asked || []).length, verdict: (s.validity || {}).verdict,
    T: s.scores && s.scores.domains ? Object.keys(s.scores.domains).map((k) => ({ d: k, T: s.scores.domains[k].T, band: s.scores.domains[k].band })) : [],
    proctor_score: s.proctor_score || ((s.validity || {}).indices || {}).PROCTOR ? (((s.validity || {}).indices || {}).PROCTOR || {}).score : 0,
    report_code: s.report_code || null,
  };
}

// ---------------------------------------------------------------- مراجعان
r.get('/clients', async (req, res, next) => {
  try {
    const S = db.center(req.centerId);
    const q = V.str(req.query.q, { max: 60 });
    const rows = await S.clients.find({
      where: req.query.archived === '1' ? { archived: 1 } : { archived: { ne: 1 } },
      order: [['id', 'desc']], limit: 300, search: q ? { q, cols: ['first_name', 'last_name', 'code', 'phone', 'national_id_last4'] } : null,
    });
    for (const c of rows) {
      const ss = await S.sessions.find({ where: { client_id: c.id }, order: [['id', 'desc']], limit: 20, select: ['id', 'status', 'submitted_at', 'scores', 'validity', 'form_code'] });
      c.sessions = ss.length;
      c.last = ss[0] ? { status: ss[0].status, at: ss[0].submitted_at || ss[0].id } : null;
      c.done = ss.filter((x) => x.status === 'submitted').length;
      c.age = U.ageFrom(c.dob);
      c.jalali = U.toJalali(c.dob);
    }
    res.json({ ok: true, rows });
  } catch (e) { next(e); }
});

r.post('/clients', async (req, res, next) => {
  try {
    const b = req.body;
    const S = db.center(req.centerId);
    const snap = await quota.snapshot(req.centerId);
    if (snap.clients.total && snap.clients.used >= snap.clients.total) {
      const e = new Error('سقف مراجعان بسته (' + snap.clients.total + ') تکمیل است. برای افزایش، با پشتیبانی تماس بگیرید.'); e.http = 409; throw e;
    }
    const first = V.str(b.first_name, { label: 'نام', required: true, min: 2, max: 40 });
    const last = V.str(b.last_name, { label: 'نام خانوادگی', required: true, min: 2, max: 40 });
    const nid = V.str(b.national_id, { label: 'کد ملی', max: 10 }).replace(/\D/g, '');
    if (nid && nid.length < 8) { const e = new Error('کد ملی باید ۸ تا ۱۰ رقم باشد'); e.http = 422; throw e; }
    if (nid && nid.length === 10 && !U.validIranNationalId(nid)) { const e = new Error('کد ملی معتبر نیست (کنترل‌دیجیت).'); e.http = 422; throw e; }
    const dob = b.jalali_dob ? U.fromJalali(V.str(b.jalali_dob, { label: 'تاریخ تولد' })) : V.date(b.dob, { label: 'تاریخ تولد' });
    if (b.jalali_dob && !dob) { const e = new Error('تاریخ تولد شمسی نامعتبر است'); e.http = 422; throw e; }
    const id = await S.clients.insert({
      code: 'C' + U.shortCode(6), first_name: first, last_name: last,
      national_id_hash: nid ? U.hmacShort(cfgSecret(), 'nid:' + nid, 40) : null,
      national_id_last4: nid ? nid.slice(-4) : null,
      dob, gender: V.oneOf(b.gender, ['m', 'f', 'x'], { label: 'جنسیت' }), phone: b.phone ? V.mobile(b.phone) : null,
      email: b.email ? V.email(b.email) : null, referrer: V.str(b.referrer, { max: 120 }), note: V.str(b.note, { max: 1000 }),
      tags: Array.isArray(b.tags) ? b.tags.slice(0, 20) : [], archived: 0, created_by: req.auth.uid,
    });
    await G.audit(req, 'client.create', 'client', id, { code: first });
    res.json({ ok: true, id });
  } catch (e) { next(e); }
});

r.patch('/clients/:id', async (req, res, next) => {
  try {
    const id = V.int(req.params.id, { required: true });
    const S = db.center(req.centerId);
    const c = await S.clients.findOne({ where: { id } });
    if (!c) { const e = new Error('مراجع یافت نشد'); e.http = 404; throw e; }
    const b = req.body;
    const patch = {};
    if (b.first_name) patch.first_name = V.str(b.first_name, { max: 40 });
    if (b.last_name) patch.last_name = V.str(b.last_name, { max: 40 });
    if ('phone' in b) patch.phone = b.phone ? V.mobile(b.phone) : null;
    if ('note' in b) patch.note = V.str(b.note, { max: 1000 });
    if ('referrer' in b) patch.referrer = V.str(b.referrer, { max: 120 });
    if (b.jalali_dob) patch.dob = U.fromJalali(b.jalali_dob);
    if (b.archived != null) patch.archived = V.bool(b.archived) ? 1 : 0;
    await S.clients.update({ id }, patch);
    await G.audit(req, 'client.update', 'client', id, Object.keys(patch));
    res.json({ ok: true });
  } catch (e) { next(e); }
});

r.get('/clients/:id', async (req, res, next) => {
  try {
    const id = V.int(req.params.id, { required: true });
    const S = db.center(req.centerId);
    const c = await S.clients.findOne({ where: { id } });
    if (!c) { const e = new Error('مراجع یافت نشد'); e.http = 404; throw e; }
    const ss = await S.sessions.find({ where: { client_id: id }, order: [['id', 'desc']], limit: 50 });
    res.json({ ok: true, client: { ...c, age: U.ageFrom(c.dob), jalali: U.toJalali(c.dob) }, sessions: ss.map((x) => decorate(x, { [id]: (c.first_name || '') + ' ' + (c.last_name || '') })) });
  } catch (e) { next(e); }
});

/** حذف کامل (حق فراموش‌شدن) — جلسه و گزارش‌ها هم پاک می‌شوند */
r.delete('/clients/:id', async (req, res, next) => {
  try {
    const id = V.int(req.params.id, { required: true });
    const S = db.center(req.centerId);
    await S.sessions.remove({ client_id: id });
    await S.proctor_events.remove({ session_id: { in: (await S.sessions.find({ where: { client_id: id }, select: ['id'] })).map((x) => x.id) } }).catch(() => {});
    await S.reports.remove({});
    await S.clients.remove({ id });
    await G.audit(req, 'client.delete', 'client', id, { hard_delete: true });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// ---------------------------------------------------------------- صدور جلسه + QR
r.post('/sessions/issue', async (req, res, next) => {
  try {
    const b = req.body;
    const cid = req.centerId;
    const S = db.center(cid);
    const testId = V.int(b.test_id, { label: 'آزمون', required: true });
    const formCode = V.str(b.form_code, { max: 40 }) || 'adaptive';
    const clientId = V.int(b.client_id, { label: 'مراجع', required: true });
    const client = await S.clients.findOne({ where: { id: clientId } });
    if (!client) { const e = new Error('مراجع یافت نشد'); e.http = 422; throw e; }
    const check = await quota.canIssue(cid, testId, formCode);
    if (!check.ok) { const e = new Error(check.reason); e.http = 409; throw e; }
    const form = await db.forms.findOne({ where: { test_id: testId, code: formCode } });
    if (!form) { const e = new Error('فرم آزمون نامعتبر است'); e.http = 422; throw e; }
    const centerSettings = check.snap.center.settings || {};
    const ttl = V.int(b.ttl_minutes, { def: 45, min: 5, max: 720 });
    const pin = b.generate_pin === false ? null : U.pin(4);
    const created = await quota.createSession(cid, {
      client_id: clientId, test_id: testId, form_id: form.id, form_code: formCode,
      ttl_minutes: ttl, pin, strict_identity: V.bool(b.strict_identity, { def: centerSettings.strict_anti_cheat !== false }),
    }, req.auth.uid);
    const url = baseUrl(req) + '/e/' + created.token;
    const qrSvg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0f172a', light: '#ffffff' } });
    await G.audit(req, 'session.issue', 'session', created.id, { client_id: clientId, test_id: testId, form: formCode });
    res.json({
      ok: true, id: created.id, token: created.token, url, qr_svg: qrSvg, pin,
      ttl_minutes: ttl, form: { code: formCode, name: form.name, mode: form.mode, est: (form.params || {}).expected_items },
      client: { id: client.id, name: (client.first_name || '') + ' ' + (client.last_name || '') },
    });
  } catch (e) { next(e); }
});

r.get('/sessions/:id/qr', async (req, res, next) => {
  try {
    const S = db.center(req.centerId);
    const s = await S.sessions.findOne({ where: { id: V.int(req.params.id, { required: true }) } });
    if (!s) { const e = new Error('جلسه یافت نشد'); e.http = 404; throw e; }
    const url = baseUrl(req) + '/e/' + s.token;
    const svg = await QRCode.toString(url, { type: 'svg', margin: 1 });
    res.json({ ok: true, url, qr_svg: svg, token: s.token, expires_at: s.expires_at, status: s.status });
  } catch (e) { next(e); }
});

/** ساخت مجدد QR (توکن قبلی باطل می‌شود) */
r.post('/sessions/:id/reissue', async (req, res, next) => {
  try {
    const S = db.center(req.centerId);
    const id = V.int(req.params.id, { required: true });
    const s = await S.sessions.findOne({ where: { id } });
    if (!s) { const e = new Error('جلسه یافت نشد'); e.http = 404; throw e; }
    const token = U.randToken(22);
    const pin = U.pin(4);
    await S.sessions.update({ id }, {
      token, pin_hash: await quota.hashPin(pin), status: 'queued', expires_at: U.nowSql(U.addMinutes(new Date(), V.int(req.body.ttl_minutes, { def: 45, min: 5, max: 720 }))),
      asked: [], answers: [], state: null, proctor: [], attempts: Number(s.attempts || 0) + 1,
    });
    const url = baseUrl(req) + '/e/' + token;
    const svg = await QRCode.toString(url, { type: 'svg', margin: 1 });
    await G.audit(req, 'session.reissue', 'session', id, { pin });
    res.json({ ok: true, url, qr_svg: svg, token, pin });
  } catch (e) { next(e); }
});

r.get('/sessions', async (req, res, next) => {
  try {
    const S = db.center(req.centerId);
    const where = {};
    if (req.query.status) where.status = V.oneOf(req.query.status, ['queued', 'awaiting_enroll', 'in_progress', 'submitted', 'expired', 'voided']);
    if (req.query.client_id) where.client_id = V.int(req.query.client_id);
    const rows = await S.sessions.find({ where, order: [['id', 'desc']], limit: 300 });
    const names = await clientNames(req.centerId);
    const out = rows.map((x) => decorate(x, names));
    res.json({ ok: true, rows: out });
  } catch (e) { next(e); }
});

/** مانیتورینگ زنده: جلسات در جریان + آخرین رویدادها */
r.get('/live', async (req, res, next) => {
  try {
    const S = db.center(req.centerId);
    const rows = await S.sessions.find({ where: { status: { in: ['queued', 'awaiting_enroll', 'in_progress'] } }, order: [['id', 'desc']], limit: 40 });
    const names = await clientNames(req.centerId);
    const ev = await S.proctor_events.find({ where: { at: { gte: U.nowSql(new Date(Date.now() - 3600000)) } }, order: [['id', 'desc']], limit: 60 });
    res.json({
      ok: true,
      sessions: rows.map((s) => ({
        ...decorate(s, names),
        progress: s.state ? { asked: (s.asked || []).length, remaining: (s.state.params ? Object.keys(s.state.domains || {}).length : 0) } : null,
        domain_se: s.state ? Object.keys(s.state.domains || {}).map((d) => ({ d, se: s.state.domains[d].se_t, n: s.state.domains[d].asked, done: !!s.state.domains[d].done })) : [],
        proctor: proctor.grade((s.settings && s.settings.mode) || 'standard', s.proctor || []),
      })),
      events: proctor.describe(ev),
    });
  } catch (e) { next(e); }
});

/** جزئیات جلسه: پاسخ‌ها، امتیازها، رویدادها، وضعیت پروکتور */
r.get('/sessions/:id', async (req, res, next) => {
  try {
    const S = db.center(req.centerId);
    const id = V.int(req.params.id, { required: true });
    const s = await S.sessions.findOne({ where: { id } });
    if (!s) { const e = new Error('جلسه یافت نشد'); e.http = 404; throw e; }
    const bank = await require('../services/bank').load(s.test_id);
    const rep = await S.reports.findOne({ where: { session_id: id } });
    const client = s.client_id ? await S.clients.findOne({ where: { id: s.client_id } }) : null;
    const answers = (s.asked || []).map((a) => ({ ...a, text: (bank.byCode[a.code] || {}).text, kind: a.kind, option: (bank.scale.options[a.k] || {}).label }));
    res.json({
      ok: true, session: { ...s, answers: undefined, state: s.state ? { params: s.state.params, domains: s.state.domains, pos: s.state.pos } : null },
      answers, client, report: rep ? { code: rep.code, sig: rep.sig, created_at: rep.created_at } : null,
      events: proctor.describe(await S.proctor_events.find({ where: { session_id: id }, order: [['id', 'asc']], limit: 500 })),
      grade: proctor.grade('strict', s.proctor || []),
    });
  } catch (e) { next(e); }
});

/** ابطال جلسه (با دلیل) و آزادسازی اعتبار رزرو */
r.post('/sessions/:id/void', async (req, res, next) => {
  try {
    const S = db.center(req.centerId);
    const id = V.int(req.params.id, { required: true });
    const s = await S.sessions.findOne({ where: { id } });
    if (!s) { const e = new Error('جلسه یافت نشد'); e.http = 404; throw e; }
    const reason = V.str(req.body.reason, { label: 'دلیل', required: true, min: 3, max: 160 });
    await S.sessions.update({ id }, { status: 'voided', void_reason: reason });
    if (s.credits_charged) {
      const c = await db.centers.findOne({ where: { id: req.centerId } });
      await db.centers.update({ id: req.centerId }, { credits_used: Math.max(0, Number(c.credits_used || 0) - 1) });
      await S.sessions.update({ id }, { credits_charged: 0 });
    }
    await G.audit(req, 'session.void', 'session', id, { reason });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// ---------------------------------------------------------------- گزارش‌ها
r.get('/sessions/:id/report', async (req, res, next) => {
  try {
    const S = db.center(req.centerId);
    const id = V.int(req.params.id, { required: true });
    const s = await S.sessions.findOne({ where: { id } });
    if (!s) { const e = new Error('جلسه یافت نشد'); e.http = 404; throw e; }
    if (s.status !== 'submitted') { const e = new Error('این جلسه هنوز به پایان نرسیده است.'); e.http = 409; throw e; }
    let rep = await S.reports.findOne({ where: { session_id: id } });
    if (!rep) rep = await generate(req, id, s);
    const payload = rep.payload;
    if (req.query.format === 'json') return res.json({ ok: true, code: rep.code, sig: rep.sig, payload });
    res.send(report.renderHtml(payload, {}));
  } catch (e) { next(e); }
});

r.get('/sessions/:id/report.json', async (req, res, next) => {
  try {
    const S = db.center(req.centerId);
    const id = V.int(req.params.id, { required: true });
    const s = await S.sessions.findOne({ where: { id } });
    if (!s) { const e = new Error('جلسه یافت نشد'); e.http = 404; throw e; }
    let rep = await S.reports.findOne({ where: { session_id: id } });
    if (!rep) rep = await generate(req, id, s);
    res.json({ ok: true, code: rep.code, sig: rep.sig, payload: rep.payload });
  } catch (e) { next(e); }
});

async function generate(req, id, s) {
  const S = db.center(req.centerId);
  const bank = await require('../services/bank').load(s.test_id);
  const payload = report.build(s, {
    interpretation: DATA.interpretation(), center: req.center || await db.centers.findOne({ where: { id: req.centerId } }),
    client: s.client_id ? await S.clients.findOne({ where: { id: s.client_id } }) : null, test: bank.test,
    reportCode: 'R' + U.shortCode(7),
  });
  const sig = U.hmacShort(cfgSecret(), 'report:' + id + ':' + JSON.stringify(s.scores) + ':' + payload.meta.report_code, 24);
  payload.meta.sig = sig;
  const rid = await S.reports.insert({ session_id: id, code: payload.meta.report_code, payload, sig, created_at: U.nowSql() });
  await S.sessions.update({ id }, { report_code: payload.meta.report_code });
  await G.audit(req, 'report.generate', 'session', id, { code: payload.meta.report_code, rid });
  return { id: rid, code: payload.meta.report_code, sig, payload };
}

function cfgSecret() { return require('../config').get().secret; }
function baseUrl(req) {
  const c = require('../config').get();
  if (c.baseUrl) return c.baseUrl.replace(/\/+$/, '');
  const proto = req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http');
  return proto + '://' + (req.headers.host || 'localhost');
}
r.__baseUrl = baseUrl;

module.exports = r;
