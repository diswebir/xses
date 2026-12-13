'use strict';
const test = require('node:test');
const assert = require('node:assert');
const DATA = require('../server/data');
const D = DATA.defs();
const DOMAINS = DATA.DOMAINS;

test('defs: بانک ۲۵۰ سوال معمولی + ۳ دقت + ۱۴ دروغ‌سنج', () => {
  const normal = D.items.filter((i) => i.kind === 'normal');
  assert.strictEqual(normal.length, 250, 'نرمال: ' + normal.length);
  assert.strictEqual(D.items.filter((i) => i.kind === 'attention').length, 3);
  assert.strictEqual(D.items.filter((i) => i.kind === 'validity_sd').length, 14);
  assert.strictEqual(D.items.length, 267, 'کل آیتم‌ها: ' + D.items.length);
  for (const d of DOMAINS) assert.strictEqual(D.perDomain[d], 50, 'دامنه ' + d + ': ' + D.perDomain[d]);
});

test('defs: کد آیتم‌ها یکتا و با پیشوند دامنه است', () => {
  const codes = D.items.map((i) => i.code);
  assert.strictEqual(new Set(codes).size, codes.length, 'کد تکراری وجود دارد');
  for (const it of D.items) {
    assert.ok(/^[NEOAC]\d{2}$|^ATT\d$|^SD\d{2}$/.test(it.code), 'کد نامعتبر: ' + it.code);
    if (it.domain) assert.strictEqual(it.code[0], it.domain, 'پیشوند دامنه: ' + it.code);
  }
});

test('defs: پارامترهای آیتم در بازه معقول‌اند', () => {
  for (const it of D.items) {
    assert.ok(it.a >= 0.5 && it.a <= 3, 'a در بازه: ' + it.code + ' = ' + it.a);
    assert.ok(it.b >= -3 && it.b <= 3, 'b در بازه: ' + it.code + ' = ' + it.b);
    assert.ok(it.reverse === 0 || it.reverse === 1, 'reverse باینری: ' + it.code);
    assert.ok(typeof it.text === 'string' && it.text.length > 8, 'متن: ' + it.code);
    assert.ok(!/[぀-ヿ가-힣]/.test(it.text), 'متن نباید نویسه CJK داشته باشد: ' + it.code);
    assert.ok(/[\u0600-\u06FF]/.test(it.text), 'متن فارسی: ' + it.code);
  }
});

test('defs: در هر دامنه هم آیتم موافق و هم مخالفِ کلیدشده وجود دارد', () => {
  for (const d of DOMAINS) {
    const items = D.items.filter((i) => i.domain === d && i.kind === 'normal');
    const rev = items.filter((i) => i.reverse === 1).length;
    assert.ok(rev >= items.length * 0.25, 'دامنه ' + d + ' فقط ' + rev + ' آیتم معکوس دارد');
    assert.ok(rev <= items.length * 0.75, 'دامنه ' + d + ' بیش از حد آیتم معکوس دارد');
  }
});

test('defs: ۶ خرده‌مقیاس برای هر دامنه تعریف شده و آیتم‌ها به آن‌ها وصل‌اند', () => {
  const fn = D.facetNames;
  assert.strictEqual(Object.keys(fn).length, 30, 'تعداد خرده‌مقیاس: ' + Object.keys(fn).length);
  for (const d of DOMAINS) {
    const keys = Object.keys(fn).filter((k) => k[0] === d);
    assert.strictEqual(keys.length, 6, 'دامنه ' + d + ': ' + keys.length);
    for (const k of keys) {
      assert.ok(fn[k].name && /[\u0600-\u06FF]/.test(fn[k].name), 'نام فارسی ' + k);
      assert.strictEqual(fn[k].domain, d);
      const n = D.items.filter((i) => i.facet === k && i.kind === 'normal').length;
      assert.ok(n >= 6, 'آیتم‌های ' + k + ': ' + n);
    }
  }
  // آیتم‌های بدون خرده‌مقیاس فقط نشان‌های کلی‌اند (۲ در هر دامنه)
  const noFacet = D.items.filter((i) => i.kind === 'normal' && !i.facet);
  assert.strictEqual(noFacet.length, 10, 'نشان‌های کلی: ' + noFacet.length);
});

