'use strict';
/**
 * server/services/report.js — تولید بسته‌ی تحلیلی نهایی (payload + HTML چاپی).
 * خروجی شامل: شناسنامه، اعتبار پاسخ‌دهی، جدول پنج‌عاملی با بازه اطمینان، پروفایل خرده‌مقیاس‌ها،
 * تفسیر روایی (زبان ساده + یادداشت بالینی)، ترکیب‌های شاخص، توصیه‌ها، ضمائم فنی و امضای گزارش.
 */
const U = require('../lib/util');
const DATA = require('../data');

const DOM_ORDER = ['N', 'E', 'O', 'A', 'C'];
const BAND_LABEL = { VL: 'خیلی پایین', L: 'پایین', AV: 'متوسط', H: 'بالا', VH: 'خیلی بالا' };
const DOMAIN_LABEL = DATA.DOMAIN_LABEL;

function build(session, opts = {}) {
  const interp = opts.interpretation || DATA.interpretation();
  const scores = session.scores || {};
  const validity = session.validity || {};
  const domains = scores.domains || {};
  const center = opts.center || {};
  const client = opts.client || {};
  const test = opts.test || {};
  const items = [];

  // ۱) شناسنامه
  const meta = {
    center_name: center.name || '', center_code: center.code || '',
    client_name: [(client.first_name || ''), (client.last_name || '')].join(' ').trim() || 'مراجع',
    client_code: client.code || '', national_masked: client.national_id_last4 ? '*****' + client.national_id_last4 : '—',
    gender: client.gender === 'm' ? 'مرد' : client.gender === 'f' ? 'زن' : '—',
    age: U.ageFrom(client.dob), birth_jalali: U.toJalali(client.dob),
    test_title: test.title || '', form: session.form_code || 'adaptive',
    session_code: session.token ? session.token.slice(0, 6).toUpperCase() : '',
    report_code: opts.reportCode || '',
    date_greg: String(session.submitted_at || U.nowSql()).slice(0, 10),
    date_jalali: U.toJalali(String(session.submitted_at || U.nowSql()).slice(0, 10)),
    time_min: elapsedMinutes(session),
    items_count: (session.asked || []).length,
    mode_label: session.mode === 'fixed' ? 'فرم ثابت' : 'فرم تطبیقی هوشمند',
  };

  // ۲) اعتبار
  const val = {
    verdict: validity.verdict || 'ok',
    verdict_label: validity.verdict_label || 'بدون داده',
    score: validity.score,
    reasons: validity.reasons || [],
    indices: validity.indices || {},
  };

  // ۳) جدول دامنه‌ها
  const table = [];
  for (const d of DOM_ORDER) {
    const s = domains[d];
    if (!s) continue;
    table.push({
      code: d, label: DOMAIN_LABEL[d] || s.label, T: s.T, raw: s.raw, n: s.n,
      se: s.se_t, ci: s.ci, pct: s.pct, band: s.band, band_label: BAND_LABEL[s.band] || s.band_label,
    });
  }

  // ۴) خرده‌مقیاس‌ها
  const facets = [];
  for (const d of DOM_ORDER) {
    const s = domains[d];
    if (!s || !s.facets) continue;
    for (const k of Object.keys(s.facets)) {
      if (k === '_') continue;
      const f = s.facets[k];
      facets.push({ code: k, domain: d, domain_label: DOMAIN_LABEL[d], name: f.name || k, T: f.T, band: f.band, band_label: BAND_LABEL[f.band], n: f.n, se: f.se_t, low_precision: !!f.low_precision, ci: f.ci });
    }
  }

  // ۵) تفسیر روایی هر دامنه
  const narrative = [];
  for (const d of DOM_ORDER) {
    const s = domains[d];
    if (!s) continue;
    const block = ((interp.domains[d] || {}).bands || {})[s.band] || {};
    const notable = facets.filter((f) => f.domain === d && Math.abs(f.T - 50) >= 9 && !f.low_precision)
      .map((f) => ({
        code: f.code, name: f.name, T: f.T, direction: f.T >= 50 ? 'high' : 'low',
        text: ((interp.facets[f.code] || {})[f.T >= 50 ? 'high' : 'low']) || '',
      }));
    narrative.push({
      code: d, label: DOMAIN_LABEL[d], T: s.T, band: s.band, band_label: BAND_LABEL[s.band],
      definition: (interp.domains[d] || {}).definition || '',
      headline: block.headline || '', summary: block.summary || '',
      strengths: block.strengths || [], watch: block.watch || [],
      relationships: block.relationships || '', work: block.work || '',
      tips: block.tips || [], clinical: block.clinical || '',
      facets: notable,
    });
  }

  // ۶) ترکیب‌های شاخص
  const combos = [];
  for (const rule of ((interp.combos || {}).rules || [])) {
    let hit = true;
    for (const d of Object.keys(rule.when || {})) {
      const s = domains[d];
      if (!s || !rule.when[d].includes(s.band)) { hit = false; break; }
    }
    if (hit) combos.push({ title: rule.title, text: rule.text, keys: Object.keys(rule.when || {}) });
  }

  // ۷) جمع‌بندی مدیریتی + توصیه‌ها
  const ranked = table.slice().sort((a, b) => Math.abs(b.T - 50) - Math.abs(a.T - 50));
  const headline = ranked.slice(0, 2).map((x) => x.label + ' ' + x.band_label);
  const summary = buildSummary(meta, val, table, headline);
  const recommendations = buildRecs(val, domains, combos);

  // ۸) ضمائم فنی
  const technical = {
    engine_trace: (session.engine_trace || []).slice(-40),
    stop_reasons: DOM_ORDER.map((d) => ({ d, reason: (domains[d] || {}).reason || (domains[d] ? 'precision' : '-'), n: (domains[d] || {}).n || 0, se: (domains[d] || {}).se_t })).filter((x) => x.n),
    proctor: U.jp(session.proctor, []),
    form_params: (session.state && session.state.params) || {},
    generated_at: U.nowSql(),
    norms_version: ((opts.test && opts.test.config && opts.test.config.norms) || {}).version || 'provisional',
    disclaimer: 'این گزارش بر پایه خودسنجی فرد تهیه شده و به‌تنهایی مبنای تشخیص بالینی نیست. تفسیر نهایی و هرگونه تصمیم درمانی باید توسط متخصص دارای پروانه انجام شود.',
  };

  // ۹) ضمیمه پاسخ‌نامه (بایگانی و ممیزی — اگر داده پاسخ در جلسه باشد)
  const annex = (session.answers && session.answers.length ? session.answers : session.asked) || [];
  for (const a of annex) {
    items.push({
      code: a.code, domain: a.d || null, facet: a.f || null, kind: a.kind || 'normal',
      option: a.k != null ? a.k : (a.option != null ? a.option : null),
      keyed: a.e != null ? a.e : null, rt: a.rt || null, seq: a.at || null,
      text: a.text || null, option_label: a.option_label || a.label || null,
    });
  }

  return { meta: { report_code: meta.report_code, sig: opts.sig }, identity: meta, validity: val, table, facets, narrative, combos, summary, recommendations, technical, items };
}

