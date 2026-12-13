'use strict';
/**
 * HTTP smoke test: boots the real router/middleware stack in-process against a
 * miniature fake MySQL driver, then walks the whole route table.
 *
 *   node tests/http-smoke.js
 *
 * It needs no database, no npm packages and no network. The fake driver keeps
 * rows in memory and understands just enough SQL to run the application:
 * INSERT/UPDATE/DELETE bookkeeping, `col = ?` filters bound in textual order
 * (with OR-collapsed groups for identifier lookups), COUNT(*), ORDER BY, LIMIT
 * and joined-column enrichment for `u.role AS u_role` style selects.
 */
const path = require('path');
const APP = path.join(__dirname, '..', 'app');
process.chdir(APP);
process.env.APP_ENV = 'production';

const http = require('http');
const db = require(path.join(APP, 'src/core/db'));
const config = require(path.join(APP, 'src/core/config'));
const cr = require(path.join(APP, 'src/core/crypto'));

/* ------------------------------ fake driver ------------------------------ */

const store = {};
const queries = [];
let autoId = 500;

function seed(table, rows) { store[table] = (store[table] || []).concat(rows); return rows[rows.length - 1]; }
function nextId(table) { return (store[table] && store[table].length) ? Math.max.apply(null, store[table].map((r) => Number(r.id) || 0)) + 1 : ++autoId; }

const INSERT_RE = /^INSERT\s+INTO\s+`?(\w+)`?\s*\(([^)]*)\)\s*VALUES\s*\((.*)\)$/is;
const UPDATE_RE = /^UPDATE\s+`?(\w+)`?\s+SET\s+(.*?)\s+WHERE\s+(.*)$/is;
const DELETE_RE = /^DELETE\s+FROM\s+`?(\w+)`?(?:\s+WHERE\s+(.*))?$/is;

