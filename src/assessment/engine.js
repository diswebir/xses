'use strict';
// Adaptive item-selection and scoring engine for IPIP-NEO-300 (Persian).
// Pure functions: state is the list of answers so far, so sessions can be resumed
// and the engine can be tested without a database.

const path = require('path');
const fs = require('fs');

const CONTENT = path.join(__dirname, '..', '..', 'content', 'neo');
let cache = null;

function loadContent() {
  if (!cache) {
    cache = {
      bank: JSON.parse(fs.readFileSync(path.join(CONTENT, 'item_bank.json'), 'utf8')),
      cfg: JSON.parse(fs.readFileSync(path.join(CONTENT, 'scoring.json'), 'utf8')),
      norms: JSON.parse(fs.readFileSync(path.join(CONTENT, 'norms.json'), 'utf8')),
      narratives: JSON.parse(fs.readFileSync(path.join(CONTENT, 'narratives.json'), 'utf8')),
    };
    const ids = new Set(cache.bank.items.map((i) => i.id));
    if (ids.size !== cache.bank.items.length) throw new Error('duplicate item ids');
  }
  return cache;
}

/** Score an item response, reverse-coding negatively keyed items. */
function scoreValue(raw, key) {
  return key === 1 ? raw : 6 - raw;
}

function mean(xs) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

function sd(xs) {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}

function bandOf(m, cfg = loadContent().cfg) {
  if (m === null) return null;
  if (m < cfg.bands.low_upper) return 'low';
  if (m > cfg.bands.high_lower) return 'high';
  return 'mid';
}

/**
 * Compute per-facet and per-domain statistics from answers.
 * answers: [{ item_id, response }]
 */
function summarize(answers, content = loadContent()) {
  const byId = new Map(content.bank.items.map((i) => [i.id, i]));
  const facetVals = {};
  const domainVals = {};
  for (const a of answers) {
    const item = byId.get(a.item_id);
    if (!item) continue;
    const v = scoreValue(a.response, item.key);
    (facetVals[item.facet] = facetVals[item.facet] || []).push(v);
    (domainVals[item.domain] = domainVals[item.domain] || []).push(v);
  }
  const make = (vals) => {
    const m = mean(vals);
    return { n: vals.length, mean: m === null ? null : round2(m), sd: round2(sd(vals)), band: bandOf(m, content.cfg) };
  };
  const facets = {};
  for (const code of Object.keys(content.bank.facets)) {
    facets[code] = { code, name: content.bank.facets[code], ...make(facetVals[code] || []) };
  }
  const domains = {};
  for (const code of Object.keys(content.bank.domains)) {
    domains[code] = { code, name: content.bank.domains[code], ...make(domainVals[code] || []) };
  }
  return { facets, domains };
}

function round2(x) {
  return Math.round(x * 100) / 100;
}

/**
 * Stop rule for one facet: the 95% confidence interval of its mean must lie entirely
 * inside one band (low / mid / high) or the facet has reached its item maximum.
 */
function facetResolved(stat, cfg = loadContent().cfg) {
  const a = cfg.adaptive;
  if (stat.n >= a.max_items_per_facet) return true;
  if (stat.n < a.min_items_per_facet) return false;
  const half = (a.z * stat.sd) / Math.sqrt(stat.n);
  const lo = stat.mean - half;
  const hi = stat.mean + half;
  const { low_upper: L, high_lower: H } = cfg.bands;
  return hi < L || lo > H || (lo >= L && hi <= H);
}

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Decide the next item.
 * answers: [{ item_id, response }] in order answered.
 * Returns an item object (with text_fa) or null when the test is complete.
 */
