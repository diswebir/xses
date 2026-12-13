'use strict';
/**
 * Scoring: turns the response log into the score table.
 *
 * Two estimators are produced for every parameter and both are printed:
 *   IRT/EAP  — the primary score for adaptive sessions. Handles the fact that
 *              different respondents answer different subsets, and carries an
 *              explicit standard error.
 *   Classical— raw sum → norm mean/SD → T. Primary for fixed_full sessions and
 *              used as a cross-check. A divergence > 8 T-points is flagged.
 *
 * Facet scores are hierarchical: each facet is estimated with a prior centred
 * on its domain's theta (sd 0.65), which is what makes a 4-item facet estimate
 * usable instead of noisy.
 *
 * All T-scores share one metric with the engine's band thresholds
 * (T = 50 + 10 * theta), so "stop rule" and "printed band" can never disagree.
 */

const META = require('./neo-meta');
const grm = require('./grm');
const validityMod = require('./validity');

const FACET_PRIOR_SD = 0.65;

function scoreSession(data, opt) {
  const o = opt || {};
  const rows = (data.items || []).filter((r) => r && r.value !== null && r.value !== undefined);
  const ctx = normContext(data.respondent || o.respondent || {}, o);
  const grid = o.grid || grm.makeGrid(-4, 4, 0.05);

  const trait = rows.filter((r) => r.kind === 'trait');
  const byDomain = {}, byFacet = {};
  trait.forEach((r) => {
    (byDomain[r.domain] = byDomain[r.domain] || []).push(r);
    (byFacet[r.facet] = byFacet[r.facet] || []).push(r);
  });

  const domains = [];
  META.DOMAINS.forEach((d) => {
    const rs = byDomain[d.code] || [];
    const raw = rs.reduce((a, r) => a + (r.scored || 0), 0);
    const rawMax = rs.length * 4;
    const engine = (data.perDomain || {})[d.code] || {};
    const answers = rs.map((r) => ({ item: r.item, cat: r.scored }));
    const est = answers.length
      ? grm.estimate(grid, answers, o.domainPriorSd || 3.0, (it) => (it && it.loading) || 1)
      : { theta: null, se: null };
    const theta = est.theta === null ? (engine.theta || 0) : est.theta;
    const se = est.se === null ? (engine.se || 1) : est.se;
    // Classical norming needs a fixed-length scale: project the mean item score onto
    // the canonical 48-item domain length (equivalent to mean-imputing unasked items).
    const rawProjected = rs.length ? Math.round((raw / rs.length) * 48 * 10) / 10 : 0;
    const classic = META.score(rawProjected, d.code, ctx);
    const T = Math.round((50 + 10 * theta) * 10) / 10;
    const facets = [];
    d.facets.forEach((f) => {
      const fr = byFacet[f.code] || [];
      const fRaw = fr.reduce((a, r) => a + (r.scored || 0), 0);
      const fAns = fr.map((r) => ({ item: r.item, cat: r.scored }));
      // hierarchical: prior centred on the domain theta
      const fEst = fAns.length
        ? grm.estimate(grid, fAns, FACET_PRIOR_SD, () => 1, theta)
        : { theta: theta, se: FACET_PRIOR_SD };
      const fTheta = fEst.theta;
      const fProj = fr.length ? Math.round((fRaw / fr.length) * 8 * 10) / 10 : 0;
      const fClassic = META.score(fProj, f.code, ctx);
      const fT = Math.round((50 + 10 * fTheta) * 10) / 10;
      facets.push({
        code: f.code, name: f.name, plain: f.plain, domain: d.code,
        n: fr.length, raw: fRaw, raw_max: fr.length * 4, raw_projected: fProj, norm_max: 32,
        theta: round(fTheta, 3), se: round(fEst.se, 3),
        T: fT, T_classical: fClassic ? fClassic.T : null,
        percentile: pct(fTheta),
        band: META.bandOf(fT), band_label: META.bandByCode(META.bandOf(fT)).label,
        colour: META.bandByCode(META.bandOf(fT)).color,
        usable: fr.length >= 3,
        divergence: fClassic ? Math.abs(round(fT - fClassic.T, 1)) : 0
      });
    });
    domains.push({
      code: d.code, name: d.name, plain: d.plain, colour: d.color, level: 'domain',
      n: rs.length, raw, raw_max: rawMax, raw_projected: rawProjected,
      theta: round(theta, 3), se: round(se, 3),
      T, T_classical: classic ? classic.T : null,
      percentile: pct(theta),
      band: META.bandOf(T), band_label: META.bandByCode(META.bandOf(T)).label,
      colour_band: META.bandByCode(META.bandOf(T)).color,
      confidence: engine.confidence || (se <= 0.25 ? 'high' : se <= 0.32 ? 'medium' : 'reduced'),
      boundary: !!engine.boundary,
      stop_reason: engine.stopReason || (o.mode === 'fixed_full' ? 'bank_exhausted' : 'unknown'),
      band_posterior: engine.band_posterior || null,
      divergence: classic ? Math.abs(round(T - classic.T, 1)) : 0,
      facets,
      reliability: round(Math.sqrt(Math.max(0, 1 - se * se)), 3)
    });
  });

  const facetList = [];
  domains.forEach((d) => d.facets.forEach((f) => facetList.push(f)));

  const mirrorPairs = o.mirrorPairs || [];
  const validity = validityMod.compute(rows.concat((data.validity_rows || [])), {
    mirrorPairs,
    grm,
    perDomain: domains.reduce((a, d) => { a[d.code] = { theta: d.theta, n: d.n }; return a; }, {}),
    facetTs: facetList.map((f) => ({ code: f.code, T: f.T })),
    minMsPerItem: o.minMsPerItem || 900
  });

  const domainTs = domains.map((d) => d.T);
  return {
    domains,
    facets: facetList,
    validity,
    meta: {
      mode: o.mode || 'adaptive',
      norm_key: ctx.norm_key,
      age_band: ctx.ageBand.key,
      gender: ctx.gender,
      items_asked: rows.length,
      trait_items: trait.length,
      validity_items: rows.length - trait.length,
      mean_T: round(domainTs.reduce((a, b) => a + b, 0) / Math.max(1, domainTs.length), 1),
      highest_domain: domains.slice().sort((a, b) => b.T - a.T)[0],
      lowest_domain: domains.slice().sort((a, b) => a.T - b.T)[0],
      divergence_flag: domains.some((d) => d.divergence > 8)
    }
  };
}

