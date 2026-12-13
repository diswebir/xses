'use strict';
/**
 * Public centre pages — the only tenant-scoped URLs a stranger can reach.
 * Nothing here exposes client data: the centre page shows its own marketing
 * fields, the assistant answers questions about the *instrument*, and the
 * request form creates a lead that staff must approve (never a QR code).
 */

const db = require('../core/db');
const config = require('../core/config');
const cr = require('../core/crypto');
const ids = require('../core/ids');
const e = ids.escapeHtml;
const { E } = require('../core/errors');
const validate = require('../core/validate');
const sec = require('../http/security');
const L = require('../views/layout');
const tenancy = require('../services/tenancy');
const views = require('../views/reportView');

/* ------------------------------- centre page ------------------------------ */

async function publicPage(ctx) {
  const c = await tenancy.loadCenterBySlug(ctx.params.slug);
  if (!c || c.status === 'closed') throw E.notFound('این صفحه در دسترس نیست.');
  const st = ids.parseJsonSafe(c.settings, {}) || {};
  const br = ids.parseJsonSafe(c.branding, {}) || {};
  const tests = await db.all(
    `SELECT DISTINCT t.code, t.name, t.subtitle, t.est_minutes, t.mode, t.item_count, t.public_blurb
     FROM plan_tests pt JOIN tests t ON t.id = pt.test_id JOIN subscriptions s ON s.plan_id = pt.plan_id
     WHERE s.center_id = ? AND s.status IN ('active','trial','grace') AND pt.enabled = 1 AND t.status = 'active'
     ORDER BY t.sort, t.name LIMIT 12`, [c.id]);
  const stats = await db.one(
    `SELECT COUNT(DISTINCT s.client_id) AS clients, COUNT(*) AS sessions FROM assessment_sessions s WHERE s.center_id = ? AND s.status = 'completed'`, [c.id]);
  const content = `
<div class="pub-hero" ${br.primary ? `style="--brand:${e(br.primary)}"` : ''}>
  <div>
    <h1>${e(c.name)}</h1>
    <p class="lead">${e(br.tagline || st.tagline || 'ارزیابی شخصیت با ابزار استاندارد، همراه با گزارش تفسیری و جلسه گفت‌وگو.')}</p>
    <div class="pub-cta">
      <a class="btn primary" href="#request">درخواست نوبت ارزیابی</a>
      <a class="btn" href="/c/${e(c.slug)}/assistant">پرسش‌های پرتکرار</a>
      <a class="btn ghost" href="/verify">بررسی اصالت گزارش</a>
    </div>
    ${st.welcome_text ? `<p class="mut sm">${e(st.welcome_text)}</p>` : ''}
  </div>
  ${br.logo ? `<img class="pub-logo" src="${e(br.logo)}" alt="${e(c.name)}">` : `<div class="pub-badge">۳۵ ویژگی<br><small>در ۵ بُعد شخصیت</small></div>`}
</div>
<div class="pub-grid">
  <section>
    <h2>چه ابزاری، چه خروجی‌ای</h2>
    ${tests.length ? tests.map((t) => `
      <article class="pub-test">
        <h3>${e(t.name)} <small>${e(t.code)}</small></h3>
        <p>${e(t.public_blurb || t.subtitle || '')}</p>
        <ul class="pub-meta">
          <li>${ids.toFaDigits(t.est_minutes || 30)} دقیقه</li>
          <li>${ids.toFaDigits(t.item_count || 0)} پرسش در بانک</li>
          <li>${t.mode === 'adaptive' ? 'اجرای تطبیقی: بین ۳۰ تا ۵۰ پرسش برای هر نفر' : 'اجرای ثابت'}</li>
        </ul>
      </article>`).join('') : '<p class="mut">این مرکز هنوز آزمونی فعال نکرده است.</p>'}
    <h2>چطور پیش می‌رود</h2>
    <ol class="pub-steps">
      <li><b>درخواست</b><span>فرم پایین را پر کنید؛ منشی مرکز با شما تماس می‌گیرد.</span></li>
      <li><b>کد QR</b><span>یک کد یکبارمصرف + کد ۶ رقمی می‌گیرید. با موبایل اسکن کنید.</span></li>
      <li><b>پاسخ</b><span>حدود ۳۰ دقیقه، بدون نیاز به نصب چیزی. در میانه کار می‌توانید ادامه دهید.</span></li>
      <li><b>گزارش</b><span>گزارش تحلیلی پس از بررسی متخصص، در پیشخوان شخصی شما منتشر می‌شود.</span></li>
    </ol>
  </section>
  <aside class="pub-side">
    ${stats && Number(stats.sessions) > 5 ? `<div class="pub-stat"><b>${ids.toFaDigits(stats.sessions)}</b><span>ارزیابی تکمیل‌شده در این مرکز</span></div>` : ''}
    <div id="request" class="pub-form">
      <h3>درخواست نوبت</h3>
      <p class="mut sm">با ثبت این فرم، فقط یک «درخواست» برای مرکز می‌فرستید. هیچ هزینه‌ای پرداخت نمی‌شود و کد آزمون را منشی center صادر می‌کند.</p>
      ${L.form('/c/' + c.slug + '/request', [
        { name: 'name', label: 'نام و نام خانوادگی', required: true, attrs: 'autocomplete="name"' },
        { name: 'phone', label: 'موبایل', type: 'tel', required: true, attrs: 'inputmode="tel" autocomplete="tel"' },
        { name: 'purpose', label: 'هدف ارزیابی', type: 'select', value: 'clinical', options: [{ v: 'clinical', t: 'شناخت شخصیت / مشاوره' }, { v: 'career', t: 'انتخاب شغل یا مسیر شغلی' }, { v: 'couple', t: 'زوج‌درمانی یا روابط' }, { v: 'org', t: 'ارزیابی سازمانی' }, { v: 'self', t: 'فقط کنجکاوی' }] },
        { name: 'note', label: 'توضیح کوتاه', type: 'textarea', rows: 3, hint: 'اختیاری — هر چیزی که فکر می‌کنید کمک می‌کند.' },
        { name: 'agree', label: 'با تماس مرکز برای هماهنگی موافقم', type: 'checkbox', value: '1' }
      ], { csrf: ctx.csrf, submit: '<button class="btn primary block" type="submit">ارسال درخواست</button>' })}
    </div>
    <div class="pub-contact">
      <h4>تماس</h4>
      ${c.phone ? `<p>${L.icon('card', 15)} <span class="mono">${e(c.phone)}</span></p>` : ''}
      ${c.address ? `<p>${L.icon('platform', 15)} ${e(c.address)}</p>` : ''}
      ${c.email ? `<p>${L.icon('file', 15)} <span class="mono">${e(c.email)}</span></p>` : ''}
      <p class="mut sm">ساعات کاری: ${e(br.hours || 'شنبه تا چهارشنبه، ۹ تا ۱۸')}</p>
    </div>
  </aside>
</div>
<footer class="pub-foot">${L.icon('shield', 16)} پاسخ‌ها و گزارش شما در این سامانه رمزنگاری‌شده می‌ماند و به مرکز دیگری منتقل نمی‌شود. برای حذف داده‌ها با مرکز تماس بگیرید.</footer>`;
  return publicShell(ctx, { title: c.name, content, center: c });
}

