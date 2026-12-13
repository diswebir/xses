'use strict';

/**
 * قالب‌بندی نمایش — همه اعداد به رقم فارسی در لایه ویو
 */

const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

/** تبدیل ارقام لاتین به فارسی */
function faNum(input) {
  if (input === null || input === undefined) return '';
  return String(input).replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)]);
}

/** عدد با جداکننده هزارگان فارسی */
function faInt(n) {
  const num = Number(n || 0);
  if (!Number.isFinite(num)) return '۰';
  return faNum(num.toLocaleString('en-US')).replace(/,/g, '٬');
}

/** درصد با رقم اعشار */
function faPct(n, digits = 0) {
  const num = Number(n || 0);
  const v = digits > 0 ? num.toFixed(digits) : String(Math.round(num));
  return faNum(v.replace('.', '٫')) + '٪';
}

function faT(val) {
  return faNum(val);
}

/** تبدیل دقیقه به متن خوانا */
function faMinutes(min) {
  const m = Math.max(0, Math.round(Number(min) || 0));
  if (m < 60) return `${faNum(m)} دقیقه`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${faNum(h)} ساعت و ${faNum(r)} دقیقه` : `${faNum(h)} ساعت`;
}

/** نمایش مبلغ تومان */
function faToman(n) {
  return `${faInt(n)} تومان`;
}

module.exports = { faNum, faInt, faPct, faT, faMinutes, faToman, FA_DIGITS };
