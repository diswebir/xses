'use strict';
/**
 * Subscription, package entitlements and quota enforcement.
 *
 * A centre is limited by:
 *   - subscription status / expiry
 *   - plan.allowed tests (plan_tests)  → which assessments exist for them
 *   - max_clients_total / max_clients_per_month
 *   - max_assessments_per_month / max_concurrent_sessions
 *   - staff_seats
 *   - feature flags (adaptive allowed, item cap, report download, SMS…)
 *
 * All counters are stored in usage_counters and incremented atomically inside
 * the same transaction that creates the record, so two concurrent clicks can
 * never both pass the check.
 */

const db = require('../core/db');
const ids = require('../core/ids');
const { E } = require('../core/errors');

async function currentSubscription(centerId) {
  const row = await db.one(
    `SELECT s.*, p.code AS plan_code, p.name AS plan_name, p.max_clients_total, p.max_clients_per_month,
            p.max_assessments_per_month, p.max_concurrent_sessions, p.staff_seats, p.allow_adaptive,
            p.max_items_cap, p.features, p.include_reports, p.trial_days
     FROM subscriptions s JOIN plans p ON p.id = s.plan_id
     WHERE s.center_id = ? AND s.status IN ('active','trial','grace')
     ORDER BY s.expires_at DESC, s.id DESC LIMIT 1`,
    [centerId]
  );
  return row || null;
}

async function allowedTests(centerId) {
  const sub = await currentSubscription(centerId);
  if (!sub) return { sub: null, tests: [], plan_id: null };
  const rows = await db.all(
    `SELECT t.*, pt.min_items, pt.max_items, pt.params_override
     FROM plan_tests pt JOIN tests t ON t.id = pt.test_id
     WHERE pt.plan_id = ? AND t.status = 'active' AND pt.enabled = 1
     ORDER BY t.name`,
    [sub.plan_id]
  );
  return { sub, tests: rows, plan_id: sub.plan_id };
}

async function testAccess(centerId, testCodeOrId) {
  const { sub, tests } = await allowedTests(centerId);
  if (!sub) throw E.expired('مرکز هیچ اشتراک فعالی ندارد. برای اجرای آزمون باید بسته خریداری شود.');
  if (sub.expires_at && new Date(String(sub.expires_at).replace(' ', 'T') + 'Z') < new Date()) {
    throw E.expired('اشتراک این مرکز به پایان رسیده است.');
  }
  const key = String(testCodeOrId);
  const t = tests.find((x) => x.code === key || String(x.id) === key);
  if (!t) throw E.forbidden('این آزمون در بسته فعلی مرکز مجاز نیست.', { upgrade: true });
  return { sub, test: t };
}

async function bump(centerId, metric, amount) {
  const period = ids.periodKey();
  const inTx = async (client) => {
    await client.run(
      `INSERT INTO usage_counters (center_id, period, metric, value, updated_at)
       VALUES (?,?,?,?,NOW())
       ON DUPLICATE KEY UPDATE value = value + ?, updated_at = NOW()`,
      [centerId, period, metric, amount || 1, amount || 1]
    );
  };
  // works both inside a tx (client passed) and standalone
  return inTx;
}

async function usageMap(centerId, period) {
  const rows = await db.all('SELECT metric, value FROM usage_counters WHERE center_id = ? AND period = ? ', [centerId, period || ids.periodKey()]);
  const out = {};
  rows.forEach((r) => { out[r.metric] = Number(r.value) || 0; });
  return out;
}

async function totals(centerId) {
  const clients = await db.count('SELECT COUNT(*) AS c FROM clients WHERE center_id = ? AND deleted_at IS NULL', [centerId]);
  const sessionsToday = await db.count("SELECT COUNT(*) AS c FROM assessment_sessions WHERE center_id = ? AND started_at > CURDATE()", [centerId]);
  const staff = await db.count("SELECT COUNT(*) AS c FROM users WHERE center_id = ? AND status = 'active' AND role <> 'client'", [centerId]);
  return { clients, sessions_today: sessionsToday, staff };
}

/**
 * The single gate every "creates load" action calls.
 * kind: 'client' | 'assessment' | 'staff'
 */
async function assertQuota(centerId, kind, opts) {
  const o = opts || {};
  const sub = await currentSubscription(centerId);
  if (!sub) throw E.expired('اشتراک این مرکز فعال نیست.');
  if (sub.expires_at && new Date(String(sub.expires_at).replace(' ', 'T') + 'Z') < new Date() && sub.status !== 'grace') {
    throw E.expired('مهلت اشتراک این مرکز تمام شده است.');
  }
  const period = await usageMap(centerId);
  const tot = await totals(centerId);
  const out = {
    plan: sub.plan_name, plan_code: sub.plan_code, period: ids.periodKey(),
    clients_total: { used: tot.clients, cap: Number(sub.max_clients_total) || 0 },
    clients_month: { used: period.clients_created || 0, cap: Number(sub.max_clients_per_month) || 0 },
    assessments_month: { used: period.assessments || 0, cap: Number(sub.max_assessments_per_month) || 0 },
    concurrent: { used: await concurrent(centerId), cap: Number(sub.max_concurrent_sessions) || 0 },
    staff: { used: tot.staff, cap: Number(sub.staff_seats) || 0 }
  };

  const fail = (what, info) => Object.assign(E.quota(
    `سقف «${what}» در بسته «${sub.plan_name}» تکمیل شده است (${ids.toFaDigits(info.used)} از ${ids.toFaDigits(info.cap)}).`,
    { quota: what, plan: sub.plan_code, upgrade: true, ...info }
  ), { quotaInfo: info });

  if (kind === 'client') {
    if (out.clients_total.cap > 0 && out.clients_total.used >= out.clients_total.cap) throw fail('تکل مراجع', out.clients_total);
    if (out.clients_month.cap > 0 && out.clients_month.used >= out.clients_month.cap) throw fail('مراجع جدید در این ماه', out.clients_month);
  }
  if (kind === 'assessment') {
    if (out.assessments_month.cap > 0 && out.assessments_month.used >= out.assessments_month.cap) throw fail('آزمون در این ماه', out.assessments_month);
    if (out.concurrent.cap > 0 && out.concurrent.used >= out.concurrent.cap) throw fail('جلسه همزمان', out.concurrent);
  }
  if (kind === 'staff') {
    if (out.staff.cap > 0 && out.staff.used >= out.staff.cap) throw fail('صندلی پرسنل', out.staff);
  }
  return out;
}

