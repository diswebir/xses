'use strict';

/**
 * سرویس جلسه آزمون (Exam Session Service)
 * =====================================================================
 * چرخه کامل:
 *   1) توکن QR (tokens) توسط منشی ایجاد می‌شود
 *   2) مراجع QR را اسکن می‌کند → صفحه «شروع» با بررسی اعتبار توکن
 *   3) ثبت‌نام/ورود مهمان + رضایت‌نامه → ایجاد جلسه (sessions)
 *   4) شروع آزمون → طرح تطبیقی (plan) ذخیره می‌شود
 *   5) هر پاسخ → ذخیره در responses + به‌روزرسانی وضعیت
 *   6) پایان → نمره‌گذاری + روایت + ذخیره report → کنترل یکبارمصرف توکن
 *
 * تمام دسترسی‌ها با guest_token (کوکی/URL) محدود به همان جلسه است
 * تا نشت داده بین مراجعین ممکن نباشد.
 */

const crypto = require('crypto');
const db = require('../../db');
const config = require('../../../config');
const { ExamEngine } = require('./engine');
const { computeScores } = require('./scoring');
const { buildNarrative } = require('./narrative');
const { audit } = require('../../lib/audit');
const { randomToken } = require('../../lib/security');
const { AppError, ConflictError, NotFoundError, ForbiddenError } = require('../../lib/http');
const domainsDef = require('../../content/neo-pir/domains');

const EXAM_CODE = 'NEO-PIR';

function sha256(v) {
  return crypto.createHash('sha256').update(String(v)).digest('hex');
}

function uuid() {
  return crypto.randomUUID();
}

/** بارگذاری تعریف آزمون + آیتم‌ها */
async function loadExam() {
  const exam = await db.get().get('SELECT * FROM exams WHERE code = ?', [EXAM_CODE]);
  if (!exam) throw new NotFoundError('آزمون تعریف نشده است.');
  const questions = await db.get().all('SELECT * FROM questions WHERE exam_id = ? AND status = ? ORDER BY sort_order', [exam.id, 'active']);
  const facets = await db.get().all('SELECT * FROM facets WHERE exam_id = ? ORDER BY sort_order', [exam.id]);
  const doms = await db.get().all('SELECT * FROM domains WHERE exam_id = ? ORDER BY sort_order', [exam.id]);
  const norms = await db.get().get('SELECT * FROM norms WHERE exam_id = ?', [exam.id]); // optional
  void norms;
  return { exam, questions, facets, domains: doms };
}

/** موتور را از دیتابیس بساز */
async function buildEngine(examRow, questionRows) {
  const settings = {};
  const items = questionRows.map((q) => ({
    id: q.id,
    external_id: q.external_id,
    facet_code: q.facet_code,
    domain_code: q.domain_code,
    text_fa: q.text_fa,
    reverse: Number(q.reverse),
    role: q.role,
    validity_type: q.validity_type,
    expected_value: q.expected_value !== null && q.expected_value !== undefined ? Number(q.expected_value) : null,
    bank_origin: q.bank_origin,
  }));
  return new ExamEngine({ exam: examRow, items, settings });
}

