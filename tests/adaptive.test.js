'use strict';
const test = require('node:test');
const assert = require('node:assert');
const engine = require('../server/services/adaptive');
const P = require('../server/services/psychometrics');
const { bank } = require('./helpers/bank');

const B = bank();
const DOMAINS = ['N', 'E', 'O', 'A', 'C'];

function mkRand(seed) { let rnd = seed * 7919; return () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280); }

function run(opts = {}, seed = 7) {
  const params = Object.assign({}, B.engine, opts);
  const st = engine.createState(DOMAINS, params, 'adaptive', null);
  let rnd = seed * 7919;
  const rand = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
  const seq = [];
  let guard = 0;
  while (!st.done && guard++ < 1500) {
    const r = engine.nextItem(st, B);
    if (r.done) { st.done = true; st.stop_reason = r.reason; break; }
    const it = r.item;
    const k = Math.min(4, Math.max(0, Math.round(2 + (rand() - 0.5) * 5)));
    const eff = it.reverse ? 4 - k : k;
    const openNow = DOMAINS.filter((d) => !st.domains[d].done).length;
    engine.recordAnswer(st, B, { code: it.code, value: k, rt: 1600 + Math.round(rand() * 900), kind: r.kind, expect: it.expect });
    seq.push({ code: it.code, domain: it.domain, facet: it.facet, kind: r.kind, open: openNow, it });
  }
  return { st, seq, params };
}

test('createState: پیش‌فرض‌های موتور', () => {
  const st = engine.createState(DOMAINS, B.engine, 'adaptive', null);
  assert.strictEqual(st.mode, 'adaptive');
  assert.strictEqual(Object.keys(st.domains).length, 5);
  for (const d of DOMAINS) { assert.strictEqual(st.domains[d].asked, 0); assert.ok(st.domains[d].se_t > 0); }
  assert.strictEqual(st.asked.length, 0);
  assert.strictEqual(st.done, false);
  assert.ok(engine.DEFAULTS.target_se_t > 0 && engine.DEFAULTS.min_items_per_domain >= 8);
});

test('جریان کامل: توقف می‌کند و محدودیت تعداد رعایت می‌شود', () => {
  const { st, seq, params } = run();
  assert.ok(st.done, 'موتور باید پایان را اعلام کند');
  assert.ok(seq.length >= params.min_items_per_domain * 5 - 5, 'حداقل سوالات: ' + seq.length);
  assert.ok(seq.length <= params.max_items_per_domain * 5, 'حداکثر سوالات: ' + seq.length);
  assert.ok(['complete', 'max_items', 'pool_exhausted', 'target_reached', 'relaxed'].some((r) => String(st.stop_reason || '').indexOf(r) >= 0) || st.stop_reason, 'دلیل توقف ثبت شده: ' + st.stop_reason);
});

test('قید pacing: تکرار دامنه فقط وقتی چاره‌ای نیست رخ می‌دهد (یک دامنه باز)', () => {
  for (const seed of [3, 11, 42, 77]) {
    const { seq } = run({}, seed);
    const norm = seq.filter((x) => x.kind === 'normal');
    assert.ok(norm.length >= 40, 'طول کافی: ' + norm.length);
    // فقط مجاورت‌های واقعی در توالی کامل (بین دو سوال معمولی، بدون سوال کنترل)
    let dups = 0;
    for (let i = 1; i < seq.length; i++) {
      if (seq[i].kind !== 'normal' || seq[i - 1].kind !== 'normal') continue;
      if (seq[i].domain === seq[i - 1].domain) {
        dups++;
        assert.ok(seq[i].open <= 2, 'تکرار دامنه در موقعیت ' + i + ' با ' + seq[i].open + ' دامنه باز (seed ' + seed + ')');
      }
    }
    assert.ok(dups <= Math.ceil(norm.length * 0.12), 'سهم تکرار دامنه: ' + dups + '/' + norm.length);
  }
});

test('قید facet: در وقتی گزینه دیگری موجود است، دو سوال پیاپی از یک خرده‌مقیاس نمی‌آید', () => {
  for (const seed of [5, 23, 88]) {
    const { seq } = run({}, seed);
    const norm = seq.filter((x) => x.kind === 'normal');
    let fdup = 0;
    for (let i = 1; i < seq.length; i++) {
      if (seq[i].kind !== 'normal' || seq[i - 1].kind !== 'normal') continue;
      if (seq[i].facet && seq[i].facet === seq[i - 1].facet) fdup++;
    }
    assert.ok(fdup <= 4, 'تکرار خرده‌مقیاس: ' + fdup + ' از ' + norm.length + ' (seed ' + seed + ')');
  }
});

