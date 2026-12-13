'use strict';
/**
 * Report assembler — produces the immutable JSON snapshot stored in `reports.data`.
 * Nothing is recomputed at render time: if the norm table or the wording changes
 * later, already-published reports stay byte-identical.
 */

const ids = require('../core/ids');
const META = require('./neo-meta');
const narratives = require('./narratives');

const SCALE_LABELS = ['کاملاً مخالفم', 'مخالفم', 'نظری ندارم', 'موافقم', 'کاملاً موافقم'];

function assemble(input) {
  const {
    scored, integrity, respondent, center, session, test, engine,
    staff, reportCode, includeItemLog
  } = input;

  const narrative = narratives.build(scored, integrity, respondent, { seed: session ? session.id : 'x' });
  const domains = scored.domains;

  const radar = {
    labels: domains.map((d) => d.name),
    codes: domains.map((d) => d.code),
    values: domains.map((d) => Math.round(d.T)),
    bandLabels: domains.map((d) => d.band_label),
    colours: domains.map((d) => d.colour_band),
    ci_low: domains.map((d) => Math.round(50 + 10 * (d.theta - d.se))),
    ci_high: domains.map((d) => Math.round(50 + 10 * (d.theta + d.se)))
  };

  const facetCharts = domains.map((d) => ({
    code: d.code,
    name: d.name,
    items: d.facets.map((f) => ({
      code: f.code, label: f.name || f.code, T: f.T === null || f.T === undefined || isNaN(f.T) ? null : Math.round(f.T), band: f.band,
      colour: META.bandByCode(f.band).color, n: f.n, usable: !!f.usable, se: f.se
    }))
  }));

  const rows = domains.map((d) => ({
    level: 'domain', code: d.code, name: d.name, n: d.n,
    raw: d.raw, raw_max: d.n * 4, raw_projected: d.raw_projected,
    T: round1(d.T), T_classical: d.T_classical === null ? null : round1(d.T_classical),
    pct: round1(d.percentile), band: d.band, band_label: d.band_label,
    se: round3(d.se), reliability: d.reliability, confidence: d.confidence,
    boundary: !!d.boundary, stop_reason: d.stop_reason
  }));
  domains.forEach((d) => d.facets.forEach((f) => rows.push({
    level: 'facet', code: f.code, name: f.name, domain: d.code, n: f.n,
    raw: f.raw, raw_projected: f.raw_projected, T: round1(f.T), T_classical: f.T_classical === null ? null : round1(f.T_classical),
    pct: round1(f.percentile), band: f.band, band_label: f.band_label, se: round3(f.se),
    usable: !!f.usable
  })));

  const itemLog = includeItemLog && engine ? (engine.items || []).map((r) => ({
    seq: r.seq, code: r.code, domain: r.domain, facet: r.facet,
    value: r.value, label: r.value === null ? '—' : SCALE_LABELS[r.value],
    kind: r.kind, rt: r.rt
  })) : null;

  const report = {
    schema: 'xses.report.v1',
    generated_at: ids.sqlDate(new Date()),
    code: reportCode || ids.code('RPT', 8),
    identity: {
      client: {
        name: `${respondent.first_name || ''} ${respondent.last_name || ''}`.trim(),
        code: respondent.code || '',
        gender: respondent.gender || '',
        age: respondent.age || null,
        education: respondent.education || '',
        occupation: respondent.occupation || '',
        dob: respondent.dob || ''
      },
      center: center ? { name: center.name, code: center.code || '', phone: center.phone || '', address: center.address || '', city: center.city || '' } : null,
      test: {
        code: test ? test.code : 'NEO-PIR',
        name: test ? test.name : 'نئو پرسیون (بازبینی فرم بلند)',
        version: test ? test.version : '1.0',
        subtitle: test ? test.subtitle : 'پنج عامل شخصیت و ۳۰ ریزمقیاس'
      },
      session: session ? {
        id: session.id, code: session.code,
        started: session.started_at, finished: session.completed_at,
        duration_min: session.duration_ms ? Math.round(session.duration_ms / 60000) : null,
        mode: scored.meta.mode
      } : null,
      assigned_by: staff && staff.name ? staff.name : '',
      reviewer: staff && staff.review_name ? staff.review_name : ''
    },
    headline: {
      one_line: narrative.executive.one_line,
      child_summary: narrative.executive.child_summary,
      summary: narrative.executive.summary,
      top_domain: narrative.top_domain ? narrative.top_domain.code : null
    },
    profile: { radar, facets: facetCharts, rows },
    interpretation: {
      domains: narrative.domains,
      combinations: narrative.combinations,
      strengths: narrative.strengths,
      watch: narrative.watch
    },
    action: { plan: narrative.plan, questions: narrative.questions },
    clinical: { referrals: narrative.referrals, release_recommendation: recommend(narrative, integrity) },
    validity: narrative.validity,
    integrity: integrity ? {
      verdict: integrity.verdict,
      score: integrity.integrity_score,
      behaviour: integrity.behaviour_score,
      validity: integrity.validity_score,
      explanation: integrity.explanation,
      breakdown: integrity.breakdown,
      hard_fail: integrity.hard_fail,
      soft_warn: integrity.soft_warn
    } : null,
    methodology: narrative.methodology,
    scale_labels: SCALE_LABELS,
    item_log: itemLog,
    stats: {
      items_total: scored.meta.items_asked,
      items_trait: scored.meta.trait_items,
      items_validity: scored.meta.validity_items,
      mean_T: scored.meta.mean_T,
      stop_reasons: domains.reduce((a, d) => { a[d.code] = d.stop_reason; return a; }, {})
    }
  };

  report.digest = ids.escapeHtml('').length === 0 ? digest(report) : digest(report);
  return report;
}

function digest(obj) {
  const crypto = require('crypto');
  const clone = Object.assign({}, obj);
  delete clone.digest;
  return crypto.createHash('sha256').update(JSON.stringify(clone)).digest('hex').slice(0, 16).toUpperCase();
}

function recommend(narrative, integrity) {
  if (integrity && integrity.verdict === 'INVALID') return { code: 'RETEST', text: 'این نتیجه نباید مبنای تصمیم قرار گیرد. اجرای مجدد توصیه می‌شود.', tone: 'danger' };
  const high = narrative.referrals.filter((r) => r.level === 'high');
  if (high.length) return { code: 'CLINICAL_REVIEW', text: 'با توجه به ' + high.map((h) => h.title).join('، ') + '، بررسی بالینی تکمیلی توصیه می‌شود.', tone: 'warn' };
  if (integrity && integrity.verdict === 'QUESTIONABLE') return { code: 'INTERVIEW', text: 'پروفایل را با مصاحبه بالینی تکمیل کنید؛ عدد به‌تنهایی کافی نیست.', tone: 'warn' };
  if (integrity && integrity.verdict === 'VALID_WITH_CAVEAT') return { code: 'OK_WITH_NOTE', text: 'نتیجه قابل استفاده است، با احتساب نکات ثبت‌شده در بخش اعتبار.', tone: 'info' };
  return { code: 'OK', text: 'نتیجه معتبر و قابل اتکا است.', tone: 'ok' };
}

function round1(v) { return Math.round((Number(v) || 0) * 10) / 10; }
function round3(v) { return Math.round((Number(v) || 0) * 1000) / 1000; }

module.exports = { assemble, digest, recommend, SCALE_LABELS };
