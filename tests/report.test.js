'use strict';
const test = require('node:test');
const assert = require('node:assert');
const scoring = require('../server/services/scoring');
const validity = require('../server/services/validity');
const report = require('../server/services/report');
const { bank: mkBank, humanAnswers } = require('./helpers/bank');
const B = mkBank();

// ---------- ۳) گزارش: ساخت و رندر ----------
function makeSession(seed = 3) {
  const asked = humanAnswers(B, { N: 0.8, E: -0.6, O: 0.4, A: -0.2, C: 0.9 }, 22, seed, { attention: 'correct', sd: 'honest' });
  const scores = scoring.score(B, asked, { norms: B.norms, engine: B.engine });
  const val = validity.check(B, asked, { norms: B.norms, scores });
  return {
    scores, validity: val, asked, form_code: 'adaptive', mode: 'adaptive', token: 'tst9q2',
    submitted_at: '2026-05-18 10:42:00', started_at: '2026-05-18 09:58:00',
  };
}
const OPTS = {
  center: { name: 'مرکز مشاوره راز', code: 'CTR01', city: 'تهران' },
  client: { first_name: 'نگار', last_name: 'مرادی', code: 'CL-14', national_id_last4: '8951', gender: 'f', dob: '1994-07-22' },
  test: { title: 'پرسش‌نامه پنج عامل بزرگ شخصیت (اقتباس فارسی)' },
  reportCode: 'R843VP59',
};

test('report.build: بسته کامل بخش‌ها', () => {
  const s = makeSession();
  const r = report.build(s, OPTS);
  for (const k of ['meta', 'identity', 'validity', 'table', 'facets', 'narrative', 'combos', 'summary', 'recommendations', 'technical', 'items']) {
    assert.ok(r[k] !== undefined, 'بخش ' + k + ' در گزارش نیست');
  }
  assert.strictEqual(r.meta.report_code, 'R843VP59');
  const id = r.identity;
  assert.strictEqual(id.client_name, 'نگار مرادی');
  assert.strictEqual(id.center_name, 'مرکز مشاوره راز');
  assert.strictEqual(id.gender, 'زن');
  assert.strictEqual(id.national_masked, '*****8951', 'کد ملی فقط ۴ رقم آخر');
  assert.strictEqual(id.items_count, s.asked.length);
  assert.strictEqual(id.mode_label, 'فرم تطبیقی هوشمند');
  assert.ok(id.age >= 30 && id.age <= 33, 'سن: ' + id.age);
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(String(id.date_jalali)), 'تاریخ جلالی: ' + id.date_jalali);
  assert.strictEqual(id.session_code, 'TST9Q2');
  assert.ok(id.time_min >= 30 && id.time_min <= 60, 'زمان اجرا: ' + id.time_min);
  assert.ok(!('national_id' in id) && !String(JSON.stringify(id)).includes('0013547895'), 'کد ملی کامل در گزارش نیست');
});

test('report.build: جدول پنج دامنه با باند و بازه اطمینان', () => {
  const r = report.build(makeSession(), OPTS);
  assert.strictEqual(r.table.length, 5);
  assert.deepStrictEqual(r.table.map((x) => x.code), ['N', 'E', 'O', 'A', 'C']);
  for (const x of r.table) {
    assert.ok(x.label && /[\u0600-\u06FF]/.test(x.label), 'برچسب فارسی ' + x.code);
    assert.ok(x.band_label && /[\u0600-\u06FF]/.test(x.band_label), 'باند فارسی ' + x.code);
    assert.ok(x.T >= 1 && x.T <= 99);
    assert.ok(Array.isArray(x.ci) && x.ci[0] <= x.T && x.ci[1] >= x.T, 'CI ' + x.code);
    assert.ok(x.se > 0);
  }
  // جهت‌دهی: C بالا (θ=0.9) باید از E (θ=-0.6) بیشتر باشد
  const T = {};
  for (const x of r.table) T[x.code] = x.T;
  assert.ok(T.C > T.E, 'C ' + T.C + ' > E ' + T.E);
  assert.ok(T.N > T.E, 'N ' + T.N + ' > E ' + T.E);
});