/** ایجاد توکن QR (منشی مرکز) */
async function createToken({ centerId, examId, createdBy, clientName, clientMobile, note, ttlHours = 48 }) {
  const center = await db.get().get('SELECT * FROM centers WHERE id = ?', [centerId]);
  if (!center) throw new NotFoundError('مرکز یافت نشد.');
  const license = await db.get().get('SELECT * FROM licenses WHERE center_id = ? AND status = ?', [centerId, 'active']);
  if (!license) throw new ForbiddenError('لایسنس فعال برای این مرکز وجود ندارد.');
  const now = db.nowUtc();
  if (license.expires_at && license.expires_at < now) throw new ForbiddenError('لایسنس منقضی شده است.');

  // سهمیه: هر مراجع (توکن) یک واحد از client limit
  if (license.client_limit && license.clients_used >= license.client_limit) {
    throw new ForbiddenError('سهمیه مراجعین این بسته تکمیل شده است. برای ارتقای بسته با پشتیبانی تماس بگیرید.');
  }

  const publicCode = randomCode(10);
  const secret = randomToken(24);
  const expires = new Date(Date.now() + ttlHours * 3600 * 1000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
  const res = await db.get().run(
    `INSERT INTO tokens (center_id, exam_id, public_code, secret_hash, status, client_name, client_mobile, note, created_by, expires_at, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [centerId, examId, publicCode, sha256(secret), 'open', clientName || null, clientMobile || null, note || null, createdBy, expires, now, now]
  );
  // سهمیه را مصرف کن (رزرو)
  await db.get().run('UPDATE licenses SET clients_used = clients_used + 1, updated_at = ? WHERE id = ?', [now, license.id]);
  await audit({ actorType: 'center', actorId: createdBy, centerId, action: 'token.create', entityType: 'token', entityId: res.insertId });
  return { id: res.insertId, publicCode, secret, expiresAt: expires };
}

function randomCode(len) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

/**
 * بررسی توکن: عمومی (QR) + secret (برای لینک مستقیم)
 * @returns {object} token + exam + center
 */
async function resolveToken(publicCode, secret) {
  const token = await db.get().get('SELECT * FROM tokens WHERE public_code = ?', [String(publicCode || '').toUpperCase()]);
  if (!token) throw new NotFoundError('این کد آزمون معتبر نیست.');
  if (secret && sha256(secret) !== token.secret_hash) throw new ForbiddenError('لینک آزمون معتبر نیست.');
  if (token.status === 'revoked') throw new ForbiddenError('این کد آزمون لغو شده است.');
  if (token.status === 'consumed') throw new ConflictError('این کد آزمون قبلاً استفاده شده است و تنها یک بار قابل استفاده است.', 'TOKEN_CONSUMED');
  if (token.status === 'expired') throw new ConflictError('مهلت استفاده از این کد آزمون به پایان رسیده است. لطفاً از مرکز خود کارت جدید بگیرید.', 'TOKEN_EXPIRED');
  if (db.nowUtc() > token.expires_at) throw new ConflictError('مهلت استفاده از این کد آزمون به پایان رسیده است.', 'TOKEN_EXPIRED');
  const exam = await db.get().get('SELECT * FROM exams WHERE id = ?', [token.exam_id]);
  if (!exam) throw new NotFoundError('آزمون مربوط به این کد یافت نشد.');
  const center = await db.get().get('SELECT * FROM centers WHERE id = ?', [token.center_id]);
  const license = await db.get().get('SELECT * FROM licenses WHERE center_id = ? AND status = ?', [token.center_id, 'active']);
  if (!license) throw new ForbiddenError('لایسنس این مرکز فعال نیست.');
  // آیا جلسه‌ای برای این توکن ساخته شده؟
  const session = await db.get().get('SELECT * FROM sessions WHERE token_id = ? ORDER BY id DESC LIMIT 1', [token.id]);
  return { token, exam, center, license, session };
}

/**
 * ثبت‌نام مراجع + ایجاد جلسه
 */
async function registerAndStart({ token, exam, center, form, ip, ua }) {
  const family = (form.family || '').trim();
  const given = (form.given || '').trim();
  const fullName = [given, family].filter(Boolean).join(' ') || (form.fullName || '').trim();
  if (!fullName || fullName.length < 3) throw new AppError('نام و نام خانوادگی را کامل وارد کنید.', 422);
  const mobile = String(form.mobile || '').replace(/[\s\-()]/g, '');
  if (!/^09\d{9}$/.test(mobile.replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0)))) {
    throw new AppError('شماره موبایل باید با ۰۹ شروع شود و ۱۱ رقم باشد.', 422);
  }
  if (!form.consent || form.consent === '0' || form.consent === 'false') {
    throw new AppError('برای شروع آزمون باید رضایت‌نامه را بپذیرید.', 422);
  }
  const gender = ['male', 'female', 'other', 'unspecified'].includes(form.gender) ? form.gender : 'unspecified';
  const now = db.nowUtc();
  const guest = randomToken(32);

  // بررسی مصرف توکن در تراکنش (قفل منطقی)
  return await db.get().tx(async (tx) => {
    const tok = await tx.get('SELECT * FROM tokens WHERE id = ? FOR UPDATE', [token.id]);
    if (!tok || tok.status === 'consumed') throw new ConflictError('این کد آزمون قبلاً استفاده شده است.', 'TOKEN_CONSUMED');
    const existing = await tx.get('SELECT * FROM sessions WHERE token_id = ?', [tok.id]);
    if (existing) {
      // بازگشت به جلسه قبلی (رفرش صفحه)
      return { sessionId: existing.id, guest: null, existing: true };
    }
    // پرونده مراجع به تفکیک مرکز (با شماره موبایل یکتا در همان مرکز)
    let client = await tx.get('SELECT * FROM clients WHERE center_id = ? AND mobile = ?', [token.center_id, mobile]);
    if (!client) {
      const ins = await tx.run(
        `INSERT INTO clients (center_id, full_name, mobile, gender, birth_date, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?)`,
        [token.center_id, fullName, mobile, gender, form.birthDate || null, now, now]
      );
      client = { id: ins.insertId };
      await audit({ actorType: 'client', actorId: client.id, centerId: token.center_id, action: 'client.create', entityType: 'client', entityId: client.id, ip });
    }
    // ساخت جلسه
    const s = await tx.run(
      `INSERT INTO sessions (uuid, center_id, exam_id, token_id, client_id, guest_token, status, mode, consent_at, created_at, updated_at, device_info, ip_hash)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        uuid(),
        token.center_id,
        exam.id,
        tok.id,
        client.id,
        sha256(guest),
        'created',
        'adaptive',
        now,
        now,
        now,
        String(ua || '').slice(0, 300),
        require('../../lib/security').hashIp(ip, config.app.appSecret),
      ]
    );
    await tx.run('UPDATE tokens SET status = ?, claimed_at = ?, session_id = ?, updated_at = ? WHERE id = ?', ['claimed', now, s.insertId, now, tok.id]);
    await audit({ actorType: 'client', actorId: client.id, centerId: token.center_id, action: 'session.create', entityType: 'session', entityId: s.insertId, ip });
    return { sessionId: s.insertId, guest, clientId: client.id };
  });
}

