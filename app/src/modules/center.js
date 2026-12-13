'use strict';
/**
 * Centre workspace: clients, staff, assignments, QR issuance, usage, settings.
 * Every query here is tenant-scoped: `center_id = ?` is bound from ctx.scope,
 * never from user input.
 */

const db = require('../core/db');
const ids = require('../core/ids');
const cr = require('../core/crypto');
const config = require('../core/config');
const { E } = require('../core/errors');
const validate = require('../core/validate');
const quota = require('../services/quota');
const tenancy = require('../services/tenancy');
const qr = require('./qr');
const views = require('../views/center');
const access = require('./access');

const GENDERS = [{ v: 'female', t: 'دختر / زن' }, { v: 'male', t: 'پسر / مرد' }, { v: 'unknown', t: 'ترجیح نمی‌دهم بگویم' }];
const EDUCATION = ['بی‌سواد', 'ابتدایی', 'راهنمایی', 'دبیرستان', 'دیپلم', 'فوق‌دیپلم', 'کارشناسی', 'ارشد', 'دکتری'].map((x) => ({ v: x, t: x }));
const MARITAL = ['مجرد', ' متأهل', 'در جریان طلاق', 'طلق', 'بیوه'].map((x) => ({ v: x.trim(), t: x.trim() }));

function scope(ctx) {
  if (!ctx.scope) throw E.forbidden('مرکز مشخص نشده است.');
  return ctx.scope;
}

/* -------------------------------- clients --------------------------------- */

const CLIENT_SCHEMA = {
  first_name: { type: 'string', label: 'نام', required: true, min: 2, max: 80 },
  last_name: { type: 'string', label: 'نام خانوادگی', required: true, min: 2, max: 120 },
  father_name: { type: 'string', label: 'نام پدر', max: 80 },
  gender: { type: 'enum', label: 'جنسیت', values: ['male', 'female', 'unknown'], required: true },
  birth_year: { type: 'int', label: 'سال تولد', min: 1280, max: 1420 },
  age: { type: 'int', label: 'سن', min: 10, max: 100, required: true },
  national: { type: 'national', label: 'کد ملی', max: 10 },
  phone: { type: 'mobile', label: 'موبایل' },
  email: { type: 'email', label: 'ایمیل', max: 190 },
  education: { type: 'enum', label: 'تحصیلات', values: EDUCATION.map((e) => e.v) },
  occupation: { type: 'string', label: 'شغل', max: 120 },
  marital: { type: 'enum', label: 'وضعیت تأهل', values: MARITAL.map((m) => m.v) },
  city: { type: 'string', label: 'شهر', max: 80 },
  source: { type: 'string', label: 'منبع ارجاع', max: 80 },
  purpose: { type: 'text', label: 'هدف از ارجاع', max: 300 },
  notes: { type: 'text', label: 'یادداشت', max: 2000 }
};

async function listClients(ctx) {
  const c = scope(ctx);
  const q = (ctx.query.q || '').trim();
  const page = Math.max(1, parseInt(ctx.query.page || '1', 10) || 1);
  const per = 25;
  const where = ['center_id = ?', 'deleted_at IS NULL'];
  const params = [c];
  if (ctx.query.status && ctx.query.status !== 'all') { where.push('status = ?'); params.push(ctx.query.status); }
  if (ctx.query.gender && ctx.query.gender !== 'all') { where.push('gender = ?'); params.push(ctx.query.gender); }
  if (q) {
    where.push('(first_name LIKE ? OR last_name LIKE ? OR code LIKE ? OR phone_hash = ?)');
    params.push(`%${q}%`, `%${q}%`, `${q}%`, q.length >= 8 ? cr.blindIndex(q, config.security.appKey) : '∅');
  }
  const W = where.join(' AND ');
  const total = await db.count(`SELECT COUNT(*) AS c FROM clients WHERE ${W}`, params);
  const rows = await db.tenant.all(c,
    `SELECT id, code, first_name, last_name, gender, age, education, phone_enc, status, assessment_count,
            last_session_at, purpose, created_at
     FROM clients WHERE ${W} ORDER BY created_at DESC LIMIT ${per} OFFSET ${(page - 1) * per}`, params);
  const phones = {};
  rows.forEach((r) => { phones[r.id] = cr.unprotect(r.phone_enc, config.security.dataKey || config.security.appKey); });
  return { rows, total, page, per, phones };
}

