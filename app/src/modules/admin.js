'use strict';
/**
 * Platform (owner/staff) console + the plan catalog a centre can buy from.
 * Everything here is cross-tenant on purpose, so every query must carry an
 * explicit center/plan id — the tenant guard (db.tenant.*) is not used.
 */

const db = require('../core/db');
const config = require('../core/config');
const cr = require('../core/crypto');
const ids = require('../core/ids');
const logger = require('../core/logger');
const { E } = require('../core/errors');
const validate = require('../core/validate');
const L = require('../views/layout');
const tenancy = require('../services/tenancy');
const quota = require('../services/quota');
const migrate = require('../core/migrate');
const jobs = require('../services/jobs');

const e = ids.escapeHtml;
const OWNER = ['platform_owner'];
const STAFF = ['platform_owner', 'platform_staff'];

/* --------------------------------- catalog -------------------------------- */

async function catalog(ctx) {
  const plans = await db.all('SELECT * FROM plans WHERE status <> ? ORDER BY sort, price_minor', ['archived']);
  const sub = await quota.currentSubscription(ctx.scope);
  const usage = await quota.usageMap(ctx.scope);
  const rows = plans.map((p) => {
    const f = ids.parseJsonSafe(p.features, {}) || {};
    const mine = sub && sub.plan_code === p.code;
    return `<tr class="${mine ? 'row-on' : ''}">
      <td><b>${e(p.name)}</b>${mine ? ' ' + L.badge('اشتراک فعلی', 'blue') : ''}<br><small class="mut">${e(p.description || '')}</small></td>
      <td class="ta-c">${p.price_minor ? ids.faPrice(p.price_minor) : '<span class="mut">رایگان</span>'}<br><small class="mut">${p.billing_period === 'year' ? 'سالانه' : 'ماهانه'}</small></td>
      <td class="ta-c">${ids.toFaDigits(p.max_assessments_per_month)}</td>
      <td class="ta-c">${ids.toFaDigits(p.max_clients_total || 0)}<br><small class="mut">+${ids.toFaDigits(p.max_clients_per_month)}/ماه</small></td>
      <td class="ta-c">${ids.toFaDigits(p.staff_seats)}</td>
      <td class="ta-c">${p.max_items_cap ? ids.toFaDigits(p.max_items_cap) : 'نامحدود'}</td>
      <td>${f.fixed_full ? L.badge('دارد', 'ok') : L.badge('—', 'gray')}</td>
      <td>${p.allow_adaptive ? L.badge('دارد', 'ok') : L.badge('—', 'gray')}</td>
      <td>${p.include_reports ? L.badge('دارد', 'ok') : L.badge('—', 'gray')}</td>
      <td class="ta-l">${mine ? '<span class="mut">—</span>' : `<form method="post" action="/center/plans/order">${L.hiddenCsrf(ctx.csrf)}<input type="hidden" name="plan_id" value="${p.id}"><input type="hidden" name="months" value="1"><button class="btn sm primary" type="submit">انتخاب</button></form>`}</td>
    </tr>`;
  }).join('');
  const content = `
  ${L.alertBox('blue', 'چطور تغییر می‌دهید', 'با انتخاب یک بسته، فاکتور انتقال/تمدید ساخته می‌شود. پس از واریز و تأیید پشتیبانی، اشتراک تازه فعال می‌شود — تا آن زمان بسته فعلی شما کار می‌کند.')}
  <div class="tw"><table class="tb"><thead><tr><th>بسته</th><th class="ta-c">قیمت</th><th class="ta-c">ارزیابی/ماه</th><th class="ta-c">پرونده</th><th class="ta-c">کاربر</th><th class="ta-c">سقف پرسش</th><th>فرم کامل ۲۴۰</th><th>تطبیقی</th><th>گزارش</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
  ${L.card('مصرف دوره جاری', L.kv([['ارزیابی انجام‌شده', ids.toFaDigits(usage.assessments || 0)], ['گزارش', ids.toFaDigits(usage.reports || 0)], ['پیامک', ids.toFaDigits(usage.sms || 0)]]))}`;
  return L.page(ctx, { heading: 'بسته‌ها و اشتراک', content, wide: true, back: '/center/billing', breadcrumbs: [ctx.center.name, 'اشتراک', 'بسته‌ها'] });
}

async function order(ctx) {
  const b = validate(ctx.body, {
    plan_id: { type: 'int', required: true, min: 1 },
    months: { type: 'int', min: 1, max: 24, default: 1 },
    note: { type: 'text', max: 400, default: '' }
  });
  const p = await db.one('SELECT * FROM plans WHERE id = ? AND status = ?', [b.plan_id, 'active']);
  if (!p) throw E.notFound('این بسته در دسترس نیست.');
  const sub = await quota.currentSubscription(ctx.scope);
  const months = p.billing_period === 'year' ? b.months * 12 : b.months;
  const amount = Number(p.price_minor) * (p.billing_period === 'year' ? months / 12 : months) + (sub ? 0 : Number(p.setup_minor || 0));
  const now = new Date();
  const start = ids.sqlDate(now);
  const end = ids.sqlDate(new Date(now.getTime() + months * 30.44 * 86400000));
  const number = 'INV-' + String(now.getFullYear()).slice(2) + ids.toEnDigits(String(now.getMonth() + 1).padStart(2, '0')) + '-' + ids.code('', 5);
  const id = await db.tx(async (t) => {
    const sid = await t.insert('subscriptions', {
      center_id: ctx.scope, plan_id: p.id, starts_at: start, expires_at: end, status: 'pending',
      seats: p.staff_seats, quota_assessments: p.max_assessments_per_month, price_paid_minor: amount, auto_renew: 0,
      notes: ids.truncate(b.note, 380), created_at: start
    });
    const iid = await t.insert('invoices', {
      number, center_id: ctx.scope, subscription_id: sid, plan_id: p.id, amount_minor: Math.round(amount),
      currency: p.currency || 'IRT', status: 'unpaid', issue_date: start.slice(0, 10),
      due_at: ids.sqlDate(new Date(now.getTime() + 72 * 3600000)), note: `${p.name} — ${ids.toFaDigits(months)} ماه`, created_at: start
    });
    await t.insert('subscription_events', {
      center_id: ctx.scope, subscription_id: sid, kind: 'order', type: 'order', from_code: sub ? sub.plan_code : null, to_code: p.code,
      amount_minor: Math.round(amount), meta: JSON.stringify({ months }), created_at: start
    });
    await t.insert('notifications', {
      center_id: null, to_type: 'platform', to: 'billing', channel: 'inbox', template: 'billing.order',
      subject: 'فاکتور تازه: ' + number, body: `${ctx.center.name} بسته ${p.name} را برای ${ids.toFaDigits(months)} ماه انتخاب کرد.`,
      payload: JSON.stringify({ invoice: number, center: ctx.scope }), status: 'pending', created_at: start
    });
    return iid;
  });
  await tenancy.audit(ctx, 'billing.order', { type: 'invoice', id }, { plan: p.code, months, amount });
  ctx.flash = { type: 'ok', text: 'فاکتور ساخته شد. راهنمای واریز در صفحه بعد آمده است.', link: '/center/plans/invoice/' + number, linkText: 'مشاهده فاکتور' };
  return ctx.redirect('/center/plans/invoice/' + number);
}

async function invoicePage(ctx) {
  const number = String(ctx.params.number || '');
  const inv = await db.tenant.one(ctx.scope, 'SELECT i.*, p.name AS plan_name, p.billing_period FROM invoices i LEFT JOIN plans p ON p.id = i.plan_id WHERE i.center_id = ? AND i.number = ?', [ctx.scope, number]);
  if (!inv) throw E.notFound('فاکتور یافت نشد.');
  const pay = config.payment || {};
  const content = L.card('فاکتور ' + inv.number, `
  ${L.kv([
    ['بسته', e(inv.plan_name || '—')],
    ['مبلغ', `<b>${ids.faPrice(inv.amount_minor - (inv.discount_minor || 0))}</b>`],
    ['صادر', e(ids.faDate(String(inv.issue_date || inv.created_at)))],
    ['مهلت', inv.due_at ? e(ids.faDate(String(inv.due_at))) : '—'],
    ['وضعیت', L.statusBadge(inv.status)]
  ])}
  ${inv.status === 'unpaid' ? `<div class="paybox">
    <p>مبلغ را به حساب زیر واریز و شماره پیگیری (۱۰ رقم) را از طریق پشتیبانی ارسال کنید. پس از تأیید، بسته فعال می‌شود.</p>
    ${L.kv([['صاحب حساب', e(pay.account_name || '—')], ['شماره حساب', `<span class="mono">${e(pay.account_number || '—')}</span>`], ['شماره شبا', `<span class="mono">${e(pay.iban || '—')}</span>`], ['کد پیگیری فاکتور', `<b class="mono">${e(inv.number)}</b>`]])}
    <p class="mut sm">اگر درگاه پرداخت آنلاین فعال باشد، لینک پرداخت در همین صفحه ظاهر می‌شود. در حالت فعلی پرداخت دستی است و هیچ داده کارت‌داری ذخیره نمی‌شود.</p>
  </div>` : L.alertBox('ok', 'پرداخت تأیید شد', `این فاکتور در ${e(ids.faDateTime(String(inv.paid_at)))} تسویه شده است.`)}`);
  return L.page(ctx, { heading: 'فاکتور', content, back: '/center/billing', breadcrumbs: [ctx.center.name, 'اشتراک', inv.number] });
}