function colName(raw) {
  const s = String(raw).trim().replace(/[`"]/g, '');
  const i = s.lastIndexOf('.');
  return i >= 0 ? s.slice(i + 1) : s;
}
function looseEq(a, b) {
  if (a === undefined || a === null) return b === null || b === undefined || b === '';
  return String(a) === String(b);
}
/** [{v, cols:[...]}] — predicates bound to the same value collapse into one OR group */
function eqPairs(sql, params) {
  const flat = [];
  const rx = /([`"\w.]+)\s*(?:=\s*\?|<=>\s*\?)/g;
  const clean = String(sql);
  let m;
  while ((m = rx.exec(clean))) {
    const q = (clean.slice(0, m.index).match(/\?/g) || []).length;
    if (q < params.length) flat.push([colName(m[1]), params[q]]);
  }
  const groups = [];
  flat.forEach((pair) => {
    const g = groups.filter((x) => looseEq(x.v, pair[1]))[0];
    if (g) g.cols.push(pair[0]); else groups.push({ v: pair[1], cols: [pair[0]] });
  });
  return groups;
}
function matchRow(r, cond) {
  return !cond.length || cond.every((g) => g.cols.every((c) => r[c] === undefined) || g.cols.some((c) => looseEq(r[c], g.v)));
}
function splitAssigns(text) { return text.split(/,(?![^(]*\))/); }
function guessTable(sql) { const m = /(?:INTO|UPDATE|FROM)\s+`?(\w+)`?/i.exec(sql); return m ? m[1] : 'x'; }

function applyInsert(sql, params) {
  const m = INSERT_RE.exec(sql.replace(/\s+/g, ' ').trim());
  if (!m) return { affectedRows: 1, insertId: nextId(guessTable(sql)) };
  const table = m[1];
  const cols = m[2].split(',').map(colName);
  const ph = m[3].split(',').map((s) => s.trim());
  const row = {};
  let pi = 0;
  cols.forEach((c, i) => {
    const v = ph[i];
    if (v === '?') row[c] = params[pi++];
    else if (/^NOW\(\)/i.test(v)) row[c] = new Date().toISOString().slice(0, 19).replace('T', ' ');
    else if (/^\d+$/.test(v)) row[c] = Number(v);
    else if (/^'/.test(v)) row[c] = v.replace(/^'|'$/g, '');
    else row[c] = null;
  });
  if (row.id === undefined || row.id === null) row.id = nextId(table);
  store[table] = store[table] || [];
  store[table].push(row);
  return { affectedRows: 1, insertId: row.id };
}

function applyUpdate(sql, params) {
  const m = UPDATE_RE.exec(sql.replace(/\s+/g, ' ').trim());
  if (!m) return { affectedRows: 1, insertId: 0 };
  const rows = store[m[1]] || [];
  const assigns = splitAssigns(m[2]);
  const setPairs = assigns.map((s) => { const mm = /^\s*([`\w.]+)\s*=\s*(.*?)\s*$/.exec(s); return mm ? [colName(mm[1]), mm[2]] : null; }).filter(Boolean);
  const cond = eqPairs('WHERE ' + m[3], params.slice(setPairs.filter((p) => p[1] === '?').length));
  let si = 0;
  const setVals = setPairs.map((p) => (p[1] === '?' ? params[si++] : (/NOW\(/.test(p[1]) ? new Date().toISOString().slice(0, 19).replace('T', ' ') : p[1].replace(/^'|'$/g, ''))));
  let n = 0;
  rows.forEach((r) => {
    if (!matchRow(r, cond)) return;
    n++;
    setPairs.forEach((p, i) => { r[p[0]] = setVals[i]; });
  });
  return { affectedRows: n || 1, insertId: 0 };
}

function applyDelete(sql, params) {
  const m = DELETE_RE.exec(sql.replace(/\s+/g, ' ').trim());
  if (!m) return { affectedRows: 1, insertId: 0 };
  const rows = store[m[1]] || [];
  const cond = eqPairs('WHERE ' + (m[2] || '1=1'), params);
  const keep = rows.filter((r) => !matchRow(r, cond));
  store[m[1]] = keep;
  return { affectedRows: rows.length - keep.length, insertId: 0 };
}

const FK = { users: ['user_id', 'owner_user_id', 'created_by', 'assigned_by', 'staff_id', 'reviewed_by'], centers: ['center_id'], tests: ['test_id'], clients: ['client_id'], assignments: ['assignment_id'], sessions: ['session_id'], plans: ['plan_id'], reports: ['report_id'] };
function aliasMap(clean) {
  const map = {};
  let m;
  const rx = /(?:FROM|JOIN)\s+`?(\w+)`?\s+(?:AS\s+)?([a-z])\b/gi;
  while ((m = rx.exec(clean))) map[m[2].toLowerCase()] = m[1];
  const rx2 = /(?:FROM|JOIN)\s+`?(\w+)`?/gi;
  while ((m = rx2.exec(clean))) if (!map[m[1]]) map[m[1]] = m[1];
  return map;
}
/* joinedRow + `alias.*` merge ------------------------------------------------ */
function joinedRow(map, alias, row) {
  const table = map[String(alias).toLowerCase()];
  if (!table) return null;
  let src = null;
  (FK[table] || []).some((k) => {
    if (row[k] === undefined || row[k] === null) return false;
    const cand = (store[table] || []).filter((r) => looseEq(r.id, row[k]))[0];
    if (cand) src = cand;
    return !!cand;
  });
  return src;
}
function enrich(clean, row) {
  const map = aliasMap(clean);
  const sel = (/\bSELECT\b([\s\S]*?)\bFROM\b/i.exec(clean) || [])[1] || '';
  let star;
  const srx = /(?:^|[,\s(])([a-z])\.\*/gi;
  while ((star = srx.exec(sel))) {
    const src = joinedRow(map, star[1], row);
    if (!src) continue;
    Object.keys(src).forEach((k) => { if (row[k] === undefined) row[k] = src[k]; });
  }
  const rx = /(?:^|[,*\s(])([a-z])\.(`?\w+`?)(?:\s+AS\s+`?(\w+)`?)?/gi;
  let m;
  while ((m = rx.exec(sel))) {
    const table = map[m[1].toLowerCase()];
    const col = colName(m[2]);
    const out = m[3] || col;
    if (!table || col === '*' || row[out] !== undefined) continue;
    let src = null;
    (FK[table] || []).some((k) => {
      if (row[k] === undefined || row[k] === null) return false;
      const cand = (store[table] || []).filter((r) => looseEq(r.id, row[k]))[0];
      if (cand) src = cand;
      return !!cand;
    });
    if (src && src[col] !== undefined) row[out] = src[col];
  }
  return row;
}

function selectRows(sql, params) {
  const clean = String(sql).replace(/\s+/g, ' ').trim();
  let rows = (store[guessTable(clean)] || []).slice();
  const w = clean.search(/\bWHERE\b/i);
  const cond = w >= 0 ? eqPairs(clean.slice(w), params) : [];
  if (cond.length) rows = rows.filter((r) => matchRow(r, cond));
  const order = /\bORDER BY\s+(.*?)(?:\s+LIMIT\s+\d+)?$/i.exec(clean);
  if (order) {
    const first = order[1].split(',')[0].trim().split(/\s+/);
    const col = colName(first[0]);
    const dir = first[1] && /DESC/i.test(first[1]) ? -1 : 1;
    rows = rows.slice().sort((a, b) => (a[col] === b[col] ? 0 : (a[col] > b[col] ? 1 : -1)) * dir);
  }
  if (/\bCOUNT\(\*\)\b/i.test(clean)) {
    const al = /COUNT\(\*\)\s+AS\s+`?(\w+)`?/i.exec(clean);
    return [{ [al ? al[1] : 'c']: rows.length }];
  }
  const limit = /\bLIMIT\s+(\d+)/i.exec(clean);
  if (limit) rows = rows.slice(0, Number(limit[1]));
  return rows.map((r) => enrich(clean, Object.assign({}, r)));
}

function run(sql, params) {
  const p = (params || []).map((v) => (v === undefined ? null : v));
  const s = String(sql).replace(/\s+/g, ' ').trim();
  queries.push({ sql: s.slice(0, 220), params: p });
  const head = s.split(' ')[0].toUpperCase();
  if (head === 'INSERT' || head === 'REPLACE') return Object.assign({ rows: [] }, applyInsert(s, p));
  if (head === 'UPDATE') return Object.assign({ rows: [] }, applyUpdate(s, p));
  if (head === 'DELETE') return Object.assign({ rows: [] }, applyDelete(s, p));
  if (head === 'SELECT' || head === 'SHOW' || head === 'DESC' || head === 'WITH') {
    let rows;
    try { rows = selectRows(s, p); } catch (e) { rows = []; }
    return { rows };
  }
  return { rows: [] };
}

db.setDriver({
  query: (sql, params) => Promise.resolve(run(sql, params)),
  tx: async (fn) => {
    const BT = String.fromCharCode(96);
    const client = {
      async all(sql2, params) { return run(sql2, params || []).rows; },
      async one(sql2, params) { const r = await this.all(sql2, params); return r.length ? r[0] : null; },
      async value(sql2, params) { const r = await this.one(sql2, params); if (!r) return null; const k = Object.keys(r); return r[k[0]]; },
      async run(sql2, params) { const q = run(sql2, params || []); return { affectedRows: q.affectedRows || 0, insertId: q.insertId || 0 }; },
      async insert(table, row) { const keys = Object.keys(row); return run('INSERT INTO ' + BT + table + BT + ' (' + keys.map((k) => BT + k + BT).join(', ') + ') VALUES (' + keys.map(() => '?').join(', ') + ')', keys.map((k) => row[k])).insertId; },
      async update(table, patch, where, wp) { const keys = Object.keys(patch); return run('UPDATE ' + BT + table + BT + ' SET ' + keys.map((k) => BT + k + BT + ' = ?').join(', ') + ' WHERE ' + where, keys.map((k) => patch[k]).concat(wp || [])); },
      async lock(table, where, params) { return client.one('SELECT * FROM ' + BT + table + BT + ' WHERE ' + where, params); }
    };
    return fn(client);
  }
});

/* ------------------------------- seed data -------------------------------- */

const PW = cr.hashPassword('Passw0rd!23');
const NOW = new Date().toISOString().slice(0, 19).replace('T', ' ');
const FUTURE = new Date(Date.now() + 6 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
const FAR = '2026-12-20 10:00:00';

config.security.appKey = 'test-app-key-32-bytes-long!!!!!';
config.security.dataKey = 'test-data-key-32-bytes-long!!!!';
config.app.baseUrl = 'https://xses.test';

seed('centers', [{
  id: 7, code: 'CTR-7', slug: 'demo', name: 'مرکز پیشتازان', legal_name: 'پیشتازان', owner_user_id: 9,
  phone: '02112345678', email: 'c@x.test', city: 'تهران', address: 'ولیعصر', status: 'active',
  branding: JSON.stringify({ tagline: 'سنجش دقیق، تفسیر انسانی' }),
  settings: JSON.stringify({ release_mode: 'review', welcome_text: 'خوش آمدید', anticheat: { fullscreenRequired: true, minRenderMs: 700 } }),
  created_at: NOW, deleted_at: null, trial_ends_at: FUTURE
}]);
seed('users', [
  { id: 9, center_id: 7, kind: 'staff', role: 'center_owner', name: 'مدیر مرکز', username: 'owner', email: 'owner@x.test', password_hash: PW, status: 'active', mfa_secret: null, pw_version: 1, failed_count: 0, locked_until: null, must_change_password: 0, last_login_at: NOW },
  { id: 10, center_id: 7, kind: 'staff', role: 'receptionist', name: 'منشی', username: 'recep', email: 'recep@x.test', password_hash: PW, status: 'active', mfa_secret: null, pw_version: 1, failed_count: 0, locked_until: null, must_change_password: 0, last_login_at: NOW },
  { id: 11, center_id: 7, kind: 'staff', role: 'psychologist', name: 'روان‌شناس', username: 'psych', email: 'p@x.test', password_hash: PW, status: 'active', mfa_secret: null, pw_version: 1, failed_count: 0, locked_until: null, must_change_password: 0, last_login_at: NOW },
  { id: 1, center_id: null, kind: 'staff', role: 'platform_owner', name: 'ابریق', username: 'admin', email: 'admin@x.test', password_hash: PW, status: 'active', mfa_secret: null, pw_version: 1, failed_count: 0, locked_until: null, must_change_password: 0, last_login_at: NOW }
]);
seed('clients', [{
  id: 21, center_id: 7, code: 'MRJ-000123', first_name: 'سهیل', last_name: 'مرادیان', father_name: 'رضا',
  gender: 'male', age: 31, birth_year: 1374, national_last4: '1234', national_enc: cr.protect('0012345678', config.security.dataKey),
  phone_enc: null, email: null, education: 'کارشناسی', occupation: 'برنامه‌نویس', marital: 'مجرد', city: 'تهران',
  source: null, purpose: null, notes: null, status: 'active', created_by: 9, created_at: NOW, deleted_at: null
}]);
seed('tests', [{
  id: 1, code: 'NEO-PIR', name: 'پرسش‌نامه نئو', subtitle: 'پنج عامل و ۳۰ زیرمقیاس', blurb: 'ساختار پنج عاملی شخصیت',
  public_blurb: 'ارزیابی پنج عامل شخصیت', domain: 'personality', kind: 'personality', mode: 'adaptive',
  est_minutes: 30, min_age: 15, max_age: 90, instructions: 'هر جمله را با دقت بخوانید', price_minor: 1800000,
  price_fixed_minor: 1200000, price_per_item_minor: 60000, item_count: 240, currency: 'IRT',
  version: '1.4.0', status: 'active', norm_key: 'IR-NEO-2022', sort: 10, created_at: NOW
}]);
seed('test_items', [1, 2, 3, 4, 5].map((n) => ({
  id: n, test_id: 1, code: 'N' + n, stem: 'من معمولاً در جمع راحت حرف می‌زنم (' + n + ')',
  key_up: n % 2 ? 'A' : 'R', domain: ['N', 'E', 'O', 'A', 'C'][n - 1], facet: ['N1', 'E1', 'O1', 'A1', 'C1'][n - 1],
  reverse: n % 2 === 0 ? 1 : 0, status: 'active', sort: n, options: '[0,1,2,3,4]'
})));
seed('test_bands', [
  { id: 1, test_id: 1, facet: 'OVERALL', code: 'VL', label: 'بسیار پایین', min_score: 0, max_score: 35, note: 'در دامنه بسیار پایین', sort: 1 },
  { id: 2, test_id: 1, facet: 'OVERALL', code: 'L', label: 'پایین', min_score: 36, max_score: 45, note: 'زیر میانگین', sort: 2 },
  { id: 3, test_id: 1, facet: 'OVERALL', code: 'A', label: 'میانگین', min_score: 46, max_score: 55, note: 'در محدوده میانه', sort: 3 },
  { id: 4, test_id: 1, facet: 'OVERALL', code: 'H', label: 'بالا', min_score: 56, max_score: 65, note: 'بالای میانگین', sort: 4 },
  { id: 5, test_id: 1, facet: 'OVERALL', code: 'VH', label: 'بسیار بالا', min_score: 66, max_score: 100, note: 'در دامنه بسیار بالا', sort: 5 }
]);
seed('test_norms', [{ id: 1, test_id: 1, facet: 'OVERALL', gender: 'male', age_min: 15, age_max: 90, mean: 50, sd: 10, kind: 't', sample_n: 1200 }]);
seed('assignments', [{
  id: 4, center_id: 7, client_id: 21, test_id: 1, test_code: 'NEO-PIR', mode: 'adaptive', max_items: 34,
  status: 'pending', token_hash: cr.sha256('ABCDEFGHIJKLMNOPQRSTUVWX'), token_prefix: 'AB',
  token_clear: 'ABCDEFGHIJKLMNOPQRSTUVWX', otp_hash: cr.hmac(config.security.appKey, '123456'),
  otp_reveal: cr.encrypt('123456', config.security.dataKey, 'otp'), otp_plain: '123456', verify_last4: 0, otp_attempts: 0, scans: 0,
  expires_at: FAR, created_at: NOW, used_at: null, assigned_by: 9,
  test_name: 'پرسش‌نامه نئو', subtitle: 'پنج عامل', est_minutes: 30, min_age: 15, max_age: 90,
  instructions: 'دقیق بخوانید', test_mode: 'adaptive', center_name: 'مرکز پیشتازان', center_slug: 'demo',
  city: 'تهران', phone: '021', branding: '{}', settings: '{}', center_status: 'active'
}]);
seed('plans', [{
  id: 1, code: 'TRIAL', name: 'آزمایشی', price_minor: 0, setup_minor: 0, currency: 'IRT', billing_period: 'month',
  max_clients_total: 600, max_clients_per_month: 400, max_assessments_per_month: 400, max_concurrent_sessions: 3,
  staff_seats: 5, allow_adaptive: 1, max_items_cap: 34, include_reports: 1, features: '{"fixed_full":false}',
  status: 'active', sort: 10, created_at: NOW, trial_days: 14, description: 'بسته آزمایشی'
}]);
seed('plans', [{
  id: 2, code: 'PRO', name: 'حرفه‌ای', price_minor: 49000000, setup_minor: 0, currency: 'IRT', billing_period: 'year',
  max_clients_total: 5000, max_clients_per_month: 1200, max_assessments_per_month: 1200, max_concurrent_sessions: 10,
  staff_seats: 10, allow_adaptive: 1, max_items_cap: 0, include_reports: 1, features: '{"fixed_full":true}',
  status: 'active', sort: 20, created_at: NOW, trial_days: 14, description: 'بسته حرفه‌ای'
}]);
seed('subscriptions', [{
  id: 1, center_id: 7, plan_id: 2, starts_at: NOW, expires_at: '2026-12-30 10:00:00', status: 'active', seats: 10,
  quota_clients: 0, quota_assessments: 0, price_paid_minor: 49000000, auto_renew: 0, created_at: NOW,
  plan_code: 'PRO', plan_name: 'حرفه‌ای', max_clients_total: 5000, max_clients_per_month: 1200,
  max_assessments_per_month: 1200, max_concurrent_sessions: 10, staff_seats: 10, allow_adaptive: 1,
  max_items_cap: 0, include_reports: 1, features: '{"fixed_full":true}', trial_days: 14
}]);
seed('plan_tests', [{ id: 1, plan_id: 2, test_id: 1, enabled: 1, min_items: 20, max_items: 34, params_override: null, price_minor: 0 }]);
seed('platform_settings', [
  { id: 1, k: 'platform.consent_version', v: '1.0', updated_at: NOW },
  { id: 2, k: 'maintenance', v: '0', updated_at: NOW },
  { id: 3, k: 'brand.name', v: 'XSES', updated_at: NOW }
]);
config.isInstalled = () => true;

const logger = require(path.join(APP, 'src/core/logger'));
logger.error = (m, o) => console.log('   [ERR] ' + m + ' ' + JSON.stringify(o || '').slice(0, 700));

const server = require(path.join(APP, 'src/http/server'));

/* -------------------------------- request -------------------------------- */

let cookies = {};
function cookieHeader() { return Object.keys(cookies).map((k) => `${k}=${cookies[k]}`).join('; '); }
function captureCookies(res) {
  const raw = res.headers['set-cookie'];
  if (!raw) return;
  (Array.isArray(raw) ? raw : [raw]).forEach((c) => {
    const kv = c.split(';')[0];
    const i = kv.indexOf('=');
    const name = kv.slice(0, i), val = kv.slice(i + 1);
    if (val === '' || /Max-Age=0/i.test(c)) delete cookies[name]; else cookies[name] = val;
  });
}
function req(method, p, body, opts) {
  const o = opts || {};
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : (typeof body === 'string' ? body : new URLSearchParams(body).toString());
    const r = http.request({
      host: '127.0.0.1', port: o.port, path: p, method,
      headers: Object.assign({
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': payload ? Buffer.byteLength(payload) : 0,
        Cookie: o.rawCookie !== undefined ? o.rawCookie : cookieHeader(),
        Accept: o.accept || 'text/html',
        'X-Forwarded-For': o.ip || '203.0.113.7',
        'X-Forwarded-Proto': 'https',
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/120 XSES-smoke/2.0'
      }, o.headers || {})
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(Buffer.from(c)));
      res.on('end', () => {
        captureCookies(res);
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: res.headers, body: buf.toString('utf8'), buf });
      });
    });
    r.on('error', reject);
    if (payload) r.end(payload); else r.end();
  });
}

let pass = 0, fail = 0;
const failures = [];
function check(name, ok, extra) {
  if (ok) { pass++; console.log('  ok   ' + name); return; }
  fail++; failures.push(name);
  let x = extra === undefined ? '' : String(extra);
  if (x.indexOf('<') >= 0) x = x.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  console.log('  FAIL ' + name + ' -> ' + x.slice(0, 150).trim());
}
function okPage(r, code) {
  const c = code || 200;
  return r.status === c && /<\/html>/i.test(r.body) && !/(Exception|SyntaxError|TypeError|is not a function|Cannot read propert|ReferenceError)/.test(r.body);
}
function csrfOf(html) { return (/name="csrf-token" content="([a-f0-9]+)"/.exec(html) || [])[1] || ''; }
function clean(x) { return String(x).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 130); }

/* a checksum-valid national id, because ids.normalizeNationalId verifies it */
function validNational(seed) {
  for (let base = 100000000; base < 999999999; base++) {
    const b = String(base + seed);
    if (b.length !== 9) continue;
    for (let c = 0; c <= 9; c++) {
      let sum = 0;
      for (let i = 0; i < 9; i++) sum += Number(b[i]) * (10 - i);
      const rem = (sum + c * 1) % 11;
      const check = c;
      if (rem < 2 ? check === rem : rem === 11 - check) return b + String(check);
    }
  }
  return '0499370897';
}

/* sample values so every parametrised GET route can actually be requested */
const SAMPLE = {
  id: '4', slug: 'demo', token: 'ABCDEFGHIJKLMNOPQRSTUVWX', code: 'RPT-000000',
  number: 'INV-0001', kind: 'neo', key: 'brand.name'
};
function sampleUrl(pat) {
  return pat.replace(/:([A-Za-z_]+)/g, (m, k) => {
    if (k === 'id') {
      if (pat.indexOf('/clients/') >= 0) return '21';
      if (pat.indexOf('/assignments/') >= 0) return '4';
      if (pat.indexOf('/monitor/') >= 0 || pat.indexOf('/sessions/') >= 0) return '7';
      return '4';
    }
    return SAMPLE[k] !== undefined ? SAMPLE[k] : '1';
  });
}

async function main() {
  const srv = server.createServer();
  await new Promise((res) => srv.listen(0, '127.0.0.1', res));
  const port = srv.address().port;
  const R = server.handle.router;
  const G = (p, o) => req('GET', p, undefined, Object.assign({ port }, o || {}));
  const P = (p, b, o) => req('POST', p, b || {}, Object.assign({ port }, o || {}));
  const noCrash = (x) => x.status < 500;

  console.log('\n-- public surface --');
  let r = await G('/healthz', { accept: 'application/json' });
  check('GET /healthz', r.status === 200 && /"status"/.test(r.body), r.status + ' ' + r.body.slice(0, 90));
  r = await G('/readyz', { accept: 'application/json' });
  // 503 here would mean the probe cannot see the bank it just used to run a test
  check('GET /readyz', r.status === 200 && /"ready":\s*true/.test(String(r.body)), r.status + ' ' + clean(r.body));
  for (const f of ['css/app.css', 'css/print.css', 'js/app.js', 'js/respondent.js', 'img/favicon.svg']) {
    r = await G('/assets/' + f);
    check('asset ' + f, r.status === 200 && r.body.length > 400, r.status + ' ' + (r.headers['content-type'] || ''));
  }
  r = await G('/assets/css/app.css?v=1.0.0');
  check('etag + 304 revalidation', !!r.headers.etag && (await G('/assets/css/app.css?v=1.0.0', { headers: { 'If-None-Match': r.headers.etag } })).status === 304, r.headers.etag);
  r = await G('/assets/..%2f..%2fconfig%2fsecret.json');
  check('asset traversal blocked', r.status === 404 || r.status === 400 || r.status === 403, r.status);
  r = await G('/favicon.ico');
  check('GET /favicon.ico', r.status === 200 || r.status === 302, r.status);
  r = await G('/robots.txt');
  check('robots.txt', r.status === 200 && /Disallow: \/p\//.test(r.body), r.status + ' ' + r.body.slice(0, 50));
  r = await G('/nope');
  check('404 page', okPage(r, 404) && /صفحه پیدا نشد/.test(r.body), r.status);
  r = await G('/center');
  check('anonymous /center -> /login', r.status === 302 && /\/login\?next=/.test(r.headers.location || ''), r.status + ' ' + r.headers.location);
  r = await G('/');
  check('landing for anonymous', okPage(r) && /آزمون بگیرید/.test(r.body), r.status + ' ' + clean(r.body));
  r = await G('/login');
  check('GET /login', okPage(r) && /name="password"/.test(r.body), r.status);
  r = await G('/verify');
  check('GET /verify public', okPage(r) && /اصالت/.test(r.body), r.status);
  r = await G('/c/demo');
  check('GET /c/demo', okPage(r) && /مرکز پیشتازان/.test(r.body), r.status + ' ' + clean(r.body));
  r = await G('/c/demo/report-check');
  check('GET /c/demo/report-check', okPage(r), r.status + ' ' + clean(r.body));
  r = await G('/c/nope');
  check('unknown centre 404', r.status === 404, r.status);
  r = await G('/p/ABCDEFGHIJKLMNOPQRSTUVWX');
  check('scan landing -> OTP form', okPage(r) && /name="otp"/.test(r.body), r.status + ' ' + clean(r.body));
  r = await G('/p/BAD');
  check('short token 404', r.status === 404, r.status);
  r = await G('/demo');
  check('legacy bare slug redirect', r.status === 302 && r.headers.location === '/c/demo', r.status + ' ' + r.headers.location);
  r = await G('/center/clients', { rawCookie: 'xses_sid=forged-token-value' });
  check('forged session cookie ignored', r.status === 302, r.status + ' ' + r.headers.location);

  console.log('\n-- security headers --');
  r = await G('/login');
  const hl = Object.keys(r.headers).map((k) => k.toLowerCase());
  check('csp + frame + nosniff + hsts + reqid', hl.indexOf('content-security-policy') >= 0 && !!r.headers['x-frame-options'] && r.headers['x-content-type-options'] === 'nosniff' && !!r.headers['strict-transport-security'] && !!r.headers['x-request-id'], hl.join(' '));
  check('csrf cookie + meta token', !!cookies.xses_csrf && !!csrfOf(r.body), Object.keys(cookies).join(','));

  console.log('\n-- anonymous sweep of every GET route --');
  const getRoutes = R.routes.filter((x) => x.method === 'GET' && x.pattern.indexOf(':wildcard') < 0);
  let crashed = 0;
  for (const route of getRoutes) {
    const url = sampleUrl(route.pattern);
    r = await G(url, { accept: url.indexOf('/api/') === 0 ? 'application/json' : 'text/html' });
    if (r.status >= 500) { crashed++; console.log('  FAIL 5xx on GET ' + route.pattern + ' -> ' + clean(r.body)); }
  }
  check('no GET route returns 5xx anonymously (' + getRoutes.length + ' routes)', crashed === 0, crashed + ' crashes');

  console.log('\n-- staff login & console --');
  const CS = csrfOf((await G('/login')).body);
  r = await P('/login', { identifier: 'owner', password: 'Passw0rd!23', _csrf: CS });
  check('POST /login -> /center', r.status === 302 && r.headers.location === '/center', r.status + ' ' + r.headers.location + ' ' + clean(r.body));
  check('session cookie issued', /xses_sid=/.test((r.headers['set-cookie'] || []).join(';')), (r.headers['set-cookie'] || []).join(' ').slice(0, 90));
  r = await G('/center');
  check('flash survives the redirect', /خوش آمدید/.test(r.body), clean((r.headers['set-cookie'] || []).join(' ')));

  const CSO = csrfOf((await G('/center')).body) || CS;
  const consoleRoutes = R.routes.filter((x) => x.method === 'GET' && (x.pattern === '/center' || x.pattern.indexOf('/center/') === 0));
  for (const route of consoleRoutes) {
    r = await G(sampleUrl(route.pattern));
    const ct = String(r.headers['content-type'] || '');
    const binary = /image\/|text\/csv|application\/octet-stream/.test(ct);
    check('GET ' + sampleUrl(route.pattern), noCrash(r) && (r.status !== 200 || binary || okPage(r)), r.status + ' ' + (r.headers.location || '') + ' ' + clean(r.body));
  }
  r = await G('/center/assignments/4/qr');
  check('QR page inline svg + persian otp', r.status === 200 && /<svg/.test(r.body) && /۱۲۳۴۵۶/.test(r.body), r.status + ' ' + clean(r.body));
  r = await G('/center/assignments/4/qr.png');
  check('QR png endpoint', r.status === 200 && r.headers['content-type'] === 'image/png' && r.buf.slice(1, 4).toString() === 'PNG', r.status + ' ' + r.headers['content-type']);
  r = await G('/center/export/clients.csv');
  check('CSV export', r.status === 200 && /text\/csv/.test(r.headers['content-type'] || ''), r.status + ' ' + r.headers['content-type']);

  console.log('\n-- console links resolve to real routes --');
  const pageHtml = (await G('/center')).body + (await G('/center/clients')).body + (await G('/center/assignments')).body;
  const hrefs = [];
  const hrx = /href="(\/[^"#?]*)/g;
  let hm;
  while ((hm = hrx.exec(pageHtml))) if (hrefs.indexOf(hm[1]) < 0) hrefs.push(hm[1]);
  const unresolved = hrefs.filter((h) => {
    if (h.indexOf('/assets/') === 0 || h.indexOf('/uploads/') === 0 || h === '/favicon.ico') return false;
    const m = R.match('GET', h);
    return !m || m.methodMismatch;
  });
  check('all ' + hrefs.length + ' console links resolve', unresolved.length === 0, 'dangling: ' + unresolved.slice(0, 12).join(', '));

  console.log('\n-- api --');
  r = await G('/api/v1/me', { accept: 'application/json' });
  check('GET /api/v1/me', r.status === 200 && JSON.parse(r.body).user.role === 'center_owner', clean(r.body));
  r = await G('/api/v1/monitor', { accept: 'application/json' });
  check('GET /api/v1/monitor', r.status === 200 && /sessions/.test(r.body), r.status + ' ' + clean(r.body));
  r = await G('/api/v1/does-not-exist', { accept: 'application/json' });
  check('unknown api json 404', r.status === 404 && JSON.parse(r.body).error.code === 'NOT_FOUND', r.status + ' ' + clean(r.body));
  r = await G('/api/v1/sessions/9', { accept: 'application/json' });
  check('GET /api/v1/sessions/:id', noCrash(r), r.status + ' ' + clean(r.body));
  r = await G('/api/v1/reports', { accept: 'application/json' });
  check('GET /api/v1/reports', noCrash(r), r.status + ' ' + clean(r.body));

  console.log('\n-- mutations --');
  const NIN = validNational(10000000);
  r = await P('/center/clients', { first_name: 'مریم', last_name: 'احمدی', gender: 'female', age: '29', city: 'کرج', _csrf: CSO });
  check('POST /center/clients -> detail', r.status === 302 && /\/center\/clients\/\d+/.test(r.headers.location || ''), r.status + ' ' + (r.headers.location || '') + ' FIELDS:' + ((r.body.match(/<li>[^<]*<\/?b?/g) || []).join('|').slice(0, 300)) + ' || ' + clean(r.body));
  const newClient = (store.clients || []).filter((c) => c.first_name === 'مریم')[0];
  check('client persisted + code + centre', !!newClient && !!newClient.code && Number(newClient.center_id) === 7, newClient ? Object.keys(newClient).join(',') : 'none');
  r = await P('/center/clients', { first_name: 'مریم', last_name: 'احمدی', gender: 'female', age: '29', national: NIN, _csrf: CSO });
  check('duplicate national rejected', r.status === 409 || r.status === 422, r.status + ' ' + clean(r.body));
  r = await P('/center/clients', { first_name: 'خ', last_name: '', gender: 'x', _csrf: CSO });
  check('invalid client -> 422 field list', r.status === 422 && /(نام|جنسیت|سن)/.test(r.body), r.status);
  r = await P('/center/assignments', { client_id: '21', test: 'NEO-PIR', mode: 'adaptive', due_days: '3', _csrf: CSO });
  check('POST /center/assignments -> qr', r.status === 302 && /\/qr$/.test(r.headers.location || ''), r.status + ' ' + (r.headers.location || '') + ' ' + clean(r.body));
  r = await P('/center/clients', { first_name: 'ز', last_name: 'ق', gender: 'male', age: '40' }, { headers: { 'X-CSRF-Token': 'deadbeefdeadbeefdead' } });
  check('bogus csrf token rejected', r.status === 403, r.status + ' ' + clean(r.body));

  console.log('\n-- RBAC --');
  await P('/auth/logout', { _csrf: CS });
  cookies = {};
  const CS2 = csrfOf((await G('/login')).body);
  r = await P('/login', { identifier: 'recep', password: 'Passw0rd!23', _csrf: CS2 });
  check('receptionist login', r.status === 302, r.status + ' ' + (r.headers.location || ''));
  r = await G('/platform');
  check('receptionist /platform denied', r.status === 403 || r.status === 404, r.status);
  r = await G('/center/analytics');
  check('receptionist clinical page denied', r.status === 403, r.status + ' ' + clean(r.body));
  r = await G('/center/clients');
  check('receptionist lists clients', okPage(r), r.status);
  r = await P('/center/clients/21/delete', { _csrf: CS2 });
  check('receptionist cannot archive client', r.status === 403, r.status);
  r = await G('/center/reports/RPT-000000');
  check('receptionist cannot open clinical report', r.status === 403 || r.status === 404, r.status);
  await P('/auth/logout', { _csrf: CS2 });
  cookies = {};

  const CS3 = csrfOf((await G('/login')).body);
  r = await P('/login', { identifier: 'admin', password: 'Passw0rd!23', _csrf: CS3 });
  check('platform login -> /platform', r.status === 302 && r.headers.location === '/platform', r.status + ' ' + (r.headers.location || '') + ' ' + clean(r.body));
  const platRoutes = R.routes.filter((x) => x.method === 'GET' && x.pattern.indexOf('/platform') === 0);
  for (const route of platRoutes) {
    r = await G(sampleUrl(route.pattern));
    const ct = String(r.headers['content-type'] || '');
    const binary = /image\/|text\/csv|application\/octet-stream/.test(ct);
    check('GET ' + sampleUrl(route.pattern), noCrash(r) && (r.status !== 200 || binary || okPage(r)), r.status + ' ' + (r.headers.location || '') + ' ' + clean(r.body));
  }
  await P('/auth/logout', { _csrf: CS3 });
  cookies = {};

  console.log('\n-- respondent journey --');
  r = await P('/p/ABCDEFGHIJKLMNOPQRSTUVWX/verify', { otp: '000000', accept: '1' });
  check('wrong OTP -> 401', r.status === 401 && /نادرست/.test(r.body), r.status + ' ' + clean(r.body));
  r = await P('/p/ABCDEFGHIJKLMNOPQRSTUVWX/verify', { otp: '123456', accept: '1' });
  check('correct OTP -> register', r.status === 302 && /\/p\/step\/register/.test(r.headers.location || ''), r.status + ' ' + (r.headers.location || '') + ' ' + clean(r.body));
  check('respondent cookie', /xses_r=/.test((r.headers['set-cookie'] || []).join(';')), (r.headers['set-cookie'] || []).join(' ').slice(0, 110));
  r = await G('/p/step/register');
  const RCS = csrfOf(r.body);
  check('register step', okPage(r) && /name="age"/.test(r.body), r.status + ' ' + (r.headers.location || ''));
  r = await P('/p/step/register', { first_name: 'سهیل', last_name: 'مرادیان', gender: 'male', age: '31', education: 'کارشناسی', city: 'تهران', _csrf: RCS });
  check('register -> consent', r.status === 302 && /consent/.test(r.headers.location || ''), r.status + ' ' + (r.headers.location || '') + ' ' + clean(r.body));
  r = await G('/p/step/consent');
  const RCS2 = csrfOf(r.body);
  check('consent step', okPage(r) && /رضایت|محرمانه/.test(r.body), r.status + ' ' + clean(r.body));
  r = await P('/p/step/consent', { agree: '1', own_answers: '1', adult: '1', signature: 'سهیل مرادیان', _csrf: RCS2 });
  check('consent -> briefing', r.status === 302 && /briefing/.test(r.headers.location || ''), r.status + ' ' + (r.headers.location || '') + ' ' + clean(r.body));
  r = await G('/p/step/briefing');
  const RCS3 = csrfOf(r.body);
  r = await P('/p/step/briefing', { ready: '1', _csrf: RCS3 });
  check('briefing ack', r.status === 302 || okPage(r), r.status + ' ' + (r.headers.location || ''));
  r = await P('/p/step/start', { _csrf: RCS3 });
  check('start -> /p/test', r.status === 302 && /test/.test(r.headers.location || ''), r.status + ' ' + (r.headers.location || '') + ' ' + clean(r.body));
  r = await G('/p/test');
  check('test shell + runtime config', okPage(r) && /__XCFG/.test(r.body) && /respondent\.js/.test(r.body), r.status + ' ' + clean(r.body));
  const jhdr = { 'X-CSRF-Token': RCS3 };
  r = await G('/p/api/state', { accept: 'application/json', headers: jhdr });
  check('GET /p/api/state', r.status === 200 && /session|items|state|done/.test(r.body), r.status + ' ' + clean(r.body));
  r = await P('/p/api/next', {}, { accept: 'application/json', headers: jhdr });
  check('POST /p/api/next', r.status === 200, r.status + ' ' + clean(r.body));
  let st = {};
  try { st = JSON.parse((await G('/p/api/state', { accept: 'application/json', headers: jhdr })).body); } catch (e) { st = {}; }
  const item = st.item || (st.items && st.items[0]) || {};
  r = await P('/p/api/answer', { code: item.code || 'N1', seq: item.seq || 1, value: 3, ms: 1400, _csrf: RCS3 }, { accept: 'application/json', headers: jhdr });
  check('POST /p/api/answer', r.status === 200, r.status + ' ' + clean(r.body));
  r = await P('/p/api/event', { type: 'blur', meta: JSON.stringify({ where: 'test' }), _csrf: RCS3 }, { accept: 'application/json', headers: jhdr });
  check('POST /p/api/event', r.status === 200, r.status + ' ' + clean(r.body));
  r = await P('/p/api/ping', {}, { accept: 'application/json', headers: jhdr });
  check('POST /p/api/ping', r.status === 200, r.status + ' ' + clean(r.body));
  r = await P('/p/api/sync', { answers: [], events: [] }, { accept: 'application/json', headers: jhdr });
  check('POST /p/api/sync', r.status === 200, r.status + ' ' + clean(r.body));
  r = await P('/p/api/finish', { _csrf: RCS3 }, { accept: 'application/json', headers: jhdr });
  check('POST /p/api/finish', r.status === 200 || r.status === 400, r.status + ' ' + clean(r.body));
  r = await G('/p/hall');
  check('GET /p/hall', noCrash(r), r.status + ' ' + (r.headers.location || ''));

  console.log('\n-- session isolation --');
  const savedCookies = cookies;
  cookies = {};
  r = await G('/p/api/state', { accept: 'application/json', headers: { 'X-CSRF-Token': RCS3 } });
  check('no respondent cookie -> 401', r.status === 401, r.status + ' ' + clean(r.body));
  r = await G('/api/v1/monitor', { accept: 'application/json' });
  check('logged-out monitor 401', r.status === 401 && JSON.parse(r.body).error.code === 'UNAUTHORIZED', r.status + ' ' + clean(r.body));
  r = await G('/center/clients', { rawCookie: 'xses_sid=' + 'a'.repeat(64) });
  check('random sid -> login redirect', r.status === 302, r.status);
  cookies = savedCookies;

  console.log('\n-- install + cron guards --');
  r = await G('/cron/run?token=wrong', { accept: 'application/json' });
  check('bad cron token 403', r.status === 403, r.status);
  r = await G('/install');
  check('GET /install reachable', noCrash(r), r.status + ' ' + clean(r.body));
  r = await G('/install/status.json', { accept: 'application/json' });
  check('GET /install/status.json', noCrash(r), r.status + ' ' + clean(r.body));
  r = await G('/s/ABCDEFGHIJKLMNOPQRSTUVWX');
  check('GET /s/:token short link', noCrash(r), r.status + ' ' + (r.headers.location || ''));

  console.log('\n-- write audit --');
  const tables = {};
  queries.forEach((q) => { const m = /^(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+`?(\w+)`?/i.exec(q.sql); if (m) tables[m[1]] = (tables[m[1]] || 0) + 1; });
  console.log('  written tables: ' + Object.keys(tables).sort().join(', '));
  console.log('  total queries: ' + queries.length + ' | audit rows: ' + (store.audit_log || []).length);

  console.log('\n' + (fail ? 'FAILED ' + fail + ' / passed ' + pass : 'ALL ' + pass + ' CHECKS PASSED'));
  if (fail) console.log('  ' + failures.join('\n  '));
  srv.close();
  process.exit(fail ? 1 : 0);
}

server.boot().then(main).catch((e) => { console.error('BOOT FAILED', (e && e.stack) || e); process.exit(2); });
