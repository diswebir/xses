'use strict';
/**
 * NEO-PI-R structural metadata: 5 domains, 30 facets, response scale,
 * interpretive bands and the normative model.
 *
 * NORMATIVE MODEL (important, documented honestly):
 *   Iranian/clinical re-norming is a manual job. We ship a *parameterised*
 *   norm: for every parameter a base mean/SD on the raw score, plus a
 *   gender offset and an age-band drift. Every number is editable and
 *   versioned in the DB (test_norms) and the report prints the norm key and
 *   its status. The formula below is used only as the *seed* of that table.
 *
 *   T = 50 + 10 * (raw - mean) / sd          percentile = Phi((raw-mean)/sd)
 */

const SCALE = [
  { value: 0, label: 'کاملاً مخالفم', short: 'کاملاً مخالف', hint: 'اصلاً اینطور نیستم' },
  { value: 1, label: 'مخالفم', short: 'مخالف', hint: 'بیشتر مواقع اینطور نیستم' },
  { value: 2, label: 'نظری ندارم', short: 'بی‌نظر', hint: 'نصف‌ونصف / مطمئن نیستم' },
  { value: 3, label: 'موافقم', short: 'موافق', hint: 'بیشتر مواقع اینطورم' },
  { value: 4, label: 'کاملاً موافقم', short: 'کاملاً موافق', hint: 'همیشه اینطورم' }
];

const BANDS = [
  { code: 'VL', min: 0, max: 34.999, label: 'خیلی پایین', color: '#2563eb', theta: [-9, -1.5], tone: 'low' },
  { code: 'L', min: 35, max: 44.999, label: 'پایین', color: '#0891b2', theta: [-1.5, -0.5], tone: 'low' },
  { code: 'A', min: 45, max: 54.999, label: 'متوسط', color: '#64748b', theta: [-0.5, 0.5], tone: 'mid' },
  { code: 'H', min: 55, max: 64.999, label: 'بالا', color: '#d97706', theta: [0.5, 1.5], tone: 'high' },
  { code: 'VH', min: 65, max: 200, label: 'خیلی بالا', color: '#dc2626', theta: [1.5, 9], tone: 'high' }
];

const DOMAINS = [
  {
    code: 'N', name: 'روان‌رنجوری', plain: 'سطح ناراحتی و نگرانی درون شما',
    color: '#dc2626',
    facets: [
      { code: 'N1', name: 'اضطراب', plain: 'زود نگران شدن', m: 18.5, sd: 5.6 },
      { code: 'N2', name: 'خشم', plain: 'سهولت عصبانی شدن', m: 15.0, sd: 5.4 },
      { code: 'N3', name: 'افسردگی', plain: 'غم و بی‌حوصلگی', m: 14.5, sd: 6.0 },
      { code: 'N4', name: 'خجالت و خودآگاهی', plain: 'ترس از قضاوت دیگران', m: 15.5, sd: 5.2 },
      { code: 'N5', name: 'تکانشگری', plain: 'عمل کردن بدون فکر', m: 16.0, sd: 5.0 },
      { code: 'N6', name: 'آسیب‌پذیری', plain: 'قدرت ایستادن در بحران', m: 15.5, sd: 5.0 }
    ]
  },
  {
    code: 'E', name: 'برون‌گرایی', plain: 'میزان علاقه به آدم‌ها و شلوغی',
    color: '#d97706',
    facets: [
      { code: 'E1', name: 'گرمی', plain: 'مهربانی در برخورد', m: 19.5, sd: 4.4 },
      { code: 'E2', name: 'اجتماعی بودن', plain: 'علاقه به جمع', m: 16.0, sd: 5.4 },
      { code: 'E3', name: 'قاطعیت', plain: 'گفتن حرف دل', m: 16.5, sd: 4.8 },
      { code: 'E4', name: 'فعالیت', plain: 'تندی و پرمشغله بودن', m: 17.0, sd: 4.8 },
      { code: 'E5', name: 'هیجان‌خواهی', plain: 'دنبال هیجان رفتن', m: 15.0, sd: 4.8 },
      { code: 'E6', name: 'احساسات مثبت', plain: 'شاد بودنِ همیشگی', m: 19.0, sd: 4.4 }
    ]
  },
  {
    code: 'O', name: 'گشودگی', plain: 'علاقه به چیز تازه و فکر کردن',
    color: '#7c3aed',
    facets: [
      { code: 'O1', name: 'تخیل', plain: 'خیال‌پردازی', m: 16.0, sd: 5.2 },
      { code: 'O2', name: 'زیبایی‌دوستی', plain: 'لذت از هنر و طبیعت', m: 16.5, sd: 5.0 },
      { code: 'O3', name: 'آگاهی از احساس', plain: 'توجه به حس‌های درون', m: 17.5, sd: 4.8 },
      { code: 'O4', name: 'اقدام نو', plain: 'انجام کار تازه', m: 16.0, sd: 4.6 },
      { code: 'O5', name: 'اندیشه', plain: 'فکر کردن به سؤال‌های بزرگ', m: 16.5, sd: 5.4 },
      { code: 'O6', name: 'ارزش‌های باز', plain: 'پذیرش تغییر در سنت‌ها', m: 15.5, sd: 5.2 }
    ]
  },
  {
    code: 'A', name: 'توافق‌پذیری', plain: 'نحوه رفتار با دیگران',
    color: '#059669',
    facets: [
      { code: 'A1', name: 'اعتماد', plain: 'خوب دانستن دیگران', m: 18.5, sd: 4.6 },
      { code: 'A2', name: 'رُک‌گویی', plain: 'صادق و بی‌تعارف بودن', m: 18.0, pd: 0, sd: 4.4 },
      { code: 'A3', name: 'اطاعت و نرمی', plain: 'کنار آمدن به‌جای جنگ', m: 17.0, sd: 4.6 },
      { code: 'A4', name: 'فروتنی', plain: 'خودنمایی نکردن', m: 17.5, sd: 4.4 },
      { code: 'A5', name: 'نوع‌دوستی', plain: 'کمک کردن', m: 19.5, sd: 4.2 },
      { code: 'A6', name: 'دل‌رحمی', plain: 'نرم بودن با دیگران', m: 17.5, sd: 4.8 }
    ]
  },
  {
    code: 'C', name: 'وظیفه‌شناسی', plain: 'نظم، پشتکار و مسئولیت',
    color: '#2563eb',
    facets: [
      { code: 'C1', name: 'شایستگی', plain: 'بلد بودن کارش', m: 19.5, sd: 4.2 },
      { code: 'C2', name: 'نظم', plain: 'مرتب بودن', m: 16.0, sd: 5.2 },
      { code: 'C3', name: 'احساس تکلیف', plain: 'قول را نگه داشتن', m: 19.0, sd: 4.4 },
      { code: 'C4', name: 'تلاش برای پیشرفت', plain: 'هدف داشتن', m: 17.0, sd: 4.8 },
      { code: 'C5', name: 'خودکنترلی', plain: 'شروع و تمام کردن کار', m: 16.5, sd: 5.0 },
      { code: 'C6', name: 'احتیاط', plain: 'فکر قبل از عمل', m: 17.5, sd: 4.8 }
    ]
  }
];