/**
 * شروع آزمون: ساخت طرح و ذخیره
 */
async function startSession({ sessionId, guest }) {
  const session = await db.get().get('SELECT * FROM sessions WHERE id = ?', [sessionId]);
  if (!session) throw new NotFoundError('جلسه یافت نشد.');
  if (guest && session.guest_token !== sha256(guest)) throw new ForbiddenError('دسترسی به این آزمون معتبر نیست.');
  if (session.status === 'completed') return { completed: true };
  const { exam, questions } = await loadExam();
  const engine = await buildEngine(exam, questions);
  const plan = engine.createPlan({ seed: Math.floor(Math.random() * 1e9), mode: session.mode });
  const now = db.nowUtc();
  // مهلت آزمون از لحظه شروع محاسبه می‌شود تا تایمر از همان ابتدا نمایش داده شود
  const deadline = addMinutes(now, exam.duration_min || 45);
  await db.get().run(
    'UPDATE sessions SET status = ?, plan_json = ?, started_at = COALESCE(started_at, ?), deadline_at = COALESCE(deadline_at, ?), last_seen_at = ?, updated_at = ? WHERE id = ?',
    ['inprogress', JSON.stringify({ seed: plan.seed, plan: plan.plan, validity: plan.validity }), now, deadline, now, now, session.id]
  );
  return { completed: false, plan, deadlineAt: deadline };
}

/**
 * پاسخ به سوال جاری + انتخاب سوال بعدی
 * @param {object} args {sessionId, guest, questionId, value, reactionMs}
 */
