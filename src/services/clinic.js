'use strict';
const db = require('../db');
const { randomToken, sha256, encrypt, decrypt } = require('../crypto');
const billing = require('./billing');
const { audit } = require('../security');
const { config } = require('../config');

const TOKEN_HOURS = 72;

function appErr(msg, status = 400) {
  const e = new Error(msg);
  e.status = status;
  e.expose = true;
  return e;
}

/** Creates a test assignment for a center (consumes one patient from the quota). */
async function createAssignment({ user, testKey, ip }) {
  const sub = await billing.activeSubscription(user.center_id);
  if (!sub) throw appErr('این مرکز بسته‌ی فعال ندارد. با پشتیبانی تماس بگیرید.');
  if (!sub.tests.includes(testKey)) throw appErr('این آزمون در بسته‌ی مرکز شما نیست.');
  if (sub.remaining <= 0) throw appErr('سقف تعداد مراجعین بسته‌ی شما تمام شده است.');

  const token = randomToken(32);
  const expires = new Date(Date.now() + TOKEN_HOURS * 3600e3);
  const id = await db.tx(async (t) => {
    const up = await t.query(`UPDATE subscriptions SET patients_used = patients_used + 1
      WHERE id = ? AND patients_used < patients_quota`, [sub.id]);
    if (!up.affectedRows) throw appErr('سقف تعداد مراجعین بسته‌ی شما تمام شده است.');
    const r = await t.query(`INSERT INTO assignments (center_id, subscription_id, test_key, token_hash, token_enc, created_by, expires_at)
      VALUES (?,?,?,?,?,?,?)`, [user.center_id, sub.id, testKey, sha256(token), encrypt(token, config().encKey), user.id, expires]);
    return r.insertId;
  });
  await audit(user.center_id, user.id, 'assignment.create', `assignment:${id}`, ip);
  return { id, token };
}

function assignmentToken(row) {
  return row.token_enc ? decrypt(row.token_enc, config().encKey) : null;
}

async function listAssignments(centerId, limit = 200) {
  return db.query(`SELECT a.id, a.test_key, a.status, a.created_at, a.expires_at, a.completed_at,
      p.first_name, p.last_name, (r.id IS NOT NULL) AS has_report, (r.locked_at IS NOT NULL) AS locked
    FROM assignments a LEFT JOIN patients p ON p.id = a.patient_id AND p.center_id = a.center_id
    LEFT JOIN reports r ON r.assignment_id = a.id
    WHERE a.center_id = ? ORDER BY a.id DESC LIMIT ?`, [centerId, Number(limit)]);
}

async function getAssignment(centerId, id) {
  return db.one(`SELECT a.*, p.first_name, p.last_name, p.birth_year, p.gender, p.education, p.phone_enc
    FROM assignments a LEFT JOIN patients p ON p.id = a.patient_id AND p.center_id = a.center_id
    WHERE a.id = ? AND a.center_id = ?`, [id, centerId]);
}

async function getReport(centerId, assignmentId) {
  const r = await db.one('SELECT * FROM reports WHERE assignment_id = ? AND center_id = ?', [assignmentId, centerId]);
  if (!r) return null;
  return { ...r, data: JSON.parse(r.data_json) };
}

async function lockReport({ user, assignmentId, ip }) {
  const r = await db.query(`UPDATE reports SET locked_by = ?, locked_at = NOW()
    WHERE assignment_id = ? AND center_id = ? AND locked_at IS NULL`, [user.id, assignmentId, user.center_id]);
  if (r.affectedRows) await audit(user.center_id, user.id, 'report.lock', `assignment:${assignmentId}`, ip);
  return r.affectedRows > 0;
}

async function listPatients(centerId, limit = 300) {
  return db.query(`SELECT p.id, p.first_name, p.last_name, p.birth_year, p.gender, p.created_at,
      (SELECT a.id FROM assignments a WHERE a.patient_id = p.id ORDER BY a.id DESC LIMIT 1) AS last_assignment_id,
      (SELECT a.completed_at FROM assignments a WHERE a.patient_id = p.id ORDER BY a.id DESC LIMIT 1) AS last_completed_at
    FROM patients p WHERE p.center_id = ? ORDER BY p.id DESC LIMIT ?`, [centerId, Number(limit)]);
}

async function createCenterWithOwner({ name, phone, address, ownerName, ownerEmail, ownerPasswordHash }) {
  return db.tx(async (t) => {
    const c = await t.query('INSERT INTO centers (name, phone, address) VALUES (?,?,?)', [name, phone || null, address || null]);
    await t.query(`INSERT INTO users (center_id, role, email, password_hash, full_name) VALUES (?, 'center_owner', ?, ?, ?)`,
      [c.insertId, ownerEmail, ownerPasswordHash, ownerName]);
    return c.insertId;
  });
}

async function createUser({ centerId, role, email, passwordHash, fullName }) {
  if (!['center_owner', 'secretary', 'clinician'].includes(role)) throw appErr('نقش نامعتبر است.');
  const r = await db.query(`INSERT INTO users (center_id, role, email, password_hash, full_name) VALUES (?,?,?,?,?)`,
    [centerId, role, email, passwordHash, fullName]);
  return r.insertId;
}

async function listUsers(centerId) {
  return db.query('SELECT id, role, email, full_name, active, last_login_at FROM users WHERE center_id = ? ORDER BY id', [centerId]);
}

module.exports = {
  appErr, createAssignment, assignmentToken, listAssignments, getAssignment, getReport, lockReport,
  listPatients, createCenterWithOwner, createUser, listUsers, TOKEN_HOURS,
};
