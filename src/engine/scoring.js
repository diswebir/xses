'use strict';
/**
 * نمره‌گذاری نهایی، شاخص‌های اعتبار و ساخت داده‌ی گزارش.
 */
const { facets, domains } = require('../../data/neo_items');
const { tStats, levelOf } = require('./stats');
const { itemMap, DOMAIN_ORDER, SCALE_MAX, SCALE_MIN } = require('./adaptive');
const RULES = require('../../data/rules.json');
const NORMS = require('../../data/norms.json');

function reversed(plan, im, id) {
  const raw = plan.answers[id].v;
  return im.get(id).key === 1 ? raw : SCALE_MAX + SCALE_MIN - raw;
}

/** شاخص‌های اعتبار: الگوی یکنواخت، ناسازگاری جفت‌های هم‌facet، سرعت، خروج از تب. */
function validity(plan, tabSwitches = 0) {
  const im = itemMap(plan.includeReview);
  const answered = Object.entries(plan.answers).sort((a, b) => a[1].seq - b[1].seq);
  const values = answered.map(([, a]) => a.v);
  const flags = [];

  // 1) بیشترین تکرار پشت‌سرهم (straight-lining)
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const v of values) {
    run = v === prev ? run + 1 : 1;
    prev = v;
    longest = Math.max(longest, run);
  }
  const mode = values.length ? Math.max(...Object.values(values.reduce((m, v) => ((m[v] = (m[v] || 0) + 1), m), {}))) : 0;
  const straightlineRatio = values.length ? mode / values.length : 0;

  // 2) ناسازگاری: جفت‌های (+) و (-) همان facet، پاسخ مکمل باید مجموعشان ۶ باشد
  const diffs = [];
  for (const f of Object.keys(facets)) {
    const ids = Object.keys(plan.answers).filter((id) => im.get(id) && im.get(id).facet === f);
    const pos = ids.filter((id) => im.get(id).key === 1).sort();
    const neg = ids.filter((id) => im.get(id).key === -1).sort();
    const pairs = Math.min(pos.length, neg.length);
    for (let i = 0; i < pairs; i++) {
      diffs.push(Math.abs(plan.answers[pos[i]].v - (SCALE_MAX + SCALE_MIN - plan.answers[neg[i]].v)));
    }
  }
  const inconsistency = diffs.length ? diffs.reduce((a, b) => a + b, 0) / diffs.length : 0;

  // 3) پاسخ‌های خیلی سریع
  const fastCount = answered.filter(([, a]) => a.rt < RULES.validity.fastMs).length;
  const fastRatio = answered.length ? fastCount / answered.length : 0;
  const rts = answered.map(([, a]) => a.rt).sort((a, b) => a - b);
  const medianRt = rts.length ? rts[Math.floor(rts.length / 2)] : 0;

  const V = RULES.validity;
  let status = 'valid';
  if (longest >= V.longestRunQuestionable) flags.push('long-run');
  if (straightlineRatio >= V.straightlineRatioInvalid || longest >= V.longestRunInvalid) {
    flags.push('straight-lining');
    status = 'invalid';
  }
  if (inconsistency >= V.inconsistencyInvalid) { flags.push('inconsistent'); status = 'invalid'; }
  else if (inconsistency >= V.inconsistencyQuestionable) flags.push('inconsistent');
  if (fastRatio >= V.fastRatioQuestionable) flags.push('too-fast');
  if (tabSwitches >= V.tabSwitchInvalid) { flags.push('tab-switching'); status = 'invalid'; }
  else if (tabSwitches >= V.tabSwitchQuestionable) flags.push('tab-switching');
  if (status === 'valid' && flags.length) status = 'questionable';

  return {
    status,
    flags,
    metrics: {
      longestRun: longest,
      straightlineRatio: round(straightlineRatio, 3),
      inconsistency: round(inconsistency, 2),
      fastRatio: round(fastRatio, 3),
      medianResponseMs: medianRt,
      tabSwitches,
    },
  };
}

function round(x, d) {
  const p = 10 ** d;
  return Math.round(x * p) / p;
}

/** گزارش کامل: domainها، facetها، اعتبار و وضعیت قطعیت. */
function buildReport(plan, { tabSwitches = 0 } = {}) {
  const im = itemMap(plan.includeReview);
  const domainsOut = {};
  for (const d of DOMAIN_ORDER) {
    const ids = plan.domains[d].order.filter((id) => plan.answers[id]);
    const values = ids.map((id) => reversed(plan, im, id));
    const s = tStats(values, NORMS.domains[d].mean, NORMS.domains[d].sd, RULES.zCrit);
    domainsOut[d] = {
      code: d,
      name_fa: domains[d].fa,
      name_en: domains[d].en,
      asked: ids.length,
      decided: !!plan.domains[d].decided,
      stopReason: plan.domains[d].reason,
      mean: round(s.mean ?? 0, 2),
      t: s.t === null ? null : round(s.t, 1),
      ciLow: s.ciLow === null ? null : round(s.ciLow, 1),
      ciHigh: s.ciHigh === null ? null : round(s.ciHigh, 1),
      level: plan.domains[d].decided ? s.level : 'uncertain',
    };
  }
  const facetsOut = {};
  for (const [code, facet] of Object.entries(facets)) {
    if (facet.review && !plan.includeReview) continue;
    const ids = Object.keys(plan.answers).filter((id) => im.get(id) && im.get(id).facet === code);
    const values = ids.map((id) => reversed(plan, im, id));
    const s = tStats(values, NORMS.facetDefault.mean, NORMS.facetDefault.sd, RULES.zCrit);
    facetsOut[code] = {
      code,
      domain: facet.domain,
      name_fa: facet.fa,
      name_en: facet.en,
      asked: ids.length,
      mean: round(s.mean ?? 0, 2),
      t: s.t === null ? null : round(s.t, 1),
      level: ids.length >= 3 ? s.level : 'uncertain',
      reliable: ids.length >= 3,
    };
  }
  const v = validity(plan, tabSwitches);
  const totalAsked = Object.keys(plan.answers).length;
  const undecided = DOMAIN_ORDER.filter((d) => !plan.domains[d].decided);
  return {
    engine: plan.version,
    norms: { version: NORMS.version, warning: NORMS.warning },
    totalAsked,
    domains: domainsOut,
    facets: facetsOut,
    validity: v,
    confidence: undecided.length ? 'partial' : 'complete',
    undecidedDomains: undecided,
    generatedAt: new Date().toISOString(),
  };
}

module.exports = { buildReport, validity, levelOf };
