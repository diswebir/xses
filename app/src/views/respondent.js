'use strict';
/**
 * Respondent-facing screens. Everything here is deliberately plain: no sidebar,
 * no admin furniture, one decision per screen, large touch targets, and the
 * same visual language on a 360px phone and a 1440px desktop.
 */

const L = require('./layout');
const ids = require('../core/ids');
const meta = require('../domain/neo-meta');

const e = ids.escapeHtml;
const STEPS = ['احراز هویت', 'اطلاعات شما', 'رضایت‌نامه', 'آمادگی', 'پاسخ‌ها', 'پایان'];

function centerOf(a) {
  return { name: a.center_name, city: a.city, slug: a.center_slug };
}

/* ---------------------------------- welcome -------------------------------- */

function welcome(ctx, d) {
  const a = d.a;
  const token = e(ctx.params.token);
  const body = `
<div class="fcard">
  <div class="fcard-h">
    <span class="ok-ico">${L.icon('check', 20)}</span>
    <div>
      <h2>کد شما معتبر است</h2>
      <p class="mut">مرکز ${e(a.center_name)} شما را به یک پرسش‌نامه دعوت کرده است.</p>
    </div>
  </div>
  <div class="kv-list">
    <div><span>پرسش‌نامه</span><b>${e(a.test_name)}</b></div>
    <div><span>زمان لازم</span><b>حدود ${ids.toFaDigits(a.est_minutes || 30)} دقیقه</b></div>
    <div><span>تاریخ سررسید</span><b>${e(ids.faDate(String(a.expires_at).slice(0, 10)))}</b></div>
  </div>
  <form method="post" action="/p/${token}/verify" class="fform" autocomplete="off">
    <input type="hidden" name="_csrf" value="${e(ctx.csrf || '')}">
    <fieldset class="fs">
      <legend>۱. کد یکبارمصرف</legend>
      <p class="mut sm">کد ۶ رقمی را از منشی مرکز بگیرید. این کد فقط یک‌بار کار می‌کند.</p>
      <label class="fld">
        <span>کد ۶ رقمی</span>
        <input name="otp" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required
               autocomplete="one-time-code" placeholder="۱۲۳۴۵۶" class="otp">
        <small class="hint">اعداد فارسی هم قبول است.</small>
      </label>
      <label class="fld">
        <span>۴ رقم آخر کد ملی <em class="opt">در صورت درخواست مرکز</em></span>
        <input name="last4" inputmode="numeric" maxlength="4" placeholder="۱۲۳۴" class="otp sm">
        <small class="hint">این کار برای آن است که شخص دیگری به جای شما پاسخ ندهد.</small>
      </label>
    </fieldset>
    <label class="agree">
      <input type="checkbox" name="accept" value="1" checked>
      <span>می‌دانم که پاسخ‌ها باید از طرف خودم و بدون کمک دیگران باشد.</span>
    </label>
    <button class="btn primary big" type="submit">${L.icon('pulse', 17)} ورود به پرسش‌نامه</button>
  </form>
  <p class="foot-note">اگر کد را گم کرده‌اید، کافی است از منشی ${e(a.center_name)} کد جدید بخواهید. اطلاعات شما محفوظ می‌ماند.</p>
</div>
<div class="fprivacy">${L.icon('shield', 18)}
  <span>پاسخ‌های شما رمزنگاری‌شده و فقط در همین مرکز نگهداری می‌شود. نشانی این صفحه هیچ نامی از شما ندارد.</span>
</div>`;
  return L.faShell(ctx, { title: 'ورود به پرسش‌نامه', step: STEPS[0], steps: STEPS, center: centerOf(a), content: body, right: backToCenter(a) });
}

function backToCenter(a) {
  return a.center_slug ? `<a class="chip-soft" href="/c/${e(a.center_slug)}">صفحه مرکز</a>` : '';
}

/* ---------------------------------- resume --------------------------------- */