function elapsedMinutes(s) {
  if (!s.started_at || !s.submitted_at) return null;
  const a = new Date(String(s.started_at).replace(' ', 'T') + 'Z');
  const b = new Date(String(s.submitted_at).replace(' ', 'T') + 'Z');
  if (isNaN(a) || isNaN(b)) return null;
  return Math.max(1, Math.round((b - a) / 60000));
}

function buildSummary(meta, val, table, headline) {
  const strong = table.filter((t) => t.T >= 60).map((t) => t.label);
  const low = table.filter((t) => t.T <= 40).map((t) => t.label);
  const parts = [];
  parts.push('پروفایل شخصیتی این مراجع در ' + (headline.length ? 'دامنه‌ی ' + headline.join(' و ') : 'محدوده‌ی میانگین') + ' قرار می‌گیرد.');
  if (strong.length) parts.push('ویژگی‌های برجسته: ' + strong.join('، ') + '.');
  if (low.length) parts.push('کم‌رنگ‌ترین ابعاد: ' + low.join('، ') + '.');
  if (val.verdict === 'invalid') parts.push('با توجه به نتایج سنجش اعتبار، این پاسخ‌نامه قابل اتکا نیست و تفسیر عددی نباید مبنای تصمیم قرار گیرد.');
  else if (val.verdict === 'caution') parts.push('اعتبار پاسخ‌دهی قابل قبول اما با هشدار است؛ تفسیرها باید در جلسه بالینی بررسی و تأیید شوند.');
  else parts.push('اعتبار پاسخ‌دهی مناسب است و نمره‌ها با دقت ' + (table.length ? Math.max.apply(null, table.map((t) => t.se)) : '-') + ' (در مقیاس T) برآورد شده‌اند.');
  if (meta.time_min) parts.push('زمان کل اجرا: حدود ' + meta.time_min + ' دقیقه برای ' + meta.items_count + ' سوال.');
  return parts.join(' ');
}