/* --------------------------------- admin ---------------------------------- */

async function dashboard(ctx) {
  const [centers, active, today, weekSessions, pending, revenue, openInvoices, jobsDue] = await Promise.all([
    db.count('SELECT COUNT(*) AS c FROM centers WHERE deleted_at IS NULL'),
    db.count("SELECT COUNT(*) AS c FROM centers WHERE status = 'active' AND deleted_at IS NULL"),
    db.count('SELECT COUNT(*) AS c FROM assessment_sessions WHERE started_at > CURDATE()'),
    db.count('SELECT COUNT(*) AS c FROM assessment_sessions WHERE started_at > DATE_SUB(NOW(), INTERVAL 7 DAY)'),
    db.count("SELECT COUNT(*) AS c FROM invoices WHERE status = 'unpaid'"),
    db.value("SELECT COALESCE(SUM(amount_minor - discount_minor),0) FROM invoices WHERE status = 'paid'"),
    db.all("SELECT i.number, i.amount_minor, c.name, i.due_at, p.name AS plan FROM invoices i JOIN centers c ON c.id = i.center_id LEFT JOIN plans p ON p.id = i.plan_id WHERE i.status = 'unpaid' ORDER BY i.due_at LIMIT 12"),
    db.count("SELECT COUNT(*) AS c FROM jobs WHERE status = 'queued' AND run_at <= NOW()")
  ]);
  const growth = await db.all('SELECT DATE(created_at) d, COUNT(*) n FROM centers WHERE created_at > DATE_SUB(NOW(), INTERVAL 60 DAY) GROUP BY DATE(created_at) ORDER BY d');
  const top = await db.all(`SELECT c.name, c.slug, COUNT(s.id) AS n FROM centers c JOIN assessment_sessions s ON s.center_id = c.id WHERE s.started_at > DATE_SUB(NOW(), INTERVAL 30 DAY) GROUP BY c.id ORDER BY n DESC LIMIT 8`);
  const content = `
  <div class="tiles">
    ${L.statTile({ label: 'مراکز', value: ids.toFaDigits(centers), hint: ids.toFaDigits(active) + ' فعال' })}
    ${L.statTile({ label: 'جلسه امروز', value: ids.toFaDigits(today), hint: ids.toFaDigits(weekSessions) + ' در ۷ روز' })}
    ${L.statTile({ label: 'فاکتور باز', value: ids.toFaDigits(pending), tone: pending ? 'amber' : '' })}
    ${L.statTile({ label: 'درآمد تأییدشده', value: ids.faPrice(revenue || 0) })}
    ${L.statTile({ label: 'کار صف', value: ids.toFaDigits(jobsDue), tone: jobsDue > 20 ? 'amber' : '' })}
  </div>
  <div class="cols">
    ${L.card('مراکز پرکاربرد (۳۰ روز)', L.table([{ t: 'مرکز', key: 'name', render: (r) => `<a href="/platform/centers/${e(r.slug)}">${e(r.name)}</a>` }, { t: 'جلسه', align: 'c', render: (r) => ids.toFaDigits(r.n) }], top, { emptyText: 'هنوز جلسه‌ای ثبت نشده.' }))}
    ${L.card('فاکتورهای باز', L.table([
      { t: 'شماره', render: (r) => `<span class="mono">${e(r.number)}</span>` },
      { t: 'مرکز', key: 'name' }, { t: 'بسته', key: 'plan' },
      { t: 'مبلغ', align: 'c', render: (r) => ids.faPrice(r.amount_minor) },
      { t: 'مهلت', render: (r) => (r.due_at ? e(ids.faDateShort(String(r.due_at))) : '—') },
      { t: '', render: (r) => `<form method="post" action="/platform/invoices/paid">${L.hiddenCsrf(ctx.csrf)}<input type="hidden" name="number" value="${e(r.number)}"><button class="btn sm primary" type="submit">تأیید پرداخت</button></form>` }
    ], openInvoices, { emptyText: 'فاکتور باز نداریم.' }))}
  </div>
  ${L.card('افزایش مرکز در ۶۰ روز', `<div class="spark">${spark(growth.map((g) => Number(g.n)))}</div>`)}
  ${L.card('دسترسی سریع', `<div class="btnrow">
    ${L.button('همه مراکز', '/platform/centers', { kind: 'ghost', icon: 'users' })}
    ${L.button('بسته‌ها', '/platform/plans', { kind: 'ghost', icon: 'card' })}
    ${L.button('آزمون‌ها', '/platform/tests', { kind: 'ghost', icon: 'book' })}
    ${L.button('سیاهه اعمال', '/platform/audit', { kind: 'ghost', icon: 'list' })}
    ${L.button('صف کارها', '/platform/jobs', { kind: 'ghost', icon: 'pulse' })}
    ${L.button('سامانه', '/platform/system', { kind: 'ghost', icon: 'gear' })}
    ${L.button('کاربران پلتفرم', '/platform/users', { kind: 'ghost', icon: 'platform' })}
  </div>`)}`;
  return L.page(ctx, { heading: 'پلتفرم', sub: 'کنترل کل سامانه', content, wide: true, actions: [L.button('مرکز تازه', '/platform/centers/new', { kind: 'primary', icon: 'plus' })], breadcrumbs: ['پلتفرم', 'داشبورد'] });
}

function spark(vals) {
  if (!vals.length) return '<span class="mut">داده‌ای نیست</span>';
  const max = Math.max(1, Math.max.apply(null, vals));
  return vals.map((v) => `<i style="height:${Math.max(3, (v / max) * 34)}px"></i>`).join('');
}

async function centerList(ctx) {
  const q = (ctx.query.q || '').trim();
  const where = ['deleted_at IS NULL'];
  const params = [];
  if (q) { where.push('(name LIKE ? OR slug = ? OR code = ? OR phone = ?)'); params.push(`%${q}%`, q, q, q); }
  if (ctx.query.status) { where.push('status = ?'); params.push(ctx.query.status); }
  const page = Math.max(1, parseInt(ctx.query.page || '1', 10) || 1);
  const per = 25;
  const total = await db.count(`SELECT COUNT(*) AS c FROM centers WHERE ${where.join(' AND ')}`, params);
  const rows = await db.all(`SELECT * FROM centers WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ${per} OFFSET ${(page - 1) * per}`, params);
  const stats = await db.all(`SELECT center_id, COUNT(*) n, MAX(started_at) last FROM assessment_sessions WHERE center_id IN (${rows.map(() => '?').join(',') || '0'}) GROUP BY center_id`, rows.map((r) => r.id));
  rows.forEach((r) => { const s = stats.find((x) => x.center_id === r.id); r.sessions = s ? Number(s.n) : 0; r.last = s ? s.last : null; });
  const content = `
  <form class="searchf" method="get"><input name="q" value="${e(q)}" placeholder="نام، اسلاگ، کد یا تلفن"><select name="status"><option value="">همه وضعیت‌ها</option>${['trial', 'active', 'suspended', 'cancelled'].map((s) => `<option value="${s}" ${ctx.query.status === s ? 'selected' : ''}>${L.STATUS_FA[s][0]}</option>`).join('')}</select><button class="btn" type="submit">یافتن</button></form>
  ${L.table([
    { t: 'مرکز', render: (r) => `<a href="/platform/centers/${e(r.slug)}"><b>${e(r.name)}</b></a><br><small class="mut mono">${e(r.slug)} · ${e(r.code)}</small>` },
    { t: 'شهر', key: 'city' },
    { t: 'وضعیت', render: (r) => L.statusBadge(r.status) },
    { t: 'ارزیابی', align: 'c', render: (r) => ids.toFaDigits(r.sessions) },
    { t: 'آخرین جلسه', render: (r) => (r.last ? e(ids.faRelative(String(r.last))) : '<span class="mut">—</span>') },
    { t: 'تأسیس', render: (r) => e(ids.faDate(String(r.created_at))) },
    { t: '', render: (r) => L.button('ورود به‌عنوان', '/platform/impersonate/' + r.id, { small: true, kind: 'ghost', icon: 'eye' }) }
  ], rows, { emptyText: 'مرکزی با این مشخصات نیست.', pager: pageNav(page, total, per, '/platform/centers?' + (q ? 'q=' + encodeURIComponent(q) : '')) })}
  ${L.card('ساخت مرکز تازه', L.form('/platform/centers', [
    { name: 'name', label: 'نام مرکز', required: true },
    { name: 'slug', label: 'نشانی کوتاه', required: true, hint: 'حرف کوچک انگلیسی و عدد — /c/slug' },
    { name: 'city', label: 'شهر' },
    { name: 'phone', label: 'تلفن' },
    { name: 'plan_id', label: 'بسته آغازین', type: 'select', value: 1, options: [] },
    { name: 'owner_name', label: 'نام مدیر', required: true },
    { name: 'owner_username', label: 'نام کاربری مدیر', required: true },
    { name: 'owner_email', label: 'ایمیل مدیر', type: 'email' },
    { name: 'owner_password', label: 'رمز اولیه مدیر', type: 'password', required: true, hint: 'حداقل ۱۰ نویسه با حرف بزرگ، عدد و نشانه' }
  ], { csrf: ctx.csrf, submit: '<button class="btn primary" type="submit">ساخت مرکز</button>' }))}`;
  return L.page(ctx, { heading: 'مراکز', sub: ids.toFaDigits(total) + ' مرکز', content, wide: true, breadcrumbs: ['پلتفرم', 'مراکز'] });
}

