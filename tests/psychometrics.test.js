'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../server/services/psychometrics');

test('شبکه تتای: کران، گام و صعودی بودن', () => {
  assert.ok(P.GRID.length >= 24, 'تعداد گره‌ها: ' + P.GRID.length);
  assert.ok(P.GRID[0] <= -3 && P.GRID[P.GRID.length - 1] >= 3);
  for (let i = 1; i < P.GRID.length; i++) assert.ok(P.GRID[i] > P.GRID[i - 1]);
  assert.strictEqual(P.STEP, 0.25);
});

test('itemProbs(a,b,θ): پنج احتمال در (۰,۱) با جمع ۱', () => {
  for (const th of [-3, -1, 0, 1, 3]) {
    const pr = P.itemProbs(1.2, 0.3, th);
    assert.strictEqual(pr.length, 5);
    const s = pr.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(s - 1) < 1e-6, 'جمع احتمالات در θ=' + th + ' → ' + s);
    for (const p of pr) assert.ok(p > 0 && p < 1);
  }
});

test('itemProbs: احتمال گزینه بالاتر با افزایش θ زیاد می‌شود (کلید مستقیم)', () => {
  let prev = -1;
  for (const th of P.GRID) {
    const pr = P.itemProbs(1.3, 0, th);
    assert.ok(pr[4] >= prev - 1e-9, 'P(کاملاً موافق) باید صعودی باشد');
    prev = pr[4];
  }
});

test('itemProbs: آیتم معکوس‌شده (۴−k) رفتار قرینه دارد', () => {
  const hi = P.itemProbs(1.2, 0, 2);
  const lo = P.itemProbs(1.2, 0, -2);
  assert.ok(hi[4] > hi[0]);
  assert.ok(lo[0] > lo[4]);
});

test('itemInfo: مثبت و بیشینه نزدیک سختی آیتم', () => {
  const a = 1.4, b = 0.5;
  const atB = P.itemInfo(a, b, b);
  assert.ok(atB > 0);
  for (const th of P.GRID) assert.ok(P.itemInfo(a, b, th) > 0, 'اطلاعات همیشه مثبت: θ=' + th);
  assert.ok(atB > P.itemInfo(a, b, b + 2.5), 'اطلاعات در θ≈b بیشینه است');
  assert.ok(P.itemInfo(2.0, 0, 0) > P.itemInfo(0.6, 0, 0), 'تفکیک بالاتر → اطلاعات بیشتر');
});