async function submitAnswer({ sessionId, guest, questionId, value, reactionMs, presentedAt }) {
  const session = await db.get().get('SELECT * FROM sessions WHERE id = ?', [sessionId]);
  if (!session) throw new NotFoundError('جلسه یافت نشد.');
  if (guest && session.guest_token !== sha256(guest)) throw new ForbiddenError('دسترسی نامعتبر.');
  if (session.status !== 'inprogress') throw new ConflictError('این آزمون در وضعیت پاسخ‌دهی نیست.', 'BAD_STATE');
  const now = db.nowUtc();
  if (session.deadline_at && now > session.deadline_at) {
    await db.get().run('UPDATE sessions SET status = ?, updated_at = ? WHERE id = ?', ['abandoned', now, session.id]);
    throw new ConflictError('زمان آزمون به پایان رسیده است.', 'DEADLINE');
  }
  const v = Math.max(0, Math.min(4, Math.round(Number(value))));
  if (!Number.isFinite(v)) throw new AppError('مقدار پاسخ نامعتبر است.', 422);

  const { exam, questions } = await loadExam();
  const qById = new Map(questions.map((q) => [q.id, q]));
  const q = qById.get(Number(questionId));
  if (!q) throw new NotFoundError('سوال یافت نشد.');
  if (q.role === 'validity' && !q.validity_type) throw new NotFoundError('سوال یافت نشد.');

  // اطمینان از اینکه سوال در طرح جلسه است (ضد دستکاری)
  const planObj = session.plan_json ? JSON.parse(session.plan_json) : null;
  if (!planObj) throw new ConflictError('طرح آزمون یافت نشد.', 'NO_PLAN');
  const engine = await buildEngine(exam, questions);
  const responses = await db.get().all(
    `SELECT r.*, q.facet_code, q.role, q.reverse, q.validity_type
     FROM responses r JOIN questions q ON q.id = r.question_id WHERE r.session_id = ? ORDER BY r.position`,
    [session.id]
  );
  const already = responses.some((r) => r.question_id === Number(questionId));

  if (already) {
    // پاسخ تکراری فقط برای «آخرین سوال پاسخ‌داده‌شده» مجاز است (تکرار درخواست پس از قطع شبکه).
    // پاسخ سوالات قبلی قابل تغییر نیست تا آزمون یک‌طرفه بماند.
    const last = responses[responses.length - 1];
    if (!last || last.question_id !== Number(questionId)) {
      throw new ConflictError('پاسخ این سوال قبلاً ثبت شده و قابل تغییر نیست.', 'ANSWER_LOCKED');
    }
  } else {
    // هر پاسخ جدید باید دقیقاً «سوال بعدی» موتور تطبیقی باشد (ترتیب و طرح اجباری است)
    const expected = engine.nextItem({ plan: planObj.plan, responses });
    if (!expected || expected.question_id !== Number(questionId)) {
      throw new ConflictError('ترتیب سوالات معتبر نیست.', 'ORDER');
    }
  }
  const position = already ? responses[responses.length - 1].position : responses.length + 1;
  if (already) {
    // تکرار درخواست (قطعی شبکه): همان مقدار دوباره ارسال می‌شود.
    // مقدار پاسخ هرگز تغییر نمی‌کند تا آزمون یک‌طرفه بماند.
    const last = responses[responses.length - 1];
    if (Number(last.value) !== Number(v)) {
      throw new ConflictError('پاسخ این سوال قبلاً ثبت شده و قابل تغییر نیست.', 'ANSWER_LOCKED');
    }
    await db.get().run('UPDATE responses SET reaction_ms = COALESCE(reaction_ms, ?), answered_at = ? WHERE session_id = ? AND question_id = ?', [
      reactionMs || null,
      now,
      session.id,
      q.id,
    ]);
  } else {
    await db.get().run(
      `INSERT INTO responses (session_id, question_id, position, value, reaction_ms, presented_at, answered_at)
       VALUES (?,?,?,?,?,?,?)`,
      [session.id, q.id, position, v, reactionMs || null, presentedAt || null, now]
    );
  }
  // به‌روزرسانی آخرین فعالیت
  await db.get().run('UPDATE sessions SET last_seen_at = ?, updated_at = ?, deadline_at = COALESCE(deadline_at, ?) WHERE id = ?', [
    now,
    now,
    addMinutes(now, exam.duration_min || 45),
    session.id,
  ]);

  // پاسخ‌های به‌روزشده
  const freshResponses = await db.get().all(
    `SELECT r.*, q.facet_code, q.role, q.reverse, q.validity_type
     FROM responses r JOIN questions q ON q.id = r.question_id WHERE r.session_id = ? ORDER BY r.position`,
    [session.id]
  );
  const state = { plan: planObj.plan, responses: freshResponses };
  const complete = engine.isComplete(state);
  if (complete.done) {
    return { done: true, reason: complete.reason };
  }
  const next = engine.nextItem(state);
  if (!next) return { done: true, reason: 'no_more_items' };
  return { done: false, next };
}

