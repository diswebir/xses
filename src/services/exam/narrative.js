'use strict';

/**
 * تولید گزارش تحلیلی روایی (Narrative Report) — NEO PI-R
 * =====================================================================
 * از خروجی scoring.computeScores یک گزارش انسانی و حرفه‌ای می‌سازد:
 *  - خلاصه اجرایی
 *  - تحلیل هر دامنه با زبان ساده + توصیه
 *  - نقاط قوت شاخص و چالش‌های قابل توجه
 *  - پروفایل facet (۳۰ زیرمقیاس) با تفسیر کوتاه
 *  - الگوهای بین‌دامنه‌ای (مثلاً N بالا + C پایین = ریسک استرس)
 *  - توصیه‌های عملی (نه تشخیص بالینی)
 *  - هشدارهای اعتبار و محدودیت‌ها
 *
 * اصل: زبان فارسی ساده، بدون تشخیص‌گذاری بالینی، با تأکید بر «این آزمون، خودگزارشی
 * است» و لزوم تفسیر توسط متخصص.
 */

const domainsDef = require('../../content/neo-pir/domains');

const DOMAIN_TRAIT_LABEL = {
  N: 'واکنش هیجانی',
  E: 'انرژی و ارتباط اجتماعی',
  O: 'کنجکاوی و خلاقیت',
  A: 'همراهی و همدلی',
  C: 'نظم و پشتکار',
};

const DOMAIN_ADVICE = {
  N: {
    high: 'تمرین‌های آرام‌سازی (تنفس عمیق، mindfulness)، برنامه خواب منظم، و در صورت تداوم نگرانی‌های شدید، مشورت با روان‌شناس می‌تواند مفید باشد.',
    low: 'ثبات هیجانی شما سرمایه‌ای ارزشمند است؛ مراقب باشید در موقعیت‌های حساس، حساسیت لازم برای پاسخگویی به دیگران را از دست ندهید.',
    mid: 'نوسان هیجانی شما در محدوده طبیعی است؛ تمرین آگاهی از هیجان‌ها می‌تواند به مدیریت بهتر موقعیت‌های فشار کمک کند.',
  },
  E: {
    high: 'انرژی اجتماعی شما را در نقش‌های گروهی، فروش، آموزش و رهبری به کار بگیرید؛ مراقب خستگی پس از تعاملات شدید باشید.',
    low: 'به محیط‌های آرام و تمرکز عمیق تک‌نفره بها بدهید؛ ارتباطات کوچک و صمیمی را تقویت کنید و در جمع‌های بزرگ، زمان استراحت بگذارید.',
    mid: 'تعادل خوبی بین جمع و تنهایی دارید؛ بر اساس موقعیت، انتخاب آگاهانه بین فعالیت گروهی و کار عمیق داشته باشید.',
  },
  O: {
    high: 'کنجکاوی شما برای یادگیری، خلاقیت و تجربه‌های تازه ارزشمند است؛ آن را در پروژه‌های نوآورانه، هنر یا پژوهش به کار بگیرید.',
    low: 'واقع‌گرایی و تعلق به روش‌های آزموده، ثبات می‌آورد؛ در عین حال گاهی آزمودن یک ایده تازه می‌تواند رشد ایجاد کند.',
    mid: 'بین نوآوری و عملگرایی تعادل دارید؛ برای رشد، گاهی عامدانه خود را در معرض تجربه‌های تازه قرار دهید.',
  },
  A: {
    high: 'همدلی و همکاری شما در روابط و تیم‌سازی امتیاز بزرگی است؛ مراقب باشید در موقعیت‌های رقابتی، منافع خود را فراموش نکنید.',
    low: 'رویکرد مستقل و نقاد شما برای تصمیم‌های سخت لازم است؛ تقویت همدلی در ارتباط‌های نزدیک می‌تواند کیفیت روابط را بالا ببرد.',
    mid: 'تعادل خوبی بین همکاری و استقلال دارید؛ در موقعیت‌های حساس، به انگیزه‌های طرف مقابل بیشتر توجه کنید.',
  },
  C: {
    high: 'نظم و پشتکار شما را در اهداف بلندمدت یاری می‌کند؛ مراقب کمال‌گرایی و فرسودگی باشید و برای استراحت هم برنامه بگذارید.',
    low: 'انعطاف‌پذیری شما امکان سازگاری سریع با تغییر را می‌دهد؛ برای کارهای مهم، ابزارهای ساده برنامه‌ریزی (فهرست کار، یادآور، تقسیم هدف به گام‌های کوچک) کمک‌کننده است.',
    mid: 'در میانه نظم و انعطاف هستید؛ با تعیین اهداف کوچک و قابل اندازه‌گیری می‌توانید پشتکار را تقویت کنید.',
  },
};

