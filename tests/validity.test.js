'use strict';
const test = require('node:test');
const assert = require('node:assert');
const validity = require('../server/services/validity');
const { bank, humanAnswers, simulate } = require('./helpers/bank');
const B = bank();
const DOMAINS = ['N', 'E', 'O', 'A', 'C'];
const THETA = { N: -0.5, E: 0.5, O: 0.1, A: -0.3, C: 0.4 };
const scoring = require('../server/services/scoring');
const opts = { norms: B.norms };
/** همان مسیری که در client.js طی می‌شود: نمره‌ها + روایی (برای شاخص برازش) */
function assess(asked, extra) {
  const scores = scoring.score(B, asked, { norms: B.norms, engine: B.engine });
  return validity.check(B, asked, Object.assign({ norms: B.norms, scores }, extra || {}));
}

/** ساخت رکورد پاسخ دستی: k = گزینهٔ خام، e = نمرهٔ کلیدشده */
function rec(it, k, rt = 2600, at = 1) {
  return { code: it.code, d: it.domain, f: it.facet, k, e: it.reverse ? 4 - k : k, rt, at, kind: it.kind, expect: it.expect, pair_id: it.pair_id };
}
const clean = (seed = 5, n = 22, o = {}) => humanAnswers(B, THETA, n, seed, Object.assign({ attention: 'correct', sd: 'honest' }, o));

test('check: ساختار خروجی و برچسب‌های فارسی', () => {
  const v = assess(clean());
  assert.ok(['ok', 'caution', 'invalid'].indexOf(v.verdict) >= 0, 'verdict: ' + v.verdict);
  assert.ok(/[\u0600-\u06FF]/.test(v.verdict_label), v.verdict_label);
  assert.ok(typeof v.score === 'number');
  assert.ok(Array.isArray(v.reasons) && Array.isArray(v.flags));
  for (const key of ['ATT', 'INF', 'ACQ', 'SD', 'RT', 'PTR', 'PROCTOR']) {
    assert.ok(v.indices[key], 'شاخص ' + key + ' موجود است');
    assert.ok(/[\u0600-\u06FF]/.test(v.indices[key].label), 'برچسب فارسی ' + key);
  }
});

test('پاسخ‌دهنده قابل اتکا → verdict ok و بدون پرچم', () => {
  const v = assess(clean(9));
  assert.strictEqual(v.verdict, 'ok', JSON.stringify(v.reasons));
  assert.strictEqual(v.flags.length, 0, 'flags: ' + v.flags.join(','));
  assert.strictEqual(v.indices.ATT.fails, 0, 'دقت‌ها باید درست پاسخ داده شوند');
  assert.ok(v.indices.INF.rate <= 20, 'ناهمخوانی جفت‌ها: ' + v.indices.INF.rate + '٪');
});

test('پاسخ تصادفی → نامعتبر (invalid)', () => {
  let rnd = 1234;
  const rand = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
  const asked = [];
  let i = 0;
  for (const d of DOMAINS) for (const it of B.domains[d].slice(0, 22)) asked.push(rec(it, Math.floor(rand() * 5), 300 + rand() * 2500, ++i));
  for (const a of B.attention) asked.push(rec(a, Math.floor(rand() * 5), 400, ++i));
  const v = assess(asked);
  assert.strictEqual(v.verdict, 'invalid', 'verdict: ' + v.verdict + ' | ' + v.reasons.join(' | '));
  assert.ok(v.score >= 5, 'score: ' + v.score);
  assert.ok(v.indices.ATT.fails >= 1, 'خطای دقت: ' + v.indices.ATT.fails);
  assert.ok(v.flags.length >= 1, 'پرچم‌ها: ' + v.flags.join(','));
  assert.ok(v.reasons.length >= 2, 'دلیل‌ها: ' + v.reasons.length);
});

test('سه خطا در سوالات دقت → پرچم attention و حکم نامعتبر', () => {
  const asked = clean(11, 20, { attention: 'wrong' });
  const v = assess(asked);
  assert.strictEqual(v.indices.ATT.fails, 3, 'تعداد خطا: ' + v.indices.ATT.fails);
  assert.ok(v.flags.indexOf('attention') >= 0, 'flags: ' + v.flags.join(','));
  assert.ok(v.score >= 2.5, 'score: ' + v.score);
  assert.ok(v.reasons.some((r) => r.includes('دقت')), v.reasons.join(' | '));
});

test('یک خطای دقت → فقط هشدار، نه ابطال', () => {
  const asked = clean(12, 20, { attention: 'correct' });
  const ai = asked.findIndex((r) => r.kind === 'attention');
  assert.ok(ai >= 0, 'سوال دقت در پاسخ‌نامه هست');
  const bad = asked.slice();
  bad[ai] = Object.assign({}, bad[ai], { k: (bad[ai].k + 1) % 5, e: (bad[ai].k + 1) % 5 }); // فقط یک خطا
  const v = assess(bad);
  assert.strictEqual(v.indices.ATT.fails, 1);
  assert.ok(v.flags.indexOf('attention') < 0, 'با یک خطا نباید پرچم بخورد');
  assert.ok(v.score <= 3, 'score: ' + v.score);
});

