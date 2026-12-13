'use strict';
/**
 * scripts/domcheck.js — اجرای بی‌سر‌مرورگرِ صفحه‌ها با jsdom (sanity رندر + خطای JS).
 * سه اپ (سوپرادمین، مرکز، مراجع) + صفحه اصلی + ویزارد نصب بارگذاری می‌شوند و
 * مسیرهای اصلی UI (تب‌ها، مودال صدور QR، پاسخ‌دادن به سوال) کلیک می‌شوند.
 * اجرا:  node scripts/domcheck.js      (نیازمند jsdom در .uitest یا node_modules)
 */
const path = require('path');
const fs = require('fs');
process.env.RAZI_ENV = 'dev';
process.env.RAZI_DRIVER = process.env.RAZI_DRIVER || 'file';
const PORT = process.env.RAZI_DOMCHECK_PORT || '3941';
process.env.RAZI_PORT = PORT;
const cfg = require('../server/config');
for (const p of [path.join(cfg.get().dataDir, 'db'), path.join(cfg.get().configFile)]) {
  try { fs.statSync(p).isDirectory() ? fs.rmSync(p, { recursive: true }) : fs.unlinkSync(p); } catch (e) {}
}
let JSDOM, VirtualConsole;
for (const c of [path.join(__dirname, '..', '.uitest', 'node_modules', 'jsdom'), 'jsdom']) {
  try { const m = require(c); JSDOM = m.JSDOM; VirtualConsole = m.VirtualConsole; break; } catch (e) {}
}
if (!JSDOM) { console.error('jsdom نصب نیست: در پوشه .uitest یا node_modules نصب کنید (npm i jsdom).'); process.exit(3); }

const BASE = 'http://127.0.0.1:' + PORT;
let pass = 0; const fails = [];
const ok = (n, c, x) => { if (c) pass++; else { fails.push(n + (x ? ' ← ' + x : '')); console.log('  ✗ ' + n + (x ? ' ← ' + x : '')); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- jar/fetch shim ----------
function makeJar() { return { raw: '' }; }
function cookieOf(jar) { return jar.raw; }
function merge(jar, setCookies) {
  for (const c of setCookies || []) {
    const kv = c.split(';')[0]; const name = kv.split('=')[0];
    jar.raw = jar.raw.split('; ').filter((x) => x && !x.startsWith(name + '=')).concat(kv).join('; ');
  }
}
async function api(jar, p, opts = {}) {
  const headers = { Accept: 'application/json' };
  if (opts.body) headers['Content-Type'] = 'application/json';
  if (jar.raw) headers.Cookie = jar.raw;
  if (jar.csrf && opts.method && opts.method !== 'GET') headers['X-CSRF-Token'] = jar.csrf;
  const r = await fetch(BASE + p, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  merge(jar, r.headers.getSetCookie ? r.headers.getSetCookie() : []);
  const m = /razi_csrf=([^;]+)/.exec(jar.raw); if (m) jar.csrf = m[1];
  const ct = r.headers.get('content-type') || '';
  const b = ct.includes('json') ? await r.json() : await r.text();
  if (!r.ok) { const e = new Error(typeof b === 'string' ? b.slice(0, 120) : (b.error || r.status)); e.status = r.status; throw e; }
  return b;
}

async function loadPage(p, jar, label) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/Could not parse CSS|not implemented/i.test(e.message)) errors.push(e.message); });
  vc.on('error', (m) => errors.push('console.error: ' + m));
  const dom = await JSDOM.fromURL(BASE + p, {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc, cookieJar: undefined,
    beforeParse(window) {
      window.fetch = (u, o) => {
        const url = String(u).startsWith('http') ? String(u) : BASE + String(u);
        const h = Object.assign({}, (o && o.headers) || {});
        if (jar.raw) h.Cookie = jar.raw;
        return fetch(url, { method: (o && o.method) || 'GET', headers: h, body: o && o.body }).then(async (r) => {
          merge(jar, r.headers.getSetCookie ? r.headers.getSetCookie() : []);
          const m = /razi_csrf=([^;]+)/.exec(jar.raw); if (m) jar.csrf = m[1];
          return r;
        }).catch((e) => { throw new Error('fetch: ' + e.message); });
      };
      window.print = () => { }; window.scrollTo = () => { };
      window.matchMedia = window.matchMedia || (() => ({ matches: false, addListener() { }, addEventListener() { } }));
      window.onerror = (m) => errors.push('window.onerror: ' + m);
      window.addEventListener('unhandledrejection', (e) => errors.push('unhandled: ' + (e.reason && e.reason.message || e.reason)));
      const RF = window.HTMLElement.prototype.requestFullscreen = () => Promise.resolve();
      void RF;
      window.document.exitFullscreen = () => Promise.resolve();
    },
  });
  dom.label = label || p;
  dom.errors = errors;
  return dom;
}
async function waitFor(dom, sel, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 4000)) {
    const e = dom.window.document.querySelector(sel);
    if (e) return e;
    await sleep(80);
  }
  return null;
}
const q = (dom, sel) => dom.window.document.querySelector(sel);
const qa = (dom, sel) => Array.prototype.slice.call(dom.window.document.querySelectorAll(sel));
const txt = (dom, sel) => ((q(dom, sel) || {}).textContent || '').trim();
function D0(dom){ return dom.window.document.body; }
function denum(v){ return String(v||'').replace(/[۰-۹]/g,(d)=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))); }
function UI0(v){ return /^[0-9]{4}$/.test(String(v)) ? String(v) : ''; }
function click(dom, el) {
  if (!el) return false;
  el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, view: dom.window }));
  return true;
}
async function hash(dom, h, sel) {
  const prev = dom.window.document.querySelector('#main').innerHTML;
  dom.window.location.hash = h;
  dom.window.dispatchEvent(new dom.window.Event('hashchange'));
  const t0 = Date.now();
  while (Date.now() - t0 < (sel ? 4500 : 900)) {
    await sleep(150);
    if (sel && dom.window.document.querySelectorAll(sel).length) break;
    if (!sel && dom.window.document.querySelector('#main').innerHTML !== prev) break;
  }
  await sleep(150);
}

