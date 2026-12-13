'use strict';
/**
 * server/services/adaptive.js — موتور انتخاب تطبیقی سوال.
 * اصول:
 *  ۱) برای هر دامنه پسین بیزی نگه می‌داریم؛ تا وقتی دقت (SE_T) به هدف نرسیده، سوال اضافه می‌گیریم.
 *  ۲) هرگز دو سوال پشت‌سرهم از یک دامنه؛ و یک خرده‌مقیاس تا ۳ سوال اخیر تکرار نمی‌شود.
 *  ۳) کنترل افشای آیتم (شمارنده usage) + توازن کلید معکوس + پوشش حداقلی همه خرده‌مقیاس‌ها.
 *  ۴) آیتم‌های مراقبت/روایی در موقعیت‌های پراکنده تزریق می‌شوند (بی‌آنکه کاربر بفهمد).
 */
const P = require('./psychometrics');

const DEFAULTS = {
  target_se_t: 3.0,
  min_items_per_domain: 12,
  max_items_per_domain: 50,
  facet_min: 2,
  facet_max: 5,
  recent_facet_gap: 3,
  exposure_cap: 12,
  attention_positions: [9, 34, 62],
  sd_insert_every: 12,
  jitter: 0.25,
};

function rng(seedFn) { return Math.random(); }

/** وضعیت اولیه جلسه */
function createState(domains, params = {}, mode = 'adaptive', fixedList = null) {
  const prm = { ...DEFAULTS, ...params };
  const st = {
    v: 1, mode, params: prm,
    pos: 0,                     // تعداد آیتم‌های پاسخ‌داده‌شده
    domains: {}, facets: {},
    asked: [],
    last: { domain: null, facet: null, rev: null, revRun: 0, domRun: 0 },
    special: { att: 0, sd: 0 },
    trace: [],
    started_at: null,
    fixed: fixedList || null,
    fixed_i: 0,
    done: false,
  };
  for (const d of domains) {
    st.domains[d] = { post: P.prior(0, 1), theta: 0, se_t: 10, asked: 0, done: false, reason: null, maxInfo: 0 };
    st.facets[d] = {};
  }
  return st;
}

function domainNeeds(st) {
  const out = [];
  const p = st.params;
  for (const d of Object.keys(st.domains)) {
    const s = st.domains[d];
    if (s.done) continue;
    const underMin = s.asked < p.min_items_per_domain;
    const imprecise = s.se_t > p.target_se_t;
    const capped = s.asked >= p.max_items_per_domain;
    if (capped) { s.done = true; s.reason = 'max_items'; continue; }
    if (underMin || imprecise) out.push({ d, s, underMin, imprecise });
    else { s.done = true; s.reason = 'precision'; }
  }
  return out;
}

/** انتخاب دامنه‌ی نوبت بعدی (با قانون عدم تکرار پشت‌سرهم) */
function pickDomain(st, needs) {
  let best = null;
  for (const n of needs) {
    const w = st.params;
    let score = 0;
    score += Math.max(0, (n.s.se_t - w.target_se_t)) * 1.0;      // دقت کمتر → اولویت بیشتر
    if (n.underMin) score += 2.5 + (w.min_items_per_domain - n.s.asked) * 0.05;
    if (n.d === st.last.domain) score -= 100;                     // ممنوع: دو سوال پیاپی از یک دامنه
    if (n.s.asked === 0) score += 4;                              // شروع پوشش همه دامنه‌ها
    score += (Math.random() - 0.5) * 0.4;
    if (!best || score > best.score) best = { d: n.d, score };
  }
  return best ? best.d : null;
}

/** سطوح آزادسازی قیود: ۰ سخت‌گیرانه، ۱ میانه، ۲ آخرین تلاش (برای اینکه «اگر قطعی نشد ادامه بده» واقعاً کار کند) */
const RELAX = [
  { facet_max: null, gap: null },
  { facet_max: 8, gap: 2 },
  { facet_max: 99, gap: 1 },
];

