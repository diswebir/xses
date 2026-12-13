'use strict';
/**
 * The analytical report — the single artifact the centre hands to the client.
 * Rendered from the stored report JSON, so it prints identically a year later
 * even if wording or norms change afterwards.
 *
 * render(ctx, report, row, opts)
 *   report: assembled object from src/domain/report.js
 *   row:    { code, status, published_at, ... } from the reports table
 *   opts:   { mode: 'client'|'staff'|'preview', watermark: bool, sections: [] }
 */

const L = require('./layout');
const ids = require('../core/ids');
const meta = require('../domain/neo-meta');
const crypto = require('crypto');

const e = ids.escapeHtml;

const BAND_COL = { low: '#4f77c9', mid: '#2c9d6f', high: '#e0762f', very_high: '#c0392b', very_low: '#7a5cc6' };

function tone(t) { return t > 65 || t < 35 ? (t > 76 || t < 24 ? 'bad' : 'warn') : 'ok'; }
function colFor(t) { return t >= 76 ? BAND_COL.very_high : t > 65 ? BAND_COL.high : t >= 35 ? BAND_COL.mid : t > 24 ? BAND_COL.low : BAND_COL.very_low; }
function Fa(n) { return ids.toFaDigits(Math.round(Number(n) || 0)); }

/* ---------------------------------- shell --------------------------------- */

function render(ctx, r, row, opts) {
  opts = opts || {};
  if (!r || !r.profile) return fallback(ctx, row);
  const want = opts.sections || (row && row.sections) || null;
  const has = (k) => !want || want.indexOf(k) >= 0;
  const clientMode = opts.mode === 'client';
  const verify = `${(r.identity && r.identity.center && r.identity.center.code) || ''}${(row && row.code) || r.code || ''}`;
  const head = `
<div class="rp-top">
  <div class="rp-brand">
    <span class="rp-logo">X</span>
    <div><b>${e((r.identity.center && r.identity.center.name) || 'مرکز')}</b>
      <small>${e((r.identity.center && r.identity.center.city) || '')}${r.identity.center && r.identity.center.phone ? ' · ' + e(r.identity.center.phone) : ''}</small></div>
  </div>
  <div class="rp-id">
    <span>گزارش</span><b class="mono">${e((row && row.code) || r.code)}</b>
    <small>صدور: ${e(ids.faDate(String((row && row.published_at) || r.generated_at)))}</small>
  </div>
</div>`;

  const body = `
<article class="rp ${clientMode ? 'rp-client' : 'rp-staff'}">
  ${head}
  ${has('identity') ? identity(r) : ''}
  ${has('headline') ? headline(r) : ''}
  ${!clientMode && has('validity') ? validity(r) : ''}
  ${clientMode && has('validity_brief') ? validityBrief(r) : ''}
  ${has('chart_radar') ? radarBlock(r) : ''}
  ${has('domains') ? domains(r) : ''}
  ${has('facets') ? facets(r) : ''}
  ${has('combinations') ? combinations(r) : ''}
  ${has('strengths') ? strengths(r) : ''}
  ${has('plan') ? plan(r) : ''}
  ${has('questions') ? questions(r) : ''}
  ${has('referrals') ? referrals(r) : ''}
  ${!clientMode && has('item_log') ? itemLog(r) : ''}
  ${has('methodology') ? methodology(r, clientMode) : ''}
  ${has('signature') ? signature(r, row, verify, clientMode) : ''}
</article>
${opts.watermark ? `<div class="rp-wm" aria-hidden="true"><span>${e((r.identity.client && r.identity.client.code) || '')}</span><span>${e((row && row.code) || r.code)}</span></div>` : ''}
${clientMode ? '' : `<div class="rp-actions">
  <button class="btn primary" onclick="window.print()">${L.icon('print', 17)} چاپ یا ذخیره PDF</button>
  <button class="btn" data-copy="${e(verify)}">کپی کد اصالت</button>
  <a class="btn ghost" href="/center/reports/${e((row && row.code) || r.code)}/html">نسخه بدون منو</a>
  ${opts.mode === 'staff' ? `<a class="btn ghost" href="/center/reports/${e((row && row.code) || r.code)}/share">${L.icon('link', 16)} لینک اشتراک‌گذاری</a>` : ''}
</div>`}`;

  return L.page(ctx, {
    heading: clientMode ? 'گزارش شما' : 'گزارش ' + ((r.identity.client && r.identity.client.name) || ''),
    sub: r.identity.test.name,
    content: body,
    wide: true,
    chromeless: !!opts.chromeless,
    bodyClass: 'report-body',
    head: '<link rel="stylesheet" href="/assets/css/print.css?v=1.0.0" media="print">' + (clientMode ? `<meta name="robots" content="noindex">` : ''),
    back: clientMode ? '/p/hall' : '/center/reports',
    breadcrumbs: [ctx.center ? ctx.center.name : 'گزارش', ((r.identity.client && r.identity.client.name) || '')]
  });
}

