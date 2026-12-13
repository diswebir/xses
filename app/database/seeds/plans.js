'use strict';
/**
 * Seed: packages (plans), plan↔test entitlements and platform defaults.
 * Prices are Iranian-toman minor units (1 unit = 1 Toman); edit freely.
 */

const ids = require('../../src/core/ids');

const PLANS = [
  {
    code: 'STARTER', name: 'پایه', sort: 10,
    description: 'برای مطب‌های تک‌نفره و شروع کار. آزمون نئو با موتور تطبیقی، تا ۱۵۰ مراجع.',
    price_minor: 149000000, billing_period: 'year',
    max_clients_total: 150, max_clients_per_month: 25, max_assessments_per_month: 30,
    max_concurrent_sessions: 3, staff_seats: 2, allow_adaptive: 1, max_items_cap: 34,
    include_reports: 1,
    features: { adaptive: true, pdf_export: true, sms: false, item_history: false, api: false, watermark: true, review_queue: true, analytics: 'basic' }
  },
  {
    code: 'CLINIC', name: 'کلینیکی', sort: 20,
    description: 'مناسب مراکز مشاوره با چند درمانگر. مراجع نامحدود در ماه، مانیتورینگ زنده، exports.',
    price_minor: 329000000, billing_period: 'year',
    max_clients_total: 0, max_clients_per_month: 200, max_assessments_per_month: 220,
    max_concurrent_sessions: 12, staff_seats: 6, allow_adaptive: 1, max_items_cap: 50,
    include_reports: 1,
    features: { adaptive: true, pdf_export: true, sms: true, item_history: true, api: false, watermark: true, review_queue: true, analytics: 'full', exports: true, multi_staff: true }
  },
  {
    code: 'PRO', name: 'حرفه‌ای', sort: 30,
    description: 'مراکز تشخیصی و استخدامی: فرم کامل ۲۴۰ سوالی، گزارش‌دسته‌جمعی، API، پشتیبانی اختصاصی.',
    price_minor: 749000000, billing_period: 'year',
    max_clients_total: 0, max_clients_per_month: 1000, max_assessments_per_month: 1200,
    max_concurrent_sessions: 40, staff_seats: 20, allow_adaptive: 1, max_items_cap: 0,
    include_reports: 1,
    features: { adaptive: true, fixed_full: true, pdf_export: true, sms: true, item_history: true, api: true, watermark: true, review_queue: true, analytics: 'full', exports: true, multi_staff: true, bulk_assign: true, geofence: true, custom_branding: true }
  },
  {
    code: 'TRIAL', name: 'آزمایشی ۱۴ روزه', sort: 5,
    description: 'دسترسی کامل به آزمون نئو برای ۱۴ روز و ۱۰ مراجع.',
    price_minor: 0, billing_period: 'once',
    max_clients_total: 10, max_clients_per_month: 10, max_assessments_per_month: 12,
    max_concurrent_sessions: 2, staff_seats: 2, allow_adaptive: 1, max_items_cap: 34,
    include_reports: 1,
    features: { adaptive: true, pdf_export: true, sms: false, item_history: false, api: false, watermark: true, review_queue: true, analytics: 'basic', trial: true }
  }
];

async function seed(ctx) {
  const now = ids.sqlDate(new Date());
  const made = [];
  for (const p of PLANS) {
    const exists = await ctx.one('SELECT id FROM plans WHERE code = ?', [p.code]);
    const row = {
      code: p.code, name: p.name, description: p.description, price_minor: p.price_minor, setup_minor: 0,
      currency: 'IRT', billing_period: p.billing_period,
      max_clients_total: p.max_clients_total, max_clients_per_month: p.max_clients_per_month,
      max_assessments_per_month: p.max_assessments_per_month, max_concurrent_sessions: p.max_concurrent_sessions,
      staff_seats: p.staff_seats, allow_adaptive: p.allow_adaptive, max_items_cap: p.max_items_cap,
      include_reports: p.include_reports, features: JSON.stringify(p.features),
      status: 'active', sort: p.sort, created_at: now, updated_at: now
    };
    if (exists) {
      await ctx.update('plans', row, 'code = ?', [p.code]);
      made.push({ id: exists.id, code: p.code, updated: true });
    } else {
      const id = await ctx.insert('plans', row);
      made.push({ id, code: p.code, updated: false });
    }
  }
  const settings = [
    ['platform.version', '1.0.0'],
    ['platform.installed_at', now],
    ['platform.default_timezone', 'Asia/Tehran'],
    ['platform.default_locale', 'fa'],
    ['platform.consent_version', '1.0'],
    ['platform.release_mode', 'review'],
    ['platform.retention_days', '3650'],
    ['platform.report_footer', 'این گزارش بر پایه پاسخ‌های خودسنجی تهیه شده و جایگزین تشخیص بالینی نیست.']
  ];
  for (const s of settings) {
    await ctx.run('INSERT INTO platform_settings (k, v, updated_at) VALUES (?,?,NOW()) ON DUPLICATE KEY UPDATE v = VALUES(v), updated_at = NOW()', [s[0], s[1]]);
  }
  return made;
}

module.exports = { name: 'plans', seed, PLANS };
