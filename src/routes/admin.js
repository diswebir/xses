/**
 * XSES - Super Admin routes
 * Manage centers (tenants), packages, users, tests/items and view system-wide audit.
 */

const express = require('express');
const { query } = require('../../config/db');

const router = express.Router();

// Helper: audit log
async function audit(req, action, targetType, targetId, detail) {
  try {
    await query(
      'INSERT INTO audit_logs (user_id, center_id, action, target_type, target_id, detail, ip_address) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [req.user.sub, null, action, targetType, targetId, detail || '', req.ip]
    );
  } catch (e) {
    console.error('[audit]', e.message);
  }
}

// -------------------------------------------------------------------------
// Dashboard
// -------------------------------------------------------------------------
router.get('/dashboard', async (req, res) => {
  try {
    const [centersCount, usersCount, referralsCount, sessionsCount, completedCount, packagesCount] = await Promise.all([
      query('SELECT COUNT(*) AS c FROM centers').then(r => r[0].c),
      query('SELECT COUNT(*) AS c FROM users').then(r => r[0].c),
      query('SELECT COUNT(*) AS c FROM referrals').then(r => r[0].c),
      query('SELECT COUNT(*) AS c FROM test_sessions').then(r => r[0].c),
      query("SELECT COUNT(*) AS c FROM test_sessions WHERE status = 'completed'").then(r => r[0].c),
      query('SELECT COUNT(*) AS c FROM packages').then(r => r[0].c)
    ]);
    const recentCenters = await query('SELECT * FROM centers ORDER BY created_at DESC LIMIT 5');
    const recentSessions = await query(
      `SELECT ts.*, c.name AS center_name FROM test_sessions ts JOIN centers c ON ts.center_id = c.id ORDER BY ts.started_at DESC LIMIT 8`
    );
    res.render('admin/dashboard', {
      stats: { centersCount, usersCount, referralsCount, sessionsCount, completedCount, packagesCount },
      recentCenters, recentSessions, user: req.user
    });
  } catch (e) {
    console.error('[admin] dashboard', e);
    res.render('error', { message: 'خطا در لود داشبورد', user: req.user });
  }
});

// -------------------------------------------------------------------------
// Centers
// -------------------------------------------------------------------------
router.get('/centers', async (req, res) => {
  const centers = await query(
    `SELECT c.*, p.name AS package_name, COUNT(u.id) AS user_count
     FROM centers c LEFT JOIN packages p ON c.package_id = p.id LEFT JOIN users u ON u.center_id = c.id
     GROUP BY c.id ORDER BY c.created_at DESC`
  );
  const packages = await query('SELECT * FROM packages WHERE is_active = 1 ORDER BY name');
  res.render('admin/centers', { centers, packages, user: req.user });
});

router.post('/centers', async (req, res) => {
  const { name, code, contact_name, email, phone, address, package_id, subscription_end } = req.body || {};
  if (!name || !code) {
    return res.redirect('/admin/centers?error=center_required');
  }
  try {
    const [result] = await query(
      `INSERT INTO centers (name, code, contact_name, email, phone, address, package_id, subscription_end, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', NOW())`,
      [name, code, contact_name || null, email || null, phone || null, address || null, package_id || null, subscription_end || null]
    );
    await audit(req, 'create_center', 'center', result.insertId, `name=${name}, code=${code}`);
    res.redirect('/admin/centers?success=1');
  } catch (e) {
    res.redirect('/admin/centers?error=' + encodeURIComponent(e.message));
  }
});

router.post('/centers/:id', async (req, res) => {
  const { name, contact_name, email, phone, address, package_id, subscription_end, status } = req.body || {};
  try {
    await query(
      `UPDATE centers SET name=?, contact_name=?, email=?, phone=?, address=?, package_id=?, subscription_end=?, status=? WHERE id=?`,
      [name, contact_name || null, email || null, phone || null, address || null, package_id || null, subscription_end || null, status || 'active', req.params.id]
    );
    await audit(req, 'update_center', 'center', req.params.id, `name=${name}`);
    res.redirect('/admin/centers?success=1');
  } catch (e) {
    res.redirect('/admin/centers?error=' + encodeURIComponent(e.message));
  }
});

router.post('/centers/:id/delete', async (req, res) => {
  await query('DELETE FROM centers WHERE id = ?', [req.params.id]);
  await audit(req, 'delete_center', 'center', req.params.id, '');
  res.redirect('/admin/centers?success=1');
});

// -------------------------------------------------------------------------
// Packages
// -------------------------------------------------------------------------
router.get('/packages', async (req, res) => {
  const packages = await query('SELECT * FROM packages ORDER BY created_at DESC');
  res.render('admin/packages', { packages, user: req.user });
});