/** الگوهای بین‌دامنه‌ای */
function detectPatterns(domains) {
  const by = Object.fromEntries(domains.map((d) => [d.code, d.T]));
  const patterns = [];
  const add = (code, title, body, severity = 'info') => patterns.push({ code, title, body, severity });

  if (by.N >= 60 && by.C <= 40) {
    add(
      'STRESS_RISK',
      'ترکیب حساسیت هیجانی با انعطاف اجرایی',
      'نمره بالای روان‌رنجوری همراه با وجدان‌گرایی پایین می‌تواند نشان‌دهنده تجربه استرس بیشتر در مواجهه با وظایف روزمره باشد. ایجاد ساختار بیرونی ساده (برنامه مکتوب، یادآور، تقسیم کار به قدم‌های کوچک) و تمرین تنظیم هیجان می‌تواند فشار را کم کند.',
      'attention'
    );
  }
  if (by.N >= 60 && by.E <= 40) {
    add(
      'WITHDRAWAL_RISK',
      'حساسیت هیجانی با گرایش به درون‌گرایی',
      'ترکیب این دو الگو ممکن است فرد را در دوره‌های فشار به سمت کناره‌گیری از ارتباط سوق دهد؛ در حالی که حمایت اجتماعی در چنین دوره‌هایی کمک‌کننده است. برنامه‌ریزی برای ارتباط‌های کوچک و منظم با افراد قابل اعتماد توصیه می‌شود.',
      'info'
    );
  }
  if (by.E >= 60 && by.O >= 60) {
    add(
      'EXPLORER',
      'انرژی اجتماعی و ذهن کاوشگر',
      'ترکیب برون‌گرایی و گشودگی بالا، الگوی «کاوشگر اجتماعی» را می‌سازد: ایده‌های تازه و ارتباطات گسترده. این ترکیب برای کارآفرینی، فروش خلاق و رهبری تحول‌خواه مساعد است، اما نیازمند مدیریت تمرکز است.',
      'positive'
    );
  }
  if (by.A >= 60 && by.C >= 60) {
    add(
      'TEAM_ANCHOR',
      'همکار قابل اعتماد',
      'توافق‌پذیری بالا همراه با وجدان‌گرایی بالا، الگوی «تکیه‌گاه تیم» است: قابل اعتماد، همکار و پایبند به تعهدات. مراقب بار اضافی مسئولیت‌هایی باشید که به‌خاطر همراهی می‌پذیرید.',
      'positive'
    );
  }
  if (by.N <= 40 && by.C >= 60) {
    add(
      'RESILIENT_ACHIEVER',
      'آرامش و پشتکار',
      'ترکیب ثبات هیجانی و وجدان‌گرایی بالا، الگوی عملکرد پایدار تحت فشار را نشان می‌دهد. برای نقش‌های مسئولیت‌پذیر و مدیریت بحران مناسب است.',
      'positive'
    );
  }
  if (by.O <= 40 && by.C >= 60) {
    add(
      'PRAGMATIC_EXECUTOR',
      'عملگرایی منظم',
      'ترکیب گشودگی پایین و وجدان‌گرایی بالا، اجرای دقیق و پایدار روش‌های آزموده را برجسته می‌کند. در محیط‌های با نیاز به ثبات و دقت، مزیت مهمی است.',
      'positive'
    );
  }
  if (by.E <= 40 && by.O >= 60) {
    add(
      'QUIET_CREATOR',
      'خلوت خلاق',
      'درون‌گرایی همراه با گشودگی، الگوی «خلق در سکوت» است: ایده‌های غنی که در محیط آرام شکوفا می‌شوند. برای پژوهش، نویسندگی، طراحی و تحلیل مناسب است.',
      'positive'
    );
  }
  if (by.A <= 40 && by.E >= 60) {
    add(
      'COMPETITIVE_LEADER',
      'رقابت و پیشتازی',
      'برون‌گرایی بالا همراه با توافق‌پذیری پایین، رقابت‌گری و پیشتازی را برجسته می‌کند. این الگو در فروش و مذاکره مزیت است، اما نیازمند توجه به حفظ روابط بلندمدت است.',
      'info'
    );
  }
  return patterns;
}

/** جمله‌سازی نمره */
function levelPhrase(T) {
  if (T >= 70) return 'بسیار بالا';
  if (T >= 60) return 'بالا';
  if (T >= 45) return 'متوسط';
  if (T >= 35) return 'پایین';
  return 'بسیار پایین';
}