test('defs: جفت‌های ناهمخوانی (mirror) درست بسته شده‌اند', () => {
  const pairs = {};
  for (const it of D.items) {
    if (!it.pair_id) continue;
    (pairs[it.pair_id] = pairs[it.pair_id] || []).push(it);
  }
  const keys = Object.keys(pairs);
  assert.ok(keys.length >= 50, 'تعداد گروه‌های بازپرسش: ' + keys.length);
  let with2 = 0;
  for (const k of keys) {
    const g = pairs[k];
    assert.ok(g.length === 2 || g.length === 1, 'اندازه گروه ' + k + ': ' + g.length);
    for (const it of g) assert.strictEqual(it.domain, k[1], 'پیشوند دامنه در ' + k + ' با آیتم ' + it.code + ' هم‌خوان نیست');
    if (g.length === 2) {
      with2++;
      assert.strictEqual(g[0].domain, g[1].domain, 'گفت‌وگو باید هم‌دامنه باشد: ' + k);
      assert.strictEqual(g[0].facet, g[1].facet, 'گفت‌وگو باید هم‌خرده‌مقیاس باشد: ' + k);
      assert.strictEqual(g[0].reverse, g[1].reverse, 'گروه بازنویسی هم‌کلید است: ' + k);
    }
  }
  assert.ok(with2 >= 25, 'گروه‌های دوتایی (قابل مقایسه در روایی): ' + with2);
  // در هر خرده‌مقیاس هر دو جهت کلید وجود دارد → پاسخ «همه موافق» با خود در تناقض می‌افتد
  for (const d of DOMAINS) {
    for (let f = 1; f <= 6; f++) {
      const k = d + f;
      const items = D.items.filter((i) => i.facet === k && i.kind === 'normal');
      assert.ok(items.some((i) => i.reverse === 1), 'جفت مخالف در ' + k);
      assert.ok(items.some((i) => i.reverse === 0), 'جفت موافق در ' + k);
    }
  }
});