async function createClient(ctx) {
  const c = scope(ctx);
  const b = validate(ctx.body, CLIENT_SCHEMA);
  await quota.assertQuota(c, 'client');
  const now = ids.sqlDate(new Date());
  const national = b.national ? ids.normalizeNationalId(b.national) : '';
  const phone = b.phone || '';
  if (national) {
    const dup = await db.tenant.one(c, 'SELECT id, first_name, last_name FROM clients WHERE center_id = ? AND national_hash = ? AND deleted_at IS NULL',
      [c, cr.blindIndex(national, config.security.appKey)]);
    if (dup) throw E.conflict(`مراجعی با این کد ملی قبلاً ثبت شده است: ${dup.first_name} ${dup.last_name}`);
  }
  if (phone) {
    const dup = await db.tenant.one(c, 'SELECT id, first_name, last_name FROM clients WHERE center_id = ? AND phone_hash = ? AND deleted_at IS NULL',
      [c, cr.blindIndex(phone, config.security.appKey)]);
    if (dup) throw E.conflict('شماره موبایل برای مراجع دیگری ثبت شده است. در صورت نیاز از «ادغام» استفاده کنید.');
  }
  const id = await db.tx(async (t) => {
    const newId = await t.insert('clients', {
      center_id: c, code: ids.code('MRJ', 6),
      first_name: b.first_name, last_name: b.last_name, father_name: b.father_name || null,
      gender: b.gender, age: b.age, birth_year: b.birth_year || null,
      national_hash: national ? cr.blindIndex(national, config.security.appKey) : null,
      national_enc: national ? cr.protect(national, config.security.dataKey || config.security.appKey) : null,
      national_last4: national ? national.slice(-4) : null,
      phone_hash: phone ? cr.blindIndex(phone, config.security.appKey) : null,
      phone_enc: phone ? cr.protect(phone, config.security.dataKey || config.security.appKey) : null,
      email: b.email || null, education: b.education || null, occupation: b.occupation || null,
      marital: b.marital || null, city: b.city || null, source: b.source || null,
      purpose: b.purpose || null, notes: b.notes || null, status: 'active',
      created_by: ctx.user.id, created_at: now
    });
    await quota.consume({ id: c }, 'clients_created', t);
    return newId;
  });
  await tenancy.audit(ctx, 'client.create', { type: 'client', id }, { code: b.national ? '***' + b.national.slice(-4) : '' });
  return id;
}

async function updateClient(ctx, id) {
  const c = scope(ctx);
  const cur = await db.tenant.one(c, 'SELECT * FROM clients WHERE center_id = ? AND id = ? AND deleted_at IS NULL', [c, id]);
  if (!cur) throw E.notFound('مراجع یافت نشد.');
  const b = validate(ctx.body, Object.assign({}, CLIENT_SCHEMA, {
    first_name: Object.assign({}, CLIENT_SCHEMA.first_name, { required: false }),
    last_name: Object.assign({}, CLIENT_SCHEMA.last_name, { required: false })
  }));
  const patch = {};
  ['first_name', 'last_name', 'father_name', 'gender', 'age', 'birth_year', 'education', 'occupation', 'marital', 'city', 'source', 'purpose', 'notes', 'email'].forEach((k) => {
    if (b[k] !== undefined && b[k] !== '') patch[k] = b[k];
  });
  if (b.national) {
    patch.national_hash = cr.blindIndex(b.national, config.security.appKey);
    patch.national_enc = cr.protect(b.national, config.security.dataKey || config.security.appKey);
    patch.national_last4 = b.national.slice(-4);
  }
  if (b.phone) {
    patch.phone_hash = cr.blindIndex(b.phone, config.security.appKey);
    patch.phone_enc = cr.protect(b.phone, config.security.dataKey || config.security.appKey);
  }
  patch.updated_at = ids.sqlDate(new Date());
  await db.tenant.run(c, 'UPDATE clients SET ? WHERE center_id = ? AND id = ?', [patch, c, id]);
  await tenancy.audit(ctx, 'client.update', { type: 'client', id }, { fields: Object.keys(patch) });
  return true;
}

async function softDeleteClient(ctx, id) {
  const c = scope(ctx);
  await db.tenant.run(c, 'UPDATE clients SET deleted_at = NOW(), status = ? WHERE center_id = ? AND id = ?', ['archived', c, id]);
  await tenancy.audit(ctx, 'client.delete', { type: 'client', id });
  return true;
}

async function clientDetail(ctx, id) {
  const c = scope(ctx);
  const row = await db.tenant.one(c, 'SELECT * FROM clients WHERE center_id = ? AND id = ? AND deleted_at IS NULL', [c, id]);
  if (!row) throw E.notFound('مراجع یافت نشد.');
  row.phone = cr.unprotect(row.phone_enc, config.security.dataKey || config.security.appKey);
  row.national = row.national_last4 ? '***' + row.national_last4 : '';
  const sessions = await db.tenant.all(c,
    `SELECT s.*, t.name AS test_name, r.id AS report_id, r.status AS report_status, r.code AS report_code, r.integrity_verdict
     FROM assessment_sessions s
     LEFT JOIN tests t ON t.id = s.test_id
     LEFT JOIN reports r ON r.session_id = s.id AND r.status <> 'void'
     WHERE s.center_id = ? AND s.client_id = ? ORDER BY s.started_at DESC LIMIT 30`, [c, id]);
  const assignments = await db.tenant.all(c,
    `SELECT a.*, u.name AS assigner FROM assignments a LEFT JOIN users u ON u.id = a.assigned_by
     WHERE a.center_id = ? AND a.client_id = ? ORDER BY a.created_at DESC LIMIT 20`, [c, id]);
  const history = await db.tenant.all(c,
    `SELECT p.param, p.T, p.se, p.band, s.completed_at, s.id AS session_id
     FROM client_param_history p JOIN assessment_sessions s ON s.id = p.session_id
     WHERE p.center_id = ? AND p.client_id = ? ORDER BY p.measured_at`, [c, id]);
  return { row, sessions, assignments, history };
}

