'use strict';
/**
 * server/store/file.js — درایر فایل JSON با همان قرارداد درایر MySQL.
 * هر جدول = یک فایل data/db/<table>.json با ساختار { seq, rows }.
 * برای حالت دمو/ارزیابی بدون دیتابیس و برای تست خودکار.
 */
const fs = require('fs');
const path = require('path');

class FileTx {
  constructor(parent) {
    this.s = parent;
    this.cache = JSON.parse(JSON.stringify(parent.cache));
    this.dirty = new Set();
  }
  _table(t) {
    if (!this.cache[t]) this.cache[t] = { seq: 0, rows: [] };
    return this.cache[t];
  }
  find(table, spec) { return this.s._find(this._table.bind(this), table, spec); }
  findOne(table, spec) { const r = this.find(table, spec); return r[0] || null; }
  count(table, spec) { return this.s._count(this._table.bind(this), table, spec); }
  insert(table, row) { return this.s._insert(this._table.bind(this), table, row, this.dirty); }
  async insertMany(table, rows) { for (const r of rows) this.insert(table, r); return rows.length; }
  update(table, where, patch) { return this.s._update(this._table.bind(this), table, where, patch, this.dirty); }
  remove(table, where) { return this.s._remove(this._table.bind(this), table, where, this.dirty); }
  commit() {
    for (const t of this.dirty) {
      this.s.cache[t] = this.cache[t];
      this.s._write(t);
    }
    this.s.cache = this.s._loadAll();
    return true;
  }
  rollback() { return false; }
}

