'use strict';
/**
 * server/services/scoring.js — نمره‌گذاری نهایی جلسه: دامنه، خرده‌مقیاس، T، SE، بازه، رتبه.
 * نمره‌ها از سه منبع گزارش می‌شوند: نمره خام، برآورد IRT (θ→T) و بازه اطمینان.
 */
const P = require('./psychometrics');

function rawSum(recs) { return recs.reduce((a, r) => a + r.e, 0); }

function estimate(recs, priorMu = 0, priorSd = 1.0) {
  let post = P.prior(priorMu, priorSd);
  for (const r of recs) post = P.update(post, r.a, r.b, r.e);
  const s = P.stats(post);
  return { theta: s.mean, sd: s.sd, post };
}

/**
 * @param bank  {byCode}
 * @param asked [{code,e,d,f,kind}]
 * @param cfg   {norms, domains, engine}
 */
function score(bank, asked, cfg) {
  const norms = cfg.norms || {};
  const bands = norms.bands || [{ code: 'VL', t_min: 0, t_max: 29.9 }, { code: 'L', t_min: 30, t_max: 39.9 }, { code: 'AV', t_min: 40, t_max: 59.9 }, { code: 'H', t_min: 60, t_max: 69.9 }, { code: 'VH', t_min: 70, t_max: 100 }];
  const normals = asked.filter((r) => r.kind === 'normal');
  const out = { domains: {}, facets: {}, meta: { scored_items: normals.length, bands: 'T-score (M=50, SD=10)' } };
  const domains = Object.keys(norms.domains || { N: 1, E: 1, O: 1, A: 1, C: 1 });
  for (const d of domains) {
    const recs = normals.filter((r) => r.d === d).map((r) => ({ ...r, ...(bank.byCode[r.code] ? { a: bank.byCode[r.code].a, b: bank.byCode[r.code].b } : {}) })).filter((r) => r.a != null);
    if (!recs.length) continue;
    const e = estimate(recs);
    const T = P.toT(e.theta);
    const seT = P.seT(e.sd);
    const facetMap = {};
    const facets = {};
    for (const r of recs) { const k = r.f || '_'; (facetMap[k] = facetMap[k] || []).push(r); }
    for (const k of Object.keys(facetMap)) {
      const fe = estimate(facetMap[k]);
      const adj = k === '_' ? fe.theta : P.shrink(fe.theta, fe.sd, e.theta, 0.70);
      const fT = P.toT(adj);
      const fSe = Math.max(P.seT(fe.sd), P.seT(fe.sd) * 0.6);
      facets[k] = {
        name: (bank.byCode[facetMap[k][0].code] && bank.byCode[facetMap[k][0].code].facet_name) || k,
        raw: rawSum(facetMap[k]), n: facetMap[k].length,
        theta: round(adj, 3), T: round(fT, 1), se_t: round(fSe, 2),
        ci: [round(Math.max(1, fT - 1.96 * fSe), 1), round(Math.min(99, fT + 1.96 * fSe), 1)],
        band: P.bandOf(fT, bands), pct: P.percentileFromTheta(adj),
        low_precision: fSe > 4.5,
      };
    }
    out.domains[d] = {
      label: (norms.domains[d] && norms.domains[d].label) || d,
      raw: rawSum(recs), max_raw: recs.length * 4, n: recs.length,
      theta: round(e.theta, 3), T: round(T, 1), se_t: round(seT, 2),
      ci: [round(Math.max(1, T - 1.96 * seT), 1), round(Math.min(99, T + 1.96 * seT), 1)],
      pct: P.percentileFromTheta(e.theta),
      band: P.bandOf(T, bands),
      band_label: (bands.find((b) => b.code === P.bandOf(T, bands)) || {}).label,
      facets,
    };
    for (const k of Object.keys(facets)) out.facets[d + '.' + k] = facets[k];
  }
  // الگوهای کلی
  const sorted = Object.keys(out.domains).sort((a, b) => out.domains[b].T - out.domains[a].T);
  out.meta.dominant = sorted[0];
  out.meta.least = sorted[sorted.length - 1];
  out.meta.spike = sorted.filter((d) => out.domains[d].T >= 60 || out.domains[d].T <= 40);
  return out;
}
function round(v, n) { const m = Math.pow(10, n); return Math.round(v * m) / m; }

module.exports = { score, estimate, rawSum, round };
