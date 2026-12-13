'use strict';
/**
 * Reports: the review queue, publication, sharing and public verification.
 *
 * Publication rules (plan §3.7):
 *   - a report is created as needs_review whenever the centre's release_mode is
 *     'review', or when integrity is not VALID
 *   - only psychologist/center_owner may publish; the action is logged
 *   - every share link is a separate random token with expiry, optional PIN and
 *     watermark; public verification only reveals status + digest
 */

const db = require('../core/db');
const config = require('../core/config');
const cr = require('../core/crypto');
const ids = require('../core/ids');
const { E } = require('../core/errors');
const validate = require('../core/validate');
const sec = require('../http/security');
const L = require('../views/layout');
const views = require('../views/reportView');
const tenancy = require('../services/tenancy');
const reportDomain = require('../domain/report');

const CLINICAL = ['center_owner', 'psychologist'];

async function loadReport(ctx, code) {
  const row = await db.tenant.one(ctx.scope, 'SELECT * FROM reports WHERE center_id = ? AND code = ? LIMIT 1', [ctx.scope, String(code)]);
  if (!row) throw E.notFound('گزارشی با این کد در مرکز شما نیست.');
  row.data = ids.parseJsonSafe(row.data, null);
  return row;
}

function listCols(who) {
  return who;
}

/* --------------------------------- queue ---------------------------------- */

async function list(ctx) {
  const c = ctx.scope;
  const page = Math.max(1, parseInt(ctx.query.page || '1', 10) || 1);
  const per = 20;
  const where = ['r.center_id = ?'];
  const params = [c];
  const st = ctx.query.status || 'queue';
  if (st === 'queue') where.push("r.status IN ('needs_review','draft')");
  else if (st === 'published') where.push("r.status = 'published'");
  else if (st === 'void') where.push("r.status = 'void'");
  if (ctx.query.verdict) { where.push('r.integrity_verdict = ?'); params.push(ctx.query.verdict); }
  if (ctx.query.q) { where.push('(cl.first_name LIKE ? OR cl.last_name LIKE ? OR cl.code LIKE ? OR r.code LIKE ?)'); params.push(`%${ctx.query.q}%`, `%${ctx.query.q}%`, `${ctx.query.q}%`, `${ctx.query.q}%`); }
  if (ctx.query.test) { where.push('r.test_code = ?'); params.push(ctx.query.test); }
  const W = where.join(' AND ');
  const total = await db.count(`SELECT COUNT(*) AS c FROM reports r JOIN clients cl ON cl.id = r.client_id WHERE ${W}`, params);
  const rows = await db.tenant.all(c,
    `SELECT r.id, r.code, r.status, r.version, r.headline, r.one_line, r.mean_T, r.integrity_verdict, r.validity_score,
            r.published_at, r.created_at, r.views, cl.first_name, cl.last_name, cl.code AS client_code, cl.id AS client_id,
            s.mode, s.duration_ms, s.items_asked, s.started_at, rv.name AS reviewer
     FROM reports r
     JOIN clients cl ON cl.id = r.client_id
     JOIN assessment_sessions s ON s.id = r.session_id
     LEFT JOIN users rv ON rv.id = r.reviewed_by
     WHERE ${W} ORDER BY FIELD(r.status,'needs_review','draft','published','void'), r.created_at DESC LIMIT ${per} OFFSET ${(page - 1) * per}`, params);
  const counts = await db.tenant.all(c, "SELECT status, COUNT(*) AS n FROM reports WHERE center_id = ? GROUP BY status", [c]);
  return { rows, total, page, per, counts, status: st };
}

