'use strict';
/**
 * The cron worker. Shared hosting has no reliable queue or WebSocket, so the
 * whole "background" is one idempotent tick that a cron job calls every few
 * minutes. It is safe to run it twice; every step is a bounded UPDATE.
 */

const db = require('../core/db');
const config = require('../core/config');
const ids = require('../core/ids');
const cr = require('../core/crypto');
const logger = require('../core/logger');
const session = require('../http/session');
const sec = require('../http/security');

const ABANDON_AFTER_MIN = 45;
const GRACE_DAYS = 7;

function perfNow() { try { return require('perf_hooks').performance.now(); } catch (e) { return Date.now(); } }

async function runAll(opts) {
  const o = opts || {};
  const t0 = perfNow();
  const out = { started: ids.sqlDate(new Date()), sessions_closed: 0, assignments_expired: 0, subs_lapsed: 0, notifications: 0, jobs: 0, failed: 0, done: 0, gc: null, steps: [] };

  const steps = [
    ['assignments', async () => {
      const r = await db.run("UPDATE assignments SET status = 'expired' WHERE status = 'pending' AND expires_at < NOW()");
      out.assignments_expired = r.affectedRows;
      return r.affectedRows;
    }],
    ['sessions', async () => {
      const rows = await db.all(
        `SELECT id, center_id, assignment_id, code FROM assessment_sessions
         WHERE status = 'started' AND last_activity_at < DATE_SUB(NOW(), INTERVAL ${ABANDON_AFTER_MIN} MINUTE) LIMIT 200`);
      for (const sess of rows) {
        await db.run("UPDATE assessment_sessions SET status = 'abandoned', terminated_reason = 'timeout_idle', completed_at = NOW() WHERE id = ?", [sess.id]);
        if (sess.assignment_id) await db.run("UPDATE assignments SET status = 'pending' WHERE id = ? AND status = 'started'", [sess.assignment_id]);
        await db.run("INSERT INTO session_events (session_id, center_id, seq, type, severity, meta, created_at) VALUES (?,?,?,?,?,?,NOW())",
          [sess.id, sess.center_id, 0, 'IDLE_TIMEOUT', 3, JSON.stringify({ via: 'cron' })]);
      }
      out.sessions_closed = rows.length;
      return rows.length;
    }],
    ['subscriptions', async () => lapse()],
    ['jobs', async () => jobs(out, o)],
    ['notifications', async () => notifications(out)],
    ['usage', async () => usageRollup()],
    ['gc', async () => { const g = await session.gc(); sec.sweepMemory(); out.gc = g; return g; }]
  ];
  for (const st of steps) {
    const v = await safe(st[1]);
    out.steps.push([st[0], v]);
    if (st[0] === 'subscriptions' && v >= 0) out.subs_lapsed = v;
  }

  out.finished = ids.sqlDate(new Date());
  out.ms = Math.round(perfNow() - t0);
  try { await db.insert('backup_markers', { center_id: null, kind: 'cron', filename: 'tick-' + ids.dayKey(), bytes: 0, created_at: ids.sqlDate(new Date()) }); } catch (e) { /* marker is cosmetic */ }
  return out;
}

async function lapse() {
  const now = ids.sqlDate(new Date());
  const g = await db.run(`UPDATE subscriptions SET status = 'grace' WHERE status IN ('active','trial') AND expires_at < ? AND expires_at > DATE_SUB(?, INTERVAL ${GRACE_DAYS} DAY)`, [now, now]);
  const due = await db.all("SELECT id, center_id, plan_id FROM subscriptions WHERE status IN ('active','trial','grace') AND expires_at < DATE_SUB(?, INTERVAL ? DAY) LIMIT 100", [now, GRACE_DAYS]);
  for (const s of due) {
    await db.run("UPDATE subscriptions SET status = 'expired' WHERE id = ?", [s.id]);
    await db.insert('subscription_events', { center_id: s.center_id, subscription_id: s.id, type: 'expired', kind: 'expired', created_at: now, meta: JSON.stringify({ via: 'cron' }) });
    await db.insert('notifications', {
      center_id: s.center_id, to_type: 'staff', to: 'inbox', channel: 'inbox', template: 'billing.expired',
      subject: 'اشتراک به پایان رسید', body: 'اشتراک این مرکز تمام شده است. برای ادامه صدور کد QR از بخش «بسته‌ها» اقدام کنید؛ تا ۷ روز پس از پایان، فرصت تمدید دارید.',
      payload: JSON.stringify({ subscription: s.id }), status: 'pending', created_at: now
    });
  }
  await db.run(`UPDATE centers c SET c.status = 'suspended'
    WHERE c.status IN ('trial','active') AND c.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.center_id = c.id AND s.status IN ('active','trial','grace'))
      AND c.created_at < DATE_SUB(?, INTERVAL 30 DAY)`, [now]);
  return g.affectedRows + due.length;
}

