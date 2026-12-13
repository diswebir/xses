'use strict';
/**
 * server/routes/client.js — مسیرهای سمت مراجع (اسکن QR → ثبت‌نام → آزمون تطبیقی → نتیجه).
 * اصول امنیتی:
 *  - توکن تصادفی ۲۲ کاراکتری؛ بدون افشای داده مرکز/دیگر کاربران.
 *  - سرور «یک سوال» می‌فرستد؛ آیتم‌های آینده و کلید نمره هرگز ارسال نمی‌شود.
 *  - ترتیب پاسخ‌ها الزامی (out-of-order → رد + رویداد).
 *  - قفل دستگاه پس از شروع، تایمر سمت سرور، سقف پاسخ سریع، heartbeat.
 *  - CSRF برای همه‌ی POSTها، rate limit روی همه‌ی مسیرها.
 */
const express = require('express');
const db = require('../db');
const U = require('../lib/util');
const V = require('../lib/validate');
const A = require('../lib/auth');
const G = require('../middleware/guard');
const { rate } = require('../lib/ratelimit');
const bankSvc = require('../services/bank');
const engine = require('../services/adaptive');
const scoring = require('../services/scoring');
const validitySvc = require('../services/validity');
const proctor = require('../services/proctor');
const quota = require('../services/quota');
const DATA = require('../data');

const r = express.Router();
r.use(rate(240, 60000, (req) => 'ex:' + req.ip));

// ---------- ابزارها ----------
function csrf(req, res) { return A.ensureCsrf(req, res); }
function needCsrf(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    if (!A.checkCsrf(req)) {
      const e = new Error('اعتبار درخواست تأیید نشد. صفحه را تازه‌سازی کنید.');
      e.http = 403; e.code = 'E_CSRF'; return next(e);
    }
  }
  next();
}
async function findSession(token) {
  if (!token || !/^[A-Za-z0-9]{8,40}$/.test(token)) { const e = new Error('کد ورود نامعتبر است.'); e.http = 400; e.code = 'E_TOKEN'; throw e; }
  const s = await db.sessions.findOne({ where: { token }, scopeBypass: true });
  if (!s) { const e = new Error('این کد/QR نامعتبر یا باطل‌شده است.'); e.http = 404; e.code = 'E_TOKEN'; throw e; }
  return s;
}
async function logEvent(S, sessionId, type, detail, level) {
  const cat = proctor.CATALOG[type] || { lvl: 'info' };
  await S.proctor_events.insert({ session_id: sessionId, type, level: level || cat.lvl, detail: detail || {}, at: U.nowSql() });
  const s = await S.sessions.findOne({ where: { id: sessionId } });
  const arr = (s && s.proctor) || [];
  const hit = arr.find((x) => x.type === type);
  if (hit) hit.n++; else arr.push({ type, n: 1, at: U.nowSql(), level: cat.lvl });
  await S.sessions.update({ id: sessionId }, { proctor: arr });
  return arr;
}
function view(s, extra) {
  return {
    token: s.token, status: s.status, form_code: s.form_code, expires_at: s.expires_at,
    deadline_at: s.deadline_at, started_at: s.started_at, enrolled: !!s.enroll, ...extra,
  };
}