function listView(ctx, d) {
  const cnt = (s) => (d.counts.find((x) => x.status === s) || { n: 0 }).n;
  const TABS = [['queue', 'در انتظار بررسی', cnt('needs_review') + cnt('draft')], ['published', 'منتشرشده', cnt('published')], ['void', 'باطل‌شده', cnt('void')]];
  const rows = d.rows.map((r) => {
    const warn = r.integrity_verdict && r.integrity_verdict !== 'VALID';
    return `<tr class="${warn ? 'row-warn' : ''}">
      <td><a href="/center/clients/${r.client_id}"><b>${e(r.first_name + ' ' + r.last_name)}</b></a><br><small class="mut">${e(r.client_code)}</small></td>
      <td><span class="mono">${e(r.code)}</span><br><small class="mut">${e(r.test_code)} · ${r.mode === 'fixed_full' ? 'کامل' : r.mode === 'fixed' ? 'ثابت' : 'تطبیقی'} · ${ids.toFaDigits(r.items_asked)} پرسش</small></td>
      <td>${e(ids.truncate(r.headline || r.one_line || '', 82))}</td>
      <td class="ta-c">${r.mean_T === null ? '—' : ids.toFaDigits(Math.round(Number(r.mean_T)))}</td>
      <td>${r.integrity_verdict ? L.statusBadge(r.integrity_verdict) : '—'}</td>
      <td>${L.statusBadge(r.status)}</td>
      <td>${r.published_at ? `<small>${e(ids.faDateShort(String(r.published_at)))}</small>` : `<small class="mut">${e(ids.faRelative(String(r.created_at)))}</small>`}</td>
      <td class="ta-l">${L.button(r.status === 'needs_review' ? 'بررسی' : 'مشاهده', '/center/reports/' + r.code, { small: true, kind: r.status === 'needs_review' ? 'primary' : 'ghost', icon: 'file' })}</td>
    </tr>`;
  }).join('');
  const base = '/center/reports';
  const content = `
  <div class="tabs">${TABS.map((t) => `<a class="${d.status === t[0] ? 'on' : ''}" href="${base}?status=${t[0]}">${e(t[1])} <b>${ids.toFaDigits(t[2])}</b></a>`).join('')}</div>
  <div class="toolbar">
    <form class="searchf"><input name="q" value="${e(ctx.query.q || '')}" placeholder="نام مراجع، کد پرونده یا کد گزارش"><select name="verdict"><option value="">همه احکام اعتبار</option>${['VALID', 'VALID_WITH_CAVEAT', 'QUESTIONABLE', 'INVALID'].map((v) => `<option value="${v}" ${ctx.query.verdict === v ? 'selected' : ''}>${L.STATUS_FA[v][0]}</option>`).join('')}</select><button class="btn" type="submit">فیلتر</button></form>
    <div class="toolbar-r"><a class="btn sm ghost" href="${base}?status=${d.status}&export=csv">خروجی CSV</a></div>
  </div>
  ${rows || L.empty(d.status === 'queue' ? 'صف بررسی خالی است — همه گزارش‌ها رسیدگی شده‌اند.' : 'موردی نیست.')}
  ${rows ? pager(d.page, d.total, d.per, base + '?status=' + d.status) : ''}`;
  return L.page(ctx, { heading: 'گزارش‌ها', sub: `${ids.toFaDigits(d.total)} گزارش`, content, wide: true, breadcrumbs: [ctx.center.name, 'گزارش‌ها'] });
}

/* ------------------------------ single report ----------------------------- */

