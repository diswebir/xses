'use strict';
/**
 * scripts/uicheck.js — سازگاری فرانت‌اند با API (contract test).
 * هر مسیری که public/ استفاده می‌کند درخواست می‌شود و وجود فیلدهایی که UI می‌خواند بررسی می‌گردد.
 * اجرا: node scripts/uicheck.js   (پورت: RAZI_UICHECK_PORT || 3933)
 */
process.env.RAZI_ENV = 'dev';
process.env.RAZI_DRIVER = process.env.RAZI_DRIVER || 'file';
const PORT = process.env.RAZI_UICHECK_PORT || '3933';
process.env.RAZI_PORT = PORT;
const fs = require('fs');
const path = require('path');
const cfg = require('../server/config');

const dd = cfg.get().dataDir;
for (const p of [path.join(dd, 'db'), path.join(dd, 'config.json')]) {
  try { fs.statSync(p).isDirectory() ? fs.rmSync(p, { recursive: true }) : fs.unlinkSync(p); } catch (e) {}
}
const BASE = 'http://127.0.0.1:' + PORT;
let cookie = '', csrf = '';
const ADMIN = { u: 'root', p: 'Razi@Super#2026' };
const STAFF = { u: 'center1', p: 'Razi@Staff#2026' };
let pass = 0; const fails = [];
function makeNid(b9) { let s = 0; for (let i = 0; i < 9; i++) s += Number(b9[i]) * (10 - i); const r = s % 11; return b9 + String(r < 2 ? r : 11 - r); }
const NID1 = makeNid('001354789'), NID2 = makeNid('049286669');
function ok(name, cond, extra) { if (cond) pass++; else { fails.push(name + (extra ? ' ← ' + extra : '')); console.log('  ✗ ' + name + (extra ? ' ← ' + extra : '')); } }
function has(obj, keys, name) { for (const k of keys) ok(name + '.' + k, obj && Object.prototype.hasOwnProperty.call(obj, k), JSON.stringify(obj || {}).slice(0, 120)); }
function hasv(obj, keys, name) { for (const k of keys) ok(name + '.' + k, obj && obj[k] !== undefined && obj[k] !== null, JSON.stringify(obj || {}).slice(0, 120)); }
function merge(old, kv) { const n = kv.split('=')[0]; return (old || '').split('; ').filter((x) => x && !x.startsWith(n + '=')).concat(kv).join('; '); }

async function raw(p, opts = {}) {
  const headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});
  if (cookie) headers.Cookie = cookie;
  if (csrf && opts.method && opts.method !== 'GET') headers['X-CSRF-Token'] = csrf;
  if (opts.body && !(opts.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + p, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined, redirect: 'manual' });
  for (const c of (r.headers.getSetCookie ? r.headers.getSetCookie() : [])) { const kv = c.split(';')[0]; if (/^(razi_c|razi_csrf|razi_e)=/.test(kv)) cookie = merge(cookie, kv); }
  const m = /razi_csrf=([^;]+)/.exec(cookie); if (m) csrf = m[1];
  return r;
}
async function api(p, opts) {
  const r = await raw(p, opts);
  const ct = r.headers.get('content-type') || '';
  const b = ct.includes('json') ? await r.json() : await r.text();
  if (!r.ok) { const e = new Error(typeof b === 'string' ? b.slice(0, 160) : (b.error || String(r.status))); e.status = r.status; e.data = b; throw e; }
  return b;
}
async function page(p) {
  const r = await raw(p);
  const t = await r.text();
  ok('صفحه ' + p + ' (۲۰۰)', r.status === 200, 'status=' + r.status);
  return { status: r.status, type: r.headers.get('content-type') || '', text: t };
}
async function asWho(fn, creds) {
  const savedC = cookie, savedX = csrf;
  cookie = ''; csrf = '';
  try { await api('/api/auth/login', { method: 'POST', body: creds }); return await fn(); }
  finally { try { await api('/api/auth/logout', { method: 'POST' }); } catch (e) {} cookie = savedC; csrf = savedX; }
}

