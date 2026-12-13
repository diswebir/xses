'use strict';
/** Tenancy + auditing. The only place allowed to set ctx.center / ctx.scope. */

const db = require('../core/db');
const ids = require('../core/ids');
const config = require('../core/config');
const logger = require('../core/logger');
const { E } = require('../core/errors');

const CENTER_CACHE = new Map();
const TTL = 30000;

async function loadCenter(centerId) {
  if (!centerId) return null;
  const hit = CENTER_CACHE.get(centerId);
  if (hit && hit.until > Date.now()) return hit.row;
  const row = await db.one('SELECT * FROM centers WHERE id = ?', [centerId]);
  if (row) CENTER_CACHE.set(centerId, { row, until: Date.now() + TTL });
  return row;
}
/**
 * Same row, looked up by the public slug that appears in /c/<slug> URLs.
 * Cached under a namespaced key, and the numeric id is warmed too so the
 * console and the public page never disagree.
 */
async function loadCenterBySlug(slug) {
  const s = String(slug || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,70}$/.test(s)) return null;
  const key = 'slug:' + s;
  const hit = CENTER_CACHE.get(key);
  if (hit && hit.until > Date.now()) return hit.row;
  const row = await db.one('SELECT * FROM centers WHERE slug = ? AND deleted_at IS NULL', [s]);
  if (row) {
    CENTER_CACHE.set(key, { row, until: Date.now() + TTL });
    CENTER_CACHE.set(row.id, { row, until: Date.now() + TTL });
  }
  return row || null;
}

function forgetCenter(centerId) {
  const hit = CENTER_CACHE.get(centerId);
  if (hit && hit.row && hit.row.slug) CENTER_CACHE.delete('slug:' + hit.row.slug);
  CENTER_CACHE.delete(centerId);
}

/**
 * Binds the request to a tenant. Every module calls this first.
 * A user whose center_id does not match the requested one is rejected outright.
 */
async function bind(ctx, requestedId) {
  if (!ctx.user) throw E.unauthorized();
  const own = ctx.user.center_id;
  const want = requestedId ? Number(requestedId) : own;
  if (ctx.user.role === 'platform_owner' || ctx.user.role === 'platform_staff') {
    // platform users may view a centre only through impersonation
    if (!want) return null;
    const c = await loadCenter(want);
    if (!c) throw E.notFound('مرکز یافت نشد.');
    ctx.center = c;
    ctx.scope = c.id;
    return c;
  }
  if (want && want !== own) {
    logger.warn('cross-tenant access attempt', { user: ctx.user.id, own, want, path: ctx.path, ip: ctx.ip });
    throw E.forbidden('دسترسی به داده مرکز دیگر مجاز نیست.');
  }
  if (!own) throw E.forbidden('حساب شما به هیچ مرکزی متصل نیست.');
  const c = await loadCenter(own);
  if (!c) throw E.notFound('مرکز شما یافت نشد.');
  if (c.status === 'suspended') throw E.forbidden('دسترسی این مرکز موقتاً بسته شده است.');
  ctx.center = c;
  ctx.scope = c.id;
  return c;
}

function settings(center, key, fallback) {
  const s = ids.parseJsonSafe(center && center.settings, {}) || {};
  const d = config.tenantDefaults;
  if (key === 'anticheat') return Object.assign({}, d.anticheat, s.anticheat || {});
  if (key === 'adaptive') return Object.assign({}, config.adaptive, s.adaptive || {});
  if (s[key] !== undefined) return s[key];
  return d[key] !== undefined ? d[key] : fallback;
}

/* --------------------------------- audit ---------------------------------- */

const ACTIONS = {
  login: 'ورود', logout: 'خروج', 'login_fail': 'ورود ناموفق',
  'center.create': 'ایجاد مرکز', 'center.update': 'ویرایش مرکز', 'center.suspend': 'تعلیق مرکز', 'center.activate': 'فعال‌سازی مرکز',
  'center.impersonate': 'ورود به‌جای مرکز', 'center.export': 'خروجی داده مرکز', 'center.delete_req': 'درخواست حذف داده',
  'plan.create': 'ایجاد بسته', 'plan.update': 'ویرایش بسته', 'plan.delete': 'حذف بسته', 'plan.tests': 'تغییر دسترسی آزمون بسته',
  'sub.create': 'ساخت اشتراک', 'sub.renew': 'تمدید اشتراک', 'sub.change': 'تغییر بسته',
  'user.create': 'ایجاد کاربر', 'user.update': 'ویرایش کاربر', 'user.disable': 'غیرفعال‌سازی کاربر', 'user.password': 'تغییر رمز',
  'staff.create': 'افزودن پرسنل', 'staff.remove': 'حذف پرسنل',
  'client.create': 'ثبت مراجع', 'client.update': 'ویرایش مراجع', 'client.delete': 'حذف مراجع', 'client.merge': 'ادغام مراجع',
  'assign.create': 'انتساب آزمون', 'assign.cancel': 'لغو انتساب', 'assign.qr': 'مشاهده QR', 'assign.resend': 'ارسال مجدد لینک',
  'test.start': 'شروع آزمون', 'test.finish': 'پایان آزمون', 'test.abandon': 'رها کردن آزمون', 'test.terminate': 'خاتمه دادن مدیر',
  'report.view': 'مشاهده گزارش', 'report.publish': 'انتشار گزارش', 'report.reject': 'رد گزارش', 'report.amend': 'ویرایش تفسیر', 'report.void': 'باطل گزارش',
  'report.share': 'لینک اشتراک', 'test.flag': 'پرچم اعتبار',
  'plan.item_edit': 'ویرایش آیتم', 'plan.test_create': 'ایجاد آزمون', 'plan.item_import': 'ورود بانک سوال',
  'settings.update': 'تغییر تنظیمات', 'backup.create': 'پشتیبان‌گیری', 'install': 'نصب'
};

async function audit(ctx, actionKey, target, meta) {
  try {
    await db.run(
      `INSERT INTO audit_log (center_id, actor_id, actor_role, action, target_type, target_id, meta, ip, ua, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,NOW())`,
      [
        (ctx.center && ctx.center.id) || (ctx.user && ctx.user.center_id) || null,
        ctx.user ? ctx.user.id : null,
        ctx.user ? ctx.user.role : 'anonymous',
        actionKey,
        target && target.type ? target.type : null,
        target && target.id ? String(target.id).slice(0, 60) : null,
        meta ? JSON.stringify(meta) : null,
        (ctx.ip || '').slice(0, 45),
        (ctx.ua || '').slice(0, 280)
      ]
    );
  } catch (e) {
    logger.warn('audit write failed', { action: actionKey, err: e.message });
  }
  if (meta && meta._flash) ctx.flash = { type: 'ok', text: ACTIONS[actionKey] || actionKey };
}

function actionLabel(k) { return ACTIONS[k] || k; }

module.exports = { bind, loadCenter, loadCenterBySlug, forgetCenter, settings, audit, ACTIONS, actionLabel, CENTER_CACHE };