function pageNav(page, total, per, base) {
  const pages = Math.ceil(total / per);
  if (pages <= 1) return '';
  const sep = base.indexOf('?') >= 0 ? '&' : '?';
  return `<div class="pager">${page > 1 ? `<a href="${base}${sep}page=${page - 1}">قبلی</a>` : ''}<span>${ids.toFaDigits(page)} / ${ids.toFaDigits(pages)}</span>${page < pages ? `<a href="${base}${sep}page=${page + 1}">بعدی</a>` : ''}</div>`;
}

async function centerDetail(ctx) {
  const slug = String(ctx.params.slug || '');
  const c = await db.one('SELECT * FROM centers WHERE (slug = ? OR code = ? OR id = ?) AND deleted_at IS NULL LIMIT 1', [slug, slug, +slug || 0]);
  if (!c) throw E.notFound('مرکز یافت نشد.');
  const [subs, invoices, usage, staff, stats, sessions, quotaNow] = await Promise.all([
    db.all('SELECT s.*, p.name plan FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.center_id = ? ORDER BY s.created_at DESC LIMIT 10', [c.id]),
    db.all('SELECT * FROM invoices WHERE center_id = ? ORDER BY created_at DESC LIMIT 12', [c.id]),
    db.all('SELECT period, metric, value FROM usage_counters WHERE center_id = ? ORDER BY period DESC LIMIT 30', [c.id]),
    db.all('SELECT id, name, username, role, status, last_login_at FROM users WHERE center_id = ? AND kind = ? ORDER BY created_at', [c.id, 'staff']),
    db.one("SELECT COUNT(*) AS sessions, SUM(status = 'completed') AS completed, SUM(integrity_verdict = 'INVALID') AS invalid FROM assessment_sessions WHERE center_id = ?", [c.id]),
    db.all('SELECT id, code, status, started_at, integrity_verdict, items_asked FROM assessment_sessions WHERE center_id = ? ORDER BY started_at DESC LIMIT 15', [c.id]),
    quota.currentSubscription(c.id)
  ]);
  const st = ids.parseJsonSafe(c.settings, {}) || {};
  const plans = await db.all("SELECT id, name FROM plans WHERE status = 'active' ORDER BY sort");
  const content = `
  <div class="cols2">
    ${L.card('مرکز', L.kv([
      ['نام', e(c.name)], ['نام حقوقی', e(c.legal_name || '—')],
      ['نشانی', `<span class="mono">/c/${e(c.slug)}</span>`],
      ['کد', `<span class="mono">${e(c.code)}</span>`],
      ['شهر / تلفن', `${e(c.city || '—')} · <span class="mono">${e(c.phone || '—')}</span>`],
      ['وضعیت', L.statusBadge(c.status)],
      ['اشتراک', quotaNow ? `${e(quotaNow.plan_name)} تا ${e(ids.faDate(String(quotaNow.expires_at).slice(0, 10)))}` : '<span class="mut">بدون اشتراک فعال</span>'],
      ['انتشار گزارش', st.release_mode === 'auto' ? 'خودکار' : 'پس از بررسی'],
      ['آغاز', e(ids.faDate(String(c.created_at)))]
    ]) + `<div class="btnrow">${L.button('پیش‌نمایش صفحه', '/c/' + c.slug, { small: true, kind: 'ghost', icon: 'eye' })}${L.button('خروجی JSON', '/platform/centers/' + c.id + '/export', { small: true, kind: 'ghost', icon: 'download' })}</div>`)}
    ${L.card('آمار', L.kv([
      ['جلسه', ids.toFaDigits(stats ? stats.sessions : 0)],
      ['تکمیل‌شده', ids.toFaDigits(stats ? stats.completed : 0)],
      ['نامعتبر', ids.toFaDigits(stats ? stats.invalid : 0)],
      ['کاربران', ids.toFaDigits(staff.length)]
    ])) }
  </div>
  ${L.card('تغییر وضعیت یا اشتراک', L.form('/platform/centers/' + c.id + '/update', [
    { name: 'status', label: 'وضعیت', type: 'select', value: c.status, options: ['trial', 'active', 'suspended', 'cancelled'].map((v) => ({ v, t: L.STATUS_FA[v][0] })) },
    { name: 'plan_id', label: 'بسته', type: 'select', value: quotaNow ? quotaNow.plan_id : (plans[0] && plans[0].id) || 1, options: plans.map((p) => ({ v: p.id, t: p.name })) },
    { name: 'months', label: 'تمدید (ماه)', type: 'number', min: 0, max: 24, value: 0 },
    { name: 'note', label: 'یادداشت', type: 'textarea', rows: 2 }
  ], { csrf: ctx.csrf, submit: '<button class="btn primary" type="submit">اعمال</button>' }))}
  ${L.card('اشتراک‌ها', L.table([{ t: 'بسته', key: 'plan' }, { t: 'شروع', render: (s) => e(ids.faDate(String(s.starts_at))) }, { t: 'پایان', render: (s) => e(ids.faDate(String(s.expires_at))) }, { t: 'وضعیت', render: (s) => L.statusBadge(s.status) }, { t: 'مبلغ', align: 'c', render: (s) => ids.faPrice(s.price_paid_minor) }], subs, { emptyText: '—' }))}
  ${L.card('فاکتورها', L.table([{ t: 'شماره', key: 'number' }, { t: 'مبلغ', align: 'c', render: (i) => ids.faPrice(i.amount_minor) }, { t: 'وضعیت', render: (i) => L.statusBadge(i.status) }, { t: '', render: (i) => (i.status === 'unpaid' ? `<form method="post" action="/platform/invoices/paid">${L.hiddenCsrf(ctx.csrf)}<input type="hidden" name="number" value="${e(i.number)}"><button class="btn sm" type="submit">تأیید پرداخت</button></form>` : '') }], invoices, { emptyText: '—' }))}
  ${L.card('کاربران مرکز', L.table([{ t: 'نام', key: 'name' }, { t: 'کاربری', render: (u) => `<span class="mono">@${e(u.username)}</span>` }, { t: 'نقش', key: 'role' }, { t: 'وضعیت', render: (u) => L.statusBadge(u.status) }, { t: 'آخرین ورود', render: (u) => (u.last_login_at ? e(ids.faRelative(String(u.last_login_at))) : '—') }], staff, { emptyText: '—' }))}
  ${L.card('جلسه‌های اخیر', L.table([{ t: 'کد', render: (s) => `<span class="mono">${e(s.code)}</span>` }, { t: 'شروع', render: (s) => e(ids.faDateTime(String(s.started_at))) }, { t: 'وضعیت', render: (s) => L.statusBadge(s.status) }, { t: 'اعتبار', render: (s) => (s.integrity_verdict ? L.statusBadge(s.integrity_verdict) : '—') }, { t: 'پاسخ', align: 'c', render: (s) => ids.toFaDigits(s.items_asked) }], sessions, { emptyText: '—' }))}`;
  return L.page(ctx, { heading: c.name, sub: '/c/' + c.slug, content, wide: true, back: '/platform/centers', actions: [L.button('ورود به‌عنوان مرکز', '/platform/impersonate/' + c.id, { kind: 'ghost', icon: 'eye' })], breadcrumbs: ['پلتفرم', 'مراکز', c.name] });
}

