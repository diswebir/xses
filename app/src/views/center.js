'use strict';
/**
 * Centre workspace screens (RBAC-scoped, tenant-only data).
 * Every list here is already filtered by ctx.scope in the module layer; the
 * views never receive an unscoped row set.
 */

const L = require('./layout');
const ids = require('../core/ids');
const cr = require('../core/crypto');
const config = require('../core/config');
const meta = require('../domain/neo-meta');

const e = ids.escapeHtml;
const BAND_FA = {};
(meta.BANDS || []).forEach((b) => { BAND_FA[b.code] = b; });

const DOMAIN_FA = {};
meta.DOMAINS.forEach((d) => { DOMAIN_FA[d.code] = d.name; });

function bandOf(code) { return BAND_FA[code] || { label: code, tone: 'gray' }; }
function T(x) { return x === null || x === undefined ? '—' : ids.toFaDigits(Math.round(Number(x) > 0 ? Number(x) : Number(x))); }

function pager(page, total, per, base) {
  const pages = Math.ceil(total / per);
  if (pages <= 1) return '';
  const sep = base.indexOf('?') >= 0 ? '&' : '?';
  let h = '<div class="pager">';
  if (page > 1) h += `<a href="${base}${sep}page=${page - 1}">قبلی</a>`;
  h += `<span>${ids.toFaDigits(page)} از ${ids.toFaDigits(pages)} · ${ids.toFaDigits(total)} مورد</span>`;
  if (page < pages) h += `<a href="${base}${sep}page=${page + 1}">بعدی</a>`;
  return h + '</div>';
}

/* --------------------------------- dashboard ------------------------------ */

function dashboard(ctx, d) {
  const sub = d.sub || {};
  const u = d.usage || {};
  const used = Number(u.assessments || 0);
  const cap = Number(sub.max_assessments_per_month) || 0;
  const pct = cap ? (used / cap) * 100 : 0;
  const tiles = [
    L.statTile({ label: 'ارزیابی این ماه', value: ids.toFaDigits(used) + (cap ? ' / ' + ids.toFaDigits(cap) : ''), tone: pct > 85 ? 'red' : pct > 60 ? 'amber' : '', hint: 'سقف اشتراک ماهانه' }),
    L.statTile({ label: 'مراجعان فعال', value: ids.toFaDigits(d.totals.clients), hint: `${ids.toFaDigits(d.totals.staff)} کاربر فعال` }),
    L.statTile({ label: 'در انتظار بررسی', value: ids.toFaDigits(d.pendingReview), tone: d.pendingReview ? 'amber' : '', hint: 'گزارش‌های تنظیم‌شده' }),
    L.statTile({ label: 'جلسه مشکوک (۳۰ روز)', value: ids.toFaDigits(d.flagged), tone: d.flagged ? 'red' : '', hint: 'اعتبار یا یکپارچگی پایین' }),
    L.statTile({ label: 'امروز', value: ids.toFaDigits(d.totals.sessions_today), unit: 'جلسه', hint: 'شروع‌شده از نیمه‌شب' })
  ];
  const spark = sparkline(d.week.map((w) => Number(w.n)));
  const domRows = (d.domainStats || []).map((r) => {
    const t = Number(r.avg_T);
    const b = bandOf(meta.bandCode ? meta.bandCode(t) : bandFromT(t));
    return `<tr><td>${e(DOMAIN_FA[r.param] || r.param)}</td><td class="ta-c"><b>${T(t)}</b></td>
      <td>${L.progress(Math.min(100, Math.max(0, ((t - 20) / 60) * 100)), progressTone(b.tone), '')}</td>
      <td>${L.bandBadge(b.code, b.label)}</td><td class="ta-c">${ids.toFaDigits(r.n)}</td></tr>`;
  }).join('');
  const content = `
<div class="tiles">${tiles.map((t) => t).join('')}</div>
${cap ? `<div class="quota-strip"><span>مصرف سهمیه ارزیابی</span>${L.progress(pct, pct > 85 ? 'bad' : pct > 60 ? 'warn' : 'ok', ids.toFaDigits(Math.round(pct)) + '٪')}<small>${e(sub.plan_name || '')} — ${ids.faDate(d.period.replace('-', '/') + '/01')}</small></div>`
    : L.alertBox('amber', 'اشتراک فعال نیست', 'برای صدور کد QR نیاز به اشتراک فعال دارید.', [L.button('مدیریت اشتراک', '/center/billing', { kind: 'primary' })])}
<div class="cols">
  <div>
    ${L.card('آخرین جلسه‌ها', L.table([
      { t: 'مراجع', render: (r) => `<b>${e(r.first_name + ' ' + r.last_name)}</b><br><small class="mut">${e(r.code)}</small>` },
      { t: 'آزمون', key: 'test_name' },
      { t: 'وضعیت', render: (r) => L.statusBadge(r.status) },
      { t: 'اعتبار', render: (r) => (r.integrity_verdict ? L.statusBadge(r.integrity_verdict) : '<span class="mut">—</span>') },
      { t: 'پاسخ', align: 'c', render: (r) => ids.toFaDigits(r.items_asked || 0) },
      { t: 'شروع', render: (r) => `<span class="mut">${e(ids.faRelative(String(r.started_at)))}</span>` },
      { t: '', render: (r) => (r.status === 'started' ? L.button('زنده', '/center/monitor/' + r.id, { small: true, kind: 'ghost', icon: 'pulse' }) : L.button('گزارش', '/center/reports/' + r.id, { small: true, kind: 'ghost', icon: 'file' })) }
    ], d.recentSessions, { emptyText: 'هنوز جلسه‌ای ثبت نشده. از «درخواست ارزیابی» اولین کد QR را بسازید.', emptyAction: L.button('ساخت کد QR', '/center/assignments/new', { kind: 'primary', icon: 'qr' }) }), { actions: [L.button('همه', '/center/assignments', { small: true, kind: 'ghost' })] })}
    ${L.card('میانگین ۵ بُعد در ۱۸۰ روز', domRows ? `<div class="tw"><table class="tb"><thead><tr><th>بعد</th><th class="ta-c">میانگین T</th><th>طیف</th><th>بازه</th><th class="ta-c">نفر</th></tr></thead><tbody>${domRows}</tbody></table></div>` : '<p class="mut">داده‌ای برای نمایش نیست.</p>')}
  </div>
  <div class="side-col">
    ${L.card('فعالیت ۱۴ روز', `<div class="spark">${spark}</div><p class="mut sm">مجموع ${ids.toFaDigits(d.week.reduce((a, r) => a + Number(r.n), 0))} جلسه شروع‌شده</p>`)}
    ${L.card('مراجعان تازه', (d.recentClients || []).length ? `<ul class="mini-list">${d.recentClients.map((c) => `<li><a href="/center/clients/${c.id}">${e(c.first_name + ' ' + c.last_name)}</a><span class="mut">${e(DOMAIN_FA.gender ? '' : '')}${ids.toFaDigits(c.age || '—')} ساله</span></li>`).join('')}</ul>` : L.empty('مراجعی ثبت نشده.', L.button('ثبت مراجع', '/center/clients/new', { kind: 'primary', small: true })))}
    ${L.card('پرسودترین آزمون‌ها', (d.topTests || []).length ? `<ul class="mini-list">${d.topTests.map((t) => `<li><span>${e(t.test_code)}</span><b>${ids.toFaDigits(t.n)}</b></li>`).join('')}</ul>` : '<p class="mut">—</p>')}
  </div>
</div>`;
  return L.page(ctx, {
    heading: 'داشبورد ' + (ctx.center ? ctx.center.name : 'مرکز'),
    sub: `اشتراک ${e(sub.plan_name || '—')} تا ${sub.expires_at ? e(ids.faDate(String(sub.expires_at).slice(0, 10))) : '—'}`,
    content,
    actions: [L.button('درخواست ارزیابی', '/center/assignments/new', { kind: 'primary', icon: 'qr' }), L.button('مراجِع جدید', '/center/clients/new', { kind: 'ghost', icon: 'plus' })],
    breadcrumbs: [ctx.center ? ctx.center.name : 'مرکز', 'داشبورد']
  });
}

