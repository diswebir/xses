'use strict';
/**
 * server/db.js — نمای دسترسی داده با اعمال اجباری ایزولاسیون چنداجاره‌ای.
 * روش توصیه‌شده: const S = db.center(centerId); S.find('clients', {...})
 * هر عملیات روی جدول tenant-دار بدون center_id → خطای E_SCOPE (fail-closed).
 */
const { store, assertScope } = require('./store');
const U = require('./lib/util');

const TABLES_META = {
  jsonCols: {
    centers: ['settings'], packages: ['features'], tests: ['config'], forms: ['params', 'pool'],
    package_tests: ['params'], clients: ['tags'], sessions: ['enroll', 'answers', 'asked', 'state', 'scores', 'validity', 'proctor', 'engine_trace'],
    proctor_events: ['detail'], reports: ['payload'], audit_log: ['meta'], settings: [],
  },
};

function parseRow(table, row) {
  if (!row) return row;
  const cols = TABLES_META.jsonCols[table] || [];
  const out = { ...row };
  for (const c of cols) if (out[c] != null && typeof out[c] === 'string') out[c] = U.jp(out[c], null);
  return out;
}
function prepRow(table, obj) {
  const cols = TABLES_META.jsonCols[table] || [];
  const out = { ...obj };
  for (const c of cols) if (out[c] != null && typeof out[c] === 'object') out[c] = JSON.stringify(out[c]);
  return out;
}

function executor(conn) { return conn || store(); }

function ops(getWhere, table, meta) {
  const bypass = !!(meta && meta.bypass);
  return {
    async find(spec = {}) {
      const where = { ...(spec.where || {}) };
      if (getWhere) Object.assign(where, getWhere());
      assertScope(table, where, spec);
      const rows = await executor(spec.conn).find(table, { ...spec, where });
      return rows.map((r) => parseRow(table, r));
    },
    async findOne(spec = {}) {
      const where = { ...(spec.where || {}) };
      if (getWhere) Object.assign(where, getWhere());
      assertScope(table, where, spec);
      return parseRow(table, await executor(spec.conn).findOne(table, { ...spec, where }));
    },
    async count(spec = {}) {
      const where = { ...(spec.where || {}) };
      if (getWhere) Object.assign(where, getWhere());
      assertScope(table, where, spec);
      return executor(spec.conn).count(table, { where });
    },
    async insert(row, conn) {
      const rec = prepRow(table, row);
      if (getWhere) { const w = getWhere(); for (const k of Object.keys(w)) if (rec[k] == null) rec[k] = w[k]; }
      if (table !== 'settings' && rec.created_at == null && !('created_at' in rec)) rec.created_at = U.nowSql();
      if (getWhere && !rec.center_id) rec.center_id = getWhere().center_id;
      return executor(conn).insert(table, rec);
    },
    async insertMany(rows, conn) { return executor(conn).insertMany(table, rows.map((r) => prepRow(table, r))); },
    async update(where, patch, conn, opts) {
      const w = { ...(where || {}) };
      if (getWhere) Object.assign(w, getWhere());
      assertScope(table, w, bypass ? { scopeBypass: true } : opts);
      return executor(conn).update(table, w, prepRow(table, patch));
    },
    async remove(where, conn, opts) {
      const w = { ...(where || {}) };
      if (getWhere) Object.assign(w, getWhere());
      assertScope(table, w, bypass ? { scopeBypass: true } : opts);
      return executor(conn).remove(table, w);
    },
  };
}

/** دامنه عمومی (سوپرادمین / موتور / نصب) */
const db = {
  store: () => store(),
  raw: (sql, p) => store().raw(sql, p),
  ping: () => store().ping(),
  driver: () => store().driver,
  tx: (fn) => store().tx(async (conn) => {
    const wrap = buildTxScope(conn);
    return fn(wrap, conn);
  }),

  center(centerId) {
    const cid = Number(centerId);
    if (!cid) { const e = new Error('CENTER_REQUIRED'); e.code = 'E_SCOPE'; throw e; }
    const scoped = { centerId: cid };
    for (const t of ['clients', 'sessions', 'proctor_events', 'reports', 'audit_log', 'item_usage']) {
      scoped[t] = ops(() => ({ center_id: cid }), t);
    }
    return scoped;
  },
};
function buildTxScope(conn) {
  const wrap = {};
  for (const t of ['settings', 'users', 'centers', 'packages', 'package_tests', 'tests', 'forms', 'items', 'clients', 'sessions', 'proctor_events', 'reports', 'audit_log', 'item_usage', 'login_attempts']) {
    wrap[t] = txWrapped(ops(null, t, { bypass: true }), conn);
  }
  wrap.center = (centerId) => {
    const cid = Number(centerId);
    const out = {};
    for (const t of ['clients', 'sessions', 'proctor_events', 'reports', 'audit_log', 'item_usage']) out[t] = txWrapped(ops(() => ({ center_id: cid }), t), conn, true);
    return out;
  };
  return wrap;
}

function txWrapped(o, conn, noBypass) {
  const bs = noBypass ? undefined : true;
  const w = {};
  w.find = (spec = {}) => o.find({ ...spec, conn, scopeBypass: bs });
  w.findOne = (spec = {}) => o.findOne({ ...spec, conn, scopeBypass: bs });
  w.count = (spec = {}) => o.count({ ...spec, conn, scopeBypass: bs });
  w.insert = (row) => o.insert(row, conn);
  w.insertMany = (rows) => o.insertMany(rows, conn);
  w.update = (where, patch) => o.update(where, patch, conn, { scopeBypass: bs });
  w.remove = (where) => o.remove(where, conn, { scopeBypass: bs });
  return w;
}

function globalOps(t) {
  const o = ops(null, t);
  const out = {};
  out.find = (spec = {}) => o.find({ ...spec, scopeBypass: true });
  out.findOne = (spec = {}) => o.findOne({ ...spec, scopeBypass: true });
  out.count = (spec = {}) => o.count({ ...spec, scopeBypass: true });
  out.insert = (row) => o.insert(row);
  out.insertMany = (rows) => o.insertMany(rows);
  out.update = (where, patch) => o.update(where, patch);
  out.remove = (where) => o.remove(where);
  return out;
}
for (const t of ['settings', 'users', 'centers', 'packages', 'package_tests', 'tests', 'forms', 'items', 'login_attempts']) db[t] = ops(null, t);
for (const t of ['clients', 'sessions', 'proctor_events', 'reports', 'audit_log', 'item_usage']) db[t] = globalOps(t);

module.exports = db;
module.exports.parseRow = parseRow;
module.exports.prepRow = prepRow;
module.exports.assertScope = assertScope;
