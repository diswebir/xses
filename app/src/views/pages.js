'use strict';
/** Public marketing/status pages + every error screen. */

const config = require('../core/config');
const ids = require('../core/ids');
const L = require('./layout');

const e = ids.escapeHtml;
const debug = () => config.app.env === 'development' || config.app.env === 'staging';

/* --------------------------------- landing -------------------------------- */

function landing(ctx) {
  const body = `
<div class="lp">
  <section class="lp-hero">
    <div>
      <span class="lp-kicker">${L.icon('shield', 15)} سامانه چندمرکزی ارزیابی روان‌شناختی</span>
      <h1>آزمون بگیرید، <em>گزارش</em> بدهید، نه عدد.</h1>
      <p>اجرای تطبیقی پرسش‌های نئو، کنترل یکپارچگی پاسخ‌ها در لحظه، و یک گزارش تفسیری که مراجع واقعاً می‌فهمد — روی هاست cPanel خودتان، بدون SSH و بدون وابستگی به سرویس خارجی.</p>
      <div class="lp-cta">
        <a class="btn primary" href="/login">${L.icon('logout', 16)} ورود به پنل</a>
        ${config.isInstalled() ? '' : `<a class="btn" href="/install">راه‌اندازی اولیه</a>`}
        <a class="btn ghost" href="/verify">استعلام گزارش</a>
      </div>
    </div>
    <div class="lp-illus">${miniRadar()}</div>
  </section>
  <section class="lp-grid">
    ${[
      ['ایزولاسیون مرکز', 'هر کوئری کاربرا با شناسه مرکز محدود می‌شود؛ یک لایه محافظ در درایور پایگاه داده، نه فقط در کنترلرها.'],
      ['تطبیقی واقعی', 'هر پاسخ، موقعیت فرد روی طیف theta را به‌روز می‌کند و پرسش بعدی بر پایه اطلاعات بیشتر انتخاب می‌شود.'],
      ['ضدتقلب لایه‌ای', 'زمان پاسخ، الگوی یکدست، جفت‌های آینه‌ای، مقیاس‌های اعتبار، خروج از صفحه و اثر انگشت دستگاه — همه در گزارش.'],
      ['گزارش قابل اتکا', 'نمره T با خطای استاندارد، بازه‌ای (نه نقطه‌ای) تفسیر می‌شود و اگر داده قابل اتکا نباشد، گزارش منتشر نمی‌شود.']
    ].map((c) => `<article class="lp-card"><h3>${e(c[0])}</h3><p>${e(c[1])}</p></article>`).join('')}
  </section>
  <section class="lp-flow">
    <h2>مسیر یک ارزیابی</h2>
    <ol>
      ${['ثبت مراجع در مرکز', 'صدور کد QR + کد یکبارمصرف', 'اسکن با موبایل و احراز هویت ساده', 'رضایت‌نامه و پاسخ‌گویی', 'پایش زنده رفتار', 'تنظیم گزارش و بررسی متخصص', 'انتشار و استعلام اصالت'].map((t, i) => `<li><span>${ids.toFaDigits(i + 1)}</span>${e(t)}</li>`).join('')}
    </ol>
  </section>
  <footer class="lp-foot">
    <span>${e(config.app.name)} نسخه ${e(config.app.version || '1.0.0')}</span>
    ${config.app.support.phone ? `<span>پشتیبانی: ${e(config.app.support.phone)}</span>` : ''}
    <span>این سامانه جای تشخیص بالینی را نمی‌گیرد.</span>
  </footer>
</div>`;
  return L.page(ctx, { title: config.app.title, content: body, nav: false, chromeless: true, bodyClass: 'lp-page' });
}