/* --------------------------------- staff ---------------------------------- */

async function listStaff(ctx) {
  const c = scope(ctx);
  return db.tenant.all(c,
    `SELECT id, name, username, email, role, status, last_login_at, created_at, must_change_password
     FROM users WHERE center_id = ? AND kind = 'staff' AND role <> 'center_owner' AND deleted_at IS NULL ORDER BY created_at`, [c]);
}

async function createStaff(ctx) {
  const c = scope(ctx);
  const b = validate(ctx.body, {
    name: { type: 'string', label: 'نام', required: true, max: 160 },
    username: { type: 'code', label: 'نام کاربری', required: true, min: 3, max: 40, pattern: /^[a-z0-9._-]{3,40}$/, message: 'فقط حرف انگلیسی کوچک، عدد، نقطه و خط‌تیره.' },
    email: { type: 'email', label: 'ایمیل', max: 190 },
    role: { type: 'enum', label: 'نقش', required: true, values: ['receptionist', 'psychologist', 'center_owner'] },
    password: { type: 'password', label: 'رمز اولیه', required: true, strong: true, context: ctx.body.username },
    must_change: { type: 'bool', default: true }
  });
  await quota.assertQuota(c, 'staff');
  const dupe = await db.one('SELECT id FROM users WHERE username = ? OR (email <> \'\' AND email = ?)', [b.username, b.email || '∅']);
  if (dupe) throw E.conflict('این نام کاربری یا ایمیل قبلاً استفاده شده است.');
  const id = await db.insert('users', {
    center_id: c, kind: 'staff', role: b.role, name: b.name, username: b.username, email: b.email || null,
    password_hash: cr.hashPassword(b.password), status: 'active', must_change_password: b.must_change ? 1 : 0,
    created_by: ctx.user.id, created_at: ids.sqlDate(new Date())
  });
  await tenancy.audit(ctx, 'staff.create', { type: 'user', id }, { role: b.role });
  return id;
}

async function toggleStaff(ctx, id) {
  const c = scope(ctx);
  const u = await db.tenant.one(c, "SELECT * FROM users WHERE center_id = ? AND id = ? AND role <> 'center_owner'", [c, id]);
  if (!u) throw E.notFound('کاربر یافت نشد.');
  const next = u.status === 'active' ? 'disabled' : 'active';
  await db.tenant.run(c, 'UPDATE users SET status = ?, updated_at = NOW() WHERE center_id = ? AND id = ?', [next, c, id]);
  if (next === 'disabled') await require('../http/session').destroyUserSessions(id);
  await tenancy.audit(ctx, 'staff.update', { type: 'user', id }, { status: next });
  return next;
}

async function resetStaffPassword(ctx, id, password) {
  const c = scope(ctx);
  const st = require('../core/validate').validate({ password }, { password: { type: 'password', label: 'رمز جدید', required: true, strong: true } });
  const r = await db.tenant.run(c, 'UPDATE users SET password_hash = ?, pw_version = pw_version + 1, must_change_password = 1, updated_at = NOW() WHERE center_id = ? AND id = ? AND role <> ?',
    [cr.hashPassword(st.password), c, id, 'center_owner']);
  if (!r.affectedRows) throw E.notFound('کاربر یافت نشد.');
  await require('../http/session').destroyUserSessions(id);
  await tenancy.audit(ctx, 'user.password', { type: 'user', id }, { by_admin: true });
  return true;
}

/* ------------------------------- assignments ------------------------------ */

async function listAssignments(ctx) {
  const c = scope(ctx);
  const page = Math.max(1, parseInt(ctx.query.page || '1', 10) || 1);
  const per = 25;
  const where = ['a.center_id = ?'];
  const params = [c];
  if (ctx.query.status && ctx.query.status !== 'all') { where.push('a.status = ?'); params.push(ctx.query.status); }
  if (ctx.query.test) { where.push('a.test_code = ?'); params.push(ctx.query.test); }
  const W = where.join(' AND ');
  const total = await db.count(`SELECT COUNT(*) AS c FROM assignments a WHERE ${W}`, params);
  const rows = await db.tenant.all(c,
    `SELECT a.*, cl.first_name, cl.last_name, cl.code AS client_code, cl.age, cl.gender, t.name AS test_name, u.name AS assigner
     FROM assignments a
     JOIN clients cl ON cl.id = a.client_id
     JOIN tests t ON t.id = a.test_id
     LEFT JOIN users u ON u.id = a.assigned_by
     WHERE ${W} ORDER BY a.created_at DESC LIMIT ${per} OFFSET ${(page - 1) * per}`, params);
  return { rows, total, page, per };
}

