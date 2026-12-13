'use strict';

/**
 * موتور آزمون تطبیقی (Adaptive Testing Engine) — NEO PI-R
 * =====================================================================
 * هدف: با کمترین تعداد سوال، برای «هر پارامتر» (۳۰ زیرمقیاس) به برآورد دقیق
 * و اطمینان حرفه‌ای برسیم؛ بدون پرسیدن پشت‌سرهم سوالات یک پارامتر.
 *
 * چرخه:
 *  1) طرح اولیه: یک سوال پایه برای هر facet + سوالات اعتبارسنجی پخش‌شده
 *  2) انتخاب تطبیقی: در هر گام، facet با بیشترین «نیاز» انتخاب می‌شود:
 *        need = حداقل‌های برآورده‌نشده × وزن بالا
 *             + (هدف اولیه - n) × وزن متوسط
 *             + SE(facet) × وزن خطا
 *             - جریمه تکرار اخیر (فاصله بین سوالات هم‌فاکتور)
 *     سپس سوالی از بانک آن facet که هنوز پرسیده نشده (با ترجیح بانک استاندارد) انتخاب می‌شود.
 *  3) توقف: وقتی همه facet ها ≥ حداقل، SE همه ≤ آستانه، و حداقل کل برآورده شود؛
 *     یا سقف کل/سقف هر facet برسد.
 *  4) اعتبارسنجی: سوالات توجه/نادر/مطلوب‌نمایی/ناسازگاری جدا از trait نمره‌گذاری
 *     می‌شوند و در گزارش شاخص جدا دارند.
 */

const domains = require('../../content/neo-pir/domains');

const DEFAULT_SETTINGS = {
  minPerFacet: 3, // حداقل مطلق سوال هر facet
  targetPerFacet: 4, // هدف استاندارد هر facet (معادل BFI-2 که ۴ آیتم در هر facet دارد)
  maxPerFacet: 8, // سقف سوال هر facet (بانک استاندارد ۸ تایی)
  seTarget: 0.56, // آستانه خطای استاندارد میانگین (0-4)، برای گزارش دقت
  maxItems: 160, // سقف مطلق کل آزمون (۳۰×۵ + اعتبارسنجی)
  minItems: 90, // حداقل کل آزمون
  validityItems: 10, // تعداد سوالات اعتبارسنجی
  gapMin: 6, // حداقل فاصله بین دو سوال هم‌domain
  maxConsecutiveFacet: 1, // حداکثر تکرار یک facet پشت سر هم
};

/** امتیاز پاسخ را با کلید معکوس به 0..4 نرمال می‌کند */
function normScore(item, raw) {
  const v = Math.max(0, Math.min(4, Math.round(Number(raw))));
  return item && item.reverse ? 4 - v : v;
}

