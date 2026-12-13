'use strict';
/**
 * server/services/proctor.js — سیاست پایش و رویدادهای ضدتقلب.
 * هر رویداد وزن دارد؛ با عبور از آستانه‌ها اقدام سامانه تعیین می‌شود:
 *   warn (هشدار به کاربر) → lock (مکث اجباری) → void (ابطال جلسه)
 */
const CATALOG = {
  session_opened: { w: 0, lvl: 'info', t: 'باز شدن صفحه آزمون' },
  enroll_ok: { w: 0, lvl: 'info', t: 'ثبت‌نام و تأیید هویت موفق' },
  start: { w: 0, lvl: 'info', t: 'شروع آزمون' },
  fullscreen_enter: { w: 0, lvl: 'info', t: 'ورود به حالت تمام‌صفحه' },
  fullscreen_exit: { w: 2, lvl: 'warn', t: 'خروج از حالت تمام‌صفحه' },
  tab_switch: { w: 2, lvl: 'warn', t: 'تغییر تب یا پنهان شدن صفحه' },
  focus_lost: { w: 1, lvl: 'warn', t: 'از دست رفتن فوکوس پنجره' },
  copy_attempt: { w: 2, lvl: 'warn', t: 'تلاش برای کپی متن' },
  paste_attempt: { w: 2, lvl: 'warn', t: 'تلاش برای چسباندن متن' },
  context_menu: { w: 1, lvl: 'warn', t: 'باز کردن منوی راست‌کلیک' },
  selection_attempt: { w: 1, lvl: 'info', t: 'تلاش برای انتخاب متن' },
  devtools_shortcut: { w: 3, lvl: 'critical', t: 'کلید ابزار توسعه‌دهنده (F12/View Source)' },
  multi_answer: { w: 3, lvl: 'critical', t: 'تلاش برای ثبت پاسخ خارج از گردش آزمون' },
  nav_attempt: { w: 1, lvl: 'warn', t: 'تلاش برای بازگشت به سوال قبلی' },
  out_of_order: { w: 3, lvl: 'critical', t: 'درخواست سوال خارج از ترتیب' },
  device_mismatch: { w: 4, lvl: 'critical', t: 'عدم تطابق دستگاه/شبکه با جلسه' },
  fast_response: { w: 1, lvl: 'info', t: 'پاسخ سریع‌تر از آستانه (ثبت شد، در اعتبار لحاظ می‌شود)' },
  idle: { w: 1, lvl: 'info', t: 'بی‌فعالی طولانی' },
  offline: { w: 1, lvl: 'warn', t: 'قطع اتصال اینترنت' },
  resume: { w: 0, lvl: 'info', t: 'بازیابی جلسه پس از قطعی' },
  heartbeat_lost: { w: 2, lvl: 'warn', t: 'قطع ضربان جلسه' },
  submit: { w: 0, lvl: 'info', t: 'ثبت نهایی پاسخ‌ها' },
  timeout: { w: 0, lvl: 'warn', t: 'پایان زمان آزمون' },
};

const POLICY = {
  strict: { warn_at: 3, lock_at: 7, void_at: 12, critical_vo: 2, min_item_ms: 1200 },
  standard: { warn_at: 5, lock_at: 10, void_at: 16, critical_vo: 3, min_item_ms: 900 },
  off: { warn_at: 999, lock_at: 9999, void_at: 9999, critical_vo: 999, min_item_ms: 0 },
};

function grade(mode, events) {
  const p = POLICY[mode] || POLICY.standard;
  let score = 0, critical = 0, warn = 0, counts = {};
  for (const e of events) {
    const c = CATALOG[e.type] || { w: 1, lvl: e.level || 'info' };
    score += c.w * (e.n || 1);
    counts[e.type] = (counts[e.type] || 0) + (e.n || 1);
    if (c.lvl === 'critical') critical += (e.n || 1);
    if (c.lvl === 'warn') warn += (e.n || 1);
  }
  let action = 'none';
  if (critical >= p.critical_vo || score >= p.void_at) action = 'void';
  else if (score >= p.lock_at) action = 'lock';
  else if (score >= p.warn_at) action = 'warn';
  return { score, critical, warn, counts, action, policy: p };
}

function describe(events) {
  return events.map((e) => ({ ...e, title: (CATALOG[e.type] || {}).t || e.type, level: (CATALOG[e.type] || {}).lvl || e.level || 'info' }));
}

module.exports = { CATALOG, POLICY, grade, describe };