async function view(ctx, code) {
  const r = await loadReport(ctx, code);
  if (!r.data) throw E.notFound('محتوای این گزارش در دسترس نیست.');
  const client = await db.tenant.one(ctx.scope, 'SELECT * FROM clients WHERE id = ? AND center_id = ?', [r.client_id, ctx.scope]);
  const reviews = await db.tenant.all(ctx.scope, 'SELECT rr.*, u.name FROM report_reviews rr JOIN users u ON u.id = rr.reviewer_id WHERE rr.report_id = ? ORDER BY rr.created_at DESC', [r.id]);
  const shares = await db.tenant.all(ctx.scope, 'SELECT * FROM report_shares WHERE report_id = ? ORDER BY created_at DESC LIMIT 10', [r.id]);
  const isClient = r.status === 'published' && ctx.user.role === 'client';
  const html = views.render(ctx, r.data, r, { mode: isClient ? 'client' : 'staff', watermark: isClient || r.status === 'published', sections: sectionList(r) });
  if (ctx.query.frame === 'print') return html;
  const panel = `
  <div class="rp-panel">
    ${r.status === 'needs_review' ? L.alertBox('amber', 'این گزارش هنوز تأیید نشده', 'متن پیش‌نویس برای مراجع قابل مشاهده نیست. پس از بررسی می‌توانید منتشر کنید یا با یادداشت به بازبینی برگردانید.') : ''}
    ${L.form('/center/reports/' + r.code + '/review', [
      { name: 'action', label: 'اقدام', type: 'select', value: 'publish', options: [{ v: 'publish', t: 'تأیید و انتشار برای مراجع' }, { v: 'revise', t: 'برگشت به بازبینی (با یادداشت)' }, { v: 'keep', t: 'فقط ثبت یادداشت داخلی' }, { v: 'void', t: 'باطل کردن گزارش' }] },
      { name: 'note', label: 'یادداشت', type: 'textarea', rows: 3, hint: 'یادداشت در پرونده می‌ماند؛ اگر گزارش باطل شود، دلیل آن در نسخه باطل‌شده درج می‌شود.' },
      { name: 'notify', label: 'پس از انتشار، به مراجع اطلاع داده شود (پیامک/درج در پیشخوان)', type: 'checkbox', value: '1' }
    ], { csrf: ctx.csrf, submit: '<button class="btn primary" type="submit">ثبت</button>', cls: 'review-form' })}
    <details class="meta-fold"><summary>تاریخچه بررسی (${ids.toFaDigits(reviews.length)}) و لینک‌های اشتراک</summary>
      ${reviews.length ? L.table([{ t: 'زمان', render: (x) => e(ids.faDateTime(String(x.created_at))) }, { t: 'کاربر', key: 'name' }, { t: 'اقدام', render: (x) => L.badge({ publish: 'انتشار', revise: 'بازگشت', keep: 'یادداشت', void: 'باطل' }[x.action] || x.action, x.action === 'publish' ? 'ok' : x.action === 'void' ? 'red' : 'gray') }, { t: 'یادداشت', render: (x) => e(ids.truncate(x.note || '', 90)) }], reviews, { dense: true }) : '<p class="mut">—</p>'}
      ${shares.length ? L.table([{ t: 'برچسب', key: 'label' }, { t: 'ساخت', render: (x) => e(ids.faDateShort(String(x.created_at))) }, { t: 'انقضا', render: (x) => (x.expires_at ? e(ids.faDateShort(String(x.expires_at))) : 'بی‌مهلت') }, { t: 'بازدید', align: 'c', render: (x) => ids.toFaDigits(x.views) }, { t: '', render: (x) => (x.revoked_at ? L.badge('لغو شده', 'gray') : `<a class="btn sm ghost" href="/s/${e(x.token)}">باز کردن</a>`)}], shares, { dense: true }) : ''}
    </details>
  </div>
  <script>window.__reportMeta=${JSON.stringify({ code: r.code, session: r.session_id, client: r.client_id, digest: r.digest, status: r.status })};</script>`;
  return html.replace('</main>', panel + '</main>');
}

function sectionList(r) {
  const t = r.data && r.data.template_sections;
  if (Array.isArray(t) && t.length) return t;
  return r.status === 'published' ? ['identity', 'headline', 'chart_radar', 'domains', 'facets', 'combinations', 'strengths', 'plan', 'questions', 'methodology', 'signature'] : null;
}