async function createCenter(ctx) {
  const b = validate(ctx.body, {
    name: { type: 'string', label: 'نام مرکز', required: true, min: 3, max: 160 },
    slug: { type: 'slug', label: 'نشانی', required: true },
    city: { type: 'string', max: 80 }, phone: { type: 'string', max: 30 },
    plan_id: { type: 'int', min: 1, default: 1 },
    owner_name: { type: 'string', label: 'نام مدیر', required: true, min: 3, max: 160 },
    owner_username: { type: 'string', label: 'نام کاربری', required: true, min: 3, max: 60, pattern: /^[a-z0-9._-]{3,60}$/i, message: 'فقط حرف انگلیسی، عدد، نقطه و خط تیره.' },
    owner_email: { type: 'email' },
    owner_password: { type: 'password', required: true, strong: true, context: (b) => '' }
  });
  const slug = b.slug.toLowerCase();
  if (['install', 'api', 'assets', 'center', 'platform', 'p', 'auth', 'admin', 'healthz', 'readyz', 's', 'verify', 'cron', 'c'].indexOf(slug) >= 0) throw E.validation({ slug: 'این نشانی رزرو شده است.' });
  if (await db.one('SELECT id FROM centers WHERE slug = ?', [slug])) throw E.conflict('این نشانی قبلاً گرفته شده است.');
  const plan = await db.one('SELECT * FROM plans WHERE id = ?', [b.plan_id]) || await db.one("SELECT * FROM plans WHERE code = 'TRIAL'");
  const now = new Date();
  const start = ids.sqlDate(now);
  const out = await db.tx(async (t) => {
    const uid = await t.insert('users', {
      center_id: null, kind: 'staff', role: 'center_owner', name: b.owner_name,
      username: b.owner_username.toLowerCase(), email: b.owner_email || null,
      password_hash: cr.hashPassword(b.owner_password), status: 'active', must_change_password: 1, pw_version: 1, created_at: start, updated_at: start
    });
    const cid = await t.insert('centers', {
      code: ids.code('CTR', 5), slug, name: b.name, legal_name: '', owner_user_id: uid,
      phone: b.phone || '', city: b.city || '', status: 'trial',
      branding: JSON.stringify({}), settings: JSON.stringify({ release_mode: 'review', anticheat: {} }),
      trial_ends_at: ids.sqlDate(new Date(now.getTime() + (plan.trial_days || 14) * 86400000)),
      created_at: start, updated_at: start
    });
    await t.run('UPDATE users SET center_id = ? WHERE id = ?', [cid, uid]);
    const sid = await t.insert('subscriptions', {
      center_id: cid, plan_id: plan.id, starts_at: start,
      expires_at: ids.sqlDate(new Date(now.getTime() + (plan.trial_days || 14) * 86400000)),
      status: 'trial', seats: plan.staff_seats, quota_assessments: plan.max_assessments_per_month,
      price_paid_minor: 0, created_at: start
    });
    await t.insert('subscription_events', { center_id: cid, subscription_id: sid, kind: 'created', type: 'created', from_code: null, to_code: plan.code, amount_minor: 0, meta: JSON.stringify({ by: ctx.user.id }), created_at: start });
    await t.insert('notifications', { center_id: cid, to_type: 'staff', to: 'inbox', channel: 'inbox', template: 'center.welcome', subject: 'سامانه راه افتاد', body: `مرکز ${b.name} ساخته شد. از بخش «درخواست ارزیابی» اولین کد QR را بسازید.`, payload: JSON.stringify({ center: cid }), status: 'sent', sent_at: start, created_at: start });
    return { cid, uid };
  });
  await tenancy.audit(ctx, 'center.create', { type: 'center', id: out.cid }, { slug, owner: out.uid });
  logger.info('center created', { slug, by: ctx.user.id });
  ctx.flash = { type: 'ok', text: 'مرکز ساخته شد. رمز اولیه را به مدیر بدهید.', link: '/platform/centers/' + slug, linkText: 'مشاهده' };
  return ctx.redirect('/platform/centers/' + slug);
}

async function updateCenter(ctx) {
  const id = +ctx.params.id;
  const c = await db.one('SELECT * FROM centers WHERE id = ? AND deleted_at IS NULL', [id]);
  if (!c) throw E.notFound();
  const b = validate(ctx.body, {
    status: { type: 'enum', values: ['trial', 'active', 'suspended', 'cancelled'], required: true },
    plan_id: { type: 'int', min: 1, required: true },
    months: { type: 'int', min: 0, max: 24, default: 0 },
    note: { type: 'text', max: 400, default: '' }
  });
  const now = new Date();
  await db.tx(async (t) => {
    await t.run('UPDATE centers SET status = ?, notes = CONCAT_WS(" | ", NULLIF(notes,""), ?), updated_at = ? WHERE id = ?', [b.status, b.note ? ids.truncate(b.note, 200) : null, ids.sqlDate(now), id]);
    const cur = await t.one("SELECT * FROM subscriptions WHERE center_id = ? AND status IN ('active','trial','grace') ORDER BY expires_at DESC LIMIT 1", [id]);
    const plan = await t.one('SELECT * FROM plans WHERE id = ?', [b.plan_id]);
    if (cur) {
      await t.run('UPDATE subscriptions SET plan_id = ?, status = ? WHERE id = ?', [plan.id, b.status === 'active' ? 'active' : cur.status, cur.id]);
      if (b.months > 0) {
        const base = new Date(String(cur.expires_at).replace(' ', 'T') + 'Z') > now ? new Date(String(cur.expires_at).replace(' ', 'T') + 'Z') : now;
        await t.run('UPDATE subscriptions SET expires_at = ? WHERE id = ?', [ids.sqlDate(new Date(base.getTime() + b.months * 30.44 * 86400000)), cur.id]);
      }
      await t.insert('subscription_events', { center_id: id, subscription_id: cur.id, kind: b.months > 0 ? 'renew' : 'plan_change', type: b.months > 0 ? 'renew' : 'plan_change', from_code: null, to_code: plan.code, amount_minor: 0, meta: JSON.stringify({ months: b.months, by: ctx.user.id }), created_at: ids.sqlDate(now) });
    } else {
      const sid = await t.insert('subscriptions', { center_id: id, plan_id: plan.id, starts_at: ids.sqlDate(now), expires_at: ids.sqlDate(new Date(now.getTime() + (b.months || 1) * 30.44 * 86400000)), status: 'active', seats: plan.staff_seats, quota_assessments: plan.max_assessments_per_month, price_paid_minor: 0, created_at: ids.sqlDate(now) });
      await t.insert('subscription_events', { center_id: id, subscription_id: sid, kind: 'created', type: 'created', from_code: null, to_code: plan.code, amount_minor: 0, meta: JSON.stringify({ by: ctx.user.id }), created_at: ids.sqlDate(now) });
    }
  });
  tenancy.forgetCenter(id);
  await db.run('UPDATE users SET center_id = center_id WHERE center_id = ?', [id]);
  await tenancy.audit(ctx, 'center.update', { type: 'center', id }, { status: b.status, plan: b.plan_id, months: b.months });
  ctx.flash = { type: 'ok', text: 'وضعیت مرکز به‌روزرسانی شد.' };
  return ctx.redirect('/platform/centers/' + c.slug);
}

/* ----------------------------- impersonation ------------------------------ */

async function impersonate(ctx) {
  const id = +ctx.params.id;
  const c = await db.one('SELECT * FROM centers WHERE id = ?', [id]);
  if (!c) throw E.notFound();
  const owner = await db.one("SELECT * FROM users WHERE center_id = ? AND role = 'center_owner' AND status = 'active' LIMIT 1", [id]);
  if (!owner) throw E.badRequest('این مرکز کاربر فعالی ندارد؛ ابتدا یک کاربر بسازید.');
  const s = await db.one('SELECT * FROM sessions WHERE token_hash = ? LIMIT 1', [sessionHash(ctx)]);
  if (!s) throw E.unauthorized();
  const backup = ids.parseJsonSafe(s.meta, {}) || {};
  backup.real_user = ctx.user;
  await db.run('UPDATE sessions SET meta = ? WHERE id = ?', [JSON.stringify(backup), s.id]);
  await db.run('UPDATE sessions SET user_id = ?, center_id = ?, role = ? WHERE id = ?', [owner.id, id, owner.role, s.id]);
  await tenancy.audit(ctx, 'impersonate.start', { type: 'center', id }, { owner: owner.id });
  ctx.flash = { type: 'info', text: 'حالا به‌جای مدیر این مرکز می‌بینید — فقط خواندن. برای خروج، «توقف» را بزنید.' };
  return ctx.redirect('/center');
}

async function stopImpersonate(ctx) {
  const s = await db.one('SELECT * FROM sessions WHERE token_hash = ? LIMIT 1', [sessionHash(ctx)]);
  if (!s) throw E.unauthorized();
  const meta = ids.parseJsonSafe(s.meta, {}) || {};
  if (!meta.real_user) { ctx.flash = { type: 'info', text: 'شما در حالت ورود به‌جای مرکز نیستید.' }; return ctx.redirect('/platform'); }
  const real = await db.one('SELECT * FROM users WHERE id = ?', [meta.real_user.id]);
  await db.run('UPDATE sessions SET user_id = ?, center_id = ?, role = ?, meta = ? WHERE id = ?', [real.id, real.center_id, real.role, JSON.stringify(Object.assign({}, meta, { real_user: null })), s.id]);
  await tenancy.audit(Object.assign({}, ctx, { user: real }), 'impersonate.stop', { type: 'user', id: real.id });
  ctx.flash = { type: 'ok', text: 'به حساب خود بازگشتید.' };
  return ctx.redirect('/platform');
}