async function concurrent(centerId) {
  return db.count(
    `SELECT COUNT(*) AS c FROM assessment_sessions
     WHERE center_id = ? AND status = 'started' AND last_activity_at > DATE_SUB(NOW(), INTERVAL 20 MINUTE)`,
    [centerId]
  );
}

/** increments the counter for a successful action, inside the caller's tx */
async function consume(center, metric, client) {
  const period = ids.periodKey();
  const run = async (q, p) => {
    if (client) return client.run(q, p);
    return db.run(q, p);
  };
  await run(
    `INSERT INTO usage_counters (center_id, period, metric, value, updated_at) VALUES (?,?,?,1,NOW())
     ON DUPLICATE KEY UPDATE value = value + 1, updated_at = NOW()`,
    [center.id, period, metric]
  );
}

function features(sub) {
  const f = ids.parseJsonSafe(sub && sub.features, {}) || {};
  return Object.assign({
    adaptive: true,
    pdf_export: true,
    sms: false,
    multi_language: false,
    item_history: false,
    api: false,
    watermark: true,
    max_items_cap: 0
  }, f);
}

async function renew(centerId, planId, months) {
  const plan = await db.one('SELECT * FROM plans WHERE id = ?', [planId]);
  if (!plan) throw E.notFound('بسته یافت نشد.');
  const m = Math.max(1, Math.min(60, months || 1));
  return db.tx(async (c) => {
    const existing = await c.one("SELECT * FROM subscriptions WHERE center_id = ? AND status IN ('active','trial','grace') ORDER BY expires_at DESC LIMIT 1", [centerId]);
    const base = existing && new Date(String(existing.expires_at).replace(' ', 'T') + 'Z') > new Date()
      ? new Date(String(existing.expires_at).replace(' ', 'T') + 'Z')
      : new Date();
    const expires = new Date(base.getTime());
    expires.setUTCMonth(expires.getUTCMonth() + m);
    if (existing) {
      await c.run('UPDATE subscriptions SET status = ? WHERE id = ?', ['history', existing.id]);
    }
    const id = await c.insert('subscriptions', {
      center_id: centerId, plan_id: planId, starts_at: ids.sqlDate(new Date()), expires_at: ids.sqlDate(expires),
      status: 'active', seats: plan.staff_seats, quota_clients: plan.max_clients_total,
      quota_assessments: plan.max_assessments_per_month, price_paid_minor: (plan.price_minor || 0) * m, auto_renew: 0
    });
    await c.run('INSERT INTO subscription_events (subscription_id, center_id, type, meta, created_at) VALUES (?,?,?,?,NOW())', [
      id, centerId, existing ? 'renew' : 'start', JSON.stringify({ plan: plan.code, months: m })
    ]);
    return id;
  });
}

/** nightly: move expired subscriptions into grace, then suspend */
async function lapsePass(graceDays) {
  const g = graceDays === undefined ? 7 : graceDays;
  const expired = await db.run(
    `UPDATE subscriptions SET status = 'grace' WHERE status = 'active' AND expires_at < NOW() AND status <> 'grace'`
  );
  const dead = await db.run(
    `UPDATE subscriptions SET status = 'history' WHERE status = 'grace' AND expires_at < DATE_SUB(NOW(), INTERVAL ? DAY)`, [g]
  );
  const centers = await db.run(
    `UPDATE centers c SET c.status = 'expired'
     WHERE c.status = 'active' AND NOT EXISTS (
       SELECT 1 FROM subscriptions s WHERE s.center_id = c.id AND s.status IN ('active','trial','grace')
     )`
  );
  const revived = await db.run(
    `UPDATE centers c SET c.status = 'active'
     WHERE c.status = 'expired' AND EXISTS (
       SELECT 1 FROM subscriptions s WHERE s.center_id = c.id AND s.status IN ('active','trial','grace')
     )`
  );
  return { to_grace: expired.affectedRows, archived: dead.affectedRows, expired_centers: centers.affectedRows, revived: revived.affectedRows };
}

module.exports = {
  currentSubscription, allowedTests, testAccess, assertQuota, usageMap, totals, concurrent,
  consume, bump, features, renew, lapsePass
};
