'use strict';
/**
 * Psychometric validity / integrity indices (anti-gaming layer C).
 *
 * Every index returns { code, label, value, unit, t, verdict, weight, detail }.
 * `verdict` is one of: ok | warn | fail | na
 *
 * These indices are computed on the SERVER from the recorded response log; the
 * respondent never sees them, so they cannot be strategically optimised.
 */

const META = require('./neo-meta');

const OK = 'ok', WARN = 'warn', FAIL = 'fail', NA = 'na';

function verdictFor(v, warnAt, failAt, higherIsWorse) {
  if (v === null || v === undefined || Number.isNaN(v)) return NA;
  if (higherIsWorse) return v >= failAt ? FAIL : (v >= warnAt ? WARN : OK);
  return v <= failAt ? FAIL : (v <= warnAt ? WARN : OK);
}

function tFromRaw(raw, m, sd) {
  return Math.round((50 + 10 * ((raw - m) / Math.max(0.6, sd))) * 10) / 10;
}

/**
 * @param rows  [{ code, kind, scale, domain, facet, value, scored, rt, item }]
 * @param opt   { minMsPerItem, estMinutes, facetTs, mirrorPairs, bankMeta, durationMs }
 */
function compute(rows, opt) {
  const o = opt || {};
  const trait = rows.filter((r) => r.kind === 'trait' && r.value !== null && r.value !== undefined);
  const out = [];
  const byScale = {};
  rows.forEach((r) => { if (r.scale) { (byScale[r.scale] = byScale[r.scale] || []).push(r); } });

  /* ------------------------------ L: defensiveness ------------------------ */
  const L = byScale.L || [];
  if (L.length) {
    // A "lie" hit = agreeing with an improbable virtue, or denying a common fault
    const hits = L.filter((r) => (r.item.keying === 1 ? r.value >= 3 : r.value <= 1));
    const raw = hits.length;
    const t = tFromRaw(raw, 3.2, 2.6);
    out.push({
      code: 'L', label: 'مثبت‌نمایی و دفاعی بودن', value: raw, unit: `از ${L.length} مورد`, t,
      verdict: verdictFor(t, 65, 72, true), weight: 1.4,
      detail: {
        hits: hits.map((h) => h.code),
        note: raw >= 9
          ? 'پاسخ‌ها به‌طور غیرواقع‌بینانه‌ای ایده‌آل هستند. پروفایل احتمالاً خودنمایی مثبت است، نه توصیف واقعی.'
          : raw >= 6
            ? 'کمی تمایل به نشان دادن بهترین نسخه خودتان دیده می‌شود. تفسیر با احتیاط خوانده شود.'
            : 'سطح صداقت در پاسخ‌ها در محدوده طبیعی است.'
      }
    });
  }

  /* --------------------------- F: infrequency / fantasy ------------------- */
  const F = byScale.F || [];
  if (F.length) {
    const hits = F.filter((r) => r.value >= 3);
    const raw = hits.length;
    const t = tFromRaw(raw, 0.7, 1.4);
    out.push({
      code: 'F', label: 'پاسخ‌های غیرممکن/تلفیقی', value: raw, unit: `از ${F.length} مورد`, t,
      verdict: verdictFor(raw, 4, 6, true), weight: 1.6,
      detail: {
        hits: hits.map((h) => h.code),
        note: raw >= 6
          ? 'شمار زیادی پاسخ نامعقول ثبت شده؛ نتیجه قابل اتکا نیست (یا آزمون جدی گرفته نشده).'
          : raw >= 4 ? 'چند پاسخ نامعقول دیده می‌شود؛ لازم است بازبینی شود.' : 'هیچ پاسخ غیرممکن معنی‌داری ثبت نشده است.'
      }
    });
  }

  /* ----------------------- SD: impression management ---------------------- */
  const SD = byScale.SD || [];
  if (SD.length) {
    const hits = SD.filter((r) => r.value >= 3);
    const raw = hits.length;
    out.push({
      code: 'SD', label: 'مدیریت برداشت (خودنمایی حساب‌شده)', value: raw, unit: `از ${SD.length} مورد`,
      t: tFromRaw(raw, 1.6, 1.5), verdict: verdictFor(raw, 4, 6, true), weight: 1.0,
      detail: { hits: hits.map((h) => h.code), note: raw >= 4 ? 'شخص آگاهانه سعی کرده تصویری حساب‌شده ارائه کند.' : 'نیازی به احتیاط خاص نیست.' }
    });
  }

  /* ------------------------------ ATT: attention -------------------------- */
  const ATT = byScale.ATT || [];
  if (ATT.length) {
    const wrong = ATT.filter((r) => r.value !== r.item.must);
    out.push({
      code: 'ATT', label: 'آیتم‌های کنترل توجه', value: wrong.length, unit: `خطا از ${ATT.length} مورد`,
      verdict: verdictFor(wrong.length, 1, 2, true), weight: 2.0,
      detail: {
        wrong: wrong.map((w) => ({ code: w.code, expected: w.item.must, given: w.value, stem: w.stem })),
        note: wrong.length >= 2 ? 'دستورالعمل‌های ساده رعایت نشده؛ یعنی پاسخ‌ها با دقت داده نشده‌اند.' : 'تمرکز در حد قابل قبول بود.'
      }
    });
  }

  /* ---------------------------- CONS: mirror pairs ------------------------ */
  const pairs = o.mirrorPairs || [];
  if (pairs.length) {
    const byCode = {};
    rows.forEach((r) => { byCode[r.code] = r; });
    let judged = 0, strong = 0, mild = 0;
    const conflicts = [];
    pairs.forEach((pr) => {
      const a = byCode[pr[0]], b = byCode[pr[1]];
      if (!a || !b || a.scored === null || b.scored === null) return;
      judged++;
      const d = Math.abs(a.scored - b.scored); // both expressed in trait direction
      if (d >= 3) { strong++; conflicts.push({ pair: pr, diff: d, a: a.value, b: b.value, stems: [a.stem, b.stem] }); }
      else if (d === 2) mild++;
    });
    const pct = judged ? Math.round((strong / judged) * 100) : null;
    out.push({
      code: 'CONS', label: 'بی‌ثباتی پاسخ (جفت‌های هم‌مفهوم)', value: pct, unit: `${strong} تضاد از ${judged} جفت`,
      verdict: verdictFor(pct, 30, 50, true), weight: 1.5,
      detail: {
        strong, mild, judged, conflicts: conflicts.slice(0, 6),
        note: pct === null ? 'تعداد جفت‌ها برای محاسبه کافی نبود.'
          : pct >= 50 ? 'پاسخ‌ها به دو جمله تقریباً یکسان، کاملاً مخالف است؛ ثبات پاسخ پایین است.'
            : pct >= 30 ? 'چند ناسازگاری معنادار وجود دارد؛ تفسیر دقیق‌تر نیاز به مصاحبه دارد.'
              : 'پاسخ‌ها در جفت‌های تکراری سازگار بود.'
      }
    });
  }

  /* -------------------------- response-style indices ---------------------- */
  const vals = trait.map((r) => r.value);
  if (vals.length >= 8) {
    const agree = vals.filter((v) => v >= 3).length / vals.length;
    out.push({
      code: 'ACQ', label: 'بله‌گویی (Acquiescence)', value: Math.round(agree * 100), unit: '٪ موافقت مستقل از جهت سوال',
      verdict: agree >= 0.80 || agree <= 0.20 ? WARN : (agree >= 0.90 || agree <= 0.10 ? FAIL : OK), weight: 0.7,
      detail: { note: agree >= 0.8 ? 'تقریباً به همه‌چیز «بله» گفته شده؛ نمره‌های معکوس این الگو را بی‌معنا می‌کند.' : agree <= 0.2 ? 'الگوی «نه» به همه موارد دیده می‌شود.' : 'الگوی پاسخ متوازن است.' }
    });

    const extreme = vals.filter((v) => v === 0 || v === 4).length / vals.length;
    out.push({
      code: 'EXT', label: 'افراط در پاسخ', value: Math.round(extreme * 100), unit: '٪ گزینه‌های دو سر',
      verdict: verdictFor(Math.round(extreme * 100), 70, 88, true), weight: 0.8,
      detail: { note: extreme > 0.7 ? 'فشار روی دو سر طیف؛ معمولاً با پاسخ سریع و کم‌تأمل همراه است.' : 'استفاده از طیف طبیعی است.' }
    });

    const mid = vals.filter((v) => v === 2).length / vals.length;
    out.push({
      code: 'MID', label: 'پناه به گزینه بی‌طرف', value: Math.round(mid * 100), unit: '٪ «نظری ندارم»',
      verdict: verdictFor(Math.round(mid * 100), 45, 65, true), weight: 0.9,
      detail: { note: mid > 0.45 ? 'بخش بزرگی از سوال‌ها بی‌پاسخ مانده (گزینه وسط)؛ دقت نمره پایین می‌آید.' : 'نسبت طبیعی است.' }
    });

    const m = vals.reduce((a, b) => a + b, 0) / vals.length;
    const v2 = vals.reduce((a, b) => a + (b - m) * (b - m), 0) / (vals.length - 1);
    const s = Math.sqrt(v2);
    out.push({
      code: 'VAR', label: 'تنوع پاسخ', value: Math.round(s * 100) / 100, unit: 'انحراف معیار گزینه‌ها',
      verdict: s <= 0.6 ? FAIL : (s <= 0.95 ? WARN : OK), weight: 1.1,
      detail: { note: s <= 0.95 ? 'تغییر بسیار کم بین پاسخ‌ها — نشانه «یک‌دست زدن» یا بی‌دقتی.' : 'تنوع پاسخ طبیعی است.' }
    });

    // longest identical run + lag-1 autocorrelation + entropy
    let run = 1, longest = 1;
    for (let i = 1; i < vals.length; i++) { run = vals[i] === vals[i - 1] ? run + 1 : 1; longest = Math.max(longest, run); }
    let num = 0, den1 = 0, den2 = 0;
    for (let i = 1; i < vals.length; i++) { num += (vals[i - 1] - m) * (vals[i] - m); den1 += (vals[i - 1] - m) ** 2; den2 += (vals[i] - m) ** 2; }
    const rho = den1 > 0 && den2 > 0 ? num / Math.sqrt(den1 * den2) : 0;
    const cnt = [0, 0, 0, 0, 0];
    vals.forEach((x) => cnt[x]++);
    let H = 0;
    cnt.forEach((c) => { if (c) { const p = c / vals.length; H -= p * Math.log(p); } });
    const Hn = H / Math.log(5);
    out.push({
      code: 'RND', label: 'پاسخ تصادفی / رشته‌ای', value: longest, unit: `طولانی‌ترین رشته یکسان (آنتروپی ${Math.round(Hn * 100)}٪)`,
      verdict: longest >= 12 || Hn < 0.55 ? FAIL : (longest >= 8 || Math.abs(rho) > 0.75 ? WARN : OK), weight: 1.3,
      detail: { longest, rho: Math.round(rho * 100) / 100, entropy: Math.round(Hn * 100) / 100, distribution: cnt, note: longest >= 12 ? 'رشته طولانی یکسان؛ الگوی انسانی نیست.' : 'الگوی پاسخ طبیعی است.' }
    });
  }

  /* ------------------------------- RT profile ----------------------------- */
  const rts = trait.filter((r) => r.rt && r.rt > 0).map((r) => r.rt);
  if (rts.length >= 10) {
    const sorted = rts.slice().sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)];
    const mean = rts.reduce((a, b) => a + b, 0) / rts.length;
    const cv = Math.sqrt(rts.reduce((a, b) => a + (b - mean) ** 2, 0) / (rts.length - 1)) / mean;
    const tooFast = rts.filter((r, i) => r < (o.minMsPerItem || 900)).length;
    const fastShare = tooFast / rts.length;
    out.push({
      code: 'RT', label: 'زمان پاسخ‌دهی', value: Math.round(med / 100) / 10, unit: 'میانه ثانیه به هر سوال',
      verdict: (cv < 0.08 && med < 1500) || fastShare > 0.5 ? FAIL : (fastShare > 0.25 || cv < 0.14 ? WARN : OK),
      weight: 1.0,
      detail: {
        median_ms: med, mean_ms: Math.round(mean), cv: Math.round(cv * 100) / 100,
        too_fast: tooFast, too_fast_share: Math.round(fastShare * 100),
        p10: sorted[Math.floor(sorted.length * 0.1)], p90: sorted[Math.floor(sorted.length * 0.9)],
        note: cv < 0.14 ? 'زمان پاسخ‌ها یکنواختِ غیرانسانی است (الگوی ماشین یا پاسخ سریع بدون خواندن).' : 'پروفایل زمانی طبیعی است.'
      }
    });
  }

  /* ---------------------------- IRT person fit ---------------------------- */
  if (o.grm && trait.length >= 12) {
    const byDomain = {};
    trait.forEach((r) => { (byDomain[r.domain] = byDomain[r.domain] || []).push(r); });
    const perDomain = [];
    let worst = 0;
    Object.keys(byDomain).forEach((d) => {
      const rs = byDomain[d];
      if (rs.length < 6) return;
      const theta = (o.perDomain && o.perDomain[d] && o.perDomain[d].theta) || 0;
      const grm = o.grm;
      let z = 0;
      rs.forEach((r) => {
        const p = grm.categoryProbs(theta, r.item);
        let cum = 0;
        for (let k = 0; k < r.scored; k++) cum += p[k];
        const obs = cum + p[r.scored] / 2;
        z += (obs - 0.5) / Math.sqrt(Math.max(1e-6, obs * (1 - obs)));
      });
      const std = z / Math.sqrt(rs.length);
      perDomain.push({ domain: d, z: Math.round(std * 100) / 100, n: rs.length });
      worst = Math.max(worst, Math.abs(std));
    });
    out.push({
      code: 'FIT', label: 'برازش الگوی پاسخ (IRT)', value: Math.round(worst * 100) / 100, unit: 'بیشترین انحراف معیار یافته',
      verdict: verdictFor(worst, 2.2, 3.0, true), weight: 1.0,
      detail: { per_domain: perDomain, note: worst > 2.2 ? 'الگوی پاسخ با هیچ سطح واقعی از صفت سازگار نیست (پاسخ‌های در هم‌عنصر یا ساختگی).' : 'الگوی پاسخ با مدل سازگار است.' }
    });
  }

  /* ---------------------------- flat profile ------------------------------ */
  if (o.facetTs && o.facetTs.length >= 12) {
    const arr = o.facetTs.map((x) => x.T);
    const m = arr.reduce((a, b) => a + b, 0) / arr.length;
    const s = Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / (arr.length - 1));
    out.push({
      code: 'SML', label: 'پروفایل بی‌تفاوت (کف‌شده)', value: Math.round(s * 10) / 10, unit: 'پراکندگی ۳۰ نمره ریزمقیاس',
      verdict: s < 2.2 ? FAIL : (s < 3.4 ? WARN : OK), weight: 0.6,
      detail: { note: s < 3.4 ? 'همه نمره‌ها نزدیک هم هستند؛ یا فرد واقعاً بی‌تفاضل است یا پاسخ‌ها یکدست ساخته شده‌اند.' : 'پروفایل تمایزهای معنادار دارد.' }
    });
  }

  /* ------------- profile elevation & desirability (whole-profile) --------- */
  if (o.perDomain && Object.keys(o.perDomain).length >= 5) {
    const Ts = ['N', 'E', 'O', 'A', 'C'].map((d) => (o.perDomain[d] ? 50 + 10 * (o.perDomain[d].theta || 0) : 50));
    const elv = Ts.reduce((a, b) => a + b, 0) / Ts.length;
    // desirable direction: high E/O/A/C, low N  (Edwards-style desirability, approximated at domain level)
    const soc = ((100 - Ts[0]) + Ts[1] + Ts[2] + Ts[3] + Ts[4]) / 5;
    const spread = Math.max.apply(null, Ts) - Math.min.apply(null, Ts);
    out.push({
      code: 'ELV', label: 'بالا بودن کل پروفایل', value: Math.round(elv * 10) / 10, unit: 'میانگین پنج نمره T',
      verdict: elv >= 70 ? FAIL : elv >= 63 ? WARN : OK, weight: 1.1,
      detail: { T: Ts.map((x) => Math.round(x * 10) / 10), spread: Math.round(spread), note: elv >= 70 ? 'هر پنج عامل هم‌زمان در محدوده بسیار بالا هستند؛ چنین ترکیبی در واقعیت بسیار نادر است.' : spread < 6 && elv >= 58 ? 'پروفایل بی‌تفاضل و بالاتر از میانگین در همه عوامل.' : 'سطح کلی پروفایل در محدوده منطقی است.' }
    });
    out.push({
      code: 'SOC', label: 'قابلیت قبول اجتماعی پاسخ‌ها', value: Math.round(soc * 10) / 10, unit: 'میانگین T مطلوبِ اجتماعی',
      verdict: soc >= 70 ? FAIL : soc >= 65 ? WARN : OK, weight: 1.3,
      detail: { note: soc >= 70 ? 'پاسخ‌ها عمدتاً در جهت «آدم ایده‌آل» هستند؛ احتمال خودنمایی مثبت بالاست.' : soc >= 65 ? 'کمی تمایل به نشان‌دادن نسخه مطلوب.' : 'جهت‌گیری پاسخ‌ها متعادل است.' }
    });
    if (soc >= 70 || (elv >= 70 && spread < 18)) {
      o.__positive_impression = true;
    }
  }

  /* ------------------------- faking direction rules ----------------------- */
  const dom = o.perDomain || {};
  const getT = (d) => (dom[d] ? 50 + 10 * (dom[d].theta || 0) : null);
  const Lt = out.find((x) => x.code === 'L'), Ft = out.find((x) => x.code === 'F'), SDt = out.find((x) => x.code === 'SD');
  const NT = getT('N'), CT = getT('C'), AT = getT('A');
  const rules = [];
  if ((Lt && Lt.t >= 65 && NT !== null && NT <= 35) || o.__positive_impression) rules.push({ code: 'POSITIVE_IMPRESSION', label: 'نمایانگری مثبت (Faking Good)', note: 'پروفایل به‌طرز غیرواقع‌بینانی مطلوب ترسیم شده است؛ نتیجه برای تصمیم واقعی قابل اتکا نیست.' });
  if (Ft && (Ft.verdict === FAIL) && NT !== null && NT >= 75 && CT !== null && CT <= 30) rules.push({ code: 'NEGATIVE_IMPRESSION', label: 'نمایانگری منفی (Faking Bad)', note: 'ترکیب پاسخ‌های غیرممکن با ادعای همزمان علائم شدید و بی‌مسئولیتی؛ الگوی اغراق یا عدم همکاری.' });
  if (SDt && SDt.value >= 5 && LT(Lt) <= 3) rules.push({ code: 'SELF_PRESENTATION', label: 'کنترل تصویر', note: 'فرد آگاهانه تصویر مورد نظر را مدیریت کرده است.' });
  if (rules.length) out.push({
    code: 'GAMING', label: 'تشخیص جهت‌دار ساختن پروفایل', value: rules.length, unit: 'قاعده فعال',
    verdict: rules.some((r) => r.code !== 'SELF_PRESENTATION') ? FAIL : WARN, weight: 1.8,
    detail: { rules }
  });

  function LT(x) { return x ? (x.value || 0) : 0; }

  /* ---------------------------- completion rate --------------------------- */
  const skipped = rows.filter((r) => r.value === null || r.value === undefined).length;
  if (skipped) {
    out.push({
      code: 'MISS', label: 'پاسخ‌های ناcomplete', value: skipped, unit: 'آیتم',
      verdict: verdictFor(skipped, 3, 10, true), weight: 0.8, detail: {}
    });
  }

  const weightSum = out.reduce((a, b) => a + (b.weight || 0), 0);
  const loss = out.reduce((a, b) => a + (b.verdict === FAIL ? (b.weight || 1) * 100 : b.verdict === WARN ? (b.weight || 1) * 35 : 0), 0);
  const validityScore = Math.max(0, Math.min(100, Math.round(100 - (weightSum ? loss / weightSum : 0))));
  const anyFail = out.some((x) => x.verdict === FAIL);
  const anyWarn = out.some((x) => x.verdict === WARN);

  return {
    indices: out,
    validity_score: validityScore,
    verdict: anyFail ? 'fail' : anyWarn ? 'warn' : 'ok',
    summary: {
      counts: {
        ok: out.filter((x) => x.verdict === OK).length,
        warn: out.filter((x) => x.verdict === WARN).length,
        fail: out.filter((x) => x.verdict === FAIL).length,
        na: out.filter((x) => x.verdict === NA).length
      },
      trait_items: trait.length,
      validity_items: rows.filter((r) => r.kind !== 'trait').length
    }
  };
}

/** mirror pair list resolved from the bank (only pairs the respondent actually saw) */
function pairsFromBank(bankItems, askedCodes) {
  const set = {};
  (askedCodes || []).forEach((c) => { set[c] = 1; });
  const seen = {};
  const pairs = [];
  (bankItems || []).forEach((it) => {
    if (!it.mirror || !set[it.code]) return;
    if (seen[it.mirror]) { pairs.push([seen[it.mirror], it.code]); seen[it.mirror] = null; }
    else seen[it.mirror] = it.code;
  });
  return pairs;
}

module.exports = { compute, pairsFromBank, verdictFor, tFromRaw, OK, WARN, FAIL, NA };
