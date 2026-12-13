/**
 * XSES - Receptionist routes
 * Create referrals (patients), generate QR codes for scanning, view own center sessions.
 */

const express = require('express');
const jwt = require('jsonwebtoken');
const { query } = require('../../config/db');

const router = express.Router();

function makeQrToken({ referralId, testId, centerId }) {
  const payload = { r: referralId, t: testId, c: centerId, iat: Math.floor(Date.now() / 1000) };
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '30d' });
}

// -------------------------------------------------------------------------
// Receptionist dashboard (own center)
// -------------------------------------------------------------------------
router.get('/dashboard', async (req, res) => {
  const { sql, params } = req.tenantClause();
  try {
    const [referralsCount, sessionsCount, completedSessions] = await Promise.all([
      query(`SELECT COUNT(*) AS c FROM referrals${sql}`, params).then(r => r[0].c),
      query(`SELECT COUNT(*) AS c FROM test_sessions${sql}`, params).then(r => r[0].c),
      query(`SELECT COUNT(*) AS c FROM test_sessions WHERE status = 'completed'${sql}`, params).then(r => r[0].c)
    ]);
    const recentReferrals = await query(
      `SELECT r.*, COUNT(ts.id) AS session_count FROM referrals r LEFT JOIN test_sessions ts ON ts.referral_id = r.id ${sql} GROUP BY r.id ORDER BY r.created_at DESC LIMIT 10`,
      params
    );
    const center = await query('SELECT * FROM centers WHERE id = ? LIMIT 1', [req.user.centerId]).then(r => r[0]);
    res.render('receptionist/dashboard', {
      stats: { referralsCount, sessionsCount, completedSessions },
      recentReferrals, center, user: req.user
    });
  } catch (e) {
    console.error('[receptionist] dashboard', e);
    res.render('error', { message: 'خطا در لود داشبورد', user: req.user });
  }
});

// -------------------------------------------------------------------------
// Referrals
// -------------------------------------------------------------------------
router.get('/referrals', async (req, res) => {
  const { sql, params } = req.tenantClause();
  const referrals = await query(
    `SELECT r.*, COUNT(ts.id) AS session_count FROM referrals r LEFT JOIN test_sessions ts ON ts.referral_id = r.id ${sql} GROUP BY r.id ORDER BY r.created_at DESC`,
    params
  );
  const tests = await query('SELECT * FROM tests WHERE is_active = 1 ORDER BY code');
  res.render('receptionist/referrals', { referrals, tests, user: req.user });
});

router.post('/referrals', async (req, res) => {
  const { national_id, full_name, phone, birth_date, gender, test_id } = req.body || {};
  if (!full_name || !test_id) {
    return res.redirect('/receptionist/referrals?error=referral_required');
  }
  try {
    const [result] = await query(
      `INSERT INTO referrals (center_id, national_id, full_name, phone, birth_date, gender, qr_token, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, NOW())`,
      [req.user.centerId, national_id || null, full_name, phone || null, birth_date || null, gender || null, 'temp', req.user.sub]
    );
    const finalToken = makeQrToken({ referralId: result.insertId, testId: test_id, centerId: req.user.centerId });
    await query('UPDATE referrals SET qr_token = ? WHERE id = ?', [finalToken, result.insertId]);
    res.redirect(`/receptionist/referrals/${result.insertId}?qr=1&success=1`);
  } catch (e) {
    res.redirect('/receptionist/referrals?error=' + encodeURIComponent(e.message));
  }
});

router.get('/referrals/:id', async (req, res) => {
  const { sql, params } = req.tenantClause();
  const referral = await query(
    `SELECT * FROM referrals WHERE id = ? ${sql} LIMIT 1`,
    [req.params.id, ...params]
  ).then(r => r[0]);
  if (!referral) return res.redirect('/receptionist/referrals?error=not_found');
  const sessions = await query(
    `SELECT ts.*, t.name AS test_name FROM test_sessions ts JOIN tests t ON ts.test_id = t.id
     WHERE ts.referral_id = ? ${sql} ORDER BY ts.started_at DESC`,
    [req.params.id, ...params]
  );
  res.render('receptionist/referral-detail', { referral, sessions, showQr: req.query.qr === '1', user: req.user });
});

module.exports = router;