function nextItem(answers, { rng = Math.random, content = loadContent() } = {}) {
  const cfg = content.cfg;
  const { items } = content.bank;
  const answered = new Set(answers.map((a) => a.item_id));
  if (answers.length >= cfg.adaptive.max_total_items) return null;

  // Phase 1: initial coverage, N items per domain spread over different facets.
  const perDomain = {};
  for (const d of Object.keys(content.bank.domains)) perDomain[d] = 0;
  const facetCount = {};
  for (const code of Object.keys(content.bank.facets)) facetCount[code] = 0;
  for (const it of items) {
    if (answered.has(it.id)) {
      perDomain[it.domain]++;
      facetCount[it.facet]++;
    }
  }
  const initial = cfg.adaptive.initial_items_per_domain;
  const needDomains = Object.keys(perDomain).filter((d) => perDomain[d] < initial);
  if (needDomains.length) {
    const domain = needDomains.sort((x, y) => perDomain[x] - perDomain[y])[0];
    const facets = Object.keys(content.bank.facets).filter((f) => f.startsWith(domain));
    const facet = shuffle(facets, rng).sort((x, y) => facetCount[x] - facetCount[y])[0];
    return pickFromFacet(items, facet, answered, rng);
  }

  // Phase 2: adaptive. Measure facets that are not yet resolved, least-measured first.
  const stats = summarize(answers, content).facets;
  const open = Object.keys(content.bank.facets)
    .filter((f) => !facetResolved(stats[f], cfg))
    .filter((f) => items.some((it) => it.facet === f && !answered.has(it.id)));
  if (!open.length) return null;

  // Interleave domains: avoid asking the same domain three times in a row.
  const recent = answers.slice(-2).map((a) => items.find((it) => it.id === a.item_id)).filter(Boolean);
  const recentDomains = new Set(recent.map((it) => it.domain));
  const ranked = shuffle(open, rng).sort((x, y) => {
    const dx = facetCount[x] + (recentDomains.has(x[0]) ? 0.5 : 0);
    const dy = facetCount[y] + (recentDomains.has(y[0]) ? 0.5 : 0);
    return dx - dy;
  });
  return pickFromFacet(items, ranked[0], answered, rng);
}

function pickFromFacet(items, facet, answered, rng) {
  const pool = items.filter((it) => it.facet === facet && !answered.has(it.id));
  if (!pool.length) return null;
  return pool[Math.floor(rng() * pool.length)];
}

/** Validity indicators computed from answers and client events. */
function validity(answers, events = [], content = loadContent()) {
  const v = content.cfg.validity;
  const flags = [];
  const byId = new Map(content.bank.items.map((i) => [i.id, i]));
  const responses = answers.map((a) => a.response);

  // Straight-lining: same answer repeated many times in a row.
  let run = 1;
  let maxRun = responses.length ? 1 : 0;
  for (let i = 1; i < responses.length; i++) {
    run = responses[i] === responses[i - 1] ? run + 1 : 1;
    maxRun = Math.max(maxRun, run);
  }
  if (maxRun >= v.straight_line_run) flags.push({ code: 'straight_lining', severity: 'high', detail_fa: 'پاسخ‌های یکسان و پشت‌سرهم زیاد است.' });

  // Very fast responses.
  const fast = answers.filter((a) => a.rt_ms !== undefined && a.rt_ms < v.fast_response_ms).length;
  if (answers.length && fast / answers.length > v.fast_response_max_share) {
    flags.push({ code: 'too_fast', severity: 'medium', detail_fa: 'تعداد زیادی از سؤال‌ها خیلی سریع پاسخ داده شده‌اند.' });
  }

  // Focus loss events from the browser (tab switch, copy, paste, context menu).
  const focus = events.filter((e) => e.type === 'visibility_hidden' || e.type === 'window_blur').length;
  if (focus > v.focus_loss_max) {
    flags.push({ code: 'focus_loss', severity: 'medium', detail_fa: 'چند بار از صفحه‌ی آزمون خارج شده‌اید.' });
  }
  const clipboard = events.filter((e) => ['copy', 'paste', 'cut', 'contextmenu'].includes(e.type)).length;
  if (clipboard > 0) {
    flags.push({ code: 'browser_actions', severity: 'low', detail_fa: 'عملیات کپی/پیست یا منوی کلیک راست ثبت شده است.' });
  }

  // Acquiescence: agreeing with both positively and negatively keyed statements.
  const pos = [];
  const neg = [];
  for (const a of answers) {
    const it = byId.get(a.item_id);
    if (!it) continue;
    (it.key === 1 ? pos : neg).push(a.response);
  }
  if (pos.length >= 10 && neg.length >= 10 && mean(pos) >= v.acquiescence_mean && mean(neg) >= v.acquiescence_mean) {
    flags.push({ code: 'acquiescence', severity: 'high', detail_fa: 'پاسخ‌ها به گزاره‌های مثبت و منفی هر دو موافق بوده‌اند (احتمال تمایل به تأیید).' });
  }

  const level = flags.some((f) => f.severity === 'high') ? 'unreliable'
    : flags.length ? 'review' : 'valid';
  return { level, flags };
}

module.exports = {
  loadContent, scoreValue, summarize, bandOf, facetResolved, nextItem, validity, mean, sd,
};
