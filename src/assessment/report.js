'use strict';
const E = require('./engine');

const PCT_Z = (z) => {
  // Standard normal CDF via Abramowitz-Stegun approximation.
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
};

function percentileFor(code, mean, norms) {
  const n = norms && norms.scales && norms.scales[code];
  if (!n || mean === null || !n.sd) return null;
  return Math.round(PCT_Z((mean - n.mean) / n.sd) * 100);
}

/**
 * Build the complete, JSON-serializable report.
 * answers: [{ item_id, response, rt_ms }], events: [{ type }]
 */
function buildReport({ answers, events = [], patient = null, completedAt = new Date() }) {
  const content = E.loadContent();
  const { narratives, norms, bank } = content;
  const s = E.summarize(answers, content);
  const validity = E.validity(answers, events, content);

  const domains = Object.values(s.domains).map((d) => {
    const facets = Object.values(s.facets).filter((f) => f.code[0] === d.code).map((f) => {
      const tpl = f.band ? narratives.facet_template_fa[f.band].replace('{facet}', f.name) : null;
      const sufficient = f.n >= content.cfg.adaptive.min_items_per_facet && E.facetResolved(f, content.cfg);
      return {
        code: f.code, name: f.name, n: f.n, mean: f.mean, band: f.band,
        score_0_100: f.mean === null ? null : Math.round((f.mean - 1) / 4 * 100),
        percentile: percentileFor(f.code, f.mean, norms),
        narrative_fa: tpl,
        quality: sufficient ? 'sufficient' : 'limited',
        quality_fa: sufficient ? narratives.quality_fa.sufficient : narratives.quality_fa.limited,
      };
    });
    return {
      code: d.code, name: d.name, n: d.n, mean: d.mean, band: d.band,
      score_0_100: d.mean === null ? null : Math.round((d.mean - 1) / 4 * 100),
      percentile: percentileFor(d.code, d.mean, norms),
      narrative_fa: d.band ? narratives.domain[d.code][d.band] : null,
      facets,
    };
  });

  const measured = answers.length;
  const unanswered = bank.items.length - measured;
  return {
    test_key: bank.test_key,
    title_fa: bank.title_fa,
    instrument_version: content.cfg.version,
    completed_at: completedAt.toISOString(),
    patient: patient ? { name: patient.name, age: patient.age, gender: patient.gender } : null,
    items_answered: measured,
    scale_fa: bank.scale,
    norms_status: norms.status === 'pending' ? 'pending' : 'loaded',
    norms_note_fa: norms.status === 'pending'
      ? 'نرم جمعیتی معتبر هنوز بارگذاری نشده است؛ نمرات صدکی نمایش داده نمی‌شود و تفسیر بر اساس باندهای نسبی است.'
      : null,
    validity,
    domains,
    recommendations_fa: [
      'این نتایج را در کنار شرح حال، مصاحبه‌ی بالینی و سایر منابع اطلاعاتی تفسیر کنید.',
      'اگر پاسخ‌ها ناسازگار یا نامعتبر علامت خورده است، آزمون را با احتیاط تفسیر یا در صورت لزوم تکرار کنید.',
      'بُعدهایی با کیفیت «محدود» را با سؤال‌های تکمیلی مصاحبه بررسی کنید.',
    ],
    disclaimer_fa: narratives.disclaimer_fa,
    stats: { answered: measured, not_asked: unanswered },
  };
}

module.exports = { buildReport, percentileFor };