test('defs: مقیاس پنج‌درجه‌ای فارسی و دستورالعمل دارد', () => {
  const sc = D.test.config.scale;
  assert.strictEqual(sc.options.length, 5, 'گزینه‌ها: ' + sc.options.length);
  const labels = sc.options.map((o) => o.label);
  assert.deepStrictEqual(labels, ['شدیداً مخالفم', 'مخالفم', 'نظری ندارم', 'موافقم', 'بشدت موافقم']);
  assert.deepStrictEqual(sc.options.map((o) => o.v), [0, 1, 2, 3, 4]);
  for (const o of sc.options) assert.ok(o.short && o.color && /^#[0-9a-f]{6}$/i.test(o.color), 'گزینه کامل: ' + JSON.stringify(o));
  assert.ok(/[\u0600-\u06FF]/.test(sc.instruction), 'دستورالعمل فارسی');
});

test('defs: سوالات دقت ساده (قابل پاسخ برای کودک ۱۰ ساله) و دارای پاسخ درست‌اند', () => {
  const att = D.items.filter((i) => i.kind === 'attention');
  for (const a of att) {
    assert.ok(a.expect >= 0 && a.expect <= 4, 'expect: ' + a.code + ' = ' + a.expect);
    assert.ok(a.text.length < 120, 'سوال دقت باید کوتاه و ساده باشد: ' + a.code);
    assert.ok(/[\u0600-\u06FF]/.test(a.text));
  }
  assert.deepStrictEqual(att.map((a) => a.expect), [3, 0, 2], 'پاسخ‌های درست ثابت‌اند');
});

test('defs: دروغ‌سنج‌ها ترکیبی از آیتم کمال‌گرا و متواضع‌اند', () => {
  const sd = D.items.filter((i) => i.kind === 'validity_sd');
  assert.ok(sd.filter((i) => i.reverse === 1).length >= 4, ' آیتم معکوس (متواضعانه) کافی است');
  assert.ok(sd.filter((i) => i.reverse === 0).length >= 5, 'آیتم کمال‌گرا کافی است');
  for (const i of sd) assert.ok(i.text.length > 10);
});

test('defs: هنجارها با دامنه‌ها و آستانه‌های روایی هم‌خوان‌اند', () => {
  const n = D.test.config.norms;
  assert.deepStrictEqual(Object.keys(n.domains), DOMAINS);
  assert.strictEqual(n.bands.length, 5);
  const codes = n.bands.map((b) => b.code);
  assert.deepStrictEqual(codes, ['VL', 'L', 'AV', 'H', 'VH']);
  for (const key of ['attention_max_fails', 'inf_warn', 'inf_reject', 'acq_warn', 'sd_warn', 'sd_reject', 'rt_floor_ms', 'ptr_run']) {
    assert.ok(typeof n.validity[key] === 'number', 'آستانه ' + key);
  }
  assert.ok(n.validity.inf_warn < n.validity.inf_reject, 'ترتیب آستانه‌ها');
  assert.ok(n.validity.sd_warn < n.validity.sd_reject);
  // پوشش پیوسته باندها
  for (let i = 1; i < n.bands.length; i++) assert.ok(n.bands[i].t_min > n.bands[i - 1].t_max - 0.6, 'شکاف در باندها: ' + i);
});

test('defs: فرم‌ها فقط به پارامترهای معتبر و کدهای موجود ارجاع می‌دهند', () => {
  const engine = D.test.config.engine;
  const adaptive = D.forms.filter((f) => f.mode === 'adaptive');
  const fixed = D.forms.filter((f) => f.mode === 'fixed');
  assert.ok(adaptive.length >= 3 && fixed.length >= 1);
  const ipip = D.items.filter((i) => i.source === 'ipip_marker' && i.kind === 'normal');
  assert.ok(ipip.length >= 60, 'آیتم نشان IPIP: ' + ipip.length);
  for (const f of D.forms) {
    assert.ok(f.code && f.name && /[\u0600-\u06FF]/.test(f.name), 'فرم: ' + f.code);
    assert.ok(['adaptive', 'fixed'].indexOf(f.mode) >= 0, 'حالت: ' + f.mode);
    assert.deepStrictEqual(f.pool.domains, DOMAINS, 'دامنه‌های استخر فرم ' + f.code);
    if (f.mode === 'adaptive') {
      assert.ok(f.params.target_se_t > 0 && f.params.target_se_t <= engine.target_se_t + 2, 'target_se_t: ' + f.params.target_se_t);
      assert.ok(f.params.min_items_per_domain >= 5 && f.params.min_items_per_domain <= 25, 'min_items: ' + f.params.min_items_per_domain);
      assert.ok(f.params.max_items_per_domain > f.params.min_items_per_domain, 'max > min');
      assert.ok(f.params.expected_items >= f.params.min_items_per_domain * 5, 'تعداد مورد انتظار: ' + f.params.expected_items);
      assert.ok(f.params.expected_items <= 250, 'فرم تطبیقی نباید از بانک بیشتر باشد');
    } else {
      assert.strictEqual(f.params.fixed_source, 'ipip_marker');
      assert.ok(f.params.per_domain * 5 >= 50, 'فرم ثابت حداقل ۵۰ سوال');
      // استخر نشان به‌تنهایی کافی نیست → موتور با fixedPool از بقیه بانک تکمیل می‌کند
      const engine = require('../server/services/adaptive');
      const { bank } = require('./helpers/bank');
      const B = bank();
      const byD = {};
      for (const d of DOMAINS) byD[d] = B.domains[d];
      const order = engine.buildFixedOrder(engine.fixedPool(byD, f.params.per_domain, 'ipip_marker'));
      assert.strictEqual(order.length, f.params.per_domain * 5, 'فرم ' + f.code + ' باید ' + (f.params.per_domain * 5) + ' سوال داشته باشد، نه ' + order.length);
      assert.strictEqual(new Set(order).size, order.length, 'کد تکراری در فرم ثابت');
      const markers = order.filter((c) => B.byCode[c].source === 'ipip_marker').length;
      assert.ok(markers >= ipip.length, 'اولویت با نشان‌ها: ' + markers + '/' + ipip.length);
      let dup = 0;
      for (let i = 1; i < order.length; i++) if (order[i][0] === order[i - 1][0]) dup++;
      assert.strictEqual(dup, 0, 'ترتیب فرم ثابت نباید دامنه تکراری پیاپی داشته باشد');
    }
  }
  // فرم‌ها منحصربه‌فرد
  assert.strictEqual(new Set(D.forms.map((f) => f.code)).size, D.forms.length);
});

test('defs: بسته‌های اشتراک: سقف آزمون و مشتری و فرم‌های مجاز', () => {
  const formCodes = D.forms.map((f) => f.code);
  let prev = 0;
  for (const p of D.packages) {
    assert.ok(p.max_assessments > prev, 'پلکان قیمت/سقف: ' + p.code); prev = p.max_assessments;
    assert.ok(p.max_clients > 0 && p.max_staff > 0 && p.duration_days >= 30);
    assert.ok(p.price > 0 && typeof p.name === 'string');
    for (const c of p.features.forms) assert.ok(formCodes.indexOf(c) >= 0, 'فرم ناشناخته ' + c + ' در بسته ' + p.code);
  }
  assert.strictEqual(new Set(D.packages.map((p) => p.code)).size, D.packages.length);
});

test('defs: تفسیرها برای همه دامنه‌ها/خرده‌مقیاس‌ها و هر پنج باند موجود است', () => {
  const I = DATA.interpretation();
  for (const d of DOMAINS) {
    assert.ok(I.domains[d], 'تفسیر دامنه ' + d);
    assert.ok(I.domains[d].title && I.domains[d].definition, 'عنوان و تعریف دامنه ' + d);
    for (const b of ['VL', 'L', 'AV', 'H', 'VH']) {
      assert.ok(I.domains[d].bands[b], 'باند ' + b + ' دامنه ' + d);
      assert.ok(/[\u0600-\u06FF]/.test(I.domains[d].bands[b].headline), 'هدلاین فارسی ' + d + '/' + b);
    }
  }
  const facetKeys = Object.keys(D.facetNames);
  const interpFacets = Object.keys(I.facets);
  for (const k of facetKeys) assert.ok(interpFacets.indexOf(k) >= 0, 'تفسیر خرده‌مقیاس ' + k + ' نیست');
  assert.ok(Array.isArray(I.combos) || Object.keys(I.combos).length > 0, 'ترکیب‌ها');
});

test('defs: زیرعنوان و عنوان آزمون فارسی و با ارقام فارسی است', () => {
  assert.ok(/[\u0600-\u06FF]/.test(D.test.title));
  assert.ok(!/[0-9]/.test(D.test.subtitle), 'رقم لاتین در زیرعنوان: ' + D.test.subtitle);
  assert.ok(D.test.subtitle.includes('بانک ۲۵۰ آیتمی'), D.test.subtitle);
  assert.strictEqual(D.test.lang, 'fa');
  assert.strictEqual(D.test.code, 'NEO5-FA');
});

test('buildItems: فراخوانی مکرر خروجی یکسان می‌دهد (no state leak)', () => {
  const a = DATA.buildItems();
  const b = DATA.buildItems();
  assert.strictEqual(a.length, b.length);
  assert.deepStrictEqual(a.map((x) => x.code), b.map((x) => x.code));
  assert.deepStrictEqual(a[0], b[0]);
});

test('expandTuple: منبع و وضعيت را نرمال می‌کند', () => {
  const it = DATA.expandTuple(['X1', 'X1', 1, '1.4', '-0.2', 'متن نمونه سوال', 'راهنما', 'ipip', 'p1'], 'N');
  assert.strictEqual(it.source, 'ipip_marker');
  assert.strictEqual(it.reverse, 1);
  assert.strictEqual(it.a, 1.4);
  assert.strictEqual(it.b, -0.2);
  assert.strictEqual(it.hint, 'راهنما');
  assert.strictEqual(it.pair_id, 'p1');
  assert.strictEqual(it.status, 'active');
  const it2 = DATA.expandTuple(['X2', '', 0, '', '', 'متن دیگر'], 'E');
  assert.strictEqual(it2.facet, null);
  assert.strictEqual(it2.a, 1);
  assert.strictEqual(it2.b, 0);
  assert.strictEqual(it2.source, 'supplemental');
  assert.strictEqual(it2.hint, null);
});
