'use strict';

/**
 * لایه زبان و قالب‌بندی نمایش
 * ---------------------------------------------------
 * فارسی کامل + آماده‌سازی برای افزودن زبان (fa/en).
 * همه رشته‌های عمومی رابط در src/i18n/fa.js نگهداری می‌شوند.
 */

const fa = require('../i18n/fa');

function t(key, vars = {}, locale = 'fa') {
  const dict = locale === 'fa' ? fa : fa;
  const parts = String(key).split('.');
  let val = dict;
  for (const p of parts) {
    if (val && typeof val === 'object' && p in val) val = val[p];
    else return key;
  }
  if (typeof val !== 'string') return key;
  return val.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
}

/** تنظیمات نمایشی اعداد/تاریخ/واحدها */
function displayLocale() {
  return 'fa-IR';
}

module.exports = { t, locales: ['fa'], displayLocale };