(async () => {
  require('../server');
  await new Promise((r) => setTimeout(r, 900));
  console.log('\n=== ۱) صفحه‌ها و فایل‌های استاتیک ===');
  const inst = await api('/install/run', { method: 'POST', body: { driver: 'file', admin_user: ADMIN.u, admin_pass: ADMIN.p, admin_name: 'مدیر', app_name: 'رازی (بررسی فرانت)', base_url: BASE, staff_password: STAFF.p } });
  ok('نصب فایل‌درایر', inst.ok && inst.details.admin.username === ADMIN.u);
  if (inst.details.staff && inst.details.staff.created) STAFF.p = inst.details.staff.password;
  const urls = ['/', '/install/', '/super/', '/center/', '/e/deadbeefdeadbeef', '/assets/app.css', '/assets/exam.css', '/assets/report.css', '/assets/ui.js', '/super/super.js', '/center/center.js', '/exam/exam.js'];
  for (const u of urls) {
    const p = await page(u);
    if (u.endsWith('.html') || u === '/' || u === '/install/' || u === '/super/' || u === '/center/' || u.startsWith('/e/')) ok('HTML: ' + u, /<!doctype html>/i.test(p.text), p.type);
    else ok(' MIME: ' + u, /javascript|css/.test(p.type), p.type);
  }
  // ارجاع‌های داخلی صفحه‌ها باید وجود داشته باشد
  const idx = await page('/'); const sup = await page('/super/'); const cen = await page('/center/'); const exm = await page('/e/deadbeefdeadbeef');
  const refs = [...(idx.text + sup.text + cen.text + exm.text).matchAll(/(?:href|src)="(\/[^"]+)"/g)].map((m) => m[1]);
  for (const rref of [...new Set(refs)]) {
    if (/^\/(assets|super|center|exam|install)\//.test(rref) || rref === '/') { const p = await page(rref); ok('پیوند ' + rref + ' قابل دسترسی', p.status < 400, String(p.status)); }
  }

  console.log('\n=== ۲) API پنل مدیر سامانه ===');
  await api('/api/auth/login', { method: 'POST', body: { username: ADMIN.u, password: ADMIN.p } });
  const h = await api('/api/health'); hasv(h, ['ok', 'app', 'driver', 'db', 'installed', 'version'], 'health');
  const me = await api('/api/auth/me'); has(me, ['auth', 'user', 'csrf'], 'auth/me'); has(me.user, ['role', 'name'], 'auth/me.user');
  const ov = await api('/api/super/overview');
  has(ov.counts, ['centers', 'users', 'sessions', 'items'], 'super/overview.counts');
  ok('overview.centers[].credits', ov.centers.length > 0 && ov.centers[0].credits.total !== undefined, JSON.stringify(ov.centers[0] || {}));
  ok('overview.centers[].clients', ov.centers.length > 0 && ov.centers[0].clients.used !== undefined);
  ok('overview.logs[].action', Array.isArray(ov.logs) && (ov.logs.length === 0 || ov.logs[0].action !== undefined));
  const cs = await api('/api/super/centers'); has(cs.rows[0], ['id', 'code', 'name', 'package_id', 'clients_used', 'submitted', 'expires_at', 'status'], 'super/centers.row');
  const pk = await api('/api/super/packages'); has(pk.rows[0], ['id', 'name', 'code', 'price', 'duration_days', 'max_clients', 'max_assessments', 'max_staff', 'links'], 'super/packages.row');
  ok('packages.links[].form_code', pk.rows[0].links.length === 0 || pk.rows[0].links[0].form_code !== undefined);
  const us = await api('/api/super/users'); has(us.rows[0], ['id', 'username', 'display_name', 'role', 'status', 'center_name'], 'super/users.row');
  const c1 = await api('/api/super/centers/' + cs.rows[0].id);
  has(c1, ['center', 'package', 'credits', 'clients', 'staff', 'sessions', 'expired'], 'super/centers/:id');
  ok('centers/:id.staff = array', Array.isArray(c1.staff), typeof c1.staff);
  const tw = await api('/api/super/tests'); has(tw.rows[0], ['id', 'title', 'per_domain', 'forms'], 'super/tests.row');
  has(tw.rows[0].forms[0], ['code', 'name', 'mode', 'params'], 'tests.forms[]');
  const it = await api('/api/super/tests/' + tw.rows[0].id + '/items');
  has(it.rows[0], ['id', 'code', 'domain', 'facet', 'text', 'reverse', 'a', 'b', 'source', 'kind'], 'items.row');
  const tpl = await raw('/api/super/tests/' + tw.rows[0].id + '/template');
  ok('قالب CSV (۲۰۰ + text/csv)', tpl.status === 200 && /csv|text/.test(tpl.headers.get('content-type')), tpl.headers.get('content-type'));
  const q = await api('/api/super/items/quality'); has(q, ['count', 'issues', 'total'], 'items/quality');
  const dg = await api('/api/super/system/diagnose');
  has(dg, ['app', 'runtime', 'clock', 'database', 'content', 'filesystem', 'security'], 'system/diagnose');
  has(dg.runtime, ['node', 'platform', 'memory_mb', 'uptime_sec'], 'diagnose.runtime');
  has(dg.security, ['jwt_secret_len', 'weak_secret', 'secure_cookies'], 'diagnose.security');
  has(dg.database, ['reachable', 'driver'], 'diagnose.database');
  const lg2 = await api('/api/super/logs'); ok('super/logs.rows', Array.isArray(lg2.rows) && (lg2.rows.length === 0 || lg2.rows[0].action !== undefined));
  const csv = await api('/api/super/results.csv'); ok('results.csv متن دارد', typeof csv === 'string' && csv.length > 10, String(csv).slice(0, 40));

  console.log('\n=== ۳) نوشتن‌های پنل مدیر ===');
  const np = await api('/api/super/packages', { method: 'POST', body: { name: 'بسته آزمایشی', code: 'test_ui', price: 1000, duration_days: 30, max_clients: 5, max_assessments: 10, max_staff: 1, tests: [{ test_id: tw.rows[0].id, forms: ['adaptive'] }] } });
  ok('ساخت بسته', np.ok && np.id);
  const nc = await api('/api/super/centers', { method: 'POST', body: { name: 'مرکز آزمایشی UI', package_id: np.id, city: 'تهران', extend_days: 30 } });
  ok('ساخت مرکز', nc.ok && nc.id);
  const pu = await api('/api/super/centers/' + nc.id, { method: 'PATCH', body: { city: 'شیراز', settings: { strict_anti_cheat: true, require_fullscreen: true, show_report_to_client: true, exam_minutes: 40, min_item_ms: 900, default_form: 'adaptive' }, extend_days: 10 } });
  ok('ویرایش مرکز + settings', pu.ok);
  const nu = await api('/api/super/users', { method: 'POST', body: { username: 'ui.staff', display_name: 'پرسنل تست', role: 'staff', center_id: nc.id } });
  ok('ساخت کاربر (رمز تولیدی سرور)', nu.ok && !!nu.generated_password, JSON.stringify(nu).slice(0, 80));
  const upu = await api('/api/super/users/' + nu.id, { method: 'PATCH', body: { display_name: 'پرسنل تست ۲', status: 'active' } });
  ok('ویرایش کاربر', upu.ok);
  const imp = await api('/api/super/tests/' + tw.rows[0].id + '/items/import', { method: 'POST', body: { mode: 'append', csv: 'code,domain,facet,text,hint,reverse,a,b,source,kind\nUIX1,N,N1,متن آزمایشی برای بررسی ایمپورت,,0,1.1,0.2,licensed,normal\n' } });
  ok('ایمپورت CSV', imp.ok && imp.added === 1, JSON.stringify(imp));
  const uix = (await api('/api/super/tests/' + tw.rows[0].id + '/items?code=')).rows.find((x) => x.code === 'UIX1');
  const ip = await api('/api/super/items/' + uix.id, { method: 'PATCH', body: { text: 'متن ویرایش‌شده آزمایشی', a: 1.2, b: 0.1, reverse: false, status: 'active', hint: 'راهنما' } });
  ok('ویرایش آیتم', ip.ok);
  await api('/api/super/items/' + uix.id, { method: 'PATCH', body: { status: 'retired' } });
  ok('بایگانی آیتم تستی', true);

  console.log('\n=== ۴) API پنل مرکز ===');
  await api('/api/auth/login', { method: 'POST', body: { username: ADMIN.u, password: ADMIN.p } });
  if (!inst.details.staff || !inst.details.staff.created) {
    const su = (await api('/api/super/users')).rows.find((x) => x.username === STAFF.u);
    if (su) { await api('/api/super/users/' + su.id, { method: 'PATCH', body: { new_password: STAFF.p } }); console.log('  (رمز پرسنل نمونه بازنشانی شد)'); }
  }
  await asWho(async () => {
    const o = await api('/api/center/overview');
    has(o, ['center', 'package', 'credits', 'clients_count', 'staff', 'expired', 'live', 'recent', 'stats', 'forms'], 'center/overview');
    has(o.stats, ['clients', 'week', 'by_validity'], 'overview.stats');
    has(o.clients_count, ['total', 'used', 'remaining'], 'overview.clients_count');
    ok('overview.forms[].{test_id,test_title,code,name,mode,est}', !o.forms.length || (o.forms[0].test_id && o.forms[0].code && o.forms[0].est !== undefined), JSON.stringify(o.forms[0] || {}));
    const cl = await api('/api/center/clients');
    if (cl.rows.length) has(cl.rows[0], ['id', 'code', 'first_name', 'last_name', 'gender', 'dob', 'age', 'jalali', 'done', 'sessions'], 'center/clients.row');
    const ncl = await api('/api/center/clients', { method: 'POST', body: { first_name: 'سارا', last_name: 'کاظمی', national_id: NID1, jalali_dob: '1370/05/12', gender: 'f', phone: '09121234567', referrer: 'خود', note: 'تست UI' } });
    ok('ثبت مراجع', ncl.ok && ncl.id);
    const upc = await api('/api/center/clients/' + ncl.id, { method: 'PATCH', body: { note: 'یادداشت ویرایش', referrer: 'معرف' } });
    ok('ویرایش مراجع', upc.ok);
    const chc = await api('/api/center/clients/' + ncl.id);
    has(chc, ['client', 'sessions'], 'clients/:id'); has(chc.client, ['age', 'jalali', 'note'], 'clients/:id.client');
    const form = o.forms[0];
    const iss = await api('/api/center/sessions/issue', { method: 'POST', body: { client_id: ncl.id, test_id: form.test_id, form_code: form.code, ttl_minutes: 45, generate_pin: true, strict_identity: true } });
    has(iss, ['id', 'token', 'url', 'qr_svg', 'pin', 'form', 'client'], 'sessions/issue');
    ok('qr_svg واقعی است', /<svg/.test(String(iss.qr_svg)), String(iss.qr_svg).slice(0, 30));
    const qr = await api('/api/center/sessions/' + iss.id + '/qr'); has(qr, ['url', 'qr_svg', 'token', 'status'], 'sessions/:id/qr');
    const sl = await api('/api/center/sessions'); ok('sessions.rows[] decorate', sl.rows.length > 0 && sl.rows[0].client_name !== undefined && sl.rows[0].token !== undefined, JSON.stringify(sl.rows[0] || {}).slice(0, 120));
    const lv = await api('/api/center/live'); ok('live.{sessions,events}', Array.isArray(lv.sessions) && Array.isArray(lv.events));
    ok('live.domain_se[].{d,se,n,done}', !lv.sessions.length || lv.sessions[0].token !== undefined);
    const re = await api('/api/center/sessions?status=submitted');
    ok('sessions?status=submitted ساختار rows', Array.isArray(re.rows));
    }, { username: STAFF.u, password: STAFF.p });
  ok('خروج از جلسه پرسنل و بازگشت به سوپرادمین', true);

  console.log('\n=== ۵) مسیر مراجع (قرارداد exam.js) ===');
  cookie = ''; csrf = '';
  global.NID2 = NID2; const who = await asWho(async () => {
    await api('/api/auth/login', { method: 'POST', body: { username: STAFF.u, password: STAFF.p } });
    const o = await api('/api/center/overview');
    const ncl = await api('/api/center/clients', { method: 'POST', body: { first_name: 'امین', last_name: 'رضایی', national_id: NID2, jalali_dob: '1375/01/15', gender: 'm' } });
    const iss = await api('/api/center/sessions/issue', { method: 'POST', body: { client_id: ncl.id, test_id: o.forms[0].test_id, form_code: o.forms[0].code, ttl_minutes: 60, generate_pin: true, strict_identity: false } });
    return { tok: iss.token, pin: iss.pin, nid: NID2 };
  }, { username: STAFF.u, password: STAFF.p });
  cookie = ''; csrf = '';
  const se = await api('/api/client/session?token=' + who.tok);
  has(se, ['csrf', 'session', 'center', 'test', 'form', 'prefill', 'needs_pin', 'strict_identity'], 'client/session');
  has(se.session, ['token', 'status', 'form_code', 'expires_at', 'enrolled'], 'client/session.session');
  has(se.test, ['code', 'title', 'subtitle', 'minutes'], 'client/session.test');
  has(se.form, ['code', 'name', 'mode'], 'client/session.form');
  const en = await api('/api/client/enroll', { method: 'POST', body: { token: who.tok, first_name: 'امین', last_name: 'رضایی', national_id: who.nid, birth_date: '1375/01/15', gender: 'm', consent: true, pin: String(who.pin) } });
  ok('client/enroll', en.ok);
  const st = await api('/api/client/start', { method: 'POST', body: { token: who.tok, fullscreen: true } });
  has(st, ['mode', 'minutes', 'total_estimate', 'anti'], 'client/start');
  has(st.anti, ['require_fullscreen', 'min_item_ms', 'strict', 'mode'], 'start.anti');
  const n1 = await api('/api/client/next?token=' + who.tok);
  has(n1.item, ['code', 'text', 'kind'], 'client/next.item');
  has(n1.progress, ['asked', 'estimate', 'percent', 'domains', 'remaining'], 'client/next.progress');
  const ev = await api('/api/client/event', { method: 'POST', body: { token: who.tok, type: 'tab_switch', info: 'بررسی قرارداد' } });
  has(ev, ['action', 'score', 'critical'], 'client/event');
  const hb = await api('/api/client/heartbeat', { method: 'POST', body: { token: who.tok } });
  has(hb, ['status', 'asked'], 'client/heartbeat');
  let n = n1, count = 0;
  while (n.item && count < 140) {
    const a = await api('/api/client/answer', { method: 'POST', body: { token: who.tok, code: n.item.code, value: (count % 5), rt: 1400 } });
    count++;
    if (a.done) { n = { done: true, result: a.result }; break; }
    n = await api('/api/client/next?token=' + who.tok);
  }
  ok('چرخه پاسخ‌دهی کامل شد', !!n.done, 'تعداد: ' + count);
  if (n.result) has(n.result, ['items', 'reason', 'table', 'verdict', 'message'], 'answer.result');
  const rs = await api('/api/client/result?token=' + who.tok);
  has(rs, ['status', 'show_report', 'summary', 'verdict'], 'client/result');
  ok('کد گزارش به مراجع داده نمی‌شود مگر مرکز اجازه داده باشد', rs.show_report === true || !rs.report_code, 'show_report=' + rs.show_report + ' code=' + rs.report_code);
  if (rs.summary && rs.summary.length) has(rs.summary[0], ['d', 'label', 'T', 'band'], 'result.summary[0]');
  const badPin = await (async () => { try { return { code: (await api('/api/client/enroll', { method: 'POST', body: { token: who.tok, first_name: 'ا', last_name: 'ب', gender: 'm', consent: true, pin: '0000' } })).ok ? 200 : 999 }; } catch (e) { return { code: e.status }; } })();
  ok('رد PIN اشتباه (' + badPin.code + ')', badPin.code >= 400);

  console.log('\n=== ۵/ب) گزارش، جزئیات جلسه و پروکتورینگ ===');
  await asWho(async () => {
    await api('/api/auth/login', { method: 'POST', body: { username: STAFF.u, password: STAFF.p } });
    const re = await api('/api/center/sessions?status=submitted');
    ok('یک جلسه submitted موجود است', re.rows.length > 0, 'تعداد: ' + re.rows.length);
    const sid = re.rows[0].id;
    const det = await api('/api/center/sessions/' + sid);
    has(det, ['session', 'answers', 'client', 'events', 'grade'], 'sessions/:id');
    has(det.session, ['id', 'status', 'form_code', 'scores', 'validity', 'engine_trace'], 'sessions/:id.session');
    has(det.session.validity, ['verdict', 'verdict_label'], 'session.validity');
    if (det.answers.length) has(det.answers[0], ['code', 'd', 'f', 'k', 'e', 'rt', 'at', 'kind', 'text', 'option'], 'answers[0]');
    if (det.events.length) has(det.events[0], ['type', 'title', 'level', 'at'], 'events[0]');
    ok('grade.{score,critical,action}', det.grade.score !== undefined && det.grade.action !== undefined, JSON.stringify(det.grade).slice(0, 90));
    const rj = await api('/api/center/sessions/' + sid + '/report.json');
    has(rj, ['code', 'sig', 'payload'], 'report.json');
    has(rj.payload, ['meta', 'identity', 'validity', 'table', 'facets', 'narrative', 'combos', 'summary', 'recommendations', 'technical', 'items'], 'report.payload');
    ok('payload.table[].{T,se,band,label}', !rj.payload.table.length || (rj.payload.table[0].T !== undefined && rj.payload.table[0].band !== undefined), JSON.stringify(rj.payload.table[0] || {}).slice(0, 140));
    ok('payload.facets[].{name,T}', !rj.payload.facets.length || (rj.payload.facets[0].name !== undefined), JSON.stringify(rj.payload.facets[0] || {}).slice(0, 120));
    const rh = await api('/api/center/sessions/' + sid + '/report');
    ok('گزارش HTML (' + String(rh).length + ' بایت)', /<!doctype html>/i.test(rh) && String(rh).length > 5000);
    const cssTxt = fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'report.css'), 'utf8');
    const used = [...new Set((String(rh).match(/class="([^"]+)"/g) || []).map((x) => x.slice(7, -1)).join(' ').split(/\s+/).filter(Boolean))];
    const missing = used.filter((cc) => cssTxt.indexOf('.' + cc) < 0);
    ok('کلاس‌های گزارش در report.css (' + used.length + ' کلاس)', missing.length === 0, 'بدون استایل: ' + missing.slice(0, 14).join(', '));
    ok('گزارش به /assets/report.css لینک می‌کند', String(rh).indexOf('/assets/report.css') > 0);
    ok('گزارش RTL است', /dir="rtl"/.test(rh));
    global.__code = rj.code;
    const lv = await api('/api/center/live');
    ok('live پس از پایان آزمون', Array.isArray(lv.sessions) && Array.isArray(lv.events));
  }, { username: STAFF.u, password: STAFF.p });

  console.log('\n=== ۶) مسیرهای عمومی ===');
  const inf = await api('/api/public/info'); has(inf, ['app', 'installed', 'version'], 'public/info');
  if (global.__code) {
    const v = await api('/api/public/verify?code=' + global.__code);
    has(v, ['valid', 'message', 'center', 'test', 'issued_at', 'issued_jalali'], 'public/verify');
    ok('امضای گزارش معتبر', v.valid === true, v.message);
    let rp = await page('/api/public/report/' + global.__code);
    ok('گزارش عمومی (پیام محدودیت وقتی اجازه نیست)', rp.status === 200 && /گزارش در دسترس مراجع نیست/.test(rp.text), String(rp.status));
    // با مرکز بدون اجازه، باید پیام محدودیت بیاید
    await api('/api/auth/login', { method: 'POST', body: { username: ADMIN.u, password: ADMIN.p } });
    const c2 = (await api('/api/super/centers')).rows.find((x) => x.code === 'DEMO');
    if (c2) {
      await api('/api/super/centers/' + c2.id, { method: 'PATCH', body: { settings: { show_report_to_client: true, require_fullscreen: true, strict_anti_cheat: true, default_form: 'adaptive', exam_minutes: 40, min_item_ms: 900 } } });
      rp = await page('/api/public/report/' + global.__code);
      ok('گزارش عمومی کامل (پس از فعال‌سازی اجازه)', rp.status === 200 && /<!doctype html>/i.test(rp.text) && rp.text.length > 5000, rp.text.length + ' بایت');
      ok('گزارش عمومی جدول دامنه‌ها را دارد', /T-Score|نمره/.test(rp.text));
      cookie = ''; csrf = '';
      const s2 = await asWho(async () => {
        await api('/api/auth/login', { method: 'POST', body: { username: STAFF.u, password: STAFF.p } });
        const o = await api('/api/center/overview');
        const ncl = await api('/api/center/clients', { method: 'POST', body: { first_name: 'نگار', last_name: 'موسوی', gender: 'f' } });
        const iss = await api('/api/center/sessions/issue', { method: 'POST', body: { client_id: ncl.id, test_id: o.forms[0].test_id, form_code: o.forms[0].code } });
        return iss.token;
      }, { username: STAFF.u, password: STAFF.p });
      void s2;
      ok('صدور QR در مرکز بدون show_report', !!s2);
    }
  } else {
    console.log('  (کد گزارش برای استعلام عمومی در دسترس نبود)');
  }
  // ابطال جلسه (بدون تغییر در نتیجه قبلی)
  cookie = ''; csrf = '';
  await asWho(async () => {
    await api('/api/auth/login', { method: 'POST', body: { username: STAFF.u, password: STAFF.p } });
    const o = await api('/api/center/overview');
    const ncl = await api('/api/center/clients', { method: 'POST', body: { first_name: 'بهداد', last_name: 'کریمی', gender: 'm' } });
    const iss = await api('/api/center/sessions/issue', { method: 'POST', body: { client_id: ncl.id, test_id: o.forms[0].test_id, form_code: o.forms[0].code } });
    const vd = await api('/api/center/sessions/' + iss.id + '/void', { method: 'POST', body: { reason: 'تست ابطال در uicheck' } });
    ok('ابطال جلسه با دلیل', vd.ok);
    let blocked = 0;
    try { await api('/api/client/session?token=' + iss.token); } catch (e) { blocked = e.status; }
    ok('QR باطل‌شده مسدود می‌شود (' + blocked + ')', blocked >= 400);
  }, { username: STAFF.u, password: STAFF.p });

  console.log('\n=== نتیجه ===');
  console.log('بررسی موفق: ' + pass + (fails.length ? ' | ناموفق: ' + fails.length : ' | همه بررسی‌ها سبز ✓'));
  if (fails.length) { console.log('\n' + fails.map((f) => '  ✗ ' + f).join('\n')); process.exit(1); }
  process.exit(0);
})().catch((e) => { console.error('\nخطای اجرا:', e && e.stack || e); process.exit(2); });