function normContext(resp, o) {
  const age = Number(resp.age || o.age || (resp.age_set ? resp.age_set : 30)) || 30;
  const gender = ['male', 'female'].includes(resp.gender) ? resp.gender : 'female';
  return {
    ageBand: META.ageBand(age),
    gender,
    norm_key: o.norm_key || 'iran-adult-pilot-1.0',
    sdAdjust: 0
  };
}

function pct(theta) { return Math.round(META.normalCdfApprox(theta) * 1000) / 10; }
function round(v, d) { const p = Math.pow(10, d || 0); return Math.round((Number(v) || 0) * p) / p; }

/** compact rows for persistence */
function toScoreRows(scored) {
  const out = [];
  scored.domains.forEach((d) => {
    out.push({
      param: d.code, level: 'domain', raw: d.raw, raw_max: d.raw_max, n_items: d.n,
      theta: d.theta, se: d.se, T: d.T, T_classical: d.T_classical, percentile: d.percentile,
      band: d.band, confidence: d.confidence, stop_reason: d.stop_reason, reliability: d.reliability,
      boundary: d.boundary ? 1 : 0
    });
    d.facets.forEach((f) => {
      out.push({
        param: f.code, level: 'facet', raw: f.raw, raw_projected: f.raw_projected, n_items: f.n, theta: f.theta, se: f.se,
        T: f.T, T_classical: f.T_classical, percentile: f.percentile, band: f.band,
        usable: f.usable ? 1 : 0, divergence: f.divergence
      });
    });
  });
  return out;
}

module.exports = { scoreSession, toScoreRows, normContext, FACET_PRIOR_SD };
