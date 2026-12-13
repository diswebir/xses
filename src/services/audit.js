'use strict';
const db = require('../db');

async function audit({ centerId = null, userId = null, action, meta = null }) {
  await db.query(
    'INSERT INTO audit_logs (center_id, user_id, action, meta_json) VALUES (?, ?, ?, ?)',
    [centerId, userId, action, meta ? JSON.stringify(meta) : null]
  );
}

module.exports = { audit };
