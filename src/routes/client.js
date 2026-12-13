'use strict';
const express = require('express');
const rateLimit = require('express-rate-limit');
const { wrap } = require('../utils/async');
const assessments = require('../services/assessments');
const { BizError } = require('../errors');
const { CATALOG } = require('../tests/catalog');

const CONSENT_TEXT = [
  'من داوطلبانه در این آزمون شرکت می‌کنم و می‌دانم که پاسخ‌هایم فقط برای مرکز مربوط و روان‌شناس آن استفاده می‌شود.',
  'می‌دانم این آزمون تشخیص قطعی نیست و نتایج آن باید توسط روان‌شناس تفسیر شود.',
  'اطلاعاتم را درست وارد کرده‌ام و با ذخیره‌ی آن‌ها در سامانه موافقم.',
];

const QUIZ = [
  { q: 'اگر یک جمله کاملاً درباره‌ی تو درست باشد، کدام گزینه را انتخاب می‌کنی؟', correct: '5' },
  { q: 'اگر یک جمله کاملاً درباره‌ی تو درست نباشد، کدام گزینه را انتخاب می‌کنی؟', correct: '1' },
];

const SCALE = [
  { v: 1, label: 'خیلی نادرست' },
  { v: 2, label: 'نادرست' },
  { v: 3, label: 'نه درست نه نادرست' },
  { v: 4, label: 'درست' },
  { v: 5, label: 'خیلی درست' },
];