function sessionHash(ctx) {
  const session = require('../http/session');
  return session.hash(ctx.cookies[session.COOKIE()]);
}

/* --------------------------------- invoices ------------------------------- */

async function markPaid(ctx) {
  const b = validate(ctx.body, {
    number: { type: 'code', required: true, max: 40 },
    ref: { type: 'code', max: 80 },
    amount: { type: 'int', min: 0, max: 1000000000000 }
  });
  const inv = await db.one('SELECT * FROM invoices WHERE number = ?', [b.number]);
  if (!inv) throw E.notFound('فاکتور یافت نشد.');
  if (inv.status === 'paid') throw E.conflict('این فاکتور قبلاً تسویه شده است.');
  const now = ids.sqlDate(new Date());
  await db.tx(async (t) => {
    await t.run("UPDATE invoices SET status = 'paid', paid_at = ? WHERE id = ?", [now, inv.id]);
    await t.insert('payment_refs', { invoice_id: inv.id, gateway: 'manual', ref: b.ref || ('MAN-' + cr.randomDigits(8)), amount_minor: b.amount || inv.amount_minor, captured_at: now, meta: JSON.stringify({ by: ctx.user.id }) });
    if (inv.subscription_id) {
      const s = await t.one('SELECT * FROM subscriptions WHERE id = ?', [inv.subscription_id]);
      const plan = await t.one('SELECT * FROM plans WHERE id = ?', [s.plan_id]);
      await t.run("UPDATE subscriptions SET status = 'active', price_paid_minor = ? WHERE id = ?", [inv.amount_minor, inv.subscription_id]);
      await t.run('UPDATE centers SET status = ? WHERE id = ? AND status = ?', ['active', s.center_id, 'trial']);
      await t.insert('subscription_events', { center_id: s.center_id, subscription_id: s.id, kind: 'paid', type: 'paid', from_code: s.status, to_code: 'active', amount_minor: inv.amount_minor, meta: JSON.stringify({ invoice: inv.number, by: ctx.user.id }), created_at: now });
      await t.insert('notifications', { center_id: s.center_id, to_type: 'staff', to: 'inbox', channel: 'inbox', template: 'billing.paid', subject: 'اشتراک فعال شد', body: `فاکتور ${inv.number} تأیید شد و بسته ${plan ? plan.name : ''} فعال است.`, payload: JSON.stringify({ invoice: inv.number }), status: 'sent', sent_at: now, created_at: now });
    }
  });
  tenancy.forgetCenter(inv.center_id);
  await tenancy.audit(ctx, 'invoice.paid', { type: 'invoice', id: inv.id }, { number: inv.number, ref: b.ref || null });
  ctx.flash = { type: 'ok', text: 'پرداخت ثبت و اشتراک فعال شد.' };
  return ctx.redirect(ctx.headers.referer && ctx.headers.referer.indexOf('/platform') >= 0 ? ctx.headers.referer.replace(/^https?:\/\/[^/]+/, '') : '/platform');
}

/* ------------------------------ plans & tests ----------------------------- */

async function planAdmin(ctx) {
  if (ctx.method === 'POST') {
    const b = validate(ctx.body, {
      id: { type: 'int', min: 0, default: 0 }, code: { type: 'code', required: true, max: 40 }, name: { type: 'string', required: true, max: 120 },
      description: { type: 'text', max: 500, default: '' }, price_minor: { type: 'int', min: 0, max: 100000000000 }, setup_minor: { type: 'int', min: 0, max: 100000000000 },
      billing_period: { type: 'enum', values: ['month', 'year'], default: 'month' },
      max_clients_total: { type: 'int', min: 0, max: 1000000, default: 0 }, max_clients_per_month: { type: 'int', min: 0, max: 100000, default: 0 },
      max_assessments_per_month: { type: 'int', min: 0, max: 1000000, default: 0 }, max_concurrent_sessions: { type: 'int', min: 1, max: 500, default: 3 },
      staff_seats: { type: 'int', min: 1, max: 500, default: 2 }, allow_adaptive: { type: 'bool' }, max_items_cap: { type: 'int', min: 0, max: 295, default: 0 },
      include_reports: { type: 'bool', default: true }, fixed_full: { type: 'bool' }, trial_days: { type: 'int', min: 0, max: 120, default: 0 }, sort: { type: 'int', min: 0, max: 999, default: 100 }
    });
    const row = {
      code: b.code.toUpperCase(), name: b.name, description: b.description, price_minor: b.price_minor, setup_minor: b.setup_minor,
      billing_period: b.billing_period, max_clients_total: b.max_clients_total, max_clients_per_month: b.max_clients_per_month,
      max_assessments_per_month: b.max_assessments_per_month, max_concurrent_sessions: b.max_concurrent_sessions,
      staff_seats: b.staff_seats, allow_adaptive: b.allow_adaptive ? 1 : 0, max_items_cap: b.max_items_cap,
      include_reports: b.include_reports ? 1 : 0, features: JSON.stringify({ fixed_full: !!b.fixed_full, assistant: true }),
      trial_days: b.trial_days, sort: b.sort, updated_at: ids.sqlDate(new Date())
    };
    if (b.id) await db.update('plans', row, 'id = ?', [b.id]);
    else { row.status = 'active'; row.created_at = ids.sqlDate(new Date()); await db.insert('plans', row); }
    await tenancy.audit(ctx, 'plan.update', { type: 'plan', id: b.id || row.code }, { code: row.code });
    ctx.flash = { type: 'ok', text: 'بسته ذخیره شد.' };
    return ctx.redirect('/platform/plans');
  }
  const plans = await db.all('SELECT * FROM plans ORDER BY sort, price_minor');
  const content = L.table([
    { t: 'کد', render: (p) => `<b class="mono">${e(p.code)}</b>` },
    { t: 'نام', key: 'name' },
    { t: 'قیمت', align: 'c', render: (p) => ids.faPrice(p.price_minor) + `<br><small class="mut">${p.billing_period === 'year' ? 'سالانه' : 'ماهانه'}</small>` },
    { t: 'ارزیابی', align: 'c', render: (p) => ids.toFaDigits(p.max_assessments_per_month) },
    { t: 'پرونده', align: 'c', render: (p) => ids.toFaDigits(p.max_clients_total) },
    { t: 'سقف پرسش', align: 'c', render: (p) => (p.max_items_cap ? ids.toFaDigits(p.max_items_cap) : '∞') },
    { t: 'تطبیقی', render: (p) => (p.allow_adaptive ? L.badge('✓', 'ok') : L.badge('—', 'gray')) },
    { t: '۲۴۰', render: (p) => ((ids.parseJsonSafe(p.features, {}) || {}).fixed_full ? L.badge('✓', 'ok') : L.badge('—', 'gray')) },
    { t: 'مرکزها', align: 'c', render: (p) => ids.toFaDigits(p.center_count || 0) },
    { t: '', render: (p) => `<a class="btn sm ghost" href="/platform/plans?edit=${p.id}">ویرایش</a>` }
  ], await db.all(`SELECT p.*, (SELECT COUNT(*) FROM subscriptions s WHERE s.plan_id = p.id AND s.status IN ('active','trial','grace')) AS center_count FROM plans p ORDER BY p.sort, p.price_minor`), {});
  const edit = +ctx.query.edit || 0;
  const p = edit ? await db.one('SELECT * FROM plans WHERE id = ?', [edit]) : {};
  const feats = ids.parseJsonSafe((p || {}).features, {}) || {};
  return L.page(ctx, {
    heading: 'بسته‌ها', wide: true, content: content + L.card(edit ? 'ویرایش بسته' : 'بسته تازه', L.form('/platform/plans', [
      { name: 'id', type: 'hidden', value: edit },
      { name: 'code', label: 'کد', value: p.code }, { name: 'name', label: 'نام', value: p.name },
      { name: 'description', label: 'توضیح', value: p.description, wide: true },
      { name: 'price_minor', label: 'قیمت (ریال)', type: 'number', value: p.price_minor || 0 },
      { name: 'setup_minor', label: 'هزینه راه‌اندازی', type: 'number', value: p.setup_minor || 0 },
      { name: 'billing_period', label: 'دوره', type: 'select', value: p.billing_period || 'month', options: [{ v: 'month', t: 'ماهانه' }, { v: 'year', t: 'سالانه' }] },
      { name: 'max_assessments_per_month', label: 'ارزیابی در ماه', type: 'number', value: p.max_assessments_per_month || 0 },
      { name: 'max_clients_total', label: 'حداکثر پرونده', type: 'number', value: p.max_clients_total || 0 },
      { name: 'max_clients_per_month', label: 'پرونده در ماه', type: 'number', value: p.max_clients_per_month || 0 },
      { name: 'staff_seats', label: 'تعداد کاربر', type: 'number', value: p.staff_seats || 2 },
      { name: 'max_concurrent_sessions', label: 'اجرای همزمان', type: 'number', value: p.max_concurrent_sessions || 3 },
      { name: 'max_items_cap', label: 'سقف پرسش (۰ = نامحدود)', type: 'number', value: p.max_items_cap || 0 },
      { name: 'trial_days', label: 'روزهای آزمایشی', type: 'number', value: p.trial_days || 0 },
      { name: 'sort', label: 'ترتیب نمایش', type: 'number', value: p.sort || 100 },
      { name: 'allow_adaptive', label: 'اجرای تطبیقی', type: 'checkbox', value: p.allow_adaptive },
      { name: 'include_reports', label: 'گزارش تحلیلی', type: 'checkbox', value: p.include_reports },
      { name: 'fixed_full', label: 'فرم کامل ۲۴۰ پرسش', type: 'checkbox', value: feats.fixed_full }
    ], { csrf: ctx.csrf }))
  , breadcrumbs: ['پلتفرم', 'بسته‌ها'] });
}

