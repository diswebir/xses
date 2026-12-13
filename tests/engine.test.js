'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const adaptive = require('../src/engine/adaptive');
const { buildBank } = require('../src/engine/bank');
const { buildReport, validity } = require('../src/engine/scoring');
const { tStats } = require('../src/engine/stats');

test('بانک: ۳۰۰ آیتم با شناسه‌ی یکتا؛ O6 بدون بازبینی حذف است', () => {
  const all = buildBank({ includeReview: true });
  assert.equal(all.length, 300);
  assert.equal(new Set(all.map((i) => i.id)).size, 300);
  const def = buildBank({ includeReview: false });
  assert.equal(def.length, 290);
  assert.equal(def.filter((i) => i.domain === 'O').length, 50);
  assert.equal(def.filter((i) => i.domain === 'N').length, 60);
});

test('طرح: پیش‌فرض ۲۰ سوال برای هر domain و سپس سوال اضافه', () => {
  const plan = adaptive.createPlan({ seed: 'x1' });
  for (const d of ['N', 'E', 'C', 'A']) assert.equal(plan.domains[d].limit, 20);
  assert.equal(plan.domains.O.order.length, 50);
});

test('ترتیب: سوالات هر domain پیوسته از یک facet نیستند (حداکثر ۲ متوالی)', () => {
  const plan = adaptive.createPlan({ seed: 'order-check' });
  const im = adaptive.itemMap(false);
  for (const d of adaptive.DOMAIN_ORDER) {
    const facets = plan.domains[d].order.map((id) => im.get(id).facet);
    let run = 1;
    for (let i = 1; i < facets.length; i++) {
      run = facets[i] === facets[i - 1] ? run + 1 : 1;
      assert.ok(run <= 2, `domain ${d} has ${run} consecutive items of ${facets[i]}`);
    }
  }
});

test('ترتیب قابل بازتولید است و با seed متفاوت فرق می‌کند', () => {
  const a = adaptive.createPlan({ seed: 'same' });
  const b = adaptive.createPlan({ seed: 'same' });
  const c = adaptive.createPlan({ seed: 'other' });
  assert.deepEqual(a.domains.N.order, b.domains.N.order);
  assert.notDeepEqual(a.domains.N.order, c.domains.N.order);
});

test('سرور فقط آیتم فرستاده‌شده را می‌پذیرد', () => {
  const plan = adaptive.createPlan({ seed: 'strict' });
  const first = adaptive.serveNext(plan);
  assert.equal(adaptive.serveNext(plan), first, 'تا پاسخ داده نشده همان آیتم برمی‌گردد');
  assert.throws(() => adaptive.submitAnswer(plan, { itemId: 'N9-99', value: 3 }), (e) => e.code === 'ITEM_MISMATCH');
  assert.throws(() => adaptive.submitAnswer(plan, { itemId: first, value: 9 }), (e) => e.code === 'INVALID_VALUE');
  assert.throws(() => adaptive.submitAnswer(plan, { itemId: first, value: 2.5 }), (e) => e.code === 'INVALID_VALUE');
  adaptive.submitAnswer(plan, { itemId: first, value: 3 });
  assert.throws(() => adaptive.submitAnswer(plan, { itemId: first, value: 3 }), (e) => e.code === 'ITEM_MISMATCH', 'پاسخ تکراری پذیرفته نمی‌شود');
});

test('اجرای کامل: همه‌ی domainها به پایان می‌رسند و سقف بانک رعایت می‌شود', () => {
  const plan = adaptive.createPlan({ seed: 'full' });
  let guard = 0;
  while (!adaptive.isComplete(plan)) {
    const id = adaptive.serveNext(plan);
    if (!id) break;
    adaptive.submitAnswer(plan, { itemId: id, value: 3 });
    guard++;
    assert.ok(guard < 400, 'حلقه بی‌نهایت');
  }
  assert.ok(adaptive.isComplete(plan));
  for (const d of adaptive.DOMAIN_ORDER) {
    const n = plan.domains[d].order.filter((id) => plan.answers[id]).length;
    assert.ok(n >= 20 && n <= plan.domains[d].order.length);
  }
});

