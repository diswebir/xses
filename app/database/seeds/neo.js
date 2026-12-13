'use strict';
/**
 * Seed: the NEO-PI-R assessment — test header, 35 parameters, 295 bank items,
 * normative table, interpretive bands and the narrative content blocks.
 *
 * Idempotent: re-running updates by natural keys and never duplicates rows.
 */

const ids = require('../../src/core/ids');
const bank = require('../../src/domain/neo-bank');
const meta = require('../../src/domain/neo-meta');
const text = require('../../src/domain/neo-text');

const TEST_CODE = 'NEO-PIR';

const TEST_ROW = {
  code: TEST_CODE,
  name: 'نئو پرسیون — فرم بلند (بازنویسی ساده‌شده)',
  subtitle: 'پنج عامل شخصیت و ۳۰ ریزمقیاس، با اجرای تطبیقی و نمایه‌های اعتبار',
  category: 'personality',
  version: '1.0',
  language: 'fa',
  scale_type: 'likert5',
  scale_labels: JSON.stringify(meta.SCALE.map((s) => s.label)),
  est_minutes: 30,
  min_items: 100,
  target_items: 140,
  max_items: 295,
  mode: 'adaptive',
  scoring_engine: 'neo-grm',
  norms_key: 'iran-adult-pilot-1.0',
  price_minor: 900000,
  is_public: 1,
  requires_prescription: 0,
  min_age: 15,
  max_age: 90,
  description: 'پرسش‌نامه شخصیت نئو بر پایه مدل پنج‌عاملی. نسخه XSES با نگارش ساده (قابل‌فهم از ۱۲ سال)، ' +
    'بانک ۲۵۰ سوالی + ۴۵ سوال سنجش اعتبار، اجرای تطبیقی با توقف بر پایه خطای معیار، ' +
    'و گزارش تحلیلی همراه با خطای هر نمره ارائه می‌شود.',
  instructions: JSON.stringify({
    title: 'چطور پاسخ دهیم',
    slides: [
      { h: 'یک جمله، پنج گزینه', b: 'هر سوال یک جمله است. بگویید چقدر با آن موافقید: از «کاملاً مخالفم» تا «کاملاً موافقم».' },
      { h: 'اولین جواب، معمولاً درست‌ترین جواب است', b: 'زیاد فکر نکنید. جوابی که به ذهنتان می‌رسد را انتخاب کنید. جواب درست یا غلطی وجود ندارد.' },
      { h: 'درباره خودِ واقعی‌تان فکر کنید، نه آدمی که دوست دارید باشید', b: 'اگر سوالی سخت بود یا درباره شما صدق نمی‌کند، گزینه‌ای را انتخاب کنید که به واقعیت شما نزدیک‌تر است.' },
      { h: 'به سوال قبلی برنمی‌گردید', b: 'برای این‌که نتیجه دقیق بماند، پاسخ‌ها قفل می‌شوند. پس با دقت بخوانید و بعد انتخاب کنید.' }
    ],
    notice: 'این آزمون برچسب تشخیصی نیست. نتیجه توصیفی از الگوهای رفتاری شماست و باید با مصاحبه تخصصی تکمیل شود.'
  }),
  rubric: JSON.stringify({
    bands: meta.BANDS.map((b) => ({ code: b.code, label: b.label, min: b.min, max: b.max, color: b.color })),
    scale: meta.SCALE,
    thresholds: { se_pass: 0.25, se_warn: 0.35, band_confidence: 0.78, min_items_per_domain: 20, max_items_per_domain: 34 }
  }),
  status: 'active'
};

function paramRows() {
  const rows = [];
  meta.DOMAINS.forEach((d, di) => {
    rows.push({
      code: d.code, level: 'domain', parent_code: null, name: d.name, plain: d.plain, color: d.color,
      weight: 1, min_items: 20, max_items: 34, se_threshold: 0.25, band_confidence: 0.78,
      norm_mean: meta.DOMAIN_NORMS[d.code].m, norm_sd: meta.DOMAIN_NORMS[d.code].sd, sort: (di + 1) * 10
    });
    d.facets.forEach((f, fi) => {
      rows.push({
        code: f.code, level: 'facet', parent_code: d.code, name: f.name, plain: f.plain, color: d.color,
        weight: 1, min_items: 3, max_items: 9, se_threshold: 0.4, band_confidence: 0.7,
        norm_mean: f.m, norm_sd: f.sd, sort: (di + 1) * 100 + fi
      });
    });
  });
  return rows;
}

