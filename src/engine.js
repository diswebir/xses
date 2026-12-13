'use strict';
/*
 * موتور آزمون تطبیقی-درهم (Interleaved CI-based adaptive engine)
 * - سؤالات از بانک خوانده و بر اساس seed هر آزمون به‌صورت قطعی ترتیب‌دهی می‌شوند.
 * - ابتدا هر مؤلفه حداقل تعداد آیتم را دریافت می‌کند (پوشش).
 * - سپس مؤلفه‌ای که بیشترین فاصله اطمینان (نامطمئن‌ترین اندازه‌گیری) را دارد انتخاب می‌شود.
 * - هیچ‌وقت دو سؤال متوالی از یک مؤلفه نمی‌آیند (در صورت امکان).
 * - سؤالات توجه/صداقت در فواصل ثابت درج می‌شوند.
 */
const { FACETS, DOMAINS, ATTENTION, BANK } = require('./items');

const DEFAULTS = {
  minPerFacet: 6,        // حداقل آیتم برای هر مؤلفه (مثل ۲۰ از ۵۰ در مقیاس بزرگ‌تر)
  maxPerFacet: 10,       // سقف بانک هر مؤلفه
  targetHalfWidth: 0.8,  // نیم‌پهنای فاصله اطمینان ۹۵٪ (مقیاس ۱ تا ۵)
  zCrit: 1.96,
  attentionEvery: 60,    // هر N سؤال محتوایی یک سؤال کنترلی
  // هنجار موقت (placeholder) تا زمان هنجاریابی واقعی روی جمعیت ایرانی
  norm: { mean: 3.0, sd: 0.6 },
};

// ---------- ابزارهای قطعی (seeded) ----------
function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ترتیب قطعی آیتم‌ها برای یک seed
function buildPlan(seed) {
  const base = mulberry32(hashSeed(String(seed)));
  const facetItems = {};
  for (const f of FACETS) {
    const items = BANK.filter((b) => b.facet === f.code).map((b) => b.code);
    facetItems[f.code] = shuffle(items, base).slice(0, DEFAULTS.maxPerFacet);
  }
  const attention = shuffle(ATTENTION.map((a) => a.code), base);
  // اولویت مؤلفه‌ها برای تساوی‌شکنی
  const facetTieOrder = shuffle(FACETS.map((f) => f.code), base);
  return { facetItems, attention, facetTieOrder, rngSeed: hashSeed(String(seed) + ':tie') };
}

// ---------- آمار ----------
function keyedValue(item, raw) {
  return item.reverse ? 6 - raw : raw;
}

function stdDev(xs) {
  const n = xs.length;
  if (n < 2) return Infinity;
  const m = xs.reduce((s, x) => s + x, 0) / n;
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (n - 1));
}

function halfWidth(values, zCrit = DEFAULTS.zCrit) {
  const n = values.length;
  if (n < 2) return Infinity;
  return (zCrit * stdDev(values)) / Math.sqrt(n);
}

const BY_CODE = new Map(BANK.map((b) => [b.code, b]));
const ATT_BY_CODE = new Map(ATTENTION.map((a) => [a.code, a]));

// responses: [{ item_code, value }] به ترتیب ارسال
function facetState(responses) {
  const st = {};
  for (const f of FACETS) st[f.code] = { values: [], answered: new Set() };
  for (const r of responses) {
    const item = BY_CODE.get(r.item_code);
    if (!item) continue;
    st[item.facet].values.push(keyedValue(item, r.value));
    st[item.facet].answered.add(item.code);
  }
  return st;
}

// ---------- انتخاب سؤال بعدی ----------
// خروجی: { kind:'item'|'attention', code, text, ... } یا null اگر آزمون تمام شده است.
function nextQuestion(responses, seed, cfg = DEFAULTS) {
  const plan = buildPlan(seed);
  const attnDone = responses.filter((r) => ATT_BY_CODE.has(r.item_code)).length;
  const contentDone = responses.length - attnDone;

  // سؤال کنترلی در فاصله‌های ثابت
  if (contentDone >= (attnDone + 1) * cfg.attentionEvery && attnDone < ATTENTION.length) {
    const code = plan.attention[attnDone];
    const a = ATT_BY_CODE.get(code);
    return { kind: 'attention', code, text: a.text, facet: null, reverse: false };
  }

  const st = facetState(responses);
  const candidates = [];
  for (const f of FACETS) {
    const s = st[f.code];
    const n = s.values.length;
    if (n >= cfg.maxPerFacet) continue;
    if (!plan.facetItems[f.code].some((c) => !s.answered.has(c))) continue; // بانک تمام شده
    const hw = halfWidth(s.values, cfg.zCrit);
    if (n >= cfg.minPerFacet && hw <= cfg.targetHalfWidth) continue; // این مؤلفه با دقت کافی سنجیده شده
    candidates.push({ code: f.code, n, hw });
  }
  if (candidates.length === 0) return null;

  // جلوگیری از تکرار مؤلفه در دو سؤال متوالی
  let lastFacet = null;
  for (let i = responses.length - 1; i >= 0; i--) {
    const it = BY_CODE.get(responses[i].item_code);
    if (it) { lastFacet = it.facet; break; }
  }
  let pool = candidates;
  if (lastFacet && candidates.length > 1) {
    const others = candidates.filter((c) => c.code !== lastFacet);
    if (others.length) pool = others;
  }

  // اولویت: پوشش حداقلی (کمترین n)، سپس بیشترین عدم‌قطعیت
  pool.sort((a, b) => {
    const pa = a.n < cfg.minPerFacet ? 0 : 1;
    const pb = b.n < cfg.minPerFacet ? 0 : 1;
    if (pa !== pb) return pa - pb;
    if (pa === 0) {
      if (a.n !== b.n) return a.n - b.n;
    } else if (a.hw !== b.hw) {
      return b.hw - a.hw;
    }
    return plan.facetTieOrder.indexOf(a.code) - plan.facetTieOrder.indexOf(b.code);
  });

  const chosen = pool[0].code;
  const s = st[chosen];
  const code = plan.facetItems[chosen].find((c) => !s.answered.has(c));
  const item = BY_CODE.get(code);
  return { kind: 'item', code: item.code, text: item.text, facet: chosen, reverse: item.reverse };
}

