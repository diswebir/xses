'use strict';
/** ستون JSON ممکن است به‌صورت رشته یا آبجکت برگردد (بسته به نسخه‌ی درایور). */
function parseJsonCol(v, fallback = null) {
  if (v === null || v === undefined) return fallback;
  if (typeof v === 'string') {
    try { return JSON.parse(v); } catch (e) { return fallback; }
  }
  return v;
}
module.exports = { parseJsonCol };
