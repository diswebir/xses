'use strict';
/**
 * Server-side sessions stored in MySQL.
 * Cookies carry only an opaque random id; the row can be revoked instantly
 * (important when a staff account is suspended or a centre is cancelled).
 */

const crypto = require('crypto');
const config = require('../core/config');
const db = require('../core/db');
const cr = require('../core/crypto');
const logger = require('../core/logger');
const { E } = require('../core/errors');

const COOKIE = () => config.security.cookiePrefix + '_sid';
const RESP_COOKIE = () => config.security.cookiePrefix + '_r';

function newToken() {
  return crypto.randomBytes(32).toString('base64url');
}
function hash(token) {
  return cr.sha256('sess|' + token);
}

async function create(user, meta) {
  const token = newToken();
  const m = meta || {};
  const hours = m.hours || config.security.sessionHours || 12;
  try {
    await db.run(
      `INSERT INTO sessions (token_hash, user_id, center_id, role, ip, ua, fingerprint, expires_at, last_seen_at, created_at)
       VALUES (?,?,?,?,?,?,?,?,NOW(),NOW())`,
      [hash(token), user.id, user.center_id || null, user.role || '', (m.ip || '').slice(0, 45), (m.ua || '').slice(0, 280), m.fingerprint || '', new Date(Date.now() + hours * 3600000).toISOString().slice(0, 19).replace('T', ' ')]
    );
  } catch (e) {
    logger.error('session create failed', { err: e.message });
    throw E.internal('ذخیره نشست ممکن نشد. آیا پایگاه داده آماده است؟');
  }
  return { token, hours };
}

/** Respondent sessions are separate: they authenticate a *client*, not a user. */
async function createRespondent(payload, meta) {
  const token = newToken();
  const hours = (meta && meta.hours) || config.security.respondentHours || 72;
  const enc = cr.encrypt(JSON.stringify(payload), config.security.appKey, 'respondent');
  const m = new Date(Date.now() + hours * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  await db.run(
    `INSERT INTO respondent_tokens (token_hash, center_id, client_id, assignment_id, payload_enc, ip, ua, expires_at, created_at)
     VALUES (?,?,?,?,?,?,?,?,NOW())`,
    [hash(token), payload.center_id, payload.client_id || null, payload.assignment_id || null, enc, (meta.ip || '').slice(0, 45), (meta.ua || '').slice(0, 280), m]
  );
  return { token, hours };
}

async function readRespondent(token) {
  if (!token) return null;
  const row = await db.one('SELECT * FROM respondent_tokens WHERE token_hash = ? AND expires_at > NOW() LIMIT 1', [hash(token)]);
  if (!row) return null;
  try { return Object.assign({ id: row.id }, JSON.parse(cr.decrypt(row.payload_enc, config.security.appKey, 'respondent'))); }
  catch (e) { return null; }
}

async function touchRespondent(id) {
  if (!id) return;
  try { await db.run('UPDATE respondent_tokens SET last_seen_at = NOW() WHERE id = ?', [id]); } catch (e) { /* non critical */ }
}

async function read(ctx) {
  const token = ctx.cookies[COOKIE()];
  if (!token) return null;
  const row = await db.one(
    `SELECT s.*, u.center_id AS u_center, u.role AS u_role, u.status AS u_status, u.name, u.username, u.email, u.mfa_secret, u.pw_version,
            c.slug AS center_slug, c.name AS center_name, c.status AS center_status
     FROM sessions s JOIN users u ON u.id = s.user_id
     LEFT JOIN centers c ON c.id = u.center_id
     WHERE s.token_hash = ? AND s.expires_at > NOW() AND s.revoked_at IS NULL LIMIT 1`,
    [hash(token)]
  );
  if (!row) return null;
  if (row.u_status !== 'active') { await destroy(token); throw E.forbidden('حساب کاربری غیرفعال شده است.'); }
  if (row.u_center && row.center_status && row.center_status === 'suspended') throw E.forbidden('این مرکز موقتاً غیرفعال شده است.');
  // slide the expiry on activity, capped by absolute lifetime
  try {
    await db.run('UPDATE sessions SET last_seen_at = NOW(), expires_at = LEAST(DATE_ADD(?, INTERVAL ? HOUR), expires_at) WHERE id = ?', [
      new Date().toISOString().slice(0, 19).replace('T', ' '), config.security.sessionHours, row.id
    ]);
  } catch (e) { /* ignore */ }
  return {
    id: row.id, user_id: row.user_id, token,
    user: {
      id: row.user_id, name: row.name, username: row.username, email: row.email,
      role: row.u_role, center_id: row.u_center, mfa: !!row.mfa_secret, pw_version: row.pw_version,
      center_name: row.center_name, center_slug: row.center_slug, center_status: row.center_status
    }
  };
}

async function destroy(token) {
  if (!token) return;
  try { await db.run('UPDATE sessions SET revoked_at = NOW() WHERE token_hash = ?', [hash(token)]); } catch (e) { /* ignore */ }
}

async function destroyUserSessions(userId) {
  try { await db.run('UPDATE sessions SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL', [userId]); } catch (e) { logger.warn('destroy sessions', { err: e.message }); }
}

async function gc() {
  const r1 = await db.run('DELETE FROM sessions WHERE expires_at < DATE_SUB(NOW(), INTERVAL 3 DAY) LIMIT 2000');
  const r2 = await db.run('DELETE FROM respondent_tokens WHERE expires_at < DATE_SUB(NOW(), INTERVAL 14 DAY) LIMIT 2000');
  return { sessions: r1.affectedRows, respondent: r2.affectedRows };
}

function setCookie(ctx, token, hours) {
  ctx.res.cookie(COOKIE(), token, {
    maxAge: Math.floor((hours || config.security.sessionHours) * 3600),
    sameSite: 'Lax',
    secure: !/^http:\/\/(localhost|127)/.test(ctx.origin)
  });
}
function setRespondentCookie(ctx, token, hours) {
  ctx.res.cookie(RESP_COOKIE(), token, { maxAge: Math.floor((hours || 72) * 3600), sameSite: 'Lax' });
}
function getRespondentCookie(ctx) { return ctx.cookies[RESP_COOKIE()]; }

module.exports = {
  create, read, destroy, destroyUserSessions, gc, setCookie,
  createRespondent, readRespondent, touchRespondent, setRespondentCookie, getRespondentCookie,
  COOKIE, RESP_COOKIE, hash
};