function bandFromT(t) {
  if (t === null || isNaN(t)) return 'na';
  const b = (meta.BANDS || []).find((x) => x.min !== undefined && t >= x.min && t < x.max);
  return b ? b.code : 'mid';
}

function sparkline(vals) {
  if (!vals.length) return '<svg viewBox="0 0 140 40" class="svg-spark"><text x="70" y="24" text-anchor="middle">داده‌ای نیست</text></svg>';
  const max = Math.max(1, Math.max.apply(null, vals));
  const w = 140, n = vals.length;
  return `<svg viewBox="0 0 ${w} 40" class="svg-spark" preserveAspectRatio="none">${vals.map((v, i) => {
    const h = (v / max) * 34;
    return `<rect x="${(i * (w / n)).toFixed(2)}" y="${(38 - h).toFixed(2)}" width="${Math.max(1, w / n - 1.5).toFixed(2)}" height="${h.toFixed(2)}" rx="1"/>`;
  }).join('')}</svg>`;
}

/* --------------------------------- clients -------------------------------- */

function clients(ctx, d) {
  const rows = d.rows.map((r) => `<tr>
    <td><a href="/center/clients/${r.id}"><b>${e(r.first_name + ' ' + r.last_name)}</b></a><br><small class="mut">${e(r.code)}</small></td>
    <td>${r.gender === 'male' ? 'مرد' : r.gender === 'female' ? 'زن' : '—'}</td>
    <td class="ta-c">${ids.toFaDigits(r.age || '—')}</td>
    <td>${e(r.education || '—')}</td>
    <td class="mono">${e(cr.maskPhone(d.phones[r.id] || ''))}</td>
    <td class="ta-c">${ids.toFaDigits(r.assessment_count || 0)}</td>
    <td>${r.last_session_at ? e(ids.faDateShort(String(r.last_session_at))) : '<span class="mut">هرگز</span>'}</td>
    <td>${L.statusBadge(r.status)}</td>
    <td class="ta-l">${L.button('ارزیابی', '/center/assignments/new?client_id=' + r.id, { small: true, kind: 'ghost', icon: 'qr' })}</td>
  </tr>`).join('');
  const q = ctx.query.q ? `?q=${e(ctx.query.q)}` : '';
  const content = `
  <div class="toolbar">
    <form class="searchf" method="get" action="/center/clients">
      <input name="q" value="${e(ctx.query.q || '')}" placeholder="نام، کد پرونده یا شماره موبایل" inputmode="search">
      <select name="status">${['all', 'active', 'archived'].map((s) => `<option value="${s}" ${ctx.query.status === s ? 'selected' : ''}>${s === 'all' ? 'همه وضعیت‌ها' : s === 'active' ? 'فعال' : 'بایگانی'}</option>`).join('')}</select>
      <button class="btn" type="submit">${L.icon('search', 16)} جست‌وجو</button>
      <a class="btn ghost" href="/center/clients">پاک‌سازی</a>
    </form>
    <div class="toolbar-r">${L.button('خروجی CSV', '/center/export/clients.csv', { kind: 'ghost', icon: 'download', small: true })}</div>
  </div>
  ${rows ? `<div class="tw"><table class="tb">
    <thead><tr><th>مراجع</th><th>جنسیت</th><th class="ta-c">سن</th><th>تحصیلات</th><th>موبایل</th><th class="ta-c">ارزیابی</th><th>آخرین جلسه</th><th>وضعیت</th><th></th></tr></thead>
    <tbody>${rows}</tbody></table></div>${pager(d.page, d.total, d.per, '/center/clients' + q)}`
    : L.empty(d.total ? 'موردی در این صفحه نیست.' : 'هنوز مراجعی ثبت نکرده‌اید.', L.button('ثبت نخستین مراجع', '/center/clients/new', { kind: 'primary' }))}`;
  return L.page(ctx, { heading: 'مراجعان', sub: `${ids.toFaDigits(d.total)} پرونده فعال`, content, wide: true, actions: [L.button('مراجِع جدید', '/center/clients/new', { kind: 'primary', icon: 'plus' })], breadcrumbs: [ctx.center.name, 'مراجعان'] });
}

function clientForm(ctx, row) {
  const r = row || {};
  const content = L.card(row ? 'ویرایش پرونده' : 'پرونده تازه', L.form(row ? `/center/clients/${row.id}` : '/center/clients', [
    { name: 'first_name', label: 'نام', required: true, value: r.first_name, attrs: 'autocomplete="given-name"' },
    { name: 'last_name', label: 'نام خانوادگی', required: true, value: r.last_name, attrs: 'autocomplete="family-name"' },
    { name: 'gender', label: 'جنسیت', type: 'select', required: true, value: r.gender || 'male', options: [{ v: 'male', t: 'مرد' }, { v: 'female', t: 'زن' }, { v: 'unknown', t: 'ترجیح نمی‌دهم' }] },
    { name: 'age', label: 'سن', type: 'number', min: 10, max: 100, value: r.age },
    { name: 'dob', label: 'تاریخ تولد (جلبتی)', type: 'text', value: r.dob ? String(r.dob).slice(0, 10) : '', placeholder: '۱۳۷۰/۰۵/۱۲', attrs: 'inputmode="numeric" data-jdate' },
    { name: 'national_id', label: 'کد ملی', value: '', placeholder: row && row.national_last4 ? '***' + row.national_last4 + ' (برای تغییر، کامل وارد کنید)' : 'کد ملی ۱۰ رقمی', attrs: 'inputmode="numeric" maxlength="10"' },
    { name: 'phone', label: 'موبایل', type: 'tel', value: r.phone || '', attrs: 'inputmode="tel" autocomplete="tel"' },
    { name: 'education', label: 'تحصیلات', type: 'select', value: r.education, options: ['', 'بی‌سواد', 'ابتدایی', 'راهنمایی', 'دبیرستان', 'دیپلم', 'فوق‌دیپلم', 'کارشناسی', 'ارشد', 'دکتری'].map((v) => ({ v, t: v || '—' })) },
    { name: 'marital', label: 'وضعیت تأهل', type: 'select', value: r.marital, options: ['', 'مجرد', 'متأهل', 'در جریان طلاق', 'طلق', 'بیوه'].map((v) => ({ v, t: v || '—' })) },
    { name: 'occupation', label: 'شغل', value: r.occupation },
    { name: 'city', label: 'شهر', value: r.city },
    { name: 'referral', label: 'معرف', value: r.referral, hint: 'از طرف چه کسی یا چه مرکزی ارجاع شده است' },
    { name: 'purpose', label: 'هدف ارزیابی', type: 'textarea', rows: 3, value: r.purpose, wide: true, hint: 'مثلاً: استخدام، زوج‌درمانی، تشخیص افتراقی' },
    { name: 'notes', label: 'توضیحات', type: 'textarea', rows: 2, value: r.notes, wide: true },
    { name: 'contact_ok', label: 'اجازه تماس و پیامک برای پیگیری نتیجه', type: 'checkbox', value: r.contact_ok }
  ], { csrf: ctx.csrf, submit: `<button class="btn primary" type="submit">${row ? 'ذخیره تغییرات' : 'ثبت مراجع'}</button>`, cancel: '/center/clients' }),
    { foot: '<small class="mut">کد ملی و شماره موبایل به‌صورت رمزنگاری‌شده ذخیره و برای تشخیص تکراری استفاده می‌شود؛ در فهرست‌ها فقط تصویر کوتاه‌شده نمایش داده می‌شود.</small>' });
  return L.page(ctx, { heading: row ? 'ویرایش ' + (row.first_name + ' ' + row.last_name) : 'مراجِع جدید', content, back: '/center/clients', breadcrumbs: [ctx.center.name, 'مراجعان', row ? 'ویرایش' : 'جدید'] });
}

