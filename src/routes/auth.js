/**
 * XSES - Authentication routes
 * JWT access (15m) + refresh (7d) in httpOnly cookies.
 */

const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { query } = require('../../config/db');

const router = express.Router();

router.get('/login', (req, res) => {
  res.render('login', { error: null, user: null });
});

router.post('/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.render('login', { error: 'نام کاربری و رمز عبور را وارد کنید', user: null });
  }
  try {
    const rows = await query(
      'SELECT id, username, email, password_hash, role, center_id, is_active FROM users WHERE username = ? LIMIT 1',
      [username]
    );
    if (rows.length === 0) {
      return res.render('login', { error: 'نام کاربری یا رمز اشتباه است', user: null });
    }
    const user = rows[0];
    if (!user.is_active) {
      return res.render('login', { error: 'حساب کاربری غیرفعال است', user: null });
    }
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.render('login', { error: 'نام کاربری یا رمز اشتباه است', user: null });
    }

    const access = jwt.sign(
      { sub: user.id, role: user.role, centerId: user.center_id || null, username: user.username },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_ACCESS_TTL || '15m' }
    );
    const refresh = jwt.sign(
      { sub: user.id, role: user.role },
      process.env.JWT_REFRESH_SECRET,
      { expiresIn: process.env.JWT_REFRESH_TTL || '7d' }
    );

    const isSecure = process.env.NODE_ENV === 'production';
    res.cookie('access_token', access, { httpOnly: true, secure: isSecure, sameSite: 'lax', maxAge: 15 * 60 * 1000, path: '/' });
    res.cookie('refresh_token', refresh, { httpOnly: true, secure: isSecure, sameSite: 'lax', maxAge: 7 * 24 * 60 * 60 * 1000, path: '/' });

    await query('UPDATE users SET last_login = NOW() WHERE id = ?', [user.id]);

    const next = req.query.next || (user.role === 'super_admin' ? '/admin/dashboard' : '/center/dashboard');
    return res.redirect(next);
  } catch (e) {
    console.error('[auth] login error:', e);
    return res.render('login', { error: 'خطای سیستمی', user: null });
  }
});

router.post('/logout', (req, res) => {
  res.clearCookie('access_token', { path: '/' });
  res.clearCookie('refresh_token', { path: '/' });
  return res.redirect('/login');
});

router.get('/me', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'auth_required' });
  try {
    const rows = await query(
      'SELECT id, username, email, role, center_id, is_active, created_at FROM users WHERE id = ? LIMIT 1',
      [req.user.sub]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'not_found' });
    res.json({ user: rows[0] });
  } catch (e) {
    res.status(500).json({ error: 'internal_error' });
  }
});

module.exports = router;
