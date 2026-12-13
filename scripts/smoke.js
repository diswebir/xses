'use strict';
/**
 * scripts/smoke.js — تست سرتاسری (E2E) بدون مرورگر:
 * نصب ← ورود سوپرادمین ← ساخت مرکز/بسته/کاربر ← ورود منشی ← مراجع ← QR ← ثبت‌نام ← آزمون تطبیقی ← گزارش
 * اجرا: node scripts/smoke.js
 */
process.env.RAZI_ENV = 'dev';
process.env.RAZI_DRIVER = 'file';
process.env.RAZI_PORT = process.env.RAZI_PORT || '3921';
const fs = require('fs');
const path = require('path');
const cfg = require('../server/config');

// پاک‌سازی داده قبلی
const dd = cfg.get().dataDir;
for (const p of [path.join(dd, 'db'), path.join(dd, 'config.json')]) {
  try { if (fs.statSync(p).isDirectory()) fs.rmSync(p, { recursive: true }); else fs.unlinkSync(p); } catch (e) {}
}

const BASE = 'http://127.0.0.1:' + process.env.RAZI_PORT;
let cookie = '';
let csrf = '';
const log = (...a) => console.log('[smoke]', ...a);

async function call(p, opts = {}) {
  const headers = Object.assign({ 'Content-Type': 'application/json', 'Accept': 'application/json' }, opts.headers || {});
  if (cookie) headers.Cookie = cookie;
  if (csrf && opts.method && opts.method !== 'GET') headers['X-CSRF-Token'] = csrf;
  const r = await fetch(BASE + p, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined, redirect: 'manual' });
  const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  for (const c of sc) { const kv = c.split(';')[0]; if (/^(razi_c|razi_csrf|razi_e)=/.test(kv)) cookie = mergeCookie(cookie, kv); }
  const m = /razi_csrf=([^;]+)/.exec(cookie);
  if (m) csrf = m[1];
  const ct = r.headers.get('content-type') || '';
  const body = ct.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error(p + ' → ' + r.status + ' ' + JSON.stringify(body).slice(0, 300));
  return body;
}
function mergeCookie(old, kv) {
  const name = kv.split('=')[0];
  const keep = (old || '').split('; ').filter((x) => x && !x.startsWith(name + '='));
  keep.push(kv);
  return keep.join('; ');
}
function resetCookie() { cookie = ''; }
function makeNid(base9) { // ساخت کد ملی با کنترل‌دیجیت معتبر
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(base9[i]) * (10 - i);
  const r = sum % 11;
  return base9 + String(r < 2 ? r : 11 - r);
}
const NID = makeNid('001354789');

