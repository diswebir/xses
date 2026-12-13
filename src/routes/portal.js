'use strict';

/**
 * پورتال آزمون مراجع (Public / QR Flow)
 * =====================================================================
 *  GET  /t/:code           صفحه شروع/ثبت‌نام
 *  POST /t/:code/start     ثبت‌نام + ساخت جلسه → ریدایرکت به /exam/:uuid
 *  GET  /exam/:uuid        اجرای آزمون (نیازمند کوکی guest)
 *  GET  /exam/:uuid/data   API وضعیت آزمون (سوال جاری)
 *  POST /exam/:uuid/answer ثبت پاسخ (CSRF + rate limit + ضدتقلب)
 *  POST /exam/:uuid/finish اتمام دستی
 *  GET  /exam/:uuid/report گزارش (لینک اختصاصی)
 *  POST /exam/:uuid/event  رویدادهای ضدتقلب (بدون نیاز به پاسخ)
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const cookieParser = require('cookie-parser');
const db = require('../db');
const config = require('../../config');
const sessionSvc = require('../services/exam/session');
const { clientIp, cleanStr } = require('../lib/http');
const { sha256 } = require('../lib/security');

const router = express.Router();

/** کوکی مهمان: مقدار به شکل "<sessionId>.<guest>" یا فقط guest با شناسه در URL */
const GUEST_COOKIE = 'rs_guest';