async function createAssignment(ctx) {
  const c = scope(ctx);
  const b = validate(ctx.body, {
    client_id: { type: 'int', label: 'مراجع', required: true, min: 1 },
    client_new: { type: 'bool' },
    first_name: { type: 'string', max: 80 },
    last_name: { type: 'string', max: 120 },
    gender: { type: 'enum', values: ['male', 'female', 'unknown'] },
    age: { type: 'int', min: 10, max: 100 },
    national: { type: 'national', label: 'کد ملی' },
    phone: { type: 'mobile' },
    test: { type: 'string', label: 'آزمون', required: true, max: 40 },
    mode: { type: 'enum', label: 'حالت اجرا', values: ['adaptive', 'fixed_full', 'hybrid'], required: true },
    due_days: { type: 'int', label: 'مهلت (روز)', default: 3, min: 0, max: 90 },
    note: { type: 'text', label: 'یادداشت برای روان‌شناس', max: 400 },
    send_sms: { type: 'bool' }
  });

  const { sub, test } = await quota.testAccess(c, b.test);
  const feats = quota.features(sub);

  // mode policy: only plans with fixed_full may run the 240-item form
  let mode = b.mode;
  if (mode === 'fixed_full' && !feats.fixed_full) mode = 'adaptive';
  if (!feats.adaptive) mode = 'fixed_full';

  let clientId = b.client_id;
  if (b.client_new) {
    clientId = await createClientFromQuick(ctx, c, b);
  } else {
    const cl = await db.tenant.one(c, 'SELECT id FROM clients WHERE center_id = ? AND id = ? AND deleted_at IS NULL', [c, clientId]);
    if (!cl) throw E.notFound('مراجع انتخابی در این مرکز یافت نشد.');
  }

  await quota.assertQuota(c, 'assessment');

  const token = cr.randomCode(22);
  const otp = cr.randomDigits(6);
  const now = Date.now();
  const ttlHours = Math.max(6, (b.due_days || 3) * 24);
  const row = await db.tx(async (t) => {
    const id = await t.insert('assignments', {
      center_id: c, code: ids.code('ASG', 6), client_id: clientId, test_id: test.id, test_code: test.code,
      assigned_by: ctx.user.id, mode, status: 'pending',
      token_hash: cr.sha256(token), token_prefix: token.slice(0, 6),
      otp_hash: cr.hmac(config.security.appKey, otp),
      otp_reveal: cr.encrypt(otp, config.security.dataKey || config.security.appKey, 'otp'),
      verify_last4: b.national ? 1 : 0, token_clear: null,
      due_at: b.due_days ? ids.sqlDate(new Date(now + b.due_days * 86400000)) : null,
      expires_at: ids.sqlDate(new Date(now + ttlHours * 3600000)),
      note: b.note || null, created_at: ids.sqlDate(new Date())
    });
    await t.insert('qr_codes', {
      assignment_id: id, center_id: c, kind: 'screen',
      target_url: urlFor(ctx, token), svg: null, expires_at: ids.sqlDate(new Date(now + ttlHours * 3600000)),
      created_at: ids.sqlDate(new Date())
    });
    await quota.consume({ id: c }, 'assessments', t);
    await t.run('UPDATE clients SET last_session_at = last_session_at WHERE id = ? AND center_id = ?', [clientId, c]);
    return id;
  });

  await tenancy.audit(ctx, 'assign.create', { type: 'assignment', id: row }, { test: test.code, mode });

  const url = urlFor(ctx, token);
  return {
    id: row, token, otp, url, test, mode,
    svg: qr.svg(url, { cellSize: 5, margin: 4 }),
    expires: ids.sqlDate(new Date(now + ttlHours * 3600000)),
    client: clientId
  };
}

async function createClientFromQuick(ctx, c, b) {
  if (!b.first_name || !b.last_name || !b.age) throw E.validation({ first_name: 'برای مراجع جدید، نام، نام خانوادگی و سن لازم است.' });
  const national = b.national ? ids.normalizeNationalId(b.national) : '';
  const now = ids.sqlDate(new Date());
  return db.tx(async (t) => {
    const id = await t.insert('clients', {
      center_id: c, code: ids.code('MRJ', 6), first_name: b.first_name, last_name: b.last_name,
      gender: b.gender || 'unknown', age: b.age, national_hash: national ? cr.blindIndex(national, config.security.appKey) : null,
      national_enc: national ? cr.protect(national, config.security.dataKey || config.security.appKey) : null,
      national_last4: national ? national.slice(-4) : null,
      phone_hash: b.phone ? cr.blindIndex(b.phone, config.security.appKey) : null,
      phone_enc: b.phone ? cr.protect(b.phone, config.security.dataKey || config.security.appKey) : null,
      status: 'active', created_by: ctx.user.id, created_at: now
    });
    await quota.consume({ id: c }, 'clients_created', t);
    return id;
  });
}

function urlFor(ctx, token) {
  const base = (ctx.center && ctx.center.branding && ctx.center.branding.short_domain) || config.app.baseUrl || ctx.origin;
  return String(base).replace(/\/+$/, '') + '/p/' + token;
}