async function printView(ctx, code) {
  const r = await loadReport(ctx, code);
  if (!r.data) throw E.notFound('محتوای گزارش موجود نیست.');
  if (r.status === 'needs_review' || r.status === 'draft') {
    if (!CLINICAL.includes(ctx.user.role)) throw E.forbidden('پیش‌نویس فقط برای کارشناس قابل مشاهده است.');
  }
  await db.run('UPDATE reports SET downloads = downloads + 1 WHERE id = ?', [r.id]);
  return views.render(ctx, r.data, r, { mode: 'client', watermark: true, chromeless: true, sections: sectionList(r) });
}

async function review(ctx, code) {
  const r = await loadReport(ctx, code);
  const b = validate(ctx.body, {
    action: { type: 'enum', required: true, values: ['publish', 'revise', 'keep', 'void'], label: 'اقدام' },
    note: { type: 'text', max: 4000 },
    notify: { type: 'bool' }
  });
  const now = ids.sqlDate(new Date());
  const before = { status: r.status, reviewer: r.reviewed_by };
  await db.tx(async (t) => {
    await t.insert('report_reviews', { report_id: r.id, center_id: ctx.scope, reviewer_id: ctx.user.id, action: b.action, note: b.note || '', edits: JSON.stringify({ from: r.status }), created_at: now });
    if (b.action === 'publish') {
      await t.run("UPDATE reports SET status = 'published', reviewed_by = ?, reviewed_at = ?, published_by = ?, published_at = ?, reviewer_note = ?, updated_at = ? WHERE id = ? AND center_id = ?",
        [ctx.user.id, now, ctx.user.id, now, b.note || null, now, r.id, ctx.scope]);
    } else if (b.action === 'revise') {
      await t.run("UPDATE reports SET status = 'draft', reviewed_by = ?, reviewed_at = ?, reviewer_note = ?, updated_at = ? WHERE id = ? AND center_id = ?", [ctx.user.id, now, b.note || null, now, r.id, ctx.scope]);
    } else if (b.action === 'void') {
      await t.run("UPDATE reports SET status = 'void', void_reason = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ? AND center_id = ?", [b.note || 'باطل شد', ctx.user.id, now, now, r.id, ctx.scope]);
      await t.run('UPDATE report_shares SET revoked_at = NOW() WHERE report_id = ? AND revoked_at IS NULL', [r.id]);
    } else {
      await t.run('UPDATE reports SET reviewer_note = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ? AND center_id = ?', [b.note || '', ctx.user.id, now, now, r.id, ctx.scope]);
    }
    if (b.action === 'publish' && b.notify) {
      const cl = await t.one('SELECT id, first_name, last_name, phone_enc FROM clients WHERE id = ?', [r.client_id]);
      const phone = cl ? cr.unprotect(cl.phone_enc, config.security.dataKey || config.security.appKey) : '';
      await t.insert('notifications', {
        center_id: ctx.scope, to_type: 'client', to: phone || String(cl ? cl.id : ''), channel: phone ? 'sms' : 'inbox',
        template: 'report_published', subject: 'گزارش شما آماده است',
        body: `${cl ? cl.first_name : 'مراجع'} عزیز، گزارش آزمون شما در ${ctx.center.name} آماده مشاهده است. کد گزارش: ${r.code}`,
        payload: JSON.stringify({ report: r.code, client: r.client_id }), status: 'pending', created_at: now
      });
      await t.insert('jobs', { kind: 'notify.send', payload: JSON.stringify({ notification: 'latest', report: r.code }), run_at: now, status: 'queued', created_at: now });
    }
  });
  await tenancy.audit(ctx, 'report.' + b.action, { type: 'report', id: r.id }, { code: r.code, before, note: ids.truncate(b.note || '', 160) });
  ctx.flash = { type: b.action === 'void' ? 'info' : 'ok', text: { publish: 'گزارش منتشر شد و برای مراجع قابل مشاهده است.', revise: 'گزارش به بازبینی برگشت.', keep: 'یادداشت ثبت شد.', void: 'گزارش باطل شد و همه لینک‌های اشتراک آن لغو گردید.' }[b.action] };
  return ctx.redirect('/center/reports/' + r.code);
}

