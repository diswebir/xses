'use strict';
const test = require('node:test');
const assert = require('node:assert');
const scoring = require('../server/services/scoring');
const { bank } = require('./helpers/bank');
const B = bank();
const DOMAINS = ['N', 'E', 'O', 'A', 'C'];

function answersFor(value, perDomain = 16) {
  const out = [];
  for (const d of DOMAINS) {
    for (const it of B.domains[d].slice(0, perDomain)) {
      const k = value;
      out.push({ code: it.code, d, f: it.facet, k, e: it.reverse ? 4 - k : k, rt: 1800, at: out.length + 1, kind: 'normal' });
    }
  }
  return out;
}

test('rawSum / round', () => {
  assert.strictEqual(scoring.rawSum([{ e: 3 }, { e: 1 }, { e: 2 }]), 6);
  assert.strictEqual(scoring.rawSum([]), 0);
  assert.strictEqual(scoring.round(1.2345, 2), 1.23);
  assert.strictEqual(scoring.round(2.005, 1), 2);
});

test('estimate: θ بالاتر با پاسخ‌های مثبت‌تر', () => {
  const lo = scoring.estimate([{ a: 1.2, b: 0, e: 0 }, { a: 1.2, b: 0, e: 1 }]);
  const hi = scoring.estimate([{ a: 1.2, b: 0, e: 4 }, { a: 1.2, b: 0, e: 3 }]);
  assert.ok(hi.theta > lo.theta, hi.theta + ' > ' + lo.theta);
  assert.ok(lo.theta < -0.2 && hi.theta > 0.2);
});

test('score: ساختار کامل خروجی (دامنه، خرده، T، SE، بازه، رتبه)', () => {
  const asked = answersFor(4, 14);
  const r = scoring.score(B, asked, { norms: B.norms, engine: B.engine });
  assert.ok(r.domains && Object.keys(r.domains).length === 5, 'پنج دامنه');
  for (const d of DOMAINS) {
    const x = r.domains[d];
    assert.ok(typeof x.T === 'number' && x.T >= 1 && x.T <= 99, 'T معتبر ' + d + ': ' + x.T);
    assert.ok(x.se_t > 0, 'SE مثبت');
    assert.ok(Array.isArray(x.ci) && x.ci.length === 2 && x.ci[0] <= x.T && x.ci[1] >= x.T, 'بازه اطمینان: ' + JSON.stringify(x.ci));
    assert.ok(x.band && ['VL', 'L', 'AV', 'H', 'VH'].indexOf(x.band) >= 0, 'بند: ' + x.band);
    assert.ok(x.raw !== undefined, 'نمره خام');
    assert.ok(typeof x.theta === 'number', 'θ ثبت شده');
    assert.ok(x.pct !== undefined, 'رتبه درصدی');
  }
  assert.ok(r.facets && Object.keys(r.facets).length >= 8, 'خرده‌مقیاس‌ها با ۱۴ سوال: ' + Object.keys(r.facets).length);
  assert.ok(Object.keys(r.facets).every((k) => /^[NEOAC]\./.test(k)), 'کلید خرده‌مقیاس دامنه‌دار است');
  const f0 = r.facets['N.N1'];
  assert.ok(f0 && f0.T !== undefined && f0.name !== undefined, 'فیلدهای خرده: ' + JSON.stringify(f0).slice(0, 140));
  assert.ok(f0.low_precision === true || f0.low_precision === false, 'پرچم دقت کم: ' + f0.low_precision);
  assert.ok(r.meta && r.meta.scored_items === 5 * 14, 'شمار آیتم‌های نمره‌شده: ' + JSON.stringify(r.meta).slice(0, 90));
  assert.strictEqual(r.domains.N.label, 'روان‌رنجوری', 'برچسب فارسی دامنه');
  assert.ok(r.domains.N.band_label && typeof r.domains.N.band_label === 'string');
  assert.strictEqual(r.domains.N.max_raw, r.domains.N.n * 4, 'سقف نمره خام = ۴×تعداد');
});

