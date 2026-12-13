'use strict';
const crypto = require('crypto');
const db = require('../db');
const { tx } = db;
const { BizError } = require('../errors');
const { randomToken, sha256, encrypt, decrypt, ipHash } = require('../security');
const adaptive = require('../engine/adaptive');
const { buildReport } = require('../engine/scoring');
const { assertCanAssign } = require('./subscriptions');
const { audit } = require('./audit');

async function setting(k, def) {
  const r = await db.one('SELECT v FROM settings WHERE k = ?', [k]);
  return r && r.v !== null ? r.v : def;
}

/** ساخت QR/لینک آزمون برای یک مراجع. توکن فقط hash + نسخه‌ی رمزشده ذخیره می‌شود. */
async function createAssignment({ centerId, clientId, testCode, userId }) {
  await assertCanAssign(centerId, clientId, testCode);
  const client = await db.one('SELECT id FROM clients WHERE id = ? AND center_id = ?', [clientId, centerId]);
  if (!client) throw new BizError('NOT_FOUND', 'مراجع پیدا نشد.', 404);

  const token = randomToken(32);
  const hours = Number(await setting('client_link_hours', '48'));
  const res = await db.query(
    `INSERT INTO assignments (center_id, client_id, test_code, token_hash, token_enc, status, expires_at, created_by)
     VALUES (?, ?, ?, ?, ?, 'pending', DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? HOUR), ?)`,
    [centerId, clientId, testCode, sha256(token), encrypt(token), hours, userId]
  );
  await audit({ centerId, userId, action: 'assignment.create', meta: { assignmentId: res.insertId, testCode } });
  return { id: res.insertId, token };
}

/** شناسایی آزمون از روی توکن؛ وضعیت منقضی‌شده را خودکار ثبت می‌کند. */
async function resolveToken(token) {
  if (!token || token.length < 20 || token.length > 100) return null;
  const a = await db.one(
    `SELECT a.*, c.first_name, c.last_name, c.phone, c.email, c.birth_date, c.gender, c.center_id AS c_center,
            ce.name AS center_name, ce.is_active AS center_active
       FROM assignments a
       JOIN clients c ON c.id = a.client_id
       JOIN centers ce ON ce.id = a.center_id
      WHERE a.token_hash = ? LIMIT 1`,
    [sha256(token)]
  );
  if (!a) return null;
  if (a.status !== 'completed' && a.status !== 'revoked' && new Date(a.expires_at) < new Date()) {
    await db.query("UPDATE assignments SET status = 'expired' WHERE id = ?", [a.id]);
    a.status = 'expired';
  }
  return a;
}

async function markRegistration(assignmentId, client, { ip, consentVersion }) {
  await tx(async (conn) => {
    const [[a]] = await conn.query('SELECT id, client_id, center_id, status FROM assignments WHERE id = ? FOR UPDATE', [assignmentId]);
    if (!a) throw new BizError('NOT_FOUND', 'آزمون پیدا نشد.', 404);
    if (a.status !== 'pending' && a.status !== 'registered') {
      throw new BizError('BAD_STATE', 'این آزمون دیگر قابل ثبت‌نام نیست.', 409);
    }
    await conn.query(
      'UPDATE clients SET first_name = ?, last_name = ?, phone = ?, email = ?, birth_date = ?, gender = ?, registered_at = UTC_TIMESTAMP() WHERE id = ?',
      [client.first_name, client.last_name, client.phone, client.email, client.birth_date, client.gender, a.client_id]
    );
    await conn.query(
      'INSERT INTO consents (center_id, client_id, assignment_id, consent_version, ip_hash) VALUES (?, ?, ?, ?, ?)',
      [a.center_id, a.client_id, a.id, consentVersion, ipHash(ip)]
    );
    await conn.query("UPDATE assignments SET status = 'registered' WHERE id = ?", [a.id]);
  });
}

/** شروع جلسه‌ی آزمون: طرح تطبیقی + nonce یکتا برای جلوگیری از باز بودن هم‌زمان در چند تب. */
async function startSession(assignment) {
  const includeReview = (await setting('include_review_items', '0')) === '1';
  return tx(async (conn) => {
    const [[a]] = await conn.query('SELECT * FROM assignments WHERE id = ? FOR UPDATE', [assignment.id]);
    if (!a || !['registered', 'in_progress'].includes(a.status)) {
      throw new BizError('BAD_STATE', 'آزمون در وضعیت قابل شروع نیست.', 409);
    }
    const [[existing]] = await conn.query('SELECT * FROM test_sessions WHERE assignment_id = ? FOR UPDATE', [a.id]);
    if (existing) return { sessionId: existing.id };
    const plan = adaptive.createPlan({ seed: `${a.id}:${randomToken(12)}`, includeReview });
    const nonce = crypto.randomBytes(16).toString('hex');
    const [r] = await conn.query(
      'INSERT INTO test_sessions (center_id, assignment_id, nonce, state_json) VALUES (?, ?, ?, ?)',
      [a.center_id, a.id, nonce, JSON.stringify(plan)]
    );
    await conn.query("UPDATE assignments SET status = 'in_progress' WHERE id = ?", [a.id]);
    return { sessionId: r.insertId };
  });
}