// ---------- ۱) دریافت اطلاعات جلسه از QR ----------
r.get('/session', async (req, res, next) => {
  try {
    const s = await findSession(req.query.token || (req.cookies && req.cookies.razi_e) || '');
    const center = await db.centers.findOne({ where: { id: s.center_id }, select: ['id', 'name', 'code', 'city', 'phone'] });
    const test = await db.tests.findOne({ where: { id: s.test_id }, select: ['id', 'code', 'title', 'subtitle', 'kind'] });
    const form = s.form_id ? await db.forms.findOne({ where: { id: s.form_id } }) : null;
    const client = s.client_id ? await db.clients.findOne({ where: { id: s.client_id }, scopeBypass: true }) : null;
    if (['voided'].includes(s.status)) { const e = new Error('این دعوت‌نامه باطل شده است. از منشی مرکز کد جدید بگیرید.'); e.http = 410; e.code = 'E_VOID'; throw e; }
    if (s.status === 'submitted') { const e = new Error('این آزمون ثبت شده است. برای دریافت نتیجه به مرکز مراجعه کنید.'); e.http = 409; e.code = 'E_DONE'; throw e; }
    if (s.expires_at && new Date(String(s.expires_at).replace(' ', 'T') + 'Z') < new Date() && s.status === 'queued') {
      await db.center(s.center_id).sessions.update({ id: s.id }, { status: 'expired' });
      const e = new Error('اعتبار این QR تمام شده است. از منشی مرکز کد جدید بگیرید.'); e.http = 410; e.code = 'E_EXPIRED'; throw e;
    }
    const csrfToken = csrf(req, res);
    res.json({
      ok: true, csrf: csrfToken,
      session: view(s),
      center: { name: center.name, code: center.code, city: center.city },
      test: { code: test.code, title: test.title, subtitle: test.subtitle, minutes: (form && form.params && form.params.minutes) || 35 },
      scale: (await bankSvc.load(s.test_id).then((b) => b.scale).catch(() => null)),
      form: { code: s.form_code, name: form ? form.name : s.form_code, mode: form ? form.mode : 'adaptive', est: form && form.params ? form.params.expected_items : null },
      prefill: s.strict_identity ? { last_name: false } : { first_name: client ? client.first_name : null },
      needs_pin: !!s.pin_hash, strict_identity: !!s.strict_identity,
    });
  } catch (e) { next(e); }
});

function dbg(req, tag) { if (process.env.RAZI_DEBUG) console.error('[dbg]', tag, Date.now()); }
// ---------- ۲) ثبت‌نام و تأیید هویت ----------
r.post('/enroll', needCsrf, async (req, res, next) => {
  try {
    dbg(req, 'A.findSession');
    const s = await findSession(req.body.token);
    const S = db.center(s.center_id);
    if (['submitted', 'voided', 'expired'].includes(s.status)) { const e = new Error('امکان ادامه این جلسه وجود ندارد.'); e.http = 409; throw e; }
    const b = req.body;
    const first = V.str(b.first_name, { label: 'نام', required: true, min: 2, max: 40 });
    const last = V.str(b.last_name, { label: 'نام خانوادگی', required: true, min: 2, max: 40 });
    const nid = V.str(b.national_id, { label: 'کد ملی', max: 10 }).replace(/\D/g, '');
    const dobJ = V.str(b.birth_date, { label: 'تاریخ تولد', max: 10 });
    const dob = U.fromJalali(dobJ);
    const gender = V.oneOf(b.gender, ['m', 'f', 'x'], { label: 'جنسیت', required: true });
    const consent = V.bool(b.consent) === true;
    const age = U.ageFrom(dob);
    if (!consent) { const e = new Error('برای ادامه باید متن رضایت‌نامه را بپذیرید.'); e.http = 422; throw e; }
    if (dobJ && (!dob || age == null || age < 5 || age > 110)) { const e = new Error('تاریخ تولد را درست وارد کنید (مثلاً ۱۳۷۵/۰۴/۱۲).'); e.http = 422; throw e; }

    dbg(req, 'B.before-pin');
    if (s.pin_hash) {
      const pin = V.str(b.pin, { label: 'کد ۴ رقمی', max: 6, required: true }).replace(/\D/g, '');
      if (!await quota.verifyPin(pin, s.pin_hash)) {
        await logEvent(S, s.id, 'unauthorized', { info: 'pin mismatch', attempts: Number(s.attempts || 0) + 1 });
        const att = Number(s.attempts || 0) + 1;
        await S.sessions.update({ id: s.id }, { attempts: att });
        if (att >= 3) { await S.sessions.update({ id: s.id }, { status: 'voided', void_reason: 'تلاش ناموفق بیش از حد برای کد ورود' }); const e = new Error('کد ورود ۳ بار اشتباه بود؛ این دعوت باطل شد. از منشی کد جدید بگیرید.'); e.http = 403; throw e; }
        const e = new Error('کد ۴ رقمی اشتباه است. (' + (3 - att) + ' تلاش باقی مانده)'); e.http = 401; throw e;
      }
    }
    dbg(req, 'C.before-strict');
    if (s.strict_identity) {
      if (!s.client_id) { const e = new Error('این جلسه به پرونده‌ی مراجع متصل نیست.'); e.http = 409; throw e; }
      const c = await S.clients.findOne({ where: { id: s.client_id } });
      if (!c) { const e = new Error('پرونده‌ی مراجع یافت نشد.'); e.http = 409; throw e; }
      const nm = (c.last_name || '').trim();
      if (nm && nm !== last.trim()) { await bad(S, s, 'نام خانوادگی با پرونده هم‌خوان نیست'); }
      if (c.national_id_last4 && nid && nid.slice(-4) !== c.national_id_last4) { await bad(S, s, 'کد ملی با پرونده هم‌خوان نیست'); }
      if (c.dob && dob && String(c.dob).slice(0, 10) !== dob) { await bad(S, s, 'تاریخ تولد با پرونده هم‌خوان نیست'); }
    }
    await S.sessions.update({ id: s.id }, {
      enroll: {
        first_name: first, last_name: last, name: first + ' ' + last, gender,
        nid_hash: nid ? U.hmacShort(cfgSecret(), 'nid:' + nid, 40) : null, nid4: nid ? nid.slice(-4) : null,
        dob, age, consent_at: U.nowSql(), consent_version: '1.0', ip_hash: G.ipHash(req),
      },
      status: 'awaiting_enroll' === s.status ? 'awaiting_enroll' : 'queued',
      device_hash: null,
    });
    dbg(req, 'D.before-logEvent');
    await logEvent(S, s.id, 'enroll_ok', { info: 'هویت تأیید شد' });
    A.setClientCookie(res, s.token, 120);
    res.json({ ok: true });
  } catch (e) { next(e); }
});
async function bad(S, s, msg) {
  const att = Number(s.attempts || 0) + 1;
  await S.sessions.update({ id: s.id }, { attempts: att });
  await S.proctor_events.insert({ session_id: s.id, type: 'identity_mismatch', level: 'critical', detail: { info: msg }, at: U.nowSql() });
  if (att >= 3) { await S.sessions.update({ id: s.id }, { status: 'voided', void_reason: 'عدم تطابق هویت' }); }
  const e = new Error('اطلاعات وارد شده با پرونده‌ی این مرکز هم‌خوان نیست. (' + (3 - att) + ' تلاش باقی مانده)');
  e.http = 401; throw e;
}