function fallback(ctx, row) {
  return L.page(ctx, { heading: 'گزارش', content: L.empty('ساختار این گزارش معتبر نیست یا با نسخه سامانه هم‌خوانی ندارد.', L.button('بازگشت', '/center/reports', { kind: 'primary' })) });
}

/* -------------------------------- sections -------------------------------- */

function identity(r) {
  const c = r.identity.client || {};
  const s = r.identity.session || {};
  return `<section class="rp-sec rp-idsec">
  <div><h4>${e(c.name || '—')}</h4>
    <p class="mut">${[c.code ? 'پرونده ' + e(c.code) : '', c.age ? Fa(c.age) + ' ساله' : '', genderFa(c.gender), c.education ? e(c.education) : '', c.occupation ? e(c.occupation) : ''].filter(Boolean).join(' · ')}</p>
  </div>
  <div class="rp-idmeta">
    <div><small>آزمون</small><b>${e(r.identity.test.name)}</b></div>
    <div><small>شیوه اجرا</small><b>${e(s.mode === 'fixed_full' ? 'فرم کامل' : s.mode === 'fixed' ? 'کوتاه ثابت' : 'تطبیقی')}</b></div>
    <div><small>مدت اجرا</small><b>${s.duration_min ? Fa(s.duration_min) + ' دقیقه' : '—'}</b></div>
    <div><small>صادرکننده</small><b>${e(r.identity.assigned_by || '—')}</b></div>
  </div>
</section>`;
}
function genderFa(g) { return g === 'male' ? 'مرد' : g === 'female' ? 'زن' : ''; }

function headline(r) {
  const h = r.headline || {};
  return `<section class="rp-sec">
  <div class="rp-headline">${e(h.one_line || '')}</div>
  ${h.child_summary ? `<p class="rp-child">${e(h.child_summary)}</p>` : ''}
  ${h.summary ? `<p class="rp-sum">${e(h.summary)}</p>` : ''}
</section>`;
}

function validity(r) {
  const v = r.validity || {};
  const integ = r.integrity || {};
  const rows = (v.indices || []).map((x) => `<tr>
    <td><b>${e(x.label || x.code)}</b><br><small class="mut">${e(shortReason(x))}</small></td>
    <td class="ta-c">${x.value === null || x.value === undefined ? '—' : Fa(x.value)}</td>
    <td class="ta-c">${x.t ? Fa(x.t) : '—'}</td>
    <td>${L.badge(VERDICT[x.verdict] || x.verdict, ({ ok: 'ok', warn: 'amber', fail: 'red', info: 'gray' })[x.verdict] || 'gray')}</td>
  </tr>`).join('');
  return `<section class="rp-sec">
  <h3>اعتبار و یکپارچگی پاسخ‌ها</h3>
  <div class="rp-scores">
    <div><small>امتیاز اعتبار</small><b>${Fa(v.validity_score)}</b></div>
    <div><small>امتیاز یکپارچگی</small><b>${Fa(integ.score)}</b></div>
    <div><small>حکم</small><b class="vp-${(integ.verdict || '').toLowerCase()}">${e(INTEG_FA[integ.verdict] || integ.verdict || '—')}</b></div>
  </div>
  ${integ.explanation ? `<p class="rp-note">${e(integ.explanation)}</p>` : ''}
  ${rows ? `<div class="tw"><table class="tb"><thead><tr><th>شاخص</th><th class="ta-c">مقدار</th><th class="ta-c">T</th><th>وضعیت</th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}
  ${(integ.hard_fail || []).length || (integ.soft_warn || []).length ? `<ul class="rp-flags">${(integ.hard_fail || []).map((f) => `<li class="bad">${e(FLAG_FA[f] || f)}</li>`).join('')}${(integ.soft_warn || []).map((f) => `<li class="warn">${e(FLAG_FA[f] || f)}</li>`).join('')}</ul>` : ''}