function nonceOk(given, stored) {
  if (!given || !stored || given.length !== stored.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(stored));
}

/** صفحه‌ی آزمون را باز می‌کند و nonce را می‌چرخاند (تب‌های قدیمی بی‌اعتبار می‌شوند). */
async function openTestPage(assignmentId) {
  const nonce = crypto.randomBytes(16).toString('hex');
  const r = await db.query('UPDATE test_sessions SET nonce = ?, last_activity_at = UTC_TIMESTAMP() WHERE assignment_id = ? AND status = ?', [nonce, assignmentId, 'in_progress']);
  if (!r.affectedRows) return null;
  return nonce;
}

/** عملیات روی جلسه: قفل ردیف + بررسی nonce + ذخیره‌ی طرح. */
async function withSession(assignmentId, nonce, fn) {
  return tx(async (conn) => {
    const [[s]] = await conn.query("SELECT * FROM test_sessions WHERE assignment_id = ? AND status = 'in_progress' FOR UPDATE", [assignmentId]);
    if (!s) throw new BizError('NO_SESSION', 'جلسه‌ی فعالی برای این آزمون وجود ندارد.', 409);
    if (!nonceOk(nonce, s.nonce)) throw new BizError('STALE_TAB', 'این آزمون در پنجره‌ی دیگری باز شده است.', 409);
    const plan = typeof s.state_json === 'string' ? JSON.parse(s.state_json) : s.state_json;
    const out = await fn({ conn, session: s, plan });
    await conn.query('UPDATE test_sessions SET state_json = ?, last_activity_at = UTC_TIMESTAMP() WHERE id = ?', [JSON.stringify(plan), s.id]);
    return out;
  });
}

async function finalize(conn, session, plan, assignmentId, centerId) {
  const report = buildReport(plan, { tabSwitches: session.tab_switches });
  await conn.query("UPDATE test_sessions SET status = 'completed', completed_at = UTC_TIMESTAMP() WHERE id = ?", [session.id]);
  await conn.query(
    'INSERT INTO test_results (center_id, session_id, result_json) VALUES (?, ?, ?)',
    [centerId, session.id, JSON.stringify(report)]
  );
  await conn.query("UPDATE assignments SET status = 'completed', completed_at = UTC_TIMESTAMP() WHERE id = ?", [assignmentId]);
  return report;
}

/** آیتم بعدی برای مرورگر (یا done). */
async function nextForClient(assignment, nonce) {
  return withSession(assignment.id, nonce, async ({ conn, session, plan }) => {
    let itemId = plan.current ? plan.current.itemId : null;
    if (!itemId) {
      itemId = adaptive.serveNext(plan);
    }
    if (!itemId) {
      await finalize(conn, session, plan, assignment.id, assignment.center_id);
      await audit({ centerId: assignment.center_id, action: 'test.completed', meta: { assignmentId: assignment.id } });
      return { done: true };
    }
    const item = adaptive.itemMap(plan.includeReview).get(itemId);
    const doneDomains = Object.values(plan.domains).filter((d) => d.status === 'done').length;
    return {
      done: false,
      item: { id: item.id, text: item.text },
      progress: { answered: Object.keys(plan.answers).length, domainsDone: doneDomains, domainsTotal: 5 },
    };
  });
}

async function answerForClient(assignment, nonce, { itemId, value }) {
  return withSession(assignment.id, nonce, async ({ conn, session, plan }) => {
    const { rt, domain } = adaptive.submitAnswer(plan, { itemId, value: Number(value) });
    await conn.query(
      'INSERT INTO test_answers (session_id, seq, item_id, value, response_ms) VALUES (?, ?, ?, ?, ?)',
      [session.id, plan.seq, itemId, Number(value), rt]
    );
    if (adaptive.isComplete(plan)) {
      await finalize(conn, session, plan, assignment.id, assignment.center_id);
      await audit({ centerId: assignment.center_id, action: 'test.completed', meta: { assignmentId: assignment.id } });
      return { ok: true, done: true, domain };
    }
    return { ok: true, done: false, domain };
  });
}

async function recordTabSwitch(assignment, nonce) {
  return withSession(assignment.id, nonce, async ({ conn, session }) => {
    await conn.query('UPDATE test_sessions SET tab_switches = LEAST(tab_switches + 1, 100000) WHERE id = ?', [session.id]);
    return { ok: true };
  });
}

module.exports = {
  setting, createAssignment, resolveToken, markRegistration, startSession, openTestPage,
  nextForClient, answerForClient, recordTabSwitch, decrypt,
};