/* --------------------------------- lead ----------------------------------- */

async function createRequest(ctx) {
  const c = await tenancy.loadCenterBySlug(ctx.params.slug);
  if (!c || c.status === 'closed') throw E.notFound('این صفحه در دسترس نیست.');
  await sec.limit(ctx, 'lead', 4, 20);
  const b = validate(ctx.body, {
    name: { type: 'string', label: 'نام', required: true, min: 3, max: 120 },
    phone: { type: 'mobile', label: 'موبایل', required: true },
    purpose: { type: 'enum', values: ['clinical', 'career', 'couple', 'org', 'self'], default: 'clinical' },
    note: { type: 'text', max: 800, default: '' },
    agree: { type: 'bool', required: true }
  });
  const hash = cr.blindIndex(b.phone, config.security.appKey);
  const dup = await db.tenant.one(c.id, 'SELECT id FROM registrations WHERE center_id = ? AND phone_hash = ? AND created_at > DATE_SUB(NOW(), INTERVAL 30 DAY)', [c.id, hash]);
  if (dup) throw E.conflict('درخواست شما در روزهای اخیر ثبت شده است. اگر پاسخ نگرفته‌اید با مرکز تماس بگیرید.');
  const parts = b.name.trim().split(/\s+/);
  const now = ids.sqlDate(new Date());
  const id = await db.tx(async (t) => {
    const clientId = await t.insert('clients', {
      center_id: c.id, code: ids.code('CL', 6), first_name: parts[0], last_name: parts.slice(1).join(' ') || '',
      gender: 'unknown', status: 'lead', purpose: b.purpose, notes: ids.truncate(b.note, 400),
      phone_hash: hash, phone_enc: cr.protect(b.phone, config.security.dataKey || config.security.appKey),
      created_at: now, updated_at: now
    });
    await t.insert('registrations', {
      center_id: c.id, client_id: clientId, phone_hash: hash, name: b.name, last_ip: (ctx.ip || '').slice(0, 45),
      device_fp: sec.clientFingerprint(ctx), created_at: now, updated_at: now
    });
    await t.insert('notifications', {
      center_id: c.id, to_type: 'staff', to: 'queue', channel: 'inbox', template: 'center.lead',
      subject: 'درخواست تازه ارزیابی', body: `${b.name} · ${ids.maskPhone(b.phone)} · هدف: ${b.purpose}${b.note ? ' — ' + ids.truncate(b.note, 200) : ''}`,
      payload: JSON.stringify({ client_id: clientId, phone_hash: hash }), status: 'pending', created_at: now
    });
    await t.insert('jobs', { kind: 'notify.staff', payload: JSON.stringify({ center: c.id, client: clientId }), run_at: now, status: 'queued', created_at: now });
    return clientId;
  });
  await tenancy.audit({ center: { id: c.id }, user: null, ip: ctx.ip, ua: ctx.ua, path: ctx.path }, 'lead.create', { type: 'client', id }, { purpose: b.purpose });
  return publicShell(ctx, {
    title: 'درخواست ثبت شد', center: c,
    content: `<div class="pub-done"><span class="ok-ico big">${L.icon('check', 26)}</span>
      <h2>درخواست شما برای ${e(c.name)} ثبت شد</h2>
      <p class="mut">شماره پیگیری شما: <b class="mono">${e('REQ-' + String(id).padStart(6, '0'))}</b></p>
      <p>در ساعات کاری با شما تماس می‌گیریم و کد QR اختصاصی آزمون را در اختیار‌تان می‌گذاریم. اگر شماره را اشتباه وارد کرده‌اید، یک‌بار دیگر فرم را پر کنید (نه دو بار پشت‌سرهم).</p>
      <a class="btn" href="/c/${e(c.slug)}">بازگشت به صفحه مرکز</a></div>`
  });
}

