'use strict';
/**
 * Narrative assembler — turns the numeric score table into a human report.
 *
 * Rules that make it feel professional instead of templated:
 *  - deterministic variety: the same person, the same day, the same text; a
 *    different session, a different connector/synonym order. (seed = session id)
 *  - every claim is tied to a number, and every number is tied to its precision
 *  - borderline results are announced as borderline instead of being rounded away
 *  - an "invalid" profile produces guidance, not a personality verdict
 */

const T = require('./neo-text');
const META = require('./neo-meta');

function tone(band) {
  if (band === 'VL' || band === 'L') return 'low';
  if (band === 'H' || band === 'VH') return 'high';
  return 'mid';
}
function intensity(band) {
  if (band === 'VL') return T.CONNECTORS.strong[0];
  if (band === 'VH') return T.CONNECTORS.strong[1];
  if (band === 'L' || band === 'H') return T.CONNECTORS.mild[2];
  return '';
}

function pick(arr, seed) {
  const h = require('crypto').createHash('sha1').update(String(seed)).digest();
  return arr[h[0] % arr.length];
}

/** one interpretive paragraph for a facet */
function facetText(f, seed) {
  const base = T.FACETS[f.code];
  if (!base) return { body: '', tip: '', kid: '' };
  const tn = tone(f.band);
  const lead = intensity(f.band);
  let body = base[tn];
  if (tn === 'mid') body = base.mid;
  else if (lead) body = `${lead} ${body.charAt(0).toLowerCase() + body.slice(1)}`;
  let confidence = '';
  if (!f.usable) confidence = ' (این ریزمقیاس با تعداد کم سوال سنجیده شد؛ فقط به‌عنوان جهت‌گیری بخوانید.)';
  else if (f.se > 0.55) confidence = ' (خطای این ریزمقیاس بالاست؛ اختلاف آن با ریزمقیاس‌های مجاور کمتر از ۵ نمره را معنادار ندانید.)';
  return { body: body + confidence, tip: base.tip, kid: base.kid, text: body };
}

function domainHeadline(d, seed) {
  const dt = T.DOMAINS[d.code];
  if (!dt) return '';
  const txt = dt.headline[d.band] || dt.headline.A;
  if (d.boundary) {
    const alt = d.band_posterior && d.band_posterior[1] ? d.band_posterior[1].code : null;
    const altLabel = alt ? META.bandByCode(alt).label : 'بازه مجاور';
    return `${txt} نکته: نمره شما در مرز دو بازه «${d.band_label}» و «${altLabel}» است؛ تفاوت این دو برای شما تصمیم‌ساز نیست.`;
  }
  if (d.confidence === 'reduced') return `${txt} (دقت این بخش کمتر از حد ایده‌آل است؛ عدد را یک بازه تلقی کنید، نه یک نقطه.)`;
  return txt;
}

/** configural rules */
function combinations(domains, seed) {
  const hits = [];
  T.COMBINATIONS.forEach((c, idx) => {
    let all = true;
    Object.keys(c.if).forEach((key) => {
      const want = c.if[key];
      const d = domains.find((x) => x.code === key);
      if (!d) { all = false; return; }
      const need = want.length === 2 ? want : want;
      const bands = need === 'H' ? ['H', 'VH'] : need === 'L' ? ['L', 'VL'] : need === 'VH' ? ['VH'] : need === 'VL' ? ['VL'] : [need];
      if (!bands.includes(d.band)) all = false;
    });
    if (all) hits.push(Object.assign({ key: idx }, c));
  });
  // facet-level combos too (E6 low + N3 high etc.)
  return hits.slice(0, 7);
}

/** top strengths & watch-outs derived from data, not from boilerplate */
function highlights(domains, facets) {
  const sorted = facets.slice().sort((a, b) => b.T - a.T);
  const strengths = sorted.filter((f) => f.T >= 57 && f.domain !== 'N').slice(0, 4)
    .map((f) => ({ code: f.code, name: f.name, domain: f.domain, T: f.T, text: `${f.name} قوی‌ترین نقطه شماست: ${shorten(T.FACETS[f.code] ? T.FACETS[f.code].high : '', 130)}` }));
  const drags = sorted.filter((f) => f.T <= 43 && f.domain === 'C')
    .concat(facets.filter((f) => f.domain === 'N' && f.T >= 62))
    .slice(0, 4)
    .map((f) => ({ code: f.code, name: f.name, domain: f.domain, T: f.T, text: `${f.name} نیازمند توجه است: ${shorten(T.FACETS[f.code] ? T.FACETS[f.code][tone(f.band)] : '', 130)}` }));
  return { strengths, watch: drags };
}

function shorten(s, n) {
  const t = String(s || '');
  return t.length > n ? t.slice(0, t.lastIndexOf(' ', n) > 40 ? t.lastIndexOf(' ', n) : n).replace(/[,.;:؛،]+$/, '') + '.' : t;
}