// ---------- ۳) شروع آزمون ----------
r.post('/start', needCsrf, rate(20, 60000, (req) => 'st:' + (req.body.token || '')), async (req, res, next) => {
  try {
    const s = await findSession(req.body.token || (req.cookies && req.cookies.razi_e));
    const S = db.center(s.center_id);
    if (!s.enroll) { const e = new Error('ابتدا ثبت‌نام را کامل کنید.'); e.http = 409; throw e; }
    if (s.status === 'submitted') { const e = new Error('این جلسه ثبت شده است.'); e.http = 409; throw e; }
    const bank = await bankSvc.load(s.test_id);
    const form = s.form_id ? await db.forms.findOne({ where: { id: s.form_id } }) : await db.forms.findOne({ where: { test_id: s.test_id, code: s.form_code } });
    const params = { ...(bank.engine || {}), ...((form && form.params) || {}) };
    const centerSettings = (await db.centers.findOne({ where: { id: s.center_id }, select: ['id', 'settings'] })).settings || {};
    const minutes = V.int(req.body.minutes, { def: Number(centerSettings.exam_minutes || 40), min: 10, max: 180 });
    const mode = (form && form.mode) || 'adaptive';
    let state = engine.createState(['N', 'E', 'O', 'A', 'C'], params, mode, null);
    if (mode === 'fixed') {
      const byD = {};
      const src = (form && form.pool && form.pool.source) || 'ipip_marker';
      const per = params.per_domain || 14;
      for (const d of ['N', 'E', 'O', 'A', 'C']) byD[d] = bank.normal.filter((i) => i.domain === d);
      // نشان‌ها اولویت دارند؛ اگر استخر نشان کم بود از بقیه بانک تکمیل می‌شود
      state.fixed = engine.buildFixedOrder(engine.fixedPool(byD, per, src));
      state.params.max_items_per_domain = state.fixed.length;
    }
    state.usage = {};
    state.started_at = U.nowSql();
    state.anti = {
      require_fullscreen: centerSettings.require_fullscreen !== false,
      min_item_ms: Number(centerSettings.min_item_ms || params.min_item_ms || 900),
      strict: centerSettings.strict_anti_cheat !== false,
      mode: centerSettings.strict_anti_cheat === false ? 'standard' : 'strict',
    };
    const devHash = G.deviceFp(req);
    await S.sessions.update({ id: s.id }, {
      status: 'in_progress', started_at: state.started_at, deadline_at: U.nowSql(U.addMinutes(new Date(), minutes)),
      device_hash: devHash, ip_hash: G.ipHash(req), user_agent: String(req.headers['user-agent'] || '').slice(0, 240),
      state, asked: [], answers: [], engine_trace: [],
    });
    await logEvent(S, s.id, 'start', { info: mode + ' / ' + minutes + ' دقیقه' });
    if (req.body.fullscreen) await logEvent(S, s.id, 'fullscreen_enter', {});
    A.setClientCookie(res, s.token, 180);
    res.json({
      ok: true, mode, minutes, total_estimate: mode === 'fixed' ? state.fixed.length : (params.expected_items || null),
      anti: state.anti, scale: bank.scale, instruction: (bank.scale && bank.scale.instruction) || '',
      progress: progress(state, bank),
    });
  } catch (e) { next(e); }
});