/** انتخاب آیتم داخل دامنه */
function pickItem(st, domain, bank, usage, level = 0) {
  const p = st.params;
  const facetMax = level === 0 ? p.facet_max : Math.max(p.facet_max, RELAX[level].facet_max);
  const gap = level === 0 ? p.recent_facet_gap : Math.min(p.recent_facet_gap, RELAX[level].gap);
  const state = st.domains[domain];
  const pool = bank.normal.filter((i) => i.domain === domain);
  const askedCodes = new Set(st.asked.filter((a) => a.kind === 'normal').map((a) => a.code));
  const recentFacets = st.asked.slice(-gap).map((a) => a.f);
  const recentRev = st.asked.slice(-2).map((a) => a.reverse);
  const pairWant = new Set();
  for (const a of st.asked.slice(-14)) { // شرکای جفت‌های اخیر که هنوز نیامده‌اند (فاصله‌دار)
    if (a.pair && !askedCodes.has(a.pair) && st.pos - a.at > 9) pairWant.add(a.pair);
  }
  const cands = [];
  for (const it of pool) {
    if (askedCodes.has(it.code)) continue;
    if (it.kind !== 'normal') continue;
    const u = usage && usage[it.id] != null ? usage[it.id] : (usage && usage[it.code] != null ? usage[it.code] : 0);
    if (u >= p.exposure_cap) continue;
    const fc = st.facets[domain][it.facet || '_'] || 0;
    if (fc >= facetMax) continue;
    if (it.facet && recentFacets.includes(it.facet)) continue;         // قانون «پشت سر هم نه»
    let score = P.expectedInfo(state.post, it.a, it.b);
    score *= 1 / (1 + 0.30 * u);                                       // جریمه افشا
    if (it.facet && fc < p.facet_min) score *= 1.9;                    // پوشش حداقل خرده‌مقیاس
    if (pairWant.has(it.code)) score *= 2.2;                           // فعال‌سازی جفت ناهمخوانی
    if (recentRev.length === 2 && recentRev[0] === it.reverse && recentRev[1] === it.reverse) score *= 0.35; // تکرار جهت کلید
    if (it.source === 'ipip_marker') score *= 1.25;                    // ارجحیت آیتم‌های نشان (استانداردتر)
    score *= 1 + (Math.random() - 0.5) * p.jitter;
    cands.push({ it, score, facet: it.facet, fc });
  }
  if (!cands.length) return null;
  cands.sort((a, b) => b.score - a.score);
  const top = cands.slice(0, Math.min(3, cands.length));               // انتخاب از ۳ برتر → تصادفی کنترل‌شده
  const chosen = top[Math.floor(Math.random() * top.length)];
  return {
    item: chosen.it, reason: { info: Number((chosen.score / (1 / (1 + 0.3 * (usage ? usage[chosen.it.code] || 0 : 0)))).toFixed(3)), facetCount: chosen.fc, exposure: usage ? (usage[chosen.it.code] || 0) : 0 },
  };
}

/** آیتم بعدی جلسه (بدون اثر جانبی روی شمارنده — شمارنده با recordAnswer زیاد می‌شود) */
function nextItem(st, bank) {
  if (st.done) return { done: true };
  const p = st.params;
  const pos = st.asked.length + 1; // موقعیت آیتمی که الان پرسیده می‌شود

  // فرم ثابت: ترتیب از پیش تعیین‌شده (با فاصله‌ی دامنه‌ای در زمان ساخت ترتیب)
  if (st.mode === 'fixed') {
    const list = st.fixed || [];
    while (st.fixed_i < list.length) {
      const code = list[st.fixed_i++];
      const it = bank.byCode[code];
      if (it) return { item: it, kind: it.kind, order_index: st.fixed_i };
    }
    st.done = true;
    return { done: true, reason: 'fixed_complete' };
  }

  // ۱) آیتم مراقبت (سنجش دقت) در موقعیت‌های از پیش تعیین‌شده
  if (p.attention_positions.includes(pos) && bank.attention.length > st.special.att) {
    const it = bank.attention[st.special.att++];
    return { item: it, kind: 'attention' };
  }
  // ۲) آیتم روایی (برداشت اجتماعی) به‌صورت پراکنده
  if (pos % p.sd_insert_every === 7 && bank.sd.length > st.special.sd) {
    const it = bank.sd[st.special.sd++];
    return { item: it, kind: 'validity_sd' };
  }
  // ۳) انتخاب تطبیقی
  const needs = domainNeeds(st);
  if (!needs.length) { st.done = true; return { done: true, reason: 'all_scales_precise' }; }
  const dom = pickDomain(st, needs);
  if (!dom) { st.done = true; return { done: true, reason: 'no_domain' }; }
  // آزادسازی تدریجی قیود توازن محتوا: اگر با قیود سخت کاندیدی نبود، از بانکِ آن مقیاس بیشتر بردار
  let pick = pickItem(st, dom, bank, st.usage || {}, 0);
  if (!pick) pick = pickItem(st, dom, bank, st.usage || {}, 1);
  if (!pick) pick = pickItem(st, dom, bank, st.usage || {}, 2);
  if (!pick) { // بانک آن دامنه واقعاً تمام شده → علامت بزن و سراغ دامنه بعدی
    st.domains[dom].done = true;
    st.domains[dom].reason = 'pool_exhausted';
    const n2 = domainNeeds(st);
    if (!n2.length) { st.done = true; return { done: true, reason: 'pool_exhausted_all' }; }
    return nextItem(st, bank);
  }
  st.pendingDomain = dom;
  return { item: pick.item, kind: 'normal', reason: pick.reason, order_index: pos };
}