class FileStore {
  constructor(cfg) {
    this.cfg = cfg;
    this.dir = path.join(cfg.dataDir, 'db');
    this.memo = {};
    this.cache = {};
    this.driver = 'file';
    this.loaded = false;
  }
  async init() {
    this.ensureLoaded();
    return this;
  }
  /**
   * بارگذاری تنبل (lazy) — حیاتی: بدون این، هر اسکریپت خطایابی که init() را صدا نمی‌زند
   * روی جدول خالی می‌نشست و فایل داده را بازنویسی (پاک) می‌کرد.
   */
  ensureLoaded() {
    if (this.loaded) return this.cache;
    this.loaded = true;
    if (!fs.existsSync(this.dir)) { try { fs.mkdirSync(this.dir, { recursive: true }); } catch (e) { /* خطا در _write مشخص می‌شود */ } }
    const disk = this._loadAll();
    for (const k of Object.keys(disk)) if (!this.cache[k]) this.cache[k] = disk[k];
    return this.cache;
  }
  _loadAll() {
    const out = {};
    if (!fs.existsSync(this.dir)) return out;
    for (const f of fs.readdirSync(this.dir)) {
      if (!f.endsWith('.json')) continue;
      const name = f.replace(/\.json$/, '');
      try { out[name] = JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8')); }
      catch (e) { out[name] = { seq: 0, rows: [] }; }
    }
    return out;
  }
  _table(t) {
    this.ensureLoaded();
    if (!this.cache[t]) { this.cache[t] = { seq: 0, rows: [] }; this._write(t); }
    return this.cache[t];
  }
  _write(t) {
    const tmp = path.join(this.dir, t + '.json.tmp');
    fs.writeFileSync(tmp, JSON.stringify(this.cache[t]));
    fs.renameSync(tmp, path.join(this.dir, t + '.json'));
  }
  t(name) { return this._table(name); }

  // ---- compiler مشترک ----
  _match(row, where) {
    if (!where) return true;
    for (const k of Object.keys(where)) {
      const cond = where[k];
      const v = row[k];
      if (cond === null) { if (v !== null && v !== undefined) return false; continue; }
      if (typeof cond === 'object' && !Array.isArray(cond)) {
        if ('in' in cond) { if (!cond.in.includes(v)) return false; continue; }
        if ('like' in cond) { if (!String(v == null ? '' : v).toLowerCase().includes(String(cond.like).toLowerCase())) return false; continue; }
        if ('gte' in cond) { if (!(v >= cond.gte)) return false; }
        if ('gt' in cond) { if (!(v > cond.gt)) return false; }
        if ('lte' in cond) { if (!(v <= cond.lte)) return false; }
        if ('lt' in cond) { if (!(v < cond.lt)) return false; }
        if ('ne' in cond) { if (v === cond.ne) return false; }
        if ('isNull' in cond) { if ((v === null || v === undefined) !== cond.isNull) return false; }
        continue;
      }
      if (Array.isArray(cond)) { if (!cond.includes(v)) return false; continue; }
      if (v !== cond) return false;
    }
    return true;
  }
  _find(getter, table, spec = {}) {
    const rows = getter(table).rows;
    let out = rows.filter((r) => this._match(r, spec.where));
    if (spec.search && spec.search.q) {
      const q = String(spec.search.q).toLowerCase();
      out = out.filter((r) => (spec.search.cols || []).some((c) => String(r[c] == null ? '' : r[c]).toLowerCase().includes(q)));
    }
    for (const [col, dir] of normOrder(spec.order)) {
      out = out.slice().sort((a, b) => cmp(a[col], b[col]) * (dir === 'desc' ? -1 : 1));
    }
    if (spec.offset) out = out.slice(spec.offset);
    if (spec.limit != null) out = out.slice(0, spec.limit);
    if (spec.select && spec.select.length) out = out.map((r) => pick(r, spec.select));
    return clone(out);
  }
  find(table, spec) { return Promise.resolve(this._find(this.t.bind(this), table, spec)); }
  findOne(table, spec) { return Promise.resolve(this._find(this.t.bind(this), table, { ...spec, limit: 1 })[0] || null); }
  _count(getter, table, spec = {}) { return getter(table).rows.filter((r) => this._match(r, spec.where)).length; }
  count(table, spec) { return Promise.resolve(this._count(this.t.bind(this), table, spec)); }
  _insert(getter, table, row, dirty) {
    const t = getter(table);
    const id = row.id != null ? row.id : ++t.seq;
    if (id > t.seq) t.seq = id;
    const rec = { id, created_at: now(), ...sanitize(row), id: id };
    if (row.created_at) rec.created_at = row.created_at;
    t.rows.push(rec);
    if (dirty) dirty.add(table); else this._write(table);
    return id;
  }
  insert(table, row) { return Promise.resolve(this._insert(this.t.bind(this), table, row)); }
  insertMany(table, rows) {
    for (const r of rows) this._insert(this.t.bind(this), table, r);
    this._write(table);
    return Promise.resolve(rows.length);
  }
  _update(getter, table, where, patch, dirty) {
    const t = getter(table);
    let n = 0;
    t.rows = t.rows.map((r) => { if (this._match(r, where)) { n++; return { ...r, ...sanitize(patch) }; } return r; });
    if (n) { if (dirty) dirty.add(table); else this._write(table); }
    return n;
  }
  update(table, where, patch) { return Promise.resolve(this._update(this.t.bind(this), table, where, patch)); }
  _remove(getter, table, where, dirty) {
    const t = getter(table);
    const before = t.rows.length;
    t.rows = t.rows.filter((r) => !this._match(r, where));
    const n = before - t.rows.length;
    if (n) { if (dirty) dirty.add(table); else this._write(table); }
    return n;
  }
  remove(table, where) { return Promise.resolve(this._remove(this.t.bind(this), table, where)); }
  tx(fn) {
    const tx = new FileTx(this);
    return Promise.resolve(fn(tx)).then((r) => { tx.commit(); return r; })
      .catch((e) => { tx.rollback(); throw e; });
  }
  async raw() { throw new Error('raw() در درایر فایل پشتیبانی نمی‌شود'); }
  async ping() { return true; }
  close() {}
  async ensureSchema() { this.cache = this._loadAll(); return true; }
}

function normOrder(order) {
  if (!order) return [];
  if (typeof order === 'string') return [[order, 'asc']];
  if (Array.isArray(order)) {
    if (order.length && typeof order[0] === 'string') return [[order[0], order[1] || 'asc']];
    return order.map((o) => (Array.isArray(o) ? [o[0], o[1] || 'asc'] : [o, 'asc']));
  }
  return Object.keys(order).map((k) => [k, order[k] === 'desc' ? 'desc' : 'asc']);
}
function cmp(a, b) {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  return a > b ? 1 : -1;
}
function pick(row, cols) { const o = {}; for (const c of cols) o[c] = row[c]; o.id = row.id; return o; }
function clone(v) { return JSON.parse(JSON.stringify(v)); }
function now() { return new Date().toISOString().slice(0, 19).replace('T', ' '); }
function sanitize(row) {
  const out = {};
  for (const k of Object.keys(row)) {
    const v = row[k];
    out[k] = v && typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v;
  }
  return out;
}

module.exports = FileStore;