// ---------- ۴) گرفتن سوال بعدی ----------
r.get('/next', async (req, res, next) => {
  try {
    const s = await requireSession(req, res);
    const S = db.center(s.center_id);
    const bank = await bankSvc.load(s.test_id);
    let st = s.state || engine.createState(['N', 'E', 'O', 'A', 'C'], bank.engine || {}, 'adaptive');
    if (st.pending && st.pending.code) { // سوال ارسال‌شده هنوز پاسخ نداده شده → همان را دوباره بده
      const it = bank.byCode[st.pending.code];
      return res.json({ ok: true, item: publicItem(it, st.pending.kind), resume: true, progress: progress(st, bank) });
    }
    if (expired(s)) { await finalize(S, s, bank, 'timeout'); return res.json({ ok: true, done: true, reason: 'timeout' }); }
    if (st.done) { await finalize(S, s, bank, 'auto'); return res.json({ ok: true, done: true, reason: 'complete' }); }
    const nx = engine.nextItem(st, bank);
    if (nx.done) { await finalize(S, s, bank, 'auto'); return res.json({ ok: true, done: true, reason: nx.reason }); }
    st.pending = { code: nx.item.code, kind: nx.kind, at: U.nowSql() };
    await S.sessions.update({ id: s.id }, { state: st });
    res.json({ ok: true, item: publicItem(nx.item, nx.kind), progress: progress(st, bank) });
  } catch (e) { next(e); }
});

function publicItem(it, kind) {
  if (!it) return null;
  return { code: it.code, text: it.text, hint: it.hint || null, kind: kind || it.kind, facet_label: null };
}
function progress(st, bank) {
  const p = st.params;
  const done = st.asked.length;
  const stt = engine.status(st);
  const target = st.mode === 'fixed' ? (st.fixed || []).length : Math.max(40, (p.min_items_per_domain || 12) * 5);
  return {
    asked: done, estimate: st.mode === 'fixed' ? (st.fixed || []).length : (p.expected_items || null),
    percent: Math.min(99, Math.round(done / ((st.mode === 'fixed' ? (st.fixed || []).length : 100)) * 100) || 1),
    domains: Object.keys(st.domains || {}).map((d) => ({ d, n: st.domains[d].asked, se: st.domains[d].se_t, done: !!st.domains[d].done })),
    remaining: stt.remaining,
  };
}
async function requireSession(req) {
  const token = req.query.token || (req.cookies && req.cookies.razi_e) || (req.body && req.body.token);
  const s = await findSession(token);
  if (!s.enroll) { const e = new Error('ابتدا ثبت‌نام را کامل کنید.'); e.http = 409; e.code = 'E_ENROLL'; throw e; }
  if (s.status !== 'in_progress' && s.status !== 'awaiting_enroll') {
    if (s.status === 'submitted') { const e = new Error('آزمون ثبت شده است.'); e.http = 409; throw e; }
    if (['voided', 'expired'].includes(s.status)) { const e = new Error('این جلسه بسته شده است.'); e.http = 410; throw e; }
  }
  const dev = G.deviceFp(req);
  if (s.device_hash && s.device_hash !== dev) {
    const S = db.center(s.center_id);
    await logEvent(S, s.id, 'device_mismatch', { info: 'عدم تطابق دستگاه/مرورگر' });
    if ((s.settings && s.settings.strict) || s.strict_identity) {
      const g = proctor.grade('strict', s.proctor || []);
      if (g.critical >= 2) { const e = new Error('به دلیل عدم تطابق دستگاه، جلسه متوقف شد. به منشی مرکز مراجعه کنید.'); e.http = 403; throw e; }
    }
  }
  return s;
}
function expired(s) { return s.deadline_at ? new Date(String(s.deadline_at).replace(' ', 'T') + 'Z') < new Date() : false; }