/* ------------------------------- assistant -------------------------------- */

const KB = [
  { q: ['این آزمون چیه', 'پرسشنامه چقدر طول', 'چند سوال', 'زمان'], a: (n) => `برای بیشتر افراد بین ${ids.toFaDigits(n ? 55 : 35)} تا ${ids.toFaDigits(n ? 80 : 50)} پرسش نمایش داده می‌شود و حدوداً ${ids.toFaDigits(n ? 45 : 28)} دقیقه زمان می‌برد. سامانه پرسش‌های تکراری را حذف می‌کند؛ به همین دلیل تعداد سوالات شما با نفر دیگر فرق دارد.` },
  { q: ['راست بگم', 'دروغ', 'پاسخ درست', 'بهترین جواب'], a: () => 'پاسخ «درست» وجود ندارد. این ابزار الگوی پاسخ‌گویی را هم می‌سنجد؛ اگر سعی کنید خوب به‌نظر برسید، شاخص‌های اعتبار این را نشان می‌دهند و گزارش شما قابل استفاده نخواهد بود. گزینه‌ای که به دو هفته اخیر شما نزدیک‌تر است را انتخاب کنید.' },
  { q: ['تشخیص', 'بیمار', 'درمان', 'دارو'], a: () => 'خیر. این یک ابزار توصیف شخصیت است، نه تشخیص بالینی. هیچ برچسب بیماری‌ای نمی‌زند و جایگزین مصاحبه با متخصص نیست. اگر نمره‌ای در بازه «خیلی بالا» درآمد، به‌معنی مشکل بودن شما نیست — به‌معنی شدت یک ویژگی است.' },
  { q: ['نتیجه', 'کِی', 'کي', 'گزارش'], a: () => 'گزارش معمولاً پس از بررسی روان‌شناس مرکز منتشر می‌شود. بازه زمانی را از منشی بپرسید؛ اگر حالت انتشار خودکار فعال باشد، بلافاصله پس از پایان آزمون در پیشخوان شخصی‌تان قابل مشاهده است.' },
  { q: ['حریم', 'رمزنگاری', 'دسترسی', 'کی میبینه'], a: () => 'پاسخ‌ها و هویت شما رمزنگاری‌شده ذخیره می‌شود و فقط کارکنان همان مرکز که نقش مرتبط دارند (روان‌شناس و مدیر) می‌توانند گزارش را ببینند. منشی فقط وضعیت انجام آزمون را می‌بیند، نه متن گزارش.' },
  { q: ['نیمه‌کاره', 'قطع', 'اینترنت', 'ادامه'], a: () => 'نگران نباشید. پاسخ‌ها همان لحظه ذخیره می‌شوند و اگر اینترنت قطع شود، در دستگاه شما می‌مانند و با اتصال دوباره ارسال می‌شوند. می‌توانید همان کد را دوباره اسکن کنید و از همان سوال ادامه دهید.' },
  { q: ['موبایل', 'کامپیوتر', 'کجا'], a: () => 'روی موبایل راحت‌تر است، اما با کامپیوتر هم کار می‌کند. فقط در همان دستگاهی که شروع کردید ادامه دهید؛ تغییر دستگاه در میانه آزمون در گزارش ثبت می‌شود.' },
  { q: ['کد qr', ' otp', 'کد یکبار', 'رمز ورود'], a: () => 'با اسکن کد، یک کد ۶ رقمی از منشی می‌گیرید تا مطمئن شویم به‌جای شما کسی پاسخ نمی‌دهد. هر کد فقط یک بار کار می‌کند؛ اگر منقضی شد، کد تازه بگیرید.' },
  { q: ['t ۵۰', 'نمره t', 'میانگین', 'صدک'], a: () => 'نمره‌ها روی طیف T گزارش می‌شوند: ۵۰ یعنی دقیقاً میانگین جامعه، هر ۱۰ واحد یک انحراف معیار. پس T=۶۲ یعنی بالاتر از حدود ۸۸ درصد هم‌گروه‌هایان. اختلاف کمتر از ۵ واحد T معمولاً معنادار نیست.' },
  { q: ['بازگویی', 'دوباره', 'بار دوم'], a: () => 'تکرار آزمون در فاصله کوتاه (کمتر از ۴ تا ۶ هفته) توصیه نمی‌شود، چون اثر حافظه و خودارائه‌گری نتیجه را مخدوش می‌کند. برای پیگیری تغییر، فاصله زمانی بیشتر را رعایت کنید.' }
];

