'use strict';
/** server/routes/auth.js — ورود/خروج، من، تغییر رمز */
const express = require('express');
const db = require('../db');
const A = require('../lib/auth');
const G = require('../middleware/guard');
const V = require('../lib/validate');
const { rate } = require('../lib/ratelimit');

const r = express.Router();

r.post('/login', rate(12, 60000, (req) => 'login:' + req.ip), async (req, res, next) => {
  try {
    const u = V.str(req.body.username, { label: 'نام کاربری', required: true, max: 60, lower: true });
    const p = String(req.body.password || '');
    const lockKey = 'login:' + u;
    const lock = await A.checkLock(lockKey);
    if (lock.locked) { const e = new Error('به دلیل تلاش‌های ناموفق مکرر، حساب موقتاً قفل است. ' + String(lock.until).slice(11, 16)); e.http = 429; throw e; }
    const user = await db.users.findOne({ where: { username: u } });
    const ok = user && user.status === 'active' && await A.checkPass(p, user.pass_hash);
    if (!ok) { await A.noteFail(lockKey); await db.audit_log.insert({ actor_name: u, actor_role: 'guest', action: 'login.fail', entity: 'user', entity_id: u, ip_hash: G.ipHash(req), at: require('../lib/util').nowSql() }); const e = new Error('نام کاربری یا رمز نادرست است.'); e.http = 401; throw e; }
    await A.clearFail(lockKey);
    let center = null;
    if (user.center_id) center = await db.centers.findOne({ where: { id: user.center_id } });
    const token = A.signToken({ uid: user.id, role: user.role, center_id: user.center_id, name: user.display_name || user.username });
    A.setAuthCookie(res, token);
    const csrf = A.ensureCsrf(req, res);
    await db.users.update({ id: user.id }, { last_login: require('../lib/util').nowSql() });
    res.json({
      ok: true, csrf, user: {
        id: user.id, username: user.username, role: user.role, name: user.display_name || user.username,
        center: center ? { id: center.id, name: center.name, code: center.code } : null, must_change: !!user.must_change,
      },
    });
  } catch (e) { next(e); }
});

r.post('/logout', async (req, res) => { A.clearAuthCookie(res); res.clearCookie('razi_csrf'); res.json({ ok: true }); });

r.get('/me', (req, res, next) => {
  const c = require('../config').get();
  const t = req.cookies && req.cookies[c.sessionCookieName];
  const p = t ? A.verifyToken(t) : null;
  if (!p) return res.json({ ok: false, auth: false });
  res.json({ ok: true, auth: true, csrf: A.ensureCsrf(req, res), user: { id: p.uid, role: p.role, name: p.name, center_id: p.center_id } });
});

r.post('/change-password', G.requireAuth, async (req, res, next) => {
  try {
    const np = String(req.body.new_password || '');
    const issues = A.passwordIssues(np);
    if (issues.length) { const e = new Error('رمز جدید ضعیف است: ' + issues.join('، ')); e.http = 422; throw e; }
    const me = await db.users.findOne({ where: { id: req.auth.uid } });
    if (!me || !await A.checkPass(String(req.body.current_password || ''), me.pass_hash)) { const e = new Error('رمز فعلی نادرست است.'); e.http = 401; throw e; }
    await db.users.update({ id: me.id }, { pass_hash: await A.hashPass(np), must_change: 0 });
    await G.audit(req, 'user.password_change', 'user', me.id);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = r;