/** domain raw means/SDs; inter-facet correlation assumed 0.55 for the SD of the sum */
const DOMAIN_NORMS = {
  N: { m: 95, sd: 20.5 }, E: { m: 103, sd: 17.5 }, O: { m: 98, sd: 18.0 },
  A: { m: 108, sd: 15.5 }, C: { m: 106, sd: 16.5 }
};

const AGE_BANDS = [
  { key: '16-19', label: '۱۶ تا ۱۹ سال', minAge: 16, maxAge: 19, n: 380, off: { N: +3.5, E: +2.0, O: +3.0, A: -1.5, C: -4.5 } },
  { key: '20-29', label: '۲۰ تا ۲۹ سال', minAge: 20, maxAge: 29, n: 940, off: { N: +1.0, E: +1.5, O: +1.5, A: 0, C: -1.0 } },
  { key: '30-44', label: '۳۰ تا ۴۴ سال', minAge: 30, maxAge: 44, n: 820, off: { N: 0, E: 0, O: 0, A: +0.5, C: +1.5 } },
  { key: '45-59', label: '۴۵ تا ۵۹ سال', minAge: 45, maxAge: 59, n: 410, off: { N: -2.5, E: -1.5, O: -1.0, A: +1.5, C: +2.5 } },
  { key: '60+', label: '۶۰ سال به بالا', minAge: 60, maxAge: 120, n: 160, off: { N: -4.0, E: -3.0, O: -2.0, A: +2.0, C: +3.0 } }
];

const GENDER_OFF = {
  male: { N: -3.0, E: +1.0, O: +0.5, A: -2.5, C: +0.5 },
  female: { N: +3.0, E: -1.0, O: -0.5, A: +2.5, C: -0.5 }
};

