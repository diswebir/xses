'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { BANK, FACETS, ATTENTION } = require('../src/items');
const { nextQuestion, computeResult, buildPlan, DEFAULTS } = require('../src/engine');

// پاسخ‌دهنده شبیه‌سازی‌شده با ترجیح ثابت به هر مؤلفه (برای تست همگرایی)
function simulate(seed, pref = () => 4, opts = {}) {
  const responses = [];
  for (let guard = 0; guard < 1000; guard++) {
    const q = nextQuestion(responses, seed, { ...DEFAULTS, ...opts });
    if (!q) break;
    let value;
    if (q.kind === 'attention') value = ATTENTION.find((a) => a.code === q.code).expected;
    else {
      const item = BANK.find((b) => b.code === q.code);
      const base = pref(item.facet);
      value = item.reverse ? 6 - base : base;
    }
    responses.push({ item_code: q.code, value, rt_ms: 3000 });
  }
  return responses;
}

test('بانک: ۳۰ مؤلفه × ۱۰ آیتم و کد یکتا', () => {
  assert.equal(FACETS.length, 30);
  assert.equal(BANK.length, 300);
  assert.equal(new Set(BANK.map((b) => b.code)).size, 300);
  for (const f of FACETS) assert.equal(f.items.length, 10);
});

test('ترتیب قطعی: همان seed همان ترتیب را می‌دهد', () => {
  const a = buildPlan('abc');
  const b = buildPlan('abc');
  assert.deepEqual(a, b);
  assert.notDeepEqual(buildPlan('abc').facetItems, buildPlan('xyz').facetItems);
});

test('پوشش: هیچ مؤلفه‌ای کمتر از حداقل آیتم نمی‌گیرد', () => {
  const r = simulate('seed-1', () => 3 + (Math.random() > 0.5 ? 1 : -1));
  const res = computeResult(r, 'seed-1');
  assert.equal(res.precision.complete, true);
  for (const f of res.facets) assert.ok(f.n >= DEFAULTS.minPerFacet, f.code);
});

test('درهم‌سازی: دو سؤال متوالی از یک مؤلفه نیستند (در حالت عادی)', () => {
  const r = simulate('seed-2');
  let same = 0;
  for (let i = 1; i < r.length; i++) {
    const a = BANK.find((b) => b.code === r[i - 1].item_code);
    const b = BANK.find((b) => b.code === r[i].item_code);
    if (a && b && a.facet === b.facet) same++;
  }
  assert.equal(same, 0);
});

test('توجه: سؤال کنترلی در فاصله‌های ثابت درج می‌شود', () => {
  const r = simulate('seed-3');
  const att = r.filter((x) => x.item_code.startsWith('ATT')).length;
  assert.ok(att >= 1);
  assert.equal(r[DEFAULTS.attentionEvery].item_code.startsWith('ATT'), true);
});

test('نمره‌گذاری معکوس: پاسخ ۵ روی آیتم معکوس = ۱ در مؤلفه', () => {
  const rev = BANK.find((b) => b.reverse);
  const res = computeResult([{ item_code: rev.code, value: 5 }], 's');
  const f = res.facets.find((x) => x.code === rev.facet);
  assert.equal(f.mean, 1);
});

test('تشخیص پاسخ یکنواخت و سریع', () => {
  const r = simulate('seed-4', () => 3).map((x) => ({ ...x, rt_ms: 300 }));
  const res = computeResult(r, 'seed-4');
  assert.equal(res.validity.status, 'invalid');
});

test('سطح T: پایین/متوسط/بالا', () => {
  const hi = computeResult(simulate('s5', () => 5), 's5');
  const lo = computeResult(simulate('s6', () => 1), 's6');
  assert.ok(hi.domains.every((d) => d.level === 'high' || d.level === 'mid'));
  assert.ok(lo.domains.every((d) => d.level === 'low' || d.level === 'mid'));
});