/* --------------------------------- sharing -------------------------------- */

async function createShare(ctx, code) {
  const r = await loadReport(ctx, code);
  if (r.status !== 'published') throw E.badRequest('فقط گزارش منتشرشده قابل اشتراک‌گذاری است.');
  const b = validate(ctx.body, {
    label: { type: 'string', max: 120, default: 'لینک اشتراک' },
    days: { type: 'int', min: 0, max: 365, default: 30 },
    pin: { type: 'bool' },
    download: { type: 'bool', default: true }
  });
  const token = cr.randomBytes(18).toString('base64url').replace(/[^A-Za-z0-9]/g, '').slice(0, 24);
  const pin = b.pin ? cr.randomDigits(4) : '';
  const expires = b.days ? ids.sqlDate(new Date(Date.now() + b.days * 86400000)) : null;
  await db.tenant.run(ctx.scope,
    'INSERT INTO report_shares (report_id, center_id, token, label, pin, expires_at, allow_download, watermark, created_at) VALUES (?,?,?,?,?,?,?,?,NOW())',
    [r.id, ctx.scope, token, b.label, pin, expires, b.download ? 1 : 0, 1]);
  await db.tenant.run(ctx.scope, 'UPDATE reports SET share_token = ?, share_expires_at = ? WHERE id = ?', [token, expires, r.id]);
  await tenancy.audit(ctx, 'report.share', { type: 'report', id: r.id }, { token: token.slice(0, 6) + '…', days: b.days, pin: !!b.pin });
  ctx.flash = { type: 'ok', text: 'لینک ساخته شد.' + (pin ? ' رمز: ' + ids.toFaDigits(pin) : ''), link: '/s/' + token, linkText: 'باز کردن لینک' };
  return ctx.redirect('/center/reports/' + code);
}

async function shareView(ctx) {
  const token = String(ctx.params.token || '');
  if (!/^[A-Za-z0-9_-]{16,32}$/.test(token)) throw E.notFound('لینک یافت نشد.');
  const sh = await db.one('SELECT * FROM report_shares WHERE token = ? LIMIT 1', [token]);
  if (!sh || sh.revoked_at) throw E.notFound('این لینک لغو شده است.');
  if (sh.expires_at && new Date(String(sh.expires_at).replace(' ', 'T') + 'Z') < new Date()) throw E.gone('مهلت مشاهده این لینک تمام شده است.');
  const rep = await db.one('SELECT * FROM reports WHERE id = ? AND status <> ?', [sh.report_id, 'void']);
  if (!rep) throw E.notFound('گزارش در دسترس نیست.');
  const unlocked = !sh.pin || ctx.session_share_ok === true || String(ctx.query.pin || '') === sh.pin;
  if (!unlocked) return pinForm(ctx, sh);
  await db.run('UPDATE report_shares SET views = views + 1, last_ip = ? WHERE id = ?', [(ctx.ip || '').slice(0, 45), sh.id]);
  const data = ids.parseJsonSafe(rep.data, null);
  if (!data) throw E.notFound('محتوای گزارش موجود نیست.');
  const c = await db.one('SELECT * FROM centers WHERE id = ?', [rep.center_id]);
  return views.render(Object.assign({}, ctx, { center: c, user: ctx.user || null }), data, rep, { mode: 'client', watermark: true, chromeless: false, sections: ['identity', 'headline', 'chart_radar', 'domains', 'facets', 'strengths', 'plan', 'methodology', 'signature'] });
}

function pinForm(ctx, sh) {
  const body = `<div class="fcard" style="max-width:460px;margin:40px auto">
    <h2>این لینک رمز دارد</h2>
    <p class="mut">رمز ۴ رقمی را از مرکز دریافت کنید.</p>
    <form method="get"><input type="hidden" name="pin"><input name="pin" inputmode="numeric" maxlength="4" class="otp sm" required>
    <button class="btn primary block" type="submit">مشاهده</button></form>
  </div>`;
  return L.faShell(ctx, { title: 'لینک گزارش', center: null, content: body });
}

