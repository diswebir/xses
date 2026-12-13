/**
 * XSES - Professional report generation (Persian)
 * Builds the final clinical-style analysis for NEO PI-R results.
 */

const { normTitle, bandForScore } = require('./scoring');

const FACET_TITLES = {
  // Neuroticism (N)
  N1_anxiety: 'آسایش و نگرانی (Anxiety)',
  N2_angry_hostility: 'عصبانیت و دشمنی (Angry Hostility)',
  N3_depression: 'افسردگی و کاستی از لذت (Depression)',
  N4_self_consciousness: 'خجالت و آگاهی از الذات (Self-Consciousness)',
  N5_impulsiveness: 'جستجوی هیجانی و سرعت‌عمل (Impulsiveness)',
  N6_vulnerability: 'ضعف و نفوذپذیری (Vulnerability)',
  // Extraversion (E)
  E1_warmth: 'گرم و مهربان (Warmth)',
  E2_gregariousness: 'متعلقیت اجتماعی (Gregariousness)',
  E3_assertiveness: 'اقدام و باسواد (Assertiveness)',
  E4_activity: 'فعالیت و سرشاط (Activity)',
  E5_excitement_seeking: 'جستجوی هیجان و تعصب (Excitement Seeking)',
  E6_positive_emotions: 'احاسيس مثبت (Positive Emotions)',
  // Openness (O)
  O1_fantasy: 'تخیل و خیال‌پرستی (Fantasy)',
  O2_aesthetics: 'هنر و زیبایی‌شناسی (Aesthetics)',
  O3_feelings: 'احساسات (Feelings)',
  O4_actions: 'اقدام و تجربه چیزهای جدید (Actions)',
  O5_ideas: 'افکار و ایده‌های جدید (Ideas)',
  O6_values: 'ارزش و سنت (Values)',
  // Agreeableness (A)
  A1_trust: 'اعتماد به دیگران (Trust)',
  A2_straightforwardness: 'صریح بودن و صدق (Straightforwardness)',
  A3_altruism: 'هم‌دلی و ایثار (Altruism)',
  A4_compliance: 'پیروی و تعهد (Compliance)',
  A5_modesty: 'تواضع (Modesty)',
  A6_tender_mindedness: 'مهربانی و حساسیت (Tender-Mindedness)',
  // Conscientiousness (C)
  C1_competence: 'کفایت و صلاحیت (Competence)',
  C2_order: 'ترتیب و سازماندهی (Order)',
  C3_dutifulness: 'وظیفه‌پرستی (Dutifulness)',
  C4_achievement_striving: 'dlوجول موفقیت (Achievement Striving)',
  C5_self_discipline: 'انضباط الذات (Self-Discipline)',
  C6_deliberation: 'فکر و دقت-weighted (Deliberation)'
};

function facetTitle(facetKey) {
  return FACET_TITLES[facetKey] || facetKey;
}

function generateReport(scored, validity, sessionInfo = {}) {
  const {
    rawDomainScores, rawFacetScores, tScores, percentiles, bands,
    facetAnalysis, domainBands
  } = scored;

  const domainSummary = [];
  for (const dom of ['N', 'E', 'O', 'A', 'C']) {
    if (!rawDomainScores[dom]) continue;
    const b = domainBands[dom] || bandForScore(rawDomainScores[dom].mean);
    domainSummary.push({
      domain: dom,
      title: normTitle(dom),
      mean: rawDomainScores[dom].mean,
      tScore: tScores[dom],
      percentile: percentiles[dom],
      band: b
    });
  }

  const facets = [];
  for (const [fkey, fa] of Object.entries(facetAnalysis)) {
    facets.push({
      key: fkey,
      title: facetTitle(fkey),
      rawMean: fa.rawMean,
      tScore: fa.tScore,
      percentile: fa.percentile,
      band: fa.band,
      interpretation: fa.interpretation
    });
  }

  return {
    sessionInfo,
    completedAt: new Date().toISOString(),
    overallSummary: buildOverallSummary(domainSummary, validity),
    domainSummary,
    facets,
    validity: buildValidityText(validity),
    recommendations: buildRecommendations(domainSummary, validity),
    disclaimer: 'این گزارش بر اساس پاسخ‌های خود فرد در آزمون NEO PI-R تهیه شده است و نه تنها معیار تشخیصی نهایی نیست. تفسیر نهایی باید توسط یک روانشناس متخصص با در نظر گرفتن شرایط کلان فرد انجام شود. نمرات خام باید با normes محلی مقایسه شوند.'
  };
}

function buildValidityText(validity) {
  const { flags, lieAvg, infrequent, inconsistentPairs, consistencyChecked } = validity || {};
  const pieces = [];
  if (lieAvg !== null) pieces.push(`میانگین مقیاس صحت‌پذیری (lie): ${lieAvg} از ۵`);
  if (infrequent !== undefined) pieces.push(`پاسخ‌های نایمنحه: ${infrequent}`);
  if (inconsistentPairs !== undefined) pieces.push(`عدم سازگاری پاسخ‌های تکراری: ${inconsistentPairs} از ${consistencyChecked || 0}`);
  if (flags && flags.length) {
    flags.forEach((f) => pieces.push(`• ${f.message}`));
  }
  if (!pieces.length) pieces.push('هیچ علامت ناخوانده‌ای در نحوه پاسخ‌دهی مشاهد نشد.');
  return pieces.join('\n');
}

function buildOverallSummary(domainSummary, validity) {
  const lines = [];
  lines.push('خلاصه کلی نتیجه آزمون NEO PI-R:');
  for (const d of domainSummary) {
    lines.push(
      `- ${d.title}: نمره خام ${d.mean.toFixed(2)} از ۵ ، T-اسکور ${d.tScore} ، percentil ${d.percentile} — وضعیت: ${d.band.label} (${d.band.description})`
    );
  }
  const hasFlags = validity && validity.flags && validity.flags.length;
  lines.push(hasFlags ? 'اشکال در صفت پاسخ‌ها یافت شد — توصیه می‌شود امتحان دوباره گرفته شود.' : 'پاسخ‌ها بدون علامت کاهش در صحت بوده است.');
  return lines.join('\n');
}

function buildRecommendations(domainSummary, validity) {
  const recs = [];
  recs.push('نتایج باید توسط روانشناس متخصص بررسی و با منابع کلان فرد (تاریخچه، مشاهدات، تست‌های تکمیلی) تأیید شود.');
  if (validity && validity.flags && validity.flags.some((f) => f.type === 'lie')) {
    recs.push('امتیاز lie بالا نشان می‌دهد فرد سعی کرده است تصویر خوشایندی از خود نشان دهد؛ پیشنهاد می‌شود در جلسه مشاوره به این موضوع پرداخت.');
  }
  if (validity && validity.flags && validity.flags.some((f) => f.type === 'violations')) {
    recs.push('تذکرات امنیتی زیاد در زمان امتحان — اعتبار پاسخ‌ها می‌تواند تحت اثر باشد؛ reconsider کنید.');
  }
  recs.push('برای تصمیم‌های مهم (استخدام، درمانی، مشاوره) این تست تنها یکی از منابع است؛ هرگز به تنهایی مورد اعتماد قرار نگیرد.');
  return recs.join('\n');
}

module.exports = { generateReport, FACET_TITLES };