</section>`;
}
function validityBrief(r) {
  const v = r.validity || {};
  const ok = (v.verdict || 'ok') === 'ok';
  return `<p class="rp-brief ${ok ? 'ok' : 'warn'}">${L.icon(ok ? 'check' : 'warn', 16)} پاسخ‌های این آزمون از نظر سازگاری درونی ${ok ? 'مناسب' : 'نیازمند توجه'} ارزیابی شد. ${ok ? '' : 'در تفسیر نهایی، متخصص مرکز این نکته را در نظر گرفته است.'}</p>`;
}
function shortReason(x) {
  const d = x.detail || {};
  if (x.code === 'INF' && d.pairs) return `${Fa(d.pairs)} جفت سوال بازبینی شد`;
  if (x.code === 'ELV') return 'میانگین پنج بُعد؛ بالاتر از ۷۰ غیرممکن است';
  if (x.code === 'SOC') return 'تضاد خودسنجی با شاخص‌های دیگر';
  if (x.code === 'MTT') return `کمترین زمان پاسخ: ${d.min ? Math.round(d.min / 100) / 10 : '—'} ثانیه`;
  if (x.code === 'RTV') return `میانگین زمان پاسخ: ${d.mean ? Math.round(d.mean / 100) / 10 : '—'} ثانیه`;
  if (x.code === 'POS' || x.code === 'NEG') return 'پاسخ‌های همیشه مثبت یا همیشه منفی';
  return '';
}

const VERDICT = { ok: 'سالم', warn: 'با احتیاط', fail: 'نامعتبر', info: 'راهنما', na: '—' };
const INTEG_FA = { VALID: 'معتبر', VALID_WITH_CAVEAT: 'معتبر با نکته', QUESTIONABLE: 'نیازمند بازبینی', INVALID: 'غیرقابل اتکا' };
const FLAG_FA = {
  TOO_FAST: 'پاسخ‌های غیرمعمولاً سریع', TAB_BLUR: 'خروج از صفحه در حین آزمون', VIS_HIDDEN: 'پنهان شدن صفحه',
  FULLSCREEN_EXIT: 'خروج از حالت تمام‌صفحه', PASTE: 'چسباندن متن', AUTOMATION: 'احتمال استفاده از ابزار خودکار',
  MULTI_TAB: 'باز کردن تب دیگر', LONG_ABSENCE: 'غیبت طولانی', CLOCK_SKEW: 'اختلاف ساعت دستگاه',
  REWRITE_ATTEMPT: 'تلاش برای بازنویسی پاسخ', FORGED_SEQ: 'پاسخ خارج از توالی', DEVTOOLS_OPEN: 'باز کردن ابزار توسعه‌دهنده',
  SEQ_MISMATCH: 'ناهماهگی شماره سوال', RESYNC: 'همگام‌سازی پاسخ‌های آفلاین', DEVICE_CHANGE: 'تغییر دستگاه در میانه آزمون'
};

function radarBlock(r) {
  const rd = r.profile.radar;
  return `<section class="rp-sec"><h3>نمودار پنج‌بعدی</h3>
  <div class="rp-radar">${radarSVG(rd)}${domainBars(rd)}</div>
  <p class="mut sm">طیف‌ها بر پایه T (میانگین ۵۰، انحراف معیار ۱۰) رسم شده‌اند. خط‌چین، محدوده خطای اندازه‌گیری هر بُعد است.</p>