async function jobs(out, o) {
  const rows = await db.all("SELECT * FROM jobs WHERE status = 'queued' AND run_at <= NOW() ORDER BY run_at LIMIT 40");
  for (const j of rows) {
    await db.run("UPDATE jobs SET status = 'running', attempts = attempts + 1 WHERE id = ?", [j.id]);
    try {
      await handle(j);
      await db.run("UPDATE jobs SET status = 'done', done_at = NOW(), last_error = NULL WHERE id = ?", [j.id]);
      out.done++; out.jobs++;
    } catch (e) {
      await db.run("UPDATE jobs SET status = ?, last_error = ? WHERE id = ?", [j.attempts + 1 >= 5 ? 'failed' : 'queued', String(e.message || e).slice(0, 380), j.id]);
      out.failed++;
      logger.warn('job failed', { id: j.id, kind: j.kind, err: String(e.message).slice(0, 140) });
    }
  }
  return rows.length;
}

async function handle(j) {
  const p = ids.parseJsonSafe(j.payload, {}) || {};
  switch (j.kind) {
    case 'session_completed': {
      const rep = await db.one('SELECT * FROM reports WHERE code = ? LIMIT 1', [p.report_code]);
      if (!rep) return;
      const c = await db.one('SELECT * FROM centers WHERE id = ?', [rep.center_id]);
      const st = ids.parseJsonSafe(c.settings, {}) || {};
      if ((st.release_mode || 'review') === 'auto' && rep.integrity_verdict === 'VALID') {
        await db.run("UPDATE reports SET status = 'published', published_at = NOW() WHERE id = ? AND status = 'needs_review'", [rep.id]);
        await queueNotify(rep, c);
      } else {
        await db.insert('notifications', {
          center_id: rep.center_id, to_type: 'staff', to: 'queue', channel: 'inbox', template: 'report.queue',
          subject: 'گزارش در انتظار بررسی', body: `گزارش ${rep.code} با حکم ${rep.integrity_verdict || '—'} آماده بررسی است.`,
          payload: JSON.stringify({ report: rep.code }), status: 'sent', sent_at: ids.sqlDate(new Date()), created_at: ids.sqlDate(new Date())
        });
      }
      await db.run('UPDATE usage_counters SET value = value + 1 WHERE center_id = ? AND period = ? AND metric = ?', [rep.center_id, ids.periodKey(), 'reports']);
      return;
    }
    case 'notify.send': {
      const rep = await db.one('SELECT * FROM reports WHERE code = ? LIMIT 1', [p.report]);
      if (!rep) return;
      await queueNotify(rep, await db.one('SELECT * FROM centers WHERE id = ?', [rep.center_id]));
      return;
    }
    case 'notify.staff': {
      await db.run("UPDATE notifications SET status = 'sent', sent_at = NOW() WHERE center_id = ? AND status = 'pending' AND to_type = 'staff'", [p.center]);
      return;
    }
    case 'report.draft': {
      const runtime = require('../modules/runtime');
      const sess = await db.one('SELECT * FROM assessment_sessions WHERE id = ?', [p.session_id]);
      if (!sess || sess.status !== 'completed') return;
      const ctx = { respondent: { center_id: sess.center_id, client_id: sess.client_id }, scope: sess.center_id, ip: 'cron', ua: 'cron', path: '/cron', headers: {}, query: {}, params: {} };
      const pool = await runtime.loadPool(sess.test_id);
      const eng = await runtime.engineFor(sess, JSON.parse(JSON.stringify(config.adaptive)), pool);
      await runtime.finalize(ctx, sess, eng, { id: 0 }, 'cron_rebuild');
      return;
    }
    case 'center.purge': {
      // GDPR-style: anonymise a client's records, keep aggregate scores
      const cl = await db.one('SELECT * FROM clients WHERE id = ? AND center_id = ?', [p.client_id, p.center_id]);
      if (!cl) return;
      await db.run("UPDATE clients SET first_name = 'کاربر', last_name = CONCAT('حذف‌شده-', id), phone_enc = NULL, phone_hash = NULL, national_enc = NULL, national_hash = NULL, national_last4 = NULL, email = NULL, address = NULL, notes = NULL, status = 'archived', deleted_at = NOW() WHERE id = ?", [cl.id]);
      await db.run('UPDATE assignments SET token_clear = NULL, otp_reveal = NULL WHERE client_id = ? AND center_id = ?', [cl.id, p.center_id]);
      return;
    }
    default:
      return;
  }
}

