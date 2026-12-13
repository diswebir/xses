'use strict';
const db = require('../db');
const { BizError } = require('../errors');
const { parseJsonCol } = require('../utils/json');

/** اشتراک فعال مرکز (بازه‌ی زمانی معتبر + وضعیت active). */
async function activeSubscription(centerId) {
  const sub = await db.one(
    `SELECT s.*, p.name AS package_name FROM center_subscriptions s
       JOIN packages p ON p.id = s.package_id
      WHERE s.center_id = ? AND s.status = 'active' AND s.starts_at <= UTC_TIMESTAMP() AND s.ends_at > UTC_TIMESTAMP()
      ORDER BY s.ends_at DESC LIMIT 1`,
    [centerId]
  );
  if (!sub) return null;
  sub.tests = parseJsonCol(sub.tests_json, []);
  return sub;
}

/** تعداد مراجعین متمایز که در بازه‌ی اشتراک برایشان آزمون ثبت شده. */
async function clientsUsedInSubscription(centerId, startsAt) {
  const r = await db.one(
    'SELECT COUNT(DISTINCT client_id) AS c FROM assignments WHERE center_id = ? AND created_at >= ?',
    [centerId, startsAt]
  );
  return Number(r.c);
}

async function clientAlreadyCounted(centerId, clientId, startsAt) {
  const r = await db.one(
    'SELECT id FROM assignments WHERE center_id = ? AND client_id = ? AND created_at >= ? LIMIT 1',
    [centerId, clientId, startsAt]
  );
  return !!r;
}

/** کنترل سهمیه: بررسی اشتراک، آزمون مجاز و سقف مراجعین. */
async function assertCanAssign(centerId, clientId, testCode) {
  const sub = await activeSubscription(centerId);
  if (!sub) throw new BizError('NO_SUBSCRIPTION', 'اشتراک فعال برای این مرکز وجود ندارد.', 403);
  if (!sub.tests.includes(testCode)) throw new BizError('TEST_NOT_IN_PACKAGE', 'این آزمون در بسته‌ی مرکز نیست.', 403);
  const counted = await clientAlreadyCounted(centerId, clientId, sub.starts_at);
  if (!counted) {
    const used = await clientsUsedInSubscription(centerId, sub.starts_at);
    if (used >= sub.max_clients) {
      throw new BizError('CLIENT_QUOTA', 'سقف تعداد مراجعین بسته‌ی شما تکمیل شده است.', 403);
    }
  }
  return sub;
}

module.exports = { activeSubscription, clientsUsedInSubscription, assertCanAssign };