function setGuestCookie(res, sessionId, guest) {
  res.cookie(GUEST_COOKIE, `${sessionId}:${guest}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.app.cookieSecure,
    maxAge: 1000 * 60 * 60 * 12,
    path: '/',
  });
}

function readGuest(req, sessionId) {
  const raw = req.cookies && req.cookies[GUEST_COOKIE];
  if (!raw) return null;
  const [sid, guest] = String(raw).split(':');
  if (String(sid) !== String(sessionId)) return null;
  return guest || null;
}

/** بررسی توکن و بازگرداندن صفحه شروع یا خطای مناسب */
async function loadTokenOrError(code, req) {
  try {
    const r = await sessionSvc.resolveToken(code);
    return { ok: true, ...r };
  } catch (e) {
    return { ok: false, error: e };
  }
}

router.get('/t/:code', async (req, res, next) => {
  try {
    const code = String(req.params.code || '').toUpperCase();
    const r = await loadTokenOrError(code, req);
    if (!r.ok) {
      return res.status(r.error.status || 400).render('portal/invalid', {
        title: 'لینک آزمون معتبر نیست',
        message: r.error.message,
        code: r.error.code || 'INVALID',
      });
    }
    const { token, exam, center, session } = r;
    // اگر جلسه قبلاً ساخته شده، مستقیم به آزمون برود
    if (session) {
      return res.redirect(`/exam/${session.uuid}`);
    }
    const csrf = require('../lib/http').makeCsrf(config.app.appSecret, require('../lib/http').sessionFingerprint(req));
    res.render('portal/landing', {
      layout: 'exam-layout',
      title: 'شروع آزمون',
      token, exam, center, csrfToken: csrf, error: null, values: {}, prefilled: false,
    });
  } catch (e) {
    next(e);
  }
});

router.post('/t/:code/start', async (req, res, next) => {
  try {
    const code = String(req.params.code || '').toUpperCase();
    const r = await loadTokenOrError(code, req);
    if (!r.ok) {
      return res.status(r.error.status || 400).render('portal/invalid', {
        title: 'لینک آزمون معتبر نیست',
        message: r.error.message,
        code: r.error.code || 'INVALID',
      });
    }
    if (r.session) return res.redirect(`/exam/${r.session.uuid}`);
    const result = await sessionSvc.registerAndStart({
      token: r.token,
      exam: r.exam,
      center: r.center,
      form: req.body,
      ip: clientIp(req),
      ua: req.get('user-agent'),
    });
    if (result.existing) {
      // جلسه موجود؛ اگر مهمان نیست، فقط می‌توانیم پیام دهیم
      return res.status(409).render('portal/invalid', {
        title: 'این آزمون قبلاً شروع شده',
        message: 'برای این کارت آزمون قبلاً جلسه‌ای شروع شده است. اگر شما همان مراجع هستید، از لینک اختصاصی خود استفاده کنید.',
        code: 'ALREADY_STARTED',
      });
    }
    setGuestCookie(res, result.sessionId, result.guest);
    const session = await db.get().get('SELECT uuid FROM sessions WHERE id = ?', [result.sessionId]);
    res.redirect(`/exam/${session.uuid}`);
  } catch (e) {
    if (e.status && e.status < 500) {
      const r = await loadTokenOrError(String(req.params.code || '').toUpperCase(), req).catch(() => null);
      const csrf = require('../lib/http').makeCsrf(config.app.appSecret, require('../lib/http').sessionFingerprint(req));
      return res.status(e.status).render('portal/landing', {
        layout: 'exam-layout',
        title: 'شروع آزمون',
        token: r ? r.token : null,
        exam: r ? r.exam : null,
        center: r ? r.center : null,
        csrfToken: csrf,
        error: e.message,
        values: req.body || {},
        prefilled: true,
      });
    }
    next(e);
  }
});

/** صفحه آزمون */
router.get('/exam/:uuid', async (req, res, next) => {
  try {
    const session = await db.get().get('SELECT * FROM sessions WHERE uuid = ?', [req.params.uuid]);
    if (!session) {
      return res.status(404).render('portal/invalid', { title: 'آزمون یافت نشد', message: 'این جلسه آزمون وجود ندارد یا حذف شده است.', code: 'NOT_FOUND' });
    }
    const guest = readGuest(req, session.id);
    if (!guest) {
      return res.status(403).render('portal/invalid', {
        title: 'دسترسی به آزمون',
        message: 'برای ادامه، از همان مرورگری که آزمون را شروع کرده‌اید استفاده کنید یا لینک اختصاصی خود را باز کنید.',
        code: 'GUEST_REQUIRED',
      });
    }
    if (session.guest_token !== sha256(guest)) {
      return res.status(403).render('portal/invalid', { title: 'دسترسی به آزمون', message: 'اعتبار این جلسه تأیید نشد.', code: 'GUEST_INVALID' });
    }
    if (session.status === 'completed') {
      return res.redirect(`/exam/${session.uuid}/report`);
    }
    if (session.status === 'abandoned') {
      return res.status(410).render('portal/invalid', {
        title: 'این آزمون بسته شده است',
        message:
          'زمان این آزمون به پایان رسیده یا به دلیل پاسخ‌های ناکافی نیمه‌کاره مانده است. لطفاً از مرکز خود یک کارت آزمون جدید بگیرید.',
        code: 'SESSION_ABANDONED',
      });
    }
    // اگر جلسه تازه ساخته شده، آن را «در حال اجرا» کن و طرح را بساز
    if (session.status === 'created') {
      try {
        await sessionSvc.startSession({ sessionId: session.id, guest });
        const fresh = await db.get().get('SELECT * FROM sessions WHERE id = ?', [session.id]);
        Object.assign(session, fresh);
      } catch (e) {
        // ادامه می‌دهیم؛ data هم تلاش می‌کند
      }
    }
    const exam = await db.get().get('SELECT * FROM exams WHERE id = ?', [session.exam_id]);
    const center = await db.get().get('SELECT * FROM centers WHERE id = ?', [session.center_id]);
    const csrf = require('../lib/http').makeCsrf(config.app.appSecret, require('../lib/http').sessionFingerprint(req));
    res.render('portal/exam', {
      layout: 'exam-layout',
      title: 'آزمون در حال اجرا',
      session,
      exam,
      center,
      csrfToken: csrf,
      duration: exam.duration_min || 45,
    });
  } catch (e) {
    next(e);
  }
});

/** API داده آزمون (سوال جاری) */
router.get('/exam/:uuid/data', async (req, res, next) => {
  try {
    const session = await db.get().get('SELECT * FROM sessions WHERE uuid = ?', [req.params.uuid]);
    if (!session) return res.status(404).json({ ok: false, error: { message: 'جلسه یافت نشد.' } });
    const guest = readGuest(req, session.id);
    if (!guest || session.guest_token !== sha256(guest)) {
      return res.status(403).json({ ok: false, error: { message: 'دسترسی نامعتبر.' } });
    }
    if (session.status === 'completed') return res.json({ ok: true, data: { done: true, reason: 'completed', reportUrl: `/exam/${session.uuid}/report` } });
    if (session.status === 'created') {
      await sessionSvc.startSession({ sessionId: session.id, guest });
      const fresh = await db.get().get('SELECT * FROM sessions WHERE id = ?', [session.id]);
      Object.assign(session, fresh);
    }
    if (session.status !== 'inprogress') return res.json({ ok: true, data: { done: true, reason: session.status } });
    // بررسی مهلت
    if (session.deadline_at && db.nowUtc() > session.deadline_at) {
      await db.get().run('UPDATE sessions SET status = ?, updated_at = ? WHERE id = ?', ['abandoned', db.nowUtc(), session.id]);
      return res.json({ ok: true, data: { done: true, reason: 'deadline' } });
    }
    const planObj = JSON.parse(session.plan_json || '{}');
    const { exam, questions } = await sessionSvc.loadExam();
    const engine = await sessionSvc.buildEngine(exam, questions);
    const responses = await db.get().all(
      `SELECT r.*, q.facet_code, q.role, q.reverse, q.validity_type FROM responses r JOIN questions q ON q.id = r.question_id WHERE r.session_id = ? ORDER BY r.position`,
      [session.id]
    );
    const state = { plan: planObj.plan || [], responses };
    const complete = engine.isComplete(state);
    if (complete.done) {
      // اتمام خودکار
      return res.json({ ok: true, data: { done: true, reason: complete.reason } });
    }
    const next = engine.nextItem(state);
    if (!next) return res.json({ ok: true, data: { done: true, reason: 'no_more_items' } });
    const qView = await sessionSvc.getQuestionView(next.question_id);
    const planLen = planObj.plan ? planObj.plan.length : 60;
    // تخمین پیشرفت: پاسخ‌های داده‌شده / سقف تقریبی ۱۲۰
    const progress = Math.min(99, Math.round((responses.length / (planLen + 30)) * 100));
    res.json({
      ok: true,
      data: {
        done: false,
        question: { id: qView.id, text: qView.text_fa },
        index: responses.length + 1,
        progress,
        deadlineAt: session.deadline_at,
        remainingSec: session.deadline_at ? Math.max(0, Math.round((new Date(session.deadline_at.replace(' ', 'T') + 'Z') - Date.now()) / 1000)) : null,
      },
    });
  } catch (e) {
    next(e);
  }
});

const answerLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 45,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.RS_TEST_MODE === '1',
  keyGenerator: (req) => String(req.params.uuid),
  message: { ok: false, error: { message: 'سرعت پاسخ‌دهی غیرعادی است. کمی صبر کنید.', code: 'RATE_LIMIT' } },
});

/** ثبت پاسخ */
router.post('/exam/:uuid/answer', answerLimiter, async (req, res, next) => {
  try {
    const session = await db.get().get('SELECT * FROM sessions WHERE uuid = ?', [req.params.uuid]);
    if (!session) return res.status(404).json({ ok: false, error: { message: 'جلسه یافت نشد.' } });
    const guest = readGuest(req, session.id);
    if (!guest || session.guest_token !== sha256(guest)) {
      return res.status(403).json({ ok: false, error: { message: 'دسترسی نامعتبر.' } });
    }
    const questionId = Number(req.body.question_id);
    const value = Number(req.body.value);
    const reactionMs = Math.max(0, Math.min(3600000, Number(req.body.reaction_ms) || 0));
    if (!questionId || !(value >= 0 && value <= 4)) {
      return res.status(422).json({ ok: false, error: { message: 'پاسخ نامعتبر.' } });
    }
    const result = await sessionSvc.submitAnswer({
      sessionId: session.id, guest, questionId, value, reactionMs,
    });
    if (result.done) {
      // اتمام: محاسبه گزارش
      const finished = await sessionSvc.finishSession({ sessionId: session.id, guest });
      return res.json({ ok: true, data: { done: true, reason: result.reason, reportUrl: `/exam/${session.uuid}/report` } });
    }
    const qView = await sessionSvc.getQuestionView(result.next.question_id);
    const responses = await db.get().scalar('SELECT COUNT(*) AS c FROM responses WHERE session_id = ?', [session.id]);
    const planLen = (JSON.parse(session.plan_json || '{}').plan || []).length;
    res.json({
      ok: true,
      data: {
        done: false,
        question: { id: qView.id, text: qView.text_fa },
        index: Number(responses) + 1,
        progress: Math.min(99, Math.round((Number(responses) / (planLen + 30)) * 100)),
      },
    });
  } catch (e) {
    if (e.status && e.status < 500) {
      return res.status(e.status).json({ ok: false, error: { message: e.message, code: e.code } });
    }
    next(e);
  }
});

/** اتمام دستی (اختیاری) */
router.post('/exam/:uuid/finish', async (req, res, next) => {
  try {
    const session = await db.get().get('SELECT * FROM sessions WHERE uuid = ?', [req.params.uuid]);
    if (!session) return res.status(404).json({ ok: false, error: { message: 'جلسه یافت نشد.' } });
    const guest = readGuest(req, session.id);
    if (!guest || session.guest_token !== sha256(guest)) return res.status(403).json({ ok: false, error: { message: 'دسترسی نامعتبر.' } });
    const r = await sessionSvc.finishSession({ sessionId: session.id, guest });
    return res.json({ ok: true, data: { done: true, reportUrl: `/exam/${session.uuid}/report` } });
  } catch (e) {
    if (e.status && e.status < 500) return res.status(e.status).json({ ok: false, error: { message: e.message } });
    next(e);
  }
});

/** گزارش */
router.get('/exam/:uuid/report', async (req, res, next) => {
  try {
    const session = await db.get().get('SELECT * FROM sessions WHERE uuid = ?', [req.params.uuid]);
    if (!session) {
      return res.status(404).render('portal/invalid', { title: 'گزارش یافت نشد', message: 'این جلسه وجود ندارد.', code: 'NOT_FOUND' });
    }
    const guest = readGuest(req, session.id);
    if (!guest || session.guest_token !== sha256(guest)) {
      return res.status(403).render('portal/invalid', {
        title: 'گزارش محرمانه است',
        message: 'برای مشاهده گزارش، از همان مرورگری که آزمون را انجام داده‌اید استفاده کنید. در صورت نیاز با مرکز خود تماس بگیرید.',
        code: 'GUEST_REQUIRED',
      });
    }
    if (session.status === 'abandoned') {
      return res.status(410).render('portal/invalid', {
        title: 'گزارشی برای این آزمون صادر نشده',
        message:
          'این آزمون تکمیل نشده است (زمان تمام شده یا تعداد پاسخ‌ها کافی نبوده). برای دریافت گزارش، آزمون را از ابتدا و کامل انجام دهید. برای کارت جدید با مرکز خود تماس بگیرید.',
        code: 'NO_REPORT',
      });
    }
    if (session.status !== 'completed') {
      return res.redirect(`/exam/${session.uuid}`);
    }
    const data = await sessionSvc.getReportForGuest({ sessionId: session.id, guest });
    const exam = await db.get().get('SELECT * FROM exams WHERE id = ?', [session.exam_id]);
    const center = await db.get().get('SELECT * FROM centers WHERE id = ?', [session.center_id]);
    res.render('report/view', {
      layout: 'exam-layout',
      title: 'گزارش تحلیلی شما',
      report: data.report,
      session: data.session,
      subject: data.client,
      center,
      exam,
      scores: { domains: data.scores.domains, facets: data.scores.facets },
      narrative: data.narrative,
      validity: data.validity,
      mode: 'client',
    });
  } catch (e) {
    next(e);
  }
});

/** رویدادهای ضدتقلب (بدون پاسخ) */
router.post('/exam/:uuid/event', async (req, res) => {
  try {
    const session = await db.get().get('SELECT * FROM sessions WHERE uuid = ?', [req.params.uuid]);
    if (!session) return res.json({ ok: false });
    const guest = readGuest(req, session.id);
    if (!guest || session.guest_token !== sha256(guest)) return res.json({ ok: false });
    const type = cleanStr(req.body.event_type, 40);
    const allowed = ['focus_lost', 'focus_gain', 'visibility_hidden', 'visibility_visible', 'paste', 'copy', 'contextmenu', 'devtools_suspect', 'multi_tab', 'rapid_answer', 'cheat_block'];
    if (!allowed.includes(type)) return res.json({ ok: false });
    const severity = type === 'paste' || type === 'devtools_suspect' || type === 'multi_tab' ? 'warning' : 'info';
    await db.get().run(
      'INSERT INTO integrity_events (session_id, center_id, event_type, severity, details, created_at) VALUES (?,?,?,?,?,?)',
      [session.id, session.center_id, type, severity, cleanStr(req.body.details, 400), db.nowUtc()]
    );
    res.json({ ok: true });
  } catch (e) {
    res.json({ ok: false });
  }
});

module.exports = router;