async function queueNotify(rep, c) {
  const cl = await db.one('SELECT id, first_name, phone_enc FROM clients WHERE id = ?', [rep.client_id]);
  if (!cl) return;
  const phone = cl.phone_enc ? cr.unprotect(cl.phone_enc, config.security.dataKey || config.security.appKey) : '';
  const link = (config.app.baseUrl || '') + '/p/report/' + rep.code;
  await db.insert('notifications', {
    center_id: rep.center_id, to_type: 'client', to: phone || String(cl.id), channel: phone && config.sms.enabled ? 'sms' : 'inbox',
    template: 'report.published', subject: 'گزارش شما آماده است',
    body: `${cl.first_name || 'مراجع'} عزیز، گزارش آزمون شما در ${c ? c.name : 'مرکز'} آماده است. کد: ${rep.code}`,
    payload: JSON.stringify({ report: rep.code, link: ids.truncate(link, 180) }), status: 'pending', created_at: ids.sqlDate(new Date())
  });
}

async function notifications(out) {
  const rows = await db.all("SELECT * FROM notifications WHERE status = 'pending' ORDER BY created_at LIMIT 60");
  const enabled = config.sms.enabled || config.mail.enabled;
  for (const n of rows) {
    if (!enabled) {
      // no gateway configured: keep the message in the in-app inbox, mark it as
      // "delivered to inbox" so the queue drains and staff still see it.
      await db.run("UPDATE notifications SET status = 'sent', sent_at = NOW(), provider_ref = 'inbox-only' WHERE id = ?", [n.id]);
      out.notifications++;
      continue;
    }
    try {
      const provider = require('./gateway');
      const res = await provider.send(n);
      await db.run('UPDATE notifications SET status = ?, sent_at = NOW(), provider_ref = ?, error = ? WHERE id = ?',
        [res.ok ? 'sent' : 'failed', res.ref || null, res.error ? String(res.error).slice(0, 290) : null, ids.sqlDate(new Date()), n.id]);
      out.notifications++;
    } catch (e) {
      await db.run("UPDATE notifications SET status = 'failed', error = ? WHERE id = ?", [String(e.message).slice(0, 290), n.id]);
      out.failed++;
    }
  }
  return rows.length;
}

async function usageRollup() {
  const period = ids.periodKey();
  const rows = await db.all('SELECT DISTINCT center_id FROM assessment_sessions WHERE started_at > DATE_SUB(NOW(), INTERVAL 40 DAY)');
  for (const r of rows) {
    const n = await db.count('SELECT COUNT(*) AS c FROM assessment_sessions WHERE center_id = ? AND status = ?', [r.center_id, 'completed']);
    await db.run(`INSERT INTO usage_counters (center_id, period, metric, value, updated_at) VALUES (?,?,?,?,NOW())
      ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = NOW()`, [r.center_id, period, 'assessments_completed', n]);
  }
  return rows.length;
}

async function safe(fn) {
  try { return await fn(); } catch (e) {
    logger.warn('cron step failed', { err: String(e && e.message || e).slice(0, 160) });
    return -1;
  }
}

module.exports = { runAll, handle, ABANDON_AFTER_MIN, GRACE_DAYS, queueNotify };
