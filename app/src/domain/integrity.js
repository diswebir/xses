'use strict';
/**
 * Integrity layer: turns the raw behavioural event log into a score and a
 * combined verdict, and merges it with the psychometric validity result.
 *
 * Score model: 100 - Σ penalty(event) with diminishing returns per event type
 * (a hundred tiny blinks must not outweigh one paste).
 */

const WEIGHTS = {
  FULLSCREEN_EXIT: { each: 5, cap: 18, hard: 3 },
  VIS_HIDDEN: { each: 4, cap: 20 },
  TAB_BLUR: { each: 4, cap: 18 },
  LONG_ABSENCE: { each: 9, cap: 30 },
  PASTE: { each: 16, cap: 40 },
  COPY: { each: 6, cap: 20 },
  CUT: { each: 6, cap: 20 },
  CONTEXT_MENU: { each: 3, cap: 12 },
  SELECTION: { each: 2, cap: 8 },
  DEVTOOLS_KEY: { each: 14, cap: 35 },
  DEVTOOLS_OPEN: { each: 18, cap: 40 },
  AUTOMATION: { each: 60, cap: 90, fatal: true },
  MULTI_TAB: { each: 22, cap: 45 },
  DEVICE_CHANGE: { each: 20, cap: 40 },
  BEFORE_PRINT: { each: 10, cap: 20 },
  RESIZE_EXTREME: { each: 8, cap: 24 },
  OFFLINE: { each: 2, cap: 12 },
  IDLE: { each: 1, cap: 6 },
  HINT_OPEN: { each: 3, cap: 9 },
  GEOFENCE: { each: 12, cap: 30 },
  CLOCK_SKEW: { each: 8, cap: 24 },
  FORGED_SEQ: { each: 35, cap: 70, fatal: true },
  TOO_FAST: { each: 3, cap: 25 },
  PERFECT_ANSWER: { each: 0, cap: 0 }
};

function penaltyFor(events) {
  const grouped = {};
  events.forEach((e) => {
    const t = String(e.type || e).toUpperCase();
    grouped[t] = (grouped[t] || 0) + 1;
  });
  let penalty = 0;
  const breakdown = [];
  let fatal = false;
  Object.keys(grouped).forEach((type) => {
    const w = WEIGHTS[type] || { each: 4, cap: 20 };
    const raw = grouped[type] * (w.each || 0);
    const capped = Math.min(raw, w.cap === undefined ? raw : w.cap);
    penalty += capped;
    if (w.fatal) fatal = true;
    if (capped > 0) breakdown.push({ type, count: grouped[type], penalty: Math.round(capped) });
  });
  return { penalty: Math.round(penalty), breakdown, fatal, counts: grouped };
}

/**
 * @param events  rows of session_events [{type, meta, severity, ts}]
 * @param opt     { validity, minutes, estMinutes, completed, minValidRtShare, maxAbsenceSeconds }
 */
function evaluate(events, opt) {
  const o = opt || {};
  const ev = events || [];
  const { penalty, breakdown, fatal, counts } = penaltyFor(ev);
  let behaviourScore = Math.max(0, 100 - penalty);

  const absence = ev.filter((e) => String(e.type).toUpperCase() === 'VIS_HIDDEN' || String(e.type).toUpperCase() === 'LONG_ABSENCE');
  const totalAbsentSec = absence.reduce((a, e) => a + (Number(e.meta && e.meta.hidden_ms ? e.meta.hidden_ms / 1000 : 0)), 0);

  const validityScore = o.validity ? o.validity.validity_score : 100;
  const integrity = Math.round(behaviourScore * 0.42 + validityScore * 0.58);

  const hardFail = [];
  if (fatal) hardFail.push('AUTOMATION_OR_TAMPER');
  if (counts.DEVTOOLS_OPEN || counts.DEVTOOLS_KEY) {
    if ((counts.DEVTOOLS_OPEN || 0) >= 2 || (counts.DEVTOOLS_KEY || 0) >= 3) hardFail.push('REPEATED_DEVTOOLS');
  }
  if (o.validity) {
    o.validity.indices.forEach((i) => {
      if (i.verdict === 'fail' && ['ATT', 'F', 'RND', 'CONS', 'GAMING', 'VAR'].includes(i.code)) hardFail.push('VALIDITY_' + i.code);
    });
  }
  if (o.completed === false) hardFail.push('INCOMPLETE');
  if (o.minValidRtShare !== undefined && o.minValidRtShare > 0.4) hardFail.push('RESPONSE_TIME_IMPLAUSIBLE');
  if (o.estMinutes && o.minutes && o.minutes < o.estMinutes * 0.28) hardFail.push('IMPOSSIBLY_FAST_SESSION');

  const softWarn = [];
  if (totalAbsentSec > (o.maxAbsenceSeconds || 60)) softWarn.push(`TOTAL_ABSENCE_${Math.round(totalAbsentSec)}s`);
  if ((counts.TAB_BLUR || 0) >= 3) softWarn.push('FREQUENT_TAB_SWITCH');
  if ((counts.FULLSCREEN_EXIT || 0) >= 2) softWarn.push('FULLSCREEN_EXITED');
  if ((counts.PASTE || 0) >= 1) softWarn.push('PASTE_ATTEMPT');
  if (o.validity && o.validity.verdict === 'warn') softWarn.push('VALIDITY_CAUTION');
  if (o.minutes && o.estMinutes && o.minutes > o.estMinutes * 3.2) softWarn.push('EXTENDED_DURATION');

  let verdict;
  if (hardFail.length >= 2) verdict = 'INVALID';
  else if (hardFail.length === 1 && integrity < 55) verdict = 'INVALID';
  else if (hardFail.length === 1) verdict = 'QUESTIONABLE';
  else if (integrity < 72) verdict = 'QUESTIONABLE';
  else if (softWarn.length) verdict = 'VALID_WITH_CAVEAT';
  else verdict = 'VALID';

  return {
    integrity_score: integrity,
    behaviour_score: behaviourScore,
    validity_score: validityScore,
    penalty,
    breakdown,
    counts,
    hard_fail: hardFail,
    soft_warn: softWarn,
    verdict,
    total_absence_seconds: Math.round(totalAbsentSec),
    publishable: verdict === 'VALID' || verdict === 'VALID_WITH_CAVEAT',
    needs_clinical_review: verdict !== 'VALID',
    explanation: explain(verdict, breakdown, hardFail, o.validity)
  };
}