// ---------- ۵) ثبت پاسخ ----------
r.post('/answer', needCsrf, async (req, res, next) => {
  try {
    const s = await requireSession(req);
    const S = db.center(s.center_id);
    const bank = await bankSvc.load(s.test_id);
    let st = s.state;
    if (!st) { const e = new Error('جلسه شروع نشده است.'); e.http = 409; throw e; }
    const code = V.str(req.body.code, { label: 'کد سوال', required: true, max: 12 });
    if (!st.pending || st.pending.code !== code) {
      await logEvent(S, s.id, 'out_of_order', { info: 'درخواست پاسخ برای ' + code });
      const e = new Error('ترتیب پاسخ‌دهی رعایت نشده است.'); e.http = 409; throw e;
    }
    const value = V.int(req.body.value, { label: 'گزینه', required: true, min: 0, max: 4 });
    const rt = V.int(req.body.rt, { min: 0, max: 600000, def: 0 });
    const it = bank.byCode[code];
    if (rt && rt < ((st.anti && st.anti.min_item_ms) || 900)) await logEvent(S, s.id, 'fast_response', { info: code + ' / ' + rt + 'ms' });
    engine.recordAnswer(st, bank, { code, value, rt, kind: st.pending.kind, expect: it.expect });
    st.pending = null;
    // شمارنده افشای آیتم
    if (it && it.id) st.usage = { ...(st.usage || {}), [it.code]: ((st.usage || {})[it.code] || 0) + 1 };
    await bumpUsage(S, s.center_id, it);
    const stt = engine.status(st);
    const autoFinish = stt.done || expired(s);
    await S.sessions.update({ id: s.id }, { state: st, asked: st.asked, engine_trace: st.trace });
    if (autoFinish) { const out = await finalize(S, s, bank, expired(s) ? 'timeout' : 'auto'); return res.json({ ok: true, done: true, progress: progress(st, bank), result: out }); }
    res.json({ ok: true, done: false, progress: progress(st, bank) });
  } catch (e) { next(e); }
});

async function bumpUsage(S, centerId, it) {
  if (!it || !it.id) return;
  try {
    const row = await S.item_usage.findOne({ where: { item_id: it.id } });
    if (row) await S.item_usage.update({ id: row.id }, { uses: Number(row.uses || 0) + 1 });
    else await S.item_usage.insert({ item_id: it.id, uses: 1 });
  } catch (e) { /* نباید جریان آزمون را بشکند */ }
}

// ---------- ۶) رویدادهای پایش ----------
r.post('/event', needCsrf, rate(120, 60000, (req) => 'ev:' + (req.body.token || '')), async (req, res, next) => {
  try {
    const s = await findSession(req.body.token || (req.cookies && req.cookies.razi_e));
    const S = db.center(s.center_id);
    if (s.status === 'submitted') return res.json({ ok: true, closed: true });
    const type = V.oneOf(req.body.type, Object.keys(proctor.CATALOG).concat(['identity_mismatch', 'unauthorized']), { label: 'رویداد', required: true });
    const info = V.str(req.body.info, { max: 120 });
    const arr = await logEvent(S, s.id, type, { info });
    const g = proctor.grade(((s.state && s.state.anti && s.state.anti.mode) || 'strict'), arr);
    if (g.action === 'void' && s.status === 'in_progress') {
      await S.sessions.update({ id: s.id }, { status: 'voided', void_reason: 'تخلف در محیط اجرا (' + type + ')' });
      await S.proctor_events.insert({ session_id: s.id, type: 'auto_void', level: 'critical', detail: { info: 'اقدام خودکار سامانه' }, at: U.nowSql() });
    }
    res.json({ ok: true, action: g.action, score: g.score, critical: g.critical });
  } catch (e) { next(e); }
});

