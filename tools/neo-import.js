#!/usr/bin/env node
'use strict';
/**
 * Replace or extend the item bank with a licensed/official version.
 *
 *   node tools/neo-import.js --in items.csv                validate only (dry run)
 *   node tools/neo-import.js --in items.csv --sql          print SQL for phpMyAdmin
 *   node tools/neo-import.js --in items.csv --apply        run it against the configured DB
 *   node tools/neo-import.js --in items.csv --code NEO-PIR --version 2.0.0
 *
 * CSV columns (header row required, order is free) — they mirror test_items:
 *   code, domain, facet, facet_name, stem, keying, a, b, d, loading, reserve,
 *   kind, scale, must_answer, mirror, words, min_ms, gloss, status
 *
 * `keying` is the scoring direction the engine actually uses: `1` scores the
 * item as written, `-1` reverses it (strongly-agree becomes low). `reverse`
 * (0/1 or true) is accepted as an alias. `words` and `min_ms` are derived from
 * the stem when blank (word count, 220 ms/word floored at 900); `kind` defaults
 * to 'trait', `status` to 'active', `facet_name` looks itself up in neo-meta.
 *
 * Nothing is ever deleted: the import writes a NEW tests.version, marks the old
 * items status='retired' (only with --retire), and logs the whole thing in
 * install_meta so the history is auditable. Adaptive selection ignores retired
 * items, so an in-flight assignment keeps answering from the bank it started with.
 */

const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'app');

const ARGV = process.argv.slice(2);
function opt(name, dflt) {
  const i = ARGV.indexOf('--' + name);
  return i >= 0 && ARGV[i + 1] !== undefined ? ARGV[i + 1] : dflt;
}
const IN = opt('in', null);
const CODE = String(opt('code', 'NEO-PIR')).toUpperCase();
const VERSION = String(opt('version', ''));
const MODE = ARGV.indexOf('--apply') >= 0 ? 'apply' : ARGV.indexOf('--sql') >= 0 ? 'sql' : 'dry';
const RETIRE = ARGV.indexOf('--retire') >= 0;
const MAX_WORDS = parseInt(opt('max-words', '12'), 10);

if (!IN) {
  console.log('usage: node tools/neo-import.js --in items.csv [--sql | --apply] [--code NEO-PIR] [--version 2.0.0] [--retire]\n');
  process.exit(2);
}

/* --------------------------------- parsing -------------------------------- */

function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function parseCsv(text) {
  const rows = [];
  let cur = '';
  let inField = false;
  const lines = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') inField = !inField;
    if (c === '\n' && !inField) { lines.push(cur); cur = ''; continue; }
    if (c === '\r' && !inField) continue;
    cur += c;
  }
  if (cur) lines.push(cur);
  lines.forEach((l) => { if (l.trim()) rows.push(splitCsvLine(l)); });
  const head = rows.shift().map((h) => h.toLowerCase().replace(/^\ufeff/, ''));
  return rows.map((r) => {
    const o = {};
    head.forEach((h, i) => { o[h] = r[i] === undefined ? '' : r[i]; });
    return o;
  });
}

/* -------------------------------- validation ------------------------------ */

const FACETS = (() => {
  try { return require(path.join(APP, 'src', 'domain', 'neo-meta')); } catch (e) { return null; }
})();
const DOMAINS = ['N', 'E', 'O', 'A', 'C', 'L', 'F', 'SD', 'ATT', 'S'];
const KINDS = ['trait', 'validity', 'instruction', 'practice'];
const STATUSES = ['active', 'pilot', 'retired'];
const LETTERS = ['A', 'B', 'C', 'D', 'E'];

