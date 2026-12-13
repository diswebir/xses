'use strict';
/** ساخت بانک در حافظه از فایل‌های seed (بدون نیاز به دیتابیس) — برای تست‌های واحد */
const DATA = require('../../server/data');

function bank() {
  const D = DATA.defs();
  const byCode = {};
  const normal = [], attention = [], sd = [];
  const domains = {};
  for (const r of D.items) {
    const it = {
      id: r.id || (byCode[r.code] ? Object.keys(byCode).length + 1 : Object.keys(byCode).length + 1),
      code: r.code, domain: r.domain || null, facet: r.facet || null, facet_name: r.facet_name || null,
      text: r.text, hint: r.hint || null, reverse: Number(r.reverse) | 0,
      a: Number(r.a) || 1, b: Number(r.b) || 0, kind: r.kind || 'normal',
      pair_id: r.pair_id || null, source: r.source, expect: r.expect != null ? r.expect : null,
    };
    byCode[it.code] = it;
    if (it.kind === 'attention') attention.push(it);
    else if (it.kind === 'validity_sd') sd.push(it);
    else if (it.domain) normal.push(it);
    if (it.domain) (domains[it.domain] = domains[it.domain] || []).push(it);
  }
  const cfg = D.test.config || {};
  return {
    test: D.test, byCode, normal, attention, sd, domains,
    scale: cfg.scale, norms: cfg.norms, facets: cfg.facets, engine: cfg.engine, defs: D,
  };
}

/** شبیه‌سازی یک جلسه: پاسخ‌دهنده با θ مشخص برای هر دامنه */
function simulate(b, thetas, n, seed = 1) {
  let rnd = seed * 9301;
  const rand = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
  const asked = [];
  for (const d of Object.keys(thetas)) {
    const pool = (b.domains[d] || []).slice(0, n);
    for (const it of pool) {
      const p = 1 / (1 + Math.exp(-it.a * (thetas[d] - it.b)));
      const u = rand();
      const eff = u > p ? Math.max(0, Math.round(4 - 2 * (u - p) * 5)) : 4;
      const k = it.reverse ? 4 - eff : eff;   // کلید معکوس: گزینهٔ خام = معکوسِ نمرهٔ کلیدشده
      asked.push({ code: it.code, d, f: it.facet, k, e: eff, rt: 1500 + Math.round(rand() * 2500), at: asked.length + 1, kind: 'normal' });
    }
  }
  return asked;
}

/**
 * پاسخ‌دهندهٔ «انسانی»: نمونه‌برداری از توزیع واقعی آیتم (itemProbs) با θ هر دامنه،
 * کلید معکوس رعایت می‌شود، جفت‌های هم‌مفهوم با هم می‌خوانند و دامنه‌ها درهم (round-robin)
 * می‌آیند تا الگوی تکرار یک گزینه مصنوعی نسازد.
 * opts: { attention:'correct'|'wrong'|'none', sd:'honest'|'ideal'|'none', runs:true }
 */
function humanAnswers(b, thetas, perDomain, seed = 1, opts = {}) {
  const P = require('../../server/services/psychometrics');
  let rnd = seed * 9301 + 7;
  const rand = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
  const buckets = {};
  for (const d of Object.keys(thetas)) buckets[d] = (b.domains[d] || []).slice(0, perDomain);
  const asked = [];
  let i = 0, lastK = null, run = 0;
  const push = (it, d) => {
    const probs = P.itemProbs(it.a, it.b, thetas[d]);
    const u = rand();
    let acc = 0, eff = 4;
    for (let c = 0; c < probs.length; c++) { acc += probs[c]; if (u <= acc) { eff = c; break; } }
    let k = it.reverse ? 4 - eff : eff;
    if (opts.runs !== false && k === lastK) {
      if (++run >= 4) { const step = rand() < 0.5 ? 1 : -1; k = Math.min(4, Math.max(0, k + step)); run = 0; }
    } else run = 0;
    lastK = k;
    asked.push({
      code: it.code, d, f: it.facet, k, e: it.reverse ? 4 - k : k, pair_id: it.pair_id,
      rt: 1500 + Math.round(rand() * 2600), at: ++i, kind: 'normal',
    });
  };
  let any = true;
  while (any) {
    any = false;
    for (const d of Object.keys(buckets)) {
      const it = buckets[d].shift();
      if (it) { push(it, d); any = true; }
    }
  }
  const attMode = opts.attention || 'correct';
  if (attMode !== 'none') {
    for (const a of b.attention) {
      const k = attMode === 'correct' ? a.expect : Math.max(0, (a.expect + 2) % 5);
      asked.push({ code: a.code, d: null, f: null, k, e: k, rt: 2200, at: ++i, kind: a.kind, expect: a.expect });
    }
  }
  const sdMode = opts.sd || 'none';
  if (sdMode !== 'none') {
    for (const a of b.sd) {
      const k = sdMode === 'ideal' ? (a.reverse ? 0 : 4) : 1;
      asked.push({ code: a.code, d: null, f: null, k, e: a.reverse ? 4 - k : k, rt: 2000, at: ++i, kind: a.kind });
    }
  }
  return asked;
}

module.exports = { bank, simulate, humanAnswers };
