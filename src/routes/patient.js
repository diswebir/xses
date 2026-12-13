'use strict';
/*
 * مسیرهای عمومی آزمون‌دهنده (با توکن QR). هیچ اطلاعات مرکز یا دیگران نمایش داده نمی‌شود.
 * تقلب‌کاهی: سؤال بعدی فقط از سمت سرور و یک‌به‌یک داده می‌شود؛ بازگشت/ارسال مجدد پاسخ قبلی رد می‌شود؛
 * زمان پاسخ با زمان سرور اندازه‌گیری می‌شود؛ ترتیب سؤال‌ها قابل پیش‌بینی نیست.
 */
const express = require('express');
const db = require('../db');
const { tx } = require('../middleware-utils');
const { nextQuestion, computeResult } = require('../engine');
const { BANK, LIKERT } = require('../items');

const router = express.Router();
const TOKEN_RE = /^[a-f0-9]{48}$/;
const LIKERT_LABELS = LIKERT;

async function getByToken(token) {
  if (!TOKEN_RE.test(token)) return null;
  return db.one(`SELECT a.*, p.full_name, p.consent_at FROM assessments a
    JOIN patients p ON p.id = a.patient_id WHERE a.token = ?`, [token]);
}

function render(res, view, data) {
  res.render(view, { title: 'آزمون', hideNav: true, ...data });
}

function invalidPage(res, msg) {
  return res.status(404).render('error', { title: 'لینک نامعتبر', message: msg || 'این لینک معتبر نیست یا منقضی شده است.' });
}

router.get('/:token', async (req, res, next) => {
  try {
    const a = await getByToken(req.params.token);
    if (!a) return invalidPage(res);
    if (a.status !== 'completed' && new Date(a.expires_at) < new Date()) {
      await db.query('UPDATE assessments SET status = "expired" WHERE id = ? AND status <> "completed"', [a.id]);
      return render(res, 'patient-message', { heading: 'مهلت این لینک گذشته است', text: 'لطفاً از منشی مرکز برای دریافت QR جدید کمک بگیرید.' });
    }
    if (a.status === 'completed') return render(res, 'patient-message', { heading: 'آزمون شما ثبت شد', text: 'پاسخ‌های شما با موفقیت ذخیره شد. نتیجه را مرکز درمانی با شما در میان می‌گذارد.' });
    if (a.status === 'expired') return invalidPage(res, 'مهلت این لینک گذشته است.');
    if (!a.consent_at) {
      return render(res, 'patient-register', { token: a.token, error: null, name: a.full_name });
    }
    return res.redirect(`/t/${a.token}/q`);
  } catch (e) { next(e); }
});

router.post('/:token/register', async (req, res, next) => {
  try {
    const a = await getByToken(req.params.token);
    if (!a || a.status !== 'pending') return invalidPage(res);
    const b = req.body;
    const year = parseInt(b.birth_year, 10);
    const gender = ['female', 'male', 'other'].includes(b.gender) ? b.gender : null;
    const fail = (msg) => render(res, 'patient-register', { token: a.token, error: msg, name: b.full_name || a.full_name });
    if (!b.full_name || String(b.full_name).trim().length < 2) return fail('نام و نام خانوادگی را وارد کنید.');
    if (!(year >= 1920 && year <= new Date().getFullYear())) return fail('سال تولد معتبر نیست.');
    if (!gender) return fail('جنسیت را انتخاب کنید.');
    if (b.consent !== 'yes') return fail('برای ادامه باید با ثبت و استفاده از پاسخ‌ها برای ارزیابی موافقت کنید.');
    await db.query('UPDATE patients SET full_name = ?, birth_year = ?, gender = ?, consent_at = NOW() WHERE id = ? AND center_id = ?',
      [String(b.full_name).trim(), year, gender, a.patient_id, a.center_id]);
    res.redirect(`/t/${a.token}/q`);
  } catch (e) { next(e); }
});

async function responsesOf(assessmentId) {
  return db.query('SELECT item_code, value, rt_ms FROM responses WHERE assessment_id = ? ORDER BY seq', [assessmentId]);
}