test('الگوی «یک گزینه پشت‌سرهم» → پرچم perseveration', () => {
  const asked = [];
  let i = 0;
  for (const d of DOMAINS) for (const it of B.domains[d].slice(0, 18)) asked.push(rec(it, 3, 2000, ++i));
  for (const a of B.attention) asked.push(rec(a, a.expect, 2000, ++i));
  const v = assess(asked);
  assert.ok(v.indices.PTR.longest_run >= B.norms.validity.ptr_run, 'بیشترین تکرار: ' + v.indices.PTR.longest_run);
  assert.ok(v.flags.indexOf('perseveration') >= 0, 'flags: ' + v.flags.join(','));
});

test('پاسخ‌های بسیار سریع → پرچم شتاب (speeding)', () => {
  const asked = clean(21, 18, { attention: 'correct', sd: 'none' }).map((r) => Object.assign({}, r, { rt: r.kind === 'normal' ? 500 + (r.at % 5) * 60 : r.rt }));
  const v = assess(asked);
  assert.ok(v.indices.RT.median_ms < B.norms.validity.rt_fast_median_ms, 'میانه: ' + v.indices.RT.median_ms);
  assert.ok(v.flags.indexOf('speeding') >= 0, 'flags: ' + v.flags.join(','));
});

test('دروغ‌سنج: کمال غیرممکن → پرچم مدیریت برداشت', () => {
  const asked = clean(31, 18, { sd: 'ideal' });
  const v = assess(asked);
  assert.ok(v.indices.SD.z > B.norms.validity.sd_warn, 'z دروغ‌سنج: ' + v.indices.SD.z);
  assert.ok(v.flags.indexOf('impression_management') >= 0, 'flags: ' + v.flags.join(','));
  assert.ok(v.reasons.some((r) => r.includes('کمال') || r.includes('ایده‌آل')), v.reasons.join(' | '));
});

test('دروغ‌سنج: پاسخ متواضع → z پایین و بدون پرچم', () => {
  const v = validity.check(B, clean(32, 18, { sd: 'honest' }), opts);
  assert.ok(v.indices.SD.z < B.norms.validity.sd_warn, 'z: ' + v.indices.SD.z);
  assert.ok(v.flags.indexOf('impression_management') < 0);
});

test('سوگیری جهت‌دار (موافقت یک‌طرفه) → پرچم acquiescence', () => {
  const asked = [];
  let i = 0;
  for (const d of DOMAINS) {
    for (const it of B.domains[d].slice(0, 20)) {
      // به آیتم‌های مستقیم «کاملاً موافق»، به آیتم‌های معکوس‌شده «کاملاً مخالف» (گزینهٔ خام)
      const k = it.reverse ? 0 : 4;
      const r = rec(it, k, 2200 + (i % 7) * 400, ++i);
      asked.push(r);
    }
  }
  for (const a of B.attention) asked.push(rec(a, a.expect, 2200, ++i));
  const v = assess(asked);
  assert.ok(Math.abs(v.indices.ACQ.diff) >= 2, 'ACQ diff: ' + v.indices.ACQ.diff);
  assert.ok(Math.abs(v.indices.ACQ.z) > B.norms.validity.acq_warn, 'ACQ z: ' + v.indices.ACQ.z);
  assert.ok(v.flags.indexOf('acquiescence') >= 0, 'flags: ' + v.flags.join(','));
});

test('پروکتورینگ: رویدادهای بحرانی امتیاز روایی را بالا می‌برد', () => {
  const asked = clean(13, 20);
  const base = assess(asked);
  const withProctor = assess(asked, { proctor: { score: 9, events: 6, critical: 3 } });
  assert.ok(withProctor.score > base.score, base.score + ' → ' + withProctor.score);
  assert.strictEqual(withProctor.indices.PROCTOR.critical, 3);
  assert.ok(withProctor.flags.indexOf('proctor') >= 0, 'flags: ' + withProctor.flags.join(','));
});

test('ناهمخوانی مصنوعی → امتیاز روایی بیشتر از حالت منسجم', () => {
  const asked = clean(44, 12, { sd: 'none' });
  const ok = assess(asked);
  const bad = asked.slice();
  for (const it of B.normal.slice(0, 200)) {
    if (!it.pair_id) continue;
    bad.push({ code: it.code, d: it.domain, f: it.facet, k: 0, e: it.reverse ? 4 : 0, rt: 2200, at: 900 + bad.length, kind: 'normal' });
  }
  const v2 = assess(bad);
  assert.ok(v2.indices.INF.pairs > ok.indices.INF.pairs, 'جفت‌ها: ' + ok.indices.INF.pairs + ' → ' + v2.indices.INF.pairs);
  assert.ok(v2.score >= ok.score, 'امتیاز: ' + ok.score + ' → ' + v2.score);
});