/* ------------------------------- verification ----------------------------- */

async function verifyGet(ctx) {
  const body = `<div class="vf-card">
  <h2>بررسی اصالت گزارش</h2>
  <p class="mut">کد گزارش (مثلاً RPT-A1B2C3) و در صورت وجود، کد مرکز را وارد کنید. ما فقط وضعیت و اثر دیجیتال گزارش را نشان می‌دهیم — هیچ پاسخ یا نمره‌ای فاش نمی‌شود.</p>
  ${L.form('/verify', [
    { name: 'code', label: 'کد گزارش', required: true, attrs: 'autofocus class="mono"' },
    { name: 'center', label: 'کد مرکز (اختیاری)', attrs: 'class="mono"' }
  ], { csrf: ctx.csrf, method: 'get', cls: 'vf-form', submit: '<button class="btn primary" type="submit">بررسی</button>' })}
</div>`;
  return L.page(ctx, { heading: 'بررسی اصالت', content: body, chromeless: false, bodyClass: 'verify-landing' });
}

async function verifyPost(ctx) {
  const b = validate(Object.assign({}, ctx.query, ctx.body), {
    code: { type: 'code', required: true, max: 24 },
    center: { type: 'code', max: 24 }
  });
  await sec.limit(ctx, 'verify', 12, 6);
  const rep = await db.one(
    `SELECT r.code, r.status, r.digest, r.published_at, r.test_code, r.created_at, c.name AS center_name, c.code AS center_code
     FROM reports r JOIN centers c ON c.id = r.center_id WHERE r.code = ? LIMIT 1`, [b.code]);
  const result = !rep ? 'unknown' : b.center && rep.center_code && rep.center_code !== b.center ? 'center_mismatch' : rep.status === 'void' ? 'void' : 'valid';
  await db.run('INSERT INTO report_verifications (report_code, center_code, digest, result, ip, created_at) VALUES (?,?,?,?,?,NOW())',
    [b.code, b.center || null, rep ? rep.digest : null, result, (ctx.ip || '').slice(0, 45)]);
  if (!rep) {
    return L.page(ctx, { heading: 'بررسی اصالت', content: views.verifyPageBody ? views.verifyPageBody(ctx, { status: 'unknown' }) : notFoundVerify(ctx), bodyClass: 'verify-landing' });
  }
  return views.verifyPage(ctx, { code: rep.code, digest: rep.digest, status: rep.status, center_name: rep.center_name, test_code: rep.test_code, published_at: rep.published_at }, null);
}

function notFoundVerify(ctx) {
  return `<div class="vf"><div class="vf-badge bad">${L.icon('warn', 22)}</div><h2>چنین گزارشی ثبت نشده است</h2>
  <p class="mut">کد وارد شده در این سامانه یافت نشد. اگر از صحت کد مطمئن هستید با مرکز صادرکننده تماس بگیرید.</p>
  <a class="btn" href="/verify">تلاش دوباره</a></div>`;
}

/* ------------------------------- regenerate ------------------------------- */