</section>`;
}

function radarSVG(rd) {
  const n = rd.labels.length || 5, cx = 150, cy = 145, R = 105;
  const pt = (i, v) => {
    const ang = (-90 + (i * 360) / n) * Math.PI / 180;
    const rr = (ids.clamp(v, 10, 95) - 10) / 85 * R;
    return [cx + rr * Math.cos(ang), cy + rr * Math.sin(ang)];
  };
  let rings = '';
  [25, 35, 50, 65, 75].forEach((v) => {
    rings += `<polygon class="${v === 50 ? 'mid' : ''}" points="${Array.from({ length: n }, (_, i) => pt(i, v).map((p) => p.toFixed(1)).join(',')).join(' ')}"/>`;
  });
  let axes = '', labels = '';
  for (let i = 0; i < n; i++) {
    const [x, y] = pt(i, 95);
    axes += `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`;
    const [lx, ly] = pt(i, 112);
    labels += `<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="middle" class="rl">${e(rd.labels[i])}<tspan dy="13" class="rv">${Fa(rd.values[i])}</tspan></text>`;
  }
  const pts = rd.values.map((v, i) => pt(i, v));
  const poly = pts.map((p) => p.map((q) => q.toFixed(1)).join(',')).join(' ');
  const ci = rd.values.map((v, i) => pt(i, rd.ci_high[i])).map((p) => p.map((q) => q.toFixed(1)).join(',')).join(' ');
  const ci2 = rd.values.map((v, i) => pt(i, rd.ci_low[i])).map((p) => p.map((q) => q.toFixed(1)).join(',')).reverse().join(' ');
  const dots = pts.map((p, i) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.4" fill="${colFor(rd.values[i])}"/>`).join('');
  return `<svg viewBox="0 0 300 300" class="rp-svg" role="img" aria-label="نمودار پنج‌بعدی شخصیت">
    <g class="rings">${rings}</g><g class="axes">${axes}</g>
    <polygon class="ci" points="${ci} ${ci2}"/>
    <polygon class="shape" points="${poly}"/>${dots}<g class="rlabels">${labels}</g>
  </svg>`;
}

function domainBars(rd) {
  return `<ul class="rp-bars">${rd.labels.map((lb, i) => {
    const v = rd.values[i];
    return `<li><span class="bl">${e(lb)}</span>
      <span class="bt"><i style="width:${ids.clamp(((v - 20) / 60) * 100, 1, 100)}%;background:${colFor(v)}"></i></span>
      <b>${Fa(v)}</b><em>${e(rd.bandLabels[i] || '')}</em></li>`;
  }).join('')}</ul>`;
}

function domains(r) {
  const rows = (r.profile.rows || []).filter((x) => x.level === 'domain');
  const texts = (r.interpretation && r.interpretation.domains) || [];
  return `<section class="rp-sec"><h3>پنج عامل اصلی</h3>
  ${rows.map((d) => {
    const t = texts.find((x) => x.code === d.code) || {};
    return `<div class="rp-dom">
      <div class="rp-dom-h"><span class="dot" style="background:${colFor(d.T)}"></span><b>${e(d.name)}</b>
        <span class="rp-t">T=${Fa(d.T)}</span><span class="mut">صدک ${Fa(d.pct)} · ${e(d.band_label || '')}</span>
        <span class="mut sm">±${Math.round(d.se * 10)} (خطای اندازه‌گیری) · ${Fa(d.n)} پرسش</span></div>
      ${t.headline ? `<p class="rp-dh">${e(t.headline)}</p>` : ''}
      ${t.text ? `<p class="rp-dt">${e(t.text)}</p>` : ''}
      ${t.work ? `<p class="rp-dw"><small>در محیط کار و درس</small>${e(t.work)}</p>` : ''}
      ${t.relation ? `<p class="rp-dw"><small>در روابط</small>${e(t.relation)}</p>` : ''}
      ${t.stress ? `<p class="rp-dw"><small>ذات استرس</small>${e(t.stress)}</p>` : ''}
      ${t.growth ? `<div class="rp-growth">${L.icon('spark', 15)} ${e(t.growth)}</div>` : ''}
    </div>`;
  }).join('')}</section>`;
}

function facets(r) {
  const groups = r.profile.facets || [];
  const byCode = {};
  ((r.interpretation && r.interpretation.domains) || []).forEach((d) => (d.facets || []).forEach((f) => { byCode[f.code] = f; }));
  return `<section class="rp-sec"><h3>سی ریزمقیاس</h3>
  ${groups.map((g) => `<div class="rp-fgroup">
    <div class="rp-fgh"><b>${e(g.name || (DOMAIN_FA[g.code] || g.code))}</b></div>
    ${(g.items || []).map((f) => {
      const t = byCode[f.code] || {};
      const tv = Number(f.T);
      const ok = f.T !== null && f.T !== undefined && !isNaN(tv);
      return `<div class="rp-facet ${f.usable ? '' : 'weak'}">
      <span class="fl" title="${e(f.label || f.code)}">${e(f.label || f.code)}</span>
      <span class="ft"><i style="width:${ok ? ids.clamp(((tv - 20) / 60) * 100, 1, 100) : 0}%;background:${ok ? (f.colour || colFor(tv)) : '#c9ced6'}"></i></span>
      <b>${ok ? Fa(tv) : '—'}</b>
      ${t.text ? `<span class="fx">${e(t.text)}</span>` : `<span class="fx mut">${e(t.tip || '')}</span>`}
      ${!f.usable ? '<span class="fwarn">کم‌دقت</span>' : ''}
    </div>`; }).join('')}
  </div>`).join('')}
  <p class="mut sm">ریزمقیاس‌هایی که با «کم‌دقت» علامت خورده‌اند کمتر از سه پرسش اندازه‌گیری شده‌اند؛ فقط در کنار نمره بُعد اصلی معنا دارند.</p>
</section>`;
}
const DOMAIN_FA = {};
meta.DOMAINS.forEach((d) => { DOMAIN_FA[d.code] = d.name; });