function buildRecs(val, domains, combos) {
  const out = [];
  const N = domains.N, C = domains.C, A = domains.A, E = domains.E, O = domains.O;
  if (val.verdict === 'invalid') out.push({ p: 'high', text: 'تکرار آزمون در محیطی آرام با توضیح دوباره‌ی دستورالعمل؛ بررسی انگیزه و درک متن.' });
  if (val.flags && val.flags.includes('impression_management')) out.push({ p: 'high', text: 'در جلسه بازخورد، درباره‌ی زمینه‌ی «نقص‌زدگی» پاسخ‌ها گفت‌وگو شود (نگرانی از قضاوت، کاربرد شغلی).' });
  if (N && N.T >= 60) {
    out.push({ p: 'high', text: 'تمرین تنظیم هیجان: تنفس ۴-۶، زمان‌بندی نگرانی، چالش شناختی افکار فاجعه‌ساز.' });
    if (N.T >= 70) out.push({ p: 'high', text: 'ارجاع برای ارزیابی بالینی اضطراب/افسردگی و سنجش علائم (PSQI/BAI/BDI در صورت نیاز).' });
  }
  if (C && C.T <= 40 && N && N.T >= 55) out.push({ p: 'med', text: 'مداخله‌ی ساختاردهنده: برنامه‌ریزی بیرونی، هدف‌های کوچک، پاسخ‌گویی هفتگی — نه تکیه بر انگیزه.' });
  if (A && A.T >= 65) out.push({ p: 'med', text: 'مهارت مرزگذاری و «نه» گفتن؛ بررسی الگوی ایثار در روابط.' });
  if (A && A.T <= 35) out.push({ p: 'med', text: 'تمرین مذاکره‌ی برد-برد و بازخورد گرفتن از دیگران درباره‌ی لحن.' });
  if (E && E.T <= 35) out.push({ p: 'med', text: 'برنامه‌ی تعامل اجتماعی تدریجی و کیفیت‌محور؛ محافظت از زمان تنهایی.' });
  if (E && E.T >= 65) out.push({ p: 'low', text: 'بلوک‌های کار عمیق بدون محرک اجتماعی؛ یک روز آرام در هفته.' });
  if (O && O.T >= 60 && C && C.T <= 45) out.push({ p: 'med', text: 'محدود کردن پروژه‌های هم‌زمان به یک مورد و همراه‌کردن شریک اجرایی.' });
  const hasHigh = out.some((x) => x.p === 'high');
  out.push({
    p: hasHigh ? 'high' : 'med',
    text: hasHigh
      ? 'جلسه‌ی بازخورد را در اولویت بگذارید و بر پایه دامنه‌های برجسته یک هدف مشخص ۹۰ روزه تعیین کنید؛ پیشرفت هفتگی ثبت شود.'
      : 'جلسه‌ی بازخورد ۴۵ دقیقه‌ای: سه دامنه با بیشترین انحراف از میانگین بررسی و تفسیر با شواهد رفتاری مراجع تطبیق داده شود.',
  });
  if (combos.length) out.push({ p: 'low', text: 'ترکیب‌های شاخص گزارش (' + combos.map((c) => c.title).join(' / ') + ') را در جلسه بازخورد اولویت قرار دهید.' });
  out.push({ p: 'low', text: 'بازنگری این پروفایل پس از ۳ تا ۶ ماه یا پس از مداخله‌ی مؤثر.' });
  return out;
}