async function assignmentQr(ctx, id) {
  const c = scope(ctx);
  const a = await db.tenant.one(c,
    `SELECT a.*, cl.first_name, cl.last_name, cl.code AS client_code, t.name AS test_name
     FROM assignments a JOIN clients cl ON cl.id = a.client_id JOIN tests t ON t.id = a.test_id
     WHERE a.center_id = ? AND a.id = ?`, [c, id]);
  if (!a) throw E.notFound('انتساب یافت نشد.');
  // The token is stored hashed. The QR screen re-derives nothing: to keep a
  // printable QR that survives a page reload we store a *secondary* clear token
  // for pending assignments only, rotated to NULL once the client scans.
  let t = a.token_clear || null;
  if (!t) {
    t = cr.randomCode(22);
    await db.tenant.run(c, "UPDATE assignments SET token_hash = ?, token_prefix = ?, token_clear = ? WHERE center_id = ? AND id = ? AND status = 'pending'",
      [cr.sha256(t), t.slice(0, 6), t, c, id]);
  }
  const url = urlFor(ctx, t);
  let otp = '';
  try { otp = cr.decrypt(a.otp_reveal, config.security.dataKey || config.security.appKey, 'otp'); } catch (e) { otp = cr.randomDigits(6); }
  await db.tenant.run(c, 'UPDATE assignments SET scans = scans + 1 WHERE center_id = ? AND id = ?', [c, id]);
  await tenancy.audit(ctx, 'assign.qr', { type: 'assignment', id });
  return { a, url, otp, svg: qr.svg(url, { cellSize: 6, margin: 4 }) };
}

/** rotates the token (invalidates any printed QR) */
async function rotateToken(ctx, id) {
  const c = scope(ctx);
  const t = cr.randomCode(22);
  const r = await db.tenant.run(c, 'UPDATE assignments SET token_hash = ?, token_prefix = ?, token_clear = ?, updated_at = NOW() WHERE center_id = ? AND id = ? AND status IN (?,?,?)',
    [cr.sha256(t), t.slice(0, 6), t, c, id, 'pending', 'started', 'expired']);
  if (!r.affectedRows) throw E.notFound('انتساب قابل بازنشانی نیست.');
  await tenancy.audit(ctx, 'assign.resend', { type: 'assignment', id }, { rotated: true });
  const url = urlFor(ctx, t);
  return { url, token: t, svg: qr.svg(url, { cellSize: 6, margin: 4 }) };
}

async function cancelAssignment(ctx, id) {
  const c = scope(ctx);
  await db.tenant.run(c, "UPDATE assignments SET status = 'cancelled', cancelled_at = NOW() WHERE center_id = ? AND id = ?", [c, id]);
  await tenancy.audit(ctx, 'assign.cancel', { type: 'assignment', id });
  return true;
}

/* -------------------------------- monitor --------------------------------- */

async function liveSessions(ctx) {
  const c = scope(ctx);
  const rows = await db.tenant.all(c,
    `SELECT s.*, cl.first_name, cl.last_name, cl.code AS client_code, t.name AS test_name, a.code AS assign_code,
            (SELECT COUNT(*) FROM session_events e WHERE e.session_id = s.id) AS ev
     FROM assessment_sessions s
     JOIN clients cl ON cl.id = s.client_id
     JOIN tests t ON t.id = s.test_id
     LEFT JOIN assignments a ON a.id = s.assignment_id
     WHERE s.center_id = ? AND s.status = 'started' AND s.last_activity_at > DATE_SUB(NOW(), INTERVAL 30 MINUTE)
     ORDER BY s.last_activity_at DESC LIMIT 60`, [c]);
  return rows;
}

async function sessionDetail(ctx, id) {
  const c = scope(ctx);
  const s = await db.tenant.one(c,
    `SELECT s.*, cl.first_name, cl.last_name, cl.code AS client_code, t.name AS test_name FROM assessment_sessions s
     JOIN clients cl ON cl.id = s.client_id JOIN tests t ON t.id = s.test_id
     WHERE s.center_id = ? AND s.id = ?`, [c, id]);
  if (!s) throw E.notFound('جلسه یافت نشد.');
  const items = await db.tenant.all(c,
    'SELECT seq, item_code, domain, facet, kind, value, rt_ms, answered_at, flagged, source FROM session_items WHERE center_id = ? AND session_id = ? ORDER BY seq', [c, id]);
  const events = await db.tenant.all(c,
    'SELECT seq, type, severity, meta, created_at FROM session_events WHERE center_id = ? AND session_id = ? ORDER BY created_at DESC LIMIT 120', [c, id]);
  return { s, items, events };
}

async function terminateSession(ctx, id, note) {
  const c = scope(ctx);
  await db.tenant.run(c, "UPDATE assessment_sessions SET status = 'abandoned', completed_at = NOW(), termination_reason = ?, terminate_note = ? WHERE center_id = ? AND id = ? AND status = 'started'",
    ['terminated_by_staff', String(note || '').slice(0, 280), c, id]);
  await db.tenant.run(c, "UPDATE assignments SET status = 'abandoned' WHERE center_id = ? AND id = (SELECT assignment_id FROM assessment_sessions WHERE id = ?)", [c, id]);
  await tenancy.audit(ctx, 'test.terminate', { type: 'session', id }, { note });
  return true;
}

/* ------------------------------- dashboard -------------------------------- */

