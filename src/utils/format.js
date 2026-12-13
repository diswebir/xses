'use strict';
const TZ = process.env.APP_TIMEZONE || 'Asia/Tehran';

function fmtDate(d, withTime = false) {
  if (!d) return '—';
  const date = d instanceof Date ? d : new Date(d);
  if (isNaN(date)) return '—';
  const opts = { timeZone: TZ, calendar: 'persian', year: 'numeric', month: 'long', day: 'numeric' };
  if (withTime) Object.assign(opts, { hour: '2-digit', minute: '2-digit' });
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', opts).format(date);
  } catch (e) {
    return date.toISOString().slice(0, 10);
  }
}

function fmtNum(n, digits = 1) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  return Number(n).toLocaleString('fa-IR', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

const ROLE_FA = {
  super_admin: 'مدیر کل سامانه',
  center_owner: 'مدیر مرکز',
  psychologist: 'روان‌شناس',
  staff: 'منشی',
};

const STATUS_FA = {
  pending: 'منتظر ثبت‌نام',
  registered: 'ثبت‌نام شده',
  in_progress: 'در حال انجام',
  completed: 'تکمیل شده',
  expired: 'منقضی شده',
  revoked: 'لغو شده',
};

const LEVEL_FA = { low: 'پایین', mid: 'متوسط', high: 'بالا', uncertain: 'نامطمئن' };
const VALIDITY_FA = { valid: 'معتبر', questionable: 'قابل تردید', invalid: 'نامعتبر' };
const GENDER_FA = { female: 'زن', male: 'مرد', other: 'سایر', unspecified: 'ترجیح می‌دهم نگویم' };

module.exports = { fmtDate, fmtNum, ROLE_FA, STATUS_FA, LEVEL_FA, VALIDITY_FA, GENDER_FA };
