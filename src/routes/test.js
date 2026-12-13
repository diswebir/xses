/**
 * XSES - Test flow routes
 * 1. QR scan -> start/resume a test session (candidate side, no auth needed)
 * 2. Candidate registration before starting
 * 3. CAT adaptive item delivery (interleaved facets, no same-facet back-to-back)
 * 4. Answer submission + anti-cheat violation logging
 * 5. Test completion -> scoring -> professional report
 */

const express = require('express');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { query } = require('../../config/db');
const { CatEngine } = require('../services/catEngine');
const { scoreSession } = require('../services/scoring');
const { computeValidityFlags } = require('../services/scoring');
const { generateReport } = require('../services/report');

const router = express.Router();

// -------------------------------------------------------------------------
// Helper: verify QR token and return referral + test + center
// -------------------------------------------------------------------------
async function verifyQrToken(token) {
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (e) {
    throw new Error('invalid_qr');
  }
  const referral = await query(
    `SELECT r.*, c.id AS center_id, c.name AS center_name, c.code AS center_code, c.status AS center_status
     FROM referrals r JOIN centers c ON r.center_id = c.id
     WHERE r.qr_token = ? LIMIT 1`,
    [token]
  ).then((rows) => rows[0]);
  if (!referral) throw new Error('referral_not_found');
  if (referral.status !== 'active') throw new Error('referral_inactive');
  if (referral.center_status !== 'active') throw new Error('center_inactive');
  return { referral, decoded };
}

// -------------------------------------------------------------------------
// Candidate landing: scan QR -> show test info + registration prompt
// -------------------------------------------------------------------------
router.get('/start', async (req, res) => {
  const { token } = req.query;
  if (!token) return res.render('test/error', { message: 'توکن QR نامعتبر است', user: null });
  try {
    const { referral, decoded } = await verifyQrToken(token);
    const test = await query('SELECT * FROM tests WHERE id = ? AND is_active = 1 LIMIT 1', [decoded.t]).then((r) => r[0]);
    if (!test) return res.render('test/error', { message: 'آزمون فعال نیست', user: null });

    // Check existing session for this referral + test
    const session = await query(
      `SELECT * FROM test_sessions WHERE referral_id = ? AND test_id = ? ORDER BY started_at DESC LIMIT 1`,
      [referral.id, test.id]
    ).then((r) => r[0]);

    res.render('test/start', {
      referral, test, session, token, user: null,
      alreadyRegistered: !!session
    });
  } catch (e) {
    res.render('test/error', { message: e.message || 'خطا در Validate کردن QR', user: null });
  }
});

// -------------------------------------------------------------------------
// Candidate registration (before first question)
// -------------------------------------------------------------------------
router.post('/register', async (req, res) => {
  const { token, national_id, full_name, phone, birth_date, gender } = req.body || {};
  if (!token) return res.json({ ok: false, error: 'توکن QR الزامی است' });

  try {
    const { referral, decoded } = await verifyQrToken(token);
    // Update referral profile if not set
    await query(
      `UPDATE referrals SET national_id = COALESCE(?, national_id), full_name = COALESCE(?, full_name),
                 phone = COALESCE(?, phone), birth_date = COALESCE(?, birth_date), gender = COALESCE(?, gender)
       WHERE id = ?`,
      [national_id || null, full_name || referral.full_name, phone || null, birth_date || null, gender || null, referral.id]
    );

    // Create test session
    const sessionToken = crypto.randomBytes(32).toString('hex');
    const testId = decoded.t;
    const test = await query('SELECT time_limit_minutes FROM tests WHERE id = ? LIMIT 1', [testId]).then((r) => r[0]);
    const expiresAt = new Date(Date.now() + (test.time_limit_minutes * 60 * 1000)).toISOString().slice(0, 19).replace('T', ' ');

    await query(
      `INSERT INTO test_sessions (center_id, referral_id, test_id, session_token, status, started_at, expires_at, ip_address, user_agent)
       VALUES (?, ?, ?, ?, 'started', NOW(), ?, ?, ?)`,
      [referral.center_id, referral.id, testId, sessionToken, expiresAt, req.ip, req.get('User-Agent') || '']
    );

    await query(
      `INSERT INTO audit_logs (user_id, center_id, action, target_type, target_id, detail, ip_address)
       VALUES (NULL, ?, 'start_session', 'test_session', NULL, 'candidate_registered', ?)`,
      [referral.center_id, req.ip]
    );

    return res.json({ ok: true, sessionToken, redirect: `/test/take?token=${encodeURIComponent(sessionToken)}` });
  } catch (e) {
    return res.json({ ok: false, error: e.message });
  }
});