async function dashboard(ctx) {
  const c = scope(ctx);
  const now = new Date();
  const period = ids.periodKey();
  const usage = await quota.usageMap(c, period);
  const totals = await quota.totals(c);
  const sub = await quota.currentSubscription(c);
  const [recentClients, recentSessions, pendingReview, flagged, topTests] = await Promise.all([
    db.tenant.all(c, 'SELECT id, code, first_name, last_name, gender, age, created_at FROM clients WHERE center_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 6', [c]),
    db.tenant.all(c, `SELECT s.id, s.code, s.status, s.started_at, s.completed_at, s.integrity_verdict, s.items_asked, s.duration_ms,
              cl.first_name, cl.last_name, t.name AS test_name
       FROM assessment_sessions s JOIN clients cl ON cl.id = s.client_id JOIN tests t ON t.id = s.test_id
       WHERE s.center_id = ? ORDER BY s.started_at DESC LIMIT 8`, [c]),
    db.tenant.count(c, "SELECT COUNT(*) AS c FROM reports WHERE center_id = ? AND status = 'needs_review'", [c]),
    db.tenant.count(c, "SELECT COUNT(*) AS c FROM assessment_sessions WHERE center_id = ? AND integrity_verdict IN ('QUESTIONABLE','INVALID') AND started_at > DATE_SUB(NOW(), INTERVAL 30 DAY)", [c]),
    db.tenant.all(c, 'SELECT test_code, COUNT(*) AS n FROM assessment_sessions WHERE center_id = ? AND started_at > DATE_SUB(NOW(), INTERVAL 90 DAY) GROUP BY test_code ORDER BY n DESC LIMIT 5', [c])
  ]);
  const week = await db.tenant.all(c,
    `SELECT DATE(started_at) AS d, COUNT(*) AS n FROM assessment_sessions
     WHERE center_id = ? AND started_at > DATE_SUB(NOW(), INTERVAL 14 DAY) GROUP BY DATE(started_at) ORDER BY d`, [c]);
  return {
    sub, usage, totals, recentClients, recentSessions, pendingReview, flagged, topTests, week, period,
    domainStats: await db.tenant.all(c,
      `SELECT param, ROUND(AVG(T),1) AS avg_T, COUNT(*) AS n FROM scores WHERE center_id = ? AND level = 'domain'
       AND created_at > DATE_SUB(NOW(), INTERVAL 180 DAY) GROUP BY param`, [c])
  };
}

/* --------------------------------- routes --------------------------------- */

const STAFF_ROLES = ['center_owner', 'psychologist', 'receptionist'];
const MANAGER_ROLES = ['center_owner'];
const CLINICAL_ROLES = ['center_owner', 'psychologist'];

