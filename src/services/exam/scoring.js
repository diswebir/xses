'use strict';

/**
 * نمره‌گذاری و تحلیل نهایی NEO PI-R
 * =====================================================================
 * ورودی: پاسخ‌های جلسه + آیتم‌ها + نرم
 * خروجی: نمره خام/T/درصدی برای دامنه و facet، شاخص‌های اعتبار،
 *        نقاط قوت/چالش، داستانک تحلیلی، و پرچم‌های حرفه‌ای.
 *
 * روش:
 *  - نمره خام facet = میانگین (0..4) آیتم‌های آن ⇒ transforms to T via norms
 *  - T = 50 + 10 * z ، z = (mean_item - norm.mean) / norm.sd
 *  - درصد رتبه با توزیع نرمال (erf approximation)
 *  - دامنه = میانگین ۶ facet (وزن برابر) و T جدا با نرم دامنه
 */

const domainsDef = require('../../content/neo-pir/domains');
const defaultNorms = require('../../content/neo-pir/norms');

// تابع خطای گاوس برای CDF نرمال
function erf(x) {
  const sign = x < 0 ? -1 : 1;
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-a * a);
  return sign * y;
}

function normalCdf(z) {
  return 0.5 * (1 + erf(z / Math.SQRT2));
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/** تبدیل میانگین آیتم به T */
function toT(itemMean, norm) {
  const z = (itemMean - norm.mean) / norm.sd;
  const t = 50 + 10 * z;
  return {
    z,
    T: Math.round(clamp(t, 1, 99) * 10) / 10,
    percentile: Math.round(normalCdf(z) * 1000) / 10,
  };
}

/** سطوح تفسیری بر اساس T */
function levelOf(T) {
  if (T >= 70) return { code: 'very_high', label: 'بسیار بالا', fa: 'بسیار بالا', color: 'red' };
  if (T >= 60) return { code: 'high', label: 'بالا', fa: 'بالا', color: 'orange' };
  if (T >= 45) return { code: 'average', label: 'متوسط', fa: 'متوسط', color: 'green' };
  if (T >= 35) return { code: 'low', label: 'پایین', fa: 'پایین', color: 'blue' };
  return { code: 'very_low', label: 'بسیار پایین', fa: 'بسیار پایین', color: 'purple' };
}

/** تفسیر کیفی کوتاه برای هر سطح facet */
function facetNarrative(facetDef, T) {
  const lv = levelOf(T);
  if (lv.code === 'very_high' || lv.code === 'high') {
    return facetDef.highFa || '';
  }
  if (lv.code === 'very_low' || lv.code === 'low') {
    return facetDef.lowFa || '';
  }
  return 'در این ویژگی در محدوده متوسط قرار دارید؛ بسته به موقعیت، هر دو حالت بالا و پایین این صفت را نشان می‌دهید.';
}

/** تفسیر کیفی دامنه */
function domainNarrative(domainDef, T) {
  const lv = levelOf(T);
  if (lv.code === 'very_high' || lv.code === 'high') return domainDef.highFa;
  if (lv.code === 'very_low' || lv.code === 'low') return domainDef.lowFa;
  return 'در این عامل، نمره شما در محدوده متوسط جامعه است؛ نه به‌طور مشخص بالا و نه پایین.';
}

/**
 * محاسبه نمرات
 * @param {object} args {questions: Map(id→item), responses: [{question_id, value}], norms}
 */
function computeScores({ questions, responses, norms }) {
  const norm = norms || defaultNorms;
  const perFacet = new Map();
  const validity = {
    attention: { total: 0, passed: 0 },
    infrequency: 0,
    socialDesirability: 0,
    socialDesirabilityTotal: 0,
    inconsistency: { pairs: 0, mismatched: 0 },
    consistencyDetails: [],
  };
  const pairVals = new Map();
  const outliers = [];
  const rapid = [];

  const respById = new Map();
  for (const r of responses) respById.set(r.question_id, r);

  for (const r of responses) {
    const q = questions.get(r.question_id);
    if (!q) continue;
    const raw = Number(r.value);
    const sc = q.reverse ? 4 - raw : raw;
    if (q.role === 'validity') {
      const vt = q.validity_type || '';
      if (vt === 'attention' || vt === 'attention_infreq') {
        validity.attention.total++;
        if (raw === Number(q.expected_value)) validity.attention.passed++;
      } else if (vt === 'infrequency') {
        if (raw >= 3) validity.infrequency++;
      } else if (vt === 'social_desirability') {
        validity.socialDesirabilityTotal++;
        if (raw >= 3) validity.socialDesirability++;
      } else if (vt.startsWith('inconsistency:')) {
        if (!pairVals.has(vt)) pairVals.set(vt, []);
        pairVals.get(vt).push({ raw, sc, text: q.text_fa });
      }
      continue;
    }
    // ارزشیابی سرعت پاسخ (کمتر از ۸۰۰ میلی‌ثانیه = مشکوک)
    if (r.reaction_ms !== undefined && r.reaction_ms !== null && r.reaction_ms < 800 && r.position > 5) {
      rapid.push(r.question_id);
    }
    if (!perFacet.has(q.facet_code)) perFacet.set(q.facet_code, []);
    perFacet.get(q.facet_code).push(sc);
  }

  for (const [key, vals] of pairVals.entries()) {
    if (vals.length >= 2) {
      validity.inconsistency.pairs++;
      const diff = Math.abs(vals[0].sc - vals[1].sc);
      if (diff >= 2) validity.inconsistency.mismatched++;
      validity.consistencyDetails.push({
        key,
        diff,
        items: vals.map((v) => ({ raw: v.raw, text: v.text })),
      });
    }
  }

  // نمرات facet
  const facetScores = [];
  for (const d of domainsDef) {
    for (const f of d.facets) {
      const vals = perFacet.get(f.code) || [];
      const n = vals.length;
      const meanItem = n ? vals.reduce((a, b) => a + b, 0) / n : 0;
      const facetNorm = norm.facets[f.code] || { mean: 2.0, sd: 0.7 };
      const { T, percentile, z } = n ? toT(meanItem, facetNorm) : { T: 50, percentile: 50, z: 0 };
      const lv = levelOf(T);
      facetScores.push({
        code: f.code,
        domain: d.code,
        domainFa: d.nameFa,
        nameFa: f.nameFa,
        shortFa: f.shortFa,
        definitionFa: f.definitionFa,
        n,
        meanItem: Math.round(meanItem * 100) / 100,
        T,
        percentile,
        z: Math.round(z * 100) / 100,
        level: lv.code,
        levelFa: lv.fa,
        narrative: n ? facetNarrative(f, T) : 'به دلیل تعداد کم سوال، تفسیر این زیرمقیاس با احتیاط انجام شود.',
        confidence: n ? clamp(1 - 0.45 / Math.sqrt(n), 0.3, 0.95) : 0,
      });
    }
  }

  // نمرات دامنه
  const domainScores = [];
  for (const d of domainsDef) {
    const fs = facetScores.filter((f) => f.domain === d.code && f.n > 0);
    if (!fs.length) {
      domainScores.push({
        code: d.code,
        nameFa: d.nameFa,
        shortFa: d.shortFa,
        T: 50,
        percentile: 50,
        meanItem: 0,
        n: 0,
        level: 'average',
        levelFa: 'نامشخص',
        narrative: 'به دلیل نبود پاسخ کافی، این عامل قابل تفسیر نیست.',
        facets: [],
      });
      continue;
    }
    const meanItem = fs.reduce((a, b) => a + b.meanItem, 0) / fs.length;
    const dnorm = norm.domains[d.code] || { mean: 2.0, sd: 0.6 };
    const { T, percentile, z } = toT(meanItem, dnorm);
    const lv = levelOf(T);
    domainScores.push({
      code: d.code,
      nameFa: d.nameFa,
      shortFa: d.shortFa,
      T,
      percentile,
      z: Math.round(z * 100) / 100,
      meanItem: Math.round(meanItem * 100) / 100,
      n: fs.reduce((a, b) => a + b.n, 0),
      level: lv.code,
      levelFa: lv.fa,
      color: d.color,
      narrative: domainNarrative(d, T),
      highFa: d.highFa,
      lowFa: d.lowFa,
      definitionFa: d.definitionFa,
      facets: fs.map((f) => ({ code: f.code, nameFa: f.nameFa, T: f.T, level: f.level, meanItem: f.meanItem })),
    });
  }

  // شاخص‌های اعتبار
  const v = norm.validity || {};
  const attentionRate = validity.attention.total ? validity.attention.passed / validity.attention.total : 1;
  const validityStatus = {
    attention: {
      rate: attentionRate,
      passed: attentionRate >= (v.attentionMin || 0.7),
    },
    infrequency: {
      count: validity.infrequency,
      passed: validity.infrequency <= (v.infrequencyMax || 1),
    },
    socialDesirability: {
      count: validity.socialDesirability,
      passed: validity.socialDesirability <= (v.socialDesirabilityMax || 1),
    },
    inconsistency: {
      ratio: validity.inconsistency.pairs ? validity.inconsistency.mismatched / validity.inconsistency.pairs : 0,
      passed:
        !validity.inconsistency.pairs ||
        validity.inconsistency.mismatched / validity.inconsistency.pairs <= (v.inconsistencyMax || 0.5),
    },
    rapid,
    flags: [],
  };
  if (!validityStatus.attention.passed) {
    validityStatus.flags.push({
      code: 'ATTENTION',
      severity: attentionRate < 0.5 ? 'critical' : 'warning',
      message: `تعداد پاسخ‌های صحیح به سوالات توجه ${validity.attention.passed} از ${validity.attention.total} بود؛ احتمال پاسخ‌دهی شتابزده یا بی‌دقت وجود دارد.`,
    });
  }
  if (!validityStatus.infrequency.passed) {
    validityStatus.flags.push({
      code: 'INFREQUENCY',
      severity: 'warning',
      message: 'پاسخ‌های موافق به عبارات بسیار نادر دیده شد؛ احتمال ارائه تصویر مطلوب از خود وجود دارد.',
    });
  }
  if (!validityStatus.socialDesirability.passed) {
    validityStatus.flags.push({
      code: 'SOCIAL_DESIRABILITY',
      severity: 'warning',
      message: 'احتمال مطلوب‌نمایی اجتماعی (ارائه خود به‌صورت آرمانی) وجود دارد.',
    });
  }
  if (!validityStatus.inconsistency.passed) {
    validityStatus.flags.push({
      code: 'INCONSISTENCY',
      severity: 'warning',
      message: 'به برخی سوالات هم‌معنا پاسخ‌های متناقض داده شده است.',
    });
  }
  if (rapid.length > Math.max(3, responses.length * 0.15)) {
    validityStatus.flags.push({
      code: 'RAPID',
      severity: 'warning',
      message: `تعداد ${rapid.length} پاسخ با سرعت غیرعادی بالا ثبت شده است.`,
    });
  }

  const overallValid = validityStatus.attention.passed && validityStatus.infrequency.passed && validityStatus.inconsistency.passed;

  // نقاط قوت و چالش (بر اساس T و «مطلوب بودن» آن بالا بودن)
  // توجه: بالا بودن نمره در زیرمقیاس‌های روان‌رنجوری مطلوب نیست و نباید «نقطه قوت» نامیده شود.
  const DESIRABLE_HIGH = {
    N: false, // اضطراب، خشم، افسردگی، حساسیت، تکانشگری، آسیب‌پذیری
    E: true,
    O: true,
    A: true,
    C: true,
  };
  const FACET_DESIRABLE_HIGH = {
    // استثناهای درون‌دامنه‌ای (اگر لازم شد اینجا اضافه شود)
  };
  const isDesirableHigh = (f) =>
    Object.prototype.hasOwnProperty.call(FACET_DESIRABLE_HIGH, f.code)
      ? FACET_DESIRABLE_HIGH[f.code]
      : DESIRABLE_HIGH[f.domainCode || f.domain] !== false;

  const sortedFacets = facetScores.slice().sort((a, b) => b.T - a.T);
  const strengths = sortedFacets.filter((f) => f.T >= 60 && isDesirableHigh(f)).slice(0, 5);
  // چالش: نمره پایین در ویژگی مطلوب، یا نمره بالا در ویژگی نامطلوب (مثل N)
  const challenges = sortedFacets
    .filter((f) => (f.T <= 40 && isDesirableHigh(f)) || (f.T >= 60 && !isDesirableHigh(f)))
    .slice(0, 5);

  // دامنه‌های شاخص
  const sortedDomains = domainScores.slice().sort((a, b) => b.T - a.T);

  return {
    version: '1.0',
    computedAt: new Date().toISOString(),
    normsVersion: norm.version,
    normsSource: norm.source,
    method: 'نمره خام = میانگین آیتم (۰..۴) پس از اعمال کلید معکوس؛ T = ۵۰ + ۱۰z با نرم مرجع؛ دامنه = میانگین ۶ زیرمقیاس.',
    domains: domainScores,
    facets: facetScores,
    validity: { ...validityStatus, raw: validity },
    overallValid,
    strengths: strengths.map((s) => ({ code: s.code, nameFa: s.nameFa, domainFa: s.domainFa, T: s.T })),
    challenges: challenges.map((s) => ({ code: s.code, nameFa: s.nameFa, domainFa: s.domainFa, T: s.T })),
    summary: {
      topDomain: sortedDomains[0] ? { code: sortedDomains[0].code, nameFa: sortedDomains[0].nameFa, T: sortedDomains[0].T } : null,
      lowDomain: sortedDomains[sortedDomains.length - 1]
        ? { code: sortedDomains[sortedDomains.length - 1].code, nameFa: sortedDomains[sortedDomains.length - 1].nameFa, T: sortedDomains[sortedDomains.length - 1].T }
        : null,
      answered: responses.length,
      answeredTrait: responses.filter((r) => (questions.get(r.question_id) || {}).role !== 'validity').length,
    },
  };
}

module.exports = { computeScores, toT, levelOf, normalCdf, erf };
