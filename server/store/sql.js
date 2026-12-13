'use strict';
/**
 * server/store/sql.js — درایر MySQL (mysql2/promise) با کوئری‌های parameterized.
 * همان API درایر فایل را پیاده می‌کند؛ هیچ رشته‌ی کاربری به SQL وارد نمی‌شود مگر با placeholder.
 */
const MySQL = require('mysql2/promise');

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
function col(name) {
  if (!IDENT.test(name)) throw new Error('BAD_IDENTIFIER: ' + name);
  return '`' + name + '`';
}

class SqlDriver {
  constructor(cfg) {
    this.cfg = cfg;
    this.driver = 'mysql';
    const m = cfg.mysql || {};
    this.prefix = m.prefix || '';
    this.pool = MySQL.createPool({
      host: m.host || 'localhost',
      port: Number(m.port) || 3306,
      user: m.user,
      password: m.password,
      database: m.database,
      waitForConnections: true,
      connectionLimit: 5,
      queueLimit: 0,
      charset: m.charset || 'utf8mb4_unicode_ci',
      multipleStatements: true,
      dateStrings: true,
      supportBigNumbers: true,
    });
  }
  T(name) { return this.prefix + name; }
  async init() { await this.ping(); return this; }
  async ping() { const r = await this.pool.query('SELECT 1 AS ok'); return r[0][0].ok === 1; }
  async close() { try { await this.pool.end(); } catch (e) {} }

  _where(where, params) {
    if (!where || !Object.keys(where).length) return '1=1';
    const parts = [];
    for (const k of Object.keys(where)) {
      const c = col(k);
      const v = where[k];
      if (v === null) { parts.push(c + ' IS NULL'); continue; }
      if (Array.isArray(v)) {
        if (!v.length) { parts.push('1=0'); continue; }
        parts.push(c + ' IN (' + v.map(() => '?').join(',') + ')');
        params.push(...v);
        continue;
      }
      if (typeof v === 'object') {
        if ('in' in v) {
          const arr = v.in || [];
          if (!arr.length) { parts.push('1=0'); continue; }
          parts.push(c + ' IN (' + arr.map(() => '?').join(',') + ')');
          params.push(...arr);
        }
        if ('like' in v) { parts.push('LOWER(' + c + ') LIKE ?'); params.push('%' + String(v.like).toLowerCase() + '%'); }
        if ('gte' in v) { parts.push(c + ' >= ?'); params.push(v.gte); }
        if ('gt' in v) { parts.push(c + ' > ?'); params.push(v.gt); }
        if ('lte' in v) { parts.push(c + ' <= ?'); params.push(v.lte); }
        if ('lt' in v) { parts.push(c + ' < ?'); params.push(v.lt); }
        if ('ne' in v) { parts.push(c + ' <> ?'); params.push(v.ne); }
        if ('isNull' in v) parts.push(c + (v.isNull ? ' IS NULL' : ' IS NOT NULL'));
        continue;
      }
      parts.push(c + ' = ?');
      params.push(serialize(v));
    }
    return parts.join(' AND ');
  }
  _search(spec, params) {
    if (!spec.search || !spec.search.q) return '';
    const cols = (spec.search.cols || []).filter((c) => IDENT.test(c));
    if (!cols.length) return '';
    params.push('%' + String(spec.search.q).toLowerCase() + '%');
    return '(' + cols.map((c) => 'LOWER(' + col(c) + ') LIKE ?').join(' OR ') + ')';
  }