async function testAdmin(ctx) {
  const tests = await db.all('SELECT t.*, (SELECT COUNT(*) FROM plan_tests pt WHERE pt.test_id = t.id AND pt.enabled = 1) AS plans FROM tests t ORDER BY t.sort, t.name');
  const rows = await db.all('SELECT test_id, COUNT(*) n FROM test_items GROUP BY test_id');
  tests.forEach((t) => { t.items_now = (rows.find((r) => r.test_id === t.id) || { n: 0 }).n; });
  const content = L.table([
    { t: 'کد', render: (t) => `<b class="mono">${e(t.code)}</b>` },
    { t: 'نام', key: 'name' },
    { t: 'حالت', render: (t) => L.badge(t.mode === 'adaptive' ? 'تطبیقی' : t.mode, t.mode === 'adaptive' ? 'blue' : 'gray') },
    { t: 'پرسش (بانک)', align: 'c', render: (t) => ids.toFaDigits(t.items_now) + ' / ' + ids.toFaDigits(t.item_count) },
    { t: 'پارامتر', align: 'c', render: (t) => ids.toFaDigits(t.param_count) },
    { t: 'هماهنجی', key: 'norms_key' },
    { t: 'بسته‌ها', align: 'c', render: (t) => ids.toFaDigits(t.plans) },
    { t: 'وضعیت', render: (t) => L.statusBadge(t.status) },
    { t: '', render: (t) => `<form method="post" action="/platform/tests/toggle">${L.hiddenCsrf(ctx.csrf)}<input type="hidden" name="id" value="${t.id}"><button class="btn sm ghost" type="submit">${t.status === 'active' ? 'غیرفعال' : 'فعال'}</button></form>` }
  ], tests, {});
  return L.page(ctx, {
    heading: 'آزمون‌ها', content: content + L.card('داده‌های آزمون', `<ul class="rules-list">
      <li>بانک پرسش‌ها، هنجارها و متن‌ها با <code>node tools/neo-import.js</code> از <code>database/imports/*.csv</code> جایگزین می‌شود؛ اجرای مجدد، نسخه قبلی را در <code>test_item_revisions</code> می‌نگارد.</li>
      <li>هر آزمون یک <code>norms_key</code> دارد؛ با تغییر هنجار، نمره گزارش‌های قبلی عوض نمی‌شود چون داده گزارش ذخیره شده است.</li>
      <li>برای افزودن آزمون تازه، یک <code>rubric</code> (ابعاد + زیرمقیاس‌ها + آستانه‌ها) در قالب CSV بارگذاری کنید.</li></ul>`),
    wide: true, breadcrumbs: ['پلتفرم', 'آزمون‌ها']
  });
}

/* -------------------------------- system ---------------------------------- */

async function system(ctx) {
  const info = await db.serverInfo().catch(() => null);
  const mig = await migrate.migrationList(config.paths.database ? require('path').join(config.paths.root, 'database', 'migrations') : 'database/migrations').catch(() => []);
  const applied = await db.all('SELECT filename, kind, checksum, applied_at FROM install_meta ORDER BY applied_at').catch(() => []);
  const settings = await db.all('SELECT * FROM platform_settings ORDER BY k');
  const mem = process.memoryUsage();
  const content = `
  <div class="tiles">
    ${L.statTile({ label: 'نود', value: process.version })}
    ${L.statTile({ label: 'MySQL', value: info ? info.version : '—' })}
    ${L.statTile({ label: 'حافظه', value: Math.round(mem.rss / 1048576), unit: 'MB' })}
    ${L.statTile({ label: 'بار سیستم', value: (require('os').loadavg()[0] || 0).toFixed(2) })}
    ${L.statTile({ label: 'منطقه زمانی', value: Intl.DateTimeFormat().resolvedOptions().timeZone || '—' })}
  </div>
  ${L.card('مهاجرت‌های پایگاه داده', L.table([
    { t: 'فایل', render: (m) => `<span class="mono">${e(m.name || m)}</span>` },
    { t: 'وضعیت', render: (m) => (applied.find((a) => a.filename === (m.name || m)) ? L.badge('اجرا شده', 'ok') : L.badge('در انتظار', 'amber')) },
    { t: 'زمان', render: (m) => { const a = applied.find((x) => x.filename === (m.name || m)); return a ? e(ids.faDateTime(String(a.applied_at))) + `<br><small class="mut mono">${e(String(a.checksum).slice(0, 12))}</small>` : '—'; } }
  ], mig.map((m) => ({ name: m })), { dense: true }) + `<form method="post" action="/platform/migrate">${L.hiddenCsrf(ctx.csrf)}<button class="btn" type="submit">اجرای مجدد مهاجرت‌ها و داده‌های پایه</button> <small class="mut">این کار افزونه‌ای است: فایل‌های اجرا‌شده دوباره اجرا نمی‌شوند، اما فایل تازه یا تغییریافته اعمال می‌گردد.</small></form>`)}
  ${L.card('تنظیمات سامانه', L.form('/platform/settings', [
    { name: 'app.url', label: 'نشانی پایه', value: (settings.find((s) => s.k === 'app.url') || {}).v || config.app.baseUrl, type: 'url' },
    { name: 'support.phone', label: 'تلفن پشتیبانی', value: (settings.find((s) => s.k === 'support.phone') || {}).v || '' },
    { name: 'release.mode', label: 'حالت پیش‌فرض انتشار', type: 'select', value: (settings.find((s) => s.k === 'release.mode') || {}).v || 'review', options: [{ v: 'review', t: 'پس از بررسی' }, { v: 'auto', t: 'خودکار' }] },
    { name: 'platform.consent_version', label: 'نسخه رضایت‌نامه', value: (settings.find((s) => s.k === 'platform.consent_version') || {}).v || '1.0' },
    { name: 'maintenance', label: 'حالت نگهداشت (ورود فقط برای پلتفرم)', type: 'checkbox', value: (settings.find((s) => s.k === 'maintenance') || {}).v === '1' },
    { name: 'sms.enabled', label: 'پیامک فعال باشد', type: 'checkbox', value: (settings.find((s) => s.k === 'sms.enabled') || {}).v === '1' }
  ], { csrf: ctx.csrf })) }
  ${L.card('نمودار مصرف ۱۴ روز', `<div class="spark">${spark((await db.all('SELECT DATE(started_at) d, COUNT(*) n FROM assessment_sessions WHERE started_at > DATE_SUB(NOW(), INTERVAL 14 DAY) GROUP BY DATE(started_at) ORDER BY d')).map((r) => Number(r.n)))}</div>`)}
  ${L.card('مراقبت', `<div class="btnrow">
    ${`<form method="post" action="/platform/gc">${L.hiddenCsrf(ctx.csrf)}<button class="btn" type="submit">پاک‌سازی نشست‌ها و صف</button></form>`}
    ${`<a class="btn" href="/platform/audit">سیاهه اعمال</a>`}
    ${`<a class="btn" href="${e((config.app.baseUrl || '') + '/healthz')}" target="_blank" rel="noopener">healthz</a>`}
  </div>
  <p class="mut sm">CRON: هر ۱۵ دقیقه نشانی <code>/cron/run?token=…</code> را صدا بزنید. توکن در فایل <code>config/recovery-token.txt</code> هنگام نصب نوشته شده است.</p>`)}`;
  return L.page(ctx, { heading: 'سامانه', content, wide: true, breadcrumbs: ['پلتفرم', 'سامانه'] });
}

