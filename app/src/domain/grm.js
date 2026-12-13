'use strict';
/**
 * Graded Response Model (Samejima) — pure math, no dependencies.
 *
 * Category model for a 5-point item (categories 1..5):
 *   F_k(theta) = 1 / (1 + exp(-a * (theta - d_k)))     k = 1..4  (d1 < d2 < d3 < d4)
 *   P_k = F_{k-1} - F_k   with F_0 = 1, F_5 = 0
 *   I(theta) = sum_k (P'_k)^2 / P_k                    Fisher information
 *
 * The engine estimates theta with EAP over a fixed grid (numerically stable,
 * no Newton divergence, cheap: ~161 grid points).
 */

const K = 5; // categories
const DEFAULT_THRESH = [-1.35, -0.45, 0.45, 1.35];

function sigmoid(x) {
  if (x > 40) return 1;
  if (x < -40) return 0;
  return 1 / (1 + Math.exp(-x));
}

/** thresholds derived from difficulty b and discrimination a (spread shrinks with a) */
function thresholds(item) {
  if (Array.isArray(item.d) && item.d.length === 4) return item.d;
  const spread = 0.95 + 0.55 / Math.max(0.5, item.a || 1.2);
  const b = item.b || 0;
  return DEFAULT_THRESH.map((t) => b + t * spread);
}

/** returns array of 5 category probabilities */
function categoryProbs(theta, item) {
  const a = item.a || 1.2;
  const d = thresholds(item);
  const F = [1, sigmoid(a * (theta - d[0])), sigmoid(a * (theta - d[1])), sigmoid(a * (theta - d[2])), sigmoid(a * (theta - d[3])), 0];
  const out = [];
  let total = 0;
  for (let k = 0; k < K; k++) {
    let p = F[k] - F[k + 1];
    if (p < 1e-9) p = 1e-9;
    out.push(p);
    total += p;
  }
  for (let k = 0; k < K; k++) out[k] = out[k] / total;
  return out;
}

/** Fisher information of one item at theta */
function itemInfo(theta, item) {
  const a = item.a || 1.2;
  const d = thresholds(item);
  const F = [1, sigmoid(a * (theta - d[0])), sigmoid(a * (theta - d[1])), sigmoid(a * (theta - d[2])), sigmoid(a * (theta - d[3])), 0];
  const Fp = [0, a * F[1] * (1 - F[1]), a * F[2] * (1 - F[2]), a * F[3] * (1 - F[3]), a * F[4] * (1 - F[4]), 0];
  let info = 0;
  for (let k = 0; k < K; k++) {
    const p = Math.max(1e-9, F[k] - F[k + 1]);
    const dp = Fp[k] - Fp[k + 1];
    info += (dp * dp) / p;
  }
  return info;
}

/** expected score E(Y) in category units 1..5 */
function expectedScore(theta, item) {
  const p = categoryProbs(theta, item);
  let e = 0;
  for (let k = 0; k < K; k++) e += p[k] * (k + 1);
  return e;
}

function logLik(theta, item, cat) {
  const p = categoryProbs(theta, item);
  return Math.log(Math.max(1e-12, p[Math.max(0, Math.min(K - 1, cat))]));
}

/** Standardized-logistic-residual style person fit for a set of responses */
function personFit(responses, items, theta) {
  let z = 0, n = 0, s2 = 0;
  for (let i = 0; i < responses.length; i++) {
    const it = items[i];
    if (!it) continue;
    const cat = responses[i];
    const p = categoryProbs(theta, it);
    // cumulative probability of the chosen category boundary
    let cum = 0;
    for (let k = 0; k < cat; k++) cum += p[k];
    const expected = 0.5;
    const observed = cum + p[cat] / 2;
    const varP = Math.max(1e-6, observed * (1 - observed));
    z += (observed - expected) / Math.sqrt(varP);
    n++;
  }
  if (!n) return 0;
  return z / Math.sqrt(n);
}

/**
 * EAP posterior over a grid.
 * answers: [{item, cat}]  (cat = 0..4 already keying-adjusted toward high trait)
 * returns { theta, se, grid, posterior, mass, info }
 */
function estimate(grid, answers, priorSd, weightFn, priorMean) {
  const nodes = grid.nodes, step = grid.step, min = grid.min;
  const pm = Number(priorMean) || 0;
  const logLikTable = [];
  for (let i = 0; i < answers.length; i++) {
    const row = new Array(nodes.length);
    const it = answers[i].item;
    const w = weightFn ? weightFn(it) : 1;
    for (let g = 0; g < nodes.length; g++) {
      const p = categoryProbs(nodes[g], it);
      row[g] = w * Math.log(Math.max(1e-12, p[answers[i].cat]));
    }
    logLikTable.push(row);
  }
  const post = new Array(nodes.length);
  let sum = 0;
  for (let g = 0; g < nodes.length; g++) {
    let lp = -0.5 * Math.pow((nodes[g] - pm) / (priorSd || 1), 2);
    for (let i = 0; i < logLikTable.length; i++) lp += logLikTable[i][g];
    const v = Math.exp(lp);
    post[g] = v;
    sum += v;
  }
  if (sum <= 0) { for (let g = 0; g < nodes.length; g++) post[g] = 1; sum = nodes.length; }
  for (let g = 0; g < nodes.length; g++) post[g] /= sum;

  let mean = 0;
  for (let g = 0; g < nodes.length; g++) mean += post[g] * nodes[g];
  let varr = 0;
  for (let g = 0; g < nodes.length; g++) varr += post[g] * (nodes[g] - mean) * (nodes[g] - mean);
  let info = 0;
  for (let i = 0; i < answers.length; i++) info += itemInfo(mean, answers[i].item);

  return {
    theta: mean,
    variance: varr,
    se: Math.sqrt(Math.max(1e-8, varr)),
    // test information based SE (ignoring the prior) — the psychometric SE
    seTest: answers.length ? Math.sqrt(1 / Math.max(1e-6, info)) : 99,
    posterior: post,
    mean,
    grid
  };
}

function makeGrid(min, max, step) {
  const nodes = [];
  for (let v = min; v <= max + 1e-9; v += step) nodes.push(Math.round(v * 1000) / 1000);
  return { min, max, step, nodes };
}

/** probability mass of the posterior inside [lo,hi] (theta units, SD of the norm) */
function massBetween(est, lo, hi) {
  const { nodes, step } = est.grid;
  let m = 0;
  for (let g = 0; g < nodes.length; g++) {
    if (nodes[g] >= lo - step / 2 && nodes[g] <= hi + step / 2) m += est.posterior[g];
  }
  return Math.min(1, m);
}

module.exports = { K, sigmoid, thresholds, categoryProbs, itemInfo, expectedScore, logLik, personFit, estimate, makeGrid, massBetween, DEFAULT_THRESH };