function resume(ctx, d) {
  const a = d.a;
  const rs = d.rs;
  const token = e(ctx.params.token);
  const body = `
<div class="fcard">
  <h2>ادامه‌ای که نیمه‌کاره ماند</h2>
  <p class="mut">${e(rs.name || 'شما')} عزیز، پرسش‌نامه را شروع کرده‌اید و ${rs.session_id ? 'پیشرفت شما ذخیره شده است' : 'هنوز سوالی پاسخ نداده‌اید'}.
     می‌توانید از همان‌جا ادامه دهید؛ پاسخ‌های قبلی تکرار نمی‌شوند.</p>
  <div class="btnrow">
    <a class="btn primary big" href="/p/test">${L.icon('play', 17)} ادامه از همان‌جا</a>
    <form method="post" action="/p/${token}/verify" class="inlinef">
      <input type="hidden" name="_csrf" value="${e(ctx.csrf || '')}">
      <input name="otp" inputmode="numeric" placeholder="کد جدید (در صورت نیاز)" maxlength="6">
      <button class="btn" type="submit">ورود با کد</button>
    </form>
  </div>
</div>`;
  return L.faShell(ctx, { title: 'ادامه', step: STEPS[4], steps: STEPS, center: centerOf(a), content: body });
}

function alreadyDone(ctx, d) {
  const a = d.a;
  const body = `
<div class="fcard">
  <span class="ok-ico big">${L.icon('check', 26)}</span>
  <h2>این پرسش‌نامه تکمیل شده است</h2>
  <p class="mut">پاسخ‌های شما در ${e(ids.faDateTime(String(d.existing.completed_at)))} ثبت و گزارش آن تنظیم شده است.
     برای جلوگیری از تکرار، یک درخواست فقط یک بار قابل پاسخ‌گویی است.</p>
  <div class="btnrow">
    <a class="btn primary" href="/p/hall">مشاهده گزارش من</a>
    <a class="btn" href="${backHref(a)}">بازگشت</a>
  </div>
</div>`;
  return L.faShell(ctx, { title: 'تکمیل شده', center: centerOf(a), content: body });
}

function backHref(a) {
  return a.center_slug ? '/c/' + a.center_slug : '/';
}

/* --------------------------------- register -------------------------------- */

function register(ctx, d) {
  const a = d.a;
  const cl = d.cl;
  const sel = (name, list, cur) => `<select name="${name}"><option value="">انتخاب کنید</option>${list.map((v) => `<option value="${e(v)}" ${String(cur) === v ? 'selected' : ''}>${e(v)}</option>`).join('')}</select>`;
  const GENDER = { male: 'مرد', female: 'زن', unknown: 'ترجیح نمی‌دهم' };
  const edu = ['بی‌سواد', 'ابتدایی', 'راهنمایی', 'دبیرستان', 'دیپلم', 'فوق‌دیپلم', 'کارشناسی', 'ارشد', 'دکتری'];
  const mar = ['مجرد', 'متأهل', 'در جریان طلاق', 'طلق', 'بیوه'];
  const body = `
<div class="fcard">
  <h2>چند نکته که برای تفسیر نتیجه لازم است</h2>
  <p class="mut">این اطلاعات فقط برای مقایسه با هنجار هم‌سالان شما استفاده می‌شود. اگر در پرونده مرکز قبلاً ثبت شده، نیازی به تغییر نیست.</p>
  <form method="post" action="/p/step/register" class="fform" autocomplete="on">
    <input type="hidden" name="_csrf" value="${e(ctx.csrf || '')}">
    <div class="g2">
      <label class="fld"><span>نام</span><input name="first_name" required minlength="2" maxlength="80" value="${e(cl.first_name)}"></label>
      <label class="fld"><span>نام خانوادگی</span><input name="last_name" required minlength="2" maxlength="120" value="${e(cl.last_name)}"></label>
      <label class="fld"><span>جنسیت</span>
        <select name="gender" required>${[['male','مرد'],['female','زن'],['unknown','ترجیح نمی‌دهم']].map(([v,t])=>`<option value="${v}" ${cl.gender===v?'selected':''}>${t}</option>`).join('')}</select>
        <small class="hint">برای مقایسه با هنجار هم‌جنس شما لازم است.</small>
      </label>
    </div>
    <div class="g3">
      <label class="fld"><span>سن</span><input name="age" type="number" min="10" max="100" required value="${cl.age ? ids.toFaDigits(cl.age) : ''}"></label>
      <label class="fld"><span>تحصیلات</span>${sel('education', edu, cl.education)}</label>
      <label class="fld"><span>وضعیت تأهل</span>${sel('marital', mar, cl.marital)}</label>
    </div>
    <div class="g3">
      <label class="fld"><span>شغل</span><input name="occupation" maxlength="120" value="${e(cl.occupation || '')}"></label>
      <label class="fld"><span>شهر</span><input name="city" maxlength="80" value="${e(cl.city || '')}"></label>
      <label class="fld"><span>موبایل</span><input name="phone" inputmode="tel" maxlength="11" placeholder="۰۹xxxxxxxxx"></label>
    </div>
    <label class="agree"><input type="checkbox" name="contact_ok" value="1" ${cl.contact_ok ? 'checked' : ''}>
      <span>مرکز می‌تواند برای یادآوری یا تفسیر نتیجه با پیامک یا تماس با من در ارتباط باشد.</span></label>
    <div class="btnrow end">
      <button class="btn primary big" type="submit">ادامه ${L.icon('arrow', 17)}</button>
    </div>
  </form>
</div>`;
  return L.faShell(ctx, { title: 'اطلاعات شما', step: STEPS[1], steps: STEPS, center: centerOf(a), content: body });
}