// ---------------- رندر HTML چاپی ----------------
function renderHtml(r, opts = {}) {
  const t = r.table, f = r.facets;
  const bandColor = { VL: '#7c3aed', L: '#2563eb', AV: '#0d9488', H: '#d97706', VH: '#dc2626' };
  const rows = t.map((x) => `<tr>
      <td class="sc"><b>${x.label}</b><span class="dm">${x.code}</span></td>
      <td class="num">${U.fa(Math.round(x.T))}</td>
      <td><div class="bar"><i style="width:${Math.min(100, Math.max(2, x.T))}%;background:${bandColor[x.band]}"></i><s style="left:50%"></s><em style="left:${Math.max(0, x.ci[0] - 2)}%;width:${Math.min(100, x.ci[1] - x.ci[0])}%"></em></div></td>
      <td class="tag" style="color:${bandColor[x.band]}">${x.band_label}</td>
      <td class="num">${U.fa(x.ci[0])}–${U.fa(x.ci[1])}</td>
      <td class="num">${U.fa(x.pct)}٪</td>
      <td class="num">${U.fa(x.raw)}<span class="mini">از ${U.fa(x.n * 4)}</span></td>
      <td class="num">${U.fa(x.n)}</td>
    </tr>`).join('');

  const facetRows = DOM_ORDER.map((d) => {
    const list = f.filter((x) => x.domain === d);
    if (!list.length) return '';
    return `<div class="fgrp"><h4>${DOMAIN_LABEL[d]}</h4><div class="fbars">` + list.map((x) => `
      <div class="fbar"><span class="fl" title="${U.esc(x.name)} (${U.fa(x.n)} سوال)">${U.esc(x.name)}</span>
        <span class="ft"><i style="width:${Math.min(100, Math.max(2, x.T))}%;background:${bandColor[x.band]}"></i><s style="left:50%"></s></span>
        <b class="fv">${U.fa(Math.round(x.T))}${x.low_precision ? '<u title="دقت ناکافی">*</u>' : ''}</b></div>`).join('') + `</div></div>`;
  }).join('');

  const nar = r.narrative.map((n) => `
    <section class="dom">
      <h3><span class="dot" style="background:${bandColor[n.band]}"></span>${U.esc(n.label)} <em>T=${U.fa(Math.round(n.T))} — ${n.band_label}</em></h3>
      <p class="hl">${U.esc(n.headline)}</p>
      <p class="def">${U.esc(n.definition)}</p>
      <p>${U.esc(n.summary)}</p>
      ${n.facets.length ? `<h5>نکته‌های خرده‌مقیاسی</h5><ul>${n.facets.map((x) => `<li><b>${U.esc(x.name)}</b> (T=${U.fa(Math.round(x.T))}): ${U.esc(x.text)}</li>`).join('')}</ul>` : ''}
      ${n.strengths.length ? `<div class="grid2"><div><h5>نقاط قوت</h5><ul>${n.strengths.map((x) => `<li>${U.esc(x)}</li>`).join('')}</ul></div><div><h5>آسیب‌پذیری‌ها</h5><ul>${n.watch.map((x) => `<li>${U.esc(x)}</li>`).join('')}</ul></div></div>` : ''}
      <h5>در روابط</h5><p>${U.esc(n.relationships)}</p>
      <h5>در کار و شغل</h5><p>${U.esc(n.work)}</p>
      ${n.tips.length ? `<h5>اقدام‌های پیشنهادی</h5><ul class="ck">${n.tips.map((x) => `<li>${U.esc(x)}</li>`).join('')}</ul>` : ''}
      ${n.clinical ? `<p class="clin"><b>یادداشت متخصص:</b> ${U.esc(n.clinical)}</p>` : ''}
    </section>`).join('');

  const vi = r.validity.indices || {};
  const vRows = [
    ['سوالات سنجش دقت', vi.ATT ? (vi.ATT.fails + ' خطا از ' + vi.ATT.n) : '—', vi.ATT && vi.ATT.ok ? 'مناسب' : 'نیازمند توجه'],
    ['ناهمخوانی سوال‌های تکراری', vi.INF ? (U.fa(vi.INF.rate) + '٪ (' + vi.INF.inconsistent + '/' + vi.INF.pairs + ' جفت)') : '—', vi.INF && vi.INF.rate <= 12 ? 'مناسب' : 'بالا'],
    ['سوگیری پذیرش‌گرایی', vi.ACQ ? U.fa(vi.ACQ.z) + 'z' : '—', vi.ACQ && Math.abs(vi.ACQ.z) <= 1.5 ? 'مناسب' : 'بررسی'],
    ['دروغ‌سنج (خودارائه‌ای مثبت)', vi.SD ? U.fa(vi.SD.z) + 'z' : '—', vi.SD && vi.SD.z <= 1.8 ? 'پایین' : 'بالا'],
    ['زمان پاسخ‌دهی', vi.RT ? (U.fa(vi.RT.median_ms) + 'ms، سریع ' + U.fa(vi.RT.fast_share) + '٪') : '—', vi.RT && vi.RT.median_ms >= 1400 ? 'مناسب' : 'عجولانه'],
    ['تکرار یک گزینه', vi.PTR ? U.fa(vi.PTR.longest_run) + ' بار' : '—', vi.PTR && vi.PTR.longest_run < 6 ? 'مناسب' : 'الگودار'],
    ['پایش محیط اجرا', vi.PROCTOR ? (U.fa(vi.PROCTOR.events) + ' رویداد / ' + U.fa(vi.PROCTOR.critical) + ' حساس') : '—', vi.PROCTOR && !vi.PROCTOR.critical ? 'تمیز' : 'مچ‌الگیر'],
  ].map((x) => `<tr><td>${x[0]}</td><td>${x[1]}</td><td>${x[2]}</td></tr>`).join('');

  const recs = r.recommendations.map((x) => `<li class="p-${x.p}">${U.esc(x.text)}<span>${x.p === 'high' ? 'اولویت بالا' : x.p === 'med' ? 'متوسط' : 'پایین'}</span></li>`).join('');
  const combos = r.combos.length ? `<h3>ترکیب‌های شاخص</h3>` + r.combos.map((c) => `<div class="combo"><b>${U.esc(c.title)}</b><p>${U.esc(c.text)}</p></div>`).join('') : '';
  const events = (r.technical.proctor || []).slice(-24).map((e) => `<tr><td>${U.esc(String(e.at).slice(11, 16))}</td><td>${U.esc(e.type)}</td><td>${U.esc(e.level || '')}</td><td>${U.esc((e.detail && e.detail.info) || '')}</td></tr>`).join('');

  return `<!doctype html><html dir="rtl" lang="fa"><head><meta charset="utf-8">
<title>گزارش آزمون ${U.esc(r.identity.client_name)} — ${U.esc(r.identity.test_title)}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="${opts.cssHref || '/assets/report.css'}">
</head><body class="report">
<header class="rhead">
  <div class="brand"><b>${U.esc(r.identity.center_name || 'مرکز خدمات روان‌شناختی')}</b><span>${U.esc(r.identity.center_code)}</span></div>
  <div class="doc"><h1>گزارش تحلیل پنج عامل شخصیت</h1><p>${U.esc(r.identity.test_title)} — ${U.esc(r.identity.mode_label)}</p></div>
  <div class="codes"><div><span>کد اصالت</span><b class="mono">${U.esc(r.identity.report_code)}</b></div><div><span>تاریخ</span><b>${U.esc(r.identity.date_jalali)}</b></div></div>
</header>
<div class="idgrid">
  <div><label>مراجع</label><b>${U.esc(r.identity.client_name)}</b></div>
  <div><label>کد پرونده</label><b>${U.esc(r.identity.client_code)}</b></div>
  <div><label>کد ملی</label><b>${U.esc(r.identity.national_masked)}</b></div>
  <div><label>سن / جنسیت</label><b>${U.fa(r.identity.age || '—')} سال · ${U.esc(r.identity.gender)}</b></div>
  <div><label>تاریخ تولد</label><b>${U.esc(r.identity.birth_jalali || '—')}</b></div>
  <div><label>شماره جلسه</label><b>${U.esc(r.identity.session_code)}</b></div>
  <div><label>سوالات / زمان</label><b>${U.fa(r.identity.items_count)} سوال · ${U.fa(r.identity.time_min || '—')} دقیقه</b></div>
  <div><label>اعتبار پاسخ‌نامه</label><b class="v-${r.validity.verdict}">${U.esc(r.validity.verdict_label)}</b></div>
</div>
<div class="alert info">ⓘ ${U.esc(r.summary)}</div>
<section class="page">
  <h2>۱) اعتبار سنجی پاسخ‌دهی</h2>
  <table class="t small"><thead><tr><th>شاخص</th><th>مقدار</th><th>وضعیت</th></tr></thead><tbody>${vRows}</tbody></table>
  ${r.validity.reasons.length ? `<ul class="warnlist">${r.validity.reasons.map((x) => `<li>${U.esc(x)}</li>`).join('')}</ul>` : '<p class="okline">هیچ هشدار قابل‌توجهی در شاخص‌های اعتبار ثبت نشد.</p>'}
</section>
<section class="page">
  <h2>۲) نقشه پنج‌عاملی</h2>
  ${radar(t)}
  <table class="t"><thead><tr><th>دامنه</th><th>T</th><th>موقعیت (۲۰–۸۰)</th><th>رتبه</th><th>بازه ۹۵٪</th><th>درصدile</th><th>نمره خام</th><th>سوال</th></tr></thead><tbody>${rows}</tbody></table>
  <p class="foot">T = ۵۰ ± ۱۰ · بازه‌ها بر پایه خطای استاندارد برآورد IRT محاسبه شده‌اند · ستاره (*) یعنی دقت خرده‌مقیاس ناکافی است و تفسیر در سطح دامنه توصیه می‌شود.</p>
</section>
<section class="page">
  <h2>۳) پروفایل خرده‌مقیاس‌ها (۳۰facet)</h2>
  ${facetRows}
</section>
<section class="page">
  <h2>۴) تفسیر تحلیلی</h2>
  ${nar}
  ${combos}
</section>
<section class="page">
  <h2>۵) توصیه‌ها و گام‌های بعدی</h2>
  <ul class="recs">${recs}</ul>
  <h3>پرسش‌های پیشنهادی برای جلسه بازخورد</h3>
  <ol class="q">${feedbackQuestions(r).map((x) => `<li>${U.esc(x)}</li>`).join('')}</ol>
</section>
<section class="page tech">
  <h2>۶) ضمائم فنی (مخصوص مسئول فنی)</h2>
  <table class="t small"><thead><tr><th>زمان</th><th>رویداد پایش</th><th>سطح</th><th>جزئیات</th></tr></thead><tbody>${events || '<tr><td colspan=4>رویدادی ثبت نشد</td></tr>'}</tbody></table>
  <p class="foot">پارامترهای فرم: ${U.esc(JSON.stringify(r.technical.form_params))} · نسخه هنجار: ${U.esc(r.technical.norms_version)} · زمان تولید: ${U.esc(r.technical.generated_at)}</p>
  <p class="disc">${U.esc(r.technical.disclaimer)}</p>
  <p class="sig">امضای دیجیتال گزارش: <span class="mono">${U.esc(r.meta.sig || '')}</span></p>
</section>
<footer class="rfoot"><span>تهیه‌شده در سامانه رازی</span><span>کد اصالت: ${U.esc(r.identity.report_code)} — استعلام در مسیر /v/${U.esc(r.identity.report_code)}</span><span>${U.esc(r.identity.date_jalali)}</span></footer>
<div class="noprint toolbar"><button onclick="window.print()">چاپ / ذخیره PDF</button><button onclick="history.back()">بازگشت</button></div>
</body></html>`;
}