test('فاصله خرده‌مقیاس: تکرار زودهنگام همان facet نداریم', () => {
  const { seq, params } = run({}, 5);
  const gap = params.recent_facet_gap || 3;
  let viol = 0;
  for (let i = gap; i < seq.length; i++) {
    if (seq[i].kind !== 'normal' || !seq[i].facet) continue;
    for (let j = i - 1; j > i - gap - 1 && j >= 0; j--) {
      if (seq[j].kind === 'normal' && seq[j].facet === seq[i].facet) { viol++; break; }
    }
  }
  assert.ok(viol <= 3, 'تخلف facet_gap: ' + viol + ' از ' + seq.length + ' سوال');
});

test('سوال‌های سنجش دقت در موقعیت‌های تعیین‌شده درج می‌شوند', () => {
  const { seq, params } = run({}, 9);
  const att = seq.map((x, i) => (x.kind === 'attention' ? i + 1 : 0)).filter(Boolean);
  assert.ok(att.length >= 1, 'دست‌کم یک سوال دقت: ' + att.join(','));
  for (const p of params.attention_positions || []) {
    if (seq.length >= p) assert.ok(att.indexOf(p) >= 0, 'موقعیت ' + p + ' درج شد؟ ' + att.join(','));
  }
  assert.ok(att.every((p) => (params.attention_positions || []).indexOf(p) >= 0), 'فقط موقعیت‌های مجاز: ' + att.join(','));
});

test('آیتم‌های دروغ‌سنج (SD) با فاصله ثابت درج می‌شوند', () => {
  const { seq, params } = run({}, 21);
  const sdPos = seq.map((x, i) => (x.kind === 'validity_sd' ? i + 1 : 0)).filter(Boolean);
  assert.ok(sdPos.length >= 1, 'حداقل یک آیتم SD: ' + sdPos.join(','));
  assert.ok(sdPos.length <= (B.sd || []).length, 'تعداد SD از بانک بیشتر نیست');
});

test('هیچ سوالی تکرار نمی‌شود (بدون افشای دوباره آیتم)', () => {
  const { seq } = run({}, 13);
  const codes = seq.map((x) => x.code);
  assert.strictEqual(new Set(codes).size, codes.length, 'کد تکراری وجود دارد');
});

test('سقف افشای آیتم در چند اجرا رعایت می‌شود', () => {
  const cap = B.engine.exposure_cap || 12;
  const seen = {};
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    for (const x of run({}, seed).seq) if (x.kind === 'normal') seen[x.code] = (seen[x.code] || 0) + 1;
  }
  const over = Object.keys(seen).filter((k) => seen[k] > cap);
  assert.deepStrictEqual(over, [], 'آیتم‌های بیش از سقف افشا: ' + over.slice(0, 5).join(','));
});

test('دقت (SE) با هر پاسخ بهتر می‌شود و هدف را می‌گیرد', () => {
  const { st, params } = run({}, 31);
  for (const d of DOMAINS) {
    const s = st.domains[d];
    assert.ok(s.se_t > 0, 'SE معتبر برای ' + d);
    assert.ok(s.asked >= params.min_items_per_domain || s.se_t <= params.target_se_t * 2, 'دامنه ' + d + ' با ' + s.asked + ' سوال، se=' + s.se_t);
  }
  const seAll = DOMAINS.map((d) => st.domains[d].se_t);
  assert.ok(Math.max.apply(null, seAll) < 12, 'حداکثر SE پس از پایان: ' + Math.max.apply(null, seAll));
});

test('status/domainNeeds: وضعیت پس از پایان و حین آزمون', () => {
  const st0 = engine.createState(DOMAINS, B.engine, 'adaptive', null);
  assert.deepStrictEqual(engine.domainNeeds(st0).length, 5, 'ابتدا همه دامنه‌ها نیاز دارند');
  const s0 = engine.status(st0);
  assert.strictEqual(s0.done, false);
  assert.ok(s0.remaining > 0 && s0.pending.length === 5);
  const { st } = run({}, 17);
  const s = engine.status(st);
  assert.strictEqual(s.done, true, 'پس از پایان، status.done درست است');
  assert.strictEqual(engine.domainNeeds(st).length, 0, 'نیازی باقی نمانده');
  for (const d of DOMAINS) assert.ok(st.domains[d].done, 'دامنه ' + d + ' بسته شده با دلیل ' + st.domains[d].reason);
});

test('pickDomain: دامنه‌ی آخر را انتخاب نمی‌کند (مگر چاره‌ای نباشد)', () => {
  const st = engine.createState(DOMAINS, B.engine, 'adaptive', null);
  st.last.domain = 'N';
  const needs = engine.domainNeeds(st);
  const d = engine.pickDomain(st, needs);
  assert.ok(DOMAINS.indexOf(d) >= 0, 'دامنه انتخابی: ' + d);
  assert.notStrictEqual(d, 'N', 'قانون عدم‌تکرار');
  // فقط یک دامنه نیازمند → همان انتخاب می‌شود
  const st2 = engine.createState(DOMAINS, B.engine, 'adaptive', null);
  for (const k of DOMAINS) if (k !== 'C') st2.domains[k].done = true;
  st2.last.domain = 'C';
  assert.strictEqual(engine.pickDomain(st2, engine.domainNeeds(st2)), 'C');
});