function clientDetail(ctx, d) {
  const r = d.row;
  const hist = d.history || [];
  const chart = facetTrend(hist);
  const content = `
<div class="headgrid">
  ${L.card('مشخصات', L.kv([
    ['کد پرونده', `<b class="mono">${e(r.code)}</b>`],
    ['نام کامل', e(r.first_name + ' ' + r.last_name)],
    ['جنسیت / سن', `${r.gender === 'male' ? 'مرد' : r.gender === 'female' ? 'زن' : '—'} · ${ids.toFaDigits(r.age || '—')} ساله`],
    ['تحصیلات', e(r.education || '—')],
    ['شغل', e(r.occupation || '—')],
    ['تأهل', e(r.marital || '—')],
    ['موبایل', `<span class="mono">${e(cr.maskPhone(r.phone || ''))}</span>`],
    ['کد ملی', r.national ? `<span class="mono">${e(r.national)}</span>` : '<span class="mut">ثبت نشده</span>'],
    ['هدف ارزیابی', e(r.purpose || '—')],
    ['تعداد ارزیابی', ids.toFaDigits(r.assessment_count || 0)],
    ['نخستین مراجعه', e(ids.faDate(String(r.created_at)))],
    ['آخرین جلسه', r.last_session_at ? e(ids.faDateTime(String(r.last_session_at))) : '—']
  ]), { actions: [L.button('ویرایش', `/center/clients/${r.id}/edit`, { small: true, kind: 'ghost', icon: 'gear' }), L.button('ارزیابی جدید', '/center/assignments/new?client_id=' + r.id, { small: true, kind: 'primary', icon: 'qr' })] })}
  ${L.card('روند پنج بُعد', chart.html + `<p class="mut sm">${chart.note}</p>`)}
</div>
${L.card('تاریخچه جلسات', L.table([
  { t: 'تاریخ', render: (s) => e(s.completed_at ? ids.faDateTime(String(s.completed_at)) : ids.faDateTime(String(s.started_at))) },
  { t: 'آزمون', key: 'test_name' },
  { t: 'وضعیت', render: (s) => L.statusBadge(s.status) },
  { t: 'اعتبار', render: (s) => (s.integrity_verdict ? L.statusBadge(s.integrity_verdict) : '—') },
  { t: 'پاسخ', align: 'c', render: (s) => ids.toFaDigits(s.items_asked || 0) },
  { t: 'مدت', align: 'c', render: (s) => e(ids.faDuration(s.duration_ms)) },
  { t: 'گزارش', render: (s) => (s.report_id ? `<a class="btn sm ${s.report_status === 'published' ? 'primary' : 'ghost'}" href="/center/reports/${s.report_code || s.id}">${s.report_status === 'published' ? 'مشاهده' : 'بررسی'}</a>` : '<span class="mut">تنظیم نشده</span>') }
], d.sessions, { emptyText: 'این مراجع هنوز در آزمون شرکت نکرده است.' }) )}
${L.card('درخواست‌های صادرشده', L.table([
  { t: 'تاریخ', render: (a) => e(ids.faDateShort(String(a.created_at))) },
  { t: 'آزمون', key: 'test_code' },
  { t: 'وضعیت', render: (a) => L.statusBadge(a.status) },
  { t: 'اسکن', align: 'c', render: (a) => ids.toFaDigits(a.scans || 0) },
  { t: 'انقضا', render: (a) => e(ids.faDateShort(String(a.expires_at))) },
  { t: 'صادرکننده', key: 'assigner' },
  { t: '', render: (a) => (a.status === 'pending' ? L.button('کد QR', '/center/assignments/' + a.id + '/qr', { small: true, kind: 'ghost', icon: 'qr' }) : '') }
], d.assignments, { emptyText: 'درخواستی صادر نشده است.' }))}`;
  return L.page(ctx, { heading: r.first_name + ' ' + r.last_name, sub: 'پرونده ' + r.code, content, wide: true, back: '/center/clients', breadcrumbs: [ctx.center.name, 'مراجعان', r.first_name + ' ' + r.last_name] });
}

function facetTrend(hist) {
  const byParam = {};
  hist.forEach((h) => {
    if (!byParam[h.param]) byParam[h.param] = [];
    byParam[h.param].push({ t: Number(h.T), at: h.measured_at, band: h.band });
  });
  const params = Object.keys(byParam).filter((p) => DOMAIN_FA[p]);
  if (!params.length) return { html: L.empty('هنوز دو اندازه‌گیری برای رسم روند انجام نشده است.'), note: '' };
  const W = 560, H = 150, pad = 26;
  const x = (i, n) => pad + (i * (W - pad * 2)) / Math.max(1, n - 1);
  const y = (t) => H - pad - ((Math.max(15, Math.min(85, t)) - 15) / 70) * (H - pad * 2);
  const lines = params.map((p, pi) => {
    const pts = byParam[p];
    const col = ['#2f6df6', '#e0653a', '#2c9d6f', '#8b5cd6', '#d6a12b'][pi % 5];
    const d = pts.map((q, i) => `${i ? 'L' : 'M'}${x(i, pts.length).toFixed(1)},${y(q.t).toFixed(1)}`).join(' ');
    return `<path d="${d}" fill="none" stroke="${col}" stroke-width="2"/>` + pts.map((q, i) => `<circle cx="${x(i, pts.length).toFixed(1)}" cy="${y(q.t).toFixed(1)}" r="2.6" fill="${col}"/>`).join('');
  }).join('');
  const grid = [20, 40, 60, 80].map((t) => `<line x1="${pad}" x2="${W - pad}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" class="gl"/><text x="${W - pad + 4}" y="${(y(t) + 3).toFixed(1)}" class="ax">${ids.toFaDigits(t)}</text>`).join('');
  const legend = params.map((p, i) => `<span><i style="background:${['#2f6df6', '#e0653a', '#2c9d6f', '#8b5cd6', '#d6a12b'][i % 5]}"></i>${e(DOMAIN_FA[p])}</span>`).join('');
  return { html: `<svg viewBox="0 0 ${W} ${H}" class="trend">${grid}${lines}</svg><div class="legend">${legend}</div>`, note: 'مقادیر روی طیف T (میانگین ۵۰، انحراف ۱۰) رسم شده‌اند. خطوط پرچین مرزهای بازه‌اند.' };
}

