'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { ExamEngine, DEFAULT_SETTINGS } = require('../src/services/exam/engine');
const { questionRows } = require('../src/services/exam/loader');
const { computeScores, toT, levelOf } = require('../src/services/exam/scoring');
const { buildNarrative } = require('../src/services/exam/narrative');
const domains = require('../src/content/neo-pir/domains');

function makeItems() {
  return questionRows().map((r, i) => ({ ...r, id: i + 1 }));
}

/**
 * شبیه‌سازی کامل آزمون تطبیقی — دقیقاً مثل مسیر واقعی:
 * createPlan → nextItem → پاسخ → isComplete
 */
function simulate({ pattern = 'middle', seed = 42 } = {}) {
  const items = makeItems();
  const engine = new ExamEngine({ exam: { code: 'NEO-PIR' }, items, settings: DEFAULT_SETTINGS });
  const { plan } = engine.createPlan({ seed });
  const qmap = new Map(items.map((x) => [x.id, x]));
  const responses = [];

  for (let guard = 0; guard < 400; guard++) {
    const state = { plan, responses };
    const done = engine.isComplete(state);
    if (done.done) break;
    const next = engine.nextItem(state);
    if (!next) break;
    const it = qmap.get(next.question_id);
    if (responses.some((r) => r.question_id === it.id)) break; // محافظ
    let value;
    if (pattern === 'middle') value = 2;
    else if (pattern === 'high') value = it.reverse ? 0 : 4;
    else if (pattern === 'low') value = it.reverse ? 4 : 0;
    else value = (seed + responses.length * 7) % 5;
    responses.push({
      question_id: it.id,
      position: responses.length + 1,
      value,
      reaction_ms: 1500,
      facet_code: it.facet_code,
      role: it.role,
      reverse: it.reverse,
      validity_type: it.validity_type,
    });
  }

  const scores = computeScores({ questions: qmap, responses });
  return { plan, responses, scores, items, qmap };
}

test('مخزن سوالات: ۴۵۱ آیتم شامل ۲۴۰ استاندارد + ۱۸۰ بانک + ۳۱ اعتبارسنجی', () => {
  const rows = questionRows();
  assert.strictEqual(rows.length, 451);
  const std = rows.filter((r) => r.bank_origin === 'standard' && r.role === 'trait');
  const ext = rows.filter((r) => r.bank_origin !== 'standard' && r.role === 'trait');
  const val = rows.filter((r) => r.role === 'validity');
  assert.strictEqual(std.length, 240, 'سوالات استاندارد');
  assert.strictEqual(ext.length, 180, 'بانک گسترده');
  assert.strictEqual(val.length, 31, 'سوالات اعتبارسنجی');
  const byFacet = new Map();
  for (const r of std) byFacet.set(r.facet_code, (byFacet.get(r.facet_code) || 0) + 1);
  assert.strictEqual(byFacet.size, 30);
  for (const [f, n] of byFacet) assert.strictEqual(n, 8, `زیرمقیاس ${f}`);
});

test('آزمون تطبیقی: ۹۰ تا ۱۵۵ سوال، پوشش هر ۳۰ زیرمقیاس', () => {
  const { responses, scores } = simulate({ seed: 1 });
  assert.ok(responses.length >= 90, `طول آزمون ${responses.length} باید ≥ ۹۰ باشد`);
  assert.ok(responses.length <= 155, `طول آزمون ${responses.length} باید ≤ ۱۵۵ باشد`);
  const traitFacets = new Set(responses.filter((r) => r.role === 'trait').map((r) => r.facet_code));
  assert.strictEqual(traitFacets.size, 30);
  assert.strictEqual(scores.facets.length, 30);
});

test('عدم تکرار سوال و حداقل ۳ سوال از هر زیرمقیاس', () => {
  const { responses } = simulate({ seed: 7 });
  const ids = responses.map((r) => r.question_id);
  assert.strictEqual(new Set(ids).size, ids.length, 'سوال تکراری نباید باشد');
  const counts = new Map();
  for (const r of responses.filter((x) => x.role === 'trait')) counts.set(r.facet_code, (counts.get(r.facet_code) || 0) + 1);
  for (const [f, n] of counts) assert.ok(n >= 3, `زیرمقیاس ${f} فقط ${n} سوال`);
});

test('جلوگیری از پرسیدن متوالی سوالات یک زیرمقیاس', () => {
  const { responses } = simulate({ seed: 3 });
  const plan = responses.filter((r) => r.role === 'trait');
  let maxRun = 1;
  let run = 1;
  for (let i = 1; i < plan.length; i++) {
    if (plan[i].facet_code === plan[i - 1].facet_code) {
      run++;
      maxRun = Math.max(maxRun, run);
    } else run = 1;
  }
  assert.ok(maxRun <= 2, `بیشترین تکرار متوالی ${maxRun}`);
});