/** ثبت پاسخ و به‌روزرسانی وضعیت */
function recordAnswer(st, bank, ans) {
  const it = bank.byCode[ans.code];
  if (!it) { const e = new Error('آیتم نامعتبر است'); e.http = 422; throw e; }
  const v = Number(ans.value);
  if (!Number.isInteger(v) || v < 0 || v > 4) { const e = new Error('گزینه نامعتبر'); e.http = 422; throw e; }
  const eff = it.reverse ? 4 - v : v;
  const rec = { code: it.code, d: it.domain, f: it.facet || '_', k: v, e: eff, rt: Math.max(0, Number(ans.rt) || 0), at: st.asked.length + 1, kind: ans.kind || it.kind, pair: it.pair_id || null };
  if (it.kind === 'attention') rec.expect = ans.expect != null ? ans.expect : it.expect;
  st.asked.push(rec);
  st.pos = st.asked.length;
  st.last.domain = it.domain;
  st.last.facet = it.facet;
  if (it.reverse === st.last.rev) st.last.revRun++; else { st.last.rev = it.reverse; st.last.revRun = 1; }
  if (rec.d) {
    const key = it.facet || '_';
    st.facets[rec.d][key] = (st.facets[rec.d][key] || 0) + 1;
  }

  // به‌روزرسانی پسین دامنه (فقط آیتم‌های معمولی)
  if (it.kind === 'normal' && it.domain && st.domains[it.domain]) {
    const s = st.domains[it.domain];
    s.post = P.update(s.post, it.a, it.b, eff);
    const stat = P.stats(s.post);
    s.theta = Number(stat.mean.toFixed(3));
    s.se_t = Number(P.seT(stat.sd).toFixed(2));
    s.asked++;
    st.trace.push({ i: st.asked.length, c: it.code, d: it.domain, se: s.se_t, n: s.asked });
    if (st.trace.length > 240) st.trace.shift();
  }
  return rec;
}

/** وضعیت کلی: پایان؟ */
function status(st) {
  if (st.mode === 'fixed') return { done: st.done || st.fixed_i >= (st.fixed || []).length, remaining: Math.max(0, (st.fixed || []).length - st.fixed_i) };
  const needs = domainNeeds(st);
  const remainingEstimate = needs.reduce((a, n) => a + Math.max(0, Math.min(st.params.max_items_per_domain, Math.ceil(n.s.asked + (n.s.se_t - st.params.target_se_t) * 4)) - n.s.asked), 0);
  return { done: needs.length === 0, pending: needs.map((n) => ({ d: n.d, se: n.s.se_t, asked: n.s.asked })), remaining: remainingEstimate };
}

/**
 * استخر فرم ثابت: اول آیتم‌های نشان (source خواسته‌شده) و در صورت کمبود،
 * تکمیل از بقیه بانکِ همان دامنه — تا «فرم ۷۰ سوالی» واقعاً ۷۰ سوال داشته باشد.
 */
function fixedPool(byDomain, perDomain, source) {
  const out = {};
  for (const d of Object.keys(byDomain)) {
    const all = byDomain[d] || [];
    const pri = source && source !== 'all' ? all.filter((i) => i.source === source) : all.slice();
    const rest = all.filter((i) => pri.indexOf(i) < 0);
    if (!perDomain) { out[d] = shuffle(pri.concat(rest)); continue; }
    const take = shuffle(pri).slice(0, perDomain);
    if (take.length < perDomain) take.push.apply(take, shuffle(rest).slice(0, perDomain - take.length));
    out[d] = take;
  }
  return out;
}

/** تولید ترتیب فرم ثابت (تصادفی با فاصله‌ی دامنه‌ای) */
function buildFixedOrder(items, perDomain) {
  const buckets = {};
  for (const d of Object.keys(items)) buckets[d] = items[d].slice();
  for (const d of Object.keys(buckets)) {
    buckets[d] = shuffle(buckets[d]).slice(0, perDomain || buckets[d].length);
  }
  const out = [];
  const active = Object.keys(buckets).filter((d) => buckets[d].length);
  let last = null;
  let left = active.reduce((a, d) => a + buckets[d].length, 0);
  while (left > 0) {
    // قاعده «هیچ دو سوال پیاپی از یک دامنه»: هر دامنه‌ای که باقی‌مانده دارد مجاز است،
    // مگر دامنه‌ی قبلی — مگر اینکه چاره‌ای نباشد. انتخاب بر پایه بیشترین باقی‌مانده
    // (الگوریتم کلاسیک بدون مجاورت) و کمی تصادف بین گزینه‌های نزدیک.
    const nonEmpty = active.filter((d) => buckets[d].length);
    if (!nonEmpty.length) break;
    const cands = nonEmpty.filter((d) => d !== last);
    const pool = cands.length ? cands : nonEmpty;
    // انتخاب سخت‌گیرانه‌ی «بیشترین باقی‌مانده» (بدون در نظر گرفتن دامنه قبلی) → تضمین نبود مجاورت
    const mx = Math.max.apply(null, pool.map((d) => buckets[d].length));
    const top = pool.filter((d) => buckets[d].length === mx);
    const d = top[Math.floor(Math.random() * top.length)];
    out.push(buckets[d].shift().code);
    last = d;
    left--;
  }
  return out;
}
function shuffle(a) { const x = a.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[x[i], x[j]] = [x[j], x[i]]; } return x; }

module.exports = { createState, nextItem, recordAnswer, status, domainNeeds, pickDomain, pickItem, buildFixedOrder, fixedPool, shuffle, DEFAULTS };