test('score: پوشش کامل ۳۰ خرده‌مقیاس با فرم بلند (+ سبد نشان‌های کلی)', () => {
  const r = scoring.score(B, answersFor(2, 50), { norms: B.norms, engine: B.engine });
  const real = Object.keys(r.facets).filter((k) => !k.endsWith('._'));
  assert.strictEqual(real.length, 30, 'خرده‌مقیاس‌های واقعی: ' + real.length);
  for (const d of DOMAINS) assert.strictEqual(real.filter((k) => k.startsWith(d + '.')).length, 6, 'دامنه ' + d);
  // ۱۰ آیتم بدون خرده‌مقیاس (۲ نشان کلی در هر دامنه) در سبد '_' می‌نشینند
  const glob = Object.keys(r.facets).filter((k) => k.endsWith('._'));
  assert.strictEqual(glob.length, 5, 'سبد نشان‌های کلی: ' + glob.join(','));
});

test('score: یکنوایی — پاسخ مثبت‌تر → T بالاتر در همه دامنه‌ها', () => {
  const a = scoring.score(B, answersFor(1, 18), { norms: B.norms, engine: B.engine });
  const b = scoring.score(B, answersFor(3, 18), { norms: B.norms, engine: B.engine });
  for (const d of DOMAINS) assert.ok(b.domains[d].T > a.domains[d].T, d + ': ' + a.domains[d].T + ' → ' + b.domains[d].T);
});

test('score: آیتم‌های کنترل (دقت/دروغ‌سنج) در نمره دامنه حساب نمی‌شوند', () => {
  const base = answersFor(2, 12);
  const withCtl = base.concat([
    { code: B.attention[0].code, d: null, f: null, k: B.attention[0].expect, e: B.attention[0].expect, rt: 1500, at: 999, kind: 'attention' },
    { code: B.sd[0].code, d: null, f: null, k: 4, e: 4, rt: 1500, at: 998, kind: 'validity_sd' },
  ]);
  const r1 = scoring.score(B, base, { norms: B.norms, engine: B.engine });
  const r2 = scoring.score(B, withCtl, { norms: B.norms, engine: B.engine });
  for (const d of DOMAINS) assert.strictEqual(r2.domains[d].T, r1.domains[d].T, 'دامنه ' + d + ' نباید تحت تأثیر آیتم کنترل باشد');
});

test('score: آیتم معکوس‌شده جهت درست را دارد', () => {
  const rev = B.normal.find((i) => i.reverse === 1);
  const fwd = B.normal.find((i) => i.reverse === 0 && i.domain === rev.domain);
  const rRev = scoring.score(B, [{ code: rev.code, d: rev.domain, f: rev.facet, k: 4, e: 4 - 4, rt: 1500, at: 1, kind: 'normal' }], { norms: B.norms, engine: B.engine });
  const rFwd = scoring.score(B, [{ code: fwd.code, d: fwd.domain, f: fwd.facet, k: 4, e: 4, rt: 1500, at: 1, kind: 'normal' }], { norms: B.norms, engine: B.engine });
  assert.ok(rFwd.domains[fwd.domain].T > rRev.domains[rev.domain].T, 'کلید معکوس باید نمره را کم کند');
});

test('score: بدون پاسخ → خروجی خالی نه کرش', () => {
  const r = scoring.score(B, [], { norms: B.norms, engine: B.engine });
  assert.ok(r && typeof r === 'object');
  assert.strictEqual(Object.keys(r.domains || {}).length, 0);
});

test('score: تنها یک دامنه پاسخ داده شده → بقیه دامنه‌ها غایب‌اند', () => {
  const asked = B.domains.N.slice(0, 10).map((it, i) => ({ code: it.code, d: 'N', f: it.facet, k: 3, e: it.reverse ? 1 : 3, rt: 1500, at: i + 1, kind: 'normal' }));
  const r = scoring.score(B, asked, { norms: B.norms, engine: B.engine });
  assert.deepStrictEqual(Object.keys(r.domains), ['N']);
});

test('score: دقت با سوالات بیشتر بهتر می‌شود', () => {
  const few = scoring.score(B, answersFor(3, 6), { norms: B.norms, engine: B.engine });
  const many = scoring.score(B, answersFor(3, 22), { norms: B.norms, engine: B.engine });
  for (const d of DOMAINS) assert.ok(many.domains[d].se_t < few.domains[d].se_t, d + ': ' + few.domains[d].se_t + ' → ' + many.domains[d].se_t);
});

test('norms: پهنه‌ها و نگاشت‌های هنجار در فایل وجود دارد', () => {
  const n = B.norms;
  assert.ok(n.version && n.status, 'نسخه هنجار: ' + n.version);
  assert.strictEqual(Object.keys(n.domains).length, 5);
  assert.ok(n.bands.length === 5);
  assert.ok(n.validity, 'آستانه‌های روایی');
});