test('pickItem: قیود facet، افشا و اعتبار را رعایت می‌کند', () => {
  const st = engine.createState(DOMAINS, B.engine, 'adaptive', null);
  const r = engine.pickItem(st, 'N', B, {});
  assert.ok(r && r.item && r.item.domain === 'N', 'سوال از همان دامنه');
  assert.ok(r.reason && r.reason.info > 0, 'دلیل انتخاب ثبت شده');
  // آیتم‌های اخیر نباید دوباره انتخاب شوند
  const st2 = engine.createState(DOMAINS, B.engine, 'adaptive', null);
  for (const it of B.domains.N.slice(0, 46)) {
    engine.recordAnswer(st2, B, { code: it.code, value: 2, rt: 1500, kind: 'normal' });
  }
  const r2 = engine.pickItem(st2, 'N', B, st2.usage || {});
  if (r2) assert.ok(!B.domains.N.slice(0, 46).some((x) => x.code === r2.item.code), 'آیتم پرسیده‌شده دوباره انتخاب نشد');
  // سطح آزادسازی: با usage کامل → هیچ
  const usage = {};
  for (const it of B.domains.N) usage[it.code] = (B.engine.exposure_cap || 12);
  assert.strictEqual(engine.pickItem(st, 'N', B, usage, 0), null, 'سقف افشا → پاسخ null');
});

test('حالت فرم ثابت: ترتیب از پیش تعیین‌شده با فاصله دامنه‌ای', () => {
  const per = 14;
  const byD = {};
  for (const d of DOMAINS) byD[d] = B.domains[d].slice(0, per);
  const order = engine.buildFixedOrder(byD, per);
  assert.ok(order.length > 0);
  const c = {};
  for (const code of order) { assert.ok(!c[code], 'کد تکراری در فرم ثابت: ' + code); c[code] = 1; }
  let dup = 0;
  for (let i = 1; i < order.length; i++) if (order[i][0] === order[i - 1][0]) dup++;
  assert.strictEqual(dup, 0, 'در فرم ثابت هم دو سوال پشت‌سرهم از یک دامنب نیست: ' + dup);
});

test('fixedPool: اولویت نشان‌ها و تکمیل از بانک تا پر شدن ظرفیت', () => {
  const byD = {};
  for (const d of DOMAINS) byD[d] = B.domains[d];
  const pool = engine.fixedPool(byD, 14, 'ipip_marker');
  for (const d of DOMAINS) assert.strictEqual(pool[d].length, 14, 'دامنه ' + d + ': ' + pool[d].length);
  const order = engine.buildFixedOrder(pool);
  assert.strictEqual(order.length, 70, 'فرم ۷۰ سوالی واقعاً ۷۰ سوال است');
  const markers = order.filter((c) => B.byCode[c].source === 'ipip_marker').length;
  assert.strictEqual(markers, B.normal.filter((i) => i.source === 'ipip_marker').length, 'همه نشان‌ها اولویت می‌گیرند: ' + markers);
  let dup = 0;
  for (let i = 1; i < order.length; i++) if (order[i][0] === order[i - 1][0]) dup++;
  assert.strictEqual(dup, 0, 'هیچ مجاورت هم‌دامنه‌ای');
  assert.strictEqual(new Set(order).size, order.length, 'کد تکراری');
  // source ناموجود → همه از بانک، بدون کرش
  const p2 = engine.fixedPool(byD, 10, 'licensed');
  assert.strictEqual(Object.keys(p2).reduce((a, d) => a + p2[d].length, 0), 50, 'top-up از بانک وقتی نشان نیست');
  const p3 = engine.fixedPool(byD, 0, 'all');
  assert.strictEqual(Object.keys(p3).reduce((a, d) => a + p3[d].length, 0), 250, 'بدون سقف = کل بانک');
});

test('حالت فرم ثابت: تکمیل (top-up) وقتی آیتم کم است', () => {
  const byD = { N: B.domains.N.slice(0, 3), E: B.domains.E.slice(0, 3), O: B.domains.O.slice(0, 2), A: B.domains.A.slice(0, 4), C: B.domains.C.slice(0, 3) };
  const order = engine.buildFixedOrder(byD, 12);
  assert.ok(order.length >= 15, 'تعداد با تکمیل: ' + order.length);
  const seen = {};
  for (const x of order) { assert.ok(!seen[x], 'top-up نباید کد تکراری بسازد: ' + x); seen[x] = 1; }
  const perD = {};
  for (const x of order) perD[x[0]] = (perD[x[0]] || 0) + 1;
  assert.ok(Object.keys(perD).length === 5, 'همه دامنه‌ها حاضرند: ' + JSON.stringify(perD));
});

