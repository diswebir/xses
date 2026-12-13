'use strict';
/** سقف درخواست ساده (in-memory) — مناسب هاست اشتراکی بدون Redis */
const buckets = new Map();
let lastSweep = Date.now();

function rate(limit, windowMs, keyFn) {
  return function (req, res, next) {
    const now = Date.now();
    if (now - lastSweep > 60000) {
      for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
      lastSweep = now;
    }
    const key = (keyFn ? keyFn(req) : (req.ip || 'x')) + '|' + req.path;
    let b = buckets.get(key);
    if (!b || b.reset < now) { b = { n: 0, reset: now + windowMs }; buckets.set(key, b); }
    b.n++;
    if (b.n > limit) {
      res.setHeader('Retry-After', String(Math.ceil((b.reset - now) / 1000)));
      const e = new Error('تعداد درخواست‌ها بیش از حد مجاز است. کمی بعد تلاش کنید.');
      e.code = 'E_RATE'; e.http = 429; throw e;
    }
    next();
  };
}
function reset() { buckets.clear(); }
module.exports = { rate, reset };