function wordCount(stem) {
  return String(stem || '').replace(/[.,!?;:»«"']/g, ' ').split(/\s+/).filter((w) => w && w !== '\u200c').length;
}
function num(v, dflt) {
  const x = parseFloat(String(v === undefined || v === null ? '' : v).replace(',', '.'));
  return isNaN(x) ? (dflt === undefined ? null : dflt) : x;
}
function booleanish(v, dflt) {
  const s = String(v === undefined || v === null ? '' : v).trim().toLowerCase();
  if (!s) return dflt;
  return /^(1|true|yes|y|بله)$/.test(s) ? 1 : 0;
}

function normalize(raw, idx) {
  const errs = [];
  const code = String(raw.code || '').toUpperCase().replace(/\s+/g, '');
  const stem = String(raw.stem || '').trim();
  const facet = String(raw.facet || raw.fac || '').toUpperCase().trim();
  const domain = String(raw.domain || (facet ? facet.charAt(0) : '')).toUpperCase().trim();
  const wc = wordCount(stem);

  if (!code) errs.push('code خالی');
  else if (code.length > 24) errs.push('code بلندتر از ۲۴ نویسه (ستون VARCHAR(24))');
  if (!stem) errs.push('stem خالی');
  else {
    if (wc > MAX_WORDS) errs.push(code + ': ' + wc + ' واژه (سقف ' + MAX_WORDS + ')');
    if (/\?/.test(stem)) errs.push(code + ': آیتم باید گزاره باشد نه پرسش');
    if (stem.length > 400) errs.push(code + ': متن بلندتر از ۴۰۰ نویسه (VARCHAR(400))');
  }
  if (!facet) errs.push(code + ': facet خالی');
  if (DOMAINS.indexOf(domain) < 0) errs.push(code + ': domain نامعتبر «' + domain + '»');
  if (FACETS && typeof FACETS.facetName === 'function' && /^[NEOAC]\d$/.test(facet) && !FACETS.facetName(facet)) errs.push(code + ': facet ناشناخته ' + facet);

  // runtime.js reads keying as a direction: Number(r.keying) === -1 ? -1 : 1
  let keying = parseInt(raw.keying, 10);
  if (isNaN(keying)) keying = booleanish(raw.reverse, 0) ? -1 : 1;
  else if (keying > 1) keying = 1;
  if (keying !== 1 && keying !== -1) errs.push(code + ': keying باید ۱ یا ۱- باشد (جهت نمره‌گذاری)');

  const kind = String(raw.kind || 'trait').trim().toLowerCase();
  if (KINDS.indexOf(kind) < 0) errs.push(code + ': kind نامعتبر: ' + kind);
  const status = String(raw.status || 'active').trim().toLowerCase();
  if (STATUSES.indexOf(status) < 0) errs.push(code + ': status نامعتبر: ' + status);

  const a = num(raw.a, 1.2);
  const b = num(raw.b, 0);
  const loading = num(raw.loading, 1.0);
  if (!(a > 0 && a < 5)) errs.push(code + ': a («' + raw.a + '») باید بین ۰ و ۵ باشد');
  if (!(b > -5 && b < 5)) errs.push(code + ': b باید بین ۵- و ۵+ باشد');

  const d = String(raw.d || '').trim();
  return {
    ok: !errs.length, errors: errs, code, stem, facet, domain,
    facet_name: String(raw.facet_name || (FACETS && typeof FACETS.facetName === 'function' ? FACETS.facetName(facet) || '' : '')).trim(),
    keying, a, b, d: d || null, loading,
    reserve: booleanish(raw.reserve, 0), kind, scale: String(raw.scale || '').trim() || null,
    must_answer: raw.must_answer === undefined || raw.must_answer === '' ? null : booleanish(raw.must_answer, 1),
    mirror: String(raw.mirror || '').trim().toUpperCase() || null,
    words: parseInt(raw.words, 10) || wc,
    min_ms: parseInt(raw.min_ms, 10) || Math.max(900, Math.min(6000, wc * 220)),
    gloss: String(raw.gloss || '').trim() || null,
    status
  };
}

/* ---------------------------------- SQL ----------------------------------- */

function q(v) {
  if (v === null || v === undefined) return 'NULL';
  return "'" + String(v).replace(/\\/g, '\\\\').replace(/'/g, "''") + "'";
}

/**
 * @returns {{statements: string[], display: string}}
 * `statements` are driver-ready (no placeholders, complete on their own);
 * `display` is the same work wrapped in a transaction for phpMyAdmin.
 */
function buildSql(items, testId) {
  const statements = [];
  if (RETIRE) statements.push("UPDATE test_items SET status = 'retired', updated_at = NOW() WHERE test_id = " + testId + " AND status = 'active'");

  const COLS = '(test_id, code, domain, facet, facet_name, stem, keying, a, b, d, loading, reserve, kind, scale, must_answer, mirror, words, min_ms, gloss, status, created_at)';
  const UPD = " ON DUPLICATE KEY UPDATE domain=VALUES(domain), facet=VALUES(facet), facet_name=VALUES(facet_name), stem=VALUES(stem), keying=VALUES(keying), a=VALUES(a), b=VALUES(b), d=VALUES(d), loading=VALUES(loading), reserve=VALUES(reserve), kind=VALUES(kind), scale=VALUES(scale), must_answer=VALUES(must_answer), mirror=VALUES(mirror), words=VALUES(words), min_ms=VALUES(min_ms), gloss=VALUES(gloss), status=VALUES(status), updated_at=NOW()";
  const now = "'" + new Date().toISOString().slice(0, 19).replace('T', ' ') + "'";
  const CHUNK = 20;

  for (let i = 0; i < items.length; i += CHUNK) {
    const part = items.slice(i, i + CHUNK);
    const rows = part.map((it) => '(' + [
      testId, q(it.code), q(it.domain), q(it.facet), q(it.facet_name), q(it.stem), it.keying,
      it.a, it.b, q(it.d), it.loading, it.reserve, q(it.kind), q(it.scale),
      it.must_answer === null ? 'NULL' : it.must_answer, q(it.mirror), it.words, it.min_ms, q(it.gloss),
      q(it.status), now
    ].join(', ') + ')');
    statements.push('INSERT INTO test_items ' + COLS + (RETIRE ? '' : UPD) + ' VALUES ' + rows.join(', '));
  }

  if (VERSION) statements.push('UPDATE tests SET version = ' + q(VERSION) + ', updated_at = NOW() WHERE code = ' + q(CODE));
  statements.push('INSERT INTO install_meta (name, kind, applied_at) VALUES (' +
    q('neo-import ' + CODE + ' ' + (VERSION || new Date().toISOString().slice(0, 10)) + ' — ' + items.length + ' items') + ", 'import', NOW())");

  const display = ['-- XSES item import · ' + CODE + (VERSION ? ' v' + VERSION : '') + ' · ' + new Date().toISOString(),
    '-- ' + items.length + ' آیتم — قابل چسباندن در phpMyAdmin (سربره SQL)',
    'START TRANSACTION;'].concat(statements.map((x) => x + ';')).concat(['COMMIT;']).join('\n');
  return { statements, display };
}

/* ---------------------------------- main ---------------------------------- */

function main() {
  let text;
  try { text = fs.readFileSync(path.resolve(IN), 'utf8'); }
  catch (e) { console.error('✗ فایل خوانده نشد: ' + e.message); process.exit(2); }
  text = text.replace(/^\ufeff/, '');

  let raw;
  if (/\.json$/i.test(IN)) {
    const j = JSON.parse(text);
    raw = Array.isArray(j) ? j : (j.items || []);
  } else raw = parseCsv(text);

  if (!raw.length) { console.error('✗ هیچ سطری پیدا نشد'); process.exit(2); }

  const items = [];
  const bad = [];
  raw.forEach((r, i) => {
    const n = normalize(r, i);
    if (n.ok) items.push(n); else bad.push({ row: i + 2, errors: n.errors });
  });

  const byFacet = {};
  items.forEach((it) => { byFacet[it.facet] = (byFacet[it.facet] || 0) + 1; });
  const facets = Object.keys(byFacet).sort();
  console.log('\n' + IN + '  →  ' + raw.length + ' سطر، ' + items.length + ' آیتم معتبر، ' + bad.length + ' نامعتبر');
  console.log('دامنه‌ها: ' + Object.keys(items.reduce((a, i) => { a[i.domain] = (a[i.domain] || 0) + 1; return a; }, {})).sort().join(' '));
  console.log('زیرمقیاس‌ها: ' + facets.length + (facets.length > 12 ? ' (' + facets.slice(0, 12).join(', ') + ' …)' : ' (' + facets.join(', ') + ')'));
  const noMirror = items.filter((i) => i.kind === 'trait' && !i.mirror).length;
  if (noMirror) console.log('⚠ ' + noMirror + ' آیتم صفات بدون آیتم آیینه‌ای (برای شاخص CONS لازم است)');
  const longItems = items.filter((i) => i.words > MAX_WORDS);
  if (longItems.length) console.log('⚠ ' + longItems.length + ' آیتم بالای سقف واژه');
  if (bad.length) {
    console.log('\nسطرهای ردشده:');
    bad.slice(0, 25).forEach((b) => console.log('  row ' + b.row + ': ' + b.errors.join('؛ ')));
    if (bad.length > 25) console.log('  … ' + (bad.length - 25) + ' مورد دیگر');
  }

  if (MODE === 'dry') { console.log('\n(dry run) با --sql خروجی SQL بگیرید یا با --apply اجرا کنید.'); process.exit(bad.length ? 1 : 0); }

  const built = buildSql(items, opt('test-id', '1'));
  if (MODE === 'sql') { console.log('\n' + built.display); process.exit(bad.length ? 1 : 0); }

  // --apply needs a configured, installed app
  let config;
  try { config = require(path.join(APP, 'src/core/config')); }
  catch (e) { console.error('✗ config بارگذاری نشد: ' + e.message); process.exit(2); }
  if (!config.exists('app.json')) { console.error('✗ سامانه نصب نشده (config/app.json نیست). اول /install را کامل کنید.'); process.exit(2); }
  const mysql = require(path.join(APP, 'node_modules', 'mysql2', 'promise'));
  (async () => {
    const conn = await mysql.createConnection({
      host: config.db.host, port: config.db.port, user: config.db.user, password: config.db.password,
      database: config.db.database, charset: 'utf8mb4_unicode_ci', multipleStatements: false
    });
    try {
      await conn.beginTransaction();
      let testId = parseInt(opt('test-id', '0'), 10);
      if (!testId) {
        const [rows] = await conn.query('SELECT id, version FROM tests WHERE code = ?', [CODE]);
        if (!rows.length) {
          const [res] = await conn.query('INSERT INTO tests (code, name, status) VALUES (?,?,?)', [CODE, CODE, 'active']);
          testId = res.insertId;
          console.log('آزمون جدید ساخته شد: id=' + testId);
        } else {
          testId = rows[0].id;
          console.log('آزمون موجود: id=' + testId + ' نسخه ' + rows[0].version);
        }
      }
      let n = 0;
      for (const st of buildSql(items, testId).statements) {
        await conn.query(st);
        n++;
      }
      await conn.commit();
      console.log('✓ ' + n + ' گزاره اجرا شد · ' + items.length + ' آیتم در test_id=' + testId);
    } catch (e) {
      await conn.rollback();
      console.error('✗ خطا، همه‌چیز برگشت: ' + e.message);
      process.exitCode = 1;
    } finally {
      await conn.end();
    }
  })().catch((e) => { console.error('✗ ' + e.message); process.exit(1); });
}

main();
