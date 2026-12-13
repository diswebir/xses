/**
 * XSES - Center panel routes
 * Center-scoped: dashboard, referrals (patients), QR generation, sessions overview.
 */

const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { query } = require('../../config/db');

const router = express.Router();

// Make a QR token: signed JWT-like token containing referral + test + center
function makeQrToken({ referralId, testId, centerId }) {
  const payload = {
    r: referralId,
    t: testId,
    c: centerId,
    iat: Math.floor(Date.now() / 1000)
  };
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '30d' });
}

function centerClause(req) {
  const { sql, params } = req.tenantClause();
  return { sql, params };
}

// -------------------------------------------------------------------------
// Dashboard
// -------------------------------------------------------------------------
router.get('/dashboard', async (req, res) => {
  const { sql, params } = centerClause(req);
  try {
    const [referralsCount, activeReferrals, sessionsCount, completedSessions] = await Promise.all([
      query(`SELECT COUNT(*) AS c FROM referrals${sql}`, params).then(r => r[0].c),
      query(`SELECT COUNT(*) AS c FROM referrals WHERE status = 'active'${sql}`, params).then(r => r[0].c),
      query(`SELECT COUNT(*) AS c FROM test_sessions${sql}`, params).then(r => r[0].c),
      query(`SELECT COUNT(*) AS c FROM test_sessions WHERE status = 'completed'${sql}`, params).then(r => r[0].c)
    ]);
    const recentReferrals = await query(
      `SELECT r.*, COUNT(ts.id) AS session_count FROM referrals r LEFT JOIN test_sessions ts ON ts.referral_id = r.id ${sql} GROUP BY r.id ORDER BY r.created_at DESC LIMIT 8`,
      params
    );
    const recentSessions = await query(
      `SELECT ts.*, r.full_name AS referral_name FROM test_sessions ts JOIN referrals r ON ts.referral_id = r.id ${sql} ORDER BY ts.started_at DESC LIMIT 8`,
      params
    );
    const center = await query('SELECT * FROM centers WHERE id = ? LIMIT 1', [req.user.centerId]).then(r => r[0]);
    res.render('center/dashboard', {
      stats: { referralsCount, activeReferrals, sessionsCount, completedSessions },
      recentReferrals, recentSessions, center, user: req.user
    });
  } catch (e) {
    console.error('[center] dashboard', e);
    res.render('error', { message: 'خطا در لود داشبورد مرکز', user: req.user });
  }
});

// -------------------------------------------------------------------------
// Referrals
// -------------------------------------------------------------------------
router.get('/referrals', async (req, res) => {
  const { sql, params } = centerClause(req);
  const referrals = await query(
    `SELECT r.*, COUNT(ts.id) AS session_count,
            MAX(ts.started_at) AS last_session
     FROM referrals r LEFT JOIN test_sessions ts ON ts.referral_id = r.id ${sql}
     GROUP BY r.id ORDER BY r.created_at DESC`,
    params
  );
  const tests = await query('SELECT * FROM tests WHERE is_active = 1 ORDER BY code');
  res.render('center/referrals', { referrals, tests, user: req.user });
});

router.post('/referrals', async (req, res) => {
  const { national_id, full_name, phone, birth_date, gender, test_id } = req.body || {};
  if (!full_name || !test_id) {
    return res.redirect('/center/referrals?error=referral_required');
  }
  try {
    const qrToken = makeQrToken({ referralId: 0, testId: test_id, centerId: req.user.centerId });
    const [result] = await query(
      `INSERT INTO referrals (center_id, national_id, full_name, phone, birth_date, gender, qr_token, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, NOW())`,
      [req.user.centerId, national_id || null, full_name, phone || null, birth_date || null, gender || null, qrToken, req.user.sub]
    );
    // now that we have the real id, re-sign the token with r = real id
    const finalToken = makeQrToken({ referralId: result.insertId, testId: test_id, centerId: req.user.centerId });
    await query('UPDATE referrals SET qr_token = ? WHERE id = ?', [finalToken, result.insertId]);
    await query(
      'INSERT INTO audit_logs (user_id, center_id, action, target_type, target_id, detail, ip_address) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [req.user.sub, req.user.centerId, 'create_referral', 'referral', result.insertId, `name=${full_name}, test=${test_id}`, req.ip]
    );
    res.redirect(`/center/referrals/${result.insertId}?qr=1&success=1`);
  } catch (e) {
    res.redirect('/center/referrals?error=' + encodeURIComponent(e.message));
  }
});

router.get('/referrals/:id', async (req, res) => {
  const { sql, params } = centerClause(req);
  const referral = await query(
    `SELECT * FROM referrals WHERE id = ? ${sql} LIMIT 1`,
    [req.params.id, ...params]
  ).then(r => r[0]);
  if (!referral) return res.redirect('/center/referrals?error=not_found');
  const sessions = await query(
    `SELECT ts.*, t.name AS test_name FROM test_sessions ts JOIN tests t ON ts.test_id = t.id
     WHERE ts.referral_id = ? ${sql} ORDER BY ts.started_at DESC`,
    [req.params.id, ...params]
  );
  const showQr = req.query.qr === '1';
  res.render('center/referral-detail', { referral, sessions, showQr, user: req.user });
});

router.post('/referrals/:id/delete', async (req, res) => {
  const { sql, params } = centerClause(req);
  await query(`DELETE FROM referrals WHERE id = ? ${sql}`, [req.params.id, ...params]);
  res.redirect('/center/referrals?success=1');
});

// -------------------------------------------------------------------------
// Sessions overview (center)
// -------------------------------------------------------------------------
router.get('/sessions', async (req, res) => {
  const { sql, params } = centerClause(req);
  const sessions = await query(
    `SELECT ts.*, r.full_name AS referral_name, t.name AS test_name,
            tr.completed_at AS result_completed_at
     FROM test_sessions ts
     JOIN referrals r ON ts.referral_id = r.id
     JOIN tests t ON ts.test_id = t.id
     LEFT JOIN test_results tr ON tr.session_id = ts.id
     ${sql} ORDER BY ts.started_at DESC`,
    params
  );
  res.render('center/sessions', { sessions, user: req.user });
});

module.exports = router;