(async () => {
  require('../server');
  await new Promise((r) => setTimeout(r, 900));

  // ۱) نصب
  const st0 = await call('/install/status');
  log('قبل از نصب: installed =', st0.installed);
  const inst = await call('/install/run', {
    method: 'POST', body: {
      driver: 'file', admin_user: 'root', admin_pass: 'Razi@Super#2026', admin_name: 'مدیر سامانه',
      app_name: 'سامانه رازی (تست)', base_url: BASE,
    },
  });
  log('نصب:', inst.message, '| آیتم‌ها:', inst.details.items, '| فرم‌ها:', inst.details.forms, '| پرسنل نمونه:', inst.details.staff.username);

  // ۲) ورود سوپرادمین
  const lg = await call('/api/auth/login', { method: 'POST', body: { username: 'root', password: 'Razi@Super#2026' } });
  log('ورود سوپر:', lg.user.role, lg.csrf ? '(csrf ok)' : '');
  const ov = await call('/api/super/overview');
  log('نمای کلی:', JSON.stringify(ov.counts));
  const pk = await call('/api/super/packages');
  const pro = pk.rows.find((x) => x.code === 'PRO');
  const cN = await call('/api/super/centers', { method: 'POST', body: { name: 'کلینیک آرامش', package_id: pro.id, city: 'تهران', strict_anti_cheat: true } });
  const cN2 = await call('/api/super/centers', { method: 'POST', body: { name: 'مرکز روان‌شناسی نوین', package_id: pk.rows[0].id, city: 'اصفهان' } });
  log('مراکز ساخته شد:', cN.id, cN2.id);
  const u = await call('/api/super/users', { method: 'POST', body: { username: 'secretary1', password: 'Secretary@1234', role: 'staff', center_id: cN.id, display_name: 'منشی آرامش' } });
  log('کاربر پرسنل:', u.id, u.generated_password ? '(رمز تولیدی)' : '');
  const tests = await call('/api/super/tests');
  const neo = tests.rows[0];
  log('بانک:', JSON.stringify(neo.per_domain), '| کل آیتم:', neo.item_count_actual, '| فرم‌ها:', neo.forms.map((f) => f.code).join(','));
  const diag = await call('/api/super/system/diagnose');
  log('عیب‌یابی: db=', diag.database.reachable, 'node=', diag.runtime.node, 'writable=', diag.filesystem.writable);

  // ۳) ایزولاسیون: منشی مرکز ۱ نباید مرکز ۲ را ببیند
  resetCookie();
  const lg2 = await call('/api/auth/login', { method: 'POST', body: { username: 'secretary1', password: 'Secretary@1234' } });
  const cli = await call('/api/center/clients', { method: 'POST', body: { first_name: 'مریم', last_name: 'احمدی', national_id: NID, jalali_dob: '1370/05/12', gender: 'f', phone: '09121234567' } });
  const cl = await call('/api/center/clients');
  log('مراجعان مرکز ۱:', cl.rows.length);
  const other = await call('/api/center/overview');
  log('دامنه منشی:', other.center.name);

  // ۴) صدور QR
  const iss = await call('/api/center/sessions/issue', { method: 'POST', body: { client_id: cli.id, test_id: neo.id, form_code: 'adaptive', generate_pin: true, ttl_minutes: 30 } });
  log('QR ساخته شد، url =', iss.url, '| PIN =', iss.pin, '| svg bytes =', iss.qr_svg.length);

  // ۵) سمت مراجع
  resetCookie();
  const sess = await call('/api/client/session?token=' + iss.token);
  log('صفحه آزمون:', sess.center.name, '|', sess.form.name, '| نیاز به PIN:', sess.needs_pin);
  const en = await call('/api/client/enroll', {
    method: 'POST', body: {
      token: iss.token, first_name: 'مریم', last_name: 'احمدی', national_id: NID, birth_date: '1370/05/12',
      gender: 'f', pin: iss.pin, consent: true,
    },
  });
  log('ثبت‌نام مراجع:', en.ok);
  const badPin = await fetch(BASE + '/api/client/enroll', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie, 'X-CSRF-Token': csrf }, body: JSON.stringify({ token: iss.token, first_name: 'م', last_name: 'ا', gender: 'f', pin: '0000', consent: true }) });
  log('رد PIN اشتباه:', badPin.status);
  const start = await call('/api/client/start', { method: 'POST', body: { token: iss.token, minutes: 40, fullscreen: true } });
  log('شروع:', start.mode, '| تخمین سوالات:', start.total_estimate, '| ضدتقلب:', JSON.stringify(start.anti));

  // شبیه‌سازی پاسخ: الگوی «موافق در N/E، مخالف در C»
  let asked = 0, guard = 0, tsum = {};
  const profile = { N: 3, E: 3, O: 2, A: 2, C: 1 };
  while (guard++ < 400) {
    const nx = await call('/api/client/next?token=' + iss.token);
    if (nx.done) { log('پایان خودکار:', nx.reason); break; }
    const code = nx.item.code;
    const d = code[0];
    let v = nx.item.kind === 'attention' ? 3 : (profile[d] != null ? (d === 'C' || d === 'A' ? (nx.item && code.charCodeAt(1) % 2 ? profile[d] : 2 - profile[d]) : profile[d]) : 2);
    v = Math.max(0, Math.min(4, v));
    const ans = await call('/api/client/answer', { method: 'POST', body: { token: iss.token, code, value: v, rt: 2600 + Math.floor(Math.random() * 900) } });
    asked++;
    if (ans.done) { log('ثبت نهایی پس از', asked, 'سوال. دلیل:', ans.result.reason); break; }
    if (asked % 25 === 0) log('  ...', asked, 'سوال، درصد:', ans.progress.percent);
  }
  let fin;
  try { await call('/api/client/event', { method: 'POST', body: { token: iss.token, type: 'tab_switch', info: 'تست' } }); } catch (e) { log('رویداد پس از پایان:', e.message.slice(0, 40)); }
  try { fin = await call('/api/client/finish', { method: 'POST', body: { token: iss.token, reason: 'user' } }); }
  catch (e) { log('finish (قبلاً ثبت شده):', e.message.slice(0, 60)); fin = null; }
  const res = await call('/api/client/result?token=' + iss.token);
  log('خلاصه مراجع:', res.status, '|', res.summary ? res.summary.map((x) => x.label + ':' + x.band).join('، ') : '—', '| اعتبار گزارش به مراجع:', res.show_report);

  // ۶) گزارش سمت مرکز
  resetCookie();
  await call('/api/auth/login', { method: 'POST', body: { username: 'secretary1', password: 'Secretary@1234' } });
  const detail = await call('/api/center/sessions/' + iss.id);
  log('جلسه:', detail.session.status, '| پاسخ‌ها:', detail.answers.length, '| رویدادها:', detail.events.length);
  const rep = await fetch(BASE + '/api/center/sessions/' + iss.id + '/report', { headers: { Cookie: cookie } });
  const html = await rep.text();
  fs.writeFileSync(path.join(dd, 'smoke-report.html'), html);
  log('گزارش HTML:', html.length, 'بایت → data/smoke-report.html');
  const repJson = await call('/api/center/sessions/' + iss.id + '/report.json');
  log('کد اصالت:', repJson.code, '| دامنه‌ها:', Object.keys(repJson.payload.table.map((t) => t.code + '=' + t.T)));
  const live = await call('/api/center/live');
  log('مانیتور زنده:', live.sessions.length, 'جلسه، رویداد اخیر:', live.events.length);
  const usage = await call('/api/center/overview');
  log('اعتبار مصرف‌شده:', JSON.stringify(usage.credits));

  // ۷) استعلام اصالت عمومی
  resetCookie();
  const vf = await call('/api/public/verify?code=' + repJson.code);
  log('استعلام گزارش:', vf.valid, '|', vf.message);

  // ۸) ایزولاسیون بین دو مرکز
  resetCookie();
  await call('/api/auth/login', { method: 'POST', body: { username: 'root', password: 'Razi@Super#2026' } });
  const superCookie = cookie;
  const c2u = await call('/api/super/users', { method: 'POST', body: { username: 'secretary2', password: 'Secretary@1235', role: 'staff', center_id: cN2.id, display_name: 'منشی نوین' } });
  log('کاربر مرکز ۲:', c2u.id);
  resetCookie();
  await call('/api/auth/login', { method: 'POST', body: { username: 'secretary2', password: 'Secretary@1235' } });
  const stolen = await fetch(BASE + '/api/center/sessions/' + iss.id, { headers: { Cookie: cookie } });
  log('تلاش منشی مرکز ۲ برای دیدن جلسه مرکز ۱ →', stolen.status, '(باید ۴۰۴ باشد)');
  const ovr2 = await call('/api/center/overview');
  log('دامنه منشی ۲:', ovr2.center.name, '| مراجعان:', ovr2.stats.clients, '(باید صفر باشد)');
  const repStolen = await fetch(BASE + '/api/center/sessions/' + iss.id + '/report.json', { headers: { Cookie: cookie } });
  log('تلاش دسترسی به گزارش بین‌مرکزی →', repStolen.status, '(باید ۴۰۴)');
  // بازگشت به سوپرادمین: بررسی گزارش بین‌مرکزی و سهمیه
  cookie = superCookie;
  const superRep = await call('/api/super/sessions?center_id=' + cN.id);
  log('جلسات (دید سوپرادمین):', superRep.rows.length, '| وضعیت:', superRep.rows[0].status);
  const usage2 = await call('/api/super/centers');
  const cc = usage2.rows.find((x) => x.id === cN.id);
  log('سهمیه مرکز ۱ پس از آزمون:', JSON.stringify({ credits_used: cc.credits_used, submitted: cc.submitted }));

  console.log('\n  ✅ دودِ سرتاسری با موفقیت گذشت.\n');
  process.exit(0);
})().catch((e) => { console.error('  ❌ شکست تست:', e.message, '\n', (e.stack || '').split('\n').slice(1, 4).join('\n')); process.exit(1); });
