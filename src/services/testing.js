'use strict';
const db = require('../db');
const E = require('../assessment/engine');
const { buildReport } = require('../assessment/report');
const { encrypt } = require('../crypto');
const { config } = require('../config');
const { appErr } = require('./clinic');

const MAX_RT_MS = 10 * 60e3;
const ALLOWED_EVENTS = ['visibility_hidden', 'visibility_visible', 'window_blur', 'copy', 'paste', 'cut', 'contextmenu'];
const MAX_EVENTS = 300;

/** Loads an assignment by its QR token hash; returns null when missing or cancelled. */
async function findByTokenHash(hash) {
  const a = await db.one('SELECT * FROM assignments WHERE token_hash = ?', [hash]);
  if (!a) return null;
  if (a.status === 'pending' && new Date(a.expires_at) < new Date()) {
    await db.query("UPDATE assignments SET status='expired' WHERE id = ? AND status='pending'", [a.id]);
    a.status = 'expired';
  }
  return a;
}

function isBoundTo(a, cookieHash) {
  return a.bound_hash && cookieHash && a.bound_hash === cookieHash;
}

async function register({ assignmentId, cookieHash, data }) {
  return db.tx(async (t) => {
    const a = await t.one('SELECT * FROM assignments WHERE id = ? FOR UPDATE', [assignmentId]);
    if (!a || a.status !== 'pending' || new Date(a.expires_at) < new Date()) throw appErr('این لینک دیگر معتبر نیست.', 410);
    const p = await t.query(`INSERT INTO patients (center_id, first_name, last_name, birth_year, gender, education, phone_enc, consent_at, consent_version)
      VALUES (?,?,?,?,?,?,?,NOW(),?)`, [a.center_id, data.first_name, data.last_name, data.birth_year, data.gender,
      data.education || null, encrypt(data.phone, config().encKey), data.consent_version]);
    await t.query(`UPDATE assignments SET patient_id=?, bound_hash=?, status='in_progress', started_at=NOW() WHERE id=?`,
      [p.insertId, cookieHash, a.id]);
    return p.insertId;
  });
}

/** Returns the item to show now (creating/refreshing the served item) or null if the test is finished. */
async function currentItem(a) {
  const cur = await db.one(`SELECT c.item_id FROM current_items c WHERE c.assignment_id = ?`, [a.id]);
  const answers = await loadAnswers(a.id);
  if (cur) return { item: E.loadContent().bank.items.find((i) => i.id === cur.item_id), answered: answers.length };
  const next = E.nextItem(answers);
  if (!next) return null;
  await db.query(`INSERT INTO current_items (assignment_id, center_id, item_id, served_at) VALUES (?,?,?,NOW(3))
    ON DUPLICATE KEY UPDATE item_id = VALUES(item_id), served_at = VALUES(served_at)`, [a.id, a.center_id, next.id]);
  return { item: next, answered: answers.length };
}

async function loadAnswers(assignmentId) {
  return db.query('SELECT item_id, response, rt_ms FROM answers WHERE assignment_id = ? ORDER BY seq', [assignmentId]);
}

/** Records one answer. Only the item currently served can be answered (no skipping or replay). */
async function submit({ assignmentId, cookieHash, itemId, response }) {
  const r = Number(response);
  if (!Number.isInteger(r) || r < 1 || r > 5) throw appErr('پاسخ نامعتبر است.');
  return db.tx(async (t) => {
    const a = await t.one('SELECT * FROM assignments WHERE id = ? FOR UPDATE', [assignmentId]);
    if (!a || a.status !== 'in_progress' || !isBoundTo(a, cookieHash)) throw appErr('دسترسی به این آزمون مجاز نیست.', 403);
    const cur = await t.one('SELECT * FROM current_items WHERE assignment_id = ? FOR UPDATE', [assignmentId]);
    if (!cur || cur.item_id !== Number(itemId)) throw appErr('این سؤال دیگر فعال نیست. صفحه را دوباره بارگذاری کنید.', 409);
    const rt = Math.min(MAX_RT_MS, Math.max(0, Date.now() - new Date(cur.served_at).getTime()));
    const seqRow = await t.one('SELECT COUNT(*) AS n FROM answers WHERE assignment_id = ?', [assignmentId]);
    const seq = Number(seqRow.n) + 1;
    await t.query('INSERT INTO answers (center_id, assignment_id, seq, item_id, response, rt_ms) VALUES (?,?,?,?,?,?)',
      [a.center_id, assignmentId, seq, cur.item_id, r, Math.round(rt)]);
    await t.query('DELETE FROM current_items WHERE assignment_id = ?', [assignmentId]);

    const answers = await t.query('SELECT item_id, response, rt_ms FROM answers WHERE assignment_id = ? ORDER BY seq', [assignmentId]);
    const next = E.nextItem(answers);
    if (next) {
      await t.query(`INSERT INTO current_items (assignment_id, center_id, item_id, served_at) VALUES (?,?,?,NOW(3))`,
        [assignmentId, a.center_id, next.id]);
      return { done: false };
    }
    // Test complete: build and store the report, then close the assignment.
    const events = await t.query('SELECT type FROM assessment_events WHERE assignment_id = ?', [assignmentId]);
    const patient = await t.one('SELECT first_name, last_name, birth_year, gender FROM patients WHERE id = ?', [a.patient_id]);
    const age = patient && patient.birth_year ? new Date().getFullYear() - patient.birth_year : null;
    const report = buildReport({
      answers, events,
      patient: patient ? { name: `${patient.first_name} ${patient.last_name}`, age, gender: patient.gender } : null,
    });
    await t.query('INSERT INTO reports (center_id, assignment_id, data_json) VALUES (?,?,?)',
      [a.center_id, assignmentId, JSON.stringify(report)]);
    await t.query("UPDATE assignments SET status='completed', completed_at=NOW() WHERE id = ?", [assignmentId]);
    return { done: true };
  });
}

async function recordEvent({ assignment: a, cookieHash, type }) {
  if (!ALLOWED_EVENTS.includes(type)) return false;
  if (a.status !== 'in_progress' || !isBoundTo(a, cookieHash)) return false;
  const n = await db.one('SELECT COUNT(*) AS n FROM assessment_events WHERE assignment_id = ?', [a.id]);
  if (Number(n.n) >= MAX_EVENTS) return false;
  await db.query('INSERT INTO assessment_events (center_id, assignment_id, type) VALUES (?,?,?)', [a.center_id, a.id, type]);
  return true;
}

module.exports = { findByTokenHash, isBoundTo, register, currentItem, submit, recordEvent, loadAnswers };