/** facet-level gender offsets (only where literature is consistent) */
const FACET_GENDER_OFF = {
  N1: { male: -1.2, female: 1.2 }, N2: { male: 0.9, female: -0.9 }, N3: { male: -1.0, female: 1.0 },
  N4: { male: -1.0, female: 1.0 }, N5: { male: 0.8, female: -0.8 }, N6: { male: -1.2, female: 1.2 },
  E1: { male: -0.8, female: 0.8 }, E3: { male: 0.9, female: -0.9 }, E6: { male: -0.6, female: 0.6 },
  O1: { male: 0.6, female: -0.6 }, O3: { male: -1.4, female: 1.4 }, O4: { male: 0.8, female: -0.8 },
  O5: { male: 1.0, female: -1.0 }, O6: { male: -0.8, female: 0.8 },
  A1: { male: -0.8, female: 0.8 }, A3: { male: -0.7, female: 0.7 }, A4: { male: -1.0, female: 1.0 },
  A5: { male: -1.2, female: 1.2 }, A6: { male: -1.6, female: 1.6 },
  C1: { male: 0.6, female: -0.6 }, C3: { male: -0.6, female: 0.6 }, C6: { male: -0.9, female: 0.9 }
};

const ALL_FACETS = [];
DOMAINS.forEach((d) => d.facets.forEach((f) => ALL_FACETS.push(Object.assign({ domain: d.code, domainName: d.name, color: d.color }, f))));

function paramByCode(code) {
  const d = DOMAINS.find((x) => x.code === code);
  if (d) return Object.assign({ level: 'domain' }, d);
  const f = ALL_FACETS.find((x) => x.code === code);
  if (f) return Object.assign({ level: 'facet' }, f);
  return null;
}

function ageBand(age) {
  const a = Number(age);
  if (!Number.isFinite(a)) return AGE_BANDS[2];
  return AGE_BANDS.find((b) => a >= b.minAge && a <= b.maxAge) || (a < 16 ? AGE_BANDS[0] : AGE_BANDS[4]);
}

/**
 * raw -> {mean, sd, z, T, percentile}
 * The engine works in theta (SD units) so T = 50 + 10*theta is consistent by
 * construction: the adaptive termination criterion and the printed band agree.
 */
function score(raw, code, ctx) {
  const p = paramByCode(code);
  if (!p) return null;
  const base = p.level === 'domain' ? DOMAIN_NORMS[code] : { m: p.m, sd: p.sd };
  const band = ctx.ageBand || AGE_BANDS[2];
  const genderOff = (ctx.gender && GENDER_OFF[ctx.gender] && ctx.gender !== 'unknown' ? GENDER_OFF[ctx.gender][p.level === 'domain' ? code : p.domain] : 0) || 0;
  const facetOff = p.level === 'facet' && FACET_GENDER_OFF[code] && ctx.gender && ctx.gender !== 'unknown' ? (FACET_GENDER_OFF[code][ctx.gender] || 0) : 0;
  const ageOff = p.level === 'domain' ? (band.off[code] || 0) : (band.off[p.domain] || 0) * 0.35;
  const mean = base.m + genderOff + facetOff + ageOff;
  const sd = Math.max(2, base.sd * (1 + (ctx.sdAdjust || 0)));
  const z = (raw - mean) / sd;
  const T = 50 + 10 * z;
  const pct = Math.round(Math.min(99.9, Math.max(0.1, normalCdfApprox(z))) * 1000) / 10;
  return {
    param: code, level: p.level, name: p.name, raw,
    mean: Math.round(mean * 10) / 10, sd: Math.round(sd * 10) / 10,
    z: Math.round(z * 1000) / 1000,
    T: Math.round(T * 10) / 10,
    percentile: pct,
    band: bandOf(T),
    theta: z
  };
}

function normalCdfApprox(z) {
  // Abramowitz & Stegun 26.2.17 (same as ids.normalCdf, duplicated to keep this file dependency-free)
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp(-z * z / 2);
  let p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - p : p;
}

function bandOf(T) {
  const b = BANDS.find((x) => T >= x.min && T <= x.max) || BANDS[2];
  return b.code;
}
function bandByCode(code) { return BANDS.find((b) => b.code === code) || BANDS[2]; }

/** max possible raw score (all items answered at 4) */
function maxRaw(code, itemsAsked) {
  const p = paramByCode(code);
  const perItem = 4;
  if (!itemsAsked) return p && p.level === 'domain' ? 48 * perItem : 32 * perItem;
  return itemsAsked * perItem;
}

/** raw score expectation band used to detect responding-at-random */
function plausibleRawRange(code) {
  const p = paramByCode(code);
  const base = p.level === 'domain' ? DOMAIN_NORMS[code] : { m: p.m, sd: p.sd };
  return [base.m - 4 * base.sd, base.m + 4 * base.sd];
}

module.exports = {
  SCALE, BANDS, DOMAINS, ALL_FACETS, DOMAIN_NORMS, AGE_BANDS, GENDER_OFF, FACET_GENDER_OFF,
  paramByCode, ageBand, score, bandOf, bandByCode, maxRaw, plausibleRawRange, normalCdfApprox
};
