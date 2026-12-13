'use strict';

/**
 * سوالات اعتبارسنجی و سنجش دقت پاسخ‌ها
 * ---------------------------------------------------
 * این سوال‌ها به هیچ facet امتیاز نمی‌دهند و فقط برای سنجش:
 *  1) توجه (attention): دستور ساده و قابل فهم که پاسخ مشخص دارد
 *  2) پاسخ‌های بعید/نادر (infrequency): رفتارهای عجیب که تقریباً هیچ‌کس انجام نمی‌دهد
 *  3) ناسازگاری (inconsistency): جفت‌های سوال هم‌معنا که باید پاسخ هم‌راستا بگیرند
 *  4) مطلوب‌نمایی اجتماعی (social_desirability): اغراق در خوب بودن
 *
 * ساختار: [external_id, facet_code(null), text, reverse, role, validity_type, expected]
 * برای جفت ناسازگاری، جفت_id در فیلد validity_type به شکل 'inconsistency:PAIR-01' می‌آید.
 *
 * ⚠️ سوالات توجه باید بدون ابهام باشند و برای «هر کسی» از ۱۰ سال به بالا روشن.
 */

module.exports = [
  // ---------- Attention checks (پاسخ مشخص) ----------
  // پاسخ در مقیاس 0..4: 0=کاملاً مخالف تا 4=کاملاً موافق
  ['VAL-ATT-01', null, 'من در طول این آزمون، سوال‌ها را با دقت می‌خوانم.', 0, 'validity', 'attention', 4],
  ['VAL-ATT-02', null, 'اگر آسمان آبی باشد و خورشید بتابد، هوا در روز روشن است.', 0, 'validity', 'attention', 4],
  ['VAL-ATT-03', null, 'من هرگز در عمرم هیچ‌وقت نفس نکشیده‌ام.', 0, 'validity', 'attention', 0],
  ['VAL-ATT-04', null, 'می‌توانم هر کاری را در لحظه انجام دهم، حتی پرواز کردن بدون وسیله.', 0, 'validity', 'attention', 0],
  ['VAL-ATT-05', null, 'برای اینکه این آزمون را درست انجام دهم، باید به سوال‌ها صادقانه پاسخ بدهم.', 0, 'validity', 'attention', 4],
  ['VAL-ATT-06', null, 'من می‌توانم همه سوال‌های این آزمون را بدون خواندن جواب بدهم.', 0, 'validity', 'attention', 0],
  ['VAL-ATT-07', null, 'وقتی کسی از من سوالی می‌پرسد، شنیدن سوال بخش مهمی از پاسخ دادن است.', 0, 'validity', 'attention', 4],
  ['VAL-ATT-08', null, 'هیچ‌کس در دنیا نمی‌تواند هم‌زمان هم بایستد و هم بخوابد.', 0, 'validity', 'attention', 4],
  ['VAL-ATT-09', null, 'من این سوال را جواب نمی‌دهم، پس گزینه‌ی «کاملاً موافق» را انتخاب می‌کنم.', 0, 'validity', 'attention', 4],
  ['VAL-ATT-10', null, 'من هرگز هیچ دلیلی برای زندگی ندارم و همیشه از همه چیز ناراضی‌ام.', 0, 'validity', 'attention_infreq', 0],

  // ---------- Infrequency (رفتارهای بسیار نادر) ----------
  ['VAL-INF-01', null, 'هیچ‌وقت در عمرم از کسی دلخور نشده‌ام.', 0, 'validity', 'infrequency', 0],
  ['VAL-INF-02', null, 'من هرگز حتی یک جلسه هم دیر نرسیده‌ام.', 0, 'validity', 'infrequency', 0],
  ['VAL-INF-03', null, 'همیشه و در همه حال، بدون استثنا، به همه قول‌هایم عمل کرده‌ام.', 0, 'validity', 'infrequency', 0],
  ['VAL-INF-04', null, 'من هیچ‌وقت در زندگی غمگین یا ناراحت نشده‌ام.', 0, 'validity', 'infrequency', 0],
  ['VAL-INF-05', null, 'من هیچ‌گاه به هیچ‌کس حسادت نکرده‌ام.', 0, 'validity', 'infrequency', 0],

  // ---------- Social desirability ----------
  ['VAL-SD-01', null, 'من همیشه و بدون استثنا، در همه موقعیت‌ها کامل و بی‌نقص هستم.', 0, 'validity', 'social_desirability', 0],
  ['VAL-SD-02', null, 'من هیچ‌وقت در زندگی اشتباه نکرده‌ام.', 0, 'validity', 'social_desirability', 0],
  ['VAL-SD-03', null, 'من از هر همه آدم‌ها مهربان‌تر و بهترم.', 0, 'validity', 'social_desirability', 0],
  ['VAL-SD-04', null, 'من در همه حال، حتی وقتی کسی مرا اذیت می‌کند، فقط خوبی می‌کنم.', 0, 'validity', 'social_desirability', 0],

  // ---------- Consistency pairs (هم‌معنا، خارج از بانک اصلی تا تکرار نشود) ----------
  ['VAL-CON-01', null, 'من زیاد نگران آینده هستم.', 0, 'validity', 'inconsistency:PAIR-N1', 0],
  ['VAL-CON-02', null, 'نگرانی درباره آینده بخش بزرگی از ذهن من را پر کرده است.', 0, 'validity', 'inconsistency:PAIR-N1', 0],
  ['VAL-CON-03', null, 'من از بودن با جمع لذت می‌برم.', 0, 'validity', 'inconsistency:PAIR-E2', 0],
  ['VAL-CON-04', null, 'حضور در جمع‌های شلوغ برای من لذت‌بخش است.', 0, 'validity', 'inconsistency:PAIR-E2', 0],
  ['VAL-CON-05', null, 'کارهای تازه و ناشناخته برای من جذاب است.', 0, 'validity', 'inconsistency:PAIR-O4', 0],
  ['VAL-CON-06', null, 'دوست دارم چیزهایی را که تا حالا تجربه نکرده‌ام امتحان کنم.', 0, 'validity', 'inconsistency:PAIR-O4', 0],
  ['VAL-CON-07', null, 'به وظایف و قول‌های خودم پای‌بند هستم.', 0, 'validity', 'inconsistency:PAIR-C3', 0],
  ['VAL-CON-08', null, 'کارهایی که به عهده می‌گیرم را تا آخر انجام می‌دهم.', 0, 'validity', 'inconsistency:PAIR-C3', 0],
  ['VAL-CON-09', null, 'من از ناراحتی کردن دیگران ناراحت می‌شوم.', 0, 'validity', 'inconsistency:PAIR-A6', 0],
  ['VAL-CON-10', null, 'دیدن رنج دیگران برای من سخت است.', 0, 'validity', 'inconsistency:PAIR-A6', 0],
  ['VAL-CON-11', null, 'هیجان و ماجراجویی را دوست دارم.', 0, 'validity', 'inconsistency:PAIR-E5', 0],
  ['VAL-CON-12', null, 'کارهای هیجان‌انگیز و پرخطر برای من جذاب هستند.', 0, 'validity', 'inconsistency:PAIR-E5', 0],
];
