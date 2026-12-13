'use strict';
/** Login / identity screens for staff and platform users. */

const config = require('../core/config');
const ids = require('../core/ids');
const L = require('./layout');

const e = ids.escapeHtml;

function loginPage(ctx) {
  const err = ctx.query && ctx.query.err ? decodeURIComponent(String(ctx.query.err)) : '';
  const needMfa = ctx.query && ctx.query.mfa === '1';
  const body = `
<div class="auth">
  <div class="auth-side">
    <div class="brand-lg"><span>X</span><div><b>${e(config.app.name)}</b><small>${e(config.app.title)}</small></div></div>
    <ul class="auth-fe">
      <li>${L.icon('users', 16)} مدیریت چندمرکزی با ایزولاسیون کامل داده</li>
      <li>${L.icon('book', 16)} بانک ۲۵۰ سوالی نئو + ۴۵ سوال سنجش اعتبار</li>
      <li>${L.icon('pulse', 16)} اجرای تطبیقی با گزارش خطای هر نمره</li>
      <li>${L.icon('shield', 16)} مانیتورینگ زنده و لایه‌های ضدتقلب</li>
      <li>${L.icon('file', 16)} گزارش تحلیلی چاپی، امضاشده و قابل استعلام</li>
    </ul>
    <p class="auth-note">اجرای این سامانه صرفاً با نظر متخصص روان‌شناسی مجاز است.</p>
  </div>
  <div class="auth-main">
    <h1>${needMfa ? 'کد دومرحله‌ای' : 'ورود به پنل'}</h1>
    <p class="muted">${needMfa ? 'کد ۶ رقمی اپلیکیشن احراز هویت خود را وارد کنید.' : 'با حساب مرکز یا حساب پلتفرم وارد شوید.'}</p>
    ${err ? `<div class="alert err"><div class="alert-t">ورود ناموفق</div><div class="alert-x">${e(err)}</div></div>` : ''}
    <form method="post" action="/login" class="form" autocomplete="on">
      <input type="hidden" name="_csrf" value="${e(ctx.csrf || '')}">
      ${needMfa ? '' : `
      <div class="fld"><label for="identifier">نام کاربری یا ایمیل</label>
        <input id="identifier" name="identifier" required autofocus autocomplete="username" inputmode="text"></div>
      <div class="fld"><label for="password">رمز عبور</label>
        <input id="password" name="password" type="password" required autocomplete="current-password"></div>`}
      ${needMfa ? `
      <div class="fld"><label for="identifier">نام کاربری</label><input id="identifier" name="identifier" value="${e(ctx.query.id || '')}" required></div>
      <div class="fld"><label for="code">کد دومرحله‌ای</label><input id="code" name="code" inputmode="numeric" pattern="\\d{6}" maxlength="6" required autofocus class="otp"></div>` : ''}
      <button class="btn primary block" type="submit">${needMfa ? 'ورود' : 'ورود به سامانه'}</button>
    </form>
    <div class="auth-foot">
      <a href="/install">راه‌اندازی / نصب</a>
      <a href="/healthz">وضعیت سامانه</a>
      <span class="grow"></span>
      <small>${e(config.app.name)} v1.0</small>
    </div>
  </div>
</div>`;
  return L.page(ctx, { title: 'ورود', content: body, nav: false, chromeless: true, bodyClass: 'auth-page' });
}

/**
 * The failure page. Delegates to views/pages so there is exactly one error
 * renderer for the whole app (no stack traces in production, request id always
 * shown so a user can quote it to support).
 */
function renderError(ctx, err) {
  return require('./pages').renderError(ctx, err);
}

/** forced password change on first login / after a reset */
function mustChangePassword(ctx, reason) {
  const body = `
<div class="auth-main narrow">
  <h1>تنظیم رمز تازه</h1>
  <p class="muted">${e(reason || 'برای اولین ورود، یا پس از بازنشانی رمز، باید یک رمز تازه انتخاب کنید.')}</p>
  ${ctx.csrf === undefined ? '' : ''}
  <form method="post" action="/auth/password" class="form" autocomplete="off">
    <input type="hidden" name="_csrf" value="${e(ctx.csrf || '')}">
    <div class="fld"><label for="current">رمز فعلی</label><input type="password" id="current" name="current" required autocomplete="current-password"></div>
    <div class="fld"><label for="next">رمز جدید</label><input type="password" id="next" name="next" required autocomplete="new-password" data-pwcheck>
      <small class="hint">حداقل ۱۰ نویسه، با حرف بزرگ و کوچک، عدد و یک نشانه.</small>
      <span class="pw-meter" data-pwmeter><i></i></span></div>
    <div class="fld"><label for="next2">تکرار رمز جدید</label><input type="password" id="next2" name="next2" required autocomplete="new-password"></div>
    <button class="btn primary block" type="submit">ذخیره و ورود</button>
  </form>
</div>`;
  return L.page(ctx, { title: 'تغییر رمز', content: `<div class="auth">${body}</div>`, nav: false, chromeless: true, bodyClass: 'auth-page' });
}

/** account page: change password + MFA enrolment */
function account(ctx, d) {
  const u = d.user || {};
  const info = L.kv([
    ['نام', e(u.name || '')],
    ['نام کاربری', '<span class="mono">@' + e(u.username || '') + '</span>'],
    ['ایمیل', e(u.email || '—')],
    ['نقش', e(u.role || '')],
    ['آخرین ورود', u.last_login_at ? e(ids.faDateTime(String(u.last_login_at))) : '—'],
    ['احراز دومرحله‌ای', u.mfa_secret ? L.badge('فعال', 'ok') : L.badge('غیرفعال', 'gray')]
  ]);
  const pwForm = L.form('/auth/password', [
    { name: 'current', label: 'رمز فعلی', type: 'password', required: true },
    { name: 'next', label: 'رمز جدید', type: 'password', required: true, hint: 'حداقل ۱۰ نویسه مخلوط؛ با تغییر رمز، همه دستگاه‌ها خارج می‌شوند.' },
    { name: 'next2', label: 'تکرار رمز جدید', type: 'password', required: true }
  ], { csrf: ctx.csrf, submit: '<button class="btn primary" type="submit">تغییر رمز</button>' });
  let mfaCard = '';
  if (d.mfa) {
    const rows = [
      { name: 'secret', type: 'hidden', value: d.mfa.secret },
      { name: 'code', label: 'کد ۶ رقمی', required: true, attrs: 'inputmode="numeric" maxlength="6" pattern="[0-9]{6}"' },
      { name: 'disable', label: 'خاموش کردن (به جای وارد کردن کد)', type: 'checkbox' }
    ];
    const form = L.form('/auth/mfa', rows, { csrf: ctx.csrf, submit: '<button class="btn primary" type="submit">فعال کردن</button>' });
    const inner = '<p class="mut">برای فعال‌سازی، این کلید را در اپلیکیشن احراز هویت وارد کنید و کد تولیدشده را بفرستید.</p>' +
      '<p class="mono secret">' + e(d.mfa.secret) + '</p>' + form;
    mfaCard = L.card('احراز دومرحله‌ای', inner);
  }
  const body = '<div class="acct">' + L.card('حساب کاربری', info) + L.card('تغییر رمز عبور', pwForm) + mfaCard + '</div>';
  return L.page(ctx, { heading: 'حساب من', content: body, back: '/center', breadcrumbs: [(ctx.center && ctx.center.name) || 'پلتفرم', 'حساب من'] });
}

module.exports = { loginPage, renderError, mustChangePassword, account };