// ---------- نمره‌گذاری ----------
function levelOf(T) {
  if (T <= 40) return 'low';
  if (T >= 60) return 'high';
  return 'mid';
}

function computeResult(responses, seed, opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  const st = facetState(responses);

  const facets = FACETS.map((f) => {
    const s = st[f.code];
    const vals = s.values;
    const n = vals.length;
    const mean = n ? vals.reduce((a, b) => a + b, 0) / n : null;
    const hw = halfWidth(vals, cfg.zCrit);
    const z = mean === null ? null : (mean - cfg.norm.mean) / cfg.norm.sd;
    const T = z === null ? null : Math.max(20, Math.min(80, 50 + 10 * z));
    return {
      code: f.code, name: f.name, domain: f.domain, n,
      mean: mean === null ? null : Number(mean.toFixed(2)),
      halfWidth: Number.isFinite(hw) ? Number(hw.toFixed(2)) : null,
      T: T === null ? null : Number(T.toFixed(1)),
      level: T === null ? null : levelOf(T),
    };
  });

  const domains = Object.keys(DOMAINS).map((d) => {
    const fs = facets.filter((f) => f.domain === d && f.T !== null);
    const T = fs.length ? fs.reduce((a, f) => a + f.T, 0) / fs.length : null;
    return {
      code: d, name: DOMAINS[d],
      T: T === null ? null : Number(T.toFixed(1)),
      level: T === null ? null : levelOf(T),
      facets: fs.map((f) => f.code),
    };
  });

  // ---- اعتبارسنجی پاسخ‌ها (ضد تقلب و پاسخ تصادفی) ----
  const flags = [];
  const attn = responses.filter((r) => ATT_BY_CODE.has(r.item_code));
  const attnFail = attn.filter((r) => r.value !== ATT_BY_CODE.get(r.item_code).expected).length;
  if (attnFail >= 2) flags.push({ level: 'invalid', text: `${attnFail} سؤال کنترلی اشتباه پاسخ داده شده است.` });
  else if (attnFail === 1) flags.push({ level: 'review', text: 'یک سؤال کنترلی اشتباه پاسخ داده شده است.' });

  const content = responses.filter((r) => BY_CODE.has(r.item_code));
  const fast = content.filter((r) => r.rt_ms != null && r.rt_ms < 1000).length;
  const fastRatio = content.length ? fast / content.length : 0;
  if (fastRatio > 0.3) flags.push({ level: 'invalid', text: 'بخش زیادی از پاسخ‌ها خیلی سریع ثبت شده‌اند.' });
  else if (fastRatio > 0.15) flags.push({ level: 'review', text: 'تعدادی از پاسخ‌ها خیلی سریع ثبت شده‌اند.' });

  let maxRun = 0, run = 0, prev = null;
  for (const r of content) {
    run = r.value === prev ? run + 1 : 1;
    prev = r.value;
    if (run > maxRun) maxRun = run;
  }
  if (maxRun >= 25) flags.push({ level: 'invalid', text: 'الگوی پاسخ یکنواخت است (پاسخ‌های پشت‌سرهم یکسان).' });
  else if (maxRun >= 15) flags.push({ level: 'review', text: 'چند پاسخ پشت‌سرهم یکسان هستند.' });

  const status = flags.some((f) => f.level === 'invalid') ? 'invalid'
    : flags.some((f) => f.level === 'review') ? 'review' : 'valid';

  const minFacetN = Math.min(...facets.map((f) => f.n));
  const complete = minFacetN >= cfg.minPerFacet;

  return {
    seed: String(seed),
    norm: cfg.norm,
    totalItems: content.length,
    facets,
    domains,
    validity: {
      status,
      flags,
      attentionTotal: attn.length,
      attentionFailed: attnFail,
      fastRatio: Number(fastRatio.toFixed(3)),
      maxStraightRun: maxRun,
    },
    precision: { complete, minFacetN },
  };
}

module.exports = { DEFAULTS, nextQuestion, computeResult, buildPlan, halfWidth, levelOf, hashSeed, mulberry32 };