async function finalize(assessmentId, seed) {
  const r = await responsesOf(assessmentId);
  const result = computeResult(r, seed);
  await db.query(
    'UPDATE assessments SET status = "completed", completed_at = NOW(), current_code = NULL, current_shown_at = NULL, result_json = ?, validity = ? WHERE id = ?',
    [JSON.stringify(result), result.validity.status, assessmentId]);
}

router.get('/:token/q', async (req, res, next) => {
  try {
    let a = await getByToken(req.params.token);
    if (!a) return invalidPage(res);
    if (a.status === 'completed') return res.redirect(`/t/${a.token}`);
    if (a.status !== 'pending' && a.status !== 'in_progress') return invalidPage(res);
    if (!a.consent_at) return res.redirect(`/t/${a.token}`);
    if (new Date(a.expires_at) < new Date()) return res.redirect(`/t/${a.token}`);

    if (a.status === 'pending') {
      await db.query('UPDATE assessments SET status = "in_progress", started_at = NOW() WHERE id = ?', [a.id]);
      a.status = 'in_progress';
    }

    const resp = await responsesOf(a.id);
    const q = nextQuestion(resp, a.seed);
    if (!q) {
      await tx(async (conn) => {
        const [[row]] = await conn.query('SELECT status FROM assessments WHERE id = ? FOR UPDATE', [a.id]);
        if (row.status === 'in_progress') await finalize(a.id, a.seed);
      });
      return res.redirect(`/t/${a.token}`);
    }

    // سؤال فعلی را قفل می‌کنیم تا با رفرش، زمان شروع عوض نشود
    if (a.current_code !== q.code) {
      await db.query('UPDATE assessments SET current_code = ?, current_shown_at = NOW(3) WHERE id = ?', [q.code, a.id]);
    }
    const fresh = await db.one('SELECT current_shown_at FROM assessments WHERE id = ?', [a.id]);
    const answeredContent = resp.filter((r) => BANK.some((b) => b.code === r.item_code)).length;
    const total = resp.length;
    render(res, 'patient-question', {
      testMode: true,
      token: a.token,
      q,
      likert: LIKERT_LABELS,
      progress: { answered: total, approxTotal: 200, percent: Math.min(99, Math.round((total / 200) * 100)) },
      contentAnswered: answeredContent,
      shownAt: fresh.current_shown_at,
      error: req.query.err ? 'لطفاً یکی از گزینه‌ها را انتخاب کنید.' : null,
    });
  } catch (e) { next(e); }
});

router.post('/:token/answer', async (req, res, next) => {
  try {
    const a0 = await getByToken(req.params.token);
    if (!a0 || a0.status !== 'in_progress') return invalidPage(res);
    const code = String(req.body.code || '');
    const value = parseInt(req.body.value, 10);
    const tabs = Math.max(0, Math.min(999, parseInt(req.body.tabs, 10) || 0));
    if (!(value >= 1 && value <= 5)) return res.redirect(`/t/${a0.token}/q?err=1`);

    const ok = await tx(async (conn) => {
      const [[a]] = await conn.query('SELECT * FROM assessments WHERE id = ? FOR UPDATE', [a0.id]);
      if (a.status !== 'in_progress' || a.current_code !== code || !a.current_shown_at) return false;
      const [[cnt]] = await conn.query('SELECT COUNT(*) AS n FROM responses WHERE assessment_id = ?', [a.id]);
      const rt = Math.max(0, Date.now() - new Date(a.current_shown_at).getTime());
      await conn.query(
        'INSERT INTO responses (assessment_id, seq, item_code, value, shown_at, answered_at, rt_ms) VALUES (?, ?, ?, ?, ?, NOW(3), ?)',
        [a.id, cnt.n + 1, code, value, a.current_shown_at, rt]);
      await conn.query(
        'UPDATE assessments SET current_code = NULL, current_shown_at = NULL, tab_switches = GREATEST(tab_switches, ?) WHERE id = ?',
        [tabs, a.id]);
      return true;
    });
    if (!ok) return res.redirect(`/t/${a0.token}/q`); // پاسخ تکراری یا بازگشت به سؤال قبلی
    res.redirect(`/t/${a0.token}/q`);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.redirect(`/t/${req.params.token}/q`);
    next(e);
  }
});

module.exports = router;