function normRows() {
  const rows = [];
  const params = paramRows();
  params.forEach((p) => {
    ['male', 'female'].forEach((g) => {
      meta.AGE_BANDS.forEach((ab) => {
        const go = (meta.GENDER_OFF[g] || {})[p.level === 'domain' ? p.code : p.parent_code] || 0;
        const fo = p.level === 'facet' && meta.FACET_GENDER_OFF[p.code] ? (meta.FACET_GENDER_OFF[p.code][g] || 0) : 0;
        const ao = p.level === 'domain' ? ((ab.off || {})[p.code] || 0) : ((ab.off || {})[p.parent_code] || 0) * 0.35;
        rows.push({
          param_code: p.code, norm_key: TEST_ROW.norms_key, gender: g, age_band: ab.key,
          mean: Math.round((p.norm_mean + go + fo + ao) * 100) / 100,
          sd: Math.round(p.norm_sd * 100) / 100,
          n: ab.n || 100,
          source: 'XSES pilot normative model (v1) — بازهنجاریابی محلی توصیه می‌شود',
          version: '1.0'
        });
      });
    });
  });
  return rows;
}

function bandRows() {
  const rows = [];
  meta.DOMAINS.forEach((d) => {
    meta.BANDS.forEach((b, i) => {
      rows.push({ param_code: d.code, band_code: b.code, min_t: b.min, max_t: b.max, label: b.label, color: b.color, sort: i });
      d.facets.forEach((f) => {
        rows.push({ param_code: f.code, band_code: b.code, min_t: b.min, max_t: b.max, label: b.label, color: b.color, sort: i });
      });
    });
  });
  return rows;
}

function blockRows() {
  const rows = [];
  Object.keys(text.FACETS).forEach((code) => {
    const f = text.FACETS[code];
    rows.push({ param_code: code, band_code: '*', field: 'kid', body: f.kid });
    rows.push({ param_code: code, band_code: 'L', field: 'body', body: f.low });
    rows.push({ param_code: code, band_code: 'VL', field: 'body', body: f.low });
    rows.push({ param_code: code, band_code: 'A', field: 'body', body: f.mid });
    rows.push({ param_code: code, band_code: 'H', field: 'body', body: f.high });
    rows.push({ param_code: code, band_code: 'VH', field: 'body', body: f.high });
    rows.push({ param_code: code, band_code: '*', field: 'tip', body: f.tip });
  });
  Object.keys(text.DOMAINS).forEach((code) => {
    const d = text.DOMAINS[code];
    Object.keys(d.headline).forEach((band) => rows.push({ param_code: code, band_code: band, field: 'body', body: d.headline[band] }));
    rows.push({ param_code: code, band_code: '*', field: 'work', body: d.work });
    rows.push({ param_code: code, band_code: '*', field: 'relation', body: d.relation });
    rows.push({ param_code: code, band_code: '*', field: 'stress', body: d.stress });
    rows.push({ param_code: code, band_code: '*', field: 'growth', body: d.growth });
    rows.push({ param_code: code, band_code: '*', field: 'watch', body: d.watch });
  });
  rows.push({ param_code: '*', band_code: '*', field: 'method', body: 'نمره T: میانگین ۵۰ و انحراف معیار ۱۰ بر اساس هنجار ' + TEST_ROW.norms_key + '. فاصله اطمینان ۹۵٪ از SE محاسبه می‌شود.' });
  text.COMBINATIONS.forEach((c, i) => {
    rows.push({ param_code: 'COMBO', band_code: String(i), field: 'body', body: JSON.stringify(c) });
  });
  rows.forEach((r) => { r.audience = 'client'; r.variant = 0; });
  return rows;
}