function miniRadar() {
  const labels = ['ع','ب','ث','ن','ف'];
  const vals = [72, 46, 81, 38, 63];
  const cx = 90, cy = 88, R = 62;
  const pt = (i, v) => {
    const a = (-90 + (i * 360) / 5) * Math.PI / 180;
    return [cx + ((v - 20) / 70) * R * Math.cos(a), cy + ((v - 20) / 70) * R * Math.sin(a)];
  };
  return `<svg viewBox="0 0 180 176" class="lp-svg">
    ${[30, 50, 70, 90].map((v) => `<polygon points="${vals.map((_, i) => pt(i, v).map((p) => p.toFixed(1)).join(',')).join(' ')}" class="ring"/>`).join('')}
    <polygon points="${vals.map((v, i) => pt(i, v).map((p) => p.toFixed(1)).join(',')).join(' ')}" class="fill"/>
    ${vals.map((v, i) => { const p = pt(i, v); return `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3"/>`; }).join('')}
    ${labels.map((t, i) => { const p = pt(i, 104); return `<text x="${p[0].toFixed(1)}" y="${(p[1] + 4).toFixed(1)}" text-anchor="middle">${e(t)}</text>`; }).join('')}
  </svg><small>نمونه پروفایل پنج‌بعدی</small>`;
}

/* -------------------------------- status pages ---------------------------- */

function notInstalled(ctx) {
  const body = `<div class="status-card">
    <span class="big-ico">${L.icon('db', 30)}</span>
    <h1>سامانه هنوز راه‌اندازی نشده است</h1>
    <p>برای ساختن جداول، وارد کردن بانک پرسش‌ها و ساخت حساب مدیر، مراحل نصب را در چند دقیقه کامل کنید. هیچ دسترسی SSH یا npm لازم نیست.</p>
    <a class="btn primary big" href="/install">شروع راه‌اندازی</a>
    <p class="mut sm">اگر قبلاً نصب کرده‌اید و این پیام را می‌بینید، فایل <code>config/install.lock</code> را بررسی کنید.</p>
  </div>`;
  return L.page(ctx, { title: 'راه‌اندازی', content: body, nav: false, chromeless: true, bodyClass: 'status-page' });
}

function maintenance(ctx) {
  const body = `<div class="status-card">
    <span class="big-ico">${L.icon('gear', 30)}</span>
    <h1>در حال به‌روزرسانی</h1>
    <p>دسترسی عمومی موقتاً بسته است تا تغییرات ساختاری اعمال شود. آزمون‌های در جریان مراجعان ذخیره شده و پس از بازگشت، ادامه می‌یابد.</p>
    <p class="mut sm">زمان تقریبی بازگشت: ${e(ids.faTime(ids.sqlDate(new Date(Date.now() + 15 * 60000))))}</p>
    ${ctx.user ? `<a class="btn" href="/platform">پنل مدیریت</a>` : ''}
  </div>`;
  return L.page(ctx, { title: 'نگهداشت', content: body, nav: false, chromeless: true, bodyClass: 'status-page' });
}

function notFound(ctx) {
  return renderError(ctx, Object.assign({ status: 404, code: 'NOT_FOUND', messageFa: 'صفحه‌ای که درخواست کردید وجود ندارد.', id: ctx.id }, {}));
}

/**
 * The one error screen. Never leaks a stack or SQL to the browser unless the
 * app is explicitly in development mode; the request id always ties the visible
 * message to the server log line.
 */
function renderError(ctx, err) {
  const st = (err && err.status) || 500;
  const title = st === 404 ? 'صفحه پیدا نشد' : st === 403 ? 'دسترسی مجاز نیست' : st === 401 ? 'ابتدا وارد شوید' : st === 429 ? 'درخواست‌ها بیش از حد است' : st === 402 ? 'سقف اشتراک تکمیل شد' : st === 410 ? 'لینک منقضی شده' : st === 423 ? 'موقتاً قفل است' : st === 422 ? 'اطلاعات واردشده کامل نیست' : 'خطای غیرمنتظره';
  const msg = (err && err.messageFa) || 'چیزی درست پیش نرفت. اگر ادامه داشت، با پشتیبانی تماس بگیرید.';
  const isAuth = st === 401;
  const details = err && err.details && typeof err.details === 'object' && Object.keys(err.details).length
    ? `<ul class="err-fields">${Object.keys(err.details).map((k) => `<li><b>${e(k)}</b> ${e(String(err.details[k]))}</li>`).join('')}</ul>` : '';
  const dbg = debug() && err && err.cause
    ? `<details class="dbg"><summary>جزئیات فنی (فقط در حالت توسعه)</summary><pre>${e(String((err.cause && err.cause.stack) || err.stack || ''))}</pre><pre>${e(JSON.stringify({ path: ctx.path, method: ctx.method, query: ctx.query }, null, 1))}</pre></details>` : '';
  const body = `
<div class="err">
  <div class="err-code">${ids.toFaDigits(st)}</div>
  <h1>${e(title)}</h1>
  <p class="err-msg">${e(msg)}</p>
  ${details}
  ${st === 402 ? `<p class="mut">برای ارتقا بسته یا تمدید، از پنل اشتراک اقدام کنید یا با پشتیبانی سامانه تماس بگیرید.</p>` : ''}
  ${st === 410 ? `<p class="mut">برای ادامه کافی است از منشی مرکز یک کد تازه بگیرید؛ اطلاعات قبلی شما حفظ شده است.</p>` : ''}
  ${st === 423 ? `<p class="mut">چند دقیقه صبر کنید یا از راه‌انداز مرکز رمز تازه بگیرید.</p>` : ''}
  <div class="err-act">
    ${isAuth ? `<a class="btn primary" href="/login">ورود</a>` : ''}
    <a class="btn" href="${ctx.user ? '/' : '/login'}">بازگشت به پنل</a>
    <a class="btn ghost" href="/">صفحه نخست</a>
    <button class="btn ghost" onclick="history.back()">عقب</button>
  </div>
  <p class="err-id">شناسه این درخواست: <span class="mono">${e(ctx.id || '—')}</span>${err && err.code ? ' · ' + e(err.code) : ''}</p>
  ${dbg}
</div>`;
  return L.page(ctx, { title, content: body, nav: false, chromeless: !ctx.user, bodyClass: 'err-page e' + st });
}

/** A tiny JSON view used by /healthz-style pages when the browser asks for HTML */
function health(ctx, h) {
  const body = `<div class="status-card">
    <span class="big-ico ${h.db.ok ? 'good' : 'bad'}">${L.icon(h.db.ok ? 'check' : 'warn', 30)}</span>
    <h1>${h.db.ok ? 'سامانه سالم است' : 'سامانه با مشکل روبه‌روست'}</h1>
    ${L.kv([
      ['وضعیت', L.badge(h.status, h.status === 'ok' ? 'ok' : 'amber')],
      ['نصب', h.installed ? 'انجام شده' : 'در انتظار'],
      ['پایگاه داده', h.db.ok ? `اتصال برقرار · ${ids.toFaDigits(Math.round(h.db.ms))} ms` : 'در دسترس نیست'],
      ['نود', e(h.node)],
      ['حافظه', ids.toFaDigits(h.memory_mb) + ' MB'],
      ['زمان سرور', e(ids.faDateTime(h.time))]
    ])}
    ${ctx.user ? `<a class="btn" href="/platform/system">جزئیات سامانه</a>` : ''}
  </div>`;
  return L.page(ctx, { title: 'وضعیت سامانه', content: body, nav: false, chromeless: true, bodyClass: 'status-page' });
}

module.exports = { landing, notInstalled, maintenance, notFound, renderError, health };
