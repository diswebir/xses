'use strict';
/**
 * server/data/index.js — منبع داده‌های پایه (seed) پلتفرم.
 * بانک آیتم از فایل‌های JSON خوانده و نرمال می‌شود؛ همین ساختار، قالب ایمپورت CSV/JSON پنل هم هست.
 */
const fs = require('fs');
const path = require('path');
const fa = (n) => String(n).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]);

const BANK_DIR = path.join(__dirname, 'bank');
const INTERP_DIR = path.join(__dirname, 'interpret');
const DOMAINS = ['N', 'E', 'O', 'A', 'C'];
const DOMAIN_LABEL = {
  N: 'روان‌رنجوری', E: 'برون‌گرایی', O: 'گشودگی به تجربه', A: 'توافق‌پذیری', C: 'وظیفه‌شناسی',
};

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }

/** [code, facet, reverse, a, b, text, hint, source, pair] → شیء آیتم */
function expandTuple(t, domain) {
  const [code, facet, reverse, a, b, text, hint, source, pair] = t;
  return {
    code, domain: facet ? domain : domain, facet: facet || null, text, hint: hint || null,
    reverse: reverse ? 1 : 0, a: Number(a) || 1.0, b: Number(b) || 0.0,
    source: source === 'ipip' ? 'ipip_marker' : (source === 'licensed' ? 'licensed' : 'supplemental'),
    kind: 'normal', pair_id: pair || null, status: 'active',
  };
}

/** بانک کامل: ۵ دامنه + استخر آیتم‌های مراقبت/روایی */
function buildItems() {
  const out = [];
  for (const d of DOMAINS) {
    const f = readJson(path.join(BANK_DIR, d + '.json'));
    for (const t of f.items) out.push(expandTuple(t, d));
  }
  const pool = readJson(path.join(BANK_DIR, 'POOL.json'));
  for (const a of pool.attention) out.push({ code: a.code, domain: null, facet: null, text: a.text, hint: 'سوال سنجش دقت', reverse: 0, a: 1.0, b: 0, source: 'platform', kind: 'attention', pair_id: null, status: 'active', expect: a.expect });
  for (const v of pool.validity_sd) out.push({ code: v.code, domain: null, facet: null, text: v.text, hint: null, reverse: v.d ? 0 : 1, a: 1.0, b: v.d ? 1.1 : -0.4, source: 'platform', kind: 'validity_sd', pair_id: null, status: 'active' });
  return out;
}

function facetNames() {
  const m = {};
  for (const d of DOMAINS) {
    const f = readJson(path.join(BANK_DIR, d + '.json'));
    for (const k of Object.keys(f.facets)) m[k] = { name: f.facets[k], domain: d };
  }
  return m;
}

function interpretation() {
  const out = { domains: {}, facets: readJson(path.join(INTERP_DIR, 'facets.json')), combos: readJson(path.join(INTERP_DIR, 'combos.json')) };
  for (const d of DOMAINS) out.domains[d] = readJson(path.join(INTERP_DIR, d + '.json'));
  return out;
}

function scale() { return readJson(path.join(BANK_DIR, 'POOL.json')).scale; }
function norms() { return readJson(path.join(__dirname, 'norms.json')); }

/** تعریف آزمون، فرم‌ها و بسته‌های پیش‌فرض */
function defs() {
  const items = buildItems();
  const perDomain = {};
  for (const d of DOMAINS) perDomain[d] = items.filter((i) => i.domain === d && i.kind === 'normal').length;
  const coreIpip = items.filter((i) => i.source === 'ipip_marker' && i.kind === 'normal').length;
  const fn = facetNames();
  return {
    items, perDomain, facetNames: fn,
    test: {
      code: 'NEO5-FA',
      title: 'پرسش‌نامه پنج عامل بزرگ شخصیت (اقتباس فارسی)',
      subtitle: 'مدل NEO با ۵ دامنه و ۳۰ خرده‌مقیاس — بانک ' + fa(items.filter((i) => i.kind === 'normal').length) + ' آیتمی؛ اجرا به‌صورت تطبیقی یا فرم استاندارد',
      kind: 'personality',
      lang: 'fa',
      scale_model: 'five_factor',
      item_count: items.length,
      license_note: 'اقتباس فارسی مبتنی بر مدل پنج‌عاملی و تعریف سازه‌های IPIP (مدل در دامنه عمومی). متن NEO-PI-R (PAR) در این بسته نیست.',
      config: {
        scale: scale(),
        domains: DOMAINS.map((d) => ({ code: d, label: DOMAIN_LABEL[d], bank: perDomain[d] })),
        facets: fn,
        engine: {
          target_se_t: 3.0, min_items_per_domain: 12, max_items_per_domain: 50,
          facet_min: 2, facet_max: 5, exposure_cap: 12, recent_domain_gap: 1, recent_facet_gap: 3,
          attention_positions: [9, 34, 62], sd_insert_every: 12,
        },
        norms: norms(),
        time: { per_item_seconds: 25, session_minutes: 40 },
      },
    },
    forms: [
      {
        code: 'adaptive', name: 'فرم تطبیقی هوشمند (پیشنهادی)', mode: 'adaptive', active: 1,
        params: { target_se_t: 3.0, min_items_per_domain: 12, max_items_per_domain: 50, expected_items: 95 },
        pool: { source: 'bank', domains: DOMAINS },
      },
      {
        code: 'adaptive-fast', name: 'فرم تطبیقی سریع (غربالگری)', mode: 'adaptive', active: 1,
        params: { target_se_t: 4.2, min_items_per_domain: 8, max_items_per_domain: 30, expected_items: 55 },
        pool: { source: 'bank', domains: DOMAINS },
      },
      {
        code: 'adaptive-precise', name: 'فرم تطبیقی دقیق (ارزیابی تخصصی)', mode: 'adaptive', active: 1,
        params: { target_se_t: 2.1, min_items_per_domain: 16, max_items_per_domain: 50, expected_items: 145 },
        pool: { source: 'bank', domains: DOMAINS },
      },
      {
        code: 'classic-70', name: 'فرم کلاسیک ۷۰ سوالی (آیتم‌های نشان IPIP)', mode: 'fixed', active: 1,
        params: { fixed_source: 'ipip_marker', per_domain: 14 },
        pool: { source: 'ipip_marker', domains: DOMAINS },
      },
    ],
    coreIpipCount: coreIpip,
    packages: [
      { code: 'STARTER', name: 'استارتر', price: 4900000, duration_days: 365, max_clients: 25, max_assessments: 40, max_staff: 1, features: { forms: ['adaptive-fast'], qr: true, reports: true, anti_cheat: 'standard' } },
      { code: 'PRO', name: 'حرفه‌ای', price: 12900000, duration_days: 365, max_clients: 150, max_assessments: 300, max_staff: 3, features: { forms: ['adaptive', 'adaptive-fast', 'classic-70'], qr: true, reports: true, anti_cheat: 'strict' } },
      { code: 'CLINIC', name: 'کلینیکی', price: 29900000, duration_days: 365, max_clients: 600, max_assessments: 1500, max_staff: 8, features: { forms: ['adaptive', 'adaptive-precise', 'adaptive-fast', 'classic-70'], qr: true, reports: true, anti_cheat: 'strict', export: true } },
    ],
  };
}

module.exports = { buildItems, defs, scale, norms, interpretation, facetNames, DOMAINS, DOMAIN_LABEL, expandTuple };