/* ---------------------------------- consent -------------------------------- */

function consent(ctx, d) {
  const items = d.items || [];
  const version = d.version || '1.0';
  const body = `
<div class="fcard">
  <h2>رضایت‌نامه شرکت در ارزیابی</h2>
  <div class="consent-box" data-consent-scroll tabindex="0">
    <ol class="consent-list">
      ${items.map((t) => `<li>${e(t)}</li>`).join('')}
    </ol>
    ${d.custom ? `<div class="consent-custom">${ids.nl2br(e(d.custom))}</div>` : ''}
    <p class="mut sm">نسخه متن رضایت: ${e(version)} — آخرین به‌روزرسانی: ${e(ids.faDateShort(ids.now()))}</p>
  </div>
  <form method="post" action="/p/step/consent" class="fform" data-consent>
    <input type="hidden" name="_csrf" value="${e(ctx.csrf || '')}">
    <input type="hidden" name="scrolled" value="0">
    <label class="agree"><input type="checkbox" name="agree" value="1" required>
      <span>متن بالا را خواندم و با شرکت در این ارزیابی موافقم.</span></label>
    <label class="agree"><input type="checkbox" name="adult" value="1" required>
      <span>۱۸ سال تمام دارم و در شرایطی هستم که می‌توانم با تمرکز پاسخ دهم.</span></label>
    <label class="agree"><input type="checkbox" name="own_answers" value="1" required>
      <span>پاسخ‌ها را خودم و بدون کمک دیگران می‌دهم؛ می‌دانم اگر اینطور نباشد نتیجه قابل استفاده نیست.</span></label>
    <label class="fld"><span>نام و نام خانوادگی (امضای دیجیتال)</span>
      <input name="signature" required minlength="3" maxlength="120" placeholder="مثلاً: سهیل مرادیان" autocomplete="name">
      <small class="hint">با نوشتن نام، ثبت می‌کنید که متن را خوانده‌اید. زمان و نشانی اینترنتی شما هم در پرونده ثبت می‌شود.</small>
    </label>
    <div class="btnrow end">
      <button class="btn primary big" type="submit">می‌پذیرم و ادامه می‌دهم</button>
    </div>
  </form>
</div>`;
  return L.faShell(ctx, { title: 'رضایت‌نامه', step: STEPS[2], steps: STEPS, center: centerOf(d.c), content: body });
}