function explain(verdict, breakdown, hardFail, validity) {
  const evNames = {
    PASTE: 'چسباندن متن وارد شده', COPY: 'کپی متن سوال', CONTEXT_MENU: 'باز کردن منوی راست‌کلیک',
    DEVTOOLS_KEY: 'فشردن کلیدهای ابزار توسعه‌دهنده', DEVTOOLS_OPEN: 'باز بودن پنل توسعه‌دهنده',
    FULLSCREEN_EXIT: 'خروج از حالت تمام‌صفحه', TAB_BLUR: 'رفتن از صفحه آزمون', VIS_HIDDEN: 'پنهان شدن صفحه (تغییر تب یا قفل صفحه)',
    LONG_ABSENCE: 'غیبت طولانی از صفحه', AUTOMATION: 'تشخیص ابزار خودکار/ربات', MULTI_TAB: 'باز شدن آزمون در تب یا دستگاه دیگر',
    BEFORE_PRINT: 'تلاش برای چاپ صفحه', RESIZE_EXTREME: 'تغییر غیرعادی ابعاد صفحه', OFFLINE: 'قطع اینترنت',
    TOO_FAST: 'پاسخ سریع‌تر از زمان لازم برای خواندن', FORGED_SEQ: 'دستکاری توالی پاسخ‌ها', DEVICE_CHANGE: 'تغییر دستگاه در میانه آزمون',
    GEOFENCE: 'اختلاف موقعیت با محدوده مجاز مرکز', CLOCK_SKEW: 'اختلاف ساعت دستگاه با سرور', IDLE: 'بی‌حرکتی طولانی', HINT_OPEN: 'باز کردن راهنمای کلمات'
  };
  const lines = [];
  if (verdict === 'VALID') lines.push('هیچ نشانه‌ای از بی‌دقتی یا دستکاری در اجرا دیده نشد. نتیجه قابل اتکا است.');
  if (verdict === 'VALID_WITH_CAVEAT') lines.push('آزمون کامل و منظم اجرا شد؛ چند نکته محیطی وجود دارد که در تفسیر باید در نظر بگیرد.');
  if (verdict === 'QUESTIONABLE') lines.push(' برخی شواهد، اتکای کامل به نتیجه را دشوار می‌کند. توصیه می‌شود پیش از هر تصمیم، با فرد گفت‌وگو یا آزمون تکرار شود.');
  if (verdict === 'INVALID') lines.push('این نتیجه برای تصمیم بالینی، استخدامی یا حقوقی معتبر نیست. اجرای مجدد در حضور ناظر توصیه می‌شود.');
  breakdown.slice(0, 8).forEach((b) => {
    lines.push(`${evNames[b.type] || b.type}: ${b.count} بار (کسر ${b.penalty} از امتیاز یکپارچگی)`);
  });
  if (validity && validity.indices) {
    validity.indices.filter((i) => i.verdict === 'fail' || i.verdict === 'warn').slice(0, 6).forEach((i) => {
      lines.push(`نمایه ${i.label}: ${i.value} ${i.unit || ''} — ${i.verdict === 'fail' ? 'نامطلوب' : 'نیازمند توجه'}. ${i.detail && i.detail.note ? i.detail.note : ''}`);
    });
  }
  hardFail.forEach((h) => {
    const map = {
      INCOMPLETE: 'آزمون به پایان نرسید.',
      REPEATED_DEVTOOLS: 'تلاش مکرر برای باز کردن ابزار توسعه‌دهنده.',
      AUTOMATION_OR_TAMPER: 'نشانه استفاده از ابزار خودکار یا دستکاری درخواست‌ها.',
      RESPONSE_TIME_IMPLAUSIBLE: 'زمان پاسخ‌دهی از نظر فیزیولوژیک ممکن نیست.',
      IMPOSSIBLY_FAST_SESSION: 'کل آزمون در زمانی کوتاه‌تر از امکان خواندن انجام شد.',
      VALIDITY_ATT: 'دستورالعمل‌های کنترل توجه رعایت نشد.',
      VALIDITY_F: 'پاسخ‌های غیرممکن زیاد ثبت شد.',
      VALIDITY_RND: 'الگوی پاسخ تصادفی یا رشته‌ای است.',
      VALIDITY_CONS: 'ناسازگاری بالای پاسخ‌ها.',
      VALIDITY_GAMING: 'نشانه ساختن جهت‌دار پروفایل.',
      VALIDITY_VAR: 'تنوع پاسخ غیرطبیعی کم است.'
    };
    if (map[h] && !lines.some((l) => l.includes(map[h]))) lines.push(map[h]);
  });
  return lines.slice(0, 12);
}

module.exports = { evaluate, penaltyFor, WEIGHTS };
