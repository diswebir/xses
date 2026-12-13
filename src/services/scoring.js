/**
 * XSES - Scoring service for NEO PI-R
 *
 * Computes:
 *  - Raw facet scores (mean of 1-5 Likert scale; reverse-coded items handled)
 *  - Raw domain scores (mean of facets)
 *  - T-scores (normative; fallback norms = mean 3.0, SD 0.8 until local norms are loaded)
 *  - Percentiles and bands (low / average / high)
 *  - Validity flags: lie scale, infrequency, consistency, test violations
 */

const DOMAINS = [
  { key: 'N', title: 'نیرویسم (Neuroticism)' },
  { key: 'E', title: 'برون‌گرایی (Extraversion)' },
  { key: 'O', title: 'بازگشنستی به تجربه (Openness)' },
  { key: 'A', title: 'اتفاق‌پذیری (Agreeableness)' },
  { key: 'C', title: 'باشدگی و دقت‌کاری (Conscientiousness)' }
];

function normTitle(key) {
  const map = {
    N: 'نیرویسم (Neuroticism)',
    E: 'برون‌گرایی (Extraversion)',
    O: 'بازگشنستی به تجربه (Openness)',
    A: 'اتفاق‌پذیری (Agreeableness)',
    C: 'باشدگی و دقت‌کاری (Conscientiousness)'
  };
  return map[key] || key;
}

function bandForScore(score) {
  if (score < 2.33) return { band: 'low', label: 'پایین', description: 'نمره پایین در این شاخه' };
  if (score <= 3.66) return { band: 'average', label: 'متوسط', description: 'نمره متوسط در این شاخه' };
  return { band: 'high', label: 'بالا', description: 'نمره بالا در این شاخه' };
}

/**
 * Approximate percentile from T-score (standard normal CDF approximation).
 */
function tToPercentile(t) {
  const x = (t - 50) / 10;
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const erfApprox = sign * Math.sqrt(1 - Math.exp(-ax * ax * (4 / Math.PI + ax * ax / 14) / (1 + 0.147 * ax)));
  const p = 0.5 * (1 + erfApprox);
  return Math.min(99, Math.max(1, Math.round(p * 100)));
}

/**
 * Main scoring entry point.
 * @param {Object} session - test session row
 * @param {Array} responses - {item_id, answer}
 * @param {Array} items - full item bank for the test (id, domain, facet, direction)
 * @param {Object} norms - optional { [facetOrDomain]: {mean, sd} }
 */
function scoreSession(session, responses, items, norms = {}) {
  const itemMap = {};
  for (const it of items) itemMap[it.id] = it;

  const facetData = {}; // facet -> {sum, n, domain, facet_title, answers[]}
  const domainData = {}; // domain -> {sum, n}

  for (const r of responses) {
    const it = itemMap[r.item_id];
    if (!it) continue;
    const scored = it.direction === 'reverse' ? 6 - r.answer : r.answer;
    if (!facetData[it.facet]) {
      facetData[it.facet] = { sum: 0, n: 0, domain: it.domain, facet_title: it.facet_title, answers: [] };
    }
    facetData[it.facet].sum += scored;
    facetData[it.facet].n += 1;
    facetData[it.facet].answers.push(scored);

    if (!domainData[it.domain]) domainData[it.domain] = { sum: 0, n: 0 };
    domainData[it.domain].sum += scored;
    domainData[it.domain].n += 1;
  }

  const rawFacetScores = {};
  const facetAnalysis = {};
  const bands = {};

  for (const [facet, d] of Object.entries(facetData)) {
    const rawMean = d.n ? d.sum / d.n : 0;
    const norm = norms[facet] || norms[d.domain] || { mean: 3.0, sd: 0.8 };
    const tScore = norm.sd ? 50 + 10 * (rawMean - norm.mean) / norm.sd : 50;
    const clampedT = Math.min(80, Math.max(20, Math.round(tScore)));
    const percentile = tToPercentile(clampedT);
    const band = bandForScore(rawMean);

    rawFacetScores[facet] = { mean: Math.round(rawMean * 100) / 100, raw_sum: d.sum, n_items: d.n };
    bands[facet] = band;
    facetAnalysis[facet] = {
      rawMean,
      tScore: clampedT,
      percentile,
      band,
      normMean: norm.mean,
      normSd: norm.sd,
      interpretation: buildFacetInterpretation(d.domain, facet, rawMean, band)
    };
  }

  const rawDomainScores = {};
  const tScores = {};
  const percentiles = {};
  const domainBands = {};

  for (const dom of ['N', 'E', 'O', 'A', 'C']) {
    const d = domainData[dom];
    if (!d || d.n === 0) continue;
    const rawMean = d.sum / d.n;
    const norm = norms[dom] || { mean: 3.0, sd: 0.8 };
    const tScore = norm.sd ? 50 + 10 * (rawMean - norm.mean) / norm.sd : 50;
    const clampedT = Math.min(80, Math.max(20, Math.round(tScore)));
    const percentile = tToPercentile(clampedT);
    const band = bandForScore(rawMean);

    rawDomainScores[dom] = { mean: Math.round(rawMean * 100) / 100, raw_sum: d.sum, n_items: d.n };
    tScores[dom] = clampedT;
    percentiles[dom] = percentile;
    domainBands[dom] = band;
  }

  return { rawFacetScores, rawDomainScores, tScores, percentiles, bands, facetAnalysis, domainBands };
}

function buildFacetInterpretation(domain, facet, rawMean, band) {
  const domainPrefix = normTitle(domain);
  return `${domainPrefix} - ${facet}: نمره خام ${rawMean.toFixed(2)} از ۵ (وضعیت: ${band.label})`;
}

function computeValidityFlags(responses, items, session) {
  const itemMap = {};
  for (const it of items) itemMap[it.id] = it;

  let lieSum = 0, lieN = 0;
  let infrequent = 0;
  let inconsistentPairs = 0;
  let consistencyChecked = 0;

  for (const r of responses) {
    const it = itemMap[r.item_id];
    if (!it) continue;
    if (it.validity_scale === 'lie') { lieSum += r.answer; lieN += 1; }
    if (it.validity_scale === 'infrequency' && r.answer >= 4) infrequent += 1;
    if (it.validity_scale === 'consistency' && it.consistency_pair) {
      consistencyChecked += 1;
      const pair = responses.find((rr) => {
        const pit = itemMap[rr.item_id];
        return pit && pit.item_code === it.consistency_pair;
      });
      if (pair && Math.abs(r.answer - pair.answer) >= 3) inconsistentPairs += 1;
    }
  }

  const flags = [];
  if (lieN > 0 && lieSum / lieN >= 4) flags.push({ type: 'lie', message: 'امتیاز سنجش صحت‌پذیری (lie) بالا است' });
  if (infrequent > 2) flags.push({ type: 'infrequency', message: 'پاسخ‌های نایمنحه (Infrequency) مشاهده شد' });
  if (consistencyChecked > 0 && inconsistentPairs / consistencyChecked > 0.3) {
    flags.push({ type: 'consistency', message: 'عدم سازگاری در پاسخ‌های تکراری مشاهده شد' });
  }
  if (session && session.violation_count >= (session.violation_limit || 5)) {
    flags.push({ type: 'violations', message: 'تعداد تذکرات امنیتی زیاد است' });
  }

  return { flags, lieAvg: lieN ? Math.round((lieSum / lieN) * 100) / 100 : null, infrequent, inconsistentPairs, consistencyChecked };
}

module.exports = { scoreSession, computeValidityFlags, bandForScore, tToPercentile, normTitle, DOMAINS };