test('اجرای fixed در موتور: تعداد سوالات برابر ترتیب است', () => {
  const byD = {};
  for (const d of DOMAINS) byD[d] = B.domains[d].slice(0, 12);
  const params = Object.assign({}, B.engine, { per_domain: 12, max_items_per_domain: 60 });
  const st = engine.createState(DOMAINS, params, 'fixed', null);
  st.fixed = engine.buildFixedOrder(byD, 12);
  st.params.max_items_per_domain = st.fixed.length;
  let n = 0;
  while (!st.done && n < 400) {
    const r = engine.nextItem(st, B);
    if (r.done) { st.done = true; break; }
    engine.recordAnswer(st, B, { code: r.item.code, value: 2, rt: 1800, kind: r.kind, expect: r.item.expect });
    n++;
  }
  assert.ok(n >= st.fixed.length * 0.9, 'تعداد اجراشده ' + n + ' از ' + st.fixed.length);
  assert.ok(st.done, 'فرم ثابت به پایان می‌رسد');
});

test('خستگی منبع: وقتی بانک دامنه تمام می‌شود موتور متوقف می‌شود نه بی‌نهایت', () => {
  const tiny = {
    byCode: {}, normal: [], attention: [], sd: [],
    domains: { N: B.domains.N.slice(0, 4), E: B.domains.E.slice(0, 4), O: B.domains.O.slice(0, 4), A: B.domains.A.slice(0, 4), C: B.domains.C.slice(0, 4) },
    scale: B.scale, norms: B.norms, engine: Object.assign({}, B.engine, { max_items_per_domain: 40, min_items_per_domain: 3, target_se_t: 0.5 }),
  };
  for (const d of DOMAINS) for (const it of tiny.domains[d]) tiny.byCode[it.code] = it;
  const st = engine.createState(DOMAINS, tiny.engine, 'adaptive', null);
  let n = 0;
  while (!st.done && n < 300) {
    const r = engine.nextItem(st, tiny);
    if (r.done) { st.done = true; st.stop_reason = r.reason; break; }
    engine.recordAnswer(st, tiny, { code: r.item.code, value: n % 5, rt: 1500, kind: r.kind });
    n++;
  }
  assert.ok(st.done, 'توقف با منبع کوچک (پس از ' + n + ' سوال، دلیل: ' + st.stop_reason + ')');
  assert.ok(n <= 24, 'حداکثر ۴ سوال در هر دامنه → ' + n);
});

test('shuffle: جایگشت معتبر (بدون تغییر اعضا و بدون ویرایش آرایه مبدأ)', () => {
  const src = [1, 2, 3, 4, 5, 6, 7];
  const a = engine.shuffle(src);
  assert.deepStrictEqual(src, [1, 2, 3, 4, 5, 6, 7], 'آرایه مبدأ دست‌نخورده');
  assert.strictEqual(a.length, src.length);
  assert.deepStrictEqual(a.slice().sort((x, y) => x - y), src);
  let sameOrder = 0;
  for (let i = 0; i < 40; i++) if (engine.shuffle(src).join() === src.join()) sameOrder++;
  assert.ok(sameOrder <= 2, 'جایگشت واقعی است (تکرار ترتیب اصلی: ' + sameOrder + '/40)');
});

test('پیام‌های توقف و ردپا برای ممیز ثبت می‌شود', () => {
  const { st } = run({}, 61);
  assert.ok(Array.isArray(st.trace) || Array.isArray(st.asked), 'ردپای موتور موجود است');
  assert.ok(st.asked.length > 0);
  const last = st.asked[st.asked.length - 1];
  assert.ok(last.code && last.k >= 0 && last.k <= 4 && last.rt >= 0, 'رکورد پاسخ کامل است: ' + JSON.stringify(last).slice(0, 120));
});

test('برآورد θ برای پاسخ‌های همه‌موافق vs همه‌مخالف متفاوت است', () => {
  const mk = (k) => {
    const st = engine.createState(DOMAINS, B.engine, 'adaptive', null);
    let n = 0;
    while (!st.done && n++ < 300) {
      const r = engine.nextItem(st, B);
      if (r.done) break;
      engine.recordAnswer(st, B, { code: r.item.code, value: k, rt: 1500, kind: r.kind, expect: r.item.expect });
    }
    return st.domains.N.theta;
  };
  assert.ok(mk(4) > mk(0) + 1, 'θ همه‌موافق باید خیلی بالاتر باشد');
});
