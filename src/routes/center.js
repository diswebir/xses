'use strict';
const express = require('express');
const QRCode = require('qrcode');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { requireUser, requireRole } = require('../middleware/auth');
const { wrap } = require('../utils/async');
const { audit } = require('../services/audit');
const { activeSubscription, clientsUsedInSubscription } = require('../services/subscriptions');
const assessments = require('../services/assessments');
const { CATALOG } = require('../tests/catalog');
const { parseJsonCol } = require('../utils/json');
const { config } = require('../config');
const { BizError } = require('../errors');

const CLINICAL = ['center_owner', 'psychologist'];
const FRONT = ['center_owner', 'psychologist', 'staff'];

function publicBase(req) {
  const c = config();
  if (c.appUrl) return c.appUrl.replace(/\/$/, '');
  return `${req.protocol}://${req.get('host')}`;
}

function handleBiz(res, e) {
  res.setFlash('error', e.message);
}

function centerRouter() {
  const r = express.Router();
  r.use(express.urlencoded({ extended: false, limit: '100kb' }));
  r.use(requireUser);
  r.use((req, res, next) => {
    if (req.user.role === 'super_admin') return res.redirect('/admin');
    next();
  });

  r.get('/', wrap(async (req, res) => {
    const cid = req.user.center_id;
    const center = await db.one('SELECT * FROM centers WHERE id = ?', [cid]);
    const sub = await activeSubscription(cid);
    const used = sub ? await clientsUsedInSubscription(cid, sub.starts_at) : 0;
    const counts = await db.one(`SELECT
      (SELECT COUNT(*) FROM clients WHERE center_id = ?) AS clients,
      (SELECT COUNT(*) FROM assignments WHERE center_id = ? AND status IN ('pending','registered','in_progress')) AS open_,
      (SELECT COUNT(*) FROM assignments WHERE center_id = ? AND status = 'completed') AS completed`, [cid, cid, cid]);
    const recent = await db.query(`SELECT a.id, a.status, a.created_at, a.test_code, c.first_name, c.last_name, tr.session_id AS result_session
        FROM assignments a JOIN clients c ON c.id = a.client_id
        LEFT JOIN test_sessions tr ON tr.assignment_id = a.id AND tr.status = 'completed'
        WHERE a.center_id = ? ORDER BY a.id DESC LIMIT 8`, [cid]);
    res.render('center/dashboard', { title: 'داشبورد مرکز', center, sub, used, counts, recent, CATALOG, CLINICAL });
  }));

  r.get('/clients', wrap(async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 100);
    const like = `%${q}%`;
    const clients = await db.query(
      `SELECT c.*, (SELECT COUNT(*) FROM assignments a WHERE a.client_id = c.id) AS tests
         FROM clients c WHERE c.center_id = ? AND (? = '' OR c.first_name LIKE ? OR c.last_name LIKE ? OR c.phone LIKE ?)
         ORDER BY c.id DESC LIMIT 300`,
      [req.user.center_id, q, like, like, like]
    );
    res.render('center/clients', { title: 'مراجعین', clients, q, canEdit: FRONT.includes(req.user.role) });
  }));

  r.post('/clients', requireRole(...FRONT), wrap(async (req, res) => {
    const b = req.body;
    const first = String(b.first_name || '').trim();
    const last = String(b.last_name || '').trim();
    if (!first || !last) {
      res.setFlash('error', 'نام و نام خانوادگی مراجع را وارد کنید.');
      return res.redirect('/center/clients');
    }
    const r2 = await db.query('INSERT INTO clients (center_id, first_name, last_name, phone) VALUES (?, ?, ?, ?)', [
      req.user.center_id, first.slice(0, 100), last.slice(0, 100), String(b.phone || '').trim().slice(0, 30) || null,
    ]);
    await audit({ centerId: req.user.center_id, userId: req.user.id, action: 'client.create', meta: { clientId: r2.insertId } });
    res.redirect('/center/clients/' + r2.insertId);
  }));

  r.get('/clients/:id', wrap(async (req, res) => {
    const client = await db.one('SELECT * FROM clients WHERE id = ? AND center_id = ?', [Number(req.params.id), req.user.center_id]);
    if (!client) return res.status(404).render('error', { title: 'پیدا نشد', message: 'مراجع پیدا نشد.' });
    const assignments = await db.query(
      `SELECT a.*, s.id AS session_id, s.status AS session_status FROM assignments a
         LEFT JOIN test_sessions s ON s.assignment_id = a.id AND s.status = 'completed'
        WHERE a.client_id = ? AND a.center_id = ? ORDER BY a.id DESC`,
      [client.id, req.user.center_id]
    );
    const sub = await activeSubscription(req.user.center_id);
    const tests = sub ? sub.tests : [];
    res.render('center/client_detail', { title: 'پرونده‌ی مراجع', client, assignments, tests, CATALOG, canEdit: FRONT.includes(req.user.role), canClinical: CLINICAL.includes(req.user.role) });
  }));

  r.post('/clients/:id/assignments', requireRole(...FRONT), wrap(async (req, res) => {
    const clientId = Number(req.params.id);
    const testCode = String(req.body.test_code || '');
    try {
      const { id, token } = await assessments.createAssignment({ centerId: req.user.center_id, clientId, testCode, userId: req.user.id });
      void token;
      res.redirect(`/center/assignments/${id}/qr`);
    } catch (e) {
      if (e instanceof BizError) {
        handleBiz(res, e);
        return res.redirect('/center/clients/' + clientId);
      }
      throw e;
    }
  }));

  r.get('/assignments', wrap(async (req, res) => {
    const rows = await db.query(
      `SELECT a.*, c.first_name, c.last_name, s.id AS session_id FROM assignments a
         JOIN clients c ON c.id = a.client_id
         LEFT JOIN test_sessions s ON s.assignment_id = a.id AND s.status = 'completed'
        WHERE a.center_id = ? ORDER BY a.id DESC LIMIT 300`,
      [req.user.center_id]
    );
    res.render('center/assignments', { title: 'آزمون‌ها', rows, CATALOG, canClinical: CLINICAL.includes(req.user.role), canRevoke: FRONT.includes(req.user.role) });
  }));

  r.get('/assignments/:id/qr', requireRole(...FRONT), wrap(async (req, res) => {
    const a = await db.one('SELECT a.*, c.first_name, c.last_name FROM assignments a JOIN clients c ON c.id = a.client_id WHERE a.id = ? AND a.center_id = ?', [Number(req.params.id), req.user.center_id]);
    if (!a) return res.status(404).render('error', { title: 'پیدا نشد', message: 'آزمون پیدا نشد.' });
    if (['completed', 'revoked', 'expired'].includes(a.status)) {
      return res.render('center/qr', { title: 'QR', a, qr: null, link: null, catalog: CATALOG });
    }
    const token = require('../security').decrypt(a.token_enc);
    const link = `${publicBase(req)}/t/${token}`;
    const qr = await QRCode.toDataURL(link, { errorCorrectionLevel: 'M', margin: 2, width: 360 });
    res.render('center/qr', { title: 'QR آزمون', a, qr, link, catalog: CATALOG });
  }));

  r.post('/assignments/:id/revoke', requireRole(...FRONT), wrap(async (req, res) => {
    const id = Number(req.params.id);
    const result = await db.query("UPDATE assignments SET status = 'revoked' WHERE id = ? AND center_id = ? AND status IN ('pending','registered')", [id, req.user.center_id]);
    if (result.affectedRows) {
      await audit({ centerId: req.user.center_id, userId: req.user.id, action: 'assignment.revoke', meta: { assignmentId: id } });
      res.setFlash('success', 'لینک آزمون لغو شد.');
    } else {
      res.setFlash('error', 'فقط آزمون‌های منتظر یا ثبت‌نام‌شده قابل لغو هستند.');
    }
    res.redirect('/center/assignments');
  }));

  r.get('/results/:sessionId', requireRole(...CLINICAL), wrap(async (req, res) => {
    const row = await db.one(
      `SELECT tr.result_json, s.completed_at, s.tab_switches, c.first_name, c.last_name, c.birth_date, c.gender, a.test_code
         FROM test_results tr
         JOIN test_sessions s ON s.id = tr.session_id
         JOIN assignments a ON a.id = s.assignment_id
         JOIN clients c ON c.id = a.client_id
        WHERE tr.session_id = ? AND tr.center_id = ?`,
      [Number(req.params.sessionId), req.user.center_id]
    );
    if (!row) return res.status(404).render('error', { title: 'پیدا نشد', message: 'گزارش پیدا نشد.' });
    const report = parseJsonCol(row.result_json, {});
    await audit({ centerId: req.user.center_id, userId: req.user.id, action: 'report.view', meta: { sessionId: req.params.sessionId } });
    res.render('center/report', { title: 'گزارش آزمون', row, report, CATALOG });
  }));

  r.get('/staff', requireRole('center_owner'), wrap(async (req, res) => {
    const users = await db.query('SELECT id, name, email, role, is_active, last_login_at FROM users WHERE center_id = ? ORDER BY id', [req.user.center_id]);
    res.render('center/staff', { title: 'کادر مرکز', users });
  }));

  r.post('/staff', requireRole('center_owner'), wrap(async (req, res) => {
    const b = req.body;
    const role = ['staff', 'psychologist'].includes(b.role) ? b.role : null;
    const email = String(b.email || '').trim().toLowerCase();
    const password = String(b.password || '');
    if (!role || !b.name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || password.length < 10) {
      res.setFlash('error', 'نقش، نام، ایمیل و رمز (حداقل ۱۰ کاراکتر) را درست وارد کنید.');
      return res.redirect('/center/staff');
    }
    if (await db.one('SELECT id FROM users WHERE email = ?', [email])) {
      res.setFlash('error', 'این ایمیل قبلاً ثبت شده است.');
      return res.redirect('/center/staff');
    }
    const hash = await bcrypt.hash(password, 12);
    await db.query('INSERT INTO users (center_id, role, name, email, password_hash, is_active) VALUES (?, ?, ?, ?, ?, 1)', [req.user.center_id, role, String(b.name).slice(0, 150), email, hash]);
    await audit({ centerId: req.user.center_id, userId: req.user.id, action: 'staff.create', meta: { role } });
    res.setFlash('success', 'کاربر جدید ثبت شد.');
    res.redirect('/center/staff');
  }));

  r.post('/staff/:id/toggle', requireRole('center_owner'), wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (id === req.user.id) {
      res.setFlash('error', 'نمی‌توانید خودتان را غیرفعال کنید.');
      return res.redirect('/center/staff');
    }
    await db.query("UPDATE users SET is_active = 1 - is_active WHERE id = ? AND center_id = ? AND role IN ('staff','psychologist')", [id, req.user.center_id]);
    await audit({ centerId: req.user.center_id, userId: req.user.id, action: 'staff.toggle', meta: { id } });
    res.redirect('/center/staff');
  }));

  return r;
}

module.exports = { centerRouter };