async function assistant(ctx) {
  const c = await tenancy.loadCenterBySlug(ctx.params.slug);
  if (!c) throw E.notFound();
  let answer = null, asked = '';
  if (ctx.method === 'POST') {
    await sec.limit(ctx, 'assistant', 20, 10);
    const b = validate(ctx.body, { q: { type: 'text', required: true, max: 300 } });
    asked = b.q;
    const norm = String(b.q).toLowerCase().replace(/[\u200c\u200f]/g, ' ');
    const scoredRows = KB.map((k) => ({
      k, s: k.q.reduce((a, w) => a + (norm.indexOf(w) >= 0 ? w.length : 0), 0)
    })).sort((x, y) => y.s - x.s);
    const n = ctx.query.full ? 1 : 0;
    answer = scoredRows[0].s > 0 ? scoredRows[0].k.a(n) : 'پاسخ کوتاه من برای این پرسش آماده نیست. این پرسش را در جلسه تفسیر بپرسید — یا با منشی مرکز تماس بگیرید. اگر پرسش شما دربارهٔ «معنای یک نمره» است، بخش «روش‌شناسی» انتهای گزارش همان را توضیح می‌دهد.';
    await tenancy.audit({ center: { id: c.id }, user: null, ip: ctx.ip, ua: ctx.ua, path: ctx.path }, 'assistant.ask', { type: 'center', id: c.id }, { q: ids.truncate(asked, 120) });
  }
  const content = `
<div class="pub-hero small"><div><h1>راهنمای پرسش‌های پرتکرار — ${e(c.name)}</h1>
<p class="lead">پرسش خود را بنویسید. این راهنما متن آماده مرکز را بر اساس کلمات کلیدی شما انتخاب می‌کند و پاسخ انسانی تولید نمی‌کند؛ برای تفسیر نتیجه، جلسه با متخصص را رزرو کنید.</p></div></div>
<form method="post" class="ask">
  <input type="hidden" name="_csrf" value="${e(ctx.csrf || '')}">
  <input name="q" maxlength="300" placeholder="مثلاً: چقدر طول می‌کشد؟" value="${e(asked)}" required autocomplete="off">
  <button class="btn primary" type="submit">${L.icon('search', 16)} پرسیدن</button>
</form>
${answer ? `<div class="answer"><b>پاسخ</b><p>${e(answer)}</p></div>` : ''}
<div class="faq-chips">${KB.map((k) => `<a href="#f${k.q[0].length}">${e(k.q[0])}</a>`).join('')}</div>
<div class="faq-list">${KB.map((k, i) => `<details id="f${k.q[0].length}"><summary>${e(TOPICS[i])}</summary><p>${e(k.a(0))}</p></details>`).join('')}</div>
<p class="mut sm">این راهنما مشاوره پزشکی نیست. اگر در شرایط بحرانی هستید با اورژانس اجتماعی ۱۲۳ یا مرکز فوریت‌های پزشکی ۱۱۵ تماس بگیرید.</p>
<a class="btn" href="/c/${e(c.slug)}">بازگشت</a>`;
  return publicShell(ctx, { title: 'راهنما', center: c, content });
}

