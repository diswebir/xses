'use strict';
/**
 * server/services/quota.js — کنترل بسته، سهمیه و مجوز آزمون‌ها.
 * همه‌ی تغییرات شمارنده درون تراکنش انجام می‌شود تا سهمیه «بیش‌فروش» نشود.
 */
const db = require('../db');
const U = require('../lib/util');

async function snapshot(centerId) {
  const center = await db.centers.findOne({ where: { id: Number(centerId) } });
  if (!center) { const e = new Error('مرکز یافت نشد'); e.http = 404; throw e; }
  const pkg = center.package_id ? await db.packages.findOne({ where: { id: center.package_id } }) : null;
  const pt = pkg ? await db.package_tests.find({ where: { package_id: pkg.id } }) : [];
  const testIds = [...new Set(pt.map((x) => Number(x.test_id)))];
  const tests = testIds.length ? await db.tests.find({ where: { id: { in: testIds }, active: 1 } }) : [];
  const clientsUsed = await db.center(centerId).clients.count({ where: { archived: 0 } });
  const pending = await db.center(centerId).sessions.count({ where: { status: { in: ['queued', 'awaiting_enroll', 'in_progress'] } } });
  const total = pkg ? Number(pkg.max_assessments) : 0;
  const used = Number(center.credits_used || 0);
  const expired = center.expires_at ? new Date(String(center.expires_at).slice(0, 10) + 'T23:59:59Z') < new Date() : false;
  const allowed = new Set();
  const formParams = {};
  for (const x of pt) {
    allowed.add(Number(x.test_id));
    if (x.form_code) formParams[Number(x.test_id) + ':' + x.form_code] = x.params || {};
  }
  return {
    center, package: pkg, tests, allowed, formParams,
    credits: {
      total, used, reserved: pending, remaining: Math.max(0, total - used - pending),
      exhausted: total > 0 && used + pending >= total,
      unlimited: !total,
    },
    clients: { total: pkg ? Number(pkg.max_clients) : 0, used: clientsUsed, remaining: pkg ? Math.max(0, Number(pkg.max_clients) - clientsUsed) : 0 },
    staff: { total: pkg ? Number(pkg.max_staff) : 0 },
    expired,
    features: (pkg && pkg.features) || {},
    ok: !expired && center.status === 'active' && !!pkg,
    reason: expired ? 'اشتراک این مرکز به پایان رسیده است.' : (center.status !== 'active' ? 'وضعیت مرکز فعال نیست.' : (!pkg ? 'برای این مرکز بسته‌ای تعریف نشده است.' : '')),
  };
}

/** بررسی اجازه صدور جلسه برای آزمون/فرم مشخص */
async function canIssue(centerId, testId, formCode) {
  const s = await snapshot(centerId);
  if (!s.ok) return { ok: false, reason: s.reason, snap: s };
  if (!s.allowed.has(Number(testId))) return { ok: false, reason: 'این آزمون در بسته‌ی مرکز شما فعال نیست. برای ارتقای بسته با پشتیبانی تماس بگیرید.', snap: s };
  if (s.credits.exhausted) return { ok: false, reason: 'اعتبار آزمون این مرکز تمام شده است (' + s.credits.used + ' از ' + s.credits.total + ').', snap: s };
  if (!s.credits.unlimited && s.credits.remaining < 1) return { ok: false, reason: 'اعتبار کافی ندارید.', snap: s };
  return { ok: true, snap: s };
}

/** رزرو اعتبار + ساخت جلسه در یک تراکنش */
async function createSession(centerId, data, createdBy) {
  const c = cfg();
  const token = U.randToken(22);
  return db.tx(async (D) => {
    const center = await D.centers.findOne({ where: { id: Number(centerId) } });
    if (!center) { const e = new Error('مرکز نامعتبر'); e.http = 404; throw e; }
    const pkg = center.package_id ? await D.packages.findOne({ where: { id: center.package_id } }) : null;
    if (!pkg) { const e = new Error('بسته‌ای برای این مرکز تعریف نشده است'); e.http = 409; throw e; }
    const pt = await D.package_tests.find({ where: { package_id: pkg.id, test_id: Number(data.test_id) } });
    if (!pt.length) { const e = new Error('این آزمون در بسته‌ی مرکز فعال نیست'); e.http = 403; throw e; }
    const used = Number(center.credits_used || 0);
    const total = Number(pkg.max_assessments || 0);
    const pending = await D.sessions.count({ where: { center_id: Number(centerId), status: { in: ['queued', 'awaiting_enroll', 'in_progress'] } } });
    if (total && used + pending >= total) { const e = new Error('اعتبار آزمون این مرکز تکمیل شده است (' + used + '/' + total + ')'); e.http = 409; throw e; }
    const ttl = (data.ttl_minutes || c.defaults.qrTtlMinutes || 30);
    const id = await D.sessions.insert({
      token, center_id: Number(centerId), client_id: data.client_id || null, test_id: Number(data.test_id),
      form_id: data.form_id || null, form_code: data.form_code || 'adaptive', status: 'queued',
      pin_hash: data.pin ? await hashPin(data.pin) : null, strict_identity: data.strict_identity ? 1 : 0,
      expires_at: U.nowSql(U.addMinutes(new Date(), ttl)), created_by: createdBy, credits_charged: 0,
      answers: [], asked: [], state: null, scores: null, validity: null, proctor: [],
    });
    return { id, token };
  });
}

async function chargeCredit(centerId, sessionId) {
  return db.tx(async (D) => {
    const s = await D.sessions.findOne({ where: { id: Number(sessionId) } });
    if (!s || s.credits_charged) return false;
    await D.sessions.update({ id: Number(sessionId) }, { credits_charged: 1 });
    const c = await D.centers.findOne({ where: { id: Number(centerId) } });
    await D.centers.update({ id: Number(centerId) }, { credits_used: Number(c.credits_used || 0) + 1 });
    return true;
  });
}

async function hashPin(pin) {
  const U2 = require('../lib/util');
  const c = cfg();
  return U2.hmac(c.secret, 'pin:' + String(pin));
}
async function verifyPin(pin, hash) {
  const h = await hashPin(pin);
  return U.safeEq(h, hash);
}
function cfg() { return require('../config').get(); }

module.exports = { snapshot, canIssue, createSession, chargeCredit, verifyPin, hashPin };