test('report.build: متن‌های تفسیری فارسی برای پنج دامنه', () => {
  const r = report.build(makeSession(), OPTS);
  assert.strictEqual(r.narrative.length, 5, 'تعداد روایت‌ها: ' + r.narrative.length);
  assert.deepStrictEqual(r.narrative.map((n) => n.code), ['N', 'E', 'O', 'A', 'C']);
  for (const n of r.narrative) {
    assert.ok(n.label && /[\u0600-\u06FF]/.test(n.label), 'برچسب دامنه: ' + n.code);
    assert.ok(n.definition && /[\u0600-\u06FF]/.test(n.definition), 'تعریف دامنه ' + n.code);
    assert.ok(n.headline && /[\u0600-\u06FF]/.test(n.headline), 'تیتر باند ' + n.code + ': ' + JSON.stringify(n).slice(0, 90));
    assert.ok(n.summary && /[\u0600-\u06FF]/.test(n.summary), 'توصیف باند ' + n.code);
    assert.ok(Array.isArray(n.strengths) && n.strengths.length >= 1, 'نکات مثبت ' + n.code);
    assert.ok(Array.isArray(n.tips) && n.tips.length >= 1, 'راهنماها ' + n.code);
    assert.ok(typeof n.relationships === 'string' && n.relationships.length > 10, 'روابط ' + n.code);
    assert.ok(typeof n.work === 'string' && n.work.length > 10, 'کار ' + n.code);
    assert.ok(typeof n.clinical === 'string' && n.clinical.length > 10, 'یادداشت بالینی ' + n.code);
    assert.ok(Array.isArray(n.facets), 'خرده‌مقیاس‌های شاخص ' + n.code);
    for (const f of n.facets) assert.ok(f.text && f.code && (f.direction === 'high' || f.direction === 'low'), 'جزئیات خرده: ' + JSON.stringify(f).slice(0, 70));
  }
  assert.ok(r.summary && /[\u0600-\u06FF]/.test(r.summary), 'خلاصه فارسی');
  assert.ok(r.recommendations.length >= 2, 'توصیه‌ها: ' + r.recommendations.length);
  assert.ok(r.recommendations.some((x) => x.text.includes('بازخورد')), 'حداقل یک توصیه درباره جلسه بازخورد');
  assert.ok(r.recommendations.some((x) => x.text.includes('بازنگری')), 'حداقل یک توصیه درباره بازسنجی');
  for (const x of r.recommendations) {
    assert.ok(/[\u0600-\u06FF]/.test(x.text), 'توصیه فارسی: ' + JSON.stringify(x).slice(0, 80));
    assert.ok(['low', 'med', 'high'].indexOf(x.p) >= 0, 'اولویت توصیه: ' + x.p);
  }
  for (const x of r.facets) assert.ok(x.band_label && /[\u0600-\u06FF]/.test(x.band_label), 'باند فارسی خرده ' + x.code);
});

test('report.build: ستون فنی برای روان‌سنج + ضمیمه پاسخ‌نامه', () => {
  const r = report.build(makeSession(), OPTS);
  assert.ok(r.technical.norms_version, 'نسخه هنجار: ' + r.technical.norms_version);
  assert.strictEqual(r.technical.stop_reasons.length, 5, 'دلیل توقف هر پنج دامنه');
  for (const x of r.technical.stop_reasons) assert.ok(x.n > 0 && ['precision', 'max_items'].indexOf(x.reason) >= 0, 'دلیل توقف: ' + JSON.stringify(x));
  assert.ok(/[\u0600-\u06FF]/.test(r.technical.disclaimer), 'سلب مسئولیت فارسی');
  assert.ok(r.technical.generated_at && /^\d{4}-\d{2}-\d{2} /.test(r.technical.generated_at), 'زمان تولید: ' + r.technical.generated_at);
  assert.ok(Array.isArray(r.technical.proctor) || typeof r.technical.proctor === 'object');
  assert.strictEqual(r.items.length, r.identity.items_count, 'ضمیمه پاسخ‌نامه کامل است');
  const first = r.items[0];
  assert.ok(first.code && first.option !== undefined && first.keyed !== undefined, 'رکور پاسخ: ' + JSON.stringify(first));
  assert.ok(r.validity.indices.ATT, 'شاخص‌های روایی در گزارش');
  assert.ok(typeof r.validity.verdict_label === 'string');
});

test('report.build: جلسه ناقص/بدون نمره → کرش نمی‌کند', () => {
  const r = report.build({}, {});
  assert.ok(r && r.meta && r.table);
  assert.ok(r.recommendations.length >= 2, 'حتی بدون داده، توصیه‌های عمومی صادر می‌شود');
  assert.strictEqual(r.table.length, 0);
  assert.strictEqual(r.items.length, 0);
  assert.strictEqual(r.validity.verdict, 'ok');
  assert.ok(r.summary, 'خلاصه برای وضعیت خالی');
  assert.strictEqual(r.narrative.length, 0);
  const html = report.renderHtml(r, {});
  assert.ok(html.length > 1000, 'رندر در وضعیت خالی هم کار می‌کند: ' + html.length);
});