function combinations(r) {
  const cs = (r.interpretation && r.interpretation.combinations) || [];
  if (!cs.length) return '';
  return `<section class="rp-sec"><h3>ترکیب‌های معنادار</h3>
  <div class="rp-combos">${cs.map((c) => `<div class="rp-combo">
    <b>${e(c.title)}</b><p>${e(c.text)}</p>${c.tag ? `<span class="tag-s">${e(c.tag)}</span>` : ''}</div>`).join('')}</div>
  <p class="mut sm">این بخش نتیجه جمع جبری نمرات نیست؛ الگویی است که از هم‌زمانی چند ویژگی پرنمره یا کم‌نمره بیرون می‌آید.</p>
</section>`;
}

function strengths(r) {
  const s = (r.interpretation && r.interpretation.strengths) || [];
  const w = (r.interpretation && r.interpretation.watch) || [];
  return `<section class="rp-sec"><div class="rp-two">
    <div><h4 class="good">${L.icon('check', 16)} نقاط قوت</h4><ul class="rp-list good">${s.map((x) => `<li>${e(typeof x === 'string' ? x : x.text)}</li>`).join('') || '<li class="mut">مورد مشخصی در این پروفایل برجسته نیست.</li>'}</ul></div>
    <div><h4 class="watch">${L.icon('warn', 16)} جاهایی که ارزش توجه دارد</h4><ul class="rp-list watch">${w.map((x) => `<li>${e(typeof x === 'string' ? x : x.text)}</li>`).join('') || '<li class="mut">—</li>'}</ul></div>
  </div></section>`;
}

function plan(r) {
  const p = (r.action && r.action.plan) || [];
  if (!p.length) return '';
  return `<section class="rp-sec"><h3>برنامه پیشنهادی</h3>
  <ol class="rp-plan">${p.map((x) => `<li><b>${e(x.title || '')}</b>${x.text ? `<p>${e(x.text)}</p>` : ''}${x.period ? `<span class="period">${e(x.period)}</span>` : ''}</li>`).join('')}</ol>
</section>`;
}

function questions(r) {
  const q = (r.action && r.action.questions) || [];
  if (!q.length) return '';
  return `<section class="rp-sec"><h3>چند پرسش برای جلسه بعد</h3>
  <ul class="rp-q">${q.map((x) => `<li>${e(typeof x === 'string' ? x : x.text)}</li>`).join('')}</ul>
</section>`;
}

function referrals(r) {
  const list = (r.clinical && r.clinical.referrals) || [];
  if (!list.length) return '';
  const tone = { high: 'bad', medium: 'warn', low: 'info' };
  return `<section class="rp-sec"><h3>پیشنهاد ارجاع</h3>
  <ul class="rp-ref">${list.map((x) => `<li class="${x.level}"><b>${e(x.title)}</b><span>${e(x.text)}</span>${x.why ? `<small class="mut">${e(x.why)}</small>` : ''}</li>`).join('')}</ul>
  ${r.clinical.release_recommendation ? `<div class="rp-rel ${r.clinical.release_recommendation.tone}">${L.icon('shield', 16)} ${e(r.clinical.release_recommendation.text)}</div>` : ''}
</section>`;
}

function itemLog(r) {
  const log = r.item_log || [];
  if (!log.length) return '';
  return `<details class="rp-log"><summary>پیوست: پاسخ‌های خام و زمان هر پرسش (${Fa(log.length)} مورد)</summary>
  <div class="tw"><table class="tb dense"><thead><tr><th class="ta-c">#</th><th>پرسش</th><th>بعد</th><th>گزینه</th><th class="ta-c">زمان</th></tr></thead><tbody>
  ${log.map((x) => `<tr><td class="ta-c">${Fa(x.seq + 1)}</td><td class="mono">${e(x.code)}</td><td>${e(x.domain || '')}${x.facet ? '/' + e(x.facet) : ''}</td><td>${e(x.label)}</td><td class="ta-c">${x.rt ? Math.round(x.rt / 100) / 10 + 'ث' : '—'}</td></tr>`).join('')}
  </tbody></table></div></details>`;
}