/* ------------------------------- assignments ------------------------------ */

function assignments(ctx, d) {
  const rows = d.rows.map((a) => `<tr>
    <td><a href="/center/clients/${a.client_id}"><b>${e(a.first_name + ' ' + a.last_name)}</b></a><br><small class="mut">${e(a.client_code)}</small></td>
    <td>${e(a.test_name || a.test_code)}<br><small class="mut">${a.mode === 'fixed_full' ? 'کامل (۲۴۰ پرسش)' : a.mode === 'fixed' ? 'کوتاه ثابت' : 'تطبیقی'} · سقف ${a.max_items ? ids.toFaDigits(a.max_items) : '—'}</small></td>
    <td>${L.statusBadge(a.status)}</td>
    <td class="ta-c">${ids.toFaDigits(a.scans || 0)}</td>
    <td>${e(ids.faDateTime(String(a.expires_at)))}</td>
    <td>${a.assigned_by ? e(a.assigner || '') : '<span class="mut">—</span>'}</td>
    <td class="ta-l">${a.status === 'pending' ? L.button('کد QR', '/center/assignments/' + a.id + '/qr', { small: true, kind: 'primary', icon: 'qr' }) : ''}
      ${a.status === 'pending' ? L.button('لغو', '/center/assignments/' + a.id + '/cancel', { small: true, kind: 'ghost', method: 'post', csrf: ctx.csrf }) : ''}</td>
  </tr>`).join('');
  const q = '?' + ['status', 'test'].filter((k) => ctx.query[k]).map((k) => `${k}=${e(ctx.query[k])}`).join('&');
  const content = `
  <div class="toolbar">
    <form class="searchf" method="get">
      <select name="status">${['all', 'pending', 'started', 'completed', 'expired', 'cancelled'].map((s) => `<option value="${s}" ${ctx.query.status === s ? 'selected' : ''}>${s === 'all' ? 'همه' : L.STATUS_FA[s] ? L.STATUS_FA[s][0] : s}</option>`).join('')}</select>
      <button class="btn" type="submit">فیلتر</button>
    </form>
  </div>
  ${rows ? `<div class="tw"><table class="tb"><thead><tr><th>مراجع</th><th>آزمون</th><th>وضعیت</th><th class="ta-c">اسکن</th><th>مهلت</th><th>صادرکننده</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>${pager(d.page, d.total, d.per, '/center/assignments' + q)}`
    : L.empty('درخواست ارزیابی صادر نشده است.', L.button('ساخت نخستین کد QR', '/center/assignments/new', { kind: 'primary' }))}`;
  return L.page(ctx, { heading: 'درخواست‌های ارزیابی', sub: `${ids.toFaDigits(d.total)} مورد`, content, wide: true, actions: [L.button('درخواست تازه', '/center/assignments/new', { kind: 'primary', icon: 'plus' })], breadcrumbs: [ctx.center.name, 'درخواست‌ها'] });
}

function assignmentForm(ctx, d) {
  const tests = d.tests || [];
  const clients = d.clients || [];
  const content = `
  ${L.alertBox('blue', 'چطور کار می‌کند', 'برای هر درخواست یک کد QR و کد یکبارمصرف ساخته می‌شود. مراجع با اسکن، فقط به همین آزمون دسترسی پیدا می‌کند و کد پس از یک بار استفاده باطل می‌شود.')}
  ${L.form('/center/assignments', [
    { name: 'client_id', label: 'مراجع', type: 'select', required: true, value: d.prefill || '', options: [{ v: '', t: '— انتخاب مراجع —' }].concat(clients.map((c) => ({ v: c.id, t: `${c.first_name} ${c.last_name} · ${c.code}${c.age ? ' · ' + c.age + ' ساله' : ''}` }))) },
    { name: 'quick_name', label: 'یا ثبت سریع مراجع تازه', value: '', hint: 'اگر مراجع در فهرست نیست، نام و نام خانوادگی را اینجا بنویسید (با «،» جدا کنید: نام، نام خانوادگی)' },
    { name: 'test_id', label: 'آزمون', type: 'select', required: true, value: '', options: [{ v: '', t: '— انتخاب آزمون —' }].concat(tests.map((t) => ({ v: t.id, t: `${t.name} (${ids.toFaDigits(t.item_count || 0)} پرسش، حدود ${ids.toFaDigits(t.est_minutes || 0)} دقیقه)` }))) },
    { name: 'mode', label: 'شیوه اجرا', type: 'radio', value: 'adaptive', options: [{ v: 'adaptive', t: 'تطبیقی — حدود ۳۵ تا ۵۰ پرسش، دقیق‌ترین حالت معمول' }, { v: 'fixed', t: 'کوتاه ثابت — ۲۴ پرسش، برای غربالگری سریع' }, { v: 'fixed_full', t: 'کامل ۲۴۰ پرسش — فقط در اشتراک حرفه‌ای' }] },
    { name: 'ttl_hours', label: 'مهلت استفاده (ساعت)', type: 'number', min: 1, max: 168, value: 48 },
    { name: 'send_sms', label: 'پس از صدور، پیامک یادآوری برای مراجع', type: 'checkbox', value: '' },
    { name: 'note', label: 'یادداشت داخلی', type: 'textarea', rows: 2, value: '' }
  ], { csrf: ctx.csrf, submit: '<button class="btn primary" type="submit">ساخت کد QR</button>', cancel: '/center/assignments', attrs: 'data-assignform' })}
  ${tests.length ? '' : L.alertBox('amber', 'آزمونی در دسترس نیست', 'اشتراک فعلی آزمونی را فعال نکرده است. از بخش اشتراک اقدام کنید.', [L.button('مدیریت اشتراک', '/center/billing', { kind: 'primary' })])}`;
  return L.page(ctx, { heading: 'درخواست ارزیابی', content, back: '/center/assignments', breadcrumbs: [ctx.center.name, 'درخواست‌ها', 'تازه'] });
}