function adviceFor(code, T) {
  const bucket = T >= 60 ? 'high' : T <= 40 ? 'low' : 'mid';
  return (DOMAIN_ADVICE[code] || {})[bucket] || '';
}

/**
 * ساخت گزارش روایی
 * @param {object} scores خروجی computeScores
 * @param {object} profile {fullName, age, gender, centerName}
 */
function buildNarrative(scores, profile = {}) {
  const name = profile.fullName || 'مراجع محترم';
  const domains = scores.domains;
  const valid = scores.overallValid;
  const sorted = domains.slice().sort((a, b) => b.T - a.T);

  const executive = {
    title: 'خلاصه اجرایی',
    paragraphs: [],
  };
  executive.paragraphs.push(
    `گزارش حاضر بر پایه پرسشنامه پنج‌عاملی شخصیت NEO PI-R و با روش سنجش تطبیقی تنظیم‌شده است. ` +
      `${name} در مجموع به ${scores.summary.answered} سوال (شامل ${scores.summary.answeredTrait} سوال شخصیت و چند سوال سنجش دقت) پاسخ داده است.`
  );
  if (!valid) {
    executive.paragraphs.push(
      '⚠️ شاخص‌های اعتبار پاسخ‌دهی نشان می‌دهد که کیفیت پاسخ‌ها با احتیاط قابل تفسیر است. ' +
        'توصیه می‌شود نتایج با مصاحبه بالینی و در صورت لزوم اجرای مجدد آزمون تکمیل شود.'
    );
  } else {
    executive.paragraphs.push(
      'شاخص‌های اعتبار پاسخ‌دهی (توجه، یکنواختی و هماهنگی پاسخ‌ها) در محدوده قابل قبول قرار دارد؛ بنابراین نتایج می‌تواند مبنای گفت‌وگوی تحلیلی باشد.'
    );
  }

  const high = sorted.filter((d) => d.T >= 60);
  const low = sorted.filter((d) => d.T <= 40);
  const veryHigh = sorted.filter((d) => d.T >= 70);
  const veryLow = sorted.filter((d) => d.T <= 30);
  const listFa = (arr) => arr.map((d) => `${d.nameFa} (${levelPhrase(d.T)})`).join('، ');

  if (veryHigh.length) {
    // فقط عوامل برجسته به‌صورت جداگانه معرفی می‌شوند
    executive.paragraphs.push(`برجسته‌ترین عامل(های) شخصیتی این پروفایل ${listFa(veryHigh)} است.`);
    if (high.length > veryHigh.length) {
      const rest = high.filter((d) => d.T < 70);
      executive.paragraphs.push(`همچنین ${listFa(rest)} در محدوده بالا قرار دارد.`);
    }
  } else if (high.length) {
    executive.paragraphs.push(`عوامل ${listFa(high)} در محدوده بالا قرار دارند.`);
  }
  if (veryLow.length) {
    executive.paragraphs.push(`در مقابل، ${listFa(veryLow)} در سطح بسیار پایین قرار دارد.`);
    if (low.length > veryLow.length) {
      executive.paragraphs.push(`همچنین ${listFa(low.filter((d) => d.T > 30))} در محدوده پایین است.`);
    }
  } else if (low.length) {
    executive.paragraphs.push(`در مقابل، ${listFa(low)} در محدوده پایین قرار دارد.`);
  }

  // جمله «قوی‌ترین/ضعیف‌ترین» فقط وقتی معنا دارد که تفاوت واقعی وجود داشته باشد
  const spread = sorted[0].T - sorted[sorted.length - 1].T;
  const hasNotable = high.length + low.length > 0;
  if (!hasNotable) {
    executive.paragraphs.push(
      'پروفایل کلی متعادل است: هیچ‌یک از پنج عامل در محدوده بسیار بالا یا بسیار پایین قرار ندارد و نمرات در محدوده متوسط جامعه توزیع شده‌اند. این الگو معمولاً نشانه انعطاف‌پذیری رفتاری است.'
    );
  } else if (spread >= 15) {
    executive.paragraphs.push(
      `گستره نمرات میان «${sorted[0].nameFa}» (T = ${sorted[0].T}) و «${sorted[sorted.length - 1].nameFa}» (T = ${sorted[sorted.length - 1].T}) فاصله معناداری دارد که نشان‌دهنده یک پروفایل متمایز است.`
    );
  } else {
    executive.paragraphs.push(
      `گستره نمرات نسبتاً فشرده است (T = ${sorted[sorted.length - 1].T} تا ${sorted[0].T})؛ بنابراین تفاوت‌های بین عوامل را باید در سطح زیرمقیاس‌ها و نه فقط نمره کلی جست‌وجو کرد.`
    );
  }

  const domainReports = domains.map((d) => ({
    code: d.code,
    nameFa: d.nameFa,
    traitLabel: DOMAIN_TRAIT_LABEL[d.code] || '',
    T: d.T,
    percentile: d.percentile,
    level: levelPhrase(d.T),
    definition: d.definitionFa,
    narrative: d.narrative,
    advice: adviceFor(d.code, d.T),
    facets: d.facets,
    color: d.color,
  }));

  const patterns = detectPatterns(domains);

  // هشدارهای اعتبار
  const validityWarnings = (scores.validity.flags || []).map((f) => ({ severity: f.severity, message: f.message }));

  // توصیه‌های عملی — مبتنی بر دامنه‌های افراطی، نه تکرار هشدارهای حقوقی
  const recommendations = [];
  const extreme = domains.filter((d) => d.T >= 60 || d.T <= 40);
  for (const d of extreme) {
    const txt = adviceFor(d.code, d.T);
    if (txt) {
      recommendations.push({
        title: `${
          d.T >= 60
            ? d.code === 'N'
              ? 'مدیریت هیجان و کاهش تنش'
              : `تقویت و استفاده از ${d.nameFa}`
            : d.code === 'N'
            ? 'حفظ آرامش و ثبات هیجانی'
            : `تقویت ${d.nameFa}`
        }`,
        text: txt,
        domain: d.code,
      });
    }
  }
  // اگر هیچ دامنه‌ای افراطی نبود، یک توصیه متعادل
  if (!recommendations.length) {
    recommendations.push({
      title: 'حفظ تعادل و رشد تدریجی',
      text: 'پروفایل شما در همه عوامل در محدوده متوسط است؛ مناسب‌ترین مسیر، تمرکز بر مهارت‌های موقعیتی (مدیریت زمان، ارتباط، حل مسئله) به‌جای تغییر ویژگی‌های پایه است.',
      domain: null,
    });
  }
  if (!valid) {
    recommendations.push({
      title: 'تکرار سنجش',
      text: 'با توجه به هشدارهای اعتبار، انجام دوباره آزمون در شرایط آرام و با تمرکز می‌تواند تصویر دقیق‌تری ارائه دهد.',
      domain: null,
    });
  }
  if (scores.strengths.length) {
    recommendations.push({
      title: 'بهره‌گیری از نقاط قوت',
      text: `ویژگی‌های برجسته شما (${scores.strengths.map((s) => s.nameFa).join('، ')}) در نقش‌ها و محیط‌هایی که به این کیفیت‌ها نیاز دارند، عملکرد و رضایت را بالا می‌برد.`,
      domain: null,
    });
  }
  if (scores.challenges.length) {
    recommendations.push({
      title: 'حوزه‌های نیازمند توجه',
      text: `در ${scores.challenges.map((s) => s.nameFa).join('، ')} ممکن است به تمرین آگاهانه یا حمایت حرفه‌ای نیاز داشته باشید؛ این‌ها نقص نیستند، فقط جهت رشد هستند.`,
      domain: null,
    });
  }

  return {
    version: '1.0',
    generatedAt: new Date().toISOString(),
    profile: {
      fullName: profile.fullName || '',
      age: profile.age || null,
      gender: profile.gender || 'unspecified',
      centerName: profile.centerName || '',
      examName: 'NEO PI-R (فرم بلند، سنجش تطبیقی)',
    },
    validity: {
      valid,
      warnings: validityWarnings,
      details: scores.validity,
    },
    executive,
    domains: domainReports,
    patterns,
    strengths: scores.strengths,
    challenges: scores.challenges,
    recommendations,
    limitations: [
      'نتایج بر مبنای خودگزارشی مراجع است و به شرایط اجرا (خواب، استرس، انگیزه) حساس است.',
      'نرم‌های به‌کاررفته در نسخه MVP نسبی هستند؛ برای گزارش بالینی معتبر، جایگزینی با نرم‌های بومی هنجاری‌شده توصیه می‌شود.',
      'این گزارش تشخیص اختلال روانی نیست؛ صرفاً توصیف الگوهای شخصیتی است.',
      'این گزارش یک ابزار خودگزارشی است و جای مصاحبه بالینی یا تشخیص تخصصی را نمی‌گیرد.',
      'برای استفاده در تصمیم‌های مهم (استخدام، درمان)، تفسیر متخصص روان‌شناسی و در صورت لزوم آزمون مکمل توصیه می‌شود.',
    ],
  };
}

module.exports = { buildNarrative, detectPatterns, levelPhrase, DOMAIN_ADVICE };