async function regenerate(ctx, code) {
  const r = await loadReport(ctx, code);
  const sess = await db.tenant.one(ctx.scope, 'SELECT * FROM assessment_sessions WHERE id = ? AND center_id = ?', [r.session_id, ctx.scope]);
  const scores = await db.tenant.all(ctx.scope, 'SELECT * FROM scores WHERE session_id = ?', [sess.id]);
  const vals = await db.tenant.all(ctx.scope, 'SELECT * FROM validity_indices WHERE session_id = ?', [sess.id]);
  const domains = scores.filter((s) => s.level === 'domain');
  const facetRows = scores.filter((s) => s.level === 'facet');
  const rebuilt = reportDomain.assemble({
    scored: shapeFromScores(sess, domains, facetRows, vals),
    integrity: { verdict: sess.integrity_verdict, integrity_score: Number(sess.integrity_score) || null, explanation: [], breakdown: null, hard_fail: ids.parseJsonSafe(sess.flags, []) || [], soft_warn: [] },
    respondent: await db.tenant.one(ctx.scope, 'SELECT * FROM clients WHERE id = ? AND center_id = ?', [sess.client_id, ctx.scope]),
    center: await db.one('SELECT * FROM centers WHERE id = ?', [ctx.scope]),
    session: sess, test: await db.one('SELECT * FROM tests WHERE id = ?', [sess.test_id]),
    engine: null, staff: { name: ctx.user.name }, reportCode: r.code, includeItemLog: false
  });
  const next = r.version + 1;
  const now = ids.sqlDate(new Date());
  await db.tx(async (t) => {
    await t.insert('reports', {
      code: r.code + '-R' + ids.toEnDigits(String(next)), center_id: ctx.scope, client_id: r.client_id, session_id: r.session_id,
      test_id: r.test_id, test_code: r.test_code, status: 'draft', version: next, prev_report_id: r.id,
      data: JSON.stringify(rebuilt), digest: rebuilt.digest, headline: rebuilt.headline.one_line, one_line: rebuilt.headline.one_line,
      mean_T: rebuilt.stats.mean_T, integrity_verdict: rebuilt.integrity ? rebuilt.integrity.verdict : null,
      validity_score: rebuilt.validity ? rebuilt.validity.validity_score : 100, created_by: ctx.user.id, created_at: now, updated_at: now
    });
    await t.insert('report_reviews', { report_id: r.id, center_id: ctx.scope, reviewer_id: ctx.user.id, action: 'keep', note: 'نسخه تازه از روی نمرات ذخیره‌شده ساخته شد.', edits: JSON.stringify({ version: next }), created_at: now });
  });
  await tenancy.audit(ctx, 'report.regenerate', { type: 'report', id: r.id }, { version: next });
  ctx.flash = { type: 'ok', text: 'نسخه تازه به‌عنوان پیش‌نویس ساخته شد؛ نسخه قبلی بایگانی می‌ماند.' };
  return ctx.redirect('/center/reports/' + r.code + '-R' + next);
}

function shapeFromScores(sess, domains, facets, validity) {
  const meta = require('../domain/neo-meta');
  const nameOf = (code) => { const d = meta.DOMAINS.find((x) => x.code === code); if (d) return d.name; for (const dd of meta.DOMAINS) { const f = dd.facets.find((x) => x.code === code); if (f) return f.name; } return code; };
  return {
    meta: { mode: sess.mode, items_asked: sess.items_asked, trait_items: sess.trait_items || 0, validity_items: sess.validity_items || 0, mean_T: sess.mean_T ? Number(sess.mean_T) : null, norm_key: 'iran-adult-pilot-1.0', age_band: null },
    domains: domains.map((d) => ({
      code: d.param, name: nameOf(d.param), T: Number(d.T), raw: d.raw, n: d.n_items, se: Number(d.se), percentile: Number(d.percentile),
      band: d.band, band_label: (meta.bandByCode(d.band) || {}).label, colour: (meta.bandByCode(d.band) || {}).color, colour_band: (meta.bandByCode(d.band) || {}).color,
      theta: Number(d.theta), confidence: d.confidence, boundary: !!Number(d.boundary), stop_reason: d.stop_reason, reliability: d.reliability,
      raw_projected: d.raw_projected, facets: facets.filter((f) => String(f.param).indexOf(d.param) === 0).map((f) => ({
        code: f.param, name: nameOf(f.param), T: Number(f.T), raw: f.raw, n: f.n_items, se: Number(f.se), band: f.band, colour: (meta.bandByCode(f.band) || {}).color, usable: !!Number(f.usable)
      }))
    })),
    validity: { indices: validity.map((v) => ({ code: v.scale, label: v.label, value: v.value, t: v.t, verdict: v.verdict, detail: ids.parseJsonSafe(v.detail, {}) })), validity_score: Number(sess.validity_score) || 0, verdict: (validity.find((v) => v.verdict === 'fail') ? 'fail' : validity.find((v) => v.verdict === 'warn') ? 'warn' : 'ok') }
  };
}