/* --------------------------------- briefing -------------------------------- */

function briefing(ctx, d) {
  const t = d.t;
  const rules = [
    ['یک جمله، یک پاسخ', 'به آخرین حالتی که در دو هفته اخیر تجربه کرده‌اید فکر کنید، نه به اینکه «ایدئال» باشد.'],
    ['زمان‌بندی نداشته باشید', 'سوالی وقت گیر ندارد؛ اما پاسخ‌های خیلی سریع (زیر نیم ثانیه) قابل پذیرش نیست.'],
    ['هیچ پاسخ درست یا غلطی نیست', 'اگر چیزی را تجربه نکرده‌اید، همان را انتخاب کنید؛ حدس نزنید.'],
    ['ادامه‌اش کنید', 'اگر قطع شد، همان‌جا ادامه می‌دهید. تکرار آزمون تا چند هفته نتیجه را مخدوش می‌کند.']
  ];
  const body = `
<div class="fcard">
  <h2>پیش از شروع: ${e(t.name)}</h2>
  ${t.subtitle ? `<p class="mut">${e(t.subtitle)}</p>` : ''}
  <div class="brief-stats">
    <div><b>${ids.toFaDigits(t.est_minutes || 25)}</b><span>دقیقه</span></div>
    <div><b>${ids.toFaDigits(35)}</b><span>ویژگی اندازه‌گیری‌شده</span></div>
    <div><b>۲۰ تا ۵۰</b><span>پرسش مورد نیاز شما</span></div>
  </div>
  <ol class="rules">
    ${rules.map((r) => `<li><b>${e(r[0])}</b><span>${e(r[1])}</span></li>`).join('')}
  </ol>
  <div class="callout">${L.icon('warn', 18)}
    <div><b>این صفحه برای ثبت پاسخ باز می‌ماند.</b> اگر بین‌المللی کنید، کپی کنید یا صفحه دیگری باز کنید،
    سیستم آن را ثبت می‌کند و ممکن است نتیجه غیرقابل‌استخراج اعلام شود. هدف آزار شما نیست؛ اعتبار گزارش شماست.</div>
  </div>
  ${t.instructions ? `<details class="howto"><summary>راهنمای کامل انتخاب گزینه</summary><div>${ids.nl2br(e(t.instructions))}</div></details>` : ''}
  <form method="post" action="/p/step/start" class="fform" id="start-form">
    <input type="hidden" name="_csrf" value="${e(ctx.csrf || '')}">
    <input type="hidden" name="screen" id="screen-meta" value="">
    <input type="hidden" name="tz_offset" id="tz-meta" value="">
    <button class="btn primary big wide" type="submit">${L.icon('play', 18)} شروع — ${d.a.mode === 'fixed_full' ? 'نسخه کامل' : 'نسخه تطبیقی'}</button>
    <p class="mut sm center">با زدن این دکمه، زمان‌سنج آزمون شروع می‌شود.</p>
  </form>
</div>
<script>
(function(){
  try{
    document.getElementById('screen-meta').value = JSON.stringify({w:screen.width,h:screen.height,dpr:window.devicePixelRatio||1});
    document.getElementById('tz-meta').value = String(new Date().getTimezoneOffset());
  }catch(e){}
})();
</script>`;
  return L.faShell(ctx, { title: 'آمادگی', step: STEPS[3], steps: STEPS, center: centerOf(d.a), content: body });
}

/* ----------------------------------- hall ---------------------------------- */