router.post('/packages', async (req, res) => {
  const { name, description, price, referral_quota, duration_months, test_access } = req.body || {};
  try {
    await query(
      `INSERT INTO packages (name, description, price, referral_quota, test_access, duration_months, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, 12, 1, NOW())`,
      [name, description || null, price || 0, referral_quota || 0, test_access || '["neo"]']
    );
    await audit(req, 'create_package', 'package', null, name);
    res.redirect('/admin/packages?success=1');
  } catch (e) {
    res.redirect('/admin/packages?error=' + encodeURIComponent(e.message));
  }
});

// -------------------------------------------------------------------------
// Users
// -------------------------------------------------------------------------
router.get('/users', async (req, res) => {
  const users = await query(
    `SELECT u.*, c.name AS center_name FROM users u LEFT JOIN centers c ON u.center_id = c.id ORDER BY u.created_at DESC`
  );
  const centers = await query("SELECT id, name FROM centers WHERE status = 'active' ORDER BY name");
  res.render('admin/users', { users, centers, user: req.user });
});

router.post('/users', async (req, res) => {
  const { username, email, password, role, center_id } = req.body || {};
  if (!username || !password || !role) {
    return res.redirect('/admin/users?error=user_required');
  }
  const bcrypt = require('bcryptjs');
  const hash = await bcrypt.hash(password, 10);
  try {
    const [result] = await query(
      `INSERT INTO users (center_id, username, email, password_hash, role, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, 1, NOW())`,
      [role === 'super_admin' ? null : (center_id || null), username, email || null, hash, role]
    );
    await audit(req, 'create_user', 'user', result.insertId, `username=${username}, role=${role}`);
    res.redirect('/admin/users?success=1');
  } catch (e) {
    res.redirect('/admin/users?error=' + encodeURIComponent(e.message));
  }
});

router.post('/users/:id/password', async (req, res) => {
  const { password } = req.body || {};
  if (!password) return res.redirect('/admin/users?error=password_required');
  const bcrypt = require('bcryptjs');
  const hash = await bcrypt.hash(password, 10);
  await query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.params.id]);
  await audit(req, 'reset_password', 'user', req.params.id, '');
  res.redirect('/admin/users?success=1');
});

router.post('/users/:id/toggle', async (req, res) => {
  const { is_active } = req.body || {};
  await query('UPDATE users SET is_active = ? WHERE id = ?', [is_active === '1' ? 1 : 0, req.params.id]);
  res.redirect('/admin/users?success=1');
});

// -------------------------------------------------------------------------
// Tests & Items (item bank management)
// -------------------------------------------------------------------------
router.get('/tests', async (req, res) => {
  const tests = await query('SELECT * FROM tests ORDER BY code');
  res.render('admin/tests', { tests, user: req.user });
});

router.get('/items', async (req, res) => {
  const testId = req.query.test_id || 1;
  const test = await query('SELECT * FROM tests WHERE id = ? LIMIT 1', [testId]).then(r => r[0]);
  const items = await query(
    `SELECT * FROM items WHERE test_id = ? ORDER BY domain, facet, sort_order`,
    [testId]
  );
  const tests = await query('SELECT * FROM tests ORDER BY code');
  // group by domain/facet
  const grouped = {};
  for (const it of items) {
    if (!grouped[it.domain]) grouped[it.domain] = {};
    if (!grouped[it.domain][it.facet]) grouped[it.domain][it.facet] = [];
    grouped[it.domain][it.facet].push(it);
  }
  res.render('admin/items', { test, items, grouped, tests, selectedTestId: Number(testId), user: req.user });
});

router.post('/items', async (req, res) => {
  const { test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, consistency_pair, sort_order } = req.body || {};
  try {
    await query(
      `INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, consistency_pair, sort_order, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NOW())`,
      [test_id, domain, facet, facet_title, item_code, content, direction || 'normal', validity_scale || 'none', consistency_pair || null, sort_order || 0]
    );
    await audit(req, 'create_item', 'item', null, `code=${item_code}, facet=${facet}`);
    res.redirect('/items?test_id=' + test_id + '&success=1');
  } catch (e) {
    res.redirect('/items?test_id=' + test_id + '&error=' + encodeURIComponent(e.message));
  }
});

router.post('/items/:id/delete', async (req, res) => {
  const item = await query('SELECT test_id FROM items WHERE id = ? LIMIT 1', [req.params.id]).then(r => r[0]);
  await query('DELETE FROM items WHERE id = ?', [req.params.id]);
  await audit(req, 'delete_item', 'item', req.params.id, '');
  res.redirect('/items?test_id=' + (item ? item.test_id : 1) + '&success=1');
});

// -------------------------------------------------------------------------
// Audit log
// -------------------------------------------------------------------------
router.get('/audit', async (req, res) => {
  const logs = await query(
    `SELECT al.*, u.username FROM audit_logs al LEFT JOIN users u ON al.user_id = u.id ORDER BY al.created_at DESC LIMIT 100`
  );
  res.render('admin/audit', { logs, user: req.user });
});

module.exports = router;