test('سوالات اعتبارسنجی در آزمون گنجانده می‌شوند', () => {
  const { responses } = simulate({ seed: 5 });
  const val = responses.filter((r) => r.role === 'validity');
  assert.ok(val.length >= 8 && val.length <= 16, `تعداد اعتبارسنجی ${val.length}`);
});

test('نمره‌گذاری: T-score برای پاسخ‌های میانه حدود ۵۰', () => {
  const { scores } = simulate({ pattern: 'middle' });
  assert.strictEqual(scores.domains.length, 5);
  assert.strictEqual(scores.facets.length, 30);
  for (const d of scores.domains) {
    assert.ok(Number.isFinite(d.T), `T نامعتبر برای ${d.code}`);
    assert.ok(d.T > 20 && d.T < 80, `T خارج از بازه: ${d.code}=${d.T}`);
  }
});

test('نمره‌گذاری: جهت‌داری کلید معکوس درست است', () => {
  const high = simulate({ pattern: 'high' }).scores;
  const low = simulate({ pattern: 'low' }).scores;
  // الگوی high = موافقت با گویه‌های مستقیم ⇒ N بالا (نوروتیسیزم)، C بالا، E بالا
  const nHigh = high.domains.find((d) => d.code === 'N').T;
  const nLow = low.domains.find((d) => d.code === 'N').T;
  assert.ok(nHigh > nLow, `پاسخ بالا ⇒ نوروتیسیزم بالاتر (${nHigh} > ${nLow})`);
  const cHigh = high.domains.find((d) => d.code === 'C').T;
  const cLow = low.domains.find((d) => d.code === 'C').T;
  assert.ok(cHigh > cLow, `پاسخ بالا ⇒ وظیفه‌شناسی بالاتر (${cHigh} > ${cLow})`);
});

test('توابع نمره‌گذاری پایه', () => {
  assert.strictEqual(levelOf(75).code, 'very_high');
  assert.strictEqual(levelOf(62).code, 'high');
  assert.strictEqual(levelOf(50).code, 'average');
  assert.strictEqual(levelOf(40).code, 'low');
  assert.strictEqual(levelOf(25).code, 'very_low');
  const t = toT(2, { mean: 2, sd: 0.8 });
  assert.ok(Math.abs(t.T - 50) < 0.01);
});

test('نمره‌گذاری: خروجی شامل اعتبارسنجی، خلاصه و پرچم‌هاست', () => {
  const { scores } = simulate({ pattern: 'random', seed: 99 });
  assert.ok(scores.validity);
  assert.ok(typeof scores.overallValid === 'boolean');
  assert.ok(Array.isArray(scores.validity.flags));
  assert.ok(scores.summary && Number.isFinite(scores.summary.answered));
});

test('روایت: ساختار گزارش کامل است', () => {
  const { scores } = simulate({ pattern: 'middle' });
  const nar = buildNarrative(scores, { fullName: 'آزمون تست' });
  assert.ok(nar.executive && Array.isArray(nar.executive.paragraphs) && nar.executive.paragraphs.length > 0);
  assert.strictEqual(nar.domains.length, 5);
  assert.ok(Array.isArray(nar.recommendations));
  assert.ok(Array.isArray(nar.limitations));
  assert.ok(nar.validity);
  for (const d of nar.domains) {
    assert.ok(d.narrative && d.narrative.length > 10, `متن دامنه ${d.code}`);
    assert.ok(Array.isArray(d.facets) && d.facets.length === 6);
  }
});

test('روایت: توصیه‌ها و محدودیت‌ها همیشه تولید می‌شوند', () => {
  for (const pattern of ['middle', 'high', 'low', 'random']) {
    const nar = buildNarrative(simulate({ pattern }).scores, {});
    assert.ok(nar.recommendations.length > 0, `توصیه برای ${pattern}`);
    assert.ok(nar.limitations.length > 0, `محدودیت برای ${pattern}`);
    assert.ok(nar.executive.paragraphs.length >= 2);
  }
});

test('پایداری: اجراهای متعدد با seedهای مختلف معتبرند', () => {
  for (const seed of [1, 17, 123, 999, 4242]) {
    const { responses, scores } = simulate({ pattern: 'middle', seed });
    assert.ok(responses.length >= 90 && responses.length <= 155, `seed ${seed}: ${responses.length}`);
    assert.strictEqual(scores.facets.length, 30);
  }
});