async function saveSettings(ctx) {
  const b = validate(ctx.body, {
    'app.url': { type: 'url', max: 300 }, 'support.phone': { type: 'string', max: 40 },
    'release.mode': { type: 'enum', values: ['review', 'auto'] }, 'platform.consent_version': { type: 'string', max: 20 },
    maintenance: { type: 'bool' }, 'sms.enabled': { type: 'bool' }
  });
  const now = ids.sqlDate(new Date());
  await db.tx(async (t) => {
    for (const k of Object.keys(b)) {
      if (k === 'maintenance' || k === 'sms.enabled') continue;
      await t.run('INSERT INTO platform_settings (k, v, updated_at) VALUES (?,?,?) ON DUPLICATE KEY UPDATE v = VALUES(v), updated_at = VALUES(updated_at)', [k, String(b[k]), now]);
    }
    await t.run('INSERT INTO platform_settings (k, v, updated_at) VALUES (?,?,?) ON DUPLICATE KEY UPDATE v = VALUES(v), updated_at = VALUES(updated_at)', ['maintenance', b.maintenance ? '1' : '0', now]);
    await t.run('INSERT INTO platform_settings (k, v, updated_at) VALUES (?,?,?) ON DUPLICATE KEY UPDATE v = VALUES(v), updated_at = VALUES(updated_at)', ['sms.enabled', b['sms.enabled'] ? '1' : '0', now]);
  });
  await tenancy.audit(ctx, 'platform.settings', { type: 'platform', id: 0 }, { keys: Object.keys(b) });
  ctx.flash = { type: 'ok', text: 'تنظیمات ذخیره شد.' };
  return ctx.redirect('/platform/system');
}

async function auditPage(ctx) {
  const page = Math.max(1, parseInt(ctx.query.page || '1', 10) || 1);
  const per = 40;
  const where = ['1=1'];
  const params = [];
  if (ctx.query.center) { where.push('a.center_id = ?'); params.push(+ctx.query.center); }
  if (ctx.query.action) { where.push('a.action LIKE ?'); params.push(`%${ctx.query.action}%`); }
  if (ctx.query.ip) { where.push('a.ip = ?'); params.push(ctx.query.ip); }
  const W = where.join(' AND ');
  const total = await db.count(`SELECT COUNT(*) AS c FROM audit_log a WHERE ${W}`, params);
  const rows = await db.all(`SELECT a.*, u.name AS actor, c.name AS center_name FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id LEFT JOIN centers c ON c.id = a.center_id WHERE ${W} ORDER BY a.created_at DESC LIMIT ${per} OFFSET ${(page - 1) * per}`, params);
  const content = `
  <form class="searchf"><input name="center" placeholder="کد مرکز" value="${e(ctx.query.center || '')}" inputmode="numeric"><input name="action" placeholder="نام عمل (مثل report.publish)" value="${e(ctx.query.action || '')}"><input name="ip" placeholder="IP" value="${e(ctx.query.ip || '')}"><button class="btn" type="submit">فیلتر</button></form>
  ${L.table([
    { t: 'زمان', render: (r) => e(ids.faDateTime(String(r.created_at))) },
    { t: 'مرکز', render: (r) => (r.center_name ? e(r.center_name) : '<span class="mut">پلتفرم</span>') },
    { t: 'کاربر', render: (r) => e(r.actor || 'مراجع/سیستم') },
    { t: 'عمل', render: (r) => `<b class="mono">${e(r.action)}</b><br><small class="mut">${e(tenancy.actionLabel(r.action))}</small>` },
    { t: 'موضوع', render: (r) => `<span class="mono">${e((r.target_type || '') + ':' + (r.target_id || ''))}</span>` },
    { t: 'IP', render: (r) => `<span class="mono">${e(r.ip || '')}</span>` },
    { t: 'جزئیات', render: (r) => `<code class="j">${e(ids.truncate(String(r.meta || ''), 140))}</code>` }
  ], rows, { dense: true, emptyText: 'موردی یافت نشد.', pager: pageNav(page, total, per, '/platform/audit?' + ['center', 'action', 'ip'].filter((k) => ctx.query[k]).map((k) => k + '=' + encodeURIComponent(ctx.query[k])).join('&')) })}`;
  return L.page(ctx, { heading: 'سیاهه اعمال', sub: ids.toFaDigits(total) + ' رویداد', content, wide: true, breadcrumbs: ['پلتفرم', 'سیاهه'] });
}

async function jobsPage(ctx) {
  if (ctx.method === 'POST') {
    const b = validate(ctx.body, { id: { type: 'int', required: true } });
    await db.run("UPDATE jobs SET status = 'queued', attempts = 0, last_error = NULL, run_at = NOW() WHERE id = ?", [b.id]);
    ctx.flash = { type: 'ok', text: 'کار دوباره در صف گذاشته شد.' };
    return ctx.redirect('/platform/jobs');
  }
  const rows = await db.all('SELECT * FROM jobs ORDER BY FIELD(status,\'failed\',\'running\',\'queued\',\'done\'), run_at DESC LIMIT 200');
  const counts = await db.all('SELECT status, COUNT(*) n FROM jobs GROUP BY status');
  const content = `
  <div class="tiles">${counts.map((c) => L.statTile({ label: c.status, value: ids.toFaDigits(c.n), tone: c.status === 'failed' ? 'red' : c.status === 'queued' ? 'amber' : '' }))}</div>
  ${L.card('اکنون اجرا کن', `<form method="post" action="/platform/jobs/run">${L.hiddenCsrf(ctx.csrf)}<button class="btn primary" type="submit">اجرای دسته‌ای کارها</button> <small class="mut">همان کاری که cron انجام می‌دهد: نشسته‌های رهاشده، مهلت‌ها، پیامک‌های در صف و پاک‌سازی.</small></form>`)}
  ${L.table([
    { t: 'شناسه', align: 'c', render: (j) => ids.toFaDigits(j.id) },
    { t: 'نوع', render: (j) => `<b class="mono">${e(j.kind)}</b>` },
    { t: 'زمان اجرا', render: (j) => e(ids.faDateTime(String(j.run_at))) },
    { t: 'تلاش', align: 'c', render: (j) => ids.toFaDigits(j.attempts) },
    { t: 'وضعیت', render: (j) => L.badge({ queued: 'در صف', running: 'در حال', done: 'انجام‌شده', failed: 'ناموفق' }[j.status] || j.status, j.status === 'failed' ? 'red' : j.status === 'done' ? 'ok' : 'amber') },
    { t: 'خطا', render: (j) => `<code class="j">${e(ids.truncate(j.last_error || '', 120))}</code>` },
    { t: '', render: (j) => (j.status === 'failed' ? `<form method="post">${L.hiddenCsrf(ctx.csrf)}<input type="hidden" name="id" value="${j.id}"><button class="btn sm" type="submit">دوباره</button></form>` : '') }
  ], rows, { dense: true, emptyText: 'صف خالی است.' })}`;
  return L.page(ctx, { heading: 'صف کارها', content, wide: true, breadcrumbs: ['پلتفرم', 'صف'] });
}

async function platformUsers(ctx) {
  if (ctx.method === 'POST') {
    const b = validate(ctx.body, {
      name: { type: 'string', required: true, min: 3, max: 160 },
      username: { type: 'string', required: true, min: 3, max: 60, pattern: /^[a-z0-9._-]{3,60}$/i },
      email: { type: 'email' }, password: { type: 'password', required: true, strong: true },
      role: { type: 'enum', values: ['platform_owner', 'platform_staff'], default: 'platform_staff' }
    });
    if (ctx.user.role !== 'platform_owner' && b.role === 'platform_owner') throw E.forbidden('تنها مالک پلتفرم می‌تواند مالک تازه بسازد.');
    const id = await db.insert('users', {
      center_id: null, kind: 'staff', role: b.role, name: b.name, username: b.username.toLowerCase(), email: b.email || null,
      password_hash: cr.hashPassword(b.password), status: 'active', must_change_password: 1, pw_version: 1, created_at: ids.sqlDate(new Date())
    });
    await tenancy.audit(ctx, 'platform.user.create', { type: 'user', id }, { role: b.role });
    ctx.flash = { type: 'ok', text: 'کاربر پلتفرم ساخته شد.' };
    return ctx.redirect('/platform/users');
  }
  const rows = await db.all("SELECT id, name, username, email, role, status, last_login_at, created_at FROM users WHERE center_id IS NULL ORDER BY created_at");
  return L.page(ctx, {
    heading: 'کاربران پلتفرم', wide: true, breadcrumbs: ['پلتفرم', 'کاربران'],
    content: L.table([{ t: 'نام', key: 'name' }, { t: 'کاربری', render: (u) => `<span class="mono">@${e(u.username)}</span>` }, { t: 'نقش', render: (u) => L.badge(u.role === 'platform_owner' ? 'مالک' : 'کارشناس', u.role === 'platform_owner' ? 'blue' : 'gray') }, { t: 'ایمیل', key: 'email' }, { t: 'وضعیت', render: (u) => L.statusBadge(u.status) }, { t: 'آخرین ورود', render: (u) => (u.last_login_at ? e(ids.faRelative(String(u.last_login_at))) : '—') }], rows, {})
      + L.card('افزودن', L.form('/platform/users', [
        { name: 'name', label: 'نام' }, { name: 'username', label: 'نام کاربری' }, { name: 'email', label: 'ایمیل', type: 'email' },
        { name: 'role', label: 'نقش', type: 'select', value: 'platform_staff', options: [{ v: 'platform_staff', t: 'کارشناس' }, { v: 'platform_owner', t: 'مالک' }] },
        { name: 'password', label: 'رمز اولیه', type: 'password', hint: 'حداقل ۱۰ نویسه مخلوط' }
      ], { csrf: ctx.csrf }))
  });
}