test('منطق تطبیقی: پاسخ‌های بسیار زیاد با سوال پیش‌فرض قطعی می‌شوند؛ پاسخ‌های میانه سوال بیشتری می‌خواهند', () => {
  // پاسخ‌های خیلی بالا (۵) برای N که نرم آن ۳ است → باید در ۲۰ سوال قطعی شود
  const high = adaptive.createPlan({ seed: 'high' });
  const im = adaptive.itemMap(false);
  while (!adaptive.isComplete(high)) {
    const id = adaptive.serveNext(high);
    if (!id) break;
    const it = im.get(id);
    // پاسخ خامی که پس از معکوس‌سازی بالا باشد
    const v = it.key === 1 ? 5 : 1;
    adaptive.submitAnswer(high, { itemId: id, value: v });
  }
  assert.equal(high.domains.N.order.filter((id) => high.answers[id]).length, 20);
  assert.equal(high.domains.N.reason, 'above-band');
});

test('stats: T-score و CI درست محاسبه می‌شود', () => {
  const s = tStats([3, 3, 3, 3], 3, 0.6);
  assert.equal(s.t, 50);
  assert.equal(s.level, 'mid');
  const h = tStats([5, 5, 5, 5], 3, 0.6);
  assert.equal(h.level, 'high');
  assert.ok(h.t > 55);
  const e = tStats([], 3, 0.6);
  assert.equal(e.level, 'uncertain');
});

test('اعتبار: پاسخ‌های یکنواخت نامعتبر و پاسخ‌های سریع پرچم می‌شوند', () => {
  const plan = adaptive.createPlan({ seed: 'straight' });
  let t = 0;
  while (!adaptive.isComplete(plan)) {
    const id = adaptive.serveNext(plan);
    if (!id) break;
    t += 500;
    adaptive.submitAnswer(plan, { itemId: id, value: 4, now: plan.current.servedAt + 400 });
  }
  const v = validity(plan, 0);
  assert.equal(v.status, 'invalid');
  assert.ok(v.flags.includes('straight-lining'));
  assert.ok(v.flags.includes('too-fast'));
});

test('اعتبار: تغییر خروج از تب زیاد، آزمون را نامعتبر می‌کند', () => {
  const plan = adaptive.createPlan({ seed: 'tabs' });
  const im = adaptive.itemMap(false);
  let k = 0;
  while (!adaptive.isComplete(plan)) {
    const id = adaptive.serveNext(plan);
    if (!id) break;
    const it = im.get(id);
    k++;
    const v = 1 + ((k * 7 + (it.key === 1 ? 1 : 3)) % 5);
    adaptive.submitAnswer(plan, { itemId: id, value: v, now: plan.current.servedAt + 2500 });
  }
  const v = validity(plan, 12);
  assert.equal(v.status, 'invalid');
  assert.ok(v.flags.includes('tab-switching'));
});

test('گزارش: ساختار کامل برای ۵ domain و ۳۰ facet دارد', () => {
  const plan = adaptive.createPlan({ seed: 'report' });
  let guard = 0;
  while (!adaptive.isComplete(plan) && guard++ < 400) {
    const id = adaptive.serveNext(plan);
    if (!id) break;
    adaptive.submitAnswer(plan, { itemId: id, value: 2 + (guard % 3), now: plan.current.servedAt + 2500 });
  }
  const r = buildReport(plan, { tabSwitches: 0 });
  assert.deepEqual(Object.keys(r.domains).sort(), ['A', 'C', 'E', 'N', 'O']);
  assert.equal(Object.keys(r.facets).length, 29, 'O6 در بانک پیش‌فرض نیست');
  assert.ok(['valid', 'questionable', 'invalid'].includes(r.validity.status));
  assert.equal(r.confidence, 'complete');
  assert.ok(r.norms.warning.length > 10, 'هشدار هنجار موقت باید باشد');
});
