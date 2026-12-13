'use strict';
/**
 * server/services/validity.js — شاخص‌های اعتبار پاسخ‌دهی.
 * ATT دقت | INF ناهمخوانی جفت‌ها | ACQ پذیرش‌گرایی | SD برداشت اجتماعی
 * RT زمان واکنش | PTR الگوی تکراری | PRS پروکتور
 * خروجی: verdict ∈ ok | caution | invalid + دلایل قابل نمایش در گزارش.
 */
const P = require('./psychometrics');

function med(a) { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
function sd(a) { if (a.length < 2) return 0; const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) * (y - m), 0) / (a.length - 1)); }
function round(v, n = 2) { const m = Math.pow(10, n); return Math.round(v * m) / m; }

function check(bank, asked, opts = {}) {
  const V = (opts.norms && opts.norms.validity) || {};
  const reasons = [];
  const flags = [];
  let score = 0;
  const normal = asked.filter((r) => r.kind === 'normal');

  // ۱) دقت / آیتم‌های مراقبت
  const att = asked.filter((r) => r.kind === 'attention');
  const attFail = att.filter((r) => r.k !== (r.expect != null ? r.expect : (bank.byCode[r.code] || {}).expect)).length;
  const attMax = V.attention_max_fails != null ? V.attention_max_fails : 1;
  const ATT = { n: att.length, fails: attFail, ok: attFail <= attMax, label: 'سوالات سنجش دقت' };
  if (att.length && attFail >= att.length && att.length >= 2) {
    reasons.push('همه ' + att.length + ' سوال سنجش دقت اشتباه پاسخ داده شد؛ الگوی پاسخ‌دهی تصادفی است.');
    score += 4.5; flags.push('attention'); flags.push('random_responding');
  } else if (att.length && attFail > attMax) {
    reasons.push('پاسخ نادرست به ' + attFail + ' مورد از ' + att.length + ' سوال سنجش دقت (بی‌دقیقی یا پاسخ تصادفی).');
    score += 3 + 1.2 * (attFail - attMax); flags.push('attention');
  } else if (att.length && attFail > 0) { reasons.push('یک خطا در سوال سنجش دقت ثبت شد.'); score += 1; }

  // ۲) ناهمخوانی در جفت‌های هم‌مفهومی (شرط: آیتم‌های镜像 با pair_id)
  const byPair = {};
  for (const r of normal) { const it = bank.byCode[r.code] || {}; if (it.pair_id) (byPair[it.pair_id] = byPair[it.pair_id] || []).push(r); }
  let pairs = 0, bad = 0, sumDiff = 0;
  for (const k of Object.keys(byPair)) {
    const g = byPair[k];
    if (g.length < 2) continue;
    pairs++;
    const d = Math.abs(g[0].e - g[1].e);
    sumDiff += d;
    if (d >= 3) bad++;
  }
  const INF = { pairs, inconsistent: bad, rate: pairs ? round(bad / pairs * 100, 1) : 0, mean_diff: pairs ? round(sumDiff / pairs, 2) : 0, label: 'ناهمخوانی پاسخ‌های تکراری' };
  const infR = pairs ? bad / pairs : 0;
  if (infR > (V.inf_reject || 0.25)) { reasons.push('نرخ ناهمخوانی ' + round(infR * 100, 0) + '٪ است: پاسخ‌های مشابه در فاصله‌های مختلف با هم نمی‌خوانند.'); score += 3; flags.push('inconsistency'); }
  else if (infR > (V.inf_warn || 0.12)) { reasons.push('چند پاسخ ناهمخوان در سوال‌های تکراری دیده شد.'); score += 1.5; }

  // ۳) پذیرش‌گرایی (acquiescence): فاصله‌ی میانگین پاسخ به آیتم‌های مستقیم و معکوس
  const fwd = normal.filter((r) => !(bank.byCode[r.code] || {}).reverse).map((r) => r.k);
  const rev = normal.filter((r) => (bank.byCode[r.code] || {}).reverse).map((r) => r.k);
  const mF = fwd.length ? fwd.reduce((a, b) => a + b, 0) / fwd.length : 2;
  const mR = rev.length ? rev.reduce((a, b) => a + b, 0) / rev.length : 2;
  const acq = mF - mR;
  const ACQ = { forward_mean: round(mF, 2), reverse_mean: round(mR, 2), diff: round(acq, 2), z: round(acq / 0.8, 2), label: 'سوگیری پذیرش‌گرایی' };
  if (Math.abs(acq / 0.8) > (V.acq_warn || 1.5)) { reasons.push('الگوی پاسخ‌دهی بیشتر بر پایه «موافق بودن» یا «مخالف بودن» است تا محتوای سوال.'); score += 1.5; flags.push('acquiescence'); }

  // ۴) برداشت اجتماعی (دروغ‌سنج خودارائه‌ای مثبت)
  const sdItems = asked.filter((r) => r.kind === 'validity_sd');
  let ideal = 0;
  let honest = 0;
  for (const r of sdItems) { const it = bank.byCode[r.code] || {}; if (it.reverse) honest++; else ideal += r.k; }
  const sdRaw = ideal;
  const sdMax = (sdItems.length - honest) * 4 || 1;
  const sdZ = round(((sdRaw / sdMax) * 4 - 1.9) / 0.62, 2);
  const SD = { raw: sdRaw, max: sdMax, z: sdZ, label: 'مدیریت برداشت اجتماعی (دروغ‌سنج)' };
  if (sdZ > (V.sd_reject || 2.4)) { reasons.push('پاسخ‌ها الگوی «کمال غیرممکن» دارد؛ احتمال خودارائه‌ای بسیار مثبت (دروغ‌سنج فعال).'); score += 3; flags.push('impression_management'); }
  else if (sdZ > (V.sd_warn || 1.8)) { reasons.push('کمی تمایل به نشان دادن خود در حالت ایده‌آل دیده می‌شود.'); score += 1; }

  // ۵) زمان واکنش
  const rts = normal.map((r) => r.rt).filter((x) => x > 0);
  const medRt = med(rts);
  const fastShare = rts.length ? rts.filter((x) => x < (V.rt_floor_ms || 900)).length / rts.length : 0;
  const RT = { median_ms: Math.round(medRt), sd_ms: Math.round(sd(rts)), fast_share: round(fastShare * 100, 1), label: 'زمان پاسخ‌دهی' };
  if (rts.length > 8 && medRt < (V.rt_fast_median_ms || 1400)) { reasons.push('سرعت پاسخ‌دهی غیرطبیعی است (میانه ' + Math.round(medRt) + ' میلی‌ثانیه) — خوانده نشدن سوال محتمل.'); score += 2.5; flags.push('speeding'); }
  else if (rts.length > 8 && med(rts) > 0 && sd(rts) < (V.rt_uniform_sd_ms || 350)) { reasons.push('زمان پاسخ‌دهی بسیار یکنواخت است؛ احتمال الگوپاسخ‌دهی (نه تفکر).'); score += 1.5; }
  if (fastShare > 0.45) { reasons.push(round(fastShare * 100, 0) + '٪ پاسخ‌ها زیر آستانه‌ی حداقل زمان ثبت شد.'); score += 1.5; }

  // ۶) الگوی تکراری (perseveration)
  let run = 1, maxRun = 1;
  for (let i = 1; i < normal.length; i++) { run = normal[i].k === normal[i - 1].k ? run + 1 : 1; maxRun = Math.max(maxRun, run); }
  const PTR = { longest_run: maxRun, threshold: V.ptr_run || 6, label: 'تکرار یک گزینه' };
  if (maxRun >= (V.ptr_run || 6)) { reasons.push('انتخاب یک گزینه به‌صورت ' + maxRun + ' بار پشت‌سرهم تکرار شده است.'); score += 2; flags.push('perseveration'); }

  // ۸) برازش مدل (person-fit): آیا الگوی پاسخ با ویژگی‌های روان‌سنجی سوالات (a,b) سازگار است؟
  const FIT = { r: null, n: 0, label: 'همخوانی الگوی پاسخ با مدل' };
  const sc = opts.scores && opts.scores.domains ? opts.scores.domains : null;
  if (sc) {
    const pts = [];
    for (const r of normal) {
      const it = bank.byCode[r.code] || {};
      const sd = sc[it.domain];
      if (!sd || sd.theta == null || !isFinite(sd.theta)) continue;
      pts.push([sd.theta - (it.b || 0), r.e]);
    }
    FIT.n = pts.length;
    if (pts.length >= 25) {
      const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
      const my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
      let sxy = 0, sxx = 0, syy = 0;
      for (const p of pts) { sxy += (p[0] - mx) * (p[1] - my); sxx += (p[0] - mx) * (p[0] - mx); syy += (p[1] - my) * (p[1] - my); }
      if (sxx > 0 && syy > 0) {
        FIT.r = round(sxy / Math.sqrt(sxx * syy), 3);
        const fitMin = V.fit_min != null ? V.fit_min : 0.12;
        if (FIT.r < fitMin) { reasons.push('الگوی پاسخ‌ها با سختی و جهت سوالات همخوان نیست (r=' + FIT.r.toFixed(2) + ')؛ احتمال پاسخ تصادفی یا بی‌دقت.'); score += 2.5; flags.push('poor_fit'); }
      }
    }
  }

  // ۷) پروکتورینگ
  const pr = opts.proctor || {};
  const PROCTOR = { score: pr.score || 0, events: pr.events || 0, critical: pr.critical || 0, label: 'پایش محیط اجرا' };
  if ((pr.critical || 0) >= 2) { reasons.push('رویدادهای حساس محیط اجرا (' + pr.critical + ' مورد) ثبت شده است.'); score += 2.5; flags.push('proctor'); }
  else if ((pr.score || 0) > 6) { reasons.push('اختلال در محیط اجرا (خروج از تمام‌صفحه/تغییر تب) ثبت شد.'); score += 1; }

  // همگرایی روش‌ها: دو نشانه مستقلِ بی‌دقتی با هم، وزن بیشتری دارند
  const careless = ['attention', 'inconsistency', 'speeding', 'perseveration', 'acquiescence', 'random_responding'];
  const hits = flags.filter((f) => careless.indexOf(f) >= 0);
  if (hits.length >= 2) {
    reasons.push('دو نشانه مستقل از بی‌دقیقی در پاسخ‌نامه همزمان دیده شد (' + hits.slice(0, 3).join('، ') + ').');
    score += 1.5;
  }

  let verdict = 'ok';
  if (score >= 5) verdict = 'invalid';
  else if (score >= 2.5) verdict = 'caution';
  const LABEL = { ok: 'قابل اتکا', caution: 'با احتیاط تفسیر شود', invalid: 'نامعتبر — نیاز به تکرار' };

  return {
    verdict, verdict_label: LABEL[verdict], score: round(score, 2), reasons, flags,
    indices: { ATT, INF, ACQ, SD, RT, PTR, FIT, PROCTOR },
  };
}

module.exports = { check };