test('دامنه‌ها: ۵ عامل × ۶ زیرمقیاس تعریف شده', () => {
  assert.strictEqual(domains.length, 5);
  for (const d of domains) {
    assert.strictEqual(d.facets.length, 6, d.code);
    assert.ok(d.nameFa && d.nameFa.length > 2);
  }
});

test('یکپارچگی متن سوالات: فارسی، بدون تکرار', () => {
  const rows = questionRows();
  const texts = rows.map((r) => r.text_fa.trim());
  assert.strictEqual(new Set(texts).size, texts.length, 'متن سوال تکراری');
  for (const r of rows) {
    assert.ok(r.text_fa.trim().length >= 8, `سوال کوتاه: ${r.external_id}`);
    assert.ok(/[\u0600-\u06FF]/.test(r.text_fa), `سوال غیرفارسی: ${r.external_id}`);
  }
});

test('اعتبارسنجی: پاسخ‌دهی بی‌دقت (attention شکست) شناسایی می‌شود', () => {
  // پاسخ صفر به همه سوالات توجه ⇒ attention شکست
  const items = makeItems();
  const engine = new ExamEngine({ exam: {}, items, settings: DEFAULT_SETTINGS });
  const { plan } = engine.createPlan({ seed: 11 });
  const qmap = new Map(items.map((x) => [x.id, x]));
  const responses = [];
  for (const p of plan) {
    const it = qmap.get(p.question_id);
    const v = it.role === 'validity' ? 4 : 2; // attention: expected 0 ⇒ شکست
    responses.push({ question_id: it.id, value: v, reaction_ms: 500, position: responses.length + 1 });
  }
  const scores = computeScores({ questions: qmap, responses });
  assert.strictEqual(scores.overallValid, false);
  assert.strictEqual(scores.validity.attention.passed, false);
  assert.ok(scores.validity.flags.length > 0);
});

test('نقاط قوت هرگز زیرمقیاس روان‌رنجوری نیست و توصیه‌ها ساختارمند هستند', () => {
  const { computeScores } = require('../src/services/exam/scoring');
  const { buildNarrative } = require('../src/services/exam/narrative');
  const { ExamEngine, DEFAULT_SETTINGS } = require('../src/services/exam/engine');
  const { questionRows } = require('../src/services/exam/loader');

  const items = questionRows().map((r, i) => ({ ...r, id: i + 1 }));
  const qmap = new Map(items.map((q) => [q.id, q]));

  // پروفایل با روان‌رنجوری بسیار بالا و بقیه متوسط
  const engine = new ExamEngine({ exam: {}, items, settings: DEFAULT_SETTINGS });
  const { plan } = engine.createPlan({ seed: 99 });
  const rs = [];
  for (let g = 0; g < 400; g++) {
    const st = { plan, responses: rs };
    if (engine.isComplete(st).done) break;
    const n = engine.nextItem(st);
    if (!n) break;
    const it = qmap.get(n.question_id);
    let v = 2;
    if (it.domain_code === 'N') v = it.reverse ? 0 : 4; // پاسخ‌هایی که N را بالا می‌برند
    if (it.role === 'validity') v = it.expected_value != null ? Number(it.expected_value) : 1;
    rs.push({ question_id: it.id, value: v, position: rs.length + 1, facet_code: it.facet_code, role: it.role, reverse: it.reverse, validity_type: it.validity_type });
  }
  const scores = computeScores({ questions: qmap, responses: rs });
  const nar = buildNarrative(scores, { fullName: 'آزمون' });

  const nStrengths = (scores.strengths || []).filter((x) => x.domainFa === 'روان‌رنجوری');
  assert.deepStrictEqual(nStrengths, [], 'زیرمقیاس روان‌رنجوری نباید نقطه قوت باشد');
  assert.ok(scores.challenges.some((x) => x.domainFa === 'روان‌رنجوری'), 'N بالا باید در حوزه‌های نیازمند توجه بیاید');
  assert.ok(nar.recommendations.length > 0);
  for (const r of nar.recommendations) {
    assert.strictEqual(typeof r, 'object', 'توصیه باید ساختار {title,text} داشته باشد');
    assert.ok(r.title && r.text, 'عنوان و متن توصیه الزامی است');
  }
  assert.ok(nar.limitations.length >= 4, 'محدودیت‌ها شامل سلب مسئولیت بالینی است');
  assert.ok(!nar.recommendations.some((r) => /جای مصاحبه بالینی/.test(r.text)), 'سلب مسئولیت نباید در توصیه‌ها تکرار شود');
});