async function seed(ctx, log) {
  const now = ids.sqlDate(new Date());
  let testId = await ctx.value('SELECT id FROM tests WHERE code = ?', [TEST_CODE]);
  const trow = Object.assign({}, TEST_ROW, { created_at: now, updated_at: now, item_count: bank.ITEMS.length, param_count: paramRows().length });
  if (testId) {
    delete trow.created_at;
    await ctx.update('tests', trow, 'id = ?', [testId]);
  } else {
    testId = await ctx.insert('tests', trow);
  }
  if (log) log(`  آزمون #${testId} ثبت شد`, 'info');

  // params
  for (const p of paramRows()) {
    const row = Object.assign({ test_id: testId }, p);
    await ctx.run(
      `INSERT INTO test_params (test_id, code, level, parent_code, name, plain, color, weight, min_items, max_items, se_threshold, band_confidence, norm_mean, norm_sd, sort)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE name=VALUES(name), plain=VALUES(plain), color=VALUES(color), min_items=VALUES(min_items),
         max_items=VALUES(max_items), se_threshold=VALUES(se_threshold), band_confidence=VALUES(band_confidence),
         norm_mean=VALUES(norm_mean), norm_sd=VALUES(norm_sd), sort=VALUES(sort)`,
      [row.test_id, row.code, row.level, row.parent_code, row.name, row.plain, row.color, row.weight, row.min_items, row.max_items, row.se_threshold, row.band_confidence, row.norm_mean, row.norm_sd, row.sort]
    );
  }

  // items
  let inserted = 0;
  for (const it of bank.ITEMS) {
    await ctx.run(
      `INSERT INTO test_items (test_id, code, domain, facet, facet_name, stem, keying, a, b, loading, reserve, kind, scale, must_answer, mirror, words, min_ms, gloss, status, usage_count, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?)
       ON DUPLICATE KEY UPDATE stem=VALUES(stem), keying=VALUES(keying), a=VALUES(a), b=VALUES(b), loading=VALUES(loading),
         reserve=VALUES(reserve), kind=VALUES(kind), scale=VALUES(scale), must_answer=VALUES(must_answer),
         mirror=VALUES(mirror), words=VALUES(words), min_ms=VALUES(min_ms), gloss=VALUES(gloss), facet_name=VALUES(facet_name)`,
      [testId, it.code, it.domain, it.facet, it.facet_name, it.stem, it.keying, it.a, it.b, it.loading,
        it.reserve ? 1 : 0, it.kind, it.scale, it.must === undefined || it.must === null ? null : it.must,
        it.mirror || null, it.words, it.min_ms, it.gloss || null, 'active', now]
    );
    inserted++;
  }
  if (log) log(`  ${inserted} آیتم بانک سوال`, 'ok');

  // norms + bands + blocks
  for (const r of normRows()) {
    await ctx.run(
      `INSERT INTO test_norms (test_id, param_code, norm_key, gender, age_band, mean, sd, n, source, version)
       VALUES (?,?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE mean=VALUES(mean), sd=VALUES(sd), n=VALUES(n), source=VALUES(source), version=VALUES(version)`,
      [testId, r.param_code, r.norm_key, r.gender, r.age_band, r.mean, r.sd, r.n, r.source, r.version]
    );
  }
  for (const r of bandRows()) {
    await ctx.run(
      `INSERT INTO test_bands (test_id, param_code, band_code, min_t, max_t, label, color, sort)
       VALUES (?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE min_t=VALUES(min_t), max_t=VALUES(max_t), label=VALUES(label), color=VALUES(color), sort=VALUES(sort)`,
      [testId, r.param_code, r.band_code, r.min_t, r.max_t, r.label, r.color, r.sort]
    );
  }
  for (const r of blockRows()) {
    await ctx.run(
      `INSERT INTO content_blocks (test_id, param_code, band_code, audience, variant, field, body, updated_at)
       VALUES (?,?,?,?,?,?,?,NOW())
       ON DUPLICATE KEY UPDATE body=VALUES(body), updated_at=NOW()`,
      [testId, r.param_code, r.band_code, r.audience, r.variant, r.field, r.body]
    );
  }

  // report templates
  const tpl = [
    { code: 'full', name: 'گزارش کامل (بالینی + مراجع)', audience: 'both', is_default: 1 },
    { code: 'clinical', name: 'برگه بالینی (مخصوص متخصص)', audience: 'clinical', is_default: 0 },
    { code: 'brief', name: 'خلاصه یک‌صفحه‌ای', audience: 'client', is_default: 0 },
    { code: 'org', name: 'گزارش سازمانی (بدون جزئیات حساس)', audience: 'org', is_default: 0 }
  ];
  for (const t of tpl) {
    await ctx.run(
      `INSERT INTO report_templates (test_id, code, name, audience, sections, is_default, created_at)
       VALUES (?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE name=VALUES(name), sections=VALUES(sections), audience=VALUES(audience)`,
      [testId, t.code, t.name, t.audience, JSON.stringify(sectionsFor(t.code)), t.is_default, now]
    );
  }

  // link the test into every seeded plan
  const plans = await ctx.all('SELECT id, code FROM plans');
  const tests = await ctx.all('SELECT id, code FROM tests');
  for (const p of plans) {
    for (const t of tests) {
      const cap = t.code === TEST_CODE ? null : null;
      await ctx.run(
        `INSERT INTO plan_tests (plan_id, test_id, enabled, min_items, max_items) VALUES (?,?,1,?,?,?)
         ON DUPLICATE KEY UPDATE enabled = 1, min_items = VALUES(min_items), max_items = VALUES(max_items)`,
        [p.id, t.id, 100, p.code === 'TRIAL' ? 120 : 170]
      );
    }
  }
  return { testId, items: inserted };
}

function sectionsFor(code) {
  const all = ['identity', 'headline', 'validity', 'chart_radar', 'domains', 'facets', 'combinations', 'strengths', 'plan', 'questions', 'referrals', 'methodology', 'signature'];
  if (code === 'brief') return ['identity', 'headline', 'chart_radar', 'domains', 'validity_brief', 'plan'];
  if (code === 'clinical') return ['identity', 'validity', 'chart_radar', 'domains', 'facets', 'combinations', 'referrals', 'item_log', 'methodology', 'signature'];
  if (code === 'org') return ['identity', 'headline', 'chart_radar', 'domains', 'strengths', 'validity_brief'];
  return all;
}

module.exports = { name: 'neo-pir', seed, TEST_ROW, paramRows, normRows, bandRows, blockRows };
