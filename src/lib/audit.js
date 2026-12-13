'use strict';

/**
 * ثبت رویدادهای حساس در audit_logs
 * هرگز متن کامل پیام خطا یا داده حساس ذخیره نمی‌شود؛ IP به صورت هش.
 */

const db = require('../db');
const config = require('../../config');
const { hashIp } = require('./security');

async function audit({ actorType = 'system', actorId = null, centerId = null, action, entityType = null, entityId = null, details = null, ip = null }) {
  try {
    await db.get().run(
      `INSERT INTO audit_logs (actor_type, actor_id, center_id, action, entity_type, entity_id, details, ip_hash, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        actorType,
        actorId,
        centerId,
        String(action).slice(0, 60),
        entityType ? String(entityType).slice(0, 40) : null,
        entityId || null,
        details ? String(details).slice(0, 500) : null,
        ip ? hashIp(ip, config.app.appSecret) : null,
        db.nowUtc(),
      ]
    );
  } catch (e) {
    // ثبت لاگ نباید عملیات اصلی را بشکند
  }
}

module.exports = { audit };