function addMinutes(dt, min) {
  const d = new Date(dt.replace(' ', 'T') + 'Z');
  d.setUTCMinutes(d.getUTCMinutes() + min);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/** دریافت سوال بعدی (بدون پاسخ) */
async function nextQuestion({ sessionId, guest }) {
  const session = await db.get().get('SELECT * FROM sessions WHERE id = ?', [sessionId]);
  if (!session) throw new NotFoundError('جلسه یافت نشد.');
  if (guest && session.guest_token !== sha256(guest)) throw new ForbiddenError();
  if (session.status !== 'inprogress') {
    return { done: true, reason: session.status };
  }
  const { exam, questions } = await loadExam();
  const engine = await buildEngine(exam, questions);
  const planObj = JSON.parse(session.plan_json || '{}');
  const responses = await db.get().all(
    `SELECT r.*, q.facet_code, q.role, q.reverse, q.validity_type
     FROM responses r JOIN questions q ON q.id = r.question_id WHERE r.session_id = ? ORDER BY r.position`,
    [session.id]
  );
  const state = { plan: planObj.plan, responses };
  const complete = engine.isComplete(state);
  if (complete.done) return { done: true, reason: complete.reason };
  const next = engine.nextItem(state);
  if (!next) return { done: true, reason: 'no_more_items' };
  return { done: false, next };
}

/** دریافت متن سوال برای نمایش (بدون نشت نمره/کلید) */
async function getQuestionView(questionId) {
  const q = await db.get().get(
    'SELECT id, external_id, text_fa, role FROM questions WHERE id = ? AND status = ?',
    [questionId, 'active']
  );
  return q;
}

/** اتمام و نمره‌گذاری */
async function finishSession({ sessionId, guest }) {
  const session = await db.get().get('SELECT * FROM sessions WHERE id = ?', [sessionId]);
  if (!session) throw new NotFoundError('جلسه یافت نشد.');
  if (guest && session.guest_token !== sha256(guest)) throw new ForbiddenError();
  if (session.status === 'completed') {
    const existing = await db.get().get('SELECT * FROM result_reports WHERE session_id = ?', [session.id]);
    return { completed: true, reportId: existing ? existing.id : null };
  }
  const { exam, questions } = await loadExam();
  const responses = await db.get().all(
    `SELECT r.*, q.facet_code, q.role, q.reverse, q.validity_type
     FROM responses r JOIN questions q ON q.id = r.question_id WHERE r.session_id = ? ORDER BY r.position`,
    [session.id]
  );
  const qMap = new Map(questions.map((q) => [q.id, q]));
  const traitAnswered = responses.filter((r) => (qMap.get(r.question_id) || {}).role !== 'validity').length;
  if (traitAnswered < 60) {
    await db.get().run('UPDATE sessions SET status = ?, updated_at = ? WHERE id = ?', ['abandoned', db.nowUtc(), session.id]);
    throw new ConflictError('تعداد پاسخ‌های معتبر برای تحلیل کافی نیست.', 'INSUFFICIENT');
  }

  // بارگذاری نرم از دیتابیس در صورت وجود
  const normRows = await db.get().all('SELECT * FROM norms WHERE exam_id = ?', [exam.id]);
  let norms = null;
  if (normRows && normRows.length) {
    const base = require('../../content/neo-pir/norms');
    norms = JSON.parse(JSON.stringify(base));
    for (const r of normRows) {
      if (r.scale_type === 'domain' && norms.domains[r.scale_code]) {
        norms.domains[r.scale_code].mean = Number(r.mean);
        norms.domains[r.scale_code].sd = Number(r.sd);
      } else if (r.scale_type === 'facet' && norms.facets[r.scale_code]) {
        norms.facets[r.scale_code].mean = Number(r.mean);
        norms.facets[r.scale_code].sd = Number(r.sd);
      }
    }
  }

  const client = session.client_id ? await db.get().get('SELECT * FROM clients WHERE id = ?', [session.client_id]) : null;
  const center = await db.get().get('SELECT * FROM centers WHERE id = ?', [session.center_id]);
  const scores = computeScores({ questions: qMap, responses, norms });
  const narrative = buildNarrative(scores, {
    fullName: client ? client.full_name : '',
    age: client && client.birth_date ? Math.floor((Date.now() - new Date(client.birth_date).getTime()) / (365.25 * 24 * 3600 * 1000)) : null,
    gender: client ? client.gender : 'unspecified',
    centerName: center ? center.name : '',
  });
  const now = db.nowUtc();
  const startedAt = session.started_at ? new Date(session.started_at.replace(' ', 'T') + 'Z').getTime() : Date.now();
  const timeTotal = Math.round((Date.now() - startedAt) / 1000);
  const ins = await db.get().run(
    `INSERT INTO result_reports (session_id, center_id, exam_id, report_version, status, validity_json, scores_json, narrative_json, summary_json, flags_json, generated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [
      session.id,
      session.center_id,
      exam.id,
      '1.0',
      scores.overallValid ? 'ready' : 'caution',
      JSON.stringify(scores.validity),
      JSON.stringify({ domains: scores.domains, facets: scores.facets }),
      JSON.stringify(narrative),
      JSON.stringify(scores.summary),
      JSON.stringify(scores.validity.flags || []),
      now,
    ]
  );
  await db.get().run(
    'UPDATE sessions SET status = ?, completed_at = ?, time_total_sec = ?, updated_at = ? WHERE id = ?',
    ['completed', now, timeTotal, now, session.id]
  );
  if (session.token_id) {
    await db.get().run('UPDATE tokens SET status = ?, consumed_at = ?, updated_at = ? WHERE id = ?', ['consumed', now, now, session.token_id]);
  }
  await audit({ actorType: 'client', actorId: session.client_id, centerId: session.center_id, action: 'session.finish', entityType: 'session', entityId: session.id });
  return { completed: true, reportId: ins.insertId };
}

/** خواندن گزارش برای صاحب جلسه (لینک اختصاصی) */
async function getReportForGuest({ sessionId, guest }) {
  const session = await db.get().get('SELECT * FROM sessions WHERE id = ?', [sessionId]);
  if (!session) throw new NotFoundError();
  if (guest && session.guest_token !== sha256(guest)) throw new ForbiddenError('لینک گزارش معتبر نیست.');
  const report = await db.get().get('SELECT * FROM result_reports WHERE session_id = ?', [session.id]);
  if (!report) throw new NotFoundError('گزارش این آزمون هنوز آماده نیست.');
  const client = session.client_id ? await db.get().get('SELECT * FROM clients WHERE id = ?', [session.client_id]) : null;
  return {
    report,
    session,
    client,
    scores: { domains: JSON.parse(report.scores_json || '{}').domains || [], facets: JSON.parse(report.scores_json || '{}').facets || [] },
    narrative: JSON.parse(report.narrative_json || '{}'),
    validity: JSON.parse(report.validity_json || '{}'),
  };
}

module.exports = {
  EXAM_CODE,
  loadExam,
  buildEngine,
  createToken,
  resolveToken,
  registerAndStart,
  startSession,
  submitAnswer,
  nextQuestion,
  getQuestionView,
  finishSession,
  getReportForGuest,
  sha256,
  randomCode,
};