function hall(ctx, d) {
  const s = d.s;
  const rep = d.rep;
  const statusMap = { started: 'در حال پاسخ', completed: 'پاسخ‌ها ثبت شد', terminated: 'متوقف شد', abandoned: 'نیمه‌کاره رها شد' };
  const body = `
<div class="fcard">
  <h2>وضعیت شما</h2>
  <div class="kv-list">
    <div><span>پرسش‌نامه</span><b>${e(d.a.test_name || d.a.test_code)}</b></div>
    <div><span>جلسه</span><b>${e(s ? s.code : '—')}</b></div>
    <div><span>وضعیت</span><b>${e(statusMap[s ? s.status : ''] || '—')}</b></div>
    ${s ? `<div><span>تعداد پاسخ</span><b>${ids.toFaDigits(s.items_asked || 0)}</b></div>` : ''}
  </div>
  ${rep ? `<div class="btnrow">
      ${rep.status === 'published' ? `<a class="btn primary big" href="/p/report/${e(rep.code)}">${L.icon('file', 17)} مشاهده گزارش</a>` :
      `<p class="mut">گزارش شما در مرحله بررسی تخصصی است. پس از تأیید متخصص مرکز، همین‌جا قابل مشاهده می‌شود.</p>`}
  </div>` : `<p class="mut">هنوز گزارشی تنظیم نشده است.</p>`}
  ${s && s.status === 'started' ? `<a class="btn primary big" href="/p/test">ادامه آزمون</a>` : ''}
</div>`;
  return L.faShell(ctx, { title: 'پیشخوان من', center: { name: 'پیشخوان مراجع' }, content: body });
}

function donePage(ctx, d) {
  const r = d.report || {};
  const body = `
<div class="fcard center-card">
  <span class="ok-ico big">${L.icon('check', 28)}</span>
  <h2>پاسخ‌های شما ثبت شد</h2>
  <p class="mut">${e(d.message || 'از اینکه وقت گذاشتید سپاسگزاریم. گزارش شما تنظیم می‌شود.')}</p>
  <div class="next-steps">
    <div><b>۱</b><span>بررسی نهایی توسط متخصص مرکز</span></div>
    <div><b>۲</b><span>دریافت گزارش در پیشخوان شخصی یا پیامک</span></div>
    <div><b>۳</b><span>جلسه تفسیر (در صورت نیاز)</span></div>
  </div>
  ${r.status === 'published' ? `<a class="btn primary big" href="/p/report/${e(r.code)}">همین حالا گزارش را ببینید</a>` :
    `<p class="mut sm">وضعیت فعلی: ${r.status === 'needs_review' ? 'در انتظار بررسی متخصص' : 'در صف تنظیم'}</p>`}
  <a class="btn" href="/p/hall">پیشخوان من</a>
</div>`;
  return L.faShell(ctx, { title: 'پایان', step: STEPS[5], steps: STEPS, center: d.center, content: body });
}

function invalidLink(ctx, d) {
  const body = `
<div class="fcard danger-card">
  <span class="bad-ico big">${L.icon('warn', 26)}</span>
  <h2>این کد قابل استفاده نیست</h2>
  <p class="mut">${e((d && d.message) || 'کد QR منقضی شده، لغو شده یا متعلق به این سامانه نیست.')}</p>
  <p>از منشی مرکز بخواهید یک کد تازه صادر کند — اطلاعات قبلی شما از بین نمی‌رود.</p>
</div>`;
  return L.faShell(ctx, { title: 'کد نامعتبر', center: null, content: body });
}

/* ------------------------------ the test page ------------------------------ */

/**
 * The hardened respondent runtime. All policy lives on the server; this page
 * only enforces the physical conditions (fullscreen, no copy, one item at a
 * time, minimum render time) and reports deviations as events.
 */
