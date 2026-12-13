'use strict';
/**
 * موتور تطبیقی آزمون NEO.
 * - منطق کاملاً خالص (بدون دیتابیس) تا قابل تست باشد.
 * - کل تصمیم‌ها در سرور گرفته می‌شود؛ مرورگر فقط آیتمی را می‌بیند که سرور فرستاده است.
 * - برای هر domain: ۲۰ سوال پیش‌فرض، سپس دسته‌های ۵تایی سوال اضافه تا قطعیت یا پایان بانک.
 * - سوالات facetهای مختلف به‌صورت درهم نمایش داده می‌شوند (round-robin با ترتیب تصادفی).
 */
const { buildBank, facets } = require('./bank');
const { seededRandom, shuffle } = require('./random');
const { tStats } = require('./stats');
const RULES = require('../../data/rules.json');
const NORMS = require('../../data/norms.json');

const DOMAIN_ORDER = ['N', 'E', 'O', 'A', 'C'];
const SCALE_MIN = 1;
const SCALE_MAX = 5;

function interleaveFacets(items, rnd) {
  // items: آیتم‌های یک domain
  const byFacet = {};
  for (const it of items) (byFacet[it.facet] = byFacet[it.facet] || []).push(it);
  const lists = Object.keys(byFacet).map((f) => shuffle(byFacet[f], rnd));
  const out = [];
  let remaining = true;
  let round = 0;
  while (remaining) {
    remaining = false;
    const order = shuffle(lists.map((_, i) => i), rnd);
    for (const i of order) {
      if (lists[i][round]) {
        out.push(lists[i][round]);
        remaining = true;
      }
    }
    round++;
  }
  return out;
}

/** ساخت طرح آزمون برای یک شرکت‌کننده (قابل بازتولید با seed). */
function createPlan({ seed, includeReview = false }) {
  const bank = buildBank({ includeReview });
  const rnd = seededRandom(`${seed}|${RULES.version}`);
  const domains = {};
  for (const d of DOMAIN_ORDER) {
    const dItems = bank.filter((it) => it.domain === d);
    const order = interleaveFacets(dItems, rnd).map((it) => it.id);
    domains[d] = {
      order,
      limit: Math.min(RULES.defaultItemsPerDomain, order.length),
      status: 'active',
      decided: false,
      reason: null,
    };
  }
  return {
    version: RULES.version,
    seed: String(seed),
    includeReview: !!includeReview,
    domains,
    answers: {}, // itemId -> { v, rt, seq }
    seq: 0,
    current: null, // { itemId, servedAt }
    startedAt: Date.now(),
  };
}

function itemMap(includeReview) {
  const m = new Map();
  for (const it of buildBank({ includeReview })) m.set(it.id, it);
  return m;
}

function domainAnswered(plan, d) {
  return plan.domains[d].order.filter((id) => plan.answers[id]);
}

/** آیا domain قطعی شده؟ بر اساس CI تی‌اسکور نسبت به باند ابهام و خطای استاندارد هدف. */
function evaluateDomain(plan, d) {
  const im = itemMap(plan.includeReview);
  const values = domainAnswered(plan, d).map((id) => {
    const raw = plan.answers[id].v;
    return im.get(id).key === 1 ? raw : SCALE_MAX + SCALE_MIN - raw;
  });
  const norm = NORMS.domains[d];
  const s = tStats(values, norm.mean, norm.sd, RULES.zCrit);
  let decided = false;
  let reason = 'pending';
  if (s.n >= RULES.minItemsBeforeDecision) {
    if (s.ciHigh < RULES.bandLow) { decided = true; reason = 'below-band'; }
    else if (s.ciLow > RULES.bandHigh) { decided = true; reason = 'above-band'; }
    else if (s.tSe <= RULES.targetStandardError) { decided = true; reason = 'precision'; }
  }
  return { decided, reason, stats: s };
}

/** پس از هر پاسخ، وضعیت domain را به‌روز می‌کند (افزودن سوال اضافه یا پایان). */
function advance(plan, d) {
  const dom = plan.domains[d];
  if (dom.status !== 'active') return;
  const n = domainAnswered(plan, d).length;
  if (n >= dom.order.length) {
    const ev = evaluateDomain(plan, d);
    dom.status = 'done';
    dom.decided = ev.decided;
    dom.reason = ev.decided ? ev.reason : 'bank-exhausted';
    return;
  }
  if (n >= dom.limit) {
    const ev = evaluateDomain(plan, d);
    if (ev.decided) {
      dom.status = 'done';
      dom.decided = true;
      dom.reason = ev.reason;
    } else {
      dom.limit = Math.min(dom.limit + RULES.extensionBatch, dom.order.length);
      dom.reason = 'extended';
    }
  }
}

/** انتخاب آیتم بعدی: domain فعال با کمترین پاسخ (و در تساوی، ترتیب ثابت). */
function nextItemId(plan) {
  let best = null;
  let bestCount = Infinity;
  for (const d of DOMAIN_ORDER) {
    const dom = plan.domains[d];
    if (dom.status !== 'active') continue;
    const unanswered = dom.order.find((id) => !plan.answers[id]);
    if (!unanswered) continue;
    const count = domainAnswered(plan, d).length;
    if (count < bestCount) { best = { d, id: unanswered }; bestCount = count; }
  }
  return best ? best.id : null;
}

/** پاسخ‌گیری: فقط برای آیتمی که سرور همین الان فرستاده قابل قبول است. */
function submitAnswer(plan, { itemId, value, now = Date.now() }) {
  if (!plan.current || plan.current.itemId !== itemId) {
    const err = new Error('ITEM_MISMATCH');
    err.code = 'ITEM_MISMATCH';
    throw err;
  }
  const v = Number(value);
  if (!Number.isInteger(v) || v < SCALE_MIN || v > SCALE_MAX) {
    const err = new Error('INVALID_VALUE');
    err.code = 'INVALID_VALUE';
    throw err;
  }
  const rt = Math.max(0, now - plan.current.servedAt);
  plan.seq += 1;
  plan.answers[itemId] = { v, rt, seq: plan.seq };
  const item = itemMap(plan.includeReview).get(itemId);
  plan.current = null;
  advance(plan, item.domain);
  return { rt, domain: item.domain };
}

/** آیتم بعدی را برای ارسال به مرورگر ثبت می‌کند. null یعنی آزمون تمام شده. */
function serveNext(plan, now = Date.now()) {
  const id = nextItemId(plan);
  if (!id) {
    plan.current = null;
    return null;
  }
  plan.current = { itemId: id, servedAt: now };
  return id;
}

function isComplete(plan) {
  return Object.values(plan.domains).every((d) => d.status === 'done');
}

/** نمای امن برای مرورگر: فقط متن آیتم و شناسه‌ی آن. */
function publicItem(plan) {
  if (!plan.current) return null;
  const it = itemMap(plan.includeReview).get(plan.current.itemId);
  const meta = facets[it.facet];
  return {
    id: it.id,
    text: it.text,
    progress: {
      answered: Object.keys(plan.answers).length,
      total: Object.values(plan.domains).reduce((s, d) => s + d.order.length, 0),
    },
  };
}

module.exports = {
  createPlan, serveNext, submitAnswer, isComplete, publicItem,
  evaluateDomain, advance, nextItemId, itemMap, DOMAIN_ORDER, SCALE_MIN, SCALE_MAX,
};