function qrPage(ctx, d) {
  const a = d.a;
  const url = e(d.url);
  const content = `
<div class="qrwrap" id="qr-print">
  <div class="qr-card">
    <div class="qr-head"><b>${e(ctx.center.name)}</b><span>${e(a.test_name || a.test_code)}</span></div>
    <div class="qr-img">${d.svg}</div>
    <div class="qr-otp">
      <span>کد یکبارمصرف</span>
      <b class="otpcode">${ids.toFaDigits(d.otp || '')}</b>
    </div>
    <div class="qr-meta">
      <div><small>مراجع</small><b>${e(a.first_name + ' ' + a.last_name)}</b></div>
      <div><small>اعتبار تا</small><b>${e(ids.faDateTime(String(a.expires_at)))}</b></div>
      <div><small>شیوه</small><b>${a.mode === 'fixed_full' ? 'کامل ۲۴۰ پرسش' : a.mode === 'fixed' ? 'کوتاه ثابت' : 'تطبیقی'}</b></div>
    </div>
    <div class="qr-url"><small>نشانی</small><code>${url}</code></div>
    <p class="qr-note">این کد فقط یک بار قابل استفاده است. اگر مراجع اسکن کرد و ادامه نداد، از منوی «چرخش» کد تازه بگیرید.</p>
  </div>
  <div class="qr-side">
    <button class="btn primary block" onclick="window.print()">${L.icon('print', 17)} چاپ کارت</button>
    <a class="btn block" href="${url}" target="_blank" rel="noopener">${L.icon('eye', 16)} پیش‌نمایش صفحه مراجع</a>
    <a class="btn block" href="/center/assignments/${a.id}/qr.png">${L.icon('download', 16)} دانلود PNG</a>
    <form method="post" action="/center/assignments/${a.id}/rotate" class="blockf">${L.hiddenCsrf(ctx.csrf)}<button class="btn block" type="submit">${L.icon('refresh', 16) } باطل کردن و کد تازه</button></form>
    <form method="post" action="/center/assignments/${a.id}/cancel" class="blockf">${L.hiddenCsrf(ctx.csrf)}<button class="btn block danger" type="submit">${L.icon('stop', 16)} لغو این درخواست</button></form>
    <div class="hint-card">${L.icon('shield', 18)}
      <p>کد QR هیچ اطلاعات هویتی ندارد. لینک فقط یک رشته تصادفی است و در سرور با اثر انگشت SHA-۲۵۶ مقایسه می‌شود.</p>
    </div>
  </div>
</div>`;
  return L.page(ctx, { heading: 'کد QR ارزیابی', sub: a.first_name + ' ' + a.last_name, content, actions: [L.button('بازگشت به فهرست', '/center/assignments', { kind: 'ghost' })], breadcrumbs: [ctx.center.name, 'درخواست‌ها', 'کد QR'], head: '<link rel="stylesheet" href="/assets/css/print.css?v=1.0.0" media="print">' });
}

/* --------------------------------- monitor -------------------------------- */

function monitor(ctx, rows) {
  const list = (rows || []).map((s) => {
    const idle = Math.round((Date.now() - new Date(String(s.last_activity_at).replace(' ', 'T') + 'Z').getTime()) / 1000);
    const tone = idle > 120 ? 'amber' : 'ok';
    const flags = ids.parseJsonSafe(s.flags, []) || [];
    const pct = s.total_items ? (s.items_asked / s.total_items) * 100 : Math.min(95, s.items_asked * 2.4);
    return `<tr data-session="${s.id}">
      <td><a href="/center/monitor/${s.id}"><b>${e(s.first_name + ' ' + s.last_name)}</b></a><br><small class="mut mono">${e(s.code)}</small></td>
      <td>${e(s.test_name)}<br><small class="mut">${s.mode === 'fixed_full' ? 'کامل' : s.mode === 'fixed' ? 'ثابت' : 'تطبیقی'}</small></td>
      <td style="min-width:150px">${L.progress(pct, tone, ids.toFaDigits(s.items_asked) + ' پرسش')}<small class="mut">سقف ${ids.toFaDigits(s.max_items || 0)}</small></td>
      <td class="ta-c">${ids.toFaDigits(Number(s.ev) || 0)}</td>
      <td class="ta-c"><span class="live-dot ${tone}"></span>${ids.toFaDigits(idle)} ثانیه</td>
      <td class="ta-c">${ids.toFaDigits(Math.round((s.duration_ms || 0) / 60000))} دقیقه</td>
      <td>${flags.length ? L.badge(flags.length + ' پرچم', 'red') : '<span class="mut">سالم</span>'}</td>
      <td class="ta-l">${L.button('جزئیات', '/center/monitor/' + s.id, { small: true, kind: 'ghost' })}
        ${L.button('خاتمه', '/center/sessions/' + s.id + '/terminate', { small: true, kind: 'danger', method: 'post', csrf: ctx.csrf, onclick: 'return confirm("جلسه بسته و نتیجه غیرقابل‌استخراج می‌شود. مطمئنید؟")' })}</td>
    </tr>`;
  }).join('');
  const content = `
  <div class="livebar"><span class="live-dot ok"></span> پایش زنده — هر ۵ ثانیه تازه می‌شود
    <button class="btn sm ghost" data-refresh-now>همین حالا</button></div>
  ${list ? `<div class="tw"><table class="tb" id="live-table"><thead><tr><th>مراجع</th><th>آزمون</th><th>پیشرفت</th><th class="ta-c">رویداد</th><th class="ta-c">بی‌فعالیت</th><th class="ta-c">مدت</th><th>وضعیت</th><th></th></tr></thead><tbody>${list}</tbody></table></div>`
    : L.empty('در این لحظه جلسه‌ای در جریان نیست. صفحه باز بماند، به‌محض شروع جلسه پر می‌شود.')}
  ${L.modal('m-session', 'جزئیات جلسه', '<div data-modal-body></div>', { wide: true })}`;
  return L.page(ctx, { heading: 'پایش زنده جلسات', content, wide: true, scripts: ['<script>window.__live=1;</script>'], breadcrumbs: [ctx.center.name, 'پایش'] });
}