function testPage(ctx, d) {
  const a = d.a, t = d.t, ac = d.anticheat || {}, s = d.s || {};
  const cfg = {
    api: '/p/api',
    fullscreen: ac.fullscreenRequired !== false,
    blockCopy: ac.blockCopyPaste !== false,
    minRenderMs: ac.minRenderMs || 900,
    maxTabOut: ac.maxTabOutSeconds || 20,
    maxFsExit: ac.maxFullscreenExits || 3,
    sessionCode: s.code,
    mode: s.mode,
    testName: t.name,
    est: t.est_minutes || 30,
    scale: meta.SCALE
  };
  const body = `
<div class="test-shell" id="test-shell" data-fs="0">
  <div class="test-bar">
    <div class="tb-left"><span class="tb-name">${e(t.name)}</span><span class="tb-sep"></span><span class="mut" data-elapsed>۰۰:۰۰</span></div>
    <div class="tb-mid"><div class="tb-prog"><i data-progress style="width:0%"></i></div><span class="tb-count"><b data-n>—</b> / <span data-total>≈${ids.toFaDigits(cfg.est * 1.4)}</span></span></div>
    <div class="tb-right">
      <span class="save-state" data-save>در انتظار پاسخ</span>
      <button class="icon-btn" data-help title="راهنما">${L.icon('book', 17)}</button>
    </div>
  </div>

  <div class="test-gate" data-gate>
    <div class="gate-card">
      <h2>${e(t.name)}</h2>
      <p class="mut">${e(t.subtitle || 'پنج عامل شخصیت و ۳۰ زیرمقیاس')}</p>
      <ul class="gate-rules">
        <li>هر صفحه فقط یک پرسش نشان می‌دهد.</li>
        <li>پاسخ داده‌شده قابل تغییر نیست؛ با دقت انتخاب کنید.</li>
        <li>از این صفحه خارج نشوید و تب دیگری باز نکنید.</li>
      </ul>
      <button class="btn primary big wide" data-start>${L.icon('play', 18)} شروع کنید</button>
      <p class="mut sm">با زدن «شروع»، صفحه تمام‌صفحه می‌شود. برای خروج از حالت تمام‌صفحه باید ادامه دهید یا جلسه را پایان دهید.</p>
    </div>
  </div>

  <div class="test-stage" data-stage hidden>
    <div class="q-wrap">
      <div class="q-kind" data-kind></div>
      <div class="q-text" data-q aria-live="polite">در حال دریافت نخستین پرسش…</div>
      <div class="q-opts" data-opts></div>
      <div class="q-foot">
        <span class="mut sm" data-timer></span>
        <span class="grow"></span>
        <button class="btn ghost sm" data-finish title="پایان و ارسال">پایان زودتر از موعد</button>
      </div>
    </div>
  </div>

  <div class="test-block" data-block hidden>
    <div class="block-card">
      <span class="bad-ico big">${L.icon('warn', 26)}</span>
      <h2 data-block-title>به صفحه آزمون بازگردید</h2>
      <p class="mut" data-block-text">برای حفظ اعتبار پاسخ‌ها، آزمون تا بازگشت شما متوقف می‌شود. زمان توقف ثبت می‌گردد.</p>
      <button class="btn primary big" data-resume>ادامه آزمون</button>
    </div>
  </div>

  <div class="test-help" data-help-modal hidden>
    <div class="help-card">
      <h3>راهنمای گزینه‌ها</h3>
      <ul>${meta.SCALE.map((x) => `<li><b>${e(x.label)}</b><span>${e(x.hint)}</span></li>`).join('')}</ul>
      <p class="mut sm">اگر جمله‌ای را متوجه نمی‌شوید، گزینه‌ای که به «همان چیزی که معمولاً حس می‌کنید» نزدیک‌تر است را انتخاب کنید. حدس نزنید و به گذشته دور نگاه نکنید.</p>
      <button class="btn" data-help-close>بستن</button>
    </div>
  </div>
</div>
<script>${'window.__XCFG=' + ids.jsonForHtml(cfg)}</script>
<script src="/assets/js/respondent.js?v=1.0.0" defer></script>`;
  return L.faShell(ctx, {
    title: t.name,
    center: { name: (ctx.center && ctx.center.name) || a.center_name || '', city: a.city },
    content: body,
    bodyClass: 'testing immersive',
    steps: null,
    head: '<meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no">'
  });
}

module.exports = {
  welcome, resume, alreadyDone, register, consent, briefing, hall, donePage, invalidLink, testPage, STEPS, meta
};