/** رادار پنج‌ضلعی SVG */
function radar(table) {
  const cx = 160, cy = 140, R = 95;
  const pts = table.map((x, i) => {
    const ang = (-90 + i * 72) * Math.PI / 180;
    const r = R * Math.min(1, Math.max(0.06, (x.T - 20) / 60));
    return { x: cx + r * Math.cos(ang), y: cy + r * Math.sin(ang), l: x.label, T: x.T, ang };
  });
  const poly = pts.map((p) => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ');
  const rings = [0.33, 0.66, 1].map((k) => `<polygon points="${[0, 1, 2, 3, 4].map((i) => { const a = (-90 + i * 72) * Math.PI / 180; return (cx + R * k * Math.cos(a)).toFixed(1) + ',' + (cy + R * k * Math.sin(a)).toFixed(1); }).join(' ')}" class="ring"/>`).join('');
  const spokes = [0, 1, 2, 3, 4].map((i) => { const a = (-90 + i * 72) * Math.PI / 180; return `<line x1="${cx}" y1="${cy}" x2="${(cx + R * Math.cos(a)).toFixed(1)}" y2="${(cy + R * Math.sin(a)).toFixed(1)}" class="spoke"/>`; }).join('');
  const labels = pts.map((p) => {
    const lx = cx + (R + 26) * Math.cos(p.ang), ly = cy + (R + 22) * Math.sin(p.ang);
    return `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" class="rlab">${U.esc(p.l)}<tspan dy="12" class="rt">${U.fa(Math.round(p.T))}</tspan></text>`;
  }).join('');
  return `<div class="radarwrap"><svg viewBox="0 0 320 290" class="radar" role="img" aria-label="نمودار پنج عامل">${rings}${spokes}<polygon points="${poly}" class="area"/>${pts.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3" class="pt"/>`).join('')}${labels}</svg></div>`;
}

function feedbackQuestions(r) {
  const q = [];
  const d = (c) => (r.table.find((x) => x.code === c) || {});
  if (d('N').T >= 60) q.push('در دو هفته‌ی اخیر، کدام موقعیت بیشترین تنش هیجانی را ایجاد کرد و چه کاری آن را آرام‌تر کرد؟');
  if (d('N').T <= 40) q.push('آیا موقعیتی بوده که «باید» بیشتر نگران می‌بودی ولی نبودی؟ آن موقعیت را بررسی کنیم.');
  if (d('E').T <= 40) q.push('تنهایی‌ات انتخابی است یا اجباری؟ چه چیزی می‌تواند یک تعامل کوتاه و باکیفیت اضافه کند؟');
  if (d('E').T >= 60) q.push('وقتی تنها و بی‌برنامه‌ای، چه حسی داری؟ از کجا می‌فهمی انرژی‌ات کم شده؟');
  if (d('O').T >= 60) q.push('آخرین ایده‌ای که شروع کردی و تمام نشد چه بود؟ مانع اجرا چه بود؟');
  if (d('A').T >= 65) q.push('آخرین باری که «نه» نگفتی و پشیمان شدی کِی بود؟ هزینه‌اش چه بود؟');
  if (d('A').T <= 35) q.push('در آخرین اختلاف، طرف مقابل چه نیازی داشت که نشنیده گرفت؟');
  if (d('C').T <= 45) q.push('کدام سیستم بیرونی (یادآور، همراه، قانون) در گذشته واقعاً بهت کمک کرده؟');
  if (d('C').T >= 60) q.push('کجای زندگی ات «کنترل بیش‌ازحد» هزینه ساخته؟');
  if (q.length < 3) q.push('از پنج دامنه‌ی گزارش، کدام نتیجه تعجب‌آور بود و چرا؟');
  q.push('اگر بخواهیم در ۳۰ روز آینده فقط یک رفتار را تغییر دهیم، کدام را انتخاب می‌کنی؟');
  return q.slice(0, 6);
}

module.exports = { build, renderHtml, radar, BAND_LABEL, DOMAIN_LABEL };