function shuffleWithSeed(arr, seed) {
  const a = arr.slice();
  let s = (seed >>> 0) || 1;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function variance(arr) {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  return arr.reduce((a, b) => a + (b - m) * (b - m), 0) / (arr.length - 1);
}

/**
 * آماره‌ی هر facet بر اساس پاسخ‌های داده‌شده.
 * SE با واریانس پسین (پیش‌فرض + مشاهده‌شده) محاسبه می‌شود تا با پاسخ‌های
 * یکدست، دقت کاذب گزارش نشود.
 */
function facetStats(responses, norm) {
  const byFacet = new Map();
  for (const it of responses || []) {
    if (it.role && it.role !== 'trait') continue;
    if (!it.facet_code) continue;
    if (!byFacet.has(it.facet_code)) byFacet.set(it.facet_code, []);
    byFacet.get(it.facet_code).push(normScore(it, it.value));
  }
  const out = {};
  for (const [code, arr] of byFacet.entries()) {
    const mu = mean(arr);
    const n = arr.length;
    const priorSd = norm && norm.sd ? Math.max(0.6, Number(norm.sd) / 4) : 1.0;
    const observedSd = n > 1 ? Math.sqrt(variance(arr)) : null;
    const k = 3;
    const obsSd = observedSd === null ? priorSd : observedSd;
    const postSd =
      n > 1 ? Math.sqrt((k * priorSd * priorSd + (n - 1) * obsSd * obsSd) / (k + n - 1)) : priorSd;
    // کف ایمنی: حتی با n زیاد، دقت را بیش از حد ادعا نکن
    const se = n >= 1 ? Math.max(postSd / Math.sqrt(n), 0.45 / Math.sqrt(n), 0.16) : priorSd;
    out[code] = { n, mean: mu, se, sdPop: priorSd, observedSd, posteriorSd: postSd, scores: arr };
  }
  return out;
}

/** درهم‌آمیزی سوالات پایه و اعتبارسنجی به شکلی که اعتبارسنجی‌ها پخش شوند */
function interleave(base, validity) {
  const out = base.slice();
  const count = validity.length;
  for (let i = 0; i < count; i++) {
    const pos = Math.floor(((i + 1) * base.length) / (count + 1)) + i;
    out.splice(Math.min(out.length, pos), 0, validity[i]);
  }
  return out;
}

/** درهم‌آمیزی کامل برای فرم کامل (240+validity) با پخش یکنواخت */
function interleaveFull(base, validity, seed) {
  const out = shuffleWithSeed(base, seed);
  validity.forEach((v, i) => {
    const pos = Math.floor(((i + 1) * out.length) / (validity.length + 1));
    out.splice(Math.min(out.length, pos + i), 0, v);
  });
  return out;
}

/**
 * طرح اولیه آزمون (سوال پایه هر facet + اعتبارسنجی پخش‌شده)
 */
function buildPlan({ facets, itemsByKey, settings, seed }) {
  const s = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const base = [];
  const used = new Set();
  for (const f of facets) {
    const pool = shuffleWithSeed(itemsByKey.get(f) || [], (seed || 1) + f.charCodeAt(1) * 31);
    const pick = pool.find((it) => !used.has(it.id) && it.bank_origin === 'standard') || pool.find((it) => !used.has(it.id));
    if (pick) {
      used.add(pick.id);
      base.push({ question_id: pick.id, facet: f, role: pick.role });
    }
  }
  void s;
  return base;
}

class ExamEngine {
  constructor({ exam, items, settings }) {
    this.exam = exam;
    this.items = items || [];
    this.settings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
    this.byFacet = new Map();
    this.validityItems = [];
    this.byId = new Map();
    for (const it of this.items) {
      this.byId.set(it.id, it);
      if (it.role === 'validity') {
        this.validityItems.push(it);
      } else if (it.facet_code) {
        if (!this.byFacet.has(it.facet_code)) this.byFacet.set(it.facet_code, []);
        this.byFacet.get(it.facet_code).push(it);
      }
    }
    this.facets = domains.flatMap((d) => d.facets.map((f) => ({ code: f.code, domain: d.code, name: f.nameFa })));
    this.domainOf = new Map(this.facets.map((f) => [f.code, f.domain]));
  }

  /** انتخاب سوالات اعتبارسنجی */
  _pickValidity(seed) {
    const s = this.settings;
    const attention = shuffleWithSeed(this.validityItems.filter((v) => v.validity_type && v.validity_type.startsWith('attention')), seed + 5);
    const infreq = shuffleWithSeed(this.validityItems.filter((v) => v.validity_type === 'infrequency'), seed + 7);
    const sd = shuffleWithSeed(this.validityItems.filter((v) => v.validity_type === 'social_desirability'), seed + 9);
    const con = this.validityItems.filter((v) => v.validity_type && v.validity_type.startsWith('inconsistency'));
    const pairs = new Map();
    for (const c of con) {
      if (!pairs.has(c.validity_type)) pairs.set(c.validity_type, []);
      pairs.get(c.validity_type).push(c);
    }
    const pairKeys = shuffleWithSeed([...pairs.keys()], seed + 11).slice(0, 2);
    const chosen = [];
    chosen.push(...attention.slice(0, Math.max(1, s.validityItems - 5)));
    chosen.push(...infreq.slice(0, 2));
    chosen.push(...sd.slice(0, 1));
    for (const k of pairKeys) chosen.push(...pairs.get(k));
    return chosen;
  }

  /**
   * ساخت طرح آزمون جدید
   * @param {object} opts {seed, mode: 'adaptive'|'full240'}
   */
  createPlan(opts = {}) {
    const seed = opts.seed || Math.floor(Math.random() * 1e9);
    const mode = opts.mode || 'adaptive';
    const validity = this._pickValidity(seed);
    const validityEntries = validity.map((v) => ({ question_id: v.id, facet: null, role: 'validity' }));

    const facetList = this.facets.filter((f) => this.byFacet.has(f.code));

    if (mode === 'full240') {
      const all = [];
      for (const f of facetList) {
        for (const it of this.byFacet.get(f.code)) {
          if (it.bank_origin === 'standard') all.push({ question_id: it.id, facet: f.code, role: it.role });
        }
      }
      return { mode, seed, plan: interleaveFull(all, validityEntries, seed), validity: validity.map((v) => v.id) };
    }

    const base = buildPlan({ facets: facetList.map((f) => f.code), itemsByKey: this.byFacet, settings: this.settings, seed });
    return { mode, seed, plan: interleave(base, validityEntries), validity: validity.map((v) => v.id) };
  }

  /** facet بعدی بر اساس نیاز محاسبه‌شده */
  _nextFacet(stats, answered, lastFacet) {
    const s = this.settings;
    const recent = answered.slice(-s.gapMin).map((r) => r.facet_code).filter(Boolean);
    const lastDomain = lastFacet ? this.domainOf.get(lastFacet) : null;
    let best = null;
    for (const f of this.facets) {
      if (!this.byFacet.has(f.code)) continue;
      const st = stats[f.code] || { n: 0, se: 1 };
      if (st.n >= s.maxPerFacet) continue;
      // آیا سوالی برای این facet باقی مانده؟
      const usedIds = new Set(answered.filter((a) => a.facet_code === f.code).map((a) => a.question_id));
      const hasLeft = this.byFacet.get(f.code).some((it) => !usedIds.has(it.id));
      if (!hasLeft) continue;

      const needMin = Math.max(0, s.minPerFacet - st.n);
      const needTarget = Math.max(0, s.targetPerFacet - st.n);
      const uncertainty = Math.max(0, st.se - s.seTarget) + (st.n ? st.se * 0.35 : 0.5);
      let score = needMin * 1000 + needTarget * 120 + uncertainty * 300;
      if (recent.includes(f.code)) score -= 900;
      if (f.code === lastFacet) score -= 1500;
      // تنوع دامنه: پشت سر هم از یک دامنه نپرس (به‌جز وقتی facet همان دامنه نیاز فوری دارد)
      if (lastDomain && f.domain === lastDomain && needMin === 0) score -= 250;
      if (!best || score > best.score) best = { facet: f.code, score };
    }
    return best ? best.facet : null;
  }

  /**
   * سوال بعدی:
   *  1) اگر در صف طرح اولیه سوالی مانده، همان (تا پایان پایه‌ها و اعتبارسنجی‌ها)
   *  2) در غیر این صورت انتخاب تطبیقی facet و سوال از بانک
   */
  nextItem(state) {
    const answered = state.responses || [];
    const answeredIds = new Set(answered.map((r) => r.question_id));
    const stats = facetStats(answered, null);

    const queueItem = (state.plan || []).find((p) => !answeredIds.has(p.question_id));
    if (queueItem) {
      // سقف facet را رعایت کن
      if (!queueItem.facet) return queueItem;
      const st = stats[queueItem.facet] || { n: 0 };
      if (st.n < this.settings.maxPerFacet) return queueItem;
    }

    // انتخاب تطبیقی
    const last = answered[answered.length - 1];
    const facet = this._nextFacet(stats, answered, last ? last.facet_code : null);
    if (!facet) return null;

    const usedInFacet = new Set(answered.filter((a) => a.facet_code === facet).map((a) => a.question_id));
    const pool = this.byFacet.get(facet).filter((it) => !usedInFacet.has(it.id));
    if (!pool.length) return null;
    // ترجیح: بانک استاندارد؛ اگر تمام شده، بانک توسعه‌یافته
    const pick = pool.find((it) => it.bank_origin === 'standard') || pool[0];
    return { question_id: pick.id, facet, role: pick.role };
  }

  /**
   * بررسی پایان آزمون
   */
  isComplete(state) {
    const s = this.settings;
    const all = state.responses || [];
    const answered = all.filter((r) => r.role !== 'validity');
    const stats = facetStats(answered, null);
    const facetList = this.facets.filter((f) => this.byFacet.has(f.code));
    const n = answered.length;

    if (n >= s.maxItems) return { done: true, reason: 'max_items' };

    // ۱) هنوز هیچ facet ای زیر حداقل مطلق است؟
    const belowMin = facetList.filter(
      (f) => (stats[f.code]?.n || 0) < s.minPerFacet && this._facetStillHasItems(f.code, answered)
    );
    if (belowMin.length) return { done: false, reason: `facet_min:${belowMin[0].code}` };

    const total = all.length;
    if (total < s.minItems) return { done: false, reason: 'below_min_items' };

    // ۲) facet هایی که به هدف نرسیده‌اند ولی هنوز سوال دارند
    const belowTarget = facetList.filter(
      (f) => (stats[f.code]?.n || 0) < s.targetPerFacet && this._facetStillHasItems(f.code, answered)
    );
    if (belowTarget.length) return { done: false, reason: `facet_target:${belowTarget[0].code}` };

    // ۳) توسعه‌ی محدود: فقط برای facet های واقعاً نامطمئن (SE > 0.85 و پراکندگی بالا)
    if (total < s.maxItems - 15) {
      const highSE = facetList.filter((f) => {
        const st = stats[f.code];
        if (!st) return false;
        if (st.n >= s.maxPerFacet) return false;
        if (st.se <= 0.85) return false;
        if ((st.observedSd || 0) < 1.45) return false;
        return this._facetStillHasItems(f.code, answered);
      });
      if (highSE.length) return { done: false, reason: `se:${highSE[0].code}` };
    }
    return { done: true, reason: 'target_met' };
  }

  _facetStillHasItems(code, answered) {
    const used = new Set(answered.filter((a) => a.facet_code === code).map((a) => a.question_id));
    return this.byFacet.get(code).some((it) => !used.has(it.id));
  }
}

/**
 * تجزیه‌وتحلیل اعتبارسنجی
 */
function invalidScoreData(responses, itemsById) {
  let attentionTotal = 0;
  let attentionPass = 0;
  let infreq = 0;
  let sd = 0;
  const pairVals = new Map();
  for (const r of responses || []) {
    const it = itemsById.get(r.question_id);
    if (!it || it.role !== 'validity' || !it.validity_type) continue;
    const raw = Number(r.value);
    if (it.validity_type === 'attention' || it.validity_type === 'attention_infreq') {
      attentionTotal++;
      const expected = Number(it.expected_value ?? 0);
      if (raw === expected) attentionPass++;
    } else if (it.validity_type === 'infrequency') {
      if (raw >= 3) infreq++;
    } else if (it.validity_type === 'social_desirability') {
      if (raw >= 3) sd++;
    } else if (it.validity_type.startsWith('inconsistency:')) {
      const key = it.validity_type;
      if (!pairVals.has(key)) pairVals.set(key, []);
      pairVals.get(key).push(normScore(it, raw));
    }
  }
  let inconsistency = 0;
  let pairs = 0;
  for (const [, vals] of pairVals.entries()) {
    if (vals.length >= 2) {
      pairs++;
      if (Math.abs(vals[0] - vals[1]) >= 2) inconsistency++;
    }
  }
  return {
    attention: { total: attentionTotal, passed: attentionPass },
    infrequency: infreq,
    socialDesirability: sd,
    inconsistency: { pairs, mismatched: inconsistency },
  };
}

module.exports = {
  ExamEngine,
  facetStats,
  buildPlan,
  interleave,
  interleaveFull,
  invalidScoreData,
  normScore,
  DEFAULT_SETTINGS,
  mean,
  variance,
  shuffleWithSeed,
};
