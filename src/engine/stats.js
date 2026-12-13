'use strict';

/**
 * آمار تی‌اسکور برای یک domain/facet.
 * values: پاسخ‌های 1..5 پس از معکوس‌سازی؛ norm: میانگین و انحراف استاندارد جمعیت مرجع.
 */
function tStats(values, normMean, normSd, z = 1.96) {
  const n = values.length;
  if (n === 0) {
    return { n: 0, mean: null, sd: null, se: null, t: null, tSe: null, ciLow: null, ciHigh: null, level: 'uncertain' };
  }
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(values.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1)) : 0;
  const se = n > 1 ? sd / Math.sqrt(n) : null;
  const t = 50 + (10 * (mean - normMean)) / normSd;
  const tSe = se === null ? null : (10 * se) / normSd;
  const ciLow = tSe === null ? null : t - z * tSe;
  const ciHigh = tSe === null ? null : t + z * tSe;
  return { n, mean, sd, se, t, tSe, ciLow, ciHigh, level: levelOf(t) };
}

function levelOf(t) {
  if (t === null || t === undefined) return 'uncertain';
  if (t < 45) return 'low';
  if (t > 55) return 'high';
  return 'mid';
}

module.exports = { tStats, levelOf };
