'use strict';
/** اعتبارسنجی strict ورودی‌ها — هر فیلد باید اعلام شود؛ فیلد ناشناخته نادیده گرفته می‌شود. */
function str(v, o = {}) {
  let s = v == null ? '' : String(v);
  if (o.trim !== false) s = s.trim();
  if (o.lower) s = s.toLowerCase();
  if (o.max != null && s.length > o.max) err(o.label || 'text', 'حداکثر ' + o.max + ' کاراکتر');
  if (o.min != null && s.length < o.min) { if (o.required) err(o.label || 'text', 'حداقل ' + o.min + ' کاراکتر'); }
  if (!s) { if (o.required) err(o.label || 'text', 'الزامی است'); return o.def != null ? o.def : ''; }
  if (o.pattern && !o.pattern.test(s)) err(o.label || 'text', o.message || 'قالب نامعتبر');
  return s;
}
function int(v, o = {}) {
  if (v === '' || v == null) { if (o.required) err(o.label || 'number', 'الزامی است'); return o.def != null ? o.def : null; }
  const n = Number(v);
  if (!Number.isFinite(n) || !Number.isInteger(n)) err(o.label || 'number', 'عدد صحیح وارد کنید');
  if (o.min != null && n < o.min) err(o.label || 'number', 'کمینه ' + o.min);
  if (o.max != null && n > o.max) err(o.label || 'number', 'بیشینه ' + o.max);
  return n;
}
function bool(v, o = {}) {
  if (typeof v === 'boolean') return v;
  if (v === 1 || v === '1' || v === 'true' || v === 'on') return true;
  if (v === 0 || v === '0' || v === 'false' || v === 'off') return false;
  return o.def === true;
}
function oneOf(v, list, o = {}) {
  const s = str(v, o);
  if (!s) return o.def != null ? o.def : null;
  if (!list.includes(s)) err(o.label || 'value', 'مجاز نیست: ' + list.join(' | '));
  return s;
}
function date(v, o = {}) {
  const s = str(v, o);
  if (!s) return o.def || null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) err(o.label || 'date', 'قالب تاریخ YYYY-MM-DD');
  return s;
}
function email(v, o = {}) {
  const s = str(v, { ...o, lower: true, max: 120 });
  if (!s) return o.def || '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) err('ایمیل', 'قالب نامعتبر');
  return s;
}
function mobile(v, o = {}) {
  const s = str(v, o).replace(/[^\d+]/g, '');
  if (!s) return o.def || '';
  if (!/^(\+?98|0)?9\d{9}$/.test(s) && s.length < 8) err('موبایل', 'قالب نامعتبر');
  return s;
}
function err(field, msg) {
  const e = new Error(msg);
  e.code = 'E_VALIDATION';
  e.field = field;
  e.http = 422;
  throw e;
}
module.exports = { str, int, bool, oneOf, date, email, mobile, err };