test('report.build: فرم ثابت → برچسب درست حالت', () => {
  const s = makeSession(4);
  s.mode = 'fixed';
  s.form_code = 'classic-70';
  const r = report.build(s, OPTS);
  assert.strictEqual(r.identity.mode_label, 'فرم ثابت');
  assert.strictEqual(r.identity.form, 'classic-70');
});

test('report.build: ستون answers خالی → ضمیمه از asked پر می‌شود (باگ واقعی که رفع شد)', () => {
  const s = makeSession(12);
  s.answers = [];                       // همان چیزی که در دیتابیس جلسه خالی است
  const r = report.build(s, OPTS);
  assert.ok(r.items.length >= 100, 'ضمیمه نباید خالی بماند: ' + r.items.length);
  assert.strictEqual(r.items.length, s.asked.length);
  // اگر answers پر بود، همان اولویت دارد (چون متن و گزینه را هم دارد)
  s.answers = s.asked.map((a) => Object.assign({}, a, { text: B.byCode[a.code].text, option_label: 'موافقم' }));
  const r2 = report.build(s, OPTS);
  assert.strictEqual(r2.items.length, s.answers.length);
  assert.ok(r2.items[0].text && r2.items[0].option_label, 'متن و برچسب گزینه از answers می‌آید');
});

test('renderHtml: صفحه کامل، راست‌به‌چپ، و بدون اسکریپت خارجی', () => {
  const r = report.build(makeSession(6), OPTS);
  const html = report.renderHtml(r, { title: 'گزارش' });
  assert.ok(html.length > 5000, 'حجم HTML: ' + html.length);
  assert.ok(/<!DOCTYPE html>/i.test(html), 'ساختار HTML');
  assert.ok(/dir=["']rtl["']/.test(html), 'rtl');
  assert.ok(/lang=["']fa["']/.test(html), 'lang=fa');
  assert.ok(html.includes('R843VP59'), 'کد گزارش در صفحه');
  assert.ok(html.includes('نگار مرادی'), 'نام مراجع');
  assert.ok(!/<script\b/i.test(html), 'گزارش نباید اسکریپت داشته باشد');
  assert.ok(!/src=["']https?:/i.test(html), 'بدون منبع بیرونی (چاپ/آفلاین)');
  assert.ok(!/[぀-ヿ가-힣]/.test(html), 'بدون نویسه CJK');
  assert.ok(!/undefined|NaN|\[object Object\]/.test(html), 'بدون نشت مقدار ناشناخته');
});

test('renderHtml: کد HTML مراجع فرار می‌شود (XSS ایمن)', () => {
  const r = report.build(makeSession(7), Object.assign({}, OPTS, { client: { first_name: '<img src=x onerror=alert(1)>', last_name: 'م' } }));
  const html = report.renderHtml(r, {});
  assert.ok(!html.includes('<img src=x'), 'برچسب خام نباید تزریق شود');
  assert.ok(html.includes('&lt;img'), 'فرار کاراکتر ویژه');
});

test('report.radar: نمودار SVG با پنج رأس', () => {
  const r = report.build(makeSession(8), OPTS);
  const svg = report.radar(r.table);
  assert.ok(/<svg[\s>]/.test(svg), 'خروجی SVG است');
  assert.ok((svg.match(/<text/g) || []).length >= 5, 'برچسب دامنه‌ها در نمودار');
  assert.ok(/<polygon[^>]*class="area"/.test(svg), 'چندضلعی داده در رادار');
  assert.strictEqual((svg.match(/class="ring"/g) || []).length, 3, 'حلقه‌های مرجع');
  assert.strictEqual((svg.match(/class="spoke"/g) || []).length, 5, 'پرتوها');
  assert.strictEqual((svg.match(/<circle/g) || []).length, 5, 'نقاط پنج دامنه');
  assert.ok(svg.includes('aria-label="نمودار پنج عامل"'), 'برچسب دسترس‌پذیری');
});

test('BAND_LABEL و DOMAIN_LABEL کامل و فارسی‌اند', () => {
  for (const b of ['VL', 'L', 'AV', 'H', 'VH']) {
    assert.ok(report.BAND_LABEL[b], 'برچسب باند ' + b);
    assert.ok(/[\u0600-\u06FF]/.test(report.BAND_LABEL[b]));
  }
  for (const d of ['N', 'E', 'O', 'A', 'C']) {
    assert.ok(report.DOMAIN_LABEL[d], 'برچسب دامنه ' + d);
    assert.ok(/[\u0600-\u06FF]/.test(report.DOMAIN_LABEL[d]));
  }
});