  async find(table, spec = {}, conn) {
    const p = [];
    const wh = this._where(spec.where, p);
    const se = this._search(spec, p);
    const w = se ? wh + ' AND ' + se : wh;
    let q = 'SELECT ' + (spec.select && spec.select.length ? spec.select.map(col).join(',') : '*') +
      ' FROM ' + col(this.T(table)) + ' WHERE ' + w;
    if (spec.order) q += ' ORDER BY ' + ordSql(spec.order);
    if (spec.limit != null) q += ' LIMIT ' + Math.max(0, Number(spec.limit) | 0);
    if (spec.offset) q += ' OFFSET ' + Math.max(0, Number(spec.offset) | 0);
    const r = await (conn || this.pool).query(q, p);
    return r[0];
  }
  async findOne(table, spec = {}, conn) {
    const rows = await this.find(table, { ...spec, limit: 1 }, conn);
    return rows[0] || null;
  }
  async count(table, spec = {}, conn) {
    const p = [];
    const wh = this._where(spec.where, p);
    const se = this._search(spec, p);
    const w = se ? wh + ' AND ' + se : wh;
    const r = await (conn || this.pool).query('SELECT COUNT(*) AS n FROM ' + col(this.T(table)) + ' WHERE ' + w, p);
    return Number(r[0][0].n);
  }
  async insert(table, row, conn) {
    const keys = Object.keys(row);
    if (!keys.length) throw new Error('EMPTY_INSERT');
    const ph = keys.map(() => '?').join(',');
    const q = 'INSERT INTO ' + col(this.T(table)) + ' (' + keys.map(col).join(',') + ') VALUES (' + ph + ')';
    const r = await (conn || this.pool).query(q, keys.map((k) => serialize(row[k])));
    return r[0].insertId;
  }
  async insertMany(table, rows, conn) {
    if (!rows || !rows.length) return 0;
    const keys = Object.keys(rows[0]);
    const ph = '(' + keys.map(() => '?').join(',') + ')';
    const q = 'INSERT INTO ' + col(this.T(table)) + ' (' + keys.map(col).join(',') + ') VALUES ' +
      rows.map(() => ph).join(',');
    const vals = [];
    for (const r of rows) for (const k of keys) vals.push(serialize(r[k]));
    const res = await (conn || this.pool).query(q, vals);
    return res[0].affectedRows;
  }
  async update(table, where, patch, conn) {
    const keys = Object.keys(patch);
    if (!keys.length) return 0;
    const p = [];
    const set = keys.map((k) => { p.push(serialize(patch[k])); return col(k) + ' = ?'; }).join(', ');
    const wp = [];
    const w = this._where(where, wp);
    const r = await (conn || this.pool).query('UPDATE ' + col(this.T(table)) + ' SET ' + set + ' WHERE ' + w, p.concat(wp));
    return r[0].affectedRows;
  }
  async remove(table, where, conn) {
    const p = [];
    const w = this._where(where, p);
    const r = await (conn || this.pool).query('DELETE FROM ' + col(this.T(table)) + ' WHERE ' + w, p);
    return r[0].affectedRows;
  }
  async raw(sql, params = []) { const r = await this.pool.query(sql, params); return r[0]; }
  async tx(fn) {
    const conn = await this.pool.getConnection();
    try {
      await conn.query('START TRANSACTION');
      const w = new SqlTx(this, conn);
      const out = await fn(w);
      await conn.query('COMMIT');
      return out;
    } catch (e) {
      try { await conn.query('ROLLBACK'); } catch (x) {}
      throw e;
    } finally { conn.release(); }
  }
  async ensureSchema() { return true; }
}

class SqlTx {
  constructor(d, conn) { this.d = d; this.conn = conn; }
  find(t, s) { return this.d.find(t, s, this.conn); }
  findOne(t, s) { return this.d.findOne(t, s, this.conn); }
  count(t, s) { return this.d.count(t, s, this.conn); }
  insert(t, r) { return this.d.insert(t, r, this.conn); }
  insertMany(t, r) { return this.d.insertMany(t, r, this.conn); }
  update(t, w, p) { return this.d.update(t, w, p, this.conn); }
  remove(t, w) { return this.d.remove(t, w, this.conn); }
  raw(sql, params = []) { return this.conn.query(sql, params).then((r) => r[0]); }
}

function ordSql(order) {
  const list = typeof order === 'string' ? [[order, 'asc']]
    : Array.isArray(order) ? (Array.isArray(order[0]) ? order : [order])
      : Object.entries(order);
  return list.map((o) => col(o[0]) + ' ' + (String(o[1] || 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC')).join(', ');
}
function serialize(v) {
  if (v && typeof v === 'object' && !(v instanceof Date) && !Buffer.isBuffer(v)) return JSON.stringify(v);
  if (v instanceof Date) return v.toISOString().slice(0, 19).replace('T', ' ');
  return v;
}

module.exports = SqlDriver;