const TOPICS = ['آزمون چقدر طول می‌کشد؟', 'آیا باید راست بگویم؟', 'آیا این تشخیص بیماری است؟', 'گزارش کِی آماده می‌شود؟', 'چه کسی پاسخ‌ها را می‌بیند؟', 'اگر اینترنت قطع شد؟', 'با موبایل یا کامپیوتر؟', 'کد QR و کد ۶ رقمی چیست؟', 'نمره T یعنی چه؟', 'آیا می‌توانم دوباره آزمون بدهم؟'];

/* ---------------------------- report verification -------------------------- */

async function reportCheck(ctx) {
  const c = await tenancy.loadCenterBySlug(ctx.params.slug);
  if (!c) throw E.notFound();
  const code = String(ctx.query.code || '').trim().toUpperCase();
  if (!code) return publicShell(ctx, { title: 'بررسی اصالت گزارش', center: c, content: verifyForm(c) });
  await sec.limit(ctx, 'verify', 10, 6);
  const rep = await db.tenant.one(c.id, 'SELECT code, status, digest, published_at, test_code FROM reports WHERE center_id = ? AND code = ? LIMIT 1', [c.id, code]);
  await db.run('INSERT INTO report_verifications (report_code, center_code, digest, result, ip, created_at) VALUES (?,?,?,?,?,NOW())',
    [code, c.code, rep ? rep.digest : null, rep ? (rep.status === 'void' ? 'void' : 'valid') : 'unknown', (ctx.ip || '').slice(0, 45)]);
  const body = rep ? `<div class="vf ${rep.status === 'void' ? 'bad' : 'ok'}">
      <h2>${rep.status === 'void' ? 'این گزارش باطل شده است' : 'گزارش اصیل است'}</h2>
      ${L.kv([['کد', `<b class="mono">${e(rep.code)}</b>`], ['اثر دیجیتال', `<span class="mono">${e(rep.digest || '—')}</span>`], ['آزمون', e(rep.test_code)], ['صدور', rep.published_at ? e(ids.faDateTime(String(rep.published_at))) : '—'], ['وضعیت', L.statusBadge(rep.status)]])}
      <p class="mut sm">برای حفظ حریم خصوصی، هیچ بخشی از پاسخ‌ها یا نمرات نمایش داده نمی‌شود.</p></div>`
    : `<div class="vf bad"><h2>چنین گزارشی در ${e(c.name)} ثبت نشده</h2><p class="mut">کد را دوباره بررسی کنید؛ حروف بزرگ و خط تیره را دقیق وارد کنید.</p></div>`;
  return publicShell(ctx, { title: 'بررسی اصالت', center: c, content: verifyForm(c) + body });
}