async function exportCenter(ctx) {
  const id = +ctx.params.id;
  if (ctx.user.role !== 'platform_owner') throw E.forbidden('خروجی کامل فقط برای مالک پلتفرم است.');
  const c = await db.one('SELECT * FROM centers WHERE id = ?', [id]);
  if (!c) throw E.notFound();
  const out = {
    exported_at: ids.sqlDate(new Date()), by: ctx.user.id, center: c,
    users: await db.all('SELECT id, name, username, email, role, status, last_login_at FROM users WHERE center_id = ?', [id]),
    clients: await db.all('SELECT id, code, first_name, last_name, gender, age, status, assessment_count, created_at FROM clients WHERE center_id = ? LIMIT 5000', [id]),
    sessions: await db.all('SELECT id, code, client_id, test_code, mode, status, started_at, completed_at, items_asked, integrity_verdict FROM assessment_sessions WHERE center_id = ? LIMIT 5000', [id]),
    scores: await db.all('SELECT session_id, param, T, band, se, n_items FROM scores WHERE center_id = ? LIMIT 20000', [id]),
    subscriptions: await db.all('SELECT * FROM subscriptions WHERE center_id = ?', [id]),
    invoices: await db.all('SELECT * FROM invoices WHERE center_id = ?', [id]),
    audit: await db.all('SELECT action, target_type, target_id, created_at FROM audit_log WHERE center_id = ? ORDER BY created_at DESC LIMIT 2000', [id])
  };
  await tenancy.audit(ctx, 'center.export', { type: 'center', id }, { kind: 'json', tables: Object.keys(out) });
  ctx.res.set('Content-Type', 'application/json; charset=utf-8');
  ctx.res.set('Content-Disposition', `attachment; filename="center-${c.slug}.json"`);
  ctx.res.writeHead(200).end(JSON.stringify(out, null, 1));
  return null;
}

/* --------------------------------- routes --------------------------------- */

function routes(router) {
  const A = { roles: STAFF, platform: true };
  router.get('/platform', A, async (ctx) => dashboard(ctx));
  router.get('/platform/centers', A, async (ctx) => centerList(ctx));
  router.post('/platform/centers', { roles: OWNER, platform: true }, async (ctx) => createCenter(ctx));
  router.get('/platform/centers/new', A, async (ctx) => ctx.redirect('/platform/centers'));
  router.get('/platform/centers/:slug', A, async (ctx) => centerDetail(ctx));
  router.post('/platform/centers/:id/update', { roles: OWNER, platform: true }, async (ctx) => updateCenter(ctx));
  router.get('/platform/centers/:id/export', { roles: OWNER, platform: true }, async (ctx) => exportCenter(ctx));
  router.post('/platform/impersonate/:id', { roles: OWNER, platform: true }, async (ctx) => impersonate(ctx));
  router.get('/platform/impersonate/stop', { roles: STAFF, platform: true }, async (ctx) => stopImpersonate(ctx));
  router.get('/platform/invoices', A, async (ctx) => ctx.redirect('/platform'));
  router.post('/platform/invoices/paid', { roles: STAFF, platform: true }, async (ctx) => markPaid(ctx));
  router.get('/platform/plans', { roles: OWNER, platform: true }, async (ctx) => planAdmin(ctx));
  router.post('/platform/plans', { roles: OWNER, platform: true }, async (ctx) => planAdmin(ctx));
  router.get('/platform/tests', { roles: STAFF, platform: true }, async (ctx) => testAdmin(ctx));
  router.post('/platform/tests/toggle', { roles: OWNER, platform: true }, async (ctx) => {
    const b = validate(ctx.body, { id: { type: 'int', required: true } });
    const t = await db.one('SELECT id, status FROM tests WHERE id = ?', [b.id]);
    if (!t) throw E.notFound();
    await db.run('UPDATE tests SET status = ?, updated_at = NOW() WHERE id = ?', [t.status === 'active' ? 'inactive' : 'active', b.id]);
    await tenancy.audit(ctx, 'test.toggle', { type: 'test', id: b.id }, { to: t.status === 'active' ? 'inactive' : 'active' });
    return ctx.redirect('/platform/tests');
  });
  router.get('/platform/audit', A, async (ctx) => auditPage(ctx));
  router.get('/platform/jobs', A, async (ctx) => jobsPage(ctx));
  router.post('/platform/jobs/run', { roles: STAFF, platform: true }, async (ctx) => {
    const r = await jobs.runAll({ manual: true, actor: ctx.user });
    ctx.flash = { type: 'ok', text: 'اجرای کارها: ' + ids.toFaDigits(r.done) + ' انجام شد، ' + ids.toFaDigits(r.failed) + ' ناموفق، ' + ids.toFaDigits(r.sessions_closed) + ' نشست رهاشده بسته شد.' };
    return ctx.redirect('/platform/jobs');
  });
  router.get('/platform/system', { roles: OWNER, platform: true }, async (ctx) => system(ctx));
  router.post('/platform/settings', { roles: OWNER, platform: true }, async (ctx) => saveSettings(ctx));
  router.post('/platform/migrate', { roles: OWNER, platform: true }, async (ctx) => {
    const install = require('./install');
    const r = await install.runSchemaNow();
    ctx.flash = { type: 'ok', text: 'مهاجرت: ' + ids.toFaDigits(r.files) + ' فایل بررسی شد، ' + ids.toFaDigits(r.applied) + ' اعمال گردید.' };
    return ctx.redirect('/platform/system');
  });
  router.post('/platform/gc', { roles: OWNER, platform: true }, async (ctx) => {
    const s = require('../http/session');
    const g = await s.gc();
    await db.run("DELETE FROM session_events WHERE created_at < DATE_SUB(NOW(), INTERVAL 180 DAY) LIMIT 20000").catch(() => {});
    ctx.flash = { type: 'ok', text: `نشست‌های منقضی: ${ids.toFaDigits(g.sessions)} پاک شد.` };
    return ctx.redirect('/platform/system');
  });
  router.get('/platform/users', { roles: OWNER, platform: true }, async (ctx) => platformUsers(ctx));
  router.post('/platform/users', { roles: OWNER, platform: true }, async (ctx) => platformUsers(ctx));

  /* cron — token comes from config/recovery-token.txt written at install time */
  const cron = async (ctx) => {
    const token = String(ctx.query.token || ctx.headers['x-cron-token'] || '');
    const want = config.security.cronToken || readRecoveryToken();
    if (!want || !cr.safeEqual(token, want)) { await sec_limit(ctx); throw E.forbidden('کد زمان‌بندی نامعتبر است.'); }
    const r = await jobs.runAll({ via: 'cron' });
    logger.info('cron', r);
    return { ok: true, at: ids.sqlDate(new Date()), ...r };
  };
  router.get('/cron/run', { public: true, csrf: false, api: true }, cron);
  router.post('/cron/run', { public: true, csrf: false, api: true }, cron);
  router.get('/platform/recovery', { public: true }, async (ctx) => {
    const t = String(ctx.query.token || '');
    const want = config.security.cronToken || readRecoveryToken();
    if (!want || !cr.safeEqual(t, want)) throw E.forbidden();
    return { token_hint: want.slice(0, 6) + '…', cron_url: (config.app.baseUrl || '') + '/cron/run?token=' + want, installed: config.isInstalled(), version: config.app.version || '1.0.0' };
  });
}

let sec_limit = async () => {};
try { const s = require('../http/security'); sec_limit = async (ctx) => { try { await s.limit(ctx, 'cron', 200, 60); } catch (e) { /* rate is advisory here */ } }; } catch (e) { /* ignore */ }

function readRecoveryToken() {
  try {
    const fs = require('fs');
    const p = require('path').join(config.paths.config, 'recovery-token.txt');
    if (fs.existsSync(p)) return String(fs.readFileSync(p, 'utf8')).trim().slice(0, 64);
  } catch (e) { /* ignore */ }
  return '';
}

function routesCenter(router) {
  router.get('/center/plans', { roles: ['center_owner'], center: true }, async (ctx) => catalog(ctx));
  router.post('/center/plans/order', { roles: ['center_owner'], center: true }, async (ctx) => order(ctx));
  router.get('/center/plans/invoice/:number', { roles: ['center_owner', 'psychologist'], center: true }, async (ctx) => invoicePage(ctx));
}

module.exports = { routes, routesCenter, dashboard, centerList, centerDetail, createCenter, updateCenter, markPaid, impersonate, stopImpersonate, system, auditPage, jobsPage, exportCenter, catalog, order, invoicePage, planAdmin, testAdmin, platformUsers };
