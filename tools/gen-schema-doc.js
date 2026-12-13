#!/usr/bin/env node
'use strict';
/**
 * docs/02-DB-SCHEMA.md generator.
 *
 * The migrations under app/database/migrations are the single source of truth;
 * a hand-written schema page drifts within one change. Run after touching DDL:
 *
 *   node tools/gen-schema-doc.js && node tools/verify.js
 *
 * Emits: table inventory grouped by migration, column tables, keys/indexes,
 * plus notes for the cPanel-specific constraints we honor (utf8mb4, index
 * prefix limits, no ADD COLUMN IF NOT EXISTS on old MySQL).
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'app', 'database', 'migrations');
const OUT = path.join(ROOT, 'docs', '02-DB-SCHEMA.md');

const GROUPS = {
  '001_core.sql': 'زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری',
  '002_assessment.sql': 'آزمون و بانک آیتم، ارجاع و مراجع، اجرا',
  '003_results.sql': 'نتایج، اعتبار، گزارش و منتشرسازی',
  '004_*.sql': 'افزوده‌های بعدی (idempotent)'
};

function groupOf(file) {
  const keys = Object.keys(GROUPS);
  for (const k of keys) {
    if (k.indexOf('*') >= 0) { if (file.slice(0, 4) === k.slice(0, 4)) return GROUPS[k]; }
    else if (file === k) return GROUPS[k];
  }
  return 'سایر';
}

function parseCreate(block) {
  const head = /CREATE TABLE (?:IF NOT EXISTS )?`?([a-z0-9_]+)`?/i.exec(block);
  if (!head) return null;
  const name = head[1];
  const open = block.indexOf('(');
  if (open < 0) return null;
  let bd = 0, close = -1, inQ = false;
  for (let i = open; i < block.length; i++) {
    const c = block[i];
    if (c === "'") { inQ = !inQ; continue; }
    if (inQ) continue;
    if (c === '(') bd++;
    else if (c === ')') { bd--; if (!bd) { close = i; break; } }
  }
  if (close < 0) return null;
  const body = block.slice(open + 1, close);
  const cols = [], keys = [];
  let depth = 0, cur = '';
  const push = (line) => {
    const t = line.trim().replace(/,\s*$/, '');
    if (!t) return;
    // NB: bare /^KEY/ would swallow the `keying TINYINT` COLUMN — require the
    // index-name token that always follows a real KEY clause.
    if (/^(PRIMARY\s+KEY|UNIQUE\s+KEY|FOREIGN\s+KEY|KEY\s+[`A-Za-z_]|INDEX\b|CONSTRAINT\b|FULLTEXT\b)/i.test(t)) keys.push(t.replace(/\s+/g, ' '));
    else cols.push(t.replace(/\s+/g, ' '));
  };
  for (const ch of body) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { push(cur); cur = ''; continue; }
    cur += ch;
  }
  push(cur);
  const comment = /COMMENT\s*=\s*'([^']*)'/i.exec(block);
  return { name, cols, keys, comment: comment ? comment[1] : '' };
}

// The production splitter is the source of truth: it is quote- AND comment-aware,
// so a «;» inside a Persian table comment cannot cut a CREATE TABLE in half.
// (An earlier copy of this script that ignored line comments silently dropped
// 5 of the 47 tables from the page — reuse, never re-implement, this function.)
const splitStatements = require(path.join(ROOT, 'app', 'src', 'core', 'migrate')).splitStatements;

function main() {
  const files = fs.readdirSync(DIR).filter((f) => /\.sql$/.test(f)).sort();
  const tables = [];
  const byFile = {};
  const alters = [];

  files.forEach((f) => {
    const sql = fs.readFileSync(path.join(DIR, f), 'utf8');
    byFile[f] = [];
    splitStatements(sql).forEach((st) => {
      if (!/CREATE TABLE/i.test(st)) {
        const m = /^(ALTER TABLE|CREATE (?:OR REPLACE )?VIEW|INSERT INTO|UPDATE)\s+`?([a-z0-9_]+)`?/i.exec(st);
        if (m && /^ALTER TABLE/i.test(m[1])) alters.push({ file: f, table: m[2], sql: st.replace(/\s+/g, ' ') });
        return;
      }
      const t = parseCreate(st);
      if (!t) return;
      t.file = f;
      tables.push(t);
      byFile[f].push(t.name);
    });
  });

  /* self-check: every column line in the DDL must land in cols or keys.
     A mismatch means the parser mis-classified something (as `keying` once did). */
  const problems = [];
  tables.forEach((t) => {
    const raw = splitStatements(fs.readFileSync(path.join(DIR, t.file), 'utf8'))
      .filter((x) => /CREATE TABLE/i.test(x) && new RegExp('CREATE TABLE (?:IF NOT EXISTS )?`?' + t.name + '`?', 'i').test(x))[0];
    if (!raw) { problems.push(t.name + ': CREATE statement not found'); return; }
    const inner = raw.slice(raw.indexOf('(') + 1, raw.lastIndexOf('\n)'));
    const defs = inner.split('\n').map((l) => l.trim()).filter((l) => l && !/^--/.test(l));
    const got = t.cols.length + t.keys.length;
    if (got !== defs.length) problems.push(t.name + ': ' + defs.length + ' sطر در DDL ولی ' + got + ' در سند (ستون+کلید)');
  });

  const L = [];
  L.push('# XSES · ۰۲ — اسکیمای پایگاه داده');
  L.push('');
  L.push('> این فایل را **دستی ویرایش نکنید**: از روی `app/database/migrations/*.sql' +
    '` (منبع حقیقت) ساخته می‌شود.');
  L.push('> بازتولید: `node tools/gen-schema-doc.js` · اعمال: ویزارد نصب `POST /install/schema` (idempotent)');
  L.push('');
  L.push('- موتور: InnoDB، `utf8mb4` / `utf8mb4_unicode_ci` — روی MySQL ۵.۷ و MariaDB ۱۰.۳+ تست‌شده');
  L.push('- تعداد جدول‌ها: **' + tables.length + '** در ' + files.length + ' فایل مهاجرت');
  L.push('- ستون‌ها: ' + tables.reduce((a, t) => a + t.cols.length, 0) +
    ' · کلیدها/ایندکس‌ها: ' + tables.reduce((a, t) => a + t.keys.length, 0) +
    ' · `ALTER TABLE` بعدی: ' + alters.length);
  L.push('');
  L.push('## قاعده‌های مهاجرت در این پروژه');
  L.push('');
  L.push('1. فقط افزودن: `CREATE TABLE IF NOT EXISTS`، ستون جدید با `NULL` یا `DEFAULT` — اجرای دوباره نباید خطا دهد.');
  L.push('2. MySQL قدیمی `ADD COLUMN IF NOT EXISTS` را نمی‌شناسد؛ تا این نسخه هیچ `ALTER` لازم نشده. برای افزودن ستون، فایل مهاجرت تازه بسازید (`004_*.sql`) و قبلش وجود ستون را بررسی کنید.');
  L.push('3. پیشوند ایندکس روی ستون متنی باید **≤ ۱۹۱ نویسه** باشد (محدودیت utf8mb4 در ایندکس ۷۶۷ بایتی).');
  L.push('4. هر جدول کاربردی `center_id` دارد یا از طریق جدول والد به آن می‌رسد؛ کوئری‌های سرویس‌ها از `db.tenant.*` می‌گذرند.');
  L.push('5. ستون‌های `status` رشته‌اند (نه enum) تا افزودن مقدار جدید مهاجرت نخواهد.');
  if (problems.length) {
    console.error('\n✗ gen-schema-doc: تفکیک ستون‌ها کامل نیست');
    problems.slice(0, 10).forEach((x) => console.error('   ' + x));
    process.exit(1);
  }

  L.push('');
  L.push('## فهرست جدول‌ها');
  L.push('');
  L.push('| جدول | فایل | ستون | ایندکس/کلید | توضیح |');
  L.push('| --- | --- | --- | --- | --- |');
  tables.forEach((t) => L.push('| `' + t.name + '` | ' + t.file + ' | ' + t.cols.length + ' | ' + t.keys.length + ' | ' +
    (t.comment || groupOf(t.file)) + ' |'));
  L.push('');

  let lastFile = '';
  tables.forEach((t) => {
    if (t.file !== lastFile) {
      L.push('---');
      L.push('');
      L.push('## ' + groupOf(t.file) + '  ·  `' + t.file + '`');
      L.push('');
      lastFile = t.file;
    }
    L.push('### `' + t.name + '`');
    L.push('');
    if (t.comment) L.push('*' + t.comment + '*');
    L.push('');
    L.push('| ستون | تعریف |');
    L.push('| --- | --- |');
    t.cols.forEach((c) => {
      const sp = c.indexOf(' ');
      const col = c.slice(0, sp), def = c.slice(sp + 1);
      L.push('| `' + col.replace(/`/g, '') + '` | ' + def.replace(/\|/g, '\\|').replace(/`/g, "'") + ' |');
    });
    if (t.keys.length) {
      L.push('');
      L.push('کلیدها و ایندکس‌ها:');
      L.push('');
      L.push('```sql');
      t.keys.forEach((k) => L.push(k + ','));
      L.push('```');
    }
    L.push('');
  });

  if (alters.length) {
    L.push('---');
    L.push('');
    L.push('## اصلاحات افزوده (ALTER)');
    L.push('');
    L.push('این گزاره‌ها برای سازگاری نصب‌های قدیمی‌تر در همان فایل مهاجرت آمده‌اند و');
    L.push('`src/core/migrate.js` قبل از اجرا وجود ستون/ایندکس را بررسی می‌کند.');
    L.push('');
    L.push('| فایل | جدول | گزاره |');
    L.push('| --- | --- | --- |');
    alters.forEach((a) => L.push('| ' + a.file + ' | `' + a.table + '` | ' + a.sql.replace(/\|/g, '\\|').slice(0, 220).replace(/`/g, "'") + ' |'));
    L.push('');
  }

  L.push('---');
  L.push('');
  L.push('## SQL کامل');
  L.push('');
  L.push('متن دقیق هر فایل مهاجرت، همان‌که اجرا می‌شود:');
  L.push('');
  files.forEach((f) => {
    const sql = fs.readFileSync(path.join(DIR, f), 'utf8');
    L.push('<details><summary><code>app/database/migrations/' + f + '</code> — ' + sql.split('\n').length + ' خط</summary>');
    L.push('');
    L.push('```sql');
    L.push(sql.replace(/\s+$/, ''));
    L.push('```');
    L.push('');
    L.push('</details>');
    L.push('');
  });

  L.push('---');
  L.push('');
  L.push('*تولیدشده در ' + new Date().toISOString().slice(0, 10) + ' توسط `tools/gen-schema-doc.js` — ' +
    tables.length + ' جدول، ' + files.length + ' فایل مهاجرت.*');
  L.push('');

  fs.writeFileSync(OUT, L.join('\n'), 'utf8');
  console.log('✓ docs/02-DB-SCHEMA.md  ' + L.length + ' lines · ' + tables.length + ' tables · ' +
    (fs.statSync(OUT).size / 1024).toFixed(1) + ' KB');
}

main();