// -------------------------------------------------------------------------
// Take test (main CAT interface)
// -------------------------------------------------------------------------
router.get('/take', async (req, res) => {
  const { token } = req.query; // session_token
  if (!token) return res.render('test/error', { message: 'توکن جلسه نامعتبر است', user: null });

  const session = await query('SELECT * FROM test_sessions WHERE session_token = ? LIMIT 1', [token]).then((r) => r[0]);
  if (!session) return res.render('test/error', { message: 'جلسه یافت نشد', user: null });
  if (session.status === 'completed') return res.redirect(`/test/result?token=${token}`);
  if (session.status === 'expired') return res.render('test/error', { message: 'جلسه منقضی شده است', user: null });

  const test = await query('SELECT * FROM tests WHERE id = ? LIMIT 1', [session.test_id]).then((r) => r[0]);
  const referral = await query('SELECT * FROM referrals WHERE id = ? LIMIT 1', [session.referral_id]).then((r) => r[0]);

  res.render('test/take', {
    session, test, referral, token, user: null,
    timeLimitMinutes: test.time_limit_minutes
  });
});

// -------------------------------------------------------------------------
// Get next CAT item (AJAX)
// -------------------------------------------------------------------------
router.get('/next-item', async (req, res) => {
  const { token } = req.query;
  if (!token) return res.status(400).json({ error: 'token_required' });

  const session = await query('SELECT * FROM test_sessions WHERE session_token = ? LIMIT 1', [token]).then((r) => r[0]);
  if (!session) return res.status(404).json({ error: 'session_not_found' });
  if (session.status === 'completed') return res.json({ done: true, redirect: `/test/result?token=${token}` });

  try {
    const engine = new CatEngine(session.id);
    await engine.init();
    const next = await engine.nextItem();
    if (next.done) {
      // Auto-finish
      await engine.finish();
      return res.json({ done: true, redirect: `/test/result?token=${token}` });
    }
    return res.json({ done: false, item: next.item, progress: next.progress, session: next.session });
  } catch (e) {
    console.error('[test] next-item error:', e);
    return res.status(500).json({ error: e.message });
  }
});