test('prior/stats: پیشین نرمال استاندارد', () => {
  const pr = P.prior(0, 1);
  assert.strictEqual(pr.length, P.GRID.length);
  assert.ok(Math.abs(pr.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  const st = P.stats(pr);
  assert.ok(Math.abs(st.mean) < 0.05, 'میانگین پیشین: ' + st.mean);
  assert.ok(Math.abs(st.sd - 1) < 0.1, 'انحراف معیار پیشین: ' + st.sd);
});

test('update: پاسخ موافق θ و پاسخ مخالف θ را پایین می‌برد؛ واریانس کم می‌شود', () => {
  const pr = P.prior(0, 1);
  const hi = P.stats(P.update(pr, 1.2, 0, 4));
  const lo = P.stats(P.update(pr, 1.2, 0, 0));
  const mid = P.stats(P.update(pr, 1.2, 0, 2));
  assert.ok(hi.mean > 0.2, 'θ پس از موافق: ' + hi.mean);
  assert.ok(lo.mean < -0.2, 'θ پس از مخالف: ' + lo.mean);
  assert.ok(Math.abs(mid.mean) < 0.25, 'گزینه بی‌طرف تقریباً تغییر نمی‌دهد: ' + mid.mean);
  assert.ok(hi.sd < 1 && lo.sd < 1, 'پس از یک آیتم، دقت بیشتر می‌شود');
});

test('update: ترتیب پاسخ‌ها برآورد نهایی را تغییر نمی‌دهد', () => {
  const p0 = P.prior(0, 1);
  const x = P.update(P.update(p0, 1.1, -0.4, 4), 0.8, 0.9, 1);
  const y = P.update(P.update(p0, 0.8, 0.9, 1), 1.1, -0.4, 4);
  for (let i = 0; i < P.GRID.length; i++) assert.ok(Math.abs(x[i] - y[i]) < 1e-12, 'وزن گره ' + P.GRID[i]);
});

test('posteriorInfo = ۱/sd²', () => {
  const post = P.update(P.prior(0, 1), 1.5, 0, 3);
  const st = P.stats(post);
  assert.ok(Math.abs(P.posteriorInfo(post) - 1 / (st.sd * st.sd)) < 1e-9);
});

test('expectedInfo(post,a,b): مثبت و به تفکیک حساس', () => {
  const p = P.prior(0, 1);
  const hi = P.expectedInfo(p, 1.8, 0), lo = P.expectedInfo(p, 0.5, 0);
  assert.ok(hi > 0 && lo > 0 && hi > lo, hi + ' باید بیشتر از ' + lo + ' باشد');
});

test('به‌روزرسانی مکرر: دقت (SE) یکنوا بهتر می‌شود', () => {
  let post = P.prior(0, 1);
  let prev = P.stats(post).sd;
  for (let i = 0; i < 12; i++) {
    post = P.update(post, 1.2, (i % 5) * 0.4 - 0.8, i % 2 ? 4 : 3);
    const sd = P.stats(post).sd;
    assert.ok(sd <= prev + 1e-9, 'sd باید کاهش یابد: ' + sd + ' vs ' + prev);
    prev = sd;
  }
  assert.ok(prev < 0.45, 'پس از ۱۲ آیتم دقت خوب است: ' + prev);
});

test('toT: ۵۰+۱۰θ با کران ۱..۹۹', () => {
  assert.strictEqual(P.toT(0), 50);
  assert.strictEqual(P.toT(1), 60);
  assert.strictEqual(P.toT(-1), 40);
  assert.strictEqual(P.toT(9), 99);
  assert.strictEqual(P.toT(-9), 1);
});

test('seT: ۱۰ برابر انحراف معیار θ', () => {
  assert.strictEqual(P.seT(0.4), 4);
  assert.ok(P.seT(1) > P.seT(0.4));
});

test('bandOf: آستانه‌های گزارش', () => {
  const bands = [
    { code: 'VL', t_min: 0, t_max: 29.9 }, { code: 'L', t_min: 30, t_max: 39.9 },
    { code: 'AV', t_min: 40, t_max: 59.9 }, { code: 'H', t_min: 60, t_max: 69.9 }, { code: 'VH', t_min: 70, t_max: 100 },
  ];
  assert.strictEqual(P.bandOf(22, bands), 'VL');
  assert.strictEqual(P.bandOf(30, bands), 'L');
  assert.strictEqual(P.bandOf(45, bands), 'AV');
  assert.strictEqual(P.bandOf(69.9, bands), 'H');
  assert.strictEqual(P.bandOf(70, bands), 'VH');
  assert.strictEqual(P.bandOf(120, bands), 'AV', 'خارج از بازه → پیش‌فرض AV');
});

test('cdf/percentile: توزیع نرمال', () => {
  assert.ok(Math.abs(P.cdf(0) - 0.5) < 1e-3, 'cdf(0)=' + P.cdf(0));
  assert.ok(Math.abs(P.cdf(-1) + P.cdf(1) - 1) < 1e-3, 'قرینگی');
  assert.ok(P.cdf(2) > 0.97 && P.cdf(2) < 0.99);
  let prev = -1;
  for (const th of P.GRID) { const x = P.percentileFromTheta(th); assert.ok(x >= 0 && x <= 100); assert.ok(x >= prev); prev = x; }
});

test('shrink: انطباق خرده‌مقیاس به دامنه', () => {
  const v = P.shrink(2.0, 0.5, 0.2, 0.70);
  assert.ok(v < 2.0 && v > 0.2, 'بین دو مقدار: ' + v);
  assert.ok(Math.abs(P.shrink(0.2, 0.5, 0.2) - 0.2) < 1e-12, 'برابر → بدون تغییر');
  assert.ok(P.shrink(2, 2.0, 0.2) < P.shrink(2, 0.05, 0.2), 'خطای بیشتر خرده → انطباق بیشتر به دامنه');
  assert.ok(P.shrink(2, 0.01, 0.2) > 1.9, 'خطای ناچیز → تقریباً بدون انطباق');
  assert.ok(P.shrink(2, 5, 0.2) > 0.2 && P.shrink(2, 5, 0.2) < 2, 'هر دو حالت معقول');
});

test('clip/expit/normalize', () => {
  assert.strictEqual(P.clip(5, 0, 3), 3);
  assert.strictEqual(P.clip(-5, 0, 3), 0);
  assert.strictEqual(P.clip(2, 0, 3), 2);
  assert.ok(Math.abs(P.expit(0) - 0.5) < 1e-12);
  assert.ok(P.expit(30) > 0.99 && P.expit(-30) < 0.01);
  const n = P.normalize([1, 1, 2, 4, 2, 1]);
  assert.ok(Math.abs(n.reduce((a, b) => a + b, 0) - 1) < 1e-12);
  assert.ok(Math.abs(n[3] - 4 / 11) < 1e-12, 'بیشینه وزن: ' + n[3]);
  assert.deepStrictEqual(P.normalize([0, 0, 0]).slice(0, 1), [0], 'همه صفر → تقسیم بر ۱');
});