function clientRouter() {
  const r = express.Router();
  r.use(express.urlencoded({ extended: false, limit: '20kb' }));
  r.use(express.json({ limit: '2kb' }));
  // آزمون با توکن QR کار می‌کند؛ Referrer توکن را به سایت‌های دیگر نشت نمی‌دهد.
  r.use((req, res, next) => {
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const apiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 240, standardHeaders: true, legacyHeaders: false, message: { error: 'RATE_LIMIT' } });

  async function load(req, res) {
    const a = await assessments.resolveToken(req.params.token);
    if (!a) {
      res.status(404).render('client/notice', { title: 'لینک نامعتبر', heading: 'این لینک معتبر نیست', message: 'لطفاً از منشی مرکز QR کد جدید بگیرید.', center: null });
      return null;
    }
    if (!a.center_active) {
      res.status(403).render('client/notice', { title: 'مرکز غیرفعال', heading: 'این مرکز در حال حاضر فعال نیست', message: 'لطفاً با مرکز تماس بگیرید.', center: null });
      return null;
    }
    if (a.status === 'expired') {
      res.status(410).render('client/notice', { title: 'منقضی شده', heading: 'مهلت این لینک گذشته است', message: 'لطفاً از منشی مرکز لینک جدید بگیرید.', center: a.center_name });
      return null;
    }
    if (a.status === 'revoked') {
      res.status(410).render('client/notice', { title: 'لغو شده', heading: 'این آزمون لغو شده است', message: 'لطفاً با مرکز تماس بگیرید.', center: a.center_name });
      return null;
    }
    if (a.status === 'completed') {
      res.render('client/notice', { title: 'تکمیل شده', heading: 'این آزمون قبلاً تکمیل شده است', message: 'از همکاری شما سپاسگزاریم.', center: a.center_name });
      return null;
    }
    return a;
  }

  r.get('/:token', wrap(async (req, res) => {
    const a = await load(req, res);
    if (!a) return;
    if (a.status === 'pending' || a.status === 'registered') {
      return res.redirect(`/t/${req.params.token}/${a.status === 'pending' ? 'register' : 'instructions'}`);
    }
    return res.redirect(`/t/${req.params.token}/test`);
  }));

  r.get('/:token/register', wrap(async (req, res) => {
    const a = await load(req, res);
    if (!a) return;
    if (a.status !== 'pending' && a.status !== 'registered') return res.redirect(`/t/${req.params.token}`);
    res.render('client/register', {
      title: 'ثبت‌نام', a, token: req.params.token, test: CATALOG[a.test_code], consent: CONSENT_TEXT, error: null, scale: SCALE,
    });
  }));

  r.post('/:token/register', wrap(async (req, res) => {
    const a = await load(req, res);
    if (!a) return;
    const b = req.body;
    const first = String(b.first_name || '').trim();
    const last = String(b.last_name || '').trim();
    const phone = String(b.phone || '').trim();
    const email = String(b.email || '').trim();
    const birth = String(b.birth_date || '').trim();
    const gender = ['female', 'male', 'other', 'unspecified'].includes(b.gender) ? b.gender : 'unspecified';
    const agreed = b.consent === 'yes';
    let error = null;
    if (!first || !last) error = 'نام و نام خانوادگی را وارد کنید.';
    else if (birth && !/^\d{4}-\d{2}-\d{2}$/.test(birth)) error = 'تاریخ تولد را به شکل ۲۰۰۰-۰۱-۰۱ وارد کنید.';
    else if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) error = 'ایمیل معتبر نیست.';
    else if (!agreed) error = 'برای ادامه باید با رضایت‌نامه موافقت کنید.';
    if (error) {
      return res.status(400).render('client/register', { title: 'ثبت‌نام', a, token: req.params.token, test: CATALOG[a.test_code], consent: CONSENT_TEXT, error, scale: SCALE });
    }
    try {
      const consentVersion = (await assessments.setting('consent_version', '1.0'));
      await assessments.markRegistration(a.id, {
        first_name: first.slice(0, 100), last_name: last.slice(0, 100), phone: phone.slice(0, 30) || null,
        email: email.slice(0, 190) || null, birth_date: birth || null, gender,
      }, { ip: req.ip, consentVersion });
    } catch (e) {
      if (e instanceof BizError) return res.status(409).render('client/notice', { title: 'خطا', heading: 'امکان ثبت‌نام نیست', message: e.message, center: a.center_name });
      throw e;
    }
    return res.redirect(`/t/${req.params.token}/instructions`);
  }));

  r.get('/:token/instructions', wrap(async (req, res) => {
    const a = await load(req, res);
    if (!a) return;
    if (a.status === 'pending') return res.redirect(`/t/${req.params.token}/register`);
    res.render('client/instructions', { title: 'راهنمای آزمون', a, token: req.params.token, test: CATALOG[a.test_code], scale: SCALE, quiz: QUIZ, error: null });
  }));

  r.post('/:token/start', wrap(async (req, res) => {
    const a = await load(req, res);
    if (!a) return;
    if (a.status === 'pending') return res.redirect(`/t/${req.params.token}/register`);
    const answers = QUIZ.map((_, i) => String((req.body && req.body[`q${i}`]) || ''));
    const passed = QUIZ.every((q, i) => answers[i] === q.correct);
    if (!passed) {
      return res.status(400).render('client/instructions', {
        title: 'راهنمای آزمون', a, token: req.params.token, test: CATALOG[a.test_code], scale: SCALE, quiz: QUIZ,
        error: 'یک یا چند پاسخ درست نبود. دوباره راهنما را بخوانید و تلاش کنید.',
      });
    }
    try {
      await assessments.startSession(a);
    } catch (e) {
      if (e instanceof BizError) return res.status(409).render('client/notice', { title: 'خطا', heading: 'امکان شروع آزمون نیست', message: e.message, center: a.center_name });
      throw e;
    }
    return res.redirect(`/t/${req.params.token}/test`);
  }));

  r.get('/:token/test', wrap(async (req, res) => {
    const a = await load(req, res);
    if (!a) return;
    if (a.status === 'pending') return res.redirect(`/t/${req.params.token}/register`);
    if (a.status === 'registered') return res.redirect(`/t/${req.params.token}/instructions`);
    const nonce = await assessments.openTestPage(a.id);
    if (!nonce) return res.redirect(`/t/${req.params.token}/instructions`);
    res.render('client/test', { title: 'آزمون', test: CATALOG[a.test_code], token: req.params.token, nonce, scale: SCALE });
  }));

  r.get('/:token/done', wrap(async (req, res) => {
    const a = await assessments.resolveToken(req.params.token);
    res.render('client/notice', {
      title: 'پایان آزمون',
      heading: 'آزمون شما با موفقیت ثبت شد',
      message: 'از همکاری شما سپاسگزاریم. نتیجه‌ی آزمون برای روان‌شناس مرکز ارسال می‌شود.',
      center: a ? a.center_name : null,
    });
  }));

  // ---- API (توکن + nonce هر تب) ----
  function nonceFrom(req) {
    return String(req.get('x-nonce') || '');
  }

  function apiError(res, e) {
    if (e instanceof BizError) return res.status(e.status || 400).json({ error: e.code, message: e.message });
    if (e && (e.code === 'ITEM_MISMATCH' || e.code === 'INVALID_VALUE')) return res.status(409).json({ error: e.code, message: 'پاسخ نامعتبر یا خارج از ترتیب.' });
    throw e;
  }

  r.get('/:token/api/next', apiLimiter, wrap(async (req, res) => {
    const a = await assessments.resolveToken(req.params.token);
    if (!a || !['registered', 'in_progress'].includes(a.status)) return res.status(409).json({ error: 'NOT_ACTIVE' });
    try {
      const out = await assessments.nextForClient(a, nonceFrom(req));
      res.json(out);
    } catch (e) {
      return apiError(res, e);
    }
  }));

  r.post('/:token/api/answer', apiLimiter, wrap(async (req, res) => {
    const a = await assessments.resolveToken(req.params.token);
    if (!a || a.status !== 'in_progress') return res.status(409).json({ error: 'NOT_ACTIVE' });
    try {
      const out = await assessments.answerForClient(a, nonceFrom(req), { itemId: String(req.body.itemId || ''), value: req.body.value });
      res.json(out);
    } catch (e) {
      return apiError(res, e);
    }
  }));

  r.post('/:token/api/event', apiLimiter, wrap(async (req, res) => {
    const a = await assessments.resolveToken(req.params.token);
    if (!a || a.status !== 'in_progress') return res.status(409).json({ error: 'NOT_ACTIVE' });
    try {
      if (String(req.body.type || '') === 'hidden') {
        await assessments.recordTabSwitch(a, nonceFrom(req));
      }
      res.json({ ok: true });
    } catch (e) {
      return apiError(res, e);
    }
  }));

  return r;
}

module.exports = { clientRouter, SCALE, CONSENT_TEXT };