function sessionDetail(ctx, d) {
  const s = d.s;
  const ev = d.events || [];
  const SEV = { 1: 'gray', 2: 'blue', 3: 'amber', 4: 'orange', 5: 'red' };
  const items = d.items || [];
  const rt = items.map((i) => Number(i.rt_ms) || 0);
  const mean = rt.length ? ids.mean(rt) : 0;
  const sd = rt.length > 1 ? ids.sd(rt) : 0;
  const kTimes = items.map((i, idx) => (sd > 0 && (Number(i.rt_ms) - mean) / sd < -1.6 ? idx : -1)).filter((i) => i >= 0);
  const content = `
<div class="sess-head">
  <div>
    <h2>${e(s.first_name + ' ' + s.last_name)} <span class="mut sm">· ${e(s.code)}</span></h2>
    <p class="mut">${e(s.test_name)} — ${s.mode === 'fixed_full' ? 'کامل ۲۴۰ پرسش' : s.mode === 'fixed' ? 'کوتاه ثابت' : 'تطبیقی'} · شروع ${e(ids.faDateTime(String(s.started_at)))}</p>
  </div>
  <div>${L.statusBadge(s.status)} ${s.integrity_verdict ? L.statusBadge(s.integrity_verdict) : ''}</div>
</div>
${s.status === 'started' ? L.alertBox('live', 'این جلسه هنوز باز است', 'می‌توانید برای جلوگیری از نتیجه مخدوش، جلسه را خاتمه دهید؛ پاسخ‌های ثبت‌شده می‌ماند اما گزارش تنظیم نمی‌شود.',
    [L.button('خاتمه جلسه', '/center/sessions/' + s.id + '/terminate', { kind: 'danger', method: 'post', csrf: ctx.csrf })]) : ''}
<div class="tiles">
  ${L.statTile({ label: 'پاسخ‌ها', value: ids.toFaDigits(s.items_asked) })}
  ${L.statTile({ label: 'میانگین زمان پاسخ', value: ids.toFaDigits(Math.round(mean / 100) / 10), unit: 'ثانیه' })}
  ${L.statTile({ label: 'پاسخ‌های غیرممکناً سریع', value: ids.toFaDigits(kTimes.length), tone: kTimes.length > 2 ? 'red' : '' })}
  ${L.statTile({ label: 'امتیاز یکپارچگی', value: T(s.integrity_score), tone: s.integrity_score >= 75 ? 'ok' : s.integrity_score >= 50 ? 'amber' : 'red' })}
  ${L.statTile({ label: 'امتیاز اعتبار', value: T(s.validity_score) })}
  ${L.statTile({ label: 'رویدادها', value: ids.toFaDigits(ev.length) })}
</div>
<div class="cols">
  ${L.card('رویدادهای رفتاری', L.table([
    { t: 'زمان', render: (x) => e(ids.faTime(String(x.created_at))) },
    { t: 'نوع', render: (x) => `<b>${e(x.type.replace(/_/g, ' '))}</b>` },
    { t: 'شدت', render: (x) => L.badge(['—', 'ناچیز', 'معمولی', 'توجه', 'جدی', 'بحرانی'][x.severity] || x.severity, SEV[x.severity] || 'gray') },
    { t: 'سوال', align: 'c', render: (x) => ids.toFaDigits(Number(x.seq) + 1) },
    { t: 'جزئیات', render: (x) => `<code class="j">${e(JSON.stringify(ids.parseJsonSafe(x.meta, {})))}</code>` }
  ], ev, { emptyText: 'هیچ رویداد غیرعادی ثبت نشده است.', dense: true }) )}
  ${L.card('پاسخ‌ها', `<div class="answers">${items.map((i) => {
      const fast = sd > 0 && (Number(i.rt_ms) - mean) / sd < -1.6;
      return `<span class="ans ${fast ? 'fast' : ''}" title="${e(i.item_code)} · ${ids.toFaDigits(Math.round((Number(i.rt_ms) || 0) / 100) / 10)} ثانیه">${ids.toFaDigits((Number(i.value) || 0) + 1)}</span>`;
    }).join('')}</div><p class="mut sm">هر خانه یک پاسخ (۱=کاملاً خلاف تا ۵=کاملاً درست). خانه‌های قرمز از نظر زمان غیرمعمول‌اند.</p>`)}
</div>
${L.card('اطلاعات فنی جلسه', L.kv([
  ['IP', `<span class="mono">${e(s.ip || '—')}</span>`],
  ['کاربر‌عامل', `<code class="j">${e(ids.truncate(s.ua || '—', 120))}</code>`],
  ['اثر انگشت دستگاه', `<span class="mono">${e(ids.truncate(s.device_fp || '—', 24))}</span>`],
  ['صفحه', JSON.stringify(ids.parseJsonSafe(s.screen, {}) || {})],
  ['منطقه زمانی', ids.toFaDigits(-((Number(s.tz_offset) || 0) / 60)) + ' ساعت'],
  ['ادامه‌ها', ids.toFaDigits(s.resumed_count || 0) + ' بار'],
  ['ریزش', ids.toFaDigits(s.drop_count || 0) + ' بار'],
  ['بسته‌شدن', ids.toFaDigits(s.tab_close_count || 0) + ' بار'],
  ['دلیل خاتمه', e(s.termination_reason || '—')],
  ['پرچم‌ها', (ids.parseJsonSafe(s.flags, []) || []).map((f) => L.badge(f, 'red')).join(' ') || '—']
]))}`;
  return L.page(ctx, { heading: 'جزئیات جلسه', content, wide: true, back: '/center/monitor', breadcrumbs: [ctx.center.name, 'پایش', s.code] });
}

/* ---------------------------------- staff --------------------------------- */

function staff(ctx, rows) {
  const content = `
  ${L.card('کاربران مرکز', L.table([
    { t: 'نام', render: (u) => `<b>${e(u.name)}</b><br><small class="mut mono">@${e(u.username)}</small>` },
    { t: 'نقش', render: (u) => L.badge({ receptionist: 'منشی', psychologist: 'روان‌شناس', center_owner: 'مدیر مرکز' }[u.role] || u.role, u.role === 'center_owner' ? 'blue' : 'gray') },
    { t: 'ایمیل', key: 'email' },
    { t: 'وضعیت', render: (u) => L.statusBadge(u.status) },
    { t: 'آخرین ورود', render: (u) => (u.last_login_at ? e(ids.faRelative(String(u.last_login_at))) : '<span class="mut">هرگز</span>') },
    { t: '', render: (u) => (u.role === 'center_owner' ? '<span class="mut">مالک مرکز</span>'
      : `${L.button(u.status === 'active' ? 'غیرفعال کردن' : 'فعال کردن', '/center/staff/' + u.id + '/toggle', { small: true, kind: 'ghost', method: 'post', csrf: ctx.csrf })}
         <button class="btn sm ghost" data-reset="${u.id}" data-name="${e(u.name)}">بازنشانی رمز</button>`) }
  ], rows, { emptyText: 'جز شما کاربر دیگری در این مرکز نیست.' }) )}
  <div class="cols2">
    ${L.card('افزودن کاربر', L.form('/center/staff', [
      { name: 'name', label: 'نام و نام خانوادگی', required: true },
      { name: 'username', label: 'نام کاربری', required: true, hint: 'حرف انگلیسی کوچک، عدد، نقطه یا خط تیره (۳ تا ۳۲ نویسه)' },
      { name: 'email', label: 'ایمیل', type: 'email' },
      { name: 'role', label: 'نقش', type: 'select', required: true, value: 'receptionist', options: [{ v: 'receptionist', t: 'منشی — ثبت مراجع و صدور کد QR' }, { v: 'psychologist', t: 'روان‌شناس — دسترسی به گزارش و پایش' }] },
      { name: 'password', label: 'رمز اولیه', type: 'password', required: true, hint: 'به‌زودی از کاربر بخواهید عوض کند' }
    ], { csrf: ctx.csrf, submit: '<button class="btn primary" type="submit">افزودن</button>' }) )}
    ${L.card('درباره سطح دسترسی', `<ul class="rules-list">
      <li><b>منشی</b> فقط مراجع و درخواست ارزیابی می‌سازد و کد QR چاپ می‌کند؛ متن گزارش را نمی‌بیند.</li>
      <li><b>روان‌شناس</b> گزارش‌ها را بررسی، تأیید یا برگشت می‌زند و پایش زنده را می‌بیند.</li>
      <li><b>مدیر مرکز</b> علاوه بر موارد بالا، تنظیمات، اشتراک و کاربران را اداره می‌کند.</li>
      <li>هیک سطح دسترسی از مرز مرکز عبور نمی‌کند؛ کاربر یک مرکز به پرونده مرکز دیگر دسترسی ندارد.</li>
    </ul>`) }
  </div>
  ${L.modal('m-reset', 'بازنشانی رمز عبور', `<form method="post" id="reset-form"><input type="password" name="password" required placeholder="رمز تازه (حداقل ۸ نویسه)">
    <p class="mut sm">همه نشست‌های فعال آن کاربر بلافاصله باطل می‌شود.</p></form>`, { foot: '<button class="btn primary" type="submit" form="reset-form">ثبت</button>' })}`;
  return L.page(ctx, { heading: 'کاربران مرکز', content, scripts: [`<script>window.__staffCsrf=${JSON.stringify(ctx.csrf || '')};</script>`], breadcrumbs: [ctx.center.name, 'کاربران'] });
}

/* --------------------------------- billing -------------------------------- */