r.post('/heartbeat', needCsrf, async (req, res, next) => {
  try {
    const s = await findSession(req.body.token || (req.cookies && req.cookies.razi_e));
    const left = s.deadline_at ? Math.max(0, Math.round((new Date(String(s.deadline_at).replace(' ', 'T') + 'Z') - new Date()) / 1000)) : null;
    res.json({ ok: true, left, status: s.status, asked: (s.asked || []).length });
  } catch (e) { next(e); }
});

// ---------- ۷) پایان و نمره‌گذاری ----------
r.post('/finish', needCsrf, async (req, res, next) => {
  try {
    const s = await requireSession(req);
    const S = db.center(s.center_id);
    const bank = await bankSvc.load(s.test_id);
    const out = await finalize(S, s, bank, req.body.reason === 'user' ? 'user' : 'submit');
    res.json({ ok: true, result: out });
  } catch (e) { next(e); }
});

async function finalize(S, s, bank, reason) {
  const st = s.state || {};
  const asked = st.asked || s.asked || [];
  const scores = scoring.score(bank, asked, { norms: bank.norms, engine: st.params });
  const pg = proctor.grade((st.anti && st.anti.mode) || 'strict', s.proctor || []);
  const valid = validitySvc.check(bank, asked, { norms: bank.norms, scores, proctor: { score: pg.score, events: asked.length ? pg.warn + pg.critical : pg.warn + pg.critical, critical: pg.critical } });
  const status2 = asked.length >= Math.max(10, ((st.params && st.params.min_items_per_domain) || 12) * 2) ? 'submitted' : 'voided';
  await S.sessions.update({ id: s.id }, {
    status: reason === 'timeout' && asked.length < 10 ? 'expired' : status2,
    scores, validity: { ...valid, proctor_grade: { score: pg.score, warn: pg.warn, critical: pg.critical, action: pg.action } },
    asked, engine_trace: st.trace || [], submitted_at: U.nowSql(), finish_reason: reason,
  });
  if (status2 === 'submitted') await quota.chargeCredit(s.center_id, s.id).catch(() => {});
  const domains = scores.domains || {};
  return {
    items: asked.length, reason,
    table: Object.keys(domains).map((d) => ({ d, T: domains[d].T, band: domains[d].band, se: domains[d].se_t, pct: domains[d].pct })),
    verdict: valid.verdict_label, verdict_code: valid.verdict,
    message: status2 === 'submitted' ? 'پاسخ‌نامه ثبت شد. نتیجه توسط مرکز بررسی و صادر می‌شود.' : 'به دلیل تکمیل نشدن سوالات، این پاسخ‌نامه ثبت نهایی نشد.',
  };
}

// ---------- ۸) نتیجه (خلاصه، اگر مرکز اجازه داده باشد) ----------
r.get('/result', async (req, res, next) => {
  try {
    const s = await findSession(req.query.token || (req.cookies && req.cookies.razi_e));
    const center = await db.centers.findOne({ where: { id: s.center_id } });
    const rep = await db.center(s.center_id).reports.findOne({ where: { session_id: s.id }, scopeBypass: true });
    const showReport = !!(center.settings && center.settings.show_report_to_client);
    res.json({
      ok: true, status: s.status, show_report: showReport,
      // کد گزارش مثل کلید دسترسی است؛ وقتی مرکز اجازه نمایش به مراجع را نداده، نباید فاش شود
      report_code: showReport && rep ? rep.code : null, submitted_at: s.submitted_at,
      summary: s.scores ? Object.keys(s.scores.domains || {}).map((d) => ({ d, label: DATA.DOMAIN_LABEL[d], T: s.scores.domains[d].T, band: BANDF[s.scores.domains[d].band] })) : null,
      verdict: s.validity ? s.validity.verdict_label : null,
    });
  } catch (e) { next(e); }
});
const BANDF = { VL: 'خیلی پایین', L: 'پایین', AV: 'متوسط', H: 'بالا', VH: 'خیلی بالا' };

function cfgSecret() { return require('../config').get().secret; }

module.exports = r;