function methodology(r, clientMode) {
  const m = r.methodology || {};
  const s = r.stats || {};
  return `<section class="rp-sec rp-method"><h3>${clientMode ? 'درباره این آزمون' : 'روش‌شناسی'}</h3>
  <p>${e(m.model || '')} — ${e(m.mode_fa || '')} با ${Fa(s.items_total)} پرسش (${Fa(s.items_trait)} ویژگی، ${Fa(s.items_validity)} اعتبارسنجی).</p>
  ${clientMode ? '' : `<ul class="rp-meth">
    <li>برآورد: ${e(m.estimation || '')}</li>
    <li>هماهنجی: ${e(m.norm_key || '')}${m.age_band ? ' · گروه سنی ' + e(String(m.age_band)) : ''}</li>
    <li>بازه‌ها: ${e(m.band_rule || '')}</li>
  </ul>`}
  ${(m.notes || []).map((n) => `<p class="rp-n">${e(n)}</p>`).join('')}
</section>`;
}

function signature(r, row, verify, clientMode) {
  return `<section class="rp-sec rp-sign">
  <div class="sg">
    ${r.identity.reviewer ? `<span class="sg-name">${e(r.identity.reviewer)}</span>` : '<span class="sg-line"></span>'}
    <small>${clientMode ? 'متخصص مرکز' : 'امضای روان‌شناس (در صورت بررسی دستی)'}</small>
  </div>
  <div class="sg">
    <span class="sg-name mono">${e(verify)}</span>
    <small>کد اصالت گزارش</small>
  </div>
  <div class="sg">
    <span class="sg-name">${e(ids.faDateTime(String((row && row.published_at) || r.generated_at)))}</span>
    <small>زمان صدور</small>
  </div>
</section>
<p class="rp-digest">اثر انگشت دیجیتال گزارش: <span class="mono">${e(r.digest || '')}</span> — هر تغییری در متن، این مقدار را عوض می‌کند.</p>`;
}

/* --------------------------- verification page ---------------------------- */

function verifyPage(ctx, rep, data) {
  const body = `<div class="vf">
  <div class="vf-badge ${rep.status === 'void' ? 'bad' : 'ok'}">${L.icon(rep.status === 'void' ? 'warn' : 'check', 22)}</div>
  <h2>${rep.status === 'void' ? 'این گزارش باطل شده است' : 'گزارش اصیل است'}</h2>
  <p class="mut">${rep.status === 'void' ? 'این نسخه با نسخه‌ای جدیدتر جایگزین یا به دلایل اعتباری باطل اعلام شده است.' : 'این برگه با همان محتوایی صادر شده که در سامانه ثبت شده است.'}</p>
  ${L.kv([
    ['کد گزارش', `<b class="mono">${e(rep.code)}</b>`],
    ['اثر دیجیتال', `<span class="mono">${e(rep.digest || '')}</span>`],
    ['مرکز صادرکننده', e((rep.center_name || ''))],
    ['آزمون', e((rep.test_code || '') + (data && data.identity && data.identity.test ? ' — ' + data.identity.test.name : ''))],
    ['تاریخ صدور', e(ids.faDateTime(String(rep.published_at || rep.created_at)))],
    ['مراجع', rep.client_name ? e(rep.client_name) : '<span class="mut">برای حفظ حریم خصوصی نمایش داده نمی‌شود</span>']
  ])}
  <p class="mut sm">برای اطمینان بیشتر، کد چاپ‌شده در پایین گزارش را به مرکز صادرکننده بگویید.</p>
</div>`;
  return L.page(ctx, { heading: 'بررسی اصالت گزارش', content: body, chromeless: false, bodyClass: 'verify-body' });
}

function sharePage(ctx, token, rep, data, opts) {
  return render(Object.assign({}, ctx, { user: null, path: '/s/' + token }), data, rep, Object.assign({ mode: 'client', watermark: true, chromeless: true }, opts || {}));
}

module.exports = { render, verifyPage, sharePage, radarSVG, BAND_COL, colFor };
