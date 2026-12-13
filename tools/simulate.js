'use strict';
/**
 * Monte-Carlo validation of the adaptive engine.
 *   node tools/simulate.js [n] [mode]
 *
 * Simulates respondents whose true trait level is known, answers items by
 * sampling from the GRM, runs the engine and reports:
 *   items/session, MAE / RMSE of the theta estimate, calibration of the
 *   reported SE, band accuracy, stop-reason mix, facet coverage, scatter stats.
 */

const path = require('path');
const bank = require(path.join(__dirname, '..', 'app', 'src', 'domain', 'neo-bank'));
const meta = require(path.join(__dirname, '..', 'app', 'src', 'domain', 'neo-meta'));
const grm = require(path.join(__dirname, '..', 'app', 'src', 'domain', 'grm'));
const AD = require(path.join(__dirname, '..', 'app', 'src', 'domain', 'adaptive'));
const AdaptiveEngine = AD.AdaptiveEngine;
const cfg = require(path.join(__dirname, '..', 'app', 'src', 'core', 'config')).adaptive;

const DOMAINS = meta.DOMAINS.map((d) => d.code);
const FACETS = {};
meta.DOMAINS.forEach((d) => { FACETS[d.code] = d.facets.map((f) => f.code); });

function pool() {
  const traits = JSON.parse(JSON.stringify(bank.TRAIT));
  const validity = {};
  ['L', 'F', 'SD', 'ATT'].forEach((sc) => {
    validity[sc] = JSON.parse(JSON.stringify(bank.ITEMS.filter((i) => i.scale === sc)));
  });
  return { traits, validity, domains: DOMAINS, facetsByDomain: FACETS };
}

let gseed = 12345;
function rnd() {
  gseed = (gseed * 1103515245 + 12345) & 0x7fffffff;
  return gseed / 0x7fffffff;
}
function gauss() {
  let u = 0, v = 0;
  while (!u) u = rnd();
  while (!v) v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function sampleCat(theta, item) {
  const p = grm.categoryProbs(theta, item);
  let r = rnd(), acc = 0;
  for (let k = 0; k < p.length; k++) { acc += p[k]; if (r <= acc) return k; }
  return p.length - 1;
}

function runOne(trueTheta, mode, seed) {
  const eng = new AdaptiveEngine(pool(), cfg, { mode: mode, seed: 'sim-' + seed, minItemsPerParam: mode === 'fixed_full' ? 48 : cfg.minItemsPerParam, maxItemsPerParam: mode === 'fixed_full' ? 50 : cfg.maxItemsPerParam });
  // per-domain item difficulty anchoring so a "person" has a coherent profile
  const offset = {};
  DOMAINS.forEach((d) => { offset[d] = trueTheta[d]; });
  let guard = 0;
  let nxt = eng.next();
  while (nxt && guard++ < 700) {
    const it = nxt.item;
    let value;
    if (it.kind === 'attention') value = 2 + (rnd() < 0.06 ? 1 : 0);
    else if (it.kind === 'validity') value = rnd() < 0.55 ? 3 : 1;
    else value = AD.catToValue(sampleCat(offset[it.domain], it), it.keying);
    const r = eng.submit(value, { rt: 1200 + Math.round(rnd() * 2500) });
    nxt = r.next;
  }
  return eng;
}

function main() {
  const n = parseInt(process.argv[2] || '200', 10);
  const mode = process.argv[3] || 'adaptive';
  const rows = [];
  const stopReasons = {};
  let facetMiss = 0, maxFacetGapViol = 0, sameDomainAdj = 0, sameFacetAdj = 0, err = 0, err2 = 0, seDiff = 0, seSum = 0, traitSum = 0, valSum = 0;
  const blocking = {};
  for (let i = 0; i < n; i++) {
    const trueTheta = {};
    DOMAINS.forEach((d) => { trueTheta[d] = Math.max(-3, Math.min(3, gauss() * 1.1)); });
    const eng = runOne(trueTheta, mode, i);
    const res = eng.result();
    let total = res.answered;
    DOMAINS.forEach((d) => {
      const st = res.perDomain[d];
      if (!st.n) return;
      const e = st.theta - trueTheta[d];
      seSum += st.se;
      if (st.stopReason === 'max_items_reached' || st.stopReason === 'absolute_max') {
        const bs = eng.blockingReason(d);
        blocking[bs] = (blocking[bs] || 0) + 1;
      }
      err += Math.abs(e); err2 += e * e;
      seDiff += Math.abs(st.se - Math.sqrt(Math.max(0, (st.posterior || {}).variance || 0)));
      const tb = meta.bandOf(50 + 10 * trueTheta[d]);
      if (tb !== st.band) rows.push(1); else rows.push(0);
      const sr = st.stopReason || 'open';
      stopReasons[sr] = (stopReasons[sr] || 0) + 1;
      Object.keys(st.facets).forEach((f) => { if (st.facets[f] < cfg.facetMinObservations) facetMiss++; });
    });
    // scatter audit
    const codes = res.items.map((x) => x.code);
    const map = {};
    eng.order.forEach((c, idx) => { map[c] = idx; });
    bank.MIRRORS.forEach((pair) => {
      const a = map[pair[0]], b = map[pair[1]];
      if (a !== undefined && b !== undefined) {
        const g = Math.abs(a - b);
        if (g > 0 && g < 6) maxFacetGapViol++;
      }
    });
    for (let k = 1; k < res.items.length; k++) {
      const x = res.items[k], y = res.items[k - 1];
      if (x.domain === y.domain && x.kind === 'trait' && y.kind === 'trait') sameDomainAdj++;
      if (x.facet === y.facet && x.kind === 'trait') sameFacetAdj++;
    }
    rows.total = (rows.total || 0) + total;
    traitSum += res.items.filter((x) => x.kind === 'trait').length;
    valSum += res.items.filter((x) => x.kind !== 'trait').length;
  }
  const traitAsked = n ? (rows.length ? rows.filter((x) => x === 1).length / rows.length : 0) : 0;
  console.log('=== XSES adaptive simulation ===');
  console.log('mode:', mode, ' respondents:', n);
  console.log('avg items / session :', (rows.total / n).toFixed(1));
  console.log('MAE |theta_hat - theta| :', (err / Math.max(1, errCount(n))).toFixed(4));
  console.log('RMSE                 :', Math.sqrt(err2 / Math.max(1, errCount(n))).toFixed(4));
  console.log('band mismatch rate     :', (100 * traitAsked).toFixed(1) + '%   (=> match ' + (100 - 100 * traitAsked).toFixed(1) + '%)');
  console.log('mean reported SE       :', (seSum / Math.max(1, errCount(n))).toFixed(3), ' | mean |error|:', (err / Math.max(1, errCount(n))).toFixed(3), ' | calibration ratio:', (err / Math.max(0.001, seSum)).toFixed(2));
  console.log('blocking condition mix :', JSON.stringify(blocking));
  console.log('mean trait items       :', (traitSum / n).toFixed(1), ' mean validity items:', (valSum / n).toFixed(1));
  console.log('facet under-coverage  :', facetMiss, '(target 0)');
  console.log('adjacent same-domain  :', sameDomainAdj, ' adjacent same-facet:', sameFacetAdj);
  console.log('mirror gap violations :', maxFacetGapViol);
  console.log('stop reasons          :', JSON.stringify(stopReasons));
}
function errCount(n) { return n * DOMAINS.length; }

if (require.main === module) main();
module.exports = { pool, runOne, main };