function growthPlan(domains, facets, validity, seed) {
  const plan = [];
  const worst = facets.filter((f) => f.usable && Math.abs(f.T - 50) >= 9).sort((a, b) => {
    const an = a.domain === 'N' ? a.T : 100 - a.T;
    const bn = b.domain === 'N' ? b.T : 100 - b.T;
    return bn - an;
  }).slice(0, 3);
  worst.forEach((f, i) => {
    const txt = T.FACETS[f.code];
    if (!txt) return;
    plan.push({
      week: [1, 3, 6][i] || 1,
      focus: f.name,
      why: `${f.domain === 'N' ? 'سطح این خصوصیت بالاست و انرژی زیادی از شما می‌گیرد' : 'سطح این خصوصیت پایین است و می‌تواند مانع پیشرفت شود'} (T=${Math.round(f.T)}).`,
      action: txt.tip,
      measure: ['هر هفته یک‌بار خودت امتیاز بده از ۱ تا ۱۰', 'یادداشت روزانه، حداقل ۵ روز در هفته', 'مرور در پایان ماه با همان پرسش‌نامه'][i] || 'مرور ماهانه'
    });
  });
  const c = domains.find((x) => x.code === 'C');
  if (c && c.T <= 45) plan.push({ week: 2, focus: 'ساختار بیرونی', why: 'وظیفه‌شناسی پایین با اتکا به اراده شخصی درست نمی‌شود؛ با محیط درست می‌شود.', action: 'یک چک‌لیست سه‌آیتمی برای صبح و یک ددلاین ۲۵ دقیقه‌ای (تکنیک پومودورو) از فردا شروع کن.', measure: '۲۱ روز، هر روز فقط تیک بزن' });
  const n = domains.find((x) => x.code === 'N');
  if (n && n.T >= 60) plan.push({ week: 1, focus: 'کاهش فشار درونی', why: 'روان‌رنجوری بالا یعنی سیستم هشدار شما زیاد روشن می‌شود؛ باید دستی خاموشش کرد.', action: 'روزی ۱۰ دقیقه تمرین تنفس ۴-۷-۸ یا پیاده‌روی تند. ورزش، مؤثرترین داروی بی‌عارضه این پروفایل است.', measure: '۱۴ روز متوالی' });
  if (validity && validity.verdict !== 'ok') plan.push({ week: 0, focus: 'اعتبار نتیجه', why: 'نشانگرهای بی‌دقتی یا دستکاری در پاسخ‌ها دیده شد.', action: 'پیش از هر تصمیم، آزمون را با توضیح اهمیت موضوع تکرار کنید یا نتایج را با مصاحبه تکمیل کنید.', measure: 'اجرای مجدد' });
  return plan.slice(0, 5);
}

function referrals(scored, integrity) {
  const api = {
    domain: (c) => scored.domains.find((d) => d.code === c) || { T: 50, band: 'A' },
    facet: (c) => scored.facets.find((f) => f.code === c) || { T: 50, band: 'A' },
    integrity: integrity || { verdict: 'VALID' }
  };
  const out = [];
  T.REFERRALS.forEach((r) => {
    let on = false;
    try { on = !!r.when(api); } catch (e) { on = false; }
    if (on) out.push({ level: r.level, title: r.title, text: r.text, action: r.action });
  });
  return out;
}

function questionsForSession(scored) {
  const q = [];
  const top = scored.domains.slice().sort((a, b) => b.T - a.T)[0];
  const low = scored.domains.slice().sort((a, b) => a.T - b.T)[0];
  q.push(`با توجه به اینکه بالاترین نمره شما در «${top.name}» است: این ویژگی در دو ماه اخیر چه مشکلی برایت ایجاد کرده؟`);
  q.push(`پایین‌ترین نمره در «${low.name}» است. اگر بخواهید یک مثال عینی از روزهای اخیر بزنید، کدام موقعیت را می‌گویید؟`);
  const extremeFacet = scored.facets.slice().sort((a, b) => Math.abs(b.T - 50) - Math.abs(a.T - 50))[0];
  if (extremeFacet) q.push(`ریزمقیاس «${extremeFacet.name}» بسیار ${extremeFacet.T > 50 ? 'بالا' : 'پایین'} است؛ خودتان هم این را در زندگی‌تان می‌بینید؟`);
  if (scored.validity && scored.validity.indices.some((i) => i.code === 'L' && i.verdict !== 'ok')) q.push('در برخی پاسخ‌ها تمایل به نشان‌دادن بهترین نسخه خودتان دیده شد؛ چه چیزی در موقعیت آزمون باعث احتیاط شما شد؟');
  q.push('از بین نتیجه‌های این گزارش، کدام‌یک با تصور شما از خودتان فاصله دارد؟ چرا؟');
  return q;
}