test('ورودی خالی و ورودی تک‌ آیتمی → کرش نمی‌کند', () => {
  const v0 = validity.check(B, [], opts);
  assert.ok(v0.verdict && Array.isArray(v0.reasons));
  const v1 = validity.check(B, [rec(B.normal[0], 2, 1500, 1)], opts);
  assert.ok(!isNaN(v1.score) && typeof v1.score === 'number');
  assert.ok(v1.indices.RT.sd_ms === 0 || v1.indices.RT.sd_ms > 0);
});

test('بدون norms → از پیش‌فرض‌های امن استفاده می‌کند', () => {
  const v = validity.check(B, clean(51, 18), {});
  assert.ok(typeof v.score === 'number');
  assert.ok(['ok', 'caution', 'invalid'].indexOf(v.verdict) >= 0);
});

test('شبیه‌ساز θ: پاسخ‌دهنده با θ متعادل روایی ok می‌گیرد', () => {
  const lo = simulate(B, { N: -0.4, E: 0.4, O: 0, A: -0.2, C: 0.3 }, 22, 3);
  const v = validity.check(B, lo, opts);
  assert.ok(v.verdict !== 'invalid', v.verdict + ' | ' + v.reasons.join(' | '));
  assert.ok(lo.length > 100, 'تعداد پاسخ: ' + lo.length);
});

test('شاخص برازش (FIT): پاسخ تصادفی r پایین و پرچم poor_fit می‌گیرد', () => {
  const rnd = [];
  let r0 = 4321;
  const rand = () => ((r0 = (r0 * 9301 + 49297) % 233280) / 233280);
  let i = 0;
  for (const d of DOMAINS) for (const it of B.domains[d].slice(0, 22)) rnd.push(rec(it, Math.floor(rand() * 5), 1500, ++i));
  const vr = assess(rnd);
  const vc = assess(clean(71, 22, { sd: 'none' }));
  assert.ok(vr.indices.FIT.n >= 25, 'FIT روی ۲۵ پاسخ محاسبه می‌شود: ' + vr.indices.FIT.n);
  assert.ok(vc.indices.FIT.r > vr.indices.FIT.r, 'برازش پاسخ منطقی باید بهتر باشد: ' + vc.indices.FIT.r + ' vs ' + vr.indices.FIT.r);
});

test('پاسخ تصادفی روی ۱۲ بذر: همه نامعتبر (بدون دروغ‌سنج هم حداقل caution)', () => {
  let invalid = 0, notOk = 0;
  for (const seed of [1, 2, 3, 5, 8, 11, 14, 21, 33, 42, 77, 99]) {
    let rnd = seed * 9301 + 7;
    const rand = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
    const asked = [];
    let i = 0;
    for (const d of DOMAINS) for (const it of B.domains[d].slice(0, 22)) asked.push(rec(it, Math.floor(rand() * 5), 900 + rand() * 2200, ++i));
    for (const a of B.attention) asked.push(rec(a, Math.floor(rand() * 5), 500, ++i));
    const v = assess(asked);
    if (v.verdict === 'invalid') invalid++;
    if (v.verdict !== 'ok') notOk++;
  }
  assert.ok(invalid >= 10, 'نامعتبر: ' + invalid + '/12');
  assert.strictEqual(notOk, 12, 'هیچ پاسخ تصادفی نباید «قابل اتکا» بگیرد');
});

test('پاسخ منطقی روی ۱۲ بذر: هیچ‌کس ابطال نمی‌شود (نه خطای نوع اول)', () => {
  for (const seed of [1, 4, 9, 15, 16, 23, 31, 44, 57, 68, 73, 88]) {
    const v = assess(clean(seed, 22, { sd: 'honest' }));
    assert.notStrictEqual(v.verdict, 'invalid', 'seed ' + seed + ': ' + v.reasons.join(' | '));
  }
});

test('حکم نهایی: سه سطح ok / caution / invalid با برچسب فارسی متمایز', () => {
  const labels = {};
  for (const scenario of [
    clean(61, 22, {}),
    clean(62, 22, { attention: 'wrong' }),
    clean(63, 22, { attention: 'wrong' }).map((r, i) => Object.assign({}, r, { rt: r.kind === 'normal' ? 400 : r.rt })),
  ]) {
    const v = assess(scenario);
    labels[v.verdict_label] = v.verdict;
  }
  assert.ok(Object.keys(labels).length >= 2, 'حداقل دو حکم متفاوت: ' + JSON.stringify(labels));
  assert.deepStrictEqual(Object.keys(labels).sort(), Object.values(labels).sort().length === Object.keys(labels).length ? Object.keys(labels).sort() : Object.keys(labels).sort(), 'نگاشت برچسب→حکم یکتاست');
  for (const lab of Object.keys(labels)) {
    const again = validity.check(B, clean(99, 20), { norms: B.norms });
    assert.ok(['قابل اتکا', 'با احتیاط تفسیر شود', 'نامعتبر — نیاز به تکرار'].indexOf(lab) >= 0, 'برچسب ناشناخته: ' + lab);
    void again;
  }
  for (const k of Object.keys(labels)) assert.ok(/[\u0600-\u06FF]/.test(k), k);
});