function pager(page, total, per, base) {
  const pages = Math.ceil(total / per);
  if (pages <= 1) return '';
  const sep = base.indexOf('?') >= 0 ? '&' : '?';
  return `<div class="pager">${page > 1 ? `<a href="${base}${sep}page=${page - 1}">قبلی</a>` : ''}<span>${ids.toFaDigits(page)} از ${ids.toFaDigits(pages)}</span>${page < pages ? `<a href="${base}${sep}page=${page + 1}">بعدی</a>` : ''}</div>`;
}
const e = ids.escapeHtml;

/* --------------------------------- routes --------------------------------- */

function routes(router) {
  router.get('/center/reports', { roles: ['center_owner', 'psychologist', 'receptionist'], center: true }, async (ctx) => {
    if (ctx.query.export === 'csv') return exportCsv(ctx);
    return listView(ctx, await list(ctx));
  });
  // the sidebar's "صف بررسی" — same list, forced to the unreleased queue
  router.get('/center/review', { roles: CLINICAL, center: true }, async (ctx) => {
    if (!ctx.query.status) ctx.query.status = 'queue';
    return listView(ctx, await list(ctx));
  });
  router.get('/center/reports/:code', { roles: CLINICAL, center: true }, async (ctx) => view(ctx, ctx.params.code));
  router.get('/center/reports/:code/html', { roles: CLINICAL, center: true }, async (ctx) => printView(ctx, ctx.params.code));
  router.post('/center/reports/:code/review', { roles: CLINICAL, center: true }, async (ctx) => review(ctx, ctx.params.code));
  router.post('/center/reports/:code/share', { roles: CLINICAL, center: true }, async (ctx) => createShare(ctx, ctx.params.code));
  router.post('/center/reports/:code/regenerate', { roles: CLINICAL, center: true }, async (ctx) => regenerate(ctx, ctx.params.code));
  router.get('/s/:token', { public: true }, async (ctx) => shareView(ctx));
  router.get('/verify', { public: true, csrf: false }, async (ctx) => verifyGet(ctx));
  router.post('/verify', { public: true }, async (ctx) => verifyPost(ctx));
  router.get('/api/v1/reports', { roles: CLINICAL, center: true, api: true }, async (ctx) => {
    const d = await list(ctx);
    return { total: d.total, rows: d.rows.map((r) => ({ code: r.code, status: r.status, verdict: r.integrity_verdict, mean_T: r.mean_T, client: r.first_name + ' ' + r.last_name, published_at: r.published_at })) };
  });
}

async function exportCsv(ctx) {
  const d = await list(Object.assign({}, ctx, { query: Object.assign({}, ctx.query, { page: '1' }) }));
  const rows = await db.tenant.all(ctx.scope, `SELECT r.code, r.status, r.integrity_verdict, r.mean_T, r.created_at, cl.code AS client_code, cl.first_name, cl.last_name FROM reports r JOIN clients cl ON cl.id=r.client_id WHERE r.center_id = ? ORDER BY r.created_at DESC LIMIT 5000`, [ctx.scope]);
  await tenancy.audit(ctx, 'center.export', { type: 'center', id: ctx.scope }, { kind: 'reports.csv', rows: rows.length });
  ctx.res.set('Content-Type', 'text/csv; charset=utf-8');
  ctx.res.set('Content-Disposition', 'attachment; filename="reports.csv"');
  ctx.res.writeHead(200).end('\uFEFF' + ids.toCsv(rows));
  return null;
}

module.exports = { routes, list, listView, view, review, loadReport, verifyPost, shareView, regenerate, sectionList, CLINICAL };