(async () => {
  require('../server');
  await sleep(900);

  // ---------- نصب + حساب‌ها ----------
  const admin = makeJar();
  const inst = await api(admin, '/install/run', { method: 'POST', body: { driver: 'file', admin_user: 'root', admin_pass: 'Razi@Super#2026', admin_name: 'مدیر', app_name: 'رازی (بررسی DOM)', base_url: BASE } });
  ok('نصب برای domcheck', inst.ok);
  const staffPass = inst.details.staff && inst.details.staff.created ? inst.details.staff.password : 'Razi@Staff#2026';
  if (!(inst.details.staff && inst.details.staff.created)) {
    await api(admin, '/api/auth/login', { method: 'POST', body: { username: 'root', password: 'Razi@Super#2026' } });
    const us = await api(admin, '/api/super/users');
    const su = us.rows.find((x) => x.username === 'center1');
    if (su) await api(admin, '/api/super/users/' + su.id, { method: 'PATCH', body: { new_password: staffPass } });
  }
  const adminJar = makeJar();
  await api(adminJar, '/api/auth/login', { method: 'POST', body: { username: 'root', password: 'Razi@Super#2026' } });
  ok('ورود مدیر (کوکی session)', /razi_c=/.test(adminJar.raw));
  const staffJar = makeJar();
  await api(staffJar, '/api/auth/login', { method: 'POST', body: { username: 'center1', password: staffPass } });
  ok('ورود منشی نمونه (' + inst.details.staff.username + ')', /razi_c=/.test(staffJar.raw));

  // ---------- ۱) صفحه اصلی ----------
  console.log('\n=== صفحه اصلی (/) ===');
  const land = await loadPage('/', makeJar(), '/');
  await waitFor(land, '#h b, #h');
  await sleep(700);
  ok('هدینگ صفحه اصلی', /سامانه رازی|آزمون‌های/.test(txt(land, 'h1')), txt(land, 'h1'));
  ok('وضعیت سلامت در هدر', /درایر|آنلاین|نصب/.test(txt(land, '#h')), txt(land, '#h'));
  ok('کارت‌های اقدام (۳)', qa(land, '.cards .c').length === 3);
  ok('استعلام کد نادرست → پیام', await (async () => {
    q(land, '#rcode').value = 'NOPE123';
    click(land, q(land, '#vbtn')); await sleep(900);
    return /نامعتبر|یافت نشد|ثبت نشده/.test(txt(land, '#vout'));
  })(), txt(land, '#vout'));
  ok('بدون خطای JS در صفحه اصلی', land.errors.length === 0, land.errors.slice(0, 3).join(' | '));

  // ---------- ۲) ویزارد نصب ----------
  console.log('\n=== ویزارد نصب (/install) ===');
  const wiz = await loadPage('/install/', makeJar(), '/install');
  await waitFor(wiz, '#steps b');
  await sleep(900);
  ok('گام‌های ویزارد (۵)', qa(wiz, '#steps b').length === 5);
  ok('پیش‌نیازها رندر شد', qa(wiz, '#panel .chip').length >= 4, qa(wiz, '#panel .chip').length + ' چیپ');
  ok('وضعیت نصب‌شده اطلاع می‌دهد', /نصب شده|پیش‌نیاز/.test(q(wiz, '#panel').textContent));
  click(wiz, q(wiz, '#nx')); await sleep(400);
  ok('گام ۲: انتخاب دیتابیس', qa(wiz, '.opt').length === 2);
  click(wiz, wiz.window.document.querySelectorAll('.opt')[1]); await sleep(300);
  ok('کارت «حالت فایل» انتخاب شد', wiz.window.document.querySelectorAll('.opt')[1].classList.contains('on'));
  click(wiz, q(wiz, '#nx')); await sleep(400);
  ok('گام ۳ (حالت فایل): توضیح data/db', /تنظیمات حالت فایل/.test(txt(wiz, '#panel h2')), txt(wiz, '#panel h2'));
  click(wiz, q(wiz, '#nx')); await sleep(400);
  ok('گام ۴: فرم مدیر و آدرس سایت', !!q(wiz, '#admin_pass') && !!q(wiz, '#base_url') && !!q(wiz, '#admin_user'), txt(wiz, '#panel h2'));
  ok('بدون خطای JS در ویزارد', wiz.errors.length === 0, wiz.errors.slice(0, 3).join(' | '));

  // ---------- ۳) پنل مدیر سامانه ----------
  console.log('\n=== پنل مدیر سامانه (/super) ===');
  const sp = await loadPage('/super/', adminJar, '/super');
  await waitFor(sp, '#app:not([hidden]) .stat');
  await sleep(900);
  ok('اپ رندر شد (نه فرم ورود)', q(sp, '#app') && !q(sp, '#app').hasAttribute('hidden'));
  ok('منوی ۸ بخش + خروج', qa(sp, '#nav a').length === 9, qa(sp, '#nav a').length + ' آیتم');
  ok('کارت‌های آماری داشبورد', qa(sp, '.stat').length >= 4, qa(sp, '.stat').length + '');
  ok('مصرف بسته مراکز', /اعتبار آزمون/.test(q(sp, '#main').textContent));
  ok('عدد فارسی در آمار', /[۰-۹]/.test(txt(sp, '.stat b')));
  for (const [h, sel, name] of [['#centers', 'table.t tbody tr', 'جدول مراکز'], ['#packages', '.card', 'کارت بسته‌ها'], ['#users', 'table.t tbody tr', 'جدول کاربران'], ['#bank', 'table.t tbody tr', 'جدول آیتم‌ها'], ['#sessions', 'table.t tbody tr', 'جدول جلسات'], ['#logs', 'table.t tbody tr', 'جدول رویدادها'], ['#system', '.kv', 'بلوک عیب‌یابی']]) {
    await hash(sp, h, sel);
    const n = qa(sp, sel).length;
    ok('تب ' + name, n > 0, n + ' ردیف/بلوک');
  }
  // مودال مرکز
  await hash(sp, '#centers');
  click(sp, qa(sp, '#main [data-v]')[0]); await sleep(900);
  ok('مودال جزئیات مرکز با آمار', !!q(sp, '.mask .dlg .stat'), txt(sp, '.mask h3'));
  click(sp, q(sp, '.mask #m_x')); await sleep(200);
  // ویرایش آیتم
  await hash(sp, '#bank');
  click(sp, qa(sp, '#itbl [data-i]')[0]); await sleep(600);
  ok('مودال ویرایش آیتم', !!q(sp, '.mask #i_t'), (q(sp, '.mask h3') || {}).textContent);
  click(sp, q(sp, '.mask #i_x')); await sleep(200);
  ok('فیلتر بانک کار می‌کند', await (async () => {
    const sel = q(sp, '#fd'); sel.value = 'N'; sel.dispatchEvent(new sp.window.Event('input', { bubbles: true })); await sleep(400);
    return /آیتم/.test(txt(sp, '#fc')) && qa(sp, '#itbl tbody tr').length > 0 && qa(sp, '#itbl tbody tr').length < 267;
  })(), txt(sp, '#fc'));
  ok('بدون خطای JS در پنل مدیر', sp.errors.length === 0, sp.errors.slice(0, 4).join(' | '));

  // ---------- ۴) پنل مرکز ----------
  console.log('\n=== پنل مرکز (/center) ===');
  const cn = await loadPage('/center/', staffJar, '/center');
  await waitFor(cn, '#app:not([hidden]) .stat');
  await sleep(900);
  ok('پنل مرکز باز شد', !q(cn, '#app').hasAttribute('hidden'));
  ok('نام مرکز در سایدبار', /مرکز/.test(txt(cn, '#cname')), txt(cn, '#cname'));
  ok('اعتبار در سایدبار', /اعتبار/.test(txt(cn, '#credits')), txt(cn, '#credits'));
  ok('منوی ۶ بخش + خروج', qa(cn, '#nav a').length === 7);
  ok('کارت‌های آماری', qa(cn, '.stat').length >= 4);
    for (const [h, sel, name] of [['#clients', 'table.t tbody tr', 'جدول مراجعان'], ['#sessions', 'table.t tbody tr, .empty', 'جدول جلسات'], ['#reports', 'table.t tbody tr, .empty', 'گزارش‌ها'], ['#help', 'ol li', 'راهنما'], ['#live', '.card', 'مانیتورینگ']]) {
    await hash(cn, h, sel);
    ok('تب ' + name, qa(cn, sel).length > 0, qa(cn, sel).length + '');
  }
  // صدور QR از رابط کاربری (و خواندن PIN از مودال)
  let examToken = null, uiPin = null, uiName = ['سارا', 'کاظمی'];
  await hash(cn, '#clients', '#main [data-iss]');
  const rowsC = qa(cn, '#main [data-iss]');
  ok('دکمه صدور QR در هر مراجع', rowsC.length > 0, rowsC.length + ' دکمه');
  click(cn, rowsC[0]); await sleep(700);
  ok('مودال صدور با انتخاب فرم', !!q(cn, '.mask #i_f') && qa(cn, '.mask #i_f option').length > 0, txt(cn, '.mask h3'));
  click(cn, q(cn, '.mask #i_go')); await sleep(1600);
  ok('QR (svg) نمایش داده شد', /<svg/.test((q(cn, '.mask #qr') || {}).innerHTML || ''), (q(cn, '.mask h3') || {}).textContent);
  uiPin = UI0(denum(txt(cn, '.mask .pin')));
  const nmCell = (rowsC[0].closest('tr') || {}).querySelector ? rowsC[0].closest('tr').querySelector('b').textContent : 'سارا کاظمی';
  ok('کد ۴ رقمی نمایش داده شد', /^\d{4}$/.test(String(uiPin)), String(uiPin));
  const mu = ((q(cn, '.mask code') || {}).textContent || '');
  const tm = /\/e\/([A-Za-z0-9]{6,40})/.exec(mu);
  examToken = tm ? tm[1] : null;
  ok('لینک آزمون در مودال', !!examToken, mu.slice(0, 60));
  uiName = nmCell.trim().split(/\s+/);
  click(cn, q(cn, '.mask #cl')); await sleep(300);
  // تب‌ها پس از صدور
  for (const [h, sel, name] of [['#sessions', 'table.t tbody tr', 'جدول جلسات'], ['#live', '.card', 'مانیتورینگ'], ['#reports', 'table.t tbody tr, .empty', 'گزارش‌ها'], ['#help', 'ol li', 'راهنما']]) {
    await hash(cn, h, sel);
    ok('تب ' + name, qa(cn, sel).length > 0, qa(cn, sel).length + ' | ' + (q(cn, '#main') ? q(cn, '#main').textContent.replace(/\s+/g, ' ').slice(0, 150) : 'no main') + ' | errs:' + cn.errors.slice(0, 2).join(';'));
  }
  ok('بدون خطای JS در پنل مرکز', cn.errors.length === 0, cn.errors.slice(0, 4).join(' | '));

  // ---------- ۵) صفحه آزمون ----------
  console.log('\n=== صفحه آزمون (/e/<token>) ===');
  if (!examToken) { ok('توکن آزمون از UI به‌دست آمد', false, String(examToken)); }
  else {
    const eJar = makeJar();
    const ex = await loadPage('/e/' + examToken, eJar, '/e');
    await waitFor(ex, '.legal li');
    await sleep(900);
    ok('صفحه رضایت‌نامه (۶ بند)', qa(ex, '.legal li').length >= 4, qa(ex, '.legal li').length + ' بند');
    ok('نام مرکز و آزمون در سرصفحه', /مرکز|رازی/.test(txt(ex, '#cn')) && /عامل|شخصیت|آزمون/.test(txt(ex, '#tn')), txt(ex, '#cn') + ' | ' + txt(ex, '#tn'));
    click(ex, q(ex, '#nx')); await sleep(500);
    ok('فرم ثبت‌نام + فیلد PIN', !!q(ex, '#f') && !!q(ex, '#pin'), txt(ex, '.excard h1'));
    q(ex, '#f').value = uiName[0]; q(ex, '#l').value = uiName[1]; q(ex, '#pin').value = '0000';
    click(ex, q(ex, '#go')); await sleep(1100);
    ok('پیام رد PIN اشتباه', /اشتباه|نادرست|هم‌خوان/.test(txt(ex, '#err')), txt(ex, '#err'));
    q(ex, '#pin').value = String(uiPin);
    click(ex, q(ex, '#go')); await sleep(2600);
    ok('سوال نمایش داده شد', !!q(ex, '.qtext') && qa(ex, '.opt').length === 5, txt(ex, '.qtext').slice(0, 70));
    ok('برچسب گزینه‌ها از مقیاس سرور', /موافقم|مخالفم|نظری/.test(qa(ex, '.opt').map((o) => o.textContent).join(' ')), qa(ex, '.opt').map((o) => o.textContent).join(' / '));
    ok('نوار پیشرفت رندر شد', !!q(ex, '.prog i'));
    ok('تایمر فعال است', q(ex, '#timer') && !q(ex, '#timer').hasAttribute('hidden') && /:\d/.test(txt(ex, '#timer')), txt(ex, '#timer'));
    const footBefore = txt(ex, '#foot');
    for (let i = 0; i < 7; i++) { const bs = qa(ex, '.opt'); if (bs[i % 5]) click(ex, bs[i % 5]); await sleep(750); }
    ok('پیشرفت بعد از پاسخ‌ها بالا رفت', !(/سوال ۱\b/.test(txt(ex, '#foot'))) && /[۲-۹]/.test(txt(ex, '#foot')), footBefore + ' → ' + txt(ex, '#foot'));
    ok('کپی متن سوال مسدود است', await (async () => { const e = new ex.window.Event('copy', { bubbles: true, cancelable: true }); (q(ex, '.qtext') || D0(ex)).dispatchEvent(e); return e.defaultPrevented; })());
    ok('راست‌کلیک گزارش می‌شود', await (async () => { const e = new ex.window.Event('contextmenu', { bubbles: true, cancelable: true }); ex.window.document.dispatchEvent(e); return e.defaultPrevented; })());
    const staff2 = makeJar();
    await api(staff2, '/api/auth/login', { method: 'POST', body: { username: 'center1', password: staffPass } });
    const sl = await api(staff2, '/api/center/sessions');
    const mySession = sl.rows.find((x) => x.token === examToken);
    const det = await api(staff2, '/api/center/sessions/' + mySession.id);
    ok('پاسخ‌های UI در سرور ثبت شد', det.answers.length >= 6, det.answers.length + ' پاسخ');
    ok('رویدادهای پایش از UI ثبت شد', det.events.length >= 3, det.events.map((e) => e.type).slice(0, 6).join(','));
    ok('جلسه در حالت in_progress است', mySession.status === 'in_progress', mySession.status);
    ok('بدون خطای JS در صفحه آزمون', ex.errors.length === 0, ex.errors.slice(0, 4).join(' | '));
  }

  // ---------- ۶) بازبینی پنل مرکز پس از پاسخ‌دهی ----------
  console.log('\n=== پنل مرکز (پس از آزمون) ===');
  const staffJar2 = makeJar();
  await api(staffJar2, '/api/auth/login', { method: 'POST', body: { username: 'center1', password: staffPass } });
  const cn2 = await loadPage('/center/', staffJar2, '/center2');
  await waitFor(cn2, '#app:not([hidden]) .stat');
  await sleep(900);
  await hash(cn2, '#live', '.bar');
  ok('مانیتورینگ: جلسه در جریان با نوار پیشرفت دامنه‌ها', qa(cn2, '.bar').length >= 5, qa(cn2, '.bar').length + ' نوار');
  ok('مانیتورینگ: نام مراجع نمایش داده شد', /مرادی|کاظمی|رحیمی/.test(q(cn2, '#main').textContent), txt(cn2, '#main .card b'));
  await hash(cn2, '#sessions', '#main [data-d]');
  click(cn2, qa(cn2, '#main [data-d]')[0]); await sleep(1200);
  ok('مودال جزئیات جلسه باز شد', !!q(cn2, '.mask .tabs') && qa(cn2, '.mask .tabs button').length === 3, txt(cn2, '.mask h3'));
  click(cn2, qa(cn2, '.mask .tabs button')[1]); await sleep(500);
  const ansTbl = qa(cn2, '.mask #tx table tbody tr').length;
  ok('تب پاسخ‌ها جدول دارد', ansTbl > 0, ansTbl + ' ردیف پاسخ');
  click(cn2, qa(cn2, '.mask .tabs button')[2]); await sleep(500);
  ok('تب ردپای موتور (JSON) پر است', ((q(cn2, '.mask #tx') || {}).textContent || '').length > 40, ((q(cn2, '.mask #tx') || {}).textContent || '').slice(0, 60));
  ok('دلایل اعتبار/وضعیت در مودال هست', /اعتبار|قابل اتکا|پایش|T/.test((q(cn2, '.mask') || {}).textContent || ''), 'بدون محتوای اعتبار');
  click(cn2, q(cn2, '.mask #m_x')); await sleep(300);
  await hash(cn2, '#clients', '#main table tbody tr');
  ok('ستون «آزمون» برای مراجع شمارش می‌شود', /[۰-۹]/.test(qa(cn2, '#main table tbody tr')[0].textContent));
  ok('بدون خطای JS در پنل مرکز (دوم)', cn2.errors.length === 0, cn2.errors.slice(0, 3).join(' | '));

  console.log('\n=== نتیجه ===');
  console.log('بررسی موفق: ' + pass + (fails.length ? ' | ناموفق: ' + fails.length : ' | همه بررسی‌ها سبز ✓'));
  if (fails.length) console.log('\n' + fails.map((f) => '  ✗ ' + f).join('\n'));
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('\nخطای اجرا:', (e && e.stack) || e); process.exit(2); });