function billing(ctx, d) {
  const sub = d.sub || {};
  const feats = ids.parseJsonSafe(sub.features, {}) || {};
  const price = Number(sub.price_minor || sub.price_paid_minor || 0);
  const content = `
<div class="plan-hero">
  <div>
    <span class="plan-badge">${e(sub.plan_name || 'بدون اشتراک')}</span>
    <h2>${ids.faPrice(price)} <small>تومان ${sub.billing_period === 'year' ? 'سالانه' : 'ماهانه'}</small></h2>
    <p class="mut">${sub.expires_at ? `اعتبار تا ${e(ids.faDate(String(sub.expires_at).slice(0, 10)))} (${ids.toFaDigits(Math.max(0, Math.round((new Date(String(sub.expires_at).replace(' ', 'T') + 'Z') - Date.now()) / 86400000)))} روز مانده)` : 'اشتراک فعالی ثبت نشده است.'}</p>
  </div>
  <div class="plan-actions">${L.button('تمدید یا ارتقا', '/center/plans', { kind: 'primary', icon: 'spark' })}${L.button('درخواست فاکتور', '/center/billing/invoice', { kind: 'ghost', icon: 'file' })}</div>
</div>
<div class="cols2">
  ${L.card('سقف‌های این اشتراک', L.kv([
    ['ارزیابی در ماه', ids.toFaDigits(sub.max_assessments_per_month || 0) + ' مورد'],
    ['پرونده مراجع', ids.toFaDigits(sub.max_clients_total || 0) + ' (کل) · ' + ids.toFaDigits(sub.max_clients_per_month || 0) + ' در ماه'],
    ['اجرای همزمان', ids.toFaDigits(sub.max_concurrent_sessions || 0) + ' جلسه'],
    ['کاربران', ids.toFaDigits(sub.staff_seats || 0) + ' صندلی'],
    ['سقف پرسش', sub.max_items_cap ? ids.toFaDigits(sub.max_items_cap) + ' پرسش' : 'نامحدود'],
    ['اجرای تطبیقی', sub.allow_adaptive ? L.badge('فعال', 'ok') : L.badge('غیرفعال', 'gray')],
    ['حالت کامل ۲۴۰ پرسش', feats.fixed_full ? L.badge('فعال', 'ok') : L.badge('نیازمند ارتقا', 'amber')],
    ['گزارش تحلیلی', sub.include_reports ? L.badge('شامل', 'ok') : L.badge('—', 'gray')]
  ]) )}
  ${L.card('مصرف این دوره', L.kv([
    ['ارزیابی مصرف‌شده', ids.toFaDigits((d.usage || {}).assessments || 0)],
    ['گزارش‌های صادرشده', ids.toFaDigits((d.usage || {}).reports || 0)],
    ['پیامک', ids.toFaDigits((d.usage || {}).sms || 0)],
    ['مراجعان', ids.toFaDigits((d.totals || {}).clients || 0)],
    ['جلسه امروز', ids.toFaDigits((d.totals || {}).sessions_today || 0)]
  ])) }
</div>
${L.card('فاکتورها', L.table([
  { t: 'شماره', key: 'number' },
  { t: 'تاریخ', render: (i) => e(i.issue_date ? ids.faDate(String(i.issue_date)) : '—') },
  { t: 'مبلغ', align: 'c', render: (i) => ids.faPrice(Number(i.amount_minor) - Number(i.discount_minor || 0)) },
  { t: 'مهلت', render: (i) => e(i.due_at ? ids.faDateShort(String(i.due_at)) : '—') },
  { t: 'وضعیت', render: (i) => L.statusBadge(i.status) },
  { t: '', render: (i) => (i.status === 'unpaid' ? L.button('پرداخت', '/center/billing/pay/' + i.id, { small: true, kind: 'primary' }) : '') }
], d.invoices, { emptyText: 'فاکتوری صادر نشده است.' }) )}
${L.card('تاریخچه اشتراک', L.table([
  { t: 'برنامه', key: 'plan_name' },
  { t: 'شروع', render: (s) => e(ids.faDate(String(s.starts_at))) },
  { t: 'پایان', render: (s) => e(ids.faDate(String(s.expires_at))) },
  { t: 'وضعیت', render: (s) => L.statusBadge(s.status) },
  { t: 'مبلغ پرداختی', align: 'c', render: (s) => ids.faPrice(Number(s.price_paid_minor || 0)) }
], d.history, { emptyText: '—' }))}`;
  return L.page(ctx, { heading: 'اشتراک و صورتحساب', content, back: '/center', breadcrumbs: [ctx.center.name, 'اشتراک'] });
}

/* --------------------------------- settings ------------------------------- */

function settings(ctx, c) {
  const st = ids.parseJsonSafe(c && c.settings, {}) || {};
  const ac = st.anticheat || {};
  const content = `
${L.form('/center/settings', [
  { name: 'name', label: 'نام نمایشی مرکز', value: c.name },
  { name: 'city', label: 'شهر', value: c.city },
  { name: 'phone', label: 'تلفن تماس', value: c.phone },
  { name: 'address', label: 'نشانی', value: c.address, wide: true },
  { name: 'welcome_text', label: 'متن خوش‌آمد مراجع', type: 'textarea', rows: 2, value: st.welcome_text || '' },
  { name: 'logo_url', label: 'نشانی لوگو', type: 'url', value: c.logo_url || '' },
  { name: 'release_mode', label: 'انتشار گزارش', type: 'select', value: st.release_mode || 'review', options: [{ v: 'review', t: 'پس از تأیید روان‌شناس (پیش‌فرض)' }, { v: 'auto', t: 'خودکار، وقتی یکپارچگی و اعتبار قابل اتکا باشد' }] },
  { name: 'consent_text', label: 'متن رضایت‌نامه (اختیاری)', type: 'textarea', rows: 5, value: st.consent_text || '', wide: true, hint: 'خالی بگذارید تا متن استاندارد سامانه نمایش داده شود.' }
], { csrf: ctx.csrf, submit: '<span></span>' })}
<div class="cols2">
  ${L.card('کنترل یکپارچگی اجرا', `<form method="post" action="/center/settings" class="form">${L.hiddenCsrf(ctx.csrf)}
    ${L.field({ name: 'fullscreen', label: 'حالت تمام‌صفحه اجباری', type: 'checkbox', value: ac.fullscreenRequired !== false, hint: 'خروج از تمام‌صفحه ثبت و پس از حد مجاز، جلسه خاتمه می‌یابد' })}
    ${L.field({ name: 'block_copy', label: 'جلوگیری از کپی و چسباندن', type: 'checkbox', value: ac.blockCopyPaste !== false })}
    ${L.field({ name: 'watermark', label: 'واترمارک روی گزارش چاپی', type: 'checkbox', value: ac.watermark !== false })}
    ${L.field({ name: 'require_national', label: 'درخواست ۴ رقم آخر کد ملی هنگام ورود', type: 'checkbox', value: !!st.require_national, hint: 'جلوگیری از پاسخ‌گویی فرد دیگر به جای مراجع' })}
    ${L.field({ name: 'max_tab_out', label: 'حداکثر زمان ترک صفحه (ثانیه)', type: 'number', min: 0, max: 300, value: ac.maxTabOutSeconds || 20 })}
    ${L.field({ name: 'max_fs_exit', label: 'حداکثر خروج از تمام‌صفحه', type: 'number', min: 1, max: 10, value: ac.maxFullscreenExits || 3 })}
    ${L.field({ name: 'min_render_ms', label: 'حداقل زمان نمایش هر پرسش (میلی‌ثانیه)', type: 'number', min: 300, max: 8000, value: ac.minRenderMs || 900 })}
    ${L.field({ name: 'item_cap', label: 'سقف پرسش برای این مرکز (۰ = سقف اشتراک)', type: 'number', min: 0, max: 295, value: st.item_cap || 0 })}
    <div class="form-a"><button class="btn primary" type="submit">ذخیره تنظیمات</button></div>
  </form>`) }
  ${L.card('شناسه و اتصال', L.kv([
    ['شناسه مرکز', `<span class="mono">${e(c.id)}</span>`],
    ['نشانی عمومی', `<a class="mono" href="/c/${e(c.slug)}" target="_blank" rel="noopener">${e((config.app.baseUrl || '') + '/c/' + c.slug)}</a>`],
    ['نشانی اسکن QR', `<code class="j">${e((config.app.baseUrl || '') + '/p/{token}')}</code>`],
    ['وضعیت', L.statusBadge(c.status)],
    ['سازگار با هنجار', e(st.norms_key || 'iran-adult-pilot-1.0')],
    ['تاریخ راه‌اندازی', e(ids.faDate(String(c.created_at)))]
  ]) + `<p class="mut sm">برای تغییر نام کاربری یا رمز خود به صفحه «حساب من» بروید. تنظیمات سطح سامانه فقط برای مدیر پلتفرم قابل مشاهده است.</p>`)}
</div>`;
  return L.page(ctx, { heading: 'تنظیمات مرکز', content, back: '/center', wide: true, breadcrumbs: [ctx.center.name, 'تنظیمات'] });
}

