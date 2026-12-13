'use strict';
/**
 * Migration + seed runner.
 *  - files are applied in lexical order
 *  - every file runs inside one transaction; a failure rolls back that file only
 *  - already-applied files (by name + checksum) are skipped → safe to re-run
 *  - statements are split with quote/comment awareness (no delimiter support needed)
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');
const logger = require('./logger');

function splitStatements(sql) {
  const out = [];
  let cur = '';
  let q = null;          // ' | " | `
  let lineComment = false;
  let blockComment = false;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    const n = sql[i + 1];
    if (lineComment) { if (c === '\n') lineComment = false; continue; }
    if (blockComment) { if (c === '*' && n === '/') { blockComment = false; i++; } continue; }
    if (q) {
      cur += c;
      if (c === '\\') { cur += n; i++; continue; }
      if (c === q) q = null;
      continue;
    }
    if (c === '-' && n === '-') { lineComment = true; continue; }
    if (c === '#') { lineComment = true; continue; }
    if (c === '/' && n === '*') { blockComment = true; i++; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; cur += c; continue; }
    if (c === ';') { if (cur.trim()) out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter((s) => /[A-Za-z\u0600-\u06FF]/.test(s));
}

function files(dir, ext) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(ext || '.sql')).sort();
}

async function applied() {
  const set = new Set();
  try {
    const rows = await db.all('SELECT filename, checksum FROM install_meta');
    rows.forEach((r) => set.add(r.filename + '#' + String(r.checksum).slice(0, 8)));
    rows.forEach((r) => set.add(r.filename));
  } catch (e) { /* table may not exist yet */ }
  return set;
}

async function runFile(kind, name, sql, log) {
  const statements = splitStatements(sql);
  const sum = crypto.createHash('sha256').update(sql).digest('hex');
  const done = await applied();
  if (done.has(name) && !done.has(name + '#' + sum.slice(0, 8))) {
    if (log) log(`↻ ${name} قبلاً اعمال شده (اسکریپت تغییر کرده) — ادامه با نسخه جدید`, 'warn');
  } else if (done.has(name)) {
    if (log) log(`✓ ${name} — بدون تغییر، رد شد`, 'skip');
    return { name, skipped: true, statements: 0 };
  }
  let ok = 0;
  await db.tx(async (c) => {
    for (let i = 0; i < statements.length; i++) {
      const st = statements[i];
      try {
        await c.run(st);
        ok++;
        if (log && (i % 12 === 0 || i === statements.length - 1)) log(`  · ${name}: ${ok}/${statements.length}`, 'info');
      } catch (err) {
        // tolerate "already exists" so a partially-applied host can recover
        if (err && (err.code === 'ER_DUP_ENTRY' || /already exists/i.test(err.message || ''))) { ok++; continue; }
        err.statement = st.slice(0, 200);
        err.statement_index = i;
        throw err;
      }
    }
    await c.run(
      'INSERT INTO install_meta (filename, kind, checksum, statements, applied_at) VALUES (?,?,?,?,NOW()) ON DUPLICATE KEY UPDATE checksum = VALUES(checksum), statements = VALUES(statements), applied_at = VALUES(applied_at)',
      [name, kind, sum, statements.length]
    );
  });
  if (log) log(`✓ ${name} — ${ok} عبارت اجرا شد`, 'ok');
  return { name, skipped: false, statements: ok };
}

async function runMigrations(dir, log) {
  const list = files(dir);
  const out = [];
  for (const f of list) {
    out.push(await runFile('migration', f, fs.readFileSync(path.join(dir, f), 'utf8'), log));
  }
  return out;
}

async function migrationList(dir) {
  return files(dir).map((f) => {
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    return { name: f, statements: splitStatements(sql).length, bytes: sql.length };
  });
}

module.exports = { runMigrations, runFile, splitStatements, migrationList, files };