function verifyForm(c) {
  return `<div class="pub-form tight"><h3>بررسی اصالت یک برگه</h3>
  <form method="get" action="/c/${e(c.slug)}/report-check"><label class="fld"><span>کد گزارش</span><input name="code" class="mono" placeholder="RPT-XXXXXXX" required></label>
  <button class="btn" type="submit">بررسی</button></form></div>`;
}

/* --------------------------------- shell ---------------------------------- */

function publicShell(ctx, o) {
  const c = o.center || {};
  const content = `<div class="pub">${o.content}</div>`;
  return L.faShell(ctx, {
    title: o.title, center: { name: c.name, city: c.city }, content,
    right: `<a class="chip-soft" href="/c/${e(c.slug || '')}">درباره مرکز</a>`,
    head: `<meta name="description" content="${e(ids.truncate((c.name || '') + ' — ارزیابی استاندارد شخصیت با گزارش تفسیدی', 150))}">`
  });
}

/* --------------------------------- routes --------------------------------- */

function routes(router) {
  const P = { public: true };
  router.get('/c/:slug', Object.assign({ name: 'center.public' }, P), async (ctx) => publicPage(ctx));
  router.post('/c/:slug/request', Object.assign({ csrf: true }, P), async (ctx) => createRequest(ctx));
  router.get('/c/:slug/assistant', P, async (ctx) => assistant(ctx));
  router.post('/c/:slug/assistant', Object.assign({ csrf: true }, P), async (ctx) => assistant(ctx));
  router.get('/c/:slug/report-check', P, async (ctx) => reportCheck(ctx));
  router.get('/api/v1/centers/:slug', Object.assign({ api: true }, P), async (ctx) => {
    const c = await tenancy.loadCenterBySlug(ctx.params.slug);
    if (!c) throw E.notFound();
    return { name: c.name, slug: c.slug, city: c.city, phone: c.phone, status: c.status, verify_path: '/c/' + c.slug + '/report-check' };
  });
}

/**
 * Bare-slug URLs are printed on old QR cards, so they must keep working — but
 * this is a one-segment catch-all and therefore MUST be registered after every
 * other route (server.js calls it last). Otherwise it shadows /platform,
 * /install and any future single-word path.
 */
function legacyRoutes(router) {
  router.get('/:slug', { name: 'center.legacy', public: true }, async (ctx) => {
    const s = String(ctx.params.slug || '');
    if (!/^[a-z0-9][a-z0-9-]{2,60}$/.test(s)) throw E.notFound();
    const c = await tenancy.loadCenterBySlug(s);
    if (!c || c.status === 'closed') throw E.notFound();
    return ctx.redirect('/c/' + s);
  });
}

module.exports = { routes, legacyRoutes, publicPage, createRequest, assistant, reportCheck, KB, TOPICS };