// -------------------------------------------------------------------------
// Submit answer (AJAX)
// -------------------------------------------------------------------------
router.post('/answer', async (req, res) => {
  const { token, item_id, answer, response_time_ms } = req.body || {};
  if (!token || item_id === undefined || answer === undefined) {
    return res.status(400).json({ error: 'missing_fields' });
  }

  const session = await query('SELECT * FROM test_sessions WHERE session_token = ? LIMIT 1', [token]).then((r) => r[0]);
  if (!session) return res.status(404).json({ error: 'session_not_found' });
  if (session.status === 'completed') return res.json({ done: true });

  const violation = req.body.violation || 0;
  if (violation) {
    await query(
      `INSERT INTO test_violations (session_id, type, detail, occurred_at) VALUES (?, 'manual', ?, NOW())`,
      [session.id, `client_violation_${violation}`]
    );
    await query('UPDATE test_sessions SET violation_count = violation_count + 1 WHERE id = ?', [session.id]);
    // Check limit
    const s2 = await query('SELECT violation_count, violation_limit FROM test_sessions WHERE id = ? LIMIT 1', [session.id]).then((r) => r[0]);
    if (s2.violation_count >= s2.violation_limit) {
      await query(`UPDATE test_sessions SET status = 'expired' WHERE id = ?`, [session.id]);
      return res.json({ done: true, terminated: true, reason: 'too_many_violations' });
    }
  }

  try {
    const engine = new CatEngine(session.id);
    await engine.init();
    const result = await engine.recordAnswer(item_id, parseInt(answer, 10), parseInt(response_time_ms, 10) || null, !!violation);
    return res.json({ ok: true, done: result.done, facet: result.facet });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// -------------------------------------------------------------------------
// Anti-cheat violation ping (from client)
// -------------------------------------------------------------------------
router.post('/violation', async (req, res) => {
  const { token, type, detail } = req.body || {};
  if (!token || !type) return res.status(400).json({ error: 'missing_fields' });
  const session = await query('SELECT * FROM test_sessions WHERE session_token = ? LIMIT 1', [token]).then((r) => r[0]);
  if (!session) return res.status(404).json({ error: 'session_not_found' });

  await query(
    `INSERT INTO test_violations (session_id, type, detail, occurred_at) VALUES (?, ?, ?, NOW())`,
    [session.id, type, detail || '']
  );
  await query('UPDATE test_sessions SET violation_count = violation_count + 1 WHERE id = ?', [session.id]);

  const s2 = await query('SELECT violation_count, violation_limit FROM test_sessions WHERE id = ? LIMIT 1', [session.id]).then((r) => r[0]);
  if (s2.violation_count >= s2.violation_limit) {
    await query(`UPDATE test_sessions SET status = 'expired' WHERE id = ?`, [session.id]);
    return res.json({ terminated: true });
  }
  res.json({ ok: true, count: s2.violation_count });
});

// -------------------------------------------------------------------------
// Test result / report
// -------------------------------------------------------------------------
router.get('/result', async (req, res) => {
  const { token } = req.query;
  if (!token) return res.render('test/error', { message: 'توکن جلسه نامعتبر است', user: null });

  const session = await query('SELECT * FROM test_sessions WHERE session_token = ? LIMIT 1', [token]).then((r) => r[0]);
  if (!session) return res.render('test/error', { message: 'جلسه یافت نشد', user: null });

  const referral = await query('SELECT * FROM referrals WHERE id = ? LIMIT 1', [session.referral_id]).then((r) => r[0]);
  const test = await query('SELECT * FROM tests WHERE id = ? LIMIT 1', [session.test_id]).then((r) => r[0]);
  const items = await query(
    `SELECT id, item_code, domain, facet, facet_title, content, direction, validity_scale, consistency_pair
     FROM items WHERE test_id = ? AND is_active = 1`,
    [session.test_id]
  );

  // Existing result?
  let result = await query('SELECT * FROM test_results WHERE session_id = ? LIMIT 1', [session.id]).then((r) => r[0]);

  if (!result && session.status === 'completed') {
    const responses = await query(
      `SELECT r.item_id, r.answer FROM responses r WHERE r.session_id = ? ORDER BY r.asked_order`,
      [session.id]
    );
    const scored = scoreSession(session, responses, items);
    const validity = computeValidityFlags(responses, items, session);
    const report = generateReport(scored, validity, {
      referralName: referral.full_name,
      centerName: referral ? (referral.center_name || '') : '',
      testName: test.name,
      completedAt: session.completed_at
    });

    const [resultRow] = await query(
      `INSERT INTO test_results (session_id, raw_facet_scores, raw_domain_scores, t_scores, percentiles, bands,
                 validity_flags, analysis_summary, facet_analysis, recommendations, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        session.id,
        JSON.stringify(scored.rawFacetScores),
        JSON.stringify(scored.rawDomainScores),
        JSON.stringify(scored.tScores),
        JSON.stringify(scored.percentiles),
        JSON.stringify(scored.bands),
        JSON.stringify(validity),
        report.overallSummary,
        JSON.stringify(scored.facetAnalysis),
        report.recommendations
      ]
    );
    result = { ...resultRow, ...report };
  }

  res.render('test/result', { session, referral, test, result, user: null });
});

// -------------------------------------------------------------------------
// Candidate resume (re-enter with same token)
// -------------------------------------------------------------------------
router.get('/resume', async (req, res) => {
  const { token } = req.query;
  if (!token) return res.redirect('/');
  return res.redirect(`/test/take?token=${token}`);
});

module.exports = router;
