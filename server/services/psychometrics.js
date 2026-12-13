'use strict';
/**
 * server/services/psychometrics.js
 * مدل پاسخ‌آیتم تدریجی (GRM ساده‌شده) + پسین بیزی + اطلاعات آیتم + تبدیل به نمره T.
 * همه چیز نوبه‌ای و بدون وابستگی خارجی است تا روی Node هاست اشتراکی هم اجرا شود.
 */
const STEP = 0.25, LO = -3, HI = 3;
const GRID = [];
for (let t = LO; t <= HI + 1e-9; t += STEP) GRID.push(Number(t.toFixed(2)));
const OFF = [-1.20, -0.40, 0.40, 1.20]; // فاصله‌ی آستانه‌های پاسخ نسبت به b

function expit(x) { return 1 / (1 + Math.exp(-clip(x, -35, 35))); }
/** کرپ معمولی: clip(v, min, max) */
function clip(v, lo, hi) { return v > hi ? hi : (v < lo ? lo : v); }
function normPdf(t, mu, sd) { return Math.exp(-((t - mu) * (t - mu)) / (2 * sd * sd)) / (sd * Math.sqrt(2 * Math.PI)); }

/** احتمالات ۵ گزینه‌ای برای یک آیتم در θ */
function itemProbs(a, b, theta) {
  const p = [];
  let prev = 1;
  const cum = [];
  for (let j = 0; j < 4; j++) cum.push(expit(a * (theta - (b + OFF[j]))));
  for (let k = 0; k < 5; k++) {
    const ge = k === 0 ? 1 : cum[k - 1];
    const next = k === 4 ? 0 : cum[k];
    p.push(Math.max(1e-9, ge - next));
  }
  return p;
}
/** مشتق عددی P(k|θ) */
function itemProbsDeriv(a, b, theta, h = 0.02) {
  const up = itemProbs(a, b, theta + h), dn = itemProbs(a, b, theta - h);
  return up.map((v, i) => (v - dn[i]) / (2 * h));
}
/** اطلاعات Fisher آیتم */
function itemInfo(a, b, theta) {
  const p = itemProbs(a, b, theta), d = itemProbsDeriv(a, b, theta);
  let s = 0;
  for (let k = 0; k < 5; k++) s += (d[k] * d[k]) / p[k];
  return s;
}

/** پیشین نرمال استاندارد روی شبکه */
function prior(mu = 0, sd = 1.0) {
  const w = GRID.map((t) => normPdf(t, mu, sd));
  return normalize(w);
}
function normalize(w) {
  const s = w.reduce((x, y) => x + y, 0) || 1;
  return w.map((x) => x / s);
}
/** به‌روزرسانی پسین با یک پاسخ (k = گزینه‌ی مؤثر ۰..۴) */
function update(post, a, b, k) {
  const out = GRID.map((t, i) => post[i] * itemProbs(a, b, t)[k]);
  return normalize(out);
}
function stats(post) {
  let m = 0;
  for (let i = 0; i < GRID.length; i++) m += GRID[i] * post[i];
  let v = 0;
  for (let i = 0; i < GRID.length; i++) v += post[i] * (GRID[i] - m) * (GRID[i] - m);
  const sd = Math.sqrt(Math.max(v, 1e-6));
  return { mean: m, sd, se: sd };
}
/** اطلاعات کل پسین ≈ 1/sd² */
function posteriorInfo(post) { const s = stats(post); return 1 / (s.sd * s.sd); }

/** انتظار اطلاعات یک آیتم روی توزیع پسین (انتخاب هوشمندتر از مقدار نقطه‌ای) */
function expectedInfo(post, a, b) {
  let s = 0;
  for (let i = 0; i < GRID.length; i++) s += post[i] * itemInfo(a, b, GRID[i]);
  return s;
}

// ---------- تبدیل به نمره‌های گزارش ----------
function toT(theta) { return clip(50 + 10 * theta, 1, 99); }
function seT(sd) { return 10 * sd; }
/** Φ (تقریب آبرامowitz–stegun) */
function cdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp(-z * z / 2);
  let p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}
function percentileFromTheta(theta) { return Math.round(clip(cdf(theta) * 100, 0.5, 99.5) * 10) / 10; }

function bandOf(t, bands) {
  for (const b of bands) if (t >= b.t_min && t <= b.t_max) return b.code;
  return 'AV';
}

/** وزن شrinkage تجربی برای خرده‌مقیاس به سمت دامنه (τ = پراکندگی واقعی فرضی تفاوت facet) */
function shrink(facetTheta, facetSd, domainTheta, tau = 0.70) {
  const v = facetSd * facetSd;
  const lam = (tau * tau) / (tau * tau + v);
  return domainTheta + lam * (facetTheta - domainTheta);
}

module.exports = {
  GRID, STEP, itemProbs, itemProbsDeriv, itemInfo, prior, normalize, update, stats,
  posteriorInfo, expectedInfo, toT, seT, cdf, percentileFromTheta, bandOf, shrink, expit, clip,
};