/* --------------------------------- analytics ------------------------------ */

function analytics(ctx, d) {
  const rows = d.rows || [];
  const domains = rows.filter((r) => r.level === 'domain');
  const facets = rows.filter((r) => r.level === 'facet');
  const bandDist = d.bandDist || [];
  const total = Math.max(1, d.sessions || 1);
  const conv = Math.round((d.completed / total) * 100);
  const bars = (list) => list.map((r) => {
    const t = Number(r.avgT);
    const b = bandOf(bandFromT(t));
    return `<div class="bar-row">
      <span class="bar-l" title="${e(DOMAIN_FA[r.param] || facetName(r.param))}">${e((DOMAIN_FA[r.param] || facetName(r.param)).slice(0, 26))}</span>
      <span class="bar-t"><i style="width:${ids.clamp(((t - 20) / 60) * 100, 2, 100)}%;background:${bandColor(b.tone)}"></i></span>
      <b>${T(r.avgT)}</b><small class="mut">${ids.toFaDigits(r.n)} نفر</small>
    </div>`;
  }).join('');
  const distByParam = {};
  bandDist.forEach((b) => { (distByParam[b.param] = distByParam[b.param] || []).push(b); });
  const stacked = Object.keys(distByParam).map((p) => {
    const list = distByParam[p];
    const sum = list.reduce((a, x) => a + Number(x.n), 0) || 1;
    return `<div class="stack-row"><span>${e(DOMAIN_FA[p] || facetName(p))}</span><div class="stack">
      ${list.map((x) => `<i style="flex:${Number(x.n)};background:${bandColor(bandOf(x.band).tone)}" title="${e(bandOf(x.band).label)}: ${ids.toFaDigits(x.n)}"></i>`).join('')}
    </div><small class="mut">${ids.toFaDigits(sum)}</small></div>`;
  }).join('');
  const content = `
<div class="tiles">
  ${L.statTile({ label: 'جلسات ' + ids.toFaDigits(d.days) + ' روز', value: ids.toFaDigits(d.sessions) })}
  ${L.statTile({ label: 'نرخ تکمیل', value: ids.toFaDigits(conv), unit: '٪', tone: conv > 80 ? 'ok' : conv > 60 ? 'amber' : 'red' })}
  ${L.statTile({ label: 'میانگین زمان', value: ids.toFaDigits(Math.round((d.avgDur || 0) / 60000)), unit: 'دقیقه' })}
  ${L.statTile({ label: 'گزارش‌های نامعتبر', value: ids.toFaDigits((d.verdicts || []).filter((v) => v.v === 'INVALID').reduce((a, x) => a + Number(x.n), 0)), tone: 'red' })}
</div>
<div class="cols2">
  ${L.card('میانگین پنج بُعد', bars(domains) || '<p class="mut">داده‌ای نیست.</p>')}
  ${L.card('توزیع بازه‌ها', (stacked || '<p class="mut">داده‌ای نیست.</p>') + `<div class="legend">${(meta.BANDS || []).map((b) => `<span><i style="background:${bandColor(b.tone)}"></i>${e(b.label)}</span>`).join('')}</div>`)}
</div>
${L.card('جزئی‌ترین لایه: ۳۰ زیرمقیاس', `<div class="facets">${bars(facets) || '<p class="mut">داده‌ای نیست.</p>'}</div>`)}
${L.card('وضعیت یکپارچگی جلسه‌ها', L.table([
  { t: 'حکم', render: (v) => L.statusBadge(v.v) },
  { t: 'تعداد', align: 'c', render: (v) => ids.toFaDigits(v.n) },
  { t: 'سهم', render: (v) => L.progress((Number(v.n) / total) * 100, v.v === 'INVALID' ? 'bad' : v.v === 'QUESTIONABLE' ? 'warn' : 'ok') }
], d.verdicts || [], { emptyText: 'هنوز جلسه‌ای با حکم ثبت نشده است.' }))}
<p class="mut sm">برای مقایسه دو مراجع یا دو بازه زمانی، از خروجی CSV در بخش مراجعان استفاده کنید.</p>`;
  return L.page(ctx, {
    heading: 'تحلیل‌های مرکز', sub: 'پنجره زمانی: ' + ids.toFaDigits(d.days) + ' روز', content, wide: true,
    actions: [{ v: 30 }, { v: 90 }, { v: 180 }, { v: 365 }].map((o) => `<a class="btn sm ${Number(ctx.query.days || 180) === o.v ? 'primary' : 'ghost'}" href="?days=${o.v}">${ids.toFaDigits(o.v)} روز</a>`),
    breadcrumbs: [ctx.center.name, 'تحلیل']
  });
}

function facetName(code) {
  const f = meta.FACETS_BY_CODE ? meta.FACETS_BY_CODE[code] : null;
  if (f) return f.name;
  for (const d of meta.DOMAINS) { const x = d.facets.find((fc) => d.code + fc.num === String(code).replace(/\D/g, '') || fc.code === code); if (x) return x.name; }
  return String(code);
}

function bandColor(tone) {
  return {
    low: '#2f6df6', mid: '#2c9d6f', high: '#e0762f', very_high: '#c0392b', very_low: '#7a5cc6',
    ok: '#2c9d6f', amber: '#d6a12b', warn: '#d6a12b', red: '#d0453c', blue: '#2f6df6', gray: '#9aa3ad', orange: '#e0653a'
  }[tone] || '#9aa3ad';
}

function progressTone(tone) {
  return tone === 'mid' ? 'ok' : tone === 'low' ? 'info' : 'warn';
}

module.exports = { dashboard, clients, clientForm, clientDetail, assignments, assignmentForm, qrPage, monitor, sessionDetail, staff, billing, settings, analytics };