function routes(router) {
  const A = access.authen;

  router.get('/', { name: 'home', public: true }, async (ctx) => {
    if (!ctx.user) return require('../views/pages').landing(ctx);
    return ctx.redirect(ctx.user.role === 'platform_owner' || ctx.user.role === 'platform_staff' ? '/platform' : '/center');
  });

  router.get('/center', { roles: STAFF_ROLES, center: true }, async (ctx) => views.dashboard(ctx, await dashboard(ctx)));

  router.get('/center/clients', { roles: STAFF_ROLES, center: true }, async (ctx) => {
    const d = await listClients(ctx);
    return views.clients(ctx, d);
  });
  router.post('/center/clients', { roles: STAFF_ROLES, center: true }, async (ctx) => {
    const id = await createClient(ctx);
    if (ctx.isApi) return { ok: true, id };
    ctx.flash = { type: 'ok', text: 'مراجع ثبت شد.' };
    return ctx.redirect('/center/clients/' + id);
  });
  router.get('/center/clients/new', { roles: STAFF_ROLES, center: true }, async (ctx) => views.clientForm(ctx, null));
  router.get('/center/clients/:id', { roles: STAFF_ROLES, center: true }, async (ctx) => views.clientDetail(ctx, await clientDetail(ctx, +ctx.params.id)));
  router.get('/center/clients/:id/edit', { roles: STAFF_ROLES, center: true }, async (ctx) => {
    const d = await clientDetail(ctx, +ctx.params.id);
    return views.clientForm(ctx, d.row);
  });
  router.post('/center/clients/:id', { roles: STAFF_ROLES, center: true }, async (ctx) => {
    await updateClient(ctx, +ctx.params.id);
    ctx.flash = { type: 'ok', text: 'تغییرات ذخیره شد.' };
    return ctx.redirect('/center/clients/' + ctx.params.id);
  });
  router.post('/center/clients/:id/delete', { roles: MANAGER_ROLES, center: true }, async (ctx) => {
    await softDeleteClient(ctx, +ctx.params.id);
    ctx.flash = { type: 'info', text: 'مراجع بایگانی شد.' };
    return ctx.redirect('/center/clients');
  });

  router.get('/center/assignments', { roles: STAFF_ROLES, center: true }, async (ctx) => views.assignments(ctx, await listAssignments(ctx)));
  router.get('/center/assignments/new', { roles: STAFF_ROLES, center: true }, async (ctx) => {
    const { tests } = await quota.allowedTests(ctx.scope);
    const clients = await db.tenant.all(ctx.scope, 'SELECT id, code, first_name, last_name, age, gender FROM clients WHERE center_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 400', [ctx.scope]);
    return views.assignmentForm(ctx, { tests, clients, prefill: +ctx.query.client_id || null });
  });
  router.post('/center/assignments', { roles: STAFF_ROLES, center: true }, async (ctx) => {
    const r = await createAssignment(ctx);
    if (ctx.isApi) return r;
    return ctx.redirect('/center/assignments/' + r.id + '/qr');
  });
  router.get('/center/assignments/:id/qr', { roles: STAFF_ROLES, center: true }, async (ctx) => views.qrPage(ctx, await assignmentQr(ctx, +ctx.params.id)));
  router.get('/center/assignments/:id/qr.png', { roles: STAFF_ROLES, center: true }, async (ctx) => {
    const r = await assignmentQr(ctx, +ctx.params.id);
    ctx.res.set('Content-Type', 'image/png');
    ctx.res.set('Cache-Control', 'no-store');
    ctx.res.writeHead(200).end(qr.png(r.url, { scale: 8, margin: 4 }));
    return null;
  });
  router.post('/center/assignments/:id/rotate', { roles: STAFF_ROLES, center: true }, async (ctx) => {
    const r = await rotateToken(ctx, +ctx.params.id);
    ctx.flash = { type: 'ok', text: 'کد QR جدید ساخته شد؛ کد قبلی باطل است.' };
    return ctx.isApi ? r : { html: r.svg, url: r.url, otp: r.token ? '—' : '' };
  });
  router.post('/center/assignments/:id/cancel', { roles: STAFF_ROLES, center: true }, async (ctx) => {
    await cancelAssignment(ctx, +ctx.params.id);
    ctx.flash = { type: 'info', text: 'انتساب لغو شد.' };
    return ctx.redirect('/center/assignments');
  });

  router.get('/center/monitor', { roles: CLINICAL_ROLES, center: true }, async (ctx) => views.monitor(ctx, await liveSessions(ctx)));
  router.get('/api/v1/monitor', { roles: CLINICAL_ROLES, center: true, api: true }, async (ctx) => ({ sessions: await liveSessions(ctx), at: ids.sqlDate(new Date()) }));
  router.get('/api/v1/sessions/:id', { roles: CLINICAL_ROLES, center: true, api: true }, async (ctx) => await sessionDetail(ctx, +ctx.params.id));
  router.get('/center/monitor/:id', { roles: CLINICAL_ROLES, center: true }, async (ctx) => views.sessionDetail(ctx, await sessionDetail(ctx, +ctx.params.id)));
  router.post('/center/sessions/:id/terminate', { roles: CLINICAL_ROLES, center: true }, async (ctx) => {
    await terminateSession(ctx, +ctx.params.id, ctx.body.note);
    ctx.flash = { type: 'ok', text: 'جلسه خاتمه یافت.' };
    return ctx.redirect('/center/monitor');
  });

  router.get('/center/staff', { roles: MANAGER_ROLES, center: true }, async (ctx) => views.staff(ctx, await listStaff(ctx)));
  router.post('/center/staff', { roles: MANAGER_ROLES, center: true }, async (ctx) => {
    const id = await createStaff(ctx);
    ctx.flash = { type: 'ok', text: 'کاربر ساخته شد. رمز اولیه را در اختیار پرسنل بگذارید.' };
    return ctx.redirect('/center/staff');
  });
  router.post('/center/staff/:id/toggle', { roles: MANAGER_ROLES, center: true }, async (ctx) => {
    const st = await toggleStaff(ctx, +ctx.params.id);
    ctx.flash = { type: st === 'active' ? 'ok' : 'info', text: st === 'active' ? 'حساب فعال شد.' : 'حساب غیرفعال شد.' };
    return ctx.redirect('/center/staff');
  });
  router.post('/center/staff/:id/password', { roles: MANAGER_ROLES, center: true }, async (ctx) => {
    await resetStaffPassword(ctx, +ctx.params.id, ctx.body.password);
    ctx.flash = { type: 'ok', text: 'رمز بازنشانی شد.' };
    return ctx.redirect('/center/staff');
  });

  router.get('/center/billing', { roles: MANAGER_ROLES, center: true }, async (ctx) => {
    const sub = await quota.currentSubscription(ctx.scope);
    const invoices = await db.tenant.all(ctx.scope, 'SELECT * FROM invoices WHERE center_id = ? ORDER BY issue_date DESC LIMIT 24', [ctx.scope]);
    const usage = await quota.usageMap(ctx.scope);
    const totals = await quota.totals(ctx.scope);
    const history = await db.tenant.all(ctx.scope,
      `SELECT s.*, p.name AS plan_name FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.center_id = ? ORDER BY s.created_at DESC LIMIT 12`, [ctx.scope]);
    return views.billing(ctx, { sub, invoices, usage, totals, history, quota: await quota.assertQuota(ctx.scope, 'noop').catch(() => null) });
  });

  router.get('/center/settings', { roles: MANAGER_ROLES, center: true }, async (ctx) => views.settings(ctx, ctx.center));
  router.post('/center/settings', { roles: MANAGER_ROLES, center: true }, async (ctx) => {
    const b = validate(ctx.body, {
      name: { type: 'string', label: 'نام مرکز', max: 160 },
      phone: { type: 'string', max: 30 },
      address: { type: 'string', max: 300 },
      city: { type: 'string', max: 80 },
      release_mode: { type: 'enum', values: ['review', 'auto'], label: 'نحوه انتشار گزارش' },
      fullscreen: { type: 'bool' },
      watermark: { type: 'bool' },
      block_copy: { type: 'bool' },
      require_national: { type: 'bool' },
      max_tab_out: { type: 'int', min: 0, max: 300, default: 20 },
      max_fs_exit: { type: 'int', min: 1, max: 10, default: 3 },
      min_render_ms: { type: 'int', min: 0, max: 8000, default: 900 },
      item_cap: { type: 'int', min: 0, max: 295, default: 0 },
      consent_text: { type: 'textarea', label: 'متن رضایت‌نامه', max: 6000 },
      welcome_text: { type: 'textarea', max: 1200 },
      logo_url: { type: 'url', max: 300 }
    });
    const c = await db.tenant.one(ctx.scope, 'SELECT * FROM centers WHERE id = ?', [ctx.scope]);
    const cur = ids.parseJsonSafe(c.settings, {}) || {};
    const merged = Object.assign({}, cur, {
      release_mode: b.release_mode,
      anticheat: Object.assign({}, cur.anticheat, {
        fullscreenRequired: b.fullscreen, watermark: b.watermark, blockCopyPaste: b.block_copy,
        minRenderMs: b.min_render_ms, maxTabOutSeconds: b.max_tab_out, maxFullscreenExits: b.max_fs_exit
      }),
      require_national: b.require_national, item_cap: b.item_cap,
      consent_text: b.consent_text || null, welcome_text: b.welcome_text || null
    });
    await db.tenant.run(ctx.scope, 'UPDATE centers SET name = ?, phone = ?, address = ?, city = ?, settings = ?, updated_at = NOW() WHERE id = ?',
      [b.name || c.name, b.phone || c.phone, b.address || c.address, b.city || c.city, JSON.stringify(merged), ctx.scope]);
    tenancy.forgetCenter(ctx.scope);
    await tenancy.audit(ctx, 'settings.update', { type: 'center', id: ctx.scope }, { fields: Object.keys(b) });
    ctx.flash = { type: 'ok', text: 'تنظیمات ذخیره شد.' };
    return ctx.redirect('/center/settings');
  });

  router.get('/center/analytics', { roles: CLINICAL_ROLES, center: true }, async (ctx) => {
    const c = ctx.scope;
    const days = Math.min(365, Math.max(7, parseInt(ctx.query.days || '180', 10) || 180));
    const rows = await db.tenant.all(c,
      `SELECT param, level, AVG(T) AS avgT, MIN(T) AS minT, MAX(T) AS maxT, COUNT(*) AS n
       FROM scores WHERE center_id = ? AND created_at > DATE_SUB(NOW(), INTERVAL ${days} DAY) GROUP BY param, level ORDER BY level DESC, param`, [c]);
    const bandDist = await db.tenant.all(c,
      `SELECT param, band, COUNT(*) AS n FROM scores WHERE center_id = ? AND level = 'domain' AND created_at > DATE_SUB(NOW(), INTERVAL ${days} DAY) GROUP BY param, band`, [c]);
    const sessions = await db.tenant.count(c, `SELECT COUNT(*) AS c FROM assessment_sessions WHERE center_id = ? AND started_at > DATE_SUB(NOW(), INTERVAL ${days} DAY)`, [c]);
    const completed = await db.tenant.count(c, `SELECT COUNT(*) AS c FROM assessment_sessions WHERE center_id = ? AND status = 'completed' AND started_at > DATE_SUB(NOW(), INTERVAL ${days} DAY)`, [c]);
    const avgDur = await db.tenant.value(c, `SELECT AVG(duration_ms) FROM assessment_sessions WHERE center_id = ? AND duration_ms > 0 AND started_at > DATE_SUB(NOW(), INTERVAL ${days} DAY)`, [c]);
    const verdicts = await db.tenant.all(c, `SELECT integrity_verdict AS v, COUNT(*) AS n FROM assessment_sessions WHERE center_id = ? AND integrity_verdict IS NOT NULL AND started_at > DATE_SUB(NOW(), INTERVAL ${days} DAY) GROUP BY integrity_verdict`, [c]);
    return views.analytics(ctx, { rows, bandDist, sessions, completed, avgDur: Number(avgDur) || 0, verdicts, days });
  });

  router.get('/center/export/clients.csv', { roles: MANAGER_ROLES, center: true }, async (ctx) => {
    const c = ctx.scope;
    const rows = await db.tenant.all(c, `SELECT code, first_name, last_name, gender, age, education, status, assessment_count, created_at FROM clients WHERE center_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 5000`, [c]);
    await tenancy.audit(ctx, 'center.export', { type: 'center', id: c }, { kind: 'clients.csv', rows: rows.length });
    ctx.res.set('Content-Type', 'text/csv; charset=utf-8');
    ctx.res.set('Content-Disposition', 'attachment; filename="clients.csv"');
    ctx.res.writeHead(200).end(ids.toCsv(rows));
    return null;
  });
}

module.exports = {
  routes, listClients, createClient, updateClient, clientDetail, listAssignments, createAssignment,
  assignmentQr, liveSessions, dashboard, listStaff, createStaff, terminateSession, urlFor,
  GENDERS, EDUCATION, MARITAL, STAFF_ROLES, MANAGER_ROLES, CLINICAL_ROLES, scope
};
