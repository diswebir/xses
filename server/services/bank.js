'use strict';
/**
 * server/services/bank.js — بارگذاری بانک آیتم از دیتابیس (با کش ۳۰ ثانیه‌ای).
 * خروجی: { byCode, normal, attention, sd, domains, facets, scale, config }
 */
const db = require('../db');
const cache = new Map();
const TTL = 30000;

async function load(testId, force) {
  const key = String(testId);
  const hit = cache.get(key);
  if (!force && hit && Date.now() - hit.at < TTL) return hit.v;
  const test = await db.tests.findOne({ where: { id: Number(testId) } });
  if (!test) { const e = new Error('آزمون یافت نشد'); e.http = 404; throw e; }
  const rows = await db.items.find({ where: { test_id: Number(testId), status: 'active' } });
  const byCode = {};
  const normal = [], attention = [], sd = [];
  const domains = {};
  for (const r of rows) {
    const it = {
      id: r.id, code: r.code, domain: r.domain, facet: r.facet, facet_name: r.facet_name,
      text: r.text, hint: r.hint, reverse: Number(r.reverse) | 0,
      a: Number(r.a) || 1, b: Number(r.b) || 0, kind: r.kind || 'normal',
      pair_id: r.pair_id, source: r.source,
    };
    byCode[r.code] = it;
    if (it.kind === 'attention') attention.push(it);
    else if (it.kind === 'validity_sd') sd.push(it);
    else if (it.domain) normal.push(it);
    if (it.domain) (domains[it.domain] = domains[it.domain] || []).push(it);
  }
  for (const d of Object.keys(domains)) domains[d].sort((x, y) => (x.code < y.code ? -1 : 1));
  attention.sort((x, y) => (x.code < y.code ? -1 : 1));
  sd.sort((x, y) => (x.code < y.code ? -1 : 1));
  const cfg = test.config || {};
  const v = { test, byCode, normal, attention, sd, domains, scale: cfg.scale, norms: cfg.norms, facets: cfg.facets, engine: cfg.engine, time: cfg.time };
  cache.set(key, { v, at: Date.now() });
  return v;
}
function clear(id) { if (id) cache.delete(String(id)); else cache.clear(); }
/** تجزیه CSV ایمپورت بانک (با پشتیبانی از نقل‌قول دوتایی و BOM) */
function parseCsv(txt) {
  const lines = String(txt).replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const head = splitCsv(lines[0]).map((h) => h.trim());
  return lines.slice(1).map((l) => {
    const cells = splitCsv(l);
    const o = {};
    head.forEach((h, i) => { o[h] = (cells[i] || '').trim(); });
    return o;
  });
}
function splitCsv(line) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

module.exports = { load, clear, parseCsv, splitCsv };