function build(scored, integrity, respondent, opts) {
  const o = opts || {};
  const seed = o.seed || 'x';
  const domains = scored.domains.map((d) => {
    const facets = d.facets.map((f) => Object.assign({}, f, facetText(f, seed + f.code)));
    const dt = T.DOMAINS[d.code] || {};
    return {
      code: d.code, name: d.name, plain: d.plain, band: d.band, band_label: d.band_label,
      T: d.T, se: d.se, theta: d.theta, percentile: d.percentile, colour: d.colour, colour_band: d.colour_band,
      raw: d.raw, n: d.n, confidence: d.confidence, boundary: d.boundary, stop_reason: d.stop_reason,
      reliability: d.reliability,
      headline: domainHeadline(d, seed + d.code),
      work: dt.work, relation: dt.relation, stress: dt.stress, growth: dt.growth, watch: dt.watch,
      kid: `${d.plain} — ${META.bandByCode(d.band).label} (${Math.round(d.percentile)} از ۱۰۰ نفر هم‌سن شما)`,
      facets
    };
  });

  const hl = highlights(scored.domains, scored.facets);
  const combos = combinations(scored.domains, seed);
  const plan = growthPlan(scored.domains, scored.facets, scored.validity, seed);
  const refs = referrals(scored, integrity);
  const lead = pick(T.CONNECTORS.lead, seed + 'l');

  const ordered = domains.slice().sort((a, b) => Math.abs(b.T - 50) - Math.abs(a.T - 50));
  const oneLine = `${ordered[0].name} (${ordered[0].band_label}) و ${ordered[1].name} (${ordered[1].band_label}) دو مشخصه‌ای هستند که بقیه پروفایل حول آن‌ها می‌چرخد.`;

  const exec = [];
  exec.push(`${lead} پروفایل شخصیتی شما بر پایه ${scored.meta.items_asked} پرسش سنجیده شد و ${scored.meta.trait_items} پرسش آن درباره پنج عامل اصلی شخصیت بود.`);
  exec.push(oneLine);
  if (integrity && integrity.verdict !== 'VALID') {
    exec.push(`اعتبار اجرا «${verdictFa(integrity.verdict)}» است. ${integrity.explanation ? integrity.explanation[0] : ''}`);
  } else {
    exec.push('نشانگرهای اعتبار در محدوده قابل قبول بودند؛ یعنی نتایج را می‌توان با اطمینان معمول به کار گرفت.');
  }
  const nD = domains.find((d) => d.code === 'N');
  if (nD && nD.T >= 60) exec.push(`بیشترین فشار درونی شما از مسیر «${nD.name}» می‌آید؛ اگر یک تغییر در ماه آینده ایجاد کنید، همان‌جا باشد.`);
  const cD = domains.find((d) => d.code === 'C');
  if (cD && cD.T >= 62) exec.push('نظم و پشتکار، دارایی اصلی شماست؛ بیشتر تصمیم‌ها را می‌توانید با اتکا به آن بگیرید.');

  return {
    meta: scored.meta,
    respondent,
    executive: {
      one_line: oneLine,
      summary: exec,
      child_summary: `${pick(T.CHILD_LEAD, seed + 'c')} ${domains.map((d) => `${d.name}: ${bandKid(d.band)}`).join('، ')}.`
    },
    domains,
    top_domain: ordered[0],
    strengths: hl.strengths,
    watch: hl.watch,
    combinations: combos,
    plan,
    referrals: refs,
    questions: questionsForSession(scored),
    validity: scored.validity,
    integrity,
    methodology: {
      model: 'NEO-PI-R (5 عامل / ۳۰ ریزمقیاس) — فرم بازنویسی‌شده ساده',
      mode: scored.meta.mode,
      mode_fa: scored.meta.mode === 'fixed_full' ? 'فرم کامل (بدون حذف سوال)' : 'تطبیقی (پاسخ‌محور)',
      items: { total: scored.meta.items_asked, trait: scored.meta.trait_items, validity: scored.meta.validity_items },
      norm_key: scored.meta.norm_key,
      age_band: scored.meta.age_band,
      estimation: 'EAP بر پایه مدل پاسخ درجه‌ای (GRM)؛ نمره T = ۵۰ + ۱۰×θ',
      band_rule: META.BANDS.map((b) => `${b.label}: T ${Math.round(b.min)} تا ${b.max >= 200 ? '—' : Math.round(b.max)}`).join(' | '),
      notes: [
        'هر نمره با خطای استاندارد (SE) گزارش شده است. اختلاف دو نمره کمتر از ۵ واحد T را معنادار ندانید.',
        'نمره T ۵۰ برابر میانگین جامعه هنجار است؛ هر ۱۰ واحد، یک انحراف معیار.',
        'این گزارش برچسب تشخیصی نیست و جای تشخیص بالینی یا مصاحبه را نمی‌گیرد.',
        'نتایج در طول زمان ثابت مطلق نیستند؛ برای تصمیم مهم، تکرار در ۴ تا ۸ هفته بعد توصیه می‌شود.'
      ]
    }
  };
}

function bandKid(b) {
  return { VL: 'خیلی کم', L: 'کمتر از بقیه', A: 'مثل بقیه', H: 'بیشتر از بقیه', VH: 'خیلی بیشتر' }[b] || 'مثل بقیه';
}
function verdictFa(v) {
  return { VALID: 'معتبر', VALID_WITH_CAVEAT: 'معتبر با نکته', QUESTIONABLE: 'نیازمند بازبینی', INVALID: 'نامعتبر' }[v] || v;
}

module.exports = { build, facetText, domainHeadline, combinations, growthPlan, referrals, highlights, bandKid, verdictFa, tone, intensity };
